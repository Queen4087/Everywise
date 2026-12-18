import {
  formatMoneyDb,
  formatMoneyDisplay,
  isBalancedJournal,
  sumDecimals,
} from './decimal.utils';

describe('decimal.utils (Everwise monetary precision)', () => {
  it('avoids IEEE-754 floating-point drift on 0.1 + 0.2', () => {
    const sum = sumDecimals(['0.1', '0.2']);
    expect(formatMoneyDb(sum)).toBe('0.3000');
    expect(formatMoneyDisplay(sum)).toBe('0.30');
  });

  it('rounds HALF_UP to 4 decimal places for DB storage', () => {
    expect(formatMoneyDb('1234.56785')).toBe('1234.5679');
    expect(formatMoneyDb('1234.56784')).toBe('1234.5678');
  });

  it('validates balanced vs unbalanced journal totals accurately', () => {
    expect(isBalancedJournal(['450000.0000'], ['280000.0000', '170000.0000'])).toBe(true);
    expect(isBalancedJournal(['10000.0000'], ['9999.9999'])).toBe(false);
  });
});
