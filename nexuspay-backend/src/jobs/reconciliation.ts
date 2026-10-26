/**
 * Reconciliation Job.
 * Cross-checks the `payments` table against `ledger_entries`.
 * Ensures every captured payment has a corresponding ledger credit
 * and every refund has a debit. Flags mismatches.
 */

import prisma from '../utils/prisma';

export async function runReconciliation() {
  console.log('[Reconciliation] Starting daily reconciliation job...');
  let discrepanciesFound = 0;

  // 1. Check CAPTURED and SETTLED payments for missing credits
  const capturedPayments = await prisma.payment.findMany({
    where: {
      status: { in: ['CAPTURED', 'SETTLED'] },
    },
    include: { ledger_entries: true },
  });

  for (const payment of capturedPayments) {
    const hasCredit = payment.ledger_entries.some((entry) => entry.type === 'CREDIT');
    if (!hasCredit) {
      await logDiscrepancy(
        payment.id,
        'missing_ledger_credit',
        `Payment ${payment.id} is captured but has no ledger CREDIT entry.`
      );
      discrepanciesFound++;
    }

    // Check amount logic (Payment Amount = Credit + Fee)
    const creditEntry = payment.ledger_entries.find((entry) => entry.type === 'CREDIT');
    const feeEntry = payment.ledger_entries.find((entry) => entry.type === 'FEE');
    
    if (creditEntry && feeEntry) {
        if (creditEntry.amount + feeEntry.amount !== payment.amount) {
            await logDiscrepancy(
                payment.id,
                'amount_mismatch',
                `Payment ${payment.id} amount (${payment.amount}) does not match sum of credit (${creditEntry.amount}) and fee (${feeEntry.amount}).`
            );
            discrepanciesFound++;
        }
    }
  }

  // 2. Check Refunds for missing debits
  const refunds = await prisma.refund.findMany({
    where: { status: 'PROCESSED' },
  });

  for (const refund of refunds) {
    const ledgerDebit = await prisma.ledgerEntry.findFirst({
      where: {
        payment_id: refund.payment_id,
        type: 'REFUND',
        amount: refund.amount,
      },
    });

    if (!ledgerDebit) {
      await logDiscrepancy(
        refund.payment_id,
        'missing_ledger_debit',
        `Refund ${refund.id} has no corresponding ledger REFUND (debit) entry.`
      );
      discrepanciesFound++;
    }
  }

  console.log(`[Reconciliation] Finished. Found ${discrepanciesFound} discrepancies.`);
}

async function logDiscrepancy(paymentId: string | null, type: string, description: string) {
  // Only log if it hasn't been logged and unresolved
  const existing = await prisma.reconciliationDiscrepancy.findFirst({
    where: { payment_id: paymentId, type, resolved: false },
  });

  if (!existing) {
    await prisma.reconciliationDiscrepancy.create({
      data: {
        payment_id: paymentId,
        type,
        description,
        resolved: false,
      },
    });
    console.error(`[Reconciliation] Discrepancy logged: ${description}`);
  }
}

// Run if called directly
if (require.main === module) {
  runReconciliation()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Reconciliation] Fatal error:', err);
      process.exit(1);
    });
}
