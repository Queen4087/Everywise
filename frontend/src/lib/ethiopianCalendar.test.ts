import { describe, expect, it } from 'vitest';
import { formatDualDate, gregorianToEthiopian } from './ethiopianCalendar';

describe('ethiopianCalendar', () => {
  it('converts Ethiopian New Year (Enkutatash) 2026-09-11 to Meskerem 1, 2019 E.C.', () => {
    const res = gregorianToEthiopian('2026-09-11');
    expect(res).not.toBeNull();
    expect(res?.monthName).toBe('Meskerem');
    expect(res?.day).toBe(1);
    expect(res?.year).toBe(2019);
  });

  it('formats dual display when enabled', () => {
    expect(formatDualDate('2026-09-11', false)).toBe('2026-09-11');
    expect(formatDualDate('2026-09-11', true)).toContain('Meskerem 1, 2019 E.C.');
  });
});
