import React, { useState, useMemo, useEffect, useId } from 'react';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { X, Calendar, ArrowDown, ArrowUpDown, Check, ChevronDown } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { ACCORDION_TRANSITION, EASE_SETTLE } from '../utils/motion';
import { Transaction } from '../types';
import { getIcon } from '../utils/icons';
import {
  generateCategoryShades,
  normalizeCategoryColor,
  resolveAccountColor,
  DISTINCT_CATEGORY_PALETTE,
  DISTINCT_INCOME_PALETTE,
} from '../utils/colors';
import { formatShortDate } from '../utils/format';
import { resolveAutoTransactionNote } from '../utils/transactionNaming';
import { INITIAL_CATEGORY_GROUPS } from '../data/initialData';

interface CategoryBreakdownSectionProps {
  transactions: Transaction[];
  distKind: 'expense' | 'income';
  totalAmount: number;
  onSelectTransaction: (tx: Transaction) => void;
  centerLabel?: string;
  emptyMessage?: string;
  listTitle?: string;
  filteredListTitle?: string;
  emptyFilterHint?: string;
  resetKey?: string;
}

export const CategoryBreakdownSection: React.FC<CategoryBreakdownSectionProps> = ({
  transactions,
  distKind,
  totalAmount,
  onSelectTransaction,
  centerLabel,
  emptyMessage,
  listTitle = 'Period Movements Overview',
  filteredListTitle = 'Filtered Movements',
  emptyFilterHint = 'Tap any category or subcategory to filter',
  resetKey,
}) => {
  const { resolvedTheme } = useTheme();
  const {
    categoryGroups,
    accounts,
    tags,
    mainCurrency,
    formatCurrency,
    formatEUR,
    updateTransaction,
  } = useLedger();

  const [hoveredCategory, setHoveredCategory] = useState<{
    name: string;
    amount: number;
    percent: number;
    color: string;
    subTitle?: string;
    isSubcategory?: boolean;
    parentCategoryName?: string;
  } | null>(null);

  const [expandedCatName, setExpandedCatName] = useState<string | null>(null);

  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<{
    categoryId?: string;
    categoryName: string;
    subcategoryId?: string;
    subcategoryName?: string;
    color?: string;
  } | null>(null);

  const sortScopeId = useId();
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');

  const [editingTitleTxId, setEditingTitleTxId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');

  const handleStartTitleEdit = (e: React.MouseEvent, tx: Transaction) => {
    e.stopPropagation();
    setEditingTitleTxId(tx.id);
    setEditingTitleValue(tx.note || '');
  };

  const handleSaveTitleEdit = (txId: string) => {
    const trimmed = editingTitleValue.trim();
    const currentTx = transactions.find(t => t.id === txId);
    if (currentTx) {
      if (!trimmed) {
        const flatCats = categoryGroups.flatMap(g => g.categories);
        const cat = flatCats.find(c => c.id === currentTx.categoryId) || null;
        const sub = cat?.subcategories?.find(s => s.id === currentTx.subcategoryId) || null;
        const autoNote = resolveAutoTransactionNote({
          type: currentTx.type,
          location: currentTx.location,
          category: cat,
          subcategory: sub,
        });
        if (autoNote !== currentTx.note || currentTx.isNoteCustom !== false) {
          updateTransaction(txId, { note: autoNote, isNoteCustom: false });
        }
      } else if (trimmed !== currentTx.note) {
        updateTransaction(txId, { note: trimmed, isNoteCustom: true });
      }
    }
    setEditingTitleTxId(null);
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent, txId: string) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveTitleEdit(txId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setEditingTitleTxId(null);
    }
  };

  useEffect(() => {
    setHoveredCategory(null);
    setExpandedCatName(null);
    setSelectedCategoryFilter(null);
    setEditingTitleTxId(null);
  }, [distKind, resetKey]);

  const categoryBreakdown = useMemo(() => {
    const isExpense = distKind === 'expense';
    const total = totalAmount;

    const filtered = transactions.filter(t => {
      if (t.varianceTag === 'balance_adjustment') return false;
      if (isExpense) return t.type === 'expense';
      if (t.type !== 'income') return false;
      if (t.tags?.includes('debt_repayment') && t.varianceTag !== 'repayment_extra') return false;
      return true;
    });

    const map = new Map<
      string,
      {
        id: string;
        name: string;
        amount: number;
        color: string;
        subMap: Map<string, { name: string; amount: number }>;
      }
    >();

    const colors = isExpense ? DISTINCT_CATEGORY_PALETTE : DISTINCT_INCOME_PALETTE;
    const usedColors = new Set<string>();

    let cIdx = 0;
    for (const tx of filtered) {
      let share = tx.amount;
      if (isExpense) {
        if (tx.varianceTag === 'unrecovered_discount') {
          share = tx.amount;
        } else if (tx.owedAmount && tx.owedAmount > 0) {
          share = Math.max(0, tx.amount - tx.owedAmount);
        }
      }

      if (share <= 0) continue;

      const cat = categoryGroups
        .flatMap(g => g.categories)
        .find(c => c.id === tx.categoryId);
      const name = cat ? cat.name : 'Uncategorized';
      const catId = cat ? cat.id : 'uncat';

      let item = map.get(name);
      if (!item) {
        const canonical = INITIAL_CATEGORY_GROUPS.flatMap(g => g.categories).find(c => c.id === catId);
        let baseColor = cat?.color;

        const lowerColor = (baseColor || '').toLowerCase().trim();
        const isLegacyBlack = !lowerColor || lowerColor === '#09090b' || lowerColor === '#000000' || lowerColor === '#18181b';
        const isLegacyFoodPink = catId === 'cat-food' && (lowerColor === '#e11d48' || lowerColor === '#be185d' || lowerColor === '#db2777');
        const isLegacyShoppingPink = catId === 'cat-shopping-tech' && (lowerColor === '#e11d48' || lowerColor === '#be185d');
        const isLegacyInvestmentGreen = catId === 'cat-investments' && (lowerColor === '#059669' || lowerColor === '#16a34a');

        if (isLegacyBlack || isLegacyFoodPink || isLegacyShoppingPink || isLegacyInvestmentGreen) {
          baseColor = canonical?.color || colors[cIdx % colors.length];
        }

        let assignedColor = normalizeCategoryColor(baseColor, cIdx, colors);

        if (usedColors.has(assignedColor.toLowerCase())) {
          const nextUnused = colors.find(col => !usedColors.has(col.toLowerCase()));
          if (nextUnused) {
            assignedColor = nextUnused;
          }
        }
        usedColors.add(assignedColor.toLowerCase());
        cIdx++;

        item = {
          id: catId,
          name,
          amount: 0,
          color: assignedColor,
          subMap: new Map(),
        };
        map.set(name, item);
      }
      item.amount += share;

      const sub = cat?.subcategories?.find(s => s.id === tx.subcategoryId);
      const subName = sub ? sub.name : 'General / Main';
      const currentSub = item.subMap.get(subName) || { name: subName, amount: 0 };
      currentSub.amount += share;
      item.subMap.set(subName, currentSub);
    }

    return Array.from(map.values())
      .sort((a, b) => b.amount - a.amount)
      .map(item => {
        const subList = Array.from(item.subMap.values()).sort((a, b) => b.amount - a.amount);
        const shades = generateCategoryShades(item.color, subList.length);
        const subcategories = subList.map((s, idx) => ({
          ...s,
          color: shades[idx] || item.color,
          percent: item.amount > 0 ? (s.amount / item.amount) * 100 : 0,
          overallPercent: total > 0 ? (s.amount / total) * 100 : 0,
        }));

        return {
          id: item.id,
          name: item.name,
          amount: item.amount,
          color: item.color,
          percent: total > 0 ? (item.amount / total) * 100 : 0,
          subcategories,
        };
      });
  }, [transactions, categoryGroups, totalAmount, distKind]);

  const wheelSlices = useMemo(() => {
    const slices: Array<{
      id: string;
      categoryName: string;
      categoryColor: string;
      subcategoryName: string;
      isDirectCategory: boolean;
      amount: number;
      percent: number;
      parentPercent: number;
      color: string;
      isCategoryStart: boolean;
      isCategoryEnd: boolean;
    }> = [];

    for (const cat of categoryBreakdown) {
      if (!cat.subcategories || cat.subcategories.length === 0) {
        slices.push({
          id: cat.name,
          categoryName: cat.name,
          categoryColor: cat.color,
          subcategoryName: cat.name,
          isDirectCategory: true,
          amount: cat.amount,
          percent: cat.percent,
          parentPercent: 100,
          color: cat.color,
          isCategoryStart: true,
          isCategoryEnd: true,
        });
      } else {
        const count = cat.subcategories.length;
        cat.subcategories.forEach((sub, subIdx) => {
          slices.push({
            id: `${cat.name} › ${sub.name}`,
            categoryName: cat.name,
            categoryColor: cat.color,
            subcategoryName: sub.name,
            isDirectCategory: sub.name === cat.name,
            amount: sub.amount,
            percent: sub.overallPercent,
            parentPercent: sub.percent,
            color: sub.color,
            isCategoryStart: subIdx === 0,
            isCategoryEnd: subIdx === count - 1,
          });
        });
      }
    }
    return slices;
  }, [categoryBreakdown]);

  const overviewTransactions = useMemo(() => {
    const isExpense = distKind === 'expense';
    let list = transactions.filter(t => {
      if (t.varianceTag === 'balance_adjustment') return false;
      if (isExpense) {
        return t.type === 'expense';
      } else {
        if (t.type !== 'income') return false;
        if (t.tags?.includes('debt_repayment') && t.varianceTag !== 'repayment_extra') return false;
        return true;
      }
    });

    if (selectedCategoryFilter) {
      list = list.filter(t => {
        const cat = categoryGroups
          .flatMap(g => g.categories)
          .find(c => c.id === t.categoryId);
        const catName = cat ? cat.name : 'Uncategorized';

        if (catName !== selectedCategoryFilter.categoryName) {
          return false;
        }

        if (selectedCategoryFilter.subcategoryName) {
          const sub = cat?.subcategories?.find(s => s.id === t.subcategoryId);
          const subName = sub ? sub.name : 'General / Main';
          if (subName !== selectedCategoryFilter.subcategoryName) {
            return false;
          }
        }

        return true;
      });
    }

    return [...list].sort((a, b) => {
      if (sortBy === 'amount') {
        const diff = sortDirection === 'desc' ? b.amount - a.amount : a.amount - b.amount;
        if (Math.abs(diff) > 0.0001) return diff;
      }
      const dComp =
        sortBy === 'date' && sortDirection === 'asc'
          ? a.date.localeCompare(b.date)
          : b.date.localeCompare(a.date);
      if (dComp !== 0) return dComp;
      return sortBy === 'date' && sortDirection === 'asc'
        ? (a.createdAt || '').localeCompare(b.createdAt || '')
        : (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [transactions, distKind, selectedCategoryFilter, categoryGroups, sortBy, sortDirection]);

  const overviewTotal = useMemo(() => {
    const isExpense = distKind === 'expense';
    return overviewTransactions.reduce((sum, t) => {
      let share = t.amount;
      if (isExpense) {
        if (t.varianceTag === 'unrecovered_discount') {
          share = t.amount;
        } else if (t.owedAmount && t.owedAmount > 0) {
          share = Math.max(0, t.amount - t.owedAmount);
        }
      }
      return sum + share;
    }, 0);
  }, [overviewTransactions, distKind]);

  const defaultCenterLabel = centerLabel || (distKind === 'expense' ? 'Total Outflow' : 'Total Inflow');
  const defaultEmptyMsg =
    emptyMessage ||
    (distKind === 'expense' ? 'No expenses recorded in this period.' : 'No income recorded in this period.');

  return (
    <div className="space-y-4">
      {categoryBreakdown.length === 0 ? (
        <div className="text-center py-8 text-zinc-400 dark:text-zinc-500 text-xs">
          {defaultEmptyMsg}
        </div>
      ) : (
        <div className="py-2 flex flex-col sm:flex-row items-center justify-center gap-6">
          {/* SVG Single Color Wheel */}
          <div className="relative w-48 h-48 sm:w-52 sm:h-52 shrink-0 flex items-center justify-center">
            {(() => {
              const r = 68;
              const circumference = 2 * Math.PI * r;
              let accumulatedOffset = 0;

              return (
                <svg className="w-full h-full -rotate-90 select-none" viewBox="0 0 200 200">
                  <circle
                    cx="100"
                    cy="100"
                    r={r}
                    className="stroke-zinc-100 dark:stroke-zinc-800"
                    strokeWidth="20"
                    fill="transparent"
                  />

                  {wheelSlices.map(slice => {
                    const isExactSliceHovered =
                      hoveredCategory?.name === slice.id ||
                      hoveredCategory?.name === `${slice.categoryName} › ${slice.subcategoryName}`;

                    const isParentHovered =
                      hoveredCategory?.name === slice.categoryName ||
                      hoveredCategory?.parentCategoryName === slice.categoryName;

                    let opacity = 1;
                    if (hoveredCategory) {
                      if (isExactSliceHovered) {
                        opacity = 1;
                      } else if (isParentHovered) {
                        opacity = 0.92;
                      } else {
                        opacity = 0.22;
                      }
                    }

                    const isMultiCategory = categoryBreakdown.length > 1;
                    const isCategoryBoundary = isMultiCategory && slice.isCategoryEnd;
                    const sliceArc = (slice.percent / 100) * circumference;

                    const gap = isCategoryBoundary
                      ? (sliceArc > 4 ? 2.5 : Math.max(0.6, sliceArc * 0.25))
                      : 0;
                    const antiAliasOverlap = (!isCategoryBoundary && wheelSlices.length > 1) ? 0.35 : 0;
                    const dashLength = Math.max(0.4, sliceArc - gap + antiAliasOverlap);
                    const dasharray = `${dashLength} ${circumference}`;
                    const offset = -accumulatedOffset;
                    accumulatedOffset += sliceArc;

                    return (
                      <circle
                        key={slice.id}
                        cx="100"
                        cy="100"
                        r={r}
                        stroke={slice.color}
                        strokeWidth={isExactSliceHovered ? 24 : isParentHovered ? 22 : 20}
                        strokeDasharray={dasharray}
                        strokeDashoffset={offset}
                        strokeLinecap="butt"
                        fill="transparent"
                        className="cursor-pointer transition-all duration-200"
                        opacity={opacity}
                        onClick={() => {
                          setSelectedCategoryFilter({
                            categoryName: slice.categoryName,
                            subcategoryName: slice.isDirectCategory ? undefined : slice.subcategoryName,
                            color: slice.color,
                          });
                        }}
                        onMouseEnter={() =>
                          setHoveredCategory({
                            name: slice.isDirectCategory
                              ? slice.categoryName
                              : `${slice.categoryName} › ${slice.subcategoryName}`,
                            subTitle: slice.isDirectCategory
                              ? undefined
                              : `${slice.parentPercent.toFixed(0)}% of ${slice.categoryName}`,
                            amount: slice.amount,
                            percent: slice.percent,
                            color: slice.color,
                            isSubcategory: !slice.isDirectCategory,
                            parentCategoryName: slice.categoryName,
                          })
                        }
                        onMouseLeave={() => setHoveredCategory(null)}
                      />
                    );
                  })}
                </svg>
              );
            })()}

            {/* Center Stat */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none p-3">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={hoveredCategory ? hoveredCategory.name : 'default-center'}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.12, ease: EASE_SETTLE }}
                  className="flex flex-col items-center justify-center"
                >
                  <span
                    className="text-[10px] uppercase font-mono text-zinc-400 dark:text-zinc-500 block truncate max-w-[110px] leading-tight"
                    title={hoveredCategory ? hoveredCategory.name : undefined}
                  >
                    {hoveredCategory ? hoveredCategory.name : defaultCenterLabel}
                  </span>
                  <span className="font-mono text-sm sm:text-base font-bold text-zinc-950 dark:text-white tabular-nums my-0.5">
                    {formatEUR(hoveredCategory ? hoveredCategory.amount : totalAmount)}
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    {hoveredCategory ? `${hoveredCategory.percent.toFixed(1).replace('.', ',')}%` : '100%'}
                  </span>
                  {hoveredCategory?.subTitle && (
                    <span className="text-[9px] text-zinc-400 dark:text-zinc-500 font-mono truncate max-w-[110px] mt-0.5">
                      {hoveredCategory.subTitle}
                    </span>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          {/* Category rows with Subcategory drill-down */}
          <div className="w-full max-w-xs sm:max-w-sm md:max-w-md space-y-1.5 text-xs max-h-72 overflow-y-auto pr-1">
            {categoryBreakdown.map(item => {
              const isExpanded = expandedCatName === item.name;
              const hasSubs = item.subcategories.length > 0;
              const isCatFiltered =
                selectedCategoryFilter?.categoryName === item.name &&
                !selectedCategoryFilter?.subcategoryName;
              const isCatInFilterPath =
                selectedCategoryFilter?.categoryName === item.name;

              return (
                <div key={item.name} className="space-y-1">
                  <div
                    onClick={() => {
                      if (isCatFiltered) {
                        setSelectedCategoryFilter(null);
                      } else {
                        setSelectedCategoryFilter({
                          categoryId: item.id,
                          categoryName: item.name,
                          color: item.color,
                        });
                      }
                      setExpandedCatName(isExpanded ? null : item.name);
                    }}
                    onMouseEnter={() =>
                      setHoveredCategory({
                        name: item.name,
                        subTitle: hasSubs ? `${item.subcategories.length} subcategories` : undefined,
                        amount: item.amount,
                        percent: item.percent,
                        color: item.color,
                        parentCategoryName: item.name,
                      })
                    }
                    onMouseLeave={() => setHoveredCategory(null)}
                    className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition-colors ${
                      isCatFiltered
                        ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 shadow-xs ring-2 ring-zinc-950 dark:ring-zinc-100'
                        : isCatInFilterPath
                        ? 'bg-zinc-100 dark:bg-zinc-800 ring-1 ring-zinc-300 dark:ring-zinc-700'
                        : hoveredCategory?.name === item.name || hoveredCategory?.name.startsWith(`${item.name} › `) || isExpanded
                        ? 'bg-zinc-100 dark:bg-zinc-800'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <div
                        className="w-2.5 h-2.5 rounded-full shrink-0 aspect-square"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className={`font-semibold truncate ${isCatFiltered ? 'text-white dark:text-zinc-950' : 'text-zinc-800 dark:text-zinc-200'}`}>
                        {item.name}
                      </span>
                      {hasSubs && (
                        <span className={`inline-flex items-center gap-0.5 text-[10px] font-mono ${isCatFiltered ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-400 dark:text-zinc-500'}`}>
                          <span>({item.subcategories.length})</span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform duration-200 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </span>
                      )}
                    </div>
                    <div className={`font-mono font-bold tabular-nums shrink-0 ml-2 ${isCatFiltered ? 'text-white dark:text-zinc-950' : 'text-zinc-950 dark:text-white'}`}>
                      {formatEUR(item.amount)}{' '}
                      <span className={`text-[10px] font-normal ${isCatFiltered ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-400 dark:text-zinc-500'}`}>
                        ({item.percent.toFixed(0)}%)
                      </span>
                    </div>
                  </div>

                  {/* Collapsible Subcategories list */}
                  <AnimatePresence initial={false}>
                    {isExpanded && hasSubs && (
                      <motion.div
                        key={`subs-${item.name}`}
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={ACCORDION_TRANSITION}
                        className="overflow-hidden"
                      >
                        <div className="pl-3 pr-1.5 py-1.5 space-y-1 bg-zinc-50/80 dark:bg-zinc-800/40 rounded-xl border border-zinc-200/60 dark:border-zinc-800">
                          {item.subcategories.map(sub => {
                            const isSubHovered = hoveredCategory?.name === `${item.name} › ${sub.name}`;
                            const isSubFiltered =
                              selectedCategoryFilter?.categoryName === item.name &&
                              selectedCategoryFilter?.subcategoryName === sub.name;

                            return (
                              <div
                                key={sub.name}
                                data-interactive="true"
                                onClick={e => {
                                  e.stopPropagation();
                                  if (isSubFiltered) {
                                    setSelectedCategoryFilter({
                                      categoryId: item.id,
                                      categoryName: item.name,
                                      color: item.color,
                                    });
                                  } else {
                                    setSelectedCategoryFilter({
                                      categoryId: item.id,
                                      categoryName: item.name,
                                      subcategoryName: sub.name,
                                      color: sub.color,
                                    });
                                  }
                                }}
                                onMouseEnter={() =>
                                  setHoveredCategory({
                                    name: `${item.name} › ${sub.name}`,
                                    subTitle: `${sub.percent.toFixed(0)}% of ${item.name}`,
                                    amount: sub.amount,
                                    percent: sub.overallPercent,
                                    color: sub.color,
                                    isSubcategory: true,
                                    parentCategoryName: item.name,
                                  })
                                }
                                onMouseLeave={() => setHoveredCategory(null)}
                                className={`flex items-center justify-between text-[11px] py-1 px-2 rounded-md cursor-pointer transition-colors ${
                                  isSubFiltered
                                    ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 font-bold shadow-xs'
                                    : isSubHovered
                                    ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-950 dark:text-white font-medium'
                                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/50'
                                }`}
                              >
                                <div className="flex items-center gap-2 truncate">
                                  <div
                                    className="w-2 h-2 rounded-full shrink-0 shadow-2xs"
                                    style={{ backgroundColor: sub.color }}
                                  />
                                  <span className="truncate">{sub.name}</span>
                                </div>
                                <span className={`font-mono tabular-nums shrink-0 ${isSubFiltered ? 'text-white dark:text-zinc-950' : 'text-zinc-900 dark:text-zinc-200'}`}>
                                  {formatEUR(sub.amount)}{' '}
                                  <span className={`text-[10px] font-normal ${isSubFiltered ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-400'}`}>
                                    ({sub.percent.toFixed(0)}%)
                                  </span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Transaction Overview & Drill-down List */}
      <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-zinc-950 dark:text-white uppercase tracking-wider">
              {selectedCategoryFilter ? filteredListTitle : listTitle}
            </span>
            <AnimatePresence initial={false}>
              {selectedCategoryFilter && (
                <motion.span
                  key={`${selectedCategoryFilter.categoryName}-${selectedCategoryFilter.subcategoryName || ''}`}
                  initial={{ opacity: 0, scale: 0.9, x: -4 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.9, x: -4 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 28 }}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: `${selectedCategoryFilter.color}20`,
                    color: selectedCategoryFilter.color,
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: selectedCategoryFilter.color }}
                  />
                  <span>
                    {selectedCategoryFilter.categoryName}
                    {selectedCategoryFilter.subcategoryName && (
                      <>
                        <span className="opacity-60 mx-1">›</span>
                        <span>{selectedCategoryFilter.subcategoryName}</span>
                      </>
                    )}
                  </span>
                </motion.span>
              )}
            </AnimatePresence>
            <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">
              ({overviewTransactions.length} {overviewTransactions.length === 1 ? 'movement' : 'movements'} · {formatEUR(overviewTotal)})
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-between sm:justify-end">
            {/* Sort by Date or Amount (Asc / Desc) with Sliding Spring Pill */}
            <LayoutGroup id={`breakdown-sort-${sortScopeId}`}>
              <div className="relative inline-flex items-center p-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl select-none text-[11px] shrink-0">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    if (sortBy === 'date') {
                      setSortDirection(prev => (prev === 'desc' ? 'asc' : 'desc'));
                    } else {
                      setSortBy('date');
                      setSortDirection('desc');
                    }
                  }}
                  className={`relative z-10 px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 transition-colors cursor-pointer select-none ${
                    sortBy === 'date'
                      ? 'text-zinc-950 dark:text-white'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                  title={
                    sortBy === 'date'
                      ? sortDirection === 'desc'
                        ? 'Newest first (tap for oldest)'
                        : 'Oldest first (tap for newest)'
                      : 'Sort by date'
                  }
                >
                  {sortBy === 'date' && (
                    <motion.div
                      layoutId={`breakdown-sort-pill-${sortScopeId}`}
                      transition={{ type: 'spring', stiffness: 440, damping: 30, mass: 0.8 }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-900 shadow-2xs -z-10"
                    />
                  )}
                  <Calendar className="w-3 h-3 shrink-0" />
                  <span>Date</span>
                  <AnimatePresence initial={false}>
                    {sortBy === 'date' && (
                      <motion.span
                        key="date-dir"
                        initial={{ opacity: 0, scale: 0.6, width: 0 }}
                        animate={{
                          opacity: 1,
                          scale: 1,
                          width: 'auto',
                          rotate: sortDirection === 'asc' ? 180 : 0,
                        }}
                        exit={{ opacity: 0, scale: 0.6, width: 0 }}
                        transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                        className="inline-flex items-center justify-center origin-center"
                      >
                        <ArrowDown className="w-3 h-3 stroke-[2.5]" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    if (sortBy === 'amount') {
                      setSortDirection(prev => (prev === 'desc' ? 'asc' : 'desc'));
                    } else {
                      setSortBy('amount');
                      setSortDirection('desc');
                    }
                  }}
                  className={`relative z-10 px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 transition-colors cursor-pointer select-none ${
                    sortBy === 'amount'
                      ? 'text-zinc-950 dark:text-white'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                  title={
                    sortBy === 'amount'
                      ? sortDirection === 'desc'
                        ? 'Highest amount first (tap for lowest)'
                        : 'Lowest amount first (tap for highest)'
                      : 'Sort by amount (highest first)'
                  }
                >
                  {sortBy === 'amount' && (
                    <motion.div
                      layoutId={`breakdown-sort-pill-${sortScopeId}`}
                      transition={{ type: 'spring', stiffness: 440, damping: 30, mass: 0.8 }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-900 shadow-2xs -z-10"
                    />
                  )}
                  {sortBy === 'amount' ? (
                    <motion.span
                      animate={{ rotate: sortDirection === 'asc' ? 180 : 0 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                      className="inline-flex items-center justify-center origin-center shrink-0"
                    >
                      <ArrowDown className="w-3 h-3 stroke-[2.5]" />
                    </motion.span>
                  ) : (
                    <ArrowUpDown className="w-3 h-3 shrink-0" />
                  )}
                  <span>Amount</span>
                </motion.button>
              </div>
            </LayoutGroup>

            {selectedCategoryFilter ? (
              <motion.button
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={() => setSelectedCategoryFilter(null)}
                className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white flex items-center gap-1 cursor-pointer transition-colors px-2 py-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <span>Clear filter</span>
                <X className="w-3.5 h-3.5" />
              </motion.button>
            ) : (
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 italic hidden md:inline">
                {emptyFilterHint}
              </span>
            )}
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {overviewTransactions.length === 0 ? (
            <motion.div
              key="empty-breakdown-list"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              className="p-6 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 text-center text-xs text-zinc-400 dark:text-zinc-500"
            >
              {selectedCategoryFilter
                ? `No ${distKind}s recorded in ${selectedCategoryFilter.categoryName}${
                    selectedCategoryFilter.subcategoryName ? ` › ${selectedCategoryFilter.subcategoryName}` : ''
                  } for this selection.`
                : defaultEmptyMsg}
            </motion.div>
          ) : (
            <motion.div
              key={`${sortBy}-${sortDirection}-${selectedCategoryFilter?.categoryName || 'all'}-${selectedCategoryFilter?.subcategoryName || ''}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="divide-y divide-zinc-100 dark:divide-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900 max-h-96 overflow-y-auto"
            >
              {overviewTransactions.map(tx => {
                const cat = categoryGroups
                  .flatMap(g => g.categories)
                  .find(c => c.id === tx.categoryId);
                const sub = cat?.subcategories?.find(s => s.id === tx.subcategoryId);
                const acc = accounts.find(a => a.id === tx.accountId);
                const isSortLater =
                  tx.type === 'expense' &&
                  (cat?.isDefaultSortLater || tx.categoryId === 'cat-sort-later' || !tx.categoryId);
                const isEditingTitle = editingTitleTxId === tx.id;
                const tagNames: string[] = [];
                if (tx.tags && tx.tags.length > 0) {
                  tagNames.push(...tx.tags.filter(t => t !== 'debt_repayment'));
                } else if (tx.occasionGroupId) {
                  const legacyGrp = tags.find(g => g.id === tx.occasionGroupId);
                  if (legacyGrp) tagNames.push(legacyGrp.name);
                }

                return (
                  <motion.div
                    key={tx.id}
                    data-interactive="true"
                    whileHover={isEditingTitle ? undefined : { x: 2 }}
                    whileTap={isEditingTitle ? undefined : { scale: 0.995 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                    onClick={() => {
                      if (isEditingTitle) {
                        handleSaveTitleEdit(tx.id);
                        return;
                      }
                      onSelectTransaction(tx);
                    }}
                    className="p-3 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60 group"
                    title="Click to view or edit movement"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat?.color || (isSortLater ? '#f59e0b' : '#a1a1aa') }}
                      />
                      <div className="truncate min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          {isEditingTitle ? (
                            <div
                              className="flex items-center gap-1.5 min-w-0 flex-1 max-w-xs"
                              onClick={e => e.stopPropagation()}
                              onKeyDown={e => e.stopPropagation()}
                              onKeyUp={e => e.stopPropagation()}
                            >
                              <input
                                type="text"
                                autoFocus
                                value={editingTitleValue}
                                onChange={e => setEditingTitleValue(e.target.value)}
                                onBlur={() => handleSaveTitleEdit(tx.id)}
                                onKeyDown={e => handleTitleKeyDown(e, tx.id)}
                                onClick={e => e.stopPropagation()}
                                placeholder="Title / Description..."
                                className="px-2.5 py-1 bg-zinc-50 dark:bg-zinc-800/90 border border-zinc-300 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-300 rounded-xl text-xs font-semibold text-zinc-950 dark:text-white focus:outline-none transition-colors w-full min-w-0 shadow-2xs"
                              />
                              <button
                                type="button"
                                onMouseDown={e => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                }}
                                onClick={e => {
                                  e.stopPropagation();
                                  handleSaveTitleEdit(tx.id);
                                }}
                                className="w-7 h-7 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors shadow-2xs cursor-pointer"
                                title="Save title"
                                aria-label="Save title"
                              >
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                            </div>
                          ) : (
                            <span
                              onClick={e => handleStartTitleEdit(e, tx)}
                              title="Click to edit title"
                              className="font-bold text-zinc-950 dark:text-zinc-100 truncate cursor-text hover:underline decoration-dotted decoration-zinc-400 dark:decoration-zinc-500 rounded px-1 -mx-1 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors"
                            >
                              {tx.note || (tx.type === 'expense' ? 'Expense' : 'Income')}
                            </span>
                          )}
                          <span
                            className="text-[10px] text-zinc-400 font-mono shrink-0"
                            title={tx.date}
                          >
                            {formatShortDate(tx.date)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate flex-wrap">
                          <span
                            className={`font-medium ${
                              isSortLater
                                ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                : 'text-zinc-700 dark:text-zinc-300'
                            }`}
                          >
                            {cat?.name || (tx.type === 'expense' ? 'Sort Later' : 'Uncategorized')}
                          </span>
                          {sub && (
                            <>
                              <span className="text-zinc-400">›</span>
                              <span className="text-zinc-800 dark:text-zinc-200 font-medium">{sub.name}</span>
                            </>
                          )}
                          {acc ? (() => {
                            const AccIcon = getIcon(acc.icon);
                            return (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
                                  <AccIcon className="w-3 h-3 shrink-0" style={{ color: resolveAccountColor(acc, resolvedTheme === 'dark') }} />
                                  <span>{acc.name}</span>
                                </span>
                              </>
                            );
                          })() : tx.accountId ? (
                            <>
                              <span>·</span>
                              <span className="font-medium text-zinc-500 dark:text-zinc-400 italic">
                                Deleted Account
                              </span>
                            </>
                          ) : null}
                          {tagNames.map(tName => {
                            const tagObj = tags.find(t => t.name.toLowerCase() === tName.toLowerCase() || t.id === tName);
                            return (
                              <React.Fragment key={tName}>
                                <span>·</span>
                                <span className="text-indigo-600 dark:text-indigo-400 font-medium flex items-center gap-0.5">
                                  {tagObj?.emoji ? <span>{tagObj.emoji}</span> : <span>#</span>}
                                  <span>{tagObj ? tagObj.name : tName}</span>
                                </span>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`font-mono font-bold text-xs sm:text-sm tabular-nums block ${
                          tx.type === 'expense'
                            ? 'text-zinc-950 dark:text-zinc-100'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {tx.type === 'expense' ? '-' : '+'}
                        {formatCurrency(tx.amount, tx.mainCurrency || mainCurrency)}
                      </span>
                      {tx.originalCurrency && tx.originalCurrency !== (tx.mainCurrency || mainCurrency) && (
                        <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums block">
                          {formatCurrency(tx.originalAmount ?? tx.amount, tx.originalCurrency)}
                        </span>
                      )}
                      {tx.isRateUnconfirmed && (
                        <span className="text-[9px] font-semibold text-amber-600 dark:text-amber-400 block">
                          Unconfirmed
                        </span>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
