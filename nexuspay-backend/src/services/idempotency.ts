/**
 * Idempotency Service.
 * 
 * Ensures that duplicate payment requests with the same idempotency key
 * return the cached response instead of processing the payment twice.
 * Uses Redis for fast lookups with automatic TTL expiration.
 */

import redis from '../utils/redis';
import { sha256 } from '../utils/crypto';

const IDEMPOTENCY_TTL = 24 * 60 * 60; // 24 hours

/**
 * Check if an idempotency key already has a cached response.
 */
export async function getIdempotentResponse(
  merchantId: string,
  idempotencyKey: string,
  requestHash: string
): Promise<{ exists: boolean; response?: any; conflicting?: boolean }> {
  const redisKey = `idempotency:${merchantId}:${idempotencyKey}`;
  
  const cached = await redis.get(redisKey);
  if (!cached) {
    return { exists: false };
  }

  const parsed = JSON.parse(cached);
  
  // If same key but different request body, that's a conflict
  if (parsed.request_hash !== requestHash) {
    return { exists: true, conflicting: true };
  }

  return { exists: true, response: parsed.response };
}

/**
 * Store a response for an idempotency key.
 */
export async function setIdempotentResponse(
  merchantId: string,
  idempotencyKey: string,
  requestHash: string,
  response: any
): Promise<void> {
  const redisKey = `idempotency:${merchantId}:${idempotencyKey}`;
  
  await redis.setex(
    redisKey,
    IDEMPOTENCY_TTL,
    JSON.stringify({
      request_hash: requestHash,
      response,
      created_at: new Date().toISOString(),
    })
  );
}

/**
 * Generate a hash of the request body for idempotency comparison.
 */
export function hashRequest(body: any): string {
  return sha256(JSON.stringify(body));
}
