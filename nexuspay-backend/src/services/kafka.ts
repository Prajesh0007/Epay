import { Kafka, Producer, Consumer } from 'kafkajs';

const kafka = new Kafka({
  clientId: 'nexuspay-backend',
  brokers: [process.env.KAFKA_BROKER || 'kafka:9092'],
  retry: {
    initialRetryTime: 100,
    retries: 8
  }
});

let producer: Producer | null = null;

export async function getKafkaProducer(): Promise<Producer> {
  if (producer) {
    return producer;
  }
  
  producer = kafka.producer();
  await producer.connect();
  console.log('[Kafka] Producer connected successfully');
  return producer;
}

export function getKafkaConsumer(groupId: string): Consumer {
  return kafka.consumer({ groupId });
}

export async function disconnectKafka(): Promise<void> {
  if (producer) {
    await producer.disconnect();
    producer = null;
    console.log('[Kafka] Producer disconnected');
  }
}
