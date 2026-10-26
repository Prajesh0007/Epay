import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { faker } from '@faker-js/faker';
import process from 'process';

const prisma = new PrismaClient();

async function main() {
  console.log('Starting heavy database seeding...');

  // Ensure test merchant exists
  const merchant = await prisma.merchant.findUnique({
    where: { email: 'test@nexuspay.com' }
  });

  if (!merchant) {
    console.error('Test merchant not found. Run standard seed first.');
    process.exit(1);
  }

  const MERCHANT_ID = merchant.id;
  const BATCH_SIZE = 5000;
  const TOTAL_PAYMENTS = 50000;
  const TOTAL_DISPUTES = 2000;

  // Generate Payments
  console.log(`Generating ${TOTAL_PAYMENTS} payments in batches of ${BATCH_SIZE}...`);
  for (let i = 0; i < TOTAL_PAYMENTS; i += BATCH_SIZE) {
    const ordersData = [];
    
    // Create Orders first (as payments require an order_id)
    // Wait, order generation could be skipped if we just map directly or we can create orders
    for (let j = 0; j < BATCH_SIZE; j++) {
      ordersData.push({
        merchant_id: MERCHANT_ID,
        amount: faker.number.int({ min: 100, max: 100000 }), // $1 to $1000
        currency: 'USD',
        status: faker.helpers.arrayElement(['PAID', 'CREATED', 'FAILED']) as any,
      });
    }

    const createdOrders = await prisma.order.createManyAndReturn({
      data: ordersData
    });

    const paymentsData = createdOrders.map(order => {
      const isSuccess = faker.number.int({ min: 1, max: 100 }) > 10; // 90% success
      return {
        order_id: order.id,
        merchant_id: MERCHANT_ID,
        amount: order.amount,
        currency: 'USD',
        method: faker.helpers.arrayElement(['card', 'upi', 'bank_transfer']),
        status: (isSuccess ? 'CAPTURED' : 'FAILED') as any,
        error_code: isSuccess ? null : 'DECLINED',
        created_at: faker.date.recent({ days: 30 }),
      };
    });

    await prisma.payment.createMany({
      data: paymentsData
    });
    
    console.log(`... inserted ${i + BATCH_SIZE} payments`);
  }

  // Generate Disputes
  console.log(`Generating ${TOTAL_DISPUTES} disputes...`);
  const recentPayments = await prisma.payment.findMany({
    where: { merchant_id: MERCHANT_ID, status: 'CAPTURED' },
    take: TOTAL_DISPUTES
  });

  const disputesData = recentPayments.map(payment => {
    return {
      payment_id: payment.id,
      merchant_id: MERCHANT_ID,
      amount: payment.amount,
      currency: 'USD',
      reason: faker.helpers.arrayElement(['fraudulent', 'unrecognized', 'duplicate', 'product_not_received']),
      status: faker.helpers.arrayElement(['NEEDS_RESPONSE', 'UNDER_REVIEW', 'WON', 'LOST']) as any,
    };
  });

  if (disputesData.length > 0) {
    await prisma.dispute.createMany({
      data: disputesData
    });
  }

  console.log('Heavy database seeding completed successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
