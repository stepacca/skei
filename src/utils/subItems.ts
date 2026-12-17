import type { TransactionSubItem } from '../types';
import { round2 } from './format';

const LEADING_QTY_RE = /^(\d{1,2})\s*[x×]\s+(.+)$/i;
const TRAILING_QTY_RE =
  /^(.+?)\s*(?:[x×]\s*(\d{1,2})|\(\s*[x×]\s*(\d{1,2})\s*\)|\(\s*(\d{1,2})\s*[x×]\s*\))$/i;

/**
 * Extracts explicit multiplier tokens like "2x Milk", "Milk x2", or "Milk (x2)"
 * without altering weight/volume measurements like "500g" or "1.5L".
 */
export function parseQuantityFromItemName(rawName: string): {
  cleanName: string;
  parsedQuantity?: number;
} {
  const trimmed = rawName.trim();
  if (!trimmed) return { cleanName: trimmed };

  const leadMatch = trimmed.match(LEADING_QTY_RE);
  if (leadMatch) {
    const qty = Number(leadMatch[1]);
    const rest = leadMatch[2].trim();
    if (Number.isInteger(qty) && qty >= 2 && qty <= 99 && rest.length >= 2) {
      return { cleanName: rest, parsedQuantity: qty };
    }
  }

  const trailMatch = trimmed.match(TRAILING_QTY_RE);
  if (trailMatch) {
    const qty = Number(trailMatch[2] || trailMatch[3] || trailMatch[4]);
    const rest = trailMatch[1].trim();
    if (Number.isInteger(qty) && qty >= 2 && qty <= 99 && rest.length >= 2) {
      return { cleanName: rest, parsedQuantity: qty };
    }
  }

  return { cleanName: trimmed };
}

export function normalizeSubItemMergeKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Consolidates identical sub-items (matching normalized name, category override,
 * and owed person/settlement state) into a single row with combined quantity and amount.
 */
export function consolidateDuplicateSubItems(
  items: TransactionSubItem[]
): TransactionSubItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const merged: TransactionSubItem[] = [];
  const indexByKey = new Map<string, number>();

  for (const item of items) {
    const { cleanName, parsedQuantity } = parseQuantityFromItemName(item.name || '');
    const explicitQty =
      typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0
        ? item.quantity
        : undefined;
    const resolvedQty =
      explicitQty && explicitQty > 1
        ? explicitQty
        : parsedQuantity && parsedQuantity > 1
        ? parsedQuantity
        : explicitQty;
    const normalizedName = normalizeSubItemMergeKey(cleanName);

    if (!normalizedName) {
      merged.push({
        ...item,
        name: cleanName || item.name,
        ...(resolvedQty !== undefined ? { quantity: resolvedQty } : {}),
      });
      continue;
    }

    const bucketKey = [
      normalizedName,
      item.categoryId || '',
      item.subcategoryId || '',
      item.owedByPersonId || '',
      item.isSettled ? '1' : '0',
    ].join('::');

    const existingIdx = indexByKey.get(bucketKey);
    if (existingIdx === undefined) {
      indexByKey.set(bucketKey, merged.length);
      merged.push({
        ...item,
        name: cleanName || item.name,
        ...(resolvedQty !== undefined ? { quantity: resolvedQty } : {}),
      });
      continue;
    }

    const prev = merged[existingIdx];
    const prevQty =
      typeof prev.quantity === 'number' && Number.isFinite(prev.quantity) && prev.quantity > 0
        ? prev.quantity
        : 1;
    const addQty =
      typeof resolvedQty === 'number' && Number.isFinite(resolvedQty) && resolvedQty > 0
        ? resolvedQty
        : 1;
    const combinedQty = round2(prevQty + addQty);
    const combinedAmount = round2((Number(prev.amount) || 0) + (Number(item.amount) || 0));
    const combinedOriginalAmount =
      typeof prev.originalAmount === 'number' || typeof item.originalAmount === 'number'
        ? round2((Number(prev.originalAmount) || 0) + (Number(item.originalAmount) || 0))
        : undefined;

    const combinedOwed =
      prev.owedByPersonId
        ? round2(
            Math.min(
              combinedAmount,
              (Number(prev.owedAmount ?? prev.amount) || 0) +
                (Number(item.owedAmount ?? item.amount) || 0)
            )
          )
        : undefined;
    const combinedOrigOwed =
      prev.owedByPersonId &&
      (typeof prev.originalOwedAmount === 'number' || typeof item.originalOwedAmount === 'number')
        ? round2(
            (Number(prev.originalOwedAmount) || 0) + (Number(item.originalOwedAmount) || 0)
          )
        : undefined;

    const combinedTags =
      prev.tags || item.tags
        ? Array.from(new Set([...(prev.tags || []), ...(item.tags || [])]))
        : undefined;

    const combinedNotes =
      prev.notes && item.notes && prev.notes !== item.notes
        ? `${prev.notes}; ${item.notes}`.slice(0, 500)
        : prev.notes || item.notes;

    merged[existingIdx] = {
      ...prev,
      amount: combinedAmount,
      quantity: combinedQty,
      itemType:
        prev.itemType && prev.itemType !== 'other'
          ? prev.itemType
          : item.itemType || prev.itemType,
      ...(combinedOriginalAmount !== undefined ? { originalAmount: combinedOriginalAmount } : {}),
      ...(combinedOwed !== undefined ? { owedAmount: combinedOwed } : {}),
      ...(combinedOrigOwed !== undefined ? { originalOwedAmount: combinedOrigOwed } : {}),
      ...(combinedNotes ? { notes: combinedNotes } : {}),
      ...(combinedTags && combinedTags.length > 0 ? { tags: combinedTags } : {}),
    };
  }

  return merged;
}
