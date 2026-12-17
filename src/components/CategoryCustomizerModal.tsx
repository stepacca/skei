import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { CategoryItem, CategoryKind } from '../types';
import { getIcon } from '../utils/icons';
import { CustomSelect } from './CustomSelect';
import { SharedAvatarStack } from './SharedAvatarStack';
import { resolveCategoryColor } from '../utils/colors';
import {
  TRANSLATIONS,
  formatMovementCount,
  getLocalizedCategoryGroupName,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
} from '../utils/i18n';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import { useScrollLock } from '../hooks/useBottomSheet';
import {
  X,
  Plus,
  Trash2,
  Edit2,
  Check,
  ChevronDown,
  ChevronUp,
  FolderTree,
  GripVertical,
  AlertCircle,
} from 'lucide-react';

interface CategoryCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialKind?: CategoryKind;
  initialCreating?: boolean;
  zIndexClass?: string;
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

export interface CategoryManagerContentProps {
  initialKind?: CategoryKind;
  initialCreating?: boolean;
  onClose?: () => void;
  isEmbedded?: boolean;
}

export const CategoryManagerContent: React.FC<CategoryManagerContentProps> = ({
  initialKind = 'expense',
  initialCreating = false,
  onClose,
  isEmbedded = false,
}) => {
  const {
    categoryGroups,
    addCategoryItem,
    updateCategoryItem,
    deleteCategoryItem,
    addSubcategory,
    updateSubcategory,
    deleteSubcategory,
    reorderCategories,
    transactions,
    sharedCategoryMembers,
    sharedSubcategoryMembers,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [activeTab, setActiveTab] = useState<CategoryKind>(initialKind);

  // Main Category creation/editing state
  const [isAddingCategory, setIsAddingCategory] = useState(Boolean(initialCreating));
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryNameError, setCategoryNameError] = useState<string | null>(null);
  const [selectedIcon, setSelectedIcon] = useState('Tag');
  const [selectedColor, setSelectedColor] = useState(initialKind === 'income' ? '#10b981' : '#059669');

  // Filter groups and categories by kind
  const filteredGroups = categoryGroups.filter(g =>
    activeTab === 'income' ? g.kind === 'income' : g.kind !== 'income'
  );

  const allCategoriesOfKind: CategoryItem[] = filteredGroups.flatMap(g =>
    g.categories.filter(c => c.kind === activeTab || (!c.kind && activeTab === 'expense'))
  );

  const targetGroupId = filteredGroups[0]?.id || categoryGroups[0]?.id || 'grp-essentials';
  const [selectedGroupId, setSelectedGroupId] = useState<string>(targetGroupId);

  useEffect(() => {
    if (targetGroupId) {
      setSelectedGroupId(targetGroupId);
    }
  }, [targetGroupId]);

  useEffect(() => {
    if (initialCreating) {
      setIsAddingCategory(true);
      setEditingCategoryId(null);
    }
  }, [initialCreating]);

  useEffect(() => {
    setActiveTab(initialKind);
  }, [initialKind]);

  // Accordion state for viewing/managing subcategories
  const [expandedCatId, setExpandedCatId] = useState<string | null>(null);

  // Subcategory creation/editing state
  const [addingSubcatForCatId, setAddingSubcatForCatId] = useState<string | null>(null);
  const [newSubcatName, setNewSubcatName] = useState('');
  const [subcatNameError, setSubcatNameError] = useState<string | null>(null);
  const [editingSubcat, setEditingSubcat] = useState<{
    catId: string;
    subId: string;
    name: string;
  } | null>(null);

  // In-app deletion confirm states
  const [catToDelete, setCatToDelete] = useState<CategoryItem | null>(null);
  const [subcatToDelete, setSubcatToDelete] = useState<{
    catId: string;
    catName: string;
    subId: string;
    subName: string;
  } | null>(null);
  const [justMovedCatId, setJustMovedCatId] = useState<string | null>(null);

  const handleStartAddCategory = () => {
    setCategoryName('');
    setCategoryNameError(null);
    setSelectedIcon(activeTab === 'income' ? 'Landmark' : 'Tag');
    setSelectedColor(activeTab === 'income' ? '#10b981' : '#059669');
    setSelectedGroupId(targetGroupId);
    setEditingCategoryId(null);
    setIsAddingCategory(true);
  };

  const handleStartEditCategory = (cat: CategoryItem) => {
    setCategoryName(cat.name);
    setCategoryNameError(null);
    setSelectedIcon(cat.icon || 'Tag');
    setSelectedColor(cat.color || (cat.kind === 'income' ? '#10b981' : '#059669'));
    const parentGrp = categoryGroups.find(g => g.categories.some(c => c.id === cat.id));
    setSelectedGroupId(parentGrp?.id || targetGroupId);
    setEditingCategoryId(cat.id);
    setIsAddingCategory(true);
  };

  const handleMoveCategory = (groupId: string, catId: string, direction: 'up' | 'down') => {
    const targetGroup = categoryGroups.find(g => g.id === groupId);
    if (!targetGroup) return;
    const cats = [...targetGroup.categories];
    const idx = cats.findIndex(c => c.id === catId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= cats.length) return;

    const [moved] = cats.splice(idx, 1);
    cats.splice(targetIdx, 0, moved);
    setJustMovedCatId(catId);
    setTimeout(() => {
      setJustMovedCatId(prev => (prev === catId ? null : prev));
    }, 480);
    reorderCategories(groupId, cats.map(c => c.id));
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryName.trim()) {
      setCategoryNameError(t.validation.categoryNameRequired);
      return;
    }

    setCategoryNameError(null);
    const chosenGroupId = selectedGroupId || targetGroupId;

    if (editingCategoryId) {
      updateCategoryItem(editingCategoryId, {
        name: categoryName.trim().slice(0, 100),
        icon: selectedIcon,
        color: selectedColor,
        groupId: chosenGroupId,
      });
    } else {
      addCategoryItem(chosenGroupId, {
        name: categoryName.trim().slice(0, 100),
        icon: selectedIcon,
        color: selectedColor,
        kind: activeTab,
        subcategories: [],
      });
    }

    setIsAddingCategory(false);
    setEditingCategoryId(null);
    setCategoryName('');
  };

  const handleAddSubcategory = (catId: string) => {
    if (!newSubcatName.trim()) {
      setSubcatNameError(t.validation.subcategoryNameRequired);
      return;
    }
    setSubcatNameError(null);
    addSubcategory(catId, newSubcatName.trim().slice(0, 100));
    setNewSubcatName('');
    setAddingSubcatForCatId(null);
  };

  const handleSaveEditSubcategory = () => {
    if (!editingSubcat) return;
    if (!editingSubcat.name.trim()) {
      setSubcatNameError(t.validation.subcategoryNameRequired);
      return;
    }
    setSubcatNameError(null);
    updateSubcategory(editingSubcat.catId, editingSubcat.subId, editingSubcat.name.trim().slice(0, 100));
    setEditingSubcat(null);
  };

  const toggleExpandCategory = (catId: string) => {
    setExpandedCatId(prev => (prev === catId ? null : catId));
    setAddingSubcatForCatId(null);
    setSubcatNameError(null);
    setEditingSubcat(null);
  };

  const content = (
    <>
      {/* Optional Header when not embedded */}
      {!isEmbedded && (
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center">
              <FolderTree className="w-4 h-4" />
            </div>
              <div>
                <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                  {isIt ? 'Gestione Categorie' : 'Category Manager'}
                </h3>
                <p className="text-zinc-500 dark:text-zinc-400 text-[11px]">
                  {isIt
                    ? 'Organizza categorie principali e sottocategorie per la registrazione rapida'
                    : 'Organize main categories & sub-categories for quick logging'}
                </p>
              </div>
            </div>
            {onClose && (
              <button
                onClick={onClose}
                className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                aria-label={t.common.close}
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        )}

        {/* Tab switch between Expense and Income */}
        <div className="flex items-center p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-2xl my-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('expense');
              setIsAddingCategory(false);
              setExpandedCatId(null);
            }}
            className={`relative z-10 flex-1 py-1.5 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
              activeTab === 'expense'
                ? 'text-zinc-950 dark:text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            {activeTab === 'expense' && (
              <motion.div
                layoutId="category-manager-kind-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                className="absolute inset-0 rounded-xl bg-white dark:bg-zinc-700 -z-10 shadow-xs"
              />
            )}
            {isIt ? `Uscite (${allCategoriesOfKind.length})` : `Expenses (${allCategoriesOfKind.length})`}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('income');
              setIsAddingCategory(false);
              setExpandedCatId(null);
            }}
            className={`relative z-10 flex-1 py-1.5 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
              activeTab === 'income'
                ? 'text-zinc-950 dark:text-white'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            {activeTab === 'income' && (
              <motion.div
                layoutId="category-manager-kind-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                className="absolute inset-0 rounded-xl bg-white dark:bg-zinc-700 -z-10 shadow-xs"
              />
            )}
            {isIt ? 'Entrate' : 'Income'}
          </button>
        </div>

        {/* Scrollable list & forms container */}
        <div className="overflow-y-auto flex-1 pr-1 space-y-3">
          {/* Main Category Add/Edit Form */}
          {isAddingCategory ? (
            <form
              onSubmit={handleSaveCategory}
              noValidate
              className="p-4 bg-zinc-50 dark:bg-zinc-800/70 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs">
                  {editingCategoryId
                    ? (isIt ? 'Modifica Categoria' : 'Edit Main Category')
                    : (isIt
                      ? `Nuova Categoria ${activeTab === 'expense' ? 'Uscite' : 'Entrate'}`
                      : `New ${activeTab === 'expense' ? 'Expense' : 'Income'} Main Category`)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingCategory(false);
                    setCategoryNameError(null);
                  }}
                  className="text-xs text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  {t.common.cancel}
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                  {isIt ? 'Nome Categoria' : 'Category Name'}
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={categoryName}
                  onChange={e => {
                    setCategoryName(e.target.value);
                    if (categoryNameError) setCategoryNameError(null);
                  }}
                  placeholder={isIt ? 'es. Spesa, Tecnologia, Casa' : 'e.g. Groceries, Tech, Housing'}
                  className={`w-full px-3 py-2 bg-white dark:bg-zinc-900 border rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none ${
                    categoryNameError
                      ? 'border-rose-500 focus:border-rose-500'
                      : 'border-zinc-200 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-400'
                  }`}
                  autoFocus
                />
                {categoryNameError && (
                  <p role="alert" className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{categoryNameError}</span>
                  </p>
                )}
              </div>

              {/* Group / Allocation Bucket Picker */}
              <div>
                <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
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
                <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                  {isIt ? 'Scegli Icona' : 'Choose Icon'}
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl">
                  {AVAILABLE_ICONS.map(iconName => {
                    const IconComp = getIcon(iconName);
                    const isSel = selectedIcon === iconName;
                    return (
                      <button
                        key={iconName}
                        type="button"
                        onClick={() => setSelectedIcon(iconName)}
                        className={`p-1.5 rounded-lg transition-all ${
                          isSel
                            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 scale-105 shadow-2xs'
                            : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                        title={iconName}
                      >
                        <IconComp className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color Picker */}
              <div>
                <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                  {isIt ? 'Colore' : 'Color Accent'}
                </label>
                <div className="flex flex-wrap gap-2 p-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl">
                  {AVAILABLE_COLORS.map(color => {
                    const isSel = selectedColor === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setSelectedColor(color)}
                        className={`w-6 h-6 rounded-full transition-transform flex items-center justify-center ${
                          isSel ? 'ring-2 ring-offset-2 ring-zinc-950 dark:ring-white scale-110' : ''
                        }`}
                        style={{ backgroundColor: color }}
                      >
                        {isSel && <Check className="w-3 h-3 text-white drop-shadow-sm" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                {editingCategoryId && !['cat-sort-later', 'cat-balance-adjustment', 'cat-repayment-extras', 'cat-unrecovered-debt'].includes(editingCategoryId) && (
                  <button
                    type="button"
                    onClick={() => {
                      const cat = allCategoriesOfKind.find(c => c.id === editingCategoryId);
                      if (cat) setCatToDelete(cat);
                    }}
                    className="mr-auto px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.common.delete}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsAddingCategory(false)}
                  className="px-3 py-1.5 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 rounded-xl shadow-xs hover:bg-zinc-800 dark:hover:bg-zinc-200"
                >
                  {editingCategoryId
                    ? (isIt ? 'Aggiorna Categoria' : 'Update Category')
                    : (isIt ? 'Crea Categoria' : 'Create Category')}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex justify-between items-center mb-1">
              <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                {activeTab === 'expense'
                  ? (isIt ? 'Categorie Uscite' : 'Main Expense Categories')
                  : (isIt ? 'Categorie Entrate' : 'Main Income Categories')}
              </span>
              <button
                type="button"
                onClick={handleStartAddCategory}
                className="px-2.5 py-1 text-xs font-semibold text-white dark:text-zinc-950 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 rounded-xl shadow-xs transition-colors flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isIt ? 'Aggiungi Categoria' : 'Add Category'}</span>
              </button>
            </div>
          )}

          {/* Categories List with Subcategories Accordion */}
          <LayoutGroup id="category-customizer-list">
            <div className="space-y-2 p-1 -m-1">
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 pb-1">
                {isIt ? (
                  <>
                    Usa le frecce <span className="font-semibold text-zinc-700 dark:text-zinc-300">Su</span> e <span className="font-semibold text-zinc-700 dark:text-zinc-300">Giù</span> per ordinare le categorie in Registrazione Rapida e Movimenti.
                  </>
                ) : (
                  <>
                    Use the <span className="font-semibold text-zinc-700 dark:text-zinc-300">Up</span> and <span className="font-semibold text-zinc-700 dark:text-zinc-300">Down</span> arrows to arrange category sequence for Quick Log and Movements.
                  </>
                )}
              </p>
              {allCategoriesOfKind.map(cat => {
                const Icon = getIcon(cat.icon);
                const isSortLater = cat.isDefaultSortLater || cat.id === 'cat-sort-later';
                const isProtectedCategory =
                  isSortLater ||
                  ['cat-balance-adjustment', 'cat-repayment-extras', 'cat-unrecovered-debt'].includes(cat.id);
                const isExpanded = expandedCatId === cat.id;
                const subcats = cat.subcategories || [];

                const owningGroup = categoryGroups.find(g => g.categories.some(c => c.id === cat.id));
                const groupCats = owningGroup
                  ? owningGroup.categories.filter(c => c.kind === activeTab || (!c.kind && activeTab === 'expense'))
                  : [];
                const catIdxInGroup = groupCats.findIndex(c => c.id === cat.id);
                const isFirstInGroup = catIdxInGroup <= 0;
                const isLastInGroup = catIdxInGroup === -1 || catIdxInGroup >= groupCats.length - 1;
                const isJustMoved = justMovedCatId === cat.id;

                return (
                  <motion.div
                    key={cat.id}
                    layout="position"
                    transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.85 }}
                    className={`rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/50 overflow-hidden transition-colors shadow-2xs ${
                      isJustMoved ? 'ring-2 ring-zinc-400/70 dark:ring-zinc-500/70' : ''
                    }`}
                  >
                    {/* Category Row */}
                    <div className="p-3 flex items-center justify-between gap-3 group">
                    <div
                      onClick={() => toggleExpandCategory(cat.id)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer select-none"
                    >
                      <div
                        className="cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                        title={isIt ? 'Trascina per riordinare' : 'Drag to reorder'}
                      >
                        <GripVertical className="w-4 h-4" />
                      </div>

                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-2xs"
                        style={{
                          backgroundColor: `${resolveCategoryColor(cat)}20`,
                          color: resolveCategoryColor(cat),
                        }}
                      >
                        <Icon className="w-4 h-4" />
                      </div>

                      <div className="truncate">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-zinc-900 dark:text-white truncate">
                            {getLocalizedCategoryName(cat.id, cat.name, language)}
                          </span>
                          {(sharedCategoryMembers[cat.id]?.length || 0) > 0 && (
                            <SharedAvatarStack members={sharedCategoryMembers[cat.id]} size="xs" max={2} />
                          )}
                          {isSortLater && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                              {isIt ? 'Predefinita' : 'Quick Log Default'}
                            </span>
                          )}
                          {owningGroup && (
                            <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium bg-zinc-200/60 dark:bg-zinc-700/60 px-1.5 py-0.5 rounded-md">
                              {getLocalizedCategoryGroupName(owningGroup.id, owningGroup.name, language)}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                          {subcats.length} {isIt ? (subcats.length === 1 ? 'sottocategoria' : 'sottocategorie') : (subcats.length === 1 ? 'sub-category' : 'sub-categories')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Category Reorder Buttons */}
                      {owningGroup && (
                        <div className="flex items-center bg-white dark:bg-zinc-900 rounded-xl p-0.5 border border-zinc-200 dark:border-zinc-700 shadow-2xs">
                          <motion.button
                            type="button"
                            whileTap={isFirstInGroup ? undefined : { scale: 0.78, y: -2 }}
                            transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                            disabled={isFirstInGroup}
                            onClick={e => {
                              e.stopPropagation();
                              handleMoveCategory(owningGroup.id, cat.id, 'up');
                            }}
                            className="p-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white disabled:opacity-20 disabled:cursor-not-allowed hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                            title={isIt ? 'Sposta su' : 'Move category up'}
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={isLastInGroup ? undefined : { scale: 0.78, y: 2 }}
                            transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                            disabled={isLastInGroup}
                            onClick={e => {
                              e.stopPropagation();
                              handleMoveCategory(owningGroup.id, cat.id, 'down');
                            }}
                            className="p-1 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white disabled:opacity-20 disabled:cursor-not-allowed hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                            title={isIt ? 'Sposta giù' : 'Move category down'}
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleExpandCategory(cat.id)}
                        className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-zinc-700 transition-colors"
                        title={isExpanded ? (isIt ? 'Comprimi' : 'Collapse') : (isIt ? 'Gestisci Sottocategorie' : 'Manage Sub-categories')}
                      >
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleStartEditCategory(cat)}
                        className="px-2 py-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/80 dark:hover:bg-zinc-700 rounded-lg transition-colors cursor-pointer"
                        title={isIt ? 'Modifica categoria' : 'Edit category'}
                      >
                        {isIt ? 'Modifica →' : 'Edit →'}
                      </button>

                      {!isProtectedCategory && (
                        <button
                          type="button"
                          onClick={() => setCatToDelete(cat)}
                          className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                          title={isIt ? 'Elimina categoria' : 'Delete category'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Subcategories Accordion Content */}
                  {isExpanded && (
                    <div className="p-3 bg-white dark:bg-zinc-900 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                          {isIt ? 'Sottocategorie per' : 'Sub-categories for'}{' '}
                          {getLocalizedCategoryName(cat.id, cat.name, language)}
                        </span>

                        <button
                          type="button"
                          onClick={() => {
                            setAddingSubcatForCatId(cat.id);
                            setNewSubcatName('');
                          }}
                          className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-100 hover:underline flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{isIt ? 'Aggiungi Sottocategoria' : 'Add Sub-category'}</span>
                        </button>
                      </div>

                      {/* Inline Add Subcategory input */}
                      {addingSubcatForCatId === cat.id && (
                        <div className="space-y-1">
                          <div
                            className="flex items-center gap-1.5 p-1.5 bg-zinc-50 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700"
                            onClick={e => e.stopPropagation()}
                            onKeyDown={e => e.stopPropagation()}
                            onKeyUp={e => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              maxLength={100}
                              value={newSubcatName}
                              onChange={e => {
                                setNewSubcatName(e.target.value);
                                if (subcatNameError) setSubcatNameError(null);
                              }}
                              placeholder={isIt ? 'es. Supermercato, Caffè, Asporto...' : 'e.g. Groceries, Coffee, Takeaway...'}
                              className="flex-1 px-2.5 py-1 bg-transparent text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none min-w-0"
                              autoFocus
                              onKeyDown={e => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddSubcategory(cat.id);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  e.nativeEvent.stopImmediatePropagation();
                                  setAddingSubcatForCatId(null);
                                  setSubcatNameError(null);
                                }
                              }}
                            />
                            <button
                              type="button"
                              onMouseDown={e => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onClick={() => handleAddSubcategory(cat.id)}
                              className="w-7 h-7 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors shadow-2xs cursor-pointer"
                              title={t.common.save}
                              aria-label={t.common.save}
                            >
                              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                            <button
                              type="button"
                              onMouseDown={e => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onClick={() => {
                                setAddingSubcatForCatId(null);
                                setSubcatNameError(null);
                              }}
                              className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 rounded-lg cursor-pointer"
                              title={t.common.cancel}
                              aria-label={t.common.cancel}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {subcatNameError && (
                            <p role="alert" className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1 px-1">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>{subcatNameError}</span>
                            </p>
                          )}
                        </div>
                      )}

                      {/* Subcategories badges/list */}
                      {subcats.length === 0 ? (
                        <div className="text-center py-3 text-zinc-400 dark:text-zinc-500 text-xs italic">
                          {isIt
                            ? 'Nessuna sottocategoria. Tocca + Aggiungi Sottocategoria per crearne una.'
                            : 'No sub-categories yet. Tap + Add Sub-category to create one.'}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {subcats.map(sub => {
                            const isEditingThis =
                              editingSubcat?.catId === cat.id && editingSubcat?.subId === sub.id;

                            if (isEditingThis) {
                              return (
                                <div
                                  key={sub.id}
                                  className="p-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl border border-zinc-300 dark:border-zinc-700 flex items-center gap-1.5"
                                  onClick={e => e.stopPropagation()}
                                  onKeyDown={e => e.stopPropagation()}
                                  onKeyUp={e => e.stopPropagation()}
                                >
                                  <input
                                    type="text"
                                    value={editingSubcat.name}
                                    onChange={e =>
                                      setEditingSubcat({ ...editingSubcat, name: e.target.value })
                                    }
                                    onBlur={() => {
                                      if (editingSubcat.name.trim()) {
                                        handleSaveEditSubcategory();
                                      } else {
                                        setEditingSubcat(null);
                                      }
                                    }}
                                    className="flex-1 px-2.5 py-1 bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-300 rounded-lg text-xs font-semibold text-zinc-950 dark:text-white focus:outline-none min-w-0 transition-colors"
                                    autoFocus
                                    onKeyDown={e => {
                                      e.stopPropagation();
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSaveEditSubcategory();
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        e.nativeEvent.stopImmediatePropagation();
                                        setEditingSubcat(null);
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onMouseDown={e => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                    }}
                                    onClick={handleSaveEditSubcategory}
                                    className="w-7 h-7 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors shadow-2xs cursor-pointer"
                                    title={t.common.save}
                                    aria-label={isIt ? 'Salva sottocategoria' : 'Save sub-category'}
                                  >
                                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                  </button>
                                  <button
                                    type="button"
                                    onMouseDown={e => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                    }}
                                    onClick={() => setEditingSubcat(null)}
                                    className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded cursor-pointer"
                                    title={t.common.cancel}
                                    aria-label={t.common.cancel}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              );
                            }

                            const localizedCatName = getLocalizedCategoryName(cat.id, cat.name, language);
                            const localizedSubName = getLocalizedSubcategoryName(sub.id, sub.name, language);

                            return (
                              <div
                                key={sub.id}
                                className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/80 flex items-center justify-between gap-2 group transition-colors"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                                    {localizedSubName}
                                  </span>
                                  {(sharedSubcategoryMembers[sub.id]?.length || 0) > 0 && (
                                    <SharedAvatarStack members={sharedSubcategoryMembers[sub.id]} size="xs" max={2} />
                                  )}
                                </div>

                                <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingSubcat({
                                        catId: cat.id,
                                        subId: sub.id,
                                        name: sub.name,
                                      })
                                    }
                                    className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 rounded"
                                    title={isIt ? 'Modifica sottocategoria' : 'Edit sub-category'}
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSubcatToDelete({
                                        catId: cat.id,
                                        catName: localizedCatName,
                                        subId: sub.id,
                                        subName: localizedSubName,
                                      })
                                    }
                                    className="p-1 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 rounded"
                                    title={isIt ? 'Elimina sottocategoria' : 'Delete sub-category'}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              );
            })}
            </div>
          </LayoutGroup>
        </div>

        {/* Category Deletion Confirmation Modal */}
        {typeof document !== 'undefined' && createPortal(
          <AnimatePresence>
            {catToDelete && (
              <motion.div
                key="cat-delete-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={BACKDROP_TRANSITION}
                onClick={() => setCatToDelete(null)}
                className="fixed inset-0 z-[130] bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
              >
                <motion.div
                  key="cat-delete-dialog"
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                  transition={SPRING_MODAL}
                  onClick={e => e.stopPropagation()}
                  className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 space-y-4 cursor-default"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <Trash2 className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-zinc-950 dark:text-white">
                        {isIt ? 'Elimina Categoria' : 'Delete Category'}
                      </h4>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {isIt ? 'Conferma eliminazione definitiva' : 'Confirm permanent deletion'}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/60 space-y-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-5 h-5 rounded-lg flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: resolveCategoryColor(catToDelete) }}
                      >
                        {React.createElement(getIcon(catToDelete.icon || 'Tag'), { className: 'w-3 h-3' })}
                      </span>
                      <span className="font-bold text-xs text-zinc-900 dark:text-zinc-100">
                        {getLocalizedCategoryName(catToDelete.id, catToDelete.name, language)}
                      </span>
                      <span className="text-[10px] uppercase font-semibold text-zinc-400 ml-auto">
                        {catToDelete.kind === 'income' ? t.quickLog.income : t.quickLog.expense}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400 space-y-1 pt-1.5 border-t border-zinc-200/60 dark:border-zinc-700/60">
                      <div className="flex justify-between">
                        <span>{isIt ? 'Sottocategorie:' : 'Sub-categories:'}</span>
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                          {catToDelete.subcategories?.length || 0}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>{isIt ? 'Movimenti registrati:' : 'Recorded movements:'}</span>
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                          {transactions.filter(t => t.categoryId === catToDelete.id).length}
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {(() => {
                      const txCount = transactions.filter(t => t.categoryId === catToDelete.id).length;
                      const localizedCatName = getLocalizedCategoryName(catToDelete.id, catToDelete.name, language);
                      if (txCount > 0) {
                        return isIt ? (
                          <>
                            <strong>{formatMovementCount(txCount, language)}</strong> sono assegnati a &ldquo;{localizedCatName}&rdquo;. Resteranno nello storico, ma senza categoria.
                          </>
                        ) : (
                          <>
                            <strong>{formatMovementCount(txCount, language)}</strong> are filed under &quot;{localizedCatName}&quot;. They will remain in your history, but their category will be unassigned.
                          </>
                        );
                      }
                      return isIt
                        ? `Vuoi eliminare "${localizedCatName}" e le eventuali sottocategorie associate?`
                        : `Are you sure you want to delete "${localizedCatName}" and any associated sub-categories?`;
                    })()}
                  </p>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setCatToDelete(null)}
                      className="flex-1 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                    >
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteCategoryItem(catToDelete.id);
                        if (editingCategoryId === catToDelete.id) {
                          setIsAddingCategory(false);
                          setEditingCategoryId(null);
                        }
                        setCatToDelete(null);
                      }}
                      className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors shadow-xs"
                    >
                      {isIt ? 'Conferma Eliminazione' : 'Confirm Delete'}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

        {/* Sub-category Deletion Confirmation Modal */}
        {typeof document !== 'undefined' && createPortal(
          <AnimatePresence>
            {subcatToDelete && (
              <motion.div
                key="subcat-delete-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={BACKDROP_TRANSITION}
                onClick={() => setSubcatToDelete(null)}
                className="fixed inset-0 z-[130] bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
              >
                <motion.div
                  key="subcat-delete-dialog"
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                  transition={SPRING_MODAL}
                  onClick={e => e.stopPropagation()}
                  className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 space-y-4 cursor-default"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <Trash2 className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-zinc-950 dark:text-white">
                        {isIt ? 'Elimina Sottocategoria' : 'Delete Sub-category'}
                      </h4>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {isIt ? 'Rimuovi sottocategoria dalla categoria' : 'Remove sub-tag from category'}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/60 space-y-1.5">
                    <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center justify-between">
                      <span>{subcatToDelete.subName}</span>
                      <span className="text-[10px] text-zinc-400 font-normal">
                        {isIt ? 'in' : 'in'} {subcatToDelete.catName}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-600 dark:text-zinc-400 flex justify-between pt-1 border-t border-zinc-200/60 dark:border-zinc-700/60">
                      <span>{isIt ? 'Movimenti con questa sottocategoria:' : 'Movements with this sub-tag:'}</span>
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        {
                          transactions.filter(
                            t =>
                              t.categoryId === subcatToDelete.catId &&
                              t.subcategoryId === subcatToDelete.subId
                          ).length
                        }
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {isIt ? (
                      <>
                        I movimenti esistenti manterranno la categoria principale <strong>{subcatToDelete.catName}</strong>, ma perderanno questa sottocategoria.
                      </>
                    ) : (
                      <>
                        Existing transactions will retain their main category <strong>{subcatToDelete.catName}</strong>, but will lose this sub-category tag.
                      </>
                    )}
                  </p>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setSubcatToDelete(null)}
                      className="flex-1 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                    >
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteSubcategory(subcatToDelete.catId, subcatToDelete.subId);
                        setSubcatToDelete(null);
                      }}
                      className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors shadow-xs"
                    >
                      {isIt ? 'Conferma Eliminazione' : 'Confirm Delete'}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

        {/* Footer when not embedded */}
        {!isEmbedded && onClose && (
          <div className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex justify-end shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 rounded-xl transition-colors text-center shadow-xs"
            >
              {t.common.done}
            </button>
          </div>
        )}
    </>
  );

  if (isEmbedded) {
    return <div className="space-y-3 flex flex-col">{content}</div>;
  }

  return content;
};

export const CategoryCustomizerModal: React.FC<CategoryCustomizerModalProps> = ({
  isOpen,
  onClose,
  initialKind = 'expense',
  initialCreating = false,
  zIndexClass = 'z-[90]',
}) => {
  useScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="category-customizer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          onClick={e => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={`fixed inset-0 ${zIndexClass} overflow-y-auto bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 cursor-pointer`}
        >
          <motion.div
            key="category-customizer-dialog"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={SPRING_MODAL}
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-xl w-full p-4 sm:p-6 relative text-xs text-zinc-900 dark:text-zinc-100 transition-colors max-h-[90vh] flex flex-col cursor-default"
          >
            <CategoryManagerContent
              initialKind={initialKind}
              initialCreating={initialCreating}
              onClose={onClose}
              isEmbedded={false}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
