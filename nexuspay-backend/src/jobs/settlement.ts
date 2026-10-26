/**
 * Settlement Batch Job.
 * Simulates T+2 settlement process.
 * Groups CAPTURED, unsettled payments per merchant, creates a Settlement record,
 * marks payments as SETTLED, and writes settlement ledger entries.
 */

import prisma from '../utils/prisma';

export async function runSettlement() {
  console.log('[Settlement] Starting settlement batch job...');

  // Get all merchants who have CAPTURED payments
  const merchantsWithCaptured = await prisma.payment.groupBy({
    by: ['merchant_id'],
    where: { status: 'CAPTURED' },
  });

  console.log(`[Settlement] Found ${merchantsWithCaptured.length} merchants with unsettled payments.`);

  for (const { merchant_id } of merchantsWithCaptured) {
    try {
      await processSettlementForMerchant(merchant_id);
    } catch (err) {
      console.error(`[Settlement] Error processing settlement for merchant ${merchant_id}:`, err);
    }
  }

  console.log('[Settlement] Batch job finished.');
}

async function processSettlementForMerchant(merchantId: string) {
  await prisma.$transaction(async (tx) => {
    // 1. Fetch CAPTURED payments for this merchant
    const payments = await tx.payment.findMany({
      where: {
        merchant_id: merchantId,
        status: 'CAPTURED',
      },
      include: {
          ledger_entries: true
      }
    });

    if (payments.length === 0) return;

    // Calculate settlement amount (sum of net credit ledger entries)
    let totalSettlementAmount = 0;
    for (const p of payments) {
        const credit = p.ledger_entries.find(l => l.type === 'CREDIT');
        if (credit) {
            totalSettlementAmount += credit.amount;
        }
    }

    // 2. Create Settlement record
    const settlement = await tx.settlement.create({
      data: {
        merchant_id: merchantId,
        amount: totalSettlementAmount,
        status: 'PROCESSED',
        settlement_date: new Date(),
      },
    });

    // 3. Link payments to settlement and update status
    for (const p of payments) {
      await tx.settlementPayment.create({
        data: {
          settlement_id: settlement.id,
          payment_id: p.id,
        },
      });

      await tx.payment.update({
        where: { id: p.id },
        data: { status: 'SETTLED' },
      });
    }

    // 4. Create Ledger Entry for settlement debit
    const lastEntry = await tx.ledgerEntry.findFirst({
        where: { merchant_id: merchantId },
        orderBy: { created_at: 'desc' },
    });
    const currentBalance = lastEntry?.balance_after ?? 0;

    await tx.ledgerEntry.create({
        data: {
            merchant_id: merchantId,
            type: 'SETTLEMENT',
            amount: totalSettlementAmount,
            balance_after: currentBalance - totalSettlementAmount,
            description: `Settlement ${settlement.id} processed`,
        }
    });

    console.log(`[Settlement] Settled ${payments.length} payments for merchant ${merchantId} (Amount: ${totalSettlementAmount})`);
  });
}

// Run if called directly
if (require.main === module) {
  runSettlement()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Settlement] Fatal error:', err);
      process.exit(1);
    });
}
