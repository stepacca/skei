import { fetchHistoricalExchangeRate } from '../services/fxService';
import {
  isValidCoordinates,
  resolvePlaceLocationFromHint,
} from '../services/locationService';
import {
  ACCOUNT_TYPE_COLORS,
  DISTINCT_CATEGORY_PALETTE,
  DISTINCT_INCOME_PALETTE,
  resolveAccountColor,
} from './colors';
import { getLocalTodayDateString, round2 } from './format';
import { sanitizeEmoji } from './emoji';
import { type AppLanguage, getLocalizedCategoryName, getLocalizedSubcategoryName } from './i18n';
import { inferSubItemType, normalizeItemType } from './itemTypes';
import {
  computeSubItemTypeBreakdown,
  getPersonalExpenseShare,
  getTransactionTotalOwed,
  txHasPerSubItemOwed,
} from './ledgerMath';
import { consolidateDuplicateSubItems, parseQuantityFromItemName } from './subItems';
import { resolveAutoTransactionNote } from './transactionNaming';
import type {
  Account,
  AccountType,
  CategoryGroup,
  CategoryItem,
  CategoryKind,
  DataCheckReport,
  Person,
  RecurrenceFrequency,
  RecurringMovement,
  RepaymentPayload,
  Subcategory,
  TagItem,
  Transaction,
  TransactionLocation,
  TransactionSubItem,
  TransactionType,
} from '../types';
import type { CloudSyncStatus, PersonDebtSummary } from '../context/LedgerContext';

export interface AIActionCardSubItem {
  id: string;
  name: string;
  amount: number;
  quantity?: number;
  itemType?: string;
  categoryName?: string;
  owedPersonName?: string;
  owedAmount?: number;
}

export interface AIActionCard {
  id: string;
  action: 'created' | 'updated' | 'transfer';
  transactionId: string;
  type: TransactionType;
  amount: number;
  currency: string;
  note: string;
  date: string;
  accountName: string;
  toAccountName?: string;
  categoryName?: string;
  subcategoryName?: string;
  subItemCount?: number;
  subItems?: AIActionCardSubItem[];
  locationName?: string;
  locationAddress?: string;
  previousSnapshot?: Transaction;
  undone?: boolean;
}

export type AppThemeSetting = 'light' | 'dark' | 'system';

export interface LedgerToolBridge {
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  transactions: Transaction[];
  recurringMovements: RecurringMovement[];
  people: Person[];
  tags: TagItem[];
  activeTagIds: string[];
  calculatedBalances: Record<string, number>;
  totalNetWorth: number;
  mainCurrency: string;
  personDebtSummaries: PersonDebtSummary[];
  totalPendingOwed: number;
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
  categoryGroupStats: Array<{
    group: CategoryGroup;
    actualAmount: number;
    actualPercent: number;
    targetPercent: number;
    variancePercent: number;
    dailyVelocity: number;
    projectedMonthEnd: number;
    categoryBreakdown: Array<{
      category: { id: string; name: string };
      amount: number;
      percentOfGroup: number;
    }>;
  }>;
  formatCurrency: (amount: number, currencyCode?: string) => string;
  // Transactions & Transfers
  addTransaction: (
    tx: Omit<Transaction, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ) => void;
  updateTransaction: (id: string, tx: Partial<Transaction>) => void;
  deleteTransaction: (id: string) => void;
  transferFunds: (payload: {
    id?: string;
    fromAccountId: string;
    toAccountId: string;
    amount: number;
    receivedAmount?: number;
    conversionDifference?: number;
    note?: string;
    isNoteCustom?: boolean;
    date: string;
  }) => void;
  // Recurring Movements
  addRecurringMovement: (
    rule: Omit<RecurringMovement, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ) => void;
  updateRecurringMovement: (id: string, partial: Partial<RecurringMovement>) => void;
  deleteRecurringMovement: (id: string) => void;
  toggleRecurringMovementActive: (id: string) => void;
  // Accounts
  addAccount: (account: Omit<Account, 'id'>) => void;
  updateAccount: (id: string, account: Partial<Account>) => void;
  deleteAccount: (
    id: string,
    options?: { deleteTransactions?: boolean }
  ) => { success: boolean; error?: string; blockedByTransactions?: number };
  setDefaultAccount: (accountId: string | null) => void;
  reorderAccounts: (orderedIds: string[]) => void;
  // Categories
  updateCategoryGroupTarget: (groupId: string, targetPercent: number) => void;
  addCategoryItem: (groupId: string, item: Omit<CategoryItem, 'id' | 'groupId'>) => void;
  updateCategoryItem: (categoryId: string, partial: Partial<CategoryItem>) => void;
  deleteCategoryItem: (categoryId: string) => void;
  addSubcategory: (categoryId: string, name: string, icon?: string) => Subcategory | undefined;
  updateSubcategory: (categoryId: string, subcategoryId: string, name: string, icon?: string) => void;
  deleteSubcategory: (categoryId: string, subcategoryId: string) => void;
  reorderCategories: (groupId: string, orderedCategoryIds: string[]) => void;
  // People
  addPerson: (person: Omit<Person, 'id' | 'createdAt'>) => void;
  updatePerson: (id: string, partial: Partial<Person>) => void;
  deletePerson: (id: string) => { success: boolean; error?: string };
  reorderPeople: (orderedIds: string[]) => void;
  settleRepayment: (payload: RepaymentPayload) => void;
  // Tags
  addTag: (tag: Omit<TagItem, 'id' | 'order' | 'createdAt'>) => void;
  updateTag: (id: string, partial: Partial<TagItem>) => void;
  deleteTag: (id: string) => void;
  reorderTags: (orderedIds: string[]) => void;
  togglePinTag: (id: string) => void;
  toggleSessionTag: (tagId: string) => void;
  setSessionTagIds: (tagIds: string[]) => void;
  clearSessionTags: () => void;
  // App Settings & Sync / Export
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  setMainCurrency: (currencyCode: string) => void;
  theme: AppThemeSetting;
  setTheme: (theme: AppThemeSetting) => void;
  includeSharedInTotals: boolean;
  setIncludeSharedInTotals: (include: boolean) => void;
  assistantEnabled: boolean;
  showAdvancedSelector: boolean;
  setAssistantEnabled: (enabled: boolean) => void;
  setShowAdvancedSelector: (show: boolean) => void;
  cloudSyncStatus: CloudSyncStatus;
  dataCheckReport: DataCheckReport;
  syncNow: () => Promise<void>;
  exportJSON: () => void;
  exportCSV: () => void;
}

const VALID_ACCOUNT_TYPES: AccountType[] = ['checking', 'savings', 'credit', 'cash', 'investment'];
const ACCOUNT_DEFAULT_ICONS: Record<AccountType, string> = {
  checking: 'Landmark',
  savings: 'Vault',
  credit: 'CreditCard',
  cash: 'Banknote',
  investment: 'TrendingUp',
};
const VALID_FREQUENCIES: RecurrenceFrequency[] = ['daily', 'weekly', 'monthly', 'yearly', 'custom'];

export function buildLedgerContextSnapshot(ledger: LedgerToolBridge): string {
  const today = getLocalTodayDateString();
  const activeAccounts = ledger.accounts.filter((a) => !a.isArchived);
  const archivedAccounts = ledger.accounts.filter((a) => a.isArchived);
  const allCats = ledger.categoryGroups.flatMap((g) => g.categories);

  const accountLines = activeAccounts.map((a) => {
    const bal = ledger.calculatedBalances[a.id] ?? a.initialBalance;
    return `  - id="${a.id}" name="${a.name}" type=${a.type} default=${Boolean(a.isDefault)} balance=${bal.toFixed(2)} ${a.currency}${a.isHiddenInQuickLog ? ' hiddenInQuickLog=true' : ''}`;
  });
  const archivedAccountLines = archivedAccounts.map(
    (a) => `  - id="${a.id}" name="${a.name}" type=${a.type} archived=true`
  );

  const groupLines = ledger.categoryGroups.map((g) => {
    const cats = g.categories
      .map((c) => {
        const subs =
          c.subcategories && c.subcategories.length > 0
            ? ` [subs: ${c.subcategories.map((s) => `${s.id}:${s.name}`).join(', ')}]`
            : '';
        return `${c.id}:${c.name}(${c.kind}${c.isHiddenInQuickLog ? ',hiddenInQuickLog' : ''})${subs}`;
      })
      .join(' | ');
    return `  - id="${g.id}" group="${g.name}" kind=${g.kind || 'expense'} target=${g.targetAllocationPercent}%: ${cats}`;
  });

  const peopleLines = ledger.people.map(
    (p) =>
      `  - id="${p.id}" name="${p.name}"${p.isArchived ? ' archived=true' : ''}${p.isHiddenInQuickLog ? ' hiddenInQuickLog=true' : ''}`
  );
  const activeSet = new Set(ledger.activeTagIds);
  const tagLines = ledger.tags.map(
    (t) =>
      `  - id="${t.id}" name="${t.name}" emoji="${t.emoji || '🏷️'}"${t.budget ? ` budget=${t.budget}` : ''}${t.isPinnedAlwaysActive ? ' pinned=true' : ''}${activeSet.has(t.id) ? ' activeSession=true' : ''}${t.isArchived ? ' archived=true' : ''}${t.isHiddenInQuickLog ? ' hiddenInQuickLog=true' : ''}`
  );

  const recurringLines = ledger.recurringMovements.slice(0, 12).map((r) => {
    const acc = ledger.accounts.find((a) => a.id === r.accountId)?.name || r.accountId;
    return `  - id="${r.id}" ${r.type} ${r.amount.toFixed(2)} "${r.note}" freq=${r.frequency} acc="${acc}" next=${r.nextDueDate} active=${r.isActive}`;
  });

  const recentTxs = ledger.transactions.slice(0, 10).map((tx) => {
    const acc = ledger.accounts.find((a) => a.id === tx.accountId)?.name || tx.accountId;
    const cat = allCats.find((c) => c.id === tx.categoryId)?.name || '';
    const loc = tx.location?.name ? ` loc="${tx.location.name}"` : '';
    const subInfo =
      tx.subItems && tx.subItems.length > 0 ? ` items=${tx.subItems.length}` : '';
    return `  - id="${tx.id}" ${tx.date} ${tx.type} ${tx.amount.toFixed(2)} ${tx.mainCurrency || ledger.mainCurrency} "${tx.note}" acc="${acc}"${cat ? ` cat="${cat}"` : ''}${subInfo}${loc}`;
  });

  const dataHealthIssues =
    ledger.dataCheckReport.unbackedSettledDebts.length +
    ledger.dataCheckReport.missingOwedPersonTransactions.length;

  return [
    `Today (local date): ${today}`,
    `Settings: language=${ledger.language}, mainCurrency=${ledger.mainCurrency}, theme=${ledger.theme}, includeSharedInTotals=${ledger.includeSharedInTotals}, showAdvancedSelector=${ledger.showAdvancedSelector}, assistantEnabled=${ledger.assistantEnabled}, cloudSyncStatus=${ledger.cloudSyncStatus}, dataHealthIssues=${dataHealthIssues}`,
    `Net Worth: ${ledger.totalNetWorth.toFixed(2)} ${ledger.mainCurrency}`,
    `Pending Owed To User: ${ledger.totalPendingOwed.toFixed(2)} ${ledger.mainCurrency}`,
    `Current Month Stats (day ${ledger.monthStats.currentDayOfMonth}/${ledger.monthStats.daysInMonth}): expenses=${ledger.monthStats.totalExpenses.toFixed(2)}, income=${ledger.monthStats.totalIncome.toFixed(2)}, netSavings=${ledger.monthStats.netSavings.toFixed(2)}, dailyVelocity=${ledger.monthStats.dailyVelocity.toFixed(2)}, projectedMonthEndExpense=${ledger.monthStats.projectedMonthEndExpense.toFixed(2)}`,
    `Accounts:\n${[...accountLines, ...archivedAccountLines].join('\n') || '  (none)'}`,
    `Categories:\n${groupLines.join('\n') || '  (none)'}`,
    `People:\n${peopleLines.join('\n') || '  (none)'}`,
    `Tags:\n${tagLines.join('\n') || '  (none)'}`,
    `Recurring Movements (${ledger.recurringMovements.length} total):\n${recurringLines.join('\n') || '  (none)'}`,
    `Recent 10 Movements:\n${recentTxs.join('\n') || '  (none)'}`,
  ].join('\n');
}

function findAccount(
  ledger: LedgerToolBridge,
  accountIdOrName?: unknown,
  includeArchived = false
): Account | undefined {
  const pool = includeArchived ? ledger.accounts : ledger.accounts.filter((a) => !a.isArchived);
  if (typeof accountIdOrName === 'string' && accountIdOrName.trim()) {
    const q = accountIdOrName.trim().toLowerCase();
    return (
      pool.find((a) => a.id.toLowerCase() === q) ||
      pool.find((a) => a.name.toLowerCase() === q) ||
      pool.find((a) => a.name.toLowerCase().includes(q))
    );
  }
  return pool.find((a) => a.isDefault) || pool[0];
}

function findExactAccount(
  ledger: LedgerToolBridge,
  accountIdOrName: unknown,
  includeArchived = true
): Account | undefined {
  if (typeof accountIdOrName !== 'string' || !accountIdOrName.trim()) return undefined;
  const pool = includeArchived ? ledger.accounts : ledger.accounts.filter((a) => !a.isArchived);
  const q = accountIdOrName.trim().toLowerCase();
  return (
    pool.find((a) => a.id.toLowerCase() === q) ||
    pool.find((a) => a.name.toLowerCase() === q) ||
    pool.find((a) => a.name.toLowerCase().includes(q))
  );
}

function findCategoryMatch(
  ledger: LedgerToolBridge,
  categoryIdOrName: unknown,
  type?: CategoryKind
): { category?: CategoryItem; matchedSubcategory?: Subcategory } {
  const allCats = ledger.categoryGroups.flatMap((g) => g.categories);
  const typeFiltered = type ? allCats.filter((c) => c.kind === type) : allCats;
  const searchPool = typeFiltered.length > 0 ? typeFiltered : allCats;

  if (typeof categoryIdOrName === 'string' && categoryIdOrName.trim()) {
    const q = categoryIdOrName.trim().toLowerCase();
    const matchesCat = (c: CategoryItem, exact: boolean) => {
      const names = [
        c.id,
        c.name,
        getLocalizedCategoryName(c.id, c.name, 'en'),
        getLocalizedCategoryName(c.id, c.name, 'it'),
      ].map((n) => n.toLowerCase());
      return exact ? names.some((n) => n === q) : names.some((n) => n.includes(q));
    };

    const direct =
      allCats.find((c) => c.id.toLowerCase() === q) ||
      searchPool.find((c) => matchesCat(c, true)) ||
      allCats.find((c) => matchesCat(c, true)) ||
      searchPool.find((c) => matchesCat(c, false)) ||
      allCats.find((c) => matchesCat(c, false));
    if (direct) return { category: direct };

    // Also resolve when caller passed a subcategory ID or localized name (e.g. "Groceries" / "Supermercato")
    for (const cat of [...searchPool, ...allCats]) {
      for (const sub of cat.subcategories || []) {
        const subNames = [
          sub.id,
          sub.name,
          getLocalizedSubcategoryName(sub.id, sub.name, 'en'),
          getLocalizedSubcategoryName(sub.id, sub.name, 'it'),
        ].map((n) => n.toLowerCase());
        if (subNames.some((n) => n === q || n.includes(q))) {
          return { category: cat, matchedSubcategory: sub };
        }
      }
    }
  }
  if (!type) return {};
  return {
    category:
      allCats.find((c) => c.isDefaultSortLater && c.kind === type) ||
      allCats.find((c) => c.id === 'cat-sort-later') ||
      allCats.find((c) => c.kind === type) ||
      allCats[0],
  };
}

function findCategory(
  ledger: LedgerToolBridge,
  categoryIdOrName: unknown,
  type?: CategoryKind
): CategoryItem | undefined {
  return findCategoryMatch(ledger, categoryIdOrName, type).category;
}

function findSubcategoryInCategory(
  category: CategoryItem | undefined,
  subcategoryIdOrName: unknown
): Subcategory | undefined {
  if (!category || typeof subcategoryIdOrName !== 'string' || !subcategoryIdOrName.trim()) {
    return undefined;
  }
  const q = subcategoryIdOrName.trim().toLowerCase();
  return category.subcategories?.find((s) => {
    const names = [
      s.id,
      s.name,
      getLocalizedSubcategoryName(s.id, s.name, 'en'),
      getLocalizedSubcategoryName(s.id, s.name, 'it'),
    ].map((n) => n.toLowerCase());
    return names.some((n) => n === q) || names.some((n) => n.includes(q));
  });
}

const GROCERY_ITEM_TYPES = new Set([
  'produce',
  'meat',
  'seafood',
  'dairy',
  'bakery',
  'pantry',
  'snacks',
  'beverages',
  'frozen',
  'household',
]);

export function guessCategoryLocallyForGroupedItems(params: {
  title?: string;
  items: Array<{
    name: string;
    amount: number;
    itemType?: string;
    categoryId?: string;
    subcategoryId?: string;
  }>;
  categories: CategoryItem[];
}): { categoryId: string; subcategoryId?: string } {
  const expenseCats = params.categories.filter(
    (c) =>
      c.kind !== 'income' &&
      !['cat-balance-adjustment', 'cat-repayment-extras', 'cat-unrecovered-debt'].includes(c.id)
  );
  const nonSortCats = expenseCats.filter((c) => !c.isDefaultSortLater && c.id !== 'cat-sort-later');
  const titleText = (params.title || '').toLowerCase();
  const combinedText = [titleText, ...params.items.map((i) => i.name.toLowerCase())].join(' ');

  const groceryTypesCount = params.items.filter(
    (i) => i.itemType && GROCERY_ITEM_TYPES.has(i.itemType.toLowerCase())
  ).length;
  const isSupermarketText =
    /\b(esselunga|carrefour|conad|coop|lidl|aldi|eurospin|pam|penny|despar|bennet|tigros|unes|md|iper|supermarket|supermercato|groceries|spesa|market|market|walmart|tesco|sainsbury|waitrose|whole foods|trader joe|costco|target|rewe|edeka|kaufland|monoprix|auchan|mercadona)\b/i.test(
      combinedText
    );
  const isPharmacyText =
    /\b(farmacia|pharmacy|parafarmacia|walgreens|cvs|boots|medicina|ibuprofene|paracetamolo|aspirina|vitamin|integratori)\b/i.test(
      combinedText
    );
  const isRestaurantText =
    /\b(ristorante|restaurant|pizzeria|trattoria|osteria|bistro|bar|cafe|caffè|starbucks|mcdonald|burger|sushi|kebab|deliveroo|glovo|just eat|ubereats)\b/i.test(
      titleText
    );

  // 1. Strong domain keyword / itemType match for Supermarket & Groceries
  if (
    isSupermarketText ||
    (params.items.length > 0 && groceryTypesCount >= Math.max(1, Math.ceil(params.items.length * 0.45)))
  ) {
    const foodCat =
      nonSortCats.find((c) => c.id === 'cat-food') ||
      nonSortCats.find((c) =>
        /food|dining|alimentari|cibo|grocer|supermarket|spesa/i.test(
          `${c.name} ${getLocalizedCategoryName(c.id, c.name, 'en')} ${getLocalizedCategoryName(c.id, c.name, 'it')}`
        )
      );
    if (foodCat) {
      const grocerySub =
        foodCat.subcategories?.find((s) => s.id === 'sub-groceries') ||
        foodCat.subcategories?.find((s) =>
          /grocer|supermarket|supermercat|spesa/i.test(
            `${s.name} ${getLocalizedSubcategoryName(s.id, s.name, 'en')} ${getLocalizedSubcategoryName(s.id, s.name, 'it')}`
          )
        );
      return {
        categoryId: foodCat.id,
        ...(grocerySub ? { subcategoryId: grocerySub.id } : {}),
      };
    }
  }

  if (isPharmacyText) {
    const healthCat =
      nonSortCats.find((c) => c.id === 'cat-health') ||
      nonSortCats.find((c) =>
        /health|salute|wellness/i.test(
          `${c.name} ${getLocalizedCategoryName(c.id, c.name, 'en')} ${getLocalizedCategoryName(c.id, c.name, 'it')}`
        )
      );
    if (healthCat) {
      const pharmSub =
        healthCat.subcategories?.find((s) => s.id === 'sub-pharmacy') ||
        healthCat.subcategories?.find((s) => /pharmac|farmac|med/i.test(s.name));
      return {
        categoryId: healthCat.id,
        ...(pharmSub ? { subcategoryId: pharmSub.id } : {}),
      };
    }
  }

  if (isRestaurantText) {
    const foodCat =
      nonSortCats.find((c) => c.id === 'cat-food') ||
      nonSortCats.find((c) => /food|dining|alimentari|ristorant/i.test(c.name));
    if (foodCat) {
      const restSub =
        foodCat.subcategories?.find((s) => s.id === 'sub-restaurants') ||
        foodCat.subcategories?.find((s) => /restaurant|ristorant|cafe|bar/i.test(s.name));
      return {
        categoryId: foodCat.id,
        ...(restSub ? { subcategoryId: restSub.id } : {}),
      };
    }
  }

  // 2. Dominant non-Sort-Later category & subcategory vote by spend amount
  const catWeights = new Map<string, number>();
  const subWeights = new Map<string, number>();
  for (const item of params.items) {
    if (item.categoryId && item.categoryId !== 'cat-sort-later') {
      const w = Math.max(0.01, Number(item.amount) || 0);
      catWeights.set(item.categoryId, (catWeights.get(item.categoryId) || 0) + w);
      if (item.subcategoryId) {
        const key = `${item.categoryId}::${item.subcategoryId}`;
        subWeights.set(key, (subWeights.get(key) || 0) + w);
      }
    }
  }
  const topCat = Array.from(catWeights.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (topCat) {
    const topSub = Array.from(subWeights.entries())
      .filter(([k]) => k.startsWith(`${topCat}::`))
      .sort((a, b) => b[1] - a[1])[0]?.[0]
      ?.split('::')[1];
    return {
      categoryId: topCat,
      ...(topSub ? { subcategoryId: topSub } : {}),
    };
  }

  return {
    categoryId:
      expenseCats.find((c) => c.isDefaultSortLater || c.id === 'cat-sort-later')?.id ||
      expenseCats[0]?.id ||
      'cat-sort-later',
  };
}

export function guessTitleLocallyForGroupedItems(params: {
  transactions: Array<{
    note?: string;
    amount: number;
    location?: TransactionLocation;
    categoryId?: string;
    subItems?: TransactionSubItem[];
  }>;
  items: Array<{
    name: string;
    amount: number;
    itemType?: string;
  }>;
  categories: CategoryItem[];
  language: AppLanguage;
  fallbackTitle: string;
}): string {
  const isIt = params.language === 'it';
  const notes = params.transactions
    .map((tx) => (tx.note || '').trim())
    .filter(Boolean);
  const uniqueNotes = Array.from(new Set(notes));

  const locationNames = Array.from(
    new Set(
      params.transactions
        .map((tx) => tx.location?.name?.trim())
        .filter((name): name is string => Boolean(name))
    )
  );

  const combinedText = [
    ...notes.map((n) => n.toLowerCase()),
    ...params.items.map((i) => i.name.toLowerCase()),
    ...locationNames.map((l) => l.toLowerCase()),
  ].join(' ');

  const groceryTypesCount = params.items.filter(
    (i) => i.itemType && GROCERY_ITEM_TYPES.has(i.itemType.toLowerCase())
  ).length;
  const looksLikeGroceries =
    /\b(esselunga|carrefour|conad|coop|lidl|aldi|eurospin|pam|penny|despar|bennet|tigros|unes|md|iper|supermarket|supermercato|groceries|spesa|walmart|tesco|sainsbury|waitrose|whole foods|trader joe|costco|target|rewe|edeka|kaufland|monoprix|auchan|mercadona)\b/i.test(
      combinedText
    ) ||
    (params.items.length > 0 &&
      groceryTypesCount >= Math.max(1, Math.ceil(params.items.length * 0.45)));
  const looksLikePharmacy =
    /\b(farmacia|pharmacy|parafarmacia|walgreens|cvs|boots|medicina|ibuprofene|paracetamolo|aspirina|vitamin|integratori)\b/i.test(
      combinedText
    );
  const looksLikeCafeOrDining =
    /\b(ristorante|restaurant|pizzeria|trattoria|osteria|bistro|bar|cafe|caffè|starbucks|mcdonald|burger|sushi|kebab|coffee|cappuccino|espresso|croissant|cornetto|pizza|lunch|dinner|pranzo|cena|colazione)\b/i.test(
      combinedText
    );

  // If all notes are literally the same meaningful merchant/title (e.g. "Tesco")
  if (uniqueNotes.length === 1) {
    const single = uniqueNotes[0];
    if (looksLikeGroceries && params.transactions.length > 1) {
      return isIt ? `Spesa da ${single}` : `Shopping run at ${single}`;
    }
    return single;
  }

  // If items share a single place/venue name
  if (locationNames.length === 1) {
    const venue = locationNames[0];
    if (looksLikeGroceries) {
      return isIt
        ? params.items.length <= 5
          ? `Spesa veloce da ${venue}`
          : `Spesa da ${venue}`
        : params.items.length <= 5
        ? `Quick shopping run at ${venue}`
        : `Shopping run at ${venue}`;
    }
    if (looksLikePharmacy) {
      return isIt ? `Acquisti da ${venue}` : `Pharmacy run at ${venue}`;
    }
    if (looksLikeCafeOrDining) {
      return isIt ? `Sosta da ${venue}` : `Food & drinks at ${venue}`;
    }
    return isIt ? `Acquisti da ${venue}` : `Shopping at ${venue}`;
  }

  // Domain-driven fallback based on items
  if (looksLikeGroceries) {
    return isIt
      ? params.items.length <= 5
        ? 'Spesa veloce'
        : 'Spesa al supermercato'
      : params.items.length <= 5
      ? 'Quick grocery run'
      : 'Grocery shopping run';
  }
  if (looksLikePharmacy) {
    return isIt ? 'Acquisti in farmacia' : 'Pharmacy essentials';
  }
  if (looksLikeCafeOrDining) {
    return isIt ? 'Cibo e bevande' : 'Food & drinks';
  }

  // 2 concise distinct items -> "Item A & Item B"
  if (uniqueNotes.length === 2) {
    const joined = `${uniqueNotes[0]} & ${uniqueNotes[1]}`;
    if (joined.length <= 44) return joined;
  }

  // Dominant category fallback if specific
  const catGuess = guessCategoryLocallyForGroupedItems({
    title: notes.join(' '),
    items: params.items,
    categories: params.categories,
  });
  if (catGuess.categoryId && catGuess.categoryId !== 'cat-sort-later') {
    const cat = params.categories.find((c) => c.id === catGuess.categoryId);
    if (cat) {
      const catLabel = getLocalizedCategoryName(cat.id, cat.name, params.language);
      return isIt ? `Spese ${catLabel}` : `${catLabel} bundle`;
    }
  }

  return notes[0] || params.fallbackTitle;
}

function findCategoryGroup(
  ledger: LedgerToolBridge,
  groupIdOrName: unknown,
  kind?: CategoryKind
): CategoryGroup | undefined {
  if (typeof groupIdOrName === 'string' && groupIdOrName.trim()) {
    const q = groupIdOrName.trim().toLowerCase();
    return (
      ledger.categoryGroups.find((g) => g.id.toLowerCase() === q) ||
      ledger.categoryGroups.find((g) => g.name.toLowerCase() === q) ||
      ledger.categoryGroups.find((g) => g.name.toLowerCase().includes(q))
    );
  }
  if (kind) {
    return (
      ledger.categoryGroups.find((g) => (kind === 'income' ? g.kind === 'income' : g.kind !== 'income')) ||
      ledger.categoryGroups[0]
    );
  }
  return undefined;
}

function findPerson(ledger: LedgerToolBridge, personIdOrName: unknown): Person | undefined {
  if (typeof personIdOrName !== 'string' || !personIdOrName.trim()) return undefined;
  const q = personIdOrName.trim().toLowerCase();
  return (
    ledger.people.find((p) => p.id.toLowerCase() === q) ||
    ledger.people.find((p) => p.name.toLowerCase() === q) ||
    ledger.people.find((p) => p.name.toLowerCase().includes(q))
  );
}

function findTag(ledger: LedgerToolBridge, tagIdOrName: unknown): TagItem | undefined {
  if (typeof tagIdOrName !== 'string' || !tagIdOrName.trim()) return undefined;
  const q = tagIdOrName.trim().toLowerCase();
  return (
    ledger.tags.find((t) => t.id.toLowerCase() === q) ||
    ledger.tags.find((t) => t.name.toLowerCase() === q) ||
    ledger.tags.find((t) => t.name.toLowerCase().includes(q))
  );
}

function resolveTagInputs(
  ledger: LedgerToolBridge,
  rawTags: unknown,
  explicitOccasionGroupId?: unknown
): { tags?: string[]; occasionGroupId?: string } {
  const resultTags: string[] = [];
  let matchedTagId: string | undefined;

  if (typeof explicitOccasionGroupId === 'string' && explicitOccasionGroupId.trim()) {
    const found = findTag(ledger, explicitOccasionGroupId);
    matchedTagId = found?.id;
  }

  if (Array.isArray(rawTags)) {
    for (const item of rawTags) {
      if (typeof item !== 'string' || !item.trim()) continue;
      const trimmed = item.trim().slice(0, 100);
      const found = findTag(ledger, trimmed);
      if (found) {
        if (!matchedTagId) matchedTagId = found.id;
        if (!resultTags.includes(found.name)) resultTags.push(found.name);
      } else if (!resultTags.includes(trimmed)) {
        resultTags.push(trimmed);
      }
    }
  }

  return {
    tags: resultTags.length > 0 ? resultTags : undefined,
    occasionGroupId: matchedTagId,
  };
}

async function resolveLocationFromArgs(
  args: Record<string, unknown>,
  existing?: TransactionLocation
): Promise<TransactionLocation | undefined> {
  const hasName = typeof args.locationName === 'string' && args.locationName.trim().length > 0;
  const hasAddress = typeof args.locationAddress === 'string' && args.locationAddress.trim().length > 0;
  const hasValidCoords =
    typeof args.locationLat === 'number' &&
    typeof args.locationLng === 'number' &&
    isValidCoordinates(args.locationLat, args.locationLng);
  const hasPlaceId = typeof args.locationPlaceId === 'string' && args.locationPlaceId.trim().length > 0;

  if (!hasName && !hasAddress && !hasValidCoords && !hasPlaceId) {
    return undefined;
  }

  const nextName = hasName
    ? String(args.locationName).trim().slice(0, 255)
    : existing?.name;
  const nextAddress = hasAddress
    ? String(args.locationAddress).trim().slice(0, 500)
    : !hasName
    ? existing?.address
    : undefined;
  const nextPlaceId = hasPlaceId
    ? String(args.locationPlaceId).trim().slice(0, 255)
    : !hasName && !hasAddress
    ? existing?.placeId
    : undefined;

  if (hasValidCoords) {
    return resolvePlaceLocationFromHint({
      name: nextName,
      address: nextAddress,
      lat: Number(args.locationLat),
      lng: Number(args.locationLng),
      placeId: nextPlaceId,
      types: existing?.types,
    });
  }

  // If updating only metadata without changing venue name/address, preserve valid existing pin
  if (
    existing &&
    !hasName &&
    !hasAddress &&
    !hasPlaceId &&
    isValidCoordinates(existing.lat, existing.lng)
  ) {
    return existing;
  }

  return resolvePlaceLocationFromHint({
    name: nextName,
    address: nextAddress,
    placeId: nextPlaceId,
    types: !hasName && !hasAddress ? existing?.types : undefined,
  });
}

function resolveSubItemsInput(
  rawSubItems: unknown,
  ledger: LedgerToolBridge,
  txType: 'expense' | 'income',
  fxRate?: number
): { subItems?: TransactionSubItem[]; error?: string } {
  if (!Array.isArray(rawSubItems)) return { subItems: undefined };
  if (rawSubItems.length === 0) return { subItems: [] };

  const rate = fxRate && isFinite(fxRate) && fxRate > 0 ? fxRate : 1;
  const parsed: TransactionSubItem[] = [];
  const slice = rawSubItems.slice(0, 80);

  for (let idx = 0; idx < slice.length; idx++) {
    const raw = slice[idx];
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const rawNameStr =
      typeof rec.name === 'string' && rec.name.trim()
        ? rec.name.trim().slice(0, 180)
        : `Item ${idx + 1}`;
    const { cleanName, parsedQuantity } = parseQuantityFromItemName(rawNameStr);
    const name = cleanName || rawNameStr;
    const rawAmt = typeof rec.amount === 'number' ? rec.amount : Number(rec.amount);
    if (!isFinite(rawAmt) || rawAmt <= 0) {
      return { error: `Sub-item "${name}" must have a positive amount.` };
    }
    const convertedAmt = round2(rawAmt * rate);
    const explicitQty =
      typeof rec.quantity === 'number' && isFinite(rec.quantity) && rec.quantity > 0
        ? round2(rec.quantity)
        : undefined;
    const quantity =
      explicitQty && explicitQty > 1
        ? explicitQty
        : parsedQuantity && parsedQuantity > 1
        ? parsedQuantity
        : explicitQty;
    const normalizedType = normalizeItemType(
      typeof rec.itemType === 'string' ? rec.itemType : undefined
    );
    const inferredType = normalizedType || inferSubItemType(name) || 'other';

    let catId: string | undefined;
    let subId: string | undefined;
    if (typeof rec.categoryId === 'string' && rec.categoryId.trim()) {
      const catMatch = findCategoryMatch(ledger, rec.categoryId, txType);
      const cat = catMatch.category;
      if (cat) {
        catId = cat.id;
        if (typeof rec.subcategoryId === 'string' && rec.subcategoryId.trim()) {
          const matchedSub = findSubcategoryInCategory(cat, rec.subcategoryId);
          if (matchedSub) subId = matchedSub.id;
        } else if (catMatch.matchedSubcategory) {
          subId = catMatch.matchedSubcategory.id;
        }
      }
    }

    let owedByPersonId: string | undefined;
    let owedAmount: number | undefined;
    let isSettled: boolean | undefined;
    if (typeof rec.owedByPersonId === 'string' && rec.owedByPersonId.trim()) {
      const person = findPerson(ledger, rec.owedByPersonId);
      if (!person) {
        return { error: `Person "${rec.owedByPersonId}" not found on sub-item "${name}".` };
      }
      owedByPersonId = person.id;
      const rawOwed =
        typeof rec.owedAmount === 'number' && isFinite(rec.owedAmount)
          ? round2(rec.owedAmount * rate)
          : convertedAmt;
      if (rawOwed > convertedAmt + 0.02) {
        return {
          error: `Owed amount (${rawOwed}) cannot exceed sub-item "${name}" amount (${convertedAmt}).`,
        };
      }
      owedAmount = round2(Math.min(convertedAmt, Math.max(0, rawOwed)));
      isSettled = false;
    }

    parsed.push({
      id: `sub-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      amount: convertedAmt,
      ...(quantity !== undefined ? { quantity } : {}),
      itemType: inferredType,
      ...(catId ? { categoryId: catId } : {}),
      ...(subId ? { subcategoryId: subId } : {}),
      ...(owedByPersonId
        ? {
            owedByPersonId,
            owedAmount,
            isSettled,
          }
        : {}),
    });
  }

  return { subItems: consolidateDuplicateSubItems(parsed) };
}

export async function executeLedgerToolCall(
  call: { id?: string; name: string; args: Record<string, unknown> },
  ledger: LedgerToolBridge
): Promise<{
  response: Record<string, unknown>;
  actionCard?: AIActionCard;
}> {
  const args = call.args || {};
  const allCats = ledger.categoryGroups.flatMap((g) => g.categories);

  if (call.name === 'query_ledger_summary') {
    const offset = typeof args.monthOffset === 'number' ? Math.trunc(args.monthOffset) : 0;
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const ymPrefix = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;

    const monthTxs = ledger.transactions.filter((tx) => tx.date.startsWith(ymPrefix));
    const totalExpenses = monthTxs
      .filter((t) => t.type === 'expense' && t.varianceTag !== 'balance_adjustment')
      .reduce((sum, t) => sum + getPersonalExpenseShare(t), 0);
    const totalIncome = monthTxs
      .filter(
        (t) =>
          t.type === 'income' &&
          t.varianceTag !== 'balance_adjustment' &&
          !(t.tags?.includes('debt_repayment') && t.varianceTag !== 'repayment_extra')
      )
      .reduce((sum, t) => sum + t.amount, 0);
    const totalTransfers = monthTxs
      .filter((t) => t.type === 'transfer')
      .reduce((sum, t) => sum + t.amount, 0);

    const byCategory = new Map<string, number>();
    for (const tx of monthTxs) {
      if (tx.type === 'expense' && tx.varianceTag !== 'balance_adjustment') {
        const catName = allCats.find((c) => c.id === tx.categoryId)?.name || 'Sort Later';
        const share = getPersonalExpenseShare(tx);
        byCategory.set(catName, (byCategory.get(catName) || 0) + share);
      }
    }

    const accountsSummary = ledger.accounts
      .filter((a) => !a.isArchived)
      .map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        currency: a.currency,
        balance: Number((ledger.calculatedBalances[a.id] ?? a.initialBalance).toFixed(2)),
      }));

    return {
      response: {
        month: ymPrefix,
        mainCurrency: ledger.mainCurrency,
        totalNetWorth: Number(ledger.totalNetWorth.toFixed(2)),
        totalPendingOwed: Number(ledger.totalPendingOwed.toFixed(2)),
        monthExpenses: Number(totalExpenses.toFixed(2)),
        monthIncome: Number(totalIncome.toFixed(2)),
        monthTransfers: Number(totalTransfers.toFixed(2)),
        netSavings: Number((totalIncome - totalExpenses).toFixed(2)),
        movementCount: monthTxs.length,
        currentMonthVelocity:
          offset === 0
            ? {
                dailyVelocity: Number(ledger.monthStats.dailyVelocity.toFixed(2)),
                projectedMonthEndExpense: Number(
                  ledger.monthStats.projectedMonthEndExpense.toFixed(2)
                ),
                groupBreakdown: ledger.categoryGroupStats.map((g) => ({
                  groupId: g.group.id,
                  groupName: g.group.name,
                  actualAmount: Number(g.actualAmount.toFixed(2)),
                  actualPercent: Number(g.actualPercent.toFixed(1)),
                  targetPercent: g.targetPercent,
                  variancePercent: Number(g.variancePercent.toFixed(1)),
                })),
              }
            : undefined,
        expenseByCategory: Array.from(byCategory.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([category, amount]) => ({ category, amount: Number(amount.toFixed(2)) })),
        accounts: accountsSummary,
      },
    };
  }

  if (call.name === 'search_transactions') {
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const typeFilter = typeof args.type === 'string' ? args.type.trim().toLowerCase() : '';
    const accountId = typeof args.accountId === 'string' ? args.accountId.trim() : '';
    const categoryId = typeof args.categoryId === 'string' ? args.categoryId.trim() : '';
    const personId = typeof args.personId === 'string' ? args.personId.trim() : '';
    const tag = typeof args.tag === 'string' ? args.tag.trim().toLowerCase() : '';
    const startDate = typeof args.startDate === 'string' ? args.startDate.trim() : '';
    const endDate = typeof args.endDate === 'string' ? args.endDate.trim() : '';
    const limit = Math.min(Math.max(typeof args.limit === 'number' ? Math.trunc(args.limit) : 20, 1), 50);

    const filtered = ledger.transactions.filter((tx) => {
      if (typeFilter && tx.type !== typeFilter) return false;
      if (accountId && tx.accountId !== accountId && tx.toAccountId !== accountId) return false;
      if (
        categoryId &&
        tx.categoryId !== categoryId &&
        !tx.subItems?.some((s) => s.categoryId === categoryId)
      ) {
        return false;
      }
      if (
        personId &&
        tx.owedByPersonId !== personId &&
        !tx.subItems?.some((s) => s.owedByPersonId === personId)
      ) {
        return false;
      }
      if (startDate && tx.date < startDate) return false;
      if (endDate && tx.date > endDate) return false;
      if (tag) {
        const matchedTag = findTag(ledger, tag);
        const hasTag =
          (tx.tags || []).some((t) => t.toLowerCase().includes(tag)) ||
          (matchedTag && (tx.occasionGroupId === matchedTag.id || (tx.tags || []).some((t) => t.toLowerCase() === matchedTag.name.toLowerCase())));
        if (!hasTag) return false;
      }
      if (query) {
        const catName = allCats.find((c) => c.id === tx.categoryId)?.name.toLowerCase() || '';
        const accName = ledger.accounts.find((a) => a.id === tx.accountId)?.name.toLowerCase() || '';
        const subText = (tx.subItems || [])
          .map((s) => `${s.name} ${s.itemType || ''}`)
          .join(' ');
        const haystack = `${tx.note} ${tx.notes || ''} ${tx.location?.name || ''} ${tx.location?.address || ''} ${catName} ${accName} ${subText}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    const totalAmount = filtered.reduce((sum, tx) => sum + tx.amount, 0);
    const items = filtered.slice(0, limit).map((tx) => {
      const cat = allCats.find((c) => c.id === tx.categoryId);
      const sub = cat?.subcategories?.find((s) => s.id === tx.subcategoryId);
      const totalOwed = getTransactionTotalOwed(tx);
      return {
        id: tx.id,
        date: tx.date,
        type: tx.type,
        amount: Number(tx.amount.toFixed(2)),
        currency: tx.mainCurrency || ledger.mainCurrency,
        note: tx.note,
        notes: tx.notes,
        account: ledger.accounts.find((a) => a.id === tx.accountId)?.name || tx.accountId,
        toAccount: tx.toAccountId
          ? ledger.accounts.find((a) => a.id === tx.toAccountId)?.name || tx.toAccountId
          : undefined,
        category: cat?.name,
        subcategory: sub?.name,
        tags: tx.tags,
        occasionGroupId: tx.occasionGroupId,
        subItemCount: tx.subItems?.length || 0,
        subItems: tx.subItems?.slice(0, 20).map((s) => ({
          id: s.id,
          name: s.name,
          amount: Number(s.amount.toFixed(2)),
          quantity: s.quantity,
          itemType: s.itemType,
          owedBy: s.owedByPersonId
            ? ledger.people.find((p) => p.id === s.owedByPersonId)?.name || s.owedByPersonSnapshot?.name
            : undefined,
          owedAmount: s.owedAmount,
          isSettled: s.isSettled,
        })),
        location: tx.location
          ? {
              name: tx.location.name,
              address: tx.location.address,
              lat: tx.location.lat,
              lng: tx.location.lng,
            }
          : undefined,
        owedBy: tx.owedByPersonId
          ? ledger.people.find((p) => p.id === tx.owedByPersonId)?.name
          : undefined,
        owedAmount: totalOwed > 0 ? totalOwed : undefined,
        isSettled: tx.isSettled,
      };
    });

    return {
      response: {
        totalMatched: filtered.length,
        totalAmountMatched: Number(totalAmount.toFixed(2)),
        mainCurrency: ledger.mainCurrency,
        returnedCount: items.length,
        transactions: items,
      },
    };
  }

  if (call.name === 'get_debt_summary') {
    const personId = typeof args.personId === 'string' ? args.personId.trim() : '';
    const summaries = personId
      ? ledger.personDebtSummaries.filter(
          (s) => s.person.id === personId || s.person.name.toLowerCase() === personId.toLowerCase()
        )
      : ledger.personDebtSummaries;

    return {
      response: {
        mainCurrency: ledger.mainCurrency,
        totalPendingOwed: Number(ledger.totalPendingOwed.toFixed(2)),
        people: summaries.map((s) => ({
          personId: s.person.id,
          name: s.person.name,
          totalOwed: Number(s.totalOwed.toFixed(2)),
          totalSettled: Number(s.totalSettled.toFixed(2)),
          openCount: s.openCount,
          openItems: s.openItems.slice(0, 15).map((item) => ({
            transactionId: item.transaction.id,
            subItemId: item.subItem?.id,
            subItemName: item.subItem?.name,
            date: item.transaction.date,
            note: item.transaction.note,
            owedAmount: Number(item.amount.toFixed(2)),
          })),
        })),
      },
    };
  }

  if (call.name === 'log_transaction') {
    const rawType = typeof args.type === 'string' ? args.type.trim().toLowerCase() : 'expense';
    const txType: 'expense' | 'income' = rawType === 'income' ? 'income' : 'expense';

    const today = getLocalTodayDateString();
    const txDate =
      typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())
        ? args.date.trim()
        : today;

    const rawCurrency =
      typeof args.currency === 'string' && args.currency.trim().length === 3
        ? args.currency.trim().toUpperCase()
        : ledger.mainCurrency;

    let exchangeRate: number | undefined;
    let rateSource: 'auto' | 'manual' | 'fallback' | 'pending' | undefined;
    let isRateUnconfirmed = false;

    if (rawCurrency !== ledger.mainCurrency) {
      const fx = await fetchHistoricalExchangeRate(rawCurrency, ledger.mainCurrency, txDate);
      if (fx.rate && fx.rate > 0) {
        exchangeRate = fx.rate;
        rateSource = fx.source;
        isRateUnconfirmed = fx.isUnconfirmed;
      } else {
        rateSource = 'pending';
        isRateUnconfirmed = true;
      }
    }

    const { subItems: parsedSubItems, error: subItemsError } = resolveSubItemsInput(
      args.subItems,
      ledger,
      txType,
      exchangeRate
    );
    if (subItemsError) {
      return {
        response: {
          success: false,
          error: subItemsError,
        },
      };
    }

    const subItemRawSum = Array.isArray(args.subItems)
      ? round2(
          args.subItems.reduce((sum: number, item: unknown) => {
            if (!item || typeof item !== 'object') return sum;
            const n = Number((item as Record<string, unknown>).amount);
            return isFinite(n) && n > 0 ? sum + n : sum;
          }, 0)
        )
      : 0;

    const suppliedRawAmount =
      typeof args.amount === 'number' ? args.amount : Number(args.amount);
    const rawAmount =
      isFinite(suppliedRawAmount) && suppliedRawAmount > 0
        ? suppliedRawAmount
        : subItemRawSum;

    if (!isFinite(rawAmount) || rawAmount <= 0) {
      return {
        response: {
          success: false,
          error: 'Amount must be a positive number (or provide itemized subItems).',
        },
      };
    }

    const account = findAccount(ledger, args.accountId);
    if (!account) {
      return {
        response: {
          success: false,
          error: 'No active account found in ledger.',
        },
      };
    }

    const catMatch = findCategoryMatch(ledger, args.categoryId, txType);
    let category = catMatch.category;
    let subcategory =
      findSubcategoryInCategory(category, args.subcategoryId) || catMatch.matchedSubcategory;

    if (
      txType === 'expense' &&
      (!category || category.isDefaultSortLater || category.id === 'cat-sort-later') &&
      parsedSubItems &&
      parsedSubItems.length > 0
    ) {
      const guessed = guessCategoryLocallyForGroupedItems({
        title: typeof args.note === 'string' ? args.note : '',
        items: parsedSubItems,
        categories: allCats,
      });
      const guessedCat = allCats.find((c) => c.id === guessed.categoryId);
      if (guessedCat) {
        category = guessedCat;
        if (!subcategory && guessed.subcategoryId) {
          subcategory = guessedCat.subcategories?.find((s) => s.id === guessed.subcategoryId);
        }
      }
    }

    if (txType === 'expense' && category && !subcategory && parsedSubItems && parsedSubItems.length > 0) {
      const guessed = guessCategoryLocallyForGroupedItems({
        title: typeof args.note === 'string' ? args.note : '',
        items: parsedSubItems,
        categories: [category],
      });
      if (guessed.categoryId === category.id && guessed.subcategoryId) {
        subcategory = category.subcategories?.find((s) => s.id === guessed.subcategoryId);
      }
    }

    let convertedAmount =
      exchangeRate && exchangeRate > 0
        ? Number((rawAmount * exchangeRate).toFixed(2))
        : Number(rawAmount.toFixed(2));

    let finalSubItems = parsedSubItems;
    if (finalSubItems && finalSubItems.length > 0) {
      const subSum = round2(finalSubItems.reduce((s, item) => s + item.amount, 0));
      const diff = round2(convertedAmount - subSum);
      // Adjust largest item for 1-cent FX rounding or keep explicit sum if parent matched items
      if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.05) {
        let maxIdx = 0;
        for (let i = 1; i < finalSubItems.length; i++) {
          if (finalSubItems[i].amount > finalSubItems[maxIdx].amount) maxIdx = i;
        }
        finalSubItems = finalSubItems.map((item, i) =>
          i === maxIdx ? { ...item, amount: round2(item.amount + diff) } : item
        );
      } else if (Math.abs(diff) > 0.05 && !(suppliedRawAmount > 0)) {
        convertedAmount = subSum;
      }
    }

    const rawNote = typeof args.note === 'string' ? args.note.trim().slice(0, 255) : '';
    const note =
      rawNote ||
      resolveAutoTransactionNote({
        type: txType,
        category: category || null,
        subcategory: subcategory || null,
      });

    const hasPerItemOwed = Boolean(
      finalSubItems &&
        finalSubItems.some(
          (s) => Boolean(s.owedByPersonId) || (typeof s.owedAmount === 'number' && s.owedAmount > 0)
        )
    );

    const owedPerson = hasPerItemOwed ? undefined : findPerson(ledger, args.owedByPersonId);
    if (
      !hasPerItemOwed &&
      typeof args.owedByPersonId === 'string' &&
      args.owedByPersonId.trim() &&
      !owedPerson
    ) {
      return {
        response: {
          success: false,
          error: `Person "${args.owedByPersonId}" was not found.`,
        },
      };
    }
    if (
      !hasPerItemOwed &&
      typeof args.owedAmount === 'number' &&
      isFinite(args.owedAmount) &&
      args.owedAmount > convertedAmount + 0.001
    ) {
      return {
        response: {
          success: false,
          error: 'Owed amount cannot exceed the transaction amount.',
        },
      };
    }
    const rawOwedAmt =
      !hasPerItemOwed &&
      typeof args.owedAmount === 'number' &&
      isFinite(args.owedAmount) &&
      args.owedAmount >= 0
        ? round2(args.owedAmount)
        : owedPerson
        ? convertedAmount
        : undefined;

    const { tags, occasionGroupId } = resolveTagInputs(
      ledger,
      args.tags,
      args.occasionGroupId
    );
    const location = await resolveLocationFromArgs(args);

    const txId = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    ledger.addTransaction({
      id: txId,
      type: txType,
      amount: convertedAmount,
      date: txDate,
      accountId: account.id,
      categoryId: category?.id,
      subcategoryId: subcategory?.id,
      groupId: category?.groupId,
      occasionGroupId,
      note,
      isNoteCustom: Boolean(rawNote),
      notes:
        typeof args.notes === 'string' && args.notes.trim()
          ? args.notes.trim().slice(0, 2000)
          : undefined,
      tags,
      location,
      mainCurrency: ledger.mainCurrency,
      ...(finalSubItems && finalSubItems.length > 0 ? { subItems: finalSubItems } : {}),
      ...(rawCurrency !== ledger.mainCurrency
        ? {
            originalAmount: Number(rawAmount.toFixed(2)),
            originalCurrency: rawCurrency,
            exchangeRate,
            rateSource,
            isRateUnconfirmed,
          }
        : {}),
      ...(owedPerson
        ? {
            owedByPersonId: owedPerson.id,
            owedAmount: Number((rawOwedAmt ?? convertedAmount).toFixed(2)),
            isSettled: false,
          }
        : {}),
    });

    const actionCard: AIActionCard = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      action: 'created',
      transactionId: txId,
      type: txType,
      amount: convertedAmount,
      currency: ledger.mainCurrency,
      note,
      date: txDate,
      accountName: account.name,
      categoryName: category?.name,
      subcategoryName: subcategory?.name,
      subItemCount: finalSubItems?.length || undefined,
      subItems: finalSubItems?.map((s) => ({
        id: s.id,
        name: s.name,
        amount: s.amount,
        quantity: s.quantity,
        itemType: s.itemType,
        categoryName:
          s.categoryId && s.categoryId !== category?.id
            ? allCats.find((c) => c.id === s.categoryId)?.name
            : undefined,
        owedPersonName: s.owedByPersonId
          ? ledger.people.find((p) => p.id === s.owedByPersonId)?.name
          : undefined,
        owedAmount: s.owedAmount,
      })),
      locationName: location?.name,
      locationAddress: location?.address,
    };

    return {
      actionCard,
      response: {
        success: true,
        transactionId: txId,
        type: txType,
        amount: convertedAmount,
        currency: ledger.mainCurrency,
        originalAmount: rawCurrency !== ledger.mainCurrency ? rawAmount : undefined,
        originalCurrency: rawCurrency !== ledger.mainCurrency ? rawCurrency : undefined,
        note,
        date: txDate,
        accountName: account.name,
        categoryName: category?.name,
        subcategoryName: subcategory?.name,
        subItemCount: finalSubItems?.length || 0,
        subItems: finalSubItems?.map((s) => ({
          name: s.name,
          amount: s.amount,
          quantity: s.quantity,
          itemType: s.itemType,
        })),
        tags,
        location,
        owedByPerson: owedPerson?.name,
      },
    };
  }

  if (call.name === 'update_transaction') {
    const txId = typeof args.transactionId === 'string' ? args.transactionId.trim() : '';
    const existing = ledger.transactions.find((t) => t.id === txId);
    if (!existing) {
      return {
        response: {
          success: false,
          error: `Transaction "${txId}" not found. Search transactions first to get the exact ID.`,
        },
      };
    }

    const partial: Partial<Transaction> = {};
    if (typeof args.amount === 'number' && isFinite(args.amount) && args.amount > 0) {
      partial.amount = Number(args.amount.toFixed(2));
    }
    if (typeof args.note === 'string' && args.note.trim()) {
      partial.note = args.note.trim().slice(0, 255);
      partial.isNoteCustom = true;
    }
    if (typeof args.notes === 'string') {
      partial.notes = args.notes.trim().slice(0, 2000) || undefined;
    }
    if (typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())) {
      partial.date = args.date.trim();
    }
    if (args.type === 'expense' || args.type === 'income') {
      partial.type = args.type;
    }
    if (typeof args.isSettled === 'boolean') {
      return {
        response: {
          success: false,
          error:
            'Debts cannot be marked settled or unsettled silently via update_transaction. Use manage_person(action="settle_repayment") to record a repayment or write-off.',
        },
      };
    }
    if (Array.isArray(args.tags)) {
      const resolved = resolveTagInputs(ledger, args.tags, args.occasionGroupId);
      partial.tags = resolved.tags || [];
      if (resolved.occasionGroupId) {
        partial.occasionGroupId = resolved.occasionGroupId;
      }
    }
    if (typeof args.occasionGroupId === 'string') {
      if (args.occasionGroupId.trim() === '') {
        partial.occasionGroupId = undefined;
      } else {
        const tagMatch = findTag(ledger, args.occasionGroupId);
        if (tagMatch) partial.occasionGroupId = tagMatch.id;
      }
    }
    if (typeof args.accountId === 'string' && args.accountId.trim()) {
      const acc = findAccount(ledger, args.accountId);
      if (acc) partial.accountId = acc.id;
    }

    if (args.clearOwed === true) {
      partial.owedByPersonId = undefined;
      partial.owedAmount = undefined;
      partial.isSettled = undefined;
      partial.settledAt = undefined;
      partial.settledRepaymentId = undefined;
    } else {
      const effectiveAmt = partial.amount ?? existing.amount;
      if (
        typeof args.owedAmount === 'number' &&
        isFinite(args.owedAmount) &&
        args.owedAmount > effectiveAmt + 0.001
      ) {
        return {
          response: {
            success: false,
            error: 'Owed amount cannot exceed the transaction amount.',
          },
        };
      }
      if (typeof args.owedByPersonId === 'string' && args.owedByPersonId.trim()) {
        const owedPerson = findPerson(ledger, args.owedByPersonId);
        if (!owedPerson) {
          return {
            response: {
              success: false,
              error: `Person "${args.owedByPersonId}" not found.`,
            },
          };
        }
        partial.owedByPersonId = owedPerson.id;
        if (typeof args.owedAmount === 'number' && args.owedAmount > 0) {
          partial.owedAmount = Number(args.owedAmount.toFixed(2));
        } else if (existing.owedAmount === undefined) {
          partial.owedAmount = effectiveAmt;
        }
        if (existing.isSettled === undefined) partial.isSettled = false;
      } else if (typeof args.owedAmount === 'number' && args.owedAmount >= 0) {
        partial.owedAmount = Number(args.owedAmount.toFixed(2));
      }
    }

    if (args.clearLocation === true) {
      partial.location = undefined;
    } else {
      const updatedLoc = await resolveLocationFromArgs(args, existing.location);
      if (updatedLoc) {
        partial.location = updatedLoc;
      }
    }

    let resolvedCategory = allCats.find((c) => c.id === existing.categoryId);
    let resolvedSubcategory = resolvedCategory?.subcategories?.find(
      (s) => s.id === existing.subcategoryId
    );
    if (typeof args.categoryId === 'string' && args.categoryId.trim()) {
      const catMatch = findCategoryMatch(
        ledger,
        args.categoryId,
        (partial.type || existing.type) === 'income' ? 'income' : 'expense'
      );
      if (catMatch.category) {
        resolvedCategory = catMatch.category;
        partial.categoryId = catMatch.category.id;
        partial.groupId = catMatch.category.groupId;
        partial.subcategoryId = catMatch.matchedSubcategory?.id;
        resolvedSubcategory = catMatch.matchedSubcategory;
      }
    }
    if (typeof args.subcategoryId === 'string') {
      if (args.subcategoryId.trim() === '') {
        partial.subcategoryId = undefined;
        resolvedSubcategory = undefined;
      } else {
        const sub = findSubcategoryInCategory(resolvedCategory, args.subcategoryId);
        if (sub) {
          partial.subcategoryId = sub.id;
          resolvedSubcategory = sub;
        }
      }
    }

    if (args.clearSubItems === true) {
      partial.subItems = undefined;
    } else if (Array.isArray(args.subItems)) {
      const nextTxType: 'expense' | 'income' =
        (partial.type || existing.type) === 'income' ? 'income' : 'expense';
      const { subItems: parsedSubs, error: subErr } = resolveSubItemsInput(
        args.subItems,
        ledger,
        nextTxType
      );
      if (subErr) {
        return { response: { success: false, error: subErr } };
      }
      partial.subItems = parsedSubs && parsedSubs.length > 0 ? parsedSubs : undefined;
      if (partial.subItems && txHasPerSubItemOwed({ subItems: partial.subItems })) {
        partial.owedByPersonId = undefined;
        partial.owedAmount = undefined;
        partial.isSettled = undefined;
        partial.settledAt = undefined;
        partial.settledRepaymentId = undefined;
      }
      if (
        partial.subItems &&
        partial.amount === undefined &&
        Math.abs(partial.subItems.reduce((s, x) => s + x.amount, 0) - existing.amount) > 0.01
      ) {
        partial.amount = round2(partial.subItems.reduce((s, x) => s + x.amount, 0));
      }
    }

    const previousSnapshot: Transaction = { ...existing };
    ledger.updateTransaction(existing.id, partial);

    const nextAmount = partial.amount ?? existing.amount;
    const nextNote = partial.note ?? existing.note;
    const nextDate = partial.date ?? existing.date;
    const nextAccountId = partial.accountId ?? existing.accountId;
    const nextAccount = ledger.accounts.find((a) => a.id === nextAccountId);
    const effectiveSubItems =
      'subItems' in partial ? partial.subItems : existing.subItems;
    const nextSubCount = effectiveSubItems?.length || undefined;

    const actionCard: AIActionCard = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      action: 'updated',
      transactionId: existing.id,
      type: partial.type ?? existing.type,
      amount: nextAmount,
      currency: existing.mainCurrency || ledger.mainCurrency,
      note: nextNote,
      date: nextDate,
      accountName: nextAccount?.name || nextAccountId,
      categoryName: resolvedCategory?.name,
      subcategoryName: resolvedSubcategory?.name,
      subItemCount: nextSubCount,
      subItems: effectiveSubItems?.map((s) => ({
        id: s.id,
        name: s.name,
        amount: s.amount,
        quantity: s.quantity,
        itemType: s.itemType,
        categoryName:
          s.categoryId && s.categoryId !== resolvedCategory?.id
            ? allCats.find((c) => c.id === s.categoryId)?.name
            : undefined,
        owedPersonName: s.owedByPersonId
          ? ledger.people.find((p) => p.id === s.owedByPersonId)?.name
          : undefined,
        owedAmount: s.owedAmount,
      })),
      locationName:
        'location' in partial ? partial.location?.name : existing.location?.name,
      locationAddress:
        'location' in partial
          ? partial.location?.address
          : existing.location?.address,
      previousSnapshot,
    };

    return {
      actionCard,
      response: {
        success: true,
        transactionId: existing.id,
        updatedFields: Object.keys(partial),
        amount: nextAmount,
        note: nextNote,
        date: nextDate,
        accountName: nextAccount?.name,
        categoryName: resolvedCategory?.name,
        subcategoryName: resolvedSubcategory?.name,
        subItemCount: nextSubCount || 0,
        location: 'location' in partial ? partial.location ?? null : existing.location,
      },
    };
  }

  if (call.name === 'delete_transaction') {
    const txId = typeof args.transactionId === 'string' ? args.transactionId.trim() : '';
    const existing = ledger.transactions.find((t) => t.id === txId);
    if (!existing) {
      return {
        response: {
          success: false,
          error: `Transaction "${txId}" not found.`,
        },
      };
    }

    ledger.deleteTransaction(existing.id);
    return {
      response: {
        success: true,
        deletedTransactionId: existing.id,
        note: existing.note,
        amount: existing.amount,
        date: existing.date,
      },
    };
  }

  if (call.name === 'create_transfer') {
    const fromAcc = findAccount(ledger, args.fromAccountId);
    const toAcc = findAccount(ledger, args.toAccountId);
    const amount = typeof args.amount === 'number' ? args.amount : Number(args.amount);

    if (!fromAcc || !toAcc || fromAcc.id === toAcc.id) {
      return {
        response: {
          success: false,
          error: 'Both fromAccountId and toAccountId must be distinct valid accounts.',
        },
      };
    }
    if (!isFinite(amount) || amount <= 0) {
      return {
        response: {
          success: false,
          error: 'Transfer amount must be a positive number.',
        },
      };
    }

    const today = getLocalTodayDateString();
    const date =
      typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())
        ? args.date.trim()
        : today;
    const receivedAmount =
      typeof args.receivedAmount === 'number' && isFinite(args.receivedAmount) && args.receivedAmount >= 0
        ? Number(args.receivedAmount.toFixed(2))
        : undefined;
    const note =
      typeof args.note === 'string' && args.note.trim()
        ? args.note.trim().slice(0, 255)
        : 'Transfer';
    const txId = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    ledger.transferFunds({
      id: txId,
      fromAccountId: fromAcc.id,
      toAccountId: toAcc.id,
      amount: Number(amount.toFixed(2)),
      receivedAmount,
      note,
      isNoteCustom: Boolean(typeof args.note === 'string' && args.note.trim()),
      date,
    });

    const actionCard: AIActionCard = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      action: 'transfer',
      transactionId: txId,
      type: 'transfer',
      amount: Number(amount.toFixed(2)),
      currency: ledger.mainCurrency,
      note,
      date,
      accountName: fromAcc.name,
      toAccountName: toAcc.name,
    };

    return {
      actionCard,
      response: {
        success: true,
        transactionId: txId,
        fromAccountName: fromAcc.name,
        toAccountName: toAcc.name,
        amount: Number(amount.toFixed(2)),
        receivedAmount,
        currency: ledger.mainCurrency,
        date,
        note,
      },
    };
  }

  if (call.name === 'manage_category') {
    const action = typeof args.action === 'string' ? args.action.trim() : '';

    if (action === 'add_category') {
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 100) : '';
      if (!name) {
        return { response: { success: false, error: 'Category name is required.' } };
      }
      const rawKind = typeof args.kind === 'string' ? args.kind.trim().toLowerCase() : '';
      const explicitGroup = findCategoryGroup(ledger, args.groupId);
      const kind: CategoryKind =
        rawKind === 'income' || explicitGroup?.kind === 'income' ? 'income' : 'expense';
      const targetGroup = explicitGroup || findCategoryGroup(ledger, undefined, kind);
      if (!targetGroup) {
        return { response: { success: false, error: 'No category group found.' } };
      }

      const palette = kind === 'income' ? DISTINCT_INCOME_PALETTE : DISTINCT_CATEGORY_PALETTE;
      const color =
        typeof args.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(args.color.trim())
          ? args.color.trim().slice(0, 50)
          : palette[targetGroup.categories.length % palette.length];
      const icon =
        typeof args.icon === 'string' && args.icon.trim()
          ? args.icon.trim().slice(0, 50)
          : kind === 'income'
          ? 'Wallet'
          : 'Tag';

      ledger.addCategoryItem(targetGroup.id, {
        name,
        kind,
        icon,
        color,
        subcategories: [],
        order: targetGroup.categories.length,
      });

      return {
        response: {
          success: true,
          action,
          groupId: targetGroup.id,
          groupName: targetGroup.name,
          name,
          kind,
          icon,
          color,
        },
      };
    }

    if (action === 'update_category') {
      const cat = findCategory(ledger, args.categoryId);
      if (!cat) {
        return { response: { success: false, error: 'Category not found.' } };
      }
      const partial: Partial<CategoryItem> = {};
      if (typeof args.name === 'string' && args.name.trim()) {
        partial.name = args.name.trim().slice(0, 100);
      }
      if (typeof args.icon === 'string' && args.icon.trim()) {
        partial.icon = args.icon.trim().slice(0, 50);
      }
      if (typeof args.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(args.color.trim())) {
        partial.color = args.color.trim().slice(0, 50);
      }
      if (typeof args.isHiddenInQuickLog === 'boolean') {
        partial.isHiddenInQuickLog = args.isHiddenInQuickLog;
      }
      if (Object.keys(partial).length === 0) {
        return {
          response: {
            success: false,
            error: 'Provide at least one field to update (name, icon, color, or isHiddenInQuickLog).',
          },
        };
      }

      ledger.updateCategoryItem(cat.id, partial);
      return {
        response: {
          success: true,
          action,
          categoryId: cat.id,
          updated: partial,
        },
      };
    }

    if (action === 'delete_category') {
      const cat = findCategory(ledger, args.categoryId);
      if (!cat) {
        return { response: { success: false, error: 'Category not found.' } };
      }
      if (
        cat.isDefaultSortLater ||
        ['cat-sort-later', 'cat-balance-adjustment', 'cat-repayment-extras', 'cat-unrecovered-debt'].includes(cat.id)
      ) {
        return { response: { success: false, error: `The system category "${cat.name}" cannot be deleted.` } };
      }
      ledger.deleteCategoryItem(cat.id);
      return {
        response: {
          success: true,
          action,
          deletedCategoryId: cat.id,
          deletedCategoryName: cat.name,
        },
      };
    }

    if (action === 'add_subcategory') {
      const cat = findCategory(ledger, args.categoryId);
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 100) : '';
      if (!cat) {
        return { response: { success: false, error: 'Parent category not found.' } };
      }
      if (!name) {
        return { response: { success: false, error: 'Subcategory name is required.' } };
      }
      const icon =
        typeof args.icon === 'string' && args.icon.trim()
          ? args.icon.trim().slice(0, 50)
          : undefined;
      const created = ledger.addSubcategory(cat.id, name, icon);
      return {
        response: {
          success: Boolean(created),
          action,
          categoryId: cat.id,
          categoryName: cat.name,
          subcategory: created,
        },
      };
    }

    if (action === 'update_subcategory') {
      const cat = findCategory(ledger, args.categoryId);
      if (!cat) {
        return { response: { success: false, error: 'Parent category not found.' } };
      }
      const subQuery = typeof args.subcategoryId === 'string' ? args.subcategoryId.trim().toLowerCase() : '';
      const sub = (cat.subcategories || []).find(
        (s) => s.id.toLowerCase() === subQuery || s.name.toLowerCase() === subQuery || s.name.toLowerCase().includes(subQuery)
      );
      if (!sub) {
        return { response: { success: false, error: 'Subcategory not found in that category.' } };
      }
      const nextName =
        typeof args.name === 'string' && args.name.trim()
          ? args.name.trim().slice(0, 100)
          : sub.name;
      const nextIcon =
        typeof args.icon === 'string' && args.icon.trim()
          ? args.icon.trim().slice(0, 50)
          : undefined;
      ledger.updateSubcategory(cat.id, sub.id, nextName, nextIcon);
      return {
        response: {
          success: true,
          action,
          categoryId: cat.id,
          subcategoryId: sub.id,
          name: nextName,
          icon: nextIcon ?? sub.icon,
        },
      };
    }

    if (action === 'delete_subcategory') {
      const cat = findCategory(ledger, args.categoryId);
      if (!cat) {
        return { response: { success: false, error: 'Parent category not found.' } };
      }
      const subQuery = typeof args.subcategoryId === 'string' ? args.subcategoryId.trim().toLowerCase() : '';
      const sub = (cat.subcategories || []).find(
        (s) => s.id.toLowerCase() === subQuery || s.name.toLowerCase() === subQuery || s.name.toLowerCase().includes(subQuery)
      );
      if (!sub) {
        return { response: { success: false, error: 'Subcategory not found in that category.' } };
      }
      ledger.deleteSubcategory(cat.id, sub.id);
      return {
        response: {
          success: true,
          action,
          categoryId: cat.id,
          deletedSubcategoryId: sub.id,
          deletedSubcategoryName: sub.name,
        },
      };
    }

    if (action === 'update_group_target') {
      const grp = findCategoryGroup(ledger, args.groupId);
      if (!grp) {
        return { response: { success: false, error: 'Category group not found.' } };
      }
      const pct = Number(args.targetAllocationPercent);
      if (!isFinite(pct) || pct < 0 || pct > 100) {
        return { response: { success: false, error: 'targetAllocationPercent must be between 0 and 100.' } };
      }
      const roundedPct = Math.round(pct * 10) / 10;
      ledger.updateCategoryGroupTarget(grp.id, roundedPct);
      return {
        response: {
          success: true,
          action,
          groupId: grp.id,
          groupName: grp.name,
          targetAllocationPercent: roundedPct,
        },
      };
    }

    if (action === 'reorder_categories') {
      const grp = findCategoryGroup(ledger, args.groupId);
      if (!grp) {
        return { response: { success: false, error: 'Category group not found.' } };
      }
      if (!Array.isArray(args.orderedCategoryIds) || args.orderedCategoryIds.length === 0) {
        return { response: { success: false, error: 'orderedCategoryIds array is required.' } };
      }
      const resolvedIds = args.orderedCategoryIds
        .map((idOrName) => {
          const q = String(idOrName).trim().toLowerCase();
          return grp.categories.find((c) => c.id.toLowerCase() === q || c.name.toLowerCase() === q)?.id;
        })
        .filter((id): id is string => Boolean(id));
      ledger.reorderCategories(grp.id, resolvedIds);
      return {
        response: {
          success: true,
          action,
          groupId: grp.id,
          orderedCategoryIds: resolvedIds,
        },
      };
    }

    return { response: { success: false, error: `Unsupported manage_category action: ${action}` } };
  }

  if (call.name === 'manage_person') {
    const action = typeof args.action === 'string' ? args.action.trim() : '';

    if (action === 'add') {
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 100) : '';
      if (!name) {
        return { response: { success: false, error: 'Person name is required.' } };
      }
      ledger.addPerson({ name, emoji: '👤', order: ledger.people.length });
      return { response: { success: true, action, name } };
    }

    if (action === 'update') {
      const person = findPerson(ledger, args.personId);
      if (!person) {
        return { response: { success: false, error: 'Person not found.' } };
      }
      const partial: Partial<Person> = {};
      if (typeof args.name === 'string' && args.name.trim()) {
        partial.name = args.name.trim().slice(0, 100);
      }
      if (typeof args.isArchived === 'boolean') {
        partial.isArchived = args.isArchived;
      }
      if (typeof args.isHiddenInQuickLog === 'boolean') {
        partial.isHiddenInQuickLog = args.isHiddenInQuickLog;
      }
      if (Object.keys(partial).length === 0) {
        return {
          response: {
            success: false,
            error: 'Provide name, isArchived, or isHiddenInQuickLog to update.',
          },
        };
      }
      ledger.updatePerson(person.id, partial);
      return { response: { success: true, action, personId: person.id, updated: partial } };
    }

    if (action === 'delete') {
      const person = findPerson(ledger, args.personId);
      if (!person) {
        return { response: { success: false, error: 'Person not found.' } };
      }
      const res = ledger.deletePerson(person.id);
      if (!res.success) {
        return {
          response: {
            success: false,
            error: res.error || 'Could not delete person. Archive them instead using manage_person(action="update", isArchived=true).',
          },
        };
      }
      return {
        response: {
          success: true,
          action,
          deletedPersonId: person.id,
          deletedPersonName: person.name,
        },
      };
    }

    if (action === 'reorder') {
      if (!Array.isArray(args.orderedIds) || args.orderedIds.length === 0) {
        return { response: { success: false, error: 'orderedIds array is required.' } };
      }
      const resolvedIds = args.orderedIds
        .map((val) => findPerson(ledger, val)?.id)
        .filter((id): id is string => Boolean(id));
      ledger.reorderPeople(resolvedIds);
      return { response: { success: true, action, orderedIds: resolvedIds } };
    }

    if (action === 'settle_repayment') {
      const person = findPerson(ledger, args.personId);
      if (!person) {
        return { response: { success: false, error: 'Person not found.' } };
      }
      const summary = ledger.personDebtSummaries.find((s) => s.person.id === person.id);
      const openItems = summary?.openItems || [];
      const requestedIds = Array.isArray(args.transactionIds)
        ? args.transactionIds.map((id) => String(id).trim())
        : [];
      const selectedItems =
        requestedIds.length > 0
          ? openItems.filter((item) => requestedIds.includes(item.transaction.id))
          : openItems;

      if (selectedItems.length === 0) {
        return { response: { success: false, error: `${person.name} has no open unsettled debts.` } };
      }

      const expectedTotal = round2(
        selectedItems.reduce((sum, item) => sum + item.amount, 0)
      );
      const selectedWholeTxIds = Array.from(
        new Set(selectedItems.filter((item) => !item.subItem).map((item) => item.transaction.id))
      );
      const selectedSubItemRefs = selectedItems
        .filter((item) => Boolean(item.subItem))
        .map((item) => ({
          transactionId: item.transaction.id,
          subItemId: item.subItem!.id,
        }));
      const actualReceived =
        typeof args.actualAmountReceived === 'number' && isFinite(args.actualAmountReceived) && args.actualAmountReceived >= 0
          ? Number(args.actualAmountReceived.toFixed(2))
          : expectedTotal;

      const toAccount = findAccount(ledger, args.toAccountId);
      if (!toAccount) {
        return { response: { success: false, error: 'No active receiving account found.' } };
      }
      const date =
        typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())
          ? args.date.trim()
          : getLocalTodayDateString();
      const note =
        typeof args.note === 'string' && args.note.trim()
          ? args.note.trim().slice(0, 255)
          : undefined;

      ledger.settleRepayment({
        personId: person.id,
        selectedTransactionIds: selectedWholeTxIds,
        ...(selectedSubItemRefs.length > 0 ? { selectedSubItemRefs } : {}),
        expectedTotal,
        actualAmountReceived: actualReceived,
        toAccountId: toAccount.id,
        date,
        note,
      });

      return {
        response: {
          success: true,
          action,
          personId: person.id,
          personName: person.name,
          settledCount: selectedItems.length,
          expectedTotal,
          actualAmountReceived: actualReceived,
          toAccountName: toAccount.name,
          date,
        },
      };
    }

    return { response: { success: false, error: `Unsupported manage_person action: ${action}` } };
  }

  if (call.name === 'manage_tag') {
    const action = typeof args.action === 'string' ? args.action.trim() : '';

    if (action === 'add') {
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 100) : '';
      if (!name) {
        return { response: { success: false, error: 'Tag name is required.' } };
      }
      const emoji = sanitizeEmoji(args.emoji, '🏷️');
      const description =
        typeof args.description === 'string' && args.description.trim()
          ? args.description.trim().slice(0, 255)
          : undefined;
      const budget =
        typeof args.budget === 'number' && isFinite(args.budget) && args.budget > 0
          ? Number(args.budget.toFixed(2))
          : undefined;
      const isPinnedAlwaysActive =
        typeof args.isPinnedAlwaysActive === 'boolean' ? args.isPinnedAlwaysActive : false;

      ledger.addTag({
        name,
        emoji,
        description,
        budget,
        isPinnedAlwaysActive,
      });
      return {
        response: {
          success: true,
          action,
          name,
          emoji,
          description,
          budget,
          isPinnedAlwaysActive,
        },
      };
    }

    if (action === 'update') {
      const tag = findTag(ledger, args.tagId);
      if (!tag) {
        return { response: { success: false, error: 'Tag not found.' } };
      }
      const partial: Partial<TagItem> = {};
      if (typeof args.name === 'string' && args.name.trim()) {
        partial.name = args.name.trim().slice(0, 100);
      }
      if (typeof args.emoji === 'string' && args.emoji.trim()) {
        partial.emoji = sanitizeEmoji(args.emoji, tag.emoji || '🏷️');
      }
      if (typeof args.description === 'string') {
        partial.description = args.description.trim().slice(0, 255) || undefined;
      }
      if (args.clearBudget === true) {
        partial.budget = undefined;
      } else if (typeof args.budget === 'number' && isFinite(args.budget) && args.budget > 0) {
        partial.budget = Number(args.budget.toFixed(2));
      }
      if (typeof args.isArchived === 'boolean') {
        partial.isArchived = args.isArchived;
      }
      if (typeof args.isPinnedAlwaysActive === 'boolean') {
        partial.isPinnedAlwaysActive = args.isPinnedAlwaysActive;
      }
      if (typeof args.isHiddenInQuickLog === 'boolean') {
        partial.isHiddenInQuickLog = args.isHiddenInQuickLog;
      }

      if (Object.keys(partial).length === 0) {
        return { response: { success: false, error: 'Provide at least one tag property to update.' } };
      }

      ledger.updateTag(tag.id, partial);
      return { response: { success: true, action, tagId: tag.id, updated: partial } };
    }

    if (action === 'delete') {
      const tag = findTag(ledger, args.tagId);
      if (!tag) {
        return { response: { success: false, error: 'Tag not found.' } };
      }
      ledger.deleteTag(tag.id);
      return { response: { success: true, action, deletedTagId: tag.id, deletedTagName: tag.name } };
    }

    if (action === 'toggle_pin') {
      const tag = findTag(ledger, args.tagId);
      if (!tag) {
        return { response: { success: false, error: 'Tag not found.' } };
      }
      ledger.togglePinTag(tag.id);
      return {
        response: {
          success: true,
          action,
          tagId: tag.id,
          tagName: tag.name,
          isPinnedAlwaysActive: !tag.isPinnedAlwaysActive,
        },
      };
    }

    if (action === 'reorder') {
      if (!Array.isArray(args.orderedIds) || args.orderedIds.length === 0) {
        return { response: { success: false, error: 'orderedIds array is required.' } };
      }
      const resolvedIds = args.orderedIds
        .map((val) => findTag(ledger, val)?.id)
        .filter((id): id is string => Boolean(id));
      ledger.reorderTags(resolvedIds);
      return { response: { success: true, action, orderedIds: resolvedIds } };
    }

    if (action === 'toggle_session_tag') {
      const tag = findTag(ledger, args.tagId);
      if (!tag || tag.isArchived) {
        return { response: { success: false, error: 'Active (non-archived) tag not found.' } };
      }
      ledger.toggleSessionTag(tag.id);
      return {
        response: {
          success: true,
          action,
          tagId: tag.id,
          tagName: tag.name,
          wasActive: ledger.activeTagIds.includes(tag.id),
        },
      };
    }

    if (action === 'set_session_tags') {
      const rawList = Array.isArray(args.tagIds) ? args.tagIds : [];
      const resolvedIds = rawList
        .map((val) => findTag(ledger, val))
        .filter((t): t is TagItem => Boolean(t && !t.isArchived))
        .map((t) => t.id);
      ledger.setSessionTagIds(resolvedIds);
      return { response: { success: true, action, activeTagIds: resolvedIds } };
    }

    if (action === 'clear_session_tags') {
      ledger.clearSessionTags();
      return { response: { success: true, action, activeTagIds: [] } };
    }

    return { response: { success: false, error: `Unsupported manage_tag action: ${action}` } };
  }

  if (call.name === 'manage_account') {
    const action = typeof args.action === 'string' ? args.action.trim() : '';

    if (action === 'add') {
      const name = typeof args.name === 'string' ? args.name.trim().slice(0, 100) : '';
      if (!name) {
        return { response: { success: false, error: 'Account name is required.' } };
      }
      const rawType = typeof args.type === 'string' ? args.type.trim().toLowerCase() : 'checking';
      const type: AccountType = VALID_ACCOUNT_TYPES.includes(rawType as AccountType)
        ? (rawType as AccountType)
        : 'checking';
      const initialBalance =
        typeof args.initialBalance === 'number' && isFinite(args.initialBalance)
          ? Number(args.initialBalance.toFixed(2))
          : 0;
      const currency =
        typeof args.currency === 'string' && args.currency.trim().length > 0
          ? args.currency.trim().toUpperCase().slice(0, 10)
          : ledger.mainCurrency;
      const institution =
        typeof args.institution === 'string' && args.institution.trim()
          ? args.institution.trim().slice(0, 100)
          : undefined;
      const icon =
        typeof args.icon === 'string' && args.icon.trim()
          ? args.icon.trim().slice(0, 50)
          : ACCOUNT_DEFAULT_ICONS[type] || 'Landmark';
      const color =
        typeof args.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(args.color.trim())
          ? args.color.trim().slice(0, 50)
          : resolveAccountColor({
              name,
              type,
              icon,
              color: ACCOUNT_TYPE_COLORS[type],
            });

      ledger.addAccount({
        name,
        type,
        initialBalance,
        currency,
        color,
        icon,
        institution,
        order: ledger.accounts.length,
      });

      return {
        response: {
          success: true,
          action,
          name,
          type,
          initialBalance,
          currency,
          institution,
          icon,
          color,
        },
      };
    }

    if (action === 'update') {
      const acc = findExactAccount(ledger, args.accountId, true);
      if (!acc) {
        return { response: { success: false, error: 'Account not found.' } };
      }
      const partial: Partial<Account> = {};
      if (typeof args.name === 'string' && args.name.trim()) {
        partial.name = args.name.trim().slice(0, 100);
      }
      if (typeof args.type === 'string') {
        const t = args.type.trim().toLowerCase();
        if (VALID_ACCOUNT_TYPES.includes(t as AccountType)) {
          partial.type = t as AccountType;
          if (!args.icon) partial.icon = ACCOUNT_DEFAULT_ICONS[t as AccountType];
          if (!args.color) {
            partial.color = resolveAccountColor({
              name: partial.name || acc.name,
              type: t,
              icon: partial.icon || acc.icon,
            });
          }
        }
      }
      if (typeof args.initialBalance === 'number' && isFinite(args.initialBalance)) {
        partial.initialBalance = Number(args.initialBalance.toFixed(2));
      }
      if (typeof args.currency === 'string' && args.currency.trim()) {
        partial.currency = args.currency.trim().toUpperCase().slice(0, 10);
      }
      if (typeof args.institution === 'string') {
        partial.institution = args.institution.trim().slice(0, 100) || undefined;
      }
      if (typeof args.icon === 'string' && args.icon.trim()) {
        partial.icon = args.icon.trim().slice(0, 50);
      }
      if (typeof args.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(args.color.trim())) {
        partial.color = args.color.trim().slice(0, 50);
      }
      if (typeof args.isArchived === 'boolean') {
        if (args.isArchived && ledger.accounts.filter((a) => !a.isArchived).length <= 1 && !acc.isArchived) {
          return { response: { success: false, error: 'Cannot archive your only active account.' } };
        }
        partial.isArchived = args.isArchived;
      }
      if (typeof args.isHiddenInQuickLog === 'boolean') {
        partial.isHiddenInQuickLog = args.isHiddenInQuickLog;
      }

      if (Object.keys(partial).length === 0) {
        return { response: { success: false, error: 'Provide at least one account field to update.' } };
      }

      ledger.updateAccount(acc.id, partial);
      return { response: { success: true, action, accountId: acc.id, updated: partial } };
    }

    if (action === 'delete') {
      const acc = findExactAccount(ledger, args.accountId, true);
      if (!acc) {
        return { response: { success: false, error: 'Account not found.' } };
      }
      if (ledger.accounts.length <= 1) {
        return {
          response: {
            success: false,
            error: 'Cannot delete your only account. Add another account first or rename this one.',
          },
        };
      }
      const res = ledger.deleteAccount(acc.id, {
        deleteTransactions: args.deleteTransactions === true,
      });
      if (!res.success) {
        return {
          response: {
            success: false,
            error: res.error || 'Cannot delete account with existing movements. Archive it instead or confirm deleteTransactions=true.',
          },
        };
      }
      return {
        response: {
          success: true,
          action,
          deletedAccountId: acc.id,
          deletedAccountName: acc.name,
        },
      };
    }

    if (action === 'set_default') {
      const acc = findExactAccount(ledger, args.accountId, false);
      if (!acc) {
        return { response: { success: false, error: 'Active account not found.' } };
      }
      ledger.setDefaultAccount(acc.id);
      return { response: { success: true, action, defaultAccountId: acc.id, name: acc.name } };
    }

    if (action === 'clear_default') {
      ledger.setDefaultAccount(null);
      return { response: { success: true, action, defaultAccountId: null } };
    }

    if (action === 'reorder') {
      if (!Array.isArray(args.orderedIds) || args.orderedIds.length === 0) {
        return { response: { success: false, error: 'orderedIds array is required.' } };
      }
      const resolvedIds = args.orderedIds
        .map((val) => findExactAccount(ledger, val, true)?.id)
        .filter((id): id is string => Boolean(id));
      ledger.reorderAccounts(resolvedIds);
      return { response: { success: true, action, orderedIds: resolvedIds } };
    }

    if (action === 'reconcile') {
      const acc = findExactAccount(ledger, args.accountId, false);
      if (!acc) {
        return { response: { success: false, error: 'Active account not found.' } };
      }
      const currentBal = ledger.calculatedBalances[acc.id] ?? acc.initialBalance;
      const verifiedBal =
        typeof args.verifiedBalance === 'number' && isFinite(args.verifiedBalance)
          ? Number(args.verifiedBalance.toFixed(2))
          : Number(currentBal.toFixed(2));
      const discrepancy = Number((verifiedBal - currentBal).toFixed(2));
      const shouldAdjust = args.adjustBalance !== false;
      const nowIso = new Date().toISOString();

      let adjustmentLogged = false;
      if (shouldAdjust && Math.abs(discrepancy) >= 0.01) {
        const isSurplus = discrepancy > 0;
        const absDelta = Number(Math.abs(discrepancy).toFixed(2));
        const adjNote =
          typeof args.note === 'string' && args.note.trim()
            ? args.note.trim().slice(0, 255)
            : `Balance adjustment (${acc.name})`;

        const adjGroupId =
          ledger.categoryGroups.find((g) =>
            g.categories.some((c) => c.id === 'cat-balance-adjustment')
          )?.id ||
          ledger.categoryGroups.find((g) => g.kind !== 'income')?.id ||
          'grp-essentials';

        ledger.addTransaction({
          type: isSurplus ? 'income' : 'expense',
          amount: absDelta,
          accountId: acc.id,
          categoryId: 'cat-balance-adjustment',
          subcategoryId: 'sub-balance-check',
          groupId: adjGroupId,
          date: getLocalTodayDateString(),
          note: adjNote,
          isNoteCustom: true,
          notes: `Reconciled ${acc.name} from ${ledger.formatCurrency(currentBal)} to ${ledger.formatCurrency(verifiedBal)}. Excluded from spending & income stats.`,
          tags: ['balance_adjustment'],
          varianceTag: 'balance_adjustment',
          mainCurrency: ledger.mainCurrency,
        });
        adjustmentLogged = true;
      }

      ledger.updateAccount(acc.id, {
        lastReconciledAt: nowIso,
        lastReconciledBalance: verifiedBal,
      });

      return {
        response: {
          success: true,
          action,
          accountId: acc.id,
          accountName: acc.name,
          previousTrackedBalance: Number(currentBal.toFixed(2)),
          verifiedBalance: verifiedBal,
          discrepancy,
          adjustmentLogged,
          lastReconciledAt: nowIso,
        },
      };
    }

    return { response: { success: false, error: `Unsupported manage_account action: ${action}` } };
  }

  if (call.name === 'manage_recurring') {
    const action = typeof args.action === 'string' ? args.action.trim() : '';

    if (action === 'list') {
      const items = ledger.recurringMovements.map((r) => ({
        id: r.id,
        type: r.type,
        amount: r.amount,
        note: r.note,
        accountName: ledger.accounts.find((a) => a.id === r.accountId)?.name || r.accountId,
        toAccountName: r.toAccountId
          ? ledger.accounts.find((a) => a.id === r.toAccountId)?.name || r.toAccountId
          : undefined,
        categoryName: r.categoryId ? allCats.find((c) => c.id === r.categoryId)?.name : undefined,
        frequency: r.frequency,
        interval: r.interval || 1,
        startDate: r.startDate,
        nextDueDate: r.nextDueDate,
        endDate: r.endDate,
        isActive: r.isActive,
      }));
      return { response: { success: true, count: items.length, recurringMovements: items } };
    }

    if (action === 'add') {
      const rawType = typeof args.type === 'string' ? args.type.trim().toLowerCase() : 'expense';
      const type: TransactionType =
        rawType === 'income' || rawType === 'transfer' ? rawType : 'expense';
      const amount = typeof args.amount === 'number' ? args.amount : Number(args.amount);
      if (!isFinite(amount) || amount <= 0) {
        return { response: { success: false, error: 'Recurring amount must be positive.' } };
      }

      const account = findAccount(ledger, args.accountId);
      if (!account) {
        return { response: { success: false, error: 'Source account not found.' } };
      }

      let toAccount: Account | undefined;
      if (type === 'transfer') {
        toAccount = findAccount(ledger, args.toAccountId);
        if (!toAccount || toAccount.id === account.id) {
          return {
            response: {
              success: false,
              error: 'Transfer recurring rule requires a distinct destination account.',
            },
          };
        }
      }

      const category = type !== 'transfer' ? findCategory(ledger, args.categoryId, type) : undefined;
      const subcategory =
        category && typeof args.subcategoryId === 'string' && args.subcategoryId.trim()
          ? category.subcategories?.find(
              (s) =>
                s.id.toLowerCase() === String(args.subcategoryId).trim().toLowerCase() ||
                s.name.toLowerCase() === String(args.subcategoryId).trim().toLowerCase()
            )
          : undefined;

      const rawFreq = typeof args.frequency === 'string' ? args.frequency.trim().toLowerCase() : 'monthly';
      const frequency: RecurrenceFrequency = VALID_FREQUENCIES.includes(rawFreq as RecurrenceFrequency)
        ? (rawFreq as RecurrenceFrequency)
        : 'monthly';

      const today = getLocalTodayDateString();
      const startDate =
        typeof args.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.startDate.trim())
          ? args.startDate.trim()
          : today;
      const endDate =
        typeof args.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.endDate.trim())
          ? args.endDate.trim()
          : undefined;
      const interval =
        typeof args.interval === 'number' && isFinite(args.interval) && args.interval >= 1
          ? Math.trunc(args.interval)
          : 1;
      const [startYear, startMonth, startDay] = startDate.split('-').map(Number);
      const localStartDate = new Date(startYear, startMonth - 1, startDay);
      const dayOfMonth =
        frequency === 'monthly' || frequency === 'yearly'
          ? typeof args.dayOfMonth === 'number' && isFinite(args.dayOfMonth)
            ? Math.min(31, Math.max(1, Math.trunc(args.dayOfMonth)))
            : localStartDate.getDate()
          : undefined;
      const dayOfWeek =
        frequency === 'weekly'
          ? typeof args.dayOfWeek === 'number' && isFinite(args.dayOfWeek)
            ? Math.min(6, Math.max(0, Math.trunc(args.dayOfWeek)))
            : localStartDate.getDay()
          : undefined;

      const note =
        typeof args.note === 'string' && args.note.trim()
          ? args.note.trim().slice(0, 255)
          : type === 'transfer'
          ? 'Scheduled Transfer'
          : category?.name || 'Recurring Movement';
      const notes =
        typeof args.notes === 'string' && args.notes.trim()
          ? args.notes.trim().slice(0, 2000)
          : undefined;
      const { tags: resolvedTags, occasionGroupId } = resolveTagInputs(
        ledger,
        args.tags,
        args.occasionGroupId
      );
      const tags = resolvedTags ? [...new Set(['recurring', ...resolvedTags])] : ['recurring'];
      const isActive = typeof args.isActive === 'boolean' ? args.isActive : true;

      const recId = `rec-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      ledger.addRecurringMovement({
        id: recId,
        type,
        amount: Number(amount.toFixed(2)),
        accountId: account.id,
        toAccountId: toAccount?.id,
        categoryId: category?.id,
        subcategoryId: subcategory?.id,
        groupId: category?.groupId,
        occasionGroupId,
        note,
        notes,
        tags,
        frequency,
        interval,
        dayOfMonth,
        dayOfWeek,
        startDate,
        endDate,
        nextDueDate: startDate,
        isActive,
      });

      return {
        response: {
          success: true,
          action,
          recurringId: recId,
          type,
          amount: Number(amount.toFixed(2)),
          note,
          accountName: account.name,
          toAccountName: toAccount?.name,
          categoryName: category?.name,
          frequency,
          interval,
          startDate,
          isActive,
        },
      };
    }

    const recQuery = typeof args.recurringId === 'string' ? args.recurringId.trim() : '';
    const existingRule =
      ledger.recurringMovements.find((r) => r.id === recQuery) ||
      ledger.recurringMovements.find(
        (r) => recQuery && r.note.toLowerCase() === recQuery.toLowerCase()
      );
    if (!existingRule) {
      return {
        response: {
          success: false,
          error: `Recurring rule "${recQuery}" not found. Call manage_recurring(action='list') first.`,
        },
      };
    }

    if (action === 'toggle_active') {
      ledger.toggleRecurringMovementActive(existingRule.id);
      return {
        response: {
          success: true,
          action,
          recurringId: existingRule.id,
          note: existingRule.note,
          isActive: !existingRule.isActive,
        },
      };
    }

    if (action === 'delete') {
      ledger.deleteRecurringMovement(existingRule.id);
      return {
        response: {
          success: true,
          action,
          deletedRecurringId: existingRule.id,
          note: existingRule.note,
        },
      };
    }

    if (action === 'update') {
      const partial: Partial<RecurringMovement> = {};
      if (typeof args.amount === 'number' && isFinite(args.amount) && args.amount > 0) {
        partial.amount = Number(args.amount.toFixed(2));
      }
      if (typeof args.note === 'string' && args.note.trim()) {
        partial.note = args.note.trim().slice(0, 255);
      }
      if (typeof args.notes === 'string') {
        partial.notes = args.notes.trim().slice(0, 2000) || undefined;
      }
      if (typeof args.accountId === 'string' && args.accountId.trim()) {
        const acc = findAccount(ledger, args.accountId);
        if (acc) partial.accountId = acc.id;
      }
      if (typeof args.toAccountId === 'string' && args.toAccountId.trim()) {
        const toAcc = findAccount(ledger, args.toAccountId);
        if (toAcc) partial.toAccountId = toAcc.id;
      }
      if (typeof args.categoryId === 'string' && args.categoryId.trim()) {
        const cat = findCategory(
          ledger,
          args.categoryId,
          existingRule.type === 'income' ? 'income' : 'expense'
        );
        if (cat) {
          partial.categoryId = cat.id;
          partial.groupId = cat.groupId;
        }
      }
      if (typeof args.frequency === 'string') {
        const f = args.frequency.trim().toLowerCase();
        if (VALID_FREQUENCIES.includes(f as RecurrenceFrequency)) {
          partial.frequency = f as RecurrenceFrequency;
        }
      }
      if (typeof args.interval === 'number' && isFinite(args.interval) && args.interval >= 1) {
        partial.interval = Math.trunc(args.interval);
      }
      if (typeof args.dayOfMonth === 'number' && isFinite(args.dayOfMonth)) {
        partial.dayOfMonth = Math.min(31, Math.max(1, Math.trunc(args.dayOfMonth)));
      }
      if (typeof args.dayOfWeek === 'number' && isFinite(args.dayOfWeek)) {
        partial.dayOfWeek = Math.min(6, Math.max(0, Math.trunc(args.dayOfWeek)));
      }
      if (typeof args.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.startDate.trim())) {
        partial.startDate = args.startDate.trim();
        partial.nextDueDate = args.startDate.trim();
      }
      if (args.clearEndDate === true) {
        partial.endDate = undefined;
      } else if (typeof args.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.endDate.trim())) {
        partial.endDate = args.endDate.trim();
      }
      if (typeof args.isActive === 'boolean') {
        partial.isActive = args.isActive;
      }
      if (Array.isArray(args.tags)) {
        const resolved = resolveTagInputs(ledger, args.tags, args.occasionGroupId);
        if (resolved.tags) partial.tags = resolved.tags;
        if (resolved.occasionGroupId) partial.occasionGroupId = resolved.occasionGroupId;
      }

      ledger.updateRecurringMovement(existingRule.id, partial);
      return {
        response: {
          success: true,
          action,
          recurringId: existingRule.id,
          updatedFields: Object.keys(partial),
        },
      };
    }

    return { response: { success: false, error: `Unsupported manage_recurring action: ${action}` } };
  }

  if (call.name === 'update_app_settings') {
    const updated: Record<string, unknown> = {};
    const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';

    if (typeof args.language === 'string' && args.language.trim()) {
      const rawLang = args.language.trim().toLowerCase();
      let nextLang: AppLanguage | null = null;
      if (rawLang === 'it' || rawLang === 'italian' || rawLang === 'italiano' || rawLang === 'it-it') {
        nextLang = 'it';
      } else if (rawLang === 'en' || rawLang === 'english' || rawLang === 'inglese' || rawLang.startsWith('en-')) {
        nextLang = 'en';
      }
      if (!nextLang) {
        return {
          response: {
            success: false,
            error: "language must be 'en' (English) or 'it' (Italian).",
          },
        };
      }
      ledger.setLanguage(nextLang);
      updated.language = nextLang;
    }

    if (typeof args.mainCurrency === 'string' && args.mainCurrency.trim()) {
      const code = args.mainCurrency.trim().toUpperCase().slice(0, 10);
      if (!/^[A-Z]{3}$/.test(code)) {
        return {
          response: {
            success: false,
            error: 'mainCurrency must be a valid 3-letter ISO currency code (e.g., EUR, USD, GBP).',
          },
        };
      }
      ledger.setMainCurrency(code);
      updated.mainCurrency = code;
    }

    if (typeof args.theme === 'string' && args.theme.trim()) {
      const t = args.theme.trim().toLowerCase();
      if (t !== 'light' && t !== 'dark' && t !== 'system') {
        return {
          response: {
            success: false,
            error: "theme must be 'light', 'dark', or 'system'.",
          },
        };
      }
      ledger.setTheme(t);
      updated.theme = t;
    }

    if (typeof args.includeSharedInTotals === 'boolean') {
      ledger.setIncludeSharedInTotals(args.includeSharedInTotals);
      updated.includeSharedInTotals = args.includeSharedInTotals;
    }

    if (typeof args.showAdvancedSelector === 'boolean') {
      ledger.setShowAdvancedSelector(args.showAdvancedSelector);
      updated.showAdvancedSelector = args.showAdvancedSelector;
    }

    if (typeof args.assistantEnabled === 'boolean') {
      ledger.setAssistantEnabled(args.assistantEnabled);
      updated.assistantEnabled = args.assistantEnabled;
    }

    let actionResult: Record<string, unknown> | undefined;
    if (action === 'sync_now') {
      await ledger.syncNow();
      actionResult = { action: 'sync_now', triggered: true, cloudSyncStatus: ledger.cloudSyncStatus };
    } else if (action === 'export_json') {
      ledger.exportJSON();
      actionResult = { action: 'export_json', triggered: true };
    } else if (action === 'export_csv') {
      ledger.exportCSV();
      actionResult = { action: 'export_csv', triggered: true };
    } else if (action === 'get_all') {
      actionResult = {
        action: 'get_all',
        settings: {
          language: updated.language ?? ledger.language,
          mainCurrency: updated.mainCurrency ?? ledger.mainCurrency,
          theme: updated.theme ?? ledger.theme,
          includeSharedInTotals: updated.includeSharedInTotals ?? ledger.includeSharedInTotals,
          assistantEnabled: updated.assistantEnabled ?? ledger.assistantEnabled,
          showAdvancedSelector: updated.showAdvancedSelector ?? ledger.showAdvancedSelector,
          cloudSyncStatus: ledger.cloudSyncStatus,
          defaultAccountName:
            ledger.accounts.find((a) => a.isDefault && !a.isArchived)?.name || null,
          hiddenInQuickLog: {
            accounts: ledger.accounts.filter((a) => a.isHiddenInQuickLog).map((a) => a.name),
            categories: ledger.categoryGroups
              .flatMap((g) => g.categories)
              .filter((c) => c.isHiddenInQuickLog)
              .map((c) => c.name),
            tags: ledger.tags.filter((t) => t.isHiddenInQuickLog).map((t) => t.name),
            people: ledger.people.filter((p) => p.isHiddenInQuickLog).map((p) => p.name),
          },
          dataHealth: {
            unbackedSettledDebts: ledger.dataCheckReport.unbackedSettledDebts.length,
            missingOwedPersonTransactions: ledger.dataCheckReport.missingOwedPersonTransactions.length,
          },
        },
      };
    }

    if (Object.keys(updated).length === 0 && !actionResult) {
      return {
        response: {
          success: false,
          error: 'No settings or action specified.',
        },
      };
    }

    return {
      response: {
        success: true,
        ...(Object.keys(updated).length > 0 ? { updated } : {}),
        ...(actionResult || {}),
        ...(updated.language
          ? { replyHint: `Language switched to ${updated.language}. Respond to the user in ${updated.language === 'it' ? 'Italian' : 'English'}.` }
          : {}),
      },
    };
  }

  if (call.name === 'query_item_spending') {
    const today = getLocalTodayDateString();
    const now = new Date();
    const curStartDefault = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const hasCustomStart =
      typeof args.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.startDate.trim());
    const hasCustomEnd =
      typeof args.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.endDate.trim());

    const startDate = hasCustomStart ? String(args.startDate).trim() : curStartDefault;
    const endDate = hasCustomEnd ? String(args.endDate).trim() : today;

    const rawItemType = typeof args.itemType === 'string' ? args.itemType.trim() : '';
    const itemTypeFilter = rawItemType
      ? normalizeItemType(rawItemType) || rawItemType.toLowerCase()
      : '';
    const queryFilter = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';

    const runWindow = (wStart: string, wEnd: string) => {
      const windowTxs = ledger.transactions.filter(
        (tx) => tx.date >= wStart && tx.date <= wEnd
      );
      const stats = computeSubItemTypeBreakdown(windowTxs, 'en');
      let list = stats.breakdown;
      if (itemTypeFilter) {
        list = list.filter(
          (b) =>
            b.itemType === itemTypeFilter ||
            b.label.toLowerCase().includes(itemTypeFilter)
        );
      }
      if (queryFilter) {
        list = list
          .map((b) => {
            const matchedEntries = b.entries.filter(
              (e) =>
                e.subItem.name.toLowerCase().includes(queryFilter) ||
                e.transaction.note.toLowerCase().includes(queryFilter)
            );
            const personalAmount = round2(
              matchedEntries.reduce((s, e) => s + e.personalAmount, 0)
            );
            const grossAmount = round2(
              matchedEntries.reduce((s, e) => s + e.grossAmount, 0)
            );
            const txIds = new Set(matchedEntries.map((e) => e.transaction.id));
            return {
              ...b,
              personalAmount,
              grossAmount,
              itemCount: matchedEntries.length,
              txCount: txIds.size,
              entries: matchedEntries,
            };
          })
          .filter((b) => b.itemCount > 0);
      }
      const totalMatchedPersonal = round2(
        list.reduce((s, b) => s + b.personalAmount, 0)
      );
      return {
        startDate: wStart,
        endDate: wEnd,
        totalItemizedPersonal: stats.totalItemizedPersonal,
        matchedPersonalTotal: totalMatchedPersonal,
        groupedExpenseCount: stats.groupedTxCount,
        breakdown: list.map((b) => ({
          itemType: b.itemType,
          label: b.label,
          personalAmount: b.personalAmount,
          grossAmount: b.grossAmount,
          shareOfItemizedPercent:
            stats.totalItemizedPersonal > 0
              ? Number(((b.personalAmount / stats.totalItemizedPersonal) * 100).toFixed(1))
              : 0,
          itemCount: b.itemCount,
          groupedExpenseCount: b.txCount,
          items: b.entries
            .slice()
            .sort((a, b2) => b2.transaction.date.localeCompare(a.transaction.date))
            .slice(0, 15)
            .map((e) => ({
              name: e.subItem.name,
              quantity: e.subItem.quantity,
              personalAmount: e.personalAmount,
              grossAmount: e.grossAmount,
              date: e.transaction.date,
              merchant: e.transaction.note,
            })),
        })),
      };
    };

    const currentResult = runWindow(startDate, endDate);
    let previousMonthComparison: ReturnType<typeof runWindow> | undefined;
    if (!hasCustomStart && !hasCustomEnd) {
      const prevMonthStartObj = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const prevMonthEndObj = new Date(now.getFullYear(), now.getMonth(), 0);
      const prevStart = `${prevMonthStartObj.getFullYear()}-${String(
        prevMonthStartObj.getMonth() + 1
      ).padStart(2, '0')}-01`;
      const prevEnd = `${prevMonthEndObj.getFullYear()}-${String(
        prevMonthEndObj.getMonth() + 1
      ).padStart(2, '0')}-${String(prevMonthEndObj.getDate()).padStart(2, '0')}`;
      previousMonthComparison = runWindow(prevStart, prevEnd);
    }

    return {
      response: {
        success: true,
        mainCurrency: ledger.mainCurrency,
        filters: {
          itemType: itemTypeFilter || undefined,
          query: queryFilter || undefined,
        },
        currentPeriod: currentResult,
        ...(previousMonthComparison ? { previousMonthComparison } : {}),
      },
    };
  }

  return {
    response: {
      success: false,
      error: `Unknown tool: ${call.name}`,
    },
  };
}
