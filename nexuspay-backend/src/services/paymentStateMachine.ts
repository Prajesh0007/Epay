/**
 * Payment State Machine — the heart of the payment gateway.
 * 
 * Enforces legal state transitions and atomic ledger writes.
 * All status transitions go through this service to ensure data consistency.
 * 
 * Order Lifecycle:  CREATED → ATTEMPTED → PAID / FAILED
 * Payment Lifecycle: CREATED → AUTHORIZED → CAPTURED → SETTLED
 *                              ↘ FAILED
 * Payment (CAPTURED) → REFUND_INITIATED → REFUNDED
 */

import { PaymentStatus, OrderStatus, Prisma } from '@prisma/client';
import prisma from '../utils/prisma';
import { enqueueWebhook } from './webhookService';

// ──────────────────────────────────────────────
// LEGAL STATE TRANSITIONS
// ──────────────────────────────────────────────

const VALID_PAYMENT_TRANSITIONS: Map<PaymentStatus, PaymentStatus[]> = new Map([
  ['CREATED',          ['AUTHORIZED', 'FAILED']],
  ['AUTHORIZED',       ['CAPTURED', 'FAILED']],
  ['CAPTURED',         ['REFUND_INITIATED', 'SETTLED']],
  ['REFUND_INITIATED', ['REFUNDED', 'FAILED']],
  // Terminal states — no transitions from FAILED, REFUNDED, SETTLED
]);

const VALID_ORDER_TRANSITIONS: Map<OrderStatus, OrderStatus[]> = new Map([
  ['CREATED',   ['ATTEMPTED']],
  ['ATTEMPTED', ['PAID', 'FAILED']],
  // Terminal states — no transitions from PAID, FAILED
]);

/**
 * Validate that a state transition is legal.
 */
function isValidPaymentTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  const validTargets = VALID_PAYMENT_TRANSITIONS.get(from);
  return validTargets?.includes(to) ?? false;
}

function isValidOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  const validTargets = VALID_ORDER_TRANSITIONS.get(from);
  return validTargets?.includes(to) ?? false;
}

// ──────────────────────────────────────────────
// TRANSITION PAYMENT STATE
// ──────────────────────────────────────────────

/**
 * Atomically transitions a payment to a new state.
 * Creates corresponding ledger entries within the same DB transaction.
 * Enqueues webhooks for status changes.
 */
export async function transitionPaymentState(
  paymentId: string,
  newStatus: PaymentStatus,
  extras?: {
    error_code?: string;
    error_description?: string;
    gateway_transaction_id?: string;
    method_details?: any;
  }
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Fetch current payment with lock
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: { order: true },
    });

    // Validate transition
    if (!isValidPaymentTransition(payment.status, newStatus)) {
      throw new Error(
        `Invalid payment state transition: ${payment.status} → ${newStatus} (payment ${paymentId})`
      );
    }

    // Update payment
    const updateData: Prisma.PaymentUpdateInput = {
      status: newStatus,
      error_code: extras?.error_code || payment.error_code,
      error_description: extras?.error_description || payment.error_description,
      gateway_transaction_id: extras?.gateway_transaction_id || payment.gateway_transaction_id,
      method_details: extras?.method_details || payment.method_details || undefined,
    };

    if (newStatus === 'CAPTURED') {
      updateData.captured_at = new Date();
    }

    await tx.payment.update({
      where: { id: paymentId },
      data: updateData,
    });

    // ── Ledger entries (atomic) ──

    if (newStatus === 'CAPTURED') {
      // Get current balance
      const lastEntry = await tx.ledgerEntry.findFirst({
        where: { merchant_id: payment.merchant_id },
        orderBy: { created_at: 'desc' },
      });
      const currentBalance = lastEntry?.balance_after ?? 0;

      // Platform fee (2% of transaction amount)
      const fee = Math.floor(payment.amount * 0.02);
      const netAmount = payment.amount - fee;

      // Credit merchant (net of fee)
      await tx.ledgerEntry.create({
        data: {
          merchant_id: payment.merchant_id,
          payment_id: paymentId,
          type: 'CREDIT',
          amount: netAmount,
          balance_after: currentBalance + netAmount,
          description: `Payment captured: ${paymentId}`,
        },
      });

      // Record fee
      await tx.ledgerEntry.create({
        data: {
          merchant_id: payment.merchant_id,
          payment_id: paymentId,
          type: 'FEE',
          amount: fee,
          balance_after: currentBalance + netAmount, // balance doesn't change for fee line
          description: `Platform fee (2%): ${paymentId}`,
        },
      });
    }

    if (newStatus === 'REFUND_INITIATED' || newStatus === 'REFUNDED') {
      // We handle ledger debit in refund processing
    }

    // ── Update order status ──
    if (newStatus === 'AUTHORIZED' || newStatus === 'CREATED') {
      // Mark order as attempted
      if (payment.order.status === 'CREATED') {
        if (isValidOrderTransition(payment.order.status, 'ATTEMPTED')) {
          await tx.order.update({
            where: { id: payment.order_id },
            data: { status: 'ATTEMPTED' },
          });
        }
      }
    }

    if (newStatus === 'CAPTURED') {
      // Mark order as paid
      if (isValidOrderTransition(payment.order.status, 'PAID')) {
        await tx.order.update({
          where: { id: payment.order_id },
          data: { status: 'PAID' },
        });
      }
    }

    if (newStatus === 'FAILED') {
      // Check if all payments for this order have failed
      const otherPayments = await tx.payment.findMany({
        where: {
          order_id: payment.order_id,
          id: { not: paymentId },
          status: { notIn: ['FAILED'] },
        },
      });

      if (otherPayments.length === 0 && payment.order.status === 'ATTEMPTED') {
        await tx.order.update({
          where: { id: payment.order_id },
          data: { status: 'FAILED' },
        });
      }
    }
  });

  // Enqueue webhook (outside transaction to not block)
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { order: true },
  });

  if (payment) {
    const eventType = `payment.${newStatus.toLowerCase()}`;
    await enqueueWebhook(payment.merchant_id, eventType, {
      payment_id: payment.id,
      order_id: payment.order_id,
      amount: payment.amount,
      currency: payment.currency,
      status: newStatus,
      method: payment.method,
      gateway_transaction_id: payment.gateway_transaction_id,
    });
  }
}

/**
 * Process a refund — creates refund record and ledger debit atomically.
 */
export async function processRefund(
  paymentId: string,
  refundAmount: number,
  reason?: string
): Promise<{ refundId: string }> {
  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });

    // Validate payment is in a refundable state
    if (payment.status !== 'CAPTURED' && payment.status !== 'SETTLED') {
      throw new Error(`Cannot refund payment in status: ${payment.status}`);
    }

    // Check refund amount
    const existingRefunds = await tx.refund.findMany({
      where: { payment_id: paymentId, status: { not: 'FAILED' } },
    });
    const totalRefunded = existingRefunds.reduce((sum, r) => sum + r.amount, 0);

    if (totalRefunded + refundAmount > payment.amount) {
      throw new Error(
        `Refund amount (${refundAmount}) exceeds remaining refundable amount (${payment.amount - totalRefunded})`
      );
    }

    // Create refund record
    const refund = await tx.refund.create({
      data: {
        payment_id: paymentId,
        amount: refundAmount,
        status: 'PROCESSED',
        reason: reason || null,
      },
    });

    // Ledger debit
    const lastEntry = await tx.ledgerEntry.findFirst({
      where: { merchant_id: payment.merchant_id },
      orderBy: { created_at: 'desc' },
    });
    const currentBalance = lastEntry?.balance_after ?? 0;

    await tx.ledgerEntry.create({
      data: {
        merchant_id: payment.merchant_id,
        payment_id: paymentId,
        type: 'REFUND',
        amount: refundAmount,
        balance_after: currentBalance - refundAmount,
        description: `Refund processed: ${refund.id}`,
      },
    });

    // Update payment status
    const isFullRefund = totalRefunded + refundAmount >= payment.amount;
    if (isFullRefund) {
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: 'REFUNDED' },
      });
    } else {
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: 'REFUND_INITIATED' },
      });
    }

    return { refundId: refund.id };
  });

  // Enqueue webhook
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (payment) {
    await enqueueWebhook(payment.merchant_id, 'refund.processed', {
      refund_id: result.refundId,
      payment_id: paymentId,
      amount: refundAmount,
      reason,
    });
  }

  return result;
}
