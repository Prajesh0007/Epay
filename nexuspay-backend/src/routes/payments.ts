import { Router, Request, Response } from 'express';
import { z } from 'zod';
import QRCode from 'qrcode';
import prisma from '../utils/prisma';
import { flexAuth } from '../middleware/auth';
import { successResponse, errorResponse } from '../utils/response';
import { processCardPayment, processUpiPayment } from '../services/mockBankSimulator';
import { processCryptoPayment } from '../services/cryptoSimulator';
import { transitionPaymentState, processRefund } from '../services/paymentStateMachine';
import { getIdempotentResponse, setIdempotentResponse, hashRequest } from '../services/idempotency';
import { paymentAttemptsTotal, paymentProcessingDuration, revenueProcessedTotal, activePaymentsInFlight } from '../utils/metrics';

const router = Router();

// All payment routes require authentication
router.use(flexAuth);

// ──────────────────────────────────────────────
// POST /v1/payments — Create and authorize a payment
// ──────────────────────────────────────────────
const createPaymentSchema = z.object({
  order_id: z.string().uuid(),
  amount: z.number().int().positive(),
  currency: z.string().length(3).default('INR'),
  method: z.enum(['card', 'upi', 'crypto']),
  method_data: z.record(z.any()),
  idempotency_key: z.string().optional(),
});

router.post('/', async (req: Request, res: Response) => {
  const merchantId = req.merchant!.id;
  let body: z.infer<typeof createPaymentSchema>;

  try {
    body = createPaymentSchema.parse(req.body);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      const messages = err.errors.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ');
      return errorResponse(res, 'VALIDATION_ERROR', messages, 400);
    }
    return errorResponse(res, 'BAD_REQUEST', 'Invalid request body', 400);
  }

  // Idempotency check
  let requestHash = '';
  if (body.idempotency_key) {
    requestHash = hashRequest(body);
    const idempResult = await getIdempotentResponse(merchantId, body.idempotency_key, requestHash);
    
    if (idempResult.exists) {
      if (idempResult.conflicting) {
        return errorResponse(res, 'IDEMPOTENCY_CONFLICT', 'Idempotency key already used with different parameters', 409);
      }
      // Return cached response with a header indicating it was from cache
      res.set('Idempotent-Replayed', 'true');
      return res.status(200).json(idempResult.response);
    }
  }

  try {
    // 1. Validate Order
    const order = await prisma.order.findFirst({
      where: { id: body.order_id, merchant_id: merchantId },
    });

    if (!order) {
      return errorResponse(res, 'BAD_REQUEST', 'Order not found or belongs to another merchant', 400);
    }

    if (order.status !== 'CREATED' && order.status !== 'ATTEMPTED') {
      return errorResponse(res, 'BAD_REQUEST', `Cannot attempt payment for order in status: ${order.status}`, 400);
    }

    // Amount checking - typically you check if amount matches order.amount or if partial payments are allowed
    // For simplicity, we enforce it matches order amount exactly here if no other payments exist
    const existingPayments = await prisma.payment.findMany({
      where: { order_id: body.order_id, status: { notIn: ['FAILED', 'REFUNDED'] } }
    });
    
    const totalPaidOrPending = existingPayments.reduce((sum, p) => sum + p.amount, 0);
    if (totalPaidOrPending + body.amount > order.amount) {
        return errorResponse(res, 'BAD_REQUEST', 'Payment amount exceeds order total', 400);
    }

    // 2. Create Payment Record (Status: CREATED)
    const payment = await prisma.payment.create({
      data: {
        order_id: body.order_id,
        merchant_id: merchantId,
        amount: body.amount,
        currency: body.currency.toUpperCase(),
        method: body.method,
        idempotency_key: body.idempotency_key || null,
        status: 'CREATED',
      },
    });

    // 3. Process via Mock Bank Simulator
    activePaymentsInFlight.inc();
    const paymentTimer = paymentProcessingDuration.startTimer();
    let bankResult;
    try {
      if (body.method === 'card') {
        const { number, expiry_month, expiry_year, cvv } = body.method_data;
        if (!number || !expiry_month || !expiry_year || !cvv) {
             // Force fail the payment
             await transitionPaymentState(payment.id, 'FAILED', {
                error_code: 'BAD_REQUEST',
                error_description: 'Missing card details (number, expiry_month, expiry_year, cvv required)',
             });
             return errorResponse(res, 'BAD_REQUEST', 'Missing card details', 400);
        }
        bankResult = await processCardPayment({
          card_number: String(number),
          expiry_month: Number(expiry_month),
          expiry_year: Number(expiry_year),
          cvv: String(cvv),
          amount: body.amount,
          currency: body.currency,
        });
      } else if (body.method === 'upi') {
        const { vpa } = body.method_data;
        if (!vpa) {
            await transitionPaymentState(payment.id, 'FAILED', {
                error_code: 'BAD_REQUEST',
                error_description: 'Missing UPI VPA',
            });
            return errorResponse(res, 'BAD_REQUEST', 'Missing UPI VPA', 400);
        }
        bankResult = await processUpiPayment({
          vpa: String(vpa),
          amount: body.amount,
          currency: body.currency,
        });
      } else if (body.method === 'crypto') {
        const { chain, wallet_address } = body.method_data;
        if (!chain || !wallet_address) {
            await transitionPaymentState(payment.id, 'FAILED', {
                error_code: 'BAD_REQUEST',
                error_description: 'Missing crypto chain or wallet_address',
            });
            return errorResponse(res, 'BAD_REQUEST', 'Missing crypto details', 400);
        }
        bankResult = await processCryptoPayment({
          chain: String(chain),
          wallet_address: String(wallet_address),
          crypto_amount: body.amount,
        });
      } else {
        throw new Error(`Unsupported payment method: ${body.method}`);
      }
    } catch (error: any) {
        // Handle unexpected errors during processing
        await transitionPaymentState(payment.id, 'FAILED', {
            error_code: 'PROCESSING_ERROR',
            error_description: error.message || 'Internal processing error',
        });
        return errorResponse(res, 'PROCESSING_ERROR', error.message || 'Error processing payment', 500);
    }

    // 4. Update state based on bank result
    const newStatus = bankResult.authorized ? 'AUTHORIZED' : 'FAILED';
    activePaymentsInFlight.dec();
    paymentTimer({ method: body.method, status: newStatus });
    paymentAttemptsTotal.inc({ method: body.method, status: newStatus, currency: body.currency.toUpperCase() });

    if (bankResult.authorized) {
      revenueProcessedTotal.inc({ method: body.method, currency: body.currency.toUpperCase() }, body.amount);
    }
    
    await transitionPaymentState(payment.id, newStatus, {
      gateway_transaction_id: bankResult.gateway_transaction_id,
      error_code: bankResult.error_code || undefined,
      error_description: bankResult.error_description || undefined,
      method_details: bankResult.method_details,
    });

    // Fetch updated payment to return
    const updatedPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });

    const responsePayload = {
      success: true,
      data: updatedPayment,
    };

    // Store idempotency response if applicable
    if (body.idempotency_key) {
      await setIdempotentResponse(merchantId, body.idempotency_key, requestHash, responsePayload);
    }

    return res.status(201).json(responsePayload);
    
  } catch (err: any) {
    console.error('[Payment] Error creating payment:', err);
    return errorResponse(res, 'INTERNAL_ERROR', 'Internal server error while processing payment', 500);
  }
});

// ──────────────────────────────────────────────
// GET /v1/payments/:id — Fetch payment
// ──────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response) => {
  if (req.merchant!.isPublic) {
    return errorResponse(res, 'FORBIDDEN', 'Public keys cannot be used for this endpoint', 403);
  }

  const payment = await prisma.payment.findFirst({
    where: {
      id: req.params.id as string,
      merchant_id: req.merchant!.id,
    },
  });

  if (!payment) {
    return errorResponse(res, 'NOT_FOUND', 'Payment not found', 404);
  }

  return successResponse(res, payment);
});

// ──────────────────────────────────────────────
// POST /v1/payments/:id/capture — Capture authorized payment
// ──────────────────────────────────────────────
const capturePaymentSchema = z.object({
  amount: z.number().int().positive().optional(),
});

router.post('/:id/capture', async (req: Request, res: Response) => {
  if (req.merchant!.isPublic) {
    return errorResponse(res, 'FORBIDDEN', 'Public keys cannot be used for this endpoint', 403);
  }

  try {
    const payment = await prisma.payment.findFirst({
      where: {
        id: req.params.id as string,
        merchant_id: req.merchant!.id,
      },
    });

    if (!payment) {
      return errorResponse(res, 'NOT_FOUND', 'Payment not found', 404);
    }

    if (payment.status !== 'AUTHORIZED') {
      return errorResponse(res, 'BAD_REQUEST', `Payment cannot be captured from status: ${payment.status}`, 400);
    }

    // Optional: partial capture check
    if (req.body && req.body.amount) {
        const body = capturePaymentSchema.parse(req.body);
        if (body.amount && body.amount > payment.amount) {
            return errorResponse(res, 'BAD_REQUEST', 'Capture amount exceeds authorized amount', 400);
        }
        // If we allowed partial captures, we might update the payment amount here, 
        // but for simplicity we assume full capture or reject if amount doesn't match
        if (body.amount && body.amount !== payment.amount) {
            return errorResponse(res, 'BAD_REQUEST', 'Partial captures are not supported in this version', 400);
        }
    }

    // Transition to CAPTURED
    await transitionPaymentState(payment.id, 'CAPTURED');

    const updatedPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });

    return successResponse(res, updatedPayment);
  } catch (err: any) {
      if (err.name === 'ZodError') {
        const messages = err.errors.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ');
        return errorResponse(res, 'VALIDATION_ERROR', messages, 400);
      }
      console.error('[Payment] Error capturing payment:', err);
      return errorResponse(res, 'INTERNAL_ERROR', 'Internal server error while capturing payment', 500);
  }
});

// ──────────────────────────────────────────────
// POST /v1/payments/:id/refund — Initiate refund
// ──────────────────────────────────────────────
const refundPaymentSchema = z.object({
  amount: z.number().int().positive().optional(),
  reason: z.string().max(255).optional(),
});

router.post('/:id/refund', async (req: Request, res: Response) => {
  if (req.merchant!.isPublic) {
    return errorResponse(res, 'FORBIDDEN', 'Public keys cannot be used for this endpoint', 403);
  }

  try {
    const body = refundPaymentSchema.parse(req.body || {});

    const payment = await prisma.payment.findFirst({
      where: {
        id: req.params.id as string,
        merchant_id: req.merchant!.id,
      },
    });

    if (!payment) {
      return errorResponse(res, 'NOT_FOUND', 'Payment not found', 404);
    }

    const refundAmount = body.amount || payment.amount;

    try {
      const { refundId } = await processRefund(payment.id, refundAmount, body.reason);
      
      const refund = await prisma.refund.findUnique({
          where: { id: refundId }
      });
      return successResponse(res, refund, 201);
    } catch (e: any) {
        return errorResponse(res, 'BAD_REQUEST', e.message, 400);
    }

  } catch (err: any) {
    if (err.name === 'ZodError') {
      const messages = err.errors.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ');
      return errorResponse(res, 'VALIDATION_ERROR', messages, 400);
    }
    console.error('[Payment] Error refunding payment:', err);
    return errorResponse(res, 'INTERNAL_ERROR', 'Internal server error while refunding payment', 500);
  }
});

// ──────────────────────────────────────────────
// GET /v1/payments/:id/refunds — List refunds for payment
// ──────────────────────────────────────────────
router.get('/:id/refunds', async (req: Request, res: Response) => {
    if (req.merchant!.isPublic) {
        return errorResponse(res, 'FORBIDDEN', 'Public keys cannot be used for this endpoint', 403);
    }

    const payment = await prisma.payment.findFirst({
        where: {
          id: req.params.id as string,
          merchant_id: req.merchant!.id,
        },
    });
  
    if (!payment) {
        return errorResponse(res, 'NOT_FOUND', 'Payment not found', 404);
    }

    const refunds = await prisma.refund.findMany({
        where: { payment_id: payment.id },
        orderBy: { created_at: 'desc' }
    });

    return successResponse(res, refunds);
});


// ──────────────────────────────────────────────
// GET /v1/payments — List payments
// ──────────────────────────────────────────────
router.get('/', async (req: Request, res: Response) => {
  if (req.merchant!.isPublic) {
    return errorResponse(res, 'FORBIDDEN', 'Public keys cannot be used for this endpoint', 403);
  }

  const page = parseInt(req.query.page as string) || 1;
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const skip = (page - 1) * limit;

  const [payments, total] = await Promise.all([
    prisma.payment.findMany({
      where: { merchant_id: req.merchant!.id },
      orderBy: { created_at: 'desc' },
      skip,
      take: limit,
    }),
    prisma.payment.count({ where: { merchant_id: req.merchant!.id } }),
  ]);

  return successResponse(res, {
    items: payments,
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
  });
});


// ──────────────────────────────────────────────
// GET /v1/payments/:id/upi-intent — Get UPI intent string
// ──────────────────────────────────────────────
router.get('/:id/upi-intent', async (req: Request, res: Response) => {
  const payment = await prisma.payment.findFirst({
    where: {
      id: req.params.id as string,
      merchant_id: req.merchant!.id,
    },
    include: { merchant: true }
  });

  if (!payment) {
    return errorResponse(res, 'NOT_FOUND', 'Payment not found', 404);
  }
  if (payment.method !== 'UPI') {
    return errorResponse(res, 'BAD_REQUEST', 'Payment method is not UPI', 400);
  }

  // Format: upi://pay?pa={vpa}&pn={name}&am={amount}&tr={txn_id}&cu={currency}
  const pa = encodeURIComponent(`${payment.merchant_id.substring(0,8)}@nexuspay`);
  const pn = encodeURIComponent(payment.merchant.business_name);
  const am = (payment.amount / 100).toFixed(2);
  const tr = payment.id;
  const cu = payment.currency;

  const intentUrl = `upi://pay?pa=${pa}&pn=${pn}&am=${am}&tr=${tr}&cu=${cu}`;
  return successResponse(res, { intent_url: intentUrl });
});

// ──────────────────────────────────────────────
// GET /v1/payments/:id/qr — Get UPI QR Code image (PNG)
// ──────────────────────────────────────────────
router.get('/:id/qr', async (req: Request, res: Response) => {
  const payment = await prisma.payment.findFirst({
    where: {
      id: req.params.id as string,
      merchant_id: req.merchant!.id,
    },
    include: { merchant: true }
  });

  if (!payment) {
    return errorResponse(res, 'NOT_FOUND', 'Payment not found', 404);
  }
  if (payment.method !== 'UPI') {
    return errorResponse(res, 'BAD_REQUEST', 'Payment method is not UPI', 400);
  }

  const pa = encodeURIComponent(`${payment.merchant_id.substring(0,8)}@nexuspay`);
  const pn = encodeURIComponent(payment.merchant.business_name);
  const am = (payment.amount / 100).toFixed(2);
  const tr = payment.id;
  const cu = payment.currency;

  const intentUrl = `upi://pay?pa=${pa}&pn=${pn}&am=${am}&tr=${tr}&cu=${cu}`;

  try {
    const qrBuffer = await QRCode.toBuffer(intentUrl, {
      type: 'png',
      margin: 2,
      width: 300,
      color: {
        dark: '#000000FF',
        light: '#FFFFFFFF'
      }
    });

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Length', qrBuffer.length);
    return res.end(qrBuffer);
  } catch (error) {
    console.error('[Payment] Error generating QR code:', error);
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to generate QR code', 500);
  }
});

export default router;
