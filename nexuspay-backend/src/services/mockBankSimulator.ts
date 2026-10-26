/**
 * Smart Router & Acquirer Fallback
 * 
 * Attempts to process the payment through Primary Bank (Acquirer A).
 * If the bank is down or returns a 500-level error/processing error,
 * it seamlessly falls back to the Secondary Bank (Acquirer B).
 */

import { BankAuthorizationResult } from './mockAcquirerA';
import * as AcquirerA from './mockAcquirerA';
import * as AcquirerB from './mockAcquirerB';

// Re-export interface for use in other files
export { BankAuthorizationResult } from './mockAcquirerA';

export async function processCardPayment(params: {
  card_number: string;
  expiry_month: number;
  expiry_year: number;
  cvv: string;
  amount: number;
  currency: string;
}): Promise<BankAuthorizationResult> {
  try {
    // Attempt Primary Acquirer
    const result = await AcquirerA.processCardPayment(params);
    
    // If the error is a temporary processing error, trigger fallback
    if (!result.authorized && (result.error_code === 'PROCESSING_ERROR' || result.error_code === 'DO_NOT_HONOR')) {
      console.log(`[Smart Router] Acquirer A failed with ${result.error_code}. Falling back to Acquirer B...`);
      const fallbackResult = await AcquirerB.processCardPayment(params);
      
      // Tag the result to show it was routed
      fallbackResult.method_details = {
        ...fallbackResult.method_details,
        routed_via: 'acquirer_b'
      };
      return fallbackResult;
    }

    result.method_details = {
      ...result.method_details,
      routed_via: 'acquirer_a'
    };
    return result;

  } catch (error) {
    // Hard crash, fallback immediately
    console.error(`[Smart Router] Acquirer A crashed. Falling back to Acquirer B...`, error);
    const fallbackResult = await AcquirerB.processCardPayment(params);
    fallbackResult.method_details = {
      ...fallbackResult.method_details,
      routed_via: 'acquirer_b'
    };
    return fallbackResult;
  }
}

export async function processUpiPayment(params: {
  vpa: string;
  amount: number;
  currency: string;
}): Promise<BankAuthorizationResult> {
  try {
    const result = await AcquirerA.processUpiPayment(params);
    
    if (!result.authorized && result.error_code === 'UPI_TIMEOUT') {
      console.log(`[Smart Router] Acquirer A UPI Timeout. Falling back to Acquirer B...`);
      const fallbackResult = await AcquirerB.processUpiPayment(params);
      fallbackResult.method_details = {
        ...fallbackResult.method_details,
        routed_via: 'acquirer_b'
      };
      return fallbackResult;
    }

    result.method_details = {
      ...result.method_details,
      routed_via: 'acquirer_a'
    };
    return result;

  } catch (error) {
    console.error(`[Smart Router] Acquirer A crashed. Falling back to Acquirer B...`, error);
    const fallbackResult = await AcquirerB.processUpiPayment(params);
    fallbackResult.method_details = {
      ...fallbackResult.method_details,
      routed_via: 'acquirer_b'
    };
    return fallbackResult;
  }
}
