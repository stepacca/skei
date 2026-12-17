import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Person } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { EASE_SETTLE } from '../utils/motion';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';
import { X, Trash2, Check, Archive, AlertCircle, Users } from 'lucide-react';

export interface PersonEditContentProps {
  onClose: () => void;
  person?: Person | null;
  hideHeader?: boolean;
}

export const PersonEditContent: React.FC<PersonEditContentProps> = ({
  onClose,
  person = null,
  hideHeader = false,
}) => {
  const {
    transactions,
    addPerson,
    updatePerson,
    archivePerson,
    deletePerson,
    sharedPersonMembers,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteBlockedError, setDeleteBlockedError] = useState<string | null>(null);

  useEffect(() => {
    if (person) {
      setName(person.name);
    } else {
      setName('');
    }
    setNameError(null);
    setShowDeleteConfirm(false);
    setDeleteBlockedError(null);
  }, [person]);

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

  const isEditing = !!person;
  const linkedTxs = person
    ? transactions.filter(
        tx =>
          tx.owedByPersonId === person.id ||
          Boolean(tx.subItems?.some(s => s.owedByPersonId === person.id))
      )
    : [];
  const sharedMembers = person ? sharedPersonMembers[person.id] || [] : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameError(t.validation.personNameRequired);
      return;
    }

    setNameError(null);
    if (person) {
      updatePerson(person.id, {
        name: name.trim().slice(0, 100),
      });
    } else {
      addPerson({
        name: name.trim().slice(0, 100),
        emoji: '👤',
      });
    }

    onClose();
  };

  const handleAttemptDelete = () => {
    if (!person) return;
    if (linkedTxs.length > 0) {
      const movWord = linkedTxs.length === 1 ? t.movements.movementSingular : t.movements.movementPlural;
      setDeleteBlockedError(
        t.validation.personHasMovementsDeleteBlocked
          .replace('{name}', person.name)
          .replace('{count}', String(linkedTxs.length))
          .replace('{movements}', movWord)
      );
      return;
    }
    setShowDeleteConfirm(true);
  };

  const handleArchiveToggle = () => {
    if (!person) return;
    archivePerson(person.id, !person.isArchived);
    setDeleteBlockedError(null);
    onClose();
  };

  const handleConfirmDelete = () => {
    if (!person) return;
    const res = deletePerson(person.id);
    if (!res.success) {
      setDeleteBlockedError(res.error || t.validation.personHasMovementsDeleteBlocked);
      setShowDeleteConfirm(false);
      return;
    }
    setShowDeleteConfirm(false);
    onClose();
  };

  return (
    <div className="text-xs min-w-0">
      {!hideHeader && (
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                  {isEditing ? (isIt ? 'Modifica Persona' : 'Edit Person') : (isIt ? 'Nuova Persona' : 'Add New Person')}
                </h3>
                {sharedMembers.length > 0 && (
                  <SharedAvatarStack members={sharedMembers} size="xs" max={2} />
                )}
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {isEditing
                  ? (isIt ? `Aggiorna i dettagli per ${person.name}` : `Update details for ${person.name}`)
                  : (isIt ? 'Tieni traccia di chi ti deve soldi per spese condivise' : 'Track who owes you for shared expenses')}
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

      {/* Delete Blocked notice with Archive CTA */}
      {deleteBlockedError && person && (
        <div role="alert" className="mb-4 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-300 rounded-xl space-y-2.5 text-xs leading-relaxed">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-bold block mb-0.5">
                {isIt ? `Impossibile eliminare "${person.name}"` : `Cannot Delete "${person.name}"`}
              </span>
              <span>{deleteBlockedError}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeleteBlockedError(null)}
              className="text-zinc-400 hover:text-zinc-600 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={handleArchiveToggle}
            className="w-full py-2 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>
              {person.isArchived
                ? t.common.unarchive
                : `${t.common.archive} "${person.name}"`}
            </span>
          </button>
        </div>
      )}

      {/* Delete Confirmation Dialog (only reachable when linkedTxs.length === 0) */}
      {showDeleteConfirm && person ? (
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
                {isIt ? `Elimina "${person.name}"?` : `Delete "${person.name}"?`}
              </h4>
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">
                {isIt ? 'Rimozione permanente' : 'Permanent removal'}
              </span>
            </div>
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {t.validation.confirmDeleteEmptyPerson.replace('{name}', person.name)}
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
              {isIt ? `Elimina "${person.name}"` : `Delete "${person.name}"`}
            </button>
          </div>
        </motion.div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              {isIt ? 'Nome / Relazione' : 'Name / Relationship'}
            </label>
            <input
              type="text"
              maxLength={100}
              value={name}
              onChange={e => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder={isIt ? 'es. Marco, Mamma, Coinquilini' : 'e.g. Alex, Mom, Roommates'}
              className={`w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none ${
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

          <div className="pt-2 flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800 flex-wrap">
            <div className="flex items-center gap-1.5">
              {isEditing && linkedTxs.length === 0 && (
                <button
                  type="button"
                  onClick={handleAttemptDelete}
                  className="min-h-[40px] py-2 px-3 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  title={t.common.delete}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.common.delete}</span>
                </button>
              )}
              {isEditing && person && (
                <button
                  type="button"
                  onClick={handleArchiveToggle}
                  className="min-h-[40px] py-2 px-2.5 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  title={person.isArchived ? t.common.unarchive : t.common.archive}
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>{person.isArchived ? t.common.unarchive : t.common.archive}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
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
                    : (isIt ? 'Aggiungi Persona' : 'Add Person')}
                </span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};

interface PersonEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  person?: Person | null;
}

export const PersonEditModal: React.FC<PersonEditModalProps> = ({
  isOpen,
  onClose,
  person = null,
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
      <div className="p-4 pt-2 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 overflow-y-auto overflow-x-hidden flex-1 min-w-0">
        {isOpen && <PersonEditContent person={person} onClose={onClose} />}
      </div>
    </ResponsiveSheet>
  );
};
