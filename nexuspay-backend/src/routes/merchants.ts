import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import prisma from '../utils/prisma';
import { config } from '../config';
import { generateApiKey, generateApiSecret, generateWebhookSecret } from '../utils/crypto';
import { successResponse, errorResponse } from '../utils/response';
import { jwtAuth, flexAuth } from '../middleware/auth';
import redis from '../utils/redis';

const router = Router();

// ──────────────────────────────────────────────
// POST /v1/merchants/signup
// ──────────────────────────────────────────────
const signupSchema = z.object({
  business_name: z.string().min(2).max(200),
  email: z.string().email(),
  password: z.string().min(8),
  webhook_url: z.string().url().optional(),
});

router.post('/signup', async (req: Request, res: Response) => {
  try {
    const body = signupSchema.parse(req.body);

    // Check if email already exists
    const existing = await prisma.merchant.findUnique({ where: { email: body.email } });
    if (existing) {
      return errorResponse(res, 'CONFLICT', 'A merchant with this email already exists', 409);
    }

    const apiKey = generateApiKey();
    const apiSecret = generateApiSecret();
    const webhookSecret = generateWebhookSecret();
    const passwordHash = await bcrypt.hash(body.password, 12);
    const apiSecretHash = await bcrypt.hash(apiSecret, 12);

    const merchant = await prisma.merchant.create({
      data: {
        business_name: body.business_name,
        email: body.email,
        password_hash: passwordHash,
        api_key: apiKey,
        api_secret_hash: apiSecretHash,
        webhook_url: body.webhook_url || null,
        webhook_secret: webhookSecret,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        business_name: true,
        email: true,
        api_key: true,
        webhook_url: true,
        status: true,
        created_at: true,
      },
    });

    // Generate JWT token
    const token = jwt.sign({ merchantId: merchant.id }, config.jwt.secret, {
      expiresIn: config.jwt.expiresIn as any,
    });

    return successResponse(res, {
      merchant,
      api_key: apiKey,
      api_secret: apiSecret, // Shown ONCE — merchant must save this
      webhook_secret: webhookSecret,
      token,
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
// POST /v1/merchants/login
// ──────────────────────────────────────────────
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post('/login', async (req: Request, res: Response) => {
  try {
    const body = loginSchema.parse(req.body);

    const merchant = await prisma.merchant.findUnique({
      where: { email: body.email },
    });

    if (!merchant) {
      return errorResponse(res, 'UNAUTHORIZED', 'Invalid email or password', 401);
    }

    const passwordValid = await bcrypt.compare(body.password, merchant.password_hash);
    if (!passwordValid) {
      return errorResponse(res, 'UNAUTHORIZED', 'Invalid email or password', 401);
    }

    if (merchant.status === 'SUSPENDED') {
      return errorResponse(res, 'ACCOUNT_SUSPENDED', 'Your account has been suspended', 403);
    }

    const token = jwt.sign({ merchantId: merchant.id }, config.jwt.secret, {
      expiresIn: config.jwt.expiresIn as any,
    });

    return successResponse(res, {
      merchant: {
        id: merchant.id,
        business_name: merchant.business_name,
        email: merchant.email,
        api_key: merchant.api_key,
        status: merchant.status,
      },
      token,
    });
  } catch (err: any) {
    if (err.name === 'ZodError') {
      const messages = err.errors.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ');
      return errorResponse(res, 'VALIDATION_ERROR', messages, 400);
    }
    throw err;
  }
});

// ──────────────────────────────────────────────
// GET /v1/merchants/me
// ──────────────────────────────────────────────
router.get('/me', flexAuth, async (req: Request, res: Response) => {
  const merchant = await prisma.merchant.findUnique({
    where: { id: req.merchant!.id },
    select: {
      id: true,
      business_name: true,
      email: true,
      api_key: true,
      webhook_url: true,
      status: true,
      created_at: true,
      _count: {
        select: {
          orders: true,
          payments: true,
          customers: true,
        },
      },
    },
  });

  return successResponse(res, merchant);
});

// ──────────────────────────────────────────────
// POST /v1/merchants/api-key/regenerate
// ──────────────────────────────────────────────
router.post('/api-key/regenerate', jwtAuth, async (req: Request, res: Response) => {
  const newApiKey = generateApiKey();
  const newApiSecret = generateApiSecret();
  const newApiSecretHash = await bcrypt.hash(newApiSecret, 12);

  await prisma.merchant.update({
    where: { id: req.merchant!.id },
    data: {
      api_key: newApiKey,
      api_secret_hash: newApiSecretHash,
    },
  });

  return successResponse(res, {
    api_key: newApiKey,
    api_secret: newApiSecret, // shown ONCE
    message: 'API credentials regenerated. Save the secret — it will not be shown again.',
  });
});

// ──────────────────────────────────────────────
// GET /v1/merchants/stats
// ──────────────────────────────────────────────
const statsPromiseCache = new Map<string, Promise<any>>();
const memoryCache = new Map<string, { data: string, expiresAt: number }>();

router.get('/stats', jwtAuth, async (req: Request, res: Response) => {
  const merchantId = req.merchant!.id;
  const cacheKey = `stats:${merchantId}`;
  const now = Date.now();

  // L1: Memory Cache (ultra-fast)
  const memHit = memoryCache.get(cacheKey);
  if (memHit && memHit.expiresAt > now) {
    res.set('Content-Type', 'application/json');
    return res.send(`{"success":true,"data":${memHit.data}}`);
  }

  // L2: Redis Cache
  const cached = await redis.get(cacheKey);
  if (cached) {
    memoryCache.set(cacheKey, { data: cached, expiresAt: now + 5000 }); // cache in memory for 5s
    res.set('Content-Type', 'application/json');
    return res.send(`{"success":true,"data":${cached}}`);
  }

  // Coalesce DB queries
  if (statsPromiseCache.has(cacheKey)) {
    try {
      console.log(`[stats] Waiting for existing stats promise`);
      const responseDataStr = await statsPromiseCache.get(cacheKey);
      res.set('Content-Type', 'application/json');
      return res.send(`{"success":true,"data":${responseDataStr}}`);
    } catch (e) {
      return errorResponse(res, 'INTERNAL_ERROR', 'Failed to fetch stats', 500);
    }
  }

  console.log(`[stats] Creating new stats promise`);
  const fetchStatsPromise = (async () => {
    try {
      console.log(`[stats] Fetching stats from DB`);
      
      const paymentStats = await prisma.payment.groupBy({
        by: ['status'],
        where: { merchant_id: merchantId },
        _sum: { amount: true },
        _count: { id: true },
      });

      let totalVolume = 0;
      let pendingVolume = 0;
      let successCount = 0;
      let failedCount = 0;
      let pendingCount = 0;
      let totalPayments = 0;

      paymentStats.forEach(stat => {
        const amount = stat._sum.amount || 0;
        const count = stat._count.id || 0;
        totalPayments += count;
        
        if (stat.status === 'CAPTURED' || stat.status === 'SETTLED' || stat.status === 'AUTHORIZED') {
          totalVolume += amount;
          successCount += count;
        } else if (stat.status === 'CREATED') {
          pendingVolume += amount;
          pendingCount += count;
        } else if (stat.status === 'FAILED') {
          failedCount += count;
        }
      });

      const successRate = totalPayments > 0 ? (successCount / totalPayments) * 100 : 0;

      const eightDaysAgo = new Date();
      eightDaysAgo.setDate(eightDaysAgo.getDate() - 8);
      
      const recentPayments = await prisma.payment.findMany({
        where: { 
          merchant_id: merchantId,
          created_at: { gte: eightDaysAgo }
        },
        select: { amount: true, created_at: true },
      });

      const trends: number[] = Array(8).fill(0);
      const now = new Date();
      
      recentPayments.forEach((p: any) => {
        const diffTime = Math.abs(now.getTime() - new Date(p.created_at).getTime());
        const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
        if (diffDays < 8) {
          trends[7 - diffDays] += p.amount;
        }
      });

      const disputeStats = await prisma.dispute.groupBy({
        by: ['status'],
        where: { merchant_id: merchantId },
        _sum: { amount: true },
        _count: { id: true },
      });

      let reservedVolume = 0;
      let totalWonVolume = 0;
      let totalLostVolume = 0;
      let needsResponseCount = 0;
      let underReviewCount = 0;

      disputeStats.forEach(stat => {
        const amount = stat._sum.amount || 0;
        const count = stat._count.id || 0;
        
        if (stat.status === 'NEEDS_RESPONSE' || stat.status === 'UNDER_REVIEW') {
          reservedVolume += amount;
        }
        if (stat.status === 'WON') totalWonVolume += amount;
        if (stat.status === 'LOST') totalLostVolume += amount;
        if (stat.status === 'NEEDS_RESPONSE') needsResponseCount += count;
        if (stat.status === 'UNDER_REVIEW') underReviewCount += count;
      });

      const logStats = await prisma.apiLog.aggregate({
        where: { merchant_id: merchantId },
        _avg: { duration_ms: true },
        _count: { id: true },
      });

      const errorLogsCount = await prisma.apiLog.count({
        where: { merchant_id: merchantId, status: { gte: 400 } }
      });

      const totalLogs = logStats._count.id || 0;
      const avgLatency = logStats._avg.duration_ms ? Math.round(logStats._avg.duration_ms) : 0;
      const errorRate = totalLogs > 0 ? (errorLogsCount / totalLogs) * 100 : 0;

      const counts = await prisma.merchant.findUnique({
        where: { id: merchantId },
        select: {
          _count: {
            select: {
              orders: true,
              payments: true,
              customers: true,
            },
          },
        },
      });

      const recentPaymentsList = await prisma.payment.findMany({
        where: { merchant_id: merchantId },
        take: 10,
        orderBy: { created_at: 'desc' }
      });

      const responseData = {
        totalVolume,
        pendingVolume,
        reservedVolume,
        successRate,
        failedPaymentsCount: failedCount,
        pendingOrdersCount: pendingCount,
        ordersCount: counts?._count.orders || 0,
        paymentsCount: counts?._count.payments || 0,
        avgLatency,
        systemHealth: {
          totalRequests: totalLogs,
          errorRate,
        },
        paymentTrends: trends,
        disputes: {
          needsResponseCount,
          underReviewCount,
          totalWonVolume,
          totalLostVolume
        },
        recentPayments: recentPaymentsList,
      };

      const jsonStr = JSON.stringify(responseData);
      await redis.set(cacheKey, jsonStr, 'EX', 60);
      return jsonStr;
    } finally {
      statsPromiseCache.delete(cacheKey);
    }
  })();

  statsPromiseCache.set(cacheKey, fetchStatsPromise);
  
  try {
    const dataStr = await fetchStatsPromise;
    res.set('Content-Type', 'application/json');
    return res.send(`{"success":true,"data":${dataStr}}`);
  } catch (error) {
    console.error('[stats] Error fetching stats:', error);
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to fetch stats', 500);
  }
});

// ──────────────────────────────────────────────
// GET /v1/merchants/settlements — Fetch settlements
// ──────────────────────────────────────────────
router.get('/settlements', jwtAuth, async (req: Request, res: Response) => {
  try {
    const settlements = await prisma.settlement.findMany({
      where: { merchant_id: req.merchant!.id },
      orderBy: { created_at: 'desc' },
    });
    return successResponse(res, settlements);
  } catch (err: any) {
    return errorResponse(res, 'INTERNAL_ERROR', err.message, 500);
  }
});

// ──────────────────────────────────────────────
// POST /v1/merchants/settlements/trigger — Run settlement job
// ──────────────────────────────────────────────
router.post('/settlements/trigger', jwtAuth, async (req: Request, res: Response) => {
  try {
    const { runSettlement } = await import('../jobs/settlement');
    await runSettlement();
    return successResponse(res, { message: 'Settlement run successfully' });
  } catch (err: any) {
    return errorResponse(res, 'INTERNAL_ERROR', err.message, 500);
  }
});

export default router;
