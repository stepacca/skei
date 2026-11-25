import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger, PersonDebtSummary } from '../context/LedgerContext';
import { Account, AccountType, Person, Transaction } from '../types';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import { useTheme } from '../context/ThemeContext';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString, getLocalTodayDateString } from '../utils/format';
import { ACCORDION_TRANSITION, BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import {
  CreditCard,
  Plus,
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  Edit2,
  Trash2,
  X,
  Check,
  CheckCircle2,
  Users,
  Clock,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  FolderKanban,
  Tag,
  Pin,
} from 'lucide-react';
import { CustomSelect } from './CustomSelect';
import { TagManageModal } from './TagManageModal';
import { AccountEditModal } from './AccountEditModal';
import { PersonEditModal } from './PersonEditModal';

interface AccountsViewProps {
  onOpenTransfer: (fromId?: string, toId?: string) => void;
}

export const AccountsView: React.FC<AccountsViewProps> = ({ onOpenTransfer }) => {
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    calculatedBalances,
    totalNetWorth,
    transactions,
    people,
    groups,
    groupSummaries,
    personDebtSummaries,
    totalPendingOwed,
    mainCurrency,
    mainCurrencySymbol,
    formatCurrency,
    formatEUR,
    addAccount,
    updateAccount,
    deleteAccount,
    setDefaultAccount,
    addPerson,
    updatePerson,
    deletePerson,
    settleRepayment,
    categoryGroups,
    cloudSyncStatus,
  } = useLedger();

  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

  // Account Modal state
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);

  // Person Modal state (Add / Edit)
  const [isPersonModalOpen, setIsPersonModalOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<Person | null>(null);

  // Repayment Modal state
  const [repaymentPerson, setRepaymentPerson] = useState<PersonDebtSummary | null>(null);
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [actualReceivedInput, setActualReceivedInput] = useState<string>('');
  const [repaymentAccountId, setRepaymentAccountId] = useState<string>('');
  const [repaymentDate, setRepaymentDate] = useState<string>(
    () => getLocalTodayDateString()
  );
  const [repaymentNote, setRepaymentNote] = useState<string>('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isPersonModalOpen) setIsPersonModalOpen(false);
        if (isAccountModalOpen) setIsAccountModalOpen(false);
        if (isGroupModalOpen) setIsGroupModalOpen(false);
        if (repaymentPerson) setRepaymentPerson(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPersonModalOpen, isAccountModalOpen, isGroupModalOpen, repaymentPerson]);

  // Collapsible People & Recoverable Debts section (defaults to true if there are pending debts)
  const [isPeopleSectionOpen, setIsPeopleSectionOpen] = useState(() => totalPendingOwed > 0);

  // Expanded person cards for seeing detailed open/settled items
  const [expandedPersonIds, setExpandedPersonIds] = useState<Record<string, boolean>>({});

  const activeAccounts = accounts.filter(a => !a.isArchived);

  // Transfers history
  const transferTransactions = transactions
    .filter(t => t.type === 'transfer')
    .slice(0, 15);

  const togglePersonExpand = (id: string) => {
    setExpandedPersonIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Open Add Account modal
  // Open Add Account modal
  const handleOpenAddAccount = () => {
    setEditingAccount(null);
    setIsAccountModalOpen(true);
  };

  const handleOpenEditAccount = (acc: Account) => {
    setEditingAccount(acc);
    setIsAccountModalOpen(true);
  };

  // Open Add / Edit Person modal
  const handleOpenAddPerson = () => {
    setEditingPerson(null);
    setIsPersonModalOpen(true);
  };

  const handleOpenEditPerson = (p: Person) => {
    setEditingPerson(p);
    setIsPersonModalOpen(true);
  };

  // Open Repayment Modal
  const handleOpenRepayment = (summary: PersonDebtSummary) => {
    setRepaymentPerson(summary);
    // Pre-select all open transactions by default
    const openIds = summary.openTransactions.map(t => t.id);
    setSelectedTxIds(openIds);
    setActualReceivedInput(numberToInputString(summary.totalOwed));
    setRepaymentAccountId(accounts[0]?.id || '');
    setRepaymentDate(getLocalTodayDateString());
    setRepaymentNote('');
  };

  // Toggle selection of a single transaction in Repayment modal
  const toggleSelectTx = (id: string) => {
    setSelectedTxIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      // Recalculate default expected total for selection
      if (repaymentPerson) {
        const sum = repaymentPerson.openTransactions
          .filter(t => next.includes(t.id))
          .reduce(
            (s, t) => s + (Number(t.owedAmount !== undefined ? t.owedAmount : t.amount) || 0),
            0
          );
        setActualReceivedInput(numberToInputString(sum));
      }
      return next;
    });
  };

  // Select all or clear selection
  const handleSelectAllTxs = (select: boolean) => {
    if (!repaymentPerson) return;
    if (select) {
      const allIds = repaymentPerson.openTransactions.map(t => t.id);
      setSelectedTxIds(allIds);
      setActualReceivedInput(numberToInputString(repaymentPerson.totalOwed));
    } else {
      setSelectedTxIds([]);
      setActualReceivedInput('0,00');
    }
  };

  // Expected subtotal of currently selected transactions
  const selectedExpectedSubtotal = useMemo(() => {
    if (!repaymentPerson) return 0;
    return repaymentPerson.openTransactions
      .filter(t => selectedTxIds.includes(t.id))
      .reduce((s, t) => s + (Number(t.owedAmount !== undefined ? t.owedAmount : t.amount) || 0), 0);
  }, [repaymentPerson, selectedTxIds]);

  const actualReceivedNum = parseItalianNumber(actualReceivedInput);
  const repaymentDifference = Number((actualReceivedNum - selectedExpectedSubtotal).toFixed(2));

  const handleConfirmRepayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repaymentPerson || selectedTxIds.length === 0) return;
    if (actualReceivedNum <= 0) return;

    settleRepayment({
      personId: repaymentPerson.person.id,
      selectedTransactionIds: selectedTxIds,
      expectedTotal: selectedExpectedSubtotal,
      actualAmountReceived: actualReceivedNum,
      toAccountId: repaymentAccountId || accounts[0]?.id || '',
      date: repaymentDate,
      note: repaymentNote.trim() || undefined,
    });

    setRepaymentPerson(null);
  };

  const findCategory = (categoryId?: string) => {
    return categoryGroups.flatMap(g => g.categories).find(c => c.id === categoryId);
  };

  const POPULAR_EMOJIS = ['👨‍👩‍👦', '👤', '👩', '👨', '🤝', '💼', '🏖️', '🍕', '🏠', '❤️', '🚗', '🎓'];

  return (
    <div className="space-y-6 w-full max-w-lg md:max-w-5xl mx-auto pb-16 min-w-0">
      {/* Top Banner / Summary Strip */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 dark:text-zinc-500 block mb-1">
            Total Net Balance (All Accounts)
          </span>
          <div className="overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={totalNetWorth.toFixed(2)}
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 440, damping: 30 }}
                className="text-3xl sm:text-4xl font-mono font-bold text-zinc-950 dark:text-white tabular-nums"
              >
                {formatEUR(totalNetWorth)}
              </motion.div>
            </AnimatePresence>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 flex items-center gap-1.5 flex-wrap">
            <span>
              {activeAccounts.length} {activeAccounts.length === 1 ? 'account' : 'accounts'} connected
            </span>
            {cloudSyncStatus === 'synced' && (
              <>
                <span>·</span>
                <span>Real-time balance updates</span>
              </>
            )}
            {totalPendingOwed > 0 && (
              <>
                <span>·</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium tabular-nums">
                  {formatEUR(totalPendingOwed)} owed to you
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            onClick={() => onOpenTransfer()}
            className="px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Transfer Money</span>
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            onClick={handleOpenAddAccount}
            className="px-2.5 py-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-zinc-900 dark:hover:border-zinc-300 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 rounded-xl shadow-2xs transition-all flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Account</span>
          </motion.button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* PEOPLE & OWED BALANCES SECTION */}
      {/* ========================================================================= */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1 gap-2">
          <button
            type="button"
            onClick={() => setIsPeopleSectionOpen(prev => !prev)}
            className="flex items-center gap-1.5 group text-left focus:outline-none cursor-pointer min-w-0"
          >
            <h2 className="text-xs font-bold text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-950 dark:group-hover:text-white uppercase tracking-wider flex items-center gap-1.5 transition-colors shrink-0">
              <Users className="w-3.5 h-3.5 text-zinc-400" />
              <span>People ({personDebtSummaries.length})</span>
            </h2>
            {totalPendingOwed > 0 && (
              <span className="text-[11px] font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400 truncate">
                · {formatEUR(totalPendingOwed)} owed
              </span>
            )}
            <div className="p-0.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 transition-colors shrink-0">
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isPeopleSectionOpen ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          <motion.button
            whileTap={{ scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            type="button"
            onClick={handleOpenAddPerson}
            className="px-2.5 py-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-zinc-900 dark:hover:border-zinc-300 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 rounded-xl shadow-2xs transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Person</span>
          </motion.button>
        </div>

        <AnimatePresence initial={false}>
          {isPeopleSectionOpen && (
            <motion.div
              key="people-section-list"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={ACCORDION_TRANSITION}
              className="overflow-hidden -mx-1.5 -my-1.5"
            >
              <div className="p-1.5 space-y-2.5">
                {personDebtSummaries.length === 0 ? (
                  <div className="p-4 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 flex items-center justify-center text-sm shrink-0">
                        👥
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">No people added yet</p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          Track who owes you for shared expenses.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenAddPerson}
                      className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
                    >
                      + Add Person
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {personDebtSummaries.map(summary => {
                      const isExpanded = !!expandedPersonIds[summary.person.id];
                      const hasOpen = summary.totalOwed > 0;
                      const totalItemsCount = summary.openCount + summary.settledTransactions.length;

                      return (
                        <motion.div
                          key={summary.person.id}
                          whileHover={{ y: -2, scale: 1.01 }}
                          whileTap={{ scale: 0.99 }}
                          transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                          className={`bg-white dark:bg-zinc-900 rounded-2xl border transition-colors shadow-2xs ${
                            hasOpen
                              ? 'border-amber-200/90 dark:border-amber-900/60 hover:border-amber-300 dark:hover:border-amber-700'
                              : 'border-zinc-200/90 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                          } p-3 sm:p-3.5 flex flex-col justify-between cursor-default`}
                        >
                          {/* Compact Top Row: Avatar + Name + Owed Balance */}
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0 ${
                                  hasOpen
                                    ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/50'
                                    : 'bg-zinc-100 dark:bg-zinc-800'
                                }`}
                              >
                                {summary.person.emoji}
                              </div>
                              <div className="min-w-0">
                                <h3 className="text-[13px] font-bold text-zinc-950 dark:text-white truncate leading-tight">
                                  {summary.person.name}
                                </h3>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5 flex items-center gap-1">
                                  {hasOpen ? (
                                    <span className="font-medium text-amber-700 dark:text-amber-400">
                                      {summary.openCount} open
                                    </span>
                                  ) : (
                                    <span className="text-zinc-400 dark:text-zinc-500">All settled</span>
                                  )}
                                  {summary.totalSettled > 0 && (
                                    <>
                                      <span className="text-zinc-300 dark:text-zinc-600">·</span>
                                      <span className="font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                                        {formatEUR(summary.totalSettled)} repaid
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0 overflow-hidden">
                              <AnimatePresence mode="popLayout" initial={false}>
                                <motion.div
                                  key={summary.totalOwed.toFixed(2)}
                                  initial={{ opacity: 0, y: 5, scale: 0.96 }}
                                  animate={{ opacity: 1, y: 0, scale: 1 }}
                                  exit={{ opacity: 0, y: -5, scale: 0.96 }}
                                  transition={{ type: 'spring', stiffness: 440, damping: 30 }}
                                  className={`text-base font-mono font-bold tracking-tight tabular-nums ${
                                    hasOpen ? 'text-amber-700 dark:text-amber-400' : 'text-zinc-400 dark:text-zinc-500'
                                  }`}
                                >
                                  {formatEUR(summary.totalOwed)}
                                </motion.div>
                              </AnimatePresence>
                            </div>
                          </div>

                          {/* Compact Action Row */}
                          <div className="mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-1.5">
                            {hasOpen ? (
                              <motion.button
                                whileTap={{ scale: 0.95 }}
                                transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                                type="button"
                                onClick={() => handleOpenRepayment(summary)}
                                className="px-2.5 py-1 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 rounded-lg text-[11px] font-semibold transition-colors flex items-center gap-1 cursor-pointer shadow-2xs"
                              >
                                <Check className="w-3 h-3 stroke-[2.5]" />
                                <span>Received</span>
                              </motion.button>
                            ) : (
                              <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 flex items-center gap-1 px-0.5">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Settled</span>
                              </span>
                            )}

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => togglePersonExpand(summary.person.id)}
                                className="py-1 px-2 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-95 border border-zinc-200/80 dark:border-zinc-700 rounded-lg text-[11px] font-medium text-zinc-600 dark:text-zinc-300 transition-colors flex items-center gap-1 cursor-pointer"
                                title={isExpanded ? 'Hide items' : 'View open and past items'}
                              >
                                <span className="tabular-nums">{totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'}</span>
                                <ChevronDown
                                  className={`w-3 h-3 text-zinc-400 transition-transform duration-200 ${
                                    isExpanded ? 'rotate-180' : ''
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditPerson(summary.person)}
                                className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors active:scale-90 cursor-pointer"
                                title="Edit person"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Expanded items list */}
                          <AnimatePresence initial={false}>
                            {isExpanded && (
                              <motion.div
                                key={`person-items-${summary.person.id}`}
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                transition={ACCORDION_TRANSITION}
                                className="overflow-hidden"
                              >
                                <div className="mt-2.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                                  <div className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                                    Open Owed ({summary.openCount})
                                  </div>
                                  {summary.openTransactions.length === 0 ? (
                                    <div className="text-[11px] text-zinc-400 dark:text-zinc-500 italic py-0.5">No open items.</div>
                                  ) : (
                                    <div className="space-y-1">
                                      {summary.openTransactions.map(t => {
                                        const cat = findCategory(t.categoryId);
                                        return (
                                          <div
                                            key={t.id}
                                            className="px-2 py-1.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/40 flex items-center justify-between text-[11px] gap-2"
                                          >
                                            <div className="min-w-0 truncate">
                                              <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                                {t.note || cat?.name || 'Expense'}
                                              </div>
                                              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate flex items-center gap-1">
                                                <span>{t.date}</span>
                                                {cat && <span>· {cat.name}</span>}
                                              </div>
                                            </div>
                                            <div className="text-right shrink-0">
                                              <div className="font-mono font-bold text-amber-800 dark:text-amber-400 tabular-nums">
                                                {formatEUR(t.owedAmount !== undefined ? t.owedAmount : t.amount)}
                                              </div>
                                              {t.originalCurrency && t.originalCurrency !== (t.mainCurrency || mainCurrency) && (
                                                <div className="font-mono text-[10px] text-amber-700/80 dark:text-amber-400/80 tabular-nums">
                                                  {formatCurrency(t.originalOwedAmount ?? t.owedAmount ?? t.amount, t.originalCurrency)}
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {summary.settledTransactions.length > 0 && (
                                    <div className="pt-1">
                                      <div className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                                        Recently Settled ({summary.settledTransactions.length})
                                      </div>
                                      <div className="space-y-1">
                                        {summary.settledTransactions.slice(0, 3).map(t => (
                                          <div
                                            key={t.id}
                                            className="px-2 py-1 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 gap-2"
                                          >
                                            <span className="truncate">{t.note || 'Expense'}</span>
                                            <span className="font-mono text-zinc-600 dark:text-zinc-300 font-semibold shrink-0 tabular-nums">
                                              {formatEUR(t.owedAmount || t.amount)}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ========================================================================= */}
      {/* ACCOUNTS & BALANCES SECTION */}
      {/* ========================================================================= */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
            Your Accounts & Balances
          </h2>
          <span className="text-xs text-zinc-400">Tap transfer to reallocate</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {activeAccounts.map(account => {
            const currentBal = calculatedBalances[account.id] ?? account.initialBalance;
            const netChange = currentBal - account.initialBalance;
            const Icon = getIcon(account.icon, CreditCard);

            return (
              <motion.div
                key={account.id}
                whileHover={{ y: -2, scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                transition={{ type: 'spring', stiffness: 400, damping: 26 }}
                className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors flex flex-col justify-between cursor-default"
              >
                <div>
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }} />
                      </div>
                      <div className="truncate min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="text-sm font-bold text-zinc-950 dark:text-white truncate leading-tight">
                            {account.name}
                          </h3>
                          {account.isDefault && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-500 text-white flex items-center gap-0.5 shrink-0 shadow-2xs">
                              <Pin className="w-2.5 h-2.5 rotate-45" />
                              <span>Quick Log Default</span>
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 capitalize mt-0.5">
                          {account.type} {account.institution ? `· ${account.institution}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!account.isDefault && (
                        <button
                          type="button"
                          onClick={() => setDefaultAccount(account.id)}
                          className="p-1.5 text-zinc-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-all active:scale-90 cursor-pointer"
                          title="Pin as default account for Quick Log"
                        >
                          <Pin className="w-3.5 h-3.5 rotate-45" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenEditAccount(account)}
                        className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-all active:scale-90 cursor-pointer"
                        title="Edit account"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      {activeAccounts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleOpenEditAccount(account)}
                          className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-all active:scale-90 cursor-pointer"
                          title="Delete or edit account"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Current Balance */}
                  <div className="mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex items-baseline justify-between">
                    <div>
                      <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase tracking-wider block">
                        Current Balance
                      </span>
                      <div className="overflow-hidden">
                        <AnimatePresence mode="popLayout" initial={false}>
                          <motion.div
                            key={currentBal.toFixed(2)}
                            initial={{ opacity: 0, y: 6, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -6, scale: 0.96 }}
                            transition={{ type: 'spring', stiffness: 440, damping: 30 }}
                            className={`text-2xl font-mono font-bold tracking-tight tabular-nums ${
                              currentBal < 0 ? 'text-red-600 dark:text-red-400' : 'text-zinc-950 dark:text-white'
                            }`}
                          >
                            {formatEUR(currentBal)}
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase tracking-wider block">
                        Net Activity
                      </span>
                      <span
                        className={`text-xs font-mono font-medium tabular-nums ${
                          netChange > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : netChange < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {netChange > 0 ? '+' : ''}
                        {formatEUR(netChange)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Account Action Buttons */}
                <div className="mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenTransfer(account.id, undefined)}
                    className="flex-1 py-1.5 px-3 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-[0.97] border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                    <span>Transfer Out</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTransfer(undefined, account.id)}
                    className="flex-1 py-1.5 px-3 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-[0.97] border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                    <span>Receive In</span>
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Inter-Account Transfers History */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-5 shadow-xs transition-colors">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3">
          <div>
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">Inter-Account Transfers</h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">History of money moved between your accounts</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenTransfer()}
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 flex items-center gap-1 cursor-pointer active:scale-95 transition-all"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>New Transfer</span>
          </button>
        </div>

        {transferTransactions.length === 0 ? (
          <div className="text-center py-6 text-zinc-400 dark:text-zinc-500 text-xs">
            No transfers logged yet. Use Transfer Money to move funds.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {transferTransactions.map(tx => {
              const fromAccountObj = accounts.find(a => a.id === tx.accountId);
              const toAccountObj = accounts.find(a => a.id === tx.toAccountId);
              const FromAccIcon = fromAccountObj ? getIcon(fromAccountObj.icon) : CreditCard;
              const ToAccIcon = toAccountObj ? getIcon(toAccountObj.icon) : CreditCard;
              return (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                    </div>
                    <div className="truncate">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1">
                          <FromAccIcon className="w-3 h-3 text-zinc-400 shrink-0" style={fromAccountObj?.color ? { color: fromAccountObj.color } : undefined} />
                          <span>{fromAccountObj?.name || 'Deleted Account'}</span>
                        </span>
                        <span className="text-zinc-400 dark:text-zinc-500">→</span>
                        <span className="inline-flex items-center gap-1">
                          <ToAccIcon className="w-3 h-3 text-zinc-400 shrink-0" style={toAccountObj?.color ? { color: toAccountObj.color } : undefined} />
                          <span>{toAccountObj?.name || 'Deleted Account'}</span>
                        </span>
                      </div>
                      <div className="text-zinc-400 dark:text-zinc-500 text-[11px] mt-0.5 truncate">
                        {tx.date} {tx.note ? `· ${tx.note}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-sm text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {formatEUR(tx.amount)}
                    </div>
                    {tx.receivedAmount !== undefined && Math.abs(tx.receivedAmount - tx.amount) > 0.005 && (
                      <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        Recv: {formatEUR(tx.receivedAmount)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* REPAYMENT SETTLEMENT MODAL (One-by-one checkbox selection & variances) */}
      {/* ========================================================================= */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {repaymentPerson && (
            <motion.div
              key="repayment-modal-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={BACKDROP_TRANSITION}
              onClick={e => {
                if (e.target === e.currentTarget) setRepaymentPerson(null);
              }}
              className="fixed inset-0 z-[90] bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 cursor-pointer"
            >
              <motion.div
                key="repayment-modal-card"
                initial={{ opacity: 0, scale: 0.95, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                transition={SPRING_MODAL}
                onClick={e => e.stopPropagation()}
                className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-lg w-full p-5 sm:p-6 relative max-h-[90vh] flex flex-col transition-colors cursor-default"
              >
                {/* Header */}
                <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
                  <div className="flex items-center gap-2.5">
                    <span className="text-2xl">{repaymentPerson.person.emoji}</span>
                    <div>
                      <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight">
                        Record Repayment from {repaymentPerson.person.name}
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Select which expenses are being settled and reconcile
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRepaymentPerson(null)}
                    className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form
                  onSubmit={handleConfirmRepayment}
                  className="space-y-4 text-xs overflow-y-auto py-3 pr-1"
                >
                  {/* Step 1: Select Open Transactions */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="font-bold text-zinc-800 dark:text-zinc-200 text-xs">
                        1. Select expenses being settled ({selectedTxIds.length} of{' '}
                        {repaymentPerson.openTransactions.length})
                      </label>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => handleSelectAllTxs(true)}
                          className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                        >
                          Select All
                        </button>
                        <span className="text-zinc-300 dark:text-zinc-700">|</span>
                        <button
                          type="button"
                          onClick={() => handleSelectAllTxs(false)}
                          className="text-zinc-500 dark:text-zinc-400 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                <div className="max-h-48 overflow-y-auto space-y-1.5 p-1 bg-zinc-50 dark:bg-zinc-800 rounded-2xl border border-zinc-200/80 dark:border-zinc-700">
                  {repaymentPerson.openTransactions.map(t => {
                    const isSelected = selectedTxIds.includes(t.id);
                    const cat = findCategory(t.categoryId);
                    const owed = t.owedAmount !== undefined ? t.owedAmount : t.amount;

                    return (
                      <div
                        key={t.id}
                        onClick={() => toggleSelectTx(t.id)}
                        className={`p-2.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-amber-50/90 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 shadow-xs'
                            : 'bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}} // handled by row click
                            className="w-4 h-4 rounded text-amber-600 accent-amber-600 cursor-pointer"
                          />
                          <div className="truncate">
                            <div className="font-bold text-xs truncate">
                              {t.note || cat?.name || 'Expense'}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 mt-0.5">
                              <span>{t.date}</span>
                              {cat && <span>· {cat.name}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-xs text-amber-900 dark:text-amber-300">
                            {formatEUR(owed)}
                          </div>
                          {t.originalCurrency && t.originalCurrency !== (t.mainCurrency || mainCurrency) && (
                            <div className="font-mono text-[10px] text-amber-700/80 dark:text-amber-400/80">
                              {formatCurrency(t.originalOwedAmount ?? owed, t.originalCurrency)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Subtotal of selection */}
                <div className="mt-2 flex items-center justify-between px-1 text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400 font-medium">Selected Expenses Total:</span>
                  <span className="font-mono font-bold text-zinc-950 dark:text-white text-sm">
                    {formatEUR(selectedExpectedSubtotal)}
                  </span>
                </div>
              </div>

              {/* Step 2: Actual Amount Received & Difference reconciliation */}
              <div className="p-3.5 bg-zinc-50 dark:bg-zinc-800 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-2.5">
                <label className="block font-bold text-zinc-800 dark:text-zinc-200 text-xs">
                  2. Actual amount received ({mainCurrencySymbol})
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex items-center bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 focus-within:border-zinc-950 dark:focus-within:border-zinc-400 rounded-xl px-3">
                    <span className="text-zinc-400 dark:text-zinc-500 font-mono text-sm mr-2 shrink-0 select-none">
                      {mainCurrencySymbol}
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={actualReceivedInput}
                      onChange={e => setActualReceivedInput(normalizeDecimalInput(e.target.value))}
                      placeholder="0,00"
                      className="w-full py-2 bg-transparent font-mono text-sm font-bold text-zinc-950 dark:text-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setActualReceivedInput(numberToInputString(selectedExpectedSubtotal))}
                    className="px-2.5 py-2 text-xs font-semibold bg-zinc-200 dark:bg-zinc-700 hover:bg-zinc-300 dark:hover:bg-zinc-600 text-zinc-800 dark:text-zinc-200 rounded-xl transition-colors"
                  >
                    Reset to Exact
                  </button>
                </div>

                {/* Variance feedback banner */}
                {repaymentDifference > 0 && (
                  <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-emerald-900 dark:text-emerald-300 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-tight">
                      <span className="font-bold">
                        +{formatEUR(repaymentDifference)} Round-up extra!
                      </span>
                      <p className="mt-0.5 text-emerald-700 dark:text-emerald-400">
                        {formatEUR(selectedExpectedSubtotal)} will settle the debt, and the extra{' '}
                        {formatEUR(repaymentDifference)} will be recorded as Income tagged{' '}
                        <code className="bg-emerald-100 dark:bg-emerald-900/60 px-1.5 py-0.5 rounded-md font-mono font-semibold">
                          Repayment Extra
                        </code>
                        .
                      </p>
                    </div>
                  </div>
                )}

                {repaymentDifference < 0 && (
                  <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl text-amber-950 dark:text-amber-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-tight">
                      <span className="font-bold">
                        {formatEUR(repaymentDifference)} Shortfall discount accepted
                      </span>
                      <p className="mt-0.5 text-amber-800 dark:text-amber-400">
                        The expenses will be marked settled. The {formatEUR(Math.abs(repaymentDifference))}{' '}
                        difference becomes a personal expense tagged{' '}
                        <code className="bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 rounded-md font-mono font-semibold">
                          Unrecovered Discount
                        </code>{' '}
                        under the original category.
                      </p>
                    </div>
                  </div>
                )}

                {repaymentDifference === 0 && selectedExpectedSubtotal > 0 && (
                  <div className="p-2 bg-zinc-100/80 dark:bg-zinc-800/80 rounded-xl text-zinc-600 dark:text-zinc-400 text-[11px] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Exact match: 100% of selected debt will be settled.</span>
                  </div>
                )}
              </div>

              {/* Step 3: Deposit account & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
                    {(() => {
                      const depAcc = accounts.find(a => a.id === (repaymentAccountId || accounts[0]?.id));
                      const DepIcon = depAcc ? getIcon(depAcc.icon) : CreditCard;
                      return <DepIcon className="w-3.5 h-3.5 text-zinc-500" style={depAcc?.color ? { color: depAcc.color } : undefined} />;
                    })()}
                    <span>Deposit to Account</span>
                  </label>
                  <CustomSelect
                    value={repaymentAccountId || accounts[0]?.id || ''}
                    onChange={setRepaymentAccountId}
                    ariaLabel="Deposit to Account"
                    options={activeAccounts.map(a => {
                      const AccIcon = getIcon(a.icon);
                      return {
                        value: a.id,
                        label: a.name,
                        subtitle: formatEUR(calculatedBalances[a.id] || 0),
                        icon: (
                          <AccIcon
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: resolveAccountColor(a, resolvedTheme === 'dark') }}
                          />
                        ),
                      };
                    })}
                  />
                </div>

                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">Date Received</label>
                  <input
                    type="date"
                    value={repaymentDate}
                    onChange={e => setRepaymentDate(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Note (optional)
                </label>
                <input
                  type="text"
                  value={repaymentNote}
                  onChange={e => setRepaymentNote(e.target.value)}
                  placeholder={`e.g. Bank transfer reimbursement from ${repaymentPerson.person.name}`}
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none"
                />
              </div>

              {/* Action buttons */}
              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setRepaymentPerson(null)}
                  className="flex-1 py-2.5 px-3 border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all active:scale-[0.98] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={selectedTxIds.length === 0 || actualReceivedNum <= 0}
                  className="flex-1 py-2.5 px-3 bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 disabled:opacity-50 text-white dark:text-zinc-950 font-bold rounded-xl shadow-xs transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Check className="w-4 h-4" />
                  <span className="tabular-nums">Confirm ({formatEUR(actualReceivedNum)})</span>
                </button>
              </div>
            </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Unified Add / Edit Account Modal */}
      <AccountEditModal
        isOpen={isAccountModalOpen}
        onClose={() => {
          setIsAccountModalOpen(false);
          setEditingAccount(null);
        }}
        account={editingAccount}
      />

      {/* Unified Add / Edit Person Modal */}
      <PersonEditModal
        isOpen={isPersonModalOpen}
        onClose={() => {
          setIsPersonModalOpen(false);
          setEditingPerson(null);
        }}
        person={editingPerson}
      />

      {/* Tag Manage Modal */}
      <TagManageModal
        isOpen={isGroupModalOpen}
        onClose={() => setIsGroupModalOpen(false)}
      />
    </div>
  );
};
