import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Person } from '../types';
import { X, Trash2, Check, Users, AlertCircle } from 'lucide-react';

interface PersonEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  person?: Person | null;
}

const PRESET_EMOJIS = ['👤', '👨‍👩‍👦', '👩', '👨', '🤝', '💼', '🏖️', '🍕', '🏠', '❤️', '🚗', '🎓', '✈️', '🐶'];

export const PersonEditModal: React.FC<PersonEditModalProps> = ({
  isOpen,
  onClose,
  person = null,
}) => {
  const { transactions, addPerson, updatePerson, deletePerson, formatEUR } = useLedger();

  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('👤');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteBlockedError, setDeleteBlockedError] = useState<string | null>(null);

  useEffect(() => {
    if (person) {
      setName(person.name);
      setEmoji(person.emoji || '👤');
    } else {
      setName('');
      setEmoji('👤');
    }
    setShowDeleteConfirm(false);
    setDeleteBlockedError(null);
  }, [person, isOpen]);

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

  const isEditing = !!person;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (person) {
      updatePerson(person.id, {
        name: name.trim(),
        emoji: emoji || '👤',
      });
    } else {
      addPerson({
        name: name.trim(),
        emoji: emoji || '👤',
      });
    }

    onClose();
  };

  const handleAttemptDelete = () => {
    if (!person) return;
    const openDebtTxs = transactions.filter(t => t.owedByPersonId === person.id && !t.isSettled);
    const unpaidDebt = openDebtTxs.reduce(
      (s, t) => s + (t.owedAmount !== undefined ? t.owedAmount : t.amount),
      0
    );

    if (unpaidDebt > 0) {
      setDeleteBlockedError(
        `Cannot delete ${person.name} because they have ${formatEUR(unpaidDebt)} in outstanding unpaid debt (${openDebtTxs.length} pending ${openDebtTxs.length === 1 ? 'item' : 'items'}). Settle their balance first.`
      );
      return;
    }
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = () => {
    if (!person) return;
    deletePerson(person.id);
    setShowDeleteConfirm(false);
    onClose();
  };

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
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs text-base">
              {emoji || '👤'}
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight">
                {isEditing ? 'Edit Person' : 'Add New Person'}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isEditing ? `Update contact and emoji for ${person.name}` : 'Track who owes you for shared expenses'}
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

        {/* Delete Blocked Error notice */}
        {deleteBlockedError && (
          <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-300 rounded-xl flex items-start gap-2 text-xs leading-relaxed">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-bold block mb-0.5">Cannot Delete Person</span>
              <span>{deleteBlockedError}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeleteBlockedError(null)}
              className="text-zinc-400 hover:text-zinc-600 p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Delete Confirmation Dialog */}
        {showDeleteConfirm && person ? (
          <div className="space-y-3.5 py-1 animate-in fade-in">
            <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-zinc-950 dark:text-white">Delete "{person.name}"?</h4>
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">Permanent removal</span>
              </div>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
              Are you sure you want to remove <strong className="text-zinc-950 dark:text-white">{person.emoji} {person.name}</strong> from your contacts?
              {transactions.some(t => t.owedByPersonId === person.id) ? (
                <span className="block mt-1 text-zinc-500 dark:text-zinc-400">
                  All debts are settled ({formatEUR(0)}). Deleting this contact removes them from your active contacts list while keeping your settled historical ledger records intact.
                </span>
              ) : (
                ' This action cannot be undone.'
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
                Yes, Delete
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Name / Relationship
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Alex, Mom, Roommates"
                className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                autoFocus
              />
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Avatar Emoji
              </label>
              <div className="flex flex-wrap gap-1.5 p-2 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200 dark:border-zinc-700/80">
                {PRESET_EMOJIS.map(em => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setEmoji(em)}
                    className={`w-9 h-9 rounded-xl text-lg flex items-center justify-center transition-all cursor-pointer ${
                      emoji === em
                        ? 'bg-amber-500 text-white ring-2 ring-amber-300 dark:ring-amber-700 scale-105 shadow-xs'
                        : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-900 dark:text-white'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800">
              {isEditing ? (
                <button
                  type="button"
                  onClick={handleAttemptDelete}
                  className="py-2 px-3 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Delete person"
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
                  <span>{isEditing ? 'Save Changes' : 'Add Person'}</span>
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
