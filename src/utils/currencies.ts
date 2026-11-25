export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
  isPrefixSymbol: boolean;
}

// Curated symbols and prefix preferences for world currencies
const CURRENCY_SYMBOL_OVERRIDES: Record<string, { symbol: string; isPrefix?: boolean; name?: string }> = {
  EUR: { symbol: '€', isPrefix: true, name: 'Euro' },
  USD: { symbol: '$', isPrefix: true, name: 'US Dollar' },
  GBP: { symbol: '£', isPrefix: true, name: 'British Pound' },
  JPY: { symbol: '¥', isPrefix: true, name: 'Japanese Yen' },
  CNY: { symbol: '¥', isPrefix: true, name: 'Chinese Yuan' },
  CHF: { symbol: 'CHF', isPrefix: false, name: 'Swiss Franc' },
  BAM: { symbol: 'BAM', isPrefix: false, name: 'Bosnia-Herzegovina Convertible Mark' },
  AUD: { symbol: 'A$', isPrefix: true, name: 'Australian Dollar' },
  CAD: { symbol: 'C$', isPrefix: true, name: 'Canadian Dollar' },
  NZD: { symbol: 'NZ$', isPrefix: true, name: 'New Zealand Dollar' },
  HKD: { symbol: 'HK$', isPrefix: true, name: 'Hong Kong Dollar' },
  SGD: { symbol: 'S$', isPrefix: true, name: 'Singapore Dollar' },
  TRY: { symbol: '₺', isPrefix: true, name: 'Turkish Lira' },
  INR: { symbol: '₹', isPrefix: true, name: 'Indian Rupee' },
  KRW: { symbol: '₩', isPrefix: true, name: 'South Korean Won' },
  PLN: { symbol: 'zł', isPrefix: false, name: 'Polish Zloty' },
  SEK: { symbol: 'kr', isPrefix: false, name: 'Swedish Krona' },
  NOK: { symbol: 'kr', isPrefix: false, name: 'Norwegian Krone' },
  DKK: { symbol: 'kr', isPrefix: false, name: 'Danish Krone' },
  ISK: { symbol: 'kr', isPrefix: false, name: 'Icelandic Króna' },
  CZK: { symbol: 'Kč', isPrefix: false, name: 'Czech Koruna' },
  HUF: { symbol: 'Ft', isPrefix: false, name: 'Hungarian Forint' },
  RON: { symbol: 'lei', isPrefix: false, name: 'Romanian Leu' },
  BGN: { symbol: 'лв', isPrefix: false, name: 'Bulgarian Lev' },
  RSD: { symbol: 'RSD', isPrefix: false, name: 'Serbian Dinar' },
  ALL: { symbol: 'ALL', isPrefix: false, name: 'Albanian Lek' },
  MKD: { symbol: 'MKD', isPrefix: false, name: 'Macedonian Denar' },
  RUB: { symbol: '₽', isPrefix: true, name: 'Russian Ruble' },
  UAH: { symbol: '₴', isPrefix: true, name: 'Ukrainian Hryvnia' },
  BRL: { symbol: 'R$', isPrefix: true, name: 'Brazilian Real' },
  MXN: { symbol: 'MX$', isPrefix: true, name: 'Mexican Peso' },
  ARS: { symbol: 'AR$', isPrefix: true, name: 'Argentine Peso' },
  CLP: { symbol: 'CL$', isPrefix: true, name: 'Chilean Peso' },
  COP: { symbol: 'CO$', isPrefix: true, name: 'Colombian Peso' },
  ZAR: { symbol: 'R', isPrefix: true, name: 'South African Rand' },
  AED: { symbol: 'AED', isPrefix: false, name: 'UAE Dirham' },
  SAR: { symbol: 'SAR', isPrefix: false, name: 'Saudi Riyal' },
  ILS: { symbol: '₪', isPrefix: true, name: 'Israeli New Shekel' },
  THB: { symbol: '฿', isPrefix: true, name: 'Thai Baht' },
  VND: { symbol: '₫', isPrefix: false, name: 'Vietnamese Dong' },
  PHP: { symbol: '₱', isPrefix: true, name: 'Philippine Peso' },
  IDR: { symbol: 'Rp', isPrefix: true, name: 'Indonesian Rupiah' },
  MYR: { symbol: 'RM', isPrefix: true, name: 'Malaysian Ringgit' },
  TWD: { symbol: 'NT$', isPrefix: true, name: 'New Taiwan Dollar' },
  NGN: { symbol: '₦', isPrefix: true, name: 'Nigerian Naira' },
  EGP: { symbol: 'E£', isPrefix: true, name: 'Egyptian Pound' },
  MAD: { symbol: 'MAD', isPrefix: false, name: 'Moroccan Dirham' },
  TND: { symbol: 'TND', isPrefix: false, name: 'Tunisian Dinar' },
  KES: { symbol: 'KSh', isPrefix: true, name: 'Kenyan Shilling' },
};

// Comprehensive ISO 4217 fallback list in case runtime lacks Intl.supportedValuesOf
const FALLBACK_ISO_CURRENCIES = [
  'EUR', 'USD', 'GBP', 'CHF', 'BAM', 'JPY', 'CAD', 'AUD', 'CNY', 'SEK',
  'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'RSD', 'ALL', 'MKD',
  'TRY', 'INR', 'KRW', 'HKD', 'SGD', 'NZD', 'MXN', 'BRL', 'ARS', 'CLP',
  'COP', 'PEN', 'UYU', 'ZAR', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR',
  'JOD', 'ILS', 'EGP', 'MAD', 'TND', 'NGN', 'KES', 'GHS', 'ETB', 'THB',
  'VND', 'IDR', 'MYR', 'PHP', 'TWD', 'PKR', 'BDT', 'LKR', 'NPR', 'UAH',
  'GEL', 'AMD', 'AZN', 'KZT', 'UZS', 'ISK', 'MDL', 'BYN', 'RUB', 'CRC',
  'DOP', 'GTQ', 'HNL', 'JMD', 'NIO', 'PAB', 'PYG', 'BOB', 'TTD', 'XCD',
  'XOF', 'XAF', 'XPF', 'MUR', 'SCR', 'MZN', 'ZMW', 'BWP', 'NAD', 'TZS',
  'UGX', 'RWF', 'MGA', 'AOA', 'DZD', 'LYD', 'LBP', 'IQD', 'IRR', 'SYP',
  'YER', 'AFN', 'MMK', 'KHR', 'LAK', 'MNT', 'BND', 'FJD', 'PGK', 'WST',
];

export const DEFAULT_MAIN_CURRENCY = 'EUR';
export const DEFAULT_RECENT_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'BAM'];

let cachedCatalog: CurrencyInfo[] | null = null;
let cachedCatalogMap: Map<string, CurrencyInfo> | null = null;

function resolveSymbolAndPlacement(code: string): { symbol: string; isPrefixSymbol: boolean } {
  const override = CURRENCY_SYMBOL_OVERRIDES[code];
  if (override) {
    return {
      symbol: override.symbol,
      isPrefixSymbol: override.isPrefix ?? !/^[A-Z]{2,3}$/.test(override.symbol),
    };
  }

  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(1);
    const curPart = parts.find(p => p.type === 'currency')?.value || code;
    const isAlphaCode = /^[A-Z]{2,4}$/.test(curPart);
    return {
      symbol: curPart,
      isPrefixSymbol: !isAlphaCode,
    };
  } catch {
    return {
      symbol: code,
      isPrefixSymbol: false,
    };
  }
}

export function getAllCurrencies(): CurrencyInfo[] {
  if (cachedCatalog) return cachedCatalog;

  let codes: string[] = [];
  try {
    const intlAny = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    if (typeof intlAny.supportedValuesOf === 'function') {
      codes = intlAny.supportedValuesOf('currency');
    }
  } catch {
    // Fallback below
  }

  const mergedCodes = Array.from(new Set([...(codes || []), ...FALLBACK_ISO_CURRENCIES]))
    .map(c => c.toUpperCase())
    .filter(c => /^[A-Z]{3}$/.test(c));

  let displayNames: Intl.DisplayNames | null = null;
  try {
    displayNames = new Intl.DisplayNames(['en'], { type: 'currency' });
  } catch {
    displayNames = null;
  }

  cachedCatalog = mergedCodes
    .map(code => {
      const override = CURRENCY_SYMBOL_OVERRIDES[code];
      let name = override?.name || '';
      if (!name && displayNames) {
        try {
          name = displayNames.of(code) || code;
        } catch {
          name = code;
        }
      }
      if (!name) name = code;
      const { symbol, isPrefixSymbol } = resolveSymbolAndPlacement(code);
      return {
        code,
        name,
        symbol,
        isPrefixSymbol,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  cachedCatalogMap = new Map(cachedCatalog.map(c => [c.code, c]));
  return cachedCatalog;
}

export function getCurrencyInfo(code: string | undefined | null): CurrencyInfo {
  const normalized = (code || DEFAULT_MAIN_CURRENCY).trim().toUpperCase();
  if (!cachedCatalogMap) {
    getAllCurrencies();
  }
  const found = cachedCatalogMap?.get(normalized);
  if (found) return found;

  const { symbol, isPrefixSymbol } = resolveSymbolAndPlacement(normalized);
  return {
    code: normalized,
    name: normalized,
    symbol,
    isPrefixSymbol,
  };
}

export function getCurrencySymbol(code: string | undefined | null): string {
  return getCurrencyInfo(code).symbol;
}

/**
 * Formats a numeric value using Italian decimal/thousand separators (`it-IT`),
 * pairing symbolic currencies as prefix (e.g. `€51,13`, `$45,00`)
 * and alphabetic ISO/local codes as suffix (e.g. `100,00 BAM`, `50,00 CHF`).
 */
export function formatCurrencyAmount(
  amount: number | undefined | null,
  currencyCode: string = DEFAULT_MAIN_CURRENCY,
  options?: {
    minimumFractionDigits?: number;
    maximumFractionDigits?: number;
    preferCode?: boolean;
  }
): string {
  const val = Number(amount) || 0;
  const minDigits = options?.minimumFractionDigits ?? 2;
  const maxDigits = options?.maximumFractionDigits ?? 2;

  const formattedNumber = val.toLocaleString('it-IT', {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  });

  const info = getCurrencyInfo(currencyCode);
  if (options?.preferCode) {
    return `${formattedNumber} ${info.code}`;
  }

  if (info.isPrefixSymbol) {
    if (val < 0) {
      const absFormatted = Math.abs(val).toLocaleString('it-IT', {
        minimumFractionDigits: minDigits,
        maximumFractionDigits: maxDigits,
      });
      return `-${info.symbol}${absFormatted}`;
    }
    return `${info.symbol}${formattedNumber}`;
  }

  return `${formattedNumber} ${info.symbol}`;
}

export function formatExchangeRate(rate: number | undefined | null, decimals = 4): string {
  if (rate === undefined || rate === null || isNaN(rate) || rate <= 0) return '—';
  const effectiveDecimals = rate < 0.01 ? 6 : rate < 1 ? 4 : decimals;
  return rate.toLocaleString('it-IT', {
    minimumFractionDigits: Math.min(2, effectiveDecimals),
    maximumFractionDigits: effectiveDecimals,
  });
}
