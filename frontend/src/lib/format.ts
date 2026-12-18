import Decimal from 'decimal.js';

/**
 * Format decimal string amounts into ETB (or specified currency) without floating-point rounding drift.
 */
export function formatCurrency(amount: string | number, currency = 'ETB'): string {
  const dec = new Decimal(amount);
  const fixed = dec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  const [integerPart, fractionPart] = fixed.split('.');
  const formattedInt = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${formattedInt}.${fractionPart}`;
}
