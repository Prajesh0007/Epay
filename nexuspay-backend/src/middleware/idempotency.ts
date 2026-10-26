import { Request, Response, NextFunction } from 'express';
import { PrismaClient } from '@prisma/client';
import crypto from 'node:crypto';

const prisma = new PrismaClient();

export const idempotencyMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  if (req.method !== 'POST' && req.method !== 'PATCH') {
    return next();
  }

  const idempotencyKey = req.header('Idempotency-Key');
  if (!idempotencyKey) {
    return next();
  }

  const merchantId = (req as any).merchant?.id;
  if (!merchantId) {
    return next(); // If not authenticated, let auth middleware handle it or fail later
  }

  // Hash the request body to ensure the payload hasn't changed
  const requestHash = crypto.createHash('sha256').update(JSON.stringify(req.body)).digest('hex');

  try {
    const existingRecord = await prisma.idempotencyKey.findUnique({
      where: {
        key_merchant_id: {
          key: idempotencyKey,
          merchant_id: merchantId
        }
      }
    });

    if (existingRecord) {
      if (existingRecord.request_hash !== requestHash) {
        return res.status(400).json({
          error: {
            code: 'IDEMPOTENCY_MISMATCH',
            message: 'Keys for idempotent requests can only be used with the same payload.'
          }
        });
      }
      
      // We have seen this request and processed it successfully before
      return res.status(200).json(existingRecord.response_payload);
    }

    // Intercept res.json to save the response before sending
    const originalJson = res.json;
    res.json = function (body) {
      // Only cache successful responses (2xx)
      if (res.statusCode >= 200 && res.statusCode < 300) {
        prisma.idempotencyKey.create({
          data: {
            key: idempotencyKey,
            merchant_id: merchantId,
            request_hash: requestHash,
            response_payload: body,
            expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours
          }
        }).catch(err => {
          console.error('[Idempotency] Failed to save key:', err);
        });
      }
      return originalJson.call(this, body);
    };

    next();
  } catch (error) {
    console.error('[Idempotency] Error checking key:', error);
    next();
  }
};
