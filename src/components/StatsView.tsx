import React, { useState, useMemo, useRef, useEffect } from 'react';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Transaction } from '../types';
import { TagManageModal } from './TagManageModal';
import { TransactionEditModal } from './TransactionEditModal';
import { CategoryBreakdownSection } from './CategoryBreakdownSection';
import { NetBalanceChart } from './NetBalanceChart';
import { APP_DATE_LOCALE, formatShortDate, formatMonthYear, getLocalDateString, getLocalTodayDateString } from '../utils/format';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import {
  Plus,
  Tag,
  Pin,
  Check,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
} from 'lucide-react';

type PeriodFilter = 'D' | 'W' | 'M' | 'Y' | 'All' | 'Custom';

interface StatsViewProps {
  openNetChartSignal?: number;
}

export const StatsView: React.FC<StatsViewProps> = ({ openNetChartSignal }) => {
  const {
    transactions,
    tagSummaries,
    totalPendingOwed,
    formatEUR,
    exportCSV,
    exportJSON,
    importJSON,
    resetToInitial,
  } = useLedger();

  const [isTagModalOpen, setIsTagModalOpen] = useState(false);

  // Period filter: D = Today, W = This Week, M = This Month, Y = This Year, All = All Time, Custom
  const [period, setPeriod] = useState<PeriodFilter>('M');

  // Distribution section toggle: Expenses vs Income
  const [distKind, setDistKind] = useState<'expense' | 'income'>('expense');

  // Custom range
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return getLocalDateString(d);
  });
  const [customEnd, setCustomEnd] = useState(() => getLocalTodayDateString());

  // Selected tag recap state
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [tagRecapScope, setTagRecapScope] = useState<'all' | 'period'>('all');
  const tagRecapRef = useRef<HTMLDivElement>(null);

  // In-app toast feedback & modal confirm state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isResetConfirmOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsResetConfirmOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isResetConfirmOpen]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const [refDate, setRefDate] = useState<Date>(() => new Date());
  const [slideDirection, setSlideDirection] = useState<-1 | 1>(1);

  const handlePeriodChange = (newPeriod: PeriodFilter) => {
    setSlideDirection(1);
    setPeriod(newPeriod);
    setRefDate(new Date());
  };

  const { startDate, endDate, periodLabel, isCurrentPeriod } = useMemo(() => {
    const toLocalDateStr = (d: Date) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const today = new Date();
    const todayStr = toLocalDateStr(today);

    if (period === 'D') {
      const s = toLocalDateStr(refDate);
      const isToday = s === todayStr;
      const formatted = refDate.toLocaleDateString(APP_DATE_LOCALE, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      return {
        startDate: s,
        endDate: s,
        periodLabel: isToday ? `Today · ${formatted}` : formatted,
        isCurrentPeriod: isToday,
      };
    }

    if (period === 'W') {
      const d = new Date(refDate);
      const day = d.getDay();
      const diffToMon = d.getDate() - day + (day === 0 ? -6 : 1);
      const monDate = new Date(d.getFullYear(), d.getMonth(), diffToMon);
      const sunDate = new Date(monDate.getFullYear(), monDate.getMonth(), monDate.getDate() + 6);
      const s = toLocalDateStr(monDate);
      const e = toLocalDateStr(sunDate);
      const isCurrent = s <= todayStr && todayStr <= e;
      const monFmt = monDate.toLocaleDateString(APP_DATE_LOCALE, { month: 'short', day: 'numeric' });
      const sunFmt = sunDate.toLocaleDateString(APP_DATE_LOCALE, { month: 'short', day: 'numeric', year: 'numeric' });
      return {
        startDate: s,
        endDate: e,
        periodLabel: `${monFmt} – ${sunFmt}`,
        isCurrentPeriod: isCurrent,
      };
    }

    if (period === 'M') {
      const y = refDate.getFullYear();
      const m = refDate.getMonth();
      const s = `${y}-${String(m + 1).padStart(2, '0')}-01`;
      const lastDay = new Date(y, m + 1, 0).getDate();
      const e = `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      const isCurrent = y === today.getFullYear() && m === today.getMonth();
      const label = formatMonthYear(refDate);
      return {
        startDate: s,
        endDate: e,
        periodLabel: label,
        isCurrentPeriod: isCurrent,
      };
    }

    if (period === 'Y') {
      const y = refDate.getFullYear();
      const s = `${y}-01-01`;
      const e = `${y}-12-31`;
      const isCurrent = y === today.getFullYear();
      return {
        startDate: s,
        endDate: e,
        periodLabel: `${y}`,
        isCurrentPeriod: isCurrent,
      };
    }

    if (period === 'Custom') {
      return {
        startDate: customStart,
        endDate: customEnd,
        periodLabel: `${formatShortDate(customStart)} – ${formatShortDate(customEnd)}`,
        isCurrentPeriod: false,
      };
    }

    return {
      startDate: '1970-01-01',
      endDate: '2999-12-31',
      periodLabel: 'All Time',
      isCurrentPeriod: true,
    };
  }, [period, refDate, customStart, customEnd]);

  const handlePrevPeriod = () => {
    setSlideDirection(-1);
    const d = new Date(refDate);
    if (period === 'D') d.setDate(d.getDate() - 1);
    else if (period === 'W') d.setDate(d.getDate() - 7);
    else if (period === 'M') d.setMonth(d.getMonth() - 1);
    else if (period === 'Y') d.setFullYear(d.getFullYear() - 1);
    setRefDate(d);
  };

  const handleNextPeriod = () => {
    setSlideDirection(1);
    const d = new Date(refDate);
    if (period === 'D') d.setDate(d.getDate() + 1);
    else if (period === 'W') d.setDate(d.getDate() + 7);
    else if (period === 'M') d.setMonth(d.getMonth() + 1);
    else if (period === 'Y') d.setFullYear(d.getFullYear() + 1);
    setRefDate(d);
  };

  const handleResetCurrent = () => {
    setSlideDirection(refDate > new Date() ? -1 : 1);
    setRefDate(new Date());
  };

  const periodTransactions = useMemo(() => {
    return transactions.filter(t => {
      if (period === 'Custom') return t.date >= customStart && t.date <= customEnd;
      if (period === 'All') return true;
      return t.date >= startDate && t.date <= endDate;
    });
  }, [transactions, period, startDate, endDate, customStart, customEnd]);

  const { totalExpense, totalIncome, totalTransfer, netFlow, expenseCount } = useMemo(() => {
    let exp = 0;
    let inc = 0;
    let xfr = 0;
    let expItems = 0;

    for (const t of periodTransactions) {
      if (t.varianceTag === 'balance_adjustment') {
        continue;
      }
      if (t.type === 'expense') {
        expItems++;
        if (t.varianceTag === 'unrecovered_discount') {
          exp += t.amount;
        } else if (t.owedAmount && t.owedAmount > 0) {
          exp += Math.max(0, t.amount - t.owedAmount);
        } else {
          exp += t.amount;
        }
      } else if (t.type === 'income') {
        if (t.tags?.includes('debt_repayment') && t.varianceTag !== 'repayment_extra') {
          // Principal debt repayment does not inflate personal income
        } else {
          inc += t.amount;
        }
      } else if (t.type === 'transfer') {
        xfr += t.amount;
      }
    }

    return {
      totalExpense: exp,
      totalIncome: inc,
      totalTransfer: xfr,
      netFlow: inc - exp,
      expenseCount: expItems,
    };
  }, [periodTransactions]);

  // Transaction editing state
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  // Selected tag recap data (wheel + categories + expenses)
  const selectedTagSummary = useMemo(() => {
    if (!selectedTagId) return null;
    return tagSummaries.find(s => s.tag.id === selectedTagId) || null;
  }, [tagSummaries, selectedTagId]);

  const tagBaseExpenses = useMemo(() => {
    if (!selectedTagSummary) return [];
    const tag = selectedTagSummary.tag;
    const source = tagRecapScope === 'period' ? periodTransactions : transactions;
    return source.filter(t => {
      if (t.type !== 'expense' || t.varianceTag === 'balance_adjustment') return false;
      return (
        (t.tags && (t.tags.includes(tag.name) || t.tags.includes(tag.id))) ||
        t.occasionGroupId === tag.id
      );
    });
  }, [selectedTagSummary, tagRecapScope, periodTransactions, transactions]);

  const { tagTotalExpense, tagExcludedOwed } = useMemo(() => {
    let exp = 0;
    let owed = 0;
    for (const t of tagBaseExpenses) {
      if (t.varianceTag === 'unrecovered_discount') {
        exp += t.amount;
      } else if (t.owedAmount && t.owedAmount > 0) {
        const share = Math.max(0, t.amount - t.owedAmount);
        exp += share;
        owed += Math.min(t.amount, t.owedAmount);
      } else {
        exp += t.amount;
      }
    }
    return { tagTotalExpense: exp, tagExcludedOwed: owed };
  }, [tagBaseExpenses]);

  const handleSelectTagCard = (tagId: string) => {
    if (selectedTagId === tagId) {
      setSelectedTagId(null);
      return;
    }
    setSelectedTagId(tagId);
    setTimeout(() => {
      tagRecapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 90);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async event => {
      const content = event.target?.result as string;
      if (content) {
        const success = await importJSON(content);
        if (success) {
          showToast('Data imported successfully!');
        } else {
          showToast('Failed to parse backup JSON file.');
        }
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-3 w-full max-w-lg md:max-w-5xl mx-auto pb-14 text-zinc-900 dark:text-zinc-100 transition-colors min-w-0 max-w-full">
      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
            <motion.div
              key="stats-toast"
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 450, damping: 28 }}
              className="pointer-events-auto bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 px-4 py-2 rounded-2xl text-xs font-semibold shadow-2xl flex items-center gap-2"
            >
              <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600 stroke-[2.5]" />
              <span>{toastMessage}</span>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Global Total Net Balance (all accounts, unaffected by period filter below) */}
      <NetBalanceChart openSignal={openNetChartSignal} />

      {/* Top Header Card with Period Filter */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-3.5 sm:p-4 shadow-xs space-y-2.5 transition-colors">
        <div className="flex items-baseline gap-2 flex-wrap min-w-0">
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
            Statistics
          </h2>
          <span className="text-xs text-zinc-400 dark:text-zinc-500">
            · Period breakdown
          </span>
        </div>

        {/* Period Filter Segmented Control */}
        <div className="relative flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-2xl select-none">
          {(['D', 'W', 'M', 'Y', 'All', 'Custom'] as PeriodFilter[]).map(lbl => {
            const isActive = period === lbl;
            const fullLabels: Record<PeriodFilter, string> = {
              D: 'Today',
              W: 'Week',
              M: 'Month',
              Y: 'Year',
              All: 'All Time',
              Custom: 'Custom',
            };
            return (
              <button
                key={lbl}
                onClick={() => handlePeriodChange(lbl)}
                title={fullLabels[lbl]}
                className={`relative z-10 flex-1 py-1.5 text-xs font-bold rounded-xl transition-colors cursor-pointer select-none active:scale-95 ${
                  isActive
                    ? 'text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="stats-period-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                    className="absolute inset-0 rounded-xl bg-zinc-950 dark:bg-zinc-100 shadow-xs -z-10"
                  />
                )}
                <span className="relative z-10">{lbl}</span>
              </button>
            );
          })}
        </div>

        {/* Historical Period Navigation Strip */}
        <AnimatePresence initial={false}>
          {period !== 'All' && period !== 'Custom' && (
            <motion.div
              layout
              initial={{ opacity: 0, height: 0, y: -8, scale: 0.97 }}
              animate={{ opacity: 1, height: 'auto', y: 0, scale: 1 }}
              exit={{ opacity: 0, height: 0, y: -8, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              className="overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 p-2 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/60 shadow-2xs">
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.92 }}
                  type="button"
                  onClick={handlePrevPeriod}
                  className="p-1.5 sm:px-2.5 sm:py-1 rounded-xl bg-white dark:bg-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-600 border border-zinc-200 dark:border-zinc-600 text-zinc-700 dark:text-zinc-200 text-xs font-semibold flex items-center gap-1 transition-colors shadow-2xs cursor-pointer"
                  title="Previous period"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Previous</span>
                </motion.button>

                <div className="flex items-center gap-2 min-w-0">
                  <div className="overflow-hidden relative flex items-center justify-center min-h-[24px]">
                    <AnimatePresence mode="popLayout" custom={slideDirection} initial={false}>
                      <motion.span
                        key={periodLabel}
                        custom={slideDirection}
                        variants={{
                          enter: (dir: number) => ({ x: dir * 28, opacity: 0, scale: 0.92, filter: 'blur(2px)' }),
                          center: { x: 0, opacity: 1, scale: 1, filter: 'blur(0px)' },
                          exit: (dir: number) => ({ x: dir * -28, opacity: 0, scale: 0.92, filter: 'blur(2px)' }),
                        }}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        transition={{ type: 'spring', stiffness: 450, damping: 28, mass: 0.7 }}
                        className="inline-block text-xs sm:text-sm font-bold text-zinc-950 dark:text-white capitalize truncate"
                      >
                        {periodLabel}
                      </motion.span>
                    </AnimatePresence>
                  </div>
                  {!isCurrentPeriod ? (
                    <motion.button
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.92 }}
                      type="button"
                      onClick={handleResetCurrent}
                      className="px-2 py-0.5 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-[10px] font-bold transition-all shadow-2xs hover:opacity-90 shrink-0 cursor-pointer"
                      title="Jump to current period"
                    >
                      Current
                    </motion.button>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold border border-emerald-200 dark:border-emerald-800 shrink-0">
                      Current
                    </span>
                  )}
                </div>

                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.92 }}
                  type="button"
                  onClick={handleNextPeriod}
                  className="p-1.5 sm:px-2.5 sm:py-1 rounded-xl bg-white dark:bg-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-600 border border-zinc-200 dark:border-zinc-600 text-zinc-700 dark:text-zinc-200 text-xs font-semibold flex items-center gap-1 transition-colors shadow-2xs cursor-pointer"
                  title="Next period"
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="w-4 h-4" />
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Custom Date Pickers */}
        <AnimatePresence initial={false}>
          {period === 'Custom' && (
            <motion.div
              layout
              initial={{ opacity: 0, height: 0, y: -8, scale: 0.97 }}
              animate={{ opacity: 1, height: 'auto', y: 0, scale: 1 }}
              exit={{ opacity: 0, height: 0, y: -8, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              className="overflow-hidden"
            >
              <div className="p-3 bg-zinc-50 dark:bg-zinc-800 rounded-2xl border border-zinc-200 dark:border-zinc-700 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-zinc-400 dark:text-zinc-500 mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={e => setCustomStart(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-zinc-400 dark:text-zinc-500 mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={e => setCustomEnd(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none"
                  />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-3 gap-2 sm:gap-2.5 text-xs">
        <motion.div
          whileHover={{ y: -2, scale: 1.015 }}
          whileTap={{ scale: 0.985 }}
          className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-2.5 sm:p-3.5 shadow-2xs transition-colors cursor-default"
        >
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase font-mono tracking-wider block mb-0.5">
            Outflow
          </span>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={totalExpense}
              initial={{ opacity: 0, y: slideDirection * 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -slideDirection * 6, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 450, damping: 30 }}
              className="font-mono text-base sm:text-lg font-bold text-zinc-950 dark:text-white tabular-nums block"
            >
              {formatEUR(totalExpense)}
            </motion.span>
          </AnimatePresence>
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1 block">
            {expenseCount} {expenseCount === 1 ? 'expense' : 'expenses'}
          </span>
        </motion.div>

        <motion.div
          whileHover={{ y: -2, scale: 1.015 }}
          whileTap={{ scale: 0.985 }}
          className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-2.5 sm:p-3.5 shadow-2xs transition-colors cursor-default"
        >
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase font-mono tracking-wider block mb-0.5">
            Inflow
          </span>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={totalIncome}
              initial={{ opacity: 0, y: slideDirection * 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -slideDirection * 6, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 450, damping: 30 }}
              className="font-mono text-base sm:text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums block"
            >
              +{formatEUR(totalIncome)}
            </motion.span>
          </AnimatePresence>
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1 block">
            Deposits
          </span>
        </motion.div>

        <motion.div
          whileHover={{ y: -2, scale: 1.015 }}
          whileTap={{ scale: 0.985 }}
          className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-2.5 sm:p-3.5 shadow-2xs transition-colors cursor-default"
        >
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase font-mono tracking-wider block mb-0.5">
            Net Flow
          </span>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={netFlow}
              initial={{ opacity: 0, y: slideDirection * 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -slideDirection * 6, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 450, damping: 30 }}
              className={`font-mono text-base sm:text-lg font-bold tabular-nums block ${
                netFlow >= 0 ? 'text-zinc-950 dark:text-white' : 'text-red-600 dark:text-red-400'
              }`}
            >
              {netFlow >= 0 ? '+' : ''}
              {formatEUR(netFlow)}
            </motion.span>
          </AnimatePresence>
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1 block">
            {periodTransactions.length} items
          </span>
        </motion.div>
      </div>

      {/* Minimized Pending Recovery Notice: single-line, smaller, no emojis */}
      {totalPendingOwed > 0 && (
        <div className="py-1.5 px-3 bg-zinc-100/70 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/60 rounded-xl flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400 transition-colors">
          <span className="truncate">
            <strong className="font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">{formatEUR(totalPendingOwed)}</strong> owed · excluded from outflow
          </span>
          <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500 uppercase tracking-wider shrink-0 ml-2">
            Excluded
          </span>
        </div>
      )}

      {/* Category Distribution Donut Chart */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs space-y-4 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div>
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">Category Distribution</h3>
            <span className="text-xs text-zinc-400 dark:text-zinc-500">
              For selected period ({period})
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            {/* Expenses vs Income Switch */}
            <div className="relative flex items-center p-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl select-none text-[11px]">
              <button
                type="button"
                onClick={() => setDistKind('expense')}
                className={`relative z-10 px-2.5 py-1 font-semibold rounded-lg transition-colors cursor-pointer select-none active:scale-95 ${
                  distKind === 'expense'
                    ? 'text-white dark:text-zinc-950'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {distKind === 'expense' && (
                  <motion.div
                    layoutId="stats-dist-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                    className="absolute inset-0 rounded-lg bg-zinc-950 dark:bg-zinc-100 shadow-xs -z-10"
                  />
                )}
                Expenses
              </button>
              <button
                type="button"
                onClick={() => setDistKind('income')}
                className={`relative z-10 px-2.5 py-1 font-semibold rounded-lg transition-colors cursor-pointer select-none active:scale-95 ${
                  distKind === 'income'
                    ? 'text-white'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {distKind === 'income' && (
                  <motion.div
                    layoutId="stats-dist-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                    className="absolute inset-0 rounded-lg bg-emerald-600 dark:bg-emerald-500 shadow-xs -z-10"
                  />
                )}
                Income
              </button>
            </div>

            <span className="font-mono text-xs font-bold text-zinc-900 dark:text-white tabular-nums ml-1">
              {formatEUR(distKind === 'expense' ? totalExpense : totalIncome)}
            </span>
          </div>
        </div>

        <CategoryBreakdownSection
          transactions={periodTransactions}
          distKind={distKind}
          totalAmount={distKind === 'expense' ? totalExpense : totalIncome}
          onSelectTransaction={tx => setEditingTx(tx)}
          resetKey={`${period}-${startDate}-${endDate}`}
        />
      </div>

      {/* Tags Spending Overview */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs space-y-3 transition-colors">
        <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white">Tags Overview</h3>
            </div>
            <span className="text-xs text-zinc-400 dark:text-zinc-500">
              Tap any tag to view its expense recap & category wheel
            </span>
          </div>
          <button
            onClick={() => setIsTagModalOpen(true)}
            className="px-2.5 py-1 text-xs font-semibold text-indigo-900 dark:text-indigo-300 border border-dashed border-indigo-300 dark:border-indigo-800 hover:border-indigo-600 dark:hover:border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 rounded-xl flex items-center gap-1 transition-all shadow-2xs cursor-pointer active:scale-95"
          >
            <Plus className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
            <span>Manage Tags</span>
          </button>
        </div>

        {tagSummaries.length === 0 ? (
          <div className="text-center py-6 text-zinc-400 dark:text-zinc-500 text-xs">
            No tags created yet. Tap <strong className="text-zinc-700 dark:text-zinc-300 font-semibold">Manage Tags</strong> to track a trip or label movements!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {tagSummaries.map(s => {
              const tag = s.tag;
              const isSelected = selectedTagId === tag.id;

              return (
                <motion.button
                  key={tag.id}
                  type="button"
                  whileHover={{ y: -2, scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 25 }}
                  onClick={() => handleSelectTagCard(tag.id)}
                  aria-expanded={isSelected}
                  className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/60 border-indigo-500 dark:border-indigo-400 ring-2 ring-indigo-300/70 dark:ring-indigo-700/70 shadow-sm'
                      : tag.isPinnedAlwaysActive
                      ? 'bg-indigo-50/40 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/80 hover:border-indigo-400 dark:hover:border-indigo-600 shadow-xs'
                      : 'bg-zinc-50/70 dark:bg-zinc-800/60 border-zinc-200/80 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-600 shadow-2xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xl shrink-0">{tag.emoji || '🏷️'}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="font-bold text-xs text-zinc-950 dark:text-white truncate">#{tag.name}</span>
                          {tag.isPinnedAlwaysActive && (
                            <span className="px-1 py-0.2 rounded text-[9px] bg-indigo-600 text-white font-bold flex items-center gap-0.5">
                              <Pin className="w-2 h-2 rotate-45" />
                              Pinned
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-zinc-400 dark:text-zinc-500">
                          {s.transactionCount} {s.transactionCount === 1 ? 'movement' : 'movements'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span className="font-mono font-bold text-xs text-zinc-950 dark:text-white block tabular-nums">
                          {formatEUR(s.totalSpent)}
                        </span>
                        {tag.budget && tag.budget > 0 && (
                          <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500 block">
                            / {formatEUR(tag.budget)}
                          </span>
                        )}
                      </div>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${
                          isSelected ? 'rotate-180 text-indigo-600 dark:text-indigo-400' : ''
                        }`}
                      />
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}

        {/* Selected Tag Expense Recap (Wheel + Categories + Subcategories + Expenses) */}
        <AnimatePresence initial={false}>
          {selectedTagSummary && (
            <motion.div
              ref={tagRecapRef}
              key={selectedTagSummary.tag.id}
              initial={{ opacity: 0, height: 0, y: 6 }}
              animate={{ opacity: 1, height: 'auto', y: 0 }}
              exit={{ opacity: 0, height: 0, y: -4 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              className="overflow-hidden"
            >
              <div className="mt-4 pt-4 border-t border-zinc-200/80 dark:border-zinc-800 space-y-4">
              {/* Tag Recap Header + Scope Switch */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/60">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="text-2xl shrink-0">{selectedTagSummary.tag.emoji || '🏷️'}</span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-bold text-zinc-950 dark:text-white">
                        #{selectedTagSummary.tag.name} Recap
                      </h4>
                      {selectedTagSummary.tag.isPinnedAlwaysActive && (
                        <span className="px-1.5 py-0.5 rounded-md text-[9px] bg-indigo-600 text-white font-bold flex items-center gap-0.5">
                          <Pin className="w-2 h-2 rotate-45" />
                          Pinned
                        </span>
                      )}
                    </div>
                    {selectedTagSummary.tag.description && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {selectedTagSummary.tag.description}
                      </p>
                    )}
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 flex-wrap">
                      <span className="font-mono font-bold text-zinc-950 dark:text-white">
                        {formatEUR(tagTotalExpense)}
                      </span>
                      <span>
                        across {tagBaseExpenses.length} {tagBaseExpenses.length === 1 ? 'expense' : 'expenses'}
                      </span>
                      {tagExcludedOwed > 0 && (
                        <span className="text-amber-700 dark:text-amber-400 font-medium">
                          ({formatEUR(tagExcludedOwed)} owed excluded)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                  {/* All Time vs Selected Period Toggle with Sliding Spring Pill */}
                  <LayoutGroup id="stats-tag-scope-group">
                    <div className="relative flex items-center p-0.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl select-none text-[11px]">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={() => setTagRecapScope('all')}
                        className={`relative z-10 px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer select-none ${
                          tagRecapScope === 'all'
                            ? 'text-white'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                        }`}
                      >
                        {tagRecapScope === 'all' && (
                          <motion.div
                            layoutId="stats-tag-scope-pill"
                            transition={{ type: 'spring', stiffness: 440, damping: 30, mass: 0.8 }}
                            className="absolute inset-0 rounded-lg bg-indigo-600 shadow-xs -z-10"
                          />
                        )}
                        All Time
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={() => setTagRecapScope('period')}
                        className={`relative z-10 px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer select-none ${
                          tagRecapScope === 'period'
                            ? 'text-white'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                        }`}
                      >
                        {tagRecapScope === 'period' && (
                          <motion.div
                            layoutId="stats-tag-scope-pill"
                            transition={{ type: 'spring', stiffness: 440, damping: 30, mass: 0.8 }}
                            className="absolute inset-0 rounded-lg bg-indigo-600 shadow-xs -z-10"
                          />
                        )}
                        Period ({period})
                      </motion.button>
                    </div>
                  </LayoutGroup>

                  <button
                    type="button"
                    onClick={() => setSelectedTagId(null)}
                    className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    title="Close tag recap"
                    aria-label="Close tag recap"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Optional Tag Budget Progress */}
              {selectedTagSummary.tag.budget && selectedTagSummary.tag.budget > 0 && (() => {
                const budget = selectedTagSummary.tag.budget!;
                const pct = Math.min(100, (tagTotalExpense / budget) * 100);
                const rawPct = (tagTotalExpense / budget) * 100;
                const isOver = tagTotalExpense > budget;
                return (
                  <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/70 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                        Tag Budget ({tagRecapScope === 'all' ? 'All Time' : periodLabel})
                      </span>
                      <span className="font-mono font-bold text-zinc-950 dark:text-white tabular-nums">
                        {formatEUR(tagTotalExpense)} / {formatEUR(budget)}{' '}
                        <span className={`text-[10px] ${isOver ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
                          ({rawPct.toFixed(0)}%)
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isOver ? 'bg-rose-500' : 'bg-indigo-600 dark:bg-indigo-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono">
                      {isOver
                        ? `${formatEUR(tagTotalExpense - budget)} over budget`
                        : `${formatEUR(budget - tagTotalExpense)} remaining`}
                    </div>
                  </div>
                );
              })()}

              {/* Full Interactive Category Wheel, Category/Subcategory Rows, and Expenses List */}
              <CategoryBreakdownSection
                transactions={tagBaseExpenses}
                distKind="expense"
                totalAmount={tagTotalExpense}
                onSelectTransaction={tx => setEditingTx(tx)}
                centerLabel={`#${selectedTagSummary.tag.name}`}
                emptyMessage={
                  tagRecapScope === 'period'
                    ? `No expenses tagged #${selectedTagSummary.tag.name} in this period.`
                    : `No expenses tagged #${selectedTagSummary.tag.name} yet.`
                }
                listTitle={`#${selectedTagSummary.tag.name} Expenses`}
                filteredListTitle={`Filtered #${selectedTagSummary.tag.name} Expenses`}
                resetKey={`tag-${selectedTagSummary.tag.id}-${tagRecapScope}`}
              />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Backup / Export Tools Card */}
      <div className="p-4 bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-zinc-500 dark:text-zinc-400 transition-colors">
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleImportFile}
          accept=".json"
          className="hidden"
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-zinc-800 dark:text-zinc-200 font-semibold hover:underline cursor-pointer"
          >
            Import Backup
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={exportJSON}
            className="text-zinc-800 dark:text-zinc-200 font-semibold hover:underline cursor-pointer"
          >
            Download JSON
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={exportCSV}
            className="text-zinc-800 dark:text-zinc-200 font-semibold hover:underline cursor-pointer"
          >
            Export CSV
          </button>
        </div>

        <button
          type="button"
          onClick={() => setIsResetConfirmOpen(true)}
          className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400 transition-colors self-start sm:self-auto cursor-pointer"
        >
          Reset Ledger Data
        </button>
      </div>

      {/* In-app Reset Confirmation Modal */}
      <AnimatePresence>
        {isResetConfirmOpen && (
          <motion.div
            key="stats-reset-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={BACKDROP_TRANSITION}
            onClick={e => {
              if (e.target === e.currentTarget) setIsResetConfirmOpen(false);
            }}
            className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
          >
            <motion.div
              key="stats-reset-card"
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={SPRING_MODAL}
              onClick={e => e.stopPropagation()}
              className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 space-y-3.5 cursor-default"
            >
              <div className="flex items-center gap-2 text-rose-600">
                <AlertCircle className="w-5 h-5" />
                <h3 className="font-bold text-sm text-zinc-950 dark:text-white">Reset All Ledger Data?</h3>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                This will reset your accounts, groups, categories, and movements back to zero balances and an empty ledger.
              </p>
              <div className="flex gap-2 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => setIsResetConfirmOpen(false)}
                  className="flex-1 py-2 border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all active:scale-95 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetToInitial();
                    setIsResetConfirmOpen(false);
                    showToast('Ledger reset to initial state');
                  }}
                  className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold shadow-xs transition-all active:scale-95 cursor-pointer"
                >
                  Reset Data
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tag Manager Modal */}
      <TagManageModal
        isOpen={isTagModalOpen}
        onClose={() => setIsTagModalOpen(false)}
      />

      {/* Transaction Edit Modal */}
      {editingTx && (
        <TransactionEditModal
          isOpen={!!editingTx}
          onClose={() => setEditingTx(null)}
          transaction={editingTx}
        />
      )}
    </div>
  );
};
