/**
 * Utility helpers for Italian locale number formatting and decimal input handling.
 * In Italian locale, decimals are separated by a comma (,) and thousands by a dot (.).
 */

/**
 * Formats a number with comma decimal separator (e.g. 12.5 -> "12,50", 1250 -> "1.250,00").
 */
export function formatDecimal(val: number | undefined | null, decimals = 2): string {
  if (val === undefined || val === null || isNaN(val)) return '0,00';
  return val.toLocaleString('it-IT', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Converts a numeric value to an input-friendly string with comma decimal separator.
 * (e.g. 12.5 -> "12,50", 0 -> "")
 */
export function numberToInputString(
  val: number | undefined | null,
  fallbackEmpty = false,
  decimals = 2
): string {
  if (val === undefined || val === null || isNaN(val)) return fallbackEmpty ? '' : '0,00';
  if (val === 0 && fallbackEmpty) return '';
  if (decimals > 2) {
    // Trim trailing zeroes past 2 decimals so rates like 0,511300 read cleanly as 0,5113
    const fixed = val.toFixed(decimals);
    const trimmed = fixed.replace(/(\.\d{2,}?)0+$/, '$1');
    return trimmed.replace('.', ',');
  }
  return val.toFixed(decimals).replace('.', ',');
}

/**
 * Robust parser for amounts entered with comma or point.
 * Strips currency symbols/codes and whitespace, handles both "12,50" and "12.50" as well as "1.250,50".
 */
export function parseItalianNumber(input: string | number | undefined | null): number {
  if (input === undefined || input === null) return 0;
  if (typeof input === 'number') return isNaN(input) ? 0 : input;

  const clean = input
    .trim()
    .replace(/[^\d.,-]/g, '');

  if (!clean) return 0;

  // If contains both '.' and ',', assume '.' is thousands separator and ',' is decimal (e.g. 1.250,50)
  if (clean.includes('.') && clean.includes(',')) {
    const normalized = clean.replace(/\./g, '').replace(',', '.');
    const parsed = parseFloat(normalized);
    return isNaN(parsed) ? 0 : parsed;
  }

  // If contains only comma, treat as decimal separator (e.g. 12,50)
  if (clean.includes(',')) {
    const normalized = clean.replace(',', '.');
    const parsed = parseFloat(normalized);
    return isNaN(parsed) ? 0 : parsed;
  }

  // Standard float
  const parsed = parseFloat(clean);
  return isNaN(parsed) ? 0 : parsed;
}

/**
 * Normalizes input text as the user types:
 * - Automatically converts '.' to ','
 * - Ensures at most one comma exists
 * - Allows only digits, minus (at start), and comma
 * - Limits to `maxDecimals` decimal places after comma (default 2; use 6 for FX rates)
 */
export function normalizeDecimalInput(val: string, maxDecimals = 2): string {
  if (!val) return '';

  // Replace any dot with comma immediately
  let formatted = val.replace(/\./g, ',');

  // Allow optional negative sign at start
  const isNegative = formatted.startsWith('-');
  formatted = formatted.replace(/-/g, '');

  // Keep only digits and commas
  formatted = formatted.replace(/[^\d,]/g, '');

  // Ensure only one comma
  const parts = formatted.split(',');
  if (parts.length > 2) {
    formatted = `${parts[0]},${parts.slice(1).join('')}`;
  }

  // Limit decimals
  const commaIdx = formatted.indexOf(',');
  if (commaIdx !== -1) {
    const integerPart = formatted.slice(0, commaIdx);
    const decimalPart = formatted.slice(commaIdx + 1).slice(0, maxDecimals);
    formatted = `${integerPart},${decimalPart}`;
  }

  return isNegative ? `-${formatted}` : formatted;
}

/**
 * Rounds a number cleanly to 2 decimal places (or specified decimals) avoiding floating-point noise and -0.
 */
export function round2(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Parses a decimal string, rounds it to `decimals` places, and returns the formatted Italian comma string.
 */
export function roundDecimalString(val: string, fallbackEmpty = false, decimals = 2): string {
  const trimmed = (val || '').trim();
  if (!trimmed) return fallbackEmpty ? '' : numberToInputString(0, false, decimals);
  const parsed = parseItalianNumber(trimmed);
  const factor = Math.pow(10, decimals);
  const rounded = Math.round((parsed + Number.EPSILON) * factor) / factor;
  return numberToInputString(Object.is(rounded, -0) ? 0 : rounded, fallbackEmpty, decimals);
}

/**
 * Consistent UI date/time locale (English labels, European day-month-year & 24h clock).
 * Numeric/currency decimals remain in `it-IT` comma format.
 */
export const APP_DATE_LOCALE = 'en-GB';

/**
 * Formats an ISO YYYY-MM-DD date string as "18 Nov 2026" (or Italian equivalent).
 */
export function formatShortDate(dateStr: string, lang?: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(`${dateStr}T00:00:00`);
    if (isNaN(d.getTime())) return dateStr;
    const locale = lang === 'it' ? 'it-IT' : APP_DATE_LOCALE;
    return d.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

/**
 * Formats an ISO YYYY-MM-DD date string as "Thu, 18 Nov" (or Italian equivalent).
 */
export function formatWeekdayDayMonth(dateStr: string, lang?: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(`${dateStr}T00:00:00`);
    if (isNaN(d.getTime())) return dateStr;
    const locale = lang === 'it' ? 'it-IT' : APP_DATE_LOCALE;
    return d.toLocaleDateString(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return dateStr;
  }
}

/**
 * Formats a Date object as "November 2026" (en-GB).
 */
export function formatMonthYear(date: Date): string {
  if (!date || isNaN(date.getTime())) return '';
  return date.toLocaleDateString(APP_DATE_LOCALE, {
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Formats a Date object as 24-hour time "14:05" (en-GB).
 */
export function formatTime24(date: Date): string {
  if (!date || isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(APP_DATE_LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Formats a Date object as local calendar YYYY-MM-DD (never UTC-shifted).
 */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns today's local calendar date as YYYY-MM-DD.
 */
export function getLocalTodayDateString(): string {
  return getLocalDateString(new Date());
}

/**
 * Returns yesterday's local calendar date as YYYY-MM-DD.
 */
export function getLocalYesterdayDateString(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getLocalDateString(d);
}

