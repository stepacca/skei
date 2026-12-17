import {
  Account,
  CategoryGroup,
  CategoryItem,
  DataCheckReport,
  Person,
  TagItem,
  TagSummary,
  Transaction,
  TransactionSubItem,
} from '../types';
import { round2 } from './format';
import { getItemTypeColor, getLocalizedItemTypeLabel } from './itemTypes';
import type { AppLanguage } from './i18n';

export interface AccountBalancesResult {
  /** Cash balance per account including transactions dated on or before todayStr */
  balances: Record<string, number>;
  /** Net change from future-dated transactions (date > todayStr) per account */
  futureDeltas: Record<string, number>;
  /** Number of future-dated transactions (date > todayStr) per account */
  futureCounts: Record<string, number>;
  /** Balance including future-dated transactions */
  projectedBalances: Record<string, number>;
}

export interface PeriodTotalsResult {
  totalExpense: number;
  totalIncome: number;
  totalTransfer: number;
  netFlow: number;
  expenseCount: number;
  incomeCount: number;
  transferCount: number;
  balanceAdjustmentCount: number;
}

export interface PersonDebtItem {
  key: string;
  transaction: Transaction;
  subItem?: TransactionSubItem;
  amount: number;
  originalAmount?: number;
  isSettled: boolean;
}

export interface PersonDebtSummaryMath {
  person: Person;
  totalOwed: number;
  totalSettled: number;
  openCount: number;
  openTransactions: Transaction[];
  settledTransactions: Transaction[];
  openItems: PersonDebtItem[];
  settledItems: PersonDebtItem[];
}

export interface BalanceSeriesPoint {
  key: string;
  label: string;
  shortLabel: string;
  balance: number;
  bucketDelta: number;
  txCount: number;
}

export type ChartRangeOption = '1M' | '3M' | '6M' | '1Y' | 'ALL';

export interface CategoryBreakdownEntry {
  id: string;
  name: string;
  amount: number;
  txCount: number;
  percent: number;
  subcategories: Array<{
    id?: string;
    name: string;
    amount: number;
    txCount: number;
    percent: number;
    overallPercent: number;
  }>;
}

export { round2 };

export function deduplicateTransactionsById(transactions: Transaction[]): Transaction[] {
  const map = new Map<string, Transaction>();
  for (const tx of transactions) {
    if (!tx || !tx.id) continue;
    const prev = map.get(tx.id);
    if (!prev) {
      map.set(tx.id, tx);
    } else {
      const prevTime = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
      const nextTime = Date.parse(tx.updatedAt || tx.createdAt || '') || 0;
      if (nextTime >= prevTime) {
        map.set(tx.id, tx);
      }
    }
  }
  return Array.from(map.values());
}

export function txBelongsToSharedAccount(
  tx: Pick<Transaction, 'sharedAccountId' | 'accountId' | 'toAccountId'>,
  sharedAccountIds: Set<string>
): boolean {
  return Boolean(
    tx.sharedAccountId ||
      sharedAccountIds.has(tx.accountId) ||
      (tx.toAccountId && sharedAccountIds.has(tx.toAccountId))
  );
}

export function txHasPerSubItemOwed(tx: Pick<Transaction, 'subItems'>): boolean {
  return Boolean(
    tx.subItems &&
      tx.subItems.some(
        s => Boolean(s.owedByPersonId) || (typeof s.owedAmount === 'number' && s.owedAmount > 0)
      )
  );
}

export function getSubItemOwedAmount(sub: TransactionSubItem): number {
  if (!sub.owedByPersonId && !(typeof sub.owedAmount === 'number' && sub.owedAmount > 0)) {
    return 0;
  }
  const amt = Number(sub.amount) || 0;
  const rawOwed = sub.owedAmount !== undefined ? Number(sub.owedAmount) || 0 : amt;
  return round2(Math.min(Math.max(0, amt), Math.max(0, rawOwed)));
}

export function getSubItemPersonalShare(sub: TransactionSubItem): number {
  const amt = Math.max(0, Number(sub.amount) || 0);
  const owed = getSubItemOwedAmount(sub);
  return round2(Math.max(0, amt - owed));
}

export function getTransactionTotalOwed(tx: Transaction): number {
  if (tx.varianceTag === 'balance_adjustment') return 0;
  if (txHasPerSubItemOwed(tx) && tx.subItems) {
    return round2(tx.subItems.reduce((sum, s) => sum + getSubItemOwedAmount(s), 0));
  }
  if (tx.owedByPersonId || (tx.owedAmount && tx.owedAmount > 0)) {
    const amt = Math.max(0, Number(tx.amount) || 0);
    const rawOwed = tx.owedAmount !== undefined ? Number(tx.owedAmount) || 0 : amt;
    return round2(Math.min(amt, Math.max(0, rawOwed)));
  }
  return 0;
}

export interface TxPersonOwedEntry {
  personId: string;
  personSnapshot?: { id?: string; name: string; emoji: string };
  totalOwed: number;
  openAmount: number;
  settledAmount: number;
  allSettled: boolean;
  subItemCount: number;
}

export function getTxPersonOwedSummary(tx: Transaction): TxPersonOwedEntry[] {
  if (tx.varianceTag === 'balance_adjustment') return [];
  if (txHasPerSubItemOwed(tx) && tx.subItems) {
    const map = new Map<string, TxPersonOwedEntry>();
    for (const sub of tx.subItems) {
      if (!sub.owedByPersonId) continue;
      const owed = getSubItemOwedAmount(sub);
      if (owed <= 0) continue;
      const existing = map.get(sub.owedByPersonId) || {
        personId: sub.owedByPersonId,
        personSnapshot: sub.owedByPersonSnapshot,
        totalOwed: 0,
        openAmount: 0,
        settledAmount: 0,
        allSettled: true,
        subItemCount: 0,
      };
      existing.totalOwed = round2(existing.totalOwed + owed);
      if (sub.isSettled) {
        existing.settledAmount = round2(existing.settledAmount + owed);
      } else {
        existing.openAmount = round2(existing.openAmount + owed);
        existing.allSettled = false;
      }
      existing.subItemCount += 1;
      if (!existing.personSnapshot && sub.owedByPersonSnapshot) {
        existing.personSnapshot = sub.owedByPersonSnapshot;
      }
      map.set(sub.owedByPersonId, existing);
    }
    return Array.from(map.values());
  }

  if (tx.owedByPersonId) {
    const owed = getTransactionTotalOwed(tx);
    return [
      {
        personId: tx.owedByPersonId,
        personSnapshot: tx.owedByPersonSnapshot,
        totalOwed: owed,
        openAmount: tx.isSettled ? 0 : owed,
        settledAmount: tx.isSettled ? owed : 0,
        allSettled: Boolean(tx.isSettled),
        subItemCount: 0,
      },
    ];
  }
  return [];
}

/**
 * Returns the personal (non-reimbursable) outflow share of a transaction.
 * 100%-owed expenses return 0 so Category Breakdown == Total Outflow.
 */
export function getPersonalExpenseShare(tx: Transaction): number {
  if (tx.type !== 'expense' || tx.varianceTag === 'balance_adjustment') return 0;
  const amt = Number(tx.amount) || 0;
  if (tx.varianceTag === 'unrecovered_discount') {
    return round2(Math.max(0, amt));
  }
  const totalOwed = getTransactionTotalOwed(tx);
  if (totalOwed > 0) {
    return round2(Math.max(0, amt - totalOwed));
  }
  return round2(Math.max(0, amt));
}

export interface TxCategoryAllocation {
  categoryId?: string;
  subcategoryId?: string;
  categorySnapshot?: Transaction['categorySnapshot'];
  subcategorySnapshot?: Transaction['subcategorySnapshot'];
  amount: number;
}

/**
 * Splits a transaction's personal net amount across its sub-item categories/subcategories
 * while preserving exact sum == totalPersonalShare (for "1 expense count, split amounts by item").
 */
export function getTxCategoryAllocations(
  tx: Transaction,
  totalPersonalShare: number
): TxCategoryAllocation[] {
  const share = round2(Math.max(0, totalPersonalShare));
  if (share <= 0) return [];
  if (!tx.subItems || tx.subItems.length === 0) {
    return [
      {
        categoryId: tx.categoryId,
        subcategoryId: tx.subcategoryId,
        categorySnapshot: tx.categorySnapshot,
        subcategorySnapshot: tx.subcategorySnapshot,
        amount: share,
      },
    ];
  }

  const perItemOwed = txHasPerSubItemOwed(tx);
  const rawWeights = tx.subItems.map(s =>
    perItemOwed ? getSubItemPersonalShare(s) : Math.max(0, Number(s.amount) || 0)
  );
  const totalWeight = rawWeights.reduce((acc, w) => acc + w, 0);

  if (totalWeight <= 0) {
    return [
      {
        categoryId: tx.categoryId,
        subcategoryId: tx.subcategoryId,
        categorySnapshot: tx.categorySnapshot,
        subcategorySnapshot: tx.subcategorySnapshot,
        amount: share,
      },
    ];
  }

  const allocations: TxCategoryAllocation[] = [];
  let running = 0;
  let largestIdx = 0;

  for (let i = 0; i < tx.subItems.length; i++) {
    const s = tx.subItems[i];
    const w = rawWeights[i];
    if (w <= 0) continue;
    const allocated = round2((w / totalWeight) * share);
    running = round2(running + allocated);
    if (allocations.length === 0 || allocated > allocations[largestIdx].amount) {
      largestIdx = allocations.length;
    }
    allocations.push({
      categoryId: s.categoryId || tx.categoryId,
      subcategoryId: s.categoryId ? s.subcategoryId : s.subcategoryId ?? tx.subcategoryId,
      categorySnapshot: s.categoryId ? s.categorySnapshot || tx.categorySnapshot : tx.categorySnapshot,
      subcategorySnapshot: s.categoryId
        ? s.subcategorySnapshot
        : s.subcategorySnapshot || tx.subcategorySnapshot,
      amount: allocated,
    });
  }

  if (allocations.length > 0 && Math.abs(running - share) > 0.0001) {
    allocations[largestIdx].amount = round2(allocations[largestIdx].amount + (share - running));
  }

  return allocations.filter(a => a.amount > 0);
}

export interface SubItemTypeBreakdownEntry {
  itemType: string;
  label: string;
  color: string;
  personalAmount: number;
  grossAmount: number;
  itemCount: number;
  txCount: number;
  percent: number;
  entries: Array<{
    transaction: Transaction;
    subItem: TransactionSubItem;
    personalAmount: number;
    grossAmount: number;
  }>;
}

export function computeSubItemTypeBreakdown(
  transactions: Transaction[],
  language: AppLanguage
): {
  totalTypedPersonal: number;
  totalItemizedPersonal: number;
  groupedTxCount: number;
  breakdown: SubItemTypeBreakdownEntry[];
} {
  const deduped = deduplicateTransactionsById(transactions);
  const byType = new Map<
    string,
    {
      itemType: string;
      personalAmount: number;
      grossAmount: number;
      itemCount: number;
      txIds: Set<string>;
      entries: Array<{
        transaction: Transaction;
        subItem: TransactionSubItem;
        personalAmount: number;
        grossAmount: number;
      }>;
    }
  >();

  let totalTypedPersonal = 0;
  let totalItemizedPersonal = 0;
  let groupedTxCount = 0;

  for (const tx of deduped) {
    if (tx.type !== 'expense' || tx.varianceTag === 'balance_adjustment') continue;
    if (!tx.subItems || tx.subItems.length === 0) continue;

    const txPersonal = getPersonalExpenseShare(tx);
    const perItemOwed = txHasPerSubItemOwed(tx);
    const totalSubGross = tx.subItems.reduce((s, item) => s + Math.max(0, Number(item.amount) || 0), 0);

    const itemRows = tx.subItems.map(sub => {
      const gross = round2(Math.max(0, Number(sub.amount) || 0));
      const personal = perItemOwed
        ? getSubItemPersonalShare(sub)
        : totalSubGross > 0 && txPersonal > 0
        ? round2((gross / totalSubGross) * txPersonal)
        : 0;
      return { sub, gross, personal };
    });

    if (!perItemOwed && txPersonal > 0 && itemRows.length > 0) {
      const activeRows = itemRows.filter(r => r.gross > 0);
      if (activeRows.length > 0) {
        const running = round2(activeRows.reduce((s, r) => s + r.personal, 0));
        const diff = round2(txPersonal - running);
        if (Math.abs(diff) > 0.0001) {
          let maxRow = activeRows[0];
          for (let i = 1; i < activeRows.length; i++) {
            if (
              activeRows[i].personal > maxRow.personal ||
              (activeRows[i].personal === maxRow.personal && activeRows[i].gross > maxRow.gross)
            ) {
              maxRow = activeRows[i];
            }
          }
          maxRow.personal = round2(Math.max(0, maxRow.personal + diff));
        }
      }
    }

    let countedTx = false;
    for (const { sub, gross, personal } of itemRows) {
      if (personal <= 0) continue;

      if (!countedTx) {
        groupedTxCount += 1;
        countedTx = true;
      }
      totalItemizedPersonal = round2(totalItemizedPersonal + personal);

      const typeKey = sub.itemType && sub.itemType.trim() ? sub.itemType.trim().toLowerCase() : '__untyped__';
      if (typeKey !== '__untyped__') {
        totalTypedPersonal = round2(totalTypedPersonal + personal);
      }

      const bucket = byType.get(typeKey) || {
        itemType: typeKey,
        personalAmount: 0,
        grossAmount: 0,
        itemCount: 0,
        txIds: new Set<string>(),
        entries: [],
      };
      bucket.personalAmount = round2(bucket.personalAmount + personal);
      bucket.grossAmount = round2(bucket.grossAmount + gross);
      bucket.itemCount += 1;
      bucket.txIds.add(tx.id);
      bucket.entries.push({
        transaction: tx,
        subItem: sub,
        personalAmount: personal,
        grossAmount: gross,
      });
      byType.set(typeKey, bucket);
    }
  }

  const denom = totalItemizedPersonal > 0 ? totalItemizedPersonal : 0;
  const breakdown: SubItemTypeBreakdownEntry[] = Array.from(byType.values())
    .sort((a, b) => b.personalAmount - a.personalAmount)
    .map((b, idx) => ({
      itemType: b.itemType,
      label:
        b.itemType === '__untyped__'
          ? language === 'it'
            ? 'Senza tipo'
            : 'Untyped'
          : getLocalizedItemTypeLabel(b.itemType, language),
      color: b.itemType === '__untyped__' ? '#a1a1aa' : getItemTypeColor(b.itemType, idx),
      personalAmount: b.personalAmount,
      grossAmount: b.grossAmount,
      itemCount: b.itemCount,
      txCount: b.txIds.size,
      percent: denom > 0 ? (b.personalAmount / denom) * 100 : 0,
      entries: b.entries,
    }));

  return {
    totalTypedPersonal,
    totalItemizedPersonal,
    groupedTxCount,
    breakdown,
  };
}

export function isDebtPrincipalRepayment(tx: Transaction): boolean {
  return (
    tx.type === 'income' &&
    Boolean(tx.tags?.includes('debt_repayment')) &&
    tx.varianceTag !== 'repayment_extra'
  );
}

export function isPersonalIncome(tx: Transaction): boolean {
  return (
    tx.type === 'income' &&
    tx.varianceTag !== 'balance_adjustment' &&
    !isDebtPrincipalRepayment(tx)
  );
}

/**
 * Single source of truth for per-account balances.
 * - `balances`: reflects movements dated <= todayStr (today's cash position)
 * - `futureDeltas` & `futureCounts`: upcoming movements with tx.date > todayStr
 * - `unrecovered_discount` write-offs never alter cash balances (non-cash P&L expense)
 * - `balance_adjustment` DOES alter cash balance (that is its purpose)
 */
export function computeAccountBalances(
  accounts: Account[],
  transactions: Transaction[],
  todayStr: string
): AccountBalancesResult {
  const balances: Record<string, number> = {};
  const futureDeltas: Record<string, number> = {};
  const futureCounts: Record<string, number> = {};
  const projectedBalances: Record<string, number> = {};

  for (const acc of accounts) {
    const init = round2(Number(acc.initialBalance) || 0);
    balances[acc.id] = init;
    futureDeltas[acc.id] = 0;
    futureCounts[acc.id] = 0;
    projectedBalances[acc.id] = init;
  }

  const deduped = deduplicateTransactionsById(transactions);

  for (const tx of deduped) {
    if (tx.varianceTag === 'unrecovered_discount') continue;
    const isFuture = Boolean(todayStr && tx.date && tx.date > todayStr);
    const amt = Number(tx.amount) || 0;

    const applyDelta = (accId: string | undefined, delta: number) => {
      if (!accId || balances[accId] === undefined) return;
      if (isFuture) {
        futureDeltas[accId] = round2((futureDeltas[accId] || 0) + delta);
        futureCounts[accId] = (futureCounts[accId] || 0) + 1;
      } else {
        balances[accId] = round2((balances[accId] || 0) + delta);
      }
      projectedBalances[accId] = round2((projectedBalances[accId] || 0) + delta);
    };

    if (tx.type === 'expense') {
      applyDelta(tx.accountId, -amt);
    } else if (tx.type === 'income') {
      applyDelta(tx.accountId, amt);
    } else if (tx.type === 'transfer') {
      applyDelta(tx.accountId, -amt);
      if (tx.toAccountId) {
        const receivedAmt =
          typeof tx.receivedAmount === 'number' ? tx.receivedAmount : amt;
        applyDelta(tx.toAccountId, receivedAmt);
      }
    }
  }

  return { balances, futureDeltas, futureCounts, projectedBalances };
}

/**
 * Total Net Worth across active accounts respecting `includeSharedInTotals`.
 * Uses today's `balances` (<= todayStr).
 */
export function computeTotalNetWorth(
  accounts: Account[],
  balances: Record<string, number>,
  includeSharedInTotals: boolean
): number {
  const sum = accounts
    .filter(a => !a.isArchived && (includeSharedInTotals || !a.isShared))
    .reduce((accSum, a) => accSum + (balances[a.id] ?? round2(Number(a.initialBalance) || 0)), 0);
  return round2(sum);
}

/**
 * Computes the net cash delta of a transaction against a specific boundary of account IDs.
 * Crucially, cross-boundary transfers (e.g. Private -> Shared when Shared is excluded)
 * correctly subtract from the boundary when money leaves and add when money enters,
 * guaranteeing that Sum(initialBalances) + Sum(boundary deltas) == totalNetWorth to the cent.
 */
export function getBoundaryBalanceDelta(
  tx: Transaction,
  includedAccountIds: Set<string>
): number {
  if (tx.varianceTag === 'unrecovered_discount') return 0;
  const amt = Number(tx.amount) || 0;
  if (tx.type === 'expense') {
    return includedAccountIds.has(tx.accountId) ? -amt : 0;
  }
  if (tx.type === 'income') {
    return includedAccountIds.has(tx.accountId) ? amt : 0;
  }
  if (tx.type === 'transfer') {
    let delta = 0;
    if (includedAccountIds.has(tx.accountId)) delta -= amt;
    if (tx.toAccountId && includedAccountIds.has(tx.toAccountId)) {
      const recv = typeof tx.receivedAmount === 'number' ? tx.receivedAmount : amt;
      delta += recv;
    }
    return round2(delta);
  }
  return 0;
}

const parseLocalDate = (dateStr?: string): Date => {
  if (!dateStr || typeof dateStr !== 'string') return new Date();
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const toLocalDateStr = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/**
 * Builds the Net Balance time-series anchored up to `todayStr`, guaranteed to end
 * at `computeTotalNetWorth(accounts, balances, includeSharedInTotals)` (0.00 drift).
 */
export function buildNetBalanceSeries(params: {
  accounts: Account[];
  transactions: Transaction[];
  includeSharedInTotals: boolean;
  range: ChartRangeOption;
  todayStr: string;
  dateLocale?: string;
}): BalanceSeriesPoint[] {
  const {
    accounts,
    transactions,
    includeSharedInTotals,
    range,
    todayStr,
    dateLocale = 'en-GB',
  } = params;

  const activeAccounts = accounts.filter(
    a => !a.isArchived && (includeSharedInTotals || !a.isShared)
  );
  const activeIds = new Set(activeAccounts.map(a => a.id));
  const baseInitial = round2(
    activeAccounts.reduce((sum, a) => sum + (Number(a.initialBalance) || 0), 0)
  );

  const deduped = deduplicateTransactionsById(transactions);
  const txEvents = deduped
    .filter(tx => Boolean(tx.date) && tx.date <= todayStr)
    .map(tx => ({
      date: tx.date,
      delta: getBoundaryBalanceDelta(tx, activeIds),
    }))
    .filter(ev => ev.delta !== 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const endDate = parseLocalDate(todayStr);
  const earliestTxDateStr = txEvents.length > 0 ? txEvents[0].date : todayStr;

  let windowStartDate = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  if (range === '1M') {
    windowStartDate.setDate(windowStartDate.getDate() - 29);
  } else if (range === '3M') {
    windowStartDate.setMonth(windowStartDate.getMonth() - 3);
    windowStartDate.setDate(windowStartDate.getDate() + 1);
  } else if (range === '6M') {
    windowStartDate.setMonth(windowStartDate.getMonth() - 6);
    windowStartDate.setDate(windowStartDate.getDate() + 1);
  } else if (range === '1Y') {
    windowStartDate.setFullYear(windowStartDate.getFullYear() - 1);
    windowStartDate.setDate(windowStartDate.getDate() + 1);
  } else {
    const earliest = parseLocalDate(earliestTxDateStr);
    windowStartDate = earliest < endDate ? earliest : new Date(endDate);
    const minSpan = new Date(endDate);
    minSpan.setDate(minSpan.getDate() - 13);
    if (windowStartDate > minSpan) windowStartDate = minSpan;
    const maxSpan = new Date(endDate);
    maxSpan.setFullYear(maxSpan.getFullYear() - 10);
    if (windowStartDate < maxSpan) windowStartDate = maxSpan;
  }

  interface BucketDef {
    key: string;
    startStr: string;
    endStr: string;
    label: string;
    shortLabel: string;
  }

  const buckets: BucketDef[] = [];
  const spansMultipleYears = windowStartDate.getFullYear() !== endDate.getFullYear();

  const cursor = new Date(
    windowStartDate.getFullYear(),
    windowStartDate.getMonth(),
    windowStartDate.getDate()
  );
  while (cursor <= endDate) {
    if (range === '1M' || range === '3M' || range === '6M') {
      const ds = toLocalDateStr(cursor);
      const label = cursor.toLocaleDateString(dateLocale, {
        day: 'numeric',
        month: 'short',
        ...(spansMultipleYears ? { year: '2-digit' } : {}),
      });
      buckets.push({
        key: ds,
        startStr: ds,
        endStr: ds,
        label,
        shortLabel: label,
      });
      cursor.setDate(cursor.getDate() + 1);
    } else if (range === '1Y') {
      const bucketStart = new Date(cursor);
      const bucketEnd = new Date(cursor);
      bucketEnd.setDate(bucketEnd.getDate() + 6);
      if (bucketEnd > endDate) bucketEnd.setTime(endDate.getTime());
      const startStr = toLocalDateStr(bucketStart);
      const endStr = toLocalDateStr(bucketEnd);
      const startLbl = bucketStart.toLocaleDateString(dateLocale, {
        day: 'numeric',
        month: 'short',
      });
      const endLbl = bucketEnd.toLocaleDateString(dateLocale, {
        day: 'numeric',
        month: 'short',
      });
      buckets.push({
        key: `${startStr}_${endStr}`,
        startStr,
        endStr,
        label: startStr === endStr ? startLbl : `${startLbl} – ${endLbl}`,
        shortLabel: startLbl,
      });
      cursor.setDate(cursor.getDate() + 7);
    } else {
      const totalDays = Math.max(
        1,
        Math.round((endDate.getTime() - windowStartDate.getTime()) / (1000 * 60 * 60 * 24))
      );
      if (totalDays <= 190) {
        const ds = toLocalDateStr(cursor);
        const label = cursor.toLocaleDateString(dateLocale, {
          day: 'numeric',
          month: 'short',
          ...(spansMultipleYears ? { year: '2-digit' } : {}),
        });
        buckets.push({
          key: ds,
          startStr: ds,
          endStr: ds,
          label,
          shortLabel: label,
        });
        cursor.setDate(cursor.getDate() + 1);
      } else {
        const y = cursor.getFullYear();
        const m = cursor.getMonth();
        const monthStart = new Date(cursor);
        const lastOfMonth = new Date(y, m + 1, 0);
        const bucketEnd = lastOfMonth > endDate ? new Date(endDate) : lastOfMonth;
        const startStr = toLocalDateStr(monthStart);
        const endStr = toLocalDateStr(bucketEnd);
        const monthLbl = monthStart.toLocaleDateString(dateLocale, {
          month: 'short',
          year: '2-digit',
        });
        buckets.push({
          key: `${y}-${String(m + 1).padStart(2, '0')}`,
          startStr,
          endStr,
          label: monthStart.toLocaleDateString(dateLocale, {
            month: 'long',
            year: 'numeric',
          }),
          shortLabel: monthLbl,
        });
        cursor.setFullYear(y, m + 1, 1);
      }
    }
  }

  const firstWindowStr = buckets[0]?.startStr || todayStr;
  let running = baseInitial;
  let idx = 0;

  while (idx < txEvents.length && txEvents[idx].date < firstWindowStr) {
    running = round2(running + txEvents[idx].delta);
    idx++;
  }

  return buckets.map(bucket => {
    let bucketDelta = 0;
    let txCount = 0;
    while (idx < txEvents.length && txEvents[idx].date <= bucket.endStr) {
      bucketDelta = round2(bucketDelta + txEvents[idx].delta);
      txCount += 1;
      idx++;
    }
    running = round2(running + bucketDelta);
    return {
      key: bucket.key,
      label: bucket.label,
      shortLabel: bucket.shortLabel,
      balance: running,
      bucketDelta,
      txCount,
    };
  });
}

/**
 * Filters transactions strictly by scope for Stats analytics.
 * When `includeSharedInTotals` is false, movements on shared accounts (and cross-boundary transfers
 * into/out of shared accounts) are scoped appropriately:
 * - Expenses/Income on shared accounts are excluded.
 * - Transfers touching excluded shared accounts are excluded from period transfers unless in scope.
 */
export function filterTransactionsBySharedScope(
  transactions: Transaction[],
  accounts: Account[],
  includeSharedInTotals: boolean
): Transaction[] {
  const deduped = deduplicateTransactionsById(transactions);
  if (includeSharedInTotals) return deduped;
  const sharedIds = new Set(accounts.filter(a => a.isShared).map(a => a.id));
  return deduped.filter(
    t =>
      !t.sharedAccountId &&
      !sharedIds.has(t.accountId) &&
      (!t.toAccountId || !sharedIds.has(t.toAccountId))
  );
}

/**
 * Computes consistent period flow totals.
 * - `balance_adjustment` is excluded from Expense/Income/Net Flow.
 * - Principal debt repayments (`debt_repayment` without `repayment_extra`) are excluded from Income.
 * - 100%-owed expenses (`personalShare <= 0`) contribute 0 to Outflow and are excluded from `expenseCount`
 *   so Sum(Categories) == Outflow and category row counts == Stats expenseCount.
 */
export function computePeriodTotals(transactions: Transaction[]): PeriodTotalsResult {
  let totalExpense = 0;
  let totalIncome = 0;
  let totalTransfer = 0;
  let expenseCount = 0;
  let incomeCount = 0;
  let transferCount = 0;
  let balanceAdjustmentCount = 0;

  for (const tx of deduplicateTransactionsById(transactions)) {
    if (tx.varianceTag === 'balance_adjustment') {
      balanceAdjustmentCount += 1;
      continue;
    }

    if (tx.type === 'expense') {
      const share = getPersonalExpenseShare(tx);
      if (share > 0) {
        totalExpense = round2(totalExpense + share);
        expenseCount += 1;
      }
    } else if (tx.type === 'income') {
      if (isPersonalIncome(tx)) {
        totalIncome = round2(totalIncome + (Number(tx.amount) || 0));
        incomeCount += 1;
      }
    } else if (tx.type === 'transfer') {
      totalTransfer = round2(totalTransfer + (Number(tx.amount) || 0));
      transferCount += 1;
    }
  }

  return {
    totalExpense,
    totalIncome,
    totalTransfer,
    netFlow: round2(totalIncome - totalExpense),
    expenseCount,
    incomeCount,
    transferCount,
    balanceAdjustmentCount,
  };
}

export function computeTagSummariesMath(params: {
  tags: TagItem[];
  transactions: Transaction[];
  accounts: Account[];
  includeSharedInTotals: boolean;
}): TagSummary[] {
  const { tags, transactions, accounts, includeSharedInTotals } = params;
  const scopedTxs = filterTransactionsBySharedScope(
    transactions,
    accounts,
    includeSharedInTotals
  );

  return tags.map(tag => {
    const tagNameLower = tag.name.trim().toLowerCase();
    const tagTxs = scopedTxs.filter(
      t =>
        (t.tags && (t.tags.includes(tag.name) || t.tags.includes(tag.id))) ||
        t.occasionGroupId === tag.id ||
        (t.occasionGroupId && t.occasionGroupId.trim().toLowerCase() === tagNameLower)
    );

    let totalSpent = 0;
    let totalIncome = 0;
    let totalTransferred = 0;
    let expenseCount = 0;
    let incomeCount = 0;
    let transferCount = 0;

    for (const t of tagTxs) {
      if (t.varianceTag === 'balance_adjustment') continue;
      const amt = Number(t.amount) || 0;
      if (t.type === 'expense') {
        const share = getPersonalExpenseShare(t);
        if (share > 0) {
          expenseCount += 1;
          totalSpent = round2(totalSpent + share);
        }
      } else if (t.type === 'income') {
        if (!isPersonalIncome(t)) continue;
        incomeCount += 1;
        totalIncome = round2(totalIncome + amt);
      } else if (t.type === 'transfer') {
        transferCount += 1;
        totalTransferred = round2(totalTransferred + amt);
      }
    }

    const budgetPercent =
      tag.budget && tag.budget > 0 ? (totalSpent / tag.budget) * 100 : undefined;
    const remainingBudget =
      tag.budget !== undefined ? round2(Math.max(0, tag.budget - totalSpent)) : undefined;

    return {
      tag,
      group: tag,
      totalSpent,
      totalIncome,
      totalTransferred,
      expenseCount,
      incomeCount,
      transferCount,
      transactionCount: expenseCount + incomeCount + transferCount,
      budgetPercent,
      remainingBudget,
      budgetUtilizationPercent: budgetPercent,
    };
  });
}

export function computePersonDebtSummariesMath(
  people: Person[],
  transactions: Transaction[]
): PersonDebtSummaryMath[] {
  const deduped = deduplicateTransactionsById(transactions);
  return people.map(person => {
    const openItems: PersonDebtItem[] = [];
    const settledItems: PersonDebtItem[] = [];
    const openTxMap = new Map<string, Transaction>();
    const settledTxMap = new Map<string, Transaction>();

    for (const tx of deduped) {
      if (tx.varianceTag === 'balance_adjustment') continue;

      if (txHasPerSubItemOwed(tx) && tx.subItems) {
        for (const sub of tx.subItems) {
          if (sub.owedByPersonId !== person.id) continue;
          const owedAmt = getSubItemOwedAmount(sub);
          const item: PersonDebtItem = {
            key: `${tx.id}::${sub.id}`,
            transaction: tx,
            subItem: sub,
            amount: owedAmt,
            originalAmount: sub.originalOwedAmount ?? sub.originalAmount,
            isSettled: Boolean(sub.isSettled),
          };
          if (sub.isSettled) {
            settledItems.push(item);
            if (!settledTxMap.has(tx.id)) settledTxMap.set(tx.id, tx);
          } else {
            openItems.push(item);
            if (!openTxMap.has(tx.id)) openTxMap.set(tx.id, tx);
          }
        }
      } else if (tx.owedByPersonId === person.id) {
        const rawAmt = Math.max(0, Number(tx.amount) || 0);
        const owedAmt = round2(
          Math.min(rawAmt, Math.max(0, Number(tx.owedAmount !== undefined ? tx.owedAmount : rawAmt) || 0))
        );
        const item: PersonDebtItem = {
          key: tx.id,
          transaction: tx,
          amount: owedAmt,
          originalAmount: tx.originalOwedAmount,
          isSettled: Boolean(tx.isSettled),
        };
        if (tx.isSettled) {
          settledItems.push(item);
          if (!settledTxMap.has(tx.id)) settledTxMap.set(tx.id, tx);
        } else {
          openItems.push(item);
          if (!openTxMap.has(tx.id)) openTxMap.set(tx.id, tx);
        }
      }
    }

    const totalOwed = round2(openItems.reduce((sum, item) => sum + item.amount, 0));
    const totalSettled = round2(settledItems.reduce((sum, item) => sum + item.amount, 0));

    return {
      person,
      totalOwed,
      totalSettled,
      openCount: openItems.length,
      openTransactions: Array.from(openTxMap.values()),
      settledTransactions: Array.from(settledTxMap.values()),
      openItems,
      settledItems,
    };
  });
}

/**
 * Read-only Data Check diagnostic per Requirement 1:
 * (a) settled debts whose `settledRepaymentId` is missing or has no matching repayment income movement
 *     (explicit `unrecovered_discount` write-off records linked via `settledRepaymentId` are recognized as valid write-offs).
 * (b) movements whose `owedByPersonId` points to a person that no longer exists.
 */
export function computeDataCheckReport(
  transactions: Transaction[],
  people: Person[],
  currentUid?: string | null
): DataCheckReport {
  const deduped = deduplicateTransactionsById(transactions);
  const existingPersonIds = new Set(people.map(p => p.id));

  // Build lookup sets of valid settlement backings keyed by settledRepaymentId
  const repaymentIncomeIds = new Set<string>();
  const writeOffIds = new Set<string>();

  for (const t of deduped) {
    if (t.type === 'income' && t.tags?.includes('debt_repayment')) {
      if (t.settledRepaymentId) repaymentIncomeIds.add(t.settledRepaymentId);
      if (t.id) repaymentIncomeIds.add(t.id);
    }
    if (t.varianceTag === 'unrecovered_discount') {
      if (t.settledRepaymentId) writeOffIds.add(t.settledRepaymentId);
      if (t.id) writeOffIds.add(t.id);
    }
  }

  const unbackedSettledDebts: Transaction[] = [];
  const missingOwedPersonTransactions: Transaction[] = [];
  const unbackedSet = new Set<string>();
  const missingPersonSet = new Set<string>();

  for (const t of deduped) {
    const isCreatorOtherUser =
      Boolean(t.createdByUid) && Boolean(currentUid) && t.createdByUid !== currentUid;

    if (t.type === 'expense' && t.owedByPersonId && t.isSettled) {
      const repId = t.settledRepaymentId;
      const hasRepaymentIncome = Boolean(repId && repaymentIncomeIds.has(repId));
      const hasExplicitWriteOff = Boolean(repId && writeOffIds.has(repId));
      if (!repId || (!hasRepaymentIncome && !hasExplicitWriteOff)) {
        if (!unbackedSet.has(t.id)) {
          unbackedSet.add(t.id);
          unbackedSettledDebts.push(t);
        }
      }
    }

    if (t.owedByPersonId) {
      const hasLocalPerson = existingPersonIds.has(t.owedByPersonId);
      if (!hasLocalPerson && !(isCreatorOtherUser && t.owedByPersonSnapshot)) {
        if (!missingPersonSet.has(t.id)) {
          missingPersonSet.add(t.id);
          missingOwedPersonTransactions.push(t);
        }
      }
    }

    if (t.subItems && t.subItems.length > 0) {
      for (const sub of t.subItems) {
        if (t.type === 'expense' && sub.owedByPersonId && sub.isSettled) {
          const repId = sub.settledRepaymentId;
          const hasRepaymentIncome = Boolean(repId && repaymentIncomeIds.has(repId));
          const hasExplicitWriteOff = Boolean(repId && writeOffIds.has(repId));
          if (!repId || (!hasRepaymentIncome && !hasExplicitWriteOff)) {
            if (!unbackedSet.has(t.id)) {
              unbackedSet.add(t.id);
              unbackedSettledDebts.push(t);
            }
          }
        }
        if (sub.owedByPersonId) {
          const hasLocalPerson = existingPersonIds.has(sub.owedByPersonId);
          if (!hasLocalPerson && !(isCreatorOtherUser && sub.owedByPersonSnapshot)) {
            if (!missingPersonSet.has(t.id)) {
              missingPersonSet.add(t.id);
              missingOwedPersonTransactions.push(t);
            }
          }
        }
      }
    }
  }

  return {
    unbackedSettledDebts,
    missingOwedPersonTransactions,
  };
}

export function resolveCategoryById(
  categoryGroups: CategoryGroup[],
  categoryId?: string,
  varianceTag?: Transaction['varianceTag']
): CategoryItem | undefined {
  const flat = categoryGroups.flatMap(g => g.categories);
  let cat = categoryId ? flat.find(c => c.id === categoryId) : undefined;
  if (!cat && varianceTag === 'repayment_extra') {
    cat = flat.find(c => c.id === 'cat-repayment-extras');
  } else if (!cat && varianceTag === 'unrecovered_discount') {
    cat = flat.find(c => c.id === 'cat-unrecovered-debt');
  }
  return cat;
}
