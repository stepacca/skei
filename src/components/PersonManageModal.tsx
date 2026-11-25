import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Person } from '../types';
import { X, Plus, Edit2, Trash2, Check, Users, AlertCircle, ChevronUp, ChevronDown, GripVertical } from 'lucide-react';
import { ReorderList } from './ReorderList';

const getPersonId = (p: Person) => p.id;

interface PersonManageModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialEditingPerson?: Person | null;
}

const PRESET_EMOJIS = ['👤', '👨‍👩‍👦', '👩', '👨', '🤝', '💼', '🏖️', '🍕', '🏠', '❤️', '🚗', '🎓', '✈️', '🐶'];

export const PersonManageModal: React.FC<PersonManageModalProps> = ({
  isOpen,
  onClose,
  initialEditingPerson = null,
}) => {
  const { people, personDebtSummaries, transactions, addPerson, updatePerson, deletePerson, reorderPeople, formatEUR } =
    useLedger();

  const [justMovedPersonId, setJustMovedPersonId] = useState<string | null>(null);

  const [isCreating, setIsCreating] = useState(false);
  const [editingPersonId, setEditingPersonId] = useState<string | null>(
    initialEditingPerson ? initialEditingPerson.id : null
  );
  const [personToDelete, setPersonToDelete] = useState<Person | null>(null);

  const [name, setName] = useState(initialEditingPerson ? initialEditingPerson.name : '');
  const [emoji, setEmoji] = useState(initialEditingPerson ? initialEditingPerson.emoji : '👤');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setIsCreating(false);
      setEditingPersonId(initialEditingPerson ? initialEditingPerson.id : null);
      setPersonToDelete(null);
      setName(initialEditingPerson ? initialEditingPerson.name : '');
      setEmoji(initialEditingPerson ? initialEditingPerson.emoji : '👤');
      setErrorMessage(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (personToDelete) {
          setPersonToDelete(null);
        } else if (isCreating || editingPersonId) {
          handleCancelForm();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, personToDelete, isCreating, editingPersonId, initialEditingPerson, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleStartCreate = () => {
    setName('');
    setEmoji('👤');
    setEditingPersonId(null);
    setErrorMessage(null);
    setIsCreating(true);
  };

  const handleStartEdit = (p: Person) => {
    setName(p.name);
    setEmoji(p.emoji);
    setEditingPersonId(p.id);
    setErrorMessage(null);
    setIsCreating(false);
  };

  const handleCancelForm = () => {
    setIsCreating(false);
    setEditingPersonId(null);
    setName('');
    setErrorMessage(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (editingPersonId) {
      updatePerson(editingPersonId, {
        name: name.trim(),
        emoji,
      });
    } else {
      addPerson({
        name: name.trim(),
        emoji,
      });
    }

    handleCancelForm();
  };

  const handleDelete = (id: string) => {
    const res = deletePerson(id);
    if (!res.success) {
      setErrorMessage(res.error || 'Cannot delete person with active debts.');
      setTimeout(() => setErrorMessage(null), 3500);
    }
  };

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-4 bg-zinc-950/60 backdrop-blur-xs cursor-pointer"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
        onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-md w-full max-h-[90vh] flex flex-col overflow-hidden transition-colors cursor-default"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <Users className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-950 dark:text-white">People</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Manage contacts you split or share owed expenses with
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

        {/* Error notification */}
        {errorMessage && (
          <div className="mx-4 mt-3 p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs rounded-xl flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Content */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {/* Create / Edit Form */}
          {(isCreating || editingPersonId) && (
            <form
              onSubmit={handleSave}
              className="p-4 bg-amber-50/50 dark:bg-amber-950/30 rounded-2xl border border-amber-200/80 dark:border-amber-800/60 space-y-3 animate-in fade-in"
            >
              <span className="font-bold text-xs text-amber-950 dark:text-amber-200 block">
                {editingPersonId ? 'Edit Person' : 'Add New Person'}
              </span>

              <div>
                <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block mb-1">
                  Name / Relationship
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. Alex, Parents, Roommates"
                  className="w-full px-3 py-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 block mb-1.5">
                  Avatar Emoji
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_EMOJIS.map(em => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setEmoji(em)}
                      className={`w-8 h-8 rounded-xl text-base flex items-center justify-center transition-all ${
                        emoji === em
                          ? 'bg-amber-500 text-white ring-2 ring-amber-300 dark:ring-amber-700 scale-105'
                          : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-900 dark:text-white'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                {editingPersonId ? (
                  <button
                    type="button"
                    onClick={() => {
                      const p = people.find(item => item.id === editingPersonId);
                      if (p) setPersonToDelete(p);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                ) : <span />}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCancelForm}
                    className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1 shadow-xs hover:bg-zinc-800 dark:hover:bg-zinc-200 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{editingPersonId ? 'Save Changes' : 'Add Person'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* List of People */}
          <div className="space-y-2">
            <div className="flex items-center justify-between pb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                Registered People ({people.length})
              </span>
              {!isCreating && !editingPersonId && (
                <button
                  type="button"
                  onClick={handleStartCreate}
                  className="px-2.5 py-1 rounded-xl text-xs font-semibold border border-dashed border-amber-300 dark:border-amber-800 hover:border-amber-500 bg-amber-50/60 dark:bg-amber-950/30 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-300 transition-all flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                  <span>Add Person</span>
                </button>
              )}
            </div>

            {(() => {
              const triggerMovedHighlight = (id: string) => {
                setJustMovedPersonId(id);
                setTimeout(() => {
                  setJustMovedPersonId(prev => (prev === id ? null : prev));
                }, 480);
              };

              const handleMove = (index: number, direction: 'up' | 'down') => {
                const targetIndex = direction === 'up' ? index - 1 : index + 1;
                if (targetIndex < 0 || targetIndex >= people.length) return;
                const movingPerson = people[index];
                const next = [...people];
                const [moved] = next.splice(index, 1);
                next.splice(targetIndex, 0, moved);
                if (movingPerson) triggerMovedHighlight(movingPerson.id);
                reorderPeople(next.map(p => p.id));
              };

              if (people.length === 0) {
                return (
                  <div className="text-center py-6 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-700 text-zinc-400 dark:text-zinc-500 text-xs">
                    No people added yet. Add family, roommates or friends to track shared expenses.
                  </div>
                );
              }

              return (
                <ReorderList
                  items={people}
                  getId={getPersonId}
                  onReorderIds={reorderPeople}
                  className="space-y-2 p-1 -m-1"
                  renderItem={(person, index, totalCount, startDrag, isDragging) => {
                    const summary = personDebtSummaries.find(s => s.person.id === person.id);
                    const hasOpenDebt = summary && summary.totalOwed > 0;
                    const isJustMoved = justMovedPersonId === person.id;

                    return (
                      <div
                        className={`p-3 bg-zinc-50 dark:bg-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-700 flex items-center justify-between gap-3 group hover:bg-zinc-100/70 dark:hover:bg-zinc-700/60 transition-colors select-none ${
                          isDragging ? 'ring-2 ring-amber-500/35' : ''
                        } ${isJustMoved ? 'ring-2 ring-amber-400/70 dark:ring-amber-500/70' : ''}`}
                      >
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
                          <div className="w-9 h-9 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-lg shrink-0 shadow-2xs">
                            {person.emoji}
                          </div>
                          <div className="truncate min-w-0">
                            <span className="font-bold text-xs text-zinc-950 dark:text-white block truncate">
                              {person.name}
                            </span>
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono">
                              {hasOpenDebt ? (
                                <span className="text-amber-700 dark:text-amber-400 font-bold">
                                  Owes {formatEUR(summary.totalOwed)} ({summary.openCount} items)
                                </span>
                              ) : (
                                <span className="text-zinc-400 dark:text-zinc-500">All settled</span>
                              )}
                            </span>
                          </div>
                        </div>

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
                              <ChevronUp className="w-3 h-3" />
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
                              <ChevronDown className="w-3 h-3" />
                            </motion.button>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleStartEdit(person)}
                            className="p-1.5 text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/80 dark:hover:bg-zinc-700 rounded-lg transition-colors ml-0.5 cursor-pointer"
                            title="Edit person"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPersonToDelete(person)}
                            className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                            title="Delete person"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  }}
                />
              );
            })()}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 shrink-0">
          <span>People can be reordered or selected in Quick Log</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </motion.div>

      {/* Person Deletion Confirmation Modal */}
      {personToDelete && (() => {
        const linkedTxs = transactions.filter(t => t.owedByPersonId === personToDelete.id);
        const openDebtTxs = linkedTxs.filter(t => !t.isSettled);
        const openDebt = openDebtTxs.reduce(
          (s, t) => s + (t.owedAmount !== undefined ? t.owedAmount : t.amount),
          0
        );
        const hasOpenDebt = openDebt > 0;
        const hasSettledHistory = linkedTxs.some(t => t.isSettled);

        return (
          <div className="fixed inset-0 z-60 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    hasOpenDebt
                      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                      : 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {hasOpenDebt ? <AlertCircle className="w-5 h-5" /> : <Trash2 className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="font-bold text-sm text-zinc-950 dark:text-white">
                    {hasOpenDebt ? `Cannot Delete ${personToDelete.name}` : `Delete ${personToDelete.name}?`}
                  </h3>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">
                    {personToDelete.emoji} Contact Profile
                  </span>
                </div>
              </div>

              {hasOpenDebt ? (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    <strong className="text-zinc-950 dark:text-white">{personToDelete.emoji} {personToDelete.name}</strong> cannot be deleted because they have <span className="font-bold text-amber-700 dark:text-amber-400">{formatEUR(openDebt)}</span> in unpaid debt across {openDebtTxs.length} pending {openDebtTxs.length === 1 ? 'item' : 'items'}.
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed bg-zinc-50 dark:bg-zinc-800/60 p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-700">
                    To maintain bookkeeping accuracy, please settle all debts or reassign them before deleting this contact.
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setPersonToDelete(null)}
                      className="w-full py-2 text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 rounded-xl transition-colors shadow-xs"
                    >
                      Understood
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    Are you sure you want to delete <strong className="text-zinc-950 dark:text-white">{personToDelete.emoji} {personToDelete.name}</strong>?
                    {hasSettledHistory ? (
                      <span className="block mt-1 text-zinc-500 dark:text-zinc-400">
                        All debts are settled ({formatEUR(0)}). Deleting this contact will remove them from your active contacts while keeping your settled historical logs intact.
                      </span>
                    ) : (
                      ' They will be removed from your debt contacts. This action cannot be undone.'
                    )}
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPersonToDelete(null)}
                      className="flex-1 py-2 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const res = deletePerson(personToDelete.id);
                        if (!res.success) {
                          setErrorMessage(res.error || 'Cannot delete person.');
                          setTimeout(() => setErrorMessage(null), 3500);
                        }
                        setPersonToDelete(null);
                        handleCancelForm();
                      }}
                      className="flex-1 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-xl shadow-xs transition-colors font-bold"
                    >
                      Delete Person
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </motion.div>,
    document.body
  );
};
