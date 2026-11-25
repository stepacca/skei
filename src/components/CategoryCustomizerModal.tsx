import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, LayoutGroup } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { CategoryItem, CategoryKind, Subcategory } from '../types';
import { getIcon } from '../utils/icons';
import { CustomSelect } from './CustomSelect';
import {
  X,
  Plus,
  Trash2,
  Edit2,
  Check,
  ChevronDown,
  ChevronUp,
  Tag,
  Sliders,
  FolderTree,
  GripVertical,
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
  } = useLedger();

  const [activeTab, setActiveTab] = useState<CategoryKind>(initialKind);

  // Main Category creation/editing state
  const [isAddingCategory, setIsAddingCategory] = useState(Boolean(initialCreating));
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [categoryName, setCategoryName] = useState('');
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
    setSelectedIcon(activeTab === 'income' ? 'Landmark' : 'Tag');
    setSelectedColor(activeTab === 'income' ? '#10b981' : '#059669');
    setSelectedGroupId(targetGroupId);
    setEditingCategoryId(null);
    setIsAddingCategory(true);
  };

  const handleStartEditCategory = (cat: CategoryItem) => {
    setCategoryName(cat.name);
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
    if (!categoryName.trim()) return;

    const chosenGroupId = selectedGroupId || targetGroupId;

    if (editingCategoryId) {
      updateCategoryItem(editingCategoryId, {
        name: categoryName.trim(),
        icon: selectedIcon,
        color: selectedColor,
        groupId: chosenGroupId,
      });
    } else {
      addCategoryItem(chosenGroupId, {
        name: categoryName.trim(),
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
    if (!newSubcatName.trim()) return;
    addSubcategory(catId, newSubcatName.trim());
    setNewSubcatName('');
    setAddingSubcatForCatId(null);
  };

  const handleSaveEditSubcategory = () => {
    if (!editingSubcat || !editingSubcat.name.trim()) return;
    updateSubcategory(editingSubcat.catId, editingSubcat.subId, editingSubcat.name.trim());
    setEditingSubcat(null);
  };

  const toggleExpandCategory = (catId: string) => {
    setExpandedCatId(prev => (prev === catId ? null : catId));
    setAddingSubcatForCatId(null);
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
                Category Manager
              </h3>
              <p className="text-zinc-500 dark:text-zinc-400 text-[11px]">
                Organize main categories & sub-categories for quick logging
              </p>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              aria-label="Close"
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
            Expenses ({allCategoriesOfKind.length})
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
            Income
          </button>
        </div>

        {/* Scrollable list & forms container */}
        <div className="overflow-y-auto flex-1 pr-1 space-y-3">
          {/* Main Category Add/Edit Form */}
          {isAddingCategory ? (
            <form
              onSubmit={handleSaveCategory}
              className="p-4 bg-zinc-50 dark:bg-zinc-800/70 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-3 animate-in fade-in"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs">
                  {editingCategoryId
                    ? 'Edit Main Category'
                    : `New ${activeTab === 'expense' ? 'Expense' : 'Income'} Main Category`}
                </span>
                <button
                  type="button"
                  onClick={() => setIsAddingCategory(false)}
                  className="text-xs text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  Cancel
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                  Category Name
                </label>
                <input
                  type="text"
                  required
                  value={categoryName}
                  onChange={e => setCategoryName(e.target.value)}
                  placeholder="e.g. Groceries, Tech, Housing"
                  className="w-full px-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                  autoFocus
                />
              </div>

              {/* Group / Allocation Bucket Picker */}
              <div>
                <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                  Allocation Group
                </label>
                <CustomSelect
                  value={selectedGroupId}
                  onChange={setSelectedGroupId}
                  ariaLabel="Allocation Group"
                  options={filteredGroups.map(g => ({
                    value: g.id,
                    label: g.name,
                    subtitle: g.targetAllocationPercent ? `${g.targetAllocationPercent}%` : undefined,
                  }))}
                />
              </div>

              {/* Icon Picker */}
              <div>
                <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                  Choose Icon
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
                  Color Accent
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
                {editingCategoryId && (
                  <button
                    type="button"
                    onClick={() => {
                      const cat = allCategoriesOfKind.find(c => c.id === editingCategoryId);
                      if (cat) setCatToDelete(cat);
                    }}
                    className="mr-auto px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsAddingCategory(false)}
                  className="px-3 py-1.5 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 rounded-xl shadow-xs hover:bg-zinc-800 dark:hover:bg-zinc-200"
                >
                  {editingCategoryId ? 'Update Category' : 'Create Category'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex justify-between items-center mb-1">
              <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                {activeTab === 'expense' ? 'Main Expense Categories' : 'Main Income Categories'}
              </span>
              <button
                type="button"
                onClick={handleStartAddCategory}
                className="px-2.5 py-1 text-xs font-semibold text-white dark:text-zinc-950 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 rounded-xl shadow-xs transition-colors flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Category</span>
              </button>
            </div>
          )}

          {/* Categories List with Subcategories Accordion */}
          <LayoutGroup id="category-customizer-list">
            <div className="space-y-2 p-1 -m-1">
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 pb-1">
                Use the <span className="font-semibold text-zinc-700 dark:text-zinc-300">Up</span> and <span className="font-semibold text-zinc-700 dark:text-zinc-300">Down</span> arrows to arrange category sequence for Quick Log and Movements.
              </p>
              {allCategoriesOfKind.map(cat => {
                const Icon = getIcon(cat.icon);
                const isSortLater = cat.isDefaultSortLater || cat.id === 'cat-sort-later';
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
                        title="Drag to reorder"
                      >
                        <GripVertical className="w-4 h-4" />
                      </div>

                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-2xs"
                        style={{
                          backgroundColor: `${cat.color || '#09090b'}20`,
                          color: cat.color || '#09090b',
                        }}
                      >
                        <Icon className="w-4 h-4" />
                      </div>

                      <div className="truncate">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-zinc-900 dark:text-white truncate">
                            {cat.name}
                          </span>
                          {isSortLater && (
                            <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                              Quick Log Default
                            </span>
                          )}
                          {owningGroup && (
                            <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium bg-zinc-200/60 dark:bg-zinc-700/60 px-1.5 py-0.5 rounded-md">
                              {owningGroup.name}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                          {subcats.length} {subcats.length === 1 ? 'sub-category' : 'sub-categories'} · Tap to {isExpanded ? 'collapse' : 'view'}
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
                            title="Move category up"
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
                            title="Move category down"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleExpandCategory(cat.id)}
                        className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-zinc-700 transition-colors"
                        title={isExpanded ? 'Collapse' : 'Manage Sub-categories'}
                      >
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleStartEditCategory(cat)}
                        className="px-2 py-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/80 dark:hover:bg-zinc-700 rounded-lg transition-colors cursor-pointer"
                        title="Edit category"
                      >
                        Edit →
                      </button>

                      {!isSortLater && (
                        <button
                          type="button"
                          onClick={() => setCatToDelete(cat)}
                          className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                          title="Delete category"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Subcategories Accordion Content */}
                  {isExpanded && (
                    <div className="p-3 bg-white dark:bg-zinc-900 border-t border-zinc-200/80 dark:border-zinc-800 space-y-2.5 animate-in fade-in">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                          Sub-categories for {cat.name}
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
                          <span>Add Sub-category</span>
                        </button>
                      </div>

                      {/* Inline Add Subcategory input */}
                      {addingSubcatForCatId === cat.id && (
                        <div
                          className="flex items-center gap-1.5 p-1.5 bg-zinc-50 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700 animate-in fade-in"
                          onClick={e => e.stopPropagation()}
                          onKeyDown={e => e.stopPropagation()}
                          onKeyUp={e => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            value={newSubcatName}
                            onChange={e => setNewSubcatName(e.target.value)}
                            placeholder="e.g. Groceries, Coffee, Takeaway..."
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
                            title="Add sub-category"
                            aria-label="Add sub-category"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </button>
                          <button
                            type="button"
                            onMouseDown={e => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onClick={() => setAddingSubcatForCatId(null)}
                            className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 rounded-lg cursor-pointer"
                            title="Cancel"
                            aria-label="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      {/* Subcategories badges/list */}
                      {subcats.length === 0 ? (
                        <div className="text-center py-3 text-zinc-400 dark:text-zinc-500 text-xs italic">
                          No sub-categories yet. Tap + Add Sub-category to create one.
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
                                    title="Save"
                                    aria-label="Save sub-category"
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
                                    title="Cancel"
                                    aria-label="Cancel edit"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              );
                            }

                            return (
                              <div
                                key={sub.id}
                                className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/80 flex items-center justify-between gap-2 group transition-colors"
                              >
                                <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                                  {sub.name}
                                </span>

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
                                    title="Edit sub-category"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSubcatToDelete({
                                        catId: cat.id,
                                        catName: cat.name,
                                        subId: sub.id,
                                        subName: sub.name,
                                      })
                                    }
                                    className="p-1 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 rounded"
                                    title="Delete sub-category"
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
        {catToDelete && typeof document !== 'undefined' && createPortal(
          <div className="fixed inset-0 z-[130] bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-zinc-950 dark:text-white">Delete Category</h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Confirm permanent deletion</p>
                </div>
              </div>

              <div className="p-3.5 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/60 space-y-2">
                <div className="flex items-center gap-2">
                  <span
                    className="w-5 h-5 rounded-lg flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: catToDelete.color || '#09090b' }}
                  >
                    {React.createElement(getIcon(catToDelete.icon || 'Tag'), { className: 'w-3 h-3' })}
                  </span>
                  <span className="font-bold text-xs text-zinc-900 dark:text-zinc-100">{catToDelete.name}</span>
                  <span className="text-[10px] uppercase font-semibold text-zinc-400 ml-auto capitalize">
                    {catToDelete.kind || 'expense'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400 space-y-1 pt-1.5 border-t border-zinc-200/60 dark:border-zinc-700/60">
                  <div className="flex justify-between">
                    <span>Sub-categories:</span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {catToDelete.subcategories?.length || 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Recorded movements:</span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {transactions.filter(t => t.categoryId === catToDelete.id).length}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {(() => {
                  const txCount = transactions.filter(t => t.categoryId === catToDelete.id).length;
                  if (txCount > 0) {
                    return (
                      <>
                        <strong>{txCount} transactions</strong> are filed under &quot;{catToDelete.name}&quot;. They will remain in your history, but their category will be unassigned.
                      </>
                    );
                  }
                  return `Are you sure you want to delete "${catToDelete.name}" and any associated sub-categories?`;
                })()}
              </p>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCatToDelete(null)}
                  className="flex-1 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Cancel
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
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Sub-category Deletion Confirmation Modal */}
        {subcatToDelete && typeof document !== 'undefined' && createPortal(
          <div className="fixed inset-0 z-[130] bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-zinc-950 dark:text-white">Delete Sub-category</h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Remove sub-tag from category</p>
                </div>
              </div>

              <div className="p-3.5 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/60 space-y-1.5">
                <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 flex items-center justify-between">
                  <span>{subcatToDelete.subName}</span>
                  <span className="text-[10px] text-zinc-400 font-normal">in {subcatToDelete.catName}</span>
                </div>
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400 flex justify-between pt-1 border-t border-zinc-200/60 dark:border-zinc-700/60">
                  <span>Movements with this sub-tag:</span>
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
                Existing transactions will retain their main category <strong>{subcatToDelete.catName}</strong>, but will lose this sub-category tag.
              </p>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSubcatToDelete(null)}
                  className="flex-1 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteSubcategory(subcatToDelete.catId, subcatToDelete.subId);
                    setSubcatToDelete(null);
                  }}
                  className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors shadow-xs"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>,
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
              Done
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
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 ${zIndexClass} overflow-y-auto bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 cursor-pointer`}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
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
    </motion.div>,
    document.body
  );
};
