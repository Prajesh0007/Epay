import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from '../config';
import prisma from '../utils/prisma';
import { constantTimeCompare } from '../utils/crypto';
import { errorResponse } from '../utils/response';
import redis from '../utils/redis';

// Extend Express Request to include merchant
declare global {
  namespace Express {
    interface Request {
      merchant?: {
        id: string;
        business_name: string;
        email: string;
        api_key: string;
        status: string;
        isPublic?: boolean;
      };
    }
  }
}

/**
 * JWT Authentication for dashboard sessions.
 * Reads JWT from Authorization: Bearer <token> header.
 */
const authPromiseCache = new Map<string, Promise<any>>();
const verifiedTokenCache = new Map<string, any>();

export async function jwtAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return errorResponse(res, 'UNAUTHORIZED', 'Missing or invalid Authorization header', 401);
    }

    const token = authHeader.split(' ')[1];

    let decoded: any;
    if (verifiedTokenCache.has(token)) {
      decoded = verifiedTokenCache.get(token);
    } else {
      decoded = jwt.verify(token, config.jwt.secret) as { merchantId: string };
      verifiedTokenCache.set(token, decoded);
    }

    const cacheKey = `auth:merchant:${decoded.merchantId}`;
    let merchant: any = null;
    
    const memHit = verifiedTokenCache.get(cacheKey);
    if (memHit && memHit.expiresAt > Date.now()) {
      merchant = memHit.data;
    } else {
      const cachedMerchant = await redis.get(cacheKey);
      if (cachedMerchant) {
        merchant = JSON.parse(cachedMerchant);
        verifiedTokenCache.set(cacheKey, { data: merchant, expiresAt: Date.now() + 5000 });
      } else {
        // Coalesce DB lookups
        if (authPromiseCache.has(cacheKey)) {
          console.log(`[auth] Waiting for existing promise for ${cacheKey}`);
          merchant = await authPromiseCache.get(cacheKey);
        } else {
          console.log(`[auth] Creating new promise for ${cacheKey}`);
          const fetchPromise = (async () => {
            try {
              console.log(`[auth] Fetching from DB for ${cacheKey}`);
              const dbMerchant = await prisma.merchant.findUnique({
                where: { id: decoded.merchantId },
                select: { id: true, business_name: true, email: true, api_key: true, status: true },
              });
              console.log(`[auth] Fetched from DB for ${cacheKey}`);
              if (dbMerchant) {
                await redis.set(cacheKey, JSON.stringify(dbMerchant), 'EX', 300);
              }
              return dbMerchant;
            } catch (e) {
              console.error(`[auth] Error in fetchPromise:`, e);
              throw e;
            } finally {
              authPromiseCache.delete(cacheKey);
            }
          })();
          authPromiseCache.set(cacheKey, fetchPromise);
          merchant = await fetchPromise;
        }
      }
    }

    if (!merchant) {
      return errorResponse(res, 'UNAUTHORIZED', 'Merchant not found', 401);
    }

    if (merchant.status === 'SUSPENDED') {
      return errorResponse(res, 'ACCOUNT_SUSPENDED', 'Your account has been suspended', 403);
    }

    req.merchant = merchant;
    next();
  } catch (err) {
    return errorResponse(res, 'UNAUTHORIZED', 'Invalid or expired token', 401);
  }
}

/**
 * API Key + Secret Authentication for SDK/API requests.
 * Reads from Authorization: Basic base64(key:secret) header.
 * Uses constant-time comparison to prevent timing attacks.
 */
export async function apiKeyAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Basic ')) {
      return errorResponse(res, 'UNAUTHORIZED', 'Missing API key authentication', 401);
    }

    const base64Credentials = authHeader.split(' ')[1];
    const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
    const [apiKey, apiSecret] = credentials.split(':');

    if (!apiKey || apiSecret === undefined) {
      return errorResponse(res, 'UNAUTHORIZED', 'Invalid credentials format', 401);
    }

    const merchant = await prisma.merchant.findUnique({
      where: { api_key: apiKey },
      select: {
        id: true,
        business_name: true,
        email: true,
        api_key: true,
        api_secret_hash: true,
        status: true,
      },
    });

    if (!merchant) {
      return errorResponse(res, 'UNAUTHORIZED', 'Invalid API key', 401);
    }

    // If apiSecret is provided, validate it. If empty, it's a public key request.
    let isPublicRequest = false;
    if (apiSecret !== '') {
      const secretValid = await bcrypt.compare(apiSecret, merchant.api_secret_hash);
      if (!secretValid) {
        return errorResponse(res, 'UNAUTHORIZED', 'Invalid API secret', 401);
      }
    } else {
      isPublicRequest = true;
    }

    if (merchant.status === 'SUSPENDED') {
      return errorResponse(res, 'ACCOUNT_SUSPENDED', 'Your account has been suspended', 403);
    }

    req.merchant = {
      id: merchant.id,
      business_name: merchant.business_name,
      email: merchant.email,
      api_key: merchant.api_key,
      status: merchant.status,
      isPublic: isPublicRequest,
    };
    next();
  } catch (err) {
    return errorResponse(res, 'UNAUTHORIZED', 'Authentication failed', 401);
  }
}

/**
 * Combined auth — accepts either JWT or API key.
 * Dashboard uses JWT, SDK uses API key.
 */
export async function flexAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return errorResponse(res, 'UNAUTHORIZED', 'Missing Authorization header', 401);
  }

  if (authHeader.startsWith('Bearer ')) {
    return jwtAuth(req, res, next);
  } else if (authHeader.startsWith('Basic ')) {
    return apiKeyAuth(req, res, next);
  } else {
    return errorResponse(res, 'UNAUTHORIZED', 'Invalid authentication scheme', 401);
  }
}
