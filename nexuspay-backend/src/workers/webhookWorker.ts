/**
 * Kafka Webhook Worker.
 * Consumes events from the webhook Kafka topic and delivers them to merchants.
 */

import { getKafkaConsumer } from '../services/kafka';
import prisma from '../utils/prisma';
import axios from 'axios';
import { signWebhookPayload } from '../services/webhookService';

const WEBHOOK_TOPIC = 'webhook-delivery-events';
const CONSUMER_GROUP = 'webhook-delivery-group';

export async function startWebhookWorker() {
  console.log('[Webhook Worker] Starting Kafka consumer...');
  const consumer = getKafkaConsumer(CONSUMER_GROUP);

  await consumer.connect();
  await consumer.subscribe({ topic: WEBHOOK_TOPIC, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ topic, partition, message }) => {
      if (!message.value) return;

      const jobData = JSON.parse(message.value.toString());
      const { event_id, merchant_id, webhook_url, webhook_secret } = jobData;

      try {
        const event = await prisma.webhookEvent.findUnique({
          where: { id: event_id },
        });

        if (!event) {
          console.warn(`[Webhook Worker] Event not found: ${event_id}`);
          return;
        }

        if (event.delivery_status === 'DELIVERED') {
          return;
        }

        const payloadStr = JSON.stringify(event.payload);
        const signature = webhook_secret ? signWebhookPayload(payloadStr, webhook_secret) : '';

        // Attempt delivery
        await axios.post(webhook_url, payloadStr, {
          headers: {
            'Content-Type': 'application/json',
            'Nexus-Signature': signature,
            'Nexus-Event-Id': event.id,
          },
          timeout: 10000,
        });

        // Success
        await prisma.webhookEvent.update({
          where: { id: event.id },
          data: {
            delivery_status: 'DELIVERED',
            attempts: event.attempts + 1,
            last_attempted_at: new Date(),
          },
        });

        console.log(`[Webhook Worker] Delivered event ${event.id} to ${webhook_url}`);
      } catch (err: any) {
        // Failed
        console.error(`[Webhook Worker] Failed to deliver event ${event_id}:`, err.message);

        const currentAttempts = (await prisma.webhookEvent.findUnique({ where: { id: event_id } }))?.attempts || 0;
        const newAttempts = currentAttempts + 1;

        if (newAttempts < 5) {
          const nextRetryAt = new Date(Date.now() + Math.pow(2, newAttempts) * 60 * 1000);
          await prisma.webhookEvent.update({
            where: { id: event_id },
            data: {
              delivery_status: 'PENDING',
              attempts: newAttempts,
              last_attempted_at: new Date(),
              next_retry_at: nextRetryAt,
            },
          });
          
          // Re-queue it in Kafka for retry (with a delay, but Kafka doesn't natively support delayed messages)
          // For a production system, we would put this into a retry topic or use a dead letter queue.
          // For now, we will let the consumer throw so Kafkajs native retries can handle short-term issues,
          // or we can manually re-publish it to a retry topic.
          
        } else {
          await prisma.webhookEvent.update({
            where: { id: event_id },
            data: {
              delivery_status: 'FAILED',
              attempts: newAttempts,
              last_attempted_at: new Date(),
            },
          });
        }
      }
    },
  });
}
