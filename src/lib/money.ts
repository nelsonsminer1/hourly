/** Rate (e.g. 92.5) -> whole cents (9250) */
export const toCents = (amount: number): number => Math.round(amount * 100);

/** Minutes -> hours rounded to 2 decimals, the precision shown on invoices */
export const hoursFromMinutes = (minutes: number): number => Math.round((minutes * 100) / 60) / 100;

/**
 * Hours (2 dp) × rate, in cents. Uses whole hundredths of an hour and whole cents
 * so the amount always equals what the invoice shows (no floating-point drift).
 */
export function amountCents(hours: number, rate: number): number {
  return Math.round((Math.round(hours * 100) * toCents(rate)) / 100);
}

export function taxCents(subtotalCents: number, taxRatePercent: number): number {
  if (!taxRatePercent) return 0;
  return Math.round((subtotalCents * taxRatePercent) / 100);
}

export function formatMoney(cents: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);
  } catch {
    return (cents / 100).toFixed(2);
  }
}
