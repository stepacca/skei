export type TransactionType = 'expense' | 'income' | 'transfer';

export type AccountType = 'checking' | 'savings' | 'credit' | 'cash' | 'investment';

export type CategoryKind = 'expense' | 'income';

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
  order?: number;
  lastReconciledAt?: string;
  lastReconciledBalance?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Person {
  id: string;
  name: string;
  emoji: string;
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
  order: number;
  createdAt: string;
  updatedAt?: string;
}

// Backward-compatibility alias for legacy code
export type GroupOccasion = TagItem;

export interface TagSummary {
  tag: TagItem;
  totalSpent: number;
  transactionCount: number;
  budgetUtilizationPercent?: number;
}

export interface GroupOccasionSummary {
  group: TagItem;
  totalSpent: number;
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

export interface RepaymentPayload {
  personId: string;
  selectedTransactionIds: string[];
  expectedTotal: number;
  actualAmountReceived: number;
  toAccountId: string;
  date: string;
  note?: string;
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


