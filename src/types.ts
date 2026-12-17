export type TransactionType = 'expense' | 'income' | 'transfer';

export type AccountType = 'checking' | 'savings' | 'credit' | 'cash' | 'investment';

export type CategoryKind = 'expense' | 'income';

export type SharedAccountRole = 'owner' | 'manager' | 'editor';

export interface SharedMemberProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: SharedAccountRole;
  joinedAt: string;
}

export interface AccountInvite {
  code: string;
  accountId: string;
  ownerUid: string;
  ownerName: string;
  accountName: string;
  accountType: AccountType;
  accountColor: string;
  accountIcon: string;
  currency: string;
  defaultRole: 'editor' | 'manager';
  isActive: boolean;
  useCount: number;
  createdAt: string;
  updatedAt?: string;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  initialBalance: number;
  currency: string; // 'EUR'
  color: string;
  icon: string;
  institution?: string;
  isArchived?: boolean;
  isDefault?: boolean;
  isHiddenInQuickLog?: boolean;
  order?: number;
  lastReconciledAt?: string;
  lastReconciledBalance?: number;
  createdAt?: string;
  updatedAt?: string;
  // Shared Account fields
  isShared?: boolean;
  ownerUid?: string;
  ownerName?: string;
  memberUids?: string[];
  memberProfiles?: Record<string, SharedMemberProfile>;
  activeInviteCode?: string;
}

export interface Person {
  id: string;
  name: string;
  emoji: string;
  isArchived?: boolean;
  isHiddenInQuickLog?: boolean;
  order?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface Subcategory {
  id: string;
  name: string;
  icon?: string;
}

export interface CategoryItem {
  id: string;
  groupId: string;
  name: string;
  icon: string;
  color: string;
  kind: CategoryKind; // 'expense' or 'income'
  isDefaultSortLater?: boolean;
  isHiddenInQuickLog?: boolean;
  subcategories?: Subcategory[];
  order?: number;
  updatedAt?: string;
}

export interface CategoryGroup {
  id: string;
  name: string;
  targetAllocationPercent: number; // e.g. 45 for 45%
  kind?: CategoryKind;
  description?: string;
  categories: CategoryItem[];
  order?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface TagItem {
  id: string;
  name: string;
  emoji: string;
  description?: string;
  budget?: number;
  isPinnedAlwaysActive?: boolean; // Pinned as always active across sessions (e.g. 6 months abroad)
  isArchived?: boolean;
  isHiddenInQuickLog?: boolean;
  order: number;
  createdAt: string;
  updatedAt?: string;
}

// Backward-compatibility alias for legacy code
export type GroupOccasion = TagItem;

export interface TagSummary {
  tag: TagItem;
  group?: TagItem;
  totalSpent: number;
  totalIncome: number;
  totalTransferred: number;
  expenseCount: number;
  incomeCount: number;
  transferCount: number;
  transactionCount: number;
  budgetPercent?: number;
  remainingBudget?: number;
  budgetUtilizationPercent?: number;
}

export interface GroupOccasionSummary {
  group: TagItem;
  totalSpent: number;
  totalIncome: number;
  totalTransferred: number;
  expenseCount: number;
  incomeCount: number;
  transferCount: number;
  transactionCount: number;
  budgetUtilizationPercent?: number;
}

export interface TransactionLocation {
  name: string; // e.g. "Caffè Vergnano 1882", "Carrefour Express"
  address?: string; // e.g. "Via Dante 14, 20121 Milano"
  lat: number;
  lng: number;
  placeId?: string;
  types?: string[];
}

export type RateSource = 'auto' | 'manual' | 'fallback' | 'pending';

export interface TransactionSubItem {
  id: string;
  name: string;
  amount: number; // Converted amount in parent mainCurrency
  originalAmount?: number; // Amount in parent originalCurrency when foreign
  quantity?: number;
  itemType?: string; // Optional item classification tag (e.g. 'meat', 'snacks', 'produce', or custom)
  categoryId?: string;
  subcategoryId?: string;
  categorySnapshot?: {
    id?: string;
    groupId?: string;
    kind?: CategoryKind;
    name: string;
    icon: string;
    color: string;
  };
  subcategorySnapshot?: {
    id?: string;
    name: string;
    icon?: string;
  };
  owedByPersonId?: string;
  owedAmount?: number;
  originalOwedAmount?: number;
  isSettled?: boolean;
  settledAt?: string;
  settledRepaymentId?: string;
  owedByPersonSnapshot?: {
    id?: string;
    name: string;
    emoji: string;
  };
  originalDate?: string;
  notes?: string;
  tags?: string[];
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number; // Locked converted amount in mainCurrency (or sent amount for transfers)
  date: string; // YYYY-MM-DD
  accountId: string;
  toAccountId?: string; // used when type === 'transfer'
  categoryId?: string;
  subcategoryId?: string; // Optional sub-category ID
  groupId?: string;
  occasionGroupId?: string; // ID of the Group / Occasion (e.g. Semester abroad, Rome trip, Party)
  note: string;
  isNoteCustom?: boolean; // True when user manually edited the transaction title
  notes?: string; // Dedicated multiline memo notes
  tags?: string[];
  location?: TransactionLocation;
  createdAt: string; // ISO
  updatedAt?: string; // ISO for conflict resolution
  // Grouped Expense sub-items ("Spesa multipla / Sotto-voci")
  subItems?: TransactionSubItem[];
  // Multi-currency fields
  originalAmount?: number;
  originalCurrency?: string;
  mainCurrency?: string;
  exchangeRate?: number; // 1 originalCurrency = exchangeRate * mainCurrency
  rateSource?: RateSource;
  isRateUnconfirmed?: boolean;
  // Transfer conversion difference / FX fee fields
  receivedAmount?: number;
  conversionDifference?: number;
  // People & Debt recovery ("Someone owes me")
  owedByPersonId?: string;
  owedAmount?: number;
  originalOwedAmount?: number;
  isSettled?: boolean;
  settledAt?: string;
  settledRepaymentId?: string;
  varianceTag?: 'unrecovered_discount' | 'repayment_extra' | 'balance_adjustment';
  recurringRuleId?: string; // ID of the parent RecurringMovement if auto-generated
  // Shared account metadata & snapshots
  sharedAccountId?: string;
  createdByUid?: string;
  createdByName?: string;
  updatedByUid?: string;
  updatedByName?: string;
  categorySnapshot?: {
    id?: string;
    groupId?: string;
    kind?: CategoryKind;
    name: string;
    icon: string;
    color: string;
  };
  subcategorySnapshot?: {
    id?: string;
    name: string;
    icon?: string;
  };
  tagSnapshots?: Record<string, {
    id?: string;
    name: string;
    emoji: string;
  }>;
  owedByPersonSnapshot?: {
    id?: string;
    name: string;
    emoji: string;
  };
  fromAccountNameSnapshot?: string;
  toAccountNameSnapshot?: string;
}

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

export interface RecurringMovement {
  id: string;
  type: TransactionType;
  amount: number;
  accountId: string;
  toAccountId?: string; // used when type === 'transfer'
  categoryId?: string;
  subcategoryId?: string;
  groupId?: string;
  occasionGroupId?: string;
  note: string;
  notes?: string;
  tags?: string[];
  frequency: RecurrenceFrequency;
  interval?: number; // e.g., every 2 weeks or 3 months
  dayOfMonth?: number; // 1-31 (for monthly or yearly)
  dayOfWeek?: number; // 0-6 (0 = Sunday, 1 = Monday, etc. for weekly)
  startDate: string; // YYYY-MM-DD
  endDate?: string; // Optional YYYY-MM-DD
  lastGeneratedDate?: string; // YYYY-MM-DD
  nextDueDate: string; // YYYY-MM-DD
  isActive: boolean;
  createdAt: string; // ISO
  updatedAt?: string; // ISO
}

export interface RepaymentSubItemRef {
  transactionId: string;
  subItemId: string;
}

export interface RepaymentPayload {
  personId: string;
  selectedTransactionIds: string[];
  selectedSubItemRefs?: RepaymentSubItemRef[];
  expectedTotal: number;
  actualAmountReceived: number;
  toAccountId: string;
  date: string;
  note?: string;
  writeOff?: boolean;
}

export interface DataCheckReport {
  unbackedSettledDebts: Transaction[];
  missingOwedPersonTransactions: Transaction[];
}

export interface DebtReopenedNotice {
  id: string;
  reopenedCount: number;
  reason: 'repayment_deleted' | 'settled_movement_deleted';
  createdAt: number;
  personNames?: string[];
}

export type UndoActionKind =
  | 'edit'
  | 'batch_edit'
  | 'unite'
  | 'delete'
  | 'batch_delete'
  | 'split'
  | 'extract';

export interface UndoSnapshot {
  restoreTxs: Transaction[];
  removeIds?: string[];
  clearDebtReopenedNotice?: boolean;
}

export interface UndoNotice {
  id: string;
  kind: UndoActionKind;
  count: number;
  title?: string;
  snapshot: UndoSnapshot;
  createdAt: number;
}

export interface ParsedInput {
  amount?: number;
  currency?: string;
  type: TransactionType;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  groupId?: string;
  note?: string;
  confidence: number;
}

export type BudgetPeriodMode = 'monthly' | 'project';

export interface CategoryBudgetRule {
  limit: number;
  rolloverEnabled?: boolean;
  rolloverResetCycleStart?: string; // YYYY-MM-DD
}

export interface TagBudgetRule {
  mode: BudgetPeriodMode;
  limit: number;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  isolateFromCategories?: boolean;
  excludedCategoryIds?: string[];
  rolloverEnabled?: boolean;
  rolloverResetCycleStart?: string; // YYYY-MM-DD
}

export interface BudgetConfig {
  enabled: boolean;
  globalMonthlyLimit?: number | null;
  cycleStartDay: number; // 1-31
  includedAccountIds?: string[];
  preallocateRecurring?: boolean;
  categoryLimits: Record<string, CategoryBudgetRule>;
  tagBudgets: Record<string, TagBudgetRule>;
  updatedAt?: string;
}
