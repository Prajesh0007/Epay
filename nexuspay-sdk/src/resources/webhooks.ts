import crypto from 'crypto';

export class Webhooks {
  constructor(private keySecret: string) {}

  /**
   * Verify a webhook payload signature using constant-time comparison.
   * 
   * @param payload The raw stringified JSON payload received from NexusPay
   * @param signature The signature from the X-NexusPay-Signature header
   */
  verifySignature(payload: string, signature: string): boolean {
    const expectedSignature = crypto.createHmac('sha256', this.keySecret).update(payload).digest('hex');
    
    if (expectedSignature.length !== signature.length) {
      crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(expectedSignature));
      return false;
    }
    
    return crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(signature));
  }
}
