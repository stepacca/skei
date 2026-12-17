import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger, PersonDebtSummary } from '../context/LedgerContext';
import { Transaction } from '../types';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import { useTheme } from '../context/ThemeContext';
import {
  parseItalianNumber,
  normalizeDecimalInput,
  numberToInputString,
  getLocalTodayDateString,
  round2,
  roundDecimalString,
} from '../utils/format';
import { TRANSLATIONS, getLocalizedCategoryName, getLocalizedAccountTypeLabel } from '../utils/i18n';
import { getLocalizedItemTypeLabel } from '../utils/itemTypes';
import { resolveAutoTransactionNote, isTransactionNoteAutoManaged } from '../utils/transactionNaming';
import { ACCORDION_TRANSITION } from '../utils/motion';
import {
  CreditCard,
  Plus,
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  Edit2,
  X,
  Check,
  CheckCircle2,
  Users,
  Clock,
  ChevronDown,
  AlertCircle,
  Pin,
  Scale,
  UserPlus,
  Eye,
  EyeOff,
  Archive,
  RotateCcw,
} from 'lucide-react';
import { CustomSelect } from './CustomSelect';
import { ResponsiveSheet } from './ResponsiveSheet';
import type { SettingsOpenRequest } from './SettingsModal';
import { SharedAvatarStack } from './SharedAvatarStack';
import { TransactionCard } from './TransactionCard';
import { TransactionEditModal } from './TransactionEditModal';
import { CategoryAssignModal } from './CategoryAssignModal';
import { TagAssignModal } from './TagAssignModal';
import { OwedAssignModal } from './OwedAssignModal';
import { LocationAssignModal } from './LocationAssignModal';
import { DeleteMovementModal } from './DeleteMovementModal';
import { getAccountCheckupStatus, getOverallReconciliationStatus } from '../utils/reconciliation';
import {
  canManageAccountSettings,
  formatSharedWithLabel,
  getSharedWithMembers,
  getSharedWithTooltip,
} from '../utils/accountSharing';

interface AccountsViewProps {
  onOpenTransfer: (fromId?: string, toId?: string) => void;
  openSettings?: (target?: SettingsOpenRequest) => void;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  onOpenTransfer,
  openSettings,
}) => {
  const { resolvedTheme } = useTheme();
  const {
    currentUser,
    accounts,
    calculatedBalances,
    futureTxCounts,
    projectedBalances,
    totalNetWorth,
    includeSharedInTotals,
    setIncludeSharedInTotals,
    hasSharedAccounts,
    transactions,
    personDebtSummaries,
    sharedPersonMembers,
    totalPendingOwed,
    mainCurrency,
    mainCurrencySymbol,
    formatCurrency,
    formatEUR,
    setDefaultAccount,
    settleRepayment,
    updateAccount,
    updateTransaction,
    archivePerson,
    categoryGroups,
    derivedSharedCategories,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';
  const dateLocale = isIt ? 'it-IT' : 'en-GB';

  const formatShortDate = (isoDate: string): string => {
    if (!isoDate) return '';
    const d = new Date(`${isoDate}T00:00:00`);
    if (isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString(dateLocale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  // Repayment Modal state (supports both whole transactions and individual grouped sub-items)
  const [repaymentPerson, setRepaymentPerson] = useState<PersonDebtSummary | null>(null);
  const [selectedItemKeys, setSelectedItemKeys] = useState<string[]>([]);
  const [actualReceivedInput, setActualReceivedInput] = useState<string>('');
  const [repaymentAccountId, setRepaymentAccountId] = useState<string>('');
  const [repaymentDate, setRepaymentDate] = useState<string>(() => getLocalTodayDateString());
  const [repaymentNote, setRepaymentNote] = useState<string>('');
  const [isWriteOff, setIsWriteOff] = useState<boolean>(false);
  const [repaymentError, setRepaymentError] = useState<string | null>(null);

  // Person card transaction inspector & modal state
  const [categorizingTx, setCategorizingTx] = useState<Transaction | null>(null);
  const [taggingTx, setTaggingTx] = useState<Transaction | null>(null);
  const [editingOwedTx, setEditingOwedTx] = useState<Transaction | null>(null);
  const [editingLocationTx, setEditingLocationTx] = useState<Transaction | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  const [editingTitleTxId, setEditingTitleTxId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');
  const [showAllSettledMap, setShowAllSettledMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!repaymentPerson) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        setRepaymentPerson(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [repaymentPerson]);

  useEffect(() => {
    if (!editingTitleTxId) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !editingTx &&
        !categorizingTx &&
        !taggingTx &&
        !editingOwedTx &&
        !editingLocationTx &&
        !txToDelete &&
        !repaymentPerson
      ) {
        e.preventDefault();
        setEditingTitleTxId(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [
    editingTitleTxId,
    editingTx,
    categorizingTx,
    taggingTx,
    editingOwedTx,
    editingLocationTx,
    txToDelete,
    repaymentPerson,
  ]);

  // Collapsible sections
  const [isPeopleSectionOpen, setIsPeopleSectionOpen] = useState(() => totalPendingOwed > 0);
  const [isArchivedPeopleOpen, setIsArchivedPeopleOpen] = useState(false);
  const [isArchivedAccountsOpen, setIsArchivedAccountsOpen] = useState(false);

  // Expanded person cards for seeing detailed open/settled items
  const [expandedPersonIds, setExpandedPersonIds] = useState<Record<string, boolean>>({});

  const activeAccounts = useMemo(() => accounts.filter(a => !a.isArchived), [accounts]);
  const archivedAccounts = useMemo(() => accounts.filter(a => a.isArchived), [accounts]);

  const activePersonSummaries = useMemo(
    () => personDebtSummaries.filter(s => !s.person.isArchived),
    [personDebtSummaries]
  );
  const archivedPersonSummaries = useMemo(
    () => personDebtSummaries.filter(s => Boolean(s.person.isArchived)),
    [personDebtSummaries]
  );

  const scopedAccountCount = useMemo(
    () => activeAccounts.filter(a => includeSharedInTotals || !a.isShared).length,
    [activeAccounts, includeSharedInTotals]
  );
  const reconciliationOverview = useMemo(
    () => getOverallReconciliationStatus(accounts, transactions, new Date(), language),
    [accounts, transactions, language]
  );

  // Transfers history
  const transferTransactions = useMemo(
    () => transactions.filter(tr => tr.type === 'transfer').slice(0, 15),
    [transactions]
  );

  const togglePersonExpand = (id: string) => {
    setExpandedPersonIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const handleOpenAddAccount = () => {
    openSettings?.({ tab: 'accounts', subView: { kind: 'account-form', accountId: null } });
  };

  const handleOpenEditAccount = (accountId: string) => {
    openSettings?.({ tab: 'accounts', subView: { kind: 'account-form', accountId } });
  };

  const handleOpenShareAccount = (accountId: string) => {
    openSettings?.({ tab: 'accounts', subView: { kind: 'account-share', accountId } });
  };

  const handleOpenAddPerson = () => {
    openSettings?.({ tab: 'people', subView: { kind: 'person-form', personId: null } });
  };

  const handleOpenEditPerson = (personId: string) => {
    openSettings?.({ tab: 'people', subView: { kind: 'person-form', personId } });
  };

  // Open Repayment Modal
  const handleOpenRepayment = (summary: PersonDebtSummary) => {
    setRepaymentPerson(summary);
    const openKeys = summary.openItems.map(item => item.key);
    setSelectedItemKeys(openKeys);
    setActualReceivedInput(numberToInputString(summary.totalOwed));
    setRepaymentAccountId(activeAccounts[0]?.id || accounts[0]?.id || '');
    setRepaymentDate(getLocalTodayDateString());
    setRepaymentNote('');
    setIsWriteOff(false);
    setRepaymentError(null);
  };

  // Toggle selection of a single debt item (whole movement or sub-item) in Repayment modal
  const toggleSelectItem = (key: string) => {
    setRepaymentError(null);
    setSelectedItemKeys(prev => {
      const next = prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key];
      if (repaymentPerson) {
        const sum = round2(
          repaymentPerson.openItems
            .filter(item => next.includes(item.key))
            .reduce((s, item) => s + item.amount, 0)
        );
        if (!isWriteOff) {
          setActualReceivedInput(numberToInputString(sum));
        }
      }
      return next;
    });
  };

  // Select all or clear selection
  const handleSelectAllItems = (select: boolean) => {
    if (!repaymentPerson) return;
    setRepaymentError(null);
    if (select) {
      const allKeys = repaymentPerson.openItems.map(item => item.key);
      setSelectedItemKeys(allKeys);
      if (!isWriteOff) {
        setActualReceivedInput(numberToInputString(repaymentPerson.totalOwed));
      }
    } else {
      setSelectedItemKeys([]);
      setActualReceivedInput('0,00');
    }
  };

  // Expected subtotal of currently selected items
  const selectedExpectedSubtotal = useMemo(() => {
    if (!repaymentPerson) return 0;
    return round2(
      repaymentPerson.openItems
        .filter(item => selectedItemKeys.includes(item.key))
        .reduce((s, item) => s + item.amount, 0)
    );
  }, [repaymentPerson, selectedItemKeys]);

  const actualReceivedNum = round2(parseItalianNumber(actualReceivedInput));
  const repaymentDifference = round2(actualReceivedNum - selectedExpectedSubtotal);

  const handleConfirmRepayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repaymentPerson || selectedItemKeys.length === 0) return;

    if (!isWriteOff && actualReceivedNum <= 0) {
      setRepaymentError(t.validation.repaymentRequiresAmountOrWriteOff);
      return;
    }

    const selectedItems = repaymentPerson.openItems.filter(item =>
      selectedItemKeys.includes(item.key)
    );
    const wholeTxIds = selectedItems
      .filter(item => !item.subItem)
      .map(item => item.transaction.id);
    const subItemRefs = selectedItems
      .filter(item => Boolean(item.subItem))
      .map(item => ({
        transactionId: item.transaction.id,
        subItemId: item.subItem!.id,
      }));

    settleRepayment({
      personId: repaymentPerson.person.id,
      selectedTransactionIds: wholeTxIds,
      selectedSubItemRefs: subItemRefs,
      expectedTotal: selectedExpectedSubtotal,
      actualAmountReceived: isWriteOff ? 0 : actualReceivedNum,
      toAccountId: repaymentAccountId || activeAccounts[0]?.id || accounts[0]?.id || '',
      date: repaymentDate,
      note: repaymentNote.trim() || undefined,
      writeOff: isWriteOff,
    });

    setRepaymentPerson(null);
  };

  const allCategories = useMemo(() => {
    const local = categoryGroups.flatMap(g => g.categories);
    const localIds = new Set(local.map(c => c.id));
    return [...local, ...derivedSharedCategories.filter(c => !localIds.has(c.id))];
  }, [categoryGroups, derivedSharedCategories]);

  const findCategory = (categoryId?: string) => {
    return allCategories.find(c => c.id === categoryId);
  };

  const handleStartTitleEdit = (e: React.MouseEvent, tx: Transaction) => {
    e.stopPropagation();
    setEditingTitleTxId(tx.id);
    setEditingTitleValue(tx.note || '');
  };

  const handleSaveTitleEdit = (txId: string) => {
    const trimmed = editingTitleValue.trim();
    const currentTx = transactions.find(tr => tr.id === txId);
    if (currentTx) {
      if (!trimmed) {
        const cat = allCategories.find(c => c.id === currentTx.categoryId) || null;
        const sub = cat?.subcategories?.find(s => s.id === currentTx.subcategoryId) || null;
        const autoNote = resolveAutoTransactionNote({
          type: currentTx.type,
          location: currentTx.location,
          category: cat,
          subcategory: sub,
        });
        if (autoNote !== currentTx.note || currentTx.isNoteCustom !== false) {
          updateTransaction(txId, { note: autoNote, isNoteCustom: false });
        }
      } else if (trimmed !== currentTx.note) {
        updateTransaction(txId, { note: trimmed, isNoteCustom: true });
      }
    }
    setEditingTitleTxId(null);
  };

  const handleSelectCategory = (catId: string, subId?: string) => {
    if (!categorizingTx) return;
    const parentGroup = categoryGroups.find(g => g.categories.some(c => c.id === catId));
    const prevCat = allCategories.find(c => c.id === categorizingTx.categoryId) || null;
    const prevSub = prevCat?.subcategories?.find(s => s.id === categorizingTx.subcategoryId) || null;
    const nextCat = allCategories.find(c => c.id === catId) || null;
    const nextSub = nextCat?.subcategories?.find(s => s.id === subId) || null;

    const isAuto = isTransactionNoteAutoManaged({
      tx: categorizingTx,
      category: prevCat,
      subcategory: prevSub,
    });
    const nextAutoNote = isAuto
      ? resolveAutoTransactionNote({
          type: categorizingTx.type,
          location: categorizingTx.location,
          category: nextCat,
          subcategory: nextSub,
        })
      : undefined;

    updateTransaction(categorizingTx.id, {
      categoryId: catId,
      subcategoryId: subId || undefined,
      groupId: parentGroup?.id,
      ...(isAuto && nextAutoNote ? { note: nextAutoNote, isNoteCustom: false } : {}),
    });
    setCategorizingTx(null);
  };

  const handleSaveLocation = (location?: Transaction['location']) => {
    if (!editingLocationTx) return;
    const cat = allCategories.find(c => c.id === editingLocationTx.categoryId) || null;
    const sub = cat?.subcategories?.find(s => s.id === editingLocationTx.subcategoryId) || null;
    const isAuto = isTransactionNoteAutoManaged({
      tx: editingLocationTx,
      category: cat,
      subcategory: sub,
    });
    const nextAutoNote = isAuto
      ? resolveAutoTransactionNote({
          type: editingLocationTx.type,
          location,
          category: cat,
          subcategory: sub,
        })
      : undefined;
    updateTransaction(editingLocationTx.id, {
      location: location || undefined,
      ...(isAuto && nextAutoNote ? { note: nextAutoNote, isNoteCustom: false } : {}),
    });
    setEditingLocationTx(null);
  };

  const renderPersonTransactionRow = (tx: Transaction) => (
    <TransactionCard
      key={tx.id}
      transaction={tx}
      showDateBadge={true}
      isEditingTitle={editingTitleTxId === tx.id}
      editingTitleValue={editingTitleValue}
      onChangeEditingTitle={setEditingTitleValue}
      onStartTitleEdit={e => handleStartTitleEdit(e, tx)}
      onSaveTitleEdit={() => handleSaveTitleEdit(tx.id)}
      onCancelTitleEdit={() => setEditingTitleTxId(null)}
      onOpenEdit={() => setEditingTx(tx)}
      onOpenCategoryPicker={() => setCategorizingTx(tx)}
      onOpenTagPicker={() => setTaggingTx(tx)}
      onOpenOwedPicker={() => setEditingOwedTx(tx)}
      onOpenLocationPicker={() => setEditingLocationTx(tx)}
      onRequestDelete={() => setTxToDelete(tx)}
    />
  );

  const renderPersonSummaryCard = (summary: PersonDebtSummary) => {
    const isExpanded = !!expandedPersonIds[summary.person.id];
    const hasOpen = summary.totalOwed > 0;
    const totalItemsCount = summary.openCount + summary.settledTransactions.length;
    const sharedMembers = sharedPersonMembers[summary.person.id] || [];
    const canEditLocalPerson = !summary.person.id.startsWith('shared-');
    const showAllSettled = !!showAllSettledMap[summary.person.id];
    const visibleSettled = showAllSettled
      ? summary.settledTransactions
      : summary.settledTransactions.slice(0, 5);

    return (
      <motion.div
        key={summary.person.id}
        whileHover={isExpanded ? undefined : { y: -1.5, scale: 1.006 }}
        whileTap={isExpanded ? undefined : { scale: 0.992 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        className={`bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors shadow-2xs p-3.5 sm:p-4 flex flex-col justify-between cursor-default ${
          isExpanded ? 'sm:col-span-2 lg:col-span-3' : ''
        }`}
      >
        {/* Top Row: Name & Status + Balance */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-[13.5px] font-bold text-zinc-950 dark:text-white truncate leading-tight">
                {summary.person.name}
              </h3>
              {sharedMembers.length > 0 && (
                <SharedAvatarStack
                  members={sharedMembers}
                  size="xs"
                  max={2}
                  ringClassName="ring-1 ring-white dark:ring-zinc-900"
                />
              )}
              {summary.person.isArchived && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 shrink-0">
                  {t.common.archived}
                </span>
              )}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-1 flex items-center gap-1">
              {hasOpen ? (
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  {summary.openCount} {t.accounts.openOwed}
                </span>
              ) : (
                <span className="text-zinc-400 dark:text-zinc-500">{t.accounts.allSettled}</span>
              )}
              {summary.totalSettled > 0 && (
                <>
                  <span className="text-zinc-300 dark:text-zinc-600">·</span>
                  <span className="font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                    {formatEUR(summary.totalSettled)} {t.accounts.repaid}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="text-right shrink-0 overflow-hidden">
            {hasOpen && (
              <span className="text-[9.5px] font-semibold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider block leading-none mb-0.5">
                {isIt ? 'Ti deve' : 'Owes you'}
              </span>
            )}
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={summary.totalOwed.toFixed(2)}
                initial={{ opacity: 0, y: 4, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 440, damping: 30 }}
                className={`text-base sm:text-lg font-mono font-bold tracking-tight tabular-nums leading-tight ${
                  hasOpen ? 'text-zinc-950 dark:text-white' : 'text-zinc-400 dark:text-zinc-500'
                }`}
              >
                {formatEUR(summary.totalOwed)}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Compact Action Row */}
        <div className="mt-2.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
          {hasOpen ? (
            <motion.button
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              type="button"
              onClick={() => handleOpenRepayment(summary)}
              className="min-h-[32px] px-2.5 py-1 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 rounded-xl text-[11px] font-semibold transition-colors flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <Check className="w-3 h-3 stroke-[2.5]" />
              <span>{t.accounts.received}</span>
            </motion.button>
          ) : (
            <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 flex items-center gap-1 px-0.5">
              <CheckCircle2 className="w-3 h-3" />
              <span>{t.accounts.settled}</span>
            </span>
          )}

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => togglePersonExpand(summary.person.id)}
              aria-expanded={isExpanded}
              className="min-h-[32px] py-1 px-2.5 bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 border border-zinc-200/90 dark:border-zinc-700 rounded-xl text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span className="tabular-nums">
                {totalItemsCount} {totalItemsCount === 1 ? t.accounts.item : t.accounts.items}
              </span>
              <ChevronDown
                className={`w-3 h-3 text-zinc-400 transition-transform duration-200 ${
                  isExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>
            {summary.person.isArchived ? (
              <button
                type="button"
                onClick={() => archivePerson(summary.person.id, false)}
                className="min-h-[32px] px-2 py-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-xl transition-colors flex items-center gap-1 cursor-pointer"
                title={t.common.unarchive}
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t.common.unarchive}</span>
              </button>
            ) : canEditLocalPerson && openSettings ? (
              <button
                type="button"
                onClick={() => handleOpenEditPerson(summary.person.id)}
                className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors active:scale-90 cursor-pointer"
                title={t.common.edit}
                aria-label={`${t.common.edit} ${summary.person.name}`}
              >
                <Edit2 className="w-3 h-3" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Expanded items list using standard TransactionCard rows */}
        <AnimatePresence initial={false}>
          {isExpanded && (
            <motion.div
              key={`person-items-${summary.person.id}`}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={ACCORDION_TRANSITION}
              className="overflow-hidden"
            >
              <div className="mt-3.5 pt-3.5 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
                <div>
                  <div className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5 px-0.5">
                    {isIt ? `Da saldare (${summary.openCount})` : `Open (${summary.openCount})`}
                  </div>
                  {summary.openTransactions.length === 0 ? (
                    <div className="text-xs text-zinc-400 dark:text-zinc-500 py-1 px-0.5">
                      {isIt ? 'Nessuna voce in sospeso.' : 'No open items.'}
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
                      {summary.openTransactions.map(tx => renderPersonTransactionRow(tx))}
                    </div>
                  )}
                </div>

                {summary.settledTransactions.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5 px-0.5">
                      <span className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                        {isIt
                          ? `Saldati (${summary.settledTransactions.length})`
                          : `Settled (${summary.settledTransactions.length})`}
                      </span>
                      {summary.settledTransactions.length > 5 && (
                        <button
                          type="button"
                          onClick={() =>
                            setShowAllSettledMap(prev => ({
                              ...prev,
                              [summary.person.id]: !prev[summary.person.id],
                            }))
                          }
                          className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
                        >
                          {showAllSettled
                            ? isIt
                              ? 'Mostra meno'
                              : 'Show less'
                            : isIt
                            ? `Mostra tutti (${summary.settledTransactions.length})`
                            : `Show all (${summary.settledTransactions.length})`}
                        </button>
                      )}
                    </div>
                    <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80 opacity-85">
                      {visibleSettled.map(tx => renderPersonTransactionRow(tx))}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    );
  };

  return (
    <div className="space-y-6 w-full max-w-lg md:max-w-5xl mx-auto pb-16 min-w-0">
      {/* Top Banner / Summary Strip */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-5 transition-colors">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-zinc-400 dark:text-zinc-500 mb-1">
            <span>
              {hasSharedAccounts && !includeSharedInTotals
                ? `${t.accounts.totalNetBalance} · ${t.accounts.personalOnly}`
                : `${t.accounts.totalNetBalance} · ${t.accounts.allAccounts}`}
            </span>
          </div>
          <div className="overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={totalNetWorth.toFixed(2)}
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 440, damping: 30 }}
                className="text-3xl sm:text-4xl font-mono font-bold text-zinc-950 dark:text-white tabular-nums"
              >
                {formatEUR(totalNetWorth)}
              </motion.div>
            </AnimatePresence>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 flex items-center gap-1.5 flex-wrap">
            <span>
              {hasSharedAccounts && !includeSharedInTotals
                ? t.accounts.personalOfTotal
                    .replace('{scoped}', String(scopedAccountCount))
                    .replace('{total}', String(activeAccounts.length))
                : `${activeAccounts.length} ${
                    activeAccounts.length === 1 ? t.accounts.accountSingular : t.accounts.accountPlural
                  }`}
            </span>
            {totalPendingOwed > 0 && (
              <>
                <span>·</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium tabular-nums">
                  {formatEUR(totalPendingOwed)} {t.accounts.owedToYou}
                </span>
              </>
            )}
            {activeAccounts.length > 0 && reconciliationOverview.isAnyOverdue && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>{reconciliationOverview.summaryLabel}</span>
                </span>
              </>
            )}
          </div>
          {hasSharedAccounts && (
            <div className="mt-2.5">
              <button
                type="button"
                onClick={() => setIncludeSharedInTotals(!includeSharedInTotals)}
                aria-pressed={includeSharedInTotals}
                className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  includeSharedInTotals
                    ? 'bg-zinc-50 dark:bg-zinc-800/80 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                }`}
                title={t.settings.includeSharedDesc}
              >
                {includeSharedInTotals ? (
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {includeSharedInTotals ? t.accounts.includingShared : t.accounts.showingPersonalOnly}
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
          {openSettings && activeAccounts.length > 0 && (
            <motion.button
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              onClick={() =>
                openSettings({ tab: 'accounts', subView: { kind: 'balance-check', accountId: null } })
              }
              className="min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-950 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Scale className="w-3.5 h-3.5 shrink-0" />
              <span>{t.accounts.checkBalances}</span>
            </motion.button>
          )}
          <motion.button
            whileTap={{ scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            onClick={() => onOpenTransfer()}
            className="min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{t.accounts.transfer}</span>
          </motion.button>
          {openSettings && (
            <motion.button
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              onClick={() => openSettings({ tab: 'accounts', subView: { kind: 'account-join' } })}
              className="min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-300 shrink-0" />
              <span>{t.accounts.joinShared}</span>
            </motion.button>
          )}
          {openSettings && (
            <motion.button
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              onClick={handleOpenAddAccount}
              className="min-h-[42px] sm:min-h-[40px] px-3.5 py-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800/70 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl shadow-2xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t.accounts.addAccount}</span>
            </motion.button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* PEOPLE & OWED BALANCES SECTION */}
      {/* ========================================================================= */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1 gap-2">
          <button
            type="button"
            onClick={() => setIsPeopleSectionOpen(prev => !prev)}
            className="flex items-center gap-1.5 group text-left focus:outline-none cursor-pointer min-w-0"
          >
            <h2 className="text-xs font-bold text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-950 dark:group-hover:text-white uppercase tracking-wider flex items-center gap-1.5 transition-colors shrink-0">
              <Users className="w-3.5 h-3.5 text-zinc-400" />
              <span>
                {t.accounts.people} ({activePersonSummaries.length})
              </span>
            </h2>
            {totalPendingOwed > 0 && (
              <span className="text-[11px] font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400 truncate">
                · {formatEUR(totalPendingOwed)} {t.accounts.owedShort}
              </span>
            )}
            <div className="p-0.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 transition-colors shrink-0">
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isPeopleSectionOpen ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          <motion.button
            whileTap={{ scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            type="button"
            onClick={handleOpenAddPerson}
            className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl shadow-2xs transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.accounts.addPerson}</span>
          </motion.button>
        </div>

        <AnimatePresence initial={false}>
          {isPeopleSectionOpen && (
            <motion.div
              key="people-section-list"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={ACCORDION_TRANSITION}
              className="overflow-hidden -mx-1.5 -my-1.5"
            >
              <div className="p-1.5 space-y-2.5">
                {activePersonSummaries.length === 0 ? (
                  <div className="p-4 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                          {t.accounts.noPeopleTitle}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {t.accounts.noPeopleDesc}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenAddPerson}
                      className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
                    >
                      + {t.accounts.addPerson}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
                    {activePersonSummaries.map(renderPersonSummaryCard)}
                  </div>
                )}

                {archivedPersonSummaries.length > 0 && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setIsArchivedPeopleOpen(prev => !prev)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 px-1 py-1 cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>
                        {t.accounts.archivedPeople} ({archivedPersonSummaries.length})
                      </span>
                      <ChevronDown
                        className={`w-3 h-3 transition-transform duration-200 ${
                          isArchivedPeopleOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    <AnimatePresence initial={false}>
                      {isArchivedPeopleOpen && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={ACCORDION_TRANSITION}
                          className="overflow-hidden pt-2"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 opacity-85">
                            {archivedPersonSummaries.map(renderPersonSummaryCard)}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ========================================================================= */}
      {/* ACCOUNTS & BALANCES SECTION */}
      {/* ========================================================================= */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold text-zinc-500 uppercase tracking-wider">
            {t.accounts.title}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {activeAccounts.map(account => {
            const currentBal = calculatedBalances[account.id] ?? account.initialBalance;
            const futureCount = futureTxCounts[account.id] || 0;
            const projectedBal = projectedBalances[account.id] ?? currentBal;
            const netChange = round2(currentBal - account.initialBalance);
            const Icon = getIcon(account.icon, CreditCard);
            const checkStatus = getAccountCheckupStatus(account, transactions, new Date(), language);
            const canManage = canManageAccountSettings(account, currentUser?.uid);
            const sharedWith = getSharedWithMembers(account, currentUser?.uid);
            const sharedLabel = formatSharedWithLabel(account, currentUser?.uid, language);
            const shareTooltip = getSharedWithTooltip(account, currentUser?.uid, language);
            const isExcludedFromTotals = Boolean(account.isShared && !includeSharedInTotals);

            return (
              <motion.div
                key={account.id}
                whileHover={{ y: -2, scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                transition={{ type: 'spring', stiffness: 400, damping: 26 }}
                className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors flex flex-col justify-between cursor-default"
              >
                <div>
                  <div className="flex items-start justify-between gap-2.5 mb-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <Icon
                          className="w-5 h-5"
                          style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-sm font-bold text-zinc-950 dark:text-white truncate leading-tight">
                            {account.name}
                          </h3>
                          {account.isDefault && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 shrink-0 whitespace-nowrap">
                              <Pin className="w-2.5 h-2.5 rotate-45 shrink-0" />
                              <span>{t.accounts.defaultBadge}</span>
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                          <span>
                            {getLocalizedAccountTypeLabel(account.type, language)}{' '}
                            {account.institution ? `· ${account.institution}` : ''}
                          </span>
                          {account.isShared && (
                            <>
                              <span> · </span>
                              <span className="font-medium text-indigo-600 dark:text-indigo-400">
                                {sharedLabel}
                              </span>
                            </>
                          )}
                          {isExcludedFromTotals && (
                            <>
                              <span> · </span>
                              <span className="text-amber-700 dark:text-amber-400 font-medium">
                                {isIt ? 'Escluso dai totali' : 'Excluded from totals'}
                              </span>
                            </>
                          )}
                          {(checkStatus.lastReconciledAt || checkStatus.isOverdue) && (
                            <>
                              <span> · </span>
                              <span
                                className={
                                  checkStatus.isOverdue
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : ''
                                }
                              >
                                {checkStatus.label}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 -mr-1 -mt-0.5">
                      <button
                        type="button"
                        onClick={() => setDefaultAccount(account.isDefault ? null : account.id)}
                        aria-pressed={Boolean(account.isDefault)}
                        className={`w-8 h-8 flex items-center justify-center rounded-xl transition-all active:scale-90 cursor-pointer ${
                          account.isDefault
                            ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-950/80 ring-1 ring-amber-200/80 dark:ring-amber-800/60'
                            : 'text-zinc-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                        }`}
                        title={
                          account.isDefault ? t.accounts.unpinDefault : t.accounts.pinAsDefault
                        }
                        aria-label={
                          account.isDefault ? t.accounts.unpinDefault : t.accounts.pinAsDefault
                        }
                      >
                        <Pin
                          className={`w-3.5 h-3.5 rotate-45 ${
                            account.isDefault ? 'fill-current' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenShareAccount(account.id)}
                        className={`min-h-[32px] flex items-center justify-center rounded-xl transition-all active:scale-90 cursor-pointer ${
                          sharedWith.length > 0
                            ? 'px-1.5 hover:bg-indigo-50/80 dark:hover:bg-indigo-950/50'
                            : account.isShared
                            ? 'w-8 h-8 text-indigo-600 dark:text-indigo-400 bg-indigo-50/90 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-950/80'
                            : 'w-8 h-8 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                        title={shareTooltip}
                        aria-label={shareTooltip}
                      >
                        {sharedWith.length > 0 ? (
                          <SharedAvatarStack
                            members={sharedWith}
                            size="md"
                            max={3}
                            ringClassName="ring-2 ring-white dark:ring-zinc-900"
                          />
                        ) : (
                          <Users className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => handleOpenEditAccount(account.id)}
                          className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-all active:scale-90 cursor-pointer"
                          title={t.accounts.editAccount}
                          aria-label={`${t.common.edit} ${account.name}`}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Current Balance */}
                  <div className="mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase tracking-wider block">
                        {t.accounts.currentBalance}
                      </span>
                      <div className="overflow-hidden">
                        <AnimatePresence mode="popLayout" initial={false}>
                          <motion.div
                            key={currentBal.toFixed(2)}
                            initial={{ opacity: 0, y: 6, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -6, scale: 0.96 }}
                            transition={{ type: 'spring', stiffness: 440, damping: 30 }}
                            className={`text-2xl font-mono font-bold tracking-tight tabular-nums ${
                              currentBal < 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-zinc-950 dark:text-white'
                            }`}
                          >
                            {formatEUR(currentBal)}
                          </motion.div>
                        </AnimatePresence>
                      </div>
                      {futureCount > 0 && (
                        <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                          {t.accounts.projectedWithFuture.replace('{count}', String(futureCount))}:{' '}
                          <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                            {formatEUR(projectedBal)}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[10px] text-zinc-400 dark:text-zinc-500 uppercase tracking-wider block">
                        {t.accounts.netActivity}
                      </span>
                      <span
                        className={`text-xs font-mono font-medium tabular-nums ${
                          netChange > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : netChange < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {netChange > 0 ? '+' : ''}
                        {formatEUR(netChange)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Account Action Buttons */}
                <div className="mt-3.5 pt-3 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenTransfer(account.id, undefined)}
                    className="min-h-[40px] py-2 px-3 bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-[0.98] border border-zinc-200/90 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span>{t.accounts.transferOut}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTransfer(undefined, account.id)}
                    className="min-h-[40px] py-2 px-3 bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-[0.98] border border-zinc-200/90 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span>{t.accounts.receiveIn}</span>
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Archived Accounts Collapsible Section */}
        {archivedAccounts.length > 0 && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setIsArchivedAccountsOpen(prev => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 px-1 py-1 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>
                {t.accounts.archivedAccounts} ({archivedAccounts.length})
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isArchivedAccountsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence initial={false}>
              {isArchivedAccountsOpen && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={ACCORDION_TRANSITION}
                  className="overflow-hidden pt-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 opacity-85">
                    {archivedAccounts.map(account => {
                      const bal = calculatedBalances[account.id] ?? account.initialBalance;
                      const Icon = getIcon(account.icon, CreditCard);
                      return (
                        <div
                          key={account.id}
                          className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-4 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                              <Icon
                                className="w-4 h-4"
                                style={{
                                  color: resolveAccountColor(account, resolvedTheme === 'dark'),
                                }}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                                  {account.name}
                                </span>
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400">
                                  {t.common.archived}
                                </span>
                              </div>
                              <div className="text-xs font-mono text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                                {formatEUR(bal)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateAccount(account.id, { isArchived: false })}
                              className="px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{t.common.unarchive}</span>
                            </button>
                            {canManageAccountSettings(account, currentUser?.uid) && openSettings && (
                              <button
                                type="button"
                                onClick={() => handleOpenEditAccount(account.id)}
                                className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl cursor-pointer transition-colors"
                                title={t.common.edit}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Inter-Account Transfers History */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-5 shadow-xs transition-colors">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3">
          <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
            {t.accounts.interAccountTransfers}
          </h3>
          <ArrowRightLeft className="w-4 h-4 text-zinc-400 dark:text-zinc-500" />
        </div>

        {transferTransactions.length === 0 ? (
          <div className="text-center py-6 text-zinc-400 dark:text-zinc-500 text-xs">
            {t.accounts.noTransfersYet}
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {transferTransactions.map(tx => {
              const fromAccountObj = accounts.find(a => a.id === tx.accountId);
              const toAccountObj = accounts.find(a => a.id === tx.toAccountId);
              const FromAccIcon = getIcon(fromAccountObj?.icon, ArrowRightLeft);
              const ToAccIcon = getIcon(toAccountObj?.icon, ArrowRightLeft);
              const deletedAccLabel = isIt ? 'Conto eliminato' : 'Deleted Account';
              return (
                <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                    </div>
                    <div className="truncate">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1">
                          <FromAccIcon
                            className="w-3 h-3 text-zinc-400 dark:text-zinc-500 shrink-0"
                            style={
                              fromAccountObj
                                ? { color: resolveAccountColor(fromAccountObj, resolvedTheme === 'dark') }
                                : undefined
                            }
                          />
                          <span>
                            {fromAccountObj?.name || tx.fromAccountNameSnapshot || deletedAccLabel}
                          </span>
                        </span>
                        <span className="text-zinc-400 dark:text-zinc-500">→</span>
                        <span className="inline-flex items-center gap-1">
                          <ToAccIcon
                            className="w-3 h-3 text-zinc-400 dark:text-zinc-500 shrink-0"
                            style={
                              toAccountObj
                                ? { color: resolveAccountColor(toAccountObj, resolvedTheme === 'dark') }
                                : undefined
                            }
                          />
                          <span>
                            {toAccountObj?.name || tx.toAccountNameSnapshot || deletedAccLabel}
                          </span>
                        </span>
                      </div>
                      <div className="text-zinc-400 dark:text-zinc-500 text-[11px] mt-0.5 truncate">
                        {formatShortDate(tx.date)} {tx.note ? `· ${tx.note}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-sm text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {formatCurrency(tx.amount, tx.mainCurrency || mainCurrency)}
                    </div>
                    {tx.receivedAmount !== undefined &&
                      Math.abs(tx.receivedAmount - tx.amount) > 0.005 && (
                        <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                          {isIt ? 'Ric:' : 'Recv:'}{' '}
                          {formatCurrency(
                            tx.receivedAmount,
                            toAccountObj?.currency || tx.mainCurrency || mainCurrency
                          )}
                        </div>
                      )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* REPAYMENT SETTLEMENT MODAL (One-by-one checkbox selection & Write-off) */}
      {/* ========================================================================= */}
      <ResponsiveSheet
        isOpen={!!repaymentPerson}
        onClose={() => setRepaymentPerson(null)}
        zIndexClass="z-[90]"
        maxWidthClass="sm:max-w-lg"
      >
        {repaymentPerson && (
          <div className="p-4 pt-2 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 flex flex-col min-h-0 flex-1 overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/40 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                    {t.accounts.repaymentTitle} · {repaymentPerson.person.name}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRepaymentPerson(null)}
                className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleConfirmRepayment}
              noValidate
              className="space-y-4 text-xs overflow-y-auto overflow-x-hidden py-3 pr-1 flex-1 min-w-0"
            >
              {/* Step 1: Select Open Debt Items (whole expenses or grouped sub-items) */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="font-bold text-zinc-800 dark:text-zinc-200 text-xs">
                    {isIt
                      ? `1. Seleziona le voci da saldare (${selectedItemKeys.length} su ${repaymentPerson.openItems.length})`
                      : `1. Select items being settled (${selectedItemKeys.length} of ${repaymentPerson.openItems.length})`}
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => handleSelectAllItems(true)}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                    >
                      {t.accounts.selectAll}
                    </button>
                    <span className="text-zinc-300 dark:text-zinc-700">|</span>
                    <button
                      type="button"
                      onClick={() => handleSelectAllItems(false)}
                      className="text-zinc-500 dark:text-zinc-400 hover:underline cursor-pointer"
                    >
                      {t.accounts.clearSelection}
                    </button>
                  </div>
                </div>

                <div className="max-h-48 overflow-y-auto space-y-1.5 p-1 bg-zinc-50 dark:bg-zinc-800 rounded-2xl border border-zinc-200/80 dark:border-zinc-700">
                  {repaymentPerson.openItems.map(item => {
                    const tx = item.transaction;
                    const sub = item.subItem;
                    const isSelected = selectedItemKeys.includes(item.key);
                    const cat = findCategory(sub?.categoryId || tx.categoryId);
                    const catLabel = cat
                      ? getLocalizedCategoryName(cat.id, cat.name, language)
                      : sub?.categorySnapshot?.name || tx.categorySnapshot?.name;
                    const parentTitle = tx.note || catLabel || t.quickLog.expense;
                    const rowTitle = sub ? `${parentTitle} › ${sub.name}` : parentTitle;
                    const itemTypeLabel = sub?.itemType
                      ? getLocalizedItemTypeLabel(sub.itemType, language)
                      : undefined;

                    return (
                      <div
                        key={item.key}
                        onClick={() => toggleSelectItem(item.key)}
                        className={`p-2.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-white dark:bg-zinc-900 border-zinc-950 dark:border-zinc-200 text-zinc-950 dark:text-white shadow-xs'
                            : 'bg-white/70 dark:bg-zinc-800/70 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-600'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}}
                            className="w-4 h-4 rounded accent-zinc-950 dark:accent-zinc-100 cursor-pointer shrink-0"
                          />
                          <div className="truncate">
                            <div className="font-bold text-xs truncate">{rowTitle}</div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 mt-0.5 truncate">
                              <span>{formatShortDate(tx.date)}</span>
                              {itemTypeLabel && <span>· {itemTypeLabel}</span>}
                              {catLabel && <span>· {catLabel}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-xs text-zinc-950 dark:text-white tabular-nums">
                            {formatCurrency(item.amount, tx.mainCurrency || mainCurrency)}
                          </div>
                          {tx.originalCurrency &&
                            tx.originalCurrency !== (tx.mainCurrency || mainCurrency) && (
                              <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                                {formatCurrency(
                                  item.originalAmount ?? item.amount,
                                  tx.originalCurrency
                                )}
                              </div>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Subtotal of selection */}
                <div className="mt-2 flex items-center justify-between px-1 text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400 font-medium">
                    {t.accounts.expectedTotal}:
                  </span>
                  <span className="font-mono font-bold text-zinc-950 dark:text-white text-sm">
                    {formatEUR(selectedExpectedSubtotal)}
                  </span>
                </div>
              </div>

              {/* Explicit Write-off / Forgive Option */}
              <div className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/70 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isWriteOff}
                    onChange={e => {
                      const next = e.target.checked;
                      setIsWriteOff(next);
                      setRepaymentError(null);
                      if (next) {
                        setActualReceivedInput('0,00');
                      } else {
                        setActualReceivedInput(numberToInputString(selectedExpectedSubtotal));
                      }
                    }}
                    className="w-4 h-4 mt-0.5 rounded accent-rose-600 cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <span className="font-bold text-xs text-zinc-900 dark:text-zinc-100 block">
                      {t.accounts.writeOffToggle}
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block mt-0.5">
                      {t.accounts.writeOffDesc}
                    </span>
                  </div>
                </label>
              </div>

              {/* Step 2: Actual Amount Received & Difference reconciliation */}
              {!isWriteOff && (
                <div className="p-3.5 bg-zinc-50 dark:bg-zinc-800 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-2.5">
                  <label className="block font-bold text-zinc-800 dark:text-zinc-200 text-xs">
                    2. {t.accounts.amountReceived} ({mainCurrencySymbol})
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 flex items-center bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 focus-within:border-zinc-950 dark:focus-within:border-zinc-400 rounded-xl px-3">
                      <span className="text-zinc-400 dark:text-zinc-500 font-mono text-sm mr-2 shrink-0 select-none">
                        {mainCurrencySymbol}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={actualReceivedInput}
                        onChange={e => {
                          setActualReceivedInput(normalizeDecimalInput(e.target.value));
                          setRepaymentError(null);
                        }}
                        onBlur={() =>
                          setActualReceivedInput(prev => roundDecimalString(prev, false, 2))
                        }
                        placeholder="0,00"
                        className="w-full py-2 bg-transparent font-mono text-sm font-bold text-zinc-950 dark:text-white focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActualReceivedInput(numberToInputString(selectedExpectedSubtotal));
                        setRepaymentError(null);
                      }}
                      className="px-2.5 py-2 text-xs font-semibold bg-zinc-200 dark:bg-zinc-700 hover:bg-zinc-300 dark:hover:bg-zinc-600 text-zinc-800 dark:text-zinc-200 rounded-xl transition-colors cursor-pointer"
                    >
                      {isIt ? 'Esatto' : 'Reset to Exact'}
                    </button>
                  </div>

                  {/* Variance feedback banner */}
                  {repaymentDifference > 0 && (
                    <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-emerald-900 dark:text-emerald-300 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div className="text-[11px] leading-tight">
                        <span className="font-bold">+{formatEUR(repaymentDifference)}</span>
                        <p className="mt-0.5 text-emerald-700 dark:text-emerald-400">
                          {t.accounts.roundUpNotice.replace(
                            '{amount}',
                            formatEUR(repaymentDifference)
                          )}
                        </p>
                      </div>
                    </div>
                  )}

                  {repaymentDifference < 0 && actualReceivedNum > 0 && (
                    <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl text-amber-950 dark:text-amber-300 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="text-[11px] leading-tight">
                        <span className="font-bold">{formatEUR(repaymentDifference)}</span>
                        <p className="mt-0.5 text-amber-800 dark:text-amber-400">
                          {t.accounts.shortfallNotice.replace(
                            '{amount}',
                            formatEUR(Math.abs(repaymentDifference))
                          )}
                        </p>
                      </div>
                    </div>
                  )}

                  {repaymentDifference === 0 && selectedExpectedSubtotal > 0 && (
                    <div className="p-2 bg-zinc-100/80 dark:bg-zinc-800/80 rounded-xl text-zinc-600 dark:text-zinc-400 text-[11px] flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>
                        {isIt
                          ? 'Corrispondenza esatta: 100% del debito selezionato verrà saldato.'
                          : 'Exact match: 100% of selected debt will be settled.'}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Step 3: Deposit account & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 min-w-0">
                {!isWriteOff && (
                  <div className="min-w-0">
                    <label className="font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
                      {(() => {
                        const depAcc = accounts.find(
                          a => a.id === (repaymentAccountId || activeAccounts[0]?.id)
                        );
                        const DepIcon = depAcc ? getIcon(depAcc.icon) : CreditCard;
                        return (
                          <DepIcon
                            className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400"
                            style={
                              depAcc
                                ? { color: resolveAccountColor(depAcc, resolvedTheme === 'dark') }
                                : undefined
                            }
                          />
                        );
                      })()}
                      <span>{t.accounts.receivingAccount}</span>
                    </label>
                    <CustomSelect
                      value={repaymentAccountId || activeAccounts[0]?.id || ''}
                      onChange={setRepaymentAccountId}
                      ariaLabel={t.accounts.receivingAccount}
                      options={activeAccounts.map(a => {
                        const AccIcon = getIcon(a.icon);
                        return {
                          value: a.id,
                          label: a.name,
                          subtitle: formatEUR(calculatedBalances[a.id] || 0),
                          icon: (
                            <AccIcon
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: resolveAccountColor(a, resolvedTheme === 'dark') }}
                            />
                          ),
                        };
                      })}
                    />
                  </div>
                )}

                <div className={`min-w-0 ${isWriteOff ? 'sm:col-span-2' : ''}`}>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {t.common.date}
                  </label>
                  <input
                    type="date"
                    value={repaymentDate}
                    onChange={e => setRepaymentDate(e.target.value)}
                    className="w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {t.common.note} ({t.common.optional})
                </label>
                <input
                  type="text"
                  value={repaymentNote}
                  onChange={e => setRepaymentNote(e.target.value)}
                  placeholder={t.accounts.repaymentNotePlaceholder}
                  className="w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none"
                />
              </div>

              {repaymentError && (
                <div
                  role="alert"
                  className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{repaymentError}</span>
                </div>
              )}

              {/* Action buttons */}
              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setRepaymentPerson(null)}
                  className="flex-1 py-2.5 px-3 border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all active:scale-[0.98] cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={selectedItemKeys.length === 0}
                  className={`flex-1 py-2.5 px-3 font-bold rounded-xl shadow-xs transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    isWriteOff
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 text-white dark:text-zinc-950'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span className="tabular-nums">
                    {isWriteOff
                      ? `${t.accounts.writeOffConfirmLabel} (${formatEUR(selectedExpectedSubtotal)})`
                      : `${t.accounts.confirmRepayment} (${formatEUR(actualReceivedNum)})`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}
      </ResponsiveSheet>

      {/* Transaction Inspection & Quick Actions */}
      <CategoryAssignModal
        transaction={categorizingTx}
        onClose={() => setCategorizingTx(null)}
        onSelectCategory={handleSelectCategory}
        onOpenManageCategories={
          openSettings
            ? () => {
                setCategorizingTx(null);
                openSettings('categories');
              }
            : undefined
        }
      />

      <TagAssignModal
        transaction={taggingTx}
        onClose={() => setTaggingTx(null)}
        onSaveTags={(nextTags, legacyOccasionGroupId) => {
          if (!taggingTx) return;
          updateTransaction(taggingTx.id, {
            tags: nextTags,
            occasionGroupId: legacyOccasionGroupId,
          });
        }}
        onOpenManageTags={
          openSettings
            ? () => {
                setTaggingTx(null);
                openSettings('tags');
              }
            : undefined
        }
      />

      <OwedAssignModal
        transaction={editingOwedTx}
        onClose={() => setEditingOwedTx(null)}
        onSaveOwed={partial => {
          if (!editingOwedTx) return;
          updateTransaction(editingOwedTx.id, partial);
        }}
        onOpenManagePeople={
          openSettings
            ? () => {
                setEditingOwedTx(null);
                openSettings('people');
              }
            : undefined
        }
      />

      <LocationAssignModal
        transaction={editingLocationTx}
        onClose={() => setEditingLocationTx(null)}
        onSaveLocation={handleSaveLocation}
      />

      <TransactionEditModal
        isOpen={!!editingTx}
        onClose={() => setEditingTx(null)}
        transaction={editingTx}
      />

      <DeleteMovementModal
        isOpen={!!txToDelete}
        transaction={txToDelete}
        onClose={() => setTxToDelete(null)}
      />
    </div>
  );
};
