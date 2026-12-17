import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { TagItem } from '../types';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString, roundDecimalString, round2 } from '../utils/format';
import { TRANSLATIONS } from '../utils/i18n';
import { EASE_SETTLE } from '../utils/motion';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';
import { EmojiGlyph } from './EmojiGlyph';
import { resolveEmojiInputChange, sanitizeEmoji } from '../utils/emoji';
import { X, Trash2, Check, Pin, AlertCircle, Gauge, ChevronRight } from 'lucide-react';

export interface TagEditContentProps {
  onClose: () => void;
  tag?: TagItem | null;
  hideHeader?: boolean;
  onNavigateToBudget?: () => void;
}

const PRESET_EMOJIS = ['🏷️', '✈️', '🎉', '💼', '🏠', '🍕', '🚗', '🎓', '🏖️', '⛷️', '🎸', '🛒'];

export const TagEditContent: React.FC<TagEditContentProps> = ({
  onClose,
  tag = null,
  hideHeader = false,
  onNavigateToBudget,
}) => {
  const { addTag, updateTag, deleteTag, transactions, sharedTagMembers, language } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🏷️');
  const [description, setDescription] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    if (tag) {
      setName(tag.name);
      setEmoji(tag.emoji || '🏷️');
      setDescription(tag.description || '');
      setIsPinned(!!tag.isPinnedAlwaysActive);
    } else {
      setName('');
      setEmoji('🏷️');
      setDescription('');
      setIsPinned(false);
    }
    setNameError(null);
    setShowDeleteConfirm(false);
  }, [tag]);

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

  const isEditing = !!tag;
  const sharedMembers = tag
    ? sharedTagMembers[tag.id] || sharedTagMembers[tag.name.trim().toLowerCase()] || []
    : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameError(t.validation.tagNameRequired);
      return;
    }

    setNameError(null);
    const cleanEmoji = sanitizeEmoji(emoji, '🏷️');
    if (tag) {
      updateTag(tag.id, {
        name: name.trim().slice(0, 100),
        emoji: cleanEmoji,
        description: description.trim() || undefined,
        isPinnedAlwaysActive: isPinned,
      });
    } else {
      addTag({
        name: name.trim().slice(0, 100),
        emoji: cleanEmoji,
        description: description.trim() || undefined,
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
        tx => tx.tags?.includes(tag.name) || tx.tags?.includes(tag.id) || tx.occasionGroupId === tag.id
      ).length
    : 0;

  return (
    <div className="text-xs min-w-0">
      {!hideHeader && (
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center text-lg shadow-2xs shrink-0">
              <EmojiGlyph emoji={emoji} fallback="🏷️" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                  {isEditing ? (isIt ? 'Modifica Tag' : 'Edit Tag') : (isIt ? 'Nuovo Tag' : 'Add New Tag')}
                </h3>
                {sharedMembers.length > 0 && (
                  <SharedAvatarStack members={sharedMembers} size="xs" max={2} />
                )}
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {isEditing
                  ? (isIt ? `Aggiorna dettagli e budget di #${tag.name}` : `Update #${tag.name} details and budget`)
                  : (isIt ? 'Organizza viaggi, progetti e filtri personalizzati' : 'Organize trips, projects, and custom filters')}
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

      {showDeleteConfirm && tag ? (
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
                {isIt ? `Elimina "#${tag.name}"?` : `Delete "#${tag.name}"?`}
              </h4>
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">
                {taggedCount} {taggedCount === 1 ? t.movements.movementSingular : t.movements.movementPlural}
              </span>
            </div>
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
            {isIt
              ? 'I movimenti esistenti resteranno intatti. Questo tag verrà semplicemente rimosso.'
              : 'Existing transactions will stay intact. This tag will simply be removed from their tag list.'}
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
              {isIt ? 'Sì, Elimina' : 'Yes, Delete'}
            </button>
          </div>
        </motion.div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Emoji Picker */}
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
              {isIt ? 'Icona Emoji' : 'Icon Emoji'}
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
                  <EmojiGlyph emoji={em} />
                </button>
              ))}
              <input
                type="text"
                maxLength={16}
                value={emoji}
                onChange={e => setEmoji(prev => resolveEmojiInputChange(e.target.value, prev))}
                onBlur={() => setEmoji(prev => (prev.trim() ? sanitizeEmoji(prev, '🏷️') : '🏷️'))}
                className="font-emoji w-11 h-8 text-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                title={isIt ? 'Emoji personalizzata (es. bandiere 🇭🇷)' : 'Custom Emoji (e.g. flags 🇭🇷)'}
                aria-label="Custom Emoji"
              />
            </div>
          </div>

          {/* Name */}
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              {isIt ? 'Nome del Tag' : 'Tag Name'}
            </label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-zinc-400 font-bold text-xs select-none">#</span>
              <input
                type="text"
                maxLength={100}
                value={name}
                onChange={e => {
                  setName(e.target.value.replace(/^#+/, ''));
                  if (nameError) setNameError(null);
                }}
                placeholder={isIt ? 'es. Vacanza, ViaggioRoma, Tasse' : 'e.g. Vacation, RomeTrip, Taxes'}
                className={`w-full pl-6 pr-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none ${
                  nameError
                    ? 'border-rose-500 focus:border-rose-500'
                    : 'border-zinc-200 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-400'
                }`}
                autoFocus
              />
            </div>
            {nameError && (
              <p role="alert" className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                <AlertCircle className="w-3 h-3 shrink-0" />
                <span>{nameError}</span>
              </p>
            )}
          </div>

          {/* Description & Budget Reference */}
          <div>
            <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
              {isIt ? 'Descrizione (Opzionale)' : 'Description (Optional)'}
            </label>
            <input
              type="text"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder={isIt ? 'es. Vacanza estiva' : 'e.g. Summer holiday'}
              className="w-full min-w-0 max-w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
            />
          </div>

          {onNavigateToBudget ? (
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
          ) : (
            <div className="px-3 py-2 rounded-xl border border-zinc-200/70 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              <Gauge className="w-3.5 h-3.5 shrink-0" />
              <span>{t.budget.editInBudgetSettings}</span>
            </div>
          )}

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
                <span>{isIt ? 'Fissa come Sempre Attivo' : 'Pin as Always Active'}</span>
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block mt-0.5">
                {isIt
                  ? 'Le nuove uscite includeranno automaticamente questo tag.'
                  : 'New expenses will automatically include this tag until unpinned.'}
              </span>
            </div>
          </label>

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800">
            {isEditing ? (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="min-h-[40px] py-2 px-3 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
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
                <span>{isEditing ? (isIt ? 'Salva Modifiche' : 'Save Changes') : (isIt ? 'Crea Tag' : 'Create Tag')}</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};

interface TagEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  tag?: TagItem | null;
}

export const TagEditModal: React.FC<TagEditModalProps> = ({
  isOpen,
  onClose,
  tag = null,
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
        {isOpen && <TagEditContent tag={tag} onClose={onClose} />}
      </div>
    </ResponsiveSheet>
  );
};
