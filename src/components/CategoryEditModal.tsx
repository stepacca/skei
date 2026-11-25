import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { CategoryItem, CategoryKind } from '../types';
import { getIcon } from '../utils/icons';
import { CustomSelect } from './CustomSelect';
import { X, Trash2, Check, Tag } from 'lucide-react';

interface CategoryEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  category?: CategoryItem | null;
  initialKind?: CategoryKind;
  initialGroupId?: string;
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

export const CategoryEditModal: React.FC<CategoryEditModalProps> = ({
  isOpen,
  onClose,
  category = null,
  initialKind = 'expense',
  initialGroupId,
}) => {
  const { categoryGroups, addCategoryItem, updateCategoryItem, deleteCategoryItem, transactions } = useLedger();

  const [name, setName] = useState('');
  const [kind, setKind] = useState<CategoryKind>(initialKind);
  const [selectedIcon, setSelectedIcon] = useState('Tag');
  const [selectedColor, setSelectedColor] = useState('#059669');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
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
    setShowDeleteConfirm(false);
  }, [category, initialKind, initialGroupId, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showDeleteConfirm) {
          setShowDeleteConfirm(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showDeleteConfirm, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isEditing = !!category;
  const isSortLater = category?.isDefaultSortLater || category?.id === 'cat-sort-later';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const chosenGrp = selectedGroupId || filteredGroups[0]?.id || categoryGroups[0]?.id;

    if (category) {
      updateCategoryItem(category.id, {
        name: name.trim(),
        icon: selectedIcon,
        color: selectedColor,
        groupId: chosenGrp,
      });
    } else {
      addCategoryItem(chosenGrp, {
        name: name.trim(),
        icon: selectedIcon,
        color: selectedColor,
        kind,
        subcategories: [],
      });
    }

    onClose();
  };

  const handleConfirmDelete = () => {
    if (!category || isSortLater) return;
    deleteCategoryItem(category.id);
    setShowDeleteConfirm(false);
    onClose();
  };

  const IconComp = getIcon(selectedIcon);

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-zinc-950/60 backdrop-blur-xs cursor-pointer"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
        onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-md w-full p-5 sm:p-6 relative text-xs text-zinc-900 dark:text-zinc-100 transition-colors max-h-[92vh] flex flex-col cursor-default"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800 mb-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-xl flex items-center justify-center shadow-xs"
              style={{ backgroundColor: `${selectedColor}25`, color: selectedColor }}
            >
              <IconComp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight">
                {isEditing ? 'Edit Category' : 'Add New Category'}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isEditing ? `Modify category name, icon, and bucket` : 'Create a category for movements'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Delete Confirmation Overlay */}
        {showDeleteConfirm && category ? (() => {
          const txCount = transactions.filter(t => t.categoryId === category.id).length;
          return (
            <div className="space-y-3.5 animate-in fade-in py-1">
              <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
                <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-zinc-950 dark:text-white">Delete "{category.name}"?</h4>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">Permanent deletion</span>
                </div>
              </div>

              <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {txCount > 0 ? (
                  <span className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-xl border border-amber-200/80 dark:border-amber-800/50 block leading-relaxed">
                    Notice: <strong>{txCount} transactions</strong> are categorized under "{category.name}". They will remain in your history, but their category tag will be unassigned.
                  </span>
                ) : (
                  <span>This category has no logged transactions and will be removed.</span>
                )}
              </p>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="flex-1 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
                >
                  Yes, Delete Category
                </button>
              </div>
            </div>
          );
        })() : (
          <form onSubmit={handleSubmit} className="space-y-3.5 overflow-y-auto pr-1">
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
                  Expense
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
                  Income
                </button>
              </div>
            )}

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Category Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Groceries, Restaurants, Rent"
                className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                autoFocus
              />
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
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
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Choose Icon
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
                Color Accent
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

            <div className="pt-2 flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800">
              {isEditing && !isSortLater ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="py-2 px-3 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Delete category"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="py-2 px-3.5 border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="py-2 px-4 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>{isEditing ? 'Save Changes' : 'Create Category'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </motion.div>
    </motion.div>,
    document.body
  );
};
