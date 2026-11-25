import { getLocalTodayDateString } from '../utils/format';

export type FxRateSource = 'auto' | 'manual' | 'fallback' | 'pending';

export interface HistoricalRateResult {
  rate: number | null;
  source: FxRateSource;
  isUnconfirmed: boolean;
  effectiveDate: string;
  provider?: string;
}

const FX_HISTORY_CACHE_KEY = 'skei_fx_history_v1';
const FX_LATEST_CACHE_KEY = 'skei_fx_latest_v1';

interface CachedRateEntry {
  rate: number;
  updatedAt: string;
  provider?: string;
}

function readCacheMap(key: string): Record<string, CachedRateEntry> {
  try {
    if (typeof window === 'undefined') return {};
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, CachedRateEntry>) : {};
  } catch {
    return {};
  }
}

function writeCacheEntry(key: string, cacheKey: string, entry: CachedRateEntry, maxEntries = 400) {
  try {
    if (typeof window === 'undefined') return;
    const map = readCacheMap(key);
    map[cacheKey] = entry;
    const keys = Object.keys(map);
    if (keys.length > maxEntries) {
      keys
        .sort((a, b) => (map[a].updatedAt || '').localeCompare(map[b].updatedAt || ''))
        .slice(0, keys.length - maxEntries)
        .forEach(oldKey => delete map[oldKey]);
    }
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function cacheConfirmedRate(fromCurrency: string, toCurrency: string, date: string, rate: number, provider = 'manual') {
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  if (!from || !to || from === to || !isFinite(rate) || rate <= 0) return;

  const entry: CachedRateEntry = {
    rate,
    updatedAt: new Date().toISOString(),
    provider,
  };
  writeCacheEntry(FX_HISTORY_CACHE_KEY, `${date}_${from}_${to}`, entry);
  writeCacheEntry(FX_LATEST_CACHE_KEY, `${from}_${to}`, entry);
  writeCacheEntry(FX_HISTORY_CACHE_KEY, `${date}_${to}_${from}`, {
    rate: 1 / rate,
    updatedAt: entry.updatedAt,
    provider,
  });
  writeCacheEntry(FX_LATEST_CACHE_KEY, `${to}_${from}`, {
    rate: 1 / rate,
    updatedAt: entry.updatedAt,
    provider,
  });
}

export function getLastKnownFallbackRate(fromCurrency: string, toCurrency: string): number | null {
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  if (from === to) return 1;

  const latestMap = readCacheMap(FX_LATEST_CACHE_KEY);
  const direct = latestMap[`${from}_${to}`];
  if (direct && isFinite(direct.rate) && direct.rate > 0) {
    return direct.rate;
  }

  const inverse = latestMap[`${to}_${from}`];
  if (inverse && isFinite(inverse.rate) && inverse.rate > 0) {
    return 1 / inverse.rate;
  }

  // Cross-rate triangulation via EUR if both pairs exist in cache
  if (from !== 'EUR' && to !== 'EUR') {
    const fromEur = latestMap[`${from}_EUR`]?.rate ?? (latestMap[`EUR_${from}`]?.rate ? 1 / latestMap[`EUR_${from}`].rate : undefined);
    const eurTo = latestMap[`EUR_${to}`]?.rate ?? (latestMap[`${to}_EUR`]?.rate ? 1 / latestMap[`${to}_EUR`].rate : undefined);
    if (fromEur && eurTo && isFinite(fromEur) && isFinite(eurTo)) {
      return fromEur * eurTo;
    }
  }

  return null;
}

async function fetchWithTimeout(url: string, timeoutMs = 5000, externalSignal?: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function fetchFromFawazahmed0(
  fromLower: string,
  toLower: string,
  dateTag: string,
  signal?: AbortSignal
): Promise<number | null> {
  const urls = [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${dateTag}/v1/currencies/${fromLower}.json`,
    `https://${dateTag}.currency-api.pages.dev/v1/currencies/${fromLower}.json`,
  ];

  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, 5000, signal);
      if (!res.ok) continue;
      const json = (await res.json()) as Record<string, Record<string, number>>;
      const rate = json?.[fromLower]?.[toLower];
      if (typeof rate === 'number' && isFinite(rate) && rate > 0) {
        return rate;
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' && signal?.aborted) {
        throw err;
      }
    }
  }
  return null;
}

async function fetchFromFrankfurter(
  fromUpper: string,
  toUpper: string,
  dateTag: string,
  signal?: AbortSignal
): Promise<number | null> {
  const endpointDate = dateTag === 'latest' ? 'latest' : dateTag;
  const url = `https://api.frankfurter.dev/v1/${endpointDate}?from=${encodeURIComponent(fromUpper)}&to=${encodeURIComponent(toUpper)}`;
  try {
    const res = await fetchWithTimeout(url, 5000, signal);
    if (!res.ok) return null;
    const json = (await res.json()) as { rates?: Record<string, number> };
    const rate = json?.rates?.[toUpper];
    if (typeof rate === 'number' && isFinite(rate) && rate > 0) {
      return rate;
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
  }
  return null;
}

/**
 * Fetches historical exchange rate so that:
 * 1 unit of `fromCurrency` = `rate` units of `toCurrency` on `date` (YYYY-MM-DD).
 * Uses date-pair localStorage cache, then fawazahmed0 Currency API, then Frankfurter API,
 * and falls back gracefully to last known cached rate with `isUnconfirmed: true`.
 */
export async function fetchHistoricalExchangeRate(
  fromCurrency: string,
  toCurrency: string,
  date: string,
  signal?: AbortSignal
): Promise<HistoricalRateResult> {
  const from = (fromCurrency || 'EUR').trim().toUpperCase();
  const to = (toCurrency || 'EUR').trim().toUpperCase();
  const todayStr = getLocalTodayDateString();
  const requestedDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayStr;
  const effectiveDate = requestedDate > todayStr ? todayStr : requestedDate;

  if (from === to) {
    return {
      rate: 1,
      source: 'auto',
      isUnconfirmed: false,
      effectiveDate,
      provider: 'identity',
    };
  }

  // 1. Check exact historical cache
  const historyMap = readCacheMap(FX_HISTORY_CACHE_KEY);
  const cachedExact = historyMap[`${effectiveDate}_${from}_${to}`];
  if (cachedExact && isFinite(cachedExact.rate) && cachedExact.rate > 0) {
    return {
      rate: cachedExact.rate,
      source: 'auto',
      isUnconfirmed: false,
      effectiveDate,
      provider: cachedExact.provider || 'cache',
    };
  }

  const fromLower = from.toLowerCase();
  const toLower = to.toLowerCase();
  const fawazTag = effectiveDate >= todayStr ? 'latest' : effectiveDate;

  // 2. Primary API: fawazahmed0 Currency API (150+ currencies + historical snapshots)
  let liveRate = await fetchFromFawazahmed0(fromLower, toLower, fawazTag, signal);
  let provider = 'currency-api';

  // If today's CDN snapshot isn't cut yet or historical date missed, try @latest if date is today
  if (liveRate === null && fawazTag !== 'latest' && effectiveDate === todayStr) {
    liveRate = await fetchFromFawazahmed0(fromLower, toLower, 'latest', signal);
  }

  // 3. Secondary API: Frankfurter (ECB historical rates back to 1999)
  if (liveRate === null) {
    liveRate = await fetchFromFrankfurter(from, to, effectiveDate, signal);
    provider = 'frankfurter';
  }

  // 4. Live lookup succeeded: cache historical + latest known and return confirmed
  if (liveRate !== null && isFinite(liveRate) && liveRate > 0) {
    cacheConfirmedRate(from, to, effectiveDate, liveRate, provider);
    return {
      rate: liveRate,
      source: 'auto',
      isUnconfirmed: false,
      effectiveDate,
      provider,
    };
  }

  // 5. Fallback to last known cached rate if network or date lookup unavailable
  const fallbackRate = getLastKnownFallbackRate(from, to);
  if (fallbackRate !== null && isFinite(fallbackRate) && fallbackRate > 0) {
    return {
      rate: fallbackRate,
      source: 'fallback',
      isUnconfirmed: true,
      effectiveDate,
      provider: 'cached-fallback',
    };
  }

  // 6. No rate available anywhere: allow manual entry or pending save
  return {
    rate: null,
    source: 'pending',
    isUnconfirmed: true,
    effectiveDate,
  };
}
