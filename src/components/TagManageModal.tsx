import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { TagItem } from '../types';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString } from '../utils/format';
import { ReorderList } from './ReorderList';
import {
  X,
  Plus,
  Pin,
  Trash2,
  ChevronUp,
  ChevronDown,
  Edit2,
  Check,
  Tag as TagIcon,
  GripVertical,
} from 'lucide-react';

const getTagId = (t: TagItem) => t.id;

interface TagManageModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PRESET_EMOJIS = ['🏷️', '✈️', '🎉', '💼', '🏠', '🍕', '🚗', '🎓', '🏖️', '⛷️', '🎸', '🛒'];

export const TagManageModal: React.FC<TagManageModalProps> = ({ isOpen, onClose }) => {
  const {
    tags,
    addTag,
    updateTag,
    deleteTag,
    reorderTags,
    togglePinTag,
    tagSummaries,
    mainCurrency,
    formatEUR,
    transactions,
  } = useLedger();

  const [isCreating, setIsCreating] = useState(false);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🏷️');
  const [description, setDescription] = useState('');
  const [budgetStr, setBudgetStr] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [tagToDelete, setTagToDelete] = useState<TagItem | null>(null);
  const [justMovedTagId, setJustMovedTagId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (tagToDelete) {
          setTagToDelete(null);
        } else if (isCreating) {
          setIsCreating(false);
          setEditingTagId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, tagToDelete, isCreating, onClose]);

  if (!isOpen) return null;

  const sortedTags = [...tags].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const handleStartCreate = () => {
    setName('');
    setEmoji('🏷️');
    setDescription('');
    setBudgetStr('');
    setIsPinned(false);
    setEditingTagId(null);
    setIsCreating(true);
  };

  const handleStartEdit = (tag: TagItem) => {
    setName(tag.name);
    setEmoji(tag.emoji || '🏷️');
    setDescription(tag.description || '');
    setBudgetStr(tag.budget ? numberToInputString(tag.budget, true) : '');
    setIsPinned(!!tag.isPinnedAlwaysActive);
    setEditingTagId(tag.id);
    setIsCreating(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const budgetVal = budgetStr ? parseItalianNumber(budgetStr) : undefined;

    if (editingTagId) {
      updateTag(editingTagId, {
        name: name.trim(),
        emoji: emoji || '🏷️',
        description: description.trim() || undefined,
        budget: budgetVal && !isNaN(budgetVal) && budgetVal > 0 ? budgetVal : undefined,
        isPinnedAlwaysActive: isPinned,
      });
    } else {
      addTag({
        name: name.trim(),
        emoji: emoji || '🏷️',
        description: description.trim() || undefined,
        budget: budgetVal && !isNaN(budgetVal) && budgetVal > 0 ? budgetVal : undefined,
        isPinnedAlwaysActive: isPinned,
      });
    }

    setIsCreating(false);
    setEditingTagId(null);
  };

  const triggerMovedHighlight = (id: string) => {
    setJustMovedTagId(id);
    setTimeout(() => {
      setJustMovedTagId(prev => (prev === id ? null : prev));
    }, 480);
  };

  const handleMove = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= sortedTags.length) return;

    const movedTag = sortedTags[index];
    const newOrder = [...sortedTags];
    const temp = newOrder[index];
    newOrder[index] = newOrder[targetIndex];
    newOrder[targetIndex] = temp;

    if (movedTag) triggerMovedHighlight(movedTag.id);
    reorderTags(newOrder.map(t => t.id));
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-4 bg-zinc-950/60 backdrop-blur-xs cursor-pointer touch-none overscroll-none"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
        onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden transition-colors cursor-default"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
              <TagIcon className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-950 dark:text-white">Tags</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Organize trips, projects, events, and custom filters
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 text-xs">
          {/* Action Header */}
          {!isCreating && (
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Active Tags ({sortedTags.length})
              </span>
              <button
                type="button"
                onClick={handleStartCreate}
                className="px-3 py-1.5 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 rounded-xl text-xs font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Tag</span>
              </button>
            </div>
          )}

          {/* Create / Edit Form */}
          {isCreating && (
            <form onSubmit={handleSave} className="p-4 bg-zinc-50 dark:bg-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-700 space-y-3.5 animate-in fade-in">
              <div className="flex items-center justify-between border-b border-zinc-200/60 dark:border-zinc-700 pb-2">
                <span className="text-xs font-bold text-zinc-900 dark:text-white">
                  {editingTagId ? 'Edit Tag' : 'Create New Tag'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              {/* Emoji Presets */}
              <div>
                <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider block mb-1.5">
                  Emoji Icon
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {PRESET_EMOJIS.map(e => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => setEmoji(e)}
                      className={`w-8 h-8 rounded-xl text-base flex items-center justify-center transition-all cursor-pointer ${
                        emoji === e
                          ? 'bg-white dark:bg-zinc-700 ring-2 ring-zinc-950 dark:ring-zinc-100 shadow-xs scale-110'
                          : 'bg-white/80 dark:bg-zinc-800 hover:bg-white dark:hover:bg-zinc-700 border border-zinc-200/60 dark:border-zinc-700'
                      }`}
                    >
                      {e}
                    </button>
                  ))}
                  <input
                    type="text"
                    maxLength={3}
                    value={emoji}
                    onChange={e => setEmoji(e.target.value)}
                    className="w-10 h-8 text-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm text-zinc-950 dark:text-white"
                    title="Custom Emoji"
                  />
                </div>
              </div>

              {/* Name */}
              <div>
                <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider block mb-1">
                  Tag Name
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-zinc-400 font-bold text-xs select-none">#</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Vacation, RomeTrip, Taxes, Work"
                    value={name}
                    onChange={e => setName(e.target.value.replace(/^#+/, ''))}
                    className="w-full pl-6 pr-3 py-2 text-xs bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-400 font-medium text-zinc-950 dark:text-zinc-100"
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider block mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. All expenses for summer holiday"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-400 text-zinc-950 dark:text-zinc-100"
                />
              </div>

              {/* Budget */}
              <div>
                <label className="text-[11px] font-bold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider block mb-1">
                  Budget Target in {mainCurrency} (Optional)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 1500,00"
                  value={budgetStr}
                  onChange={e => setBudgetStr(normalizeDecimalInput(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-400 font-mono text-zinc-950 dark:text-zinc-100"
                />
              </div>

              {/* Pin as Always Active */}
              <div className="pt-1">
                <label className="flex items-center gap-2.5 p-2.5 bg-white dark:bg-zinc-800 rounded-xl border border-zinc-200/80 dark:border-zinc-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isPinned}
                    onChange={e => setIsPinned(e.target.checked)}
                    className="w-4 h-4 rounded text-zinc-950 focus:ring-zinc-900 border-zinc-300 dark:border-zinc-600 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                      <Pin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 rotate-45" />
                      <span>Pin as Always Active (Default Tag)</span>
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                      New transactions will automatically include this tag (e.g. during a semester abroad)
                    </span>
                  </div>
                </label>
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2">
                {editingTagId && (
                  <button
                    type="button"
                    onClick={() => {
                      const tag = tags.find(t => t.id === editingTagId);
                      if (tag) setTagToDelete(tag);
                    }}
                    className="mr-auto px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="px-3.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{editingTagId ? 'Save Changes' : 'Create Tag'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Tags List */}
          {sortedTags.length > 0 ? (
            <ReorderList
              items={sortedTags}
              getId={getTagId}
              onReorderIds={reorderTags}
              className="space-y-2 p-1 -m-1"
              renderItem={(tag, index, totalCount, startDrag, isDragging) => {
                const summary = tagSummaries.find(s => s.tag.id === tag.id);
                const spent = summary?.totalSpent || 0;
                const isJustMoved = justMovedTagId === tag.id;

                return (
                  <div
                    className={`p-3 rounded-2xl border transition-colors select-none group ${
                      tag.isPinnedAlwaysActive
                        ? 'border-indigo-300 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/30 ring-1 ring-indigo-200 dark:ring-indigo-800'
                        : 'border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                    } ${isDragging ? 'ring-2 ring-indigo-500/35' : ''} ${
                      isJustMoved ? 'ring-2 ring-indigo-400/70 dark:ring-indigo-500/70' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div
                          onPointerDown={e => {
                            e.preventDefault();
                            startDrag(e);
                          }}
                          className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                          title="Drag to reorder"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>
                        <span className="text-xl shrink-0">{tag.emoji || '🏷️'}</span>
                        <div className="min-w-0 truncate">
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                              #{tag.name}
                            </span>
                            {tag.isPinnedAlwaysActive && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-600 text-white flex items-center gap-0.5 shrink-0">
                                <Pin className="w-2.5 h-2.5 rotate-45" />
                                Pinned
                              </span>
                            )}
                          </div>
                          {tag.description && (
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{tag.description}</p>
                          )}
                        </div>
                      </div>

                      {/* Controls */}
                      <div className="flex items-center gap-1 shrink-0">
                        {/* Reorder Buttons */}
                        <div className="flex flex-col">
                          <motion.button
                            type="button"
                            whileTap={index === 0 ? undefined : { scale: 0.78, y: -2 }}
                            transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                            onClick={() => handleMove(index, 'up')}
                            disabled={index === 0}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title="Move Up"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={index === totalCount - 1 ? undefined : { scale: 0.78, y: 2 }}
                            transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                            onClick={() => handleMove(index, 'down')}
                            disabled={index === totalCount - 1}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title="Move Down"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>

                        {/* Pin Toggle */}
                        <button
                          type="button"
                          onClick={() => togglePinTag(tag.id)}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            tag.isPinnedAlwaysActive
                              ? 'text-indigo-600 dark:text-indigo-300 bg-indigo-100 dark:bg-indigo-900/60 hover:bg-indigo-200'
                              : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                          title={
                            tag.isPinnedAlwaysActive
                              ? 'Unpin always active'
                              : 'Pin as Always Active (auto-tags all new movements)'
                          }
                        >
                          <Pin className="w-3.5 h-3.5 rotate-45" />
                        </button>

                        {/* Edit */}
                        <button
                          type="button"
                          onClick={() => handleStartEdit(tag)}
                          className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
                          title="Edit Tag"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        {/* Delete with In-app confirmation */}
                        <button
                          type="button"
                          onClick={() => setTagToDelete(tag)}
                          className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                          title="Delete Tag"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Spend & Budget Footer */}
                    <div className="mt-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Total spent: <strong className="text-zinc-900 dark:text-white font-mono font-bold">{formatEUR(spent)}</strong>
                        {summary && summary.transactionCount > 0 && ` (${summary.transactionCount} movements)`}
                      </span>
                      {tag.budget ? (
                        <span className="font-mono text-zinc-600 dark:text-zinc-400">
                          Budget: {formatEUR(tag.budget)} ({((spent / tag.budget) * 100).toFixed(0)}%)
                        </span>
                      ) : (
                        <span className="text-zinc-400 dark:text-zinc-500">No budget set</span>
                      )}
                    </div>
                  </div>
                );
              }}
            />
          ) : (
            <div className="text-center py-8 text-zinc-400 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-700">
              <TagIcon className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">No tags created yet</p>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Create tags to categorize trips, work expenses, holidays, and events
              </p>
            </div>
          )}
        </div>

        {/* In-app Deletion Confirm Modal */}
        {tagToDelete && (
          <div className="fixed inset-0 z-60 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-zinc-950 dark:text-white">Delete Tag</h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Confirm permanent deletion</p>
                </div>
              </div>

              <div className="p-3.5 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/60 space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-2xl">{tagToDelete.emoji || '🏷️'}</span>
                  <div className="min-w-0">
                    <p className="font-bold text-xs text-zinc-900 dark:text-zinc-100 truncate">#{tagToDelete.name}</p>
                    {tagToDelete.description && (
                      <p className="text-[11px] text-zinc-500 truncate">{tagToDelete.description}</p>
                    )}
                  </div>
                </div>
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400 space-y-1 pt-1.5 border-t border-zinc-200/60 dark:border-zinc-700/60">
                  <div className="flex justify-between">
                    <span>Tagged movements:</span>
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      {transactions.filter(t => t.tags?.includes(tagToDelete.name) || t.tags?.includes(tagToDelete.id) || t.occasionGroupId === tagToDelete.id).length}
                    </span>
                  </div>
                  {tagToDelete.budget && (
                    <div className="flex justify-between">
                      <span>Target budget:</span>
                      <span className="font-semibold font-mono text-zinc-800 dark:text-zinc-200">
                        {formatEUR(tagToDelete.budget)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Existing transactions will not be deleted. This tag will simply be removed from their tag list.
              </p>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setTagToDelete(null)}
                  className="flex-1 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteTag(tagToDelete.id);
                    if (editingTagId === tagToDelete.id) {
                      setIsCreating(false);
                      setEditingTagId(null);
                    }
                    setTagToDelete(null);
                  }}
                  className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors shadow-xs cursor-pointer"
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
          <span>Tags can be pinned or selected in Quick Log</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
};
