import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { CategoryItem, CategoryKind } from '../types';
import { getIcon } from '../utils/icons';
import {
  TRANSLATIONS,
  formatMovementCount,
  getLocalizedCategoryGroupName,
  getLocalizedCategoryName,
} from '../utils/i18n';
import { CustomSelect } from './CustomSelect';
import { SharedAvatarStack } from './SharedAvatarStack';
import { EASE_SETTLE } from '../utils/motion';
import { ResponsiveSheet } from './ResponsiveSheet';
import { X, Trash2, Check, AlertCircle, Gauge, ChevronRight } from 'lucide-react';

export interface CategoryEditContentProps {
  onClose: () => void;
  category?: CategoryItem | null;
  initialKind?: CategoryKind;
  initialGroupId?: string;
  hideHeader?: boolean;
  onNavigateToBudget?: () => void;
}

const AVAILABLE_ICONS = [
  'Tag',
  'Utensils',
  'ShoppingCart',
  'Home',
  'Zap',
  'Car',
  'HeartPulse',
  'Film',
  'Tv',
  'Plane',
  'Laptop',
  'ShoppingBag',
  'ShieldCheck',
  'TrendingUp',
  'Landmark',
  'Banknote',
  'Clock',
  'Coffee',
  'Briefcase',
  'Gift',
  'Sparkles',
  'Award',
  'Receipt',
  'Coins',
];

const AVAILABLE_COLORS = [
  '#059669',
  '#0284c7',
  '#d97706',
  '#4f46e5',
  '#e11d48',
  '#7c3aed',
  '#0891b2',
  '#ea580c',
  '#2563eb',
  '#c026d3',
  '#0d9488',
  '#64748b',
];

export const CategoryEditContent: React.FC<CategoryEditContentProps> = ({
  onClose,
  category = null,
  initialKind = 'expense',
  initialGroupId,
  hideHeader = false,
  onNavigateToBudget,
}) => {
  const {
    categoryGroups,
    addCategoryItem,
    updateCategoryItem,
    deleteCategoryItem,
    transactions,
    sharedCategoryMembers,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [name, setName] = useState('');
  const [kind, setKind] = useState<CategoryKind>(initialKind);
  const [selectedIcon, setSelectedIcon] = useState('Tag');
  const [selectedColor, setSelectedColor] = useState('#059669');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Filter groups according to current kind
  const filteredGroups = categoryGroups.filter(g =>
    kind === 'income' ? g.kind === 'income' : g.kind !== 'income'
  );

  useEffect(() => {
    if (category) {
      setName(category.name);
      setKind(category.kind || 'expense');
      setSelectedIcon(category.icon || 'Tag');
      setSelectedColor(category.color || (category.kind === 'income' ? '#10b981' : '#059669'));
      const parentGrp = categoryGroups.find(g => g.categories.some(c => c.id === category.id));
      setSelectedGroupId(parentGrp?.id || filteredGroups[0]?.id || '');
    } else {
      setName('');
      setKind(initialKind);
      setSelectedIcon(initialKind === 'income' ? 'Landmark' : 'Tag');
      setSelectedColor(initialKind === 'income' ? '#10b981' : '#059669');
      const targetGrp = initialGroupId
        ? initialGroupId
        : filteredGroups[0]?.id || categoryGroups[0]?.id || '';
      setSelectedGroupId(targetGrp);
    }
    setNameError(null);
    setShowDeleteConfirm(false);
  }, [category, initialKind, initialGroupId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!showDeleteConfirm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setShowDeleteConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showDeleteConfirm]);

  const isEditing = !!category;
  const isProtectedSystemCategory =
    category?.isDefaultSortLater ||
    ['cat-sort-later', 'cat-balance-adjustment', 'cat-repayment-extras', 'cat-unrecovered-debt'].includes(
      category?.id || ''
    );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameError(t.validation.categoryNameRequired);
      return;
    }

    setNameError(null);
    const chosenGrp = selectedGroupId || filteredGroups[0]?.id || categoryGroups[0]?.id;

    if (category) {
      updateCategoryItem(category.id, {
        name: name.trim().slice(0, 100),
        icon: selectedIcon,
        color: selectedColor,
        groupId: chosenGrp,
      });
    } else {
      addCategoryItem(chosenGrp, {
        name: name.trim().slice(0, 100),
        icon: selectedIcon,
        color: selectedColor,
        kind,
        subcategories: [],
      });
    }

    onClose();
  };

  const handleConfirmDelete = () => {
    if (!category || isProtectedSystemCategory) return;
    deleteCategoryItem(category.id);
    setShowDeleteConfirm(false);
    onClose();
  };

  const IconComp = getIcon(selectedIcon);
  const sharedMembers = category ? sharedCategoryMembers[category.id] || [] : [];

  return (
    <div className="flex flex-col min-h-0 flex-1 text-xs min-w-0">
      {!hideHeader && (
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800 mb-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-xl flex items-center justify-center shadow-xs shrink-0"
              style={{ backgroundColor: `${selectedColor}25`, color: selectedColor }}
            >
              <IconComp className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                  {isEditing ? (isIt ? 'Modifica Categoria' : 'Edit Category') : (isIt ? 'Nuova Categoria' : 'Add New Category')}
                </h3>
                {sharedMembers.length > 0 && (
                  <SharedAvatarStack members={sharedMembers} size="xs" max={2} />
                )}
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {isEditing
                  ? (isIt ? 'Modifica nome, icona e gruppo' : 'Modify category name, icon, and bucket')
                  : (isIt ? 'Crea una categoria per i movimenti' : 'Create a category for movements')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label={t.common.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Delete Confirmation Overlay */}
      {showDeleteConfirm && category ? (() => {
        const txCount = transactions.filter(t => t.categoryId === category.id).length;
        const localizedCatName = getLocalizedCategoryName(category.id, category.name, language);
        return (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: EASE_SETTLE }}
            className="space-y-3.5 py-1"
          >
            <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-zinc-950 dark:text-white">
                  {isIt ? `Eliminare "${localizedCatName}"?` : `Delete “${localizedCatName}”?`}
                </h4>
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">
                  {isIt ? 'Eliminazione definitiva' : 'Permanent deletion'}
                </span>
              </div>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              {txCount > 0 ? (
                <span className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-xl border border-amber-200/80 dark:border-amber-800/50 block leading-relaxed">
                  {isIt ? (
                    <>
                      Nota: <strong>{formatMovementCount(txCount, language)}</strong> usano &ldquo;{localizedCatName}&rdquo;. Resteranno nello storico, ma la loro categoria verrà rimossa.
                    </>
                  ) : (
                    <>
                      Notice: <strong>{formatMovementCount(txCount, language)}</strong> are categorized under &ldquo;{localizedCatName}&rdquo;. They will remain in your history, but their category tag will be unassigned.
                    </>
                  )}
                </span>
              ) : (
                <span>
                  {isIt
                    ? 'Questa categoria non ha movimenti registrati e verrà rimossa.'
                    : 'This category has no logged transactions and will be removed.'}
                </span>
              )}
            </p>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 min-h-[40px] py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 min-h-[40px] py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
              >
                {isIt ? 'Sì, elimina categoria' : 'Yes, Delete Category'}
              </button>
            </div>
          </motion.div>
        );
      })() : (
        <form onSubmit={handleSubmit} noValidate className={`space-y-3.5 ${hideHeader ? '' : 'overflow-y-auto overflow-x-hidden pr-1 flex-1'} min-w-0`}>
          {/* Kind Switch (only when creating) */}
          {!isEditing && (
            <div className="flex items-center p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setKind('expense');
                  setSelectedGroupId(categoryGroups.find(g => g.kind !== 'income')?.id || '');
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  kind === 'expense'
                    ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-xs font-bold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                {t.quickLog.expense}
              </button>
              <button
                type="button"
                onClick={() => {
                  setKind('income');
                  setSelectedGroupId(categoryGroups.find(g => g.kind === 'income')?.id || '');
                }}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  kind === 'income'
                    ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-xs font-bold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                {t.quickLog.income}
              </button>
            </div>
          )}

          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              {isIt ? 'Nome Categoria' : 'Category Name'}
            </label>
            <input
              type="text"
              maxLength={100}
              value={name}
              onChange={e => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder={isIt ? 'es. Spesa, Ristoranti, Affitto' : 'e.g. Groceries, Restaurants, Rent'}
              className={`w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800/80 border rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none ${
                nameError
                  ? 'border-rose-500 focus:border-rose-500'
                  : 'border-zinc-200 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-400'
              }`}
              autoFocus
            />
            {nameError && (
              <p role="alert" className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                <AlertCircle className="w-3 h-3 shrink-0" />
                <span>{nameError}</span>
              </p>
            )}
          </div>

          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              {isIt ? 'Gruppo di Allocazione' : 'Allocation Group'}
            </label>
            <CustomSelect
              value={selectedGroupId}
              onChange={setSelectedGroupId}
              ariaLabel={isIt ? 'Gruppo di Allocazione' : 'Allocation Group'}
              options={filteredGroups.map(g => ({
                value: g.id,
                label: getLocalizedCategoryGroupName(g.id, g.name, language),
                subtitle: g.targetAllocationPercent ? `${g.targetAllocationPercent}%` : undefined,
              }))}
            />
          </div>

          {/* Icon Picker */}
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              {isIt ? 'Scegli Icona' : 'Choose Icon'}
            </label>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1.5 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 rounded-xl">
              {AVAILABLE_ICONS.map(iconName => {
                const Icon = getIcon(iconName);
                const isSel = selectedIcon === iconName;
                return (
                  <button
                    key={iconName}
                    type="button"
                    onClick={() => setSelectedIcon(iconName)}
                    className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                      isSel
                        ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 scale-105 shadow-2xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/80 dark:hover:bg-zinc-700'
                    }`}
                    title={iconName}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Accent Picker */}
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              {isIt ? 'Colore' : 'Color Accent'}
            </label>
            <div className="flex flex-wrap gap-2 p-2 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 rounded-xl">
              {AVAILABLE_COLORS.map(color => {
                const isSel = selectedColor === color;
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setSelectedColor(color)}
                    className={`w-6 h-6 rounded-full transition-transform flex items-center justify-center cursor-pointer ${
                      isSel ? 'ring-2 ring-offset-2 ring-zinc-950 dark:ring-white scale-110' : ''
                    }`}
                    style={{ backgroundColor: color }}
                  >
                    {isSel && <Check className="w-3 h-3 text-white drop-shadow-sm stroke-[3]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {kind === 'expense' && !isProtectedSystemCategory && (
            onNavigateToBudget ? (
              <button
                type="button"
                onClick={onNavigateToBudget}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5 min-w-0 truncate">
                  <Gauge className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  <span className="truncate">{t.budget.editInBudgetSettings}</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              </button>
            ) : null
          )}

          <div className="pt-2 flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800">
            {isEditing && !isProtectedSystemCategory ? (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="min-h-[40px] py-2 px-3 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                title={isIt ? 'Elimina categoria' : 'Delete category'}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.common.delete}</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] py-2 px-3.5 border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                className="min-h-[40px] py-2 px-4 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>
                  {isEditing
                    ? (isIt ? 'Salva Modifiche' : 'Save Changes')
                    : (isIt ? 'Crea Categoria' : 'Create Category')}
                </span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};

interface CategoryEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  category?: CategoryItem | null;
  initialKind?: CategoryKind;
  initialGroupId?: string;
}

export const CategoryEditModal: React.FC<CategoryEditModalProps> = ({
  isOpen,
  onClose,
  category = null,
  initialKind = 'expense',
  initialGroupId,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-[100]"
      maxWidthClass="sm:max-w-md"
      cardClassName="text-xs"
    >
      <div className="p-4 pt-2 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 flex flex-col min-h-0 flex-1 overflow-hidden">
        {isOpen && (
          <CategoryEditContent
            category={category}
            initialKind={initialKind}
            initialGroupId={initialGroupId}
            onClose={onClose}
          />
        )}
      </div>
    </ResponsiveSheet>
  );
};
