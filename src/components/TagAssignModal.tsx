import React, { useEffect, useMemo, useState } from 'react';
import { Check, Sliders, Tag as TagIcon, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { Transaction } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { EmojiGlyph } from './EmojiGlyph';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';

const INTERNAL_SYSTEM_TAGS = new Set([
  'debt_repayment',
  'repayment_extra',
  'unrecovered_discount',
  'balance_adjustment',
  'recurring',
]);

interface TagAssignModalProps {
  transaction: Transaction | null;
  onClose: () => void;
  onSaveTags: (tags: string[], occasionGroupId?: string) => void;
  onOpenManageTags?: () => void;
  zIndexClass?: string;
}

export const TagAssignModal: React.FC<TagAssignModalProps> = ({
  transaction,
  onClose,
  onSaveTags,
  onOpenManageTags,
  zIndexClass = 'z-[90]',
}) => {
  const {
    tags,
    derivedSharedTags,
    sharedTagMembers,
    mainCurrency,
    formatCurrency,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const allTags = useMemo(() => {
    const map = new Map<string, (typeof tags)[number]>();
    for (const tg of tags) {
      map.set(tg.name.trim().toLowerCase(), tg);
    }
    for (const tg of derivedSharedTags) {
      const key = tg.name.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, tg);
      }
    }
    return Array.from(map.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [tags, derivedSharedTags]);

  const initialUserTags = useMemo(() => {
    if (!transaction) return [];
    const raw = (transaction.tags || []).filter(tag => !INTERNAL_SYSTEM_TAGS.has(tag));
    if (raw.length > 0) return raw;
    if (transaction.occasionGroupId) {
      const refLower = transaction.occasionGroupId.trim().toLowerCase();
      const legacy = allTags.find(
        g => g.id === transaction.occasionGroupId || g.name.trim().toLowerCase() === refLower
      );
      if (legacy) return [legacy.name];
    }
    return [];
  }, [transaction, allTags]);

  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  useEffect(() => {
    setSelectedTags(initialUserTags);
  }, [initialUserTags]);

  useEffect(() => {
    if (!transaction) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [transaction, onClose]);

  const toggleTag = (tagName: string) => {
    const cleanLower = tagName.trim().toLowerCase();
    setSelectedTags(prev => {
      const exists = prev.some(tItem => tItem.trim().toLowerCase() === cleanLower);
      if (exists) {
        return prev.filter(tItem => tItem.trim().toLowerCase() !== cleanLower);
      }
      return [...prev, tagName];
    });
  };

  const displayableTags = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      id: string;
      name: string;
      emoji?: string;
      isArchived?: boolean;
      sharedMembers: typeof sharedTagMembers[string];
    }> = [];

    for (const tg of allTags) {
      const key = tg.name.trim().toLowerCase();
      const isSelected = selectedTags.some(s => s.trim().toLowerCase() === key);
      if (tg.isArchived && !isSelected) continue;
      seen.add(key);
      list.push({
        id: tg.id,
        name: tg.name,
        emoji: tg.emoji,
        isArchived: tg.isArchived,
        sharedMembers: sharedTagMembers[tg.id] || [],
      });
    }

    for (const s of selectedTags) {
      const key = s.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        const snap = transaction?.tagSnapshots
          ? Object.values(transaction.tagSnapshots).find(
              sn => sn.name.trim().toLowerCase() === key
            )
          : undefined;
        list.push({
          id: `custom-${key}`,
          name: s,
          emoji: snap?.emoji,
          sharedMembers: [],
        });
      }
    }

    return list;
  }, [allTags, selectedTags, sharedTagMembers, transaction]);

  const handleSave = () => {
    if (!transaction) return;
    const preservedSystemTags = (transaction.tags || []).filter(tag =>
      INTERNAL_SYSTEM_TAGS.has(tag)
    );
    const mergedTags = Array.from(new Set([...preservedSystemTags, ...selectedTags]));
    const firstMatchedTag = allTags.find(tg =>
      selectedTags.some(s => s.trim().toLowerCase() === tg.name.trim().toLowerCase())
    );
    onSaveTags(mergedTags, firstMatchedTag?.id);
    onClose();
  };

  return (
    <ResponsiveSheet
      isOpen={!!transaction}
      onClose={onClose}
      zIndexClass={zIndexClass}
      maxWidthClass="sm:max-w-md"
    >
      {transaction && (
        <div className="p-4 pt-2 sm:p-5 flex flex-col min-h-0 flex-1 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3 shrink-0">
            <div className="min-w-0 pr-2">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                <TagIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>{isIt ? 'Modifica Tag' : 'Assign Tags'}</span>
              </h3>
              <p className="text-xs text-zinc-400 dark:text-zinc-500 truncate mt-0.5">
                {transaction.note || (isIt ? 'Movimento' : 'Movement')} ·{' '}
                {formatCurrency(
                  transaction.amount,
                  transaction.mainCurrency || mainCurrency
                )}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenManageTags && (
                <button
                  type="button"
                  onClick={onOpenManageTags}
                  className="text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  <Sliders className="w-3 h-3" />
                  <span>{isIt ? 'Gestisci' : 'Manage'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Tag List */}
          <div className="overflow-y-auto overscroll-contain space-y-1.5 flex-1 min-h-0 pr-0.5">
            {displayableTags.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2">
                <TagIcon className="w-6 h-6 text-zinc-400 mx-auto" />
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {isIt ? 'Nessun tag disponibile' : 'No tags created yet'}
                </p>
                {onOpenManageTags && (
                  <button
                    type="button"
                    onClick={onOpenManageTags}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
                  >
                    {isIt ? 'Crea Tag nelle Impostazioni' : 'Create Tags in Settings'}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 py-1">
                {displayableTags.map(tg => {
                  const isSelected = selectedTags.some(
                    s => s.trim().toLowerCase() === tg.name.trim().toLowerCase()
                  );
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      onClick={() => toggleTag(tg.name)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-all active:scale-95 cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-600 dark:bg-indigo-500 text-white border-indigo-600 dark:border-indigo-500 shadow-xs'
                          : 'bg-indigo-50/75 dark:bg-indigo-950/35 text-indigo-900 dark:text-indigo-200 border-indigo-200/80 dark:border-indigo-800/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                      }`}
                    >
                      <EmojiGlyph emoji={tg.emoji} fallback="🏷️" />
                      <span>#{tg.name.replace(/^#+/, '')}</span>
                      {tg.sharedMembers.length > 0 && (
                        <SharedAvatarStack members={tg.sharedMembers} size="xs" max={2} />
                      )}
                      {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5] ml-0.5" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="pt-3 mt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-2 shrink-0">
            {selectedTags.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedTags([])}
                className="px-3 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
              >
                {isIt ? 'Rimuovi tutti' : 'Clear all'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 py-2 text-xs font-semibold rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 shadow-xs transition-colors cursor-pointer"
            >
              {t.common.save}
            </button>
          </div>
        </div>
      )}
    </ResponsiveSheet>
  );
};
