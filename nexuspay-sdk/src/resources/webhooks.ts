import crypto from "crypto";

export class Webhooks {
  constructor(private webhookSecret?: string) {}

  /**
   * Verify a webhook payload signature using constant-time comparison.
   *
   * @param payload The raw stringified JSON payload received from NexusPay
   * @param signature The signature from the X-NexusPay-Signature header
   */
  verifySignature(payload: string, signature: string): boolean {
    if (!this.webhookSecret || !/^[a-f0-9]{64}$/.test(signature)) return false;
    const expectedSignature = crypto
      .createHmac("sha256", this.webhookSecret)
      .update(payload)
      .digest("hex");

    return crypto.timingSafeEqual(
      Buffer.from(expectedSignature),
      Buffer.from(signature),
    );
  }
}
