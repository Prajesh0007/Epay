import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { generateApiKey, generateApiSecret, generateWebhookSecret } from '../src/utils/crypto';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  // 1. Create a test merchant
  const testPassword = await bcrypt.hash('password123', 12);
  const apiSecret = generateApiSecret();
  const apiSecretHash = await bcrypt.hash(apiSecret, 12);
  const apiKey = generateApiKey();

  const merchant = await prisma.merchant.upsert({
    where: { email: 'test@nexuspay.com' },
    update: {},
    create: {
      business_name: 'NexusPay Demo Merchant',
      email: 'test@nexuspay.com',
      password_hash: testPassword,
      api_key: apiKey,
      api_secret_hash: apiSecretHash,
      webhook_url: 'https://webhook.site/test-webhook',
      webhook_secret: generateWebhookSecret(),
      status: 'ACTIVE',
    },
  });

  console.log(`Merchant created: ${merchant.email}`);
  console.log(`API Key: ${apiKey}`);
  console.log(`API Secret: ${apiSecret}`);
  console.log(`Password: password123`);

  // 2. Create some orders and payments for this merchant to populate the dashboard
  const order1 = await prisma.order.create({
    data: {
      merchant_id: merchant.id,
      amount: 150000, // 1500.00 INR
      currency: 'INR',
      status: 'PAID',
      receipt_id: 'receipt_123',
    },
  });

  await prisma.payment.create({
    data: {
      order_id: order1.id,
      merchant_id: merchant.id,
      amount: 150000,
      currency: 'INR',
      method: 'card',
      method_details: { last4: '4242', network: 'visa' },
      status: 'CAPTURED',
      gateway_transaction_id: 'gtxn_12345',
      captured_at: new Date(),
    },
  });

  const order2 = await prisma.order.create({
    data: {
      merchant_id: merchant.id,
      amount: 50000, // 500.00 INR
      currency: 'INR',
      status: 'FAILED',
    },
  });

  await prisma.payment.create({
    data: {
      order_id: order2.id,
      merchant_id: merchant.id,
      amount: 50000,
      currency: 'INR',
      method: 'upi',
      method_details: { vpa: 'failure@ybl' },
      status: 'FAILED',
      error_code: 'UPI_DECLINED',
      error_description: 'Transaction declined by the payer bank',
      gateway_transaction_id: 'gtxn_67890',
    },
  });

  console.log('Seeded test orders and payments.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
