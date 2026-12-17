import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Landmark, Layers, Loader2, Sparkles, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { Transaction, TransactionSubItem } from '../types';
import { getLocalTodayDateString, round2 } from '../utils/format';
import {
  getLocalizedAccountTypeLabel,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
  TRANSLATIONS,
} from '../utils/i18n';
import { getIcon } from '../utils/icons';
import { resolveAccountColor, resolveCategoryColor } from '../utils/colors';
import {
  getItemTypeColor,
  getLocalizedItemTypeLabel,
  inferSubItemType,
  SUBITEM_TYPE_PRESETS,
} from '../utils/itemTypes';
import { consolidateDuplicateSubItems } from '../utils/subItems';
import {
  guessCategoryLocallyForGroupedItems,
  guessTitleLocallyForGroupedItems,
} from '../utils/ledgerTools';
import { requestGroupedCategorySuggestion } from '../services/aiService';
import { CustomSelect, CustomSelectOption } from './CustomSelect';
import { ResponsiveSheet } from './ResponsiveSheet';

interface UniteExpensesModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedTransactions: Transaction[];
  onSuccess?: () => void;
}

export const UniteExpensesModal: React.FC<UniteExpensesModalProps> = ({
  isOpen,
  onClose,
  selectedTransactions,
  onSuccess,
}) => {
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    categoryGroups,
    derivedSharedCategories,
    mainCurrency,
    formatCurrency,
    language,
    uniteTransactionsIntoGroup,
    pushUndoNotice,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const allCategories = useMemo(() => {
    const local = categoryGroups.flatMap(g => g.categories);
    const localIds = new Set(local.map(c => c.id));
    return [...local, ...derivedSharedCategories.filter(c => !localIds.has(c.id))];
  }, [categoryGroups, derivedSharedCategories]);

  const expenseCategories = useMemo(() => {
    const systemIds = new Set([
      'cat-balance-adjustment',
      'cat-repayment-extras',
      'cat-unrecovered-debt',
    ]);
    const fromGroups = categoryGroups
      .filter(g => g.kind !== 'income')
      .flatMap(g => g.categories)
      .filter(c => !systemIds.has(c.id));
    const ids = new Set(fromGroups.map(c => c.id));
    const sharedExp = derivedSharedCategories.filter(
      c => !ids.has(c.id) && c.kind !== 'income' && !systemIds.has(c.id)
    );
    return [...fromGroups, ...sharedExp];
  }, [categoryGroups, derivedSharedCategories]);

  const sortedSelected = useMemo(
    () =>
      [...selectedTransactions].sort((a, b) => {
        const dComp = (b.date || '').localeCompare(a.date || '');
        if (dComp !== 0) return dComp;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      }),
    [selectedTransactions]
  );

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(getLocalTodayDateString());
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('cat-sort-later');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [itemTypesByTxId, setItemTypesByTxId] = useState<Record<string, string>>({});
  const [consolidateDuplicates, setConsolidateDuplicates] = useState(true);
  const [isGuessingTitle, setIsGuessingTitle] = useState(false);
  const [titleGuessedByAi, setTitleGuessedByAi] = useState(false);
  const [isGuessingCategory, setIsGuessingCategory] = useState(false);
  const [categoryGuessedByAi, setCategoryGuessedByAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userEditedTitleRef = useRef(false);
  const userPickedCategoryRef = useRef(false);

  const selectedKey = useMemo(
    () => sortedSelected.map(tx => tx.id).join('|'),
    [sortedSelected]
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[role="listbox"]')) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || sortedSelected.length === 0) {
      setIsGuessingTitle(false);
      setIsGuessingCategory(false);
      return;
    }

    userEditedTitleRef.current = false;
    userPickedCategoryRef.current = false;
    setConsolidateDuplicates(true);
    setTitleGuessedByAi(false);
    setCategoryGuessedByAi(false);

    const accountCounts = new Map<string, number>();
    for (const tx of sortedSelected) {
      accountCounts.set(tx.accountId, (accountCounts.get(tx.accountId) || 0) + 1);
    }
    const dominantAccountId =
      Array.from(accountCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
      sortedSelected[0].accountId;

    const inferredMap: Record<string, string> = {};
    for (const tx of sortedSelected) {
      const inferred = inferSubItemType(tx.note || '');
      if (inferred) inferredMap[tx.id] = inferred;
    }

    type CandidateItem = {
      name: string;
      amount: number;
      itemType?: string;
      quantity?: number;
      date?: string;
      locationName?: string;
    };
    const candidateItems: CandidateItem[] = sortedSelected.flatMap((tx): CandidateItem[] =>
      tx.subItems && tx.subItems.length > 0
        ? tx.subItems.map(sub => ({
            name: sub.name,
            amount: sub.amount,
            itemType: sub.itemType,
            quantity: sub.quantity,
            date: tx.date,
            locationName: tx.location?.name,
          }))
        : [
            {
              name: tx.note || '',
              amount: tx.amount,
              itemType: inferredMap[tx.id],
              date: tx.date,
              locationName: tx.location?.name,
            },
          ]
    );

    const localSuggestedTitle = guessTitleLocallyForGroupedItems({
      transactions: sortedSelected,
      items: candidateItems,
      categories: expenseCategories,
      language,
      fallbackTitle: t.movements.groupedExpense,
    });

    const nonSortLaterCats = Array.from(
      new Set(
        sortedSelected
          .map(tx => tx.categoryId)
          .filter((id): id is string => Boolean(id && id !== 'cat-sort-later'))
      )
    );
    const preferredCatTx = sortedSelected.find(
      tx => tx.categoryId && tx.categoryId !== 'cat-sort-later'
    );
    const hasUniformSpecificCat =
      nonSortLaterCats.length === 1 && Boolean(preferredCatTx?.subcategoryId);

    const localGuess = guessCategoryLocallyForGroupedItems({
      title: localSuggestedTitle,
      items: candidateItems,
      categories: expenseCategories,
    });

    let initialCatId =
      preferredCatTx?.categoryId || sortedSelected[0].categoryId || 'cat-sort-later';
    let initialSubId = preferredCatTx?.subcategoryId || sortedSelected[0].subcategoryId || '';

    if (
      localGuess &&
      (initialCatId === 'cat-sort-later' || nonSortLaterCats.length > 1 || !initialSubId)
    ) {
      initialCatId = localGuess.categoryId;
      initialSubId = localGuess.subcategoryId || '';
    }

    setTitle(localSuggestedTitle);
    setDate(sortedSelected[0].date || getLocalTodayDateString());
    setAccountId(dominantAccountId);
    setCategoryId(initialCatId);
    setSubcategoryId(initialSubId);
    setItemTypesByTxId(inferredMap);
    setError(null);

    if (expenseCategories.length === 0) {
      setIsGuessingTitle(false);
      setIsGuessingCategory(false);
      return;
    }

    const controller = new AbortController();
    setIsGuessingTitle(true);
    if (!hasUniformSpecificCat) {
      setIsGuessingCategory(true);
    }

    const localizedCats = expenseCategories.map(c => ({
      id: c.id,
      name: getLocalizedCategoryName(c.id, c.name, language),
      kind: c.kind,
      subcategories:
        c.subcategories?.map(sc => ({
          id: sc.id,
          name: getLocalizedSubcategoryName(sc.id, sc.name, language),
        })) || [],
    }));

    const uniqueLocations = Array.from(
      new Set(
        sortedSelected
          .map(tx => tx.location?.name?.trim())
          .filter((n): n is string => Boolean(n))
      )
    );

    const uniqueTags = Array.from(
      new Set(
        sortedSelected
          .flatMap(tx => tx.tags || [])
          .filter((tg): tg is string => Boolean(tg && !tg.startsWith('debt_')))
      )
    );

    requestGroupedCategorySuggestion(
      {
        title: localSuggestedTitle,
        language,
        locations: uniqueLocations,
        tags: uniqueTags,
        items: candidateItems.slice(0, 40).map(item => ({
          name: item.name,
          amount: item.amount,
          itemType: item.itemType,
          date: item.date,
          locationName: item.locationName,
        })),
        categories: localizedCats,
      },
      controller.signal
    )
      .then(suggestion => {
        if (controller.signal.aborted) return;

        if (!userEditedTitleRef.current && suggestion?.title?.trim()) {
          setTitle(suggestion.title.trim());
          setTitleGuessedByAi(true);
        }

        if (!hasUniformSpecificCat && !userPickedCategoryRef.current && suggestion?.categoryId) {
          const matchedCat = expenseCategories.find(c => c.id === suggestion.categoryId);
          if (matchedCat) {
            const matchedSub =
              suggestion.subcategoryId &&
              matchedCat.subcategories?.some(sc => sc.id === suggestion.subcategoryId)
                ? suggestion.subcategoryId
                : '';
            setCategoryId(matchedCat.id);
            setSubcategoryId(matchedSub);
            setCategoryGuessedByAi(true);
          }
        }
      })
      .catch(() => {
        // Fallback already populated locally
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsGuessingTitle(false);
          setIsGuessingCategory(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [isOpen, selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const distinctAccounts = useMemo(
    () => Array.from(new Set(sortedSelected.map(tx => tx.accountId))),
    [sortedSelected]
  );

  const distinctCurrencies = useMemo(
    () =>
      Array.from(
        new Set(sortedSelected.map(tx => (tx.originalCurrency || tx.mainCurrency || mainCurrency).toUpperCase()))
      ),
    [sortedSelected, mainCurrency]
  );

  const totalAmount = useMemo(
    () => round2(sortedSelected.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0)),
    [sortedSelected]
  );

  const rawItemsForPreview = useMemo<TransactionSubItem[]>(
    () =>
      sortedSelected.flatMap((tx): TransactionSubItem[] =>
        tx.subItems && tx.subItems.length > 0
          ? tx.subItems.map((sub, idx) => ({
              id: sub.id || `${tx.id}-sub-${idx}`,
              name: sub.name || tx.note || t.quickLog.expense,
              amount: Number(sub.amount) || 0,
              originalAmount: sub.originalAmount,
              itemType: sub.itemType,
              categoryId: sub.categoryId,
              subcategoryId: sub.subcategoryId,
              owedByPersonId: sub.owedByPersonId,
              owedAmount: sub.owedAmount,
              originalOwedAmount: sub.originalOwedAmount,
              isSettled: sub.isSettled,
              settledAt: sub.settledAt,
              settledRepaymentId: sub.settledRepaymentId,
              quantity: sub.quantity,
            }))
          : [
              {
                id: `unite-${tx.id}`,
                name: (tx.note || '').trim() || t.quickLog.expense,
                amount: Number(tx.amount) || 0,
                originalAmount: tx.originalAmount,
                itemType: itemTypesByTxId[tx.id] || undefined,
                categoryId: tx.categoryId,
                subcategoryId: tx.subcategoryId,
                owedByPersonId: tx.owedByPersonId,
                owedAmount: tx.owedAmount,
                originalOwedAmount: tx.originalOwedAmount,
                isSettled: tx.isSettled,
                settledAt: tx.settledAt,
                settledRepaymentId: tx.settledRepaymentId,
                quantity: undefined,
              },
            ]
      ),
    [sortedSelected, itemTypesByTxId, t.quickLog.expense]
  );

  const consolidatedPreview = useMemo(
    () => (consolidateDuplicates ? consolidateDuplicateSubItems(rawItemsForPreview) : rawItemsForPreview),
    [rawItemsForPreview, consolidateDuplicates]
  );

  const totalSubItemsResult = consolidatedPreview.length;
  const mergedDuplicatesSavedCount = Math.max(
    0,
    rawItemsForPreview.length - consolidatedPreview.length
  );

  const activeCategory = allCategories.find(c => c.id === categoryId);
  const availableSubcategories = activeCategory?.subcategories || [];

  const accountOptions = useMemo<CustomSelectOption[]>(
    () =>
      accounts
        .filter(a => !a.isArchived || a.id === accountId)
        .map(acc => {
          const AccIcon = getIcon(acc.icon, Landmark);
          return {
            value: acc.id,
            label: acc.name,
            subtitle: getLocalizedAccountTypeLabel(acc.type, language),
            icon: (
              <AccIcon
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: resolveAccountColor(acc, resolvedTheme === 'dark') }}
              />
            ),
          };
        }),
    [accounts, accountId, language, resolvedTheme]
  );

  const categoryOptions = useMemo<CustomSelectOption[]>(
    () =>
      expenseCategories.map(cat => {
        const CatIcon = getIcon(cat.icon);
        return {
          value: cat.id,
          label: getLocalizedCategoryName(cat.id, cat.name, language),
          icon: (
            <CatIcon
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: resolveCategoryColor(cat) }}
            />
          ),
        };
      }),
    [expenseCategories, language]
  );

  const subcategoryOptions = useMemo<CustomSelectOption[]>(
    () => [
      {
        value: '',
        label: isIt ? 'Nessuna sottocategoria' : 'No subcategory',
      },
      ...availableSubcategories.map(sub => ({
        value: sub.id,
        label: getLocalizedSubcategoryName(sub.id, sub.name, language),
        colorDot: resolveCategoryColor(activeCategory, sub.id),
      })),
    ],
    [availableSubcategories, activeCategory, language, isIt]
  );

  const itemTypeOptions = useMemo<CustomSelectOption[]>(
    () => [
      {
        value: '',
        label: isIt ? 'Nessun tipo' : 'No type',
      },
      ...SUBITEM_TYPE_PRESETS.map((preset, idx) => ({
        value: preset.id,
        label: getLocalizedItemTypeLabel(preset.id, language),
        colorDot: getItemTypeColor(preset.id, idx),
      })),
    ],
    [language, isIt]
  );

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError(isIt ? 'Inserisci un titolo per la spesa multipla.' : 'Enter a title for the grouped expense.');
      return;
    }
    if (!accountId) {
      setError(isIt ? 'Seleziona un conto.' : 'Select an account.');
      return;
    }

    const res = uniteTransactionsIntoGroup({
      transactionIds: sortedSelected.map(tx => tx.id),
      title: trimmedTitle,
      date,
      accountId,
      categoryId: categoryId || 'cat-sort-later',
      subcategoryId: subcategoryId || undefined,
      itemTypesByTxId,
      consolidateDuplicates,
    });

    if (!res.success) {
      setError(
        res.error ||
          (isIt ? 'Impossibile unire questi movimenti.' : 'Could not unite these transactions.')
      );
      return;
    }

    if (res.groupedTransaction && res.sourceSnapshots && res.sourceSnapshots.length > 0) {
      pushUndoNotice({
        kind: 'unite',
        count: res.sourceSnapshots.length,
        title: trimmedTitle,
        snapshot: {
          restoreTxs: res.sourceSnapshots,
          removeIds: [res.groupedTransaction.id],
        },
      });
    }

    onSuccess?.();
    onClose();
  };

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-[95]"
      maxWidthClass="sm:max-w-lg"
      cardClassName="text-xs"
    >
      <form onSubmit={handleConfirm} className="flex flex-col max-h-[85dvh] sm:max-h-[82vh] min-h-0 flex-1">
        {/* Sticky Header */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-zinc-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-zinc-950 dark:text-white truncate">
                {t.movements.uniteModalTitle}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                {t.movements.uniteModalSubtitle.replace('{count}', String(sortedSelected.length))}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label={t.common.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 pt-3 sm:p-6 overflow-y-auto overflow-x-hidden space-y-4 flex-1 min-h-0">
          {error && (
            <div role="alert" className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs font-medium">
              {error}
            </div>
          )}

          {(distinctAccounts.length > 1 || distinctCurrencies.length > 1) && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {distinctAccounts.length > 1
                  ? isIt
                    ? 'I movimenti selezionati appartengono a conti diversi: la spesa multipla risultante verrà spostata sul conto scelto sotto.'
                    : 'Selected expenses span multiple accounts: the resulting grouped expense will be consolidated onto the account selected below.'
                  : isIt
                  ? 'Valute diverse rilevate: gli importi delle sotto-voci verranno convertiti nella valuta principale.'
                  : 'Mixed currencies detected: sub-item amounts will use their converted main-currency totals.'}
              </span>
            </div>
          )}

          {/* Title & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                  {isIt ? 'Titolo' : 'Title'}
                </label>
                {isGuessingTitle ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    {isIt ? 'Suggerimento…' : 'Suggesting…'}
                  </span>
                ) : titleGuessedByAi ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                    <Sparkles className="w-2.5 h-2.5" />
                    {isIt ? 'Suggerito' : 'Suggested'}
                  </span>
                ) : null}
              </div>
              <input
                type="text"
                value={title}
                onChange={e => {
                  userEditedTitleRef.current = true;
                  setTitleGuessedByAi(false);
                  setIsGuessingTitle(false);
                  setTitle(e.target.value);
                }}
                placeholder={isIt ? 'Es. Spesa veloce da Esselunga' : 'e.g. Quick shopping run at Tesco'}
                className="w-full h-10 px-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-950 dark:text-white focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
              />
            </div>

            <div className="min-w-0">
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                {t.common.date}
              </label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-700 text-xs font-mono text-zinc-950 dark:text-white focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
              />
            </div>
          </div>

          {/* Account & Parent Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="min-w-0">
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                {t.common.account}
              </label>
              <CustomSelect
                value={accountId}
                onChange={setAccountId}
                ariaLabel={t.common.account}
                options={accountOptions}
                triggerClassName="h-10"
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                  {t.common.category}
                </label>
                {isGuessingCategory ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    {isIt ? 'Analisi…' : 'Guessing…'}
                  </span>
                ) : categoryGuessedByAi ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                    <Sparkles className="w-2.5 h-2.5" />
                    {isIt ? 'Suggerita' : 'Suggested'}
                  </span>
                ) : null}
              </div>
              <CustomSelect
                value={categoryId}
                onChange={nextCatId => {
                  userPickedCategoryRef.current = true;
                  setCategoryGuessedByAi(false);
                  setIsGuessingCategory(false);
                  setCategoryId(nextCatId);
                  setSubcategoryId('');
                }}
                ariaLabel={t.common.category}
                options={categoryOptions}
                triggerClassName="h-10"
              />
            </div>
          </div>

          {availableSubcategories.length > 0 && (
            <div className="min-w-0">
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                {t.common.subcategory}
              </label>
              <CustomSelect
                value={subcategoryId}
                onChange={nextSubId => {
                  userPickedCategoryRef.current = true;
                  setSubcategoryId(nextSubId);
                }}
                ariaLabel={t.common.subcategory}
                options={subcategoryOptions}
                triggerClassName="h-10"
              />
            </div>
          )}

          {/* Consolidate identical products toggle */}
          {rawItemsForPreview.length > 1 && (
            <label className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 cursor-pointer">
              <div className="min-w-0">
                <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {isIt ? 'Unisci prodotti identici (×2)' : 'Merge identical items (×2)'}
                </span>
                <span className="block text-[10.5px] text-zinc-500 dark:text-zinc-400">
                  {mergedDuplicatesSavedCount > 0 && consolidateDuplicates
                    ? isIt
                      ? `${rawItemsForPreview.length} righe → ${totalSubItemsResult} voci unite`
                      : `${rawItemsForPreview.length} rows → ${totalSubItemsResult} merged items`
                    : isIt
                    ? 'Raggruppa automaticamente prodotti uguali con quantità e totale combinato.'
                    : 'Automatically combines repeated identical items with quantity & total.'}
                </span>
              </div>
              <input
                type="checkbox"
                checked={consolidateDuplicates}
                onChange={e => setConsolidateDuplicates(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer"
              />
            </label>
          )}

          {/* Items Preview + Optional Type Tag */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                {t.movements.subItemsTitle} ({totalSubItemsResult})
              </span>
              <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500">
                {isIt ? 'Tag Tipo opzionale' : 'Optional Type tag'}
              </span>
            </div>

            {consolidateDuplicates && consolidatedPreview.some(item => (item.quantity ?? 1) > 1) && (
              <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                {consolidatedPreview
                  .filter(item => (item.quantity ?? 1) > 1)
                  .map(item => (
                    <span
                      key={item.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-medium"
                    >
                      <span className="font-mono font-bold">×{item.quantity}</span>
                      <span className="truncate max-w-[140px]">{item.name}</span>
                      <span className="font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {formatCurrency(item.amount, mainCurrency)}
                      </span>
                    </span>
                  ))}
              </div>
            )}

            <div className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800 overflow-hidden bg-zinc-50/40 dark:bg-zinc-950/30">
              {sortedSelected.map(tx => {
                const cat = allCategories.find(c => c.id === tx.categoryId);
                const CatIcon = cat ? getIcon(cat.icon) : Layers;
                const catColor = resolveCategoryColor(cat);
                const isAlreadyGrouped = Boolean(tx.subItems && tx.subItems.length > 0);
                const currentType = itemTypesByTxId[tx.id] || '';
                return (
                  <div
                    key={tx.id}
                    className="px-3 py-2.5 flex items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <CatIcon className="w-3.5 h-3.5 shrink-0" style={{ color: catColor }} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {tx.note || t.quickLog.expense}
                        </p>
                        <p className="text-[10.5px] text-zinc-400 dark:text-zinc-500 truncate">
                          {tx.date}
                          {isAlreadyGrouped
                            ? ` · ${tx.subItems!.length} ${
                                tx.subItems!.length === 1
                                  ? t.movements.subItemSingular
                                  : t.movements.subItemPlural
                              }`
                            : ''}
                        </p>
                      </div>
                    </div>

                    {!isAlreadyGrouped && (
                      <div className="w-[122px] sm:w-[134px] shrink-0">
                        <CustomSelect
                          size="compact"
                          surface="card"
                          align="right"
                          value={currentType}
                          onChange={nextType =>
                            setItemTypesByTxId(prev => ({
                              ...prev,
                              [tx.id]: nextType,
                            }))
                          }
                          ariaLabel={`${t.movements.itemTypeLabel} — ${tx.note || ''}`}
                          options={itemTypeOptions}
                        />
                      </div>
                    )}

                    <span className="font-mono font-bold tabular-nums text-zinc-900 dark:text-zinc-100 shrink-0 min-w-[3.75rem] text-right">
                      {formatCurrency(tx.amount, tx.mainCurrency || mainCurrency)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 flex items-center justify-between gap-3 shrink-0">
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              {t.common.total}
            </span>
            <span className="font-mono font-bold text-sm tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(totalAmount, mainCurrency)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{t.movements.uniteIntoGroup}</span>
            </button>
          </div>
        </div>
      </form>
    </ResponsiveSheet>
  );
};
