import * as React from 'react';

export type AppLocale = 'en' | 'am' | 'om';

export const LOCALE_LABELS: Record<AppLocale, string> = {
  en: 'English',
  am: 'አማርኛ',
  om: 'Afaan Oromo',
};

const LOCALE_STORAGE_KEY = 'everwise_locale';
const LOCALE_EVENT = 'everwise:locale-changed';

export function getSavedLocale(): AppLocale {
  if (typeof window === 'undefined') return 'en';
  const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  return saved === 'am' || saved === 'om' ? saved : 'en';
}

export function setAppLocale(next: AppLocale): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    window.dispatchEvent(new CustomEvent<AppLocale>(LOCALE_EVENT, { detail: next }));
  }
}

export function useAppLocale(): [AppLocale, (next: AppLocale) => void] {
  const [locale, setLocale] = React.useState<AppLocale>(getSavedLocale);

  React.useEffect(() => {
    const handler = (ev: Event) => {
      const next = (ev as CustomEvent<AppLocale>).detail;
      if (next === 'en' || next === 'am' || next === 'om') {
        setLocale(next);
      }
    };
    window.addEventListener(LOCALE_EVENT, handler);
    return () => window.removeEventListener(LOCALE_EVENT, handler);
  }, []);

  return [locale, setAppLocale];
}

const NAV_TRANSLATIONS: Record<AppLocale, Record<string, string>> = {
  en: {
    Overview: 'Overview',
    Sales: 'Sales',
    Purchases: 'Purchases',
    Inventory: 'Inventory',
    'Customers & AR/AP': 'Customers & AR/AP',
    'Receipts (OCR)': 'Receipts (OCR)',
    Transactions: 'Transactions',
    'Cash Flow': 'Cash Flow',
    Reports: 'Reports',
    'Everwise AI': 'Everwise AI',
    Forecasting: 'Forecasting',
    Accounting: 'Accounting',
    Branches: 'Branches',
    Team: 'Team',
    Settings: 'Settings',
  },
  am: {
    Overview: 'አጠቃላይ እይታ',
    Sales: 'ሽያጭ',
    Purchases: 'ግዢ',
    Inventory: 'ክምችት',
    'Customers & AR/AP': 'ደንበኞች እና ዕዳ',
    'Receipts (OCR)': 'ደረሰኝ ስካነር',
    Transactions: 'ግብይቶች',
    'Cash Flow': 'የገንዘብ ፍሰት',
    Reports: 'ሪፖርቶች',
    'Everwise AI': 'Everwise AI',
    Forecasting: 'ትንበያ',
    Accounting: 'ሂሳብ አያያዝ',
    Branches: 'ቅርንጫፎች',
    Team: 'ቡድን',
    Settings: 'ቅንብሮች',
  },
  om: {
    Overview: 'Cuunfaa',
    Sales: 'Gurgurtaa',
    Purchases: 'Bittaa',
    Inventory: 'Kuusaa',
    'Customers & AR/AP': 'Maamiltoota & Liqii',
    'Receipts (OCR)': 'Nagahee (OCR)',
    Transactions: 'Daddabarsa',
    'Cash Flow': 'Yaa’a Maallaqaa',
    Reports: 'Gabaasaalee',
    'Everwise AI': 'Everwise AI',
    Forecasting: 'Raaga',
    Accounting: 'Herrega',
    Branches: 'Dameelee',
    Team: 'Garee',
    Settings: 'Qindaa’ina',
  },
};

const UI_STRINGS: Record<AppLocale, Record<string, string>> = {
  en: {
    dashboardSubtitle: 'Live figures reconciled directly from posted double-entry general ledger entries',
    recordTransaction: 'Record Transaction',
    viewStatements: 'View Statements',
    netRevenue: 'Net Revenue',
    grossProfit: 'Gross Profit',
    netProfit: 'Net Profit',
    margin: 'Margin',
    totalLiquidCash: 'Total Liquid Cash',
    liquidBreakdown: 'Cash + Bank + Mobile Money',
    receivablesPayables: 'Receivables / Payables',
    revenueVsExpenses: 'Revenue vs Expenses Trend',
    signOut: 'Sign out',
    newBusiness: 'New Business',
  },
  am: {
    dashboardSubtitle: 'በቀጥታ ከተመዘገበው ድርብ-መዝገብ ዋና መዝገብ የተረጋገጡ ወቅታዊ አሃዞች',
    recordTransaction: 'ግብይት መዝግብ',
    viewStatements: 'መግለጫዎችን እይ',
    netRevenue: 'የተጣራ ገቢ',
    grossProfit: 'ጠቅላላ ትርፍ',
    netProfit: 'የተጣራ ትርፍ',
    margin: 'ህዳግ',
    totalLiquidCash: 'ጠቅላላ ጥሬ ገንዘብ',
    liquidBreakdown: 'ጥሬ ገንዘብ + ባንክ + ሞባይል ገንዘብ',
    receivablesPayables: 'ተቀባይ / ተከፋይ ዕዳ',
    revenueVsExpenses: 'የገቢ እና የወጪ ንጽጽር',
    signOut: 'ውጣ',
    newBusiness: 'አዲስ ንግድ',
  },
  om: {
    dashboardSubtitle: 'Lakkoofsota kallattiin galmee herregaa dachaa mirkanaa’an irraa fudhataman',
    recordTransaction: 'Daddabarsa Galmeessi',
    viewStatements: 'Ibsaalee Ilaali',
    netRevenue: 'Galii Qulqulluu',
    grossProfit: 'Bu’aa Waliigalaa',
    netProfit: 'Bu’aa Qulqulluu',
    margin: 'Qarqara',
    totalLiquidCash: 'Maallaqa Qophaa’aa Waliigalaa',
    liquidBreakdown: 'Maallaqa Harkaa + Baankii + Moobaayila',
    receivablesPayables: 'Fudhamaa / Kaffalamaa',
    revenueVsExpenses: 'Adeemsa Galii fi Baasii',
    signOut: 'Ba’i',
    newBusiness: 'Daldala Haaraa',
  },
};

export function translateNavLabel(label: string, locale: AppLocale): string {
  return NAV_TRANSLATIONS[locale]?.[label] ?? label;
}

export function t(key: string, locale: AppLocale): string {
  return UI_STRINGS[locale]?.[key] ?? UI_STRINGS.en[key] ?? key;
}
