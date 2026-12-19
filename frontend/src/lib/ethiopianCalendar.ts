/**
 * Lightweight Gregorian -> Ethiopian Calendar (Ge'ez) dual-display helper.
 * Exact JDN conversion algorithm for Ethiopia's 13-month calendar (12 x 30 days + Pagume).
 */

const ETHIOPIAN_MONTHS_EN = [
  'Meskerem',
  'Tikimt',
  'Hidar',
  'Tahsas',
  'Tir',
  'Yekatit',
  'Megabit',
  'Miazia',
  'Ginbot',
  'Sene',
  'Hamle',
  'Nehase',
  'Pagume',
];

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

export function gregorianToEthiopian(isoDate: string): {
  year: number;
  month: number;
  day: number;
  monthName: string;
  formatted: string;
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  const gy = Number(match[1]);
  const gm = Number(match[2]);
  const gd = Number(match[3]);

  const jdn = gregorianToJdn(gy, gm, gd);
  const r = (jdn - 1723856) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year =
    4 * Math.floor((jdn - 1723856) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  const monthName = ETHIOPIAN_MONTHS_EN[month - 1] ?? `Month ${month}`;
  return {
    year,
    month,
    day,
    monthName,
    formatted: `${monthName} ${day}, ${year} E.C.`,
  };
}

export function formatDualDate(isoDate: string, dual = false): string {
  if (!dual) return isoDate;
  const eth = gregorianToEthiopian(isoDate);
  return eth ? `${isoDate} (${eth.formatted})` : isoDate;
}
