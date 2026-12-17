import { Account, TransactionType } from '../types';
import { getAllCurrencies, getCurrencyInfo } from './currencies';
import { parseItalianNumber } from './format';

export interface ParsedExpenseIntake {
  cents: number | null;
  amount: number | null;
  currency?: string;
  note?: string;
  type?: TransactionType;
  accountQuery?: string;
}

const MAX_POS_CENTS = 9999999;

const PREFIX_SYMBOL_TO_CURRENCY: Array<{ pattern: RegExp; code: string; ambiguousGroup?: string[] }> = [
  { pattern: /\bUS\$/i, code: 'USD' },
  { pattern: /\bA\$/i, code: 'AUD' },
  { pattern: /\bC\$/i, code: 'CAD' },
  { pattern: /\bNZ\$/i, code: 'NZD' },
  { pattern: /\bHK\$/i, code: 'HKD' },
  { pattern: /\bS\$/i, code: 'SGD' },
  { pattern: /\bR\$/i, code: 'BRL' },
  { pattern: /€/, code: 'EUR' },
  { pattern: /£/, code: 'GBP' },
  { pattern: /₺/, code: 'TRY' },
  { pattern: /₹/, code: 'INR' },
  { pattern: /₩/, code: 'KRW' },
  { pattern: /₴/, code: 'UAH' },
  { pattern: /₽/, code: 'RUB' },
  { pattern: /₪/, code: 'ILS' },
  { pattern: /฿/, code: 'THB' },
  { pattern: /₱/, code: 'PHP' },
  { pattern: /₫/, code: 'VND' },
  { pattern: /zł/i, code: 'PLN' },
  { pattern: /Kč/i, code: 'CZK' },
  {
    pattern: /\$/,
    code: 'USD',
    ambiguousGroup: ['USD', 'AUD', 'CAD', 'NZD', 'HKD', 'SGD', 'MXN', 'ARS', 'CLP', 'COP'],
  },
  {
    pattern: /¥/,
    code: 'JPY',
    ambiguousGroup: ['JPY', 'CNY'],
  },
  {
    pattern: /\bkr\b/i,
    code: 'SEK',
    ambiguousGroup: ['SEK', 'NOK', 'DKK', 'ISK'],
  },
];

function detectCurrencyCode(text: string, mainCurrency: string): string | undefined {
  if (!text) return undefined;
  const upperMain = (mainCurrency || 'EUR').toUpperCase();
  const knownCodes = new Set(getAllCurrencies().map(c => c.code));

  // Explicit 3-letter ISO currency code takes highest priority (e.g. "USD 12.50", "12,50 CHF")
  const isoMatches = text.match(/\b[A-Z]{3}\b/g);
  if (isoMatches) {
    for (const candidate of isoMatches) {
      if (knownCodes.has(candidate)) {
        return candidate;
      }
    }
  }

  for (const entry of PREFIX_SYMBOL_TO_CURRENCY) {
    if (entry.pattern.test(text)) {
      if (entry.ambiguousGroup && entry.ambiguousGroup.includes(upperMain)) {
        return upperMain;
      }
      return entry.code;
    }
  }

  return undefined;
}

function parseMatchedNumberString(numStr: string): number | null {
  const clean = numStr.trim().replace(/\s+/g, '');
  if (!clean) return null;

  // Ambiguous single separator check:
  // "1.250" or "1,250" -> 3 digits after single separator can be thousands OR decimals,
  // but in retail prices "12.50" / "12,50" / "12.5" has 1-2 decimals, whereas "1.250,50" has both.
  if (clean.includes('.') && clean.includes(',')) {
    const lastDot = clean.lastIndexOf('.');
    const lastComma = clean.lastIndexOf(',');
    if (lastComma > lastDot) {
      // European: 1.250,50
      const parsed = parseFloat(clean.replace(/\./g, '').replace(',', '.'));
      return Number.isFinite(parsed) ? parsed : null;
    }
    // US: 1,250.50
    const parsed = parseFloat(clean.replace(/,/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (clean.includes(',')) {
    const parts = clean.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      const parsed = parseFloat(`${parts[0]}.${parts[1]}`);
      return Number.isFinite(parsed) ? parsed : null;
    }
    if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && Number(parts[0]) >= 1) {
      // e.g. "1,250" -> 1250
      const parsed = parseFloat(clean.replace(/,/g, ''));
      return Number.isFinite(parsed) ? parsed : null;
    }
    const parsed = parseItalianNumber(clean);
    return parsed > 0 ? parsed : null;
  }

  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length === 2 && parts[1].length <= 2) {
      const parsed = parseFloat(clean);
      return Number.isFinite(parsed) ? parsed : null;
    }
    if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && Number(parts[0]) >= 1) {
      // e.g. "1.250" -> 1250
      const parsed = parseFloat(clean.replace(/\./g, ''));
      return Number.isFinite(parsed) ? parsed : null;
    }
    const parsed = parseFloat(clean);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const parsed = parseFloat(clean);
  return Number.isFinite(parsed) ? parsed : null;
}

function cleanRemainingNoteText(rawRemainder: string, detectedCurrency?: string): string | undefined {
  let cleaned = rawRemainder
    // Strip common currency symbols left adjacent to removed numbers
    .replace(/(?:\bUS\$|\bA\$|\bC\$|\bNZ\$|\bHK\$|\bS\$|\bR\$|[€£$¥₺₹₩₴₽₪฿₱₫])/g, ' ');

  if (detectedCurrency) {
    cleaned = cleaned.replace(new RegExp(`\\b${detectedCurrency}\\b`, 'gi'), ' ');
  }

  cleaned = cleaned
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading Apple Wallet phrasing and prepositions repeatedly (e.g. "You just payed ... at ...")
  for (let i = 0; i < 3; i++) {
    const next = cleaned
      .replace(/^[\s|•·—–\-/:;,@]+|[\s|•·—–\-/:;,@]+$/g, '')
      .replace(/^(?:you\s+just\s+(?:paid|payed)|you\s+paid|paid|spent|at|@|for|from|to)\b[\s:|-]*/i, '')
      .replace(/\b(?:at|@)\s*$/i, '')
      .trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  // Strip stray ISO currency code if that's all that remains
  if (/^[A-Z]{3}$/.test(cleaned)) {
    return undefined;
  }

  cleaned = cleaned.replace(/^[\s|•·—–\-/:;,@]+|[\s|•·—–\-/:;,@]+$/g, '').trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Parses clipboard or Shortcut text such as:
 * - "12.50" / "12,50" / "1.250,50"
 * - "€12.50" / "$14.99" / "12,50 EUR"
 * - "12.50 | Starbucks" / "€12,50 at Starbucks"
 * - "Starbucks" (merchant-only fallback -> cents: null, note: "Starbucks")
 */
export function parseExpenseText(
  rawText: string,
  mainCurrency = 'EUR'
): ParsedExpenseIntake {
  const text = (rawText || '').trim();
  if (!text) {
    return { cents: null, amount: null };
  }

  const normalizedText = text.replace(/\r?\n+/g, ' | ').replace(/\s+/g, ' ').trim();
  const detectedCurrency = detectCurrencyCode(normalizedText, mainCurrency);

  // Ranked candidate patterns:
  // 1. Decimal number with explicit cents or thousands+decimals (avoid catching "7-Eleven" as 7)
  // 2. Integer directly paired with a currency symbol or ISO code ("€15", "20 EUR", "$10")
  // 3. Standalone integer when isolated cleanly by whitespace/separators
  const decimalRegex =
    /(?:^|[\s|•·—–\-/:;,(@€£$¥₺₹₩₴₽₪฿₱₫])(\d{1,3}(?:[.,]\d{3})+[.,]\d{1,2}|\d+[.,]\d{1,2})(?=$|[\s|•·—–\-/:;,€£$¥₺₹₩₴₽₪฿₱₫)A-Za-z])/g;
  const currencyPairedIntRegex =
    /(?:(?:US\$|A\$|C\$|NZ\$|HK\$|S\$|R\$|[€£$¥₺₹₩₴₽₪฿₱₫]|[A-Z]{3})\s*(\d{1,6})|(\d{1,6})\s*(?:[€£$¥₺₹₩₴₽₪฿₱₫]|[A-Z]{3}))(?=$|[\s|•·—–\-/:;,.)])/g;
  const standaloneIntRegex =
    /(?:^|[\s|•·—–/:;,(])(\d{1,6})(?=$|[\s|•·—–/:;,.)])/g;

  let matchedToken: string | null = null;
  let matchStart = -1;
  let matchLength = 0;

  const tryMatches = (regex: RegExp, captureGroupPriority: number[]) => {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(normalizedText)) !== null) {
      let token: string | undefined;
      for (const idx of captureGroupPriority) {
        if (m[idx]) {
          token = m[idx];
          break;
        }
      }
      if (!token) continue;
      const tokenIdx = m[0].indexOf(token);
      if (tokenIdx === -1) continue;
      const absStart = m.index + tokenIdx;
      const absEnd = absStart + token.length;

      // Avoid matching numbers glued with a hyphen to words like "7-Eleven" or "24-Hour"
      const charBefore = absStart > 0 ? normalizedText[absStart - 1] : '';
      const charAfter = absEnd < normalizedText.length ? normalizedText[absEnd] : '';
      if (charBefore === '-' || charAfter === '-') {
        const adjacentIsAlpha =
          (charBefore === '-' && absStart >= 2 && /[A-Za-z]/.test(normalizedText[absStart - 2])) ||
          (charAfter === '-' && absEnd + 1 < normalizedText.length && /[A-Za-z]/.test(normalizedText[absEnd + 1]));
        if (adjacentIsAlpha) continue;
      }

      matchedToken = token;
      matchStart = absStart;
      matchLength = token.length;
      return true;
    }
    return false;
  };

  if (!tryMatches(decimalRegex, [1])) {
    if (!tryMatches(currencyPairedIntRegex, [1, 2])) {
      tryMatches(standaloneIntRegex, [1]);
    }
  }

  if (!matchedToken) {
    return {
      cents: null,
      amount: null,
      note: cleanRemainingNoteText(normalizedText),
    };
  }

  const parsedValue = parseMatchedNumberString(matchedToken);
  if (parsedValue === null || parsedValue <= 0) {
    return {
      cents: null,
      amount: null,
      note: cleanRemainingNoteText(normalizedText),
    };
  }

  const cents = Math.min(MAX_POS_CENTS, Math.round(parsedValue * 100));
  const amount = cents / 100;

  const before = normalizedText.slice(0, matchStart);
  const after = normalizedText.slice(matchStart + matchLength);
  const remainder = `${before} ${after}`;
  const note = cleanRemainingNoteText(remainder, detectedCurrency);

  return {
    cents,
    amount,
    currency: detectedCurrency,
    note,
  };
}

const INTAKE_QUERY_KEYS = [
  'amount',
  'amt',
  'a',
  'value',
  'note',
  'merchant',
  'memo',
  'title',
  'm',
  'currency',
  'curr',
  'c',
  'account',
  'acc',
  'card',
  'type',
];

export function parseQuickLogUrlParams(
  search: string,
  mainCurrency = 'EUR'
): ParsedExpenseIntake | null {
  if (!search) return null;
  const params = new URLSearchParams(search);

  const rawAmount =
    params.get('amount') ??
    params.get('amt') ??
    params.get('a') ??
    params.get('value') ??
    '';
  const rawNote =
    params.get('note') ??
    params.get('merchant') ??
    params.get('memo') ??
    params.get('title') ??
    params.get('m') ??
    '';
  const rawCurrency =
    params.get('currency') ??
    params.get('curr') ??
    params.get('c') ??
    '';
  const rawAccount =
    params.get('account') ??
    params.get('acc') ??
    params.get('card') ??
    '';
  const rawType = (params.get('type') || '').trim().toLowerCase();

  const hasAnyParam = Boolean(
    rawAmount.trim() ||
      rawNote.trim() ||
      rawCurrency.trim() ||
      rawAccount.trim() ||
      rawType
  );
  if (!hasAnyParam) return null;

  const parsedAmount = rawAmount.trim()
    ? parseExpenseText(rawAmount, mainCurrency)
    : { cents: null, amount: null };

  const explicitCurrency = rawCurrency.trim().toUpperCase();
  const validExplicitCurrency =
    /^[A-Z]{3}$/.test(explicitCurrency) && getCurrencyInfo(explicitCurrency).code === explicitCurrency
      ? explicitCurrency
      : undefined;

  const explicitNote = rawNote.trim();
  const mergedNote = explicitNote || parsedAmount.note;
  const validType: TransactionType | undefined =
    rawType === 'income' || rawType === 'expense' || rawType === 'transfer'
      ? rawType
      : undefined;

  return {
    cents: parsedAmount.cents,
    amount: parsedAmount.amount,
    currency: validExplicitCurrency || parsedAmount.currency,
    note: mergedNote || undefined,
    type: validType,
    accountQuery: rawAccount.trim() || undefined,
  };
}

export function stripQuickLogUrlParams(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    let modified = false;
    for (const key of INTAKE_QUERY_KEYS) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        modified = true;
      }
    }
    if (modified) {
      const nextRelative = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(window.history.state, '', nextRelative);
    }
  } catch {
    // Ignore history restrictions in sandboxed frames
  }
}

export function resolveAccountMatch(
  accounts: Account[],
  query?: string
): Account | undefined {
  const q = (query || '').trim().toLowerCase();
  if (!q) return undefined;
  const active = accounts.filter(a => !a.isArchived);
  return (
    active.find(a => a.name.trim().toLowerCase() === q) ||
    active.find(a => a.name.trim().toLowerCase().includes(q)) ||
    active.find(a => q.includes(a.name.trim().toLowerCase()))
  );
}
