const inrIntFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrExactFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format an amount in Indian Rupees using proper Indian grouping (₹1,23,456).
 */
export function formatINR(amount: number, decimals: 0 | 2 = 0): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return decimals === 2 ? inrExactFormatter.format(safe) : inrIntFormatter.format(safe);
}

/**
 * Get today's date in YYYY-MM-DD format (local timezone).
 */
export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
