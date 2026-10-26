import { Router, Request, Response } from 'express';
import prisma from '../utils/prisma';
import { flexAuth } from '../middleware/auth';
import { successResponse, errorResponse } from '../utils/response';

const router = Router();
router.use(flexAuth);

router.get('/', async (req: Request, res: Response) => {
  try {
    const merchantId = req.merchant!.id;
    const [disputes, refunds] = await Promise.all([
      prisma.dispute.findMany({
        where: { merchant_id: merchantId },
        orderBy: { created_at: 'desc' },
      }),
      prisma.refund.findMany({
        where: { payment: { merchant_id: merchantId } },
        orderBy: { created_at: 'desc' },
        include: { payment: true }
      })
    ]);

    const combined = [
      ...disputes.map((d: any) => ({
        id: d.id,
        chargeId: d.payment_id,
        amount: d.amount,
        currency: d.currency,
        status: d.status,
        reason: d.reason,
        description: 'No description',
        due: d.due_date ? d.due_date.toISOString() : '--',
        isRefund: false,
        created_at: d.created_at,
      })),
      ...refunds.map((r: any) => ({
        id: r.id,
        chargeId: r.payment_id,
        amount: -r.amount,
        currency: r.payment.currency,
        status: r.status === 'PROCESSED' ? 'Processed' : r.status,
        reason: r.reason || 'Customer Request',
        description: 'Refund',
        due: '--',
        isRefund: true,
        created_at: r.created_at,
      }))
    ].sort((a, b) => b.created_at.getTime() - a.created_at.getTime());

    return successResponse(res, combined);
  } catch (err: any) {
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to fetch disputes and refunds', 500);
  }
});

export default router;
