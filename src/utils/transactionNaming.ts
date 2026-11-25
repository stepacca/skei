import { CategoryItem, Subcategory, Transaction, TransactionLocation, TransactionType } from '../types';

export type AutoNoteSource = 'location' | 'subcategory' | 'category' | 'default';

export const GENERIC_AUTO_LABELS = new Set([
  'Sort Later',
  'Expense',
  'Income',
  'Transfer',
  'Account transfer',
  'Movement',
]);

export function getAutoNoteSource(params: {
  location?: TransactionLocation | null;
  category?: CategoryItem | null;
  subcategory?: Subcategory | null;
}): AutoNoteSource {
  if (params.location?.name?.trim()) return 'location';
  if (params.subcategory?.name?.trim()) return 'subcategory';
  if (params.category) return 'category';
  return 'default';
}

export function resolveAutoTransactionNote(params: {
  type: TransactionType;
  location?: TransactionLocation | null;
  category?: CategoryItem | null;
  subcategory?: Subcategory | null;
}): string {
  const locName = params.location?.name?.trim();
  if (locName) {
    return locName.slice(0, 255);
  }

  const subName = params.subcategory?.name?.trim();
  if (subName) {
    return subName.slice(0, 255);
  }

  if (params.category) {
    if (params.category.isDefaultSortLater || params.category.id === 'cat-sort-later') {
      return 'Sort Later';
    }
    const catName = params.category.name?.trim();
    if (catName) return catName.slice(0, 255);
  }

  if (params.type === 'transfer') return 'Transfer';
  if (params.type === 'income') return 'Income';
  return 'Expense';
}

export function isTransactionNoteAutoManaged(params: {
  tx: Pick<Transaction, 'note' | 'isNoteCustom' | 'type' | 'location'>;
  category?: CategoryItem | null;
  subcategory?: Subcategory | null;
}): boolean {
  const trimmed = (params.tx.note || '').trim();
  if (!trimmed) return true;

  if (typeof params.tx.isNoteCustom === 'boolean') {
    return !params.tx.isNoteCustom;
  }

  // Legacy transaction fallback (when isNoteCustom is undefined)
  if (GENERIC_AUTO_LABELS.has(trimmed)) return true;

  const locName = params.tx.location?.name?.trim();
  if (locName && trimmed === locName) return true;

  const subName = params.subcategory?.name?.trim();
  if (subName && trimmed === subName) return true;

  const catName = params.category?.name?.trim();
  if (catName && trimmed === catName) return true;

  return false;
}
