import { Router, Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma';
import { flexAuth } from '../middleware/auth';
import { successResponse, errorResponse } from '../utils/response';

const router = Router();
router.use(flexAuth);

router.get('/', async (req: Request, res: Response) => {
  try {
    const merchantId = req.merchant!.id;
    const subscriptions = await prisma.subscription.findMany({
      where: { merchant_id: merchantId },
      orderBy: { created_at: 'desc' },
    });
    return successResponse(res, subscriptions);
  } catch (err: any) {
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to fetch subscriptions', 500);
  }
});

const createSubscriptionSchema = z.object({
  plan_name: z.string().min(1),
  amount: z.number().positive(),
  currency: z.string().default('USD'),
  interval: z.string().default('Monthly'),
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const merchantId = req.merchant!.id;
    const body = createSubscriptionSchema.parse(req.body);
    
    // Simulate current_period_end as 1 interval from now
    const currentPeriodEnd = new Date();
    if (body.interval.toLowerCase() === 'annually') {
      currentPeriodEnd.setFullYear(currentPeriodEnd.getFullYear() + 1);
    } else {
      currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + 1);
    }

    const subscription = await prisma.subscription.create({
      data: {
        merchant_id: merchantId,
        plan_name: body.plan_name,
        amount: body.amount,
        currency: body.currency,
        interval: body.interval,
        current_period_end: currentPeriodEnd,
        status: 'ACTIVE',
      },
    });

    return successResponse(res, subscription, 201);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      return errorResponse(res, 'VALIDATION_ERROR', err.errors.map((e: any) => e.message).join(','), 400);
    }
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to create subscription', 500);
  }
});

router.post('/:id/cancel', async (req: Request, res: Response) => {
  try {
    const merchantId = req.merchant!.id;
    const subscription = await prisma.subscription.findFirst({
      where: { id: req.params.id as string, merchant_id: merchantId },
    });

    if (!subscription) {
      return errorResponse(res, 'NOT_FOUND', 'Subscription not found', 404);
    }

    if (subscription.status === 'CANCELED') {
      return errorResponse(res, 'BAD_REQUEST', 'Subscription is already canceled', 400);
    }

    const updated = await prisma.subscription.update({
      where: { id: subscription.id },
      data: { status: 'CANCELED' },
    });

    return successResponse(res, updated);
  } catch (err: any) {
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to cancel subscription', 500);
  }
});

export default router;
