import crypto from 'crypto';

/**
 * Generate a random API key (public identifier)
 */
export function generateApiKey(): string {
  return `key_${crypto.randomBytes(24).toString('hex')}`;
}

/**
 * Generate a random API secret (shown once to merchant)
 */
export function generateApiSecret(): string {
  return `secret_${crypto.randomBytes(32).toString('hex')}`;
}

/**
 * Generate a webhook secret for HMAC signing
 */
export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(32).toString('hex')}`;
}

/**
 * Generate a unique gateway transaction ID
 */
export function generateGatewayTransactionId(): string {
  return `gtxn_${crypto.randomBytes(16).toString('hex')}`;
}

/**
 * Generate a payment token (for tokenizing card/UPI details)
 */
export function generatePaymentToken(): string {
  return `tok_${crypto.randomBytes(20).toString('hex')}`;
}

/**
 * HMAC-SHA256 sign a payload
 */
export function hmacSign(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

/**
 * Constant-time string comparison to prevent timing attacks.
 * Critical for comparing API secrets and webhook signatures.
 */
export function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    // Still do a comparison to keep timing consistent
    crypto.timingSafeEqual(Buffer.from(a), Buffer.from(a));
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * Hash a string using SHA256 (for request hashing in idempotency)
 */
export function sha256(data: string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}
