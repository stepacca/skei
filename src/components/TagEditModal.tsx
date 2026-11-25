import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { TagItem } from '../types';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString } from '../utils/format';
import { X, Trash2, Check, Pin } from 'lucide-react';

interface TagEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  tag?: TagItem | null;
}

const PRESET_EMOJIS = ['🏷️', '✈️', '🎉', '💼', '🏠', '🍕', '🚗', '🎓', '🏖️', '⛷️', '🎸', '🛒'];

export const TagEditModal: React.FC<TagEditModalProps> = ({
  isOpen,
  onClose,
  tag = null,
}) => {
  const { addTag, updateTag, deleteTag, mainCurrency, formatEUR, transactions } = useLedger();

  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🏷️');
  const [description, setDescription] = useState('');
  const [budgetStr, setBudgetStr] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    if (tag) {
      setName(tag.name);
      setEmoji(tag.emoji || '🏷️');
      setDescription(tag.description || '');
      setBudgetStr(tag.budget ? numberToInputString(tag.budget, true) : '');
      setIsPinned(!!tag.isPinnedAlwaysActive);
    } else {
      setName('');
      setEmoji('🏷️');
      setDescription('');
      setBudgetStr('');
      setIsPinned(false);
    }
    setShowDeleteConfirm(false);
  }, [tag, isOpen]);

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

  const isEditing = !!tag;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const budgetVal = budgetStr ? parseItalianNumber(budgetStr) : undefined;
    const cleanBudget = budgetVal && !isNaN(budgetVal) && budgetVal > 0 ? budgetVal : undefined;

    if (tag) {
      updateTag(tag.id, {
        name: name.trim(),
        emoji: emoji || '🏷️',
        description: description.trim() || undefined,
        budget: cleanBudget,
        isPinnedAlwaysActive: isPinned,
      });
    } else {
      addTag({
        name: name.trim(),
        emoji: emoji || '🏷️',
        description: description.trim() || undefined,
        budget: cleanBudget,
        isPinnedAlwaysActive: isPinned,
      });
    }

    onClose();
  };

  const handleConfirmDelete = () => {
    if (!tag) return;
    deleteTag(tag.id);
    setShowDeleteConfirm(false);
    onClose();
  };

  const taggedCount = tag
    ? transactions.filter(
        t => t.tags?.includes(tag.name) || t.tags?.includes(tag.id) || t.occasionGroupId === tag.id
      ).length
    : 0;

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
        className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-md w-full p-5 sm:p-6 relative text-xs text-zinc-900 dark:text-zinc-100 transition-colors cursor-default"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center text-lg shadow-2xs">
              {emoji || '🏷️'}
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight">
                {isEditing ? 'Edit Tag' : 'Add New Tag'}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isEditing ? `Update #${tag.name} details and budget` : 'Organize trips, projects, and custom filters'}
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

        {showDeleteConfirm && tag ? (
          <div className="space-y-3.5 py-1 animate-in fade-in">
            <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-zinc-950 dark:text-white">Delete "#{tag.name}"?</h4>
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">
                  {taggedCount} tagged {taggedCount === 1 ? 'movement' : 'movements'}
                  {tag.budget ? ` · Budget ${formatEUR(tag.budget)}` : ''}
                </span>
              </div>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Existing transactions will stay intact. This tag will simply be removed from their tag list.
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
                Yes, Delete
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Emoji Picker */}
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Icon Emoji
              </label>
              <div className="flex flex-wrap items-center gap-1.5 p-2 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200 dark:border-zinc-700/80">
                {PRESET_EMOJIS.map(em => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setEmoji(em)}
                    className={`w-8 h-8 rounded-xl text-base flex items-center justify-center transition-all cursor-pointer ${
                      emoji === em
                        ? 'bg-indigo-600 text-white ring-2 ring-indigo-300 dark:ring-indigo-700 scale-105 shadow-xs'
                        : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {em}
                  </button>
                ))}
                <input
                  type="text"
                  maxLength={3}
                  value={emoji}
                  onChange={e => setEmoji(e.target.value)}
                  className="w-9 h-8 text-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                  title="Custom Emoji"
                  aria-label="Custom Emoji"
                />
              </div>
            </div>

            {/* Name */}
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Tag Name
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-zinc-400 font-bold text-xs select-none">#</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value.replace(/^#+/, ''))}
                  placeholder="e.g. Vacation, RomeTrip, Taxes"
                  className="w-full pl-6 pr-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                  autoFocus
                />
              </div>
            </div>

            {/* Description & Budget */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="e.g. Summer holiday"
                  className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Budget in {mainCurrency} (Optional)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetStr}
                  onChange={e => setBudgetStr(normalizeDecimalInput(e.target.value))}
                  placeholder="e.g. 1500,00"
                  className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400 tabular-nums"
                />
              </div>
            </div>

            {/* Pin Toggle */}
            <label className="flex items-start gap-2.5 p-3 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/80 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={e => setIsPinned(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded text-indigo-600 accent-indigo-600 cursor-pointer"
              />
              <div>
                <span className="text-xs font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                  <Pin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 rotate-45" />
                  <span>Pin as Always Active</span>
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block mt-0.5">
                  New expenses will automatically include this tag until unpinned.
                </span>
              </div>
            </label>

            {/* Footer Actions */}
            <div className="pt-2 flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800">
              {isEditing ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="py-2 px-3 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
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
                  <span>{isEditing ? 'Save Changes' : 'Create Tag'}</span>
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
