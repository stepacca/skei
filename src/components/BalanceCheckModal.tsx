import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import {
  X,
  Check,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  ArrowLeftRight,
  Trash2,
  Edit2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Scale,
  Landmark,
  SkipForward,
  RefreshCw,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { Account, Transaction } from '../types';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import {
  parseItalianNumber,
  normalizeDecimalInput,
  numberToInputString,
  getLocalTodayDateString,
  formatShortDate,
} from '../utils/format';
import {
  findDiscrepancyClues,
  getAccountCheckupStatus,
  DiscrepancyClue,
} from '../utils/reconciliation';
import { TransactionEditModal } from './TransactionEditModal';

interface BalanceCheckModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAccountId?: string | null;
}

type StepOutcomeStatus = 'matched' | 'fixed' | 'adjusted' | 'skipped';

interface StepOutcome {
  status: StepOutcomeStatus;
  enteredActual?: number;
  adjustmentDelta?: number;
}

const EASE_SETTLE = [0.16, 1, 0.3, 1] as const;
const round2 = (n: number): number => Math.round(n * 100) / 100;

export const BalanceCheckModal: React.FC<BalanceCheckModalProps> = ({
  isOpen,
  onClose,
  initialAccountId = null,
}) => {
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    transactions,
    calculatedBalances,
    mainCurrency,
    mainCurrencySymbol,
    formatEUR,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    transferFunds,
    updateAccount,
  } = useLedger();

  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Freeze account step order for the duration of an open wizard session
  const [sessionAccountIds, setSessionAccountIds] = useState<string[]>([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [showSummary, setShowSummary] = useState(false);
  const [navDir, setNavDir] = useState<1 | -1>(1);

  const [actualInputs, setActualInputs] = useState<Record<string, string>>({});
  const [outcomes, setOutcomes] = useState<Record<string, StepOutcome>>({});
  const [fixedByEditMap, setFixedByEditMap] = useState<Record<string, boolean>>({});
  const [showRecentList, setShowRecentList] = useState(false);
  const [adjustmentNote, setAdjustmentNote] = useState('');
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const active = accounts.filter(a => !a.isArchived);
    const ids = active.map(a => a.id);
    setSessionAccountIds(ids);

    let startIdx = 0;
    if (initialAccountId) {
      const foundIdx = ids.indexOf(initialAccountId);
      if (foundIdx !== -1) startIdx = foundIdx;
    }

    setStepIndex(startIdx);
    setShowSummary(false);
    setNavDir(1);
    setActualInputs({});
    setOutcomes({});
    setFixedByEditMap({});
    setShowRecentList(false);
    setAdjustmentNote('');
    setActionToast(null);
    setEditingTx(null);
  }, [isOpen, initialAccountId]); // eslint-disable-line react-hooks/exhaustive-deps

  const sessionAccounts = useMemo(() => {
    const map = new Map(accounts.map(a => [a.id, a]));
    return sessionAccountIds
      .map(id => map.get(id))
      .filter((a): a is Account => Boolean(a && !a.isArchived));
  }, [accounts, sessionAccountIds]);

  const currentAccount =
    !showSummary && sessionAccounts.length > 0
      ? sessionAccounts[Math.min(stepIndex, sessionAccounts.length - 1)]
      : null;

  const showFeedback = (msg: string) => {
    setActionToast(msg);
    setTimeout(() => {
      setActionToast(prev => (prev === msg ? null : prev));
    }, 2600);
  };

  // Escape handler (only when TransactionEditModal isn't open above)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingTx) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, editingTx, onClose]);

  // Compute entered discrepancies across all accounts in this session for mirror detection
  const siblingDiscrepancies = useMemo(() => {
    const map: Record<string, number> = {};
    for (const acc of sessionAccounts) {
      const raw = (actualInputs[acc.id] || '').trim();
      if (!raw) continue;
      const parsed = parseItalianNumber(raw);
      if (!Number.isFinite(parsed)) continue;
      const skeiBal = calculatedBalances[acc.id] ?? acc.initialBalance;
      map[acc.id] = round2(parsed - skeiBal);
    }
    return map;
  }, [sessionAccounts, actualInputs, calculatedBalances]);

  const currentSkeiBalance = currentAccount
    ? round2(calculatedBalances[currentAccount.id] ?? currentAccount.initialBalance)
    : 0;

  const currentRawInput = currentAccount ? actualInputs[currentAccount.id] ?? '' : '';
  const hasEnteredBalance = currentRawInput.trim().length > 0 && currentRawInput.trim() !== '-';
  const parsedActualBalance = hasEnteredBalance ? parseItalianNumber(currentRawInput) : NaN;
  const isValidEnteredBalance = hasEnteredBalance && Number.isFinite(parsedActualBalance);

  const discrepancy = isValidEnteredBalance
    ? round2(parsedActualBalance - currentSkeiBalance)
    : 0;
  const isExactMatch = isValidEnteredBalance && Math.abs(discrepancy) < 0.01;

  const currentCheckStatus = useMemo(() => {
    if (!currentAccount) return null;
    return getAccountCheckupStatus(currentAccount, transactions);
  }, [currentAccount, transactions]);

  const clues = useMemo(() => {
    if (!currentAccount || !isValidEnteredBalance || isExactMatch) return [];
    return findDiscrepancyClues({
      targetAccount: currentAccount,
      discrepancy,
      accounts,
      transactions,
      siblingDiscrepancies,
      formatMoney: formatEUR,
    });
  }, [
    currentAccount,
    isValidEnteredBalance,
    isExactMatch,
    discrepancy,
    accounts,
    transactions,
    siblingDiscrepancies,
    formatEUR,
  ]);

  const recentAccountTxs = useMemo(() => {
    if (!currentAccount) return [];
    return transactions
      .filter(
        tx =>
          tx.varianceTag !== 'unrecovered_discount' &&
          (tx.accountId === currentAccount.id || tx.toAccountId === currentAccount.id)
      )
      .slice(0, 8);
  }, [currentAccount, transactions]);

  if (!isOpen || typeof document === 'undefined') return null;

  const advanceOrFinish = (nextOutcomes?: Record<string, StepOutcome>) => {
    const resolvedOutcomes = nextOutcomes || outcomes;
    if (stepIndex + 1 < sessionAccounts.length) {
      setNavDir(1);
      setStepIndex(prev => prev + 1);
      setShowRecentList(false);
      setAdjustmentNote('');
    } else {
      setOutcomes(resolvedOutcomes);
      setNavDir(1);
      setShowSummary(true);
    }
  };

  const handlePrevStep = () => {
    if (showSummary) {
      setNavDir(-1);
      setShowSummary(false);
      setStepIndex(Math.max(0, sessionAccounts.length - 1));
      return;
    }
    if (stepIndex > 0) {
      setNavDir(-1);
      setStepIndex(prev => prev - 1);
      setShowRecentList(false);
      setAdjustmentNote('');
    }
  };

  const handleConfirmMatch = () => {
    if (!currentAccount || !isValidEnteredBalance || !isExactMatch) return;
    const nowIso = new Date().toISOString();
    const verifiedBal = round2(parsedActualBalance);
    updateAccount(currentAccount.id, {
      lastReconciledAt: nowIso,
      lastReconciledBalance: verifiedBal,
    });
    const status: StepOutcomeStatus = fixedByEditMap[currentAccount.id] ? 'fixed' : 'matched';
    const nextOutcomes: Record<string, StepOutcome> = {
      ...outcomes,
      [currentAccount.id]: { status, enteredActual: verifiedBal },
    };
    setOutcomes(nextOutcomes);
    advanceOrFinish(nextOutcomes);
  };

  const handleSkipAccount = () => {
    if (!currentAccount) return;
    const nextOutcomes: Record<string, StepOutcome> = {
      ...outcomes,
      [currentAccount.id]: outcomes[currentAccount.id] || { status: 'skipped' },
    };
    setOutcomes(nextOutcomes);
    advanceOrFinish(nextOutcomes);
  };

  const handleApplyClueFix = (clue: DiscrepancyClue) => {
    if (!currentAccount) return;
    const { fix } = clue;

    if (fix.kind === 'edit_transaction') {
      const target = transactions.find(t => t.id === fix.transactionId);
      if (target) setEditingTx(target);
      return;
    }

    if (fix.kind === 'move_tx_account') {
      updateTransaction(fix.transactionId, { accountId: fix.toAccountId });
      setFixedByEditMap(prev => ({ ...prev, [currentAccount.id]: true }));
      const destName = accounts.find(a => a.id === fix.toAccountId)?.name || 'account';
      showFeedback(`Moved movement to ${destName}`);
      return;
    }

    if (fix.kind === 'create_transfer') {
      const todayStr = getLocalTodayDateString();
      const fromName = accounts.find(a => a.id === fix.fromAccountId)?.name || 'Account';
      const toName = accounts.find(a => a.id === fix.toAccountId)?.name || 'Account';
      transferFunds({
        fromAccountId: fix.fromAccountId,
        toAccountId: fix.toAccountId,
        amount: fix.amount,
        date: todayStr,
        note: `Transfer ${fromName} → ${toName}`,
      });
      setFixedByEditMap(prev => ({ ...prev, [currentAccount.id]: true }));
      showFeedback(`Logged ${formatEUR(fix.amount)} transfer`);
      return;
    }

    if (fix.kind === 'flip_transfer') {
      const tx = transactions.find(t => t.id === fix.transactionId);
      if (tx && tx.toAccountId) {
        updateTransaction(tx.id, {
          accountId: tx.toAccountId,
          toAccountId: tx.accountId,
        });
        setFixedByEditMap(prev => ({ ...prev, [currentAccount.id]: true }));
        showFeedback('Flipped transfer direction');
      }
      return;
    }

    if (fix.kind === 'delete_duplicate') {
      deleteTransaction(fix.transactionId);
      setFixedByEditMap(prev => ({ ...prev, [currentAccount.id]: true }));
      showFeedback('Deleted duplicate entry');
    }
  };

  const handleLogAdjustment = () => {
    if (!currentAccount || !isValidEnteredBalance || isExactMatch) return;

    const absDelta = round2(Math.abs(discrepancy));
    const isSurplus = discrepancy > 0;
    const todayStr = getLocalTodayDateString();
    const nowIso = new Date().toISOString();
    const verifiedBal = round2(parsedActualBalance);
    const trimmedNote = adjustmentNote.trim();

    addTransaction({
      type: isSurplus ? 'income' : 'expense',
      amount: absDelta,
      accountId: currentAccount.id,
      date: todayStr,
      note: trimmedNote || `Balance adjustment (${currentAccount.name})`,
      isNoteCustom: true,
      notes: `Reconciled ${currentAccount.name} from ${formatEUR(currentSkeiBalance)} to ${formatEUR(verifiedBal)}. Excluded from spending & income stats.`,
      tags: ['balance_adjustment'],
      varianceTag: 'balance_adjustment',
      mainCurrency,
    });

    updateAccount(currentAccount.id, {
      lastReconciledAt: nowIso,
      lastReconciledBalance: verifiedBal,
    });

    const nextOutcomes: Record<string, StepOutcome> = {
      ...outcomes,
      [currentAccount.id]: {
        status: 'adjusted',
        enteredActual: verifiedBal,
        adjustmentDelta: discrepancy,
      },
    };
    setOutcomes(nextOutcomes);
    advanceOrFinish(nextOutcomes);
  };

  const progressPct = showSummary
    ? 100
    : sessionAccounts.length > 0
    ? ((stepIndex + 1) / sessionAccounts.length) * 100
    : 100;

  return createPortal(
    <MotionConfig reducedMotion="user">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        onClick={e => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-0 md:p-6 bg-zinc-950/65 backdrop-blur-xs cursor-pointer"
      >
        <motion.div
          initial={{ opacity: 0, y: isMobile ? '100%' : 12, scale: isMobile ? 1 : 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
          onClick={e => e.stopPropagation()}
          className="bg-white dark:bg-zinc-900 rounded-t-[32px] md:rounded-3xl border-t md:border border-zinc-200/90 dark:border-zinc-800 shadow-2xl w-full md:max-w-xl max-h-[92dvh] flex flex-col overflow-hidden text-zinc-900 dark:text-zinc-100 cursor-default"
        >
          {/* Mobile grab bar */}
          {isMobile && (
            <div className="w-12 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2.5 mb-0.5 shrink-0" />
          )}

          {/* Header */}
          <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 shrink-0 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                  <Scale className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                    Balance Check
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                    {showSummary
                      ? `Summary · ${sessionAccounts.length} ${sessionAccounts.length === 1 ? 'account' : 'accounts'}`
                      : sessionAccounts.length > 0
                      ? `Account ${stepIndex + 1} of ${sessionAccounts.length}`
                      : 'No active accounts'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!showSummary && currentAccount && (
                  <button
                    type="button"
                    onClick={handleSkipAccount}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1 cursor-pointer"
                    title="Skip this account for now"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Skip</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  aria-label="Close balance check"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Step Progress Track */}
            {sessionAccounts.length > 0 && (
              <div className="w-full h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                <motion.div
                  className="h-full bg-zinc-950 dark:bg-zinc-100 rounded-full"
                  initial={false}
                  animate={{ width: `${progressPct}%` }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                />
              </div>
            )}
          </div>

          {/* Inline feedback banner after instant fix */}
          <AnimatePresence initial={false}>
            {actionToast && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200/80 dark:border-emerald-900/60 px-5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2 shrink-0"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{actionToast}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {sessionAccounts.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 space-y-2">
                <Landmark className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-sm font-semibold text-zinc-900 dark:text-white">No active accounts to check</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Add or unarchive an account in Settings → Accounts first.
                </p>
              </div>
            ) : (
              <AnimatePresence mode="wait" custom={navDir}>
                {showSummary ? (
                  <motion.div
                    key="balance-check-summary"
                    initial={{ opacity: 0, x: navDir * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: navDir * -24 }}
                    transition={{ duration: 0.18, ease: EASE_SETTLE }}
                    className="space-y-4"
                  >
                    <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-sm font-bold text-zinc-950 dark:text-white">
                          Balance check complete
                        </h4>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed">
                          Any balance adjustments logged are excluded from spending and income stats while keeping your Net Worth accurate.
                        </p>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800 overflow-hidden bg-white dark:bg-zinc-900">
                      {sessionAccounts.map(acc => {
                        const outcome = outcomes[acc.id] || { status: 'skipped' as const };
                        const AccIcon = getIcon(acc.icon, Landmark);
                        const liveBal = calculatedBalances[acc.id] ?? acc.initialBalance;

                        return (
                          <div
                            key={acc.id}
                            className="p-3.5 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                                <AccIcon
                                  className="w-4 h-4"
                                  style={{ color: resolveAccountColor(acc, resolvedTheme === 'dark') }}
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-xs sm:text-sm text-zinc-950 dark:text-white truncate">
                                  {acc.name}
                                </div>
                                <div className="text-xs mt-0.5">
                                  {outcome.status === 'matched' && (
                                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                      Exact match
                                    </span>
                                  )}
                                  {outcome.status === 'fixed' && (
                                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                      Fixed via movements
                                    </span>
                                  )}
                                  {outcome.status === 'adjusted' && (
                                    <span className="text-sky-600 dark:text-sky-400 font-medium font-mono tabular-nums">
                                      Adjusted {(outcome.adjustmentDelta || 0) > 0 ? '+' : ''}
                                      {formatEUR(outcome.adjustmentDelta || 0)}
                                    </span>
                                  )}
                                  {outcome.status === 'skipped' && (
                                    <span className="text-zinc-400 dark:text-zinc-500">
                                      Skipped
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="font-mono font-bold text-xs sm:text-sm text-zinc-950 dark:text-white tabular-nums shrink-0">
                              {formatEUR(liveBal)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                ) : currentAccount ? (
                  <motion.div
                    key={currentAccount.id}
                    initial={{ opacity: 0, x: navDir * 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: navDir * -24 }}
                    transition={{ duration: 0.18, ease: EASE_SETTLE }}
                    className="space-y-4"
                  >
                    {/* Account Identity Card */}
                    {(() => {
                      const AccIcon = getIcon(currentAccount.icon, Landmark);
                      return (
                        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-zinc-50/80 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-800">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-700 flex items-center justify-center shrink-0">
                              <AccIcon
                                className="w-5 h-5"
                                style={{
                                  color: resolveAccountColor(
                                    currentAccount,
                                    resolvedTheme === 'dark'
                                  ),
                                }}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-zinc-950 dark:text-white truncate">
                                {currentAccount.name}
                              </div>
                              <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate capitalize">
                                {currentAccount.institution ? `${currentAccount.institution} · ` : ''}
                                {currentAccount.type}
                                {currentCheckStatus && (
                                  <>
                                    <span> · </span>
                                    <span
                                      className={
                                        currentCheckStatus.isOverdue
                                          ? 'text-amber-700 dark:text-amber-400 font-semibold normal-case'
                                          : 'normal-case'
                                      }
                                    >
                                      {currentCheckStatus.label}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Side-by-Side Comparison: Skei vs Real Balance */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Skei Tracked Balance */}
                      <div className="p-4 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col justify-between gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                            Skei Balance
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setActualInputs(prev => ({
                                ...prev,
                                [currentAccount.id]: numberToInputString(currentSkeiBalance, false),
                              }))
                            }
                            className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white px-2 py-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                          >
                            Matches
                          </button>
                        </div>
                        <div className="font-mono text-xl font-bold text-zinc-950 dark:text-white tabular-nums">
                          {formatEUR(currentSkeiBalance)}
                        </div>
                      </div>

                      {/* Actual Wallet / Bank App Balance Input */}
                      <div className="p-4 rounded-2xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 focus-within:border-zinc-950 dark:focus-within:border-zinc-300 transition-colors flex flex-col justify-between gap-2">
                        <label
                          htmlFor="actual-balance-input"
                          className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
                        >
                          Actual Balance ({currentAccount.type === 'cash' ? 'Wallet' : 'Bank App'})
                        </label>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-lg font-bold text-zinc-400 dark:text-zinc-500">
                            {mainCurrencySymbol}
                          </span>
                          <input
                            id="actual-balance-input"
                            type="text"
                            inputMode="decimal"
                            autoFocus={!isMobile}
                            placeholder={numberToInputString(currentSkeiBalance, false)}
                            value={currentRawInput}
                            onChange={e => {
                              const nextVal = normalizeDecimalInput(e.target.value);
                              setActualInputs(prev => ({
                                ...prev,
                                [currentAccount.id]: nextVal,
                              }));
                            }}
                            className="w-full bg-transparent font-mono text-xl font-bold text-zinc-950 dark:text-white tabular-nums focus:outline-none placeholder:text-zinc-300 dark:placeholder:text-zinc-700"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Discrepancy Analysis & Resolution */}
                    {!isValidEnteredBalance ? (
                      <div className="p-4 rounded-2xl bg-zinc-50/70 dark:bg-zinc-800/30 border border-zinc-200/70 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                        Check your {currentAccount.type === 'cash' ? 'physical wallet' : 'banking app'} and type the real balance above—or tap <strong className="text-zinc-800 dark:text-zinc-200">Matches</strong> if it already lines up.
                      </div>
                    ) : isExactMatch ? (
                      <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-emerald-950 dark:text-emerald-200">
                              Exact match
                            </div>
                            <div className="text-xs text-emerald-700 dark:text-emerald-400">
                              {fixedByEditMap[currentAccount.id]
                                ? 'Fixed! Your edited movements resolved the difference.'
                                : 'Skei matches your actual balance.'}
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* Discrepancy Callout */}
                        <div
                          className={`p-4 rounded-2xl border flex items-start justify-between gap-3 ${
                            discrepancy > 0
                              ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200/90 dark:border-emerald-900/60'
                              : 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200/90 dark:border-rose-900/60'
                          }`}
                        >
                          <div className="space-y-0.5">
                            <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                              {discrepancy > 0
                                ? `Real balance is higher than Skei`
                                : `Real balance is lower than Skei`}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400">
                              {discrepancy > 0
                                ? 'Could be an expense logged on this account that was paid elsewhere, a duplicate expense, or unlogged income.'
                                : 'Could be an expense logged under another account, an unlogged transfer out, or a missing expense.'}
                            </div>
                          </div>
                          <div
                            className={`font-mono text-base sm:text-lg font-bold tabular-nums shrink-0 ${
                              discrepancy > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {discrepancy > 0 ? '+' : ''}
                            {formatEUR(discrepancy)}
                          </div>
                        </div>

                        {/* Automatic Discrepancy Detective Clues */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 px-0.5">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                              <span>Discrepancy Detective</span>
                            </span>
                            {clues.length > 0 && (
                              <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                                {clues.length} {clues.length === 1 ? 'clue' : 'clues'}
                              </span>
                            )}
                          </div>

                          {clues.length === 0 ? (
                            <div className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/30 text-xs text-zinc-500 dark:text-zinc-400">
                              No obvious account swaps, missing transfers, or duplicates matched{' '}
                              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                                {formatEUR(Math.abs(discrepancy))}
                              </span>{' '}
                              in the last 30 days. Check recent entries below or log an adjustment.
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {clues.map(clue => {
                                const isHigh = clue.confidence === 'high';
                                return (
                                  <div
                                    key={clue.id}
                                    className={`p-3.5 rounded-2xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                      isHigh
                                        ? 'bg-amber-50/45 dark:bg-amber-950/15 border-amber-200/90 dark:border-amber-900/60'
                                        : 'bg-white dark:bg-zinc-900 border-zinc-200/85 dark:border-zinc-800'
                                    }`}
                                  >
                                    <div
                                      onClick={() => {
                                        if (clue.primaryTx) setEditingTx(clue.primaryTx);
                                      }}
                                      className={`min-w-0 flex-1 ${clue.primaryTx ? 'cursor-pointer' : ''}`}
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="font-semibold text-xs sm:text-[13px] text-zinc-950 dark:text-white truncate">
                                          {clue.title}
                                        </span>
                                        {isHigh && (
                                          <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                                            · Likely match
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                                        {clue.subtitle}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                                      {clue.primaryTx && clue.fix.kind !== 'edit_transaction' && (
                                        <button
                                          type="button"
                                          onClick={() => setEditingTx(clue.primaryTx!)}
                                          className="p-2 rounded-xl text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                          title="Edit full movement"
                                          aria-label="Edit movement"
                                        >
                                          <Edit2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}

                                      <button
                                        type="button"
                                        onClick={() => handleApplyClueFix(clue)}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                                          clue.fix.kind === 'delete_duplicate'
                                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                            : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200'
                                        }`}
                                      >
                                        {clue.fix.kind === 'delete_duplicate' ? (
                                          <Trash2 className="w-3.5 h-3.5" />
                                        ) : clue.fix.kind === 'flip_transfer' ? (
                                          <RefreshCw className="w-3.5 h-3.5" />
                                        ) : clue.fix.kind === 'edit_transaction' ? (
                                          <AlertTriangle className="w-3.5 h-3.5" />
                                        ) : (
                                          <ArrowLeftRight className="w-3.5 h-3.5" />
                                        )}
                                        <span>{clue.fix.buttonLabel}</span>
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Collapsible Recent Movements on This Account */}
                        {recentAccountTxs.length > 0 && (
                          <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900">
                            <button
                              type="button"
                              onClick={() => setShowRecentList(prev => !prev)}
                              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
                            >
                              <span>
                                Recent movements on {currentAccount.name} ({recentAccountTxs.length})
                              </span>
                              {showRecentList ? (
                                <ChevronUp className="w-4 h-4 text-zinc-400" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-zinc-400" />
                              )}
                            </button>

                            {showRecentList && (
                              <div className="border-t border-zinc-100 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800 max-h-56 overflow-y-auto">
                                {recentAccountTxs.map(tx => {
                                  const isIncomingTransfer =
                                    tx.type === 'transfer' && tx.toAccountId === currentAccount.id;
                                  const signed =
                                    tx.type === 'income'
                                      ? tx.amount
                                      : tx.type === 'expense'
                                      ? -tx.amount
                                      : isIncomingTransfer
                                      ? tx.receivedAmount ?? tx.amount
                                      : -tx.amount;

                                  return (
                                    <button
                                      key={tx.id}
                                      type="button"
                                      onClick={() => setEditingTx(tx)}
                                      className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
                                    >
                                      <div className="min-w-0">
                                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                          {tx.note || tx.type}
                                        </div>
                                        <div className="text-[11px] text-zinc-400 dark:text-zinc-500">
                                          {formatShortDate(tx.date)} · Tap to edit
                                        </div>
                                      </div>
                                      <span
                                        className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                                          signed >= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-zinc-950 dark:text-zinc-100'
                                        }`}
                                      >
                                        {signed >= 0 ? '+' : ''}
                                        {formatEUR(signed)}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Balance Adjustment Fallback */}
                        <div className="p-4 rounded-2xl border border-sky-200/90 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 space-y-3">
                          <div className="space-y-1">
                            <span className="text-xs font-bold text-zinc-950 dark:text-white block">
                              Cannot trace the difference?
                            </span>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                              Log a{' '}
                              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                                {discrepancy > 0 ? '+' : ''}
                                {formatEUR(discrepancy)}
                              </span>{' '}
                              balance adjustment. It corrects {currentAccount.name}&apos;s balance and Net Worth without counting as spending or income in your stats.
                            </p>
                          </div>

                          <input
                            type="text"
                            value={adjustmentNote}
                            onChange={e => setAdjustmentNote(e.target.value)}
                            placeholder={`Optional note (e.g., Weekly wallet check)`}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-950 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                          />

                          <button
                            type="button"
                            onClick={handleLogAdjustment}
                            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Scale className="w-3.5 h-3.5" />
                            <span>
                              Log {discrepancy > 0 ? '+' : ''}
                              {formatEUR(discrepancy)} Adjustment &amp; Continue
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </motion.div>
                ) : null}
              </AnimatePresence>
            )}
          </div>

          {/* Footer Navigation */}
          <div className="px-5 py-3.5 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 shrink-0 flex items-center justify-between gap-2.5">
            {showSummary ? (
              <>
                <button
                  type="button"
                  onClick={handlePrevStep}
                  className="px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Done</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handlePrevStep}
                  disabled={stepIndex === 0}
                  className="px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-default transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>

                {isExactMatch ? (
                  <button
                    type="button"
                    onClick={handleConfirmMatch}
                    className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>
                      {stepIndex + 1 < sessionAccounts.length
                        ? 'Confirm Match & Next'
                        : 'Confirm Match & Finish'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSkipAccount}
                    className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>
                      {stepIndex + 1 < sessionAccounts.length ? 'Next Account' : 'View Summary'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
        </motion.div>

        {/* Full Transaction Editor layered cleanly above Balance Check Wizard */}
        <TransactionEditModal
          isOpen={!!editingTx}
          transaction={editingTx}
          onClose={() => setEditingTx(null)}
          onSaved={() => {
            if (currentAccount) {
              setFixedByEditMap(prev => ({ ...prev, [currentAccount.id]: true }));
            }
            showFeedback('Movement updated — Skei balance recalculated');
          }}
          onDeleted={() => {
            if (currentAccount) {
              setFixedByEditMap(prev => ({ ...prev, [currentAccount.id]: true }));
            }
            showFeedback('Movement deleted — Skei balance recalculated');
          }}
          zIndexClass="z-[110]"
        />
      </motion.div>
    </MotionConfig>,
    document.body
  );
};
