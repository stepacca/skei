import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  FileText,
  Landmark,
  Layers,
  MapPin,
  Tag as TagIcon,
  Users,
  X,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { Transaction, TransactionLocation } from '../types';
import { resolveAccountColor, resolveCategoryColor } from '../utils/colors';
import { getLocalTodayDateString, round2 } from '../utils/format';
import {
  getLocalizedAccountTypeLabel,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
  TRANSLATIONS,
} from '../utils/i18n';
import { getIcon } from '../utils/icons';
import {
  isTransactionNoteAutoManaged,
  resolveAutoTransactionNote,
} from '../utils/transactionNaming';
import { CustomSelect, CustomSelectOption } from './CustomSelect';
import { EmojiGlyph } from './EmojiGlyph';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';
import { TransactionMapEditor } from './TransactionMapEditor';

const INTERNAL_SYSTEM_TAGS = new Set([
  'debt_repayment',
  'repayment_extra',
  'unrecovered_discount',
  'balance_adjustment',
  'recurring',
]);

interface BatchEditTransactionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedTransactions: Transaction[];
  onSuccess?: () => void;
  zIndexClass?: string;
}

export const BatchEditTransactionsModal: React.FC<BatchEditTransactionsModalProps> = ({
  isOpen,
  onClose,
  selectedTransactions,
  onSuccess,
  zIndexClass = 'z-[95]',
}) => {
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    categoryGroups,
    derivedSharedCategories,
    people,
    derivedSharedPeople,
    tags,
    derivedSharedTags,
    sharedTagMembers,
    sharedPersonMembers,
    batchUpdateTransactions,
    pushUndoNotice,
    mainCurrency,
    formatCurrency,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';
  const count = selectedTransactions.length;

  const selectedKey = useMemo(
    () => selectedTransactions.map(tx => tx.id).sort().join('|'),
    [selectedTransactions]
  );

  const hasTransfers = useMemo(
    () => selectedTransactions.some(tx => tx.type === 'transfer'),
    [selectedTransactions]
  );
  const allTransfers = useMemo(
    () => count > 0 && selectedTransactions.every(tx => tx.type === 'transfer'),
    [count, selectedTransactions]
  );
  const hasExpense = useMemo(
    () => selectedTransactions.some(tx => tx.type === 'expense'),
    [selectedTransactions]
  );
  const hasIncome = useMemo(
    () => selectedTransactions.some(tx => tx.type === 'income'),
    [selectedTransactions]
  );
  const allExpenses = useMemo(
    () => count > 0 && selectedTransactions.every(tx => tx.type === 'expense'),
    [count, selectedTransactions]
  );
  const allIncomes = useMemo(
    () => count > 0 && selectedTransactions.every(tx => tx.type === 'income'),
    [count, selectedTransactions]
  );
  const hasSettledDebt = useMemo(
    () =>
      selectedTransactions.some(
        tx => Boolean(tx.isSettled || tx.subItems?.some(s => s.isSettled))
      ),
    [selectedTransactions]
  );

  const canEditCategory = allExpenses || allIncomes;
  const canEditTags = allExpenses;
  const canEditOwed = allExpenses && !hasSettledDebt;

  // Opt-in toggles so untouched fields stay intact per transaction
  const [applyDate, setApplyDate] = useState(false);
  const [applyAccount, setApplyAccount] = useState(false);
  const [applyToAccount, setApplyToAccount] = useState(false);
  const [applyCategory, setApplyCategory] = useState(false);
  const [applyTags, setApplyTags] = useState(false);
  const [applyOwed, setApplyOwed] = useState(false);
  const [applyLocation, setApplyLocation] = useState(false);
  const [applyNotes, setApplyNotes] = useState(false);

  // Field values
  const [date, setDate] = useState(getLocalTodayDateString());
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('cat-sort-later');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [owedPersonId, setOwedPersonId] = useState('');
  const [location, setLocation] = useState<TransactionLocation | undefined>(undefined);
  const [notes, setNotes] = useState('');

  const allCategories = useMemo(() => {
    const local = categoryGroups.flatMap(g => g.categories);
    const localIds = new Set(local.map(c => c.id));
    return [...local, ...derivedSharedCategories.filter(c => !localIds.has(c.id))];
  }, [categoryGroups, derivedSharedCategories]);

  const applicableCategories = useMemo(() => {
    const systemIds = new Set([
      'cat-balance-adjustment',
      'cat-repayment-extras',
      'cat-unrecovered-debt',
    ]);
    if (allIncomes) {
      const fromGroups = categoryGroups
        .filter(g => g.kind === 'income')
        .flatMap(g => g.categories)
        .filter(c => !systemIds.has(c.id));
      const ids = new Set(fromGroups.map(c => c.id));
      const sharedInc = derivedSharedCategories.filter(
        c => !ids.has(c.id) && c.kind === 'income' && !systemIds.has(c.id)
      );
      return [...fromGroups, ...sharedInc];
    }
    const fromGroups = categoryGroups
      .filter(g => g.kind !== 'income')
      .flatMap(g => g.categories)
      .filter(c => !systemIds.has(c.id));
    const ids = new Set(fromGroups.map(c => c.id));
    const sharedExp = derivedSharedCategories.filter(
      c => !ids.has(c.id) && c.kind !== 'income' && !systemIds.has(c.id)
    );
    return [...fromGroups, ...sharedExp];
  }, [allIncomes, categoryGroups, derivedSharedCategories]);

  const allMergedTags = useMemo(() => {
    const map = new Map<string, (typeof tags)[number]>();
    for (const tg of tags) {
      map.set(tg.name.trim().toLowerCase(), tg);
    }
    for (const tg of derivedSharedTags) {
      const key = tg.name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, tg);
    }
    return Array.from(map.values())
      .filter(tg => !tg.isArchived)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [tags, derivedSharedTags]);

  const allActivePeople = useMemo(() => {
    const map = new Map<string, (typeof people)[number]>();
    for (const p of people) {
      if (!p.isArchived) map.set(p.id, p);
    }
    for (const p of derivedSharedPeople) {
      if (!p.isArchived && !map.has(p.id)) map.set(p.id, p);
    }
    return Array.from(map.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [people, derivedSharedPeople]);

  // Reset form defaults cleanly on open
  useEffect(() => {
    if (!isOpen || selectedTransactions.length === 0) return;

    setApplyDate(false);
    setApplyAccount(false);
    setApplyToAccount(false);
    setApplyCategory(false);
    setApplyTags(false);
    setApplyOwed(false);
    setApplyLocation(false);
    setApplyNotes(false);

    const dominantAcc = (() => {
      const counts = new Map<string, number>();
      for (const tx of selectedTransactions) {
        counts.set(tx.accountId, (counts.get(tx.accountId) || 0) + 1);
      }
      return (
        Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
        accounts.find(a => !a.isArchived)?.id ||
        ''
      );
    })();

    const dominantToAcc = (() => {
      const transferTxs = selectedTransactions.filter(tx => tx.type === 'transfer' && tx.toAccountId);
      if (transferTxs.length > 0 && transferTxs[0].toAccountId) {
        return transferTxs[0].toAccountId;
      }
      return accounts.find(a => !a.isArchived && a.id !== dominantAcc)?.id || '';
    })();

    const distinctCatIds = Array.from(
      new Set(selectedTransactions.map(tx => tx.categoryId).filter(Boolean))
    );
    const firstValidCat =
      distinctCatIds.length === 1 &&
      applicableCategories.some(c => c.id === distinctCatIds[0])
        ? distinctCatIds[0]!
        : applicableCategories[0]?.id || 'cat-sort-later';

    const distinctSubIds = Array.from(
      new Set(selectedTransactions.map(tx => tx.subcategoryId).filter(Boolean))
    );
    const matchingCat = applicableCategories.find(c => c.id === firstValidCat);
    const firstValidSub =
      distinctCatIds.length === 1 &&
      distinctSubIds.length === 1 &&
      matchingCat?.subcategories?.some(s => s.id === distinctSubIds[0])
        ? distinctSubIds[0]!
        : '';

    const sortedDates = selectedTransactions
      .map(tx => tx.date)
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a));

    setDate(sortedDates[0] || getLocalTodayDateString());
    setAccountId(dominantAcc);
    setToAccountId(dominantToAcc);
    setCategoryId(firstValidCat);
    setSubcategoryId(firstValidSub);
    setSelectedTags([]);
    setOwedPersonId('');
    setLocation(undefined);
    setNotes('');
  }, [isOpen, selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps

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
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const activeCategory = applicableCategories.find(c => c.id === categoryId);
  const availableSubcategories = activeCategory?.subcategories || [];

  const accountOptions = useMemo<CustomSelectOption[]>(
    () =>
      accounts
        .filter(a => !a.isArchived || a.id === accountId || a.id === toAccountId)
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
    [accounts, accountId, toAccountId, language, resolvedTheme]
  );

  const categoryOptions = useMemo<CustomSelectOption[]>(
    () =>
      applicableCategories.map(cat => {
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
    [applicableCategories, language]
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

  const peopleOptions = useMemo<CustomSelectOption[]>(
    () => [
      {
        value: '',
        label: isIt ? 'Nessuno (rimuovi quota)' : 'No one (clear split)',
      },
      ...allActivePeople.map(p => ({
        value: p.id,
        label: p.name,
        icon: <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />,
      })),
    ],
    [allActivePeople, isIt]
  );

  const toggleTag = (tagName: string) => {
    const cleanLower = tagName.trim().toLowerCase();
    setSelectedTags(prev => {
      const exists = prev.some(item => item.trim().toLowerCase() === cleanLower);
      if (exists) {
        return prev.filter(item => item.trim().toLowerCase() !== cleanLower);
      }
      return [...prev, tagName];
    });
  };

  // Validate transfer account conflicts
  const transferConflictError = useMemo(() => {
    if (!applyAccount && !applyToAccount) return null;
    for (const tx of selectedTransactions) {
      if (tx.type !== 'transfer') continue;
      const effectiveFrom = applyAccount ? accountId : tx.accountId;
      const effectiveTo = applyToAccount && allTransfers ? toAccountId : tx.toAccountId;
      if (effectiveFrom && effectiveTo && effectiveFrom === effectiveTo) {
        return isIt
          ? 'Il conto di origine e destinazione di un trasferimento non possono coincidere.'
          : 'A transfer cannot use the same source and destination account.';
      }
    }
    return null;
  }, [applyAccount, applyToAccount, accountId, toAccountId, selectedTransactions, allTransfers, isIt]);

  const activeFieldCount =
    (applyDate ? 1 : 0) +
    (applyAccount ? 1 : 0) +
    (applyToAccount && allTransfers ? 1 : 0) +
    (applyCategory && canEditCategory ? 1 : 0) +
    (applyTags && canEditTags ? 1 : 0) +
    (applyOwed && canEditOwed ? 1 : 0) +
    (applyLocation ? 1 : 0) +
    (applyNotes ? 1 : 0);

  const isSubmitDisabled =
    activeFieldCount === 0 ||
    (applyDate && !date) ||
    (applyAccount && !accountId) ||
    (applyToAccount && allTransfers && !toAccountId) ||
    Boolean(transferConflictError);

  const totalAmount = useMemo(
    () =>
      round2(
        selectedTransactions.reduce(
          (sum, tx) => sum + (Number(tx.amount) || 0),
          0
        )
      ),
    [selectedTransactions]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitDisabled || selectedTransactions.length === 0) return;

    const targetCategoryObj =
      applyCategory && canEditCategory
        ? allCategories.find(c => c.id === categoryId) || null
        : null;
    const targetSubObj =
      targetCategoryObj && subcategoryId
        ? targetCategoryObj.subcategories?.find(s => s.id === subcategoryId) || null
        : null;
    const targetParentGroup =
      targetCategoryObj
        ? categoryGroups.find(g => g.categories.some(c => c.id === targetCategoryObj.id))
        : undefined;

    const legacyTagMatch =
      applyTags && canEditTags
        ? allMergedTags.find(tg =>
            selectedTags.some(
              s => s.trim().toLowerCase() === tg.name.trim().toLowerCase()
            )
          )
        : undefined;

    const updates: Array<{ id: string; partial: Partial<Transaction> }> =
      selectedTransactions.map(tx => {
        const partial: Partial<Transaction> = {};

        if (applyDate) {
          partial.date = date;
        }
        if (applyAccount) {
          partial.accountId = accountId;
        }
        if (applyToAccount && allTransfers && tx.type === 'transfer') {
          partial.toAccountId = toAccountId;
        }
        if (applyCategory && canEditCategory) {
          partial.categoryId = categoryId;
          partial.subcategoryId = subcategoryId || undefined;
          partial.groupId = targetParentGroup?.id;
        }
        if (applyTags && canEditTags && tx.type === 'expense') {
          const preservedSystemTags = (tx.tags || []).filter(tg =>
            INTERNAL_SYSTEM_TAGS.has(tg)
          );
          const nextTags = Array.from(new Set([...preservedSystemTags, ...selectedTags]));
          partial.tags = nextTags;
          partial.occasionGroupId = legacyTagMatch?.id;
        }
        if (applyOwed && canEditOwed && tx.type === 'expense') {
          if (owedPersonId) {
            const fullMain = round2(Number(tx.amount) || 0);
            const hasForeign = Boolean(
              tx.originalCurrency &&
                tx.originalCurrency !== (tx.mainCurrency || mainCurrency) &&
                typeof tx.originalAmount === 'number'
            );
            partial.owedByPersonId = owedPersonId;
            partial.owedAmount = fullMain;
            partial.originalOwedAmount = hasForeign
              ? round2(Number(tx.originalAmount) || 0)
              : undefined;
            partial.isSettled = false;
            partial.settledAt = undefined;
            partial.settledRepaymentId = undefined;
          } else {
            partial.owedByPersonId = undefined;
            partial.owedAmount = undefined;
            partial.originalOwedAmount = undefined;
            partial.isSettled = undefined;
            partial.settledAt = undefined;
            partial.settledRepaymentId = undefined;
            partial.owedByPersonSnapshot = undefined;
          }
          // Ensure grouped subItems don't keep stale per-item debts if batch-overwriting owed person
          if (tx.subItems && tx.subItems.length > 0) {
            partial.subItems = tx.subItems.map(sub => ({
              ...sub,
              owedByPersonId: undefined,
              owedAmount: undefined,
              originalOwedAmount: undefined,
              isSettled: undefined,
              settledAt: undefined,
              settledRepaymentId: undefined,
              owedByPersonSnapshot: undefined,
            }));
          }
        }
        if (applyLocation) {
          partial.location = location || undefined;
        }
        if (applyNotes) {
          partial.notes = notes.trim() || undefined;
        }

        // Preserve smart auto-generated title if category or location changed on an auto-managed row
        if (
          (applyCategory && canEditCategory) ||
          applyLocation
        ) {
          const prevCat = allCategories.find(c => c.id === tx.categoryId) || null;
          const prevSub =
            prevCat?.subcategories?.find(s => s.id === tx.subcategoryId) || null;
          const isAuto = isTransactionNoteAutoManaged({
            tx,
            category: prevCat,
            subcategory: prevSub,
          });
          if (isAuto) {
            const effectiveCat =
              applyCategory && canEditCategory ? targetCategoryObj : prevCat;
            const effectiveSub =
              applyCategory && canEditCategory ? targetSubObj : prevSub;
            const effectiveLoc = applyLocation ? location : tx.location;
            const nextAutoNote = resolveAutoTransactionNote({
              type: tx.type,
              location: effectiveLoc,
              category: effectiveCat,
              subcategory: effectiveSub,
            });
            if (nextAutoNote) {
              partial.note = nextAutoNote;
              partial.isNoteCustom = false;
            }
          }
        }

        return { id: tx.id, partial };
      });

    const result = batchUpdateTransactions(updates);
    if (result.updatedIds.length > 0) {
      pushUndoNotice({
        kind: 'batch_edit',
        count: result.updatedIds.length,
        snapshot: {
          restoreTxs: result.previousSnapshots,
        },
      });
    }

    onSuccess?.();
    onClose();
  };

  return (
    <ResponsiveSheet
      isOpen={isOpen && count > 0}
      onClose={onClose}
      zIndexClass={zIndexClass}
      maxWidthClass="sm:max-w-lg"
      cardClassName="text-xs"
    >
      <form
        onSubmit={handleSubmit}
        className="flex flex-col max-h-[86dvh] sm:max-h-[84vh] min-h-0 flex-1"
      >
        {/* Sticky Header */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-zinc-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-zinc-950 dark:text-white truncate">
                {isIt
                  ? `Modifica ${count} ${count === 1 ? 'movimento' : 'movimenti'}`
                  : `Edit ${count} ${count === 1 ? 'movement' : 'movements'}`}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5 font-mono tabular-nums">
                {isIt ? 'Totale selezionato:' : 'Selected total:'}{' '}
                {formatCurrency(totalAmount, mainCurrency)}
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
        <div className="p-4 pt-3 sm:p-6 overflow-y-auto overflow-x-hidden space-y-3 flex-1 min-h-0">
          {/* Explicit Overwrite Warning */}
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/70 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span className="leading-relaxed">
              {isIt
                ? `Attenzione: ogni modifica attivata qui verrà applicata in modo identico a tutti i ${count} movimenti selezionati, sovrascrivendo i valori attuali.`
                : `Warning: every field you enable below will overwrite existing values and apply the exact same setting to all ${count} selected transactions.`}
            </span>
          </div>

          {transferConflictError && (
            <div
              role="alert"
              className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs font-medium"
            >
              {transferConflictError}
            </div>
          )}

          {/* 1. Date */}
          <div
            className={`rounded-2xl border p-3 transition-colors ${
              applyDate
                ? 'border-zinc-900/25 dark:border-zinc-100/25 bg-zinc-50/80 dark:bg-zinc-800/45'
                : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
            }`}
          >
            <label className="flex items-center justify-between gap-2.5 cursor-pointer select-none">
              <div className="flex items-center gap-2 min-w-0">
                <Calendar className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs">
                  {t.common.date}
                </span>
              </div>
              <input
                type="checkbox"
                checked={applyDate}
                onChange={e => setApplyDate(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer"
              />
            </label>
            {applyDate && (
              <div className="mt-2.5 min-w-0">
                <input
                  type="date"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  className="w-full min-w-0 max-w-full h-10 px-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-mono text-zinc-950 dark:text-white focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                />
              </div>
            )}
          </div>

          {/* 2. Account */}
          <div
            className={`rounded-2xl border p-3 transition-colors ${
              applyAccount
                ? 'border-zinc-900/25 dark:border-zinc-100/25 bg-zinc-50/80 dark:bg-zinc-800/45'
                : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
            }`}
          >
            <label className="flex items-center justify-between gap-2.5 cursor-pointer select-none">
              <div className="flex items-center gap-2 min-w-0">
                <Landmark className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs">
                  {allTransfers
                    ? isIt
                      ? 'Conto di origine'
                      : 'From account'
                    : t.common.account}
                </span>
              </div>
              <input
                type="checkbox"
                checked={applyAccount}
                onChange={e => setApplyAccount(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer"
              />
            </label>
            {applyAccount && (
              <div className="mt-2.5 min-w-0">
                <CustomSelect
                  value={accountId}
                  onChange={setAccountId}
                  ariaLabel={t.common.account}
                  options={accountOptions}
                  triggerClassName="h-10"
                />
                {hasTransfers && !allTransfers && (
                  <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 mt-1.5">
                    {isIt
                      ? 'Sui trasferimenti aggiornerà il conto di origine.'
                      : 'For transfers in this selection, this updates the source account.'}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 2b. Destination Account (when all selected are transfers) */}
          {allTransfers && (
            <div
              className={`rounded-2xl border p-3 transition-colors ${
                applyToAccount
                  ? 'border-zinc-900/25 dark:border-zinc-100/25 bg-zinc-50/80 dark:bg-zinc-800/45'
                  : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
              }`}
            >
              <label className="flex items-center justify-between gap-2.5 cursor-pointer select-none">
                <div className="flex items-center gap-2 min-w-0">
                  <Landmark className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs">
                    {isIt ? 'Conto di destinazione' : 'To account'}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={applyToAccount}
                  onChange={e => setApplyToAccount(e.target.checked)}
                  className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer"
                />
              </label>
              {applyToAccount && (
                <div className="mt-2.5 min-w-0">
                  <CustomSelect
                    value={toAccountId}
                    onChange={setToAccountId}
                    ariaLabel={isIt ? 'Conto di destinazione' : 'To account'}
                    options={accountOptions}
                    triggerClassName="h-10"
                  />
                </div>
              )}
            </div>
          )}

          {/* 3. Category & Subcategory */}
          <div
            className={`rounded-2xl border p-3 transition-colors ${
              !canEditCategory
                ? 'border-zinc-200/60 dark:border-zinc-800/60 bg-zinc-50/50 dark:bg-zinc-900/30 opacity-65'
                : applyCategory
                ? 'border-zinc-900/25 dark:border-zinc-100/25 bg-zinc-50/80 dark:bg-zinc-800/45'
                : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
            }`}
          >
            <label
              className={`flex items-center justify-between gap-2.5 select-none ${
                canEditCategory ? 'cursor-pointer' : 'cursor-not-allowed'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Layers className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <div className="min-w-0">
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs block">
                    {t.common.category}
                  </span>
                  {!canEditCategory && (
                    <span className="text-[10.5px] text-zinc-500 dark:text-zinc-400 block">
                      {hasTransfers
                        ? isIt
                          ? 'Non disponibile con trasferimenti selezionati'
                          : 'Not available when transfers are selected'
                        : hasExpense && hasIncome
                        ? isIt
                          ? 'Seleziona solo spese o solo entrate per cambiare categoria'
                          : 'Select only expenses or only income to change category'
                        : ''}
                    </span>
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                disabled={!canEditCategory}
                checked={canEditCategory && applyCategory}
                onChange={e => setApplyCategory(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer disabled:cursor-not-allowed"
              />
            </label>
            {canEditCategory && applyCategory && (
              <div className="mt-2.5 space-y-2.5 min-w-0">
                <CustomSelect
                  value={categoryId}
                  onChange={nextCatId => {
                    setCategoryId(nextCatId);
                    setSubcategoryId('');
                  }}
                  ariaLabel={t.common.category}
                  options={categoryOptions}
                  triggerClassName="h-10"
                />
                {availableSubcategories.length > 0 && (
                  <CustomSelect
                    value={subcategoryId}
                    onChange={setSubcategoryId}
                    ariaLabel={t.common.subcategory}
                    options={subcategoryOptions}
                    triggerClassName="h-10"
                  />
                )}
              </div>
            )}
          </div>

          {/* 4. Tags (Expenses only) */}
          <div
            className={`rounded-2xl border p-3 transition-colors ${
              !canEditTags
                ? 'border-zinc-200/60 dark:border-zinc-800/60 bg-zinc-50/50 dark:bg-zinc-900/30 opacity-65'
                : applyTags
                ? 'border-zinc-900/25 dark:border-zinc-100/25 bg-zinc-50/80 dark:bg-zinc-800/45'
                : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
            }`}
          >
            <label
              className={`flex items-center justify-between gap-2.5 select-none ${
                canEditTags ? 'cursor-pointer' : 'cursor-not-allowed'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <TagIcon className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <div className="min-w-0">
                  <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs block">
                    {t.common.tags}
                  </span>
                  {!canEditTags && (
                    <span className="text-[10.5px] text-zinc-500 dark:text-zinc-400 block">
                      {isIt
                        ? 'Disponibile quando selezioni solo spese'
                        : 'Available when only expenses are selected'}
                    </span>
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                disabled={!canEditTags}
                checked={canEditTags && applyTags}
                onChange={e => setApplyTags(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer disabled:cursor-not-allowed"
              />
            </label>
            {canEditTags && applyTags && (
              <div className="mt-2.5 space-y-2">
                {allMergedTags.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {isIt
                      ? 'Nessun tag configurato. Applicando ora verranno rimossi eventuali tag presenti.'
                      : 'No tags created yet. Applying now clears existing tags on selected items.'}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {allMergedTags.map(tg => {
                      const isSelected = selectedTags.some(
                        s => s.trim().toLowerCase() === tg.name.trim().toLowerCase()
                      );
                      const sharedMembers =
                        sharedTagMembers[tg.id] ||
                        sharedTagMembers[tg.name] ||
                        sharedTagMembers[tg.name.trim().toLowerCase()] ||
                        [];
                      return (
                        <button
                          key={tg.id}
                          type="button"
                          onClick={() => toggleTag(tg.name)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-all active:scale-95 cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-600 dark:bg-indigo-500 text-white border-indigo-600 dark:border-indigo-500 shadow-2xs'
                              : 'bg-indigo-50/75 dark:bg-indigo-950/35 text-indigo-900 dark:text-indigo-200 border-indigo-200/80 dark:border-indigo-800/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                          }`}
                        >
                          <EmojiGlyph emoji={tg.emoji} fallback="🏷️" />
                          <span>#{tg.name.replace(/^#+/, '')}</span>
                          {sharedMembers.length > 0 && (
                            <SharedAvatarStack members={sharedMembers} size="xs" max={2} />
                          )}
                          {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
                <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400">
                  {selectedTags.length === 0
                    ? isIt
                      ? 'Nessun tag scelto: rimuoverà tutti i tag dalle spese selezionate.'
                      : 'No tags selected: clears tags on all selected expenses.'
                    : isIt
                    ? 'Sostituirà i tag su tutte le spese selezionate.'
                    : 'Replaces tags on all selected expenses.'}
                </p>
              </div>
            )}
          </div>

          {/* 5. Owed By Person (Expenses without settled debts) */}
          {(allActivePeople.length > 0 || !canEditOwed) && (
            <div
              className={`rounded-2xl border p-3 transition-colors ${
                !canEditOwed
                  ? 'border-zinc-200/60 dark:border-zinc-800/60 bg-zinc-50/50 dark:bg-zinc-900/30 opacity-65'
                  : applyOwed
                  ? 'border-zinc-900/25 dark:border-zinc-100/25 bg-zinc-50/80 dark:bg-zinc-800/45'
                  : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
              }`}
            >
              <label
                className={`flex items-center justify-between gap-2.5 select-none ${
                  canEditOwed ? 'cursor-pointer' : 'cursor-not-allowed'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  <div className="min-w-0">
                    <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs block">
                      {isIt ? 'Dovuto da (intero importo)' : 'Owed by (full amount)'}
                    </span>
                    {!canEditOwed && (
                      <span className="text-[10.5px] text-zinc-500 dark:text-zinc-400 block">
                        {hasSettledDebt
                          ? isIt
                            ? 'Bloccato perché include debiti già saldati'
                            : 'Locked because selection includes settled debts'
                          : isIt
                          ? 'Disponibile quando selezioni solo spese'
                          : 'Available when only expenses are selected'}
                      </span>
                    )}
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={!canEditOwed}
                  checked={canEditOwed && applyOwed}
                  onChange={e => setApplyOwed(e.target.checked)}
                  className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                />
              </label>
              {canEditOwed && applyOwed && (
                <div className="mt-2.5 space-y-1.5 min-w-0">
                  <CustomSelect
                    value={owedPersonId}
                    onChange={setOwedPersonId}
                    ariaLabel={isIt ? 'Dovuto da' : 'Owed by'}
                    options={peopleOptions}
                    triggerClassName="h-10"
                  />
                  {owedPersonId && (() => {
                    const m = sharedPersonMembers[owedPersonId];
                    return m && m.length > 0 ? (
                      <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">
                        <SharedAvatarStack members={m} size="xs" max={2} />
                        <span>{isIt ? 'Persona condivisa' : 'Shared person'}</span>
                      </div>
                    ) : null;
                  })()}
                </div>
              )}
            </div>
          )}

          {/* 6. Location */}
          <div
            className={`rounded-2xl border p-3 transition-colors ${
              applyLocation
                ? 'border-zinc-900/25 dark:border-zinc-100/25 bg-zinc-50/80 dark:bg-zinc-800/45'
                : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
            }`}
          >
            <label className="flex items-center justify-between gap-2.5 cursor-pointer select-none">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs">
                  {isIt ? 'Luogo' : 'Location'}
                </span>
              </div>
              <input
                type="checkbox"
                checked={applyLocation}
                onChange={e => setApplyLocation(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer"
              />
            </label>
            {applyLocation && (
              <div className="mt-2.5 space-y-1.5">
                <TransactionMapEditor
                  location={location}
                  onChangeLocation={setLocation}
                />
                {!location && (
                  <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400">
                    {isIt
                      ? 'Nessun luogo impostato: rimuoverà il luogo da tutti i movimenti selezionati.'
                      : 'No location set: clears location on all selected movements.'}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 7. Notes / Memo */}
          <div
            className={`rounded-2xl border p-3 transition-colors ${
              applyNotes
                ? 'border-zinc-900/25 dark:border-zinc-100/25 bg-zinc-50/80 dark:bg-zinc-800/45'
                : 'border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/50'
            }`}
          >
            <label className="flex items-center justify-between gap-2.5 cursor-pointer select-none">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                <span className="font-bold text-zinc-900 dark:text-zinc-100 text-xs">
                  {isIt ? 'Note / Promemoria' : 'Notes / Memo'}
                </span>
              </div>
              <input
                type="checkbox"
                checked={applyNotes}
                onChange={e => setApplyNotes(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 shrink-0 cursor-pointer"
              />
            </label>
            {applyNotes && (
              <div className="mt-2.5 space-y-1">
                <textarea
                  rows={2}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder={
                    isIt
                      ? 'Lascia vuoto per rimuovere le note dai movimenti selezionati...'
                      : 'Leave empty to clear notes on selected movements...'
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300 resize-none"
                />
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
            {activeFieldCount === 0
              ? isIt
                ? 'Attiva almeno un campo'
                : 'Enable at least 1 field'
              : isIt
              ? `${activeFieldCount} ${activeFieldCount === 1 ? 'campo attivo' : 'campi attivi'}`
              : `${activeFieldCount} ${activeFieldCount === 1 ? 'field active' : 'fields active'}`}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={isSubmitDisabled}
              className="px-4 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>
                {isIt ? `Applica a ${count}` : `Apply to ${count}`}
              </span>
            </button>
          </div>
        </div>
      </form>
    </ResponsiveSheet>
  );
};
