import { Request, Response, NextFunction } from 'express';
import redis from '../utils/redis';
import { config } from '../config';
import { errorResponse } from '../utils/response';

/**
 * Redis sliding window rate limiter per API key.
 * Limits requests within a time window.
 */
export async function rateLimiter(req: Request, res: Response, next: NextFunction) {
  try {
    const identifier = req.merchant?.api_key || req.ip || 'anonymous';
    const key = `rate_limit:${identifier}`;
    const now = Date.now();
    const windowMs = config.rateLimit.windowMs;
    const maxRequests = config.rateLimit.maxRequests;
    const expireSeconds = Math.ceil(windowMs / 1000);

    // Bypass for load testing if maxRequests is extremely high
    if (maxRequests > 100000) {
      return next();
    }

    const multi = redis.multi();
    multi.zremrangebyscore(key, 0, now - windowMs);
    multi.zcard(key);
    multi.zadd(key, now, `${now}:${Math.random()}`);
    multi.expire(key, expireSeconds);

    const results = await multi.exec();
    if (!results) {
      throw new Error('Redis multi failed');
    }

    const currentCount = results[1][1] as number;

    if (currentCount >= maxRequests) {
      res.set('Retry-After', String(expireSeconds));
      return errorResponse(
        res,
        'RATE_LIMIT_EXCEEDED',
        `Rate limit exceeded. Max ${maxRequests} requests per ${expireSeconds}s.`,
        429
      );
    }

    // Set rate limit headers
    res.set('X-RateLimit-Limit', String(maxRequests));
    res.set('X-RateLimit-Remaining', String(maxRequests - currentCount - 1));

    next();
  } catch (err) {
    // If Redis is down, allow the request through (fail-open)
    console.error('[RateLimiter] Redis error, allowing request:', err);
    next();
  }
}
