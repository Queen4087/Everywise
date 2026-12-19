import Decimal from 'decimal.js';

// Configure high-precision financial arithmetic with standard HALF_UP rounding
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type MoneyInput = Decimal.Value;

export function toDecimal(value: MoneyInput): Decimal {
  return new Decimal(value);
}

/**
 * Format monetary decimal to fixed 4-decimal string matching DECIMAL(18,4) storage.
 */
export function formatMoneyDb(value: MoneyInput): string {
  return toDecimal(value).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
}

/**
 * Format display currency string to 2 decimal places without floating-point drift.
 */
export function formatMoneyDisplay(value: MoneyInput): string {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function sumDecimals(values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, current) => acc.plus(toDecimal(current)), new Decimal(0));
}

/**
 * Verify that debits equal credits within exact zero tolerance.
 */
export function isBalancedJournal(debits: MoneyInput[], credits: MoneyInput[]): boolean {
  const totalDebits = sumDecimals(debits).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const totalCredits = sumDecimals(credits).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  return totalDebits.equals(totalCredits);
}

/**
 * Format a UTC Date or YYYY-MM-DD string to YYYY-MM-DD date-only string.
 */
export function toIsoDateOnly(value: Date | string): string {
  if (typeof value === 'string') {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    if (match) return match[1];
  }
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10);
}

/**
 * Parse a YYYY-MM-DD string into a UTC midnight Date object suitable for PostgreSQL @db.Date columns.
 */
export function parseDateOnlyUtc(value: string): Date {
  const iso = toIsoDateOnly(value);
  const [year, month, day] = iso.split('-').map((part) => Number(part));
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Compute percentage safely using Decimal arithmetic rounded HALF_UP to 2 decimals.
 * Returns null if denominator is zero.
 */
export function formatPercentSafe(numerator: MoneyInput, denominator: MoneyInput): string | null {
  const denom = toDecimal(denominator);
  if (denom.isZero()) return null;
  return toDecimal(numerator)
    .div(denom)
    .times(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2);
}

/**
 * Normalize monetary string strictly rejecting invalid inputs or more than 4 decimal places.
 */
export function assertValidMoneyString(value: string, fieldName = 'amount'): Decimal {
  if (typeof value !== 'string' || !/^-?\d+(\.\d{1,4})?$/.test(value.trim())) {
    throw new Error(`${fieldName} must be a valid decimal string with up to 4 decimal places.`);
  }
  return toDecimal(value.trim()).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
}
