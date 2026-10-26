import { Router, Request, Response } from 'express';
import prisma from '../utils/prisma';
import { flexAuth, jwtAuth } from '../middleware/auth';
import { successResponse, errorResponse } from '../utils/response';
import { enqueueWebhook } from '../services/webhookService';

const router = Router();

// ──────────────────────────────────────────────
// GET /v1/webhooks/events — List webhook delivery logs
// ──────────────────────────────────────────────
router.get('/events', jwtAuth, async (req: Request, res: Response) => {
  const page = parseInt(req.query.page as string) || 1;
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const skip = (page - 1) * limit;

  const [events, total] = await Promise.all([
    prisma.webhookEvent.findMany({
      where: { merchant_id: req.merchant!.id },
      orderBy: { created_at: 'desc' },
      skip,
      take: limit,
    }),
    prisma.webhookEvent.count({ where: { merchant_id: req.merchant!.id } }),
  ]);

  return successResponse(res, {
    items: events,
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
  });
});

// ──────────────────────────────────────────────
// POST /v1/webhooks/test — Send test webhook
// ──────────────────────────────────────────────
router.post('/test', flexAuth, async (req: Request, res: Response) => {
  try {
    const merchant = await prisma.merchant.findUnique({
      where: { id: req.merchant!.id },
      select: { webhook_url: true },
    });

    if (!merchant?.webhook_url) {
      return errorResponse(res, 'BAD_REQUEST', 'No webhook URL configured', 400);
    }

    const eventId = await enqueueWebhook(req.merchant!.id, 'webhook.test', {
      message: 'This is a test webhook from NexusPay',
      timestamp: new Date().toISOString(),
    });

    return successResponse(res, {
      message: 'Test webhook enqueued',
      event_id: eventId,
    }, 202);
  } catch (error: any) {
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to enqueue test webhook', 500);
  }
});

// ──────────────────────────────────────────────
// POST /v1/webhooks/events/:id/retry — Manual retry
// ──────────────────────────────────────────────
router.post('/events/:id/retry', jwtAuth, async (req: Request, res: Response) => {
  try {
    const event = await prisma.webhookEvent.findFirst({
      where: {
        id: req.params.id as string,
        merchant_id: req.merchant!.id,
      },
    });

    if (!event) {
      return errorResponse(res, 'NOT_FOUND', 'Webhook event not found', 404);
    }

    if (event.delivery_status === 'DELIVERED') {
      return errorResponse(res, 'BAD_REQUEST', 'Webhook already delivered successfully', 400);
    }

    // Reset status and enqueue again
    await prisma.webhookEvent.update({
      where: { id: event.id },
      data: {
        delivery_status: 'PENDING',
        next_retry_at: new Date(),
      },
    });

    const merchant = await prisma.merchant.findUnique({
      where: { id: req.merchant!.id },
      select: { webhook_url: true, webhook_secret: true },
    });

    if (merchant?.webhook_url) {
        import('../utils/redis').then((redisModule) => {
            const redis = redisModule.default;
            redis.rpush(
                'webhook:delivery_queue',
                JSON.stringify({
                  event_id: event.id,
                  merchant_id: event.merchant_id,
                  webhook_url: merchant.webhook_url,
                  webhook_secret: merchant.webhook_secret,
                })
            ).catch(console.error);
        });
    }

    return successResponse(res, { message: 'Webhook retry scheduled' }, 202);
  } catch (error: any) {
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to retry webhook', 500);
  }
});

export default router;
