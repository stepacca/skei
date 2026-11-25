import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Account, CategoryGroup, CategoryItem, Subcategory, Transaction, TransactionType, Person, RepaymentPayload, TagItem, GroupOccasion, TagSummary, GroupOccasionSummary, RecurringMovement, RateSource } from '../types';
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
import { getLocalTodayDateString } from '../utils/format';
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
  getDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  writeBatch,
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
}

export interface PersonDebtSummary {
  person: Person;
  totalOwed: number;
  totalSettled: number;
  openCount: number;
  openTransactions: Transaction[];
  settledTransactions: Transaction[];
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
  totalNetWorth: number;
  mainCurrency: string;
  mainCurrencySymbol: string;
  recentCurrencies: string[];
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
  // Cloud & Auth State
  currentUser: User | null;
  isAuthReady: boolean;
  onboardingCompleted: boolean | null;
  isOnboardingOpen: boolean;
  openOnboardingTour: () => void;
  completeOnboarding: () => Promise<void>;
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
  deleteTransaction: (id: string) => void;
  transferFunds: (payload: TransferPayload) => void;
  // Recurring Movements
  addRecurringMovement: (rule: Omit<RecurringMovement, 'id' | 'createdAt'> & { id?: string; createdAt?: string }) => void;
  updateRecurringMovement: (id: string, partial: Partial<RecurringMovement>) => void;
  deleteRecurringMovement: (id: string) => void;
  toggleRecurringMovementActive: (id: string) => void;
  addAccount: (account: Omit<Account, 'id'>) => void;
  updateAccount: (id: string, account: Partial<Account>) => void;
  deleteAccount: (id: string) => void;
  setDefaultAccount: (accountId: string) => void;
  addPerson: (person: Omit<Person, 'id' | 'createdAt'>) => void;
  updatePerson: (id: string, partial: Partial<Person>) => void;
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
  exportJSON: () => void;
  exportCSV: () => void;
  importJSON: (jsonString: string) => Promise<boolean>;
}

const LedgerContext = createContext<LedgerContextType | null>(null);

const STORAGE_KEYS = {
  ACCOUNTS: 'skei_accounts_v2',
  GROUPS: 'skei_groups_v2',
  TRANSACTIONS: 'skei_transactions_v2',
  PEOPLE: 'skei_people_v2',
  OCCASIONS: 'skei_occasions_v2',
  TAGS: 'skei_tags_v2',
  RECURRING: 'skei_recurring_v2',
  MAIN_CURRENCY: 'skei_main_currency_v1',
  RECENT_CURRENCIES: 'skei_recent_currencies_v1',
  ONBOARDING_COMPLETED: 'skei_onboarding_completed_v1',
};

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

// Data sanitizers to strictly enforce Firestore security rules and eliminate undefined fields
function sanitizeTx(tx: Transaction): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: tx.id,
    type: tx.type,
    amount: Number(tx.amount) || 0,
    accountId: tx.accountId,
    date: tx.date,
  };
  if (tx.createdAt) clean.createdAt = tx.createdAt;
  if (tx.updatedAt) clean.updatedAt = tx.updatedAt;
  if (tx.toAccountId && tx.toAccountId.trim()) clean.toAccountId = tx.toAccountId.trim();
  if (tx.categoryId && tx.categoryId.trim()) clean.categoryId = tx.categoryId.trim();
  if (tx.subcategoryId && tx.subcategoryId.trim()) clean.subcategoryId = tx.subcategoryId.trim();
  if (tx.groupId && tx.groupId.trim()) clean.groupId = tx.groupId.trim();
  if (tx.occasionGroupId && tx.occasionGroupId.trim()) clean.occasionGroupId = tx.occasionGroupId.trim();
  if (tx.owedByPersonId && tx.owedByPersonId.trim()) clean.owedByPersonId = tx.owedByPersonId.trim();
  if (typeof tx.owedAmount === 'number') clean.owedAmount = tx.owedAmount;
  if (typeof tx.originalOwedAmount === 'number') clean.originalOwedAmount = tx.originalOwedAmount;
  if (typeof tx.originalAmount === 'number') clean.originalAmount = tx.originalAmount;
  if (tx.originalCurrency && tx.originalCurrency.trim()) {
    clean.originalCurrency = tx.originalCurrency.trim().toUpperCase().slice(0, 10);
  }
  if (tx.mainCurrency && tx.mainCurrency.trim()) {
    clean.mainCurrency = tx.mainCurrency.trim().toUpperCase().slice(0, 10);
  }
  if (typeof tx.exchangeRate === 'number' && isFinite(tx.exchangeRate) && tx.exchangeRate > 0) {
    clean.exchangeRate = tx.exchangeRate;
  }
  if (tx.rateSource) clean.rateSource = tx.rateSource;
  if (typeof tx.isRateUnconfirmed === 'boolean') clean.isRateUnconfirmed = tx.isRateUnconfirmed;
  if (typeof tx.receivedAmount === 'number' && isFinite(tx.receivedAmount)) {
    clean.receivedAmount = tx.receivedAmount;
  }
  if (typeof tx.conversionDifference === 'number' && isFinite(tx.conversionDifference)) {
    clean.conversionDifference = tx.conversionDifference;
  }
  if (typeof tx.isSettled === 'boolean') clean.isSettled = tx.isSettled;
  if (tx.note && tx.note.trim()) clean.note = tx.note.trim().slice(0, 255);
  if (typeof tx.isNoteCustom === 'boolean') clean.isNoteCustom = tx.isNoteCustom;
  if (tx.notes && tx.notes.trim()) clean.notes = tx.notes.trim().slice(0, 2000);
  if (tx.settledAt) clean.settledAt = tx.settledAt;
  if (tx.settledRepaymentId) clean.settledRepaymentId = tx.settledRepaymentId;
  if (tx.varianceTag) clean.varianceTag = tx.varianceTag;
  if (tx.recurringRuleId) clean.recurringRuleId = tx.recurringRuleId;
  if (Array.isArray(tx.tags) && tx.tags.length > 0) clean.tags = tx.tags;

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

  return clean;
}

function sanitizeRecurringMovement(rule: RecurringMovement): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: rule.id,
    type: rule.type,
    amount: Number(rule.amount) || 0,
    accountId: rule.accountId,
    frequency: rule.frequency,
    startDate: rule.startDate,
    nextDueDate: rule.nextDueDate,
    isActive: typeof rule.isActive === 'boolean' ? rule.isActive : true,
  };
  if (rule.interval) clean.interval = Number(rule.interval);
  if (rule.dayOfMonth !== undefined) clean.dayOfMonth = Number(rule.dayOfMonth);
  if (rule.dayOfWeek !== undefined) clean.dayOfWeek = Number(rule.dayOfWeek);
  if (rule.endDate) clean.endDate = rule.endDate;
  if (rule.lastGeneratedDate) clean.lastGeneratedDate = rule.lastGeneratedDate;
  if (rule.toAccountId && rule.toAccountId.trim()) clean.toAccountId = rule.toAccountId.trim();
  if (rule.categoryId && rule.categoryId.trim()) clean.categoryId = rule.categoryId.trim();
  if (rule.subcategoryId && rule.subcategoryId.trim()) clean.subcategoryId = rule.subcategoryId.trim();
  if (rule.groupId && rule.groupId.trim()) clean.groupId = rule.groupId.trim();
  if (rule.occasionGroupId && rule.occasionGroupId.trim()) clean.occasionGroupId = rule.occasionGroupId.trim();
  if (rule.note && rule.note.trim()) clean.note = rule.note.trim().slice(0, 255);
  if (rule.notes && rule.notes.trim()) clean.notes = rule.notes.trim().slice(0, 2000);
  if (Array.isArray(rule.tags) && rule.tags.length > 0) clean.tags = rule.tags;
  if (rule.createdAt) clean.createdAt = rule.createdAt;
  if (rule.updatedAt) clean.updatedAt = rule.updatedAt;
  return clean;
}

function sanitizeAccount(acc: Account): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: acc.id,
    name: acc.name.slice(0, 100),
    type: acc.type,
    initialBalance: Number(acc.initialBalance) || 0,
  };
  if (acc.currency) clean.currency = acc.currency;
  if (acc.color) clean.color = acc.color;
  if (acc.icon) clean.icon = acc.icon;
  if (acc.institution) clean.institution = acc.institution.slice(0, 100);
  if (typeof acc.isArchived === 'boolean') clean.isArchived = acc.isArchived;
  if (typeof acc.isDefault === 'boolean') clean.isDefault = acc.isDefault;
  if (typeof acc.order === 'number') clean.order = acc.order;
  if (acc.lastReconciledAt) clean.lastReconciledAt = acc.lastReconciledAt;
  if (typeof acc.lastReconciledBalance === 'number' && isFinite(acc.lastReconciledBalance)) {
    clean.lastReconciledBalance = acc.lastReconciledBalance;
  }
  if (acc.createdAt) clean.createdAt = acc.createdAt;
  if (acc.updatedAt) clean.updatedAt = acc.updatedAt;
  return clean;
}

function sanitizeCategoryGroup(grp: CategoryGroup): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: grp.id,
    name: grp.name.slice(0, 100),
  };
  if (typeof grp.targetAllocationPercent === 'number') {
    clean.targetAllocationPercent = grp.targetAllocationPercent;
  }
  if (grp.kind) clean.kind = grp.kind;
  if (grp.description) clean.description = grp.description.slice(0, 255);
  if (typeof grp.order === 'number') clean.order = grp.order;
  if (grp.createdAt) clean.createdAt = grp.createdAt;
  if (grp.updatedAt) clean.updatedAt = grp.updatedAt;
  if (Array.isArray(grp.categories)) {
    clean.categories = grp.categories.map(c => {
      const catObj: Record<string, unknown> = {
        id: c.id,
        groupId: c.groupId,
        name: c.name.slice(0, 100),
        icon: c.icon,
        color: c.color,
        kind: c.kind,
      };
      if (c.isDefaultSortLater) catObj.isDefaultSortLater = true;
      if (typeof c.order === 'number') catObj.order = c.order;
      if (c.updatedAt) catObj.updatedAt = c.updatedAt;
      if (Array.isArray(c.subcategories)) {
        catObj.subcategories = c.subcategories.map(s => {
          const subObj: Record<string, unknown> = {
            id: s.id,
            name: s.name.slice(0, 100),
          };
          if (s.icon) subObj.icon = s.icon.slice(0, 50);
          return subObj;
        });
      }
      return catObj;
    });
  }
  return clean;
}

function sanitizeTag(tag: TagItem): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: tag.id,
    name: tag.name.slice(0, 100),
    emoji: (tag.emoji || '🏷️').slice(0, 10),
  };
  if (tag.description) clean.description = tag.description.slice(0, 255);
  if (typeof tag.budget === 'number') clean.budget = tag.budget;
  if (typeof tag.isPinnedAlwaysActive === 'boolean') clean.isPinnedAlwaysActive = tag.isPinnedAlwaysActive;
  if (typeof tag.isArchived === 'boolean') clean.isArchived = tag.isArchived;
  if (typeof tag.order === 'number') clean.order = tag.order;
  if (tag.createdAt) clean.createdAt = tag.createdAt;
  if (tag.updatedAt) clean.updatedAt = tag.updatedAt;
  return clean;
}

const sanitizeGroup = sanitizeTag;

function sanitizePerson(person: Person): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: person.id,
    name: person.name.slice(0, 100),
    emoji: (person.emoji || '👤').slice(0, 10),
  };
  if (typeof person.order === 'number') clean.order = person.order;
  if (person.createdAt) clean.createdAt = person.createdAt;
  if (person.updatedAt) clean.updatedAt = person.updatedAt;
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

export const LedgerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Auth state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [onboardingCompleted, setOnboardingCompleted] = useState<boolean | null>(null);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('guest');

  // Real-time Sync Hub telemetry
  const [syncProgress, setSyncProgress] = useState<number>(0);
  const [syncStage, setSyncStage] = useState<string>('Connecting...');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSessionExpired, setIsSessionExpired] = useState<boolean>(false);

  const dismissSyncError = () => setSyncError(null);

  // Conflict resolution state (kept for interface compatibility)
  const [pendingConflict, setPendingConflict] = useState<{
    cloudCount: number;
    localCount: number;
  } | null>(null);

  // Ledger Collections state
  const [accounts, setAccounts] = useState<Account[]>(() => {
    const raw = loadScopedData<Account[]>(STORAGE_KEYS.ACCOUNTS, null, INITIAL_ACCOUNTS).map(acc => ({
      ...acc,
      color: resolveAccountColor(acc),
    }));
    const hasDefault = raw.some(a => a.isDefault);
    if (!hasDefault && raw.length > 0) {
      raw[0].isDefault = true;
    }
    return [...raw].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  });

  const [categoryGroups, setCategoryGroups] = useState<CategoryGroup[]>(() => {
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
    return parsed;
  });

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

  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    const raw = loadScopedData<Transaction[]>(STORAGE_KEYS.TRANSACTIONS, null, INITIAL_TRANSACTIONS);
    // Legacy group to tags lookup map
    const rawGroups = loadScopedData<TagItem[]>(STORAGE_KEYS.OCCASIONS, null, []);
    const groupNameMap = new Map<string, string>();
    rawGroups.forEach(g => {
      if (g.id && g.name) groupNameMap.set(g.id, g.name);
    });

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
      return updatedTx;
    });
  });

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
    const validIds = new Set(tags.filter(t => !t.isArchived).map(t => t.id));
    const pinned = tags.filter(t => t.isPinnedAlwaysActive && !t.isArchived).map(t => t.id);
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
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const categoryGroupsRef = useRef(categoryGroups);
  categoryGroupsRef.current = categoryGroups;
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const tagsRef = useRef(tags);
  tagsRef.current = tags;
  const groupsRef = tagsRef;
  const transactionsRef = useRef(transactions);
  transactionsRef.current = transactions;
  const recurringMovementsRef = useRef(recurringMovements);
  recurringMovementsRef.current = recurringMovements;
  const mainCurrencyRef = useRef(mainCurrency);
  mainCurrencyRef.current = mainCurrency;
  const recentCurrenciesRef = useRef(recentCurrencies);
  recentCurrenciesRef.current = recentCurrencies;

  // Synchronize local storage across state changes
  useEffect(() => {
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, accounts);
  }, [accounts, currentUser]);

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
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, transactions);
  }, [transactions, currentUser]);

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
      setCurrentUser(user);
      setIsAuthReady(true);
      if (user) {
        setIsSessionExpired(false);
        setCloudSyncStatus('syncing');
        setSyncStage('Connecting...');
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
  useEffect(() => {
    if (!currentUser) return;
    const interval = setInterval(async () => {
      const ok = await handleTokenRefresh(true);
      if (!ok && currentUser) {
        console.warn('Silent token renewal returned null. Prompting re-auth if needed.');
      }
    }, 30 * 60 * 1000);

    const handleWake = async () => {
      try {
        await handleTokenRefresh(true);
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
  }, [currentUser]);

  // Real-time Firestore Subscriptions & Multi-Device Sync Engine
  useEffect(() => {
    if (!currentUser) return;

    let isCancelled = false;
    const uid = currentUser.uid;
    setCloudSyncStatus('syncing');
    setSyncProgress(25);
    setSyncStage('Connecting...');

    // Multi-collection status tracking so progress is granular and never gets stuck
    const collectionStatus: Record<
      'accounts' | 'categories' | 'groups' | 'people' | 'transactions' | 'recurring',
      { fromServer: boolean; hasPendingWrites: boolean; isError: boolean }
    > = {
      accounts: { fromServer: false, hasPendingWrites: false, isError: false },
      categories: { fromServer: false, hasPendingWrites: false, isError: false },
      groups: { fromServer: false, hasPendingWrites: false, isError: false },
      people: { fromServer: false, hasPendingWrites: false, isError: false },
      transactions: { fromServer: false, hasPendingWrites: false, isError: false },
      recurring: { fromServer: false, hasPendingWrites: false, isError: false },
    };

    const evaluateSyncProgress = () => {
      if (isCancelled) return;

      const entries = Object.values(collectionStatus);
      const serverCount = entries.filter(e => e.fromServer).length;
      const anyPendingWrites = entries.some(e => e.hasPendingWrites);
      const anyErrors = entries.some(e => e.isError);

      if (anyErrors && serverCount === 0) {
        setCloudSyncStatus('offline');
        setSyncStage('Offline (Changes Queued)');
        setSyncProgress(100);
        return;
      }

      if (anyPendingWrites) {
        setCloudSyncStatus('syncing');
        setSyncStage('Unsynced changes');
        setSyncProgress(Math.max(80, 25 + serverCount * 12));
        return;
      }

      if (serverCount === 6) {
        setCloudSyncStatus('synced');
        setSyncProgress(100);
        setSyncStage('100% In Sync');
        setLastSyncedAt(new Date());
      } else {
        setCloudSyncStatus('syncing');
        const progress = Math.min(95, 25 + serverCount * 12);
        setSyncProgress(progress);
        setSyncStage(`Synchronizing (${serverCount}/6)...`);
      }
    };

    const initCloudAccount = async () => {
      try {
        const userRef = doc(db, 'users', uid);
        const userSnap = await getDoc(userRef);

        if (!userSnap.exists()) {
          // Initialize user document if not present (first-time login)
          const localDone = loadScopedData<boolean | null>(STORAGE_KEYS.ONBOARDING_COMPLETED, uid, null) === true;
          await setDoc(userRef, {
            uid,
            email: currentUser.email || '',
            displayName: currentUser.displayName || '',
            photoURL: currentUser.photoURL || '',
            currency: mainCurrencyRef.current || DEFAULT_MAIN_CURRENCY,
            recentCurrencies: recentCurrenciesRef.current || DEFAULT_RECENT_CURRENCIES,
            seedV2Applied: true,
            onboardingCompleted: localDone,
            createdAt: new Date().toISOString(),
            lastSyncedAt: new Date().toISOString(),
          });
          if (!isCancelled) {
            setOnboardingCompleted(localDone);
            if (!localDone) {
              setIsOnboardingOpen(true);
            }
          }
        } else {
          const userData = userSnap.data() as {
            currency?: string;
            recentCurrencies?: string[];
            onboardingCompleted?: boolean;
          };
          if (typeof userData.currency === 'string' && userData.currency.trim()) {
            setMainCurrencyState(userData.currency.trim().toUpperCase());
          }
          if (Array.isArray(userData.recentCurrencies) && userData.recentCurrencies.length > 0) {
            setRecentCurrenciesState(
              Array.from(new Set(userData.recentCurrencies.map(c => String(c).trim().toUpperCase()).filter(Boolean))).slice(0, 10)
            );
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

        // Verify if remote subcollections are populated
        const [accSnap, catSnap] = await Promise.all([
          getDocs(collection(db, 'users', uid, 'accounts')),
          getDocs(collection(db, 'users', uid, 'categoryGroups')),
        ]);

        if (accSnap.empty && catSnap.empty) {
          // First time this cloud account has data: populate from local/guest records
          const localAccounts = accountsRef.current.length > 0
            ? accountsRef.current
            : loadScopedData<Account[]>(STORAGE_KEYS.ACCOUNTS, null, INITIAL_ACCOUNTS);
          const localCategories = categoryGroupsRef.current.length > 0
            ? categoryGroupsRef.current
            : loadScopedData<CategoryGroup[]>(STORAGE_KEYS.GROUPS, null, INITIAL_CATEGORY_GROUPS);
          const localTxs = transactionsRef.current.length > 0
            ? transactionsRef.current
            : loadScopedData<Transaction[]>(STORAGE_KEYS.TRANSACTIONS, null, INITIAL_TRANSACTIONS);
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
      }
    };

    initCloudAccount();

    const handleSnapshotError = async (err: unknown, colName: string) => {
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
      }
    };

    // Accounts subscription: guarded against empty-server wipe, merges pending local entries
    const unsubAccounts = onSnapshot(
      collection(db, 'users', uid, 'accounts'),
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        if (snapshot.empty) {
          // If remote is empty, upload local accounts rather than deleting local state
          if (accountsRef.current.length > 0) {
            const batch = writeBatch(db);
            accountsRef.current.forEach(acc => {
              batch.set(doc(db, 'users', uid, 'accounts', acc.id), sanitizeAccount(acc));
            });
            batch.commit().catch(e => console.warn('Syncing local accounts error:', e));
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
          const acc = docSnap.data() as Account;
          remoteList.push(acc);
          remoteIds.add(acc.id);
        });

        // Preserve any pending local accounts that haven't reached remote yet
        const pendingLocal = accountsRef.current.filter(a => !remoteIds.has(a.id));
        const combined = [...remoteList, ...pendingLocal];
        combined.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
        setAccounts(combined);
        saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, combined);

        collectionStatus.accounts.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.accounts.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.accounts.isError = false;
        evaluateSyncProgress();
      },
      error => {
        handleSnapshotError(error, 'accounts');
        collectionStatus.accounts.isError = true;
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
        const combined = [...remoteList, ...pendingLocal];
        setCategoryGroups(combined);
        saveScopedData(STORAGE_KEYS.GROUPS, uid, combined);

        // If any legacy colors were upgraded, sync back to Firestore quietly
        if (hasUpgradedColors && !snapshot.metadata.hasPendingWrites) {
          const batch = writeBatch(db);
          remoteList.forEach(grp => {
            batch.set(doc(db, 'users', uid, 'categoryGroups', grp.id), sanitizeCategoryGroup(grp));
          });
          batch.commit().catch(e => console.warn('Error persisting upgraded category colors to cloud:', e));
        }

        collectionStatus.categories.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.categories.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.categories.isError = false;
        evaluateSyncProgress();
      },
      error => {
        handleSnapshotError(error, 'categories');
        collectionStatus.categories.isError = true;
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
        evaluateSyncProgress();
      },
      error => {
        handleSnapshotError(error, 'groups');
        collectionStatus.groups.isError = true;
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
        evaluateSyncProgress();
      },
      error => {
        handleSnapshotError(error, 'people');
        collectionStatus.people.isError = true;
        evaluateSyncProgress();
      }
    );

    // Transactions subscription: guarded against empty-server wipe, merges pending local transactions
    const unsubTransactions = onSnapshot(
      collection(db, 'users', uid, 'transactions'),
      { includeMetadataChanges: true },
      snapshot => {
        if (isCancelled) return;
        if (snapshot.empty && snapshot.metadata.fromCache) return;

        if (snapshot.empty) {
          if (transactionsRef.current.length > 0) {
            const batch = writeBatch(db);
            transactionsRef.current.forEach(tx => {
              batch.set(doc(db, 'users', uid, 'transactions', tx.id), sanitizeTx(tx));
            });
            batch.commit().catch(e => console.warn('Syncing local transactions error:', e));
          }
          collectionStatus.transactions.fromServer = !snapshot.metadata.fromCache;
          collectionStatus.transactions.hasPendingWrites = snapshot.metadata.hasPendingWrites;
          collectionStatus.transactions.isError = false;
          evaluateSyncProgress();
          return;
        }

        const remoteList: Transaction[] = [];
        const remoteIds = new Set<string>();
        snapshot.forEach(docSnap => {
          const t = docSnap.data() as Transaction;
          remoteList.push(t);
          remoteIds.add(t.id);
        });

        const pendingLocal = transactionsRef.current.filter(t => !remoteIds.has(t.id));
        const combined = [...remoteList, ...pendingLocal];
        combined.sort((a, b) => {
          if (b.date !== a.date) return b.date.localeCompare(a.date);
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
        transactionsRef.current = combined;
        setTransactions(combined);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, combined);

        collectionStatus.transactions.fromServer = !snapshot.metadata.fromCache;
        collectionStatus.transactions.hasPendingWrites = snapshot.metadata.hasPendingWrites;
        collectionStatus.transactions.isError = false;
        evaluateSyncProgress();
      },
      error => {
        handleSnapshotError(error, 'transactions');
        collectionStatus.transactions.isError = true;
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
        evaluateSyncProgress();
      },
      error => {
        handleSnapshotError(error, 'recurring');
        collectionStatus.recurring.isError = true;
        evaluateSyncProgress();
      }
    );

    // User preferences subscription for live multi-device currency sync
    const unsubUserDoc = onSnapshot(
      doc(db, 'users', uid),
      docSnap => {
        if (isCancelled || !docSnap.exists()) return;
        const data = docSnap.data() as { currency?: string; recentCurrencies?: string[] };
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
      },
      err => {
        console.warn('User profile snapshot warning:', err);
      }
    );

    return () => {
      isCancelled = true;
      unsubUserDoc();
      unsubAccounts();
      unsubCategories();
      unsubGroups();
      unsubPeople();
      unsubTransactions();
      unsubRecurring();
    };
  }, [currentUser]);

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
      setAccounts(INITIAL_ACCOUNTS);
      setCategoryGroups(INITIAL_CATEGORY_GROUPS);
      setTransactions(INITIAL_TRANSACTIONS);
      setPeople(INITIAL_PEOPLE);
      setTags(INITIAL_TAGS);
      setSessionTagIdsState([]);
      setSuppressedPinnedTagIds([]);
      setPendingConflict(null);
      setIsOnboardingOpen(false);
      setOnboardingCompleted(null);
      setCloudSyncStatus('guest');
      setSyncProgress(100);
      setSyncStage('Signed Out');
    } catch (error) {
      console.error('Sign-out failed:', error);
    }
  };

  // Multi-Device Conflict Resolution with granular document-level merging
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
      // Overwrite cloud with local
      setCloudSyncStatus('syncing');
      setSyncStage('Overwriting cloud with local data...');
      setSyncProgress(50);

      const remoteTxSnap = await getDocs(collection(db, 'users', uid, 'transactions'));
      const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      remoteTxSnap.forEach(d => operations.push(b => b.delete(d.ref)));

      for (const tx of transactions) {
        operations.push(b => b.set(doc(db, 'users', uid, 'transactions', tx.id), sanitizeTx(tx)));
      }
      for (const acc of accounts) {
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
      const [remoteTxSnap, remoteAccSnap, remoteCatSnap, remoteGrpSnap, remotePplSnap] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'transactions')),
        getDocs(collection(db, 'users', uid, 'accounts')),
        getDocs(collection(db, 'users', uid, 'categoryGroups')),
        getDocs(collection(db, 'users', uid, 'groups')),
        getDocs(collection(db, 'users', uid, 'people')),
      ]);

      const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      // 1. Transactions merge
      const remoteTxMap = new Map<string, Transaction>();
      remoteTxSnap.forEach(d => remoteTxMap.set(d.id, d.data() as Transaction));

      const mergedTxMap = new Map<string, Transaction>(remoteTxMap);
      for (const localTx of transactions) {
        const remote = remoteTxMap.get(localTx.id);
        if (!remote) {
          // Unique to local: add to cloud and merged map
          mergedTxMap.set(localTx.id, localTx);
          operations.push(b => b.set(doc(db, 'users', uid, 'transactions', localTx.id), sanitizeTx(localTx)));
        } else {
          // Compare updatedAt timestamps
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

      // 2. Accounts merge
      const remoteAccMap = new Map<string, Account>();
      remoteAccSnap.forEach(d => remoteAccMap.set(d.id, d.data() as Account));

      const mergedAccMap = new Map<string, Account>(remoteAccMap);
      for (const localAcc of accounts) {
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

      setSyncProgress(70);
      setSyncStage('Writing merged records to cloud...');
      if (operations.length > 0) {
        await commitBatchesInChunks(operations, 400);
      }

      // Update local state with the merged union
      setTransactions(finalTxList);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, finalTxList);

      setAccounts(finalAccList);
      saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, finalAccList);

      setCategoryGroups(finalCatList);
      saveScopedData(STORAGE_KEYS.GROUPS, uid, finalCatList);

      setGroups(finalGrpList);
      saveScopedData(STORAGE_KEYS.OCCASIONS, uid, finalGrpList);

      setPeople(finalPplList);
      saveScopedData(STORAGE_KEYS.PEOPLE, uid, finalPplList);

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

  // Authoritative manual trigger to re-sync directly from Firestore with pending write waiting
  const syncNow = async () => {
    if (!currentUser) return;
    setCloudSyncStatus('syncing');
    setSyncProgress(15);
    setSyncStage('Flushing pending writes...');
    const uid = currentUser.uid;

    try {
      // Wait for pending writes with timeout safeguard so it never hangs indefinitely
      await Promise.race([
        waitForPendingWrites(db),
        new Promise(resolve => setTimeout(resolve, 3500)),
      ]);

      setSyncProgress(35);
      setSyncStage('Fetching accounts...');
      const accSnap = await getDocs(collection(db, 'users', uid, 'accounts'));
      const accList: Account[] = [];
      accSnap.forEach(d => accList.push(d.data() as Account));
      setAccounts(accList);
      saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, accList);

      setSyncProgress(55);
      setSyncStage('Fetching categories & groups...');
      const [catSnap, grpSnap] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'categoryGroups')),
        getDocs(collection(db, 'users', uid, 'groups')),
      ]);

      if (!catSnap.empty) {
        const catList: CategoryGroup[] = [];
        catSnap.forEach(d => catList.push(d.data() as CategoryGroup));
        setCategoryGroups(catList);
        saveScopedData(STORAGE_KEYS.GROUPS, uid, catList);
      }

      const grpList: GroupOccasion[] = [];
      grpSnap.forEach(d => grpList.push(d.data() as GroupOccasion));
      grpList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setGroups(grpList);
      saveScopedData(STORAGE_KEYS.OCCASIONS, uid, grpList);

      setSyncProgress(75);
      setSyncStage('Fetching people & movements...');
      const [pplSnap, txSnap] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'people')),
        getDocs(collection(db, 'users', uid, 'transactions')),
      ]);

      const pplList: Person[] = [];
      pplSnap.forEach(d => pplList.push(d.data() as Person));
      setPeople(pplList);
      saveScopedData(STORAGE_KEYS.PEOPLE, uid, pplList);

      const txList: Transaction[] = [];
      txSnap.forEach(d => txList.push(d.data() as Transaction));
      txList.sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      setTransactions(txList);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, txList);

      setSyncProgress(100);
      setSyncStage('100% In Sync');
      setLastSyncedAt(new Date());
      setCloudSyncStatus('synced');
    } catch (e) {
      console.error('Direct sync failed:', e);
      const errInfo = handleFirestoreError(e, OperationType.GET, 'syncNow');
      setSyncError(`Sync failed: ${errInfo.error}`);
      setCloudSyncStatus('offline');
      setSyncStage('Sync Failed (Offline)');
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

      // Reset in-memory state
      setCurrentUser(null);
      setAccounts(INITIAL_ACCOUNTS);
      setCategoryGroups(INITIAL_CATEGORY_GROUPS);
      setTransactions(INITIAL_TRANSACTIONS);
      setPeople(INITIAL_PEOPLE);
      setTags(INITIAL_TAGS);
      setSessionTagIdsState([]);
      setSuppressedPinnedTagIds([]);
      setPendingConflict(null);
      setIsOnboardingOpen(false);
      setOnboardingCompleted(null);
      setCloudSyncStatus('guest');
      setSyncProgress(100);
      setSyncStage('Cache Cleared');
    } catch (err) {
      console.error('Failed to clear device cache:', err);
    }
  };

  const openOnboardingTour = useCallback(() => {
    setIsOnboardingOpen(true);
  }, []);

  const completeOnboarding = useCallback(async () => {
    setOnboardingCompleted(true);
    setIsOnboardingOpen(false);
    try {
      localStorage.removeItem('skei_dismiss_onboarding');
    } catch {}
    if (!currentUser) return;
    const uid = currentUser.uid;
    saveScopedData(STORAGE_KEYS.ONBOARDING_COMPLETED, uid, true);
    try {
      await setDoc(
        doc(db, 'users', uid),
        { uid, onboardingCompleted: true, updatedAt: new Date().toISOString() },
        { merge: true }
      );
    } catch (err) {
      console.warn('Failed to persist onboarding completion:', err);
    }
  }, [currentUser]);

  // ACTION 2: Wipe Cloud Database & Start Fresh (Deletes all documents in Firestore under users/{uid})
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
      operations.push(b =>
        b.set(
          doc(db, 'users', uid),
          { uid, seedV2Applied: true, onboardingCompleted: false, updatedAt: new Date().toISOString() },
          { merge: true }
        )
      );

      await commitBatchesInChunks(operations, 400);

      // Reset refs & local state
      accountsRef.current = INITIAL_ACCOUNTS;
      categoryGroupsRef.current = INITIAL_CATEGORY_GROUPS;
      transactionsRef.current = INITIAL_TRANSACTIONS;
      peopleRef.current = INITIAL_PEOPLE;
      tagsRef.current = INITIAL_TAGS;
      recurringMovementsRef.current = INITIAL_RECURRING_MOVEMENTS;

      setAccounts(INITIAL_ACCOUNTS);
      setCategoryGroups(INITIAL_CATEGORY_GROUPS);
      setTransactions(INITIAL_TRANSACTIONS);
      setPeople(INITIAL_PEOPLE);
      setTags(INITIAL_TAGS);
      setRecurringMovements(INITIAL_RECURRING_MOVEMENTS);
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
      saveScopedData(STORAGE_KEYS.ONBOARDING_COMPLETED, uid, false);
      try {
        localStorage.removeItem('skei_dismiss_onboarding');
      } catch {}

      setOnboardingCompleted(false);
      setIsOnboardingOpen(true);

      setSyncProgress(100);
      setSyncStage('100% In Sync (Reset Complete)');
      setLastSyncedAt(new Date());
      setCloudSyncStatus('synced');
    } catch (err) {
      console.error('Failed to wipe cloud database:', err);
      const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
      setSyncError(`Cloud reset failed: ${errInfo.error}`);
      setCloudSyncStatus('offline');
      setSyncStage('Cloud wipe failed');
    }
  };

  const resetToInitial = async () => {
    if (!currentUser) {
      accountsRef.current = INITIAL_ACCOUNTS;
      categoryGroupsRef.current = INITIAL_CATEGORY_GROUPS;
      transactionsRef.current = INITIAL_TRANSACTIONS;
      peopleRef.current = INITIAL_PEOPLE;
      tagsRef.current = INITIAL_TAGS;
      recurringMovementsRef.current = INITIAL_RECURRING_MOVEMENTS;

      setAccounts(INITIAL_ACCOUNTS);
      setCategoryGroups(INITIAL_CATEGORY_GROUPS);
      setTransactions(INITIAL_TRANSACTIONS);
      setPeople(INITIAL_PEOPLE);
      setTags(INITIAL_TAGS);
      setRecurringMovements(INITIAL_RECURRING_MOVEMENTS);
      setSessionTagIdsState([]);
      setSuppressedPinnedTagIds([]);
      setPendingConflict(null);

      saveScopedData(STORAGE_KEYS.ACCOUNTS, null, INITIAL_ACCOUNTS);
      saveScopedData(STORAGE_KEYS.GROUPS, null, INITIAL_CATEGORY_GROUPS);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, null, INITIAL_TRANSACTIONS);
      saveScopedData(STORAGE_KEYS.PEOPLE, null, INITIAL_PEOPLE);
      saveScopedData(STORAGE_KEYS.TAGS, null, INITIAL_TAGS);
      saveScopedData(STORAGE_KEYS.OCCASIONS, null, INITIAL_TAGS);
      saveScopedData(STORAGE_KEYS.RECURRING, null, INITIAL_RECURRING_MOVEMENTS);
      return;
    }
    await resetCloudDatabase();
  };

  // Tag Summaries (matching either by tag name or tag id or occasionGroupId)
  const tagSummaries = useMemo<TagSummary[]>(() => {
    const sorted = [...tags].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return sorted.map(tag => {
      const tagTxs = transactions.filter(t => 
        (t.tags && (t.tags.includes(tag.name) || t.tags.includes(tag.id))) ||
        t.occasionGroupId === tag.id
      );
      const totalSpent = tagTxs.reduce((sum, t) => {
        if (t.type === 'expense' && t.varianceTag !== 'balance_adjustment') {
          const amt = Number(t.amount) || 0;
          return sum + (t.owedAmount ? Math.max(0, amt - t.owedAmount) : amt);
        }
        return sum;
      }, 0);
      const budgetPercent = tag.budget && tag.budget > 0 ? (totalSpent / tag.budget) * 100 : undefined;
      const remainingBudget = tag.budget ? Math.max(0, tag.budget - totalSpent) : undefined;
      return {
        tag,
        group: tag,
        totalSpent,
        transactionCount: tagTxs.length,
        budgetPercent,
        remainingBudget,
      };
    });
  }, [tags, transactions]);

  // Backward compatibility alias
  const groupSummaries = tagSummaries;

  // People Debt Summaries
  const personDebtSummaries = useMemo<PersonDebtSummary[]>(() => {
    return people.map(p => {
      const personTxs = transactions.filter(t => t.owedByPersonId === p.id);
      const openTransactions = personTxs.filter(t => !t.isSettled);
      const settledTransactions = personTxs.filter(t => !!t.isSettled);
      const totalOwed = openTransactions.reduce(
        (sum, t) => sum + (Number(t.owedAmount !== undefined ? t.owedAmount : t.amount) || 0),
        0
      );
      const totalSettled = settledTransactions.reduce(
        (sum, t) => sum + (Number(t.owedAmount !== undefined ? t.owedAmount : t.amount) || 0),
        0
      );
      return {
        person: p,
        totalOwed,
        totalSettled,
        openCount: openTransactions.length,
        openTransactions,
        settledTransactions,
      };
    });
  }, [people, transactions]);

  const totalPendingOwed = useMemo(() => {
    return personDebtSummaries.reduce((sum, p) => sum + p.totalOwed, 0);
  }, [personDebtSummaries]);

  // Dynamic balance calculations
  const calculatedBalances = useMemo(() => {
    const balances: Record<string, number> = {};
    for (const acc of accounts) {
      balances[acc.id] = Number(acc.initialBalance) || 0;
    }

    for (const tx of transactions) {
      if (tx.varianceTag === 'unrecovered_discount') {
        continue;
      }

      const amt = Number(tx.amount) || 0;
      if (tx.type === 'expense') {
        if (balances[tx.accountId] !== undefined) {
          balances[tx.accountId] -= amt;
        }
      } else if (tx.type === 'income') {
        if (balances[tx.accountId] !== undefined) {
          balances[tx.accountId] += amt;
        }
      } else if (tx.type === 'transfer') {
        if (balances[tx.accountId] !== undefined) {
          balances[tx.accountId] -= amt;
        }
        if (tx.toAccountId && balances[tx.toAccountId] !== undefined) {
          const receivedAmt = typeof tx.receivedAmount === 'number' ? tx.receivedAmount : amt;
          balances[tx.toAccountId] += receivedAmt;
        }
      }
    }

    return balances;
  }, [accounts, transactions]);

  // Total Net Worth across active accounts
  const totalNetWorth = useMemo(() => {
    return accounts
      .filter(a => !a.isArchived)
      .reduce((sum, a) => sum + (calculatedBalances[a.id] || 0), 0);
  }, [accounts, calculatedBalances]);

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
        setCloudSyncStatus('offline');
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
    const monthTx = transactions.filter(t => t.date.startsWith(monthPrefix));

    let totalExpenses = 0;
    let totalIncome = 0;
    let totalTransfers = 0;

    for (const tx of monthTx) {
      if (tx.varianceTag === 'balance_adjustment') {
        continue;
      }
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'expense') {
        if (tx.varianceTag === 'unrecovered_discount') {
          totalExpenses += amt;
        } else if (tx.owedAmount && tx.owedAmount > 0) {
          const personalShare = Math.max(0, amt - tx.owedAmount);
          totalExpenses += personalShare;
        } else {
          totalExpenses += amt;
        }
      } else if (tx.type === 'income') {
        if (tx.tags?.includes('debt_repayment') && tx.varianceTag !== 'repayment_extra') {
          // Principal debt repayment
        } else {
          totalIncome += amt;
        }
      } else if (tx.type === 'transfer') {
        totalTransfers += amt;
      }
    }

    const netSavings = totalIncome - totalExpenses;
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
  }, [transactions, currentYear, currentMonth, currentDayOfMonth, daysInMonth]);

  // Category group stats
  const categoryGroupStats = useMemo<CategoryGroupStat[]>(() => {
    const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
    const monthTx = transactions.filter(
      t => t.date.startsWith(monthPrefix) && t.type === 'expense' && t.varianceTag !== 'balance_adjustment'
    );
    const totalExpense = monthStats.totalExpenses;

    return categoryGroups.map(group => {
      const groupTx = monthTx.filter(t => t.groupId === group.id);
      const actualAmount = groupTx.reduce((sum, t) => {
        const amt = Number(t.amount) || 0;
        if (t.owedAmount && t.owedAmount > 0) {
          return sum + Math.max(0, amt - t.owedAmount);
        }
        return sum + amt;
      }, 0);

      const actualPercent = totalExpense > 0 ? (actualAmount / totalExpense) * 100 : 0;
      const targetPercent = group.targetAllocationPercent || 0;
      const variancePercent = actualPercent - targetPercent;
      const dailyVelocity = currentDayOfMonth > 0 ? actualAmount / currentDayOfMonth : 0;
      const projectedMonthEnd = dailyVelocity * daysInMonth;

      const categoryBreakdown = group.categories.map(cat => {
        const catTx = groupTx.filter(t => t.categoryId === cat.id);
        const catAmount = catTx.reduce((sum, t) => {
          const amt = Number(t.amount) || 0;
          if (t.owedAmount && t.owedAmount > 0) {
            return sum + Math.max(0, amt - t.owedAmount);
          }
          return sum + amt;
        }, 0);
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
  }, [categoryGroups, transactions, monthStats.totalExpenses, currentYear, currentMonth, currentDayOfMonth, daysInMonth]);

  // Helper to ensure transactions are always chronologically sorted (latest date first, latest createdAt for ties)
  const sortTransactionsList = (list: Transaction[]): Transaction[] => {
    return [...list].sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  };

  // Actions with immediate state update, local cache persistence, and asynchronous background Firestore sync
  const addTransaction = (txData: Omit<Transaction, 'id' | 'createdAt'> & { id?: string; createdAt?: string }) => {
    let sanitizedOwed = txData.owedAmount;
    if (sanitizedOwed !== undefined) {
      const maxAmt = typeof txData.amount === 'number' ? txData.amount : 0;
      sanitizedOwed = Math.min(Math.max(0, sanitizedOwed), maxAmt);
    }
    let sanitizedOrigOwed = txData.originalOwedAmount;
    if (sanitizedOrigOwed !== undefined && typeof txData.originalAmount === 'number') {
      sanitizedOrigOwed = Math.min(Math.max(0, sanitizedOrigOwed), txData.originalAmount);
    }

    const activeMain = (txData.mainCurrency || mainCurrency).trim().toUpperCase();
    const origCurr = txData.originalCurrency ? txData.originalCurrency.trim().toUpperCase() : undefined;

    const newTx: Transaction = {
      ...txData,
      mainCurrency: activeMain,
      originalCurrency: origCurr,
      owedAmount: sanitizedOwed,
      originalOwedAmount: sanitizedOrigOwed,
      id: txData.id || `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: txData.createdAt || new Date().toISOString(),
    };

    if (origCurr && origCurr !== activeMain) {
      recordRecentCurrency(origCurr);
      if (newTx.exchangeRate && newTx.exchangeRate > 0 && !newTx.isRateUnconfirmed) {
        cacheConfirmedRate(origCurr, activeMain, newTx.date, newTx.exchangeRate, newTx.rateSource || 'manual');
      }
    }

    const currentList = transactionsRef.current && transactionsRef.current.length > 0 ? transactionsRef.current : transactions;
    const next = sortTransactionsList([newTx, ...currentList]);
    transactionsRef.current = next;
    setTransactions(next);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeTx(newTx);
      setDoc(doc(db, 'users', currentUser.uid, 'transactions', newTx.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/transactions/${newTx.id}`);
        setSyncError(`Transaction saved on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
  };

  const updateTransaction = (id: string, partial: Partial<Transaction>) => {
    const list = transactionsRef.current && transactionsRef.current.length > 0 ? transactionsRef.current : transactions;
    const existing = list.find(t => t.id === id);
    if (!existing) return;
    const finalAmount = partial.amount !== undefined ? partial.amount : existing.amount;
    let sanitizedOwed = 'owedAmount' in partial ? partial.owedAmount : existing.owedAmount;
    if (sanitizedOwed !== undefined) {
      const maxAmt = typeof finalAmount === 'number' ? finalAmount : 0;
      sanitizedOwed = Math.min(Math.max(0, sanitizedOwed), maxAmt);
    }
    const finalOrigAmount = 'originalAmount' in partial ? partial.originalAmount : existing.originalAmount;
    let sanitizedOrigOwed = 'originalOwedAmount' in partial ? partial.originalOwedAmount : existing.originalOwedAmount;
    if (sanitizedOrigOwed !== undefined && typeof finalOrigAmount === 'number') {
      sanitizedOrigOwed = Math.min(Math.max(0, sanitizedOrigOwed), finalOrigAmount);
    }

    const updatedTx: Transaction = {
      ...existing,
      ...partial,
      owedAmount: sanitizedOwed,
      originalOwedAmount: sanitizedOrigOwed,
      updatedAt: new Date().toISOString(),
    };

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

    const next = sortTransactionsList(list.map(t => (t.id === id ? updatedTx : t)));
    transactionsRef.current = next;
    setTransactions(next);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeTx(updatedTx);
      setDoc(doc(db, 'users', currentUser.uid, 'transactions', id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/transactions/${id}`);
        setSyncError(`Update saved on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
  };

  const deleteTransaction = (id: string) => {
    const list = transactionsRef.current && transactionsRef.current.length > 0 ? transactionsRef.current : transactions;
    const next = list.filter(t => t.id !== id);
    transactionsRef.current = next;
    setTransactions(next);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      deleteDoc(doc(db, 'users', currentUser.uid, 'transactions', id)).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${currentUser.uid}/transactions/${id}`);
        setSyncError(`Deletion registered on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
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
  }: TransferPayload) => {
    const cleanSent = Number(amount) || 0;
    const hasCustomReceived =
      typeof receivedAmount === 'number' &&
      isFinite(receivedAmount) &&
      receivedAmount >= 0 &&
      Math.abs(receivedAmount - cleanSent) > 0.0001;
    const computedDiff = hasCustomReceived
      ? Number((conversionDifference ?? (cleanSent - receivedAmount!)).toFixed(2))
      : undefined;

    const newTx: Transaction = {
      id: id || `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      type: 'transfer',
      amount: cleanSent,
      mainCurrency,
      ...(hasCustomReceived ? { receivedAmount: Number(receivedAmount!.toFixed(2)), conversionDifference: computedDiff } : {}),
      accountId: fromAccountId,
      toAccountId,
      date,
      note: note || 'Transfer',
      isNoteCustom: Boolean(isNoteCustom),
      createdAt: new Date().toISOString(),
    };
    const currentList = transactionsRef.current;
    const next = sortTransactionsList([newTx, ...currentList]);
    transactionsRef.current = next;
    setTransactions(next);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeTx(newTx);
      setDoc(doc(db, 'users', currentUser.uid, 'transactions', newTx.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/transactions/${newTx.id}`);
        setSyncError(`Transfer saved on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
  };

  // Silent Automated Background Catch-Up Engine
  const isCatchUpRunningRef = useRef(false);

  const triggerSilentRecurringCatchUp = () => {
    if (isCatchUpRunningRef.current) return;
    isCatchUpRunningRef.current = true;

    try {
      const todayStr = formatDate(new Date());
      const currentRules = recurringMovementsRef.current;
      const currentTxs = transactionsRef.current;

      const newTransactionsToPost: Transaction[] = [];
      const updatedRules: RecurringMovement[] = [];
      const existingTxIds = new Set(currentTxs.map(t => t.id));

      for (const rule of currentRules) {
        if (!rule.isActive) continue;

        // Collect all due dates up to todayStr that haven't been generated yet
        const dueDates = getPastDueDates(rule, todayStr);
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
        // Prepend new transactions, sort chronologically, and save
        const nextTransactions = sortTransactionsList([...newTransactionsToPost, ...currentTxs]);
        transactionsRef.current = nextTransactions;
        setTransactions(nextTransactions);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextTransactions);

        if (currentUser) {
          const operations: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          for (const tx of newTransactionsToPost) {
            operations.push(b => b.set(doc(db, 'users', currentUser.uid, 'transactions', tx.id), sanitizeTx(tx)));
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
        setCloudSyncStatus('offline');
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
        setCloudSyncStatus('offline');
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
        setCloudSyncStatus('offline');
      });
    }
  };

  const toggleRecurringMovementActive = (id: string) => {
    const existing = recurringMovements.find(r => r.id === id);
    if (!existing) return;
    updateRecurringMovement(id, { isActive: !existing.isActive });
  };

  const addAccount = (accountData: Omit<Account, 'id'>) => {
    const newAcc: Account = {
      ...accountData,
      id: `acc-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: accountData.createdAt || new Date().toISOString(),
    };
    const currentAccounts = accountsRef.current && accountsRef.current.length > 0 ? accountsRef.current : accounts;
    const next = [...currentAccounts, newAcc];
    accountsRef.current = next;
    setAccounts(next);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeAccount(newAcc);
      setDoc(doc(db, 'users', currentUser.uid, 'accounts', newAcc.id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.CREATE, `users/${currentUser.uid}/accounts/${newAcc.id}`);
        setSyncError(`Account saved on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
  };

  const updateAccount = (id: string, partial: Partial<Account>) => {
    const currentAccounts = accountsRef.current && accountsRef.current.length > 0 ? accountsRef.current : accounts;
    const existing = currentAccounts.find(a => a.id === id);
    if (!existing) return;
    const updatedAcc: Account = { ...existing, ...partial, updatedAt: partial.updatedAt || new Date().toISOString() };
    const next = currentAccounts.map(a => (a.id === id ? updatedAcc : a));
    accountsRef.current = next;
    setAccounts(next);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeAccount(updatedAcc);
      setDoc(doc(db, 'users', currentUser.uid, 'accounts', id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/accounts/${id}`);
        setSyncError(`Account update saved on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
  };

  const deleteAccount = (id: string) => {
    const filtered = accounts.filter(a => a.id !== id);
    let promotedAccount: Account | null = null;
    const next =
      filtered.length > 0 && !filtered.some(a => a.isDefault)
        ? filtered.map((acc, idx) => {
            if (idx === 0) {
              promotedAccount = { ...acc, isDefault: true, order: 0, updatedAt: new Date().toISOString() };
              return promotedAccount;
            }
            return acc;
          })
        : filtered;

    accountsRef.current = next;
    setAccounts(next);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const uid = currentUser.uid;
      if (promotedAccount) {
        const cleanPromoted = sanitizeAccount(promotedAccount);
        commitBatchesInChunks([
          b => b.delete(doc(db, 'users', uid, 'accounts', id)),
          b => b.set(doc(db, 'users', uid, 'accounts', promotedAccount!.id), cleanPromoted),
        ]).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${uid}/accounts/${id}`);
          setSyncError(`Account deletion saved on device. Cloud sync pending (${errInfo.error})`);
          setCloudSyncStatus('offline');
        });
      } else {
        deleteDoc(doc(db, 'users', uid, 'accounts', id)).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${uid}/accounts/${id}`);
          setSyncError(`Account deletion saved on device. Cloud sync pending (${errInfo.error})`);
          setCloudSyncStatus('offline');
        });
      }
    }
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
        setCloudSyncStatus('offline');
      });
    }
  };

  const addCategoryItem = (groupId: string, itemData: Omit<CategoryItem, 'id' | 'groupId'>) => {
    let existing = categoryGroups.find(g => g.id === groupId);
    if (!existing) {
      existing = categoryGroups.find(g => (itemData.kind === 'income' ? g.kind === 'income' : g.kind !== 'income')) || categoryGroups[0];
    }
    const resolvedGroupId = existing?.id || (itemData.kind === 'income' ? 'grp-income' : 'grp-essentials');
    const newCat: CategoryItem = {
      ...itemData,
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
          setCloudSyncStatus('offline');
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
          setCloudSyncStatus('offline');
        });
      }
    }
  };

  const updateCategoryItem = (categoryId: string, partial: Partial<CategoryItem>) => {
    const existingGrp = categoryGroups.find(g => g.categories.some(c => c.id === categoryId));
    if (!existingGrp) return;
    const existingCat = existingGrp.categories.find(c => c.id === categoryId);
    const oldCatName = existingCat?.name?.trim() || '';
    const nextRawName = partial.name !== undefined ? partial.name.trim() : oldCatName;
    const isSortLaterCat = partial.isDefaultSortLater ?? existingCat?.isDefaultSortLater ?? existingCat?.id === 'cat-sort-later';
    const newCatName = isSortLaterCat ? 'Sort Later' : nextRawName;

    const updatedGrp: CategoryGroup = {
      ...existingGrp,
      categories: existingGrp.categories.map(c => (c.id === categoryId ? { ...c, ...partial } : c)),
    };
    const next = categoryGroups.map(g => (g.id === existingGrp.id ? updatedGrp : g));
    setCategoryGroups(next);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, next);

    // Cascade category rename to unedited matching transactions (unless overridden by subcategory or location)
    const renamedTransactions: Transaction[] = [];
    if (partial.name !== undefined && oldCatName && newCatName && oldCatName !== newCatName) {
      const nowIso = new Date().toISOString();
      const currentList =
        transactionsRef.current && transactionsRef.current.length > 0 ? transactionsRef.current : transactions;
      const nextTxs = sortTransactionsList(
        currentList.map(tx => {
          const hasOverridingLocation = Boolean(tx.location?.name?.trim());
          const trimmedNote = (tx.note || '').trim();
          const isEligible =
            tx.categoryId === categoryId &&
            !tx.subcategoryId &&
            !hasOverridingLocation &&
            tx.isNoteCustom !== true &&
            (trimmedNote === oldCatName || !trimmedNote);

          if (isEligible) {
            const updatedTx: Transaction = {
              ...tx,
              note: newCatName.slice(0, 255),
              isNoteCustom: false,
              updatedAt: nowIso,
            };
            renamedTransactions.push(updatedTx);
            return updatedTx;
          }
          return tx;
        })
      );

      if (renamedTransactions.length > 0) {
        transactionsRef.current = nextTxs;
        setTransactions(nextTxs);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextTxs);
      }
    }

    if (currentUser) {
      const cleanGrp = sanitizeCategoryGroup(updatedGrp);
      if (renamedTransactions.length > 0) {
        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
          batch => batch.set(doc(db, 'users', currentUser.uid, 'categoryGroups', updatedGrp.id), cleanGrp),
          ...renamedTransactions.map(tx => {
            const cleanTx = sanitizeTx(tx);
            return (batch: ReturnType<typeof writeBatch>) =>
              batch.set(doc(db, 'users', currentUser.uid, 'transactions', tx.id), cleanTx);
          }),
        ];
        commitBatchesInChunks(operations).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Category and transactions updated on device. Cloud sync pending (${errInfo.error})`);
          setCloudSyncStatus('offline');
        });
      } else {
        setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', updatedGrp.id), cleanGrp).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Category updated on device. Cloud sync pending (${errInfo.error})`);
          setCloudSyncStatus('offline');
        });
      }
    }
  };

  const deleteCategoryItem = (categoryId: string) => {
    const existingGrp = categoryGroups.find(g => g.categories.some(c => c.id === categoryId));
    if (!existingGrp) return;
    const targetCat = existingGrp.categories.find(c => c.id === categoryId);
    if (!targetCat || targetCat.isDefaultSortLater || targetCat.id === 'cat-sort-later') return;

    const updatedGrp: CategoryGroup = {
      ...existingGrp,
      categories: existingGrp.categories.filter(c => c.id !== categoryId || c.isDefaultSortLater),
    };
    const nextGroups = categoryGroups.map(g => (g.id === existingGrp.id ? updatedGrp : g));
    categoryGroupsRef.current = nextGroups;
    setCategoryGroups(nextGroups);
    saveScopedData(STORAGE_KEYS.GROUPS, currentUser ? currentUser.uid : null, nextGroups);

    // Unassign deleted categoryId/subcategoryId from matching transactions & recurring movements
    const nowIso = new Date().toISOString();
    const affectedTxs: Transaction[] = [];
    const currentTxs = transactionsRef.current;
    const nextTxs = sortTransactionsList(
      currentTxs.map(tx => {
        if (tx.categoryId === categoryId) {
          const updatedTx: Transaction = {
            ...tx,
            categoryId: undefined,
            subcategoryId: undefined,
            updatedAt: nowIso,
          };
          affectedTxs.push(updatedTx);
          return updatedTx;
        }
        return tx;
      })
    );
    if (affectedTxs.length > 0) {
      transactionsRef.current = nextTxs;
      setTransactions(nextTxs);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextTxs);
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
      if (affectedTxs.length > 0 || affectedRules.length > 0) {
        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
          b => b.set(doc(db, 'users', uid, 'categoryGroups', updatedGrp.id), cleanGrp),
          ...affectedTxs.map(tx => {
            const cleanTx = sanitizeTx(tx);
            return (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'users', uid, 'transactions', tx.id), cleanTx);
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
          setCloudSyncStatus('offline');
        });
      } else {
        setDoc(doc(db, 'users', uid, 'categoryGroups', updatedGrp.id), cleanGrp).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Category deleted on device. Cloud sync pending (${errInfo.error})`);
          setCloudSyncStatus('offline');
        });
      }
    }
  };

  const addSubcategory = (categoryId: string, name: string, icon?: string): Subcategory | undefined => {
    const existingGrp = categoryGroups.find(g => g.categories.some(c => c.id === categoryId));
    if (!existingGrp) return undefined;
    const newSub: Subcategory = {
      id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: name.trim(),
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
        setCloudSyncStatus('offline');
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
    const newSubName = name.trim();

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
    const renamedTransactions: Transaction[] = [];
    if (oldSubName && newSubName && oldSubName !== newSubName) {
      const nowIso = new Date().toISOString();
      const currentList =
        transactionsRef.current && transactionsRef.current.length > 0 ? transactionsRef.current : transactions;
      const nextTxs = sortTransactionsList(
        currentList.map(tx => {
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
            };
            renamedTransactions.push(updatedTx);
            return updatedTx;
          }
          return tx;
        })
      );

      if (renamedTransactions.length > 0) {
        transactionsRef.current = nextTxs;
        setTransactions(nextTxs);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextTxs);
      }
    }

    if (currentUser) {
      const cleanGrp = sanitizeCategoryGroup(updatedGrp);
      if (renamedTransactions.length > 0) {
        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
          batch => batch.set(doc(db, 'users', currentUser.uid, 'categoryGroups', updatedGrp.id), cleanGrp),
          ...renamedTransactions.map(tx => {
            const cleanTx = sanitizeTx(tx);
            return (batch: ReturnType<typeof writeBatch>) =>
              batch.set(doc(db, 'users', currentUser.uid, 'transactions', tx.id), cleanTx);
          }),
        ];
        commitBatchesInChunks(operations).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Subcategory and transactions updated on device. Cloud sync pending (${errInfo.error})`);
          setCloudSyncStatus('offline');
        });
      } else {
        setDoc(doc(db, 'users', currentUser.uid, 'categoryGroups', updatedGrp.id), cleanGrp).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Subcategory updated on device. Cloud sync pending (${errInfo.error})`);
          setCloudSyncStatus('offline');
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
    const affectedTxs: Transaction[] = [];
    const currentTxs = transactionsRef.current;
    const nextTxs = sortTransactionsList(
      currentTxs.map(tx => {
        if (tx.subcategoryId === subcategoryId) {
          const updatedTx: Transaction = {
            ...tx,
            subcategoryId: undefined,
            updatedAt: nowIso,
          };
          affectedTxs.push(updatedTx);
          return updatedTx;
        }
        return tx;
      })
    );
    if (affectedTxs.length > 0) {
      transactionsRef.current = nextTxs;
      setTransactions(nextTxs);
      saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, nextTxs);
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
      if (affectedTxs.length > 0 || affectedRules.length > 0) {
        const operations: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
          b => b.set(doc(db, 'users', uid, 'categoryGroups', updatedGrp.id), cleanGrp),
          ...affectedTxs.map(tx => {
            const cleanTx = sanitizeTx(tx);
            return (b: ReturnType<typeof writeBatch>) =>
              b.set(doc(db, 'users', uid, 'transactions', tx.id), cleanTx);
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
          setCloudSyncStatus('offline');
        });
      } else {
        setDoc(doc(db, 'users', uid, 'categoryGroups', updatedGrp.id), cleanGrp).catch(err => {
          const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/categoryGroups/${updatedGrp.id}`);
          setSyncError(`Subcategory deleted on device. Cloud sync pending (${errInfo.error})`);
          setCloudSyncStatus('offline');
        });
      }
    }
  };

  const addPerson = (data: Omit<Person, 'id' | 'createdAt'>) => {
    const newPerson: Person = {
      ...data,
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
        setCloudSyncStatus('offline');
      });
    }
  };

  const updatePerson = (id: string, partial: Partial<Person>) => {
    const existing = people.find(p => p.id === id);
    if (!existing) return;
    const updatedPerson: Person = { ...existing, ...partial };
    const next = people.map(p => (p.id === id ? updatedPerson : p));
    setPeople(next);
    saveScopedData(STORAGE_KEYS.PEOPLE, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizePerson(updatedPerson);
      setDoc(doc(db, 'users', currentUser.uid, 'people', id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/people/${id}`);
        setSyncError(`Person updated on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
  };

  const deletePerson = (id: string): { success: boolean; error?: string } => {
    // Check if the person has any unpaid outstanding debt
    const openDebtTxs = transactions.filter(t => t.owedByPersonId === id && !t.isSettled);
    const unpaidDebt = openDebtTxs.reduce(
      (s, t) => s + (Number(t.owedAmount !== undefined ? t.owedAmount : t.amount) || 0),
      0
    );

    if (unpaidDebt > 0) {
      const person = people.find(p => p.id === id);
      return {
        success: false,
        error: `Cannot delete ${person?.name || 'this contact'} because they have ${formatEUR(unpaidDebt)} in outstanding debts. Settle their balance first.`,
      };
    }

    const next = people.filter(p => p.id !== id);
    setPeople(next);
    saveScopedData(STORAGE_KEYS.PEOPLE, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      deleteDoc(doc(db, 'users', currentUser.uid, 'people', id)).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.DELETE, `users/${currentUser.uid}/people/${id}`);
        setSyncError(`Person deleted on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
    return { success: true };
  };

  const settleRepayment = (payload: RepaymentPayload) => {
    const {
      personId,
      selectedTransactionIds,
      actualAmountReceived,
      toAccountId,
      date,
      note,
    } = payload;

    const person = people.find(p => p.id === personId);
    const personName = person ? person.name : 'Person';

    const currentTxs = transactionsRef.current;
    const selectedTxs = currentTxs.filter(t => selectedTransactionIds.includes(t.id));
    const expectedTotal = selectedTxs.reduce(
      (sum, t) => sum + (Number(t.owedAmount !== undefined ? t.owedAmount : t.amount) || 0),
      0
    );

    const repaymentId = `repay-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const diff = Number((actualAmountReceived - expectedTotal).toFixed(2));

    const updatedTxs: Transaction[] = [];
    const newTxs: Transaction[] = [];

    const updated = currentTxs.map(t => {
      if (selectedTransactionIds.includes(t.id)) {
        const u = {
          ...t,
          isSettled: true,
          settledAt: date,
          settledRepaymentId: repaymentId,
        };
        updatedTxs.push(u);
        return u;
      }
      return t;
    });

    if (diff > 0) {
      newTxs.push({
        id: `tx-${Date.now()}-princ-${Math.random().toString(36).substring(2, 5)}`,
        type: 'income',
        amount: expectedTotal,
        mainCurrency,
        accountId: toAccountId,
        date,
        note: note || `Repayment received from ${personName}`,
        tags: ['debt_repayment'],
        createdAt: new Date().toISOString(),
      });

      newTxs.push({
        id: `tx-${Date.now()}-extra-${Math.random().toString(36).substring(2, 5)}`,
        type: 'income',
        amount: diff,
        mainCurrency,
        accountId: toAccountId,
        categoryId: 'cat-refunds',
        groupId: 'grp-income',
        varianceTag: 'repayment_extra',
        tags: ['repayment_extra'],
        note: `[Repayment Extra] Round-up extra from ${personName}`,
        date,
        createdAt: new Date().toISOString(),
      });
    } else if (diff < 0) {
      newTxs.push({
        id: `tx-${Date.now()}-princ-${Math.random().toString(36).substring(2, 5)}`,
        type: 'income',
        amount: actualAmountReceived,
        mainCurrency,
        accountId: toAccountId,
        date,
        note: note || `Repayment received from ${personName}`,
        tags: ['debt_repayment'],
        createdAt: new Date().toISOString(),
      });

      const firstTx = selectedTxs[0];
      const shortfall = Math.abs(diff);
      newTxs.push({
        id: `tx-${Date.now()}-shortfall-${Math.random().toString(36).substring(2, 5)}`,
        type: 'expense',
        amount: shortfall,
        mainCurrency,
        accountId: toAccountId,
        categoryId: firstTx?.categoryId || 'cat-sort-later',
        groupId: firstTx?.groupId || 'grp-essentials',
        varianceTag: 'unrecovered_discount',
        tags: ['unrecovered_discount'],
        note: `[Unrecovered Discount] Shortfall absorbed for ${personName}`,
        date,
        createdAt: new Date().toISOString(),
      });
    } else {
      newTxs.push({
        id: `tx-${Date.now()}-princ-${Math.random().toString(36).substring(2, 5)}`,
        type: 'income',
        amount: actualAmountReceived,
        mainCurrency,
        accountId: toAccountId,
        date,
        note: note || `Repayment received from ${personName}`,
        tags: ['debt_repayment'],
        createdAt: new Date().toISOString(),
      });
    }

    const next = sortTransactionsList([...newTxs, ...updated]);
    transactionsRef.current = next;
    setTransactions(next);
    saveScopedData(STORAGE_KEYS.TRANSACTIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const batch = writeBatch(db);
      for (const u of updatedTxs) {
        const ref = doc(db, 'users', currentUser.uid, 'transactions', u.id);
        batch.set(ref, sanitizeTx(u));
      }
      for (const n of newTxs) {
        const ref = doc(db, 'users', currentUser.uid, 'transactions', n.id);
        batch.set(ref, sanitizeTx(n));
      }
      batch.commit().catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.WRITE, `users/${currentUser.uid}/transactions`);
        setSyncError(`Repayment saved on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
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
    const newTag: TagItem = {
      ...tagData,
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
        setCloudSyncStatus('offline');
      });
    }
  };

  const updateTag = (id: string, partial: Partial<TagItem>) => {
    const existing = tags.find(t => t.id === id);
    if (!existing) return;
    const updatedTag: TagItem = { ...existing, ...partial };
    const next = tags.map(t => (t.id === id ? updatedTag : t));
    setTags(next);
    saveScopedData(STORAGE_KEYS.TAGS, currentUser ? currentUser.uid : null, next);
    saveScopedData(STORAGE_KEYS.OCCASIONS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const clean = sanitizeTag(updatedTag);
      setDoc(doc(db, 'users', currentUser.uid, 'groups', id), clean).catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/groups/${id}`);
        setSyncError(`Tag updated on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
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
        setCloudSyncStatus('offline');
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
        setCloudSyncStatus('offline');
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
        setCloudSyncStatus('offline');
      });
    }
  };

  // Legacy aliases
  const addGroup = addTag;
  const updateGroup = updateTag;
  const deleteGroup = deleteTag;
  const reorderGroups = reorderTags;
  const togglePinGroup = togglePinTag;

  const setDefaultAccount = (accountId: string) => {
    const target = accounts.find(a => a.id === accountId);
    if (!target) return;

    const next: Account[] = accounts.map((a, idx) => ({
      ...a,
      isDefault: a.id === accountId,
      order: a.order ?? idx,
    }));

    setAccounts(next);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, next);

    if (currentUser) {
      const batch = writeBatch(db);
      for (const a of next) {
        batch.set(doc(db, 'users', currentUser.uid, 'accounts', a.id), sanitizeAccount(a));
      }
      batch.commit().catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/accounts`);
        setSyncError(`Default account saved on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
      });
    }
  };

  const reorderAccounts = (orderedIds: string[]) => {
    const map = new Map<string, Account>(accounts.map(a => [a.id, a]));
    const reordered: Account[] = [];

    orderedIds.forEach(id => {
      const item = map.get(id);
      if (item) {
        reordered.push({ ...item, order: reordered.length });
        map.delete(id);
      }
    });

    Array.from(map.values()).forEach(item => {
      reordered.push({ ...item, order: reordered.length });
    });

    setAccounts(reordered);
    saveScopedData(STORAGE_KEYS.ACCOUNTS, currentUser ? currentUser.uid : null, reordered);

    if (currentUser && reordered.length > 0) {
      const batch = writeBatch(db);
      for (const a of reordered) {
        const ref = doc(db, 'users', currentUser.uid, 'accounts', a.id);
        batch.set(ref, sanitizeAccount(a));
      }
      batch.commit().catch(err => {
        const errInfo = handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}/accounts`);
        setSyncError(`Account order saved on device. Cloud sync pending (${errInfo.error})`);
        setCloudSyncStatus('offline');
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
        setCloudSyncStatus('offline');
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
        setCloudSyncStatus('offline');
      });
    }
  };

  const exportJSON = () => {
    const payload = {
      version: 2,
      appName: 'Skei',
      exportedAt: new Date().toISOString(),
      mainCurrency,
      recentCurrencies,
      accounts,
      categoryGroups,
      transactions,
      recurringMovements,
      people,
      tags,
      groups: tags, // Legacy alias
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skei-backup-${getLocalTodayDateString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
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
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `skei-transactions-${getLocalTodayDateString()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importJSON = async (jsonString: string): Promise<boolean> => {
    try {
      const data = JSON.parse(jsonString);
      if (Array.isArray(data.accounts) && Array.isArray(data.transactions) && Array.isArray(data.categoryGroups)) {
        const importedTags = Array.isArray(data.tags)
          ? data.tags
          : Array.isArray(data.groups)
          ? data.groups
          : null;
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

          for (const acc of data.accounts) {
            operations.push(b => b.set(doc(db, 'users', uid, 'accounts', acc.id), sanitizeAccount(acc)));
          }
          for (const catGrp of data.categoryGroups) {
            operations.push(b => b.set(doc(db, 'users', uid, 'categoryGroups', catGrp.id), sanitizeCategoryGroup(catGrp)));
          }
          for (const tx of data.transactions) {
            operations.push(b => b.set(doc(db, 'users', uid, 'transactions', tx.id), sanitizeTx(tx)));
          }
          if (importedTags) {
            for (const tag of importedTags) {
              operations.push(b => b.set(doc(db, 'users', uid, 'groups', tag.id), sanitizeTag(tag)));
            }
          }
          if (Array.isArray(data.people)) {
            for (const p of data.people) {
              operations.push(b => b.set(doc(db, 'users', uid, 'people', p.id), sanitizePerson(p)));
            }
          }
          if (Array.isArray(data.recurringMovements)) {
            for (const rm of data.recurringMovements) {
              operations.push(b => b.set(doc(db, 'users', uid, 'recurringMovements', rm.id), sanitizeRecurringMovement(rm)));
            }
          }
          if (typeof data.mainCurrency === 'string' && data.mainCurrency.trim()) {
            operations.push(b =>
              b.set(
                doc(db, 'users', uid),
                {
                  uid,
                  currency: data.mainCurrency.trim().toUpperCase(),
                  ...(Array.isArray(data.recentCurrencies) ? { recentCurrencies: data.recentCurrencies } : {}),
                },
                { merge: true }
              )
            );
          }

          // Await cloud write in chunks of 400 before changing local state
          await commitBatchesInChunks(operations, 400);

          setCloudSyncStatus('synced');
          setSyncProgress(100);
          setSyncStage('100% In Sync');
          setLastSyncedAt(new Date());
        }

        const sortedTxs = sortTransactionsList(data.transactions);

        // Sync refs, state, and scoped storage cleanly
        accountsRef.current = data.accounts;
        categoryGroupsRef.current = data.categoryGroups;
        transactionsRef.current = sortedTxs;

        setAccounts(data.accounts);
        setCategoryGroups(data.categoryGroups);
        setTransactions(sortedTxs);
        saveScopedData(STORAGE_KEYS.ACCOUNTS, uid, data.accounts);
        saveScopedData(STORAGE_KEYS.GROUPS, uid, data.categoryGroups);
        saveScopedData(STORAGE_KEYS.TRANSACTIONS, uid, sortedTxs);

        if (typeof data.mainCurrency === 'string' && data.mainCurrency.trim()) {
          const normalizedCurr = data.mainCurrency.trim().toUpperCase();
          mainCurrencyRef.current = normalizedCurr;
          setMainCurrencyState(normalizedCurr);
          saveScopedData(STORAGE_KEYS.MAIN_CURRENCY, uid, normalizedCurr);
        }
        if (Array.isArray(data.recentCurrencies)) {
          recentCurrenciesRef.current = data.recentCurrencies;
          setRecentCurrenciesState(data.recentCurrencies);
          saveScopedData(STORAGE_KEYS.RECENT_CURRENCIES, uid, data.recentCurrencies);
        }
        if (Array.isArray(data.people)) {
          peopleRef.current = data.people;
          setPeople(data.people);
          saveScopedData(STORAGE_KEYS.PEOPLE, uid, data.people);
        }
        if (importedTags) {
          tagsRef.current = importedTags;
          setTags(importedTags);
          saveScopedData(STORAGE_KEYS.TAGS, uid, importedTags);
          saveScopedData(STORAGE_KEYS.OCCASIONS, uid, importedTags);
        }
        if (Array.isArray(data.recurringMovements)) {
          recurringMovementsRef.current = data.recurringMovements;
          setRecurringMovements(data.recurringMovements);
          saveScopedData(STORAGE_KEYS.RECURRING, uid, data.recurringMovements);
        }

        return true;
      }
      return false;
    } catch (err) {
      console.error('Import failed:', err);
      const errInfo = handleFirestoreError(err, OperationType.WRITE, 'importJSON');
      setSyncError(`Import failed: ${errInfo.error}`);
      return false;
    }
  };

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
        totalNetWorth,
        mainCurrency,
        mainCurrencySymbol,
        recentCurrencies,
        setMainCurrency,
        recordRecentCurrency,
        formatCurrency,
        formatEUR,
        monthStats,
        categoryGroupStats,
        currentUser,
        isAuthReady,
        onboardingCompleted,
        isOnboardingOpen,
        openOnboardingTour,
        completeOnboarding,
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
        deleteTransaction,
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
        exportJSON,
        exportCSV,
        importJSON,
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
