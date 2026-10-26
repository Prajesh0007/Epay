/**
 * Webhook Service.
 * Enqueues webhook events to Kafka for background delivery.
 * Signs payloads with HMAC-SHA256 using merchant's webhook_secret.
 */

import prisma from '../utils/prisma';
import { hmacSign } from '../utils/crypto';
import { getKafkaProducer } from './kafka';

const WEBHOOK_TOPIC = 'webhook-delivery-events';

/**
 * Enqueue a webhook event for delivery via Kafka.
 */
export async function enqueueWebhook(
  merchantId: string,
  eventType: string,
  payload: Record<string, any>
): Promise<string | null> {
  try {
    const merchant = await prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { webhook_url: true, webhook_secret: true },
    });

    // Skip if merchant has no webhook URL configured
    if (!merchant?.webhook_url) {
      return null;
    }

    // Create webhook event record in database
    const event = await prisma.webhookEvent.create({
      data: {
        merchant_id: merchantId,
        event_type: eventType,
        payload: {
          event: eventType,
          data: payload,
          created_at: new Date().toISOString(),
        },
        delivery_status: 'PENDING',
        attempts: 0,
        next_retry_at: new Date(),
      },
    });

    const producer = await getKafkaProducer();
    await producer.send({
      topic: WEBHOOK_TOPIC,
      messages: [
        {
          key: merchantId, // Route all events for the same merchant to the same partition for ordering
          value: JSON.stringify({
            event_id: event.id,
            merchant_id: merchantId,
            webhook_url: merchant.webhook_url,
            webhook_secret: merchant.webhook_secret,
          })
        }
      ]
    });

    return event.id;
  } catch (err) {
    console.error('[Webhook] Error enqueueing webhook to Kafka:', err);
    return null;
  }
}

/**
 * Sign a webhook payload with HMAC-SHA256.
 */
export function signWebhookPayload(payload: string, secret: string): string {
  return hmacSign(payload, secret);
}
