import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  AppLanguage,
  getLocalizedCategoryGroupName,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
} from '../utils/i18n';
import {
  Account,
  AccountInvite,
  BudgetConfig,
  CategoryBudgetRule,
  CategoryGroup,
  CategoryItem,
  DataCheckReport,
  DebtReopenedNotice,
  Subcategory,
  TagBudgetRule,
  Transaction,
  TransactionType,
  Person,
  RepaymentPayload,
  TagItem,
  GroupOccasion,
  TagSummary,
  GroupOccasionSummary,
  RecurringMovement,
  RateSource,
  SharedMemberProfile,
  TransactionSubItem,
  UndoNotice,
  UndoSnapshot,
} from '../types';
import {
  BudgetSnapshot,
  clampCycleStartDay,
  computeBudgetSnapshot,
  DEFAULT_BUDGET_CONFIG,
  getBudgetCycleBounds,
} from '../utils/budgetMath';
import { INITIAL_ACCOUNTS, INITIAL_CATEGORY_GROUPS, INITIAL_TRANSACTIONS, INITIAL_PEOPLE, INITIAL_TAGS, INITIAL_GROUPS, INITIAL_RECURRING_MOVEMENTS } from '../data/initialData';
import { formatDate, getPastDueDates, createTransactionFromRecurring, computeNextDueDate } from '../utils/recurring';
import { resolveAccountColor } from '../utils/colors';
import {
  DEFAULT_MAIN_CURRENCY,
  DEFAULT_RECENT_CURRENCIES,
  formatCurrencyAmount,
  getCurrencySymbol,
} from '../utils/currencies';
import { cacheConfirmedRate } from '../services/fxService';
import { getLocalTodayDateString, round2 } from '../utils/format';
import { sanitizeEmoji } from '../utils/emoji';
import {
  canDeleteAccount,
  canManageAccountSettings,
  generateInviteCode,
  parseInviteCodeFromInput,
} from '../utils/accountSharing';
import {
  computeAccountBalances,
  computeDataCheckReport,
  computePersonDebtSummariesMath,
  computeTagSummariesMath,
  computeTotalNetWorth,
  deduplicateTransactionsById,
  getPersonalExpenseShare,
  getSubItemOwedAmount,
  getTxCategoryAllocations,
  isPersonalIncome,
  PersonDebtItem,
  txBelongsToSharedAccount as mathTxBelongsToSharedAccount,
  txHasPerSubItemOwed,
} from '../utils/ledgerMath';
import { inferSubItemType, normalizeItemType } from '../utils/itemTypes';
import { consolidateDuplicateSubItems } from '../utils/subItems';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  waitForPendingWrites,
  onIdTokenChanged,
  refreshAuthToken,
  User,
} from '../lib/firebase';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  getDoc,
  getDocs,
  getDocsFromServer,
  deleteDoc,
  onSnapshot,
  writeBatch,
  query,
  where,
  arrayUnion,
  arrayRemove,
  deleteField,
  increment,
} from 'firebase/firestore';

interface TransferPayload {
  id?: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  receivedAmount?: number;
  conversionDifference?: number;
  note?: string;
  isNoteCustom?: boolean;
  date: string;
  tags?: string[];
  occasionGroupId?: string;
}

export interface PersonDebtSummary {
  person: Person;
  totalOwed: number;
  totalSettled: number;
  openCount: number;
  openTransactions: Transaction[];
  settledTransactions: Transaction[];
  openItems: PersonDebtItem[];
  settledItems: PersonDebtItem[];
}

export type { TagSummary, GroupOccasionSummary };

interface CategoryGroupStat {
  group: CategoryGroup;
  actualAmount: number;
  actualPercent: number;
  targetPercent: number;
  variancePercent: number;
  dailyVelocity: number;
  projectedMonthEnd: number;
  categoryBreakdown: {
    category: CategoryItem;
    amount: number;
    percentOfGroup: number;
  }[];
}

export type CloudSyncStatus = 'synced' | 'syncing' | 'offline' | 'guest';

interface LedgerContextType {
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  transactions: Transaction[];
  recurringMovements: RecurringMovement[];
  people: Person[];
  // Tags (replacing legacy groups)
  tags: TagItem[];
  activeTagIds: string[];
  sessionTagIds: string[];
  tagSummaries: TagSummary[];
  // Legacy aliases for full backward compatibility
  groups: TagItem[];
  activeGroupId: string | null;
  sessionGroupId: string | null;
  groupSummaries: TagSummary[];
  personDebtSummaries: PersonDebtSummary[];
  totalPendingOwed: number;
  calculatedBalances: Record<string, number>;
  futureBalancesDelta: Record<string, number>;
  futureTxCounts: Record<string, number>;
  projectedBalances: Record<string, number>;
  totalNetWorth: number;
  dataCheckReport: DataCheckReport;
  debtReopenedNotice: DebtReopenedNotice | null;
  dismissDebtReopenedNotice: () => void;
  undoNotice: UndoNotice | null;
  recentlyRestoredTxIds: string[];
  pushUndoNotice: (notice: Omit<UndoNotice, 'id' | 'createdAt'>) => void;
  dismissUndoNotice: () => void;
  triggerUndo: () => void;
  // Contextual derived sharing metadata (populated only when referenced by shared-account movements)
  sharedCategoryMembers: Record<string, SharedMemberProfile[]>;
  sharedSubcategoryMembers: Record<string, SharedMemberProfile[]>;
  sharedTagMembers: Record<string, SharedMemberProfile[]>;
  sharedPersonMembers: Record<string, SharedMemberProfile[]>;
  derivedSharedTags: TagItem[];
  derivedSharedPeople: Person[];
  derivedSharedCategories: CategoryItem[];
  mainCurrency: string;
  mainCurrencySymbol: string;
  recentCurrencies: string[];
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  setMainCurrency: (currencyCode: string) => void;
  recordRecentCurrency: (currencyCode: string) => void;
  formatCurrency: (amount: number, currencyCode?: string) => string;
  formatEUR: (amount: number) => string;
  monthStats: {
    totalExpenses: number;
    totalIncome: number;
    totalTransfers: number;
    netSavings: number;
    dailyVelocity: number;
    projectedMonthEndExpense: number;
    daysInMonth: number;
    currentDayOfMonth: number;
  };
  categoryGroupStats: CategoryGroupStat[];
  // Budgeting Module
  budgetConfig: BudgetConfig;
  budgetSnapshot: BudgetSnapshot;
  updateBudgetConfig: (updater: BudgetConfig | ((prev: BudgetConfig) => BudgetConfig)) => void;
  resetCategoryRollover: (categoryId: string) => void;
  resetTagRollover: (tagId: string) => void;
  // Cloud & Auth State
  currentUser: User | null;
  isAuthReady: boolean;
  isCloudHydrated: boolean;
  isUntouchedLedger: boolean;
  onboardingCompleted: boolean | null;
  onboardingStepIndex: number;
  setOnboardingStepIndex: (stepIndex: number) => void;
  isOnboardingOpen: boolean;
  openOnboardingTour: (mode?: 'continue' | 'restart' | number) => void;
  completeOnboarding: (options?: { markSharedIntroSeen?: boolean }) => Promise<void>;
  sharedAccountsIntroDismissed: boolean | null;
  dismissSharedAccountsIntro: () => Promise<void>;
  cloudSyncStatus: CloudSyncStatus;
  syncProgress: number;
  syncStage: string;
  lastSyncedAt: Date | null;
  syncError: string | null;
  dismissSyncError: () => void;
  isSessionExpired: boolean;
  reauthenticate: () => Promise<void>;
  pendingConflict: { cloudCount: number; localCount: number } | null;
  resolveConflict: (resolution: 'merge' | 'cloud' | 'local') => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  syncNow: () => Promise<void>;
  clearDeviceCacheAndSignOut: () => Promise<void>;
  resetCloudDatabase: () => Promise<void>;
  resetToInitial: () => Promise<void>;
  // Actions
  addTransaction: (tx: Omit<Transaction, 'id' | 'createdAt'> & { id?: string; createdAt?: string }) => void;
  updateTransaction: (id: string, tx: Partial<Transaction>) => void;
  batchUpdateTransactions: (
    updates: Array<{ id: string; partial: Partial<Transaction> }>
  ) => { updatedIds: string[]; previousSnapshots: Transaction[] };
  deleteTransaction: (id: string) => void;
  batchDeleteTransactions: (
    ids: string[]
  ) => { deletedTxs: Transaction[]; preReopenSnapshots: Transaction[]; hadDebtReopened: boolean };
  restoreTransactionsSnapshot: (snapshot: UndoSnapshot) => void;
  uniteTransactionsIntoGroup: (payload: {
    transactionIds: string[];
    title: string;
    date: string;
    accountId: string;
    categoryId?: string;
    subcategoryId?: string;
    itemTypesByTxId?: Record<string, string | undefined>;
    tags?: string[];
    notes?: string;
    consolidateDuplicates?: boolean;
  }) => {
    success: boolean;
    groupedTransaction?: Transaction;
    sourceSnapshots?: Transaction[];
    error?: string;
  };
  splitGroupedTransaction: (transactionId: string) => {
    success: boolean;
    createdTransactions?: Transaction[];
    previousTransaction?: Transaction;
    error?: string;
  };
  extractSubItemFromGroup: (
    transactionId: string,
    subItemId: string
  ) => {
    success: boolean;
    extractedTransaction?: Transaction;
    updatedGroupTransaction?: Transaction;
    previousTransaction?: Transaction;
    unwrapped?: boolean;
    error?: string;
  };
  transferFunds: (payload: TransferPayload) => void;
  // Recurring Movements
  addRecurringMovement: (rule: Omit<RecurringMovement, 'id' | 'createdAt'> & { id?: string; createdAt?: string }) => void;
  updateRecurringMovement: (id: string, partial: Partial<RecurringMovement>) => void;
  deleteRecurringMovement: (id: string) => void;
  toggleRecurringMovementActive: (id: string) => void;
  addAccount: (account: Omit<Account, 'id'>) => void;
  updateAccount: (id: string, account: Partial<Account>) => void;
  deleteAccount: (
    id: string,
    options?: { deleteTransactions?: boolean }
  ) => { success: boolean; error?: string; blockedByTransactions?: number };
  setDefaultAccount: (accountId: string | null) => void;
  addPerson: (person: Omit<Person, 'id' | 'createdAt'>) => void;
  updatePerson: (id: string, partial: Partial<Person>) => void;
  archivePerson: (id: string, archived: boolean) => void;
  deletePerson: (id: string) => { success: boolean; error?: string };
  settleRepayment: (payload: RepaymentPayload) => void;
  // Tags (replacing Groups)
  addTag: (tag: Omit<TagItem, 'id' | 'order' | 'createdAt'>) => void;
  updateTag: (id: string, partial: Partial<TagItem>) => void;
  deleteTag: (id: string) => void;
  reorderTags: (orderedIds: string[]) => void;
  togglePinTag: (id: string) => void;
  toggleSessionTag: (tagId: string) => void;
  setSessionTagIds: (tagIds: string[]) => void;
  clearSessionTags: () => void;
  // Legacy Group actions (alias to Tag actions for backward compatibility)
  setSessionGroupId: (id: string | null) => void;
  clearSessionGroup: () => void;
  addGroup: (group: Omit<TagItem, 'id' | 'order' | 'createdAt'>) => void;
  updateGroup: (id: string, partial: Partial<TagItem>) => void;
  deleteGroup: (id: string) => void;
  reorderGroups: (orderedIds: string[]) => void;
  togglePinGroup: (id: string) => void;
  reorderAccounts: (orderedIds: string[]) => void;
  reorderPeople: (orderedIds: string[]) => void;
  reorderCategories: (groupId: string, orderedCategoryIds: string[]) => void;
  // Categories
  updateCategoryGroupTarget: (groupId: string, targetPercent: number) => void;
  addCategoryItem: (groupId: string, item: Omit<CategoryItem, 'id' | 'groupId'>) => void;
  updateCategoryItem: (categoryId: string, partial: Partial<CategoryItem>) => void;
  deleteCategoryItem: (categoryId: string) => void;
  addSubcategory: (categoryId: string, name: string, icon?: string) => Subcategory | undefined;
  updateSubcategory: (categoryId: string, subcategoryId: string, name: string, icon?: string) => void;
  deleteSubcategory: (categoryId: string, subcategoryId: string) => void;
  getBackupJson: () => {
    filename: string;
    content: string;
    exportedAt: string;
    counts: {
      accounts: number;
      transactions: number;
      categories: number;
      people: number;
      tags: number;
      recurringMovements: number;
    };
  };
  exportJSON: () => void;
  exportCSV: () => void;
  importJSON: (jsonString: string) => Promise<boolean>;
  // Account Sharing
  includeSharedInTotals: boolean;
  setIncludeSharedInTotals: (include: boolean) => void;
  hasSharedAccounts: boolean;
  createSharedAccount: (
    account: Omit<Account, 'id'>,
    defaultRole?: 'editor' | 'manager'
  ) => Promise<{ account: Account; invite: AccountInvite | null } | null>;
  shareAccount: (accountId: string, defaultRole?: 'editor' | 'manager') => Promise<{ inviteCode: string } | null>;
  getSharedInviteForAccount: (accountId: string) => Promise<AccountInvite | null>;
  updateSharedInviteRole: (accountId: string, defaultRole: 'editor' | 'manager') => Promise<void>;
  regenerateAccountInvite: (accountId: string, defaultRole?: 'editor' | 'manager') => Promise<AccountInvite | null>;
  revokeAccountInvite: (accountId: string) => Promise<void>;
  lookupAccountInvite: (rawCodeOrUrl: string) => Promise<{ invite?: AccountInvite; error?: string; alreadyMember?: boolean }>;
  joinSharedAccount: (rawCodeOrUrl: string) => Promise<{ success: boolean; accountId?: string; accountName?: string; error?: string }>;
  updateSharedMemberRole: (accountId: string, targetUid: string, role: 'editor' | 'manager') => Promise<void>;
  removeSharedMember: (accountId: string, targetUid: string) => Promise<void>;
  leaveSharedAccount: (accountId: string) => Promise<void>;
}

const LedgerContext = createContext<LedgerContextType | null>(null);

const STORAGE_KEYS = {
  ACCOUNTS: 'skei_accounts_v2',
  SHARED_ACCOUNTS: 'skei_shared_accounts_v1',
  ACCOUNT_ORDER: 'skei_account_order_v1',
  DEFAULT_ACCOUNT_ID: 'skei_default_account_id_v1',
  HIDDEN_QUICK_LOG_ACCOUNTS: 'skei_hidden_quicklog_accounts_v1',
  INCLUDE_SHARED_IN_TOTALS: 'skei_include_shared_in_totals_v1',
  GROUPS: 'skei_groups_v2',
  TRANSACTIONS: 'skei_transactions_v2',
  SHARED_TRANSACTIONS: 'skei_shared_transactions_v1',
  PEOPLE: 'skei_people_v2',
  OCCASIONS: 'skei_occasions_v2',
  TAGS: 'skei_tags_v2',
  RECURRING: 'skei_recurring_v2',
  MAIN_CURRENCY: 'skei_main_currency_v1',
  RECENT_CURRENCIES: 'skei_recent_currencies_v1',
  ONBOARDING_COMPLETED: 'skei_onboarding_completed_v1',
  ONBOARDING_STEP_INDEX: 'skei_onboarding_step_v1',
  SHARED_ACCOUNTS_INTRO_DISMISSED: 'skei_shared_accounts_intro_dismissed_v1',
  LANGUAGE: 'skei_language_v1',
  BUDGET_CONFIG: 'skei_budget_config_v1',
};

const NO_DEFAULT_ACCOUNT_SENTINEL = '__none__';

const SEED_VERSION_KEY = 'skei_seed_v2_applied';
try {
  if (typeof window !== 'undefined' && localStorage.getItem(SEED_VERSION_KEY) !== 'true') {
    localStorage.removeItem('skei_accounts_v1');
    localStorage.removeItem('skei_groups_v1');
    localStorage.removeItem('skei_transactions_v1');
    localStorage.removeItem('skei_accounts_v1_guest');
    localStorage.removeItem('skei_groups_v1_guest');
    localStorage.removeItem('skei_transactions_v1_guest');
    localStorage.setItem(SEED_VERSION_KEY, 'true');
  }
} catch (e) {
  console.warn('Local seed migration error:', e);
}

const VALID_FIRESTORE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function isValidFirestoreDocId(value: unknown): value is string {
  return typeof value === 'string' && VALID_FIRESTORE_ID_REGEX.test(value.trim());
}

function normalizeValidDocId(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (VALID_FIRESTORE_ID_REGEX.test(trimmed)) return trimmed;
    const cleaned = trimmed.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 120);
    if (VALID_FIRESTORE_ID_REGEX.test(cleaned)) return cleaned;
  }
  return fallback;
}

function normalizeBudgetConfig(raw: unknown): BudgetConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_BUDGET_CONFIG, categoryLimits: {}, tagBudgets: {} };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled === true;
  const cycleStartDay = clampCycleStartDay(obj.cycleStartDay as number | undefined);
  const rawGlobal = obj.globalMonthlyLimit;
  const globalMonthlyLimit =
    typeof rawGlobal === 'number' && Number.isFinite(rawGlobal) && rawGlobal > 0
      ? round2(rawGlobal)
      : null;

  const includedAccountIds = Array.isArray(obj.includedAccountIds)
    ? Array.from(
        new Set(
          obj.includedAccountIds
            .filter((id): id is string => typeof id === 'string' && isValidFirestoreDocId(id))
            .map(id => id.trim())
        )
      ).slice(0, 100)
    : undefined;

  const preallocateRecurring = obj.preallocateRecurring === true;

  const categoryLimits: Record<string, CategoryBudgetRule> = {};
  if (obj.categoryLimits && typeof obj.categoryLimits === 'object' && !Array.isArray(obj.categoryLimits)) {
    for (const [catId, rule] of Object.entries(obj.categoryLimits as Record<string, unknown>).slice(0, 150)) {
      if (!isValidFirestoreDocId(catId) || !rule || typeof rule !== 'object' || Array.isArray(rule)) continue;
      const r = rule as Record<string, unknown>;
      const limit = Number(r.limit);
      if (!Number.isFinite(limit) || limit <= 0) continue;
      categoryLimits[catId] = {
        limit: round2(limit),
        rolloverEnabled: r.rolloverEnabled === true,
        ...(typeof r.rolloverResetCycleStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.rolloverResetCycleStart)
          ? { rolloverResetCycleStart: r.rolloverResetCycleStart }
          : {}),
      };
    }
  }

  const tagBudgets: Record<string, TagBudgetRule> = {};
  if (obj.tagBudgets && typeof obj.tagBudgets === 'object' && !Array.isArray(obj.tagBudgets)) {
    for (const [tagId, rule] of Object.entries(obj.tagBudgets as Record<string, unknown>).slice(0, 150)) {
      if (!isValidFirestoreDocId(tagId) || !rule || typeof rule !== 'object' || Array.isArray(rule)) continue;
      const r = rule as Record<string, unknown>;
      const limit = Number(r.limit);
      if (!Number.isFinite(limit) || limit <= 0) continue;
      const mode = r.mode === 'project' ? 'project' : 'monthly';
      const excludedCategoryIds = Array.isArray(r.excludedCategoryIds)
        ? Array.from(
            new Set(
              r.excludedCategoryIds
                .filter((id): id is string => typeof id === 'string' && isValidFirestoreDocId(id))
                .map(id => id.trim())
            )
          ).slice(0, 100)
        : undefined;
      tagBudgets[tagId] = {
        mode,
        limit: round2(limit),
        ...(typeof r.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.startDate)
          ? { startDate: r.startDate }
          : {}),
        ...(typeof r.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.endDate)
          ? { endDate: r.endDate }
          : {}),
        isolateFromCategories: r.isolateFromCategories === true,
        ...(excludedCategoryIds && excludedCategoryIds.length > 0 ? { excludedCategoryIds } : {}),
        rolloverEnabled: mode === 'monthly' ? r.rolloverEnabled === true : false,
        ...(mode === 'monthly' &&
        typeof r.rolloverResetCycleStart === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(r.rolloverResetCycleStart)
          ? { rolloverResetCycleStart: r.rolloverResetCycleStart }
          : {}),
      };
    }
  }

  return {
    enabled,
    globalMonthlyLimit,
    cycleStartDay,
    ...(includedAccountIds && includedAccountIds.length > 0 ? { includedAccountIds } : {}),
    preallocateRecurring,
    categoryLimits,
    tagBudgets,
    ...(typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? { updatedAt: obj.updatedAt.trim().slice(0, 100) }
      : {}),
  };
}

// Data sanitizers to strictly enforce Firestore security rules and eliminate undefined fields
function sanitizeTx(tx: Transaction): Record<string, unknown> {
  const safeType: Transaction['type'] =
    tx.type === 'expense' || tx.type === 'income' || tx.type === 'transfer'
      ? tx.type
      : 'expense';
  const safeDate =
    typeof tx.date === 'string' && tx.date.trim()
      ? tx.date.trim().slice(0, 100)
      : getLocalTodayDateString();
  const clean: Record<string, unknown> = {
    id: normalizeValidDocId(tx.id, `tx-${Date.now()}`),
    type: safeType,
    amount: Number.isFinite(Number(tx.amount)) ? Number(tx.amount) : 0,
    accountId: normalizeValidDocId(tx.accountId, 'acc-default'),
    date: safeDate,
  };
  if (tx.createdAt && typeof tx.createdAt === 'string') clean.createdAt = tx.createdAt.slice(0, 100);
  if (tx.updatedAt && typeof tx.updatedAt === 'string') clean.updatedAt = tx.updatedAt.slice(0, 100);
  if (isValidFirestoreDocId(tx.toAccountId)) clean.toAccountId = tx.toAccountId.trim();
  if (isValidFirestoreDocId(tx.categoryId)) clean.categoryId = tx.categoryId.trim();
  if (isValidFirestoreDocId(tx.subcategoryId)) clean.subcategoryId = tx.subcategoryId.trim();
  if (isValidFirestoreDocId(tx.groupId)) clean.groupId = tx.groupId.trim();
  if (isValidFirestoreDocId(tx.occasionGroupId)) clean.occasionGroupId = tx.occasionGroupId.trim();
  if (isValidFirestoreDocId(tx.owedByPersonId)) clean.owedByPersonId = tx.owedByPersonId.trim();
  if (typeof tx.owedAmount === 'number' && isFinite(tx.owedAmount)) clean.owedAmount = tx.owedAmount;
  if (typeof tx.originalOwedAmount === 'number' && isFinite(tx.originalOwedAmount)) {
    clean.originalOwedAmount = tx.originalOwedAmount;
  }
  if (typeof tx.originalAmount === 'number' && isFinite(tx.originalAmount)) {
    clean.originalAmount = tx.originalAmount;
  }
  if (tx.originalCurrency && tx.originalCurrency.trim()) {
    clean.originalCurrency = tx.originalCurrency.trim().toUpperCase().slice(0, 10);
  }
  if (tx.mainCurrency && tx.mainCurrency.trim()) {
    clean.mainCurrency = tx.mainCurrency.trim().toUpperCase().slice(0, 10);
  }
  if (typeof tx.exchangeRate === 'number' && isFinite(tx.exchangeRate) && tx.exchangeRate > 0) {
    clean.exchangeRate = tx.exchangeRate;
  }
  if (
    tx.rateSource === 'auto' ||
    tx.rateSource === 'manual' ||
    tx.rateSource === 'fallback' ||
    tx.rateSource === 'pending'
  ) {
    clean.rateSource = tx.rateSource;
  }
  if (typeof tx.isRateUnconfirmed === 'boolean') clean.isRateUnconfirmed = tx.isRateUnconfirmed;
  if (typeof tx.receivedAmount === 'number' && isFinite(tx.receivedAmount)) {
    clean.receivedAmount = tx.receivedAmount;
  }
  if (typeof tx.conversionDifference === 'number' && isFinite(tx.conversionDifference)) {
    clean.conversionDifference = tx.conversionDifference;
  }
  if (typeof tx.isSettled === 'boolean') clean.isSettled = tx.isSettled;
  if (tx.note && typeof tx.note === 'string' && tx.note.trim()) {
    clean.note = tx.note.trim().slice(0, 255);
  }
  if (typeof tx.isNoteCustom === 'boolean') clean.isNoteCustom = tx.isNoteCustom;
  if (tx.notes && typeof tx.notes === 'string' && tx.notes.trim()) {
    clean.notes = tx.notes.trim().slice(0, 2000);
  }
  if (tx.settledAt && typeof tx.settledAt === 'string') clean.settledAt = tx.settledAt.slice(0, 100);
  if (isValidFirestoreDocId(tx.settledRepaymentId)) {
    clean.settledRepaymentId = tx.settledRepaymentId.trim();
  }
  if (tx.varianceTag && typeof tx.varianceTag === 'string') {
    clean.varianceTag = tx.varianceTag.slice(0, 50);
  }
  if (isValidFirestoreDocId(tx.recurringRuleId)) clean.recurringRuleId = tx.recurringRuleId.trim();
  if (Array.isArray(tx.tags)) {
    const cleanTags = tx.tags
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .slice(0, 25);
    if (cleanTags.length > 0) clean.tags = cleanTags;
  }

  // Shared account metadata & snapshots
  if (isValidFirestoreDocId(tx.sharedAccountId)) {
    clean.sharedAccountId = tx.sharedAccountId.trim();
  }
  if (isValidFirestoreDocId(tx.createdByUid)) {
    clean.createdByUid = tx.createdByUid.trim();
  }
  if (tx.createdByName && tx.createdByName.trim()) {
    clean.createdByName = tx.createdByName.trim().slice(0, 150);
  }
  if (isValidFirestoreDocId(tx.updatedByUid)) {
    clean.updatedByUid = tx.updatedByUid.trim();
  }
  if (tx.updatedByName && tx.updatedByName.trim()) {
    clean.updatedByName = tx.updatedByName.trim().slice(0, 150);
  }
  if (tx.categorySnapshot && typeof tx.categorySnapshot === 'object') {
    const snap = tx.categorySnapshot;
    if (typeof snap.name === 'string' && typeof snap.icon === 'string' && typeof snap.color === 'string') {
      const cleanSnap: Record<string, unknown> = {
        name: snap.name.slice(0, 100),
        icon: snap.icon.slice(0, 50),
        color: snap.color.slice(0, 50),
      };
      if (snap.id && typeof snap.id === 'string') cleanSnap.id = snap.id.slice(0, 100);
      if (snap.groupId && typeof snap.groupId === 'string') cleanSnap.groupId = snap.groupId.slice(0, 100);
      if (snap.kind === 'expense' || snap.kind === 'income') cleanSnap.kind = snap.kind;
      clean.categorySnapshot = cleanSnap;
    }
  }
  if (tx.subcategorySnapshot && typeof tx.subcategorySnapshot === 'object') {
    const subSnap = tx.subcategorySnapshot;
    if (typeof subSnap.name === 'string') {
      const cleanSub: Record<string, unknown> = {
        name: subSnap.name.slice(0, 100),
      };
      if (subSnap.id && typeof subSnap.id === 'string') cleanSub.id = subSnap.id.slice(0, 100);
      if (subSnap.icon && typeof subSnap.icon === 'string') cleanSub.icon = subSnap.icon.slice(0, 50);
      clean.subcategorySnapshot = cleanSub;
    }
  }
  if (tx.tagSnapshots && typeof tx.tagSnapshots === 'object') {
    const cleanTags: Record<string, { id?: string; name: string; emoji: string }> = {};
    let count = 0;
    for (const [key, val] of Object.entries(tx.tagSnapshots)) {
      if (count >= 25) break;
      if (val && typeof val.name === 'string') {
        cleanTags[key.slice(0, 100)] = {
          ...(val.id && typeof val.id === 'string' ? { id: val.id.slice(0, 100) } : {}),
          name: val.name.slice(0, 100),
          emoji: sanitizeEmoji(val.emoji, '🏷️'),
        };
        count += 1;
      }
    }
    if (count > 0) clean.tagSnapshots = cleanTags;
  }
  if (tx.owedByPersonSnapshot && typeof tx.owedByPersonSnapshot === 'object') {
    const pSnap = tx.owedByPersonSnapshot;
    if (typeof pSnap.name === 'string') {
      clean.owedByPersonSnapshot = {
        ...(pSnap.id && typeof pSnap.id === 'string' ? { id: pSnap.id.slice(0, 100) } : {}),
        name: pSnap.name.slice(0, 100),
        emoji: sanitizeEmoji(pSnap.emoji, '👤'),
      };
    }
  }
  if (tx.fromAccountNameSnapshot && tx.fromAccountNameSnapshot.trim()) {
    clean.fromAccountNameSnapshot = tx.fromAccountNameSnapshot.trim().slice(0, 100);
  }
  if (tx.toAccountNameSnapshot && tx.toAccountNameSnapshot.trim()) {
    clean.toAccountNameSnapshot = tx.toAccountNameSnapshot.trim().slice(0, 100);
  }

  // Preserve geographical location and venue metadata in cloud
  if (tx.location && typeof tx.location === 'object') {
    const loc = tx.location;
    if (typeof loc.name === 'string' && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
      const cleanLoc: Record<string, unknown> = {
        name: loc.name.slice(0, 255),
        lat: Number(loc.lat),
        lng: Number(loc.lng),
      };
      if (loc.address && typeof loc.address === 'string') {
        cleanLoc.address = loc.address.slice(0, 500);
      }
      if (loc.placeId && typeof loc.placeId === 'string') {
        cleanLoc.placeId = loc.placeId.slice(0, 255);
      }
      if (Array.isArray(loc.types) && loc.types.length > 0) {
        cleanLoc.types = loc.types.slice(0, 20).filter(t => typeof t === 'string');
      }
      clean.location = cleanLoc;
    }
  }

  // Grouped Expense sub-items ("Sotto-voci", bounded to 80 items)
  if (Array.isArray(tx.subItems) && tx.subItems.length > 0) {
    const cleanSubItems: Record<string, unknown>[] = [];
    for (let i = 0; i < Math.min(80, tx.subItems.length); i++) {
      const s = tx.subItems[i];
      if (!s || typeof s !== 'object') continue;
      const rawId = typeof s.id === 'string' ? s.id.replace(/[^a-zA-Z0-9_-]/g, '') : '';
      const subId = (rawId || `sub-${i + 1}`).slice(0, 120);
      const subName = typeof s.name === 'string' ? s.name.trim().slice(0, 150) : '';
      if (!subName) continue;
      const item: Record<string, unknown> = {
        id: subId,
        name: subName,
        amount: round2(Number(s.amount) || 0),
      };
      if (typeof s.originalAmount === 'number' && isFinite(s.originalAmount)) {
        item.originalAmount = round2(s.originalAmount);
      }
      if (typeof s.quantity === 'number' && isFinite(s.quantity) && s.quantity > 0) {
        item.quantity = s.quantity;
      }
      if (typeof s.itemType === 'string' && s.itemType.trim()) {
        item.itemType = s.itemType.trim().slice(0, 60);
      }
      if (typeof s.categoryId === 'string' && /^[a-zA-Z0-9_-]+$/.test(s.categoryId.trim())) {
        item.categoryId = s.categoryId.trim().slice(0, 120);
      }
      if (typeof s.subcategoryId === 'string' && /^[a-zA-Z0-9_-]+$/.test(s.subcategoryId.trim())) {
        item.subcategoryId = s.subcategoryId.trim().slice(0, 120);
      }
      if (s.categorySnapshot && typeof s.categorySnapshot === 'object' && typeof s.categorySnapshot.name === 'string') {
        item.categorySnapshot = {
          ...(s.categorySnapshot.id ? { id: String(s.categorySnapshot.id).slice(0, 100) } : {}),
          ...(s.categorySnapshot.groupId ? { groupId: String(s.categorySnapshot.groupId).slice(0, 100) } : {}),
          ...(s.categorySnapshot.kind === 'expense' || s.categorySnapshot.kind === 'income' ? { kind: s.categorySnapshot.kind } : {}),
          name: s.categorySnapshot.name.slice(0, 100),
          icon: (s.categorySnapshot.icon || 'Tag').slice(0, 50),
          color: (s.categorySnapshot.color || '#64748b').slice(0, 50),
        };
      }
      if (s.subcategorySnapshot && typeof s.subcategorySnapshot === 'object' && typeof s.subcategorySnapshot.name === 'string') {
        item.subcategorySnapshot = {
          ...(s.subcategorySnapshot.id ? { id: String(s.subcategorySnapshot.id).slice(0, 100) } : {}),
          name: s.subcategorySnapshot.name.slice(0, 100),
          ...(s.subcategorySnapshot.icon ? { icon: String(s.subcategorySnapshot.icon).slice(0, 50) } : {}),
        };
      }
      if (typeof s.owedByPersonId === 'string' && /^[a-zA-Z0-9_-]+$/.test(s.owedByPersonId.trim())) {
        item.owedByPersonId = s.owedByPersonId.trim().slice(0, 120);
      }
      if (typeof s.owedAmount === 'number' && isFinite(s.owedAmount)) {
        item.owedAmount = round2(s.owedAmount);
      }
      if (typeof s.originalOwedAmount === 'number' && isFinite(s.originalOwedAmount)) {
        item.originalOwedAmount = round2(s.originalOwedAmount);
      }
      if (typeof s.isSettled === 'boolean') item.isSettled = s.isSettled;
      if (typeof s.settledAt === 'string' && s.settledAt.trim()) {
        item.settledAt = s.settledAt.trim().slice(0, 100);
      }
      if (typeof s.settledRepaymentId === 'string' && /^[a-zA-Z0-9_-]+$/.test(s.settledRepaymentId.trim())) {
        item.settledRepaymentId = s.settledRepaymentId.trim().slice(0, 120);
      }
      if (s.owedByPersonSnapshot && typeof s.owedByPersonSnapshot === 'object' && typeof s.owedByPersonSnapshot.name === 'string') {
        item.owedByPersonSnapshot = {
          ...(s.owedByPersonSnapshot.id ? { id: String(s.owedByPersonSnapshot.id).slice(0, 100) } : {}),
          name: s.owedByPersonSnapshot.name.slice(0, 100),
          emoji: sanitizeEmoji(s.owedByPersonSnapshot.emoji, '👤'),
        };
      }
      if (typeof s.originalDate === 'string' && s.originalDate.trim()) {
        item.originalDate = s.originalDate.trim().slice(0, 100);
      }
      if (typeof s.notes === 'string' && s.notes.trim()) {
        item.notes = s.notes.trim().slice(0, 500);
      }
      if (Array.isArray(s.tags) && s.tags.length > 0) {
        item.tags = s.tags.slice(0, 25).filter(tg => typeof tg === 'string');
      }
      cleanSubItems.push(item);
    }
    if (cleanSubItems.length > 0) {
      clean.subItems = cleanSubItems;
    }
  }

  return clean;
}

function sanitizeRecurringMovement(rule: RecurringMovement): Record<string, unknown> {
  const safeType: RecurringMovement['type'] =
    rule.type === 'expense' || rule.type === 'income' || rule.type === 'transfer'
      ? rule.type
      : 'expense';
  const safeFrequency: RecurringMovement['frequency'] =
    rule.frequency === 'daily' ||
    rule.frequency === 'weekly' ||
    rule.frequency === 'monthly' ||
    rule.frequency === 'yearly' ||
    rule.frequency === 'custom'
      ? rule.frequency
      : 'monthly';
  const today = getLocalTodayDateString();
  const clean: Record<string, unknown> = {
    id: normalizeValidDocId(rule.id, `rec-${Date.now()}`),
    type: safeType,
    amount: Number.isFinite(Number(rule.amount)) ? Number(rule.amount) : 0,
    accountId: normalizeValidDocId(rule.accountId, 'acc-default'),
    frequency: safeFrequency,
    startDate:
      typeof rule.startDate === 'string' && rule.startDate.trim()
        ? rule.startDate.trim().slice(0, 100)
        : today,
    nextDueDate:
      typeof rule.nextDueDate === 'string' && rule.nextDueDate.trim()
        ? rule.nextDueDate.trim().slice(0, 100)
        : today,
    isActive: typeof rule.isActive === 'boolean' ? rule.isActive : true,
  };
  if (typeof rule.interval === 'number' && isFinite(rule.interval)) clean.interval = Number(rule.interval);
  if (typeof rule.dayOfMonth === 'number' && isFinite(rule.dayOfMonth)) clean.dayOfMonth = Number(rule.dayOfMonth);
  if (typeof rule.dayOfWeek === 'number' && isFinite(rule.dayOfWeek)) clean.dayOfWeek = Number(rule.dayOfWeek);
  if (rule.endDate && typeof rule.endDate === 'string') clean.endDate = rule.endDate.slice(0, 100);
  if (rule.lastGeneratedDate && typeof rule.lastGeneratedDate === 'string') {
    clean.lastGeneratedDate = rule.lastGeneratedDate.slice(0, 100);
  }
  if (isValidFirestoreDocId(rule.toAccountId)) clean.toAccountId = rule.toAccountId.trim();
  if (isValidFirestoreDocId(rule.categoryId)) clean.categoryId = rule.categoryId.trim();
  if (isValidFirestoreDocId(rule.subcategoryId)) clean.subcategoryId = rule.subcategoryId.trim();
  if (isValidFirestoreDocId(rule.groupId)) clean.groupId = rule.groupId.trim();
  if (isValidFirestoreDocId(rule.occasionGroupId)) clean.occasionGroupId = rule.occasionGroupId.trim();
  if (rule.note && typeof rule.note === 'string' && rule.note.trim()) clean.note = rule.note.trim().slice(0, 255);
  if (rule.notes && typeof rule.notes === 'string' && rule.notes.trim()) clean.notes = rule.notes.trim().slice(0, 2000);
  if (Array.isArray(rule.tags) && rule.tags.length > 0) {
    clean.tags = rule.tags.filter((t): t is string => typeof t === 'string').slice(0, 25);
  }
  if (rule.createdAt && typeof rule.createdAt === 'string') clean.createdAt = rule.createdAt.slice(0, 100);
  if (rule.updatedAt && typeof rule.updatedAt === 'string') clean.updatedAt = rule.updatedAt.slice(0, 100);
  return clean;
}

function sanitizeAccount(acc: Account): Record<string, unknown> {
  const safeType: Account['type'] =
    acc.type === 'checking' ||
    acc.type === 'savings' ||
    acc.type === 'credit' ||
    acc.type === 'cash' ||
    acc.type === 'investment'
      ? acc.type
      : 'checking';
  const safeName =
    typeof acc.name === 'string' && acc.name.trim() ? acc.name.trim().slice(0, 100) : 'Account';
  const clean: Record<string, unknown> = {
    id: normalizeValidDocId(acc.id, `acc-${Date.now()}`),
    name: safeName,
    type: safeType,
    initialBalance: Number.isFinite(Number(acc.initialBalance)) ? Number(acc.initialBalance) : 0,
  };
  if (acc.currency && typeof acc.currency === 'string') clean.currency = acc.currency.slice(0, 10);
  if (acc.color && typeof acc.color === 'string') clean.color = acc.color.slice(0, 50);
  if (acc.icon && typeof acc.icon === 'string') clean.icon = acc.icon.slice(0, 50);
  if (acc.institution && typeof acc.institution === 'string') clean.institution = acc.institution.slice(0, 100);
  if (typeof acc.isArchived === 'boolean') clean.isArchived = acc.isArchived;
  if (typeof acc.isDefault === 'boolean') clean.isDefault = acc.isDefault;
  if (typeof acc.isHiddenInQuickLog === 'boolean') clean.isHiddenInQuickLog = acc.isHiddenInQuickLog;
  if (typeof acc.order === 'number' && isFinite(acc.order)) clean.order = acc.order;
  if (acc.lastReconciledAt && typeof acc.lastReconciledAt === 'string') {
    clean.lastReconciledAt = acc.lastReconciledAt.slice(0, 100);
  }
  if (typeof acc.lastReconciledBalance === 'number' && isFinite(acc.lastReconciledBalance)) {
    clean.lastReconciledBalance = acc.lastReconciledBalance;
  }
  if (acc.createdAt && typeof acc.createdAt === 'string') clean.createdAt = acc.createdAt.slice(0, 100);
  if (acc.updatedAt && typeof acc.updatedAt === 'string') clean.updatedAt = acc.updatedAt.slice(0, 100);
  return clean;
}

function sanitizeSharedAccount(acc: Account): Record<string, unknown> {
  const cleanProfiles: Record<string, SharedMemberProfile> = {};
  if (acc.memberProfiles) {
    for (const [memberUid, profile] of Object.entries(acc.memberProfiles)) {
      if (!profile) continue;
      cleanProfiles[memberUid] = {
        uid: profile.uid,
        displayName: (profile.displayName || 'Skei User').slice(0, 150),
        ...(profile.photoURL ? { photoURL: profile.photoURL.slice(0, 1000) } : {}),
        role: profile.role,
        joinedAt: profile.joinedAt || new Date().toISOString(),
      };
    }
  }

  const clean: Record<string, unknown> = {
    id: acc.id,
    ownerUid: acc.ownerUid || '',
    name: acc.name.slice(0, 100),
    type: acc.type,
    initialBalance: Number(acc.initialBalance) || 0,
    memberUids: Array.isArray(acc.memberUids) ? acc.memberUids : [],
    memberProfiles: cleanProfiles,
  };
  if (acc.ownerName) clean.ownerName = acc.ownerName.slice(0, 150);
  if (acc.currency) clean.currency = acc.currency.slice(0, 10);
  if (acc.color) clean.color = acc.color.slice(0, 50);
  if (acc.icon) clean.icon = acc.icon.slice(0, 50);
  if (acc.institution) clean.institution = acc.institution.slice(0, 100);
  if (typeof acc.isArchived === 'boolean') clean.isArchived = acc.isArchived;
  if (acc.lastReconciledAt) clean.lastReconciledAt = acc.lastReconciledAt;
  if (typeof acc.lastReconciledBalance === 'number' && isFinite(acc.lastReconciledBalance)) {
    clean.lastReconciledBalance = acc.lastReconciledBalance;
  }
  if (acc.activeInviteCode) clean.activeInviteCode = acc.activeInviteCode.slice(0, 64);
  if (acc.createdAt) clean.createdAt = acc.createdAt;
  if (acc.updatedAt) clean.updatedAt = acc.updatedAt;
  return clean;
}

function sanitizeCategoryGroup(grp: CategoryGroup): Record<string, unknown> {
  const safeName =
    typeof grp.name === 'string' && grp.name.trim() ? grp.name.trim().slice(0, 100) : 'Group';
  const clean: Record<string, unknown> = {
    id: normalizeValidDocId(grp.id, `grp-${Date.now()}`),
    name: safeName,
  };
  if (typeof grp.targetAllocationPercent === 'number' && isFinite(grp.targetAllocationPercent)) {
    clean.targetAllocationPercent = grp.targetAllocationPercent;
  }
  if (grp.kind === 'expense' || grp.kind === 'income') clean.kind = grp.kind;
  if (grp.description && typeof grp.description === 'string') {
    clean.description = grp.description.slice(0, 255);
  }
  if (typeof grp.order === 'number' && isFinite(grp.order)) clean.order = grp.order;
  if (grp.createdAt && typeof grp.createdAt === 'string') clean.createdAt = grp.createdAt.slice(0, 100);
  if (grp.updatedAt && typeof grp.updatedAt === 'string') clean.updatedAt = grp.updatedAt.slice(0, 100);
  if (Array.isArray(grp.categories)) {
    clean.categories = grp.categories.map(c => {
      const catObj: Record<string, unknown> = {
        id: normalizeValidDocId(c.id, `cat-${Date.now()}`),
        groupId: normalizeValidDocId(c.groupId, clean.id as string),
        name: (typeof c.name === 'string' && c.name.trim() ? c.name.trim() : 'Category').slice(0, 100),
        icon: c.icon || 'Tag',
        color: c.color || '#64748b',
        kind: c.kind === 'income' ? 'income' : 'expense',
      };
      if (c.isDefaultSortLater) catObj.isDefaultSortLater = true;
      if (typeof c.isHiddenInQuickLog === 'boolean') catObj.isHiddenInQuickLog = c.isHiddenInQuickLog;
      if (typeof c.order === 'number' && isFinite(c.order)) catObj.order = c.order;
      if (c.updatedAt && typeof c.updatedAt === 'string') catObj.updatedAt = c.updatedAt.slice(0, 100);
      if (Array.isArray(c.subcategories)) {
        catObj.subcategories = c.subcategories.map(s => {
          const subObj: Record<string, unknown> = {
            id: normalizeValidDocId(s.id, `sub-${Date.now()}`),
            name: (typeof s.name === 'string' && s.name.trim() ? s.name.trim() : 'Subcategory').slice(0, 100),
          };
          if (s.icon) subObj.icon = String(s.icon).slice(0, 50);
          return subObj;
        });
      }
      return catObj;
    });
  }
  return clean;
}

function sanitizeTag(tag: TagItem): Record<string, unknown> {
  const safeName =
    typeof tag.name === 'string' && tag.name.trim() ? tag.name.trim().slice(0, 100) : 'Tag';
  const clean: Record<string, unknown> = {
    id: normalizeValidDocId(tag.id, `tag-${Date.now()}`),
    name: safeName,
    emoji: sanitizeEmoji(tag.emoji, '🏷️'),
  };
  if (tag.description && typeof tag.description === 'string') {
    clean.description = tag.description.slice(0, 255);
  }
  if (typeof tag.budget === 'number' && isFinite(tag.budget)) clean.budget = tag.budget;
  if (typeof tag.isPinnedAlwaysActive === 'boolean') clean.isPinnedAlwaysActive = tag.isPinnedAlwaysActive;
  if (typeof tag.isArchived === 'boolean') clean.isArchived = tag.isArchived;
  if (typeof tag.isHiddenInQuickLog === 'boolean') clean.isHiddenInQuickLog = tag.isHiddenInQuickLog;
  if (typeof tag.order === 'number' && isFinite(tag.order)) clean.order = tag.order;
  if (tag.createdAt && typeof tag.createdAt === 'string') clean.createdAt = tag.createdAt.slice(0, 100);
  if (tag.updatedAt && typeof tag.updatedAt === 'string') clean.updatedAt = tag.updatedAt.slice(0, 100);
  return clean;
}

const sanitizeGroup = sanitizeTag;

function sanitizePerson(person: Person): Record<string, unknown> {
  const safeName =
    typeof person.name === 'string' && person.name.trim() ? person.name.trim().slice(0, 100) : 'Person';
  const clean: Record<string, unknown> = {
    id: normalizeValidDocId(person.id, `person-${Date.now()}`),
    name: safeName,
    emoji: sanitizeEmoji(person.emoji, '👤'),
  };
  if (typeof person.isArchived === 'boolean') clean.isArchived = person.isArchived;
  if (typeof person.isHiddenInQuickLog === 'boolean') clean.isHiddenInQuickLog = person.isHiddenInQuickLog;
  if (typeof person.order === 'number' && isFinite(person.order)) clean.order = person.order;
  if (person.createdAt && typeof person.createdAt === 'string') clean.createdAt = person.createdAt.slice(0, 100);
  if (person.updatedAt && typeof person.updatedAt === 'string') clean.updatedAt = person.updatedAt.slice(0, 100);
  return clean;
}

const loadScopedData = <T,>(key: string, uid: string | null, fallback: T): T => {
  try {
    const storageKey = uid ? `${key}_${uid}` : `${key}_guest`;
    const saved = localStorage.getItem(storageKey);
    if (saved) return JSON.parse(saved);
    const legacy = localStorage.getItem(key);
    if (legacy) return JSON.parse(legacy);
  } catch {}
  return fallback;
};

const saveScopedData = (key: string, uid: string | null, data: unknown) => {
  try {
    const storageKey = uid ? `${key}_${uid}` : `${key}_guest`;
    localStorage.setItem(storageKey, JSON.stringify(data));
  } catch (e) {
    console.warn('Failed to save to localStorage:', e);
  }
};

// Helper to commit batches in chunks of 400 or fewer to strictly respect Firestore's 500-op limit
async function commitBatchesInChunks(
  operations: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  chunkSize = 400
) {
  for (let i = 0; i < operations.length; i += chunkSize) {
    const chunk = operations.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const op of chunk) {
      op(batch);
    }
    await batch.commit();
  }
}

function isNetworkOfflineError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const code = (err as { code?: string })?.code;
  if (code === 'unavailable') return true;
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('client is offline') ||
    msg.includes('network error') ||
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('unavailable')
  );
}

async function probeServerReachableForSync(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = window.setTimeout(() => controller?.abort(), 2500);
  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    return res.ok || res.status > 0;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

const REPAYMENT_SHORTFALL_CAT_ID = 'cat-unrecovered-debt';
const REPAYMENT_SHORTFALL_SUB_ID = 'sub-shortfall-discount';
const REPAYMENT_EXTRA_CAT_ID = 'cat-repayment-extras';
const REPAYMENT_EXTRA_SUB_ID = 'sub-repay-roundup';
const BALANCE_ADJUSTMENT_CAT_ID = 'cat-balance-adjustment';
const BALANCE_ADJUSTMENT_SUB_ID = 'sub-balance-check';

const PROTECTED_SYSTEM_CATEGORY_IDS = new Set([
  'cat-sort-later',
  REPAYMENT_SHORTFALL_CAT_ID,
  REPAYMENT_EXTRA_CAT_ID,
  BALANCE_ADJUSTMENT_CAT_ID,
]);

function ensureRepaymentVarianceCategories(groups: CategoryGroup[]): {
  groups: CategoryGroup[];
  changed: boolean;
} {
  if (!Array.isArray(groups) || groups.length === 0) {
    return { groups, changed: false };
  }

  let changed = false;
  const next = groups.map(g => ({
    ...g,
    categories: Array.isArray(g.categories) ? [...g.categories] : [],
  }));

  const hasShortfall = next.some(g =>
    g.categories.some(c => c.id === REPAYMENT_SHORTFALL_CAT_ID)
  );
  if (!hasShortfall) {
    const targetExpenseGroup =
      next.find(g => g.id === 'grp-essentials') ||
      next.find(g => g.kind !== 'income') ||
      next[0];
    if (targetExpenseGroup) {
      targetExpenseGroup.categories.push({
        id: REPAYMENT_SHORTFALL_CAT_ID,
        groupId: targetExpenseGroup.id,
        name: 'Repayment Shortfalls',
        icon: 'AlertCircle',
        color: '#ea580c',
        kind: 'expense',
        order: targetExpenseGroup.categories.length,
        subcategories: [
          {
            id: REPAYMENT_SHORTFALL_SUB_ID,
            name: 'Repaid Less / Discounted',
            icon: 'AlertCircle',
          },
        ],
      });
      changed = true;
    }
  }

  const hasBalanceAdjustment = next.some(g =>
    g.categories.some(c => c.id === BALANCE_ADJUSTMENT_CAT_ID)
  );
  if (!hasBalanceAdjustment) {
    const targetExpenseGroup =
      next.find(g => g.id === 'grp-essentials') ||
      next.find(g => g.kind !== 'income') ||
      next[0];
    if (targetExpenseGroup) {
      targetExpenseGroup.categories.push({
        id: BALANCE_ADJUSTMENT_CAT_ID,
        groupId: targetExpenseGroup.id,
        name: 'Balance Adjustments',
        icon: 'Scale',
        color: '#0284c7',
        kind: 'expense',
        order: targetExpenseGroup.categories.length,
        subcategories: [
          {
            id: BALANCE_ADJUSTMENT_SUB_ID,
            name: 'Balance Checkup',
            icon: 'Scale',
          },
        ],
      });
      changed = true;
    }
  }

  const hasExtra = next.some(g =>
    g.categories.some(c => c.id === REPAYMENT_EXTRA_CAT_ID)
  );
  if (!hasExtra) {
    const targetIncomeGroup =
      next.find(g => g.id === 'grp-income') ||
      next.find(g => g.kind === 'income') ||
      next[next.length - 1];
    if (targetIncomeGroup) {
      targetIncomeGroup.categories.push({
        id: REPAYMENT_EXTRA_CAT_ID,
        groupId: targetIncomeGroup.id,
        name: 'Repayment Round-Ups',
        icon: 'CircleDollarSign',
        color: '#0d9488',
        kind: 'income',
        order: targetIncomeGroup.categories.length,
        subcategories: [
          {
            id: REPAYMENT_EXTRA_SUB_ID,
            name: 'Extra Round-Up',
            icon: 'Plus',
          },
        ],
      });
      changed = true;
    }
  }

  return { groups: changed ? next : groups, changed };
}

function findCategoryGroupId(
  groups: CategoryGroup[],
  categoryId: string,
  fallbackGroupId: string
): string {
  const grp = groups.find(g => g.categories.some(c => c.id === categoryId));
  return grp ? grp.id : fallbackGroupId;
}

function migrateLegacyRepaymentVarianceTx(
  tx: Transaction,
  groups: CategoryGroup[]
): { tx: Transaction; changed: boolean } {
  if (
    tx.varianceTag === 'balance_adjustment' &&
    (!tx.categoryId || tx.categoryId === 'cat-sort-later')
  ) {
    return {
      tx: {
        ...tx,
        categoryId: BALANCE_ADJUSTMENT_CAT_ID,
        subcategoryId: tx.subcategoryId || BALANCE_ADJUSTMENT_SUB_ID,
        groupId: findCategoryGroupId(groups, BALANCE_ADJUSTMENT_CAT_ID, 'grp-essentials'),
      },
      changed: true,
    };
  }

  if (
    tx.varianceTag === 'repayment_extra' &&
    (!tx.categoryId || tx.categoryId === 'cat-refunds')
  ) {
    return {
      tx: {
        ...tx,
        categoryId: REPAYMENT_EXTRA_CAT_ID,
        subcategoryId: tx.subcategoryId || REPAYMENT_EXTRA_SUB_ID,
        groupId: findCategoryGroupId(groups, REPAYMENT_EXTRA_CAT_ID, 'grp-income'),
      },
      changed: true,
    };
  }

  if (
    tx.varianceTag === 'unrecovered_discount' &&
    tx.categoryId !== REPAYMENT_SHORTFALL_CAT_ID &&
    !tx.updatedAt
  ) {
    return {
      tx: {
        ...tx,
        categoryId: REPAYMENT_SHORTFALL_CAT_ID,
        subcategoryId: tx.subcategoryId || REPAYMENT_SHORTFALL_SUB_ID,
        groupId: findCategoryGroupId(groups, REPAYMENT_SHORTFALL_CAT_ID, 'grp-essentials'),
      },
      changed: true,
    };
  }

  return { tx, changed: false };
}

export const LedgerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Auth state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isCloudHydrated, setIsCloudHydrated] = useState(false);
  const [onboardingCompleted, setOnboardingCompleted] = useState<boolean | null>(null);
  const [onboardingStepIndex, setOnboardingStepIndexState] = useState<number>(0);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [sharedAccountsIntroDismissed, setSharedAccountsIntroDismissed] = useState<boolean | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('guest');
  const currentUserRef = useRef<User | null>(currentUser);
  currentUserRef.current = currentUser;
  const cloudSyncStatusRef = useRef<CloudSyncStatus>(cloudSyncStatus);
  cloudSyncStatusRef.current = cloudSyncStatus;
  const activeAuthUidRef = useRef<string | null>(null);

  // Real-time Sync Hub telemetry
  const [syncProgress, setSyncProgress] = useState<number>(0);
  const [syncStage, setSyncStage] = useState<string>('Connecting...');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSessionExpired, setIsSessionExpired] = useState<boolean>(false);

  const [debtReopenedNotice, setDebtReopenedNotice] = useState<DebtReopenedNotice | null>(null);
  const dismissDebtReopenedNotice = useCallback(() => setDebtReopenedNotice(null), []);

  const [undoNotice, setUndoNotice] = useState<UndoNotice | null>(null);
  const [recentlyRestoredTxIds, setRecentlyRestoredTxIds] = useState<string[]>([]);
  const restoredTxClearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (restoredTxClearTimerRef.current) {
        window.clearTimeout(restoredTxClearTimerRef.current);
      }
    };
  }, []);

  const pushUndoNotice = useCallback((notice: Omit<UndoNotice, 'id' | 'createdAt'>) => {
    setUndoNotice({
      ...notice,
      id: `undo-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: Date.now(),
    });
  }, []);
  const dismissUndoNotice = useCallback(() => setUndoNotice(null), []);

  const dismissSyncError = () => setSyncError(null);

  // Conflict resolution state (kept for interface compatibility)
  const [pendingConflict, setPendingConflict] = useState<{
    cloudCount: number;
    localCount: number;
  } | null>(null);

  // Private & Shared Accounts state
  const [privateAccounts, setPrivateAccounts] = useState<Account[]>(() => {
    const raw = loadScopedData<Account[]>(STORAGE_KEYS.ACCOUNTS, null, INITIAL_ACCOUNTS)
      .filter(acc => !acc.isShared)
      .map(acc => ({
        ...acc,
        color: resolveAccountColor(acc),
      }));
    const hasDefault = raw.some(a => a.isDefault);
    const savedDefaultId = loadScopedData<string | null>(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, null, null);
    if (!hasDefault && raw.length > 0 && savedDefaultId !== NO_DEFAULT_ACCOUNT_SENTINEL) {
      raw[0].isDefault = true;
    }
    return [...raw].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  });

  const [sharedAccounts, setSharedAccounts] = useState<Account[]>([]);
  const [accountOrderMap, setAccountOrderMap] = useState<Record<string, number>>(() =>
    loadScopedData<Record<string, number>>(STORAGE_KEYS.ACCOUNT_ORDER, null, {})
  );
  const [defaultAccountId, setDefaultAccountId] = useState<string | null>(() => {
    const saved = loadScopedData<string | null>(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, null, null);
    return typeof saved === 'string' && saved.trim() ? saved : null;
  });
  const [hiddenQuickLogAccountIds, setHiddenQuickLogAccountIds] = useState<string[]>(() => {
    const saved = loadScopedData<string[]>(STORAGE_KEYS.HIDDEN_QUICK_LOG_ACCOUNTS, null, []);
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string' && id.trim().length > 0) : [];
  });
  const hiddenQuickLogAccountIdsRef = useRef<string[]>(hiddenQuickLogAccountIds);
  hiddenQuickLogAccountIdsRef.current = hiddenQuickLogAccountIds;

  const [includeSharedInTotals, setIncludeSharedInTotalsState] = useState<boolean>(() => {
    const saved = loadScopedData<boolean>(STORAGE_KEYS.INCLUDE_SHARED_IN_TOTALS, null, true);
    return typeof saved === 'boolean' ? saved : true;
  });

  const accounts = useMemo<Account[]>(() => {
    // Deduplicate by account ID where an active shared account overrides any stale private entry
    const byId = new Map<string, Account>();
    for (const a of privateAccounts) {
      byId.set(a.id, { ...a, isShared: false });
    }
    for (const a of sharedAccounts) {
      const existingPriv = byId.get(a.id);
      byId.set(a.id, {
        ...a,
        isShared: true,
        color: resolveAccountColor(a),
        isDefault: a.isDefault ?? existingPriv?.isDefault,
      });
    }
    const combinedRaw = Array.from(byId.values());
    const hiddenAccSet = new Set(hiddenQuickLogAccountIds);
    const isExplicitlyUnpinned = defaultAccountId === NO_DEFAULT_ACCOUNT_SENTINEL;
    const hasExplicitDefault = Boolean(
      !isExplicitlyUnpinned && defaultAccountId && combinedRaw.some(a => a.id === defaultAccountId)
    );
    const hasPrivateDefault = !isExplicitlyUnpinned && combinedRaw.some(a => !a.isShared && a.isDefault);

    const mapped = combinedRaw.map((acc, idx) => {
      const order =
        accountOrderMap[acc.id] !== undefined
          ? accountOrderMap[acc.id]
          : acc.order !== undefined
          ? acc.order
          : acc.isShared
          ? 500 + idx
          : idx;
      const isDef = isExplicitlyUnpinned
        ? false
        : hasExplicitDefault
        ? acc.id === defaultAccountId
        : hasPrivateDefault
        ? Boolean(acc.isDefault)
        : idx === 0;
      const isHiddenInQuickLog = acc.isShared
        ? hiddenAccSet.has(acc.id)
        : Boolean(acc.isHiddenInQuickLog);
      return {
        ...acc,
        order,
        isDefault: isDef,
        isHiddenInQuickLog,
      };
    });

    return mapped.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  }, [privateAccounts, sharedAccounts, accountOrderMap, defaultAccountId, hiddenQuickLogAccountIds]);

  const hasSharedAccounts = sharedAccounts.length > 0;

  // Language preference
  const [language, setLanguageState] = useState<AppLanguage>(() => {
    const raw = loadScopedData<string>(STORAGE_KEYS.LANGUAGE, null, 'en');
    return raw === 'it' ? 'it' : 'en';
  });
  const languageRef = useRef(language);
  languageRef.current = language;

  // Budgeting Module configuration state (off by default)
  const [budgetConfig, setBudgetConfigState] = useState<BudgetConfig>(() =>
    normalizeBudgetConfig(loadScopedData<unknown>(STORAGE_KEYS.BUDGET_CONFIG, null, DEFAULT_BUDGET_CONFIG))
  );
  const budgetConfigRef = useRef<BudgetConfig>(budgetConfig);
  budgetConfigRef.current = budgetConfig;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = useCallback(
    (lang: AppLanguage) => {
      const normalized: AppLanguage = lang === 'it' ? 'it' : 'en';
      languageRef.current = normalized;
      setLanguageState(normalized);
      saveScopedData(STORAGE_KEYS.LANGUAGE, currentUser ? currentUser.uid : null, normalized);
      saveScopedData(STORAGE_KEYS.LANGUAGE, null, normalized);
      if (currentUser) {
        const uid = currentUser.uid;
        setDoc(
          doc(db, 'users', uid),
          { uid, language: normalized, updatedAt: new Date().toISOString() },
          { merge: true }
        ).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
          console.warn(`Failed to sync language to cloud (${errInfo.error})`);
        });
      }
    },
    [currentUser]
  );

  const [categoryGroupsRaw, setCategoryGroups] = useState<CategoryGroup[]>(() => {
    const raw = loadScopedData(STORAGE_KEYS.GROUPS, null, INITIAL_CATEGORY_GROUPS);
    const parsed: CategoryGroup[] = raw.map((g: CategoryGroup) => {
      const cats: CategoryItem[] = g.categories.map((c: CategoryItem): CategoryItem => {
        let updatedSubcategories = c.subcategories;
        if (!Array.isArray(c.subcategories)) {
          const initMatch = INITIAL_CATEGORY_GROUPS.flatMap(ig => ig.categories).find(ic => ic.id === c.id);
          updatedSubcategories = initMatch?.subcategories || [];
        }

        // Migrate legacy black colors or duplicate initial colors
        let color = c.color;
        const lower = (color || '').toLowerCase().trim();
        const initMatch = INITIAL_CATEGORY_GROUPS.flatMap(ig => ig.categories).find(ic => ic.id === c.id);

        if (!lower || lower === '#09090b' || lower === '#000000' || lower === '#18181b') {
          color = initMatch?.color || '#0284c7';
        } else if (c.id === 'cat-food' && (lower === '#e11d48' || lower === '#be185d' || lower === '#db2777')) {
          color = '#059669'; // Emerald
        } else if (c.id === 'cat-shopping-tech' && (lower === '#e11d48' || lower === '#be185d')) {
          color = '#d97706'; // Golden Amber
        } else if (c.id === 'cat-investments' && (lower === '#059669' || lower === '#16a34a')) {
          color = '#f59e0b'; // Amber Gold
        }

        return {
          ...c,
          color,
          subcategories: updatedSubcategories,
        };
      });
      cats.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
      return {
        ...g,
        categories: cats,
      };
    });

    const hasSortLater = parsed.some((g: CategoryGroup) =>
      g.categories.some((c: CategoryItem) => c.isDefaultSortLater || c.id === 'cat-sort-later')
    );
    if (!hasSortLater && parsed.length > 0) {
      const sortLaterItem: CategoryItem = {
        id: 'cat-sort-later',
        groupId: parsed[0].id,
        name: 'Sort Later',
        icon: 'Clock',
        color: '#f59e0b',
        kind: 'expense',
        isDefaultSortLater: true,
        order: -1,
        subcategories: [
          { id: 'sub-uncat', name: 'Uncategorized / quick capture', icon: 'Clock' },
        ],
      };
      parsed[0].categories = [sortLaterItem, ...parsed[0].categories];
    }
    return ensureRepaymentVarianceCategories(parsed).groups;
  });

  const categoryGroups = useMemo<CategoryGroup[]>(() => {
    return categoryGroupsRaw.map(g => {
      const localizedGroupName = getLocalizedCategoryGroupName(g.id, g.name, language);
      const localizedCategories = g.categories.map(c => {
        const localizedCatName = getLocalizedCategoryName(c.id, c.name, language);
        const localizedSubs = Array.isArray(c.subcategories)
          ? c.subcategories.map(s => ({
              ...s,
              name: getLocalizedSubcategoryName(s.id, s.name, language),
            }))
          : c.subcategories;
        return {
          ...c,
          name: localizedCatName,
          subcategories: localizedSubs,
        };
      });
      return {
        ...g,
        name: localizedGroupName,
        categories: localizedCategories,
      };
    });
  }, [categoryGroupsRaw, language]);

  const [people, setPeople] = useState<Person[]>(() => {
    const raw = loadScopedData<Person[]>(STORAGE_KEYS.PEOPLE, null, INITIAL_PEOPLE);
    return [...raw].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  });

  // Tags (migrating from legacy groups/occasions)
  const [tags, setTags] = useState<TagItem[]>(() => {
    const rawTags = loadScopedData<TagItem[]>(STORAGE_KEYS.TAGS, null, []);
    if (rawTags && rawTags.length > 0) {
      return [...rawTags].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    }
    // Fall back to legacy groups
    const rawGroups = loadScopedData<TagItem[]>(STORAGE_KEYS.OCCASIONS, null, INITIAL_TAGS);
    return [...rawGroups].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  });

  const [privateTransactions, setPrivateTransactions] = useState<Transaction[]>(() => {
    const raw = loadScopedData<Transaction[]>(STORAGE_KEYS.TRANSACTIONS, null, INITIAL_TRANSACTIONS);
    // Legacy group to tags lookup map
    const rawGroups = loadScopedData<TagItem[]>(STORAGE_KEYS.OCCASIONS, null, []);
    const groupNameMap = new Map<string, string>();
    rawGroups.forEach(g => {
      if (g.id && g.name) groupNameMap.set(g.id, g.name);
    });

    const activeGroups = loadScopedData<CategoryGroup[]>(STORAGE_KEYS.GROUPS, null, INITIAL_CATEGORY_GROUPS);

    return raw.map(t => {
      let updatedTx = { ...t };
      if (updatedTx.owedAmount !== undefined && updatedTx.owedAmount > updatedTx.amount) {
        updatedTx.owedAmount = Math.max(0, updatedTx.amount);
      }
      // Migrate legacy occasionGroupId to tags without loss
      if (updatedTx.occasionGroupId && (!updatedTx.tags || updatedTx.tags.length === 0)) {
        const groupName = groupNameMap.get(updatedTx.occasionGroupId) || updatedTx.occasionGroupId;
        updatedTx.tags = [groupName];
      }
      updatedTx = migrateLegacyRepaymentVarianceTx(updatedTx, activeGroups).tx;
      return updatedTx;
    });
  });

  const [sharedTransactionsMap, setSharedTransactionsMap] = useState<Record<string, Transaction[]>>({});

  const transactions = useMemo<Transaction[]>(() => {
    const sharedList = Object.entries(sharedTransactionsMap).flatMap(([accId, list]) =>
      list.map(tx => (tx.sharedAccountId ? tx : { ...tx, sharedAccountId: accId }))
    );
    const deduped = deduplicateTransactionsById([...privateTransactions, ...sharedList]);
    return deduped.sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [privateTransactions, sharedTransactionsMap]);

  const [recurringMovements, setRecurringMovements] = useState<RecurringMovement[]>(() => {
    const raw = loadScopedData<RecurringMovement[]>(STORAGE_KEYS.RECURRING, null, INITIAL_RECURRING_MOVEMENTS);
    const rawGroups = loadScopedData<TagItem[]>(STORAGE_KEYS.OCCASIONS, null, []);
    const groupNameMap = new Map<string, string>();
    rawGroups.forEach(g => {
      if (g.id && g.name) groupNameMap.set(g.id, g.name);
    });
    return raw.map(r => {
      if (r.occasionGroupId && (!r.tags || r.tags.length === 0)) {
        const groupName = groupNameMap.get(r.occasionGroupId) || r.occasionGroupId;
        return { ...r, tags: [groupName] };
      }
      return r;
    });
  });

  // Global currency preferences
  const [mainCurrency, setMainCurrencyState] = useState<string>(() => {
    const raw = loadScopedData<string>(STORAGE_KEYS.MAIN_CURRENCY, null, DEFAULT_MAIN_CURRENCY);
    return typeof raw === 'string' && raw.trim() ? raw.trim().toUpperCase() : DEFAULT_MAIN_CURRENCY;
  });

  const [recentCurrencies, setRecentCurrenciesState] = useState<string[]>(() => {
    const raw = loadScopedData<string[]>(STORAGE_KEYS.RECENT_CURRENCIES, null, DEFAULT_RECENT_CURRENCIES);
    if (Array.isArray(raw) && raw.length > 0) {
      return Array.from(new Set(raw.map(c => String(c).trim().toUpperCase()).filter(Boolean))).slice(0, 10);
    }
    return DEFAULT_RECENT_CURRENCIES;
  });

  // Active multi-tag selection (tracks explicitly selected tags AND explicitly suppressed pinned tags)
  const [sessionTagIds, setSessionTagIdsState] = useState<string[]>([]);
  const [suppressedPinnedTagIds, setSuppressedPinnedTagIds] = useState<string[]>([]);

  const activeTagIds = useMemo<string[]>(() => {
    const validIds = new Set(tags.filter(t => !t.isArchived && !t.isHiddenInQuickLog).map(t => t.id));
    const pinned = tags.filter(t => t.isPinnedAlwaysActive && !t.isArchived && !t.isHiddenInQuickLog).map(t => t.id);
    const activePinned = pinned.filter(id => !suppressedPinnedTagIds.includes(id));
    const extraSession = sessionTagIds.filter(id => validIds.has(id) && !pinned.includes(id));
    return [...activePinned, ...extraSession];
  }, [sessionTagIds, suppressedPinnedTagIds, tags]);

  // Backward-compatibility aliases for legacy code
  const groups = tags;
  const setGroups = setTags;
  const sessionGroupId = sessionTagIds.length > 0 ? sessionTagIds[0] : null;
  const activeGroupId = activeTagIds.length > 0 ? activeTagIds[0] : null;

  // State refs so snapshot listeners and background callbacks never read stale closures
  const privateAccountsRef = useRef(privateAccounts);
  privateAccountsRef.current = privateAccounts;
  const sharedAccountsRef = useRef(sharedAccounts);
  sharedAccountsRef.current = sharedAccounts;
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const categoryGroupsRef = useRef(categoryGroups);
  categoryGroupsRef.current = categoryGroups;
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const tagsRef = useRef(tags);
  tagsRef.current = tags;
  const groupsRef = tagsRef;
  const privateTransactionsRef = useRef(privateTransactions);
  privateTransactionsRef.current = privateTransactions;
  const sharedTransactionsMapRef = useRef(sharedTransactionsMap);
  sharedTransactionsMapRef.current = sharedTransactionsMap;
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;
  const recurringMovementsRef = useRef(recurringMovements);
  recurringMovementsRef.current = recurringMovements;
  const mainCurrencyRef = useRef(mainCurrency);
  mainCurrencyRef.current = mainCurrency;
  const recentCurrenciesRef = useRef(recentCurrencies);
  recentCurrenciesRef.current = recentCurrencies;
  const includeSharedInTotalsRef = useRef(includeSharedInTotals);
  includeSharedInTotalsRef.current = includeSharedInTotals;

  // Synchronize local storage across state changes
  useEffect(() => {
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, privateAccounts);
  }, [privateAccounts, currentUser]);

  useEffect(() => {
    if (currentUser) {
      saveScopedData(STORAGE_KEYS.SHARED_ACCOUNTS, currentUser.uid, sharedAccounts);
    }
  }, [sharedAccounts, currentUser]);

  useEffect(() => {
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, categoryGroups);
  }, [categoryGroups, currentUser]);

  useEffect(() => {
    saveScopedData(STORAGE_KEYS.PEOPLE, currentUser ? currentUser.uid : null, people);
  }, [people, currentUser]);

  useEffect(() => {
    saveScopedData(STORAGE_KEYS.TAGS, currentUser ? currentUser.uid : null, tags);
    saveScopedData(STORAGE_KEYS.OCCASIONS, currentUser ? currentUser.uid : null, tags);
  }, [tags, currentUser]);

  useEffect(() => {
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, privateTransactions);
  }, [privateTransactions, currentUser]);

  useEffect(() => {
    if (currentUser) {
      saveScopedData(STORAGE_KEYS.SHARED_TRANSACTIONS, currentUser.uid, sharedTransactionsMap);
    }
  }, [sharedTransactionsMap, currentUser]);

  useEffect(() => {
    saveScopedData(STORAGE_KEYS.RECURRING, currentUser ? currentUser.uid : null, recurringMovements);
  }, [recurringMovements, currentUser]);

  useEffect(() => {
    saveScopedData(STORAGE_KEYS.MAIN_CURRENCY, currentUser ? currentUser.uid : null, mainCurrency);
    saveScopedData(STORAGE_KEYS.MAIN_CURRENCY, null, mainCurrency);
  }, [mainCurrency, currentUser]);

  useEffect(() => {
    saveScopedData(STORAGE_KEYS.RECENT_CURRENCIES, currentUser ? currentUser.uid : null, recentCurrencies);
    saveScopedData(STORAGE_KEYS.RECENT_CURRENCIES, null, recentCurrencies);
  }, [recentCurrencies, currentUser]);

  // Proactive token refresh helper
  const handleTokenRefresh = async (force = false): Promise<boolean> => {
    if (!auth.currentUser) return false;
    try {
      const token = await refreshAuthToken(force);
      if (token) {
        setIsSessionExpired(false);
        return true;
      }
    } catch (err) {
      console.warn('Token refresh error:', err);
    }
    return false;
  };

  // Re-authenticate when token expires or session needs interactive renewal
  const reauthenticate = async () => {
    try {
      setCloudSyncStatus('syncing');
      setSyncStage('Re-authenticating...');
      await signInWithPopup(auth, googleProvider);
      setIsSessionExpired(false);
      setSyncError(null);
      await syncNow();
    } catch (err) {
      console.error('Re-authentication failed:', err);
      setSyncError('Re-authentication failed or was cancelled.');
    }
  };

  // Listen to Auth State via onIdTokenChanged to catch background refreshes & token events
  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, async user => {
      const prevUid = activeAuthUidRef.current;
      activeAuthUidRef.current = user?.uid ?? null;
      setCurrentUser(user);
      setIsAuthReady(true);
      if (user) {
        setIsSessionExpired(false);
        const isSameUser = prevUid === user.uid;
        if (isSameUser && cloudSyncStatusRef.current === 'synced') {
          // Routine background token refresh while already synced — do not tear down or reset status
          return;
        }
        const isBrowserOnline = typeof navigator === 'undefined' || navigator.onLine;
        if (isBrowserOnline) {
          if (!isSameUser || cloudSyncStatusRef.current === 'guest') {
            setCloudSyncStatus('syncing');
            setSyncStage('Connecting...');
          }
        } else {
          const reachable = await probeServerReachableForSync();
          if (reachable) {
            if (!isSameUser || cloudSyncStatusRef.current === 'guest') {
              setCloudSyncStatus('syncing');
              setSyncStage('Connecting...');
            }
          } else {
            setCloudSyncStatus('offline');
            setSyncProgress(0);
            setSyncStage('Offline Mode');
          }
        }
      } else {
        setIsSessionExpired(false);
        setCloudSyncStatus('guest');
        setSyncProgress(100);
        setSyncStage('Guest Mode');
      }
    });
    return () => unsubscribe();
  }, []);

  // Proactive token refresh: every 30 minutes, on window focus, and on network reconnection
  const activeUid = currentUser?.uid ?? null;
  useEffect(() => {
    if (!activeUid) return;
    const interval = setInterval(async () => {
      const ok = await handleTokenRefresh(true);
      if (!ok && currentUserRef.current) {
        console.warn('Silent token renewal returned null. Prompting re-auth if needed.');
      }
    }, 30 * 60 * 1000);

    const handleWake = async () => {
      try {
        await handleTokenRefresh(false);
      } catch (err) {
        console.warn('Token refresh on window focus / online failed:', err);
      }
    };
    window.addEventListener('focus', handleWake);
    window.addEventListener('online', handleWake);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleWake);
      window.removeEventListener('online', handleWake);
    };
  }, [activeUid]);

  // Real-time Firestore Subscriptions & Multi-Device Sync Engine
  useEffect(() => {
    const activeUser = currentUserRef.current;
    if (!activeUid || !activeUser) {
      setIsCloudHydrated(false);
      return;
    }

    let isCancelled = false;
    let isInitDocDone = false;
    setIsCloudHydrated(false);
    const uid = activeUid;
    const cachedUserLang = loadScopedData<string | null>(STORAGE_KEYS.LANGUAGE, uid, null);
    if (cachedUserLang === 'en' || cachedUserLang === 'it') {
      languageRef.current = cachedUserLang;
      setLanguageState(cachedUserLang);
      saveScopedData(STORAGE_KEYS.LANGUAGE, null, cachedUserLang);
    }
    const initiallyOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (initiallyOnline) {
      setCloudSyncStatus('syncing');
      setSyncProgress(25);
      setSyncStage('Connecting...');
    } else {
      setCloudSyncStatus('syncing');
      setSyncProgress(15);
      setSyncStage('Connecting...');
      void probeServerReachableForSync().then(reachable => {
        if (!isCancelled && !reachable && typeof navigator !== 'undefined' && !navigator.onLine) {
          setCloudSyncStatus('offline');
          setSyncProgress(0);
          setSyncStage('Offline Mode');
        }
      });
    }

    // Multi-collection status tracking so progress is granular and never gets stuck
    const collectionStatus: Record<
      'accounts' | 'categories' | 'groups' | 'people' | 'transactions' | 'recurring',
      { fromServer: boolean; hasPendingWrites: boolean; isError: boolean; isNetworkError: boolean }
    > = {
      accounts: { fromServer: false, hasPendingWrites: false, isError: false, isNetworkError: false },
      categories: { fromServer: false, hasPendingWrites: false, isError: false, isNetworkError: false },
      groups: { fromServer: false, hasPendingWrites: false, isError: false, isNetworkError: false },
      people: { fromServer: false, hasPendingWrites: false, isError: false, isNetworkError: false },
      transactions: { fromServer: false, hasPendingWrites: false, isError: false, isNetworkError: false },
      recurring: { fromServer: false, hasPendingWrites: false, isError: false, isNetworkError: false },
    };

    let browserOfflineDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let offlineGraceTimer: ReturnType<typeof setTimeout> | null = setTimeout(async () => {
      offlineGraceTimer = null;
      if (isCancelled) return;
      const entries = Object.values(collectionStatus);
      const serverCount = entries.filter(e => e.fromServer).length;
      const anyPendingWrites = entries.some(e => e.hasPendingWrites);
      if (serverCount === 0) {
        const isBrowserOffline = typeof navigator !== 'undefined' && !navigator.onLine;
        const reachable = isBrowserOffline ? await probeServerReachableForSync() : true;
        if (isCancelled) return;
        if (!reachable) {
          setCloudSyncStatus('offline');
          setSyncProgress(0);
          setSyncStage(anyPendingWrites ? 'Offline · Changes queued' : 'Offline Mode');
        }
        if (isInitDocDone) {
          setIsCloudHydrated(true);
        }
      }
    }, 12000);

    const clearOfflineGraceTimer = () => {
      if (offlineGraceTimer) {
        clearTimeout(offlineGraceTimer);
        offlineGraceTimer = null;
      }
    };

    const evaluateSyncProgress = () => {
      if (isCancelled) return;

      const entries = Object.values(collectionStatus);
      const serverCount = entries.filter(e => e.fromServer).length;
      const anyPendingWrites = entries.some(e => e.hasPendingWrites);
      const anyNetworkErrors = entries.some(e => e.isNetworkError);
      const browserOffline = typeof navigator !== 'undefined' && !navigator.onLine;

      if ((browserOffline && serverCount === 0) || (anyNetworkErrors && serverCount === 0)) {
        clearOfflineGraceTimer();
        setCloudSyncStatus('offline');
        setSyncStage(anyPendingWrites ? 'Offline · Changes queued' : 'Offline Mode');
        setSyncProgress(0);
        if (isInitDocDone) {
          setIsCloudHydrated(true);
        }
        return;
      }

      if (serverCount === 6 && !anyPendingWrites) {
        clearOfflineGraceTimer();
        setCloudSyncStatus('synced');
        setSyncProgress(100);
        setSyncStage('Up to date');
        setLastSyncedAt(new Date());
        setSyncError(null);
        if (isInitDocDone) {
          setIsCloudHydrated(true);
        }
        return;
      }

      if (anyPendingWrites && serverCount > 0) {
        setCloudSyncStatus('syncing');
        setSyncStage('Saving changes...');
        setSyncProgress(Math.max(80, 25 + serverCount * 12));
        return;
      }

      if (serverCount > 0) {
        setCloudSyncStatus('syncing');
        const progress = Math.min(95, 25 + serverCount * 12);
        setSyncProgress(progress);
        setSyncStage(`Synchronizing (${serverCount}/6)...`);
      } else {
        setCloudSyncStatus('syncing');
        setSyncProgress(25);
        setSyncStage('Connecting...');
      }
    };

    const handleBrowserOffline = () => {
      if (isCancelled) return;
      if (browserOfflineDebounceTimer) {
        clearTimeout(browserOfflineDebounceTimer);
      }
      browserOfflineDebounceTimer = setTimeout(async () => {
        browserOfflineDebounceTimer = null;
        if (isCancelled) return;
        if (typeof navigator !== 'undefined' && navigator.onLine) return;
        const reachable = await probeServerReachableForSync();
        if (isCancelled || reachable) return;
        clearOfflineGraceTimer();
        const anyPendingWrites = Object.values(collectionStatus).some(e => e.hasPendingWrites);
        setCloudSyncStatus('offline');
        setSyncProgress(0);
        setSyncStage(anyPendingWrites ? 'Offline · Changes queued' : 'Offline Mode');
      }, 1500);
    };

    const handleBrowserOnline = () => {
      if (isCancelled) return;
      if (browserOfflineDebounceTimer) {
        clearTimeout(browserOfflineDebounceTimer);
        browserOfflineDebounceTimer = null;
      }
      setCloudSyncStatus('syncing');
      setSyncProgress(30);
      setSyncStage('Reconnecting...');
      void syncNow();
    };

    const handleVisibilityRecovery = () => {
      if (isCancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (cloudSyncStatusRef.current === 'offline' && (typeof navigator === 'undefined' || navigator.onLine)) {
        void syncNow();
      }
    };

    window.addEventListener('offline', handleBrowserOffline);
    window.addEventListener('online', handleBrowserOnline);
    document.addEventListener('visibilitychange', handleVisibilityRecovery);

    const initCloudAccount = async () => {
      try {
        const userRef = doc(db, 'users', uid);
        const userSnap = await getDoc(userRef);

        if (!userSnap.exists()) {
          // Initialize user document if not present (first-time login)
          const localDone = loadScopedData<boolean | null>(STORAGE_KEYS.ONBOARDING_COMPLETED, uid, null) === true;
          const localStep = Math.max(
            0,
            Math.min(6, Number(loadScopedData<number>(STORAGE_KEYS.ONBOARDING_STEP_INDEX, uid, 0)) || 0)
          );
          const localSharedIntroDismissed =
            loadScopedData<boolean>(STORAGE_KEYS.SHARED_ACCOUNTS_INTRO_DISMISSED, uid, false) === true;
          const localIncludeShared = loadScopedData<boolean>(STORAGE_KEYS.INCLUDE_SHARED_IN_TOTALS, uid, true);
          const localDefaultAccId = loadScopedData<string | null>(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, uid, null);
          const localHiddenAccIds = loadScopedData<string[]>(STORAGE_KEYS.HIDDEN_QUICK_LOG_ACCOUNTS, uid, []);
          const localOrderMap = loadScopedData<Record<string, number>>(STORAGE_KEYS.ACCOUNT_ORDER, uid, {});
          const localLanguage = loadScopedData<string | null>(STORAGE_KEYS.LANGUAGE, uid, null);
          const localBudgetRaw = loadScopedData<unknown>(STORAGE_KEYS.BUDGET_CONFIG, uid, null);
          const localBudgetCfg = normalizeBudgetConfig(localBudgetRaw || budgetConfigRef.current);
          const resolvedInitialLang: AppLanguage =
            languageRef.current === 'it' || localLanguage === 'it' ? 'it' : 'en';
          const cleanLocalHiddenAccIds = Array.isArray(localHiddenAccIds)
            ? localHiddenAccIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).slice(0, 100)
            : [];
          if (!isCancelled) {
            languageRef.current = resolvedInitialLang;
            setLanguageState(resolvedInitialLang);
            setIncludeSharedInTotalsState(typeof localIncludeShared === 'boolean' ? localIncludeShared : true);
            setDefaultAccountId(localDefaultAccId);
            setHiddenQuickLogAccountIds(cleanLocalHiddenAccIds);
            setAccountOrderMap(localOrderMap);
            budgetConfigRef.current = localBudgetCfg;
            setBudgetConfigState(localBudgetCfg);
          }
          saveScopedData(STORAGE_KEYS.LANGUAGE, uid, resolvedInitialLang);
          saveScopedData(STORAGE_KEYS.LANGUAGE, null, resolvedInitialLang);
          saveScopedData(STORAGE_KEYS.BUDGET_CONFIG, uid, localBudgetCfg);
          await setDoc(userRef, {
            uid,
            email: activeUser.email || '',
            displayName: activeUser.displayName || '',
            photoURL: activeUser.photoURL || '',
            currency: mainCurrencyRef.current || DEFAULT_MAIN_CURRENCY,
            recentCurrencies: recentCurrenciesRef.current || DEFAULT_RECENT_CURRENCIES,
            language: resolvedInitialLang,
            includeSharedInTotals: typeof localIncludeShared === 'boolean' ? localIncludeShared : true,
            ...(localDefaultAccId ? { defaultAccountId: localDefaultAccId } : {}),
            ...(cleanLocalHiddenAccIds.length > 0 ? { hiddenQuickLogAccountIds: cleanLocalHiddenAccIds } : {}),
            budgetConfig: localBudgetCfg,
            seedV2Applied: true,
            onboardingCompleted: localDone,
            onboardingStepIndex: localStep,
            sharedAccountsIntroDismissed: localSharedIntroDismissed,
            createdAt: new Date().toISOString(),
            lastSyncedAt: new Date().toISOString(),
          });
          if (!isCancelled) {
            setOnboardingCompleted(localDone);
            setOnboardingStepIndexState(localStep);
            setSharedAccountsIntroDismissed(localSharedIntroDismissed);
            if (!localDone) {
              setIsOnboardingOpen(true);
            }
          }
        } else {
          const userData = userSnap.data() as {
            currency?: string;
            recentCurrencies?: string[];
            language?: string;
            onboardingCompleted?: boolean;
            onboardingStepIndex?: number;
            sharedAccountsIntroDismissed?: boolean;
            defaultAccountId?: string;
            hiddenQuickLogAccountIds?: string[];
            includeSharedInTotals?: boolean;
            budgetConfig?: unknown;
          };
          if (userData.language === 'en' || userData.language === 'it') {
            const cloudLang: AppLanguage = userData.language;
            if (!isCancelled) {
              languageRef.current = cloudLang;
              setLanguageState(cloudLang);
            }
            saveScopedData(STORAGE_KEYS.LANGUAGE, uid, cloudLang);
            saveScopedData(STORAGE_KEYS.LANGUAGE, null, cloudLang);
          } else {
            const cachedUidLang = loadScopedData<string | null>(STORAGE_KEYS.LANGUAGE, uid, null);
            const fallbackLang: AppLanguage =
              cachedUidLang === 'en' || cachedUidLang === 'it'
                ? cachedUidLang
                : languageRef.current === 'it'
                ? 'it'
                : 'en';
            if (!isCancelled) {
              languageRef.current = fallbackLang;
              setLanguageState(fallbackLang);
            }
            saveScopedData(STORAGE_KEYS.LANGUAGE, uid, fallbackLang);
            saveScopedData(STORAGE_KEYS.LANGUAGE, null, fallbackLang);
            setDoc(
              userRef,
              { uid, language: fallbackLang, updatedAt: new Date().toISOString() },
              { merge: true }
            ).catch(() => {});
          }
          if (typeof userData.currency === 'string' && userData.currency.trim()) {
            setMainCurrencyState(userData.currency.trim().toUpperCase());
          }
          if (Array.isArray(userData.recentCurrencies) && userData.recentCurrencies.length > 0) {
            setRecentCurrenciesState(
              Array.from(new Set(userData.recentCurrencies.map(c => String(c).trim().toUpperCase()).filter(Boolean))).slice(0, 10)
            );
          }
          if (typeof userData.includeSharedInTotals === 'boolean') {
            setIncludeSharedInTotalsState(userData.includeSharedInTotals);
            saveScopedData(STORAGE_KEYS.INCLUDE_SHARED_IN_TOTALS, uid, userData.includeSharedInTotals);
          }
          if (typeof userData.defaultAccountId === 'string' && userData.defaultAccountId.trim()) {
            setDefaultAccountId(userData.defaultAccountId.trim());
            saveScopedData(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, uid, userData.defaultAccountId.trim());
          }
          if (Array.isArray(userData.hiddenQuickLogAccountIds)) {
            const cleanHidden = userData.hiddenQuickLogAccountIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .slice(0, 100);
            if (!isCancelled) {
              setHiddenQuickLogAccountIds(cleanHidden);
            }
            saveScopedData(STORAGE_KEYS.HIDDEN_QUICK_LOG_ACCOUNTS, uid, cleanHidden);
          } else {
            const cachedHidden = loadScopedData<string[]>(STORAGE_KEYS.HIDDEN_QUICK_LOG_ACCOUNTS, uid, []);
            if (!isCancelled) {
              setHiddenQuickLogAccountIds(Array.isArray(cachedHidden) ? cachedHidden : []);
            }
          }
          const localOrderMap = loadScopedData<Record<string, number>>(STORAGE_KEYS.ACCOUNT_ORDER, uid, {});
          if (!isCancelled) {
            setAccountOrderMap(localOrderMap);
          }

          if (userData.budgetConfig !== undefined) {
            const cloudBudget = normalizeBudgetConfig(userData.budgetConfig);
            if (!isCancelled) {
              budgetConfigRef.current = cloudBudget;
              setBudgetConfigState(cloudBudget);
            }
            saveScopedData(STORAGE_KEYS.BUDGET_CONFIG, uid, cloudBudget);
          } else {
            const cachedUidBudget = loadScopedData<unknown>(STORAGE_KEYS.BUDGET_CONFIG, uid, null);
            const fallbackBudget = normalizeBudgetConfig(cachedUidBudget || DEFAULT_BUDGET_CONFIG);
            if (!isCancelled) {
              budgetConfigRef.current = fallbackBudget;
              setBudgetConfigState(fallbackBudget);
            }
            saveScopedData(STORAGE_KEYS.BUDGET_CONFIG, uid, fallbackBudget);
          }

          const localStep = Math.max(
            0,
            Math.min(4, Number(loadScopedData<number>(STORAGE_KEYS.ONBOARDING_STEP_INDEX, uid, 0)) || 0)
          );
          const resolvedStep =
            typeof userData.onboardingStepIndex === 'number' && isFinite(userData.onboardingStepIndex)
              ? Math.max(0, Math.min(4, Math.round(userData.onboardingStepIndex)))
              : localStep;
          if (!isCancelled) {
            setOnboardingStepIndexState(resolvedStep);
          }
          saveScopedData(STORAGE_KEYS.ONBOARDING_STEP_INDEX, uid, resolvedStep);

          const localSharedIntroDismissed =
            loadScopedData<boolean>(STORAGE_KEYS.SHARED_ACCOUNTS_INTRO_DISMISSED, uid, false) === true;
          const resolvedSharedIntroDismissed =
            userData.sharedAccountsIntroDismissed === true || localSharedIntroDismissed;
          if (!isCancelled) {
            setSharedAccountsIntroDismissed(resolvedSharedIntroDismissed);
          }
          if (resolvedSharedIntroDismissed) {
            saveScopedData(STORAGE_KEYS.SHARED_ACCOUNTS_INTRO_DISMISSED, uid, true);
          }

          const localDone = loadScopedData<boolean | null>(STORAGE_KEYS.ONBOARDING_COMPLETED, uid, null);
          if (userData.onboardingCompleted === false) {
            if (localDone === true) {
              if (!isCancelled) setOnboardingCompleted(true);
              setDoc(userRef, { uid, onboardingCompleted: true, updatedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
            } else if (!isCancelled) {
              setOnboardingCompleted(false);
              setIsOnboardingOpen(true);
            }
          } else {
            const resolvedDone = userData.onboardingCompleted === true || localDone !== false;
            if (!isCancelled) {
              setOnboardingCompleted(resolvedDone);
              if (!resolvedDone) {
                setIsOnboardingOpen(true);
              }
            }
            if (userData.onboardingCompleted === true) {
              saveScopedData(STORAGE_KEYS.ONBOARDING_COMPLETED, uid, true);
            }
          }
        }

        // Load cached shared accounts / transactions immediately for offline-first continuity
        const cachedSharedAccounts = loadScopedData<Account[]>(STORAGE_KEYS.SHARED_ACCOUNTS, uid, []);
        const cachedSharedTxs = loadScopedData<Record<string, Transaction[]>>(STORAGE_KEYS.SHARED_TRANSACTIONS, uid, {});
        if (!isCancelled && cachedSharedAccounts.length > 0) {
          setSharedAccounts(cachedSharedAccounts);
          setSharedTransactionsMap(cachedSharedTxs);
        }

        // Verify if remote subcollections are populated
        const [accSnap, catSnap] = await Promise.all([
          getDocs(collection(db, 'users', uid, 'accounts')),
          getDocs(collection(db, 'users', uid, 'categoryGroups')),
        ]);

        if (accSnap.empty && catSnap.empty) {
          // First time this cloud account has data: populate from local/guest records
          const localAccounts = privateAccountsRef.current.length > 0
            ? privateAccountsRef.current
            : loadScopedData<Account[]>(STORAGE_KEYS.ACCOUNTS, null, INITIAL_ACCOUNTS).filter(a => !a.isShared);
          const localCategories = categoryGroupsRef.current.length > 0
            ? categoryGroupsRef.current
            : loadScopedData<CategoryGroup[]>(STORAGE_KEYS.GROUPS, null, INITIAL_CATEGORY_GROUPS);
          const localTxs = privateTransactionsRef.current.length > 0
            ? privateTransactionsRef.current
            : loadScopedData<Transaction[]>(STORAGE_KEYS.TRANSACTIONS, null, INITIAL_TRANSACTIONS).filter(t => !t.sharedAccountId);
          const localPeople = peopleRef.current.length > 0
            ? peopleRef.current
            : loadScopedData<Person[]>(STORAGE_KEYS.PEOPLE, null, INITIAL_PEOPLE);
          const localGroups = groupsRef.current.length > 0
            ? groupsRef.current
            : loadScopedData<GroupOccasion[]>(STORAGE_KEYS.OCCASIONS, null, INITIAL_GROUPS);
          const localRecurring = recurringMovementsRef.current.length > 0
            ? recurringMovementsRef.current
            : loadScopedData<RecurringMovement[]>(STORAGE_KEYS.RECURRING, null, INITIAL_RECURRING_MOVEMENTS);

          const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

          for (const acc of localAccounts) {
            operations.push(b => b.set(doc(db, 'users', uid, 'accounts', acc.id), sanitizeAccount(acc)));
          }
          for (const catGrp of localCategories) {
            operations.push(b => b.set(doc(db, 'users', uid, 'categoryGroups', catGrp.id), sanitizeCategoryGroup(catGrp)));
          }
          for (const grp of localGroups) {
            operations.push(b => b.set(doc(db, 'users', uid, 'groups', grp.id), sanitizeGroup(grp)));
          }
          for (const person of localPeople) {
            operations.push(b => b.set(doc(db, 'users', uid, 'people', person.id), sanitizePerson(person)));
          }
          for (const tx of localTxs) {
            operations.push(b => b.set(doc(db, 'users', uid, 'transactions', tx.id), sanitizeTx(tx)));
          }
          for (const rm of localRecurring) {
            operations.push(b => b.set(doc(db, 'users', uid, 'recurringMovements', rm.id), sanitizeRecurringMovement(rm)));
          }

          if (operations.length > 0) {
            await commitBatchesInChunks(operations, 400);
          }
        }

        setDoc(userRef, { uid, lastSyncedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
      } catch (err) {
        console.warn('User doc initialization error:', err);
      } finally {
        isInitDocDone = true;
        evaluateSyncProgress();
      }
    };

    initCloudAccount();

    const handleSnapshotError = async (
      err: unknown,
      colName: 'accounts' | 'categories' | 'groups' | 'people' | 'transactions' | 'recurring'
    ) => {
      console.warn(`${colName} snapshot error:`, err);
      const errMsg = err instanceof Error ? err.message : String(err);
      if (
        errMsg.includes('permission') ||
        errMsg.includes('token') ||
        errMsg.includes('auth') ||
        errMsg.includes('unauthenticated') ||
        (err as { code?: string })?.code === 'permission-denied'
      ) {
        const refreshed = await handleTokenRefresh(true);
        if (!refreshed) {
          setIsSessionExpired(true);
          setSyncError('Google session expired. Tap Re-authenticate to resume cloud sync.');
          setCloudSyncStatus('offline');
          setSyncStage('Auth Expired');
        }
      } else if (isNetworkOfflineError(err)) {
        collectionStatus[colName].isNetworkError = true;
      }
    };

    // Private accounts subscription: guarded against empty-server wipe, merges pending local entries
    const unsubAccounts = onSnapshot(
      collection(db, 'users', uid, 'accounts'),
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        if (snapshot.empty) {
          // If remote is empty, upload local private accounts ONLY if user has no shared accounts either
          // (avoid recreating an account right after promoting the sole account to shared)
          const pendingPrivate = privateAccountsRef.current.filter(
            a => !a.isShared && !sharedAccountsRef.current.some(sa => sa.id === a.id)
          );
          if (pendingPrivate.length > 0 && sharedAccountsRef.current.length === 0) {
            const batch = writeBatch(db);
            pendingPrivate.forEach(acc => {
              batch.set(doc(db, 'users', uid, 'accounts', acc.id), sanitizeAccount(acc));
            });
            batch.commit().catch(e => console.warn('Syncing local accounts error:', e));
          } else {
            privateAccountsRef.current = [];
            setPrivateAccounts([]);
            saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, []);
          }
          collectionStatus.accounts.fromServer = !snapshot.metadata.fromCache;
          collectionStatus.accounts.hasPendingWrites = snapshot.metadata.hasPendingWrites;
          collectionStatus.accounts.isError = false;
          evaluateSyncProgress();
          return;
        }

        const remoteList: Account[] = [];
        const remoteIds = new Set<string>();
        snapshot.forEach(docSnap => {
          const acc = { ...(docSnap.data() as Account), isShared: false };
          remoteList.push(acc);
          remoteIds.add(acc.id);
        });

        // Preserve any pending local private accounts that haven't reached remote yet
        const sharedIdSet = new Set(sharedAccountsRef.current.map(sa => sa.id));
        const pendingLocal = privateAccountsRef.current.filter(
          a => !a.isShared && !remoteIds.has(a.id) && !sharedIdSet.has(a.id)
        );
        const combined = [...remoteList, ...pendingLocal];
        combined.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
        privateAccountsRef.current = combined;
        setPrivateAccounts(combined);
        saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, combined);

        collectionStatus.accounts.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.accounts.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.accounts.isError = false;
        collectionStatus.accounts.isNetworkError = false;
        evaluateSyncProgress();
      },
      error => {
        collectionStatus.accounts.isError = true;
        void handleSnapshotError(error, 'accounts');
        evaluateSyncProgress();
      }
    );

    // Category groups subscription: guarded against empty-server wipe
    const unsubCategories = onSnapshot(
      collection(db, 'users', uid, 'categoryGroups'),
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        if (snapshot.empty) {
          if (categoryGroupsRef.current.length > 0) {
            const batch = writeBatch(db);
            categoryGroupsRef.current.forEach(grp => {
              batch.set(doc(db, 'users', uid, 'categoryGroups', grp.id), sanitizeCategoryGroup(grp));
            });
            batch.commit().catch(e => console.warn('Syncing local categories error:', e));
          }
          collectionStatus.categories.fromServer = !snapshot.metadata.fromCache;
          collectionStatus.categories.hasPendingWrites = snapshot.metadata.hasPendingWrites;
          collectionStatus.categories.isError = false;
          evaluateSyncProgress();
          return;
        }

        const remoteList: CategoryGroup[] = [];
        const remoteIds = new Set<string>();
        let hasUpgradedColors = false;

        snapshot.forEach(docSnap => {
          const grp = docSnap.data() as CategoryGroup;
          if (Array.isArray(grp.categories)) {
            grp.categories = grp.categories.map(c => {
              const canonical = INITIAL_CATEGORY_GROUPS.flatMap(ig => ig.categories).find(ic => ic.id === c.id);
              if (canonical) {
                const lower = (c.color || '').toLowerCase().trim();
                const isLegacyBlack = !lower || lower === '#09090b' || lower === '#000000' || lower === '#18181b';
                const isLegacyFoodPink = c.id === 'cat-food' && (lower === '#e11d48' || lower === '#be185d' || lower === '#db2777');
                const isLegacyShoppingPink = c.id === 'cat-shopping-tech' && (lower === '#e11d48' || lower === '#be185d');
                const isLegacyInvestmentGreen = c.id === 'cat-investments' && (lower === '#059669' || lower === '#16a34a');
                const isLegacyHousingBlack = c.id === 'cat-housing' && lower === '#09090b';

                if (isLegacyBlack || isLegacyFoodPink || isLegacyShoppingPink || isLegacyInvestmentGreen || isLegacyHousingBlack) {
                  hasUpgradedColors = true;
                  return { ...c, color: canonical.color };
                }
              }
              return c;
            });
            grp.categories.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
          }
          remoteList.push(grp);
          remoteIds.add(grp.id);
        });

        const pendingLocal = categoryGroupsRef.current.filter(g => !remoteIds.has(g.id));
        const ensured = ensureRepaymentVarianceCategories([...remoteList, ...pendingLocal]);
        const combined = ensured.groups;
        setCategoryGroups(combined);
        saveScopedData(STORAGE_KEYS.GROUPS, uid, combined);

        // If any legacy colors were upgraded or variance categories seeded, sync back quietly
        if ((hasUpgradedColors || ensured.changed) && !snapshot.metadata.hasPendingWrites) {
          const batch = writeBatch(db);
          combined.forEach(grp => {
            batch.set(doc(db, 'users', uid, 'categoryGroups', grp.id), sanitizeCategoryGroup(grp));
          });
          batch.commit().catch(e => console.warn('Error persisting upgraded category data to cloud:', e));
        }

        collectionStatus.categories.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.categories.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.categories.isError = false;
        collectionStatus.categories.isNetworkError = false;
        evaluateSyncProgress();
      },
      error => {
        collectionStatus.categories.isError = true;
        void handleSnapshotError(error, 'categories');
        evaluateSyncProgress();
      }
    );

    // Groups & Occasions subscription: guarded against empty-server wipe
    const unsubGroups = onSnapshot(
      collection(db, 'users', uid, 'groups'),
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        if (snapshot.empty) {
          if (groupsRef.current.length > 0) {
            const batch = writeBatch(db);
            groupsRef.current.forEach(grp => {
              batch.set(doc(db, 'users', uid, 'groups', grp.id), sanitizeGroup(grp));
            });
            batch.commit().catch(e => console.warn('Syncing local groups error:', e));
          }
          collectionStatus.groups.fromServer = !snapshot.metadata.fromCache;
          collectionStatus.groups.hasPendingWrites = snapshot.metadata.hasPendingWrites;
          collectionStatus.groups.isError = false;
          evaluateSyncProgress();
          return;
        }

        const remoteList: GroupOccasion[] = [];
        const remoteIds = new Set<string>();
        snapshot.forEach(docSnap => {
          const grp = docSnap.data() as GroupOccasion;
          remoteList.push(grp);
          remoteIds.add(grp.id);
        });

        const pendingLocal = groupsRef.current.filter(g => !remoteIds.has(g.id));
        const combined = [...remoteList, ...pendingLocal];
        combined.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        setGroups(combined);
        saveScopedData(STORAGE_KEYS.OCCASIONS, uid, combined);

        collectionStatus.groups.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.groups.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.groups.isError = false;
        collectionStatus.groups.isNetworkError = false;
        evaluateSyncProgress();
      },
      error => {
        collectionStatus.groups.isError = true;
        void handleSnapshotError(error, 'groups');
        evaluateSyncProgress();
      }
    );

    // People & Debts subscription: guarded against empty-server wipe
    const unsubPeople = onSnapshot(
      collection(db, 'users', uid, 'people'),
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        if (snapshot.empty) {
          if (peopleRef.current.length > 0) {
            const batch = writeBatch(db);
            peopleRef.current.forEach(p => {
              batch.set(doc(db, 'users', uid, 'people', p.id), sanitizePerson(p));
            });
            batch.commit().catch(e => console.warn('Syncing local people error:', e));
          }
          collectionStatus.people.fromServer = !snapshot.metadata.fromCache;
          collectionStatus.people.hasPendingWrites = snapshot.metadata.hasPendingWrites;
          collectionStatus.people.isError = false;
          evaluateSyncProgress();
          return;
        }

        const remoteList: Person[] = [];
        const remoteIds = new Set<string>();
        snapshot.forEach(docSnap => {
          const p = docSnap.data() as Person;
          remoteList.push(p);
          remoteIds.add(p.id);
        });

        const pendingLocal = peopleRef.current.filter(p => !remoteIds.has(p.id));
        const combined = [...remoteList, ...pendingLocal];
        combined.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
        setPeople(combined);
        saveScopedData(STORAGE_KEYS.PEOPLE, uid, combined);

        collectionStatus.people.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.people.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.people.isError = false;
        collectionStatus.people.isNetworkError = false;
        evaluateSyncProgress();
      },
      error => {
        collectionStatus.people.isError = true;
        void handleSnapshotError(error, 'people');
        evaluateSyncProgress();
      }
    );

    // Private transactions subscription: guarded against empty-server wipe, merges pending local transactions
    const unsubTransactions = onSnapshot(
      collection(db, 'users', uid, 'transactions'),
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        if (snapshot.empty) {
          const sharedAccIdSet = new Set(sharedAccountsRef.current.map(sa => sa.id));
          const pendingPrivTxs = privateTransactionsRef.current.filter(
            t =>
              !t.sharedAccountId &&
              !sharedAccIdSet.has(t.accountId) &&
              !(t.type === 'transfer' && t.toAccountId && sharedAccIdSet.has(t.toAccountId))
          );
          if (pendingPrivTxs.length > 0 && sharedAccountsRef.current.length === 0) {
            const batch = writeBatch(db);
            pendingPrivTxs.forEach(tx => {
              batch.set(doc(db, 'users', uid, 'transactions', tx.id), sanitizeTx(tx));
            });
            batch.commit().catch(e => console.warn('Syncing local transactions error:', e));
          } else {
            privateTransactionsRef.current = [];
            setPrivateTransactions([]);
            saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, []);
          }
          collectionStatus.transactions.fromServer = !snapshot.metadata.fromCache;
          collectionStatus.transactions.hasPendingWrites = snapshot.metadata.hasPendingWrites;
          collectionStatus.transactions.isError = false;
          evaluateSyncProgress();
          return;
        }

        const remoteList: Transaction[] = [];
        const remoteIds = new Set<string>();
        const migratedCloudTxs: Transaction[] = [];
        snapshot.forEach(docSnap => {
          const rawTx = docSnap.data() as Transaction;
          const res = migrateLegacyRepaymentVarianceTx(rawTx, categoryGroupsRef.current);
          if (res.changed) migratedCloudTxs.push(res.tx);
          remoteList.push(res.tx);
          remoteIds.add(res.tx.id);
        });

        const sharedAccIdSet = new Set(sharedAccountsRef.current.map(sa => sa.id));
        const filteredRemote = remoteList.filter(
          t =>
            !t.sharedAccountId &&
            !sharedAccIdSet.has(t.accountId) &&
            !(t.type === 'transfer' && t.toAccountId && sharedAccIdSet.has(t.toAccountId))
        );
        const pendingLocal = privateTransactionsRef.current.filter(
          t =>
            !remoteIds.has(t.id) &&
            !t.sharedAccountId &&
            !sharedAccIdSet.has(t.accountId) &&
            !(t.type === 'transfer' && t.toAccountId && sharedAccIdSet.has(t.toAccountId))
        );
        const combined = [...filteredRemote, ...pendingLocal];
        combined.sort((a, b) => {
          if (b.date !== a.date) return b.date.localeCompare(a.date);
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
        privateTransactionsRef.current = combined;
        setPrivateTransactions(combined);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, combined);

        if (migratedCloudTxs.length > 0 && !snapshot.metadata.hasPendingWrites) {
          const ops = migratedCloudTxs.map(
            mTx => (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'users', uid, 'transactions', mTx.id), sanitizeTx(mTx))
          );
          commitBatchesInChunks(ops, 400).catch(e =>
            console.warn('Error migrating repayment variance categories to cloud:', e)
          );
        }

        collectionStatus.transactions.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.transactions.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.transactions.isError = false;
        collectionStatus.transactions.isNetworkError = false;
        evaluateSyncProgress();
      },
      error => {
        collectionStatus.transactions.isError = true;
        void handleSnapshotError(error, 'transactions');
        evaluateSyncProgress();
      }
    );

    // Recurring Movements subscription: guarded against empty-server wipe, merges pending local entries
    const unsubRecurring = onSnapshot(
      collection(db, 'users', uid, 'recurringMovements'),
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        if (snapshot.empty) {
          if (recurringMovementsRef.current.length > 0) {
            const batch = writeBatch(db);
            recurringMovementsRef.current.forEach(rm => {
              batch.set(doc(db, 'users', uid, 'recurringMovements', rm.id), sanitizeRecurringMovement(rm));
            });
            batch.commit().catch(e => console.warn('Syncing local recurring error:', e));
          }
          collectionStatus.recurring.fromServer = !snapshot.metadata.fromCache;
          collectionStatus.recurring.hasPendingWrites = snapshot.metadata.hasPendingWrites;
          collectionStatus.recurring.isError = false;
          evaluateSyncProgress();
          return;
        }

        const remoteList: RecurringMovement[] = [];
        const remoteIds = new Set<string>();
        snapshot.forEach(docSnap => {
          const rm = docSnap.data() as RecurringMovement;
          remoteList.push(rm);
          remoteIds.add(rm.id);
        });

        const pendingLocal = recurringMovementsRef.current.filter(rm => !remoteIds.has(rm.id));
        const combined = [...remoteList, ...pendingLocal];
        setRecurringMovements(combined);
        saveScopedData(STORAGE_KEYS.RECURRING, uid, combined);

        collectionStatus.recurring.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.recurring.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.recurring.isError = false;
        collectionStatus.recurring.isNetworkError = false;
        evaluateSyncProgress();
      },
      error => {
        collectionStatus.recurring.isError = true;
        void handleSnapshotError(error, 'recurring');
        evaluateSyncProgress();
      }
    );

    // User preferences subscription for live multi-device currency & sharing preferences sync
    const unsubUserDoc = onSnapshot(
      doc(db, 'users', uid),
      docSnap => {
        if (isCancelled || !docSnap.exists()) return;
        const data = docSnap.data() as {
          currency?: string;
          recentCurrencies?: string[];
          language?: string;
          defaultAccountId?: string;
          hiddenQuickLogAccountIds?: string[];
          includeSharedInTotals?: boolean;
          onboardingStepIndex?: number;
          sharedAccountsIntroDismissed?: boolean;
          budgetConfig?: unknown;
        };
        if (data.language === 'en' || data.language === 'it') {
          const cloudLang: AppLanguage = data.language;
          languageRef.current = cloudLang;
          setLanguageState(prev => (prev !== cloudLang ? cloudLang : prev));
          saveScopedData(STORAGE_KEYS.LANGUAGE, uid, cloudLang);
          saveScopedData(STORAGE_KEYS.LANGUAGE, null, cloudLang);
        }
        if (typeof data.currency === 'string' && data.currency.trim()) {
          const code = data.currency.trim().toUpperCase();
          setMainCurrencyState(prev => (prev !== code ? code : prev));
        }
        if (Array.isArray(data.recentCurrencies) && data.recentCurrencies.length > 0) {
          const normalized = Array.from(
            new Set(data.recentCurrencies.map(c => String(c).trim().toUpperCase()).filter(Boolean))
          ).slice(0, 10);
          setRecentCurrenciesState(prev =>
            prev.join(',') !== normalized.join(',') ? normalized : prev
          );
        }
        if (typeof data.includeSharedInTotals === 'boolean') {
          setIncludeSharedInTotalsState(prev => (prev !== data.includeSharedInTotals ? data.includeSharedInTotals! : prev));
        }
        if (typeof data.defaultAccountId === 'string' && data.defaultAccountId.trim()) {
          const defId = data.defaultAccountId.trim();
          setDefaultAccountId(prev => (prev !== defId ? defId : prev));
        }
        if (Array.isArray(data.hiddenQuickLogAccountIds)) {
          const cleanHidden = data.hiddenQuickLogAccountIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .slice(0, 100);
          setHiddenQuickLogAccountIds(prev =>
            prev.join(',') !== cleanHidden.join(',') ? cleanHidden : prev
          );
          saveScopedData(STORAGE_KEYS.HIDDEN_QUICK_LOG_ACCOUNTS, uid, cleanHidden);
        }
        if (typeof data.onboardingStepIndex === 'number' && isFinite(data.onboardingStepIndex)) {
          const clamped = Math.max(0, Math.min(4, Math.round(data.onboardingStepIndex)));
          setOnboardingStepIndexState(prev => (prev !== clamped ? clamped : prev));
          saveScopedData(STORAGE_KEYS.ONBOARDING_STEP_INDEX, uid, clamped);
        }
        if (typeof data.sharedAccountsIntroDismissed === 'boolean') {
          setSharedAccountsIntroDismissed(prev =>
            prev !== data.sharedAccountsIntroDismissed ? data.sharedAccountsIntroDismissed! : prev
          );
          if (data.sharedAccountsIntroDismissed) {
            saveScopedData(STORAGE_KEYS.SHARED_ACCOUNTS_INTRO_DISMISSED, uid, true);
          }
        }
        if (data.budgetConfig !== undefined) {
          const nextBudget = normalizeBudgetConfig(data.budgetConfig);
          if (JSON.stringify(nextBudget) !== JSON.stringify(budgetConfigRef.current)) {
            budgetConfigRef.current = nextBudget;
            setBudgetConfigState(nextBudget);
          }
          saveScopedData(STORAGE_KEYS.BUDGET_CONFIG, uid, nextBudget);
        }
      },
      err => {
        console.warn('User profile snapshot warning:', err);
      }
    );

    // Shared Accounts & per-shared-account transactions real-time subscriptions
    const sharedTxUnsubs = new Map<string, () => void>();
    const sharedAccountsQuery = query(
      collection(db, 'sharedAccounts'),
      where('memberUids', 'array-contains', uid)
    );

    const unsubSharedAccounts = onSnapshot(
      sharedAccountsQuery,
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        const nextSharedAccounts: Account[] = [];
        const activeSharedIds = new Set<string>();

        snapshot.forEach(docSnap => {
          const raw = docSnap.data() as Account;
          const acc: Account = {
            ...raw,
            id: docSnap.id,
            isShared: true,
            color: resolveAccountColor(raw),
          };
          nextSharedAccounts.push(acc);
          activeSharedIds.add(acc.id);
        });

        sharedAccountsRef.current = nextSharedAccounts;
        setSharedAccounts(nextSharedAccounts);

        // Unsubscribe listeners and drop transactions for any accounts user left or was removed from
        for (const [accId, unsub] of sharedTxUnsubs.entries()) {
          if (!activeSharedIds.has(accId)) {
            unsub();
            sharedTxUnsubs.delete(accId);
            setSharedTransactionsMap(prev => {
              if (!(accId in prev)) return prev;
              const copy = { ...prev };
              delete copy[accId];
              sharedTransactionsMapRef.current = copy;
              return copy;
            });
          }
        }

        // Subscribe to transactions subcollection for newly mounted shared accounts
        for (const accId of activeSharedIds) {
          if (sharedTxUnsubs.has(accId)) continue;
          const unsubTx = onSnapshot(
            collection(db, 'sharedAccounts', accId, 'transactions'),
            txSnapshot => {
              if (isCancelled) return;
              const list: Transaction[] = [];
              txSnapshot.forEach(txDoc => {
                const rawTx = txDoc.data() as Transaction;
                list.push({
                  ...rawTx,
                  id: txDoc.id,
                  sharedAccountId: rawTx.sharedAccountId || accId,
                });
              });
              list.sort((a, b) => {
                if (b.date !== a.date) return b.date.localeCompare(a.date);
                return (b.createdAt || '').localeCompare(a.createdAt || '');
              });
              setSharedTransactionsMap(prev => {
                const next = { ...prev, [accId]: list };
                sharedTransactionsMapRef.current = next;
                return next;
              });
            },
            txErr => {
              const errCode = (txErr as { code?: string })?.code;
              if (errCode !== 'permission-denied') {
                handleFirestoreError(txErr, OperationType.LIST, `sharedAccounts/${accId}/transactions`);
              }
            }
          );
          sharedTxUnsubs.set(accId, unsubTx);
        }
      },
      error => {
        console.warn('Shared accounts snapshot error:', error);
        handleFirestoreError(error, OperationType.LIST, 'sharedAccounts');
      }
    );

    return () => {
      isCancelled = true;
      clearOfflineGraceTimer();
      if (browserOfflineDebounceTimer) {
        clearTimeout(browserOfflineDebounceTimer);
        browserOfflineDebounceTimer = null;
      }
      window.removeEventListener('offline', handleBrowserOffline);
      window.removeEventListener('online', handleBrowserOnline);
      document.removeEventListener('visibilitychange', handleVisibilityRecovery);
      unsubUserDoc();
      unsubAccounts();
      unsubCategories();
      unsubGroups();
      unsubPeople();
      unsubTransactions();
      unsubRecurring();
      unsubSharedAccounts();
      for (const unsub of sharedTxUnsubs.values()) {
        unsub();
      }
      sharedTxUnsubs.clear();
    };
  }, [activeUid]);

  // Google Sign-In Flow
  const signInWithGoogle = async () => {
    try {
      setCloudSyncStatus('syncing');
      setSyncProgress(25);
      setSyncStage('Signing in with Google...');
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      console.error('Sign-in failed:', error);
      setCloudSyncStatus('guest');
      setSyncProgress(100);
      setSyncStage('Sign-in cancelled');
      throw error;
    }
  };

  // Sign-Out Flow: Clean reset back to guest state
  const signOutUser = async () => {
    try {
      await signOut(auth);
      setCurrentUser(null);
      privateAccountsRef.current = INITIAL_ACCOUNTS;
      sharedAccountsRef.current = [];
      sharedTransactionsMapRef.current = {};
      categoryGroupsRef.current = INITIAL_CATEGORY_GROUPS;
      privateTransactionsRef.current = INITIAL_TRANSACTIONS;
      peopleRef.current = INITIAL_PEOPLE;
      tagsRef.current = INITIAL_TAGS;
      recurringMovementsRef.current = INITIAL_RECURRING_MOVEMENTS;
      setPrivateAccounts(INITIAL_ACCOUNTS);
      setSharedAccounts([]);
      setSharedTransactionsMap({});
      setDefaultAccountId(null);
      setAccountOrderMap({});
      setIncludeSharedInTotalsState(true);
      setCategoryGroups(INITIAL_CATEGORY_GROUPS);
      setPrivateTransactions(INITIAL_TRANSACTIONS);
      setPeople(INITIAL_PEOPLE);
      setTags(INITIAL_TAGS);
      setRecurringMovements(INITIAL_RECURRING_MOVEMENTS);
      setSessionTagIdsState([]);
      setSuppressedPinnedTagIds([]);
      setPendingConflict(null);
      setIsOnboardingOpen(false);
      setOnboardingCompleted(null);
      setOnboardingStepIndexState(0);
      setSharedAccountsIntroDismissed(null);
      setIsCloudHydrated(false);
      setCloudSyncStatus('guest');
      setSyncProgress(100);
      setSyncStage('Signed Out');
    } catch (error) {
      console.error('Sign-out failed:', error);
    }
  };

  // Multi-Device Conflict Resolution with granular document-level merging (personal store only)
  const resolveConflict = async (resolution: 'merge' | 'cloud' | 'local') => {
    if (!currentUser) return;
    const uid = currentUser.uid;
    setPendingConflict(null);

    if (resolution === 'cloud') {
      // Pull fresh from cloud
      await syncNow();
      return;
    }

    if (resolution === 'local') {
      // Overwrite cloud with local personal records
      setCloudSyncStatus('syncing');
      setSyncStage('Overwriting cloud with local data...');
      setSyncProgress(50);

      const [remoteTxSnap, remoteRecSnap] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'transactions')),
        getDocs(collection(db, 'users', uid, 'recurringMovements')),
      ]);
      const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      remoteTxSnap.forEach(d => operations.push(b => b.delete(d.ref)));
      remoteRecSnap.forEach(d => operations.push(b => b.delete(d.ref)));

      for (const tx of privateTransactions) {
        operations.push(b => b.set(doc(db, 'users', uid, 'transactions', tx.id), sanitizeTx(tx)));
      }
      for (const acc of privateAccounts) {
        operations.push(b => b.set(doc(db, 'users', uid, 'accounts', acc.id), sanitizeAccount(acc)));
      }
      for (const grp of categoryGroups) {
        operations.push(b => b.set(doc(db, 'users', uid, 'categoryGroups', grp.id), sanitizeCategoryGroup(grp)));
      }
      for (const occasion of groups) {
        operations.push(b => b.set(doc(db, 'users', uid, 'groups', occasion.id), sanitizeGroup(occasion)));
      }
      for (const person of people) {
        operations.push(b => b.set(doc(db, 'users', uid, 'people', person.id), sanitizePerson(person)));
      }
      for (const rule of recurringMovementsRef.current) {
        operations.push(b => b.set(doc(db, 'users', uid, 'recurringMovements', rule.id), sanitizeRecurringMovement(rule)));
      }
      await commitBatchesInChunks(operations, 400);

      setCloudSyncStatus('synced');
      setSyncProgress(100);
      setSyncStage('100% In Sync');
      setLastSyncedAt(new Date());
      return;
    }

    // Granular Smart Merge ('merge') - combines items from both devices by ID
    setCloudSyncStatus('syncing');
    setSyncStage('Performing granular multi-device merge...');
    setSyncProgress(30);

    try {
      const [remoteTxSnap, remoteAccSnap, remoteCatSnap, remoteGrpSnap, remotePplSnap, remoteRecSnap] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'transactions')),
        getDocs(collection(db, 'users', uid, 'accounts')),
        getDocs(collection(db, 'users', uid, 'categoryGroups')),
        getDocs(collection(db, 'users', uid, 'groups')),
        getDocs(collection(db, 'users', uid, 'people')),
        getDocs(collection(db, 'users', uid, 'recurringMovements')),
      ]);

      const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      // 1. Private Transactions merge
      const remoteTxMap = new Map<string, Transaction>();
      remoteTxSnap.forEach(d => remoteTxMap.set(d.id, d.data() as Transaction));

      const mergedTxMap = new Map<string, Transaction>(remoteTxMap);
      for (const localTx of privateTransactions) {
        const remote = remoteTxMap.get(localTx.id);
        if (!remote) {
          mergedTxMap.set(localTx.id, localTx);
          operations.push(b => b.set(doc(db, 'users', uid, 'transactions', localTx.id), sanitizeTx(localTx)));
        } else {
          const localTs = localTx.updatedAt || localTx.createdAt || '';
          const remoteTs = remote.updatedAt || remote.createdAt || '';
          if (localTs > remoteTs) {
            mergedTxMap.set(localTx.id, localTx);
            operations.push(b => b.set(doc(db, 'users', uid, 'transactions', localTx.id), sanitizeTx(localTx)));
          }
        }
      }
      const finalTxList = Array.from(mergedTxMap.values()).sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });

      // 2. Private Accounts merge
      const remoteAccMap = new Map<string, Account>();
      remoteAccSnap.forEach(d => remoteAccMap.set(d.id, d.data() as Account));

      const mergedAccMap = new Map<string, Account>(remoteAccMap);
      for (const localAcc of privateAccounts) {
        const remote = remoteAccMap.get(localAcc.id);
        if (!remote) {
          mergedAccMap.set(localAcc.id, localAcc);
          operations.push(b => b.set(doc(db, 'users', uid, 'accounts', localAcc.id), sanitizeAccount(localAcc)));
        } else {
          const localTs = localAcc.updatedAt || '';
          const remoteTs = remote.updatedAt || '';
          if (localTs > remoteTs) {
            mergedAccMap.set(localAcc.id, localAcc);
            operations.push(b => b.set(doc(db, 'users', uid, 'accounts', localAcc.id), sanitizeAccount(localAcc)));
          }
        }
      }
      const finalAccList = Array.from(mergedAccMap.values());

      // 3. Category Groups merge
      const remoteCatMap = new Map<string, CategoryGroup>();
      remoteCatSnap.forEach(d => remoteCatMap.set(d.id, d.data() as CategoryGroup));

      const mergedCatMap = new Map<string, CategoryGroup>(remoteCatMap);
      for (const localCat of categoryGroups) {
        const remote = remoteCatMap.get(localCat.id);
        if (!remote) {
          mergedCatMap.set(localCat.id, localCat);
          operations.push(b => b.set(doc(db, 'users', uid, 'categoryGroups', localCat.id), sanitizeCategoryGroup(localCat)));
        } else {
          const localTs = localCat.updatedAt || '';
          const remoteTs = remote.updatedAt || '';
          if (localTs > remoteTs) {
            mergedCatMap.set(localCat.id, localCat);
            operations.push(b => b.set(doc(db, 'users', uid, 'categoryGroups', localCat.id), sanitizeCategoryGroup(localCat)));
          }
        }
      }
      const finalCatList = Array.from(mergedCatMap.values());

      // 4. Groups & Occasions merge
      const remoteGrpMap = new Map<string, GroupOccasion>();
      remoteGrpSnap.forEach(d => remoteGrpMap.set(d.id, d.data() as GroupOccasion));

      const mergedGrpMap = new Map<string, GroupOccasion>(remoteGrpMap);
      for (const localGrp of groups) {
        const remote = remoteGrpMap.get(localGrp.id);
        if (!remote) {
          mergedGrpMap.set(localGrp.id, localGrp);
          operations.push(b => b.set(doc(db, 'users', uid, 'groups', localGrp.id), sanitizeGroup(localGrp)));
        } else {
          const localTs = localGrp.updatedAt || localGrp.createdAt || '';
          const remoteTs = remote.updatedAt || remote.createdAt || '';
          if (localTs > remoteTs) {
            mergedGrpMap.set(localGrp.id, localGrp);
            operations.push(b => b.set(doc(db, 'users', uid, 'groups', localGrp.id), sanitizeGroup(localGrp)));
          }
        }
      }
      const finalGrpList = Array.from(mergedGrpMap.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      // 5. People merge
      const remotePplMap = new Map<string, Person>();
      remotePplSnap.forEach(d => remotePplMap.set(d.id, d.data() as Person));

      const mergedPplMap = new Map<string, Person>(remotePplMap);
      for (const localPerson of people) {
        const remote = remotePplMap.get(localPerson.id);
        if (!remote) {
          mergedPplMap.set(localPerson.id, localPerson);
          operations.push(b => b.set(doc(db, 'users', uid, 'people', localPerson.id), sanitizePerson(localPerson)));
        } else {
          const localTs = localPerson.updatedAt || localPerson.createdAt || '';
          const remoteTs = remote.updatedAt || remote.createdAt || '';
          if (localTs > remoteTs) {
            mergedPplMap.set(localPerson.id, localPerson);
            operations.push(b => b.set(doc(db, 'users', uid, 'people', localPerson.id), sanitizePerson(localPerson)));
          }
        }
      }
      const finalPplList = Array.from(mergedPplMap.values());

      // 6. Recurring Movements merge
      const remoteRecMap = new Map<string, RecurringMovement>();
      remoteRecSnap.forEach(d => remoteRecMap.set(d.id, d.data() as RecurringMovement));

      const mergedRecMap = new Map<string, RecurringMovement>(remoteRecMap);
      for (const localRule of recurringMovementsRef.current) {
        const remote = remoteRecMap.get(localRule.id);
        if (!remote) {
          mergedRecMap.set(localRule.id, localRule);
          operations.push(b => b.set(doc(db, 'users', uid, 'recurringMovements', localRule.id), sanitizeRecurringMovement(localRule)));
        } else {
          const localTs = localRule.updatedAt || localRule.createdAt || '';
          const remoteTs = remote.updatedAt || remote.createdAt || '';
          if (localTs > remoteTs) {
            mergedRecMap.set(localRule.id, localRule);
            operations.push(b => b.set(doc(db, 'users', uid, 'recurringMovements', localRule.id), sanitizeRecurringMovement(localRule)));
          }
        }
      }
      const finalRecurringList = Array.from(mergedRecMap.values());

      setSyncProgress(70);
      setSyncStage('Writing merged records to cloud...');
      if (operations.length > 0) {
        await commitBatchesInChunks(operations, 400);
      }

      // Update local state with the merged union
      privateTransactionsRef.current = finalTxList;
      setPrivateTransactions(finalTxList);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, finalTxList);

      privateAccountsRef.current = finalAccList;
      setPrivateAccounts(finalAccList);
      saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, finalAccList);

      categoryGroupsRef.current = finalCatList;
      setCategoryGroups(finalCatList);
      saveScopedData(STORAGE_KEYS.GROUPS, uid, finalCatList);

      tagsRef.current = finalGrpList;
      setGroups(finalGrpList);
      saveScopedData(STORAGE_KEYS.OCCASIONS, uid, finalGrpList);

      peopleRef.current = finalPplList;
      setPeople(finalPplList);
      saveScopedData(STORAGE_KEYS.PEOPLE, uid, finalPplList);

      recurringMovementsRef.current = finalRecurringList;
      setRecurringMovements(finalRecurringList);
      saveScopedData(STORAGE_KEYS.RECURRING, uid, finalRecurringList);

      setCloudSyncStatus('synced');
      setSyncProgress(100);
      setSyncStage('100% In Sync');
      setLastSyncedAt(new Date());
    } catch (err) {
      console.error('Granular merge conflict resolution failed:', err);
      const errInfo = handleFirestoreError(err, OperationType.WRITE, 'resolveConflict.merge');
      setSyncError(`Merge failed: ${errInfo.error}`);
      setCloudSyncStatus('offline');
    }
  };

  // Authoritative manual trigger to re-sync directly from Firestore server
  const syncNow = async () => {
    const activeUser = currentUserRef.current;
    if (!activeUser) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const reachable = await probeServerReachableForSync();
      if (!reachable) {
        setCloudSyncStatus('offline');
        setSyncProgress(0);
        setSyncStage('Offline Mode');
        return;
      }
    }

    setCloudSyncStatus('syncing');
    setSyncProgress(15);
    setSyncStage('Checking connection...');
    const uid = activeUser.uid;

    const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
      Promise.race([
        promise,
        new Promise<T>((_, reject) =>
          setTimeout(() => reject(new Error(`${label} timed out`)), ms)
        ),
      ]);

    try {
      // Wait briefly for pending writes so queued offline items flush on reconnect
      await Promise.race([
        waitForPendingWrites(db),
        new Promise(resolve => setTimeout(resolve, 2000)),
      ]);

      setSyncProgress(45);
      setSyncStage('Synchronizing...');
      const [accSnap, sharedAccSnap, catSnap, grpSnap, pplSnap, txSnap, recSnap] = await withTimeout(
        Promise.all([
          getDocsFromServer(collection(db, 'users', uid, 'accounts')),
          getDocsFromServer(query(collection(db, 'sharedAccounts'), where('memberUids', 'array-contains', uid))),
          getDocsFromServer(collection(db, 'users', uid, 'categoryGroups')),
          getDocsFromServer(collection(db, 'users', uid, 'groups')),
          getDocsFromServer(collection(db, 'users', uid, 'people')),
          getDocsFromServer(collection(db, 'users', uid, 'transactions')),
          getDocsFromServer(collection(db, 'users', uid, 'recurringMovements')),
        ]),
        12000,
        'Server sync'
      );

      const accList: Account[] = [];
      accSnap.forEach(d => accList.push({ ...(d.data() as Account), isShared: false }));
      accList.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
      privateAccountsRef.current = accList;
      setPrivateAccounts(accList);
      saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, accList);

      const sharedList: Account[] = [];
      sharedAccSnap.forEach(d => {
        const raw = d.data() as Account;
        sharedList.push({ ...raw, id: d.id, isShared: true, color: resolveAccountColor(raw) });
      });
      sharedAccountsRef.current = sharedList;
      setSharedAccounts(sharedList);

      if (!catSnap.empty) {
        const catList: CategoryGroup[] = [];
        catSnap.forEach(d => catList.push(d.data() as CategoryGroup));
        categoryGroupsRef.current = catList;
        setCategoryGroups(catList);
        saveScopedData(STORAGE_KEYS.GROUPS, uid, catList);
      }

      const grpList: GroupOccasion[] = [];
      grpSnap.forEach(d => grpList.push(d.data() as GroupOccasion));
      grpList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      tagsRef.current = grpList;
      setGroups(grpList);
      saveScopedData(STORAGE_KEYS.OCCASIONS, uid, grpList);

      const pplList: Person[] = [];
      pplSnap.forEach(d => pplList.push(d.data() as Person));
      peopleRef.current = pplList;
      setPeople(pplList);
      saveScopedData(STORAGE_KEYS.PEOPLE, uid, pplList);

      const txList: Transaction[] = [];
      txSnap.forEach(d => txList.push(d.data() as Transaction));
      txList.sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      privateTransactionsRef.current = txList;
      setPrivateTransactions(txList);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, txList);

      const recList: RecurringMovement[] = [];
      recSnap.forEach(d => recList.push(d.data() as RecurringMovement));
      recurringMovementsRef.current = recList;
      setRecurringMovements(recList);
      saveScopedData(STORAGE_KEYS.RECURRING, uid, recList);

      if (sharedList.length > 0) {
        setSyncProgress(80);
        const sharedTxSnaps = await withTimeout(
          Promise.all(
            sharedList.map(sa => getDocsFromServer(collection(db, 'sharedAccounts', sa.id, 'transactions')))
          ),
          10000,
          'Shared movements sync'
        );
        const nextSharedMap: Record<string, Transaction[]> = {};
        sharedList.forEach((sa, idx) => {
          const snap = sharedTxSnaps[idx];
          const list: Transaction[] = [];
          if (snap) {
            snap.forEach(d => {
              const raw = d.data() as Transaction;
              list.push({ ...raw, id: d.id, sharedAccountId: raw.sharedAccountId || sa.id });
            });
          }
          list.sort((a, b) => {
            if (b.date !== a.date) return b.date.localeCompare(a.date);
            return (b.createdAt || '').localeCompare(a.createdAt || '');
          });
          nextSharedMap[sa.id] = list;
        });
        sharedTransactionsMapRef.current = nextSharedMap;
        setSharedTransactionsMap(nextSharedMap);
      } else {
        sharedTransactionsMapRef.current = {};
        setSharedTransactionsMap({});
      }

      setSyncError(null);
      setSyncProgress(100);
      setSyncStage('Up to date');
      setLastSyncedAt(new Date());
      setCloudSyncStatus('synced');
    } catch (e) {
      console.warn('Direct sync failed:', e);
      const errMsg = e instanceof Error ? e.message.toLowerCase() : String(e).toLowerCase();
      const errCode = (e as { code?: string })?.code;
      const isNetworkOffline =
        isNetworkOfflineError(e) ||
        errCode === 'unavailable' ||
        (errMsg.includes('timed out') && !(await probeServerReachableForSync()));

      if (isNetworkOffline) {
        setCloudSyncStatus('offline');
        setSyncProgress(0);
        setSyncStage('Offline Mode');
      } else {
        const errInfo = handleFirestoreError(e, OperationType.GET, 'syncNow');
        setSyncError(`Sync failed: ${errInfo.error}`);
        setCloudSyncStatus('synced');
      }
    }
  };

  // ACTION 1: Clear Local Device Cache & Log Out (Does not touch Cloud database!)
  const clearDeviceCacheAndSignOut = async () => {
    try {
      // Purge all localStorage entries
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch (e) {
        console.warn('Error clearing browser storage:', e);
      }

      // Sign out from Firebase Auth
      await signOut(auth);

      // Reset in-memory state and refs
      setCurrentUser(null);
      privateAccountsRef.current = INITIAL_ACCOUNTS;
      sharedAccountsRef.current = [];
      sharedTransactionsMapRef.current = {};
      categoryGroupsRef.current = INITIAL_CATEGORY_GROUPS;
      privateTransactionsRef.current = INITIAL_TRANSACTIONS;
      peopleRef.current = INITIAL_PEOPLE;
      tagsRef.current = INITIAL_TAGS;
      recurringMovementsRef.current = INITIAL_RECURRING_MOVEMENTS;
      setPrivateAccounts(INITIAL_ACCOUNTS);
      setSharedAccounts([]);
      setSharedTransactionsMap({});
      setDefaultAccountId(null);
      setAccountOrderMap({});
      setIncludeSharedInTotalsState(true);
      setCategoryGroups(INITIAL_CATEGORY_GROUPS);
      setPrivateTransactions(INITIAL_TRANSACTIONS);
      setPeople(INITIAL_PEOPLE);
      setTags(INITIAL_TAGS);
      setRecurringMovements(INITIAL_RECURRING_MOVEMENTS);
      setSessionTagIdsState([]);
      setSuppressedPinnedTagIds([]);
      setPendingConflict(null);
      setIsOnboardingOpen(false);
      setOnboardingCompleted(null);
      setOnboardingStepIndexState(0);
      setSharedAccountsIntroDismissed(null);
      const freshBudget = normalizeBudgetConfig(DEFAULT_BUDGET_CONFIG);
      budgetConfigRef.current = freshBudget;
      setBudgetConfigState(freshBudget);
      setCloudSyncStatus('guest');
      setSyncProgress(100);
      setSyncStage('Cache Cleared');
    } catch (err) {
      console.error('Failed to clear device cache:', err);
    }
  };

  const setOnboardingStepIndex = useCallback(
    (stepIndex: number) => {
      const clamped = Math.max(0, Math.min(4, Math.round(stepIndex)));
      setOnboardingStepIndexState(clamped);
      if (!currentUser) return;
      const uid = currentUser.uid;
      saveScopedData(STORAGE_KEYS.ONBOARDING_STEP_INDEX, uid, clamped);
      setDoc(
        doc(db, 'users', uid),
        { uid, onboardingStepIndex: clamped, updatedAt: new Date().toISOString() },
        { merge: true }
      ).catch(() => {});
    },
    [currentUser]
  );

  const openOnboardingTour = useCallback(
    (mode?: 'continue' | 'restart' | number) => {
      if (typeof mode === 'number') {
        setOnboardingStepIndex(mode);
      } else if (mode === 'restart') {
        setOnboardingStepIndex(0);
      } else if (mode === undefined && onboardingCompleted === true) {
        setOnboardingStepIndex(0);
      }
      setIsOnboardingOpen(true);
    },
    [onboardingCompleted, setOnboardingStepIndex]
  );

  const completeOnboarding = useCallback(
    async (options?: { markSharedIntroSeen?: boolean }) => {
      setOnboardingCompleted(true);
      setIsOnboardingOpen(false);
      if (options?.markSharedIntroSeen) {
        setSharedAccountsIntroDismissed(true);
      }
      try {
        localStorage.removeItem('skei_dismiss_onboarding');
      } catch {}
      if (!currentUser) return;
      const uid = currentUser.uid;
      saveScopedData(STORAGE_KEYS.ONBOARDING_COMPLETED, uid, true);
      if (options?.markSharedIntroSeen) {
        saveScopedData(STORAGE_KEYS.SHARED_ACCOUNTS_INTRO_DISMISSED, uid, true);
      }
      try {
        await setDoc(
          doc(db, 'users', uid),
          {
            uid,
            onboardingCompleted: true,
            ...(options?.markSharedIntroSeen ? { sharedAccountsIntroDismissed: true } : {}),
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch (err) {
        console.warn('Failed to persist onboarding completion:', err);
      }
    },
    [currentUser]
  );

  const dismissSharedAccountsIntro = useCallback(async () => {
    setSharedAccountsIntroDismissed(true);
    if (!currentUser) return;
    const uid = currentUser.uid;
    saveScopedData(STORAGE_KEYS.SHARED_ACCOUNTS_INTRO_DISMISSED, uid, true);
    try {
      await setDoc(
        doc(db, 'users', uid),
        { uid, sharedAccountsIntroDismissed: true, updatedAt: new Date().toISOString() },
        { merge: true }
      );
    } catch (err) {
      console.warn('Failed to persist shared accounts intro dismissal:', err);
    }
  }, [currentUser]);

  // ACTION 2: Wipe Cloud Database & Start Fresh (Deletes personal documents under users/{uid})
  const resetCloudDatabase = async () => {
    if (!currentUser) return;
    setCloudSyncStatus('syncing');
    setSyncProgress(20);
    setSyncStage('Purging cloud records in Firestore...');
    const uid = currentUser.uid;

    try {
      const [txSnap, grpSnap, pplSnap, accSnap, catSnap, recSnap] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'transactions')),
        getDocs(collection(db, 'users', uid, 'groups')),
        getDocs(collection(db, 'users', uid, 'people')),
        getDocs(collection(db, 'users', uid, 'accounts')),
        getDocs(collection(db, 'users', uid, 'categoryGroups')),
        getDocs(collection(db, 'users', uid, 'recurringMovements')),
      ]);

      setSyncProgress(60);
      setSyncStage('Writing clean templates...');
      const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      txSnap.forEach(d => operations.push(b => b.delete(d.ref)));
      grpSnap.forEach(d => operations.push(b => b.delete(d.ref)));
      pplSnap.forEach(d => operations.push(b => b.delete(d.ref)));
      accSnap.forEach(d => operations.push(b => b.delete(d.ref)));
      catSnap.forEach(d => operations.push(b => b.delete(d.ref)));
      recSnap.forEach(d => operations.push(b => b.delete(d.ref)));

      for (const acc of INITIAL_ACCOUNTS) {
        operations.push(b => b.set(doc(db, 'users', uid, 'accounts', acc.id), sanitizeAccount(acc)));
      }
      for (const catGrp of INITIAL_CATEGORY_GROUPS) {
        operations.push(b => b.set(doc(db, 'users', uid, 'categoryGroups', catGrp.id), sanitizeCategoryGroup(catGrp)));
      }
      // Guarantee seedV2Applied is retained and onboarding tour restarts fresh on user doc
      const cleanBudgetReset = normalizeBudgetConfig(DEFAULT_BUDGET_CONFIG);
      operations.push(b =>
        b.set(
          doc(db, 'users', uid),
          {
            uid,
            seedV2Applied: true,
            onboardingCompleted: false,
            onboardingStepIndex: 0,
            budgetConfig: cleanBudgetReset,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        )
      );

      await commitBatchesInChunks(operations, 400);

      // Reset refs & local state (preserve active shared accounts & their transactions)
      privateAccountsRef.current = INITIAL_ACCOUNTS;
      categoryGroupsRef.current = INITIAL_CATEGORY_GROUPS;
      privateTransactionsRef.current = INITIAL_TRANSACTIONS;
      peopleRef.current = INITIAL_PEOPLE;
      tagsRef.current = INITIAL_TAGS;
      recurringMovementsRef.current = INITIAL_RECURRING_MOVEMENTS;
      budgetConfigRef.current = cleanBudgetReset;

      setPrivateAccounts(INITIAL_ACCOUNTS);
      setCategoryGroups(INITIAL_CATEGORY_GROUPS);
      setPrivateTransactions(INITIAL_TRANSACTIONS);
      setPeople(INITIAL_PEOPLE);
      setTags(INITIAL_TAGS);
      setRecurringMovements(INITIAL_RECURRING_MOVEMENTS);
      setBudgetConfigState(cleanBudgetReset);
      setSessionTagIdsState([]);
      setSuppressedPinnedTagIds([]);
      setPendingConflict(null);

      // Save reset state to scoped storage
      saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, INITIAL_ACCOUNTS);
      saveScopedData(STORAGE_KEYS.GROUPS, uid, INITIAL_CATEGORY_GROUPS);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, INITIAL_TRANSACTIONS);
      saveScopedData(STORAGE_KEYS.PEOPLE, uid, INITIAL_PEOPLE);
      saveScopedData(STORAGE_KEYS.TAGS, uid, INITIAL_TAGS);
      saveScopedData(STORAGE_KEYS.OCCASIONS, uid, INITIAL_TAGS);
      saveScopedData(STORAGE_KEYS.RECURRING, uid, INITIAL_RECURRING_MOVEMENTS);
      saveScopedData(STORAGE_KEYS.BUDGET_CONFIG, uid, cleanBudgetReset);
      saveScopedData(STORAGE_KEYS.ONBOARDING_COMPLETED, uid, false);
      saveScopedData(STORAGE_KEYS.ONBOARDING_STEP_INDEX, uid, 0);
      try {
        localStorage.removeItem('skei_dismiss_onboarding');
      } catch {}

      setOnboardingCompleted(false);
      setOnboardingStepIndexState(0);
      setIsOnboardingOpen(true);

      setSyncProgress(100);
      setSyncStage('100% In Sync (Reset Complete)');
      setLastSyncedAt(new Date());
      setCloudSyncStatus('synced');
    } catch (err) {
      console.error('Failed to wipe cloud database:', err);
      const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
      setSyncError(`Cloud reset failed: ${errInfo.error}`);
      if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      setSyncStage('Cloud wipe failed');
    }
  };

  const resetToInitial = async () => {
    if (!currentUser) {
      privateAccountsRef.current = INITIAL_ACCOUNTS;
      categoryGroupsRef.current = INITIAL_CATEGORY_GROUPS;
      privateTransactionsRef.current = INITIAL_TRANSACTIONS;
      peopleRef.current = INITIAL_PEOPLE;
      tagsRef.current = INITIAL_TAGS;
      recurringMovementsRef.current = INITIAL_RECURRING_MOVEMENTS;

      setPrivateAccounts(INITIAL_ACCOUNTS);
      setSharedAccounts([]);
      setSharedTransactionsMap({});
      setCategoryGroups(INITIAL_CATEGORY_GROUPS);
      setPrivateTransactions(INITIAL_TRANSACTIONS);
      setPeople(INITIAL_PEOPLE);
      setTags(INITIAL_TAGS);
      setRecurringMovements(INITIAL_RECURRING_MOVEMENTS);
      setSessionTagIdsState([]);
      setSuppressedPinnedTagIds([]);
      setPendingConflict(null);

      const freshBudget = normalizeBudgetConfig(DEFAULT_BUDGET_CONFIG);
      budgetConfigRef.current = freshBudget;
      setBudgetConfigState(freshBudget);
      saveScopedData(STORAGE_KEYS.ACCOUNTS, null, INITIAL_ACCOUNTS);
      saveScopedData(STORAGE_KEYS.GROUPS, null, INITIAL_CATEGORY_GROUPS);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, null, INITIAL_TRANSACTIONS);
      saveScopedData(STORAGE_KEYS.PEOPLE, null, INITIAL_PEOPLE);
      saveScopedData(STORAGE_KEYS.TAGS, null, INITIAL_TAGS);
      saveScopedData(STORAGE_KEYS.OCCASIONS, null, INITIAL_TAGS);
      saveScopedData(STORAGE_KEYS.RECURRING, null, INITIAL_RECURRING_MOVEMENTS);
      saveScopedData(STORAGE_KEYS.BUDGET_CONFIG, null, freshBudget);
      return;
    }
    await resetCloudDatabase();
  };

  const sharedAccountIdsSet = useMemo(
    () => new Set(sharedAccounts.map(a => a.id)),
    [sharedAccounts]
  );

  const setIncludeSharedInTotals = useCallback(
    (include: boolean) => {
      setIncludeSharedInTotalsState(include);
      includeSharedInTotalsRef.current = include;
      saveScopedData(STORAGE_KEYS.INCLUDE_SHARED_IN_TOTALS, currentUser ? currentUser.uid : null, include);
      if (currentUser) {
        setDoc(
          doc(db, 'users', currentUser.uid),
          {
            uid: currentUser.uid,
            includeSharedInTotals: include,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ).catch(() => {});
      }
    },
    [currentUser]
  );

  const todayStr = getLocalTodayDateString();

  // Contextual Derived Sharing Metadata (only items referenced by movements in/to/from a shared account)
  const {
    sharedCategoryMembers,
    sharedSubcategoryMembers,
    sharedTagMembers,
    sharedPersonMembers,
    derivedSharedTags,
    derivedSharedPeople,
    derivedSharedCategories,
  } = useMemo(() => {
    const categoryMembersMap: Record<string, Map<string, SharedMemberProfile>> = {};
    const subcategoryMembersMap: Record<string, Map<string, SharedMemberProfile>> = {};
    const tagMembersMap: Record<string, Map<string, SharedMemberProfile>> = {};
    const personMembersMap: Record<string, Map<string, SharedMemberProfile>> = {};

    const sharedAccById = new Map<string, Account>(sharedAccounts.map(a => [a.id, a]));
    const localTagByName = new Map<string, TagItem>(
      tags.map(t => [t.name.trim().toLowerCase(), t])
    );
    const localTagById = new Map<string, TagItem>(tags.map(t => [t.id, t]));
    const localPersonIds = new Set(people.map(p => p.id));
    const localCategoryIds = new Set(
      categoryGroups.flatMap(g => g.categories.map(c => c.id))
    );

    const extraTagsByKey = new Map<string, TagItem>();
    const extraPeopleById = new Map<string, Person>();
    const extraCategoriesById = new Map<string, CategoryItem>();

    const addMembers = (
      record: Record<string, Map<string, SharedMemberProfile>>,
      key: string | undefined,
      members: SharedMemberProfile[]
    ) => {
      if (!key || members.length === 0) return;
      if (!record[key]) record[key] = new Map<string, SharedMemberProfile>();
      for (const m of members) {
        if (!record[key].has(m.uid)) {
          record[key].set(m.uid, m);
        }
      }
    };

    for (const tx of transactions) {
      if (!mathTxBelongsToSharedAccount(tx, sharedAccountIdsSet)) continue;

      const txMembersMap = new Map<string, SharedMemberProfile>();
      const accRefs = [tx.sharedAccountId, tx.accountId, tx.toAccountId].filter(
        (id): id is string => Boolean(id)
      );
      for (const accId of accRefs) {
        const sAcc = sharedAccById.get(accId);
        if (!sAcc) continue;
        const profiles = sAcc.memberProfiles ? Object.values(sAcc.memberProfiles) : [];
        for (const prof of profiles) {
          if (prof?.uid && !txMembersMap.has(prof.uid)) {
            txMembersMap.set(prof.uid, prof);
          }
        }
      }
      const txMembers = Array.from(txMembersMap.values());

      // Category & Subcategory sharing
      if (tx.categoryId) {
        addMembers(categoryMembersMap, tx.categoryId, txMembers);
        if (!localCategoryIds.has(tx.categoryId) && tx.categorySnapshot) {
          const existingDerived = extraCategoriesById.get(tx.categoryId);
          const snapId = tx.categorySnapshot.id || tx.categoryId;
          const localizedName = getLocalizedCategoryName(
            snapId,
            tx.categorySnapshot.name,
            language
          );
          const subList: Subcategory[] = existingDerived?.subcategories
            ? [...existingDerived.subcategories]
            : [];
          if (
            tx.subcategoryId &&
            tx.subcategorySnapshot &&
            !subList.some(s => s.id === tx.subcategoryId)
          ) {
            const subSnapId = tx.subcategorySnapshot.id || tx.subcategoryId;
            subList.push({
              id: subSnapId,
              name: getLocalizedSubcategoryName(subSnapId, tx.subcategorySnapshot.name, language),
              icon: tx.subcategorySnapshot.icon || 'Tag',
            });
          }
          extraCategoriesById.set(tx.categoryId, {
            id: snapId,
            groupId: tx.categorySnapshot.groupId || tx.groupId || 'grp-essentials',
            name: localizedName,
            icon: tx.categorySnapshot.icon || 'Tag',
            color: tx.categorySnapshot.color || '#64748b',
            kind:
              tx.categorySnapshot.kind ||
              (tx.type === 'income' ? 'income' : 'expense'),
            subcategories: subList,
          });
        }
      }

      if (tx.subcategoryId) {
        addMembers(subcategoryMembersMap, tx.subcategoryId, txMembers);
        if (tx.categoryId) {
          addMembers(subcategoryMembersMap, `${tx.categoryId}::${tx.subcategoryId}`, txMembers);
        }
      }

      // Tags & Occasions sharing
      const tagSnapByKey = new Map<string, { id?: string; name: string; emoji: string }>();
      if (tx.tagSnapshots) {
        for (const ts of Object.values(tx.tagSnapshots)) {
          if (ts.id) tagSnapByKey.set(ts.id, ts);
          if (ts.name) tagSnapByKey.set(ts.name.trim().toLowerCase(), ts);
        }
      }

      const rawTagRefs = [
        ...(tx.tags || []),
        ...(tx.occasionGroupId ? [tx.occasionGroupId] : []),
      ].filter(ref => Boolean(ref) && ref !== 'debt_repayment' && ref !== 'repayment_extra' && ref !== 'unrecovered_discount');

      for (const ref of rawTagRefs) {
        const lowerRef = ref.trim().toLowerCase();
        const localTag = localTagById.get(ref) || localTagByName.get(lowerRef);
        addMembers(tagMembersMap, ref, txMembers);
        if (localTag) {
          addMembers(tagMembersMap, localTag.id, txMembers);
          addMembers(tagMembersMap, localTag.name, txMembers);
        } else {
          const snap = tagSnapByKey.get(ref) || tagSnapByKey.get(lowerRef);
          const derivedKey = snap?.id || `shared-tag-${lowerRef}`;
          if (!extraTagsByKey.has(derivedKey)) {
            extraTagsByKey.set(derivedKey, {
              id: snap?.id || ref,
              name: snap?.name || ref,
              emoji: snap?.emoji || '🏷️',
              order: 9999,
              createdAt: tx.createdAt,
            });
          }
          addMembers(tagMembersMap, derivedKey, txMembers);
          if (snap?.name) addMembers(tagMembersMap, snap.name, txMembers);
        }
      }

      // Owed / People sharing
      if (tx.owedByPersonId) {
        addMembers(personMembersMap, tx.owedByPersonId, txMembers);
        if (!localPersonIds.has(tx.owedByPersonId) && tx.owedByPersonSnapshot) {
          if (!extraPeopleById.has(tx.owedByPersonId)) {
            extraPeopleById.set(tx.owedByPersonId, {
              id: tx.owedByPersonId,
              name: tx.owedByPersonSnapshot.name,
              emoji: tx.owedByPersonSnapshot.emoji || '👤',
              order: 9999,
              createdAt: tx.createdAt,
            });
          }
        }
      }

      // Sub-item sharing metadata (categories, subcategories & owed contacts)
      if (tx.subItems && tx.subItems.length > 0) {
        for (const sub of tx.subItems) {
          if (sub.categoryId) {
            addMembers(categoryMembersMap, sub.categoryId, txMembers);
            if (!localCategoryIds.has(sub.categoryId) && sub.categorySnapshot) {
              const existingDerived = extraCategoriesById.get(sub.categoryId);
              const snapId = sub.categorySnapshot.id || sub.categoryId;
              const subList: Subcategory[] = existingDerived?.subcategories
                ? [...existingDerived.subcategories]
                : [];
              if (
                sub.subcategoryId &&
                sub.subcategorySnapshot &&
                !subList.some(s => s.id === sub.subcategoryId)
              ) {
                const subSnapId = sub.subcategorySnapshot.id || sub.subcategoryId;
                subList.push({
                  id: subSnapId,
                  name: getLocalizedSubcategoryName(subSnapId, sub.subcategorySnapshot.name, language),
                  icon: sub.subcategorySnapshot.icon || 'Tag',
                });
              }
              extraCategoriesById.set(sub.categoryId, {
                id: snapId,
                groupId: sub.categorySnapshot.groupId || tx.groupId || 'grp-essentials',
                name: getLocalizedCategoryName(snapId, sub.categorySnapshot.name, language),
                icon: sub.categorySnapshot.icon || 'Tag',
                color: sub.categorySnapshot.color || '#64748b',
                kind: sub.categorySnapshot.kind || 'expense',
                subcategories: subList,
              });
            }
          }
          if (sub.subcategoryId) {
            addMembers(subcategoryMembersMap, sub.subcategoryId, txMembers);
            if (sub.categoryId) {
              addMembers(subcategoryMembersMap, `${sub.categoryId}::${sub.subcategoryId}`, txMembers);
            }
          }
          if (sub.owedByPersonId) {
            addMembers(personMembersMap, sub.owedByPersonId, txMembers);
            if (!localPersonIds.has(sub.owedByPersonId) && sub.owedByPersonSnapshot) {
              if (!extraPeopleById.has(sub.owedByPersonId)) {
                extraPeopleById.set(sub.owedByPersonId, {
                  id: sub.owedByPersonId,
                  name: sub.owedByPersonSnapshot.name,
                  emoji: sub.owedByPersonSnapshot.emoji || '👤',
                  order: 9999,
                  createdAt: tx.createdAt,
                });
              }
            }
          }
        }
      }
    }

    const toRecord = (src: Record<string, Map<string, SharedMemberProfile>>) => {
      const out: Record<string, SharedMemberProfile[]> = {};
      for (const [k, m] of Object.entries(src)) {
        out[k] = Array.from(m.values());
      }
      return out;
    };

    return {
      sharedCategoryMembers: toRecord(categoryMembersMap),
      sharedSubcategoryMembers: toRecord(subcategoryMembersMap),
      sharedTagMembers: toRecord(tagMembersMap),
      sharedPersonMembers: toRecord(personMembersMap),
      derivedSharedTags: Array.from(extraTagsByKey.values()),
      derivedSharedPeople: Array.from(extraPeopleById.values()),
      derivedSharedCategories: Array.from(extraCategoriesById.values()),
    };
  }, [transactions, sharedAccounts, sharedAccountIdsSet, tags, people, categoryGroups, language]);

  // Tag Summaries (matching either by tag name or tag id or occasionGroupId, including contextually shared tags)
  const tagSummaries = useMemo<TagSummary[]>(() => {
    const sorted = [...tags].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const allKnownTags = [...sorted, ...derivedSharedTags];
    return computeTagSummariesMath({
      tags: allKnownTags,
      transactions,
      accounts,
      includeSharedInTotals,
    });
  }, [tags, derivedSharedTags, transactions, accounts, includeSharedInTotals]);

  // Backward compatibility alias
  const groupSummaries = tagSummaries;

  // People Debt Summaries (includes contextually derived shared owed contacts)
  const personDebtSummaries = useMemo<PersonDebtSummary[]>(() => {
    const allKnownPeople = [...people, ...derivedSharedPeople];
    return computePersonDebtSummariesMath(allKnownPeople, transactions);
  }, [people, derivedSharedPeople, transactions]);

  const totalPendingOwed = useMemo(() => {
    return round2(personDebtSummaries.reduce((sum, p) => sum + p.totalOwed, 0));
  }, [personDebtSummaries]);

  // Dynamic balance calculations via unified ledgerMath (splits today's cash vs future scheduled delta)
  const accountBalancesResult = useMemo(
    () => computeAccountBalances(accounts, transactions, todayStr),
    [accounts, transactions, todayStr]
  );

  const calculatedBalances = accountBalancesResult.balances;
  const futureBalancesDelta = accountBalancesResult.futureDeltas;
  const futureTxCounts = accountBalancesResult.futureCounts;
  const projectedBalances = accountBalancesResult.projectedBalances;

  // Total Net Worth across active accounts (respecting includeSharedInTotals, anchored to todayStr)
  const totalNetWorth = useMemo(
    () => computeTotalNetWorth(accounts, calculatedBalances, includeSharedInTotals),
    [accounts, calculatedBalances, includeSharedInTotals]
  );

  // Strictly read-only Data Check report for Settings -> Data tab
  const dataCheckReport = useMemo<DataCheckReport>(
    () => computeDataCheckReport(transactions, people, currentUser?.uid),
    [transactions, people, currentUser?.uid]
  );

  const mainCurrencySymbol = useMemo(() => getCurrencySymbol(mainCurrency), [mainCurrency]);

  const recordRecentCurrency = useCallback((currencyCode: string) => {
    const normalized = (currencyCode || '').trim().toUpperCase();
    if (!normalized) return;
    setRecentCurrenciesState(prev => {
      const next = [normalized, ...prev.filter(c => c !== normalized)].slice(0, 10);
      saveScopedData(STORAGE_KEYS.RECENT_CURRENCIES, currentUser ? currentUser.uid : null, next);
      if (currentUser) {
        setDoc(
          doc(db, 'users', currentUser.uid),
          {
            uid: currentUser.uid,
            recentCurrencies: next,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        ).catch(() => {});
      }
      return next;
    });
  }, [currentUser]);

  const setMainCurrency = useCallback((currencyCode: string) => {
    const normalized = (currencyCode || DEFAULT_MAIN_CURRENCY).trim().toUpperCase();
    if (!normalized) return;
    setMainCurrencyState(normalized);
    saveScopedData(STORAGE_KEYS.MAIN_CURRENCY, currentUser ? currentUser.uid : null, normalized);
    saveScopedData(STORAGE_KEYS.MAIN_CURRENCY, null, normalized);
    recordRecentCurrency(normalized);
    if (currentUser) {
      setDoc(
        doc(db, 'users', currentUser.uid),
        {
          uid: currentUser.uid,
          currency: normalized,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}`);
        setSyncError(`Currency saved locally. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  }, [currentUser, recordRecentCurrency]);

  // Format currency dynamically using Italian comma-decimal locale
  const formatCurrency = useCallback((amount: number, currencyCode?: string): string => {
    return formatCurrencyAmount(amount, currencyCode || mainCurrency);
  }, [mainCurrency]);

  // Backward-compatible alias formatting in global mainCurrency
  const formatEUR = useCallback((amount: number): string => {
    return formatCurrency(amount, mainCurrency);
  }, [formatCurrency, mainCurrency]);

  // Current Month statistics
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const currentDayOfMonth = Math.max(1, now.getDate());

  const monthStats = useMemo(() => {
    const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
    const monthTx = transactions.filter(
      t =>
        t.date.startsWith(monthPrefix) &&
        (includeSharedInTotals || !mathTxBelongsToSharedAccount(t, sharedAccountIdsSet))
    );

    let totalExpenses = 0;
    let totalIncome = 0;
    let totalTransfers = 0;

    for (const tx of monthTx) {
      if (tx.varianceTag === 'balance_adjustment') continue;
      if (tx.type === 'expense') {
        totalExpenses = round2(totalExpenses + getPersonalExpenseShare(tx));
      } else if (tx.type === 'income') {
        if (isPersonalIncome(tx)) {
          totalIncome = round2(totalIncome + (Number(tx.amount) || 0));
        }
      } else if (tx.type === 'transfer') {
        totalTransfers = round2(totalTransfers + (Number(tx.amount) || 0));
      }
    }

    const netSavings = round2(totalIncome - totalExpenses);
    const dailyVelocity = currentDayOfMonth > 0 ? totalExpenses / currentDayOfMonth : 0;
    const projectedMonthEndExpense = dailyVelocity * daysInMonth;

    return {
      totalExpenses,
      totalIncome,
      totalTransfers,
      netSavings,
      dailyVelocity,
      projectedMonthEndExpense,
      daysInMonth,
      currentDayOfMonth,
    };
  }, [transactions, currentYear, currentMonth, currentDayOfMonth, daysInMonth, includeSharedInTotals, sharedAccountIdsSet]);

  const updateBudgetConfig = useCallback(
    (updater: BudgetConfig | ((prev: BudgetConfig) => BudgetConfig)) => {
      const prev = budgetConfigRef.current;
      const rawNext = typeof updater === 'function' ? updater(prev) : updater;
      const nowIso = new Date().toISOString();
      const normalized = normalizeBudgetConfig({ ...rawNext, updatedAt: nowIso });
      budgetConfigRef.current = normalized;
      setBudgetConfigState(normalized);
      saveScopedData(STORAGE_KEYS.BUDGET_CONFIG, currentUser ? currentUser.uid : null, normalized);
      if (currentUser) {
        const uid = currentUser.uid;
        setDoc(
          doc(db, 'users', uid),
          { uid, budgetConfig: normalized, updatedAt: nowIso },
          { merge: true }
        ).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
          setSyncError(`Budget preferences saved on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
    },
    [currentUser]
  );

  const budgetSnapshot = useMemo<BudgetSnapshot>(() => {
    return computeBudgetSnapshot({
      config: budgetConfig,
      transactions,
      recurringMovements,
      accounts,
      categoryGroups,
      tags,
      includeSharedInTotals,
      refDateStr: todayStr,
      todayStr,
      scaleFactor: 1,
    });
  }, [
    budgetConfig,
    transactions,
    recurringMovements,
    accounts,
    categoryGroups,
    tags,
    includeSharedInTotals,
    todayStr,
  ]);

  const resetCategoryRollover = useCallback(
    (categoryId: string) => {
      const cycle = getBudgetCycleBounds(
        getLocalTodayDateString(),
        budgetConfigRef.current.cycleStartDay
      );
      updateBudgetConfig(prev => {
        const existing = prev.categoryLimits[categoryId];
        if (!existing) return prev;
        return {
          ...prev,
          categoryLimits: {
            ...prev.categoryLimits,
            [categoryId]: {
              ...existing,
              rolloverResetCycleStart: cycle.cycleStartStr,
            },
          },
        };
      });
    },
    [updateBudgetConfig]
  );

  const resetTagRollover = useCallback(
    (tagId: string) => {
      const cycle = getBudgetCycleBounds(
        getLocalTodayDateString(),
        budgetConfigRef.current.cycleStartDay
      );
      updateBudgetConfig(prev => {
        const existing = prev.tagBudgets[tagId];
        if (!existing) return prev;
        return {
          ...prev,
          tagBudgets: {
            ...prev.tagBudgets,
            [tagId]: {
              ...existing,
              rolloverResetCycleStart: cycle.cycleStartStr,
            },
          },
        };
      });
    },
    [updateBudgetConfig]
  );

  // Category group stats (splits grouped expense sub-items across their assigned categories)
  const categoryGroupStats = useMemo<CategoryGroupStat[]>(() => {
    const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
    const monthTx = transactions.filter(
      t =>
        t.date.startsWith(monthPrefix) &&
        t.type === 'expense' &&
        t.varianceTag !== 'balance_adjustment' &&
        (includeSharedInTotals || !mathTxBelongsToSharedAccount(t, sharedAccountIdsSet))
    );
    const totalExpense = monthStats.totalExpenses;

    const amountByGroupId = new Map<string, number>();
    const amountByCategoryId = new Map<string, number>();
    const catToGroup = new Map<string, string>();
    for (const grp of categoryGroups) {
      for (const c of grp.categories) {
        catToGroup.set(c.id, grp.id);
      }
    }

    for (const t of monthTx) {
      const share = getPersonalExpenseShare(t);
      if (share <= 0) continue;
      const allocations = getTxCategoryAllocations(t, share);
      for (const alloc of allocations) {
        const cid = alloc.categoryId;
        const gid = (cid ? catToGroup.get(cid) : undefined) || alloc.categorySnapshot?.groupId || t.groupId;
        if (gid) {
          amountByGroupId.set(gid, round2((amountByGroupId.get(gid) || 0) + alloc.amount));
        }
        if (cid) {
          amountByCategoryId.set(cid, round2((amountByCategoryId.get(cid) || 0) + alloc.amount));
        }
      }
    }

    return categoryGroups.map(group => {
      const actualAmount = round2(amountByGroupId.get(group.id) || 0);

      const actualPercent = totalExpense > 0 ? (actualAmount / totalExpense) * 100 : 0;
      const targetPercent = group.targetAllocationPercent || 0;
      const variancePercent = actualPercent - targetPercent;
      const dailyVelocity = currentDayOfMonth > 0 ? actualAmount / currentDayOfMonth : 0;
      const projectedMonthEnd = dailyVelocity * daysInMonth;

      const categoryBreakdown = group.categories.map(cat => {
        const catAmount = round2(amountByCategoryId.get(cat.id) || 0);
        const percentOfGroup = actualAmount > 0 ? (catAmount / actualAmount) * 100 : 0;
        return {
          category: cat,
          amount: catAmount,
          percentOfGroup,
        };
      });

      return {
        group,
        actualAmount,
        actualPercent,
        targetPercent,
        variancePercent,
        dailyVelocity,
        projectedMonthEnd,
        categoryBreakdown,
      };
    });
  }, [categoryGroups, transactions, monthStats.totalExpenses, currentYear, currentMonth, currentDayOfMonth, daysInMonth, includeSharedInTotals, sharedAccountIdsSet]);

  // Helper to ensure transactions are always chronologically sorted (latest date first, latest createdAt for ties)
  const sortTransactionsList = (list: Transaction[]): Transaction[] => {
    return [...list].sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  };

  // Helpers to route transactions between personal store and ALL shared account subcollections they touch
  const resolveTxSharedAccountIds = useCallback(
    (tx: Pick<Transaction, 'type' | 'accountId' | 'toAccountId' | 'sharedAccountId'>): string[] => {
      const sharedSet = new Set(sharedAccountsRef.current.map(a => a.id));
      const ids: string[] = [];
      if (sharedSet.has(tx.accountId)) ids.push(tx.accountId);
      if (
        tx.type === 'transfer' &&
        tx.toAccountId &&
        sharedSet.has(tx.toAccountId) &&
        !ids.includes(tx.toAccountId)
      ) {
        ids.push(tx.toAccountId);
      }
      if (ids.length === 0 && tx.sharedAccountId && sharedSet.has(tx.sharedAccountId)) {
        ids.push(tx.sharedAccountId);
      }
      return ids;
    },
    []
  );

  const getCurrentActorName = useCallback((): string => {
    if (!currentUser) return 'You';
    return (
      currentUser.displayName?.trim() ||
      currentUser.email?.split('@')[0] ||
      'Member'
    ).slice(0, 150);
  }, [currentUser]);

  const enrichSharedTxMetadata = useCallback(
    (tx: Transaction, sharedAccId: string | null, isUpdate = false): Transaction => {
      if (!sharedAccId) {
        if (!tx.sharedAccountId) return tx;
        const copy = { ...tx };
        delete copy.sharedAccountId;
        return copy;
      }

      const actorName = getCurrentActorName();
      const allAccounts = accountsRef.current;
      const fromAcc = allAccounts.find(a => a.id === tx.accountId);
      const toAcc = tx.toAccountId ? allAccounts.find(a => a.id === tx.toAccountId) : undefined;

      let categorySnapshot = tx.categorySnapshot;
      let subcategorySnapshot = tx.subcategorySnapshot;
      if (tx.categoryId) {
        const cat = categoryGroupsRef.current
          .flatMap(g => g.categories)
          .find(c => c.id === tx.categoryId);
        if (cat) {
          categorySnapshot = {
            id: cat.id.slice(0, 100),
            groupId: cat.groupId.slice(0, 100),
            kind: cat.kind,
            name: cat.name.slice(0, 100),
            icon: (cat.icon || 'Tag').slice(0, 50),
            color: (cat.color || '#64748b').slice(0, 50),
          };
          if (tx.subcategoryId) {
            const sub = (cat.subcategories || []).find(s => s.id === tx.subcategoryId);
            if (sub) {
              subcategorySnapshot = {
                id: sub.id.slice(0, 100),
                name: sub.name.slice(0, 100),
                icon: (sub.icon || 'Tag').slice(0, 50),
              };
            }
          }
        }
      }

      let tagSnapshots = tx.tagSnapshots;
      const rawTagRefs = [
        ...(tx.tags || []),
        ...(tx.occasionGroupId ? [tx.occasionGroupId] : []),
      ];
      if (rawTagRefs.length > 0) {
        const snapRecord: Record<string, { id?: string; name: string; emoji: string }> = {};
        for (const ref of rawTagRefs) {
          const matched = tagsRef.current.find(
            tg => tg.id === ref || tg.name.trim().toLowerCase() === ref.trim().toLowerCase()
          );
          if (matched) {
            snapRecord[matched.id || ref] = {
              id: matched.id.slice(0, 100),
              name: matched.name.slice(0, 100),
              emoji: sanitizeEmoji(matched.emoji, '🏷️'),
            };
          }
        }
        if (Object.keys(snapRecord).length > 0) {
          tagSnapshots = snapRecord;
        }
      }

      let owedByPersonSnapshot = tx.owedByPersonSnapshot;
      if (tx.owedByPersonId) {
        const matchedPerson = peopleRef.current.find(p => p.id === tx.owedByPersonId);
        if (matchedPerson) {
          owedByPersonSnapshot = {
            id: matchedPerson.id.slice(0, 100),
            name: matchedPerson.name.slice(0, 100),
            emoji: sanitizeEmoji(matchedPerson.emoji, '👤'),
          };
        }
      }

      let enrichedSubItems = tx.subItems;
      if (tx.subItems && tx.subItems.length > 0) {
        const flatCats = categoryGroupsRef.current.flatMap(g => g.categories);
        enrichedSubItems = tx.subItems.map(sub => {
          let subCatSnap = sub.categorySnapshot;
          let subSubcatSnap = sub.subcategorySnapshot;
          if (sub.categoryId) {
            const cat = flatCats.find(c => c.id === sub.categoryId);
            if (cat) {
              subCatSnap = {
                id: cat.id.slice(0, 100),
                groupId: cat.groupId.slice(0, 100),
                kind: cat.kind,
                name: cat.name.slice(0, 100),
                icon: (cat.icon || 'Tag').slice(0, 50),
                color: (cat.color || '#64748b').slice(0, 50),
              };
              if (sub.subcategoryId) {
                const subCat = (cat.subcategories || []).find(s => s.id === sub.subcategoryId);
                if (subCat) {
                  subSubcatSnap = {
                    id: subCat.id.slice(0, 100),
                    name: subCat.name.slice(0, 100),
                    icon: (subCat.icon || 'Tag').slice(0, 50),
                  };
                }
              }
            }
          }
          let subPersonSnap = sub.owedByPersonSnapshot;
          if (sub.owedByPersonId) {
            const mp = peopleRef.current.find(p => p.id === sub.owedByPersonId);
            if (mp) {
              subPersonSnap = {
                id: mp.id.slice(0, 100),
                name: mp.name.slice(0, 100),
                emoji: sanitizeEmoji(mp.emoji, '👤'),
              };
            }
          }
          return {
            ...sub,
            ...(subCatSnap ? { categorySnapshot: subCatSnap } : {}),
            ...(subSubcatSnap ? { subcategorySnapshot: subSubcatSnap } : {}),
            ...(subPersonSnap ? { owedByPersonSnapshot: subPersonSnap } : {}),
          };
        });
      }

      return {
        ...tx,
        ...(enrichedSubItems ? { subItems: enrichedSubItems } : {}),
        sharedAccountId: sharedAccId,
        createdByUid: tx.createdByUid || currentUser?.uid,
        createdByName: tx.createdByName || actorName,
        ...(isUpdate
          ? {
              updatedByUid: currentUser?.uid,
              updatedByName: actorName,
            }
          : {}),
        ...(categorySnapshot ? { categorySnapshot } : {}),
        ...(subcategorySnapshot ? { subcategorySnapshot } : {}),
        ...(tagSnapshots ? { tagSnapshots } : {}),
        ...(owedByPersonSnapshot ? { owedByPersonSnapshot } : {}),
        ...(fromAcc ? { fromAccountNameSnapshot: fromAcc.name.slice(0, 100) } : {}),
        ...(toAcc ? { toAccountNameSnapshot: toAcc.name.slice(0, 100) } : {}),
      };
    },
    [currentUser, getCurrentActorName]
  );

  const normalizeSubItemsInput = (
    rawSubs: TransactionSubItem[] | undefined,
    txType: TransactionType
  ): TransactionSubItem[] | undefined => {
    if (txType !== 'expense' || !Array.isArray(rawSubs) || rawSubs.length === 0) {
      return undefined;
    }
    const normalized: TransactionSubItem[] = [];
    for (let i = 0; i < Math.min(80, rawSubs.length); i++) {
      const s = rawSubs[i];
      if (!s) continue;
      const cleanName = (s.name || '').trim().slice(0, 150);
      if (!cleanName) continue;
      const cleanAmt = round2(Math.max(0, Number(s.amount) || 0));
      const cleanOrigAmt =
        typeof s.originalAmount === 'number' && isFinite(s.originalAmount)
          ? round2(Math.max(0, s.originalAmount))
          : undefined;
      const hasOwedPerson = Boolean(s.owedByPersonId && s.owedByPersonId.trim());
      let cleanSubOwed = hasOwedPerson
        ? round2(Math.min(cleanAmt, Math.max(0, Number(s.owedAmount !== undefined ? s.owedAmount : cleanAmt) || 0)))
        : undefined;
      if (cleanSubOwed !== undefined && cleanSubOwed <= 0 && !hasOwedPerson) {
        cleanSubOwed = undefined;
      }
      const cleanOrigSubOwed =
        hasOwedPerson && typeof s.originalOwedAmount === 'number' && cleanOrigAmt !== undefined
          ? round2(Math.min(cleanOrigAmt, Math.max(0, s.originalOwedAmount)))
          : undefined;
      const cleanId = (s.id || `sub-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 5)}`)
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 120);
      normalized.push({
        ...s,
        id: cleanId || `sub-${Date.now()}-${i}`,
        name: cleanName,
        amount: cleanAmt,
        originalAmount: cleanOrigAmt,
        itemType: normalizeItemType(s.itemType),
        owedByPersonId: hasOwedPerson ? s.owedByPersonId!.trim() : undefined,
        owedAmount: cleanSubOwed,
        originalOwedAmount: cleanOrigSubOwed,
        isSettled: hasOwedPerson ? Boolean(s.isSettled) : undefined,
        settledAt: hasOwedPerson && s.isSettled ? s.settledAt : undefined,
        settledRepaymentId: hasOwedPerson && s.isSettled ? s.settledRepaymentId : undefined,
      });
    }
    return normalized.length > 0 ? normalized : undefined;
  };

  // Actions with immediate state update, local cache persistence, and asynchronous background Firestore sync
  const addTransaction = (txData: Omit<Transaction, 'id' | 'createdAt'> & { id?: string; createdAt?: string }) => {
    const normalizedSubs = normalizeSubItemsInput(txData.subItems, txData.type);
    const hasPerItemOwed = Boolean(normalizedSubs && normalizedSubs.some(s => Boolean(s.owedByPersonId)));
    const cleanAmt = round2(Number(txData.amount) || 0);
    let sanitizedOwed =
      !hasPerItemOwed && txData.owedAmount !== undefined
        ? round2(Number(txData.owedAmount) || 0)
        : undefined;
    if (sanitizedOwed !== undefined) {
      sanitizedOwed = round2(Math.min(Math.max(0, sanitizedOwed), cleanAmt));
    }
    const cleanOrigAmt = txData.originalAmount !== undefined ? round2(Number(txData.originalAmount) || 0) : undefined;
    let sanitizedOrigOwed =
      !hasPerItemOwed && txData.originalOwedAmount !== undefined
        ? round2(Number(txData.originalOwedAmount) || 0)
        : undefined;
    if (sanitizedOrigOwed !== undefined && cleanOrigAmt !== undefined) {
      sanitizedOrigOwed = round2(Math.min(Math.max(0, sanitizedOrigOwed), cleanOrigAmt));
    }

    const activeMain = (txData.mainCurrency || mainCurrency).trim().toUpperCase();
    const origCurr = txData.originalCurrency ? txData.originalCurrency.trim().toUpperCase() : undefined;

    const baseTx: Transaction = {
      ...txData,
      subItems: normalizedSubs,
      amount: cleanAmt,
      originalAmount: cleanOrigAmt,
      mainCurrency: activeMain,
      originalCurrency: origCurr,
      owedByPersonId: hasPerItemOwed ? undefined : txData.owedByPersonId,
      owedAmount: sanitizedOwed,
      originalOwedAmount: sanitizedOrigOwed,
      id: txData.id || `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: txData.createdAt || new Date().toISOString(),
    };

    const targetSharedIds = resolveTxSharedAccountIds(baseTx);
    const primarySharedId = targetSharedIds[0] ?? null;
    const newTx = enrichSharedTxMetadata(baseTx, primarySharedId, false);

    if (origCurr && origCurr !== activeMain) {
      recordRecentCurrency(origCurr);
      if (newTx.exchangeRate && newTx.exchangeRate > 0 && !newTx.isRateUnconfirmed) {
        cacheConfirmedRate(origCurr, activeMain, newTx.date, newTx.exchangeRate, newTx.rateSource || 'manual');
      }
    }

    if (targetSharedIds.length > 0) {
      const nextMap = { ...sharedTransactionsMapRef.current };
      for (const sid of targetSharedIds) {
        const perStoreTx = enrichSharedTxMetadata(newTx, sid, false);
        nextMap[sid] = sortTransactionsList([
          perStoreTx,
          ...(nextMap[sid] || []).filter(t => t.id !== newTx.id),
        ]);
      }
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);

      if (currentUser) {
        const ops = targetSharedIds.map(sid => {
          const clean = sanitizeTx(enrichSharedTxMetadata(newTx, sid, false));
          return (b: ReturnType<typeof writeBatch>) =>
            b.set(doc(db, 'sharedAccounts', sid, 'transactions', newTx.id), clean);
        });
        commitBatchesInChunks(ops, 400).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.CREATE, `sharedAccounts/${primarySharedId}/transactions/${newTx.id}`);
          setSyncError(`Shared movement saved on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
      return;
    }

    const currentList = privateTransactionsRef.current;
    const next = sortTransactionsList([newTx, ...currentList]);
    privateTransactionsRef.current = next;
    setPrivateTransactions(next);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeTx(newTx);
      setDoc(doc(db, 'users', currentUser.uid, 'transactions', newTx.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/transactions/${newTx.id}`);
        setSyncError(`Transaction saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const updateTransaction = (id: string, partial: Partial<Transaction>) => {
    const allList = transactionsRef.current;
    const existing = allList.find(t => t.id === id);
    if (!existing) return;

    const effectiveType = partial.type ?? existing.type;
    const rawSubItems = 'subItems' in partial ? partial.subItems : existing.subItems;
    const normalizedSubs = normalizeSubItemsInput(rawSubItems, effectiveType);
    const hasPerItemOwed = Boolean(normalizedSubs && normalizedSubs.some(s => Boolean(s.owedByPersonId)));

    const finalAmount = round2(
      Number(partial.amount !== undefined ? partial.amount : existing.amount) || 0
    );
    let sanitizedOwed = hasPerItemOwed
      ? undefined
      : 'owedAmount' in partial
      ? partial.owedAmount !== undefined
        ? round2(Number(partial.owedAmount) || 0)
        : undefined
      : existing.owedAmount;
    if (sanitizedOwed !== undefined) {
      sanitizedOwed = round2(Math.min(Math.max(0, sanitizedOwed), finalAmount));
    }
    const finalOrigAmount =
      'originalAmount' in partial
        ? partial.originalAmount !== undefined
          ? round2(Number(partial.originalAmount) || 0)
          : undefined
        : existing.originalAmount;
    let sanitizedOrigOwed = hasPerItemOwed
      ? undefined
      : 'originalOwedAmount' in partial
      ? partial.originalOwedAmount !== undefined
        ? round2(Number(partial.originalOwedAmount) || 0)
        : undefined
      : existing.originalOwedAmount;
    if (sanitizedOrigOwed !== undefined && typeof finalOrigAmount === 'number') {
      sanitizedOrigOwed = round2(Math.min(Math.max(0, sanitizedOrigOwed), finalOrigAmount));
    }

    const oldSharedIds = resolveTxSharedAccountIds(existing);
    const mergedTx: Transaction = {
      ...existing,
      ...partial,
      subItems: normalizedSubs,
      amount: finalAmount,
      originalAmount: finalOrigAmount,
      owedByPersonId: hasPerItemOwed
        ? undefined
        : 'owedByPersonId' in partial
        ? partial.owedByPersonId
        : existing.owedByPersonId,
      owedAmount: sanitizedOwed,
      originalOwedAmount: sanitizedOrigOwed,
      ...(hasPerItemOwed
        ? {
            isSettled: undefined,
            settledAt: undefined,
            settledRepaymentId: undefined,
            owedByPersonSnapshot: undefined,
          }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    const newSharedIds = resolveTxSharedAccountIds(mergedTx);
    const updatedTx = enrichSharedTxMetadata(mergedTx, newSharedIds[0] ?? null, true);

    const effectiveMain = updatedTx.mainCurrency || mainCurrency;
    if (updatedTx.originalCurrency && updatedTx.originalCurrency !== effectiveMain) {
      recordRecentCurrency(updatedTx.originalCurrency);
      if (updatedTx.exchangeRate && updatedTx.exchangeRate > 0 && !updatedTx.isRateUnconfirmed) {
        cacheConfirmedRate(
          updatedTx.originalCurrency,
          effectiveMain,
          updatedTx.date,
          updatedTx.exchangeRate,
          (updatedTx.rateSource as RateSource) || 'manual'
        );
      }
    }

    const oldWasPrivate = oldSharedIds.length === 0;
    const newIsPrivate = newSharedIds.length === 0;

    // Update private store if removing from private or staying/entering private
    if (oldWasPrivate && !newIsPrivate) {
      const nextPriv = privateTransactionsRef.current.filter(t => t.id !== id);
      privateTransactionsRef.current = nextPriv;
      setPrivateTransactions(nextPriv);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
    } else if (newIsPrivate) {
      const existsInPriv = privateTransactionsRef.current.some(t => t.id === id);
      const nextPriv = sortTransactionsList(
        existsInPriv
          ? privateTransactionsRef.current.map(t => (t.id === id ? updatedTx : t))
          : [updatedTx, ...privateTransactionsRef.current]
      );
      privateTransactionsRef.current = nextPriv;
      setPrivateTransactions(nextPriv);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
    }

    // Update shared stores (covering 0, 1, or 2 shared accounts cleanly)
    const removedSharedIds = oldSharedIds.filter(sid => !newSharedIds.includes(sid));
    if (removedSharedIds.length > 0 || newSharedIds.length > 0) {
      const nextMap = { ...sharedTransactionsMapRef.current };
      for (const sid of removedSharedIds) {
        nextMap[sid] = (nextMap[sid] || []).filter(t => t.id !== id);
      }
      for (const sid of newSharedIds) {
        const perStoreTx = enrichSharedTxMetadata(updatedTx, sid, true);
        const list = nextMap[sid] || [];
        const hasItem = list.some(t => t.id === id);
        nextMap[sid] = sortTransactionsList(
          hasItem ? list.map(t => (t.id === id ? perStoreTx : t)) : [perStoreTx, ...list]
        );
      }
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);
    }

    if (currentUser) {
      const uid = currentUser.uid;
      const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      if (oldWasPrivate && !newIsPrivate) {
        operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', id)));
      }
      if (newIsPrivate) {
        operations.push(b => b.set(doc(db, 'users', uid, 'transactions', id), sanitizeTx(updatedTx)));
      }
      for (const sid of removedSharedIds) {
        operations.push(b => b.delete(doc(db, 'sharedAccounts', sid, 'transactions', id)));
      }
      for (const sid of newSharedIds) {
        const clean = sanitizeTx(enrichSharedTxMetadata(updatedTx, sid, true));
        operations.push(b => b.set(doc(db, 'sharedAccounts', sid, 'transactions', id), clean));
      }
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.WRITE, `transactions/${id}`);
        setSyncError(`Update saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  // Helper to re-open settled debts when their linked repayment income, write-off, or settled partner movement is deleted
  const computeReopenedDebtsForDeletedTxs = useCallback(
    (deletedTxs: Transaction[], excludedIds: Set<string>) => {
      const deletedRepaymentIds = new Set<string>();
      for (const del of deletedTxs) {
        const isRepaymentOrWriteOff =
          (del.type === 'income' && Boolean(del.tags?.includes('debt_repayment'))) ||
          del.varianceTag === 'unrecovered_discount' ||
          Boolean(del.isSettled);
        if (isRepaymentOrWriteOff && del.settledRepaymentId) {
          deletedRepaymentIds.add(del.settledRepaymentId);
        }
        if (del.subItems && del.subItems.length > 0) {
          for (const sub of del.subItems) {
            if (sub.isSettled && sub.settledRepaymentId) {
              deletedRepaymentIds.add(sub.settledRepaymentId);
            }
          }
        }
      }
      if (deletedRepaymentIds.size === 0) {
        return {
          reopenedById: new Map<string, Transaction>(),
          personNames: [] as string[],
          reason: 'repayment_deleted' as const,
        };
      }

      const nowIso = new Date().toISOString();
      const reopenedById = new Map<string, Transaction>();
      const personNamesSet = new Set<string>();
      const isRepayment = deletedTxs.some(
        del =>
          (del.type === 'income' && Boolean(del.tags?.includes('debt_repayment'))) ||
          del.varianceTag === 'unrecovered_discount'
      );
      const reason: 'repayment_deleted' | 'settled_movement_deleted' = isRepayment
        ? 'repayment_deleted'
        : 'settled_movement_deleted';

      for (const t of transactionsRef.current) {
        if (excludedIds.has(t.id)) continue;
        let changed = false;
        let nextTx = t;

        if (
          t.isSettled &&
          t.settledRepaymentId &&
          deletedRepaymentIds.has(t.settledRepaymentId) &&
          t.owedByPersonId
        ) {
          nextTx = {
            ...nextTx,
            isSettled: false,
            settledAt: undefined,
            settledRepaymentId: undefined,
            updatedAt: nowIso,
          };
          changed = true;
          const pName =
            peopleRef.current.find(p => p.id === t.owedByPersonId)?.name ||
            t.owedByPersonSnapshot?.name;
          if (pName) personNamesSet.add(pName);
        }

        if (t.subItems && t.subItems.length > 0) {
          let subChanged = false;
          const nextSubs = t.subItems.map(sub => {
            if (
              sub.isSettled &&
              sub.settledRepaymentId &&
              deletedRepaymentIds.has(sub.settledRepaymentId) &&
              sub.owedByPersonId
            ) {
              subChanged = true;
              const pName =
                peopleRef.current.find(p => p.id === sub.owedByPersonId)?.name ||
                sub.owedByPersonSnapshot?.name;
              if (pName) personNamesSet.add(pName);
              return {
                ...sub,
                isSettled: false,
                settledAt: undefined,
                settledRepaymentId: undefined,
              };
            }
            return sub;
          });
          if (subChanged) {
            nextTx = {
              ...nextTx,
              subItems: nextSubs,
              updatedAt: nowIso,
            };
            changed = true;
          }
        }

        if (changed) {
          reopenedById.set(t.id, nextTx);
        }
      }

      return { reopenedById, personNames: Array.from(personNamesSet), reason };
    },
    []
  );

  const cloneTransactionSnapshot = (tx: Transaction): Transaction =>
    JSON.parse(JSON.stringify(tx)) as Transaction;

  const batchUpdateTransactions = (
    updates: Array<{ id: string; partial: Partial<Transaction> }>
  ): { updatedIds: string[]; previousSnapshots: Transaction[] } => {
    if (!updates || updates.length === 0) {
      return { updatedIds: [], previousSnapshots: [] };
    }

    const updateById = new Map<string, Partial<Transaction>>();
    for (const entry of updates) {
      if (entry && entry.id) {
        updateById.set(entry.id, entry.partial);
      }
    }
    if (updateById.size === 0) {
      return { updatedIds: [], previousSnapshots: [] };
    }

    const nowIso = new Date().toISOString();
    const updatedIds: string[] = [];
    const previousSnapshots: Transaction[] = [];

    let nextPriv = [...privateTransactionsRef.current];
    let privChanged = false;
    const nextMap = { ...sharedTransactionsMapRef.current };
    const touchedSharedIds = new Set<string>();
    const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    const uid = currentUser?.uid;

    for (const [id, partial] of updateById.entries()) {
      const existing = transactionsRef.current.find(t => t.id === id);
      if (!existing) continue;

      previousSnapshots.push(cloneTransactionSnapshot(existing));
      updatedIds.push(id);

      const effectiveType = partial.type ?? existing.type;
      const rawSubItems = 'subItems' in partial ? partial.subItems : existing.subItems;
      const normalizedSubs = normalizeSubItemsInput(rawSubItems, effectiveType);
      const hasPerItemOwed = Boolean(normalizedSubs && normalizedSubs.some(s => Boolean(s.owedByPersonId)));

      const finalAmount = round2(
        Number(partial.amount !== undefined ? partial.amount : existing.amount) || 0
      );
      let sanitizedOwed = hasPerItemOwed
        ? undefined
        : 'owedAmount' in partial
        ? partial.owedAmount !== undefined
          ? round2(Number(partial.owedAmount) || 0)
          : undefined
        : existing.owedAmount;
      if (sanitizedOwed !== undefined) {
        sanitizedOwed = round2(Math.min(Math.max(0, sanitizedOwed), finalAmount));
      }
      const finalOrigAmount =
        'originalAmount' in partial
          ? partial.originalAmount !== undefined
            ? round2(Number(partial.originalAmount) || 0)
            : undefined
          : existing.originalAmount;
      let sanitizedOrigOwed = hasPerItemOwed
        ? undefined
        : 'originalOwedAmount' in partial
        ? partial.originalOwedAmount !== undefined
          ? round2(Number(partial.originalOwedAmount) || 0)
          : undefined
        : existing.originalOwedAmount;
      if (sanitizedOrigOwed !== undefined && typeof finalOrigAmount === 'number') {
        sanitizedOrigOwed = round2(Math.min(Math.max(0, sanitizedOrigOwed), finalOrigAmount));
      }

      const oldSharedIds = resolveTxSharedAccountIds(existing);
      const mergedTx: Transaction = {
        ...existing,
        ...partial,
        subItems: normalizedSubs,
        amount: finalAmount,
        originalAmount: finalOrigAmount,
        owedByPersonId: hasPerItemOwed
          ? undefined
          : 'owedByPersonId' in partial
          ? partial.owedByPersonId
          : existing.owedByPersonId,
        owedAmount: sanitizedOwed,
        originalOwedAmount: sanitizedOrigOwed,
        ...(hasPerItemOwed
          ? {
              isSettled: undefined,
              settledAt: undefined,
              settledRepaymentId: undefined,
              owedByPersonSnapshot: undefined,
            }
          : {}),
        updatedAt: nowIso,
      };
      const newSharedIds = resolveTxSharedAccountIds(mergedTx);
      const updatedTx = enrichSharedTxMetadata(mergedTx, newSharedIds[0] ?? null, true);

      const effectiveMain = updatedTx.mainCurrency || mainCurrency;
      if (updatedTx.originalCurrency && updatedTx.originalCurrency !== effectiveMain) {
        recordRecentCurrency(updatedTx.originalCurrency);
        if (updatedTx.exchangeRate && updatedTx.exchangeRate > 0 && !updatedTx.isRateUnconfirmed) {
          cacheConfirmedRate(
            updatedTx.originalCurrency,
            effectiveMain,
            updatedTx.date,
            updatedTx.exchangeRate,
            (updatedTx.rateSource as RateSource) || 'manual'
          );
        }
      }

      const oldWasPrivate = oldSharedIds.length === 0;
      const newIsPrivate = newSharedIds.length === 0;

      if (oldWasPrivate && !newIsPrivate) {
        nextPriv = nextPriv.filter(t => t.id !== id);
        privChanged = true;
      } else if (newIsPrivate) {
        const existsInPriv = nextPriv.some(t => t.id === id);
        nextPriv = existsInPriv
          ? nextPriv.map(t => (t.id === id ? updatedTx : t))
          : [updatedTx, ...nextPriv];
        privChanged = true;
      }

      const removedSharedIds = oldSharedIds.filter(sid => !newSharedIds.includes(sid));
      for (const sid of removedSharedIds) {
        nextMap[sid] = (nextMap[sid] || []).filter(t => t.id !== id);
        touchedSharedIds.add(sid);
      }
      for (const sid of newSharedIds) {
        const perStoreTx = enrichSharedTxMetadata(updatedTx, sid, true);
        const list = nextMap[sid] || [];
        const hasItem = list.some(t => t.id === id);
        nextMap[sid] = hasItem
          ? list.map(t => (t.id === id ? perStoreTx : t))
          : [perStoreTx, ...list];
        touchedSharedIds.add(sid);
      }

      if (uid) {
        if (oldWasPrivate && !newIsPrivate) {
          operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', id)));
        }
        if (newIsPrivate) {
          operations.push(b => b.set(doc(db, 'users', uid, 'transactions', id), sanitizeTx(updatedTx)));
        }
        for (const sid of removedSharedIds) {
          operations.push(b => b.delete(doc(db, 'sharedAccounts', sid, 'transactions', id)));
        }
        for (const sid of newSharedIds) {
          const clean = sanitizeTx(enrichSharedTxMetadata(updatedTx, sid, true));
          operations.push(b => b.set(doc(db, 'sharedAccounts', sid, 'transactions', id), clean));
        }
      }
    }

    if (privChanged) {
      const sortedPriv = sortTransactionsList(nextPriv);
      privateTransactionsRef.current = sortedPriv;
      setPrivateTransactions(sortedPriv);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, sortedPriv);
    }

    if (touchedSharedIds.size > 0) {
      for (const sid of touchedSharedIds) {
        nextMap[sid] = sortTransactionsList(nextMap[sid] || []);
      }
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);
    }

    if (uid && operations.length > 0) {
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.WRITE, 'transactions/batchUpdate');
        setSyncError(`Updates saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }

    return { updatedIds, previousSnapshots };
  };

  const batchDeleteTransactions = (
    ids: string[]
  ): { deletedTxs: Transaction[]; preReopenSnapshots: Transaction[]; hadDebtReopened: boolean } => {
    const idSet = new Set(ids.filter(Boolean));
    if (idSet.size === 0) {
      return { deletedTxs: [], preReopenSnapshots: [], hadDebtReopened: false };
    }

    const existingList = transactionsRef.current.filter(t => idSet.has(t.id));
    if (existingList.length === 0) {
      return { deletedTxs: [], preReopenSnapshots: [], hadDebtReopened: false };
    }

    const deletedTxs = existingList.map(cloneTransactionSnapshot);
    const { reopenedById, personNames, reason } = computeReopenedDebtsForDeletedTxs(existingList, idSet);

    const preReopenSnapshots: Transaction[] = [];
    for (const rId of reopenedById.keys()) {
      const orig = transactionsRef.current.find(t => t.id === rId);
      if (orig) preReopenSnapshots.push(cloneTransactionSnapshot(orig));
    }

    const updatedPrivateList: Transaction[] = [];
    const updatedSharedOps: Array<{ sharedId: string; tx: Transaction }> = [];
    const deletedPrivateIds: string[] = [];
    const deletedSharedPairs: Array<{ sharedId: string; txId: string }> = [];

    for (const ex of existingList) {
      const sids = resolveTxSharedAccountIds(ex);
      if (sids.length === 0) {
        deletedPrivateIds.push(ex.id);
      } else {
        for (const sid of sids) {
          deletedSharedPairs.push({ sharedId: sid, txId: ex.id });
        }
      }
    }

    let privChanged = deletedPrivateIds.length > 0;
    const nextPriv = privateTransactionsRef.current
      .filter(t => !idSet.has(t.id))
      .map(t => {
        const reopened = reopenedById.get(t.id);
        if (reopened) {
          privChanged = true;
          updatedPrivateList.push(reopened);
          return reopened;
        }
        return t;
      });

    if (privChanged) {
      privateTransactionsRef.current = nextPriv;
      setPrivateTransactions(nextPriv);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
    }

    let sharedChanged = deletedSharedPairs.length > 0;
    const nextMap = { ...sharedTransactionsMapRef.current };
    for (const { sharedId, txId } of deletedSharedPairs) {
      nextMap[sharedId] = (nextMap[sharedId] || []).filter(t => t.id !== txId);
    }
    if (reopenedById.size > 0) {
      for (const [accId, list] of Object.entries(nextMap)) {
        nextMap[accId] = list.map(t => {
          const reopened = reopenedById.get(t.id);
          if (reopened) {
            sharedChanged = true;
            const enrichedReopened = enrichSharedTxMetadata(reopened, accId, true);
            updatedSharedOps.push({ sharedId: accId, tx: enrichedReopened });
            return enrichedReopened;
          }
          return t;
        });
      }
    }
    if (sharedChanged) {
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);
    }

    const hadDebtReopened = reopenedById.size > 0;
    if (hadDebtReopened) {
      setDebtReopenedNotice({
        id: `reopen-${Date.now()}`,
        reopenedCount: reopenedById.size,
        personNames,
        reason,
        createdAt: Date.now(),
      });
    }

    if (currentUser) {
      const uid = currentUser.uid;
      const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      for (const delId of deletedPrivateIds) {
        operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', delId)));
      }
      for (const pair of deletedSharedPairs) {
        operations.push(b => b.delete(doc(db, 'sharedAccounts', pair.sharedId, 'transactions', pair.txId)));
      }
      for (const u of updatedPrivateList) {
        operations.push(b => b.set(doc(db, 'users', uid, 'transactions', u.id), sanitizeTx(u)));
      }
      for (const { sharedId, tx } of updatedSharedOps) {
        operations.push(b => b.set(doc(db, 'sharedAccounts', sharedId, 'transactions', tx.id), sanitizeTx(tx)));
      }
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.DELETE, 'transactions/batchDelete');
        setSyncError(`Deletion registered on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }

    return { deletedTxs, preReopenSnapshots, hadDebtReopened };
  };

  const deleteTransaction = (id: string) => {
    batchDeleteTransactions([id]);
  };

  const restoreTransactionsSnapshot = (snapshot: UndoSnapshot) => {
    const removeSet = new Set((snapshot.removeIds || []).filter(Boolean));
    const restoreList = (snapshot.restoreTxs || []).map(cloneTransactionSnapshot);
    if (removeSet.size === 0 && restoreList.length === 0) return;

    const uid = currentUser?.uid;
    const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

    let nextPriv = [...privateTransactionsRef.current];
    let privChanged = false;
    const nextMap = { ...sharedTransactionsMapRef.current };
    const touchedSharedIds = new Set<string>();

    // 1. Remove newly created IDs (e.g. grouped tx created by Unite, or split/extracted children)
    for (const removeId of removeSet) {
      const currentExisting = transactionsRef.current.find(t => t.id === removeId);
      const currentSharedIds = currentExisting
        ? resolveTxSharedAccountIds(currentExisting)
        : [];
      if (nextPriv.some(t => t.id === removeId)) {
        nextPriv = nextPriv.filter(t => t.id !== removeId);
        privChanged = true;
      }
      if (uid && currentSharedIds.length === 0) {
        operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', removeId)));
      }
      for (const [sid, list] of Object.entries(nextMap)) {
        if (list.some(t => t.id === removeId)) {
          nextMap[sid] = list.filter(t => t.id !== removeId);
          touchedSharedIds.add(sid);
        }
      }
      if (uid) {
        for (const sid of currentSharedIds) {
          operations.push(b => b.delete(doc(db, 'sharedAccounts', sid, 'transactions', removeId)));
        }
      }
    }

    // 2. Restore original transactions back to their exact prior stores & fields
    for (const orig of restoreList) {
      if (removeSet.has(orig.id)) continue;
      const currentExisting = transactionsRef.current.find(t => t.id === orig.id);
      const oldSharedIds = currentExisting ? resolveTxSharedAccountIds(currentExisting) : [];
      const targetSharedIds = resolveTxSharedAccountIds(orig);

      const oldWasPrivate = Boolean(currentExisting && oldSharedIds.length === 0);
      const targetIsPrivate = targetSharedIds.length === 0;

      if (oldWasPrivate && !targetIsPrivate) {
        nextPriv = nextPriv.filter(t => t.id !== orig.id);
        privChanged = true;
        if (uid) {
          operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', orig.id)));
        }
      } else if (targetIsPrivate) {
        const cleanRestored = enrichSharedTxMetadata(orig, null, false);
        const existsPriv = nextPriv.some(t => t.id === orig.id);
        nextPriv = existsPriv
          ? nextPriv.map(t => (t.id === orig.id ? cleanRestored : t))
          : [cleanRestored, ...nextPriv];
        privChanged = true;
        if (uid) {
          operations.push(b => b.set(doc(db, 'users', uid, 'transactions', orig.id), sanitizeTx(cleanRestored)));
        }
      }

      const removedSharedIds = oldSharedIds.filter(sid => !targetSharedIds.includes(sid));
      for (const sid of removedSharedIds) {
        nextMap[sid] = (nextMap[sid] || []).filter(t => t.id !== orig.id);
        touchedSharedIds.add(sid);
        if (uid) {
          operations.push(b => b.delete(doc(db, 'sharedAccounts', sid, 'transactions', orig.id)));
        }
      }

      for (const sid of targetSharedIds) {
        const perStoreTx = enrichSharedTxMetadata(orig, sid, false);
        const list = nextMap[sid] || [];
        const hasItem = list.some(t => t.id === orig.id);
        nextMap[sid] = hasItem
          ? list.map(t => (t.id === orig.id ? perStoreTx : t))
          : [perStoreTx, ...list];
        touchedSharedIds.add(sid);
        if (uid) {
          operations.push(b => b.set(doc(db, 'sharedAccounts', sid, 'transactions', orig.id), sanitizeTx(perStoreTx)));
        }
      }
    }

    if (privChanged) {
      const sortedPriv = sortTransactionsList(nextPriv);
      privateTransactionsRef.current = sortedPriv;
      setPrivateTransactions(sortedPriv);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, sortedPriv);
    }

    if (touchedSharedIds.size > 0) {
      for (const sid of touchedSharedIds) {
        nextMap[sid] = sortTransactionsList(nextMap[sid] || []);
      }
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);
    }

    if (snapshot.clearDebtReopenedNotice) {
      setDebtReopenedNotice(null);
    }

    if (uid && operations.length > 0) {
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.WRITE, 'transactions/undo');
        setSyncError(`Undo applied on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const triggerUndo = () => {
    if (!undoNotice) return;
    const existingIds = new Set(transactionsRef.current.map(t => t.id));
    const restoredIds = (undoNotice.snapshot.restoreTxs || [])
      .map(t => t.id)
      .filter(id => !existingIds.has(id));
    if (restoredIds.length > 0) {
      if (restoredTxClearTimerRef.current) {
        window.clearTimeout(restoredTxClearTimerRef.current);
      }
      setRecentlyRestoredTxIds(restoredIds);
      restoredTxClearTimerRef.current = window.setTimeout(() => {
        setRecentlyRestoredTxIds([]);
      }, 900);
    }
    restoreTransactionsSnapshot(undoNotice.snapshot);
    setUndoNotice(null);
  };

  const uniteTransactionsIntoGroup = (payload: {
    transactionIds: string[];
    title: string;
    date: string;
    accountId: string;
    categoryId?: string;
    subcategoryId?: string;
    itemTypesByTxId?: Record<string, string | undefined>;
    tags?: string[];
    notes?: string;
    consolidateDuplicates?: boolean;
  }): {
    success: boolean;
    groupedTransaction?: Transaction;
    sourceSnapshots?: Transaction[];
    error?: string;
  } => {
    const idSet = new Set(payload.transactionIds);
    const selectedTxs = transactionsRef.current.filter(
      t => idSet.has(t.id) && t.type === 'expense' && t.varianceTag !== 'balance_adjustment'
    );
    if (selectedTxs.length < 2) {
      return {
        success: false,
        error:
          language === 'it'
            ? 'Seleziona almeno 2 spese da unire.'
            : 'Select at least 2 expenses to unite.',
      };
    }

    const flatCats = categoryGroupsRef.current.flatMap(g => g.categories);
    const subItems: TransactionSubItem[] = [];
    const collectedTags = new Set<string>(payload.tags || []);
    const noteParts: string[] = [];

    // Order selected items oldest->newest inside the grouped list (or keep intuitive receipt order)
    const orderedSources = [...selectedTxs].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
    const sourceSnapshots = orderedSources.map(cloneTransactionSnapshot);

    for (let tIdx = 0; tIdx < orderedSources.length; tIdx++) {
      const src = orderedSources[tIdx];
      if (src.tags) {
        src.tags.forEach(tg => {
          if (
            tg !== 'debt_repayment' &&
            tg !== 'repayment_extra' &&
            tg !== 'unrecovered_discount' &&
            tg !== 'balance_adjustment' &&
            tg !== 'recurring'
          ) {
            collectedTags.add(tg);
          }
        });
      }

      if (src.subItems && src.subItems.length > 0) {
        const hasPerSubOwed = txHasPerSubItemOwed(src);
        const totalSubAmt = src.subItems.reduce((s, item) => s + Math.max(0, Number(item.amount) || 0), 0);
        const parentOwed = !hasPerSubOwed && src.owedByPersonId
          ? round2(Math.min(Math.max(0, Number(src.amount) || 0), Math.max(0, Number(src.owedAmount !== undefined ? src.owedAmount : src.amount) || 0)))
          : 0;

        let propOwedByIdx: Array<number | undefined> | null = null;
        if (!hasPerSubOwed && src.owedByPersonId) {
          propOwedByIdx = src.subItems.map(item =>
            totalSubAmt > 0 && parentOwed > 0
              ? round2((Math.max(0, Number(item.amount) || 0) / totalSubAmt) * parentOwed)
              : 0
          );
          if (parentOwed > 0 && propOwedByIdx.length > 0) {
            const sumOwed = round2(propOwedByIdx.reduce<number>((s, v) => s + (v || 0), 0));
            const diff = round2(parentOwed - sumOwed);
            if (Math.abs(diff) > 0.0001) {
              let maxIdx = 0;
              for (let i = 1; i < src.subItems.length; i++) {
                if ((Number(src.subItems[i].amount) || 0) > (Number(src.subItems[maxIdx].amount) || 0)) {
                  maxIdx = i;
                }
              }
              propOwedByIdx[maxIdx] = round2(
                Math.min(
                  Math.max(0, Number(src.subItems[maxIdx].amount) || 0),
                  Math.max(0, (propOwedByIdx[maxIdx] || 0) + diff)
                )
              );
            }
          }
        }

        src.subItems.forEach((existingSub, sIdx) => {
          const propOwed = propOwedByIdx ? propOwedByIdx[sIdx] : undefined;
          subItems.push({
            ...existingSub,
            id: `sub-${Date.now()}-${tIdx}-${sIdx}`.replace(/[^a-zA-Z0-9_-]/g, ''),
            categoryId: existingSub.categoryId || src.categoryId,
            subcategoryId: existingSub.categoryId ? existingSub.subcategoryId : existingSub.subcategoryId || src.subcategoryId,
            categorySnapshot: existingSub.categorySnapshot || src.categorySnapshot,
            subcategorySnapshot: existingSub.subcategorySnapshot || src.subcategorySnapshot,
            owedByPersonId: existingSub.owedByPersonId || (!hasPerSubOwed ? src.owedByPersonId : undefined),
            owedAmount: existingSub.owedByPersonId
              ? existingSub.owedAmount
              : propOwed,
            isSettled: existingSub.owedByPersonId ? existingSub.isSettled : src.isSettled,
            settledAt: existingSub.owedByPersonId ? existingSub.settledAt : src.settledAt,
            settledRepaymentId: existingSub.owedByPersonId ? existingSub.settledRepaymentId : src.settledRepaymentId,
            owedByPersonSnapshot: existingSub.owedByPersonSnapshot || (!hasPerSubOwed ? src.owedByPersonSnapshot : undefined),
            originalDate: existingSub.originalDate || src.date,
          });
        });
      } else {
        const srcCat = flatCats.find(c => c.id === src.categoryId);
        const itemLabel = (
          src.note?.trim() ||
          (srcCat ? getLocalizedCategoryName(srcCat.id, srcCat.name, language) : '') ||
          (language === 'it' ? `Voce ${tIdx + 1}` : `Item ${tIdx + 1}`)
        ).slice(0, 150);
        const resolvedItemType = normalizeItemType(
          payload.itemTypesByTxId?.[src.id] ?? inferSubItemType(itemLabel)
        );
        const owedPersonObj = src.owedByPersonId
          ? peopleRef.current.find(p => p.id === src.owedByPersonId)
          : undefined;
        subItems.push({
          id: `sub-${Date.now()}-${tIdx}-${Math.random().toString(36).substring(2, 5)}`.replace(
            /[^a-zA-Z0-9_-]/g,
            ''
          ),
          name: itemLabel,
          amount: round2(Number(src.amount) || 0),
          ...(typeof src.originalAmount === 'number' ? { originalAmount: round2(src.originalAmount) } : {}),
          ...(resolvedItemType ? { itemType: resolvedItemType } : {}),
          ...(src.categoryId ? { categoryId: src.categoryId } : {}),
          ...(src.subcategoryId ? { subcategoryId: src.subcategoryId } : {}),
          ...(src.categorySnapshot ? { categorySnapshot: src.categorySnapshot } : {}),
          ...(src.subcategorySnapshot ? { subcategorySnapshot: src.subcategorySnapshot } : {}),
          ...(src.owedByPersonId
            ? {
                owedByPersonId: src.owedByPersonId,
                owedAmount: round2(
                  Math.min(
                    Number(src.amount) || 0,
                    Number(src.owedAmount !== undefined ? src.owedAmount : src.amount) || 0
                  )
                ),
                ...(typeof src.originalOwedAmount === 'number'
                  ? { originalOwedAmount: round2(src.originalOwedAmount) }
                  : {}),
                isSettled: Boolean(src.isSettled),
                ...(src.settledAt ? { settledAt: src.settledAt } : {}),
                ...(src.settledRepaymentId ? { settledRepaymentId: src.settledRepaymentId } : {}),
                ...(owedPersonObj
                  ? {
                      owedByPersonSnapshot: {
                        id: owedPersonObj.id,
                        name: owedPersonObj.name,
                        emoji: owedPersonObj.emoji || '👤',
                      },
                    }
                  : src.owedByPersonSnapshot
                  ? { owedByPersonSnapshot: src.owedByPersonSnapshot }
                  : {}),
              }
            : {}),
          originalDate: src.date,
          ...(src.notes ? { notes: src.notes.slice(0, 500) } : {}),
          ...(src.tags && src.tags.length > 0 ? { tags: src.tags } : {}),
        });
      }
    }

    const finalSubItems =
      payload.consolidateDuplicates !== false
        ? consolidateDuplicateSubItems(subItems)
        : subItems;

    if (finalSubItems.length > 80) {
      return {
        success: false,
        error:
          language === 'it'
            ? 'Massimo 80 sotto-voci consentite per una spesa multipla.'
            : 'Maximum 80 sub-items allowed in a grouped expense.',
      };
    }

    if (payload.notes?.trim()) {
      noteParts.push(payload.notes.trim());
    }

    const totalAmount = round2(finalSubItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
    const chosenCatId = payload.categoryId || orderedSources[0]?.categoryId || 'cat-sort-later';
    const parentGroup = categoryGroupsRef.current.find(g => g.categories.some(c => c.id === chosenCatId));
    const nowIso = new Date().toISOString();

    const rawGroupedTx: Transaction = {
      id: `tx-${Date.now()}-grp-${Math.random().toString(36).substring(2, 6)}`,
      type: 'expense',
      amount: totalAmount,
      mainCurrency,
      accountId: payload.accountId,
      date: payload.date,
      note:
        payload.title.trim().slice(0, 255) ||
        (language === 'it' ? 'Spesa multipla' : 'Grouped Expense'),
      isNoteCustom: true,
      ...(noteParts.length > 0 ? { notes: noteParts.join('\n').slice(0, 2000) } : {}),
      categoryId: chosenCatId,
      subcategoryId: payload.subcategoryId || undefined,
      groupId: parentGroup?.id || orderedSources[0]?.groupId,
      ...(collectedTags.size > 0 ? { tags: Array.from(collectedTags) } : {}),
      subItems: finalSubItems,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const targetSharedIds = resolveTxSharedAccountIds(rawGroupedTx);
    const groupedTx = enrichSharedTxMetadata(rawGroupedTx, targetSharedIds[0] ?? null, false);

    // Update private store atomically (remove source txs that were private, add groupedTx if private)
    const deletedPrivateIds = new Set<string>();
    const deletedSharedPairs: Array<{ sharedId: string; txId: string }> = [];
    for (const src of orderedSources) {
      const sids = resolveTxSharedAccountIds(src);
      if (sids.length === 0) {
        deletedPrivateIds.add(src.id);
      } else {
        for (const sid of sids) {
          deletedSharedPairs.push({ sharedId: sid, txId: src.id });
        }
      }
    }

    const nextPrivBase = privateTransactionsRef.current.filter(t => !deletedPrivateIds.has(t.id));
    const nextPriv =
      targetSharedIds.length === 0
        ? sortTransactionsList([groupedTx, ...nextPrivBase])
        : sortTransactionsList(nextPrivBase);

    if (deletedPrivateIds.size > 0 || targetSharedIds.length === 0) {
      privateTransactionsRef.current = nextPriv;
      setPrivateTransactions(nextPriv);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
    }

    if (deletedSharedPairs.length > 0 || targetSharedIds.length > 0) {
      const nextMap = { ...sharedTransactionsMapRef.current };
      for (const pair of deletedSharedPairs) {
        nextMap[pair.sharedId] = (nextMap[pair.sharedId] || []).filter(t => t.id !== pair.txId);
      }
      for (const sid of targetSharedIds) {
        const perStoreTx = enrichSharedTxMetadata(groupedTx, sid, false);
        nextMap[sid] = sortTransactionsList([
          perStoreTx,
          ...(nextMap[sid] || []).filter(t => t.id !== groupedTx.id),
        ]);
      }
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);
    }

    if (currentUser) {
      const uid = currentUser.uid;
      const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      for (const delId of deletedPrivateIds) {
        operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', delId)));
      }
      for (const pair of deletedSharedPairs) {
        operations.push(b => b.delete(doc(db, 'sharedAccounts', pair.sharedId, 'transactions', pair.txId)));
      }
      if (targetSharedIds.length === 0) {
        operations.push(b => b.set(doc(db, 'users', uid, 'transactions', groupedTx.id), sanitizeTx(groupedTx)));
      } else {
        for (const sid of targetSharedIds) {
          const clean = sanitizeTx(enrichSharedTxMetadata(groupedTx, sid, false));
          operations.push(b => b.set(doc(db, 'sharedAccounts', sid, 'transactions', groupedTx.id), clean));
        }
      }
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.WRITE, `transactions/${groupedTx.id}`);
        setSyncError(`Grouped expense saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }

    return { success: true, groupedTransaction: groupedTx, sourceSnapshots };
  };

  const splitGroupedTransaction = (
    transactionId: string
  ): {
    success: boolean;
    createdTransactions?: Transaction[];
    previousTransaction?: Transaction;
    error?: string;
  } => {
    const existing = transactionsRef.current.find(t => t.id === transactionId);
    if (!existing || !existing.subItems || existing.subItems.length === 0) {
      return {
        success: false,
        error:
          language === 'it'
            ? 'Nessuna sotto-voce da separare.'
            : 'No sub-items to split.',
      };
    }
    const previousTransaction = cloneTransactionSnapshot(existing);

    const oldSharedIds = resolveTxSharedAccountIds(existing);
    const hasPerSubOwed = txHasPerSubItemOwed(existing);
    const totalSubAmt = existing.subItems.reduce((s, item) => s + Math.max(0, Number(item.amount) || 0), 0);
    const parentOwed = !hasPerSubOwed && existing.owedByPersonId
      ? round2(Math.min(Math.max(0, Number(existing.amount) || 0), Math.max(0, Number(existing.owedAmount !== undefined ? existing.owedAmount : existing.amount) || 0)))
      : 0;
    const baseCurr = existing.mainCurrency || mainCurrency;
    const isTxForeign = Boolean(existing.originalCurrency && existing.originalCurrency !== baseCurr);
    const txRate = existing.exchangeRate && existing.exchangeRate > 0 ? existing.exchangeRate : 1;

    let propOwedByIdx: Array<number | undefined> | null = null;
    if (!hasPerSubOwed && existing.owedByPersonId) {
      propOwedByIdx = existing.subItems.map(item =>
        totalSubAmt > 0 && parentOwed > 0
          ? round2((Math.max(0, Number(item.amount) || 0) / totalSubAmt) * parentOwed)
          : 0
      );
      if (parentOwed > 0 && propOwedByIdx.length > 0) {
        const sumOwed = round2(propOwedByIdx.reduce<number>((s, v) => s + (v || 0), 0));
        const diff = round2(parentOwed - sumOwed);
        if (Math.abs(diff) > 0.0001) {
          let maxIdx = 0;
          for (let i = 1; i < existing.subItems.length; i++) {
            if ((Number(existing.subItems[i].amount) || 0) > (Number(existing.subItems[maxIdx].amount) || 0)) {
              maxIdx = i;
            }
          }
          propOwedByIdx[maxIdx] = round2(
            Math.min(
              Math.max(0, Number(existing.subItems[maxIdx].amount) || 0),
              Math.max(0, (propOwedByIdx[maxIdx] || 0) + diff)
            )
          );
        }
      }
    }

    const nowIso = new Date().toISOString();

    const created: Transaction[] = existing.subItems.map((sub, idx) => {
      const catId = sub.categoryId || existing.categoryId;
      const parentGroup = categoryGroupsRef.current.find(g => g.categories.some(c => c.id === catId));
      const owedPerson = sub.owedByPersonId || (!hasPerSubOwed ? existing.owedByPersonId : undefined);
      const owedAmt = sub.owedByPersonId
        ? getSubItemOwedAmount(sub)
        : propOwedByIdx
        ? propOwedByIdx[idx]
        : undefined;
      const subMainAmt = round2(Math.max(0, Number(sub.amount) || 0));
      const subOrigAmt = isTxForeign
        ? typeof sub.originalAmount === 'number'
          ? round2(sub.originalAmount)
          : round2(subMainAmt / txRate)
        : undefined;
      const subOrigOwed =
        isTxForeign && owedPerson && owedAmt !== undefined
          ? typeof sub.originalOwedAmount === 'number'
            ? round2(sub.originalOwedAmount)
            : round2(owedAmt / txRate)
          : undefined;

      const rawTx: Transaction = {
        id: `tx-${Date.now()}-spl-${idx}-${Math.random().toString(36).substring(2, 5)}`,
        type: 'expense',
        amount: subMainAmt,
        mainCurrency: baseCurr,
        ...(isTxForeign
          ? {
              originalCurrency: existing.originalCurrency,
              originalAmount: subOrigAmt,
              exchangeRate: txRate,
              rateSource: existing.rateSource,
              isRateUnconfirmed: existing.isRateUnconfirmed,
            }
          : {}),
        date: sub.originalDate || existing.date,
        accountId: existing.accountId,
        categoryId: catId,
        subcategoryId: sub.categoryId ? sub.subcategoryId : sub.subcategoryId || existing.subcategoryId,
        groupId: parentGroup?.id || existing.groupId,
        note: sub.name,
        isNoteCustom: true,
        ...(sub.notes ? { notes: sub.notes } : {}),
        ...(sub.tags && sub.tags.length > 0
          ? { tags: sub.tags }
          : existing.tags && existing.tags.length > 0
          ? { tags: existing.tags }
          : {}),
        ...(existing.location ? { location: existing.location } : {}),
        ...(owedPerson
          ? {
              owedByPersonId: owedPerson,
              owedAmount: owedAmt,
              ...(typeof subOrigOwed === 'number' ? { originalOwedAmount: subOrigOwed } : {}),
              isSettled: sub.owedByPersonId ? Boolean(sub.isSettled) : Boolean(existing.isSettled),
              ...(sub.owedByPersonId
                ? {
                    ...(sub.settledAt ? { settledAt: sub.settledAt } : {}),
                    ...(sub.settledRepaymentId ? { settledRepaymentId: sub.settledRepaymentId } : {}),
                  }
                : {
                    ...(existing.settledAt ? { settledAt: existing.settledAt } : {}),
                    ...(existing.settledRepaymentId ? { settledRepaymentId: existing.settledRepaymentId } : {}),
                  }),
            }
          : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      return enrichSharedTxMetadata(rawTx, oldSharedIds[0] ?? null, false);
    });

    if (oldSharedIds.length === 0) {
      const nextPriv = sortTransactionsList([
        ...created,
        ...privateTransactionsRef.current.filter(t => t.id !== transactionId),
      ]);
      privateTransactionsRef.current = nextPriv;
      setPrivateTransactions(nextPriv);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
    } else {
      const nextMap = { ...sharedTransactionsMapRef.current };
      for (const sid of oldSharedIds) {
        const enrichedForSid = created.map(c => enrichSharedTxMetadata(c, sid, false));
        nextMap[sid] = sortTransactionsList([
          ...enrichedForSid,
          ...(nextMap[sid] || []).filter(t => t.id !== transactionId),
        ]);
      }
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);
    }

    if (currentUser) {
      const uid = currentUser.uid;
      const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      if (oldSharedIds.length === 0) {
        operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', transactionId)));
        for (const c of created) {
          operations.push(b => b.set(doc(db, 'users', uid, 'transactions', c.id), sanitizeTx(c)));
        }
      } else {
        for (const sid of oldSharedIds) {
          operations.push(b => b.delete(doc(db, 'sharedAccounts', sid, 'transactions', transactionId)));
          for (const c of created) {
            operations.push(b =>
              b.set(
                doc(db, 'sharedAccounts', sid, 'transactions', c.id),
                sanitizeTx(enrichSharedTxMetadata(c, sid, false))
              )
            );
          }
        }
      }
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.WRITE, `transactions/${transactionId}`);
        setSyncError(`Split saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }

    return { success: true, createdTransactions: created, previousTransaction };
  };

  const extractSubItemFromGroup = (
    transactionId: string,
    subItemId: string
  ): {
    success: boolean;
    extractedTransaction?: Transaction;
    updatedGroupTransaction?: Transaction;
    previousTransaction?: Transaction;
    unwrapped?: boolean;
    error?: string;
  } => {
    const existing = transactionsRef.current.find(t => t.id === transactionId);
    if (!existing || !existing.subItems || existing.subItems.length === 0) {
      return {
        success: false,
        error:
          language === 'it'
            ? 'Nessuna sotto-voce trovata da estrarre.'
            : 'No sub-items found to extract.',
      };
    }

    const targetIdx = existing.subItems.findIndex(s => s.id === subItemId);
    if (targetIdx === -1) {
      return {
        success: false,
        error:
          language === 'it'
            ? 'Sotto-voce selezionata non trovata.'
            : 'Selected sub-item was not found.',
      };
    }
    const previousTransaction = cloneTransactionSnapshot(existing);

    const oldSharedIds = resolveTxSharedAccountIds(existing);
    const hasPerSubOwed = txHasPerSubItemOwed(existing);
    const totalSubAmt = existing.subItems.reduce(
      (s, item) => s + Math.max(0, Number(item.amount) || 0),
      0
    );
    const parentOwed =
      !hasPerSubOwed && existing.owedByPersonId
        ? round2(
            Math.min(
              Math.max(0, Number(existing.amount) || 0),
              Math.max(
                0,
                Number(existing.owedAmount !== undefined ? existing.owedAmount : existing.amount) || 0
              )
            )
          )
        : 0;
    const baseCurr = existing.mainCurrency || mainCurrency;
    const isTxForeign = Boolean(existing.originalCurrency && existing.originalCurrency !== baseCurr);
    const txRate = existing.exchangeRate && existing.exchangeRate > 0 ? existing.exchangeRate : 1;

    let propOwedByIdx: Array<number | undefined> | null = null;
    if (!hasPerSubOwed && existing.owedByPersonId) {
      propOwedByIdx = existing.subItems.map(item =>
        totalSubAmt > 0 && parentOwed > 0
          ? round2((Math.max(0, Number(item.amount) || 0) / totalSubAmt) * parentOwed)
          : 0
      );
      if (parentOwed > 0 && propOwedByIdx.length > 0) {
        const sumOwed = round2(propOwedByIdx.reduce<number>((s, v) => s + (v || 0), 0));
        const diff = round2(parentOwed - sumOwed);
        if (Math.abs(diff) > 0.0001) {
          let maxIdx = 0;
          for (let i = 1; i < existing.subItems.length; i++) {
            if ((Number(existing.subItems[i].amount) || 0) > (Number(existing.subItems[maxIdx].amount) || 0)) {
              maxIdx = i;
            }
          }
          propOwedByIdx[maxIdx] = round2(
            Math.min(
              Math.max(0, Number(existing.subItems[maxIdx].amount) || 0),
              Math.max(0, (propOwedByIdx[maxIdx] || 0) + diff)
            )
          );
        }
      }
    }

    const nowIso = new Date().toISOString();

    const buildStandaloneFromSub = (sub: TransactionSubItem, idx: number, suffix: string): Transaction => {
      const catId = sub.categoryId || existing.categoryId;
      const parentGroup = categoryGroupsRef.current.find(g => g.categories.some(c => c.id === catId));
      const owedPerson = sub.owedByPersonId || (!hasPerSubOwed ? existing.owedByPersonId : undefined);
      const owedAmt = sub.owedByPersonId
        ? getSubItemOwedAmount(sub)
        : propOwedByIdx
        ? propOwedByIdx[idx]
        : undefined;
      const subMainAmt = round2(Math.max(0, Number(sub.amount) || 0));
      const subOrigAmt = isTxForeign
        ? typeof sub.originalAmount === 'number'
          ? round2(sub.originalAmount)
          : round2(subMainAmt / txRate)
        : undefined;
      const subOrigOwed =
        isTxForeign && owedPerson && owedAmt !== undefined
          ? typeof sub.originalOwedAmount === 'number'
            ? round2(sub.originalOwedAmount)
            : round2(owedAmt / txRate)
          : undefined;
      const qtySuffix = sub.quantity && sub.quantity > 1 ? ` ×${sub.quantity}` : '';

      const rawTx: Transaction = {
        id: `tx-${Date.now()}-${suffix}-${Math.random().toString(36).substring(2, 5)}`,
        type: 'expense',
        amount: subMainAmt,
        mainCurrency: baseCurr,
        ...(isTxForeign
          ? {
              originalCurrency: existing.originalCurrency,
              originalAmount: subOrigAmt,
              exchangeRate: txRate,
              rateSource: existing.rateSource,
              isRateUnconfirmed: existing.isRateUnconfirmed,
            }
          : {}),
        date: sub.originalDate || existing.date,
        accountId: existing.accountId,
        categoryId: catId,
        subcategoryId: sub.categoryId ? sub.subcategoryId : sub.subcategoryId || existing.subcategoryId,
        groupId: parentGroup?.id || existing.groupId,
        note: `${sub.name}${qtySuffix}`.slice(0, 255),
        isNoteCustom: true,
        ...(sub.notes ? { notes: sub.notes } : {}),
        ...(sub.tags && sub.tags.length > 0
          ? { tags: sub.tags }
          : existing.tags && existing.tags.length > 0
          ? { tags: existing.tags }
          : {}),
        ...(existing.location ? { location: existing.location } : {}),
        ...(owedPerson
          ? {
              owedByPersonId: owedPerson,
              owedAmount: owedAmt,
              ...(typeof subOrigOwed === 'number' ? { originalOwedAmount: subOrigOwed } : {}),
              isSettled: sub.owedByPersonId ? Boolean(sub.isSettled) : Boolean(existing.isSettled),
              ...(sub.owedByPersonId
                ? {
                    ...(sub.settledAt ? { settledAt: sub.settledAt } : {}),
                    ...(sub.settledRepaymentId ? { settledRepaymentId: sub.settledRepaymentId } : {}),
                  }
                : {
                    ...(existing.settledAt ? { settledAt: existing.settledAt } : {}),
                    ...(existing.settledRepaymentId ? { settledRepaymentId: existing.settledRepaymentId } : {}),
                  }),
            }
          : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      return enrichSharedTxMetadata(rawTx, oldSharedIds[0] ?? null, false);
    };

    const targetSub = existing.subItems[targetIdx];
    const extractedTx = buildStandaloneFromSub(targetSub, targetIdx, 'ext');
    const remainingEntries = existing.subItems
      .map((sub, idx) => ({ sub, idx }))
      .filter(({ idx }) => idx !== targetIdx);

    // If <= 1 sub-item remains, unwrap the last item into a normal standalone expense
    if (remainingEntries.length <= 1) {
      const unwrappedLastTx =
        remainingEntries.length === 1
          ? buildStandaloneFromSub(remainingEntries[0].sub, remainingEntries[0].idx, 'unw')
          : undefined;
      const replacements = [extractedTx, ...(unwrappedLastTx ? [unwrappedLastTx] : [])];

      if (oldSharedIds.length === 0) {
        const nextPriv = sortTransactionsList([
          ...replacements,
          ...privateTransactionsRef.current.filter(t => t.id !== transactionId),
        ]);
        privateTransactionsRef.current = nextPriv;
        setPrivateTransactions(nextPriv);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
      } else {
        const nextMap = { ...sharedTransactionsMapRef.current };
        for (const sid of oldSharedIds) {
          const enrichedForSid = replacements.map(r => enrichSharedTxMetadata(r, sid, false));
          nextMap[sid] = sortTransactionsList([
            ...enrichedForSid,
            ...(nextMap[sid] || []).filter(t => t.id !== transactionId),
          ]);
        }
        sharedTransactionsMapRef.current = nextMap;
        setSharedTransactionsMap(nextMap);
      }

      if (currentUser) {
        const uid = currentUser.uid;
        const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
        if (oldSharedIds.length === 0) {
          operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', transactionId)));
          for (const r of replacements) {
            operations.push(b => b.set(doc(db, 'users', uid, 'transactions', r.id), sanitizeTx(r)));
          }
        } else {
          for (const sid of oldSharedIds) {
            operations.push(b => b.delete(doc(db, 'sharedAccounts', sid, 'transactions', transactionId)));
            for (const r of replacements) {
              operations.push(b =>
                b.set(
                  doc(db, 'sharedAccounts', sid, 'transactions', r.id),
                  sanitizeTx(enrichSharedTxMetadata(r, sid, false))
                )
              );
            }
          }
        }
        commitBatchesInChunks(operations, 400).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.WRITE, `transactions/${transactionId}`);
          setSyncError(`Extracted & unwrapped on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }

      return {
        success: true,
        extractedTransaction: extractedTx,
        updatedGroupTransaction: unwrappedLastTx,
        previousTransaction,
        unwrapped: true,
      };
    }

    // >= 2 items remain in the group: keep grouped expense with updated totals
    const remainingSubs = remainingEntries.map(e => e.sub);
    const remainingMainAmount = round2(
      remainingSubs.reduce((s, item) => s + Math.max(0, Number(item.amount) || 0), 0)
    );
    const remainingOrigAmount = isTxForeign
      ? round2(
          remainingSubs.reduce(
            (s, item) =>
              s +
              (typeof item.originalAmount === 'number'
                ? item.originalAmount
                : round2((Number(item.amount) || 0) / txRate)),
            0
          )
        )
      : undefined;

    let remainingParentOwed: number | undefined;
    let remainingParentOrigOwed: number | undefined;
    if (!hasPerSubOwed && existing.owedByPersonId) {
      remainingParentOwed = round2(
        Math.min(
          remainingMainAmount,
          remainingEntries.reduce((s, { idx }) => s + (propOwedByIdx?.[idx] || 0), 0)
        )
      );
      if (isTxForeign && remainingParentOwed !== undefined) {
        remainingParentOrigOwed = round2(remainingParentOwed / txRate);
      }
    }

    const updatedGroupRaw: Transaction = {
      ...existing,
      amount: remainingMainAmount,
      ...(isTxForeign && remainingOrigAmount !== undefined ? { originalAmount: remainingOrigAmount } : {}),
      ...(remainingParentOwed !== undefined ? { owedAmount: remainingParentOwed } : {}),
      ...(remainingParentOrigOwed !== undefined ? { originalOwedAmount: remainingParentOrigOwed } : {}),
      subItems: normalizeSubItemsInput(remainingSubs, existing.type),
      updatedAt: nowIso,
    };
    const updatedGroupTx = enrichSharedTxMetadata(updatedGroupRaw, oldSharedIds[0] ?? null, false);

    if (oldSharedIds.length === 0) {
      const nextPriv = sortTransactionsList([
        extractedTx,
        updatedGroupTx,
        ...privateTransactionsRef.current.filter(t => t.id !== transactionId),
      ]);
      privateTransactionsRef.current = nextPriv;
      setPrivateTransactions(nextPriv);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
    } else {
      const nextMap = { ...sharedTransactionsMapRef.current };
      for (const sid of oldSharedIds) {
        const enrichedExt = enrichSharedTxMetadata(extractedTx, sid, false);
        const enrichedGrp = enrichSharedTxMetadata(updatedGroupTx, sid, false);
        nextMap[sid] = sortTransactionsList([
          enrichedExt,
          enrichedGrp,
          ...(nextMap[sid] || []).filter(t => t.id !== transactionId),
        ]);
      }
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);
    }

    if (currentUser) {
      const uid = currentUser.uid;
      const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      if (oldSharedIds.length === 0) {
        operations.push(b =>
          b.set(doc(db, 'users', uid, 'transactions', transactionId), sanitizeTx(updatedGroupTx))
        );
        operations.push(b =>
          b.set(doc(db, 'users', uid, 'transactions', extractedTx.id), sanitizeTx(extractedTx))
        );
      } else {
        for (const sid of oldSharedIds) {
          operations.push(b =>
            b.set(
              doc(db, 'sharedAccounts', sid, 'transactions', transactionId),
              sanitizeTx(enrichSharedTxMetadata(updatedGroupTx, sid, false))
            )
          );
          operations.push(b =>
            b.set(
              doc(db, 'sharedAccounts', sid, 'transactions', extractedTx.id),
              sanitizeTx(enrichSharedTxMetadata(extractedTx, sid, false))
            )
          );
        }
      }
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.WRITE, `transactions/${transactionId}`);
        setSyncError(`Extracted on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }

    return {
      success: true,
      extractedTransaction: extractedTx,
      updatedGroupTransaction: updatedGroupTx,
      previousTransaction,
      unwrapped: false,
    };
  };

  const transferFunds = ({
    id,
    fromAccountId,
    toAccountId,
    amount,
    receivedAmount,
    conversionDifference,
    note,
    isNoteCustom,
    date,
    tags: txTags,
    occasionGroupId,
  }: TransferPayload) => {
    const cleanSent = round2(Number(amount) || 0);
    const hasCustomReceived =
      typeof receivedAmount === 'number' &&
      isFinite(receivedAmount) &&
      receivedAmount >= 0 &&
      Math.abs(receivedAmount - cleanSent) > 0.0001;
    const cleanReceived = hasCustomReceived ? round2(receivedAmount!) : undefined;
    const computedDiff = hasCustomReceived
      ? round2(conversionDifference ?? (cleanSent - cleanReceived!))
      : undefined;

    const baseTx: Transaction = {
      id: id || `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      type: 'transfer',
      amount: cleanSent,
      mainCurrency,
      ...(hasCustomReceived ? { receivedAmount: cleanReceived, conversionDifference: computedDiff } : {}),
      accountId: fromAccountId,
      toAccountId,
      date,
      note: note || 'Transfer',
      isNoteCustom: Boolean(isNoteCustom),
      ...(txTags && txTags.length > 0 ? { tags: txTags } : {}),
      ...(occasionGroupId ? { occasionGroupId } : {}),
      createdAt: new Date().toISOString(),
    };

    const targetSharedIds = resolveTxSharedAccountIds(baseTx);
    const newTx = enrichSharedTxMetadata(baseTx, targetSharedIds[0] ?? null, false);

    if (targetSharedIds.length > 0) {
      const nextMap = { ...sharedTransactionsMapRef.current };
      for (const sid of targetSharedIds) {
        const perStoreTx = enrichSharedTxMetadata(newTx, sid, false);
        nextMap[sid] = sortTransactionsList([
          perStoreTx,
          ...(nextMap[sid] || []).filter(t => t.id !== newTx.id),
        ]);
      }
      sharedTransactionsMapRef.current = nextMap;
      setSharedTransactionsMap(nextMap);

      if (currentUser) {
        const ops = targetSharedIds.map(sid => {
          const clean = sanitizeTx(enrichSharedTxMetadata(newTx, sid, false));
          return (b: ReturnType<typeof writeBatch>) =>
            b.set(doc(db, 'sharedAccounts', sid, 'transactions', newTx.id), clean);
        });
        commitBatchesInChunks(ops, 400).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.CREATE, `sharedAccounts/${targetSharedIds[0]}/transactions/${newTx.id}`);
          setSyncError(`Shared transfer saved on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
      return;
    }

    const next = sortTransactionsList([newTx, ...privateTransactionsRef.current]);
    privateTransactionsRef.current = next;
    setPrivateTransactions(next);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeTx(newTx);
      setDoc(doc(db, 'users', currentUser.uid, 'transactions', newTx.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/transactions/${newTx.id}`);
        setSyncError(`Transfer saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  // Silent Automated Background Catch-Up Engine
  const isCatchUpRunningRef = useRef(false);

  const triggerSilentRecurringCatchUp = () => {
    if (isCatchUpRunningRef.current) return;
    isCatchUpRunningRef.current = true;

    try {
      const currentTodayStr = formatDate(new Date());
      const currentRules = recurringMovementsRef.current;
      const currentTxs = transactionsRef.current;

      const newTransactionsToPost: Transaction[] = [];
      const updatedRules: RecurringMovement[] = [];
      const existingTxIds = new Set(currentTxs.map(t => t.id));

      for (const rule of currentRules) {
        if (!rule.isActive) continue;

        // Collect all due dates up to todayStr that haven't been generated yet
        const dueDates = getPastDueDates(rule, currentTodayStr);
        if (dueDates.length === 0) continue;

        let latestDueDate = rule.lastGeneratedDate || '';
        for (const dueDate of dueDates) {
          const newTx = createTransactionFromRecurring(rule, dueDate);
          // Prevent duplicates if already present
          if (!existingTxIds.has(newTx.id)) {
            newTransactionsToPost.push(newTx);
            existingTxIds.add(newTx.id);
          }
          if (!latestDueDate || dueDate > latestDueDate) {
            latestDueDate = dueDate;
          }
        }

        if (latestDueDate) {
          const nextDue = computeNextDueDate(rule, latestDueDate);
          const hasExpired = rule.endDate && nextDue > rule.endDate;
          updatedRules.push({
            ...rule,
            lastGeneratedDate: latestDueDate,
            nextDueDate: nextDue,
            isActive: hasExpired ? false : rule.isActive,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      if (newTransactionsToPost.length > 0) {
        const sharedPosts: Array<{ sharedId: string; tx: Transaction }> = [];
        const privatePosts: Transaction[] = [];

        for (const rawTx of newTransactionsToPost) {
          const sids = resolveTxSharedAccountIds(rawTx);
          if (sids.length > 0) {
            for (const sid of sids) {
              sharedPosts.push({ sharedId: sid, tx: enrichSharedTxMetadata(rawTx, sid, false) });
            }
          } else {
            privatePosts.push(enrichSharedTxMetadata(rawTx, null, false));
          }
        }

        if (privatePosts.length > 0) {
          const nextPriv = sortTransactionsList([...privatePosts, ...privateTransactionsRef.current]);
          privateTransactionsRef.current = nextPriv;
          setPrivateTransactions(nextPriv);
          saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
        }

        if (sharedPosts.length > 0) {
          const nextMap = { ...sharedTransactionsMapRef.current };
          for (const item of sharedPosts) {
            nextMap[item.sharedId] = sortTransactionsList([
              item.tx,
              ...(nextMap[item.sharedId] || []).filter(t => t.id !== item.tx.id),
            ]);
          }
          sharedTransactionsMapRef.current = nextMap;
          setSharedTransactionsMap(nextMap);
        }

        if (currentUser) {
          const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          for (const tx of privatePosts) {
            operations.push(b => b.set(doc(db, 'users', currentUser.uid, 'transactions', tx.id), sanitizeTx(tx)));
          }
          for (const item of sharedPosts) {
            operations.push(b =>
              b.set(doc(db, 'sharedAccounts', item.sharedId, 'transactions', item.tx.id), sanitizeTx(item.tx))
            );
          }
          commitBatchesInChunks(operations, 400).catch(err => {
            console.warn('Silent recurring transactions batch write error:', err);
          });
        }
      }

      if (updatedRules.length > 0) {
        const nextRules = currentRules.map(r => {
          const found = updatedRules.find(u => u.id === r.id);
          return found || r;
        });
        recurringMovementsRef.current = nextRules;
        setRecurringMovements(nextRules);
        saveScopedData(STORAGE_KEYS.RECURRING, currentUser ? currentUser.uid : null, nextRules);

        if (currentUser) {
          const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          for (const rule of updatedRules) {
            operations.push(b => b.set(doc(db, 'users', currentUser.uid, 'recurringMovements', rule.id), sanitizeRecurringMovement(rule)));
          }
          commitBatchesInChunks(operations, 400).catch(err => {
            console.warn('Silent recurring rules batch update error:', err);
          });
        }
      }
    } catch (err) {
      console.warn('Error during silent recurring movements catch-up:', err);
    } finally {
      isCatchUpRunningRef.current = false;
    }
  };

  // Periodically check and catch up recurring movements on app launch, focus, online, and every 10 min
  useEffect(() => {
    const timer = setTimeout(() => {
      triggerSilentRecurringCatchUp();
    }, 500);

    const interval = setInterval(() => {
      triggerSilentRecurringCatchUp();
    }, 10 * 60 * 1000);

    const handleFocusOrOnline = () => {
      triggerSilentRecurringCatchUp();
    };

    window.addEventListener('focus', handleFocusOrOnline);
    window.addEventListener('online', handleFocusOrOnline);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('focus', handleFocusOrOnline);
      window.removeEventListener('online', handleFocusOrOnline);
    };
  }, [currentUser]);

  // Recurring Movement Actions
  const addRecurringMovement = (ruleData: Omit<RecurringMovement, 'id' | 'createdAt'> & { id?: string; createdAt?: string }) => {
    const newRule: RecurringMovement = {
      ...ruleData,
      id: ruleData.id || `rec-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: ruleData.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const next = [newRule, ...recurringMovements];
    recurringMovementsRef.current = next;
    setRecurringMovements(next);
    saveScopedData(STORAGE_KEYS.RECURRING, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeRecurringMovement(newRule);
      setDoc(doc(db, 'users', currentUser.uid, 'recurringMovements', newRule.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/recurringMovements/${newRule.id}`);
        setSyncError(`Recurring rule saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }

    setTimeout(() => {
      triggerSilentRecurringCatchUp();
    }, 100);
  };

  const updateRecurringMovement = (id: string, partial: Partial<RecurringMovement>) => {
    const existing = recurringMovements.find(r => r.id === id);
    if (!existing) return;
    const updatedRule: RecurringMovement = {
      ...existing,
      ...partial,
      updatedAt: new Date().toISOString(),
    };
    const next = recurringMovements.map(r => (r.id === id ? updatedRule : r));
    recurringMovementsRef.current = next;
    setRecurringMovements(next);
    saveScopedData(STORAGE_KEYS.RECURRING, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeRecurringMovement(updatedRule);
      setDoc(doc(db, 'users', currentUser.uid, 'recurringMovements', id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/recurringMovements/${id}`);
        setSyncError(`Recurring update saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }

    setTimeout(() => {
      triggerSilentRecurringCatchUp();
    }, 100);
  };

  const deleteRecurringMovement = (id: string) => {
    const next = recurringMovements.filter(r => r.id !== id);
    recurringMovementsRef.current = next;
    setRecurringMovements(next);
    saveScopedData(STORAGE_KEYS.RECURRING, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      deleteDoc(doc(db, 'users', currentUser.uid, 'recurringMovements', id)).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${currentUser.uid}/recurringMovements/${id}`);
        setSyncError(`Deletion registered on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const toggleRecurringMovementActive = (id: string) => {
    const existing = recurringMovements.find(r => r.id === id);
    if (!existing) return;
    updateRecurringMovement(id, { isActive: !existing.isActive });
  };

  const addAccount = (accountData: Omit<Account, 'id'>) => {
    const cleanName = (accountData.name || '').trim().slice(0, 100);
    if (!cleanName) return;
    const newAcc: Account = {
      ...accountData,
      name: cleanName,
      initialBalance: round2(Number(accountData.initialBalance) || 0),
      id: `acc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      order: privateAccountsRef.current.length,
      createdAt: accountData.createdAt || new Date().toISOString(),
    };
    const next = [...privateAccountsRef.current, newAcc];
    privateAccountsRef.current = next;
    setPrivateAccounts(next);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeAccount(newAcc);
      setDoc(doc(db, 'users', currentUser.uid, 'accounts', newAcc.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/accounts/${newAcc.id}`);
        setSyncError(`Account saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const updateAccount = (id: string, partial: Partial<Account>) => {
    const sanitizedPartial: Partial<Account> = { ...partial };
    if (sanitizedPartial.name !== undefined) {
      const trimmed = sanitizedPartial.name.trim().slice(0, 100);
      if (!trimmed) return;
      sanitizedPartial.name = trimmed;
    }
    if (sanitizedPartial.initialBalance !== undefined) {
      sanitizedPartial.initialBalance = round2(Number(sanitizedPartial.initialBalance) || 0);
    }

    const existingShared = sharedAccountsRef.current.find(a => a.id === id);
    if (existingShared) {
      if (sanitizedPartial.isHiddenInQuickLog !== undefined) {
        const shouldHide = Boolean(sanitizedPartial.isHiddenInQuickLog);
        const currentHidden = hiddenQuickLogAccountIdsRef.current;
        const nextHidden = shouldHide
          ? Array.from(new Set([...currentHidden, id])).slice(0, 100)
          : currentHidden.filter(hid => hid !== id);
        hiddenQuickLogAccountIdsRef.current = nextHidden;
        setHiddenQuickLogAccountIds(nextHidden);
        saveScopedData(STORAGE_KEYS.HIDDEN_QUICK_LOG_ACCOUNTS, currentUser ? currentUser.uid : null, nextHidden);
        if (currentUser) {
          setDoc(
            doc(db, 'users', currentUser.uid),
            {
              uid: currentUser.uid,
              hiddenQuickLogAccountIds: nextHidden,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch(err => {
            const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}`);
            setSyncError(`Account visibility saved on device. Cloud sync pending (${errInfo.error})`);
            if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
          });
        }
        delete sanitizedPartial.isHiddenInQuickLog;
        const remainingKeys = Object.keys(sanitizedPartial).filter(k => k !== 'updatedAt');
        if (remainingKeys.length === 0) return;
      }

      if (!canManageAccountSettings(existingShared, currentUser?.uid)) {
        return;
      }
      const nowIso = sanitizedPartial.updatedAt || new Date().toISOString();
      const updatedShared: Account = {
        ...existingShared,
        ...sanitizedPartial,
        isShared: true,
        updatedAt: nowIso,
      };
      const nextShared = sharedAccountsRef.current.map(a => (a.id === id ? updatedShared : a));
      sharedAccountsRef.current = nextShared;
      setSharedAccounts(nextShared);

      if (currentUser) {
        const updatePayload: Record<string, unknown> = { updatedAt: nowIso };
        if (sanitizedPartial.name !== undefined) updatePayload.name = updatedShared.name.slice(0, 100);
        if (sanitizedPartial.type !== undefined) updatePayload.type = updatedShared.type;
        if (sanitizedPartial.initialBalance !== undefined) updatePayload.initialBalance = round2(Number(updatedShared.initialBalance) || 0);
        if (sanitizedPartial.currency !== undefined) updatePayload.currency = updatedShared.currency.slice(0, 10);
        if (sanitizedPartial.color !== undefined) updatePayload.color = updatedShared.color.slice(0, 50);
        if (sanitizedPartial.icon !== undefined) updatePayload.icon = updatedShared.icon.slice(0, 50);
        if (sanitizedPartial.institution !== undefined) updatePayload.institution = (updatedShared.institution || '').slice(0, 100);
        if (sanitizedPartial.isArchived !== undefined) updatePayload.isArchived = updatedShared.isArchived;
        if (sanitizedPartial.lastReconciledAt !== undefined) updatePayload.lastReconciledAt = updatedShared.lastReconciledAt;
        if (sanitizedPartial.lastReconciledBalance !== undefined) updatePayload.lastReconciledBalance = round2(Number(updatedShared.lastReconciledBalance) || 0);

        const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [
          b => b.update(doc(db, 'sharedAccounts', id), updatePayload),
        ];

        // Keep active invite preview in sync if metadata changed
        if (
          existingShared.activeInviteCode &&
          (sanitizedPartial.name !== undefined ||
            sanitizedPartial.type !== undefined ||
            sanitizedPartial.color !== undefined ||
            sanitizedPartial.icon !== undefined ||
            sanitizedPartial.currency !== undefined)
        ) {
          ops.push(b =>
            b.update(doc(db, 'accountInvites', existingShared.activeInviteCode!), {
              accountName: updatedShared.name.slice(0, 100),
              accountType: updatedShared.type,
              accountColor: (updatedShared.color || '#0284c7').slice(0, 50),
              accountIcon: (updatedShared.icon || 'Landmark').slice(0, 50),
              currency: (updatedShared.currency || mainCurrency).slice(0, 10),
              updatedAt: nowIso,
            })
          );
        }

        commitBatchesInChunks(ops, 400).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `sharedAccounts/${id}`);
          setSyncError(`Shared account update saved on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
      return;
    }

    const currentPriv = privateAccountsRef.current;
    const existing = currentPriv.find(a => a.id === id);
    if (!existing) return;
    const updatedAcc: Account = { ...existing, ...sanitizedPartial, updatedAt: sanitizedPartial.updatedAt || new Date().toISOString() };
    const next = currentPriv.map(a => (a.id === id ? updatedAcc : a));
    privateAccountsRef.current = next;
    setPrivateAccounts(next);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeAccount(updatedAcc);
      setDoc(doc(db, 'users', currentUser.uid, 'accounts', id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/accounts/${id}`);
        setSyncError(`Account update saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const deleteAccount = (
    id: string,
    options?: { deleteTransactions?: boolean }
  ): { success: boolean; error?: string; blockedByTransactions?: number } => {
    const existingShared = sharedAccountsRef.current.find(a => a.id === id);
    if (existingShared && !canDeleteAccount(existingShared, currentUser?.uid)) {
      return {
        success: false,
        error: language === 'it'
          ? 'Solo il proprietario può eliminare questo conto condiviso.'
          : 'Only the owner can delete this shared account.',
      };
    }

    const linkedTxs = transactionsRef.current.filter(
      t => t.accountId === id || t.toAccountId === id
    );
    if (linkedTxs.length > 0 && !options?.deleteTransactions) {
      const targetAcc = accountsRef.current.find(a => a.id === id);
      const count = linkedTxs.length;
      return {
        success: false,
        blockedByTransactions: count,
        error:
          language === 'it'
            ? `Impossibile eliminare "${targetAcc?.name || id}" perché contiene ${count} movimenti. Archivialo oppure elimina prima tutti i movimenti.`
            : `Cannot delete "${targetAcc?.name || id}" because it has ${count} movements. Archive it instead or delete all its movements first.`,
      };
    }

    const linkedIds = new Set(linkedTxs.map(t => t.id));
    const { reopenedById, personNames, reason } = linkedTxs.length > 0
      ? computeReopenedDebtsForDeletedTxs(linkedTxs, linkedIds)
      : { reopenedById: new Map<string, Transaction>(), personNames: [] as string[], reason: 'repayment_deleted' as const };

    const updatedPrivReopened: Transaction[] = [];
    const updatedSharedReopened: Array<{ sharedId: string; tx: Transaction }> = [];
    const deletedPrivateIds: string[] = [];
    const deletedOtherSharedOps: Array<{ sharedId: string; txId: string }> = [];

    if (linkedTxs.length > 0 || reopenedById.size > 0) {
      const nextPriv = privateTransactionsRef.current
        .filter(t => {
          if (linkedIds.has(t.id)) {
            deletedPrivateIds.push(t.id);
            return false;
          }
          return true;
        })
        .map(t => {
          const reopened = reopenedById.get(t.id);
          if (reopened) {
            updatedPrivReopened.push(reopened);
            return reopened;
          }
          return t;
        });

      if (deletedPrivateIds.length > 0 || updatedPrivReopened.length > 0) {
        privateTransactionsRef.current = nextPriv;
        setPrivateTransactions(nextPriv);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
      }

      const nextSharedMap = { ...sharedTransactionsMapRef.current };
      let sharedTxsChanged = false;
      for (const [accId, list] of Object.entries(nextSharedMap)) {
        if (accId === id) continue;
        const filtered = list
          .filter(t => {
            if (linkedIds.has(t.id)) {
              deletedOtherSharedOps.push({ sharedId: accId, txId: t.id });
              sharedTxsChanged = true;
              return false;
            }
            return true;
          })
          .map(t => {
            const reopened = reopenedById.get(t.id);
            if (reopened) {
              const enrichedReopened = enrichSharedTxMetadata(reopened, accId, true);
              updatedSharedReopened.push({ sharedId: accId, tx: enrichedReopened });
              sharedTxsChanged = true;
              return enrichedReopened;
            }
            return t;
          });
        nextSharedMap[accId] = filtered;
      }
      if (sharedTxsChanged) {
        sharedTransactionsMapRef.current = nextSharedMap;
        setSharedTransactionsMap(nextSharedMap);
      }

      if (reopenedById.size > 0) {
        setDebtReopenedNotice({
          id: `reopen-${Date.now()}`,
          reopenedCount: reopenedById.size,
          personNames,
          reason,
          createdAt: Date.now(),
        });
      }
    }

    if (existingShared) {
      const nextShared = sharedAccountsRef.current.filter(a => a.id !== id);
      sharedAccountsRef.current = nextShared;
      setSharedAccounts(nextShared);

      const nextSharedMap = { ...sharedTransactionsMapRef.current };
      const sharedTxsToDelete = nextSharedMap[id] || [];
      delete nextSharedMap[id];
      sharedTransactionsMapRef.current = nextSharedMap;
      setSharedTransactionsMap(nextSharedMap);

      if (defaultAccountId === id) {
        const fallback = accountsRef.current.find(a => a.id !== id)?.id || null;
        setDefaultAccountId(fallback);
        saveScopedData(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, currentUser ? currentUser.uid : null, fallback);
      }

      if (currentUser) {
        const uid = currentUser.uid;
        const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
        for (const tx of sharedTxsToDelete) {
          operations.push(b => b.delete(doc(db, 'sharedAccounts', id, 'transactions', tx.id)));
        }
        for (const delId of deletedPrivateIds) {
          operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', delId)));
        }
        for (const item of deletedOtherSharedOps) {
          operations.push(b => b.delete(doc(db, 'sharedAccounts', item.sharedId, 'transactions', item.txId)));
        }
        for (const u of updatedPrivReopened) {
          operations.push(b => b.set(doc(db, 'users', uid, 'transactions', u.id), sanitizeTx(u)));
        }
        for (const item of updatedSharedReopened) {
          operations.push(b => b.set(doc(db, 'sharedAccounts', item.sharedId, 'transactions', item.tx.id), sanitizeTx(item.tx)));
        }
        if (existingShared.activeInviteCode) {
          operations.push(b =>
            b.update(doc(db, 'accountInvites', existingShared.activeInviteCode!), {
              isActive: false,
              updatedAt: new Date().toISOString(),
            })
          );
        }
        operations.push(b => b.delete(doc(db, 'sharedAccounts', id)));
        commitBatchesInChunks(operations, 400).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.DELETE, `sharedAccounts/${id}`);
          setSyncError(`Shared account deletion saved on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
      return { success: true };
    }

    const filtered = privateAccountsRef.current.filter(a => a.id !== id);
    let promotedAccount: Account | null = null;
    const isExplicitlyUnpinned = defaultAccountId === NO_DEFAULT_ACCOUNT_SENTINEL;
    const next =
      filtered.length > 0 && !isExplicitlyUnpinned && !filtered.some(a => a.isDefault)
        ? filtered.map((acc, idx) => {
            if (idx === 0) {
              promotedAccount = { ...acc, isDefault: true, order: 0, updatedAt: new Date().toISOString() };
              return promotedAccount;
            }
            return acc;
          })
        : filtered;

    privateAccountsRef.current = next;
    setPrivateAccounts(next);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, next);

    if (defaultAccountId === id) {
      const fallback = next[0]?.id || sharedAccountsRef.current[0]?.id || null;
      setDefaultAccountId(fallback);
      saveScopedData(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, currentUser ? currentUser.uid : null, fallback);
    }

    if (currentUser) {
      const uid = currentUser.uid;
      const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [
        b => b.delete(doc(db, 'users', uid, 'accounts', id)),
      ];
      if (promotedAccount) {
        const cleanPromoted = sanitizeAccount(promotedAccount);
        operations.push(b => b.set(doc(db, 'users', uid, 'accounts', promotedAccount!.id), cleanPromoted));
      }
      for (const delId of deletedPrivateIds) {
        operations.push(b => b.delete(doc(db, 'users', uid, 'transactions', delId)));
      }
      for (const item of deletedOtherSharedOps) {
        operations.push(b => b.delete(doc(db, 'sharedAccounts', item.sharedId, 'transactions', item.txId)));
      }
      for (const u of updatedPrivReopened) {
        operations.push(b => b.set(doc(db, 'users', uid, 'transactions', u.id), sanitizeTx(u)));
      }
      for (const item of updatedSharedReopened) {
        operations.push(b => b.set(doc(db, 'sharedAccounts', item.sharedId, 'transactions', item.tx.id), sanitizeTx(item.tx)));
      }
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${uid}/accounts/${id}`);
        setSyncError(`Account deletion saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
    if (budgetConfigRef.current.includedAccountIds?.includes(id)) {
      updateBudgetConfig(prev => {
        const filteredIds = (prev.includedAccountIds || []).filter(accId => accId !== id);
        return {
          ...prev,
          includedAccountIds: filteredIds.length > 0 ? filteredIds : undefined,
        };
      });
    }
    return { success: true };
  };

  const updateCategoryGroupTarget = (groupId: string, targetPercent: number) => {
    const existing = categoryGroups.find(g => g.id === groupId);
    if (!existing) return;
    const updatedGrp: CategoryGroup = { ...existing, targetAllocationPercent: targetPercent };
    const next = categoryGroups.map(g => (g.id === groupId ? updatedGrp : g));
    setCategoryGroups(next);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeCategoryGroup(updatedGrp);
      setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', groupId), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${groupId}`);
        setSyncError(`Target saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const addCategoryItem = (groupId: string, itemData: Omit<CategoryItem, 'id' | 'groupId'>) => {
    const cleanName = (itemData.name || '').trim().slice(0, 100);
    if (!cleanName) return;
    let existing = categoryGroups.find(g => g.id === groupId);
    if (!existing) {
      existing = categoryGroups.find(g => (itemData.kind === 'income' ? g.kind === 'income' : g.kind !== 'income')) || categoryGroups[0];
    }
    const resolvedGroupId = existing?.id || (itemData.kind === 'income' ? 'grp-income' : 'grp-essentials');
    const newCat: CategoryItem = {
      ...itemData,
      name: cleanName,
      id: `cat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      groupId: resolvedGroupId,
    };

    if (existing) {
      const updatedGrp: CategoryGroup = { ...existing, categories: [...existing.categories, newCat] };
      const next = categoryGroups.map(g => (g.id === existing.id ? updatedGrp : g));
      setCategoryGroups(next);
      saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, next);

      if (currentUser) {
        const clean = sanitizeCategoryGroup(updatedGrp);
        setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', existing.id), clean).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${existing.id}`);
          setSyncError(`Category saved on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
    } else {
      const newGrp: CategoryGroup = {
        id: resolvedGroupId,
        name: itemData.kind === 'income' ? 'Income' : 'Essentials',
        targetAllocationPercent: 0,
        kind: itemData.kind || 'expense',
        categories: [newCat],
      };
      const next = [...categoryGroups, newGrp];
      setCategoryGroups(next);
      saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, next);

      if (currentUser) {
        const clean = sanitizeCategoryGroup(newGrp);
        setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', resolvedGroupId), clean).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${resolvedGroupId}`);
          setSyncError(`Category saved on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
    }
  };

  const updateCategoryItem = (categoryId: string, partial: Partial<CategoryItem>) => {
    const existingGrp = categoryGroups.find(g => g.categories.some(c => c.id === categoryId));
    if (!existingGrp) return;
    const existingCat = existingGrp.categories.find(c => c.id === categoryId);
    if (!existingCat) return;
    const oldCatName = existingCat.name?.trim() || '';
    const nextRawName = partial.name !== undefined ? partial.name.trim().slice(0, 100) : oldCatName;
    if (partial.name !== undefined && !nextRawName) return;
    const isSortLaterCat = partial.isDefaultSortLater ?? existingCat.isDefaultSortLater ?? existingCat.id === 'cat-sort-later';
    const newCatName = isSortLaterCat ? 'Sort Later' : nextRawName;

    const targetGrp =
      partial.groupId && partial.groupId !== existingGrp.id
        ? categoryGroups.find(g => g.id === partial.groupId)
        : undefined;
    const effectiveGroupId = targetGrp ? targetGrp.id : existingGrp.id;
    const isMovingGroup = Boolean(targetGrp && targetGrp.id !== existingGrp.id);

    const cleanPartial: Partial<CategoryItem> = {
      ...partial,
      groupId: effectiveGroupId,
      ...(partial.name !== undefined ? { name: nextRawName } : {}),
    };
    const updatedCat: CategoryItem = { ...existingCat, ...cleanPartial };

    const groupsToSave: CategoryGroup[] = [];
    let next: CategoryGroup[];
    if (isMovingGroup && targetGrp) {
      const updatedSourceGrp: CategoryGroup = {
        ...existingGrp,
        categories: existingGrp.categories.filter(c => c.id !== categoryId),
      };
      const updatedTargetGrp: CategoryGroup = {
        ...targetGrp,
        categories: [...targetGrp.categories.filter(c => c.id !== categoryId), updatedCat],
      };
      next = categoryGroups.map(g =>
        g.id === existingGrp.id ? updatedSourceGrp : g.id === targetGrp.id ? updatedTargetGrp : g
      );
      groupsToSave.push(updatedSourceGrp, updatedTargetGrp);
    } else {
      const updatedGrp: CategoryGroup = {
        ...existingGrp,
        categories: existingGrp.categories.map(c => (c.id === categoryId ? updatedCat : c)),
      };
      next = categoryGroups.map(g => (g.id === existingGrp.id ? updatedGrp : g));
      groupsToSave.push(updatedGrp);
    }

    categoryGroupsRef.current = next;
    setCategoryGroups(next);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, next);

    // Cascade category rename and/or group move to matching transactions
    const renamedOrMovedPrivateTxs: Transaction[] = [];
    const renamedOrMovedSharedTxs: Array<{ sharedId: string; tx: Transaction }> = [];
    const shouldRenameTxs = Boolean(partial.name !== undefined && oldCatName && newCatName && oldCatName !== newCatName);

    if (shouldRenameTxs || isMovingGroup) {
      const nowIso = new Date().toISOString();
      const mapForStore = (tx: Transaction, storeSharedId: string | null): Transaction => {
        if (tx.categoryId !== categoryId) return tx;
        const hasOverridingLocation = Boolean(tx.location?.name?.trim());
        const trimmedNote = (tx.note || '').trim();
        const isEligibleRename =
          shouldRenameTxs &&
          !tx.subcategoryId &&
          !hasOverridingLocation &&
          tx.isNoteCustom !== true &&
          (trimmedNote === oldCatName || !trimmedNote);
        const needsGroupMove = isMovingGroup && tx.groupId !== effectiveGroupId;

        if (!isEligibleRename && !needsGroupMove) return tx;

        const updatedTx: Transaction = {
          ...tx,
          ...(needsGroupMove ? { groupId: effectiveGroupId } : {}),
          ...(isEligibleRename
            ? {
                note: newCatName.slice(0, 255),
                isNoteCustom: false,
              }
            : {}),
          updatedAt: nowIso,
          ...(storeSharedId
            ? {
                categorySnapshot: {
                  id: categoryId.slice(0, 100),
                  groupId: effectiveGroupId.slice(0, 100),
                  kind: (updatedCat.kind) as 'expense' | 'income' | undefined,
                  name: newCatName.slice(0, 100),
                  icon: (updatedCat.icon || 'Tag').slice(0, 50),
                  color: (updatedCat.color || '#64748b').slice(0, 50),
                },
              }
            : {}),
        };
        if (storeSharedId) {
          renamedOrMovedSharedTxs.push({ sharedId: storeSharedId, tx: updatedTx });
        } else {
          renamedOrMovedPrivateTxs.push(updatedTx);
        }
        return updatedTx;
      };

      const nextPriv = sortTransactionsList(
        privateTransactionsRef.current.map(tx => mapForStore(tx, null))
      );
      if (renamedOrMovedPrivateTxs.length > 0) {
        privateTransactionsRef.current = nextPriv;
        setPrivateTransactions(nextPriv);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
      }

      if (Object.keys(sharedTransactionsMapRef.current).length > 0) {
        const nextSharedMap = { ...sharedTransactionsMapRef.current };
        for (const [accId, list] of Object.entries(nextSharedMap)) {
          nextSharedMap[accId] = sortTransactionsList(list.map(tx => mapForStore(tx, accId)));
        }
        if (renamedOrMovedSharedTxs.length > 0) {
          sharedTransactionsMapRef.current = nextSharedMap;
          setSharedTransactionsMap(nextSharedMap);
        }
      }
    }

    if (currentUser) {
      if (groupsToSave.length > 1 || renamedOrMovedPrivateTxs.length > 0 || renamedOrMovedSharedTxs.length > 0) {
        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
          ...groupsToSave.map(grp => {
            const cleanGrp = sanitizeCategoryGroup(grp);
            return (batch: ReturnType<typeof writeBatch>) =>
              batch.set(doc(db, 'users', currentUser.uid, 'categoryGroups', grp.id), cleanGrp);
          }),
          ...renamedOrMovedPrivateTxs.map(tx => {
            const cleanTx = sanitizeTx(tx);
            return (batch: ReturnType<typeof writeBatch>) =>
              batch.set(doc(db, 'users', currentUser.uid, 'transactions', tx.id), cleanTx);
          }),
          ...renamedOrMovedSharedTxs.map(({ sharedId, tx }) => {
            const cleanTx = sanitizeTx(tx);
            return (batch: ReturnType<typeof writeBatch>) =>
              batch.set(doc(db, 'sharedAccounts', sharedId, 'transactions', tx.id), cleanTx);
          }),
        ];
        commitBatchesInChunks(operations).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${groupsToSave[0].id}`);
          setSyncError(`Category and transactions updated on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      } else {
        const grp = groupsToSave[0];
        const cleanGrp = sanitizeCategoryGroup(grp);
        setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', grp.id), cleanGrp).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${grp.id}`);
          setSyncError(`Category updated on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
    }
  };

  const deleteCategoryItem = (categoryId: string) => {
    const existingGrp = categoryGroups.find(g => g.categories.some(c => c.id === categoryId));
    if (!existingGrp) return;
    const targetCat = existingGrp.categories.find(c => c.id === categoryId);
    if (!targetCat || targetCat.isDefaultSortLater || PROTECTED_SYSTEM_CATEGORY_IDS.has(targetCat.id)) return;

    const updatedGrp: CategoryGroup = {
      ...existingGrp,
      categories: existingGrp.categories.filter(
        c => c.id !== categoryId || c.isDefaultSortLater || PROTECTED_SYSTEM_CATEGORY_IDS.has(c.id)
      ),
    };
    const nextGroups = categoryGroups.map(g => (g.id === existingGrp.id ? updatedGrp : g));
    categoryGroupsRef.current = nextGroups;
    setCategoryGroups(nextGroups);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, nextGroups);

    // Unassign deleted categoryId/subcategoryId from matching private & shared transactions (including sub-items) & recurring movements
    const nowIso = new Date().toISOString();
    const affectedPrivateTxs: Transaction[] = [];
    const affectedSharedTxs: Array<{ sharedId: string; tx: Transaction }> = [];
    const unassignCatForStore = (tx: Transaction, storeSharedId: string | null): Transaction => {
      const parentMatched = tx.categoryId === categoryId;
      let subMatched = false;
      const nextSubItems = tx.subItems?.map(sub => {
        if (sub.categoryId === categoryId) {
          subMatched = true;
          return {
            ...sub,
            categoryId: undefined,
            subcategoryId: undefined,
            categorySnapshot: undefined,
            subcategorySnapshot: undefined,
          };
        }
        return sub;
      });
      if (parentMatched || subMatched) {
        const updatedTx: Transaction = {
          ...tx,
          ...(parentMatched
            ? {
                categoryId: undefined,
                subcategoryId: undefined,
                categorySnapshot: undefined,
                subcategorySnapshot: undefined,
              }
            : {}),
          ...(subMatched && nextSubItems ? { subItems: nextSubItems } : {}),
          updatedAt: nowIso,
        };
        if (storeSharedId) {
          affectedSharedTxs.push({ sharedId: storeSharedId, tx: updatedTx });
        } else {
          affectedPrivateTxs.push(updatedTx);
        }
        return updatedTx;
      }
      return tx;
    };

    const nextPrivTxs = sortTransactionsList(
      privateTransactionsRef.current.map(tx => unassignCatForStore(tx, null))
    );
    if (affectedPrivateTxs.length > 0) {
      privateTransactionsRef.current = nextPrivTxs;
      setPrivateTransactions(nextPrivTxs);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPrivTxs);
    }

    if (Object.keys(sharedTransactionsMapRef.current).length > 0) {
      const nextSharedMap = { ...sharedTransactionsMapRef.current };
      for (const [accId, list] of Object.entries(nextSharedMap)) {
        nextSharedMap[accId] = sortTransactionsList(
          list.map(tx => unassignCatForStore(tx, accId))
        );
      }
      if (affectedSharedTxs.length > 0) {
        sharedTransactionsMapRef.current = nextSharedMap;
        setSharedTransactionsMap(nextSharedMap);
      }
    }

    const affectedRules: RecurringMovement[] = [];
    const currentRules = recurringMovementsRef.current;
    const nextRules = currentRules.map(rule => {
      if (rule.categoryId === categoryId) {
        const updatedRule: RecurringMovement = {
          ...rule,
          categoryId: undefined,
          subcategoryId: undefined,
          updatedAt: nowIso,
        };
        affectedRules.push(updatedRule);
        return updatedRule;
      }
      return rule;
    });
    if (affectedRules.length > 0) {
      recurringMovementsRef.current = nextRules;
      setRecurringMovements(nextRules);
      saveScopedData(STORAGE_KEYS.RECURRING, currentUser ? currentUser.uid : null, nextRules);
    }

    if (currentUser) {
      const uid = currentUser.uid;
      const cleanGrp = sanitizeCategoryGroup(updatedGrp);
      if (affectedPrivateTxs.length > 0 || affectedSharedTxs.length > 0 || affectedRules.length > 0) {
        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
          b => b.set(doc(db, 'users', uid, 'categoryGroups', updatedGrp.id), cleanGrp),
          ...affectedPrivateTxs.map(tx => {
            const cleanTx = sanitizeTx(tx);
            return (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'users', uid, 'transactions', tx.id), cleanTx);
          }),
          ...affectedSharedTxs.map(({ sharedId, tx }) => {
            const cleanTx = sanitizeTx(tx);
            return (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'sharedAccounts', sharedId, 'transactions', tx.id), cleanTx);
          }),
          ...affectedRules.map(rule => {
            const cleanRule = sanitizeRecurringMovement(rule);
            return (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'users', uid, 'recurringMovements', rule.id), cleanRule);
          }),
        ];
        commitBatchesInChunks(operations).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Category deleted on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      } else {
        setDoc(doc(db, 'users', uid, 'categoryGroups', updatedGrp.id), cleanGrp).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Category deleted on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
    }
    if (budgetConfigRef.current.categoryLimits[categoryId] || Object.values(budgetConfigRef.current.tagBudgets).some(r => r.excludedCategoryIds?.includes(categoryId))) {
      updateBudgetConfig(prev => {
        const nextCatLimits = { ...prev.categoryLimits };
        delete nextCatLimits[categoryId];
        const nextTagBudgets: Record<string, TagBudgetRule> = {};
        for (const [tid, rule] of Object.entries(prev.tagBudgets)) {
          nextTagBudgets[tid] = rule.excludedCategoryIds
            ? { ...rule, excludedCategoryIds: rule.excludedCategoryIds.filter(cid => cid !== categoryId) }
            : rule;
        }
        return { ...prev, categoryLimits: nextCatLimits, tagBudgets: nextTagBudgets };
      });
    }
  };

  const addSubcategory = (categoryId: string, name: string, icon?: string): Subcategory | undefined => {
    const cleanName = (name || '').trim().slice(0, 100);
    if (!cleanName) return undefined;
    const existingGrp = categoryGroups.find(g => g.categories.some(c => c.id === categoryId));
    if (!existingGrp) return undefined;
    const newSub: Subcategory = {
      id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: cleanName,
      icon: icon || 'Tag',
    };
    const updatedGrp: CategoryGroup = {
      ...existingGrp,
      categories: existingGrp.categories.map(c =>
        c.id === categoryId
          ? { ...c, subcategories: [...(c.subcategories || []), newSub] }
          : c
      ),
    };
    const next = categoryGroups.map(g => (g.id === existingGrp.id ? updatedGrp : g));
    setCategoryGroups(next);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeCategoryGroup(updatedGrp);
      setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', updatedGrp.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${updatedGrp.id}`);
        setSyncError(`Subcategory saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
    return newSub;
  };

  const updateSubcategory = (categoryId: string, subcategoryId: string, name: string, icon?: string) => {
    const existingGrp = categoryGroups.find(g => g.categories.some(c => c.id === categoryId));
    if (!existingGrp) return;
    const existingCat = existingGrp.categories.find(c => c.id === categoryId);
    const existingSub = existingCat?.subcategories?.find(s => s.id === subcategoryId);
    const oldSubName = existingSub?.name?.trim() || '';
    const newSubName = (name || '').trim().slice(0, 100);
    if (!newSubName) return;

    const updatedGrp: CategoryGroup = {
      ...existingGrp,
      categories: existingGrp.categories.map(c => {
        if (c.id === categoryId) {
          return {
            ...c,
            subcategories: (c.subcategories || []).map(s =>
              s.id === subcategoryId
                ? { ...s, name: newSubName, icon: icon !== undefined ? icon : s.icon }
                : s
            ),
          };
        }
        return c;
      }),
    };
    const next = categoryGroups.map(g => (g.id === existingGrp.id ? updatedGrp : g));
    setCategoryGroups(next);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, next);

    // Cascade subcategory rename to unedited matching transactions (unless overridden by location)
    const renamedPrivateTxs: Transaction[] = [];
    const renamedSharedTxs: Array<{ sharedId: string; tx: Transaction }> = [];
    if (oldSubName && newSubName && oldSubName !== newSubName) {
      const nowIso = new Date().toISOString();
      const mapSubRename = (tx: Transaction, storeSharedId: string | null): Transaction => {
        const hasOverridingLocation = Boolean(tx.location?.name?.trim());
        const trimmedNote = (tx.note || '').trim();
        const isEligible =
          tx.subcategoryId === subcategoryId &&
          !hasOverridingLocation &&
          tx.isNoteCustom !== true &&
          (trimmedNote === oldSubName || !trimmedNote);

        if (isEligible) {
          const updatedTx: Transaction = {
            ...tx,
            note: newSubName.slice(0, 255),
            isNoteCustom: false,
            updatedAt: nowIso,
            ...(storeSharedId
              ? {
                  subcategorySnapshot: {
                    id: subcategoryId.slice(0, 100),
                    name: newSubName.slice(0, 100),
                    icon: ((icon !== undefined ? icon : existingSub?.icon) || 'Tag').slice(0, 50),
                  },
                }
              : {}),
          };
          if (storeSharedId) {
            renamedSharedTxs.push({ sharedId: storeSharedId, tx: updatedTx });
          } else {
            renamedPrivateTxs.push(updatedTx);
          }
          return updatedTx;
        }
        return tx;
      };

      const nextPriv = sortTransactionsList(
        privateTransactionsRef.current.map(tx => mapSubRename(tx, null))
      );
      if (renamedPrivateTxs.length > 0) {
        privateTransactionsRef.current = nextPriv;
        setPrivateTransactions(nextPriv);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);
      }

      if (Object.keys(sharedTransactionsMapRef.current).length > 0) {
        const nextSharedMap = { ...sharedTransactionsMapRef.current };
        for (const [accId, list] of Object.entries(nextSharedMap)) {
          nextSharedMap[accId] = sortTransactionsList(list.map(tx => mapSubRename(tx, accId)));
        }
        if (renamedSharedTxs.length > 0) {
          sharedTransactionsMapRef.current = nextSharedMap;
          setSharedTransactionsMap(nextSharedMap);
        }
      }
    }

    if (currentUser) {
      const cleanGrp = sanitizeCategoryGroup(updatedGrp);
      if (renamedPrivateTxs.length > 0 || renamedSharedTxs.length > 0) {
        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
          batch => batch.set(doc(db, 'users', currentUser.uid, 'categoryGroups', updatedGrp.id), cleanGrp),
          ...renamedPrivateTxs.map(tx => {
            const cleanTx = sanitizeTx(tx);
            return (batch: ReturnType<typeof writeBatch>) =>
              batch.set(doc(db, 'users', currentUser.uid, 'transactions', tx.id), cleanTx);
          }),
          ...renamedSharedTxs.map(({ sharedId, tx }) => {
            const cleanTx = sanitizeTx(tx);
            return (batch: ReturnType<typeof writeBatch>) =>
              batch.set(doc(db, 'sharedAccounts', sharedId, 'transactions', tx.id), cleanTx);
          }),
        ];
        commitBatchesInChunks(operations).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Subcategory and transactions updated on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      } else {
        setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', updatedGrp.id), cleanGrp).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Subcategory updated on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
    }
  };

  const deleteSubcategory = (categoryId: string, subcategoryId: string) => {
    const existingGrp = categoryGroups.find(g => g.categories.some(c => c.id === categoryId));
    if (!existingGrp) return;
    const updatedGrp: CategoryGroup = {
      ...existingGrp,
      categories: existingGrp.categories.map(c => {
        if (c.id === categoryId) {
          return {
            ...c,
            subcategories: (c.subcategories || []).filter(s => s.id !== subcategoryId),
          };
        }
        return c;
      }),
    };
    const nextGroups = categoryGroups.map(g => (g.id === existingGrp.id ? updatedGrp : g));
    categoryGroupsRef.current = nextGroups;
    setCategoryGroups(nextGroups);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, nextGroups);

    // Unassign deleted subcategoryId from matching transactions & recurring movements
    const nowIso = new Date().toISOString();
    const affectedPrivateTxs: Transaction[] = [];
    const affectedSharedTxs: Array<{ sharedId: string; tx: Transaction }> = [];
    const unassignSubForStore = (tx: Transaction, storeSharedId: string | null): Transaction => {
      const parentMatched = tx.subcategoryId === subcategoryId;
      let subMatched = false;
      const nextSubItems = tx.subItems?.map(sub => {
        if (sub.subcategoryId === subcategoryId) {
          subMatched = true;
          return {
            ...sub,
            subcategoryId: undefined,
            subcategorySnapshot: undefined,
          };
        }
        return sub;
      });
      if (parentMatched || subMatched) {
        const updatedTx: Transaction = {
          ...tx,
          ...(parentMatched
            ? {
                subcategoryId: undefined,
                subcategorySnapshot: undefined,
              }
            : {}),
          ...(subMatched && nextSubItems ? { subItems: nextSubItems } : {}),
          updatedAt: nowIso,
        };
        if (storeSharedId) {
          affectedSharedTxs.push({ sharedId: storeSharedId, tx: updatedTx });
        } else {
          affectedPrivateTxs.push(updatedTx);
        }
        return updatedTx;
      }
      return tx;
    };

    const nextPrivTxs = sortTransactionsList(
      privateTransactionsRef.current.map(tx => unassignSubForStore(tx, null))
    );
    if (affectedPrivateTxs.length > 0) {
      privateTransactionsRef.current = nextPrivTxs;
      setPrivateTransactions(nextPrivTxs);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPrivTxs);
    }

    if (Object.keys(sharedTransactionsMapRef.current).length > 0) {
      const nextSharedMap = { ...sharedTransactionsMapRef.current };
      for (const [accId, list] of Object.entries(nextSharedMap)) {
        nextSharedMap[accId] = sortTransactionsList(
          list.map(tx => unassignSubForStore(tx, accId))
        );
      }
      if (affectedSharedTxs.length > 0) {
        sharedTransactionsMapRef.current = nextSharedMap;
        setSharedTransactionsMap(nextSharedMap);
      }
    }

    const affectedRules: RecurringMovement[] = [];
    const currentRules = recurringMovementsRef.current;
    const nextRules = currentRules.map(rule => {
      if (rule.subcategoryId === subcategoryId) {
        const updatedRule: RecurringMovement = {
          ...rule,
          subcategoryId: undefined,
          updatedAt: nowIso,
        };
        affectedRules.push(updatedRule);
        return updatedRule;
      }
      return rule;
    });
    if (affectedRules.length > 0) {
      recurringMovementsRef.current = nextRules;
      setRecurringMovements(nextRules);
      saveScopedData(STORAGE_KEYS.RECURRING, currentUser ? currentUser.uid : null, nextRules);
    }

    if (currentUser) {
      const uid = currentUser.uid;
      const cleanGrp = sanitizeCategoryGroup(updatedGrp);
      if (affectedPrivateTxs.length > 0 || affectedSharedTxs.length > 0 || affectedRules.length > 0) {
        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
          b => b.set(doc(db, 'users', uid, 'categoryGroups', updatedGrp.id), cleanGrp),
          ...affectedPrivateTxs.map(tx => {
            const cleanTx = sanitizeTx(tx);
            return (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'users', uid, 'transactions', tx.id), cleanTx);
          }),
          ...affectedSharedTxs.map(({ sharedId, tx }) => {
            const cleanTx = sanitizeTx(tx);
            return (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'sharedAccounts', sharedId, 'transactions', tx.id), cleanTx);
          }),
          ...affectedRules.map(rule => {
            const cleanRule = sanitizeRecurringMovement(rule);
            return (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'users', uid, 'recurringMovements', rule.id), cleanRule);
          }),
        ];
        commitBatchesInChunks(operations).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Subcategory deleted on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      } else {
        setDoc(doc(db, 'users', uid, 'categoryGroups', updatedGrp.id), cleanGrp).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Subcategory deleted on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
    }
  };

  const addPerson = (data: Omit<Person, 'id' | 'createdAt'>) => {
    const cleanName = (data.name || '').trim().slice(0, 100);
    if (!cleanName) return;
    const newPerson: Person = {
      ...data,
      name: cleanName,
      id: `person-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    const next = [...people, newPerson];
    setPeople(next);
    saveScopedData(STORAGE_KEYS.PEOPLE, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizePerson(newPerson);
      setDoc(doc(db, 'users', currentUser.uid, 'people', newPerson.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/people/${newPerson.id}`);
        setSyncError(`Person saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const updatePerson = (id: string, partial: Partial<Person>) => {
    const existing = people.find(p => p.id === id);
    if (!existing) return;
    const sanitizedPartial: Partial<Person> = { ...partial };
    if (sanitizedPartial.name !== undefined) {
      const trimmed = sanitizedPartial.name.trim().slice(0, 100);
      if (!trimmed) return;
      sanitizedPartial.name = trimmed;
    }
    const updatedPerson: Person = { ...existing, ...sanitizedPartial };
    const next = people.map(p => (p.id === id ? updatedPerson : p));
    setPeople(next);
    saveScopedData(STORAGE_KEYS.PEOPLE, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizePerson(updatedPerson);
      setDoc(doc(db, 'users', currentUser.uid, 'people', id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/people/${id}`);
        setSyncError(`Person updated on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const archivePerson = (id: string, archived: boolean) => {
    updatePerson(id, { isArchived: archived });
  };

  const deletePerson = (id: string): { success: boolean; error?: string } => {
    // Do not delete a person who has ANY movements (open or settled, including sub-items); offer Archive instead.
    const linkedTxs = transactionsRef.current.filter(
      t => t.owedByPersonId === id || Boolean(t.subItems?.some(s => s.owedByPersonId === id))
    );
    if (linkedTxs.length > 0) {
      const person = people.find(p => p.id === id);
      return {
        success: false,
        error:
          language === 'it'
            ? `Impossibile eliminare ${person?.name || 'questo contatto'} perché è collegato a ${linkedTxs.length} movimenti. Archivialo per nasconderlo dai nuovi inserimenti mantenendo lo storico.`
            : `Cannot delete ${person?.name || 'this contact'} because they are linked to ${linkedTxs.length} movements. Archive them instead to hide them from new entries while keeping history intact.`,
      };
    }

    const next = people.filter(p => p.id !== id);
    setPeople(next);
    saveScopedData(STORAGE_KEYS.PEOPLE, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      deleteDoc(doc(db, 'users', currentUser.uid, 'people', id)).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${currentUser.uid}/people/${id}`);
        setSyncError(`Person deleted on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
    return { success: true };
  };

  const settleRepayment = (payload: RepaymentPayload) => {
    const {
      personId,
      selectedTransactionIds,
      selectedSubItemRefs,
      actualAmountReceived,
      toAccountId,
      date,
      note,
      writeOff = false,
    } = payload;

    const person =
      people.find(p => p.id === personId) ||
      derivedSharedPeople.find(p => p.id === personId);
    const personName = person ? person.name : 'Person';

    const subItemRefsMap = new Map<string, Set<string>>();
    if (selectedSubItemRefs && selectedSubItemRefs.length > 0) {
      for (const ref of selectedSubItemRefs) {
        if (!subItemRefsMap.has(ref.transactionId)) {
          subItemRefsMap.set(ref.transactionId, new Set<string>());
        }
        subItemRefsMap.get(ref.transactionId)!.add(ref.subItemId);
      }
    }

    const currentTxs = transactionsRef.current;
    const selectedTxIdSet = new Set(selectedTransactionIds);
    const targetedTxIds = new Set<string>([...selectedTransactionIds, ...subItemRefsMap.keys()]);
    const selectedTxs = currentTxs.filter(t => targetedTxIds.has(t.id));
    if (selectedTxs.length === 0) return;

    let expectedTotal = 0;
    for (const t of selectedTxs) {
      const explicitSubSet = subItemRefsMap.get(t.id);
      if (txHasPerSubItemOwed(t) && t.subItems) {
        for (const sub of t.subItems) {
          if (sub.owedByPersonId !== personId || sub.isSettled) continue;
          const isSubSelected = explicitSubSet
            ? explicitSubSet.has(sub.id)
            : selectedTxIdSet.has(t.id);
          if (isSubSelected) {
            expectedTotal = round2(expectedTotal + getSubItemOwedAmount(sub));
          }
        }
      } else if (selectedTxIdSet.has(t.id) && t.owedByPersonId === personId && !t.isSettled) {
        const rawTxAmt = Math.max(0, Number(t.amount) || 0);
        const owedAmt = round2(
          Math.min(rawTxAmt, Math.max(0, Number(t.owedAmount !== undefined ? t.owedAmount : rawTxAmt) || 0))
        );
        expectedTotal = round2(expectedTotal + owedAmt);
      }
    }

    if (expectedTotal <= 0) return;
    const roundedReceived = round2(Math.max(0, Number(actualAmountReceived) || 0));

    // Requirement 1: Never allow settling silently with €0 unless explicitly marked writeOff
    if (!writeOff && roundedReceived <= 0) {
      return;
    }

    const repaymentId = `repay-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const diff = round2(roundedReceived - expectedTotal);

    const updatedPrivateTxs: Transaction[] = [];
    const updatedSharedTxs: Array<{ sharedId: string; tx: Transaction }> = [];
    const newPrivateTxs: Transaction[] = [];
    const newSharedTxs: Array<{ sharedId: string; tx: Transaction }> = [];

    const markSettledFn = (t: Transaction): Transaction => {
      if (!targetedTxIds.has(t.id)) return t;
      const explicitSubSet = subItemRefsMap.get(t.id);

      let u: Transaction | null = null;
      if (txHasPerSubItemOwed(t) && t.subItems) {
        let subChanged = false;
        const nextSubs = t.subItems.map(sub => {
          if (sub.owedByPersonId !== personId || sub.isSettled) return sub;
          const isSubSelected = explicitSubSet
            ? explicitSubSet.has(sub.id)
            : selectedTxIdSet.has(t.id);
          if (isSubSelected) {
            subChanged = true;
            return {
              ...sub,
              isSettled: true,
              settledAt: date,
              settledRepaymentId: repaymentId,
            };
          }
          return sub;
        });
        if (subChanged) {
          u = {
            ...t,
            subItems: nextSubs,
            updatedAt: new Date().toISOString(),
          };
        }
      } else if (selectedTxIdSet.has(t.id) && t.owedByPersonId === personId && !t.isSettled) {
        u = {
          ...t,
          isSettled: true,
          settledAt: date,
          settledRepaymentId: repaymentId,
          updatedAt: new Date().toISOString(),
        };
      }

      if (!u) return t;

      const sids = resolveTxSharedAccountIds(u);
      if (sids.length > 0) {
        for (const sid of sids) {
          updatedSharedTxs.push({ sharedId: sid, tx: enrichSharedTxMetadata(u, sid, true) });
        }
      } else {
        updatedPrivateTxs.push(u);
      }
      return u;
    };

    const rawNewTxs: Transaction[] = [];
    const shortfallGroupId = findCategoryGroupId(
      categoryGroupsRef.current,
      REPAYMENT_SHORTFALL_CAT_ID,
      'grp-essentials'
    );

    if (writeOff) {
      // Explicit Write-off / Forgiven flow: record unrecovered amount without fake cash income
      const fallbackAccId =
        toAccountId ||
        selectedTxs[0]?.accountId ||
        accountsRef.current[0]?.id ||
        'acc-bank';
      rawNewTxs.push({
        id: `tx-${Date.now()}-writeoff-${Math.random().toString(36).substring(2, 5)}`,
        type: 'expense',
        amount: expectedTotal,
        mainCurrency,
        accountId: fallbackAccId,
        categoryId: REPAYMENT_SHORTFALL_CAT_ID,
        subcategoryId: REPAYMENT_SHORTFALL_SUB_ID,
        groupId: shortfallGroupId,
        varianceTag: 'unrecovered_discount',
        tags: ['unrecovered_discount'],
        settledRepaymentId: repaymentId,
        note: note?.trim() || `[Write-off / Forgiven] ${personName}`,
        date,
        createdAt: new Date().toISOString(),
      });
    } else if (diff > 0) {
      rawNewTxs.push({
        id: `tx-${Date.now()}-princ-${Math.random().toString(36).substring(2, 5)}`,
        type: 'income',
        amount: expectedTotal,
        mainCurrency,
        accountId: toAccountId,
        date,
        note: note || `Repayment received from ${personName}`,
        tags: ['debt_repayment'],
        settledRepaymentId: repaymentId,
        createdAt: new Date().toISOString(),
      });

      const extraGroupId = findCategoryGroupId(
        categoryGroupsRef.current,
        REPAYMENT_EXTRA_CAT_ID,
        'grp-income'
      );
      rawNewTxs.push({
        id: `tx-${Date.now()}-extra-${Math.random().toString(36).substring(2, 5)}`,
        type: 'income',
        amount: diff,
        mainCurrency,
        accountId: toAccountId,
        categoryId: REPAYMENT_EXTRA_CAT_ID,
        subcategoryId: REPAYMENT_EXTRA_SUB_ID,
        groupId: extraGroupId,
        varianceTag: 'repayment_extra',
        tags: ['repayment_extra'],
        settledRepaymentId: repaymentId,
        note: `[Repayment Extra] Round-up extra from ${personName}`,
        date,
        createdAt: new Date().toISOString(),
      });
    } else if (diff < 0) {
      rawNewTxs.push({
        id: `tx-${Date.now()}-princ-${Math.random().toString(36).substring(2, 5)}`,
        type: 'income',
        amount: roundedReceived,
        mainCurrency,
        accountId: toAccountId,
        date,
        note: note || `Repayment received from ${personName}`,
        tags: ['debt_repayment'],
        settledRepaymentId: repaymentId,
        createdAt: new Date().toISOString(),
      });

      const shortfall = round2(Math.abs(diff));
      rawNewTxs.push({
        id: `tx-${Date.now()}-shortfall-${Math.random().toString(36).substring(2, 5)}`,
        type: 'expense',
        amount: shortfall,
        mainCurrency,
        accountId: toAccountId,
        categoryId: REPAYMENT_SHORTFALL_CAT_ID,
        subcategoryId: REPAYMENT_SHORTFALL_SUB_ID,
        groupId: shortfallGroupId,
        varianceTag: 'unrecovered_discount',
        tags: ['unrecovered_discount'],
        settledRepaymentId: repaymentId,
        note: `[Unrecovered Discount] Shortfall absorbed for ${personName}`,
        date,
        createdAt: new Date().toISOString(),
      });
    } else {
      rawNewTxs.push({
        id: `tx-${Date.now()}-princ-${Math.random().toString(36).substring(2, 5)}`,
        type: 'income',
        amount: roundedReceived,
        mainCurrency,
        accountId: toAccountId,
        date,
        note: note || `Repayment received from ${personName}`,
        tags: ['debt_repayment'],
        settledRepaymentId: repaymentId,
        createdAt: new Date().toISOString(),
      });
    }

    for (const rawNew of rawNewTxs) {
      const sids = resolveTxSharedAccountIds(rawNew);
      if (sids.length > 0) {
        for (const sid of sids) {
          newSharedTxs.push({ sharedId: sid, tx: enrichSharedTxMetadata(rawNew, sid, false) });
        }
      } else {
        newPrivateTxs.push(enrichSharedTxMetadata(rawNew, null, false));
      }
    }

    const updatedPrivList = privateTransactionsRef.current.map(markSettledFn);
    const nextPriv = sortTransactionsList([...newPrivateTxs, ...updatedPrivList]);
    privateTransactionsRef.current = nextPriv;
    setPrivateTransactions(nextPriv);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextPriv);

    if (Object.keys(sharedTransactionsMapRef.current).length > 0 || newSharedTxs.length > 0) {
      const nextSharedMap = { ...sharedTransactionsMapRef.current };
      for (const [accId, list] of Object.entries(nextSharedMap)) {
        nextSharedMap[accId] = list.map(markSettledFn);
      }
      for (const { sharedId, tx } of newSharedTxs) {
        nextSharedMap[sharedId] = sortTransactionsList([
          tx,
          ...(nextSharedMap[sharedId] || []).filter(t => t.id !== tx.id),
        ]);
      }
      sharedTransactionsMapRef.current = nextSharedMap;
      setSharedTransactionsMap(nextSharedMap);
    }

    if (currentUser) {
      const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      for (const u of updatedPrivateTxs) {
        operations.push(b => b.set(doc(db, 'users', currentUser.uid, 'transactions', u.id), sanitizeTx(u)));
      }
      for (const n of newPrivateTxs) {
        operations.push(b => b.set(doc(db, 'users', currentUser.uid, 'transactions', n.id), sanitizeTx(n)));
      }
      for (const { sharedId, tx } of [...updatedSharedTxs, ...newSharedTxs]) {
        operations.push(b => b.set(doc(db, 'sharedAccounts', sharedId, 'transactions', tx.id), sanitizeTx(tx)));
      }
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.WRITE, `users/${currentUser.uid}/transactions`);
        setSyncError(`Repayment saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  // Session Tag Multi-Select actions
  const toggleSessionTag = (tagId: string) => {
    const targetTag = tags.find(t => t.id === tagId && !t.isArchived);
    if (!targetTag) return;

    if (targetTag.isPinnedAlwaysActive) {
      setSuppressedPinnedTagIds(prev =>
        prev.includes(tagId) ? prev.filter(id => id !== tagId) : [...prev, tagId]
      );
      setSessionTagIdsState(prev => prev.filter(id => id !== tagId));
    } else {
      setSessionTagIdsState(prev =>
        prev.includes(tagId) ? prev.filter(id => id !== tagId) : [...prev, tagId]
      );
    }
  };

  const setSessionTagIds = (tagIds: string[]) => {
    const pinnedIds = tags.filter(t => t.isPinnedAlwaysActive && !t.isArchived).map(t => t.id);
    setSessionTagIdsState(tagIds.filter(id => !pinnedIds.includes(id)));
    setSuppressedPinnedTagIds(pinnedIds.filter(id => !tagIds.includes(id)));
  };

  const clearSessionTags = () => {
    const pinnedIds = tags.filter(t => t.isPinnedAlwaysActive && !t.isArchived).map(t => t.id);
    setSessionTagIdsState([]);
    setSuppressedPinnedTagIds(pinnedIds);
  };

  // Legacy single group compatibility
  const setSessionGroupId = (id: string | null) => {
    if (!id || id === 'none') {
      clearSessionTags();
    } else {
      setSessionTagIds([id]);
    }
  };

  const clearSessionGroup = () => {
    clearSessionTags();
  };

  const addTag = (tagData: Omit<TagItem, 'id' | 'order' | 'createdAt'>) => {
    const cleanName = (tagData.name || '').trim().slice(0, 100);
    if (!cleanName) return;
    const cleanBudget =
      tagData.budget !== undefined && tagData.budget !== null
        ? Math.max(0, round2(Number(tagData.budget) || 0))
        : undefined;
    const newTag: TagItem = {
      ...tagData,
      name: cleanName,
      budget: cleanBudget,
      id: `tag-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      order: tags.length,
      createdAt: new Date().toISOString(),
    };
    const next = [...tags, newTag];
    setTags(next);
    saveScopedData(STORAGE_KEYS.TAGS, currentUser ? currentUser.uid : null, next);
    saveScopedData(STORAGE_KEYS.OCCASIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeTag(newTag);
      // Dual-write to groups subcollection for Firestore security rule compliance and backwards compatibility
      setDoc(doc(db, 'users', currentUser.uid, 'groups', newTag.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/groups/${newTag.id}`);
        setSyncError(`Tag saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const updateTag = (id: string, partial: Partial<TagItem>) => {
    const existing = tags.find(t => t.id === id);
    if (!existing) return;
    const cleanPartial: Partial<TagItem> = { ...partial };
    if (cleanPartial.name !== undefined) {
      const trimmed = cleanPartial.name.trim().slice(0, 100);
      if (!trimmed) return;
      cleanPartial.name = trimmed;
    }
    if ('budget' in cleanPartial) {
      cleanPartial.budget =
        cleanPartial.budget !== undefined && cleanPartial.budget !== null
          ? Math.max(0, round2(Number(cleanPartial.budget) || 0))
          : undefined;
    }
    const updatedTag: TagItem = { ...existing, ...cleanPartial };
    const next = tags.map(t => (t.id === id ? updatedTag : t));
    setTags(next);
    saveScopedData(STORAGE_KEYS.TAGS, currentUser ? currentUser.uid : null, next);
    saveScopedData(STORAGE_KEYS.OCCASIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeTag(updatedTag);
      setDoc(doc(db, 'users', currentUser.uid, 'groups', id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/groups/${id}`);
        setSyncError(`Tag updated on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const deleteTag = (id: string) => {
    const next = tags.filter(t => t.id !== id);
    setTags(next);
    setSessionTagIdsState(prev => prev.filter(tid => tid !== id));
    setSuppressedPinnedTagIds(prev => prev.filter(tid => tid !== id));
    saveScopedData(STORAGE_KEYS.TAGS, currentUser ? currentUser.uid : null, next);
    saveScopedData(STORAGE_KEYS.OCCASIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      deleteDoc(doc(db, 'users', currentUser.uid, 'groups', id)).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${currentUser.uid}/groups/${id}`);
        setSyncError(`Tag deleted on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
    if (budgetConfigRef.current.tagBudgets[id]) {
      updateBudgetConfig(prev => {
        const nextTagBudgets = { ...prev.tagBudgets };
        delete nextTagBudgets[id];
        return { ...prev, tagBudgets: nextTagBudgets };
      });
    }
  };

  const reorderTags = (orderedIds: string[]) => {
    const map = new Map<string, TagItem>(tags.map(t => [t.id, t]));
    const reordered: TagItem[] = [];
    orderedIds.forEach((id, index) => {
      const item = map.get(id);
      if (item) {
        reordered.push({ ...item, order: index });
        map.delete(id);
      }
    });
    Array.from(map.values()).forEach((item, index) => {
      reordered.push({ ...item, order: reordered.length + index });
    });
    setTags(reordered);
    saveScopedData(STORAGE_KEYS.TAGS, currentUser ? currentUser.uid : null, reordered);
    saveScopedData(STORAGE_KEYS.OCCASIONS, currentUser ? currentUser.uid : null, reordered);

    if (currentUser && reordered.length > 0) {
      const batch = writeBatch(db);
      for (const t of reordered) {
        const ref = doc(db, 'users', currentUser.uid, 'groups', t.id);
        batch.set(ref, sanitizeTag(t));
      }
      batch.commit().catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/groups`);
        setSyncError(`Tag order saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const togglePinTag = (id: string) => {
    const next = tags.map(t => {
      if (t.id === id) {
        return { ...t, isPinnedAlwaysActive: !t.isPinnedAlwaysActive };
      }
      return t;
    });
    setTags(next);
    setSuppressedPinnedTagIds(prev => prev.filter(tid => tid !== id));
    saveScopedData(STORAGE_KEYS.TAGS, currentUser ? currentUser.uid : null, next);
    saveScopedData(STORAGE_KEYS.OCCASIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser && next.length > 0) {
      const batch = writeBatch(db);
      for (const t of next) {
        const ref = doc(db, 'users', currentUser.uid, 'groups', t.id);
        batch.set(ref, sanitizeTag(t));
      }
      batch.commit().catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/groups`);
        setSyncError(`Pin status saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  // Legacy aliases
  const addGroup = addTag;
  const updateGroup = updateTag;
  const deleteGroup = deleteTag;
  const reorderGroups = reorderTags;
  const togglePinGroup = togglePinTag;

  const setDefaultAccount = (accountId: string | null) => {
    if (accountId === null || accountId === NO_DEFAULT_ACCOUNT_SENTINEL) {
      setDefaultAccountId(NO_DEFAULT_ACCOUNT_SENTINEL);
      saveScopedData(
        STORAGE_KEYS.DEFAULT_ACCOUNT_ID,
        currentUser ? currentUser.uid : null,
        NO_DEFAULT_ACCOUNT_SENTINEL
      );

      const nextPrivate: Account[] = privateAccountsRef.current.map((a, idx) => ({
        ...a,
        isDefault: false,
        order: a.order ?? idx,
      }));
      privateAccountsRef.current = nextPrivate;
      setPrivateAccounts(nextPrivate);
      saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, nextPrivate);

      if (currentUser) {
        const uid = currentUser.uid;
        const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [
          b =>
            b.set(
              doc(db, 'users', uid),
              { uid, defaultAccountId: NO_DEFAULT_ACCOUNT_SENTINEL, updatedAt: new Date().toISOString() },
              { merge: true }
            ),
          ...nextPrivate.map(a => (b: ReturnType<typeof writeBatch>) =>
            b.set(doc(db, 'users', uid, 'accounts', a.id), sanitizeAccount(a))
          ),
        ];
        commitBatchesInChunks(operations, 400).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/accounts`);
          setSyncError(`Account pin update saved on device. Cloud sync pending (${errInfo.error})`);
          if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
        });
      }
      return;
    }

    const target = accountsRef.current.find(a => a.id === accountId);
    if (!target) return;

    setDefaultAccountId(accountId);
    saveScopedData(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, currentUser ? currentUser.uid : null, accountId);

    const nextPrivate: Account[] = privateAccountsRef.current.map((a, idx) => ({
      ...a,
      isDefault: a.id === accountId,
      order: a.order ?? idx,
    }));
    privateAccountsRef.current = nextPrivate;
    setPrivateAccounts(nextPrivate);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, nextPrivate);

    if (currentUser) {
      const uid = currentUser.uid;
      const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [
        b =>
          b.set(
            doc(db, 'users', uid),
            { uid, defaultAccountId: accountId, updatedAt: new Date().toISOString() },
            { merge: true }
          ),
        ...nextPrivate.map(a => (b: ReturnType<typeof writeBatch>) =>
          b.set(doc(db, 'users', uid, 'accounts', a.id), sanitizeAccount(a))
        ),
      ];
      commitBatchesInChunks(operations, 400).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/accounts`);
        setSyncError(`Default account saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const reorderAccounts = (orderedIds: string[]) => {
    const nextOrderMap: Record<string, number> = {};
    orderedIds.forEach((id, idx) => {
      nextOrderMap[id] = idx;
    });
    accountsRef.current.forEach(acc => {
      if (nextOrderMap[acc.id] === undefined) {
        nextOrderMap[acc.id] = Object.keys(nextOrderMap).length;
      }
    });
    setAccountOrderMap(nextOrderMap);
    saveScopedData(STORAGE_KEYS.ACCOUNT_ORDER, currentUser ? currentUser.uid : null, nextOrderMap);

    const nextPrivate = privateAccountsRef.current
      .map(a => ({
        ...a,
        order: nextOrderMap[a.id] ?? a.order ?? 999,
      }))
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));

    privateAccountsRef.current = nextPrivate;
    setPrivateAccounts(nextPrivate);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, nextPrivate);

    if (currentUser && nextPrivate.length > 0) {
      const batch = writeBatch(db);
      for (const a of nextPrivate) {
        const ref = doc(db, 'users', currentUser.uid, 'accounts', a.id);
        batch.set(ref, sanitizeAccount(a));
      }
      batch.commit().catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/accounts`);
        setSyncError(`Account order saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const reorderPeople = (orderedIds: string[]) => {
    const map = new Map<string, Person>(people.map(p => [p.id, p]));
    const reordered: Person[] = [];
    orderedIds.forEach((id, index) => {
      const item = map.get(id);
      if (item) {
        reordered.push({ ...item, order: index });
        map.delete(id);
      }
    });
    Array.from(map.values()).forEach((item, index) => {
      reordered.push({ ...item, order: reordered.length + index });
    });
    setPeople(reordered);
    saveScopedData(STORAGE_KEYS.PEOPLE, currentUser ? currentUser.uid : null, reordered);

    if (currentUser && reordered.length > 0) {
      const batch = writeBatch(db);
      for (const p of reordered) {
        const ref = doc(db, 'users', currentUser.uid, 'people', p.id);
        batch.set(ref, sanitizePerson(p));
      }
      batch.commit().catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/people`);
        setSyncError(`Person order saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const reorderCategories = (groupId: string, orderedCategoryIds: string[]) => {
    const targetGroup = categoryGroups.find(g => g.id === groupId);
    if (!targetGroup) return;

    const catMap = new Map<string, CategoryItem>(targetGroup.categories.map(c => [c.id, c]));
    const reorderedCats: CategoryItem[] = [];
    orderedCategoryIds.forEach((id, index) => {
      const item = catMap.get(id);
      if (item) {
        reorderedCats.push({ ...item, order: index });
        catMap.delete(id);
      }
    });
    Array.from(catMap.values()).forEach((item, index) => {
      reorderedCats.push({ ...item, order: reorderedCats.length + index });
    });

    const updatedGroup: CategoryGroup = {
      ...targetGroup,
      categories: reorderedCats,
    };
    const next = categoryGroups.map(g => (g.id === groupId ? updatedGroup : g));
    setCategoryGroups(next);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeCategoryGroup(updatedGroup);
      setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', groupId), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${groupId}`);
        setSyncError(`Category order saved on device. Cloud sync pending (${errInfo.error})`);
        if (isNetworkOfflineError(err)) setCloudSyncStatus('offline');
      });
    }
  };

  const triggerFileDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  };

  const getBackupJson = () => {
    const exportedAt = new Date().toISOString();
    const now = new Date();
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const timePart = `${pad2(now.getHours())}${pad2(now.getMinutes())}`;
    const filename = `skei-backup-${getLocalTodayDateString()}-${timePart}.json`;
    const payload = {
      version: 2,
      appName: 'Skei',
      exportedAt,
      language,
      mainCurrency,
      recentCurrencies,
      ...(defaultAccountId ? { defaultAccountId } : {}),
      ...(hiddenQuickLogAccountIds.length > 0 ? { hiddenQuickLogAccountIds } : {}),
      includeSharedInTotals,
      budgetConfig,
      accounts,
      categoryGroups,
      transactions,
      recurringMovements,
      people,
      tags,
      groups: tags, // Legacy alias
    };
    const categoriesCount = categoryGroups.reduce(
      (sum, grp) => sum + (Array.isArray(grp.categories) ? grp.categories.length : 0),
      0
    );
    return {
      filename,
      content: JSON.stringify(payload, null, 2),
      exportedAt,
      counts: {
        accounts: accounts.length,
        transactions: transactions.length,
        categories: categoriesCount,
        people: people.length,
        tags: tags.length,
        recurringMovements: recurringMovements.length,
      },
    };
  };

  const exportJSON = () => {
    const { content } = getBackupJson();
    const blob = new Blob([content], { type: 'application/json' });
    triggerFileDownload(blob, `skei-backup-${getLocalTodayDateString()}.json`);
  };

  const exportCSV = () => {
    const headers = [
      'ID',
      'Date',
      'Type',
      'Amount',
      'Main Currency',
      'Original Amount',
      'Original Currency',
      'Exchange Rate',
      'Rate Status',
      'Received Amount',
      'Conversion Difference',
      'Account',
      'To Account',
      'Category',
      'Group',
      'Tags',
      'Note',
      'Location',
      'Owed By',
      'Owed Amount',
      'Settled',
      'Sub-items',
    ];
    const rows = transactions.map(t => {
      const acc = accounts.find(a => a.id === t.accountId)?.name || t.accountId;
      const toAcc = t.toAccountId ? accounts.find(a => a.id === t.toAccountId)?.name || t.toAccountId : '';
      const owedPerson = t.owedByPersonId ? people.find(p => p.id === t.owedByPersonId)?.name || '' : '';
      const tagsList = (t.tags && t.tags.length > 0)
        ? t.tags.map(tag => `#${tag}`).join('; ')
        : (t.occasionGroupId ? `#${tags.find(g => g.id === t.occasionGroupId)?.name || t.occasionGroupId}` : '');
      const locStr = t.location ? `${t.location.name}${t.location.address ? ` (${t.location.address})` : ''}` : '';
      let catName = '';
      let grpName = '';
      for (const g of categoryGroups) {
        if (g.id === t.groupId) grpName = g.name;
        const c = g.categories.find(c => c.id === t.categoryId);
        if (c) {
          catName = c.name;
          if (!grpName) grpName = g.name;
        }
      }
      const txMainCurr = t.mainCurrency || mainCurrency;
      const txOrigCurr = t.originalCurrency || txMainCurr;
      const txOrigAmt = t.originalAmount !== undefined ? t.originalAmount : t.amount;
      const txRate = t.exchangeRate !== undefined ? t.exchangeRate.toFixed(6) : '1.000000';
      const rateStatus = t.isRateUnconfirmed ? 'Unconfirmed' : (t.rateSource || 'Confirmed');
      const subItemsSummary =
        t.subItems && t.subItems.length > 0
          ? t.subItems
              .map(s => `${s.name} (${s.amount.toFixed(2)}${s.itemType ? ` · ${s.itemType}` : ''})`)
              .join('; ')
          : '';
      return [
        `"${t.id}"`,
        `"${t.date}"`,
        `"${t.type}"`,
        `"${t.amount.toFixed(2)}"`,
        `"${txMainCurr}"`,
        `"${txOrigAmt.toFixed(2)}"`,
        `"${txOrigCurr}"`,
        `"${txRate}"`,
        `"${rateStatus}"`,
        `"${t.receivedAmount !== undefined ? t.receivedAmount.toFixed(2) : ''}"`,
        `"${t.conversionDifference !== undefined ? t.conversionDifference.toFixed(2) : ''}"`,
        `"${acc.replace(/"/g, '""')}"`,
        `"${toAcc.replace(/"/g, '""')}"`,
        `"${catName.replace(/"/g, '""')}"`,
        `"${grpName.replace(/"/g, '""')}"`,
        `"${tagsList.replace(/"/g, '""')}"`,
        `"${(t.note || '').replace(/"/g, '""')}"`,
        `"${locStr.replace(/"/g, '""')}"`,
        `"${owedPerson.replace(/"/g, '""')}"`,
        `"${t.owedAmount ? t.owedAmount.toFixed(2) : ''}"`,
        `"${t.isSettled ? 'Yes' : 'No'}"`,
        `"${subItemsSummary.replace(/"/g, '""')}"`,
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerFileDownload(blob, `skei-transactions-${getLocalTodayDateString()}.csv`);
  };

  const importJSON = async (jsonString: string): Promise<boolean> => {
    try {
      const cleanedJson = jsonString.replace(/^\uFEFF/, '').trim();
      const raw = JSON.parse(cleanedJson);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return false;
      }
      const data = raw as Record<string, unknown>;
      if (
        !Array.isArray(data.accounts) ||
        !Array.isArray(data.transactions) ||
        !Array.isArray(data.categoryGroups)
      ) {
        return false;
      }

      const rawPrivateAccounts = (data.accounts as Account[])
        .filter((a): a is Account => Boolean(a && typeof a === 'object' && !a.isShared))
        .map((a, idx) => ({
          ...a,
          id: normalizeValidDocId(a.id, `acc-imp-${idx}`),
          name: typeof a.name === 'string' && a.name.trim() ? a.name.trim().slice(0, 100) : 'Account',
          type:
            a.type === 'checking' ||
            a.type === 'savings' ||
            a.type === 'credit' ||
            a.type === 'cash' ||
            a.type === 'investment'
              ? a.type
              : ('checking' as const),
          initialBalance: Number.isFinite(Number(a.initialBalance)) ? Number(a.initialBalance) : 0,
          color: resolveAccountColor(a),
          isShared: false,
        }));

      const rawCategoryGroups = (data.categoryGroups as CategoryGroup[])
        .filter((g): g is CategoryGroup => Boolean(g && typeof g === 'object'))
        .map((g, idx) => ({
          ...g,
          id: normalizeValidDocId(g.id, `grp-imp-${idx}`),
          name: typeof g.name === 'string' && g.name.trim() ? g.name.trim().slice(0, 100) : 'Group',
          categories: Array.isArray(g.categories)
            ? g.categories
                .filter((c): c is NonNullable<typeof g.categories>[number] => Boolean(c && typeof c === 'object'))
                .map((c, cIdx) => ({
                  ...c,
                  id: normalizeValidDocId(c.id, `cat-imp-${idx}-${cIdx}`),
                  groupId: normalizeValidDocId(g.id, `grp-imp-${idx}`),
                  name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 100) : 'Category',
                  icon: c.icon || 'Tag',
                  color: c.color || '#64748b',
                  kind: c.kind === 'income' ? ('income' as const) : ('expense' as const),
                }))
            : [],
        }));
      const ensuredGroups = ensureRepaymentVarianceCategories(rawCategoryGroups).groups;

      const normalizedTransactions = (data.transactions as Transaction[])
        .filter((tx): tx is Transaction => Boolean(tx && typeof tx === 'object' && !tx.sharedAccountId))
        .map((tx, idx) => {
          const safeTx: Transaction = {
            ...tx,
            id: normalizeValidDocId(tx.id, `tx-imp-${idx}`),
            accountId: normalizeValidDocId(
              tx.accountId,
              rawPrivateAccounts[0]?.id || 'acc-default'
            ),
            amount: Number.isFinite(Number(tx.amount)) ? Number(tx.amount) : 0,
            type:
              tx.type === 'expense' || tx.type === 'income' || tx.type === 'transfer'
                ? tx.type
                : 'expense',
            date:
              typeof tx.date === 'string' && tx.date.trim()
                ? tx.date.trim().slice(0, 100)
                : getLocalTodayDateString(),
          };
          return migrateLegacyRepaymentVarianceTx(safeTx, ensuredGroups).tx;
        });

      const rawTagsSource = Array.isArray(data.tags)
        ? data.tags
        : Array.isArray(data.groups)
        ? data.groups
        : [];
      const importedTags: TagItem[] = (rawTagsSource as TagItem[])
        .filter((tag): tag is TagItem => Boolean(tag && typeof tag === 'object'))
        .map((tag, idx) => ({
          ...tag,
          id: normalizeValidDocId(tag.id, `tag-imp-${idx}`),
          name: typeof tag.name === 'string' && tag.name.trim() ? tag.name.trim().slice(0, 100) : 'Tag',
          emoji: sanitizeEmoji(tag.emoji, '🏷️'),
        }));

      const importedPeople: Person[] = Array.isArray(data.people)
        ? (data.people as Person[])
            .filter((p): p is Person => Boolean(p && typeof p === 'object'))
            .map((p, idx) => ({
              ...p,
              id: normalizeValidDocId(p.id, `person-imp-${idx}`),
              name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 100) : 'Person',
              emoji: sanitizeEmoji(p.emoji, '👤'),
            }))
        : [];

      const importedRecurring: RecurringMovement[] = Array.isArray(data.recurringMovements)
        ? (data.recurringMovements as RecurringMovement[])
            .filter((rm): rm is RecurringMovement => Boolean(rm && typeof rm === 'object'))
            .map((rm, idx) => ({
              ...rm,
              id: normalizeValidDocId(rm.id, `rec-imp-${idx}`),
              accountId: normalizeValidDocId(
                rm.accountId,
                rawPrivateAccounts[0]?.id || 'acc-default'
              ),
            }))
        : [];

      const importedDefaultAccId =
        typeof data.defaultAccountId === 'string' && isValidFirestoreDocId(data.defaultAccountId)
          ? data.defaultAccountId.trim()
          : rawPrivateAccounts.find(a => a.isDefault)?.id || null;

      const importedHiddenAccIds = Array.isArray(data.hiddenQuickLogAccountIds)
        ? data.hiddenQuickLogAccountIds
            .filter((id): id is string => typeof id === 'string' && isValidFirestoreDocId(id))
            .slice(0, 100)
        : [];

      const importedIncludeShared =
        typeof data.includeSharedInTotals === 'boolean' ? data.includeSharedInTotals : null;

      const uid = currentUser?.uid ?? null;
      if (uid) {
        setCloudSyncStatus('syncing');
        setSyncProgress(30);
        setSyncStage('Importing backup to Google Cloud...');
        const [oldTx, oldAcc, oldGrp, oldPpl, oldCat, oldRec] = await Promise.all([
          getDocs(collection(db, 'users', uid, 'transactions')),
          getDocs(collection(db, 'users', uid, 'accounts')),
          getDocs(collection(db, 'users', uid, 'groups')),
          getDocs(collection(db, 'users', uid, 'people')),
          getDocs(collection(db, 'users', uid, 'categoryGroups')),
          getDocs(collection(db, 'users', uid, 'recurringMovements')),
        ]);

        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        oldTx.forEach(d => operations.push(b => b.delete(d.ref)));
        oldAcc.forEach(d => operations.push(b => b.delete(d.ref)));
        oldGrp.forEach(d => operations.push(b => b.delete(d.ref)));
        oldPpl.forEach(d => operations.push(b => b.delete(d.ref)));
        oldCat.forEach(d => operations.push(b => b.delete(d.ref)));
        oldRec.forEach(d => operations.push(b => b.delete(d.ref)));

        for (const acc of rawPrivateAccounts) {
          const cleanAcc = sanitizeAccount(acc);
          operations.push(b => b.set(doc(db, 'users', uid, 'accounts', cleanAcc.id as string), cleanAcc));
        }
        for (const catGrp of ensuredGroups) {
          const cleanGrp = sanitizeCategoryGroup(catGrp);
          operations.push(b => b.set(doc(db, 'users', uid, 'categoryGroups', cleanGrp.id as string), cleanGrp));
        }
        for (const tx of normalizedTransactions) {
          const cleanTx = sanitizeTx(tx);
          operations.push(b => b.set(doc(db, 'users', uid, 'transactions', cleanTx.id as string), cleanTx));
        }
        for (const tag of importedTags) {
          const cleanTag = sanitizeTag(tag);
          operations.push(b => b.set(doc(db, 'users', uid, 'groups', cleanTag.id as string), cleanTag));
        }
        for (const p of importedPeople) {
          const cleanPerson = sanitizePerson(p);
          operations.push(b => b.set(doc(db, 'users', uid, 'people', cleanPerson.id as string), cleanPerson));
        }
        for (const rm of importedRecurring) {
          const cleanRule = sanitizeRecurringMovement(rm);
          operations.push(b => b.set(doc(db, 'users', uid, 'recurringMovements', cleanRule.id as string), cleanRule));
        }

        const userPrefPatch: Record<string, unknown> = { uid, updatedAt: new Date().toISOString() };
        if (typeof data.mainCurrency === 'string' && data.mainCurrency.trim()) {
          userPrefPatch.currency = data.mainCurrency.trim().toUpperCase().slice(0, 10);
          if (Array.isArray(data.recentCurrencies)) {
            userPrefPatch.recentCurrencies = data.recentCurrencies
              .filter((c): c is string => typeof c === 'string')
              .slice(0, 15);
          }
        }
        if (data.language === 'en' || data.language === 'it') {
          userPrefPatch.language = data.language;
        }
        if (importedDefaultAccId) {
          userPrefPatch.defaultAccountId = importedDefaultAccId;
        }
        userPrefPatch.hiddenQuickLogAccountIds = importedHiddenAccIds;
        if (importedIncludeShared !== null) {
          userPrefPatch.includeSharedInTotals = importedIncludeShared;
        }
        if (data.budgetConfig !== undefined) {
          userPrefPatch.budgetConfig = normalizeBudgetConfig(data.budgetConfig);
        }
        operations.push(b => b.set(doc(db, 'users', uid), userPrefPatch, { merge: true }));

        // Await cloud write in chunks of 400 before updating local state
        await commitBatchesInChunks(operations, 400);

        setCloudSyncStatus('synced');
        setSyncProgress(100);
        setSyncStage('100% In Sync');
        setLastSyncedAt(new Date());
      }

      const sortedTxs = sortTransactionsList(normalizedTransactions);

      // Sync refs, state, and scoped storage cleanly
      privateAccountsRef.current = rawPrivateAccounts;
      categoryGroupsRef.current = ensuredGroups;
      privateTransactionsRef.current = sortedTxs;
      peopleRef.current = importedPeople;
      tagsRef.current = importedTags;
      recurringMovementsRef.current = importedRecurring;

      setPrivateAccounts(rawPrivateAccounts);
      setCategoryGroups(ensuredGroups);
      setPrivateTransactions(sortedTxs);
      setPeople(importedPeople);
      setTags(importedTags);
      setRecurringMovements(importedRecurring);

      saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, rawPrivateAccounts);
      saveScopedData(STORAGE_KEYS.GROUPS, uid, ensuredGroups);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, sortedTxs);
      saveScopedData(STORAGE_KEYS.PEOPLE, uid, importedPeople);
      saveScopedData(STORAGE_KEYS.TAGS, uid, importedTags);
      saveScopedData(STORAGE_KEYS.OCCASIONS, uid, importedTags);
      saveScopedData(STORAGE_KEYS.RECURRING, uid, importedRecurring);

      setDefaultAccountId(importedDefaultAccId);
      saveScopedData(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, uid, importedDefaultAccId);
      hiddenQuickLogAccountIdsRef.current = importedHiddenAccIds;
      setHiddenQuickLogAccountIds(importedHiddenAccIds);
      saveScopedData(STORAGE_KEYS.HIDDEN_QUICK_LOG_ACCOUNTS, uid, importedHiddenAccIds);

      const validTagIds = new Set(importedTags.map(t => t.id));
      setSessionTagIdsState(prev => prev.filter(id => validTagIds.has(id)));
      setSuppressedPinnedTagIds(prev => prev.filter(id => validTagIds.has(id)));

      if (importedIncludeShared !== null) {
        setIncludeSharedInTotalsState(importedIncludeShared);
        saveScopedData(STORAGE_KEYS.INCLUDE_SHARED_IN_TOTALS, uid, importedIncludeShared);
      }

      if (data.language === 'en' || data.language === 'it') {
        const importedLang: AppLanguage = data.language;
        languageRef.current = importedLang;
        setLanguageState(importedLang);
        saveScopedData(STORAGE_KEYS.LANGUAGE, uid, importedLang);
        saveScopedData(STORAGE_KEYS.LANGUAGE, null, importedLang);
      }
      if (typeof data.mainCurrency === 'string' && data.mainCurrency.trim()) {
        const normalizedCurr = data.mainCurrency.trim().toUpperCase().slice(0, 10);
        mainCurrencyRef.current = normalizedCurr;
        setMainCurrencyState(normalizedCurr);
        saveScopedData(STORAGE_KEYS.MAIN_CURRENCY, uid, normalizedCurr);
      }
      if (Array.isArray(data.recentCurrencies)) {
        const cleanedRecents = data.recentCurrencies
          .filter((c): c is string => typeof c === 'string')
          .slice(0, 15);
        recentCurrenciesRef.current = cleanedRecents;
        setRecentCurrenciesState(cleanedRecents);
        saveScopedData(STORAGE_KEYS.RECENT_CURRENCIES, uid, cleanedRecents);
      }
      if (data.budgetConfig !== undefined) {
        const importedBudget = normalizeBudgetConfig(data.budgetConfig);
        budgetConfigRef.current = importedBudget;
        setBudgetConfigState(importedBudget);
        saveScopedData(STORAGE_KEYS.BUDGET_CONFIG, uid, importedBudget);
      }

      return true;
    } catch (err) {
      console.error('Import failed:', err);
      const errInfo = handleFirestoreError(err, OperationType.WRITE, 'importJSON');
      setSyncError(`Import failed: ${errInfo.error}`);
      return false;
    }
  };

  // Account Sharing Operations
  const createInviteRecord = async (
    account: Account,
    defaultRole: 'editor' | 'manager',
    oldInviteCode?: string
  ): Promise<AccountInvite | null> => {
    if (!currentUser) return null;
    const nowIso = new Date().toISOString();
    const code = generateInviteCode();
    const ownerName = (
      account.ownerName ||
      currentUser.displayName ||
      currentUser.email?.split('@')[0] ||
      'Owner'
    ).slice(0, 150);

    const invite: AccountInvite = {
      code,
      accountId: account.id,
      ownerUid: account.ownerUid || currentUser.uid,
      ownerName,
      accountName: account.name.slice(0, 100),
      accountType: account.type,
      accountColor: (account.color || '#0284c7').slice(0, 50),
      accountIcon: (account.icon || 'Landmark').slice(0, 50),
      currency: (account.currency || mainCurrency).slice(0, 10),
      defaultRole,
      isActive: true,
      useCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const batch = writeBatch(db);
    if (oldInviteCode && oldInviteCode !== code) {
      batch.update(doc(db, 'accountInvites', oldInviteCode), {
        isActive: false,
        updatedAt: nowIso,
      });
    }
    batch.set(doc(db, 'accountInvites', code), invite);
    batch.update(doc(db, 'sharedAccounts', account.id), {
      activeInviteCode: code,
      updatedAt: nowIso,
    });
    await batch.commit();

    const nextShared = sharedAccountsRef.current.map(a =>
      a.id === account.id ? { ...a, activeInviteCode: code, updatedAt: nowIso } : a
    );
    sharedAccountsRef.current = nextShared;
    setSharedAccounts(nextShared);

    return invite;
  };

  const createSharedAccount = async (
    accountData: Omit<Account, 'id'>,
    defaultRole: 'editor' | 'manager' = 'editor'
  ): Promise<{ account: Account; invite: AccountInvite | null } | null> => {
    if (!currentUser) return null;
    const uid = currentUser.uid;
    const nowIso = new Date().toISOString();
    const ownerName = getCurrentActorName();
    const id = `acc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const ownerProfile: SharedMemberProfile = {
      uid,
      displayName: ownerName,
      ...(currentUser.photoURL ? { photoURL: currentUser.photoURL.slice(0, 1000) } : {}),
      role: 'owner',
      joinedAt: nowIso,
    };

    const nextOrderIdx = accountsRef.current.length;
    const sharedAcc: Account = {
      ...accountData,
      id,
      order: nextOrderIdx,
      createdAt: accountData.createdAt || nowIso,
      updatedAt: nowIso,
      isShared: true,
      ownerUid: uid,
      ownerName,
      memberUids: [uid],
      memberProfiles: { [uid]: ownerProfile },
    };

    const nextOrder = { ...accountOrderMap, [id]: nextOrderIdx };
    setAccountOrderMap(nextOrder);
    saveScopedData(STORAGE_KEYS.ACCOUNT_ORDER, uid, nextOrder);

    const nextSharedAccs = [...sharedAccountsRef.current, sharedAcc];
    sharedAccountsRef.current = nextSharedAccs;
    setSharedAccounts(nextSharedAccs);

    const nextSharedMap = {
      ...sharedTransactionsMapRef.current,
      [id]: [],
    };
    sharedTransactionsMapRef.current = nextSharedMap;
    setSharedTransactionsMap(nextSharedMap);

    await setDoc(doc(db, 'sharedAccounts', id), sanitizeSharedAccount(sharedAcc));
    const invite = await createInviteRecord(sharedAcc, defaultRole);
    const finalizedAcc = invite
      ? { ...sharedAcc, activeInviteCode: invite.code, updatedAt: invite.updatedAt }
      : sharedAcc;
    return { account: finalizedAcc, invite };
  };

  const shareAccount = async (
    accountId: string,
    defaultRole: 'editor' | 'manager' = 'editor'
  ): Promise<{ inviteCode: string } | null> => {
    if (!currentUser) return null;
    const uid = currentUser.uid;
    const existingShared = sharedAccountsRef.current.find(a => a.id === accountId);

    if (existingShared) {
      if (!canManageAccountSettings(existingShared, uid)) return null;
      if (existingShared.activeInviteCode) {
        return { inviteCode: existingShared.activeInviteCode };
      }
      const created = await createInviteRecord(existingShared, defaultRole);
      return created ? { inviteCode: created.code } : null;
    }

    const privateAcc = privateAccountsRef.current.find(a => a.id === accountId);
    if (!privateAcc) return null;

    const nowIso = new Date().toISOString();
    const ownerName = getCurrentActorName();
    const ownerProfile: SharedMemberProfile = {
      uid,
      displayName: ownerName,
      ...(currentUser.photoURL ? { photoURL: currentUser.photoURL.slice(0, 1000) } : {}),
      role: 'owner',
      joinedAt: nowIso,
    };

    const promotedAccount: Account = {
      ...privateAcc,
      isShared: true,
      ownerUid: uid,
      ownerName,
      memberUids: [uid],
      memberProfiles: { [uid]: ownerProfile },
      updatedAt: nowIso,
    };

    // Collect all existing movements on this account
    const matchingPrivateTxs: Transaction[] = privateTransactionsRef.current.filter(
      (t: Transaction) => t.accountId === accountId || t.toAccountId === accountId
    );

    // Also pick up any cross-account transfers currently stored in OTHER existing shared accounts that touch this newly-shared accountId
    const crossSharedTransfers: Transaction[] = [];
    for (const [otherSid, otherList] of Object.entries(sharedTransactionsMapRef.current)) {
      if (otherSid === accountId) continue;
      for (const stx of otherList) {
        if (stx.type === 'transfer' && (stx.accountId === accountId || stx.toAccountId === accountId)) {
          crossSharedTransfers.push(stx);
        }
      }
    }

    const combinedRawTxs = deduplicateTransactionsById([
      ...matchingPrivateTxs,
      ...crossSharedTransfers,
    ]);
    const enrichedSharedTxs = combinedRawTxs.map(tx =>
      enrichSharedTxMetadata(tx, accountId, false)
    );
    const matchingTxIds = new Set(matchingPrivateTxs.map((t: Transaction) => t.id));

    // Preserve local position & default preference across promotion
    const currentIdx = accountsRef.current.findIndex(a => a.id === accountId);
    if (currentIdx >= 0 && accountOrderMap[accountId] === undefined) {
      const nextOrder = { ...accountOrderMap, [accountId]: currentIdx };
      setAccountOrderMap(nextOrder);
      saveScopedData(STORAGE_KEYS.ACCOUNT_ORDER, uid, nextOrder);
    }
    if (privateAcc.isDefault || defaultAccountId === accountId) {
      setDefaultAccountId(accountId);
      saveScopedData(STORAGE_KEYS.DEFAULT_ACCOUNT_ID, uid, accountId);
    }

    // Step 1: Promote account doc + migrate transactions so Firestore parent exists before invite creation
    const step1Ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [
      b => b.set(doc(db, 'sharedAccounts', accountId), sanitizeSharedAccount(promotedAccount)),
      b => b.delete(doc(db, 'users', uid, 'accounts', accountId)),
      ...(privateAcc.isDefault
        ? [
            (b: ReturnType<typeof writeBatch>) =>
              b.set(
                doc(db, 'users', uid),
                { uid, defaultAccountId: accountId, updatedAt: nowIso },
                { merge: true }
              ),
          ]
        : []),
    ];

    for (const tx of enrichedSharedTxs) {
      step1Ops.push(b =>
        b.set(doc(db, 'sharedAccounts', accountId, 'transactions', tx.id), sanitizeTx(tx))
      );
      if (matchingTxIds.has(tx.id)) {
        step1Ops.push(b => b.delete(doc(db, 'users', uid, 'transactions', tx.id)));
      }
    }

    // Update local state cleanly without duplicates
    const nextPrivateAccs = privateAccountsRef.current.filter(a => a.id !== accountId);
    privateAccountsRef.current = nextPrivateAccs;
    setPrivateAccounts(nextPrivateAccs);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, nextPrivateAccs);

    const nextPrivateTxs = privateTransactionsRef.current.filter(t => !matchingTxIds.has(t.id));
    privateTransactionsRef.current = nextPrivateTxs;
    setPrivateTransactions(nextPrivateTxs);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, nextPrivateTxs);

    const nextSharedAccs = [
      ...sharedAccountsRef.current.filter(a => a.id !== accountId),
      promotedAccount,
    ];
    sharedAccountsRef.current = nextSharedAccs;
    setSharedAccounts(nextSharedAccs);

    const nextSharedMap = {
      ...sharedTransactionsMapRef.current,
      [accountId]: sortTransactionsList(enrichedSharedTxs),
    };
    sharedTransactionsMapRef.current = nextSharedMap;
    setSharedTransactionsMap(nextSharedMap);

    await commitBatchesInChunks(step1Ops, 400);

    // Step 2: Create active invite record (isSharedAccountManagerById now passes)
    const invite = await createInviteRecord(promotedAccount, defaultRole);
    return invite ? { inviteCode: invite.code } : null;
  };

  const getSharedInviteForAccount = async (accountId: string): Promise<AccountInvite | null> => {
    const acc = sharedAccountsRef.current.find(a => a.id === accountId);
    if (!acc?.activeInviteCode) return null;
    try {
      const snap = await getDoc(doc(db, 'accountInvites', acc.activeInviteCode));
      if (!snap.exists()) return null;
      const data = snap.data() as AccountInvite;
      return data.isActive ? data : null;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `accountInvites/${acc.activeInviteCode}`);
      return null;
    }
  };

  const updateSharedInviteRole = async (
    accountId: string,
    defaultRole: 'editor' | 'manager'
  ): Promise<void> => {
    if (!currentUser) return;
    const acc = sharedAccountsRef.current.find(a => a.id === accountId);
    if (!acc || !acc.activeInviteCode || !canManageAccountSettings(acc, currentUser.uid)) return;
    await updateDoc(doc(db, 'accountInvites', acc.activeInviteCode), {
      defaultRole,
      updatedAt: new Date().toISOString(),
    });
  };

  const regenerateAccountInvite = async (
    accountId: string,
    defaultRole: 'editor' | 'manager' = 'editor'
  ): Promise<AccountInvite | null> => {
    if (!currentUser) return null;
    const acc = sharedAccountsRef.current.find(a => a.id === accountId);
    if (!acc || !canManageAccountSettings(acc, currentUser.uid)) return null;
    return createInviteRecord(acc, defaultRole, acc.activeInviteCode);
  };

  const revokeAccountInvite = async (accountId: string): Promise<void> => {
    if (!currentUser) return;
    const acc = sharedAccountsRef.current.find(a => a.id === accountId);
    if (!acc || !canManageAccountSettings(acc, currentUser.uid)) return;
    const nowIso = new Date().toISOString();
    const batch = writeBatch(db);
    if (acc.activeInviteCode) {
      batch.update(doc(db, 'accountInvites', acc.activeInviteCode), {
        isActive: false,
        updatedAt: nowIso,
      });
    }
    batch.update(doc(db, 'sharedAccounts', accountId), {
      activeInviteCode: deleteField(),
      updatedAt: nowIso,
    });
    await batch.commit();

    const nextShared = sharedAccountsRef.current.map(a => {
      if (a.id !== accountId) return a;
      const copy = { ...a, updatedAt: nowIso };
      delete copy.activeInviteCode;
      return copy;
    });
    sharedAccountsRef.current = nextShared;
    setSharedAccounts(nextShared);
  };

  const lookupAccountInvite = async (
    rawCodeOrUrl: string
  ): Promise<{ invite?: AccountInvite; error?: string; alreadyMember?: boolean }> => {
    const code = parseInviteCodeFromInput(rawCodeOrUrl);
    if (!code || !/^[A-Za-z0-9_-]{6,64}$/.test(code)) {
      return { error: 'Please enter a valid Skei invite code or link.' };
    }
    try {
      const snap = await getDoc(doc(db, 'accountInvites', code));
      if (!snap.exists()) {
        return { error: 'This invite code was not found or has expired.' };
      }
      const invite = snap.data() as AccountInvite;
      if (!invite.isActive) {
        return { error: 'This invite link has been revoked by the account owner.' };
      }
      const alreadyMember = sharedAccountsRef.current.some(a => a.id === invite.accountId);
      return { invite, alreadyMember };
    } catch (err) {
      const errInfo = handleFirestoreError(err, OperationType.GET, `accountInvites/${code}`);
      return { error: errInfo.error || 'Could not verify invite right now.' };
    }
  };

  const joinSharedAccount = async (
    rawCodeOrUrl: string
  ): Promise<{ success: boolean; accountId?: string; accountName?: string; error?: string }> => {
    if (!currentUser) {
      return { success: false, error: 'Sign in with Google to join a shared account.' };
    }
    const lookup = await lookupAccountInvite(rawCodeOrUrl);
    if (lookup.alreadyMember && lookup.invite) {
      return {
        success: true,
        accountId: lookup.invite.accountId,
        accountName: lookup.invite.accountName,
      };
    }
    if (lookup.error || !lookup.invite) {
      return { success: false, error: lookup.error || 'Invite not found.' };
    }

    const invite = lookup.invite;
    const uid = currentUser.uid;
    const nowIso = new Date().toISOString();
    const displayName = getCurrentActorName();
    const newProfile: SharedMemberProfile = {
      uid,
      displayName,
      ...(currentUser.photoURL ? { photoURL: currentUser.photoURL.slice(0, 1000) } : {}),
      role: invite.defaultRole,
      joinedAt: nowIso,
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'accountInvites', invite.code, 'redemptions', uid), {
        uid,
        code: invite.code,
        accountId: invite.accountId,
        redeemedAt: nowIso,
      });
      batch.update(doc(db, 'accountInvites', invite.code), {
        useCount: increment(1),
        updatedAt: nowIso,
      });
      batch.update(doc(db, 'sharedAccounts', invite.accountId), {
        memberUids: arrayUnion(uid),
        [`memberProfiles.${uid}`]: newProfile,
        updatedAt: nowIso,
      });
      await batch.commit();

      return {
        success: true,
        accountId: invite.accountId,
        accountName: invite.accountName,
      };
    } catch (err) {
      const errInfo = handleFirestoreError(err, OperationType.WRITE, `sharedAccounts/${invite.accountId}`);
      return {
        success: false,
        error: errInfo.error || 'Unable to join this shared account. Check that the invite is still active.',
      };
    }
  };

  const updateSharedMemberRole = async (
    accountId: string,
    targetUid: string,
    role: 'editor' | 'manager'
  ): Promise<void> => {
    if (!currentUser) return;
    const acc = sharedAccountsRef.current.find(a => a.id === accountId);
    if (!acc || targetUid === acc.ownerUid || !canManageAccountSettings(acc, currentUser.uid)) return;
    const nowIso = new Date().toISOString();

    await updateDoc(doc(db, 'sharedAccounts', accountId), {
      [`memberProfiles.${targetUid}.role`]: role,
      updatedAt: nowIso,
    });
  };

  const removeSharedMember = async (accountId: string, targetUid: string): Promise<void> => {
    if (!currentUser) return;
    const acc = sharedAccountsRef.current.find(a => a.id === accountId);
    if (!acc || targetUid === acc.ownerUid || !canManageAccountSettings(acc, currentUser.uid)) return;
    const nowIso = new Date().toISOString();

    await updateDoc(doc(db, 'sharedAccounts', accountId), {
      memberUids: arrayRemove(targetUid),
      [`memberProfiles.${targetUid}`]: deleteField(),
      updatedAt: nowIso,
    });
  };

  const leaveSharedAccount = async (accountId: string): Promise<void> => {
    if (!currentUser) return;
    const uid = currentUser.uid;
    const acc = sharedAccountsRef.current.find(a => a.id === accountId);
    if (!acc || acc.ownerUid === uid) return;
    const nowIso = new Date().toISOString();

    await updateDoc(doc(db, 'sharedAccounts', accountId), {
      memberUids: arrayRemove(uid),
      [`memberProfiles.${uid}`]: deleteField(),
      updatedAt: nowIso,
    });

    const nextShared = sharedAccountsRef.current.filter(a => a.id !== accountId);
    sharedAccountsRef.current = nextShared;
    setSharedAccounts(nextShared);

    const nextMap = { ...sharedTransactionsMapRef.current };
    delete nextMap[accountId];
    sharedTransactionsMapRef.current = nextMap;
    setSharedTransactionsMap(nextMap);
  };

  const isUntouchedLedger = useMemo(() => {
    if (transactions.length > 0) return false;
    if (recurringMovements.length > 0) return false;
    if (people.length > 0) return false;
    if (tags.length > 0) return false;
    if (accounts.some(a => a.isShared || a.isArchived || Boolean(a.lastReconciledAt))) {
      return false;
    }
    if (accounts.length !== INITIAL_ACCOUNTS.length) return false;
    return INITIAL_ACCOUNTS.every(seed => {
      const match = accounts.find(a => a.id === seed.id);
      if (!match) return false;
      return (
        match.name === seed.name &&
        match.type === seed.type &&
        Math.abs(Number(match.initialBalance) || 0) < 0.0001
      );
    });
  }, [accounts, transactions.length, recurringMovements.length, people.length, tags.length]);

  return (
    <LedgerContext.Provider
      value={{
        accounts,
        categoryGroups,
        transactions,
        recurringMovements,
        people,
        groups,
        activeGroupId,
        sessionGroupId,
        groupSummaries,
        // Tags
        tags,
        activeTagIds,
        sessionTagIds,
        tagSummaries,
        addTag,
        updateTag,
        deleteTag,
        reorderTags,
        togglePinTag,
        toggleSessionTag,
        setSessionTagIds,
        clearSessionTags,
        personDebtSummaries,
        totalPendingOwed,
        calculatedBalances,
        futureBalancesDelta,
        futureTxCounts,
        projectedBalances,
        totalNetWorth,
        dataCheckReport,
        debtReopenedNotice,
        dismissDebtReopenedNotice,
        undoNotice,
        recentlyRestoredTxIds,
        pushUndoNotice,
        dismissUndoNotice,
        triggerUndo,
        sharedCategoryMembers,
        sharedSubcategoryMembers,
        sharedTagMembers,
        sharedPersonMembers,
        derivedSharedTags,
        derivedSharedPeople,
        derivedSharedCategories,
        mainCurrency,
        mainCurrencySymbol,
        recentCurrencies,
        language,
        setLanguage,
        setMainCurrency,
        recordRecentCurrency,
        formatCurrency,
        formatEUR,
        monthStats,
        categoryGroupStats,
        budgetConfig,
        budgetSnapshot,
        updateBudgetConfig,
        resetCategoryRollover,
        resetTagRollover,
        currentUser,
        isAuthReady,
        isCloudHydrated,
        isUntouchedLedger,
        onboardingCompleted,
        onboardingStepIndex,
        setOnboardingStepIndex,
        isOnboardingOpen,
        openOnboardingTour,
        completeOnboarding,
        sharedAccountsIntroDismissed,
        dismissSharedAccountsIntro,
        cloudSyncStatus,
        syncProgress,
        syncStage,
        lastSyncedAt,
        syncError,
        dismissSyncError,
        isSessionExpired,
        reauthenticate,
        pendingConflict,
        resolveConflict,
        signInWithGoogle,
        signOutUser,
        syncNow,
        clearDeviceCacheAndSignOut,
        resetCloudDatabase,
        resetToInitial,
        addTransaction,
        updateTransaction,
        batchUpdateTransactions,
        deleteTransaction,
        batchDeleteTransactions,
        restoreTransactionsSnapshot,
        uniteTransactionsIntoGroup,
        splitGroupedTransaction,
        extractSubItemFromGroup,
        transferFunds,
        addRecurringMovement,
        updateRecurringMovement,
        deleteRecurringMovement,
        toggleRecurringMovementActive,
        addAccount,
        updateAccount,
        deleteAccount,
        setDefaultAccount,
        addPerson,
        updatePerson,
        archivePerson,
        deletePerson,
        settleRepayment,
        setSessionGroupId,
        clearSessionGroup,
        addGroup,
        updateGroup,
        deleteGroup,
        reorderGroups,
        reorderAccounts,
        reorderPeople,
        reorderCategories,
        togglePinGroup,
        updateCategoryGroupTarget,
        addCategoryItem,
        updateCategoryItem,
        deleteCategoryItem,
        addSubcategory,
        updateSubcategory,
        deleteSubcategory,
        getBackupJson,
        exportJSON,
        exportCSV,
        importJSON,
        includeSharedInTotals,
        setIncludeSharedInTotals,
        hasSharedAccounts,
        createSharedAccount,
        shareAccount,
        getSharedInviteForAccount,
        updateSharedInviteRole,
        regenerateAccountInvite,
        revokeAccountInvite,
        lookupAccountInvite,
        joinSharedAccount,
        updateSharedMemberRole,
        removeSharedMember,
        leaveSharedAccount,
      }}
    >
      {children}
    </LedgerContext.Provider>
  );
};

export const useLedger = () => {
  const context = useContext(LedgerContext);
  if (!context) {
    throw new Error('useLedger must be used within a LedgerProvider');
  }
  return context;
};
