import { Router, Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma';
import { flexAuth } from '../middleware/auth';
import { successResponse, errorResponse } from '../utils/response';

const router = Router();

// All order routes require authentication
router.use(flexAuth);

// ──────────────────────────────────────────────
// POST /v1/orders — Create an order
// ──────────────────────────────────────────────
const createOrderSchema = z.object({
  amount: z.number().int().positive().min(100), // minimum 1 INR (100 paise)
  currency: z.string().length(3).default('INR'),
  receipt_id: z.string().max(40).optional(),
  notes: z.record(z.string()).optional(),
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const body = createOrderSchema.parse(req.body);

    const order = await prisma.order.create({
      data: {
        merchant_id: req.merchant!.id,
        amount: body.amount,
        currency: body.currency.toUpperCase(),
        receipt_id: body.receipt_id || null,
        notes: body.notes,
        status: 'CREATED',
      },
    });

    return successResponse(res, {
      id: order.id,
      amount: order.amount,
      currency: order.currency,
      status: order.status,
      receipt_id: order.receipt_id,
      notes: order.notes,
      created_at: order.created_at,
    }, 201);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      const messages = err.errors.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ');
      return errorResponse(res, 'VALIDATION_ERROR', messages, 400);
    }
    throw err;
  }
});

// ──────────────────────────────────────────────
// GET /v1/orders/:id — Fetch order with payments
// ──────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response) => {
  const order = await prisma.order.findFirst({
    where: {
      id: req.params.id as string,
      merchant_id: req.merchant!.id,
    },
    include: {
      payments: {
        select: {
          id: true,
          amount: true,
          currency: true,
          method: true,
          method_details: true,
          status: true,
          gateway_transaction_id: true,
          error_code: true,
          error_description: true,
          created_at: true,
        },
        orderBy: { created_at: 'desc' },
      },
    },
  });

  if (!order) {
    return errorResponse(res, 'NOT_FOUND', 'Order not found', 404);
  }

  return successResponse(res, order);
});

// ──────────────────────────────────────────────
// GET /v1/orders — List orders
// ──────────────────────────────────────────────
router.get('/', async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const skip = (page - 1) * limit;

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where: { merchant_id: req.merchant!.id },
      orderBy: { created_at: 'desc' },
      skip,
      take: limit,
      include: {
        _count: { select: { payments: true } },
      },
    }),
    prisma.order.count({ where: { merchant_id: req.merchant!.id } }),
  ]);

  return successResponse(res, {
    items: orders,
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
  });
});

export default router;
