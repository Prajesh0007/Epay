/**
 * UPI VPA Validator.
 * 
 * Validates:
 * 1. VPA format (alphanumeric @ bank_handle)
 * 2. Bank handle lookup against NPCI's published PSP handles
 * 3. Mock VPA resolution (simulates NPCI lookup returning account holder name)
 */

export interface UpiValidationResult {
  valid: boolean;
  vpa: string;
  bank_handle: string | null;
  bank_name: string | null;
  psp_name: string | null;
  account_holder_name: string | null; // Simulated NPCI lookup
  errors: string[];
}

// ──────────────────────────────────────────────
// NPCI PSP HANDLE DATABASE
// Published list of Payment Service Provider handles
// ──────────────────────────────────────────────
const PSP_HANDLES: Map<string, { bank: string; psp: string }> = new Map([
  // HDFC Bank handles
  ['okhdfcbank', { bank: 'HDFC Bank', psp: 'Google Pay' }],
  ['hdfcbank',   { bank: 'HDFC Bank', psp: 'HDFC Bank' }],
  
  // SBI handles
  ['oksbi',      { bank: 'State Bank of India', psp: 'Google Pay' }],
  ['sbi',        { bank: 'State Bank of India', psp: 'SBI' }],
  
  // ICICI Bank handles
  ['okicici',    { bank: 'ICICI Bank', psp: 'Google Pay' }],
  ['icici',      { bank: 'ICICI Bank', psp: 'ICICI Bank' }],
  
  // Axis Bank handles
  ['okaxis',     { bank: 'Axis Bank', psp: 'Google Pay' }],
  ['axisbank',   { bank: 'Axis Bank', psp: 'Axis Bank' }],
  
  // PhonePe (Yes Bank / ICICI)
  ['ybl',        { bank: 'Yes Bank', psp: 'PhonePe' }],
  ['ibl',        { bank: 'ICICI Bank', psp: 'PhonePe' }],
  
  // Paytm
  ['paytm',      { bank: 'Paytm Payments Bank', psp: 'Paytm' }],
  ['ptyes',      { bank: 'Yes Bank', psp: 'Paytm' }],
  ['pthdfc',     { bank: 'HDFC Bank', psp: 'Paytm' }],
  ['ptsbi',      { bank: 'State Bank of India', psp: 'Paytm' }],
  
  // Amazon Pay
  ['apl',        { bank: 'Axis Bank', psp: 'Amazon Pay' }],
  ['ratn',       { bank: 'RBL Bank', psp: 'Amazon Pay' }],
  
  // WhatsApp Pay
  ['waicici',    { bank: 'ICICI Bank', psp: 'WhatsApp' }],
  ['wahdfcbank', { bank: 'HDFC Bank', psp: 'WhatsApp' }],
  ['wasbi',      { bank: 'State Bank of India', psp: 'WhatsApp' }],
  
  // CRED
  ['axl',        { bank: 'Axis Bank', psp: 'CRED' }],
  
  // Jupiter
  ['jupiteraxis', { bank: 'Axis Bank', psp: 'Jupiter' }],
  
  // Kotak
  ['kotak',      { bank: 'Kotak Mahindra Bank', psp: 'Kotak' }],
  
  // PNB
  ['pnb',        { bank: 'Punjab National Bank', psp: 'PNB' }],
  
  // BOB
  ['barodampay', { bank: 'Bank of Baroda', psp: 'Bank of Baroda' }],
  
  // Union Bank
  ['unionbankofindia', { bank: 'Union Bank of India', psp: 'Union Bank' }],
  ['uboi',       { bank: 'Union Bank of India', psp: 'Union Bank' }],
]);

// ──────────────────────────────────────────────
// MOCK VPA ACCOUNTS (for test environment)
// Simulates the NPCI VPA validation call that returns account holder name
// ──────────────────────────────────────────────
const MOCK_VPA_ACCOUNTS: Map<string, string> = new Map([
  // Always-succeed test VPAs
  ['success@okhdfcbank', 'Rohan Sharma'],
  ['success@ybl', 'Priya Patel'],
  ['success@paytm', 'Arjun Mehta'],
  ['success@oksbi', 'Ananya Singh'],
  ['testuser@okhdfcbank', 'Test Merchant User'],
  ['demo@ybl', 'Demo Account Holder'],
  
  // Always-fail test VPAs
  ['failure@ybl', '__FAIL__'],
  ['decline@okhdfcbank', '__FAIL__'],
  ['blocked@paytm', '__BLOCKED__'],
]);

/**
 * Validate UPI VPA format.
 * Format: alphanumeric(dots/hyphens allowed) @ valid_handle
 */
export function validateVpaFormat(vpa: string): { valid: boolean; username: string; handle: string; error?: string } {
  const trimmed = vpa.trim().toLowerCase();

  // Must contain exactly one @
  const parts = trimmed.split('@');
  if (parts.length !== 2) {
    return { valid: false, username: '', handle: '', error: 'VPA must contain exactly one @ symbol' };
  }

  const [username, handle] = parts;

  // Username validation: alphanumeric, dots, hyphens, underscores; 3-50 chars
  if (!/^[a-z0-9._-]{3,50}$/.test(username)) {
    return { valid: false, username, handle, error: 'VPA username must be 3-50 alphanumeric characters (dots, hyphens, underscores allowed)' };
  }

  // Handle validation: alphanumeric, 2-30 chars
  if (!/^[a-z0-9]{2,30}$/.test(handle)) {
    return { valid: false, username, handle, error: 'Invalid bank handle format' };
  }

  return { valid: true, username, handle };
}

/**
 * Look up bank from PSP handle.
 */
export function lookupBankHandle(handle: string): { bank: string; psp: string } | null {
  return PSP_HANDLES.get(handle.toLowerCase()) || null;
}

/**
 * Mock VPA resolution — simulates NPCI real-time lookup.
 * In production, this is an API call to NPCI that checks if the VPA
 * is linked to a real bank account and returns the account holder name.
 */
export function resolveVpa(vpa: string): { exists: boolean; holder_name?: string; error?: string } {
  const normalized = vpa.trim().toLowerCase();
  const mockResult = MOCK_VPA_ACCOUNTS.get(normalized);

  if (mockResult === '__FAIL__') {
    return { exists: false, error: 'VPA not linked to any bank account' };
  }

  if (mockResult === '__BLOCKED__') {
    return { exists: false, error: 'VPA has been blocked by the bank' };
  }

  if (mockResult) {
    return { exists: true, holder_name: mockResult };
  }

  // For unknown VPAs, check if the handle is valid — if so, simulate a found account
  const parts = normalized.split('@');
  if (parts.length === 2) {
    const handleInfo = PSP_HANDLES.get(parts[1]);
    if (handleInfo) {
      // Generate a plausible mock name based on username
      const username = parts[0];
      const mockName = username.charAt(0).toUpperCase() + username.slice(1).replace(/[._-]/g, ' ');
      return { exists: true, holder_name: mockName };
    }
  }

  return { exists: false, error: 'VPA handle not recognized' };
}

/**
 * Full UPI VPA validation — combines all checks.
 */
export function validateUpi(vpa: string): UpiValidationResult {
  const errors: string[] = [];

  // Step 1: Format validation
  const formatResult = validateVpaFormat(vpa);
  if (!formatResult.valid) {
    errors.push(formatResult.error!);
    return {
      valid: false,
      vpa: vpa.trim().toLowerCase(),
      bank_handle: null,
      bank_name: null,
      psp_name: null,
      account_holder_name: null,
      errors,
    };
  }

  // Step 2: Bank handle lookup
  const bankInfo = lookupBankHandle(formatResult.handle);
  if (!bankInfo) {
    errors.push(`Unrecognized UPI handle "@${formatResult.handle}". Not in NPCI PSP registry.`);
    return {
      valid: false,
      vpa: vpa.trim().toLowerCase(),
      bank_handle: formatResult.handle,
      bank_name: null,
      psp_name: null,
      account_holder_name: null,
      errors,
    };
  }

  // Step 3: Mock VPA resolution (NPCI lookup)
  const resolution = resolveVpa(vpa);
  if (!resolution.exists) {
    errors.push(resolution.error || 'VPA could not be resolved');
    return {
      valid: false,
      vpa: vpa.trim().toLowerCase(),
      bank_handle: formatResult.handle,
      bank_name: bankInfo.bank,
      psp_name: bankInfo.psp,
      account_holder_name: null,
      errors,
    };
  }

  return {
    valid: true,
    vpa: vpa.trim().toLowerCase(),
    bank_handle: formatResult.handle,
    bank_name: bankInfo.bank,
    psp_name: bankInfo.psp,
    account_holder_name: resolution.holder_name || null,
    errors: [],
  };
}
