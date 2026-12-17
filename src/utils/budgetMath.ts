import {
  Account,
  BudgetConfig,
  CategoryBudgetRule,
  CategoryGroup,
  CategoryItem,
  RecurringMovement,
  TagBudgetRule,
  TagItem,
  Transaction,
} from '../types';
import { round2 } from './format';
import {
  deduplicateTransactionsById,
  getPersonalExpenseShare,
  getTxCategoryAllocations,
} from './ledgerMath';
import {
  addDays,
  computeNextDueDate,
  formatDate,
  getDaysInMonth,
  parseDate,
} from './recurring';

export const DEFAULT_BUDGET_CONFIG: BudgetConfig = {
  enabled: false,
  globalMonthlyLimit: null,
  cycleStartDay: 1,
  includedAccountIds: undefined,
  preallocateRecurring: false,
  categoryLimits: {},
  tagBudgets: {},
};

export type BudgetHealthStatus = 'normal' | 'warning' | 'over';

export interface BudgetCycleBounds {
  cycleStartStr: string;
  cycleEndStr: string;
  daysInCycle: number;
}

export interface BudgetMeterSnapshot {
  id: string;
  label: string;
  spent: number;
  committedRecurring: number;
  totalCommitted: number;
  baseLimit: number;
  scaledBaseLimit: number;
  rolloverDelta: number;
  effectiveLimit: number;
  remaining: number;
  overage: number;
  percentUsed: number;
  spentPercent: number;
  committedPercent: number;
  remainingPercent: number;
  remainingAfterSpentPercent: number;
  reservedRemainingPercent: number;
  status: BudgetHealthStatus;
  rolloverEnabled: boolean;
  rolloverResetCycleStart?: string;
}

export interface GlobalBudgetSnapshot extends BudgetMeterSnapshot {
  unsortedSpent: number;
  unsortedCommitted: number;
  unrecoveredSpent: number;
  allocatedToCategories: number;
}

export interface CategoryBudgetSnapshot extends BudgetMeterSnapshot {
  category: CategoryItem;
  groupId: string;
}

export interface TagBudgetSnapshot extends BudgetMeterSnapshot {
  tag: TagItem;
  rule: TagBudgetRule;
  mode: 'monthly' | 'project';
  totalAllTagSpent: number;
  windowStartStr?: string;
  windowEndStr?: string;
}

export interface BudgetSnapshot {
  enabled: boolean;
  cycle: BudgetCycleBounds;
  scaleFactor: number;
  includedAccountIds: Set<string>;
  global: GlobalBudgetSnapshot | null;
  categories: Record<string, CategoryBudgetSnapshot>;
  tags: Record<string, TagBudgetSnapshot>;
  totalAllocatedToCategories: number;
}

const SYSTEM_UNASSIGNED_CAT_IDS = new Set([
  'cat-sort-later',
  'cat-unrecovered-debt',
  'cat-balance-adjustment',
  'cat-repayment-extras',
]);

export function clampCycleStartDay(day: number | undefined | null): number {
  const n = Math.floor(Number(day) || 1);
  return Math.min(31, Math.max(1, n));
}

/**
 * Returns the budget cycle [cycleStartStr, cycleEndStr] containing `refDateStr`.
 */
export function getBudgetCycleBounds(
  refDateStr: string,
  cycleStartDay: number
): BudgetCycleBounds {
  const targetDay = clampCycleStartDay(cycleStartDay);
  const ref = parseDate(refDateStr);
  const y = ref.getFullYear();
  const m = ref.getMonth();
  const clampedThisMonth = Math.min(targetDay, getDaysInMonth(y, m));

  let cycleStart: Date;
  let cycleEnd: Date;

  if (ref.getDate() >= clampedThisMonth) {
    cycleStart = new Date(y, m, clampedThisMonth, 0, 0, 0, 0);
    const nextBase = new Date(y, m + 1, 1);
    const nextDay = Math.min(
      targetDay,
      getDaysInMonth(nextBase.getFullYear(), nextBase.getMonth())
    );
    const nextStart = new Date(nextBase.getFullYear(), nextBase.getMonth(), nextDay, 0, 0, 0, 0);
    cycleEnd = addDays(nextStart, -1);
  } else {
    const prevBase = new Date(y, m - 1, 1);
    const prevDay = Math.min(
      targetDay,
      getDaysInMonth(prevBase.getFullYear(), prevBase.getMonth())
    );
    cycleStart = new Date(prevBase.getFullYear(), prevBase.getMonth(), prevDay, 0, 0, 0, 0);
    const thisStart = new Date(y, m, clampedThisMonth, 0, 0, 0, 0);
    cycleEnd = addDays(thisStart, -1);
  }

  const daysInCycle = Math.max(
    1,
    Math.round((cycleEnd.getTime() - cycleStart.getTime()) / 86400000) + 1
  );

  return {
    cycleStartStr: formatDate(cycleStart),
    cycleEndStr: formatDate(cycleEnd),
    daysInCycle,
  };
}

export function getPreviousBudgetCycleBounds(
  cycleStartStr: string,
  cycleStartDay: number
): BudgetCycleBounds {
  const prevDay = formatDate(addDays(parseDate(cycleStartStr), -1));
  return getBudgetCycleBounds(prevDay, cycleStartDay);
}

/**
 * Resolves the effective set of account IDs included in budget calculations.
 * If `config.includedAccountIds` is empty/undefined, uses all active non-archived accounts
 * respecting `includeSharedInTotals`.
 */
export function getEffectiveIncludedAccountIds(
  accounts: Account[],
  config: BudgetConfig,
  includeSharedInTotals: boolean
): Set<string> {
  const activeAccounts = accounts.filter(a => !a.isArchived);
  if (config.includedAccountIds && config.includedAccountIds.length > 0) {
    const activeIds = new Set(activeAccounts.map(a => a.id));
    const filtered = config.includedAccountIds.filter(id => activeIds.has(id));
    if (filtered.length > 0) {
      return new Set(filtered);
    }
  }
  return new Set(
    activeAccounts
      .filter(a => includeSharedInTotals || !a.isShared)
      .map(a => a.id)
  );
}

export function txMatchesTag(tx: Pick<Transaction | RecurringMovement, 'tags' | 'occasionGroupId'>, tag: TagItem): boolean {
  const tagNameLower = tag.name.trim().toLowerCase();
  if (tx.tags && (tx.tags.includes(tag.name) || tx.tags.includes(tag.id))) {
    return true;
  }
  if (tx.occasionGroupId) {
    if (tx.occasionGroupId === tag.id) return true;
    if (tx.occasionGroupId.trim().toLowerCase() === tagNameLower) return true;
  }
  return false;
}

/**
 * Builds lookup tables from any categoryId/subcategory/snapshot to its top-level macro-category.
 */
function buildCategoryLookup(categoryGroups: CategoryGroup[]) {
  const expenseCategories: CategoryItem[] = [];
  const categoryById = new Map<string, CategoryItem>();
  const sortLaterIds = new Set<string>(['cat-sort-later']);

  for (const grp of categoryGroups) {
    for (const cat of grp.categories) {
      categoryById.set(cat.id, cat);
      if (cat.isDefaultSortLater) {
        sortLaterIds.add(cat.id);
      }
      if (
        cat.kind === 'expense' &&
        !cat.isDefaultSortLater &&
        !SYSTEM_UNASSIGNED_CAT_IDS.has(cat.id)
      ) {
        expenseCategories.push(cat);
      }
    }
  }

  return { expenseCategories, categoryById, sortLaterIds };
}

function isSortLaterCategoryId(
  categoryId: string | undefined,
  sortLaterIds: Set<string>
): boolean {
  return !categoryId || sortLaterIds.has(categoryId);
}

function isBudgetableExpenseTx(
  tx: Transaction,
  includedAccountIds: Set<string>
): boolean {
  if (tx.type !== 'expense') return false;
  if (tx.varianceTag === 'balance_adjustment') return false;
  if (!includedAccountIds.has(tx.accountId)) return false;
  return true;
}

/**
 * Computes unlogged upcoming recurring expense commitments in [windowStartStr, windowEndStr].
 * Never counts past dates < todayStr, and skips dates already logged for the same ruleId.
 */
function getUpcomingRecurringOccurrencesForRule(
  rule: RecurringMovement,
  windowStartStr: string,
  windowEndStr: string,
  todayStr: string,
  loggedRuleDates: Set<string>
): string[] {
  if (!rule.isActive || rule.type !== 'expense') return [];
  if (windowEndStr < todayStr) return [];
  if (rule.endDate && rule.endDate < windowStartStr) return [];

  const effectiveFloor = todayStr > windowStartStr ? todayStr : windowStartStr;
  let currentDue = rule.nextDueDate || rule.startDate;
  if (!currentDue) return [];

  const endBound = rule.endDate && rule.endDate < windowEndStr ? rule.endDate : windowEndStr;
  if (currentDue > endBound) return [];

  const dates: string[] = [];
  let iterations = 0;
  const maxIterations = 120;

  while (iterations < maxIterations) {
    if (currentDue > endBound) break;
    if (
      currentDue >= effectiveFloor &&
      (!rule.lastGeneratedDate || currentDue > rule.lastGeneratedDate) &&
      !loggedRuleDates.has(`${rule.id}::${currentDue}`)
    ) {
      dates.push(currentDue);
    }

    const next = computeNextDueDate(rule, currentDue);
    if (next <= currentDue) {
      currentDue = formatDate(addDays(parseDate(currentDue), 1));
    } else {
      currentDue = next;
    }
    iterations++;
  }

  return dates;
}

function buildMeter(params: {
  id: string;
  label: string;
  spent: number;
  committedRecurring: number;
  baseLimit: number;
  scaleFactor: number;
  rolloverDelta: number;
  rolloverEnabled: boolean;
  rolloverResetCycleStart?: string;
}): BudgetMeterSnapshot {
  const spent = round2(Math.max(0, params.spent));
  const committedRecurring = round2(Math.max(0, params.committedRecurring));
  const totalCommitted = round2(spent + committedRecurring);
  const scaledBaseLimit = round2(Math.max(0, params.baseLimit * params.scaleFactor));
  const rolloverDelta = round2(params.rolloverDelta * params.scaleFactor);
  const effectiveLimit = round2(scaledBaseLimit + rolloverDelta);
  const remaining = round2(effectiveLimit - totalCommitted);
  const overage = round2(Math.max(0, totalCommitted - Math.max(0, effectiveLimit)));

  let percentUsed = 0;
  let spentPercent = 0;
  let committedPercent = 0;

  if (effectiveLimit > 0) {
    percentUsed = (totalCommitted / effectiveLimit) * 100;
    spentPercent = Math.min(100, (spent / effectiveLimit) * 100);
    committedPercent = Math.min(
      Math.max(0, 100 - spentPercent),
      (committedRecurring / effectiveLimit) * 100
    );
  } else if (totalCommitted > 0) {
    percentUsed = 100;
    spentPercent = spent > 0 ? 100 : 0;
    committedPercent = spent > 0 ? 0 : 100;
  }

  let remainingPercent = 0;
  let remainingAfterSpentPercent = 0;
  let reservedRemainingPercent = 0;

  if (effectiveLimit > 0) {
    remainingPercent = Math.max(0, Math.min(100, (remaining / effectiveLimit) * 100));
    remainingAfterSpentPercent = Math.max(
      0,
      Math.min(100, ((effectiveLimit - spent) / effectiveLimit) * 100)
    );
    reservedRemainingPercent = Math.max(0, remainingAfterSpentPercent - remainingPercent);
  }

  let status: BudgetHealthStatus = 'normal';
  if (totalCommitted - effectiveLimit > 0.005) {
    status = 'over';
  } else if (effectiveLimit > 0 && totalCommitted / effectiveLimit >= 0.8) {
    status = 'warning';
  }

  return {
    id: params.id,
    label: params.label,
    spent,
    committedRecurring,
    totalCommitted,
    baseLimit: round2(params.baseLimit),
    scaledBaseLimit,
    rolloverDelta,
    effectiveLimit,
    remaining,
    overage,
    percentUsed,
    spentPercent,
    committedPercent,
    remainingPercent,
    remainingAfterSpentPercent,
    reservedRemainingPercent,
    status,
    rolloverEnabled: params.rolloverEnabled,
    rolloverResetCycleStart: params.rolloverResetCycleStart,
  };
}

/**
 * Computes net personal spending for a single macro-category over [startStr, endStr],
 * honoring isolated tags.
 */
function computeCategorySpendInWindow(params: {
  categoryId: string;
  transactions: Transaction[];
  includedAccountIds: Set<string>;
  isolatedTags: TagItem[];
  startStr: string;
  endStr: string;
}): number {
  const { categoryId, transactions, includedAccountIds, isolatedTags, startStr, endStr } = params;
  let sum = 0;

  for (const tx of transactions) {
    if (!tx.date || tx.date < startStr || tx.date > endStr) continue;
    if (!isBudgetableExpenseTx(tx, includedAccountIds)) continue;
    if (tx.varianceTag === 'unrecovered_discount') continue;
    if (isolatedTags.some(t => txMatchesTag(tx, t))) continue;

    const share = getPersonalExpenseShare(tx);
    if (share <= 0) continue;
    const allocs = getTxCategoryAllocations(tx, share);
    for (const a of allocs) {
      if (a.categoryId === categoryId) {
        sum = round2(sum + a.amount);
      }
    }
  }

  return sum;
}

/**
 * Computes net personal spending for a monthly tag over [startStr, endStr],
 * honoring excludedCategoryIds.
 */
function computeTagSpendInWindow(params: {
  tag: TagItem;
  excludedCatSet: Set<string>;
  transactions: Transaction[];
  includedAccountIds: Set<string>;
  startStr: string;
  endStr: string;
}): number {
  const { tag, excludedCatSet, transactions, includedAccountIds, startStr, endStr } = params;
  let sum = 0;

  for (const tx of transactions) {
    if (!tx.date || tx.date < startStr || tx.date > endStr) continue;
    if (!isBudgetableExpenseTx(tx, includedAccountIds)) continue;
    if (tx.varianceTag === 'unrecovered_discount') continue;
    if (!txMatchesTag(tx, tag)) continue;

    const share = getPersonalExpenseShare(tx);
    if (share <= 0) continue;
    if (excludedCatSet.size === 0) {
      sum = round2(sum + share);
    } else {
      const allocs = getTxCategoryAllocations(tx, share);
      for (const a of allocs) {
        if (!a.categoryId || !excludedCatSet.has(a.categoryId)) {
          sum = round2(sum + a.amount);
        }
      }
    }
  }

  return sum;
}

/**
 * Computes cumulative rollover (surplus & overspend) from `resetCycleStart` up to
 * the cycle immediately before `targetCycleStart`.
 */
function computeCumulativeRollover(params: {
  baseLimit: number;
  resetCycleStart?: string;
  targetCycleStart: string;
  cycleStartDay: number;
  computeSpendForCycle: (startStr: string, endStr: string) => number;
}): number {
  const { baseLimit, resetCycleStart, targetCycleStart, cycleStartDay, computeSpendForCycle } = params;
  if (!resetCycleStart || targetCycleStart <= resetCycleStart) return 0;

  const priorCycles: BudgetCycleBounds[] = [];
  let cursor = getPreviousBudgetCycleBounds(targetCycleStart, cycleStartDay);
  let guard = 0;

  while (cursor.cycleStartStr >= resetCycleStart && guard < 36) {
    priorCycles.push(cursor);
    if (cursor.cycleStartStr === resetCycleStart) break;
    cursor = getPreviousBudgetCycleBounds(cursor.cycleStartStr, cycleStartDay);
    guard++;
  }

  let delta = 0;
  for (const c of priorCycles) {
    const spent = computeSpendForCycle(c.cycleStartStr, c.cycleEndStr);
    delta = round2(delta + (baseLimit - spent));
  }

  return delta;
}

export interface ComputeBudgetSnapshotParams {
  config: BudgetConfig;
  transactions: Transaction[];
  recurringMovements: RecurringMovement[];
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  tags: TagItem[];
  includeSharedInTotals: boolean;
  refDateStr: string; // anchor date for active cycle (e.g. today or selected stats month start/ref)
  todayStr: string; // real local today YYYY-MM-DD (used to determine upcoming recurring)
  scaleFactor?: number; // 1 for Month/Cycle, 7 / daysInCycle for Week view
  windowOverride?: { startStr: string; endStr: string }; // optional sub-window (e.g., calendar week in Stats W view)
}

export function computeBudgetSnapshot(params: ComputeBudgetSnapshotParams): BudgetSnapshot {
  const {
    config,
    transactions,
    recurringMovements,
    accounts,
    categoryGroups,
    tags,
    includeSharedInTotals,
    refDateStr,
    todayStr,
    scaleFactor = 1,
    windowOverride,
  } = params;

  const cycleStartDay = clampCycleStartDay(config.cycleStartDay);
  const cycle = getBudgetCycleBounds(refDateStr, cycleStartDay);
  const activeWindowStart = windowOverride?.startStr || cycle.cycleStartStr;
  const activeWindowEnd = windowOverride?.endStr || cycle.cycleEndStr;
  const includedAccountIds = getEffectiveIncludedAccountIds(
    accounts,
    config,
    includeSharedInTotals
  );

  if (!config.enabled) {
    return {
      enabled: false,
      cycle,
      scaleFactor,
      includedAccountIds,
      global: null,
      categories: {},
      tags: {},
      totalAllocatedToCategories: 0,
    };
  }

  const dedupedTxs = deduplicateTransactionsById(transactions);
  const { expenseCategories, sortLaterIds } = buildCategoryLookup(categoryGroups);

  // Build index of logged recurring rule dates inside the cycle to prevent double counting
  const loggedRuleDates = new Set<string>();
  for (const tx of dedupedTxs) {
    if (tx.recurringRuleId && tx.date) {
      loggedRuleDates.add(`${tx.recurringRuleId}::${tx.date}`);
    }
  }

  // Resolve active tag budgets & isolated tags
  const tagById = new Map<string, TagItem>(tags.map(t => [t.id, t]));
  const isolatedTags: TagItem[] = [];
  for (const [tagId, rule] of Object.entries(config.tagBudgets || {})) {
    const tag = tagById.get(tagId);
    if (tag && rule && rule.limit > 0 && rule.isolateFromCategories) {
      isolatedTags.push(tag);
    }
  }

  // 1. Aggregate actual spending in the active cycle
  let globalSpent = 0;
  let globalUnsortedSpent = 0;
  let globalUnrecoveredSpent = 0;
  const catSpent: Record<string, number> = {};

  for (const tx of dedupedTxs) {
    if (!tx.date || tx.date < activeWindowStart || tx.date > activeWindowEnd) continue;
    if (!isBudgetableExpenseTx(tx, includedAccountIds)) continue;

    const share = getPersonalExpenseShare(tx);
    if (share <= 0) continue;

    globalSpent = round2(globalSpent + share);

    if (
      tx.varianceTag === 'unrecovered_discount' ||
      tx.categoryId === 'cat-unrecovered-debt'
    ) {
      globalUnrecoveredSpent = round2(globalUnrecoveredSpent + share);
      continue;
    }

    const isIsolatedForCats = isolatedTags.some(t => txMatchesTag(tx, t));
    const allocs = getTxCategoryAllocations(tx, share);

    for (const alloc of allocs) {
      if (alloc.categoryId === 'cat-unrecovered-debt') {
        globalUnrecoveredSpent = round2(globalUnrecoveredSpent + alloc.amount);
        continue;
      }
      if (isSortLaterCategoryId(alloc.categoryId, sortLaterIds)) {
        globalUnsortedSpent = round2(globalUnsortedSpent + alloc.amount);
        continue;
      }
      if (!isIsolatedForCats && alloc.categoryId) {
        catSpent[alloc.categoryId] = round2((catSpent[alloc.categoryId] || 0) + alloc.amount);
      }
    }
  }

  // 2. Aggregate upcoming recurring commitments in the active cycle
  let globalCommitted = 0;
  let globalUnsortedCommitted = 0;
  const catCommitted: Record<string, number> = {};

  if (config.preallocateRecurring) {
    for (const rule of recurringMovements) {
      if (!rule.isActive || rule.type !== 'expense') continue;
      if (!includedAccountIds.has(rule.accountId)) continue;
      const amt = round2(Math.max(0, Number(rule.amount) || 0));
      if (amt <= 0) continue;

      const occurrences = getUpcomingRecurringOccurrencesForRule(
        rule,
        activeWindowStart,
        activeWindowEnd,
        todayStr,
        loggedRuleDates
      );
      if (occurrences.length === 0) continue;

      const totalRuleCommit = round2(amt * occurrences.length);
      globalCommitted = round2(globalCommitted + totalRuleCommit);

      if (isSortLaterCategoryId(rule.categoryId, sortLaterIds)) {
        globalUnsortedCommitted = round2(globalUnsortedCommitted + totalRuleCommit);
        continue;
      }

      const isIsolated = isolatedTags.some(t => txMatchesTag(rule, t));
      if (!isIsolated && rule.categoryId) {
        catCommitted[rule.categoryId] = round2(
          (catCommitted[rule.categoryId] || 0) + totalRuleCommit
        );
      }
    }
  }

  // 3. Build Macro-Category snapshots
  const categories: Record<string, CategoryBudgetSnapshot> = {};
  let totalAllocatedToCategories = 0;

  for (const cat of expenseCategories) {
    const rule: CategoryBudgetRule | undefined = config.categoryLimits?.[cat.id];
    if (!rule || !(rule.limit > 0)) continue;

    totalAllocatedToCategories = round2(totalAllocatedToCategories + rule.limit);

    const rolloverDelta = rule.rolloverEnabled
      ? computeCumulativeRollover({
          baseLimit: rule.limit,
          resetCycleStart: rule.rolloverResetCycleStart,
          targetCycleStart: cycle.cycleStartStr,
          cycleStartDay,
          computeSpendForCycle: (s, e) =>
            computeCategorySpendInWindow({
              categoryId: cat.id,
              transactions: dedupedTxs,
              includedAccountIds,
              isolatedTags,
              startStr: s,
              endStr: e,
            }),
        })
      : 0;

    const meter = buildMeter({
      id: cat.id,
      label: cat.name,
      spent: catSpent[cat.id] || 0,
      committedRecurring: catCommitted[cat.id] || 0,
      baseLimit: rule.limit,
      scaleFactor,
      rolloverDelta,
      rolloverEnabled: Boolean(rule.rolloverEnabled),
      rolloverResetCycleStart: rule.rolloverResetCycleStart,
    });

    categories[cat.id] = {
      ...meter,
      category: cat,
      groupId: cat.groupId,
    };
  }

  // 4. Build Global Monthly Cap snapshot
  let global: GlobalBudgetSnapshot | null = null;
  if (
    typeof config.globalMonthlyLimit === 'number' &&
    config.globalMonthlyLimit > 0
  ) {
    const globalMeter = buildMeter({
      id: '__global__',
      label: 'Global Monthly Cap',
      spent: globalSpent,
      committedRecurring: globalCommitted,
      baseLimit: config.globalMonthlyLimit,
      scaleFactor,
      rolloverDelta: 0,
      rolloverEnabled: false,
    });

    global = {
      ...globalMeter,
      unsortedSpent: globalUnsortedSpent,
      unsortedCommitted: globalUnsortedCommitted,
      unrecoveredSpent: globalUnrecoveredSpent,
      allocatedToCategories: totalAllocatedToCategories,
    };
  }

  // 5. Build Tag / Project Budget snapshots
  const tagsSnapshot: Record<string, TagBudgetSnapshot> = {};
  for (const tag of tags) {
    const rule: TagBudgetRule | undefined = config.tagBudgets?.[tag.id];
    if (!rule || !(rule.limit > 0)) continue;

    const excludedCatSet = new Set(rule.excludedCategoryIds || []);
    const mode = rule.mode === 'project' ? 'project' : 'monthly';

    if (mode === 'monthly') {
      const spent = computeTagSpendInWindow({
        tag,
        excludedCatSet,
        transactions: dedupedTxs,
        includedAccountIds,
        startStr: activeWindowStart,
        endStr: activeWindowEnd,
      });

      let committed = 0;
      if (config.preallocateRecurring) {
        for (const rec of recurringMovements) {
          if (!rec.isActive || rec.type !== 'expense') continue;
          if (!includedAccountIds.has(rec.accountId)) continue;
          if (!txMatchesTag(rec, tag)) continue;
          if (rec.categoryId && excludedCatSet.has(rec.categoryId)) continue;
          const occ = getUpcomingRecurringOccurrencesForRule(
            rec,
            activeWindowStart,
            activeWindowEnd,
            todayStr,
            loggedRuleDates
          );
          committed = round2(committed + (Number(rec.amount) || 0) * occ.length);
        }
      }

      let totalAllTagSpent = 0;
      for (const tx of dedupedTxs) {
        if (!tx.date || tx.date < activeWindowStart || tx.date > activeWindowEnd) continue;
        if (!isBudgetableExpenseTx(tx, includedAccountIds)) continue;
        if (tx.varianceTag === 'unrecovered_discount') continue;
        if (!txMatchesTag(tx, tag)) continue;
        totalAllTagSpent = round2(totalAllTagSpent + getPersonalExpenseShare(tx));
      }

      const rolloverDelta = rule.rolloverEnabled
        ? computeCumulativeRollover({
            baseLimit: rule.limit,
            resetCycleStart: rule.rolloverResetCycleStart,
            targetCycleStart: cycle.cycleStartStr,
            cycleStartDay,
            computeSpendForCycle: (s, e) =>
              computeTagSpendInWindow({
                tag,
                excludedCatSet,
                transactions: dedupedTxs,
                includedAccountIds,
                startStr: s,
                endStr: e,
              }),
          })
        : 0;

      const meter = buildMeter({
        id: tag.id,
        label: tag.name,
        spent,
        committedRecurring: committed,
        baseLimit: rule.limit,
        scaleFactor,
        rolloverDelta,
        rolloverEnabled: Boolean(rule.rolloverEnabled),
        rolloverResetCycleStart: rule.rolloverResetCycleStart,
      });

      tagsSnapshot[tag.id] = {
        ...meter,
        tag,
        rule,
        mode: 'monthly',
        totalAllTagSpent,
        windowStartStr: activeWindowStart,
        windowEndStr: activeWindowEnd,
      };
    } else {
      // Cumulative project mode (no monthly reset, never proportionally scaled for week view)
      const pStart = rule.startDate || '0000-01-01';
      const pEnd = rule.endDate || '9999-12-31';

      const spent = computeTagSpendInWindow({
        tag,
        excludedCatSet,
        transactions: dedupedTxs,
        includedAccountIds,
        startStr: pStart,
        endStr: pEnd,
      });

      let totalAllTagSpent = 0;
      for (const tx of dedupedTxs) {
        if (!tx.date || tx.date < pStart || tx.date > pEnd) continue;
        if (!isBudgetableExpenseTx(tx, includedAccountIds)) continue;
        if (tx.varianceTag === 'unrecovered_discount') continue;
        if (!txMatchesTag(tx, tag)) continue;
        totalAllTagSpent = round2(totalAllTagSpent + getPersonalExpenseShare(tx));
      }

      let committed = 0;
      if (config.preallocateRecurring && rule.endDate) {
        for (const rec of recurringMovements) {
          if (!rec.isActive || rec.type !== 'expense') continue;
          if (!includedAccountIds.has(rec.accountId)) continue;
          if (!txMatchesTag(rec, tag)) continue;
          if (rec.categoryId && excludedCatSet.has(rec.categoryId)) continue;
          const occ = getUpcomingRecurringOccurrencesForRule(
            rec,
            pStart,
            pEnd,
            todayStr,
            loggedRuleDates
          );
          committed = round2(committed + (Number(rec.amount) || 0) * occ.length);
        }
      }

      const meter = buildMeter({
        id: tag.id,
        label: tag.name,
        spent,
        committedRecurring: committed,
        baseLimit: rule.limit,
        scaleFactor: 1,
        rolloverDelta: 0,
        rolloverEnabled: false,
      });

      tagsSnapshot[tag.id] = {
        ...meter,
        tag,
        rule,
        mode: 'project',
        totalAllTagSpent,
        windowStartStr: rule.startDate,
        windowEndStr: rule.endDate,
      };
    }
  }

  return {
    enabled: true,
    cycle,
    scaleFactor,
    includedAccountIds,
    global,
    categories,
    tags: tagsSnapshot,
    totalAllocatedToCategories,
  };
}

/**
 * Computes average monthly net personal spend per top-level expense macro-category
 * across the last `monthsCount` completed budget cycles, for quick budget calibration.
 */
export function computeCategoryMonthlyAverages(params: {
  transactions: Transaction[];
  accounts: Account[];
  config: BudgetConfig;
  includeSharedInTotals: boolean;
  categoryGroups: CategoryGroup[];
  tags: TagItem[];
  todayStr: string;
  monthsCount?: number;
}): {
  cycleCount: number;
  averagesByCategory: Record<string, number>;
  totalAverageSpend: number;
} {
  const {
    transactions,
    accounts,
    config,
    includeSharedInTotals,
    categoryGroups,
    tags,
    todayStr,
    monthsCount = 3,
  } = params;

  const cycleStartDay = clampCycleStartDay(config.cycleStartDay);
  const currentCycle = getBudgetCycleBounds(todayStr, cycleStartDay);
  const includedAccountIds = getEffectiveIncludedAccountIds(
    accounts,
    config,
    includeSharedInTotals
  );
  const dedupedTxs = deduplicateTransactionsById(transactions);
  const { expenseCategories, sortLaterIds } = buildCategoryLookup(categoryGroups);

  const tagById = new Map<string, TagItem>(tags.map(t => [t.id, t]));
  const isolatedTags: TagItem[] = [];
  for (const [tagId, rule] of Object.entries(config.tagBudgets || {})) {
    const tag = tagById.get(tagId);
    if (tag && rule && rule.limit > 0 && rule.isolateFromCategories) {
      isolatedTags.push(tag);
    }
  }

  const cycles: BudgetCycleBounds[] = [];
  let cursor = getPreviousBudgetCycleBounds(currentCycle.cycleStartStr, cycleStartDay);
  for (let i = 0; i < monthsCount; i++) {
    cycles.push(cursor);
    cursor = getPreviousBudgetCycleBounds(cursor.cycleStartStr, cycleStartDay);
  }

  const totalsByCat: Record<string, number> = {};
  const cyclesWithAnyData = new Set<string>();
  let totalAll = 0;

  for (const c of cycles) {
    for (const tx of dedupedTxs) {
      if (!tx.date || tx.date < c.cycleStartStr || tx.date > c.cycleEndStr) continue;
      if (!isBudgetableExpenseTx(tx, includedAccountIds)) continue;
      if (tx.varianceTag === 'unrecovered_discount') continue;
      if (isolatedTags.some(t => txMatchesTag(tx, t))) continue;

      const share = getPersonalExpenseShare(tx);
      if (share <= 0) continue;

      cyclesWithAnyData.add(c.cycleStartStr);
      const allocs = getTxCategoryAllocations(tx, share);
      for (const a of allocs) {
        if (!a.categoryId || isSortLaterCategoryId(a.categoryId, sortLaterIds)) continue;
        totalsByCat[a.categoryId] = round2((totalsByCat[a.categoryId] || 0) + a.amount);
        totalAll = round2(totalAll + a.amount);
      }
    }
  }

  // Average across active prior cycles with data (or monthsCount if none so zeros return cleanly)
  const divisor = Math.max(1, cyclesWithAnyData.size || monthsCount);
  const averagesByCategory: Record<string, number> = {};
  for (const cat of expenseCategories) {
    const rawAvg = (totalsByCat[cat.id] || 0) / divisor;
    averagesByCategory[cat.id] = rawAvg > 0 ? Math.round(rawAvg) : 0;
  }

  return {
    cycleCount: cyclesWithAnyData.size,
    averagesByCategory,
    totalAverageSpend: round2(totalAll / divisor),
  };
}
