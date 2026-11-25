import React, { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Account, CategoryGroup, Person, TagItem } from '../types';
import { PersonDebtSummary } from '../context/LedgerContext';
import { getIcon } from '../utils/icons';
import { resolveAccountColor, resolveCategoryColor } from '../utils/colors';
import {
  X,
  SlidersHorizontal,
  Users,
  CreditCard,
  FolderKanban,
  Tag as TagIcon,
  Coins,
  AlertTriangle,
  Clock,
  Pin,
  Check,
  Landmark,
  RotateCcw,
} from 'lucide-react';

export type MovementTypeFilter = 'all' | 'unsorted' | 'expense' | 'income' | 'transfer';
export type DebtStatusFilter = 'all' | 'pending' | 'settled';

interface MovementsFilterSheetProps {
  isOpen: boolean;
  onClose: () => void;
  viewMode: 'movements' | 'recurring';
  typeFilter: MovementTypeFilter;
  setTypeFilter: (val: MovementTypeFilter) => void;
  selectedPersonIds: string[];
  togglePersonFilter: (personId: string) => void;
  debtStatusFilter: DebtStatusFilter;
  setDebtStatusFilter: (val: DebtStatusFilter) => void;
  selectedAccountIds: string[];
  toggleAccountFilter: (accountId: string) => void;
  selectedCategoryIds: string[];
  toggleCategoryFilter: (categoryId: string) => void;
  selectedTagNames: string[];
  toggleTagFilter: (tagName: string) => void;
  selectedCurrencies: string[];
  toggleCurrencyFilter: (currencyCode: string) => void;
  onlyUnconfirmedRates: boolean;
  setOnlyUnconfirmedRates: React.Dispatch<React.SetStateAction<boolean>>;
  onClearAll: () => void;
  matchingCount: number;
  activeFilterCount: number;
  unsortedCount: number;
  usedCurrencies: string[];
  hasUnconfirmedRates: boolean;
  filterAccounts: Account[];
  sortedPeople: Person[];
  sortedTags: TagItem[];
  categoryGroups: CategoryGroup[];
  personDebtSummaries: PersonDebtSummary[];
  formatEUR: (amount: number) => string;
  resolvedTheme: 'light' | 'dark';
}

export const MovementsFilterSheet: React.FC<MovementsFilterSheetProps> = ({
  isOpen,
  onClose,
  viewMode,
  typeFilter,
  setTypeFilter,
  selectedPersonIds,
  togglePersonFilter,
  debtStatusFilter,
  setDebtStatusFilter,
  selectedAccountIds,
  toggleAccountFilter,
  selectedCategoryIds,
  toggleCategoryFilter,
  selectedTagNames,
  toggleTagFilter,
  selectedCurrencies,
  toggleCurrencyFilter,
  onlyUnconfirmedRates,
  setOnlyUnconfirmedRates,
  onClearAll,
  matchingCount,
  activeFilterCount,
  unsortedCount,
  usedCurrencies,
  hasUnconfirmedRates,
  filterAccounts,
  sortedPeople,
  sortedTags,
  categoryGroups,
  personDebtSummaries,
  formatEUR,
  resolvedTheme,
}) => {
  const personSummaryMap = useMemo(() => {
    const map = new Map<string, PersonDebtSummary>();
    for (const summary of personDebtSummaries) {
      map.set(summary.person.id, summary);
    }
    return map;
  }, [personDebtSummaries]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="movements-filter-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={e => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[85] bg-zinc-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 cursor-pointer"
        >
          <motion.div
            key="movements-filter-sheet"
            initial={{ opacity: 0, y: 28, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-zinc-900 w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl flex flex-col max-h-[88dvh] cursor-default overflow-hidden"
          >
            {/* Mobile Drag Handle */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>

            {/* Sheet Header */}
            <div className="px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 shrink-0">
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white leading-tight">
                    Filter {viewMode === 'movements' ? 'Movements' : 'Scheduled Rules'}
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Combine multiple filters across people, accounts, categories & tags
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
                aria-label="Close filters"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 sm:p-5 space-y-5 overflow-y-auto flex-1">
              {/* 1. Transaction Type */}
              <section className="space-y-2">
                <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 block">
                  Movement Type
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'unsorted', label: 'Sort Later' },
                      { id: 'expense', label: 'Expenses' },
                      { id: 'income', label: 'Income' },
                      { id: 'transfer', label: 'Transfers' },
                    ] as const
                  ).map(opt => {
                    const isSelected = typeFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTypeFilter(opt.id)}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer border ${
                          isSelected
                            ? opt.id === 'unsorted'
                              ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                              : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-2xs'
                            : 'bg-zinc-50 dark:bg-zinc-800/70 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200/80 dark:border-zinc-700/70'
                        }`}
                      >
                        {opt.id === 'unsorted' && <Clock className="w-3.5 h-3.5 shrink-0" />}
                        <span className="truncate">{opt.label}</span>
                        {opt.id === 'unsorted' && unsortedCount > 0 && viewMode === 'movements' && (
                          <span
                            className={`text-[10px] font-mono tabular-nums px-1 rounded ${
                              isSelected
                                ? 'bg-amber-600/80 text-white'
                                : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {unsortedCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 2. People & Shared Debts */}
              {(sortedPeople.length > 0 || debtStatusFilter !== 'all') && (
                <section className="space-y-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Owed</span>
                      {selectedPersonIds.length > 0 && (
                        <span className="font-mono text-[10px] text-amber-700 dark:text-amber-300">
                          ({selectedPersonIds.length} selected)
                        </span>
                      )}
                    </span>

                    {/* Debt Status segmented control */}
                    <div className="inline-flex items-center p-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-[11px]">
                      {(
                        [
                          { id: 'all', label: 'Any' },
                          { id: 'pending', label: 'Owed' },
                          { id: 'settled', label: 'Settled' },
                        ] as const
                      ).map(st => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setDebtStatusFilter(st.id)}
                          className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                            debtStatusFilter === st.id
                              ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs'
                              : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {sortedPeople.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {sortedPeople.map(person => {
                        const isSelected = selectedPersonIds.includes(person.id);
                        const summary = personSummaryMap.get(person.id);
                        const hasOpenDebt = summary && summary.totalOwed > 0;
                        return (
                          <button
                            key={person.id}
                            type="button"
                            onClick={() => togglePersonFilter(person.id)}
                            aria-pressed={isSelected}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer border ${
                              isSelected
                                ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                                : 'bg-zinc-50 dark:bg-zinc-800/70 hover:bg-amber-50/70 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/70'
                            }`}
                          >
                            <span>{person.emoji || '👤'}</span>
                            <span>{person.name}</span>
                            {hasOpenDebt && (
                              <span
                                className={`text-[10px] font-mono tabular-nums ${
                                  isSelected
                                    ? 'text-amber-100'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {formatEUR(summary.totalOwed)}
                              </span>
                            )}
                            {isSelected && <Check className="w-3 h-3 stroke-[2.6]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* 3. Accounts */}
              {filterAccounts.length > 0 && (
                <section className="space-y-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                  <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                    <span>Accounts</span>
                    {selectedAccountIds.length > 0 && (
                      <span className="font-mono text-[10px] text-zinc-700 dark:text-zinc-300">
                        ({selectedAccountIds.length} selected)
                      </span>
                    )}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {filterAccounts.map(acc => {
                      const isSelected = selectedAccountIds.includes(acc.id);
                      const AccIcon = getIcon(acc.icon, Landmark);
                      const iconOnDarkBg = isSelected
                        ? resolvedTheme === 'light'
                        : resolvedTheme === 'dark';
                      const iconColor = resolveAccountColor(acc, iconOnDarkBg);

                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => toggleAccountFilter(acc.id)}
                          aria-pressed={isSelected}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer border ${
                            isSelected
                              ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-xs'
                              : 'bg-zinc-50 dark:bg-zinc-800/70 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/70'
                          }`}
                        >
                          {acc.isDefault && (
                            <Pin
                              className={`w-2.5 h-2.5 rotate-45 shrink-0 ${
                                isSelected ? 'text-amber-400 dark:text-amber-600' : 'text-amber-500'
                              }`}
                            />
                          )}
                          <AccIcon className="w-3.5 h-3.5 shrink-0" style={{ color: iconColor }} />
                          <span>{acc.name}</span>
                          {acc.currency && (
                            <span
                              className={`text-[10px] font-mono ${
                                isSelected ? 'opacity-75' : 'text-zinc-400 dark:text-zinc-500'
                              }`}
                            >
                              {acc.currency}
                            </span>
                          )}
                          {isSelected && <Check className="w-3 h-3 stroke-[2.6]" />}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 4. Categories */}
              {categoryGroups.some(g => g.categories.length > 0) && (
                <section className="space-y-3 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                  <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <FolderKanban className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                    <span>Categories</span>
                    {selectedCategoryIds.length > 0 && (
                      <span className="font-mono text-[10px] text-zinc-700 dark:text-zinc-300">
                        ({selectedCategoryIds.length} selected)
                      </span>
                    )}
                  </span>

                  <div className="space-y-2.5">
                    {categoryGroups
                      .filter(g => g.categories.length > 0)
                      .map(group => (
                        <div key={group.id} className="space-y-1.5">
                          <span className="text-[10px] font-semibold text-zinc-400 dark:text-zinc-500 block">
                            {group.name}
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {group.categories.map(cat => {
                              const isSelected = selectedCategoryIds.includes(cat.id);
                              const CatIcon = getIcon(cat.icon);
                              const catColor = resolveCategoryColor(cat);
                              return (
                                <button
                                  key={cat.id}
                                  type="button"
                                  onClick={() => toggleCategoryFilter(cat.id)}
                                  aria-pressed={isSelected}
                                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer border ${
                                    isSelected
                                      ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-xs'
                                      : 'bg-zinc-50 dark:bg-zinc-800/70 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/70'
                                  }`}
                                >
                                  <CatIcon
                                    className="w-3.5 h-3.5 shrink-0"
                                    style={{ color: isSelected ? undefined : catColor }}
                                  />
                                  <span>{cat.name}</span>
                                  {isSelected && <Check className="w-3 h-3 stroke-[2.6]" />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                  </div>
                </section>
              )}

              {/* 5. Tags */}
              {sortedTags.length > 0 && (
                <section className="space-y-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                  <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <TagIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Tags</span>
                    {selectedTagNames.length > 0 && (
                      <span className="font-mono text-[10px] text-indigo-700 dark:text-indigo-300">
                        ({selectedTagNames.length} selected)
                      </span>
                    )}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {sortedTags.map(tag => {
                      const isSelected = selectedTagNames.includes(tag.name);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => toggleTagFilter(tag.name)}
                          aria-pressed={isSelected}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer border ${
                            isSelected
                              ? 'bg-indigo-600 dark:bg-indigo-500 text-white border-indigo-600 dark:border-indigo-500 shadow-xs'
                              : tag.isPinnedAlwaysActive
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/40 text-indigo-900 dark:text-indigo-200 border-indigo-200/80 dark:border-indigo-800/70'
                              : 'bg-zinc-50 dark:bg-zinc-800/70 hover:bg-indigo-50/60 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/70'
                          }`}
                        >
                          {tag.isPinnedAlwaysActive && (
                            <Pin
                              className={`w-2.5 h-2.5 rotate-45 shrink-0 ${
                                isSelected ? 'text-indigo-100' : 'text-indigo-500'
                              }`}
                            />
                          )}
                          <span>{tag.emoji || '🏷️'}</span>
                          <span>#{tag.name}</span>
                          {isSelected && <Check className="w-3 h-3 stroke-[2.6]" />}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 6. Currency & FX Confirmation */}
              {(usedCurrencies.length > 1 || hasUnconfirmedRates) && (
                <section className="space-y-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                  <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                    <span>Currency & FX Rate</span>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {usedCurrencies.map(code => {
                      const isSelected = selectedCurrencies.includes(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => toggleCurrencyFilter(code)}
                          aria-pressed={isSelected}
                          className={`px-3 py-1.5 rounded-xl text-xs font-mono font-semibold transition-all flex items-center gap-1.5 cursor-pointer border ${
                            isSelected
                              ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-xs'
                              : 'bg-zinc-50 dark:bg-zinc-800/70 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/70'
                          }`}
                        >
                          <span>{code}</span>
                          {isSelected && <Check className="w-3 h-3 stroke-[2.6]" />}
                        </button>
                      );
                    })}
                    {hasUnconfirmedRates && (
                      <button
                        type="button"
                        onClick={() => setOnlyUnconfirmedRates(prev => !prev)}
                        aria-pressed={onlyUnconfirmedRates}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer border ${
                          onlyUnconfirmedRates
                            ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                            : 'bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-900 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Unconfirmed Rate</span>
                        {onlyUnconfirmedRates && <Check className="w-3 h-3 stroke-[2.6]" />}
                      </button>
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/95 flex items-center justify-between gap-3 shrink-0 pb-[max(0.875rem,env(safe-area-inset-bottom,0px))]">
              <button
                type="button"
                disabled={activeFilterCount === 0}
                onClick={onClearAll}
                className="px-3.5 py-2.5 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-bold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors shadow-xs cursor-pointer"
              >
                Show {matchingCount} {viewMode === 'movements' ? (matchingCount === 1 ? 'Movement' : 'Movements') : (matchingCount === 1 ? 'Schedule' : 'Schedules')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
