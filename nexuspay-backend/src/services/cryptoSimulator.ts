/**
 * Crypto Processing Simulator (USDC)
 * 
 * Simulates generating a deposit address, tracking blockchain confirmations,
 * and authorizing the payment once the stablecoin transfer is verified.
 */
import { generateGatewayTransactionId } from '../utils/crypto';

export interface CryptoAuthorizationResult {
  authorized: boolean;
  gateway_transaction_id: string;
  error_code: string | null;
  error_description: string | null;
  method_details: Record<string, any>;
}

// Fixed exchange rate for demo purposes
const USDC_TO_FIAT = 1.0; 

function simulateBlockchainLatency(): Promise<void> {
  const delay = Math.floor(Math.random() * 3000) + 1500; // 1.5s - 4.5s
  return new Promise((resolve) => setTimeout(resolve, delay));
}

export async function processCryptoPayment(params: {
  crypto_amount: number;
  wallet_address: string;
  chain: string; // e.g. 'polygon', 'ethereum'
}): Promise<CryptoAuthorizationResult> {
  // Simulate checking blockchain for confirmations
  await simulateBlockchainLatency();

  const gatewayTxnId = generateGatewayTransactionId();

  // 95% success rate for demo
  const isSuccess = Math.random() < 0.95;

  if (isSuccess) {
    return {
      authorized: true,
      gateway_transaction_id: gatewayTxnId,
      error_code: null,
      error_description: null,
      method_details: {
        chain: params.chain,
        sender_address: params.wallet_address,
        tx_hash: '0x' + Math.random().toString(16).substring(2, 40).padEnd(64, '0'),
        confirmations: Math.floor(Math.random() * 10) + 12
      },
    };
  } else {
    return {
      authorized: false,
      gateway_transaction_id: gatewayTxnId,
      error_code: 'INSUFFICIENT_CONFIRMATIONS',
      error_description: 'The transaction did not receive enough blockchain confirmations in time.',
      method_details: {
        chain: params.chain,
        sender_address: params.wallet_address
      },
    };
  }
}
