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
