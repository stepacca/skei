import React, { useState, useMemo, useRef } from 'react';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Transaction } from '../types';
import type { SettingsOpenRequest } from './SettingsModal';
import { TransactionEditModal } from './TransactionEditModal';
import { CategoryBreakdownSection } from './CategoryBreakdownSection';
import { NetBalanceChart } from './NetBalanceChart';
import { SharedAvatarStack } from './SharedAvatarStack';
import { EmojiGlyph } from './EmojiGlyph';
import { BudgetProgressBar } from './BudgetProgressBar';
import { getLocalDateString, getLocalTodayDateString, formatShortDate, round2 } from '../utils/format';
import { ACCORDION_TRANSITION } from '../utils/motion';
import {
  computePeriodTotals,
  computeSubItemTypeBreakdown,
  filterTransactionsBySharedScope,
  getPersonalExpenseShare,
  getTransactionTotalOwed,
} from '../utils/ledgerMath';
import {
  clampCycleStartDay,
  computeBudgetSnapshot,
  getBudgetCycleBounds,
} from '../utils/budgetMath';
import { formatMovementCount, TRANSLATIONS } from '../utils/i18n';
import {
  Plus,
  Tag,
  Pin,
  Check,
  Edit2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Eye,
  EyeOff,
  Layers,
  Gauge,
} from 'lucide-react';

type PeriodFilter = 'D' | 'W' | 'M' | 'Y' | 'All' | 'Custom';

interface StatsViewProps {
  openNetChartSignal?: number;
  openSettings?: (target?: SettingsOpenRequest) => void;
}

export const StatsView: React.FC<StatsViewProps> = ({ openNetChartSignal, openSettings }) => {
  const {
    accounts,
    transactions,
    recurringMovements,
    categoryGroups,
    tags,
    tagSummaries,
    sharedTagMembers,
    totalPendingOwed,
    includeSharedInTotals,
    setIncludeSharedInTotals,
    hasSharedAccounts,
    budgetConfig,
    formatEUR,
    exportCSV,
    exportJSON,
    importJSON,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';
  const dateLocale = isIt ? 'it-IT' : 'en-GB';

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

  // Selected sub-item type drill-down
  const [selectedItemType, setSelectedItemType] = useState<string | null>(null);

  // In-app toast feedback
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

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
    setSelectedItemType(null);
  };

  const formatLocaleShortDate = (isoDate: string): string => {
    if (!isoDate) return '';
    const d = new Date(`${isoDate}T00:00:00`);
    if (isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString(dateLocale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const { startDate, endDate, periodLabel, isCurrentPeriod } = useMemo(() => {
    const today = new Date();
    const todayStr = getLocalDateString(today);

    if (period === 'D') {
      const s = getLocalDateString(refDate);
      const isToday = s === todayStr;
      const formatted = refDate.toLocaleDateString(dateLocale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      return {
        startDate: s,
        endDate: s,
        periodLabel: isToday ? `${t.stats.today} · ${formatted}` : formatted,
        isCurrentPeriod: isToday,
      };
    }

    if (period === 'W') {
      const d = new Date(refDate);
      const day = d.getDay();
      const diffToMon = d.getDate() - day + (day === 0 ? -6 : 1);
      const monDate = new Date(d.getFullYear(), d.getMonth(), diffToMon);
      const sunDate = new Date(monDate.getFullYear(), monDate.getMonth(), monDate.getDate() + 6);
      const s = getLocalDateString(monDate);
      const e = getLocalDateString(sunDate);
      const isCurrent = s <= todayStr && todayStr <= e;
      const monFmt = monDate.toLocaleDateString(dateLocale, { month: 'short', day: 'numeric' });
      const sunFmt = sunDate.toLocaleDateString(dateLocale, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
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
      const label = refDate.toLocaleDateString(dateLocale, {
        month: 'long',
        year: 'numeric',
      });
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
        periodLabel: `${formatLocaleShortDate(customStart)} – ${formatLocaleShortDate(customEnd)}`,
        isCurrentPeriod: false,
      };
    }

    return {
      startDate: '1970-01-01',
      endDate: '2999-12-31',
      periodLabel: t.stats.allTime,
      isCurrentPeriod: true,
    };
  }, [period, refDate, customStart, customEnd, dateLocale, t.stats.today, t.stats.allTime]);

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
    if (isCurrentPeriod) return;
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

  const scopedTransactions = useMemo(
    () => filterTransactionsBySharedScope(transactions, accounts, includeSharedInTotals),
    [transactions, accounts, includeSharedInTotals]
  );

  const periodTransactions = useMemo(() => {
    return scopedTransactions.filter(t => {
      if (period === 'Custom') return t.date >= customStart && t.date <= customEnd;
      if (period === 'All') return true;
      return t.date >= startDate && t.date <= endDate;
    });
  }, [scopedTransactions, period, startDate, endDate, customStart, customEnd]);

  const {
    totalExpense,
    totalIncome,
    netFlow,
    expenseCount,
    incomeCount,
    balanceAdjustmentCount,
  } = useMemo(() => computePeriodTotals(periodTransactions), [periodTransactions]);

  const periodCountItemCount = expenseCount + incomeCount;

  const subItemTypeStats = useMemo(
    () => computeSubItemTypeBreakdown(periodTransactions, language),
    [periodTransactions, language]
  );

  const statsBudgetSnapshot = useMemo(() => {
    if (!budgetConfig.enabled || (period !== 'M' && period !== 'W')) return null;
    const todayStr = getLocalTodayDateString();
    const startDay = clampCycleStartDay(budgetConfig.cycleStartDay);
    let anchorDateStr = todayStr;
    if (period === 'M') {
      if (isCurrentPeriod) {
        anchorDateStr = todayStr;
      } else {
        const y = refDate.getFullYear();
        const m = refDate.getMonth();
        const lastDay = new Date(y, m + 1, 0).getDate();
        const d = Math.min(startDay, lastDay);
        anchorDateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    } else {
      anchorDateStr = isCurrentPeriod ? todayStr : startDate;
    }

    const cycle = getBudgetCycleBounds(anchorDateStr, startDay);
    const scaleFactor = period === 'W' ? 7 / Math.max(1, cycle.daysInCycle) : 1;

    return computeBudgetSnapshot({
      config: budgetConfig,
      transactions,
      recurringMovements,
      accounts,
      categoryGroups,
      tags,
      includeSharedInTotals,
      refDateStr: anchorDateStr,
      todayStr,
      scaleFactor,
      windowOverride: period === 'W' ? { startStr: startDate, endStr: endDate } : undefined,
    });
  }, [
    budgetConfig,
    period,
    isCurrentPeriod,
    refDate,
    startDate,
    endDate,
    transactions,
    recurringMovements,
    accounts,
    categoryGroups,
    tags,
    includeSharedInTotals,
  ]);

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
    const tagNameLower = tag.name.trim().toLowerCase();
    const source = tagRecapScope === 'period' ? periodTransactions : scopedTransactions;
    return source.filter(tr => {
      if (tr.type !== 'expense' || tr.varianceTag === 'balance_adjustment') return false;
      return (
        (tr.tags && (tr.tags.includes(tag.name) || tr.tags.includes(tag.id))) ||
        tr.occasionGroupId === tag.id ||
        Boolean(tr.occasionGroupId && tr.occasionGroupId.trim().toLowerCase() === tagNameLower)
      );
    });
  }, [selectedTagSummary, tagRecapScope, periodTransactions, scopedTransactions]);

  const { tagTotalExpense, tagExcludedOwed, tagExpenseCount } = useMemo(() => {
    let exp = 0;
    let owed = 0;
    let count = 0;
    for (const tr of tagBaseExpenses) {
      const share = getPersonalExpenseShare(tr);
      if (share > 0) count += 1;
      exp = round2(exp + share);
      const owedAmt =
        tr.varianceTag !== 'unrecovered_discount' ? getTransactionTotalOwed(tr) : 0;
      if (owedAmt > 0) {
        owed = round2(owed + Math.min(tr.amount, owedAmt));
      }
    }
    return { tagTotalExpense: exp, tagExcludedOwed: owed, tagExpenseCount: count };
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
          showToast(isIt ? 'Dati importati con successo!' : 'Data imported successfully!');
        } else {
          showToast(
            isIt
              ? 'Impossibile leggere il file di backup JSON.'
              : 'Failed to parse backup JSON file.'
          );
        }
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const periodPillLabels: Record<PeriodFilter, { short: string; full: string }> = {
    D: { short: isIt ? 'G' : 'D', full: t.stats.today },
    W: { short: isIt ? 'S' : 'W', full: t.stats.week },
    M: { short: 'M', full: t.stats.month },
    Y: { short: isIt ? 'A' : 'Y', full: t.stats.year },
    All: { short: isIt ? 'Tutti' : 'All', full: t.stats.allTime },
    Custom: { short: isIt ? 'Pers.' : 'Custom', full: t.stats.custom },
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
        <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
            {t.stats.title}
          </h2>
          {hasSharedAccounts && (
            <button
              type="button"
              onClick={() => setIncludeSharedInTotals(!includeSharedInTotals)}
              aria-pressed={includeSharedInTotals}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer shrink-0 ${
                includeSharedInTotals
                  ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-200/80 dark:hover:bg-zinc-700'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
              }`}
              title={
                isIt
                  ? 'Includi o escludi i conti condivisi da Statistiche e Patrimonio Netto'
                  : 'Include or exclude shared accounts in Statistics & Net Worth'
              }
            >
              {includeSharedInTotals ? (
                <Eye className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {includeSharedInTotals ? t.stats.includingShared : t.stats.sharedExcluded}
              </span>
            </button>
          )}
        </div>

        {/* Period Filter Segmented Control */}
        <div className="relative flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-800 rounded-2xl select-none">
          {(['D', 'W', 'M', 'Y', 'All', 'Custom'] as PeriodFilter[]).map(lbl => {
            const isActive = period === lbl;
            const info = periodPillLabels[lbl];
            return (
              <button
                key={lbl}
                onClick={() => handlePeriodChange(lbl)}
                title={info.full}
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
                <span className="relative z-10">{info.short}</span>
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
                  title={isIt ? 'Periodo precedente' : 'Previous period'}
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">{t.stats.previous}</span>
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
                      title={isIt ? 'Torna al periodo attuale' : 'Jump to current period'}
                    >
                      {t.stats.currentBadge}
                    </motion.button>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold border border-emerald-200 dark:border-emerald-800 shrink-0">
                      {t.stats.currentBadge}
                    </span>
                  )}
                </div>

                <motion.button
                  whileHover={isCurrentPeriod ? undefined : { scale: 1.05 }}
                  whileTap={isCurrentPeriod ? undefined : { scale: 0.92 }}
                  type="button"
                  disabled={isCurrentPeriod}
                  onClick={handleNextPeriod}
                  className="p-1.5 sm:px-2.5 sm:py-1 rounded-xl bg-white dark:bg-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-600 border border-zinc-200 dark:border-zinc-600 text-zinc-700 dark:text-zinc-200 text-xs font-semibold flex items-center gap-1 transition-colors shadow-2xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white dark:disabled:hover:bg-zinc-700"
                  title={isIt ? 'Periodo successivo' : 'Next period'}
                >
                  <span className="hidden sm:inline">{t.stats.next}</span>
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
              <div className="p-3 bg-zinc-50 dark:bg-zinc-800 rounded-2xl border border-zinc-200 dark:border-zinc-700 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 text-xs min-w-0 max-w-full">
                <div className="min-w-0">
                  <label className="block text-[10px] uppercase font-bold text-zinc-400 dark:text-zinc-500 mb-1">
                    {t.stats.startDate}
                  </label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={e => setCustomStart(e.target.value)}
                    className="w-full min-w-0 max-w-full px-2.5 py-1.5 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-[10px] uppercase font-bold text-zinc-400 dark:text-zinc-500 mb-1">
                    {t.stats.endDate}
                  </label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={e => setCustomEnd(e.target.value)}
                    className="w-full min-w-0 max-w-full px-2.5 py-1.5 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none"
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
            {t.stats.outflow}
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
            {expenseCount}{' '}
            {expenseCount === 1 ? t.stats.expenseSingular : t.stats.expensePlural}
          </span>
        </motion.div>

        <motion.div
          whileHover={{ y: -2, scale: 1.015 }}
          whileTap={{ scale: 0.985 }}
          className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-2.5 sm:p-3.5 shadow-2xs transition-colors cursor-default"
        >
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase font-mono tracking-wider block mb-0.5">
            {t.stats.inflow}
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
            {t.stats.deposits}
          </span>
        </motion.div>

        <motion.div
          whileHover={{ y: -2, scale: 1.015 }}
          whileTap={{ scale: 0.985 }}
          className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-2.5 sm:p-3.5 shadow-2xs transition-colors cursor-default"
        >
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase font-mono tracking-wider block mb-0.5">
            {t.stats.netFlow}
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
              {netFlow > 0 ? '+' : ''}
              {formatEUR(netFlow)}
            </motion.span>
          </AnimatePresence>
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1 block">
            {formatMovementCount(periodCountItemCount, language)}
          </span>
        </motion.div>
      </div>

      {/* Total Open Debts Notice (explicitly clarified as open debts across all periods, excluded from outflow) */}
      {totalPendingOwed > 0 && (
        <div className="py-1.5 px-3 bg-zinc-100/70 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/60 rounded-xl flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-400 transition-colors">
          <span className="truncate">
            <strong className="font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">
              {formatEUR(totalPendingOwed)}
            </strong>{' '}
            · {t.stats.openDebtsNotInOutflow}
          </span>
          <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500 uppercase tracking-wider shrink-0 ml-2">
            {isIt ? 'Esclusi' : 'Excluded'}
          </span>
        </div>
      )}

      {balanceAdjustmentCount > 0 && (
        <div className="px-3 text-[11px] text-zinc-400 dark:text-zinc-500">
          {t.stats.balanceAdjustmentsExcluded.replace('{count}', String(balanceAdjustmentCount))}
        </div>
      )}

      {/* Layered Budget Summary (Global Cap & Active Tag Budgets in Month/Week Views) */}
      {statsBudgetSnapshot &&
        (statsBudgetSnapshot.global || Object.keys(statsBudgetSnapshot.tags).length > 0) && (
          <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs space-y-3.5 transition-colors">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-2 min-w-0">
                <Gauge className="w-4 h-4 text-zinc-700 dark:text-zinc-300 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white truncate">
                    {statsBudgetSnapshot.global
                      ? t.budget.globalBudgetCardTitle
                      : t.budget.activeTagBudgets}
                  </h3>
                  <p className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">
                    {period === 'W'
                      ? t.budget.weeklyScaledNote
                      : t.budget.cycleRange
                          .replace('{start}', formatLocaleShortDate(statsBudgetSnapshot.cycle.cycleStartStr))
                          .replace('{end}', formatLocaleShortDate(statsBudgetSnapshot.cycle.cycleEndStr))}
                  </p>
                </div>
              </div>
              {openSettings && (
                <button
                  type="button"
                  onClick={() => openSettings('budget')}
                  className="px-2.5 py-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 rounded-xl transition-colors cursor-pointer shrink-0"
                >
                  {t.budget.manageInBudget}
                </button>
              )}
            </div>

            {statsBudgetSnapshot.global && (() => {
              const g = statsBudgetSnapshot.global;
              const unsortedTotal = round2(g.unsortedSpent + g.unsortedCommitted);
              return (
                <div className="p-3 rounded-2xl bg-zinc-50/80 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      <span className="font-bold text-sm text-zinc-950 dark:text-white">
                        {formatEUR(g.spent)}
                      </span>
                      {g.committedRecurring > 0 && (
                        <span className="text-[11px] text-amber-600 dark:text-amber-400">
                          {' '}
                          + {formatEUR(g.committedRecurring)} {t.budget.committedLabel.toLowerCase()}
                        </span>
                      )}{' '}
                      <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                        {t.budget.ofLimitLabel.replace('{limit}', formatEUR(g.effectiveLimit))}
                      </span>
                    </div>
                    <span
                      className={`font-mono font-bold text-xs tabular-nums ${
                        g.status === 'over'
                          ? 'text-rose-600 dark:text-rose-400'
                          : g.status === 'warning'
                          ? 'text-orange-600 dark:text-orange-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {g.overage > 0
                        ? t.budget.overLimitLabel.replace('{amount}', formatEUR(g.overage))
                        : t.budget.remainingLabel.replace('{amount}', formatEUR(g.remaining))}
                    </span>
                  </div>

                  <BudgetProgressBar meter={g} variant="bar" />

                  {(unsortedTotal > 0 || g.unrecoveredSpent > 0) && (
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-zinc-500 dark:text-zinc-400 font-mono">
                      {unsortedTotal > 0 && (
                        <span>
                          {t.budget.unsortedDeducted.replace('{amount}', formatEUR(unsortedTotal))}
                        </span>
                      )}
                      {g.unrecoveredSpent > 0 && (
                        <span>
                          {t.budget.unrecoveredDeducted.replace(
                            '{amount}',
                            formatEUR(g.unrecoveredSpent)
                          )}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {Object.values(statsBudgetSnapshot.tags).length > 0 && (
              <div className="space-y-2">
                {statsBudgetSnapshot.global && (
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-0.5">
                    {t.budget.activeTagBudgets}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {Object.values(statsBudgetSnapshot.tags).map(tb => (
                    <button
                      key={tb.tag.id}
                      type="button"
                      onClick={() => handleSelectTagCard(tb.tag.id)}
                      className="w-full text-left p-3 rounded-2xl bg-zinc-50/75 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 hover:border-indigo-400 dark:hover:border-indigo-600 transition-colors cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-base shrink-0 flex items-center">
                            <EmojiGlyph emoji={tb.tag.emoji} fallback="🏷️" />
                          </span>
                          <span className="font-bold text-xs text-zinc-950 dark:text-white truncate">
                            #{tb.tag.name}
                          </span>
                        </div>
                        <span className="text-[10px] font-semibold text-zinc-400 dark:text-zinc-500 shrink-0">
                          {tb.mode === 'project'
                            ? tb.windowStartStr && tb.windowEndStr
                              ? t.budget.projectDates
                                  .replace('{start}', formatShortDate(tb.windowStartStr, language))
                                  .replace('{end}', formatShortDate(tb.windowEndStr, language))
                              : t.budget.modeProject
                            : t.budget.modeMonthly}
                        </span>
                      </div>

                      <BudgetProgressBar meter={tb} variant="compact" />

                      <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums">
                        <span className="text-zinc-500 dark:text-zinc-400 truncate">
                          {formatEUR(tb.spent)}
                          {tb.committedRecurring > 0 && (
                            <span className="text-amber-600 dark:text-amber-400">
                              {' '}
                              + {formatEUR(tb.committedRecurring)}
                            </span>
                          )}{' '}
                          / {formatEUR(tb.effectiveLimit)}
                        </span>
                        <span
                          className={`font-bold shrink-0 ${
                            tb.status === 'over'
                              ? 'text-rose-600 dark:text-rose-400'
                              : tb.status === 'warning'
                              ? 'text-orange-600 dark:text-orange-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {tb.overage > 0
                            ? t.budget.overLimitLabel.replace('{amount}', formatEUR(tb.overage))
                            : t.budget.remainingLabel.replace('{amount}', formatEUR(tb.remaining))}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

      {/* Category Distribution Donut Chart */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs space-y-4 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
          <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
            {t.stats.categoryBreakdown}
          </h3>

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
                {t.movements.filterExpense}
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
                {t.movements.filterIncome}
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
          budgetCategories={distKind === 'expense' ? statsBudgetSnapshot?.categories : undefined}
        />
      </div>

      {/* Sub-item Types Spending Overview */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs space-y-3 transition-colors">
        <div className="flex items-start justify-between gap-3 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-start gap-2 min-w-0">
            <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                {t.stats.subItemTypesTitle}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {t.stats.subItemTypesSubtitle}
              </p>
            </div>
          </div>
          {subItemTypeStats.breakdown.length > 0 && (
            <div className="text-right shrink-0">
              <span className="font-mono text-xs font-bold text-zinc-950 dark:text-white tabular-nums block">
                {formatEUR(subItemTypeStats.totalItemizedPersonal)}
              </span>
              <span className="text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums block">
                {subItemTypeStats.groupedTxCount}{' '}
                {subItemTypeStats.groupedTxCount === 1
                  ? t.stats.expenseSingular
                  : t.stats.expensePlural}
              </span>
            </div>
          )}
        </div>

        {subItemTypeStats.breakdown.length === 0 ? (
          <div className="text-center py-6 text-zinc-400 dark:text-zinc-500 text-xs">
            {t.stats.noSubItemTypesPeriod}
          </div>
        ) : (
          <div className="space-y-2">
            {subItemTypeStats.breakdown.map(entry => {
              const isExpanded = selectedItemType === entry.itemType;
              const sortedEntries = isExpanded
                ? [...entry.entries].sort((a, b) =>
                    b.transaction.date.localeCompare(a.transaction.date)
                  )
                : [];

              return (
                <div
                  key={entry.itemType}
                  className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/35 overflow-hidden transition-colors"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedItemType(prev =>
                        prev === entry.itemType ? null : entry.itemType
                      )
                    }
                    aria-expanded={isExpanded}
                    className="w-full p-3 text-left hover:bg-zinc-100/70 dark:hover:bg-zinc-800/70 transition-colors cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                          {entry.label}
                        </span>
                        <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums shrink-0">
                          · {entry.itemCount}{' '}
                          {entry.itemCount === 1
                            ? t.movements.subItemSingular
                            : t.movements.subItemPlural}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                          {entry.percent.toFixed(1)}%
                        </span>
                        <span className="font-mono font-bold text-xs text-zinc-950 dark:text-white tabular-nums">
                          {formatEUR(entry.personalAmount)}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-zinc-200/80 dark:bg-zinc-700/70 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(entry.percent, 2))}%`,
                          backgroundColor: entry.color,
                        }}
                      />
                    </div>
                  </button>

                  <AnimatePresence initial={false}>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={ACCORDION_TRANSITION}
                        className="overflow-hidden border-t border-zinc-200/70 dark:border-zinc-700/60 bg-white dark:bg-zinc-900"
                      >
                        <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 max-h-64 overflow-y-auto">
                          {sortedEntries.map((row, idx) => (
                            <button
                              key={`${row.transaction.id}-${row.subItem.id}-${idx}`}
                              type="button"
                              onClick={() => setEditingTx(row.transaction)}
                              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition-colors cursor-pointer"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                    {row.subItem.name}
                                  </span>
                                  {row.subItem.quantity && row.subItem.quantity > 1 && (
                                    <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500 shrink-0">
                                      ×{row.subItem.quantity}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                                  {row.transaction.note} ·{' '}
                                  <span className="font-mono tabular-nums">
                                    {formatShortDate(row.transaction.date, language)}
                                  </span>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="font-mono font-bold text-xs text-zinc-950 dark:text-white tabular-nums block">
                                  {formatEUR(row.personalAmount)}
                                </span>
                                {row.grossAmount > row.personalAmount + 0.005 && (
                                  <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500 tabular-nums block">
                                    / {formatEUR(row.grossAmount)}
                                  </span>
                                )}
                              </div>
                            </button>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tags Spending Overview */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs space-y-3 transition-colors">
        <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-1.5">
            <Tag className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
              {t.stats.tagsAndTrips}
            </h3>
          </div>
          {openSettings && (
            <button
              type="button"
              onClick={() => openSettings('tags')}
              className="px-2.5 py-1 text-xs font-semibold text-indigo-900 dark:text-indigo-300 border border-dashed border-indigo-300 dark:border-indigo-800 hover:border-indigo-600 dark:hover:border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 rounded-xl flex items-center gap-1 transition-all shadow-2xs cursor-pointer active:scale-95"
            >
              <Plus className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
              <span>{isIt ? 'Gestisci Tag' : 'Manage Tags'}</span>
            </button>
          )}
        </div>

        {tagSummaries.length === 0 ? (
          <div className="text-center py-6 text-zinc-400 dark:text-zinc-500 text-xs">
            {isIt ? (
              <>
                Nessun tag creato. Tocca{' '}
                <strong className="text-zinc-700 dark:text-zinc-300 font-semibold">
                  Gestisci Tag
                </strong>{' '}
                per monitorare un viaggio o etichettare movimenti!
              </>
            ) : (
              <>
                No tags created yet. Tap{' '}
                <strong className="text-zinc-700 dark:text-zinc-300 font-semibold">
                  Manage Tags
                </strong>{' '}
                to track a trip or label movements!
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {tagSummaries.map(s => {
              const tag = s.tag;
              const isSelected = selectedTagId === tag.id;
              const tagMembers =
                sharedTagMembers[tag.id] ||
                sharedTagMembers[tag.name] ||
                sharedTagMembers[tag.name.trim().toLowerCase()] ||
                [];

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
                      <span className="text-xl shrink-0 flex items-center justify-center">
                        <EmojiGlyph emoji={tag.emoji} fallback="🏷️" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-xs text-zinc-950 dark:text-white truncate">
                            #{tag.name}
                          </span>
                          {tagMembers.length > 0 && (
                            <SharedAvatarStack members={tagMembers} size="xs" max={2} />
                          )}
                          {tag.isPinnedAlwaysActive && (
                            <span className="px-1 py-0.5 rounded text-[9px] bg-indigo-600 text-white font-bold flex items-center gap-0.5">
                              <Pin className="w-2 h-2 rotate-45" />
                              {isIt ? 'Fissato' : 'Pinned'}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-zinc-400 dark:text-zinc-500">
                          {formatMovementCount(s.transactionCount, language)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span className="font-mono font-bold text-xs text-zinc-950 dark:text-white block tabular-nums">
                          {formatEUR(s.totalSpent)}
                        </span>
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
                    <span className="text-2xl shrink-0 flex items-center justify-center">
                      <EmojiGlyph emoji={selectedTagSummary.tag.emoji} fallback="🏷️" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-zinc-950 dark:text-white">
                          {isIt
                            ? `Riepilogo #${selectedTagSummary.tag.name}`
                            : `#${selectedTagSummary.tag.name} Recap`}
                        </h4>
                        {(
                          sharedTagMembers[selectedTagSummary.tag.id] ||
                          sharedTagMembers[selectedTagSummary.tag.name] ||
                          sharedTagMembers[selectedTagSummary.tag.name.trim().toLowerCase()] ||
                          []
                        ).length > 0 && (
                          <SharedAvatarStack
                            members={
                              sharedTagMembers[selectedTagSummary.tag.id] ||
                              sharedTagMembers[selectedTagSummary.tag.name] ||
                              sharedTagMembers[selectedTagSummary.tag.name.trim().toLowerCase()] ||
                              []
                            }
                            size="xs"
                            max={3}
                          />
                        )}
                        {selectedTagSummary.tag.isPinnedAlwaysActive && (
                          <span className="px-1.5 py-0.5 rounded-md text-[9px] bg-indigo-600 text-white font-bold flex items-center gap-0.5">
                            <Pin className="w-2 h-2 rotate-45" />
                            {isIt ? 'Fissato' : 'Pinned'}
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
                          {isIt ? 'su' : 'across'} {tagExpenseCount}{' '}
                          {tagExpenseCount === 1
                            ? t.stats.expenseSingular
                            : t.stats.expensePlural}
                        </span>
                        {tagExcludedOwed > 0 && (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            ({formatEUR(tagExcludedOwed)}{' '}
                            {isIt ? 'che ti devono, esclusi' : 'owed excluded'})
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
                          {t.stats.allTime}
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
                          {isIt ? 'Periodo' : 'Period'} ({periodPillLabels[period].short})
                        </motion.button>
                      </div>
                    </LayoutGroup>

                    {openSettings && (
                      <button
                        type="button"
                        onClick={() =>
                          openSettings({
                            tab: 'tags',
                            subView: { kind: 'tag-form', tagId: selectedTagSummary.tag.id },
                          })
                        }
                        className="p-1.5 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white rounded-xl hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        title={isIt ? 'Modifica tag nelle Impostazioni' : 'Edit tag in Settings'}
                        aria-label={isIt ? `Modifica #${selectedTagSummary.tag.name}` : `Edit #${selectedTagSummary.tag.name}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedTagId(null)}
                      className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      title={isIt ? 'Chiudi riepilogo tag' : 'Close tag recap'}
                      aria-label={isIt ? 'Chiudi riepilogo tag' : 'Close tag recap'}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Full Interactive Category Wheel, Category/Subcategory Rows, and Expenses List */}
                <CategoryBreakdownSection
                  transactions={tagBaseExpenses}
                  distKind="expense"
                  totalAmount={tagTotalExpense}
                  onSelectTransaction={tx => setEditingTx(tx)}
                  centerLabel={`#${selectedTagSummary.tag.name}`}
                  emptyMessage={
                    tagRecapScope === 'period'
                      ? isIt
                        ? `Nessuna spesa con tag #${selectedTagSummary.tag.name} in questo periodo.`
                        : `No expenses tagged #${selectedTagSummary.tag.name} in this period.`
                      : isIt
                      ? `Nessuna spesa con tag #${selectedTagSummary.tag.name}.`
                      : `No expenses tagged #${selectedTagSummary.tag.name} yet.`
                  }
                  listTitle={
                    isIt
                      ? `Spese #${selectedTagSummary.tag.name}`
                      : `#${selectedTagSummary.tag.name} Expenses`
                  }
                  filteredListTitle={
                    isIt
                      ? `Spese #${selectedTagSummary.tag.name} filtrate`
                      : `Filtered #${selectedTagSummary.tag.name} Expenses`
                  }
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
            {t.settings.importBackup}
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={exportJSON}
            className="text-zinc-800 dark:text-zinc-200 font-semibold hover:underline cursor-pointer"
          >
            {isIt ? 'Scarica JSON' : 'Download JSON'}
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={exportCSV}
            className="text-zinc-800 dark:text-zinc-200 font-semibold hover:underline cursor-pointer"
          >
            {isIt ? 'Esporta CSV' : 'Export CSV'}
          </button>
        </div>

        {openSettings && (
          <button
            type="button"
            onClick={() => openSettings('data')}
            className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400 transition-colors self-start sm:self-auto cursor-pointer"
          >
            {isIt ? 'Ripristina Dati Registro' : 'Reset Ledger Data'}
          </button>
        )}
      </div>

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
