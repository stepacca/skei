import React, { useState, useMemo, useEffect, useRef } from 'react';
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
  ChevronDown,
  ChevronUp,
  Scale,
  Landmark,
  RefreshCw,
  ScanSearch,
  Loader2,
  Clock,
  Eye,
  RotateCcw,
  Users,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { Account, Transaction } from '../types';
import { getIcon } from '../utils/icons';
import { canManageAccountSettings } from '../utils/accountSharing';
import { resolveAccountColor } from '../utils/colors';
import {
  parseItalianNumber,
  normalizeDecimalInput,
  numberToInputString,
  getLocalTodayDateString,
  formatShortDate,
  round2,
  roundDecimalString,
} from '../utils/format';
import { getLocalizedAccountTypeLabel } from '../utils/i18n';
import {
  computeDetectiveLookbackWindow,
  findCrossAccountDiscrepancyClues,
  getAccountCheckupStatus,
  DiscrepancyClue,
} from '../utils/reconciliation';
import {
  AIRequestError,
  BalanceDetectiveFinding,
  BalanceDetectiveResult,
  requestBalanceDetective,
} from '../services/aiService';
import { TransactionEditModal } from './TransactionEditModal';
import { EASE_SETTLE, BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import { useScrollLock, useBottomSheetPull } from '../hooks/useBottomSheet';

export interface BalanceCheckContentProps {
  onClose: () => void;
  initialAccountId?: string | null;
  variant?: 'modal' | 'inline';
  isActive?: boolean;
  isMobile?: boolean;
  onHandlePointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onEditingTransactionChange?: (editing: boolean) => void;
}

interface BalanceCheckModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAccountId?: string | null;
}

type ModalPhase = 'enter' | 'review';

const MS_PER_DAY = 86_400_000;

export const BalanceCheckContent: React.FC<BalanceCheckContentProps> = ({
  onClose,
  initialAccountId = null,
  variant = 'inline',
  isActive = true,
  isMobile = false,
  onHandlePointerDown,
  onEditingTransactionChange,
}) => {
  const { resolvedTheme } = useTheme();
  const {
    currentUser,
    accounts,
    transactions,
    recurringMovements,
    categoryGroups,
    people,
    calculatedBalances,
    mainCurrency,
    mainCurrencySymbol,
    formatCurrency,
    formatEUR,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    transferFunds,
    updateAccount,
    language,
  } = useLedger();
  const isIt = language === 'it';

  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [sessionAccountIds, setSessionAccountIds] = useState<string[]>([]);
  const [phase, setPhase] = useState<ModalPhase>('enter');
  const [navDir, setNavDir] = useState<1 | -1>(1);

  const [actualInputs, setActualInputs] = useState<Record<string, string>>({});
  const [fixedByEditMap, setFixedByEditMap] = useState<Record<string, boolean>>({});
  const [adjustedMap, setAdjustedMap] = useState<Record<string, number>>({});
  const [expandedAccountIds, setExpandedAccountIds] = useState<Record<string, boolean>>({});
  const [adjustmentNotes, setAdjustmentNotes] = useState<Record<string, string>>({});
  const [actionToast, setActionToast] = useState<string | null>(null);

  // Optional AI Detective state
  const [useExtendedWindow, setUseExtendedWindow] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<BalanceDetectiveResult | null>(null);
  const [aiCooldownUntil, setAiCooldownUntil] = useState<number>(0);
  const [aiCooldownRemaining, setAiCooldownRemaining] = useState<number>(0);

  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onEditingTransactionChange?.(Boolean(editingTx));
    return () => {
      onEditingTransactionChange?.(false);
    };
  }, [editingTx, onEditingTransactionChange]);

  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const currentUserUidRef = useRef(currentUser?.uid);
  currentUserUidRef.current = currentUser?.uid;
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;

  // Reset session when activated or initialAccountId changes
  useEffect(() => {
    if (!isActive) {
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
      return;
    }

    const active = accountsRef.current.filter(
      a => !a.isArchived && canManageAccountSettings(a, currentUserUidRef.current)
    );
    const orderedIds = active.map(a => a.id);
    setSessionAccountIds(orderedIds);
    setPhase('enter');
    setNavDir(1);
    setActualInputs({});
    setFixedByEditMap({});
    setAdjustedMap({});
    setExpandedAccountIds({});
    setAdjustmentNotes({});
    setActionToast(null);
    setEditingTx(null);
    setUseExtendedWindow(false);
    setAiLoading(false);
    setAiError(null);
    setAiResult(null);

    if (initialAccountId && orderedIds.includes(initialAccountId)) {
      setTimeout(() => {
        const el = inputRefs.current[initialAccountId];
        if (el) {
          el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          if (!isMobileRef.current) el.focus();
        }
      }, 120);
    }

    return () => {
      aiAbortRef.current?.abort();
    };
  }, [isActive, initialAccountId]);

  // Cooldown timer for 429 rate-limit protection
  useEffect(() => {
    if (!aiCooldownUntil) {
      setAiCooldownRemaining(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((aiCooldownUntil - Date.now()) / 1000));
      setAiCooldownRemaining(left);
      if (left <= 0) {
        setAiCooldownUntil(0);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [aiCooldownUntil]);

  // Escape handler only for standalone modal variant (inline relies on SettingsModal)
  useEffect(() => {
    if (variant !== 'modal' || !isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingTx) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [variant, isActive, editingTx, onClose]);

  const sessionAccounts = useMemo(() => {
    const map = new Map(accounts.map(a => [a.id, a]));
    return sessionAccountIds
      .map(id => map.get(id))
      .filter((a): a is Account => Boolean(a && !a.isArchived && canManageAccountSettings(a, currentUser?.uid)));
  }, [accounts, sessionAccountIds, currentUser?.uid]);

  const restrictedSharedAccounts = useMemo(
    () => accounts.filter(a => !a.isArchived && a.isShared && !canManageAccountSettings(a, currentUser?.uid)),
    [accounts, currentUser?.uid]
  );

  const showFeedback = (msg: string) => {
    setActionToast(msg);
    setTimeout(() => {
      setActionToast(prev => (prev === msg ? null : prev));
    }, 2800);
  };

  // Evaluate every account's entered balance, live Skei balance, and discrepancy
  const accountEvaluations = useMemo(() => {
    return sessionAccounts.map(acc => {
      const skeiBalance = round2(calculatedBalances[acc.id] ?? acc.initialBalance);
      const raw = (actualInputs[acc.id] || '').trim();
      const hasInput = raw.length > 0 && raw !== '-' && raw !== ',' && raw !== '.';
      const parsedActual = hasInput ? parseItalianNumber(raw) : NaN;
      const isEntered = hasInput && Number.isFinite(parsedActual);
      const actualBalance = isEntered ? round2(parsedActual) : null;
      const discrepancy = actualBalance !== null ? round2(actualBalance - skeiBalance) : null;
      const isExactMatch = discrepancy !== null && Math.abs(discrepancy) < 0.01;
      const isAdjusted = typeof adjustedMap[acc.id] === 'number';
      const checkStatus = getAccountCheckupStatus(acc, transactions, new Date(), language);

      return {
        account: acc,
        skeiBalance,
        raw,
        isEntered,
        actualBalance,
        discrepancy,
        isExactMatch,
        isAdjusted,
        adjustedDelta: adjustedMap[acc.id],
        checkStatus,
      };
    });
  }, [sessionAccounts, calculatedBalances, actualInputs, adjustedMap, transactions, language]);

  const enteredEvaluations = useMemo(
    () => accountEvaluations.filter(e => e.isEntered && e.actualBalance !== null),
    [accountEvaluations]
  );

  const skippedEvaluations = useMemo(
    () => accountEvaluations.filter(e => !e.isEntered),
    [accountEvaluations]
  );

  const mismatchedEvaluations = useMemo(
    () => enteredEvaluations.filter(e => !e.isExactMatch && !e.isAdjusted),
    [enteredEvaluations]
  );

  const matchedEvaluations = useMemo(
    () => enteredEvaluations.filter(e => e.isExactMatch || e.isAdjusted),
    [enteredEvaluations]
  );

  // Full sibling discrepancy map built from ALL entered balances
  const discrepanciesByAccountId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const ev of enteredEvaluations) {
      if (ev.discrepancy !== null && !ev.isAdjusted && Math.abs(ev.discrepancy) >= 0.01) {
        map[ev.account.id] = ev.discrepancy;
      }
    }
    return map;
  }, [enteredEvaluations]);

  const totalsSummary = useMemo(() => {
    const totalSkei = round2(enteredEvaluations.reduce((s, e) => s + e.skeiBalance, 0));
    const totalActual = round2(
      enteredEvaluations.reduce((s, e) => s + (e.actualBalance ?? 0), 0)
    );
    const netGap = round2(totalActual - totalSkei);
    return { totalSkei, totalActual, netGap };
  }, [enteredEvaluations]);

  // Cross-account clues computed at the end with complete sibling context
  const crossAccountClues = useMemo(() => {
    if (phase !== 'review' || mismatchedEvaluations.length === 0) return [];
    return findCrossAccountDiscrepancyClues({
      accounts,
      discrepanciesByAccountId,
      transactions,
      formatMoney: formatEUR,
      language,
    });
  }, [phase, mismatchedEvaluations.length, accounts, discrepanciesByAccountId, transactions, formatEUR, language]);

  // Adaptive lookback window for AI Detective
  const adaptiveWindow = useMemo(() => {
    const checkedAccs = enteredEvaluations.map(e => e.account);
    const base = computeDetectiveLookbackWindow(
      checkedAccs.length > 0 ? checkedAccs : sessionAccounts,
      new Date(),
      language
    );
    if (useExtendedWindow && base.days < 30) {
      return {
        days: 30,
        reason: isIt ? 'Ultimi 30 giorni (scansione estesa)' : 'Last 30 days (extended scan)',
      };
    }
    return base;
  }, [enteredEvaluations, sessionAccounts, useExtendedWindow, language, isIt]);

  const recentTxsByAccount = useMemo(() => {
    const map: Record<string, Transaction[]> = {};
    for (const acc of sessionAccounts) {
      map[acc.id] = transactions
        .filter(
          tx =>
            tx.varianceTag !== 'unrecovered_discount' &&
            (tx.accountId === acc.id || tx.toAccountId === acc.id)
        )
        .slice(0, 10);
    }
    return map;
  }, [sessionAccounts, transactions]);

  if (typeof document === 'undefined') return null;

  const markEditedAccounts = (accountIds: string[]) => {
    setFixedByEditMap(prev => {
      const next = { ...prev };
      for (const id of accountIds) {
        next[id] = true;
      }
      return next;
    });
  };

  const handleMatchUntouched = () => {
    setActualInputs(prev => {
      const next = { ...prev };
      for (const ev of accountEvaluations) {
        if (!(next[ev.account.id] || '').trim()) {
          next[ev.account.id] = numberToInputString(ev.skeiBalance, false);
        }
      }
      return next;
    });
  };

  const handleClearAllInputs = () => {
    setActualInputs({});
    setAiResult(null);
    setAiError(null);
  };

  const handleGoToReview = () => {
    if (enteredEvaluations.length === 0) return;
    // Auto-expand unresolved mismatched accounts only if there are 1-2 of them and no local clues
    const nextExpanded: Record<string, boolean> = {};
    const mismatched = enteredEvaluations.filter(e => !e.isExactMatch && !e.isAdjusted);
    if (mismatched.length === 1) {
      nextExpanded[mismatched[0].account.id] = true;
    }
    setExpandedAccountIds(nextExpanded);
    setNavDir(1);
    setPhase('review');
    scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToEnter = () => {
    setNavDir(-1);
    setPhase('enter');
    scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleApplyClueFix = (clue: DiscrepancyClue) => {
    const { fix } = clue;

    if (fix.kind === 'edit_transaction') {
      const target = transactions.find(t => t.id === fix.transactionId);
      if (target) setEditingTx(target);
      return;
    }

    if (fix.kind === 'move_tx_account') {
      updateTransaction(fix.transactionId, { accountId: fix.toAccountId });
      markEditedAccounts([fix.fromAccountId, fix.toAccountId]);
      const destName = accounts.find(a => a.id === fix.toAccountId)?.name || (isIt ? 'conto' : 'account');
      showFeedback(isIt ? `Movimento spostato su ${destName}` : `Moved movement to ${destName}`);
      return;
    }

    if (fix.kind === 'create_transfer') {
      const todayStr = getLocalTodayDateString();
      const fromName = accounts.find(a => a.id === fix.fromAccountId)?.name || (isIt ? 'Conto' : 'Account');
      const toName = accounts.find(a => a.id === fix.toAccountId)?.name || (isIt ? 'Conto' : 'Account');
      transferFunds({
        fromAccountId: fix.fromAccountId,
        toAccountId: fix.toAccountId,
        amount: fix.amount,
        date: todayStr,
        note: `${isIt ? 'Trasferimento' : 'Transfer'} ${fromName} → ${toName}`,
      });
      markEditedAccounts([fix.fromAccountId, fix.toAccountId]);
      showFeedback(
        isIt
          ? `Registrato trasferimento di ${formatEUR(fix.amount)}`
          : `Logged ${formatEUR(fix.amount)} transfer`
      );
      return;
    }

    if (fix.kind === 'flip_transfer') {
      const tx = transactions.find(t => t.id === fix.transactionId);
      if (tx && tx.toAccountId) {
        updateTransaction(tx.id, {
          accountId: tx.toAccountId,
          toAccountId: tx.accountId,
        });
        markEditedAccounts([tx.accountId, tx.toAccountId]);
        showFeedback(isIt ? 'Direzione trasferimento invertita' : 'Flipped transfer direction');
      }
      return;
    }

    if (fix.kind === 'delete_duplicate') {
      const tx = transactions.find(t => t.id === fix.transactionId);
      deleteTransaction(fix.transactionId);
      if (tx) {
        markEditedAccounts(tx.toAccountId ? [tx.accountId, tx.toAccountId] : [tx.accountId]);
      }
      showFeedback(isIt ? 'Duplicato eliminato' : 'Deleted duplicate entry');
    }
  };

  const handleApplyAiFindingAction = (finding: BalanceDetectiveFinding) => {
    if (finding.suggestedTransfer) {
      const { fromAccountId, toAccountId, amount } = finding.suggestedTransfer;
      const fromName = accounts.find(a => a.id === fromAccountId)?.name || (isIt ? 'Conto' : 'Account');
      const toName = accounts.find(a => a.id === toAccountId)?.name || (isIt ? 'Conto' : 'Account');
      transferFunds({
        fromAccountId,
        toAccountId,
        amount,
        date: getLocalTodayDateString(),
        note: `${isIt ? 'Trasferimento' : 'Transfer'} ${fromName} → ${toName}`,
      });
      markEditedAccounts([fromAccountId, toAccountId]);
      showFeedback(
        isIt
          ? `Registrato trasferimento di ${formatEUR(amount)}`
          : `Logged ${formatEUR(amount)} transfer`
      );
      return;
    }

    if (finding.suggestedMove) {
      const tx = transactions.find(t => t.id === finding.suggestedMove!.transactionId);
      if (tx) {
        const prevAccountId = tx.accountId;
        updateTransaction(tx.id, { accountId: finding.suggestedMove.toAccountId });
        markEditedAccounts([prevAccountId, finding.suggestedMove.toAccountId]);
        const destName =
          accounts.find(a => a.id === finding.suggestedMove!.toAccountId)?.name || (isIt ? 'conto' : 'account');
        showFeedback(isIt ? `Movimento spostato su ${destName}` : `Moved movement to ${destName}`);
      }
      return;
    }

    if (finding.transactionIds && finding.transactionIds.length > 0) {
      const target = transactions.find(t => t.id === finding.transactionIds![0]);
      if (target) setEditingTx(target);
    }
  };

  const resolveBalanceAdjustmentCategory = () => {
    const group = categoryGroups.find(g =>
      g.categories.some(c => c.id === 'cat-balance-adjustment')
    );
    return {
      categoryId: 'cat-balance-adjustment',
      subcategoryId: 'sub-balance-check',
      groupId: group?.id || categoryGroups.find(g => g.kind !== 'income')?.id || 'grp-essentials',
    };
  };

  const handleLogAdjustment = (account: Account, skeiBalance: number, actualBalance: number, gap: number) => {
    const absDelta = round2(Math.abs(gap));
    const isSurplus = gap > 0;
    const todayStr = getLocalTodayDateString();
    const nowIso = new Date().toISOString();
    const trimmedNote = (adjustmentNotes[account.id] || '').trim();
    const { categoryId, subcategoryId, groupId } = resolveBalanceAdjustmentCategory();

    addTransaction({
      type: isSurplus ? 'income' : 'expense',
      amount: absDelta,
      accountId: account.id,
      categoryId,
      subcategoryId,
      groupId,
      date: todayStr,
      note: trimmedNote || (isIt ? `Rettifica saldo (${account.name})` : `Balance adjustment (${account.name})`),
      isNoteCustom: true,
      notes: isIt
        ? `Riconciliato ${account.name} da ${formatEUR(skeiBalance)} a ${formatEUR(actualBalance)}. Escluso dalle statistiche di spesa ed entrata.`
        : `Reconciled ${account.name} from ${formatEUR(skeiBalance)} to ${formatEUR(actualBalance)}. Excluded from spending & income stats.`,
      tags: ['balance_adjustment'],
      varianceTag: 'balance_adjustment',
      mainCurrency,
    });

    updateAccount(account.id, {
      lastReconciledAt: nowIso,
      lastReconciledBalance: actualBalance,
    });

    setAdjustedMap(prev => ({ ...prev, [account.id]: gap }));
    setExpandedAccountIds(prev => ({ ...prev, [account.id]: false }));
    showFeedback(
      isIt
        ? `Rettificato ${account.name} (${gap > 0 ? '+' : ''}${formatEUR(gap)})`
        : `Adjusted ${account.name} (${gap > 0 ? '+' : ''}${formatEUR(gap)})`
    );
  };

  const handleLogAllRemainingAdjustments = () => {
    const targets = mismatchedEvaluations.filter(
      ev => ev.actualBalance !== null && ev.discrepancy !== null && Math.abs(ev.discrepancy) >= 0.01
    );
    if (targets.length === 0) return;

    const todayStr = getLocalTodayDateString();
    const nowIso = new Date().toISOString();
    const nextAdjusted: Record<string, number> = { ...adjustedMap };
    const { categoryId, subcategoryId, groupId } = resolveBalanceAdjustmentCategory();

    for (const ev of targets) {
      const gap = ev.discrepancy!;
      const absDelta = round2(Math.abs(gap));
      const trimmedNote = (adjustmentNotes[ev.account.id] || '').trim();

      addTransaction({
        type: gap > 0 ? 'income' : 'expense',
        amount: absDelta,
        accountId: ev.account.id,
        categoryId,
        subcategoryId,
        groupId,
        date: todayStr,
        note: trimmedNote || (isIt ? `Rettifica saldo (${ev.account.name})` : `Balance adjustment (${ev.account.name})`),
        isNoteCustom: true,
        notes: isIt
          ? `Riconciliato ${ev.account.name} da ${formatEUR(ev.skeiBalance)} a ${formatEUR(ev.actualBalance!)}. Escluso dalle statistiche di spesa ed entrata.`
          : `Reconciled ${ev.account.name} from ${formatEUR(ev.skeiBalance)} to ${formatEUR(ev.actualBalance!)}. Excluded from spending & income stats.`,
        tags: ['balance_adjustment'],
        varianceTag: 'balance_adjustment',
        mainCurrency,
      });

      updateAccount(ev.account.id, {
        lastReconciledAt: nowIso,
        lastReconciledBalance: ev.actualBalance!,
      });

      nextAdjusted[ev.account.id] = gap;
    }

    setAdjustedMap(nextAdjusted);
    setExpandedAccountIds({});
    showFeedback(
      targets.length === 1
        ? isIt
          ? `Rettificato ${targets[0].account.name}`
          : `Adjusted ${targets[0].account.name}`
        : isIt
        ? `Registrate rettifiche di saldo per ${targets.length} conti`
        : `Logged balance adjustments for ${targets.length} accounts`
    );
  };

  const handleRunAIDetective = async () => {
    if (aiLoading || aiCooldownRemaining > 0) return;

    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiLoading(true);
    setAiError(null);

    try {
      const cutoffMs = Date.now() - adaptiveWindow.days * MS_PER_DAY;
      const catNameMap = new Map<string, string>();
      for (const grp of categoryGroups) {
        for (const cat of grp.categories) {
          catNameMap.set(cat.id, cat.name);
        }
      }
      const peopleNameMap = new Map(people.map(p => [p.id, p.name]));

      const checkedIds = new Set(enteredEvaluations.map(e => e.account.id));
      const relevantTxs = transactions
        .filter(tx => {
          if (tx.varianceTag === 'unrecovered_discount') return false;
          const ms = Date.parse(tx.date) || Date.parse(tx.createdAt);
          if (Number.isFinite(ms) && ms < cutoffMs) return false;
          if (checkedIds.size === 0) return true;
          return checkedIds.has(tx.accountId) || (tx.toAccountId ? checkedIds.has(tx.toAccountId) : false) || mismatchedEvaluations.length > 0;
        })
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 75)
        .map(tx => ({
          id: tx.id,
          date: tx.date,
          type: tx.type,
          amount: tx.amount,
          accountId: tx.accountId,
          toAccountId: tx.toAccountId,
          note: tx.note || tx.type,
          categoryName: tx.categoryId ? catNameMap.get(tx.categoryId) : undefined,
          isRateUnconfirmed: tx.isRateUnconfirmed || undefined,
          originalCurrency: tx.originalCurrency,
          originalAmount: tx.originalAmount,
          receivedAmount: tx.receivedAmount,
          owedByPersonName: tx.owedByPersonId ? peopleNameMap.get(tx.owedByPersonId) : undefined,
          owedAmount: tx.owedAmount,
          isSettled: tx.isSettled,
          recurringRuleId: tx.recurringRuleId,
          varianceTag: tx.varianceTag,
        }));

      const result = await requestBalanceDetective(
        {
          mainCurrency,
          todayDate: getLocalTodayDateString(),
          windowDays: adaptiveWindow.days,
          windowReason: adaptiveWindow.reason,
          accounts: accountEvaluations.map(ev => ({
            id: ev.account.id,
            name: ev.account.name,
            type: ev.account.type,
            skeiBalance: ev.skeiBalance,
            actualBalance: ev.actualBalance,
            discrepancy: ev.discrepancy,
            lastReconciledAt: ev.account.lastReconciledAt ?? null,
          })),
          recentTransactions: relevantTxs,
          activeRecurring: recurringMovements
            .filter(r => r.isActive)
            .slice(0, 25)
            .map(r => ({
              id: r.id,
              type: r.type,
              amount: r.amount,
              accountId: r.accountId,
              toAccountId: r.toAccountId,
              note: r.note,
              frequency: r.frequency,
              nextDueDate: r.nextDueDate,
              lastGeneratedDate: r.lastGeneratedDate,
            })),
        },
        controller.signal
      );

      setAiResult(result);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      if (err instanceof AIRequestError && (err.status === 429 || err.code === 'RESOURCE_EXHAUSTED')) {
        setAiCooldownUntil(Date.now() + 60_000);
        setAiError(err.message);
      } else {
        setAiError(
          err instanceof Error
            ? err.message
            : isIt
            ? 'Impossibile avviare il Detective IA al momento.'
            : 'Unable to run AI Detective right now.'
        );
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleConfirmAndFinish = () => {
    const nowIso = new Date().toISOString();
    for (const ev of enteredEvaluations) {
      if (ev.isExactMatch && !ev.isAdjusted && ev.actualBalance !== null) {
        updateAccount(ev.account.id, {
          lastReconciledAt: nowIso,
          lastReconciledBalance: ev.actualBalance,
        });
      }
    }
    onClose();
  };

  const anyInputFilled = enteredEvaluations.length > 0;
  const untouchedCount = accountEvaluations.filter(ev => !ev.raw).length;
  const readyToStampCount = enteredEvaluations.filter(e => e.isExactMatch && !e.isAdjusted).length;

  const isInline = variant === 'inline';

  return (
    <>
      <div className={isInline ? 'space-y-4 min-w-0' : 'flex flex-col flex-1 min-h-0 overflow-hidden'}>
        {/* Header / Step Tracker */}
        {isInline ? (
          sessionAccounts.length > 0 && (
            <div className="space-y-2 pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                <span>
                  {phase === 'enter'
                    ? isIt
                      ? `Passo 1 di 2 · Inserisci i saldi reali (${sessionAccounts.length} ${sessionAccounts.length === 1 ? 'conto' : 'conti'})`
                      : `Step 1 of 2 · Enter actual balances (${sessionAccounts.length} ${sessionAccounts.length === 1 ? 'account' : 'accounts'})`
                    : isIt
                    ? `Passo 2 di 2 · Confronto tra conti (${enteredEvaluations.length} verificati)`
                    : `Step 2 of 2 · Cross-account comparison (${enteredEvaluations.length} checked)`}
                </span>
                <span className="font-mono tabular-nums font-semibold text-zinc-700 dark:text-zinc-300">
                  {phase === 'enter' ? '1 / 2' : '2 / 2'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div className="h-1.5 rounded-full bg-zinc-950 dark:bg-zinc-100" />
                <div
                  className={`h-1.5 rounded-full transition-colors duration-200 ${
                    phase === 'review'
                      ? 'bg-zinc-950 dark:bg-zinc-100'
                      : 'bg-zinc-200 dark:bg-zinc-800'
                  }`}
                />
              </div>
            </div>
          )
        ) : (
          <div
            data-sheet-handle={isMobile ? 'true' : undefined}
            onPointerDown={isMobile ? onHandlePointerDown : undefined}
            className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 shrink-0 space-y-3 touch-pan-x"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                  <Scale className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                    {isIt ? 'Verifica Saldi' : 'Balance Check'}
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {sessionAccounts.length === 0
                      ? isIt ? 'Nessun conto attivo' : 'No active accounts'
                      : phase === 'enter'
                      ? isIt
                        ? `Passo 1 di 2 · Inserisci i saldi reali (${sessionAccounts.length} ${sessionAccounts.length === 1 ? 'conto' : 'conti'})`
                        : `Step 1 of 2 · Enter actual balances (${sessionAccounts.length} ${sessionAccounts.length === 1 ? 'account' : 'accounts'})`
                      : isIt
                      ? `Passo 2 di 2 · Confronto tra conti (${enteredEvaluations.length} verificati)`
                      : `Step 2 of 2 · Cross-account comparison (${enteredEvaluations.length} checked)`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                aria-label="Close balance check"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 2-step progress track */}
            {sessionAccounts.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5">
                <div className="h-1.5 rounded-full bg-zinc-950 dark:bg-zinc-100" />
                <div
                  className={`h-1.5 rounded-full transition-colors duration-200 ${
                    phase === 'review'
                      ? 'bg-zinc-950 dark:bg-zinc-100'
                      : 'bg-zinc-200 dark:bg-zinc-800'
                  }`}
                />
              </div>
            )}
          </div>
        )}

        {/* Inline feedback banner */}
        <AnimatePresence initial={false}>
          {actionToast && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className={
                isInline
                  ? 'rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-900/60 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2 shrink-0'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200/80 dark:border-emerald-900/60 px-5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2 shrink-0'
              }
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{actionToast}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrollable / Natural Flow Body */}
        <div
          ref={scrollBodyRef}
          className={
            isInline
              ? 'min-w-0'
              : 'flex-1 overflow-y-auto overscroll-contain p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]'
          }
        >
            {sessionAccounts.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 space-y-2">
                <Landmark className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                  {isIt ? 'Nessun conto attivo da verificare' : 'No active accounts to check'}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {isIt
                    ? 'Aggiungi o ripristina un conto in Conti o Impostazioni.'
                    : 'Add or unarchive an account in Accounts or Settings first.'}
                </p>
              </div>
            ) : (
              <AnimatePresence mode="wait" custom={navDir}>
                {phase === 'enter' ? (
                  <motion.div
                    key="phase-enter"
                    initial={{ opacity: 0, x: navDir * 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: navDir * -20 }}
                    transition={{ duration: 0.18, ease: EASE_SETTLE }}
                    className="space-y-4"
                  >
                    {/* Phase 1 Toolbar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-0.5">
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                        {isIt
                          ? 'Inserisci prima i saldi reali di portafogli e banche. Lascia vuoto per saltare un conto; i suggerimenti incrociati verranno calcolati nel passo successivo.'
                          : 'Type each real wallet or bank balance first. Leave blank to skip an account; suggestions run across all entered accounts together next.'}
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        {anyInputFilled && (
                          <button
                            type="button"
                            onClick={handleClearAllInputs}
                            className="min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{isIt ? 'Azzera' : 'Clear'}</span>
                          </button>
                        )}
                        {untouchedCount > 0 && (
                          <button
                            type="button"
                            onClick={handleMatchUntouched}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {anyInputFilled
                              ? isIt ? 'Allinea Rimanenti' : 'Match Remaining'
                              : isIt ? 'Allinea Tutti' : 'Match All'}
                          </button>
                        )}
                      </div>
                    </div>

                    {restrictedSharedAccounts.length > 0 && (
                      <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/70 text-xs text-zinc-600 dark:text-zinc-300 flex items-start gap-2">
                        <Users className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
                        <span>
                          {isIt ? (
                            <>
                              {restrictedSharedAccounts.length === 1 ? 'Il conto condiviso' : 'I conti condivisi'}{' '}
                              <strong className="text-zinc-900 dark:text-zinc-100">
                                {restrictedSharedAccounts.map(a => a.name).join(', ')}
                              </strong>{' '}
                              {restrictedSharedAccounts.length === 1
                                ? 'è gestito dal proprietario o dai co-gestori ed è escluso dalle verifiche saldo.'
                                : 'sono gestiti dal proprietario o dai co-gestori e sono esclusi dalle verifiche saldo.'}
                            </>
                          ) : (
                            <>
                              Shared {restrictedSharedAccounts.length === 1 ? 'account' : 'accounts'}{' '}
                              <strong className="text-zinc-900 dark:text-zinc-100">
                                {restrictedSharedAccounts.map(a => a.name).join(', ')}
                              </strong>{' '}
                              {restrictedSharedAccounts.length === 1 ? 'is' : 'are'} managed by the owner or co-managers and excluded from balance check edits.
                            </>
                          )}
                        </span>
                      </div>
                    )}

                    {/* Account Entry Rows */}
                    <div className="space-y-2.5">
                      {accountEvaluations.map((ev, idx) => {
                        const { account, skeiBalance, raw, isEntered, discrepancy, isExactMatch, checkStatus } = ev;
                        const AccIcon = getIcon(account.icon, Landmark);
                        const isFocusedInitial = initialAccountId === account.id;

                        return (
                          <div
                            key={account.id}
                            className={`p-3.5 sm:p-4 rounded-2xl border transition-colors ${
                              isFocusedInitial
                                ? 'border-zinc-400 dark:border-zinc-600 bg-zinc-50/70 dark:bg-zinc-800/35'
                                : 'border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3 mb-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                                  <AccIcon
                                    className="w-4 h-4"
                                    style={{
                                      color: resolveAccountColor(account, resolvedTheme === 'dark'),
                                    }}
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="font-semibold text-sm text-zinc-950 dark:text-white truncate">
                                    {account.name}
                                  </div>
                                  <div className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 flex-wrap">
                                    <span>
                                      {account.institution ? `${account.institution} · ` : ''}
                                      {getLocalizedAccountTypeLabel(account.type, language)}
                                    </span>
                                    <span>·</span>
                                    {checkStatus.isOverdue ? (
                                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                                        <Clock className="w-3 h-3 shrink-0" />
                                        <span>{checkStatus.label}</span>
                                      </span>
                                    ) : (
                                      <span>{checkStatus.label}</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Live delta preview */}
                              <div className="text-right shrink-0">
                                {!isEntered ? (
                                  <span className="text-xs text-zinc-400 dark:text-zinc-500">
                                    {isIt ? 'Saltato' : 'Skipped'}
                                  </span>
                                ) : isExactMatch ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>{isIt ? 'Coincide' : 'Match'}</span>
                                  </span>
                                ) : (
                                  <span
                                    className={`inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums ${
                                      (discrepancy ?? 0) > 0
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                  >
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    <span>
                                      {(discrepancy ?? 0) > 0 ? '+' : ''}
                                      {formatEUR(discrepancy ?? 0)}
                                    </span>
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-stretch">
                              {/* Skei Balance (read-only) */}
                              <div className="sm:col-span-5 px-3 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/75 dark:border-zinc-800 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 block">
                                    {isIt ? 'Saldo Skei' : 'Skei Balance'}
                                  </span>
                                  <span className="font-mono text-sm font-bold text-zinc-950 dark:text-white tabular-nums">
                                    {formatEUR(skeiBalance)}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActualInputs(prev => ({
                                      ...prev,
                                      [account.id]: numberToInputString(skeiBalance, false),
                                    }))
                                  }
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold text-zinc-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  {isIt ? 'Coincide' : 'Matches'}
                                </button>
                              </div>

                              {/* Actual Balance Input */}
                              <div className="sm:col-span-7 px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950/40 focus-within:border-zinc-950 dark:focus-within:border-zinc-300 transition-colors flex items-center gap-2 min-h-[48px]">
                                <span className="font-mono text-sm font-bold text-zinc-400 dark:text-zinc-500 shrink-0">
                                  {mainCurrencySymbol}
                                </span>
                                <input
                                  ref={el => {
                                    inputRefs.current[account.id] = el;
                                  }}
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={isIt ? `Saldo reale per ${account.name}` : `Actual balance for ${account.name}`}
                                  placeholder={isIt ? `Reale (${account.type === 'cash' ? 'contanti' : 'app banca'})` : `Actual (${account.type === 'cash' ? 'wallet' : 'bank app'})`}
                                  value={raw}
                                  onChange={e => {
                                    const nextVal = normalizeDecimalInput(e.target.value);
                                    setActualInputs(prev => ({
                                      ...prev,
                                      [account.id]: nextVal,
                                    }));
                                    setAiResult(null);
                                  }}
                                  onBlur={() => {
                                    if (raw && raw !== '-' && raw !== ',' && raw !== '.') {
                                      setActualInputs(prev => ({
                                        ...prev,
                                        [account.id]: roundDecimalString(raw, false),
                                      }));
                                    }
                                  }}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const nextAcc = accountEvaluations[idx + 1]?.account;
                                      if (nextAcc && inputRefs.current[nextAcc.id]) {
                                        inputRefs.current[nextAcc.id]?.focus();
                                      } else if (enteredEvaluations.length > 0) {
                                        handleGoToReview();
                                      }
                                    }
                                  }}
                                  className="w-full min-w-0 bg-transparent font-mono text-base font-bold text-zinc-950 dark:text-white tabular-nums focus:outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-600 placeholder:font-sans placeholder:text-xs placeholder:font-normal"
                                />
                                {raw && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActualInputs(prev => {
                                        const next = { ...prev };
                                        delete next[account.id];
                                        return next;
                                      })
                                    }
                                    className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                                    aria-label={`Clear ${account.name} input`}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="phase-review"
                    initial={{ opacity: 0, x: navDir * 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: navDir * -20 }}
                    transition={{ duration: 0.18, ease: EASE_SETTLE }}
                    className="space-y-5"
                  >
                    {/* Holistic Cross-Account Summary Strip */}
                    <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/35 overflow-hidden">
                      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200/80 dark:divide-zinc-800">
                        <div className="p-3.5">
                          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 block">
                            {isIt ? 'Conti Verificati' : 'Checked Accounts'}
                          </span>
                          <div className="font-mono text-base font-bold text-zinc-950 dark:text-white tabular-nums mt-0.5">
                            {enteredEvaluations.length} / {sessionAccounts.length}
                          </div>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">
                            {matchedEvaluations.length} {isIt ? 'allineati' : 'matched'} · {mismatchedEvaluations.length} {isIt ? 'diversi' : 'off'}
                          </span>
                        </div>

                        <div className="p-3.5">
                          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 block">
                            {isIt ? 'Totale Skei vs Reale' : 'Skei vs Actual Total'}
                          </span>
                          <div className="font-mono text-sm font-bold text-zinc-950 dark:text-white tabular-nums mt-1">
                            {formatEUR(totalsSummary.totalSkei)}
                          </div>
                          <div className="font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                            {isIt ? 'Reale:' : 'Actual:'} {formatEUR(totalsSummary.totalActual)}
                          </div>
                        </div>

                        <div className="p-3.5">
                          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 block">
                            {isIt ? 'Differenza Netta Combinata' : 'Net Combined Gap'}
                          </span>
                          <div
                            className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
                              Math.abs(totalsSummary.netGap) < 0.01
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : totalsSummary.netGap > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {totalsSummary.netGap > 0 ? '+' : ''}
                            {formatEUR(totalsSummary.netGap)}
                          </div>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">
                            {mismatchedEvaluations.length === 0
                              ? isIt
                                ? 'Tutti i conti sono allineati'
                                : 'All accounts balanced'
                              : Math.abs(totalsSummary.netGap) < 0.01
                              ? isIt
                                ? 'Si compensano tra i conti'
                                : 'Offsets across accounts'
                              : isIt
                              ? 'Differenza netta non spiegata'
                              : 'Unexplained net difference'}
                          </span>
                        </div>
                      </div>

                      {/* Holistic status callout */}
                      <div className="px-4 py-2.5 border-t border-zinc-200/80 dark:border-zinc-800 bg-white/70 dark:bg-zinc-900/50 text-xs flex items-center gap-2">
                        {mismatchedEvaluations.length === 0 ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="text-zinc-700 dark:text-zinc-300">
                              {isIt
                                ? 'Tutti i conti verificati coincidono. Puoi confermare ora o usare il Detective IA per un doppio controllo.'
                                : 'Every checked account lines up. You can confirm now or optionally run AI Detective to double-check recent movements.'}
                            </span>
                          </>
                        ) : Math.abs(totalsSummary.netGap) < 0.01 ? (
                          <>
                            <ArrowLeftRight className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span className="text-zinc-700 dark:text-zinc-300">
                              {isIt ? (
                                <>
                                  Le differenze si annullano a <strong className="font-mono tabular-nums">{formatEUR(0)}</strong> — probabile trasferimento mancante o movimento registrato sul conto sbagliato.
                                </>
                              ) : (
                                <>
                                  Individual gaps cancel out to <strong className="font-mono tabular-nums">{formatEUR(0)}</strong> total — likely an unlogged transfer or an entry saved on the wrong account.
                                </>
                              )}
                            </span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span className="text-zinc-700 dark:text-zinc-300">
                              {isIt
                                ? 'Esamina i suggerimenti incrociati qui sotto, usa il Detective IA o registra una rettifica di saldo.'
                                : 'Review cross-account suggestions below, inspect with AI Detective, or log a balance adjustment on remaining gaps.'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Automatic Cross-Account Suggestions (Local Heuristic Detective) */}
                    {mismatchedEvaluations.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 px-0.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                            <ArrowLeftRight className="w-3.5 h-3.5 text-zinc-500" />
                            <span>{isIt ? 'Suggerimenti Incrociati' : 'Cross-Account Suggestions'}</span>
                          </span>
                          {crossAccountClues.length > 0 && (
                            <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                              {crossAccountClues.length}{' '}
                              {isIt
                                ? crossAccountClues.length === 1
                                  ? 'suggerimento'
                                  : 'suggerimenti'
                                : crossAccountClues.length === 1
                                ? 'suggestion'
                                : 'suggestions'}
                            </span>
                          )}
                        </div>

                        {crossAccountClues.length === 0 ? (
                          <div className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/25 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            {isIt
                              ? 'Nessuno scambio singolo, trasferimento mancante o duplicato trovato automaticamente. Prova il Detective IA qui sotto o espandi un conto.'
                              : 'No exact single-movement swaps, missing transfers, or duplicates matched automatically. Try AI Detective below or expand an account to review movements.'}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {crossAccountClues.map(({ clue, primaryAccountName }) => {
                              const isHigh = clue.confidence === 'high';
                              return (
                                <div
                                  key={`${clue.id}-${clue.fix.kind}`}
                                  className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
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
                                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                      <span className="font-semibold text-xs sm:text-[13px] text-zinc-950 dark:text-white">
                                        {clue.title}
                                      </span>
                                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                                        · {primaryAccountName}
                                      </span>
                                      {isHigh && (
                                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                                          · {isIt ? 'Corrispondenza probabile' : 'Likely match'}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                                      {clue.subtitle}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                                    {clue.primaryTx && clue.fix.kind !== 'edit_transaction' && (
                                      <button
                                        type="button"
                                        onClick={() => setEditingTx(clue.primaryTx!)}
                                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                        title={isIt ? 'Modifica movimento' : 'Edit movement'}
                                        aria-label={isIt ? 'Modifica movimento' : 'Edit movement'}
                                      >
                                        <Edit2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => handleApplyClueFix(clue)}
                                      className={`min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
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
                    )}

                    {/* Optional AI Detective Card */}
                    <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0 mt-0.5">
                            <ScanSearch className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-[13px] font-bold text-zinc-950 dark:text-white flex items-center gap-1.5 flex-wrap">
                              <span>{isIt ? 'Detective IA' : 'AI Detective'}</span>
                              <span className="font-normal text-xs text-zinc-500 dark:text-zinc-400">
                                · {isIt ? 'Scansione approfondita opzionale' : 'Optional deep scan'}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                              {isIt ? (
                                <>
                                  Analizza <span className="font-medium text-zinc-700 dark:text-zinc-300">{adaptiveWindow.reason}</span> tra conti, regole ricorrenti e debiti.
                                </>
                              ) : (
                                <>
                                  Inspects <span className="font-medium text-zinc-700 dark:text-zinc-300">{adaptiveWindow.reason}</span> across accounts, recurring rules &amp; debts for discrepancies or unusual activity.
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleRunAIDetective}
                          disabled={aiLoading || aiCooldownRemaining > 0}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                        >
                          {aiLoading ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{isIt ? 'Analisi…' : 'Scanning…'}</span>
                            </>
                          ) : aiCooldownRemaining > 0 ? (
                            <span>{isIt ? `Attendi ${aiCooldownRemaining}s` : `Wait ${aiCooldownRemaining}s`}</span>
                          ) : (
                            <>
                              <ScanSearch className="w-3.5 h-3.5" />
                              <span>
                                {aiResult
                                  ? isIt
                                    ? `Rianalizza (${adaptiveWindow.days}g)`
                                    : `Re-scan (${adaptiveWindow.days}d)`
                                  : isIt
                                  ? `Analizza ultimi ${adaptiveWindow.days} giorni`
                                  : `Scan Last ${adaptiveWindow.days} Days`}
                              </span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Context window toggle when adaptive < 30 days */}
                      {adaptiveWindow.days < 30 || useExtendedWindow ? (
                        <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                          <span>
                            {isIt
                              ? 'La finestra si adatta automaticamente all’ultima verifica (oppure estendi a 30 giorni).'
                              : 'Window adjusts automatically to your last check (or override to 30 days).'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setUseExtendedWindow(prev => !prev);
                              setAiResult(null);
                            }}
                            className="font-semibold text-zinc-700 dark:text-zinc-200 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {useExtendedWindow
                              ? isIt
                                ? 'Usa finestra contesto'
                                : 'Use Context Window'
                              : isIt
                              ? 'Estendi a 30g'
                              : 'Extend to 30d'}
                          </button>
                        </div>
                      ) : null}

                      {aiError && (
                        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{aiError}</span>
                        </div>
                      )}

                      {aiResult && (
                        <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                          <div className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed bg-zinc-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-zinc-200/70 dark:border-zinc-800">
                            <span className="font-semibold text-zinc-950 dark:text-white">
                              {isIt ? `Riepilogo (${aiResult.windowDays}g): ` : `Summary (${aiResult.windowDays}d): `}
                            </span>
                            {aiResult.summary}
                          </div>

                          {aiResult.findings.length === 0 ? (
                            <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>
                                {isIt
                                  ? 'Nessuna discrepanza o movimento insolito trovato in questo periodo.'
                                  : 'No discrepancies or unusual entries spotted in this window.'}
                              </span>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {aiResult.findings.map((finding, idx) => {
                                const accName = finding.accountId
                                  ? accounts.find(a => a.id === finding.accountId)?.name
                                  : undefined;
                                const linkedTx =
                                  finding.transactionIds && finding.transactionIds.length > 0
                                    ? transactions.find(t => t.id === finding.transactionIds![0])
                                    : undefined;

                                return (
                                  <div
                                    key={`${finding.title}-${idx}`}
                                    className="p-3 rounded-xl border border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-800/25 space-y-2"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0 space-y-0.5">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          {finding.kind === 'unusual' ? (
                                            <Eye className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                          ) : (
                                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                          )}
                                          <span className="text-xs font-bold text-zinc-950 dark:text-white">
                                            {finding.title}
                                          </span>
                                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                            ·{' '}
                                            {finding.kind === 'unusual'
                                              ? isIt
                                                ? 'Insolito'
                                                : 'Unusual'
                                              : isIt
                                              ? 'Discrepanza'
                                              : 'Discrepancy'}
                                            {accName ? ` · ${accName}` : ''}
                                          </span>
                                        </div>
                                        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                                          {finding.explanation}
                                        </p>
                                      </div>
                                    </div>

                                    {(linkedTx || finding.suggestedTransfer || finding.suggestedMove) && (
                                      <div className="flex items-center gap-2 flex-wrap pt-0.5">
                                        {finding.suggestedTransfer && (
                                          <button
                                            type="button"
                                            onClick={() => handleApplyAiFindingAction(finding)}
                                            className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                          >
                                            <ArrowLeftRight className="w-3 h-3" />
                                            <span>
                                              {isIt
                                                ? `Registra trasferimento ${formatEUR(finding.suggestedTransfer.amount)}`
                                                : `Log ${formatEUR(finding.suggestedTransfer.amount)} transfer`}
                                            </span>
                                          </button>
                                        )}
                                        {finding.suggestedMove && (
                                          <button
                                            type="button"
                                            onClick={() => handleApplyAiFindingAction(finding)}
                                            className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                          >
                                            <ArrowLeftRight className="w-3 h-3" />
                                            <span>
                                              {isIt ? 'Sposta su ' : 'Move to '}
                                              {accounts.find(
                                                a => a.id === finding.suggestedMove!.toAccountId
                                              )?.name || (isIt ? 'Conto' : 'Account')}
                                            </span>
                                          </button>
                                        )}
                                        {linkedTx && (
                                          <button
                                            type="button"
                                            onClick={() => setEditingTx(linkedTx)}
                                            className="min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                          >
                                            <Edit2 className="w-3 h-3" />
                                            <span>
                                              {isIt ? 'Ispeziona ' : 'Inspect '}
                                              &ldquo;{linkedTx.note || linkedTx.type}&rdquo;
                                            </span>
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Dedicated Visible Balance Adjustment Fallback for Unresolved Accounts */}
                    {mismatchedEvaluations.length > 0 && (
                      <div className="p-4 rounded-2xl border border-sky-200/90 dark:border-sky-900/60 bg-sky-50/55 dark:bg-sky-950/20 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs sm:text-[13px] font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                              <Scale className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                              <span>
                                {isIt
                                  ? 'Non trovi la differenza? Registra Rettifica di Saldo'
                                  : 'Cannot trace the difference? Log Balance Adjustment'}
                              </span>
                            </h4>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed">
                              {isIt ? (
                                <>
                                  Registra una <span className="font-semibold text-zinc-800 dark:text-zinc-200">Rettifica di Saldo</span> dedicata per allineare il saldo reale e il Patrimonio Netto senza influire sulle statistiche di spesa o entrata.
                                </>
                              ) : (
                                <>
                                  Records a dedicated <span className="font-semibold text-zinc-800 dark:text-zinc-200">Balance Adjustment</span> entry to match your real balance and Net Worth without counting toward spending or income stats.
                                </>
                              )}
                            </p>
                          </div>

                          {mismatchedEvaluations.length > 1 && (
                            <button
                              type="button"
                              onClick={handleLogAllRemainingAdjustments}
                              className="min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                            >
                              <Scale className="w-3.5 h-3.5" />
                              <span>
                                {isIt
                                  ? `Rettifica Tutti (${mismatchedEvaluations.length})`
                                  : `Adjust All (${mismatchedEvaluations.length})`}
                              </span>
                            </button>
                          )}
                        </div>

                        <div className="space-y-2.5">
                          {mismatchedEvaluations.map(ev => {
                            const { account, skeiBalance, actualBalance, discrepancy } = ev;
                            if (actualBalance === null || discrepancy === null) return null;
                            const AccIcon = getIcon(account.icon, Landmark);

                            return (
                              <div
                                key={`adj-${account.id}`}
                                className="p-3 rounded-xl border border-sky-200/80 dark:border-sky-900/50 bg-white dark:bg-zinc-900 space-y-2.5"
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                                      <AccIcon
                                        className="w-4 h-4"
                                        style={{
                                          color: resolveAccountColor(account, resolvedTheme === 'dark'),
                                        }}
                                      />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                                        {account.name}
                                      </div>
                                      <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                                        Skei {formatEUR(skeiBalance)} → {isIt ? 'Reale' : 'Actual'} {formatEUR(actualBalance)}
                                      </div>
                                    </div>
                                  </div>

                                  <span
                                    className={`font-mono text-xs sm:text-sm font-bold tabular-nums shrink-0 ${
                                      discrepancy > 0
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                  >
                                    {discrepancy > 0 ? '+' : ''}
                                    {formatEUR(discrepancy)}
                                  </span>
                                </div>

                                <div className="flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    value={adjustmentNotes[account.id] || ''}
                                    onChange={e =>
                                      setAdjustmentNotes(prev => ({
                                        ...prev,
                                        [account.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={
                                      isIt
                                        ? `Nota opzionale (es. Verifica settimanale ${account.name})`
                                        : `Optional note (e.g., Weekly ${account.name} check)`
                                    }
                                    className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-950 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleLogAdjustment(account, skeiBalance, actualBalance, discrepancy)
                                    }
                                    className="min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    <Scale className="w-3.5 h-3.5" />
                                    <span>
                                      {isIt
                                        ? `Registra Rettifica ${discrepancy > 0 ? '+' : ''}${formatEUR(discrepancy)}`
                                        : `Log ${discrepancy > 0 ? '+' : ''}${formatEUR(discrepancy)} Adjustment`}
                                    </span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Per-Account Breakdown & Recent Movements Inspector */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                          {isIt ? 'Dettaglio per Conto' : 'Account Breakdown'}
                        </span>
                        <span className="text-xs text-zinc-400 dark:text-zinc-500">
                          {isIt
                            ? 'Espandi un conto per controllare i movimenti recenti'
                            : 'Expand any account to inspect recent movements'}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {enteredEvaluations.map(ev => {
                          const {
                            account,
                            skeiBalance,
                            actualBalance,
                            discrepancy,
                            isExactMatch,
                            isAdjusted,
                            adjustedDelta,
                          } = ev;
                          const AccIcon = getIcon(account.icon, Landmark);
                          const isExpanded = !!expandedAccountIds[account.id];
                          const accTxs = recentTxsByAccount[account.id] || [];
                          const gap = discrepancy ?? 0;

                          return (
                            <div
                              key={account.id}
                              className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAccountIds(prev => ({
                                    ...prev,
                                    [account.id]: !prev[account.id],
                                  }))
                                }
                                className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                                    <AccIcon
                                      className="w-4 h-4"
                                      style={{
                                        color: resolveAccountColor(account, resolvedTheme === 'dark'),
                                      }}
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-semibold text-xs sm:text-sm text-zinc-950 dark:text-white truncate">
                                      {account.name}
                                    </div>
                                    <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums truncate">
                                      Skei {formatEUR(skeiBalance)} · {isIt ? 'Reale' : 'Actual'} {formatEUR(actualBalance ?? 0)}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2.5 shrink-0">
                                  {isAdjusted ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 font-mono tabular-nums">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>
                                        {isIt ? 'Rettificato' : 'Adjusted'} {(adjustedDelta ?? 0) > 0 ? '+' : ''}
                                        {formatEUR(adjustedDelta ?? 0)}
                                      </span>
                                    </span>
                                  ) : isExactMatch ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>
                                        {fixedByEditMap[account.id]
                                          ? isIt
                                            ? 'Sistemato'
                                            : 'Fixed'
                                          : isIt
                                          ? 'Corrisponde'
                                          : 'Exact match'}
                                      </span>
                                    </span>
                                  ) : (
                                    <span
                                      className={`inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums ${
                                        gap > 0
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-rose-600 dark:text-rose-400'
                                      }`}
                                    >
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                      <span>
                                        {gap > 0 ? '+' : ''}
                                        {formatEUR(gap)}
                                      </span>
                                    </span>
                                  )}

                                  {isExpanded ? (
                                    <ChevronUp className="w-4 h-4 text-zinc-400" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4 text-zinc-400" />
                                  )}
                                </div>
                              </button>

                              {isExpanded && (
                                <div className="border-t border-zinc-100 dark:border-zinc-800 p-3.5 space-y-3 bg-zinc-50/50 dark:bg-zinc-950/30">
                                  {/* Recent movements on this account */}
                                  {accTxs.length > 0 && (
                                    <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
                                      <div className="px-3 py-2 border-b border-zinc-100 dark:border-zinc-800 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                                        {isIt ? 'Movimenti recenti' : 'Recent movements'}
                                      </div>
                                      <div className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-48 overflow-y-auto">
                                        {accTxs.map(tx => {
                                          const isIncoming =
                                            tx.type === 'transfer' && tx.toAccountId === account.id;
                                          const signed =
                                            tx.type === 'income'
                                              ? tx.amount
                                              : tx.type === 'expense'
                                              ? -tx.amount
                                              : isIncoming
                                              ? tx.receivedAmount ?? tx.amount
                                              : -tx.amount;

                                          return (
                                            <button
                                              key={tx.id}
                                              type="button"
                                              onClick={() => setEditingTx(tx)}
                                              className="w-full px-3 py-2 flex items-center justify-between gap-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
                                            >
                                              <div className="min-w-0">
                                                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                                  {tx.note || tx.type}
                                                </div>
                                                <div className="text-[11px] text-zinc-400 dark:text-zinc-500">
                                                  {formatShortDate(tx.date, language)}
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
                                                {formatCurrency(signed, tx.mainCurrency || mainCurrency)}
                                              </span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {/* Quick note when no recent movements exist */}
                                  {accTxs.length === 0 && (
                                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                                      {isIt
                                        ? `Nessun movimento recente registrato su ${account.name}.`
                                        : `No recent movements logged on ${account.name}.`}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {skippedEvaluations.length > 0 && (
                        <div className="px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-between gap-2">
                          <span className="truncate">
                            {isIt ? 'Saltati:' : 'Skipped:'} {skippedEvaluations.map(s => s.account.name).join(', ')}
                          </span>
                          <button
                            type="button"
                            onClick={handleBackToEnter}
                            className="font-semibold text-zinc-700 dark:text-zinc-300 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {isIt ? 'Inserisci saldi' : 'Enter balances'}
                          </button>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            )}
        </div>

        {/* Footer Navigation */}
        <div
          className={
            isInline
              ? 'pt-3.5 border-t border-zinc-100 dark:border-zinc-800 shrink-0 flex items-center justify-between gap-3'
              : 'px-5 py-3.5 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 shrink-0 flex items-center justify-between gap-3'
          }
        >
            {sessionAccounts.length === 0 ? (
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[42px] py-2.5 px-4 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer"
              >
                {isIt ? 'Chiudi' : 'Close'}
              </button>
            ) : phase === 'enter' ? (
              <>
                <div className="min-w-0 text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  {enteredEvaluations.length === 0 ? (
                    <span>
                      {isIt ? `0 di ${sessionAccounts.length} inseriti` : `0 of ${sessionAccounts.length} entered`}
                    </span>
                  ) : (
                    <span>
                      {enteredEvaluations.length}/{sessionAccounts.length} {isIt ? 'inseriti · Scostamento' : 'entered · Net gap'}{' '}
                      <strong
                        className={
                          Math.abs(totalsSummary.netGap) < 0.01
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-zinc-900 dark:text-zinc-100'
                        }
                      >
                        {totalsSummary.netGap > 0 ? '+' : ''}
                        {formatEUR(totalsSummary.netGap)}
                      </strong>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleGoToReview}
                  disabled={enteredEvaluations.length === 0}
                  className="min-h-[42px] py-2.5 px-4 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>{isIt ? 'Confronta Tutti' : 'Compare All'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleBackToEnter}
                  className="min-h-[42px] px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{isIt ? 'Modifica Saldi' : 'Edit Balances'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleConfirmAndFinish}
                  className={`flex-1 min-h-[42px] py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    readyToStampCount > 0 && mismatchedEvaluations.length === 0
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                      : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>
                    {mismatchedEvaluations.length === 0
                      ? readyToStampCount > 0
                        ? isIt ? 'Conferma Tutti e Fine' : 'Confirm All & Finish'
                        : isIt ? 'Fine' : 'Done'
                      : readyToStampCount > 0
                      ? isIt ? `Conferma ${readyToStampCount} e Fine` : `Confirm ${readyToStampCount} Matched & Finish`
                      : isIt ? `Fine (${mismatchedEvaluations.length} non risolti)` : `Finish (${mismatchedEvaluations.length} Unresolved)`}
                  </span>
                </button>
              </>
            )}
        </div>
      </div>

      {/* Full Transaction Editor layered cleanly above Balance Check / Settings */}
      <TransactionEditModal
        isOpen={isActive && !!editingTx}
        transaction={editingTx}
        onClose={() => setEditingTx(null)}
        onSaved={() => {
          if (editingTx) {
            markEditedAccounts(
              editingTx.toAccountId
                ? [editingTx.accountId, editingTx.toAccountId]
                : [editingTx.accountId]
            );
          }
          showFeedback(
            isIt ? 'Movimento aggiornato — saldi ricalcolati' : 'Movement updated — balances recalculated'
          );
        }}
        onDeleted={() => {
          if (editingTx) {
            markEditedAccounts(
              editingTx.toAccountId
                ? [editingTx.accountId, editingTx.toAccountId]
                : [editingTx.accountId]
            );
          }
          showFeedback(
            isIt ? 'Movimento eliminato — saldi ricalcolati' : 'Movement deleted — balances recalculated'
          );
        }}
        zIndexClass="z-[110]"
      />
    </>
  );
};

export const BalanceCheckModal: React.FC<BalanceCheckModalProps> = ({
  isOpen,
  onClose,
  initialAccountId = null,
}) => {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [isEditingTx, setIsEditingTx] = useState(false);

  useScrollLock(isOpen);
  const { sheetRef, pullY, onHandlePointerDown } = useBottomSheetPull({
    isOpen: isOpen && !isEditingTx,
    isMobile,
    onClose,
  });

  if (typeof document === 'undefined') return null;

  return createPortal(
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="balance-check-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={BACKDROP_TRANSITION}
            onClick={e => {
              if (e.target === e.currentTarget && !isEditingTx) onClose();
            }}
            className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-0 md:p-6 bg-zinc-950/65 backdrop-blur-xs cursor-pointer touch-none overscroll-none"
          >
            <motion.div
              key="balance-check-frame"
              initial={{ opacity: 0, y: isMobile ? '100%' : 12, scale: isMobile ? 1 : 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: isMobile ? '100%' : 10, scale: isMobile ? 1 : 0.98 }}
              transition={SPRING_MODAL}
              className="w-full md:max-w-2xl flex justify-center pointer-events-none"
            >
              <motion.div
                ref={isMobile ? sheetRef : undefined}
                style={isMobile ? { y: pullY } : undefined}
                onClick={e => e.stopPropagation()}
                className="pointer-events-auto bg-white dark:bg-zinc-900 rounded-t-[32px] md:rounded-3xl border-t md:border border-zinc-200/90 dark:border-zinc-800 shadow-2xl w-full max-h-[92dvh] flex flex-col overflow-hidden text-zinc-900 dark:text-zinc-100 cursor-default touch-auto overscroll-contain"
              >
                {isMobile && (
                  <div
                    data-sheet-handle="true"
                    onPointerDown={onHandlePointerDown}
                    className="pt-2.5 pb-0.5 flex justify-center shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
                  >
                    <div className="w-12 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                  </div>
                )}
                <BalanceCheckContent
                  variant="modal"
                  isActive={isOpen}
                  isMobile={isMobile}
                  initialAccountId={initialAccountId}
                  onHandlePointerDown={onHandlePointerDown}
                  onEditingTransactionChange={setIsEditingTx}
                  onClose={onClose}
                />
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>,
    document.body
  );
};
