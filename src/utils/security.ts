/**
 * Security & Input Validation Utilities
 * Zero-Trust sanitization, XSS mitigation, and strict ledger balance assertions.
 */

/**
 * Sanitize plain text strings:
 * - Strips all HTML/script tags to prevent XSS
 * - Normalizes unicode and trims whitespace
 * - Enforces safe max length
 */
export function sanitizeText(input: string | undefined | null, maxLength = 120): string {
  if (!input || typeof input !== 'string') return '';

  return input
    .replace(/<[^>]*>?/gm, '') // Strip HTML tags
    .replace(/[^\w\s\u00C0-\u024F\u1E00-\u1EFF.,!?'"()#@₹&/+-]/gi, '') // Strip control/malicious characters
    .trim()
    .slice(0, maxLength);
}

/**
 * Sanitize notes or descriptions with slightly longer max length
 */
export function sanitizeNote(note: string | undefined | null, maxLength = 300): string {
  if (!note || typeof note !== 'string') return '';
  return note
    .replace(/<[^>]*>?/gm, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validate financial amounts to prevent overflow, negative numbers, NaN or floating exploits
 */
export function validateAmount(amount: unknown, maxLimit = 1_000_000): { valid: boolean; error?: string; cleanAmount: number } {
  const num = typeof amount === 'number' ? amount : parseFloat(String(amount));

  if (isNaN(num) || !isFinite(num)) {
    return { valid: false, error: 'Amount must be a valid number.', cleanAmount: 0 };
  }

  if (num <= 0) {
    return { valid: false, error: 'Amount must be greater than ₹0.', cleanAmount: 0 };
  }

  if (num > maxLimit) {
    return { valid: false, error: `Amount cannot exceed ₹${maxLimit.toLocaleString('en-IN')}.`, cleanAmount: 0 };
  }

  // Round strictly to 2 decimal places (paise)
  const cleanAmount = Math.round(num * 100) / 100;
  return { valid: true, cleanAmount };
}

/**
 * Validate expense splits before submission
 */
export function validateExpenseData(data: {
  title: string;
  amount: number;
  paidBy: string;
  splitAmong: string[];
  splitType: string;
  exactAmounts?: Record<string, number>;
}): { valid: boolean; error?: string } {
  if (!data.title || !data.title.trim()) {
    return { valid: false, error: 'Expense title is required.' };
  }

  const amtCheck = validateAmount(data.amount);
  if (!amtCheck.valid) {
    return { valid: false, error: amtCheck.error };
  }

  if (!data.paidBy) {
    return { valid: false, error: 'Payer must be specified.' };
  }

  if (!Array.isArray(data.splitAmong) || data.splitAmong.length === 0) {
    return { valid: false, error: 'Must split among at least one flatmate.' };
  }

  if (data.splitType === 'EXACT' && data.exactAmounts) {
    const sum = Object.values(data.exactAmounts).reduce((a, b) => a + (parseFloat(String(b)) || 0), 0);
    const diff = Math.abs(amtCheck.cleanAmount - sum);
    if (diff > 0.05) {
      return {
        valid: false,
        error: `Manual split sum (₹${sum.toFixed(2)}) must equal total amount (₹${amtCheck.cleanAmount.toFixed(2)}).`,
      };
    }
  }

  return { valid: true };
}

/**
 * Sanitize UPI ID string (e.g. name@okaxis)
 */
export function sanitizeUpiId(input: string | undefined | null): string {
  if (!input || typeof input !== 'string') return '';
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._\-@]/gi, '')
    .slice(0, 60);
}

/**
 * Sanitize Phone number string (e.g. +91 9848012345)
 */
export function sanitizePhone(input: string | undefined | null): string {
  if (!input || typeof input !== 'string') return '';
  return input
    .trim()
    .replace(/[^\d+]/g, '')
    .slice(0, 16);
}

/**
 * Validate settlement parameters before database insertion
 */
export function validateSettlementData(data: {
  payerId: string;
  receiverId: string;
  amount: unknown;
  currentUserId: string;
  mode: 'REQUEST' | 'DIRECT';
}): { valid: boolean; error?: string; cleanAmount: number } {
  if (!data.payerId || !data.receiverId) {
    return { valid: false, error: 'Payer and receiver IDs are required.', cleanAmount: 0 };
  }

  if (data.payerId === data.receiverId) {
    return { valid: false, error: 'Cannot record a settlement with yourself.', cleanAmount: 0 };
  }

  const amtCheck = validateAmount(data.amount);
  if (!amtCheck.valid) {
    return { valid: false, error: amtCheck.error, cleanAmount: 0 };
  }

  // Authorization handshake rule:
  // - REQUEST (status PENDING): current user must be the payer (debtor marking paid)
  // - DIRECT (status CONFIRMED): current user must be the receiver (creditor confirming receipt)
  if (data.mode === 'REQUEST' && data.currentUserId !== data.payerId) {
    return {
      valid: false,
      error: 'Only the debtor who made the payment can request a settlement confirmation.',
      cleanAmount: 0,
    };
  }

  if (data.mode === 'DIRECT' && data.currentUserId !== data.receiverId) {
    return {
      valid: false,
      error: 'Only the receiver of the funds can directly mark a settlement as confirmed.',
      cleanAmount: 0,
    };
  }

  return { valid: true, cleanAmount: amtCheck.cleanAmount };
}
