import { createHmac, timingSafeEqual } from "crypto";
import { SignatureError } from "../errors";

export interface WebhookEvent<T = any> {
  /** Stays the same when a delivery is repeated. Skip ids you have already handled. */
  id: string;
  type: string;
  created_at: string;
  data: T;
}

const same = (secret: string, data: string | Buffer, sent: string) =>
  /^[a-f0-9]{64}$/.test(sent) &&
  timingSafeEqual(
    createHmac("sha256", secret).update(data).digest(),
    Buffer.from(sent, "hex"),
  );

/**
 * Check a webhook and return its event.
 *
 * @param payload The raw request body, before any JSON parsing
 * @param header The NexusPay-Signature header
 * @param secret The signing secret shown when you added the endpoint
 * @param tolerance How many seconds old a delivery may be
 */
export function constructEvent<T = any>(
  payload: string | Buffer,
  header: string | string[] | undefined,
  secret: string | undefined,
  tolerance = 300,
): WebhookEvent<T> {
  if (!secret) throw new SignatureError("The signing secret is not set");
  const match = /^t=(\d{1,12}),v1=([a-f0-9]{64})$/.exec(String(header ?? ""));
  if (!match) throw new SignatureError("The signature header is missing or malformed");
  const signed = Buffer.concat([
    Buffer.from(match[1] + "."),
    Buffer.from(payload as string),
  ]);
  if (!same(secret, signed, match[2]))
    throw new SignatureError("The signature does not match");
  if (Math.abs(Date.now() / 1000 - Number(match[1])) > tolerance)
    throw new SignatureError("The delivery is too old");
  return JSON.parse(String(payload));
}

export class Webhooks {
  constructor(private webhookSecret?: string) {}

  constructEvent<T = any>(
    payload: string | Buffer,
    header: string | string[] | undefined,
  ) {
    return constructEvent<T>(payload, header, this.webhookSecret);
  }
  /** Check the X-NexusPay-Signature header sent to the operator's WEBHOOK_URL. */
  verifySignature(payload: string, signature: string): boolean {
    return !!this.webhookSecret && same(this.webhookSecret, payload, signature);
  }
}
