/**
 * Mock Bank Simulator.
 * 
 * Simulates the issuer/acquirer bank that processes payment authorization.
 * Uses deterministic test card numbers (like Stripe/Razorpay sandbox):
 * - Specific card numbers always succeed or always fail
 * - Returns realistic decline reasons
 * - Introduces artificial latency (200ms-2s) to simulate network calls
 */

import { validateCard, identifyCardNetwork } from './cardValidator';
import { validateUpi } from './upiValidator';
import { generateGatewayTransactionId } from '../utils/crypto';

export interface BankAuthorizationResult {
  authorized: boolean;
  gateway_transaction_id: string;
  error_code: string | null;
  error_description: string | null;
  network: string | null;
  method_details: Record<string, any>;
}

// ──────────────────────────────────────────────
// DETERMINISTIC TEST CARDS
// ──────────────────────────────────────────────
const TEST_CARD_OUTCOMES: Map<string, { success: boolean; error_code?: string; error_description?: string }> = new Map([
  // Always succeed
  ['4242424242424242', { success: true }],                     // Visa
  ['5500000000000004', { success: true }],                     // Mastercard
  ['6000000000000001', { success: true }],                     // RuPay
  ['3400000000000009', { success: true }],                     // Amex

  // Always decline with specific reasons
  ['4000000000000002', { success: false, error_code: 'INSUFFICIENT_FUNDS', error_description: 'The card has insufficient funds to complete the purchase.' }],
  ['4000000000000069', { success: false, error_code: 'CARD_EXPIRED', error_description: 'The card has expired.' }],
  ['4000000000000127', { success: false, error_code: 'FRAUD_SUSPECTED', error_description: 'The transaction was flagged as potentially fraudulent.' }],
  ['4000000000000036', { success: false, error_code: 'CARD_DECLINED', error_description: 'The card was declined by the issuing bank.' }],
  ['4000000000000044', { success: false, error_code: 'PROCESSING_ERROR', error_description: 'An error occurred while processing the card.' }],
  ['4000000000000051', { success: false, error_code: 'CARD_NOT_SUPPORTED', error_description: 'The card is not supported for this type of transaction.' }],
  ['5500000000000010', { success: false, error_code: 'DO_NOT_HONOR', error_description: 'The bank has requested that the card not be honored.' }],
]);

// ──────────────────────────────────────────────
// DETERMINISTIC TEST UPI VPAs
// ──────────────────────────────────────────────
const TEST_UPI_OUTCOMES: Map<string, { success: boolean; error_code?: string; error_description?: string }> = new Map([
  ['success@okhdfcbank', { success: true }],
  ['success@ybl', { success: true }],
  ['success@paytm', { success: true }],
  ['success@oksbi', { success: true }],
  ['testuser@okhdfcbank', { success: true }],
  ['demo@ybl', { success: true }],
  ['failure@ybl', { success: false, error_code: 'UPI_DECLINED', error_description: 'Transaction declined by the payer\'s bank.' }],
  ['decline@okhdfcbank', { success: false, error_code: 'UPI_TIMEOUT', error_description: 'The UPI collect request timed out.' }],
  ['blocked@paytm', { success: false, error_code: 'VPA_BLOCKED', error_description: 'The VPA has been blocked by the bank.' }],
]);

/**
 * Artificial latency to simulate real bank network calls.
 * Acquirer B is the fallback, so it takes slightly longer.
 */
function simulateNetworkLatency(): Promise<void> {
  const delay = Math.floor(Math.random() * 2000) + 1000; // 1000ms - 3000ms
  return new Promise((resolve) => setTimeout(resolve, delay));
}

/**
 * Process a card payment through the mock bank.
 */
export async function processCardPayment(params: {
  card_number: string;
  expiry_month: number;
  expiry_year: number;
  cvv: string;
  amount: number;
  currency: string;
}): Promise<BankAuthorizationResult> {
  // Simulate network latency
  await simulateNetworkLatency();

  const cleaned = params.card_number.replace(/[\s-]/g, '');
  const gatewayTxnId = generateGatewayTransactionId();

  // Step 1: Validate the card locally
  const validation = validateCard({
    number: cleaned,
    expiry_month: params.expiry_month,
    expiry_year: params.expiry_year,
    cvv: params.cvv,
  });

  if (!validation.valid) {
    return {
      authorized: false,
      gateway_transaction_id: gatewayTxnId,
      error_code: 'INVALID_CARD',
      error_description: validation.errors.join('; '),
      network: validation.network,
      method_details: {
        last4: cleaned.slice(-4),
        network: validation.network,
        network_display: validation.network_display,
      },
    };
  }

  // Step 2: Check deterministic test card outcomes
  const testOutcome = TEST_CARD_OUTCOMES.get(cleaned);
  if (testOutcome) {
    return {
      authorized: testOutcome.success,
      gateway_transaction_id: gatewayTxnId,
      error_code: testOutcome.error_code || null,
      error_description: testOutcome.error_description || null,
      network: validation.network,
      method_details: {
        last4: cleaned.slice(-4),
        network: validation.network,
        network_display: validation.network_display,
        card_type: validation.card_type,
        issuer: validation.issuer_hint,
      },
    };
  }

  // Step 3: For non-deterministic cards, use amount-based rules
  // Amounts ending in .00 (i.e., exact multiples of 100 in paise) always succeed
  if (params.amount % 100 === 0) {
    return {
      authorized: true,
      gateway_transaction_id: gatewayTxnId,
      error_code: null,
      error_description: null,
      network: validation.network,
      method_details: {
        last4: cleaned.slice(-4),
        network: validation.network,
        network_display: validation.network_display,
      },
    };
  }

  // Random 85% success rate for other cards
  const isSuccess = Math.random() < 0.85;
  return {
    authorized: isSuccess,
    gateway_transaction_id: gatewayTxnId,
    error_code: isSuccess ? null : 'CARD_DECLINED',
    error_description: isSuccess ? null : 'The card was declined by the issuing bank.',
    network: validation.network,
    method_details: {
      last4: cleaned.slice(-4),
      network: validation.network,
      network_display: validation.network_display,
    },
  };
}

/**
 * Process a UPI payment through the mock bank.
 */
export async function processUpiPayment(params: {
  vpa: string;
  amount: number;
  currency: string;
}): Promise<BankAuthorizationResult> {
  // Simulate network latency
  await simulateNetworkLatency();

  const gatewayTxnId = generateGatewayTransactionId();
  const normalized = params.vpa.trim().toLowerCase();

  // Step 1: Validate UPI VPA
  const validation = validateUpi(normalized);

  if (!validation.valid) {
    return {
      authorized: false,
      gateway_transaction_id: gatewayTxnId,
      error_code: 'INVALID_VPA',
      error_description: validation.errors.join('; '),
      network: 'upi',
      method_details: {
        vpa: normalized,
        bank_name: validation.bank_name,
        psp_name: validation.psp_name,
      },
    };
  }

  // Step 2: Check deterministic test UPI outcomes
  const testOutcome = TEST_UPI_OUTCOMES.get(normalized);
  if (testOutcome) {
    return {
      authorized: testOutcome.success,
      gateway_transaction_id: gatewayTxnId,
      error_code: testOutcome.error_code || null,
      error_description: testOutcome.error_description || null,
      network: 'upi',
      method_details: {
        vpa: normalized,
        bank_name: validation.bank_name,
        psp_name: validation.psp_name,
        account_holder: validation.account_holder_name,
      },
    };
  }

  // Step 3: Default — 90% success rate for valid VPAs
  const isSuccess = Math.random() < 0.90;
  return {
    authorized: isSuccess,
    gateway_transaction_id: gatewayTxnId,
    error_code: isSuccess ? null : 'UPI_DECLINED',
    error_description: isSuccess ? null : 'Transaction declined by the payer\'s bank.',
    network: 'upi',
    method_details: {
      vpa: normalized,
      bank_name: validation.bank_name,
      psp_name: validation.psp_name,
      account_holder: validation.account_holder_name,
    },
  };
}
