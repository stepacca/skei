const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/g;
const EMOJI_CHAR_RE = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;
const REGIONAL_INDICATOR_RE = /\p{Regional_Indicator}/u;

export function stripLoneSurrogates(input: string): string {
  // Replace any unpaired high or low UTF-16 surrogate without touching valid surrogate pairs
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i] + input[i + 1];
        i++;
      }
      // Otherwise skip lone high surrogate
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Skip lone low surrogate
    } else {
      out += input[i];
    }
  }
  return out;
}

export function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return unescape(encodeURIComponent(str)).length;
}

export function splitGraphemes(input: string): string[] {
  const clean = stripLoneSurrogates(input);
  if (!clean) return [];

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
      return Array.from(segmenter.segment(clean), seg => seg.segment);
    } catch {
      // Fallback below
    }
  }

  // Fallback codepoint grouping (handles Regional Indicator pairs + ZWJ + VS16)
  const cps = Array.from(clean);
  const clusters: string[] = [];
  for (let i = 0; i < cps.length; i++) {
    let cluster = cps[i];
    if (REGIONAL_INDICATOR_RE.test(cluster) && i + 1 < cps.length && REGIONAL_INDICATOR_RE.test(cps[i + 1])) {
      cluster += cps[i + 1];
      i++;
      clusters.push(cluster);
      continue;
    }
    while (i + 1 < cps.length) {
      const next = cps[i + 1];
      if (next === '\uFE0F' || next === '\uFE0E' || next === '\u20E3') {
        cluster += next;
        i++;
      } else if (next === '\u200D' && i + 2 < cps.length) {
        cluster += next + cps[i + 2];
        i += 2;
      } else {
        break;
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

function trimClusterToMaxBytes(cluster: string, maxBytes: number): string {
  if (utf8ByteLength(cluster) <= maxBytes) return cluster;
  // Never leave a partial surrogate or incomplete Regional Indicator pair
  const cps = Array.from(cluster);
  while (cps.length > 0 && utf8ByteLength(cps.join('')) > maxBytes) {
    cps.pop();
  }
  // Remove trailing ZWJ or variation selector if truncated
  while (cps.length > 0 && (cps[cps.length - 1] === '\u200D' || cps[cps.length - 1] === '\uFE0F')) {
    cps.pop();
  }
  return cps.join('');
}

export function isSingleIncompleteRegionalIndicator(value: string): boolean {
  const cps = Array.from(stripLoneSurrogates(value));
  return cps.length === 1 && REGIONAL_INDICATOR_RE.test(cps[0]);
}

export function sanitizeEmoji(raw: unknown, fallback = '🏷️', maxBytes = 32): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = stripLoneSurrogates(raw).trim();
  if (!trimmed) return fallback;

  const graphemes = splitGraphemes(trimmed).filter(g => g.trim().length > 0);
  if (graphemes.length === 0) return fallback;

  // Prefer the first actual emoji grapheme if present, otherwise first grapheme
  const chosen = graphemes.find(g => EMOJI_CHAR_RE.test(g)) || graphemes[0];
  if (isSingleIncompleteRegionalIndicator(chosen)) {
    return fallback;
  }

  const bounded = trimClusterToMaxBytes(chosen, maxBytes);
  if (!bounded || isSingleIncompleteRegionalIndicator(bounded)) {
    return fallback;
  }
  return bounded;
}

export function resolveEmojiInputChange(nextRaw: string, prevValue: string, maxBytes = 32): string {
  const clean = stripLoneSurrogates(nextRaw).replace(/\s+/g, '');
  if (!clean) return '';

  const graphemes = splitGraphemes(clean).filter(g => g.length > 0);
  if (graphemes.length === 0) return '';
  if (graphemes.length === 1) {
    return trimClusterToMaxBytes(graphemes[0], maxBytes);
  }

  // User pasted or typed a new emoji alongside the existing one: keep the newly added grapheme
  const prevGraphemes = splitGraphemes(prevValue);
  const added = graphemes.find(g => !prevGraphemes.includes(g)) || graphemes[graphemes.length - 1];
  return trimClusterToMaxBytes(added, maxBytes);
}

export function isRenderableEmoji(value: string): boolean {
  const clean = stripLoneSurrogates(value).trim();
  if (!clean) return false;
  return EMOJI_CHAR_RE.test(clean);
}

export function isFlagEmoji(value: string): boolean {
  const clean = stripLoneSurrogates(value).trim();
  const cps = Array.from(clean);
  if (cps.length === 2 && REGIONAL_INDICATOR_RE.test(cps[0]) && REGIONAL_INDICATOR_RE.test(cps[1])) {
    return true;
  }
  return clean.includes('\u{1F3F4}\u{E0067}');
}

const flagFallbackCache = new Map<string, boolean>();
let cachedIsWindows: boolean | null = null;

function isWindowsPlatform(): boolean {
  if (cachedIsWindows !== null) return cachedIsWindows;
  if (typeof navigator === 'undefined') {
    cachedIsWindows = false;
    return false;
  }
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  if (uaData?.platform) {
    cachedIsWindows = /windows/i.test(uaData.platform);
    return cachedIsWindows;
  }
  cachedIsWindows = /windows|win32|win64/i.test(navigator.userAgent || '');
  return cachedIsWindows;
}

export function needsFlagImageFallback(flag: string): boolean {
  const clean = stripLoneSurrogates(flag).trim();
  if (!clean || !isFlagEmoji(clean)) return false;

  // Windows (Segoe UI Emoji) omits country/region flag graphics and shows letter codes instead
  if (isWindowsPlatform()) return true;

  const cached = flagFallbackCache.get(clean);
  if (cached !== undefined) return cached;

  if (typeof document === 'undefined') {
    flagFallbackCache.set(clean, false);
    return false;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 28;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      flagFallbackCache.set(clean, false);
      return false;
    }

    ctx.font = '20px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000000';

    const flagWidth = ctx.measureText(clean).width;
    const baselineEmojiWidth = ctx.measureText('😀').width;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillText(clean, 2, 2);

    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let hasVisiblePixels = false;
    let hasColorPixels = false;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a > 40) {
        hasVisiblePixels = true;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 25) {
          hasColorPixels = true;
          break;
        }
      }
    }

    if (hasVisiblePixels) {
      const looksCombined =
        flagWidth > 0 && (baselineEmojiWidth <= 0 || flagWidth < baselineEmojiWidth * 1.65);
      const needsFallback = !(hasColorPixels && looksCombined);
      flagFallbackCache.set(clean, needsFallback);
      return needsFallback;
    }

    // If canvas readback is blocked/empty, trust Apple/Android native flag support and fall back elsewhere
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const needsFallback = !/mac|iphone|ipad|ipod|android/i.test(ua);
    flagFallbackCache.set(clean, needsFallback);
    return needsFallback;
  } catch {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const needsFallback = !/mac|iphone|ipad|ipod|android/i.test(ua);
    flagFallbackCache.set(clean, needsFallback);
    return needsFallback;
  }
}

export function getTwemojiSvgUrl(emoji: string): string | null {
  const clean = stripLoneSurrogates(emoji).trim();
  if (!clean || !isRenderableEmoji(clean)) return null;
  if (isSingleIncompleteRegionalIndicator(clean)) return null;

  const hasZwj = clean.includes('\u200D');
  const codepoints: string[] = [];
  for (const ch of clean) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    // Standard Twemoji filename convention drops FE0F unless ZWJ sequence
    if (!hasZwj && cp === 0xfe0f) continue;
    codepoints.push(cp.toString(16));
  }

  if (codepoints.length === 0) return null;
  return `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/${codepoints.join('-')}.svg`;
}

// Keep unused pattern exported for compatibility checks if needed
export { LONE_SURROGATE_RE };
