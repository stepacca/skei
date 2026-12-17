/**
 * Color utilities for generating harmonized tints and shades of category colors
 */

export const DISTINCT_CATEGORY_PALETTE = [
  '#059669', // Emerald Green (Food / Groceries)
  '#0284c7', // Ocean Blue (Housing / Utilities)
  '#d97706', // Golden Amber (Shopping / Tech)
  '#4f46e5', // Indigo (Transportation / Transit)
  '#e11d48', // Crimson Rose (Health / Wellness)
  '#7c3aed', // Royal Violet (Lifestyle / Fun)
  '#0891b2', // Teal Cyan (Travel / Leisure)
  '#ea580c', // Bright Orange (Dining / Cafe)
  '#2563eb', // Cobalt Blue (Bills / Work)
  '#c026d3', // Magenta (Personal / Gifts)
  '#0d9488', // Pine Teal (Fitness / Activities)
  '#64748b', // Slate Neutral (Sort Later / Miscellaneous)
];

export const DISTINCT_INCOME_PALETTE = [
  '#10b981', // Emerald (Salary & Wages)
  '#0284c7', // Sky Blue (Freelance & Projects)
  '#f59e0b', // Golden Amber (Investments & Dividends)
  '#8b5cf6', // Royal Violet (Other Income / Gifts)
  '#0d9488', // Pine Teal (Reimbursements & Refunds)
  '#2563eb', // Cobalt Blue (Bonuses & Royalties)
  '#ec4899', // Pink (Cashbacks & Rewards)
  '#ea580c', // Tangerine (Side Sales)
];

export const CANONICAL_CATEGORY_COLORS: Record<string, string> = {
  'cat-food': '#059669', // Emerald
  'cat-shopping-tech': '#d97706', // Golden Amber
  'cat-housing': '#0284c7', // Ocean Blue
  'cat-transportation': '#4f46e5', // Indigo
  'cat-health': '#e11d48', // Crimson Rose
  'cat-lifestyle-fun': '#7c3aed', // Royal Violet
  'cat-travel': '#0891b2', // Teal Cyan
  'cat-sort-later': '#64748b', // Slate Neutral
  'cat-balance-adjustment': '#0284c7', // Sky Blue (Balance Adjustments)
  'cat-unrecovered-debt': '#ea580c', // Warm Orange (Repayment Shortfalls)
  'cat-salary': '#10b981', // Bright Emerald
  'cat-freelance': '#0284c7', // Sky Blue
  'cat-investments': '#f59e0b', // Golden Amber
  'cat-other-income': '#8b5cf6', // Royal Violet
  'cat-repayment-extras': '#0d9488', // Pine Teal (Repayment Round-Ups)
};

export function resolveCategoryColor(
  category?: { id?: string; color?: string; subcategories?: Array<{ id: string; name: string }> } | null,
  subcategoryId?: string | null
): string {
  if (!category) return '#64748b';
  const canonical = category.id ? CANONICAL_CATEGORY_COLORS[category.id] : undefined;
  let baseColor = category.color || canonical || '#64748b';
  const lower = baseColor.toLowerCase().trim();

  // Guard against legacy black or colliding seed colors
  if (
    !lower ||
    lower === '#09090b' ||
    lower === '#000000' ||
    lower === '#18181b' ||
    (category.id === 'cat-food' && (lower === '#e11d48' || lower === '#be185d')) ||
    (category.id === 'cat-shopping-tech' && lower === '#e11d48') ||
    (category.id === 'cat-investments' && (lower === '#059669' || lower === '#16a34a'))
  ) {
    baseColor = canonical || baseColor;
  }

  baseColor = normalizeCategoryColor(baseColor, 0);

  if (subcategoryId && category.subcategories && category.subcategories.length > 1) {
    const subIdx = category.subcategories.findIndex(s => s.id === subcategoryId);
    if (subIdx >= 0) {
      const shades = generateCategoryShades(baseColor, category.subcategories.length);
      return shades[subIdx] || baseColor;
    }
  }

  return baseColor;
}

export const ACCOUNT_TYPE_COLORS: Record<string, string> = {
  checking: '#2563eb',   // Cobalt Blue (Bank)
  cash: '#16a34a',       // Emerald Green (Cash)
  credit: '#6366f1',     // Indigo (Credit Card / Digital Wallet)
  savings: '#d97706',    // Golden Amber (Savings / Vault)
  investment: '#0891b2', // Teal Cyan (Investments)
};

export function resolveAccountColor(
  account?: { name?: string; type?: string; icon?: string; color?: string } | null,
  onDarkBackground = false
): string {
  if (!account) return onDarkBackground ? '#60a5fa' : '#2563eb';
  const rawColor = (account.color || '').trim();
  const lowerColor = rawColor.toLowerCase();
  const isHexLike = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(lowerColor);

  let parsed = isHexLike ? hexToHsl(lowerColor) : null;
  const isNeutralOrTooDark =
    !parsed ||
    parsed.s < 14 ||
    parsed.l < 22 ||
    lowerColor === '#09090b' ||
    lowerColor === '#000000' ||
    lowerColor === '#000' ||
    lowerColor === '#18181b' ||
    lowerColor === '#111827' ||
    lowerColor === '#27272a' ||
    lowerColor === '#3f3f46';

  let baseHex = isHexLike ? rawColor : '';
  if (!parsed || isNeutralOrTooDark || !baseHex) {
    const lowerName = (account.name || '').toLowerCase();
    if (lowerName.includes('paypal')) {
      baseHex = '#0284c7'; // PayPal Ocean Blue
    } else if (lowerName.includes('hype')) {
      baseHex = '#4f46e5'; // Hype Indigo
    } else if (lowerName.includes('revolut')) {
      baseHex = '#0891b2'; // Revolut Teal Cyan
    } else if (
      lowerName.includes('safe') ||
      lowerName.includes('vault') ||
      lowerName.includes('cassaforte')
    ) {
      baseHex = '#d97706'; // Safe / Vault Amber
    } else if (account.type && ACCOUNT_TYPE_COLORS[account.type]) {
      baseHex = ACCOUNT_TYPE_COLORS[account.type];
    } else if (account.icon === 'Banknote') {
      baseHex = ACCOUNT_TYPE_COLORS.cash;
    } else if (account.icon === 'Vault') {
      baseHex = ACCOUNT_TYPE_COLORS.savings;
    } else if (account.icon === 'TrendingUp') {
      baseHex = ACCOUNT_TYPE_COLORS.investment;
    } else if (account.icon === 'CreditCard') {
      baseHex = ACCOUNT_TYPE_COLORS.credit;
    } else {
      baseHex = ACCOUNT_TYPE_COLORS.checking;
    }
    parsed = hexToHsl(baseHex);
  }

  const { h, s, l } = parsed;
  if (onDarkBackground) {
    if (l < 62) {
      return hslToHex(h, Math.min(95, Math.max(s, 72)), 66);
    }
    return baseHex;
  }

  if (l < 35 || l > 68) {
    return hslToHex(h, Math.min(92, Math.max(s, 68)), Math.min(54, Math.max(40, l)));
  }

  return baseHex;
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  let c = hex.replace('#', '').trim();
  if (c.length === 3) c = c.split('').map(x => x + x).join('');
  if (c.length !== 6) return { h: 210, s: 50, l: 50 }; // fallback slate

  const r = parseInt(c.substring(0, 2), 16) / 255;
  const g = parseInt(c.substring(2, 4), 16) / 255;
  const b = parseInt(c.substring(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToHex(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (h >= 0 && h < 60) {
    r = c; g = x; b = 0;
  } else if (h >= 60 && h < 120) {
    r = x; g = c; b = 0;
  } else if (h >= 120 && h < 180) {
    r = 0; g = c; b = x;
  } else if (h >= 180 && h < 240) {
    r = 0; g = x; b = c;
  } else if (h >= 240 && h < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }

  const toHex = (n: number) => {
    const hex = Math.round(Math.max(0, Math.min(1, n + m)) * 255).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  };

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Returns a fallback distinct color if baseHex is too dark, pure black, or missing
 */
export function normalizeCategoryColor(
  baseHex?: string,
  fallbackIndex = 0,
  palette: string[] = DISTINCT_CATEGORY_PALETTE
): string {
  if (!baseHex) return palette[fallbackIndex % palette.length];
  const trimmed = baseHex.trim().toLowerCase();
  if (
    trimmed === '#09090b' ||
    trimmed === '#000000' ||
    trimmed === '#18181b' ||
    trimmed === '#111827' ||
    trimmed === '#27272a'
  ) {
    return palette[fallbackIndex % palette.length];
  }
  return baseHex;
}

/**
 * Generates an array of distinct, harmonized shades (tints & tones) of a base category color.
 * The subcategories receive distinct shades of the parent category color so they are
 * clearly distinguished while belonging to the parent's color family.
 */
export function generateCategoryShades(baseHex: string, count: number): string[] {
  if (count <= 0) return [];
  const normalized = normalizeCategoryColor(baseHex, 1);
  if (count === 1) return [normalized];

  const { h, s, l } = hexToHsl(normalized);

  // Gentle, high-fidelity lightness gradient:
  // Step 1: richer, deeper shade
  // Step N: brighter, luminous tint that maintains saturation without washing out
  const minL = Math.max(34, Math.min(46, l - 14));
  const maxL = Math.min(74, Math.max(58, l + 16));
  const step = (maxL - minL) / (count - 1);

  return Array.from({ length: count }, (_, i) => {
    const shadeL = Math.round(minL + i * step);
    // Darker shades have slightly higher saturation; lighter shades stay comfortably saturated
    const shadeS = shadeL > 65 ? Math.max(45, s - 6) : Math.min(95, s + 4);
    return hslToHex(h, shadeS, shadeL);
  });
}

