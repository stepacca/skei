import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock,
  Edit2,
  Landmark,
  Layers,
  MapPin,
  Repeat,
  Scale,
  Trash2,
  Users,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { Transaction } from '../types';
import { EmojiGlyph } from './EmojiGlyph';
import { resolveAccountColor, resolveCategoryColor } from '../utils/colors';
import { formatExchangeRate } from '../utils/currencies';
import { getLocalTodayDateString } from '../utils/format';
import { getIcon } from '../utils/icons';
import { getItemTypeColor, getLocalizedItemTypeLabel } from '../utils/itemTypes';
import { getSubItemOwedAmount, getTxPersonOwedSummary } from '../utils/ledgerMath';
import { ACCORDION_TRANSITION, SPRING_TAP } from '../utils/motion';
import { MemberAvatar, SharedAvatarStack } from './SharedAvatarStack';
import { getSharedWithMembers } from '../utils/accountSharing';
import {
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
  TRANSLATIONS,
} from '../utils/i18n';

const INTERNAL_SYSTEM_TAGS = new Set([
  'debt_repayment',
  'repayment_extra',
  'unrecovered_discount',
  'balance_adjustment',
  'recurring',
]);

interface TransactionCardProps {
  transaction: Transaction;
  showDateBadge?: boolean;
  highlightQuery?: string;
  isEditingTitle: boolean;
  editingTitleValue: string;
  onChangeEditingTitle: (value: string) => void;
  onStartTitleEdit: (e: React.MouseEvent) => void;
  onSaveTitleEdit: () => void;
  onCancelTitleEdit: () => void;
  onOpenEdit: () => void;
  onOpenCategoryPicker?: () => void;
  onOpenTagPicker?: () => void;
  onOpenOwedPicker?: () => void;
  onOpenLocationPicker?: () => void;
  onRequestDelete: () => void;
  selectionMode?: boolean;
  isSelected?: boolean;
  isSelectable?: boolean;
  onToggleSelect?: () => void;
  onRequestEnterSelection?: () => void;
}

const renderHighlightedText = (text: string, rawQuery: string): React.ReactNode => {
  const q = rawQuery.trim();
  if (!q || !text) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="bg-amber-200/70 dark:bg-amber-400/25 text-inherit rounded-[3px] px-0.5 -mx-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
};

export const TransactionCard: React.FC<TransactionCardProps> = ({
  transaction: tx,
  showDateBadge = false,
  highlightQuery = '',
  isEditingTitle,
  editingTitleValue,
  onChangeEditingTitle,
  onStartTitleEdit,
  onSaveTitleEdit,
  onCancelTitleEdit,
  onOpenEdit,
  onOpenCategoryPicker,
  onOpenTagPicker,
  onOpenOwedPicker,
  onOpenLocationPicker,
  onRequestDelete,
  selectionMode = false,
  isSelected = false,
  isSelectable = true,
  onToggleSelect,
  onRequestEnterSelection,
}) => {
  const { resolvedTheme } = useTheme();
  const { isTouchDevice } = useDeviceInput();
  const {
    currentUser,
    accounts,
    categoryGroups,
    derivedSharedCategories,
    people,
    derivedSharedPeople,
    tags,
    derivedSharedTags,
    mainCurrency,
    formatCurrency,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';
  const dateLocale = isIt ? 'it-IT' : 'en-GB';
  const todayStr = getLocalTodayDateString();
  const isFutureTx = Boolean(tx.date && tx.date > todayStr);

  // Collapsed by default per design specification
  const [isSubItemsExpanded, setIsSubItemsExpanded] = useState(false);

  // Long-press (touch, pen, or mouse) to enter multi-select mode without interfering with scroll or clicks
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const suppressResetTimerRef = useRef<number | null>(null);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  useEffect(() => {
    return () => {
      clearLongPress();
      if (suppressResetTimerRef.current !== null) {
        window.clearTimeout(suppressResetTimerRef.current);
      }
    };
  }, []);

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (selectionMode || isEditingTitle || !isSelectable || !onRequestEnterSelection) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, a')) return;

    clearLongPress();
    if (suppressResetTimerRef.current !== null) {
      window.clearTimeout(suppressResetTimerRef.current);
      suppressResetTimerRef.current = null;
    }
    suppressNextClickRef.current = false;
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      suppressNextClickRef.current = true;
      onRequestEnterSelection();
    }, 450);
  };

  const handleRowPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = longPressOriginRef.current;
    if (!origin || longPressTimerRef.current === null) return;
    const dx = e.clientX - origin.x;
    const dy = e.clientY - origin.y;
    if (Math.hypot(dx, dy) > 8) {
      clearLongPress();
    }
  };

  const handleRowPointerRelease = () => {
    clearLongPress();
    if (suppressNextClickRef.current) {
      if (suppressResetTimerRef.current !== null) {
        window.clearTimeout(suppressResetTimerRef.current);
      }
      suppressResetTimerRef.current = window.setTimeout(() => {
        suppressNextClickRef.current = false;
        suppressResetTimerRef.current = null;
      }, 150);
    }
  };

  const allCategories = React.useMemo(() => {
    const local = categoryGroups.flatMap(g => g.categories);
    const localIds = new Set(local.map(c => c.id));
    return [...local, ...derivedSharedCategories.filter(c => !localIds.has(c.id))];
  }, [categoryGroups, derivedSharedCategories]);

  const allPeople = React.useMemo(() => {
    const localIds = new Set(people.map(p => p.id));
    return [...people, ...derivedSharedPeople.filter(p => !localIds.has(p.id))];
  }, [people, derivedSharedPeople]);

  const allTags = React.useMemo(() => {
    const localIds = new Set(tags.map(tg => tg.id));
    const localNames = new Set(tags.map(tg => tg.name.trim().toLowerCase()));
    return [
      ...tags,
      ...derivedSharedTags.filter(
        tg => !localIds.has(tg.id) && !localNames.has(tg.name.trim().toLowerCase())
      ),
    ];
  }, [tags, derivedSharedTags]);

  const account = accounts.find(a => a.id === tx.accountId);
  const toAccount = tx.toAccountId ? accounts.find(a => a.id === tx.toAccountId) : null;
  const isSharedTx = Boolean(account?.isShared || toAccount?.isShared || tx.sharedAccountId);
  const sharedAccountRef = account?.isShared
    ? account
    : toAccount?.isShared
    ? toAccount
    : account || toAccount;
  const sharedCreatorProfile = tx.createdByUid
    ? sharedAccountRef?.memberProfiles?.[tx.createdByUid] ||
      account?.memberProfiles?.[tx.createdByUid] ||
      toAccount?.memberProfiles?.[tx.createdByUid] ||
      (tx.createdByName
        ? {
            uid: tx.createdByUid,
            displayName: tx.createdByName,
            role: 'editor' as const,
            joinedAt: tx.createdAt || '',
          }
        : undefined)
    : tx.createdByName
    ? {
        uid: tx.createdByName,
        displayName: tx.createdByName,
        role: 'editor' as const,
        joinedAt: tx.createdAt || '',
      }
    : undefined;
  const sharedWithOthers = getSharedWithMembers(sharedAccountRef ?? undefined, currentUser?.uid);

  const isBalanceAdjustment = tx.varianceTag === 'balance_adjustment';
  const category =
    allCategories.find(c => c.id === tx.categoryId) ||
    (isBalanceAdjustment
      ? allCategories.find(c => c.id === 'cat-balance-adjustment')
      : tx.varianceTag === 'unrecovered_discount'
      ? allCategories.find(c => c.id === 'cat-unrecovered-debt')
      : tx.varianceTag === 'repayment_extra'
      ? allCategories.find(c => c.id === 'cat-repayment-extras')
      : undefined);
  const subcategory = category?.subcategories?.find(s => s.id === tx.subcategoryId);

  const isSortLater =
    !isBalanceAdjustment &&
    (category?.isDefaultSortLater || (!category && !tx.categorySnapshot && tx.type === 'expense'));

  const resolvedCategoryName = category
    ? getLocalizedCategoryName(category.id, category.name, language)
    : tx.categorySnapshot
    ? getLocalizedCategoryName(tx.categorySnapshot.id, tx.categorySnapshot.name, language)
    : isBalanceAdjustment
    ? getLocalizedCategoryName('cat-balance-adjustment', 'Balance Adjustments', language)
    : getLocalizedCategoryName('cat-sort-later', 'Sort Later', language);

  const resolvedSubcategoryName = subcategory
    ? getLocalizedSubcategoryName(subcategory.id, subcategory.name, language)
    : tx.subcategorySnapshot
    ? getLocalizedSubcategoryName(tx.subcategorySnapshot.id, tx.subcategorySnapshot.name, language)
    : undefined;

  const mainCategoryColor = category
    ? resolveCategoryColor(category)
    : tx.categorySnapshot?.color || resolveCategoryColor(undefined);
  const CatIcon = category
    ? getIcon(category.icon)
    : tx.categorySnapshot?.icon
    ? getIcon(tx.categorySnapshot.icon)
    : isBalanceAdjustment
    ? Scale
    : Clock;

  const renderedTags: string[] = [];
  if (tx.tags && tx.tags.length > 0) {
    renderedTags.push(...tx.tags.filter(tag => !INTERNAL_SYSTEM_TAGS.has(tag)));
  } else if (tx.occasionGroupId) {
    const refLower = tx.occasionGroupId.trim().toLowerCase();
    const legacyGrp = allTags.find(
      g => g.id === tx.occasionGroupId || g.name.trim().toLowerCase() === refLower
    );
    if (legacyGrp) renderedTags.push(legacyGrp.name);
  }

  const subItems = tx.subItems && tx.subItems.length > 0 ? tx.subItems : [];
  const isGrouped = subItems.length > 0;
  const personOwedEntries = React.useMemo(() => getTxPersonOwedSummary(tx), [tx]);

  const normalizedSearchQuery = highlightQuery.trim().toLowerCase();
  const normalizedSearchNoHash = normalizedSearchQuery.replace(/^#+/, '');

  const hasSubItemSearchMatch = React.useMemo(() => {
    if (!normalizedSearchQuery || !isGrouped) return false;
    return subItems.some(sub => {
      if ((sub.name || '').toLowerCase().includes(normalizedSearchQuery)) return true;
      if ((sub.notes || '').toLowerCase().includes(normalizedSearchQuery)) return true;
      if (sub.amount.toString().includes(normalizedSearchQuery)) return true;
      if (
        sub.originalAmount !== undefined &&
        sub.originalAmount.toString().includes(normalizedSearchQuery)
      ) {
        return true;
      }
      if (sub.itemType) {
        const localizedType = getLocalizedItemTypeLabel(sub.itemType, language).toLowerCase();
        if (
          sub.itemType.toLowerCase().includes(normalizedSearchQuery) ||
          localizedType.includes(normalizedSearchQuery)
        ) {
          return true;
        }
      }
      if (sub.categoryId) {
        const sCat = allCategories.find(c => c.id === sub.categoryId);
        const sCatStr = sCat
          ? `${sCat.name} ${getLocalizedCategoryName(sCat.id, sCat.name, language)}`.toLowerCase()
          : (sub.categorySnapshot?.name || '').toLowerCase();
        if (sCatStr.includes(normalizedSearchQuery)) return true;
        if (sub.subcategoryId) {
          const sSub = sCat?.subcategories?.find(sb => sb.id === sub.subcategoryId);
          const sSubStr = sSub
            ? `${sSub.name} ${getLocalizedSubcategoryName(sSub.id, sSub.name, language)}`.toLowerCase()
            : (sub.subcategorySnapshot?.name || '').toLowerCase();
          if (sSubStr.includes(normalizedSearchQuery)) return true;
        }
      }
      if (sub.owedByPersonId) {
        const pName = (
          allPeople.find(p => p.id === sub.owedByPersonId)?.name ||
          sub.owedByPersonSnapshot?.name ||
          ''
        ).toLowerCase();
        if (pName.includes(normalizedSearchQuery)) return true;
      }
      return false;
    });
  }, [normalizedSearchQuery, isGrouped, subItems, language, allCategories, allPeople]);

  useEffect(() => {
    if (normalizedSearchQuery) {
      setIsSubItemsExpanded(hasSubItemSearchMatch);
    } else {
      setIsSubItemsExpanded(false);
    }
  }, [normalizedSearchQuery, hasSubItemSearchMatch]);

  const formatTxShortDate = (isoDate: string): string => {
    if (!isoDate) return '';
    const d = new Date(`${isoDate}T00:00:00`);
    if (isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString(dateLocale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      onSaveTitleEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onCancelTitleEdit();
    }
  };

  const deletedAccountText = isIt ? 'Conto eliminato' : 'Deleted Account';
  const txBaseCurr = tx.mainCurrency || mainCurrency;

  return (
    <div
      className={`transition-colors ${
        selectionMode && isSelected
          ? 'bg-zinc-100/80 dark:bg-zinc-800/70'
          : isSortLater && tx.type === 'expense'
          ? 'bg-amber-50/35 dark:bg-amber-950/15'
          : ''
      } ${selectionMode && !isSelectable ? 'opacity-50' : ''}`}
    >
      <motion.div
        role="button"
        tabIndex={0}
        aria-expanded={isGrouped && !selectionMode ? isSubItemsExpanded : undefined}
        data-interactive="true"
        whileTap={{ scale: selectionMode && !isSelectable ? 1 : 0.992 }}
        transition={SPRING_TAP}
        onPointerDown={handleRowPointerDown}
        onPointerMove={handleRowPointerMove}
        onPointerUp={handleRowPointerRelease}
        onPointerCancel={handleRowPointerRelease}
        onPointerLeave={clearLongPress}
        onClick={() => {
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          if (selectionMode) {
            if (isSelectable) onToggleSelect?.();
            return;
          }
          if (isEditingTitle) {
            onSaveTitleEdit();
            return;
          }
          if (isGrouped) {
            setIsSubItemsExpanded(prev => !prev);
            return;
          }
          onOpenEdit();
        }}
        onKeyDown={e => {
          if (e.target !== e.currentTarget || isEditingTitle) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (selectionMode) {
              if (isSelectable) onToggleSelect?.();
            } else if (isGrouped) {
              setIsSubItemsExpanded(prev => !prev);
            } else {
              onOpenEdit();
            }
          }
        }}
        className={`px-3.5 py-3 sm:px-4 sm:py-3.5 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 transition-colors flex items-center justify-between gap-3 text-xs group ${
          isEditingTitle ? '' : 'select-none '
        }${
          selectionMode && !isSelectable ? 'cursor-not-allowed' : 'cursor-pointer'
        }`}
        title={
          selectionMode
            ? isSelectable
              ? isIt
                ? 'Clicca o tocca per selezionare'
                : 'Click or tap to select'
              : isIt
              ? 'Non selezionabile'
              : 'Not selectable'
            : isGrouped
            ? isSubItemsExpanded
              ? t.movements.collapseSubItems
              : t.movements.expandSubItems
            : isIt
            ? 'Clicca per modificare o tieni premuto per selezionare'
            : 'Click to edit or hold to select'
        }
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* Selection Checkbox or Direction / Adjustment Badge */}
          {selectionMode ? (
            <div
              className="w-11 h-11 -m-1 flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <div
                className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${
                  !isSelectable
                    ? 'border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/40'
                    : isSelected
                    ? 'border-zinc-950 dark:border-zinc-100 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-2xs'
                    : 'border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-900'
                }`}
              >
                {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
              </div>
            </div>
          ) : (
            <div
              className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                isBalanceAdjustment
                  ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400'
                  : isSortLater && tx.type === 'expense'
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  : tx.type === 'expense'
                  ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200'
                  : tx.type === 'income'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                  : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400'
              }`}
            >
              {isBalanceAdjustment ? (
                <Scale className="w-4 h-4" />
              ) : isGrouped ? (
                <Layers className="w-4 h-4" />
              ) : tx.type === 'expense' ? (
                <ArrowUpRight className="w-4 h-4" />
              ) : tx.type === 'income' ? (
                <ArrowDownLeft className="w-4 h-4" />
              ) : (
                <ArrowRightLeft className="w-4 h-4" />
              )}
            </div>
          )}

          <div className="min-w-0 flex-1">
            {/* Title Line */}
            <div className="flex items-center gap-2 min-w-0">
              {isEditingTitle && !selectionMode ? (
                <div
                  className="flex items-center gap-1.5 min-w-0 flex-1 max-w-xs"
                  onClick={e => e.stopPropagation()}
                  onKeyDown={e => e.stopPropagation()}
                  onKeyUp={e => e.stopPropagation()}
                >
                  <input
                    type="text"
                    autoFocus
                    value={editingTitleValue}
                    onChange={e => onChangeEditingTitle(e.target.value)}
                    onBlur={onSaveTitleEdit}
                    onKeyDown={handleTitleKeyDown}
                    onClick={e => e.stopPropagation()}
                    placeholder={isIt ? 'Titolo / Descrizione...' : 'Title / Description...'}
                    className="px-2.5 py-1 bg-zinc-50 dark:bg-zinc-800/90 border border-zinc-300 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-300 rounded-xl text-[13.5px] sm:text-sm font-semibold text-zinc-950 dark:text-white focus:outline-none transition-colors w-full min-w-0 shadow-2xs"
                  />
                  <button
                    type="button"
                    onMouseDown={e => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={e => {
                      e.stopPropagation();
                      onSaveTitleEdit();
                    }}
                    className="w-7 h-7 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors shadow-2xs cursor-pointer"
                    title={t.common.save}
                    aria-label={t.common.save}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  </button>
                </div>
              ) : (
                <span
                  onClick={e => {
                    if (selectionMode) return;
                    onStartTitleEdit(e);
                  }}
                  title={
                    selectionMode
                      ? undefined
                      : isIt
                      ? 'Clicca per modificare il titolo'
                      : 'Click to edit title'
                  }
                  className={`font-semibold text-zinc-950 dark:text-zinc-100 text-[13.5px] sm:text-sm truncate leading-snug rounded px-1 -mx-1 transition-colors ${
                    selectionMode
                      ? ''
                      : 'cursor-text hover:underline decoration-dotted decoration-zinc-400 dark:decoration-zinc-500 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80'
                  }`}
                >
                  {renderHighlightedText(
                    tx.note ||
                      (tx.type === 'transfer'
                        ? t.quickLog.transfer
                        : tx.type === 'income'
                        ? t.quickLog.income
                        : isGrouped
                        ? t.movements.groupedExpense
                        : t.quickLog.expense),
                    highlightQuery
                  )}
                </span>
              )}
              {isFutureTx && (
                <span className="px-1.5 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-800/60 font-semibold text-[10px] shrink-0">
                  {t.movements.futureBadge}
                </span>
              )}
              {showDateBadge && (
                <span
                  className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 shrink-0 tabular-nums"
                  title={tx.date}
                >
                  {formatTxShortDate(tx.date)}
                </span>
              )}
            </div>

            {tx.notes && (
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate mt-0.5 max-w-md">
                {renderHighlightedText(tx.notes, highlightQuery)}
              </p>
            )}

            {/* Clean Typographic Metadata Line (Interactive Category & Sub-item Toggle + Unboxed Metadata) */}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
                {tx.type === 'transfer' ? (
                  <>
                    {account &&
                      (() => {
                        const FromAccIcon = getIcon(account.icon, Landmark);
                        return (
                          <FromAccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>
                      {renderHighlightedText(
                        account?.name || tx.fromAccountNameSnapshot || deletedAccountText,
                        highlightQuery
                      )}
                    </span>
                    <span className="text-zinc-400">→</span>
                    {toAccount &&
                      (() => {
                        const ToAccIcon = getIcon(toAccount.icon, Landmark);
                        return (
                          <ToAccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(toAccount, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>
                      {renderHighlightedText(
                        toAccount?.name || tx.toAccountNameSnapshot || deletedAccountText,
                        highlightQuery
                      )}
                    </span>
                  </>
                ) : (
                  <>
                    {account &&
                      (() => {
                        const AccIcon = getIcon(account.icon, Landmark);
                        return (
                          <AccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>
                      {renderHighlightedText(
                        account?.name || tx.fromAccountNameSnapshot || deletedAccountText,
                        highlightQuery
                      )}
                    </span>
                  </>
                )}
              </span>

              {isSharedTx && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 font-medium">
                    {sharedCreatorProfile ? (
                      <MemberAvatar
                        member={sharedCreatorProfile}
                        size="xs"
                        ringClassName="ring-1 ring-white dark:ring-zinc-900"
                      />
                    ) : sharedWithOthers.length > 0 ? (
                      <SharedAvatarStack
                        members={sharedWithOthers}
                        size="xs"
                        max={2}
                        ringClassName="ring-1 ring-white dark:ring-zinc-900"
                      />
                    ) : (
                      <Users className="w-3 h-3 shrink-0" />
                    )}
                    <span>
                      {tx.createdByName
                        ? isIt
                          ? `Condiviso · da ${tx.createdByName}`
                          : `Shared · by ${tx.createdByName}`
                        : t.common.shared}
                    </span>
                  </span>
                </>
              )}

              {tx.type !== 'transfer' && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      if (selectionMode) {
                        if (isSelectable) onToggleSelect?.();
                        return;
                      }
                      if (onOpenCategoryPicker) onOpenCategoryPicker();
                      else onOpenEdit();
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 font-semibold rounded-md transition-colors cursor-pointer ${
                      isBalanceAdjustment
                        ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60'
                        : isSortLater
                        ? 'bg-amber-100/90 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900'
                        : 'bg-zinc-100 dark:bg-zinc-800/90 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200'
                    }`}
                    title={
                      onOpenCategoryPicker
                        ? isIt
                          ? 'Tocca per cambiare categoria'
                          : 'Tap to change category'
                        : isIt
                        ? 'Tocca per modificare i dettagli'
                        : 'Tap to edit details'
                    }
                  >
                    <CatIcon className="w-3 h-3 shrink-0" style={{ color: mainCategoryColor }} />
                    <span>{renderHighlightedText(resolvedCategoryName, highlightQuery)}</span>
                    {resolvedSubcategoryName && (
                      <>
                        <span className="text-zinc-400 dark:text-zinc-500">›</span>
                        <span className="text-zinc-950 dark:text-zinc-100">
                          {renderHighlightedText(resolvedSubcategoryName, highlightQuery)}
                        </span>
                      </>
                    )}
                    <ChevronDown className="w-2.5 h-2.5 opacity-60" />
                  </button>
                </>
              )}

              {isGrouped && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setIsSubItemsExpanded(prev => !prev);
                    }}
                    aria-expanded={isSubItemsExpanded}
                    aria-label={
                      isSubItemsExpanded
                        ? t.movements.collapseSubItems
                        : t.movements.expandSubItems
                    }
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-semibold transition-colors cursor-pointer"
                  >
                    <Layers className="w-3 h-3 shrink-0" />
                    <span className="tabular-nums">
                      {subItems.length}{' '}
                      {subItems.length === 1
                        ? t.movements.subItemSingular
                        : t.movements.subItemPlural}
                    </span>
                    <ChevronDown
                      className={`w-2.5 h-2.5 transition-transform duration-150 ${
                        isSubItemsExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </>
              )}

              {renderedTags.map(tagText => {
                const matchedTag =
                  allTags.find(tg => tg.name.toLowerCase() === tagText.toLowerCase()) ||
                  (tx.tagSnapshots
                    ? Object.values(tx.tagSnapshots).find(
                        snap => snap.name.toLowerCase() === tagText.toLowerCase()
                      )
                    : undefined);
                return (
                  <React.Fragment key={tagText}>
                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        if (selectionMode) {
                          if (isSelectable) onToggleSelect?.();
                          return;
                        }
                        if (onOpenTagPicker) onOpenTagPicker();
                        else onOpenEdit();
                      }}
                      title={
                        onOpenTagPicker
                          ? isIt
                            ? 'Tocca per cambiare tag'
                            : 'Tap to change tags'
                          : isIt
                          ? 'Tocca per modificare i dettagli'
                          : 'Tap to edit details'
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/45 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-900 dark:text-indigo-200 border border-indigo-200/80 dark:border-indigo-800/60 font-semibold shadow-2xs transition-colors cursor-pointer"
                    >
                      <EmojiGlyph emoji={matchedTag?.emoji} fallback="🏷️" />
                      <span>
                        #
                        {renderHighlightedText(
                          tagText.replace(/^#+/, ''),
                          normalizedSearchNoHash
                        )}
                      </span>
                    </button>
                  </React.Fragment>
                );
              })}

              {personOwedEntries.length === 1 &&
                (() => {
                  const entry = personOwedEntries[0];
                  const resolvedPerson =
                    allPeople.find(p => p.id === entry.personId) || entry.personSnapshot;
                  const personName = resolvedPerson?.name || (isIt ? 'Persona' : 'Person');
                  const isFullAmountOwed =
                    !entry.allSettled &&
                    Math.abs(entry.openAmount - (Number(tx.amount) || 0)) < 0.005;
                  const origOwedStr =
                    !isGrouped &&
                    tx.originalOwedAmount !== undefined &&
                    tx.originalCurrency &&
                    tx.originalCurrency !== txBaseCurr
                      ? ` (${formatCurrency(tx.originalOwedAmount, tx.originalCurrency)})`
                      : '';
                  const handleOwedClick = (e: React.MouseEvent) => {
                    e.stopPropagation();
                    if (selectionMode) {
                      if (isSelectable) onToggleSelect?.();
                      return;
                    }
                    if (onOpenOwedPicker) onOpenOwedPicker();
                    else onOpenEdit();
                  };
                  const owedTitle = onOpenOwedPicker
                    ? isIt
                      ? 'Tocca per modificare quota / persona'
                      : 'Tap to change owed person or amount'
                    : isIt
                    ? 'Tocca per modificare i dettagli'
                    : 'Tap to edit details';
                  return (
                    <>
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                        ·
                      </span>
                      {entry.allSettled ? (
                        <button
                          type="button"
                          onClick={handleOwedClick}
                          title={owedTitle}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-400 border border-zinc-200/80 dark:border-zinc-700/70 font-medium transition-colors cursor-pointer"
                        >
                          <Users className="w-3 h-3 shrink-0 text-zinc-500 dark:text-zinc-400" />
                          <span>
                            {t.movements.settledBadge} ·{' '}
                            {renderHighlightedText(personName, highlightQuery)}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleOwedClick}
                          title={owedTitle}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/55 text-amber-900 dark:text-amber-300 border border-amber-200/90 dark:border-amber-800/60 font-semibold shadow-2xs transition-colors cursor-pointer"
                        >
                          <Users className="w-3 h-3 shrink-0 text-amber-700 dark:text-amber-400" />
                          <span>
                            {renderHighlightedText(personName, highlightQuery)}
                            {!isFullAmountOwed && (
                              <>
                                {' '}
                                {isIt ? 'ti deve' : 'owes'}{' '}
                                <span className="font-mono tabular-nums">
                                  {formatCurrency(entry.openAmount, txBaseCurr)}
                                  {origOwedStr}
                                </span>
                              </>
                            )}
                          </span>
                        </button>
                      )}
                    </>
                  );
                })()}

              {personOwedEntries.length > 1 &&
                (() => {
                  const openSum = personOwedEntries.reduce((s, e) => s + e.openAmount, 0);
                  const allSettled = openSum <= 0;
                  const handleMultiOwedClick = (e: React.MouseEvent) => {
                    e.stopPropagation();
                    if (selectionMode) {
                      if (isSelectable) onToggleSelect?.();
                      return;
                    }
                    if (onOpenOwedPicker) onOpenOwedPicker();
                    else onOpenEdit();
                  };
                  const multiOwedTitle = onOpenOwedPicker
                    ? isIt
                      ? 'Tocca per modificare quote / persone'
                      : 'Tap to change owed splits'
                    : isIt
                    ? 'Tocca per modificare i dettagli'
                    : 'Tap to edit details';
                  return (
                    <>
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                        ·
                      </span>
                      {allSettled ? (
                        <button
                          type="button"
                          onClick={handleMultiOwedClick}
                          title={multiOwedTitle}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-400 border border-zinc-200/80 dark:border-zinc-700/70 font-medium transition-colors cursor-pointer"
                        >
                          <Users className="w-3 h-3 shrink-0 text-zinc-500 dark:text-zinc-400" />
                          <span>
                            {personOwedEntries.length}{' '}
                            {isIt ? 'persone saldate' : 'people settled'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleMultiOwedClick}
                          title={multiOwedTitle}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/55 text-amber-900 dark:text-amber-300 border border-amber-200/90 dark:border-amber-800/60 font-semibold shadow-2xs transition-colors cursor-pointer"
                        >
                          <Users className="w-3 h-3 shrink-0 text-amber-700 dark:text-amber-400" />
                          <span>
                            {personOwedEntries.filter(e => e.openAmount > 0).length}{' '}
                            {isIt ? 'persone devono' : 'people owe'}{' '}
                            <span className="font-mono tabular-nums">
                              {formatCurrency(openSum, txBaseCurr)}
                            </span>
                          </span>
                        </button>
                      )}
                    </>
                  );
                })()}

              {tx.isRateUnconfirmed && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span
                    className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold"
                    title={
                      isIt
                        ? 'Tocca il movimento per confermare il tasso di cambio'
                        : 'Tap movement to confirm exchange rate'
                    }
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>{isIt ? 'Tasso non confermato' : 'Unconfirmed rate'}</span>
                  </span>
                </>
              )}

              {tx.varianceTag === 'unrecovered_discount' && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                    {t.movements.forgivenWriteOffBadge}
                  </span>
                </>
              )}

              {tx.varianceTag === 'repayment_extra' && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    {t.movements.roundUpExtraBadge}
                  </span>
                </>
              )}

              {tx.tags?.includes('debt_repayment') && !tx.varianceTag && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    {t.movements.debtRepaymentBadge}
                  </span>
                </>
              )}

              {isBalanceAdjustment && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span
                    className="text-sky-600 dark:text-sky-400 font-semibold"
                    title={
                      isIt
                        ? 'Escluso dalle statistiche di spesa e entrata'
                        : 'Excluded from spending and income stats'
                    }
                  >
                    {isIt ? 'Escluso dalle statistiche' : 'Excluded from stats'}
                  </span>
                </>
              )}

              {tx.location && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      if (selectionMode) {
                        if (isSelectable) onToggleSelect?.();
                        return;
                      }
                      if (onOpenLocationPicker) onOpenLocationPicker();
                      else onOpenEdit();
                    }}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 -my-0.5 rounded-md text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/45 font-medium max-w-[165px] truncate transition-colors cursor-pointer"
                    title={
                      onOpenLocationPicker
                        ? `${tx.location.address || tx.location.name} · ${
                            isIt ? 'Tocca per cambiare luogo' : 'Tap to change location'
                          }`
                        : tx.location.address || tx.location.name
                    }
                  >
                    <MapPin className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">
                      {renderHighlightedText(
                        tx.location.name === 'Current Location'
                          ? isIt
                            ? 'GPS Dispositivo'
                            : 'Device GPS'
                          : tx.location.name,
                        highlightQuery
                      )}
                    </span>
                  </button>
                </>
              )}

              {(tx.recurringRuleId || tx.tags?.includes('recurring')) && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span
                    className="inline-flex items-center gap-0.5 text-cyan-700 dark:text-cyan-400 font-medium"
                    title={
                      isIt
                        ? 'Registrato automaticamente da programma ricorrente'
                        : 'Auto-posted from recurring schedule'
                    }
                  >
                    <Repeat className="w-2.5 h-2.5 shrink-0" />
                    <span>{t.movements.recurring}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Amount & Actions */}
        {!selectionMode && isTouchDevice ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="text-right">
              <span
                className={`font-mono font-bold text-sm sm:text-[15px] tabular-nums block leading-tight ${
                  isBalanceAdjustment
                    ? 'text-sky-600 dark:text-sky-400'
                    : tx.type === 'expense'
                    ? 'text-zinc-950 dark:text-zinc-100'
                    : tx.type === 'income'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-indigo-600 dark:text-indigo-400'
                }`}
              >
                {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                {formatCurrency(tx.amount, txBaseCurr)}
              </span>
              {tx.originalCurrency && tx.originalCurrency !== txBaseCurr && (
                <span
                  className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5"
                  title={
                    tx.exchangeRate
                      ? `${isIt ? 'Tasso bloccato' : 'Locked rate'}: 1 ${tx.originalCurrency} = ${formatExchangeRate(tx.exchangeRate)} ${txBaseCurr}`
                      : undefined
                  }
                >
                  {formatCurrency(tx.originalAmount ?? tx.amount, tx.originalCurrency)}
                </span>
              )}
              {tx.type === 'transfer' &&
                tx.conversionDifference !== undefined &&
                Math.abs(tx.conversionDifference) > 0.0001 && (
                  <span className="font-mono text-[10.5px] text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5">
                    {isIt ? 'Ric.' : 'Recv'}{' '}
                    {formatCurrency(tx.receivedAmount ?? tx.amount, txBaseCurr)} ·{' '}
                    {isIt ? 'Diff.' : 'Diff'}{' '}
                    {formatCurrency(tx.conversionDifference, txBaseCurr)}
                  </span>
                )}
            </div>

            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onRequestDelete();
              }}
              className="p-2 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors cursor-pointer shrink-0"
              title={isIt ? 'Elimina movimento' : 'Delete movement'}
              aria-label={isIt ? 'Elimina movimento' : 'Delete movement'}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="relative flex items-center justify-end shrink-0">
            <div
              className={`text-right ${
                !selectionMode
                  ? 'transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-x-[62px] group-focus-within:-translate-x-[62px]'
                  : ''
              }`}
            >
              <span
                className={`font-mono font-bold text-sm sm:text-[15px] tabular-nums block leading-tight ${
                  isBalanceAdjustment
                    ? 'text-sky-600 dark:text-sky-400'
                    : tx.type === 'expense'
                    ? 'text-zinc-950 dark:text-zinc-100'
                    : tx.type === 'income'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-indigo-600 dark:text-indigo-400'
                }`}
              >
                {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                {formatCurrency(tx.amount, txBaseCurr)}
              </span>
              {tx.originalCurrency && tx.originalCurrency !== txBaseCurr && (
                <span
                  className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5"
                  title={
                    tx.exchangeRate
                      ? `${isIt ? 'Tasso bloccato' : 'Locked rate'}: 1 ${tx.originalCurrency} = ${formatExchangeRate(tx.exchangeRate)} ${txBaseCurr}`
                      : undefined
                  }
                >
                  {formatCurrency(tx.originalAmount ?? tx.amount, tx.originalCurrency)}
                </span>
              )}
              {tx.type === 'transfer' &&
                tx.conversionDifference !== undefined &&
                Math.abs(tx.conversionDifference) > 0.0001 && (
                  <span className="font-mono text-[10.5px] text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5">
                    {isIt ? 'Ric.' : 'Recv'}{' '}
                    {formatCurrency(tx.receivedAmount ?? tx.amount, txBaseCurr)} ·{' '}
                    {isIt ? 'Diff.' : 'Diff'}{' '}
                    {formatCurrency(tx.conversionDifference, txBaseCurr)}
                  </span>
                )}
            </div>

            {!selectionMode && (
              <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 translate-x-1.5 pointer-events-none group-hover:opacity-100 group-hover:translate-x-0 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:translate-x-0 group-focus-within:pointer-events-auto transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onOpenEdit();
                  }}
                  className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
                  title={
                    isGrouped
                      ? isIt
                        ? 'Modifica spesa multipla'
                        : 'Edit grouped expense'
                      : isIt
                      ? 'Modifica movimento'
                      : 'Edit movement'
                  }
                  aria-label={
                    isGrouped
                      ? isIt
                        ? 'Modifica spesa multipla'
                        : 'Edit grouped expense'
                      : isIt
                      ? 'Modifica movimento'
                      : 'Edit movement'
                  }
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onRequestDelete();
                  }}
                  className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors cursor-pointer"
                  title={isIt ? 'Elimina movimento' : 'Delete movement'}
                  aria-label={isIt ? 'Elimina movimento' : 'Delete movement'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </motion.div>

      {/* Collapsible Sub-items Drawer (collapsed by default) */}
      <AnimatePresence initial={false}>
        {isGrouped && isSubItemsExpanded && (
          <motion.div
            key="subitems-drawer"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={ACCORDION_TRANSITION}
            className="overflow-hidden border-t border-zinc-100 dark:border-zinc-800/70 bg-zinc-50/60 dark:bg-zinc-950/35"
          >
            <div className="pl-12 pr-3.5 sm:pl-16 sm:pr-4 py-2 space-y-1.5">
              {subItems.map((sub, idx) => {
                const subPerson = sub.owedByPersonId
                  ? allPeople.find(p => p.id === sub.owedByPersonId) || sub.owedByPersonSnapshot
                  : undefined;
                const subOwed = getSubItemOwedAmount(sub);
                const subCat =
                  sub.categoryId && sub.categoryId !== tx.categoryId
                    ? allCategories.find(c => c.id === sub.categoryId)
                    : undefined;
                const subCatName = subCat
                  ? getLocalizedCategoryName(subCat.id, subCat.name, language)
                  : sub.categorySnapshot && sub.categoryId && sub.categoryId !== tx.categoryId
                  ? getLocalizedCategoryName(
                      sub.categorySnapshot.id,
                      sub.categorySnapshot.name,
                      language
                    )
                  : undefined;
                const subSubCat =
                  sub.subcategoryId && subCat
                    ? subCat.subcategories?.find(sb => sb.id === sub.subcategoryId)
                    : undefined;
                const subSubCatName = subSubCat
                  ? getLocalizedSubcategoryName(subSubCat.id, subSubCat.name, language)
                  : sub.subcategorySnapshot &&
                    sub.subcategoryId &&
                    sub.subcategoryId !== tx.subcategoryId
                  ? getLocalizedSubcategoryName(
                      sub.subcategorySnapshot.id,
                      sub.subcategorySnapshot.name,
                      language
                    )
                  : undefined;
                const typeColor = getItemTypeColor(sub.itemType, idx);

                return (
                  <div
                    key={sub.id}
                    onClick={() => {
                      if (selectionMode) {
                        if (isSelectable) onToggleSelect?.();
                        return;
                      }
                      onOpenEdit();
                    }}
                    className="py-1 flex items-center justify-between gap-2.5 text-[11.5px] cursor-pointer hover:bg-zinc-100/70 dark:hover:bg-zinc-800/40 rounded-lg px-2 -mx-2 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: sub.itemType ? typeColor : '#a1a1aa' }}
                      />
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate block">
                          {renderHighlightedText(sub.name, highlightQuery)}
                          {sub.quantity && sub.quantity > 1 ? ` ×${sub.quantity}` : ''}
                        </span>
                        {sub.notes && (
                          <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500 truncate block">
                            {renderHighlightedText(sub.notes, highlightQuery)}
                          </span>
                        )}
                        {(sub.itemType || subCatName || sub.owedByPersonId) && (
                          <div className="flex flex-wrap items-center gap-x-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">
                            {sub.itemType && (
                              <span className="font-medium" style={{ color: typeColor }}>
                                {renderHighlightedText(
                                  getLocalizedItemTypeLabel(sub.itemType, language),
                                  highlightQuery
                                )}
                              </span>
                            )}
                            {sub.itemType && (subCatName || sub.owedByPersonId) && (
                              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                                ·
                              </span>
                            )}
                            {subCatName && (
                              <>
                                <span>
                                  {renderHighlightedText(subCatName, highlightQuery)}
                                  {subSubCatName && (
                                    <>
                                      {' › '}
                                      {renderHighlightedText(subSubCatName, highlightQuery)}
                                    </>
                                  )}
                                </span>
                                {sub.owedByPersonId && (
                                  <span
                                    aria-hidden="true"
                                    className="text-zinc-300 dark:text-zinc-600"
                                  >
                                    ·
                                  </span>
                                )}
                              </>
                            )}
                            {sub.owedByPersonId && subOwed > 0 && (() => {
                              const isSubFullOwed =
                                !sub.isSettled &&
                                Math.abs(subOwed - (Number(sub.amount) || 0)) < 0.005;
                              return (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    if (selectionMode) {
                                      if (isSelectable) onToggleSelect?.();
                                      return;
                                    }
                                    if (onOpenOwedPicker) onOpenOwedPicker();
                                    else onOpenEdit();
                                  }}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border transition-colors cursor-pointer ${
                                    sub.isSettled
                                      ? 'bg-zinc-100 dark:bg-zinc-800/80 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 text-zinc-500 dark:text-zinc-400 border-zinc-200/80 dark:border-zinc-700/70 font-medium'
                                      : 'bg-amber-50/90 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/55 text-amber-900 dark:text-amber-300 border-amber-200/90 dark:border-amber-800/60 font-semibold'
                                  }`}
                                >
                                  <Users
                                    className={`w-2.5 h-2.5 shrink-0 ${
                                      sub.isSettled
                                        ? 'text-zinc-500 dark:text-zinc-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                    }`}
                                  />
                                  <span>
                                    {renderHighlightedText(
                                      subPerson?.name || (isIt ? 'Persona' : 'Person'),
                                      highlightQuery
                                    )}
                                    {sub.isSettled
                                      ? ` · ${t.movements.settledBadge}`
                                      : !isSubFullOwed
                                      ? ` ${isIt ? 'ti deve' : 'owes'} ${formatCurrency(subOwed, txBaseCurr)}`
                                      : ''}
                                  </span>
                                </button>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-mono tabular-nums font-semibold text-zinc-700 dark:text-zinc-300">
                        -{formatCurrency(sub.amount, txBaseCurr)}
                      </span>
                      {tx.originalCurrency &&
                        tx.originalCurrency !== txBaseCurr &&
                        sub.originalAmount !== undefined && (
                          <span className="block font-mono tabular-nums text-[10px] text-zinc-400 dark:text-zinc-500">
                            {formatCurrency(sub.originalAmount, tx.originalCurrency)}
                          </span>
                        )}
                    </div>
                  </div>
                );
              })}

              {!selectionMode && isTouchDevice && (
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onOpenEdit();
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white bg-zinc-200/70 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3" />
                    <span>{isIt ? 'Modifica spesa multipla' : 'Edit grouped expense'}</span>
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

