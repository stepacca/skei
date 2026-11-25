import { fetchHistoricalExchangeRate } from '../services/fxService';
import { getLocalTodayDateString } from './format';
import { resolveAutoTransactionNote } from './transactionNaming';
import type {
  Account,
  CategoryGroup,
  Person,
  TagItem,
  Transaction,
  TransactionType,
} from '../types';
import type { PersonDebtSummary } from '../context/LedgerContext';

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
  previousSnapshot?: Transaction;
  undone?: boolean;
}

export interface LedgerToolBridge {
  accounts: Account[];
  categoryGroups: CategoryGroup[];
  transactions: Transaction[];
  people: Person[];
  tags: TagItem[];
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
  addTransaction: (
    tx: Omit<Transaction, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ) => void;
  updateTransaction: (id: string, tx: Partial<Transaction>) => void;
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
}

export function buildLedgerContextSnapshot(ledger: LedgerToolBridge): string {
  const today = getLocalTodayDateString();
  const activeAccounts = ledger.accounts.filter((a) => !a.isArchived);
  const allCats = ledger.categoryGroups.flatMap((g) => g.categories);

  const accountLines = activeAccounts.map((a) => {
    const bal = ledger.calculatedBalances[a.id] ?? a.initialBalance;
    return `  - id="${a.id}" name="${a.name}" type=${a.type} default=${Boolean(a.isDefault)} balance=${bal.toFixed(2)} ${a.currency}`;
  });

  const groupLines = ledger.categoryGroups.map((g) => {
    const cats = g.categories
      .map((c) => {
        const subs =
          c.subcategories && c.subcategories.length > 0
            ? ` [subs: ${c.subcategories.map((s) => `${s.id}:${s.name}`).join(', ')}]`
            : '';
        return `${c.id}:${c.name}(${c.kind})${subs}`;
      })
      .join(' | ');
    return `  - group="${g.name}" target=${g.targetAllocationPercent}%: ${cats}`;
  });

  const peopleLines = ledger.people.map((p) => `  - id="${p.id}" name="${p.name}"`);
  const tagLines = ledger.tags
    .filter((t) => !t.isArchived)
    .map((t) => `  - id="${t.id}" name="${t.name}"${t.budget ? ` budget=${t.budget}` : ''}`);

  const recentTxs = ledger.transactions.slice(0, 12).map((tx) => {
    const acc = ledger.accounts.find((a) => a.id === tx.accountId)?.name || tx.accountId;
    const cat = allCats.find((c) => c.id === tx.categoryId)?.name || '';
    return `  - id="${tx.id}" ${tx.date} ${tx.type} ${tx.amount.toFixed(2)} ${tx.mainCurrency || ledger.mainCurrency} "${tx.note}" acc="${acc}"${cat ? ` cat="${cat}"` : ''}`;
  });

  return [
    `Today (local date): ${today}`,
    `Main Currency: ${ledger.mainCurrency}`,
    `Net Worth: ${ledger.totalNetWorth.toFixed(2)} ${ledger.mainCurrency}`,
    `Pending Owed To User: ${ledger.totalPendingOwed.toFixed(2)} ${ledger.mainCurrency}`,
    `Current Month Stats (day ${ledger.monthStats.currentDayOfMonth}/${ledger.monthStats.daysInMonth}): expenses=${ledger.monthStats.totalExpenses.toFixed(2)}, income=${ledger.monthStats.totalIncome.toFixed(2)}, netSavings=${ledger.monthStats.netSavings.toFixed(2)}, dailyVelocity=${ledger.monthStats.dailyVelocity.toFixed(2)}, projectedMonthEndExpense=${ledger.monthStats.projectedMonthEndExpense.toFixed(2)}`,
    `Accounts:\n${accountLines.join('\n') || '  (none)'}`,
    `Categories:\n${groupLines.join('\n') || '  (none)'}`,
    `People:\n${peopleLines.join('\n') || '  (none)'}`,
    `Tags:\n${tagLines.join('\n') || '  (none)'}`,
    `Recent 12 Movements:\n${recentTxs.join('\n') || '  (none)'}`,
  ].join('\n');
}

function findAccount(ledger: LedgerToolBridge, accountIdOrName?: unknown): Account | undefined {
  const active = ledger.accounts.filter((a) => !a.isArchived);
  if (typeof accountIdOrName === 'string' && accountIdOrName.trim()) {
    const q = accountIdOrName.trim().toLowerCase();
    return (
      active.find((a) => a.id.toLowerCase() === q) ||
      active.find((a) => a.name.toLowerCase() === q) ||
      active.find((a) => a.name.toLowerCase().includes(q))
    );
  }
  return active.find((a) => a.isDefault) || active[0];
}

function findCategory(
  ledger: LedgerToolBridge,
  categoryIdOrName: unknown,
  type: 'expense' | 'income'
) {
  const allCats = ledger.categoryGroups.flatMap((g) => g.categories);
  if (typeof categoryIdOrName === 'string' && categoryIdOrName.trim()) {
    const q = categoryIdOrName.trim().toLowerCase();
    const match =
      allCats.find((c) => c.id.toLowerCase() === q) ||
      allCats.find((c) => c.name.toLowerCase() === q && c.kind === type) ||
      allCats.find((c) => c.name.toLowerCase() === q) ||
      allCats.find((c) => c.name.toLowerCase().includes(q) && c.kind === type);
    if (match) return match;
  }
  return (
    allCats.find((c) => c.isDefaultSortLater && c.kind === type) ||
    allCats.find((c) => c.id === 'cat-sort-later') ||
    allCats.find((c) => c.kind === type) ||
    allCats[0]
  );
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
      .filter((t) => t.type === 'expense')
      .reduce((sum, t) => sum + t.amount, 0);
    const totalIncome = monthTxs
      .filter((t) => t.type === 'income')
      .reduce((sum, t) => sum + t.amount, 0);
    const totalTransfers = monthTxs
      .filter((t) => t.type === 'transfer')
      .reduce((sum, t) => sum + t.amount, 0);

    const byCategory = new Map<string, number>();
    for (const tx of monthTxs) {
      if (tx.type === 'expense') {
        const catName = allCats.find((c) => c.id === tx.categoryId)?.name || 'Sort Later';
        byCategory.set(catName, (byCategory.get(catName) || 0) + tx.amount);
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
      if (categoryId && tx.categoryId !== categoryId) return false;
      if (personId && tx.owedByPersonId !== personId) return false;
      if (startDate && tx.date < startDate) return false;
      if (endDate && tx.date > endDate) return false;
      if (tag) {
        const hasTag = (tx.tags || []).some((t) => t.toLowerCase().includes(tag));
        if (!hasTag) return false;
      }
      if (query) {
        const catName = allCats.find((c) => c.id === tx.categoryId)?.name.toLowerCase() || '';
        const accName = ledger.accounts.find((a) => a.id === tx.accountId)?.name.toLowerCase() || '';
        const haystack = `${tx.note} ${tx.notes || ''} ${tx.location?.name || ''} ${catName} ${accName}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    const totalAmount = filtered.reduce((sum, tx) => sum + tx.amount, 0);
    const items = filtered.slice(0, limit).map((tx) => ({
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
      category: allCats.find((c) => c.id === tx.categoryId)?.name,
      tags: tx.tags,
      owedBy: tx.owedByPersonId
        ? ledger.people.find((p) => p.id === tx.owedByPersonId)?.name
        : undefined,
      owedAmount: tx.owedAmount,
      isSettled: tx.isSettled,
    }));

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
      ? ledger.personDebtSummaries.filter((s) => s.person.id === personId)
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
          openTransactions: s.openTransactions.slice(0, 10).map((t) => ({
            id: t.id,
            date: t.date,
            note: t.note,
            owedAmount: Number((t.owedAmount ?? t.amount).toFixed(2)),
          })),
        })),
      },
    };
  }

  if (call.name === 'log_transaction') {
    const rawType = typeof args.type === 'string' ? args.type.trim().toLowerCase() : 'expense';
    const txType: 'expense' | 'income' = rawType === 'income' ? 'income' : 'expense';
    const rawAmount = typeof args.amount === 'number' ? args.amount : Number(args.amount);
    if (!isFinite(rawAmount) || rawAmount <= 0) {
      return {
        response: {
          success: false,
          error: 'Amount must be a positive number.',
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

    const category = findCategory(ledger, args.categoryId, txType);
    const subcategory =
      typeof args.subcategoryId === 'string' && args.subcategoryId.trim()
        ? category?.subcategories?.find(
            (s) =>
              s.id.toLowerCase() === String(args.subcategoryId).toLowerCase() ||
              s.name.toLowerCase() === String(args.subcategoryId).toLowerCase()
          )
        : undefined;

    const today = getLocalTodayDateString();
    const txDate =
      typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())
        ? args.date.trim()
        : today;

    const rawCurrency =
      typeof args.currency === 'string' && args.currency.trim().length === 3
        ? args.currency.trim().toUpperCase()
        : ledger.mainCurrency;

    let convertedAmount = Number(rawAmount.toFixed(2));
    let exchangeRate: number | undefined;
    let rateSource: 'auto' | 'manual' | 'fallback' | 'pending' | undefined;
    let isRateUnconfirmed = false;

    if (rawCurrency !== ledger.mainCurrency) {
      const fx = await fetchHistoricalExchangeRate(rawCurrency, ledger.mainCurrency, txDate);
      if (fx.rate && fx.rate > 0) {
        exchangeRate = fx.rate;
        convertedAmount = Number((rawAmount * fx.rate).toFixed(2));
        rateSource = fx.source;
        isRateUnconfirmed = fx.isUnconfirmed;
      } else {
        rateSource = 'pending';
        isRateUnconfirmed = true;
      }
    }

    const rawNote = typeof args.note === 'string' ? args.note.trim() : '';
    const note =
      rawNote ||
      resolveAutoTransactionNote({
        type: txType,
        category: category || null,
        subcategory: subcategory || null,
      });

    const owedPerson =
      typeof args.owedByPersonId === 'string' && args.owedByPersonId.trim()
        ? ledger.people.find(
            (p) =>
              p.id.toLowerCase() === String(args.owedByPersonId).toLowerCase() ||
              p.name.toLowerCase() === String(args.owedByPersonId).toLowerCase()
          )
        : undefined;

    const rawOwedAmt =
      typeof args.owedAmount === 'number' && args.owedAmount > 0
        ? Math.min(args.owedAmount, convertedAmount)
        : owedPerson
        ? convertedAmount
        : undefined;

    const txId = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const tags = Array.isArray(args.tags)
      ? args.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : undefined;

    ledger.addTransaction({
      id: txId,
      type: txType,
      amount: convertedAmount,
      date: txDate,
      accountId: account.id,
      categoryId: category?.id,
      subcategoryId: subcategory?.id,
      groupId: category?.groupId,
      note,
      isNoteCustom: Boolean(rawNote),
      notes: typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim() : undefined,
      tags,
      mainCurrency: ledger.mainCurrency,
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
      partial.note = args.note.trim();
      partial.isNoteCustom = true;
    }
    if (typeof args.notes === 'string') {
      partial.notes = args.notes.trim() || undefined;
    }
    if (typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date.trim())) {
      partial.date = args.date.trim();
    }
    if (args.type === 'expense' || args.type === 'income') {
      partial.type = args.type;
    }
    if (typeof args.isSettled === 'boolean') {
      partial.isSettled = args.isSettled;
      if (args.isSettled) {
        partial.settledAt = new Date().toISOString();
      }
    }
    if (Array.isArray(args.tags)) {
      partial.tags = args.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
    }
    if (typeof args.accountId === 'string' && args.accountId.trim()) {
      const acc = findAccount(ledger, args.accountId);
      if (acc) partial.accountId = acc.id;
    }

    let resolvedCategory = allCats.find((c) => c.id === existing.categoryId);
    if (typeof args.categoryId === 'string' && args.categoryId.trim()) {
      const cat = findCategory(
        ledger,
        args.categoryId,
        (partial.type || existing.type) === 'income' ? 'income' : 'expense'
      );
      if (cat) {
        resolvedCategory = cat;
        partial.categoryId = cat.id;
        partial.groupId = cat.groupId;
        partial.subcategoryId = undefined;
      }
    }
    if (typeof args.subcategoryId === 'string') {
      if (args.subcategoryId.trim() === '') {
        partial.subcategoryId = undefined;
      } else {
        const sub = resolvedCategory?.subcategories?.find(
          (s) =>
            s.id.toLowerCase() === String(args.subcategoryId).toLowerCase() ||
            s.name.toLowerCase() === String(args.subcategoryId).toLowerCase()
        );
        if (sub) partial.subcategoryId = sub.id;
      }
    }

    const previousSnapshot: Transaction = { ...existing };
    ledger.updateTransaction(existing.id, partial);

    const nextAmount = partial.amount ?? existing.amount;
    const nextNote = partial.note ?? existing.note;
    const nextDate = partial.date ?? existing.date;
    const nextAccountId = partial.accountId ?? existing.accountId;
    const nextAccount = ledger.accounts.find((a) => a.id === nextAccountId);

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
    const note = typeof args.note === 'string' && args.note.trim() ? args.note.trim() : 'Transfer';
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

  return {
    response: {
      success: false,
      error: `Unknown tool: ${call.name}`,
    },
  };
}
