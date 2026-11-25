import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Transaction, CategoryItem, Subcategory, TransactionLocation, RateSource } from '../types';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import { useTheme } from '../context/ThemeContext';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString, getLocalTodayDateString } from '../utils/format';
import { ACCORDION_TRANSITION, BACKDROP_TRANSITION, EASE_SETTLE, SPRING_MODAL } from '../utils/motion';
import { getCurrencySymbol, formatExchangeRate } from '../utils/currencies';
import { fetchHistoricalExchangeRate } from '../services/fxService';
import {
  resolveAutoTransactionNote,
  isTransactionNoteAutoManaged,
  getAutoNoteSource,
} from '../utils/transactionNaming';
import { TransactionMapEditor } from './TransactionMapEditor';
import { DeleteMovementModal } from './DeleteMovementModal';
import { CurrencyPickerModal } from './CurrencyPickerModal';
import { CustomSelect } from './CustomSelect';
import {
  X,
  Plus,
  Trash2,
  Calendar,
  Check,
  ChevronRight,
  FolderKanban,
  Users,
  Globe,
  RefreshCw,
  AlertTriangle,
  Loader2,
} from 'lucide-react';

interface TransactionEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction: Transaction | null;
  onSaved?: () => void;
  onDeleted?: () => void;
  zIndexClass?: string;
}

export const TransactionEditModal: React.FC<TransactionEditModalProps> = ({
  isOpen,
  onClose,
  transaction,
  onSaved,
  onDeleted,
  zIndexClass = 'z-[90]',
}) => {
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    categoryGroups,
    people,
    tags,
    updateTransaction,
    deleteTransaction,
    addSubcategory,
    mainCurrency,
    formatCurrency,
    formatEUR,
  } = useLedger();

  const [date, setDate] = useState('');
  const [initialDate, setInitialDate] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [isCustomTitle, setIsCustomTitle] = useState(false);
  const [notes, setNotes] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [owedPersonId, setOwedPersonId] = useState('');
  const [owedAmount, setOwedAmount] = useState('');
  const [isSettled, setIsSettled] = useState(false);
  const [location, setLocation] = useState<TransactionLocation | undefined>(undefined);

  // Multi-currency & FX editing state
  const [txMainCurrency, setTxMainCurrency] = useState<string>(mainCurrency);
  const [originalCurrency, setOriginalCurrency] = useState<string>(mainCurrency);
  const [originalAmount, setOriginalAmount] = useState<string>('');
  const [exchangeRateStr, setExchangeRateStr] = useState<string>('1');
  const [rateSource, setRateSource] = useState<RateSource>('auto');
  const [isRateUnconfirmed, setIsRateUnconfirmed] = useState<boolean>(false);
  const [isFetchingRate, setIsFetchingRate] = useState<boolean>(false);
  const [isCurrencyPickerOpen, setIsCurrencyPickerOpen] = useState<boolean>(false);

  // Transfer received amount editing
  const [receivedAmountStr, setReceivedAmountStr] = useState<string>('');

  // Inline quick-add subcategory
  const [isAddingSubcategory, setIsAddingSubcategory] = useState(false);
  const [newSubcategoryName, setNewSubcategoryName] = useState('');

  // Delete modal state
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (transaction) {
      const txBaseCurr = transaction.mainCurrency || mainCurrency;
      const txOrigCurr = transaction.originalCurrency || txBaseCurr;
      const isTxForeign = transaction.type !== 'transfer' && txOrigCurr !== txBaseCurr;
      const txRate = transaction.exchangeRate && transaction.exchangeRate > 0 ? transaction.exchangeRate : 1;

      setTxMainCurrency(txBaseCurr);
      setOriginalCurrency(txOrigCurr);
      setOriginalAmount(
        isTxForeign
          ? numberToInputString(transaction.originalAmount ?? transaction.amount)
          : numberToInputString(transaction.amount)
      );
      setExchangeRateStr(numberToInputString(txRate, false, 6));
      setRateSource(transaction.rateSource || 'auto');
      setIsRateUnconfirmed(!!transaction.isRateUnconfirmed);
      setIsFetchingRate(false);
      setIsCurrencyPickerOpen(false);
      setReceivedAmountStr(
        transaction.receivedAmount !== undefined ? numberToInputString(transaction.receivedAmount) : ''
      );

      const dStr = transaction.date || getLocalTodayDateString();
      setDate(dStr);
      setInitialDate(dStr);
      setAmount(transaction.amount !== undefined ? transaction.amount.toFixed(2).replace('.', ',') : '');

      const flatCats = categoryGroups.flatMap(g => g.categories);
      const initCat = flatCats.find(c => c.id === transaction.categoryId) || null;
      const initSub = initCat?.subcategories?.find(s => s.id === transaction.subcategoryId) || null;
      const isAuto = isTransactionNoteAutoManaged({
        tx: transaction,
        category: initCat,
        subcategory: initSub,
      });
      setIsCustomTitle(!isAuto);
      setNote(
        transaction.note ||
          resolveAutoTransactionNote({
            type: transaction.type,
            location: transaction.location,
            category: initCat,
            subcategory: initSub,
          })
      );

      setNotes(transaction.notes || '');
      setAccountId(transaction.accountId || accounts[0]?.id || '');
      setCategoryId(transaction.categoryId || '');
      setSubcategoryId(transaction.subcategoryId || '');
      if (transaction.tags && transaction.tags.length > 0) {
        setSelectedTags([...transaction.tags]);
      } else if (transaction.occasionGroupId) {
        const legacyGrp = tags.find(g => g.id === transaction.occasionGroupId);
        setSelectedTags(legacyGrp ? [legacyGrp.name] : [transaction.occasionGroupId]);
      } else {
        setSelectedTags([]);
      }
      setOwedPersonId(transaction.owedByPersonId || '');

      if (isTxForeign) {
        const origOwed =
          transaction.originalOwedAmount !== undefined
            ? transaction.originalOwedAmount
            : transaction.owedAmount !== undefined && txRate > 0
            ? transaction.owedAmount / txRate
            : transaction.originalAmount ?? transaction.amount;
        setOwedAmount(numberToInputString(origOwed));
      } else {
        setOwedAmount(
          transaction.owedAmount !== undefined
            ? transaction.owedAmount.toFixed(2).replace('.', ',')
            : transaction.amount !== undefined
            ? transaction.amount.toFixed(2).replace('.', ',')
            : ''
        );
      }

      setIsSettled(!!transaction.isSettled);
      setLocation(transaction.location);
      setIsAddingSubcategory(false);
      setNewSubcategoryName('');
      setIsDeleteModalOpen(false);
    }
  }, [transaction, accounts, categoryGroups, tags, mainCurrency]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const allCategories = useMemo(
    () => categoryGroups.flatMap(g => g.categories),
    [categoryGroups]
  );

  const currentCategory = useMemo(
    () => allCategories.find(c => c.id === categoryId),
    [allCategories, categoryId]
  );

  const availableSubcategories: Subcategory[] = useMemo(() => {
    return currentCategory?.subcategories || [];
  }, [currentCategory]);

  if (typeof document === 'undefined') return null;

  const computeAutoTitle = (
    nextLocation: TransactionLocation | undefined,
    nextCategoryId: string,
    nextSubcategoryId: string
  ) => {
    const cat = allCategories.find(c => c.id === nextCategoryId) || null;
    const sub = cat?.subcategories?.find(s => s.id === nextSubcategoryId) || null;
    return resolveAutoTransactionNote({
      type: transaction?.type || 'expense',
      location: nextLocation,
      category: cat,
      subcategory: sub,
    });
  };

  const activeSubcategory = availableSubcategories.find(s => s.id === subcategoryId) || null;
  const autoNoteSource = getAutoNoteSource({
    location,
    category: currentCategory || null,
    subcategory: activeSubcategory,
  });
  const autoTitlePreview = resolveAutoTransactionNote({
    type: transaction?.type || 'expense',
    location,
    category: currentCategory || null,
    subcategory: activeSubcategory,
  });

  const isIncome = transaction?.type === 'income';
  const isTransfer = transaction?.type === 'transfer';
  const isForeign = !isTransfer && originalCurrency !== txMainCurrency;
  const parsedOriginalAmount = parseItalianNumber(originalAmount || '0');
  const parsedMainAmount = parseItalianNumber(amount || '0');
  const parsedRate = parseItalianNumber(exchangeRateStr || '1') || 1;
  const activeReferenceTotal = isForeign ? parsedOriginalAmount : parsedMainAmount;

  const relevantCategories = allCategories.filter(c =>
    isIncome ? c.kind === 'income' : c.kind !== 'income'
  );

  const isInvalidAmount = isForeign
    ? !Number.isFinite(parsedOriginalAmount) ||
      parsedOriginalAmount <= 0 ||
      !Number.isFinite(parsedMainAmount) ||
      parsedMainAmount <= 0
    : !Number.isFinite(parsedMainAmount) || parsedMainAmount <= 0;

  const isOwedExceeded = Boolean(
    owedPersonId &&
      parseItalianNumber(owedAmount || '0') > (activeReferenceTotal || 0) + 0.001
  );

  const fetchRateForEdit = async (targetCurrency: string, targetDate: string, origAmtStr: string) => {
    if (targetCurrency === txMainCurrency) {
      setExchangeRateStr('1');
      setRateSource('auto');
      setIsRateUnconfirmed(false);
      const val = parseItalianNumber(origAmtStr || amount || '0');
      setAmount(numberToInputString(val));
      return;
    }

    setIsFetchingRate(true);
    try {
      const res = await fetchHistoricalExchangeRate(targetCurrency, txMainCurrency, targetDate);
      setIsFetchingRate(false);
      const nextRate = res.rate && res.rate > 0 ? res.rate : 1;
      setExchangeRateStr(numberToInputString(nextRate, false, 6));
      setRateSource(res.source);
      setIsRateUnconfirmed(res.isUnconfirmed);
      const origNum = parseItalianNumber(origAmtStr || '0');
      if (origNum > 0) {
        setAmount(numberToInputString(Number((origNum * nextRate).toFixed(2))));
      }
    } catch {
      setIsFetchingRate(false);
      setRateSource('pending');
      setIsRateUnconfirmed(true);
    }
  };

  const handleCurrencySelected = (newCode: string) => {
    const baseOrigStr = isForeign ? originalAmount : amount;
    setOriginalCurrency(newCode);
    setOriginalAmount(baseOrigStr);
    fetchRateForEdit(newCode, date, baseOrigStr);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!transaction || isOwedExceeded || isInvalidAmount) return;

    const numMainAmount = parsedMainAmount;
    const numOrigAmount = isForeign ? parsedOriginalAmount : numMainAmount;
    const numRate = isForeign ? (parseItalianNumber(exchangeRateStr) || 1) : 1;

    const parentGroup = categoryGroups.find(g =>
      g.categories.some(c => c.id === categoryId)
    );

    let numOwedInput = owedPersonId
      ? parseItalianNumber(owedAmount) || activeReferenceTotal
      : undefined;

    if (numOwedInput !== undefined) {
      numOwedInput = Math.min(Math.max(0, numOwedInput), activeReferenceTotal);
    }

    const numOrigOwed = !isIncome && !isTransfer && isForeign ? numOwedInput : undefined;
    const numMainOwed =
      !isIncome && !isTransfer && numOwedInput !== undefined
        ? isForeign
          ? Math.min(numMainAmount, Number((numOwedInput * numRate).toFixed(2)))
          : Math.min(numMainAmount, numOwedInput)
        : undefined;

    const fallbackAuto = computeAutoTitle(location, categoryId, subcategoryId);
    const trimmedNote = note.trim();
    const finalIsCustom = Boolean(isCustomTitle && trimmedNote);
    const finalNote = finalIsCustom ? trimmedNote : fallbackAuto;

    const legacyGroupObj = tags.find(t => selectedTags.includes(t.name) || selectedTags.includes(t.id));

    const parsedRecv = isTransfer && receivedAmountStr.trim() ? parseItalianNumber(receivedAmountStr) : undefined;
    const validRecv = parsedRecv !== undefined && parsedRecv > 0 ? parsedRecv : undefined;
    const transferDiff =
      isTransfer && validRecv !== undefined && Math.abs(numMainAmount - validRecv) > 0.0001
        ? Number((numMainAmount - validRecv).toFixed(2))
        : undefined;

    updateTransaction(transaction.id, {
      amount: numMainAmount,
      mainCurrency: txMainCurrency,
      originalAmount: isForeign ? numOrigAmount : undefined,
      originalCurrency: isForeign ? originalCurrency : undefined,
      exchangeRate: isForeign ? numRate : undefined,
      rateSource: isForeign ? rateSource : undefined,
      isRateUnconfirmed: isForeign ? isRateUnconfirmed : undefined,
      receivedAmount: isTransfer ? validRecv : undefined,
      conversionDifference: isTransfer ? transferDiff : undefined,
      date,
      note: finalNote,
      isNoteCustom: finalIsCustom,
      notes: notes.trim() || undefined,
      accountId,
      categoryId: categoryId || undefined,
      subcategoryId: subcategoryId || undefined,
      groupId: parentGroup?.id,
      tags: !isIncome && !isTransfer ? selectedTags : undefined,
      occasionGroupId: !isIncome && !isTransfer ? legacyGroupObj?.id : undefined,
      owedByPersonId: !isIncome && !isTransfer ? owedPersonId || undefined : undefined,
      owedAmount: numMainOwed,
      originalOwedAmount: numOrigOwed,
      isSettled: owedPersonId ? isSettled : undefined,
      location: location || undefined,
    });

    if (onSaved) onSaved();
    onClose();
  };

  const handleDelete = () => {
    if (!transaction) return;
    deleteTransaction(transaction.id);
    if (onDeleted) onDeleted();
    onClose();
  };

  const handleCreateSubcategory = () => {
    if (!newSubcategoryName.trim() || !categoryId || !transaction) return;
    const createdSub = addSubcategory(categoryId, newSubcategoryName.trim());
    if (createdSub) {
      setSubcategoryId(createdSub.id);
      if (!isCustomTitle) {
        setNote(
          resolveAutoTransactionNote({
            type: transaction.type,
            location,
            category: currentCategory || null,
            subcategory: createdSub,
          })
        );
      }
    }
    setNewSubcategoryName('');
    setIsAddingSubcategory(false);
  };

  const handleLocationChange = (nextLocation?: TransactionLocation) => {
    setLocation(nextLocation);
    if (!isCustomTitle) {
      setNote(computeAutoTitle(nextLocation, categoryId, subcategoryId));
    }
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && transaction && (
        <motion.div
          key="edit-tx-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          onClick={e => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={`fixed inset-0 ${zIndexClass} overflow-y-auto bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 cursor-pointer`}
        >
          <motion.div
            key="edit-tx-card"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={SPRING_MODAL}
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-lg w-full my-auto max-h-[90vh] flex flex-col relative text-xs text-zinc-900 dark:text-zinc-100 transition-colors cursor-default overflow-hidden"
          >
            {/* Sticky Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 shrink-0 bg-white dark:bg-zinc-900">
              <div>
                <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                  Edit Transaction
                </h3>
                <p className="text-zinc-500 dark:text-zinc-400 text-[11px] mt-0.5">
                  Update details, category, debt split, or location
                </p>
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

        {/* Scrollable Form Body */}
        <form id="edit-tx-form" onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto flex-1">
          {/* Amount, Currency & Date Row */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                    {isForeign
                      ? `Original Amount (${originalCurrency})`
                      : isTransfer
                      ? `Amount Sent (${getCurrencySymbol(txMainCurrency)})`
                      : `Amount (${getCurrencySymbol(txMainCurrency)})`}
                  </label>
                  {!isTransfer && (
                    <button
                      type="button"
                      onClick={() => setIsCurrencyPickerOpen(true)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-[10px] font-mono font-bold text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer"
                      title="Change currency"
                    >
                      <Globe className="w-2.5 h-2.5" />
                      <span>{originalCurrency}</span>
                    </button>
                  )}
                </div>

                {isForeign ? (
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="0,00"
                    value={originalAmount}
                    onChange={e => {
                      const nextOrig = normalizeDecimalInput(e.target.value);
                      setOriginalAmount(nextOrig);
                      const origNum = parseItalianNumber(nextOrig);
                      setAmount(numberToInputString(Number((origNum * parsedRate).toFixed(2))));
                    }}
                    className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-sm font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                  />
                ) : (
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="0,00"
                    value={amount}
                    onChange={e => setAmount(normalizeDecimalInput(e.target.value))}
                    className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-sm font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                  />
                )}
                {isInvalidAmount && (
                  <p className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400 mt-1">
                    Amount must be greater than 0.
                  </p>
                )}
              </div>

              <div>
                <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                  Date
                </label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                />
              </div>
            </div>

            {/* Foreign Currency Rate & Converted Main Amount Panel */}
            {isForeign && (
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    Currency Conversion ({originalCurrency} → {txMainCurrency})
                  </span>
                  <div className="flex items-center gap-1.5">
                    {isRateUnconfirmed && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsRateUnconfirmed(false);
                          setRateSource('manual');
                        }}
                        className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[10px] font-bold hover:bg-amber-200 dark:hover:bg-amber-900/60 cursor-pointer"
                      >
                        Confirm Rate
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isFetchingRate}
                      onClick={() => fetchRateForEdit(originalCurrency, date, originalAmount)}
                      className="px-2 py-0.5 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      title={`Fetch historical rate for ${date}`}
                    >
                      {isFetchingRate ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      <span>Fetch {date} rate</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                      Rate (1 {originalCurrency} = ? {txMainCurrency})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={exchangeRateStr}
                      onChange={e => {
                        const cleaned = normalizeDecimalInput(e.target.value, 6);
                        setExchangeRateStr(cleaned);
                        setRateSource('manual');
                        setIsRateUnconfirmed(false);
                        const nextRate = parseItalianNumber(cleaned);
                        if (nextRate > 0) {
                          setAmount(numberToInputString(Number((parsedOriginalAmount * nextRate).toFixed(2))));
                        }
                      }}
                      placeholder="0,5113"
                      className="w-full px-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                      Converted ({getCurrencySymbol(txMainCurrency)} {txMainCurrency})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      value={amount}
                      onChange={e => {
                        const cleaned = normalizeDecimalInput(e.target.value);
                        setAmount(cleaned);
                        const nextMain = parseItalianNumber(cleaned);
                        if (parsedOriginalAmount > 0 && nextMain > 0) {
                          setExchangeRateStr(numberToInputString(nextMain / parsedOriginalAmount, false, 6));
                          setRateSource('manual');
                          setIsRateUnconfirmed(false);
                        }
                      }}
                      placeholder="0,00"
                      className="w-full px-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                    />
                  </div>
                </div>

                {date !== initialDate && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-[10.5px] text-zinc-600 dark:text-zinc-300">
                    <span>Date changed to {date}. Update historical rate?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setInitialDate(date);
                        fetchRateForEdit(originalCurrency, date, originalAmount);
                      }}
                      className="font-bold text-zinc-950 dark:text-white underline cursor-pointer shrink-0"
                    >
                      Update rate
                    </button>
                  </div>
                )}

                {isRateUnconfirmed && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-300 text-[10.5px] font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>Unconfirmed fallback rate · Fetch rate, adjust manually, or click Confirm Rate.</span>
                  </div>
                )}
              </div>
            )}

            {/* Transfer Received Amount & Difference Panel */}
            {isTransfer && (
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                    Amount Received ({getCurrencySymbol(txMainCurrency)})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={receivedAmountStr}
                    onChange={e => setReceivedAmountStr(normalizeDecimalInput(e.target.value))}
                    placeholder={amount || '0,00'}
                    className="w-full px-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="pb-1.5 text-right">
                  {receivedAmountStr.trim() && parseItalianNumber(receivedAmountStr) > 0 ? (
                    <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-300">
                      FX Diff / Fee:{' '}
                      <strong className="text-amber-700 dark:text-amber-400">
                        {formatCurrency(parsedMainAmount - parseItalianNumber(receivedAmountStr), txMainCurrency)}
                      </strong>
                    </span>
                  ) : (
                    <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500">
                      Leave empty if received equals sent
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Note / Description */}
          <div>
            <div className="flex items-center justify-between mb-1 gap-2">
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                Title / Merchant
              </label>
              {isCustomTitle ? (
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="text-zinc-400 dark:text-zinc-500 font-medium">Custom</span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomTitle(false);
                      setNote(autoTitlePreview);
                    }}
                    className="font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline cursor-pointer"
                  >
                    Use auto
                  </button>
                </div>
              ) : (
                <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium">
                  Auto
                  {autoNoteSource === 'location'
                    ? ' · Location'
                    : autoNoteSource === 'subcategory'
                    ? ' · Sub-category'
                    : autoNoteSource === 'category'
                    ? ' · Category'
                    : ''}
                </span>
              )}
            </div>
            <input
              type="text"
              value={note}
              onChange={e => {
                const val = e.target.value;
                setNote(val);
                setIsCustomTitle(Boolean(val.trim()));
              }}
              placeholder={autoTitlePreview}
              className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
            />
          </div>

          {/* Dedicated Multiline Memo / Notes */}
          <div>
            <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
              Notes / Memo (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Add details, itemization, receipt info, or reminders..."
              className="w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300 resize-none"
            />
          </div>

          {/* Account Selector */}
          <div>
            <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1.5">
              {isTransfer ? 'From Account' : transaction.type === 'income' ? 'Received In Account' : 'Paid With Account'}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {accounts.map(acc => {
                const AccIcon = getIcon(acc.icon);
                const isSelected = accountId === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setAccountId(acc.id)}
                    className={`px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-all text-left cursor-pointer ${
                      isSelected
                        ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100 shadow-xs'
                        : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <AccIcon
                      className="w-4 h-4 shrink-0"
                      style={{
                        color: resolveAccountColor(
                          acc,
                          isSelected ? resolvedTheme === 'light' : resolvedTheme === 'dark'
                        ),
                      }}
                    />
                    <div className="min-w-0 flex-1 truncate">
                      <div className="truncate">{acc.name}</div>
                      <div
                        className={`text-[9.5px] uppercase font-mono leading-none mt-0.5 ${
                          isSelected ? 'text-zinc-300 dark:text-zinc-700' : 'text-zinc-400 dark:text-zinc-500'
                        }`}
                      >
                        {acc.type === 'cash' ? 'Cash' : acc.type === 'credit' ? 'Credit Card' : 'Bank'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Main Category */}
          {!isTransfer && (
            <div>
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                Main Category
              </label>
              <CustomSelect
                value={categoryId}
                onChange={nextCategoryId => {
                  setCategoryId(nextCategoryId);
                  setSubcategoryId('');
                  if (!isCustomTitle) {
                    setNote(computeAutoTitle(location, nextCategoryId, ''));
                  }
                }}
                ariaLabel="Main Category"
                placeholder="Select Category"
                options={[
                  { value: '', label: 'Select Category' },
                  ...relevantCategories.map(cat => {
                    const CatIcon = getIcon(cat.icon);
                    return {
                      value: cat.id,
                      label: cat.name,
                      icon: (
                        <CatIcon
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: cat.color || undefined }}
                        />
                      ),
                    };
                  }),
                ]}
              />
            </div>
          )}

          {/* Sub-Category Picker */}
          {!isTransfer && categoryId && availableSubcategories.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                  Sub-Category
                </label>
                <button
                  type="button"
                  onClick={() => setIsAddingSubcategory(!isAddingSubcategory)}
                  className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>New Sub</span>
                </button>
              </div>

              {/* Inline Subcategory Creator */}
              <AnimatePresence initial={false}>
                {isAddingSubcategory && (
                  <motion.div
                    key="edit-tx-add-subcat"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={ACCORDION_TRANSITION}
                    className="overflow-hidden"
                  >
                    <div
                      className="flex items-center gap-1.5 p-1.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl"
                      onClick={e => e.stopPropagation()}
                      onKeyDown={e => e.stopPropagation()}
                      onKeyUp={e => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        value={newSubcategoryName}
                        onChange={e => setNewSubcategoryName(e.target.value)}
                        placeholder="Subcategory name..."
                        className="flex-1 px-2 py-1 bg-transparent text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none min-w-0"
                        autoFocus
                        onKeyDown={e => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateSubcategory();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            e.nativeEvent.stopImmediatePropagation();
                            setIsAddingSubcategory(false);
                          }
                        }}
                      />
                      <button
                        type="button"
                        onMouseDown={e => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={handleCreateSubcategory}
                        className="w-7 h-7 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors shadow-2xs cursor-pointer"
                        title="Add sub-category"
                        aria-label="Add sub-category"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={e => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={() => setIsAddingSubcategory(false)}
                        className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 rounded-lg cursor-pointer"
                        title="Cancel"
                        aria-label="Cancel"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Subcategories selector chips */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSubcategoryId('');
                    if (!isCustomTitle) {
                      setNote(computeAutoTitle(location, categoryId, ''));
                    }
                  }}
                  className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all ${
                    !subcategoryId
                      ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-2xs'
                      : 'bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                  }`}
                >
                  None (General)
                </button>
                {availableSubcategories.map(sub => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setSubcategoryId(sub.id);
                      if (!isCustomTitle) {
                        setNote(computeAutoTitle(location, categoryId, sub.id));
                      }
                    }}
                    className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all ${
                      subcategoryId === sub.id
                        ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-2xs'
                        : 'bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tags Multi-select (Expense only) */}
          {!isIncome && !isTransfer && tags.length > 0 && (
            <div>
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1.5">
                Tags
              </label>
              <div className="flex flex-wrap gap-1.5 p-2 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200 dark:border-zinc-700">
                {tags.map(t => {
                  const isSelected = selectedTags.includes(t.name) || selectedTags.includes(t.id);
                  return (
                    <motion.button
                      key={t.id}
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={() => {
                        setSelectedTags(prev => {
                          if (prev.includes(t.name) || prev.includes(t.id)) {
                            return prev.filter(name => name !== t.name && name !== t.id);
                          }
                          return [...prev, t.name];
                        });
                      }}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-[background-color,border-color,box-shadow,color] duration-120 cursor-pointer border ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                      }`}
                    >
                      <span>{t.emoji || '🏷️'}</span>
                      <span>#{t.name}</span>
                      <AnimatePresence initial={false}>
                        {isSelected && (
                          <motion.span
                            key="edit-tag-check"
                            initial={{ opacity: 0, scale: 0.45 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.45 }}
                            transition={{ duration: 0.12, ease: EASE_SETTLE }}
                            className="inline-flex items-center justify-center shrink-0"
                          >
                            <Check className="w-3 h-3 stroke-[2.6]" />
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}

          {/* UN-NESTED Debt Recovery Section (Consistent with all other fields) */}
          {!isIncome && !isTransfer && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                  Owed
                </label>
                {owedPersonId && (
                  <button
                    type="button"
                    onClick={() => {
                      setOwedPersonId('');
                      setOwedAmount('');
                      setIsSettled(false);
                    }}
                    className="text-[10px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 font-semibold"
                  >
                    Clear owed
                  </button>
                )}
              </div>

              <CustomSelect
                value={owedPersonId}
                onChange={val => {
                  setOwedPersonId(val);
                  if (val && !owedAmount) {
                    setOwedAmount((isForeign ? originalAmount : amount) || '0');
                  }
                }}
                ariaLabel="Person owed"
                options={[
                  { value: '', label: 'None (Paid entirely by me)' },
                  ...people.map(p => ({
                    value: p.id,
                    label: p.name,
                    emoji: p.emoji || '👤',
                  })),
                ]}
              />

              <AnimatePresence initial={false}>
                {owedPersonId && (() => {
                  const activeOwedCurr = isForeign ? originalCurrency : txMainCurrency;
                  const activeOwedSym = getCurrencySymbol(activeOwedCurr);
                  const parsedOwedInput = parseItalianNumber(owedAmount || '0');
                  const lockedMainEquivalent = isForeign
                    ? Number((parsedOwedInput * parsedRate).toFixed(2))
                    : parsedOwedInput;

                  return (
                    <motion.div
                      key="edit-tx-owed-details"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={ACCORDION_TRANSITION}
                      className="overflow-hidden"
                    >
                      <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                          Amount Owed ({activeOwedSym}{isForeign ? ` ${activeOwedCurr}` : ''})
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={owedAmount}
                          onChange={e => setOwedAmount(normalizeDecimalInput(e.target.value))}
                          placeholder="0,00"
                          className={`w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-mono text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none ${
                            isOwedExceeded
                              ? 'border-rose-500 text-rose-600 dark:text-rose-400 focus:border-rose-500'
                              : 'border-zinc-200 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-300'
                          }`}
                        />
                        {isForeign && (
                          <div className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 mt-1">
                            Locked equivalent: <strong className="text-zinc-800 dark:text-zinc-200">{formatCurrency(lockedMainEquivalent, txMainCurrency)}</strong>
                          </div>
                        )}
                        {/* Quick split chips */}
                        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setOwedAmount((isForeign ? originalAmount : amount) || '0,00')}
                            className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                          >
                            100% ({formatCurrency(activeReferenceTotal, activeOwedCurr)})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const half = (activeReferenceTotal / 2).toFixed(2).replace('.', ',');
                              setOwedAmount(half);
                            }}
                            className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                          >
                            50% ({formatCurrency(activeReferenceTotal / 2, activeOwedCurr)})
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                          Repayment Status
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsSettled(!isSettled)}
                          className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            isSettled
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                          }`}
                        >
                          <span>{isSettled ? '✓ Repaid & Settled' : '⏳ Awaiting Repayment'}</span>
                        </button>
                      </div>
                    </div>

                    {isOwedExceeded && (
                      <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-[11px] font-semibold flex items-center gap-1.5">
                        <span>Amount owed cannot exceed total transaction amount ({formatCurrency(activeReferenceTotal, activeOwedCurr)}).</span>
                      </div>
                    )}
                      </div>
                    </motion.div>
                  );
                })()}
              </AnimatePresence>
            </div>
          )}

          {/* Location & Map Editor */}
          <TransactionMapEditor
            location={location}
            onChangeLocation={handleLocationChange}
          />
        </form>

        {/* Sticky Footer */}
        <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800 shrink-0 bg-zinc-50/70 dark:bg-zinc-900/70 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsDeleteModalOpen(true)}
            className="p-2 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors cursor-pointer"
            title="Delete movement"
            aria-label="Delete movement"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <motion.button
            type="submit"
            form="edit-tx-form"
            whileTap={!isOwedExceeded && !isInvalidAmount ? { scale: 0.97 } : undefined}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            disabled={isOwedExceeded || isInvalidAmount}
            className={`flex-1 py-2.5 text-xs font-semibold rounded-xl shadow-xs transition-colors cursor-pointer ${
              isOwedExceeded || isInvalidAmount
                ? 'bg-zinc-300 dark:bg-zinc-800 text-zinc-400 dark:text-zinc-600 cursor-not-allowed'
                : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200'
            }`}
          >
            Save Changes
          </motion.button>
        </div>
      </motion.div>

      {/* Delete Confirmation Modal */}
      <DeleteMovementModal
        isOpen={isDeleteModalOpen}
        transaction={transaction}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={() => {
          if (onDeleted) onDeleted();
          onClose();
        }}
      />

      {/* Transaction Currency Picker */}
      <CurrencyPickerModal
        isOpen={isCurrencyPickerOpen}
        onClose={() => setIsCurrencyPickerOpen(false)}
        selectedCurrency={originalCurrency}
        onSelectCurrency={handleCurrencySelected}
        title="Transaction Currency"
        subtitle={`Converts to ${txMainCurrency} on ${date}`}
        zIndexClass="z-[125]"
      />
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
