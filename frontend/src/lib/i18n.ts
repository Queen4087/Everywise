export type AppLocale = 'en' | 'am' | 'om';

export const LOCALE_LABELS: Record<AppLocale, string> = {
  en: 'English',
  am: 'አማርኛ',
  om: 'Afaan Oromo',
};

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

export function translateNavLabel(label: string, locale: AppLocale): string {
  return NAV_TRANSLATIONS[locale]?.[label] ?? label;
}
