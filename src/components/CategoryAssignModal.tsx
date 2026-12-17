import React, { useEffect, useMemo } from 'react';
import { Sliders, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { Transaction } from '../types';
import { getIcon } from '../utils/icons';
import { resolveCategoryColor } from '../utils/colors';
import {
  TRANSLATIONS,
  getLocalizedCategoryGroupName,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
} from '../utils/i18n';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';

const SYSTEM_AUTO_CATEGORY_IDS = new Set([
  'cat-balance-adjustment',
  'cat-repayment-extras',
  'cat-unrecovered-debt',
]);

interface CategoryAssignModalProps {
  transaction: Transaction | null;
  onClose: () => void;
  onSelectCategory: (categoryId: string, subcategoryId?: string) => void;
  onOpenManageCategories?: (creating: boolean) => void;
  isNestedModalOpen?: boolean;
  zIndexClass?: string;
}

export const CategoryAssignModal: React.FC<CategoryAssignModalProps> = ({
  transaction,
  onClose,
  onSelectCategory,
  onOpenManageCategories,
  isNestedModalOpen = false,
  zIndexClass = 'z-50',
}) => {
  const {
    categoryGroups,
    derivedSharedCategories,
    sharedCategoryMembers,
    sharedSubcategoryMembers,
    mainCurrency,
    formatCurrency,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  useEffect(() => {
    if (!transaction) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isNestedModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [transaction, isNestedModalOpen, onClose]);

  const unmergedSharedCategories = useMemo(() => {
    if (!transaction) return [];
    const existingIds = new Set(categoryGroups.flatMap(g => g.categories.map(c => c.id)));
    return derivedSharedCategories.filter(
      c =>
        !existingIds.has(c.id) &&
        !SYSTEM_AUTO_CATEGORY_IDS.has(c.id) &&
        (c.id === transaction.categoryId ||
          (transaction.type === 'income' ? c.kind === 'income' : c.kind !== 'income'))
    );
  }, [categoryGroups, derivedSharedCategories, transaction]);

  return (
    <ResponsiveSheet
      isOpen={!!transaction}
      onClose={onClose}
      zIndexClass={zIndexClass}
      maxWidthClass="sm:max-w-md"
    >
      {transaction && (
        <div className="p-4 pt-2 sm:p-5 flex flex-col min-h-0 flex-1 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3 shrink-0">
            <div className="min-w-0 pr-2">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                {isIt ? 'Assegna Categoria e Sottocategoria' : 'Assign Category & Subcategory'}
              </h3>
              <p className="text-xs text-zinc-400 dark:text-zinc-500 truncate">
                {transaction.note || (isIt ? 'Movimento' : 'Movement')} ·{' '}
                {formatCurrency(
                  transaction.amount,
                  transaction.mainCurrency || mainCurrency
                )}
                {transaction.originalCurrency &&
                transaction.originalCurrency !==
                  (transaction.mainCurrency || mainCurrency)
                  ? ` (${formatCurrency(
                      transaction.originalAmount ?? transaction.amount,
                      transaction.originalCurrency
                    )})`
                  : ''}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenManageCategories && (
                <button
                  type="button"
                  onClick={() => onOpenManageCategories(false)}
                  className="text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  <Sliders className="w-3 h-3" />
                  <span>{isIt ? 'Gestisci' : 'Manage'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

            <div className="space-y-3 overflow-y-auto pr-1 flex-1">
              {categoryGroups
                .filter(g => {
                  const hasAssigned = g.categories.some(c => c.id === transaction.categoryId);
                  if (hasAssigned) return true;
                  return transaction.type === 'income' ? g.kind === 'income' : g.kind !== 'income';
                })
                .map(group => {
                  const visibleCategories = group.categories.filter(
                    c => !SYSTEM_AUTO_CATEGORY_IDS.has(c.id) || c.id === transaction.categoryId
                  );
                  if (visibleCategories.length === 0) return null;

                  return (
                    <div key={group.id} className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 px-1 block">
                        {getLocalizedCategoryGroupName(group.id, group.name, language)}
                      </span>
                      <div className="space-y-1.5">
                        {visibleCategories.map(cat => {
                          const isCurrent = transaction.categoryId === cat.id;
                          const Icon = getIcon(cat.icon);
                          const subcats = cat.subcategories || [];
                          const catMembers = sharedCategoryMembers[cat.id] || [];

                          return (
                            <div
                              key={cat.id}
                              onClick={
                                subcats.length === 0 ? () => onSelectCategory(cat.id) : undefined
                              }
                              className={`p-2 rounded-2xl border transition-colors ${
                                subcats.length === 0 ? 'cursor-pointer' : ''
                              } ${
                                isCurrent
                                  ? 'border-zinc-950 dark:border-zinc-200 bg-zinc-50 dark:bg-zinc-800/90'
                                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-800/40 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => onSelectCategory(cat.id)}
                                  className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex-1 text-left cursor-pointer min-w-0"
                                >
                                  <Icon
                                    className="w-4 h-4 shrink-0"
                                    style={{ color: resolveCategoryColor(cat) }}
                                  />
                                  <span className="truncate">
                                    {getLocalizedCategoryName(cat.id, cat.name, language)}
                                  </span>
                                  {catMembers.length > 0 && (
                                    <SharedAvatarStack members={catMembers} size="xs" max={2} />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => onSelectCategory(cat.id)}
                                  className="px-2 py-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-700 hover:bg-zinc-950 hover:text-white dark:hover:bg-zinc-200 dark:hover:text-zinc-950 text-[10px] font-bold text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer shrink-0"
                                >
                                  {isIt ? 'Seleziona' : 'Select'}
                                </button>
                              </div>

                              {subcats.length > 0 && (
                                <div className="mt-2 pt-1.5 border-t border-zinc-100 dark:border-zinc-700/60 flex flex-wrap gap-1">
                                  {subcats.map(sub => {
                                    const isSubCurrent =
                                      transaction.categoryId === cat.id &&
                                      transaction.subcategoryId === sub.id;
                                    const subMembers = sharedSubcategoryMembers[sub.id] || [];

                                    return (
                                      <button
                                        key={sub.id}
                                        type="button"
                                        onClick={() => onSelectCategory(cat.id, sub.id)}
                                        className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                                          isSubCurrent
                                            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-2xs'
                                            : 'bg-zinc-100/80 dark:bg-zinc-700/70 hover:bg-zinc-200 dark:hover:bg-zinc-600 text-zinc-700 dark:text-zinc-300'
                                        }`}
                                      >
                                        <span>
                                          {getLocalizedSubcategoryName(sub.id, sub.name, language)}
                                        </span>
                                        {subMembers.length > 0 && (
                                          <SharedAvatarStack members={subMembers} size="xs" max={2} />
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

              {unmergedSharedCategories.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 px-1 block">
                    {isIt ? 'Categorie dai conti condivisi' : 'From Shared Accounts'}
                  </span>
                  <div className="space-y-1.5">
                    {unmergedSharedCategories.map(cat => {
                      const isCurrent = transaction.categoryId === cat.id;
                      const Icon = getIcon(cat.icon);
                      const subcats = cat.subcategories || [];
                      const catMembers = sharedCategoryMembers[cat.id] || [];

                      return (
                        <div
                          key={cat.id}
                          onClick={subcats.length === 0 ? () => onSelectCategory(cat.id) : undefined}
                          className={`p-2 rounded-2xl border transition-colors ${
                            subcats.length === 0 ? 'cursor-pointer' : ''
                          } ${
                            isCurrent
                              ? 'border-zinc-950 dark:border-zinc-200 bg-zinc-50 dark:bg-zinc-800/90'
                              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-800/40 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectCategory(cat.id)}
                              className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex-1 text-left cursor-pointer min-w-0"
                            >
                              <Icon
                                className="w-4 h-4 shrink-0"
                                style={{ color: resolveCategoryColor(cat) }}
                              />
                              <span className="truncate">
                                {getLocalizedCategoryName(cat.id, cat.name, language)}
                              </span>
                              {catMembers.length > 0 && (
                                <SharedAvatarStack members={catMembers} size="xs" max={2} />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => onSelectCategory(cat.id)}
                              className="px-2 py-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-700 hover:bg-zinc-950 hover:text-white dark:hover:bg-zinc-200 dark:hover:text-zinc-950 text-[10px] font-bold text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer shrink-0"
                            >
                              {isIt ? 'Seleziona' : 'Select'}
                            </button>
                          </div>

                          {subcats.length > 0 && (
                            <div className="mt-2 pt-1.5 border-t border-zinc-100 dark:border-zinc-700/60 flex flex-wrap gap-1">
                              {subcats.map(sub => {
                                const isSubCurrent =
                                  transaction.categoryId === cat.id &&
                                  transaction.subcategoryId === sub.id;
                                const subMembers = sharedSubcategoryMembers[sub.id] || [];

                                return (
                                  <button
                                    key={sub.id}
                                    type="button"
                                    onClick={() => onSelectCategory(cat.id, sub.id)}
                                    className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 ${
                                      isSubCurrent
                                        ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-2xs'
                                        : 'bg-zinc-100/80 dark:bg-zinc-700/70 hover:bg-zinc-200 dark:hover:bg-zinc-600 text-zinc-700 dark:text-zinc-300'
                                    }`}
                                  >
                                    <span>
                                      {getLocalizedSubcategoryName(sub.id, sub.name, language)}
                                    </span>
                                    {subMembers.length > 0 && (
                                      <SharedAvatarStack members={subMembers} size="xs" max={2} />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
      )}
    </ResponsiveSheet>
  );
};
