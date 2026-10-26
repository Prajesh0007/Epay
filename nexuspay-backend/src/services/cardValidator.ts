/**
 * Card Validator — Production-pattern card validation logic.
 * 
 * Performs:
 * 1. BIN/IIN Lookup — Identifies card network from first 6-8 digits
 * 2. Luhn Algorithm — Mod-10 checksum for structural validity
 * 3. Expiry Validation — Checks month/year hasn't passed
 * 4. CVV Length — 3 digits (Visa/MC/RuPay), 4 digits (Amex)
 */

export interface CardValidationResult {
  valid: boolean;
  network: string | null;
  network_display: string | null;
  card_type: string | null;   // "credit" | "debit" | "prepaid"
  issuer_hint: string | null; // e.g. "HDFC Bank", "State Bank of India"
  country: string | null;
  errors: string[];
}

// ──────────────────────────────────────────────
// BIN/IIN DATABASE (first 6-8 digits → network)
// ──────────────────────────────────────────────
interface BinEntry {
  network: string;
  display: string;
  card_type?: string;
  issuer?: string;
  country?: string;
}

// Comprehensive BIN lookup table
// In production, this would be a licensed database with millions of entries.
// For our mock, we use the publicly known network prefix rules.
const BIN_DATABASE: Map<string, BinEntry> = new Map([
  // Visa test cards
  ['42424242', { network: 'visa', display: 'Visa', card_type: 'credit', issuer: 'Test Bank', country: 'US' }],
  ['40000000', { network: 'visa', display: 'Visa', card_type: 'debit', issuer: 'Test Bank (Decline)', country: 'US' }],
  ['41111111', { network: 'visa', display: 'Visa', card_type: 'credit', issuer: 'Chase Bank', country: 'US' }],
  
  // Mastercard test cards
  ['55000000', { network: 'mastercard', display: 'Mastercard', card_type: 'credit', issuer: 'Test Bank', country: 'US' }],
  ['51000000', { network: 'mastercard', display: 'Mastercard', card_type: 'debit', issuer: 'Citibank', country: 'US' }],
  ['52000000', { network: 'mastercard', display: 'Mastercard', card_type: 'credit', issuer: 'HSBC', country: 'IN' }],

  // RuPay test cards
  ['60690000', { network: 'rupay', display: 'RuPay', card_type: 'debit', issuer: 'SBI', country: 'IN' }],
  ['65000000', { network: 'rupay', display: 'RuPay', card_type: 'debit', issuer: 'PNB', country: 'IN' }],
  ['81000000', { network: 'rupay', display: 'RuPay', card_type: 'credit', issuer: 'HDFC Bank', country: 'IN' }],

  // Amex test cards
  ['34000000', { network: 'amex', display: 'American Express', card_type: 'credit', issuer: 'Amex', country: 'US' }],
  ['37000000', { network: 'amex', display: 'American Express', card_type: 'credit', issuer: 'Amex', country: 'US' }],
]);

/**
 * Identify card network from number prefix.
 * Uses publicly known BIN ranges defined by the card networks.
 */
export function identifyCardNetwork(cardNumber: string): BinEntry | null {
  const cleaned = cardNumber.replace(/\s+/g, '');

  // First try exact 8-digit BIN match
  const bin8 = cleaned.substring(0, 8);
  if (BIN_DATABASE.has(bin8)) {
    return BIN_DATABASE.get(bin8)!;
  }

  // Fall back to network prefix rules
  const firstDigit = cleaned[0];
  const firstTwo = parseInt(cleaned.substring(0, 2), 10);
  const firstThree = parseInt(cleaned.substring(0, 3), 10);
  const firstFour = parseInt(cleaned.substring(0, 4), 10);

  // Visa: starts with 4
  if (firstDigit === '4') {
    return { network: 'visa', display: 'Visa' };
  }

  // Amex: starts with 34 or 37
  if (firstTwo === 34 || firstTwo === 37) {
    return { network: 'amex', display: 'American Express' };
  }

  // Mastercard: 51-55 or 2221-2720
  if (firstTwo >= 51 && firstTwo <= 55) {
    return { network: 'mastercard', display: 'Mastercard' };
  }
  if (firstFour >= 2221 && firstFour <= 2720) {
    return { network: 'mastercard', display: 'Mastercard' };
  }

  // RuPay: 60, 65, 81, 82, 508
  if (firstTwo === 60 || firstTwo === 65 || firstTwo === 81 || firstTwo === 82) {
    return { network: 'rupay', display: 'RuPay' };
  }
  if (firstThree === 508) {
    return { network: 'rupay', display: 'RuPay' };
  }

  // Discover: 6011, 644-649, 65
  if (firstFour === 6011 || (firstThree >= 644 && firstThree <= 649)) {
    return { network: 'discover', display: 'Discover' };
  }

  return null;
}

/**
 * Luhn Algorithm (Mod-10 checksum).
 * Validates structural integrity of the card number.
 * Catches typos and obviously fake numbers.
 */
export function luhnCheck(cardNumber: string): boolean {
  const cleaned = cardNumber.replace(/\s+/g, '');
  
  if (!/^\d+$/.test(cleaned)) return false;

  let sum = 0;
  let alternate = false;

  // Process from right to left
  for (let i = cleaned.length - 1; i >= 0; i--) {
    let digit = parseInt(cleaned[i], 10);

    if (alternate) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }

    sum += digit;
    alternate = !alternate;
  }

  return sum % 10 === 0;
}

/**
 * Validate expiry date (MM/YY or MM/YYYY).
 */
export function validateExpiry(month: number, year: number): { valid: boolean; error?: string } {
  if (month < 1 || month > 12) {
    return { valid: false, error: 'Invalid expiry month (must be 1-12)' };
  }

  // Normalize to 4-digit year
  const fullYear = year < 100 ? 2000 + year : year;
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  if (fullYear < currentYear || (fullYear === currentYear && month < currentMonth)) {
    return { valid: false, error: 'Card has expired' };
  }

  if (fullYear > currentYear + 20) {
    return { valid: false, error: 'Expiry date is too far in the future' };
  }

  return { valid: true };
}

/**
 * Validate CVV length based on card network.
 * Amex uses 4 digits, all others use 3.
 */
export function validateCvv(cvv: string, network: string | null): { valid: boolean; error?: string } {
  if (!/^\d+$/.test(cvv)) {
    return { valid: false, error: 'CVV must contain only digits' };
  }

  const expectedLength = network === 'amex' ? 4 : 3;
  
  if (cvv.length !== expectedLength) {
    return { 
      valid: false, 
      error: `CVV must be ${expectedLength} digits for ${network || 'this card'}` 
    };
  }

  return { valid: true };
}

/**
 * Full card validation — combines all checks.
 */
export function validateCard(params: {
  number: string;
  expiry_month?: number;
  expiry_year?: number;
  cvv?: string;
}): CardValidationResult {
  const errors: string[] = [];
  const cleaned = params.number.replace(/[\s-]/g, '');

  // Basic format check
  if (!/^\d{13,19}$/.test(cleaned)) {
    errors.push('Card number must be 13-19 digits');
    return { valid: false, network: null, network_display: null, card_type: null, issuer_hint: null, country: null, errors };
  }

  // BIN lookup — identify network
  const binInfo = identifyCardNetwork(cleaned);
  const network = binInfo?.network || null;
  const networkDisplay = binInfo?.display || null;

  if (!network) {
    errors.push('Unable to identify card network from BIN');
  }

  // Luhn checksum
  if (!luhnCheck(cleaned)) {
    errors.push('Card number failed Luhn validation (checksum error)');
  }

  // Expiry validation (if provided)
  if (params.expiry_month !== undefined && params.expiry_year !== undefined) {
    const expiryResult = validateExpiry(params.expiry_month, params.expiry_year);
    if (!expiryResult.valid) {
      errors.push(expiryResult.error!);
    }
  }

  // CVV validation (if provided)
  if (params.cvv !== undefined) {
    const cvvResult = validateCvv(params.cvv, network);
    if (!cvvResult.valid) {
      errors.push(cvvResult.error!);
    }
  }

  return {
    valid: errors.length === 0,
    network,
    network_display: networkDisplay,
    card_type: binInfo?.card_type || null,
    issuer_hint: binInfo?.issuer || null,
    country: binInfo?.country || null,
    errors,
  };
}
