import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Transaction, Subcategory, TransactionLocation, RateSource, TransactionSubItem } from '../types';
import { getIcon } from '../utils/icons';
import { resolveAccountColor, resolveCategoryColor } from '../utils/colors';
import { useTheme } from '../context/ThemeContext';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString, getLocalTodayDateString, round2, roundDecimalString } from '../utils/format';
import {
  TRANSLATIONS,
  getLocalizedAccountTypeLabel,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
} from '../utils/i18n';
import { ACCORDION_TRANSITION, EASE_SETTLE } from '../utils/motion';
import { getCurrencySymbol } from '../utils/currencies';
import { fetchHistoricalExchangeRate } from '../services/fxService';
import {
  resolveAutoTransactionNote,
  isTransactionNoteAutoManaged,
  getAutoNoteSource,
} from '../utils/transactionNaming';
import {
  getItemTypeColor,
  getLocalizedItemTypeLabel,
  inferSubItemType,
  normalizeItemType,
  SUBITEM_TYPE_PRESETS,
} from '../utils/itemTypes';
import { TransactionMapEditor } from './TransactionMapEditor';
import { EmojiGlyph } from './EmojiGlyph';
import { DeleteMovementModal } from './DeleteMovementModal';
import { CurrencyPickerModal } from './CurrencyPickerModal';
import { CustomSelect } from './CustomSelect';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';
import { getSharedWithMembers } from '../utils/accountSharing';
import {
  X,
  Plus,
  Trash2,
  Check,
  Layers,
  Split,
  Users,
  Globe,
  RefreshCw,
  AlertTriangle,
  Loader2,
  ArrowLeftRight,
  ArrowUpRight,
  Clock,
} from 'lucide-react';

interface SubItemDraft {
  id: string;
  name: string;
  amountStr: string;
  itemType: string;
  categoryId: string;
  subcategoryId: string;
  owedByPersonId: string;
  owedAmountStr: string;
  isSettled?: boolean;
  settledAt?: string;
  settledRepaymentId?: string;
  quantity?: number;
}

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
    currentUser,
    accounts,
    categoryGroups,
    derivedSharedCategories,
    people,
    derivedSharedPeople,
    tags,
    derivedSharedTags,
    sharedCategoryMembers,
    sharedSubcategoryMembers,
    sharedTagMembers,
    sharedPersonMembers,
    updateTransaction,
    pushUndoNotice,
    splitGroupedTransaction,
    extractSubItemFromGroup,
    addSubcategory,
    mainCurrency,
    formatCurrency,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [date, setDate] = useState('');
  const [initialDate, setInitialDate] = useState('');
  const [amount, setAmount] = useState('');
  const [adjustmentType, setAdjustmentType] = useState<'income' | 'expense'>('expense');
  const [note, setNote] = useState('');
  const [isCustomTitle, setIsCustomTitle] = useState(false);
  const [notes, setNotes] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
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

  // Grouped Expense Sub-items draft state
  const [subItems, setSubItems] = useState<SubItemDraft[]>([]);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [pendingExtractItemId, setPendingExtractItemId] = useState<string | null>(null);
  const [extractSuccessMessage, setExtractSuccessMessage] = useState<string | null>(null);

  // Delete modal state
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  const initLatestRef = useRef({ transaction, accounts, categoryGroups, tags, mainCurrency });
  initLatestRef.current = { transaction, accounts, categoryGroups, tags, mainCurrency };

  useEffect(() => {
    const {
      transaction: tx,
      accounts: latestAccounts,
      categoryGroups: latestCategoryGroups,
      tags: latestTags,
      mainCurrency: latestMainCurrency,
    } = initLatestRef.current;

    if (isOpen && tx) {
      const txBaseCurr = tx.mainCurrency || latestMainCurrency;
      const txOrigCurr = tx.originalCurrency || txBaseCurr;
      const isTxForeign = tx.type !== 'transfer' && txOrigCurr !== txBaseCurr;
      const txRate = tx.exchangeRate && tx.exchangeRate > 0 ? tx.exchangeRate : 1;

      setTxMainCurrency(txBaseCurr);
      setOriginalCurrency(txOrigCurr);
      setOriginalAmount(
        isTxForeign
          ? numberToInputString(tx.originalAmount ?? tx.amount)
          : numberToInputString(tx.amount)
      );
      setExchangeRateStr(numberToInputString(txRate, false, 6));
      setRateSource(tx.rateSource || 'auto');
      setIsRateUnconfirmed(!!tx.isRateUnconfirmed);
      setIsFetchingRate(false);
      setIsCurrencyPickerOpen(false);
      setReceivedAmountStr(
        tx.receivedAmount !== undefined ? numberToInputString(tx.receivedAmount) : ''
      );

      const dStr = tx.date || getLocalTodayDateString();
      setDate(dStr);
      setInitialDate(dStr);
      setAdjustmentType(tx.type === 'income' ? 'income' : 'expense');
      setAmount(tx.amount !== undefined ? tx.amount.toFixed(2).replace('.', ',') : '');

      const flatCats = latestCategoryGroups.flatMap(g => g.categories);
      const initCat = flatCats.find(c => c.id === tx.categoryId) || null;
      const initSub = initCat?.subcategories?.find(s => s.id === tx.subcategoryId) || null;
      const isAuto = isTransactionNoteAutoManaged({
        tx,
        category: initCat,
        subcategory: initSub,
      });
      setIsCustomTitle(!isAuto);
      setNote(
        tx.note ||
          resolveAutoTransactionNote({
            type: tx.type,
            location: tx.location,
            category: initCat,
            subcategory: initSub,
          })
      );

      setNotes(tx.notes || '');
      const resolvedFrom = tx.accountId || latestAccounts[0]?.id || '';
      setAccountId(resolvedFrom);
      setToAccountId(
        tx.toAccountId ||
          latestAccounts.find(a => a.id !== resolvedFrom)?.id ||
          ''
      );
      setCategoryId(tx.categoryId || '');
      setSubcategoryId(tx.subcategoryId || '');
      if (tx.tags && tx.tags.length > 0) {
        setSelectedTags([...tx.tags]);
      } else if (tx.occasionGroupId) {
        const occasionNeedle = tx.occasionGroupId.trim().toLowerCase();
        const legacyGrp = latestTags.find(
          g => g.id === tx.occasionGroupId || g.name.trim().toLowerCase() === occasionNeedle
        );
        setSelectedTags(legacyGrp ? [legacyGrp.name] : [tx.occasionGroupId]);
      } else {
        setSelectedTags([]);
      }
      setOwedPersonId(tx.owedByPersonId || '');

      if (isTxForeign) {
        const origOwed =
          tx.originalOwedAmount !== undefined
            ? tx.originalOwedAmount
            : tx.owedAmount !== undefined && txRate > 0
            ? tx.owedAmount / txRate
            : tx.originalAmount ?? tx.amount;
        setOwedAmount(numberToInputString(origOwed));
      } else {
        setOwedAmount(
          tx.owedAmount !== undefined
            ? tx.owedAmount.toFixed(2).replace('.', ',')
            : tx.amount !== undefined
            ? tx.amount.toFixed(2).replace('.', ',')
            : ''
        );
      }

      setIsSettled(!!tx.isSettled);
      setLocation(tx.location);
      setIsAddingSubcategory(false);
      setNewSubcategoryName('');
      setSplitError(null);
      setPendingExtractItemId(null);
      setExtractSuccessMessage(null);
      setIsDeleteModalOpen(false);

      if (tx.subItems && tx.subItems.length > 0) {
        setSubItems(
          tx.subItems.map((s, idx) => {
            const rawAmt = isTxForeign
              ? s.originalAmount ?? (txRate > 0 ? round2(s.amount / txRate) : s.amount)
              : s.amount;
            const rawOwed = isTxForeign
              ? s.originalOwedAmount ??
                (s.owedAmount !== undefined && txRate > 0 ? round2(s.owedAmount / txRate) : rawAmt)
              : s.owedAmount ?? s.amount;
            return {
              id: s.id || `sub-${idx}-${Date.now()}`,
              name: s.name || '',
              amountStr: numberToInputString(rawAmt),
              itemType: s.itemType || '',
              categoryId: s.categoryId || '',
              subcategoryId: s.subcategoryId || '',
              owedByPersonId: s.owedByPersonId || '',
              owedAmountStr: s.owedByPersonId ? numberToInputString(rawOwed) : '',
              isSettled: s.isSettled,
              settledAt: s.settledAt,
              settledRepaymentId: s.settledRepaymentId,
              quantity: s.quantity,
            };
          })
        );
      } else {
        setSubItems([]);
      }
    }
  }, [isOpen, transaction?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isCurrencyPickerOpen && !isDeleteModalOpen) {
        if (document.querySelector('[role="listbox"]')) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isCurrencyPickerOpen, isDeleteModalOpen, onClose]);

  const allCategories = useMemo(() => {
    const localCats = categoryGroups.flatMap(g => g.categories);
    const seen = new Set(localCats.map(c => c.id));
    const extras = derivedSharedCategories.filter(c => !seen.has(c.id));
    return [...localCats, ...extras];
  }, [categoryGroups, derivedSharedCategories]);

  const mergedTags = useMemo(() => {
    const map = new Map<string, (typeof tags)[number]>();
    for (const item of tags) {
      map.set(item.name.toLowerCase(), item);
    }
    for (const item of derivedSharedTags) {
      if (!map.has(item.name.toLowerCase())) {
        map.set(item.name.toLowerCase(), item);
      }
    }
    return Array.from(map.values()).filter(
      item =>
        !item.isArchived ||
        selectedTags.includes(item.name) ||
        selectedTags.includes(item.id)
    );
  }, [tags, derivedSharedTags, selectedTags]);

  const selectablePeople = useMemo(() => {
    const map = new Map<string, (typeof people)[number]>();
    for (const p of people) {
      map.set(p.id, p);
    }
    for (const p of derivedSharedPeople) {
      if (!map.has(p.id)) {
        map.set(p.id, p);
      }
    }
    if (
      transaction?.owedByPersonId &&
      !map.has(transaction.owedByPersonId) &&
      transaction.owedByPersonSnapshot
    ) {
      map.set(transaction.owedByPersonId, {
        id: transaction.owedByPersonId,
        name: transaction.owedByPersonSnapshot.name,
        emoji: transaction.owedByPersonSnapshot.emoji || '👤',
        createdAt: transaction.createdAt,
      });
    }
    return Array.from(map.values()).filter(
      p => !p.isArchived || p.id === transaction?.owedByPersonId
    );
  }, [people, derivedSharedPeople, transaction]);

  const currentCategory = useMemo(
    () => allCategories.find(c => c.id === categoryId),
    [allCategories, categoryId]
  );

  const availableSubcategories: Subcategory[] = useMemo(() => {
    return currentCategory?.subcategories || [];
  }, [currentCategory]);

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

  const isBalanceAdjustment = transaction?.varianceTag === 'balance_adjustment';
  const isIncome = isBalanceAdjustment
    ? adjustmentType === 'income'
    : transaction?.type === 'income';
  const isTransfer = transaction?.type === 'transfer';
  const canEditSubItems =
    !isIncome && !isTransfer && !isBalanceAdjustment;
  const hasSubItems = canEditSubItems && subItems.length > 0;
  const hasPerSubItemOwed = hasSubItems && subItems.some(s => Boolean(s.owedByPersonId));
  const isForeign = !isTransfer && originalCurrency !== txMainCurrency;
  const parsedOriginalAmount = parseItalianNumber(originalAmount || '0');
  const parsedMainAmount = parseItalianNumber(amount || '0');
  const parsedRate = parseItalianNumber(exchangeRateStr || '1') || 1;
  const activeReferenceTotal = isForeign ? parsedOriginalAmount : parsedMainAmount;

  const relevantCategories = allCategories.filter(
    c =>
      c.id === categoryId ||
      (transaction?.varianceTag === 'balance_adjustment' && c.id === 'cat-balance-adjustment') ||
      (isIncome ? c.kind === 'income' : c.kind !== 'income')
  );

  const isInvalidAmount = isForeign
    ? !Number.isFinite(parsedOriginalAmount) ||
      parsedOriginalAmount <= 0 ||
      !Number.isFinite(parsedMainAmount) ||
      parsedMainAmount <= 0
    : !Number.isFinite(parsedMainAmount) || parsedMainAmount <= 0;

  const invalidSubItemReason = useMemo(() => {
    if (!hasSubItems) return null;
    for (const s of subItems) {
      if (!s.name.trim()) {
        return isIt
          ? 'Inserisci un nome per ogni sotto-voce.'
          : 'Enter a name for every sub-item.';
      }
      const amt = round2(parseItalianNumber(s.amountStr || '0'));
      if (!Number.isFinite(amt) || amt <= 0) {
        return isIt
          ? `Importo non valido per "${s.name.trim()}".`
          : `Invalid amount for "${s.name.trim()}".`;
      }
      if (s.owedByPersonId) {
        const owed = round2(parseItalianNumber(s.owedAmountStr || '0'));
        if (owed > amt + 0.001) {
          return isIt
            ? `La quota dovuta per "${s.name.trim()}" supera il suo importo.`
            : `Owed amount for "${s.name.trim()}" exceeds its item amount.`;
        }
      }
    }
    return null;
  }, [hasSubItems, subItems, isIt]);

  const isOwedExceeded = Boolean(
    !hasPerSubItemOwed &&
      owedPersonId &&
      parseItalianNumber(owedAmount || '0') > (activeReferenceTotal || 0) + 0.001
  );

  const isInvalidTransferAccounts = Boolean(
    isTransfer && (!toAccountId || toAccountId === accountId)
  );

  const syncParentTotalFromSubItems = (
    nextItems: SubItemDraft[],
    activeRate = parsedRate,
    activeIsForeign = isForeign
  ) => {
    if (nextItems.length === 0) return;
    const sum = round2(
      nextItems.reduce((acc, item) => acc + Math.max(0, parseItalianNumber(item.amountStr || '0')), 0)
    );
    if (activeIsForeign) {
      setOriginalAmount(numberToInputString(sum));
      setAmount(numberToInputString(round2(sum * activeRate)));
    } else {
      setAmount(numberToInputString(sum));
    }
  };

  const handleUpdateSubItems = (updater: (prev: SubItemDraft[]) => SubItemDraft[]) => {
    setSubItems(prev => {
      const next = updater(prev);
      if (next.length > 0) {
        syncParentTotalFromSubItems(next);
      }
      return next;
    });
  };

  const handleAddSubItem = () => {
    if (subItems.length >= 80) return;
    setSubItems(prev => {
      let next: SubItemDraft[];
      if (prev.length === 0) {
        const currentTotal = Math.max(0, round2(activeReferenceTotal || 0));
        const starterName = (note || autoTitlePreview || (isIt ? 'Voce 1' : 'Item 1')).trim();
        const inferredFirst = inferSubItemType(starterName) || '';
        next = [
          {
            id: `sub-${Date.now()}-1`,
            name: starterName,
            amountStr: numberToInputString(currentTotal),
            itemType: inferredFirst,
            categoryId: '',
            subcategoryId: '',
            owedByPersonId: owedPersonId || '',
            owedAmountStr: owedPersonId
              ? owedAmount || numberToInputString(currentTotal)
              : '',
            isSettled: owedPersonId ? isSettled : undefined,
            settledAt: owedPersonId ? transaction?.settledAt : undefined,
            settledRepaymentId: owedPersonId ? transaction?.settledRepaymentId : undefined,
          },
          {
            id: `sub-${Date.now()}-2`,
            name: '',
            amountStr: '0,00',
            itemType: '',
            categoryId: '',
            subcategoryId: '',
            owedByPersonId: '',
            owedAmountStr: '',
          },
        ];
      } else {
        next = [
          ...prev,
          {
            id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: '',
            amountStr: '0,00',
            itemType: '',
            categoryId: '',
            subcategoryId: '',
            owedByPersonId: '',
            owedAmountStr: '',
          },
        ];
      }
      syncParentTotalFromSubItems(next);
      return next;
    });
  };

  const handleSplitIntoSeparateExpenses = () => {
    if (!transaction) return;
    const res = splitGroupedTransaction(transaction.id);
    if (!res.success) {
      setSplitError(
        res.error ||
          (isIt ? 'Impossibile separare questa spesa multipla.' : 'Could not split this grouped expense.')
      );
      return;
    }
    if (res.previousTransaction && res.createdTransactions) {
      pushUndoNotice({
        kind: 'split',
        count: res.createdTransactions.length,
        snapshot: {
          restoreTxs: [res.previousTransaction],
          removeIds: res.createdTransactions.map(c => c.id),
        },
      });
    }
    if (onSaved) onSaved();
    onClose();
  };

  const executeExtractSubItem = (subItemId: string) => {
    if (!transaction) return;
    setSplitError(null);
    setExtractSuccessMessage(null);
    setPendingExtractItemId(null);

    const res = extractSubItemFromGroup(transaction.id, subItemId);
    if (!res.success) {
      setSplitError(
        res.error ||
          (isIt ? 'Impossibile estrarre questa voce.' : 'Could not extract this sub-item.')
      );
      return;
    }

    if (res.unwrapped) {
      if (res.previousTransaction) {
        const removeIds = [
          res.extractedTransaction?.id,
          res.updatedGroupTransaction?.id,
        ].filter((id): id is string => Boolean(id));
        pushUndoNotice({
          kind: 'extract',
          count: 1,
          snapshot: {
            restoreTxs: [res.previousTransaction],
            removeIds,
          },
        });
      }
      if (onSaved) onSaved();
      onClose();
      return;
    }

    const updatedTx = res.updatedGroupTransaction;
    if (updatedTx && updatedTx.subItems) {
      const txBaseCurr = updatedTx.mainCurrency || txMainCurrency;
      const txOrigCurr = updatedTx.originalCurrency || txBaseCurr;
      const isTxForeign = updatedTx.type !== 'transfer' && txOrigCurr !== txBaseCurr;
      const txRate = updatedTx.exchangeRate && updatedTx.exchangeRate > 0 ? updatedTx.exchangeRate : 1;

      const nextDrafts: SubItemDraft[] = updatedTx.subItems.map((s, idx) => {
        const rawAmt = isTxForeign
          ? s.originalAmount ?? (txRate > 0 ? round2(s.amount / txRate) : s.amount)
          : s.amount;
        const rawOwed = isTxForeign
          ? s.originalOwedAmount ??
            (s.owedAmount !== undefined && txRate > 0 ? round2(s.owedAmount / txRate) : rawAmt)
          : s.owedAmount ?? s.amount;
        return {
          id: s.id || `sub-${idx}-${Date.now()}`,
          name: s.name || '',
          amountStr: numberToInputString(rawAmt),
          itemType: s.itemType || '',
          categoryId: s.categoryId || '',
          subcategoryId: s.subcategoryId || '',
          owedByPersonId: s.owedByPersonId || '',
          owedAmountStr: s.owedByPersonId ? numberToInputString(rawOwed) : '',
          isSettled: s.isSettled,
          settledAt: s.settledAt,
          settledRepaymentId: s.settledRepaymentId,
          quantity: s.quantity,
        };
      });

      setSubItems(nextDrafts);
      setAmount(numberToInputString(updatedTx.amount));
      if (isTxForeign) {
        setOriginalAmount(numberToInputString(updatedTx.originalAmount ?? updatedTx.amount));
      }
      if (updatedTx.owedByPersonId) {
        const owedVal = isTxForeign
          ? updatedTx.originalOwedAmount ??
            (updatedTx.owedAmount !== undefined && txRate > 0
              ? round2(updatedTx.owedAmount / txRate)
              : updatedTx.originalAmount ?? updatedTx.amount)
          : updatedTx.owedAmount ?? updatedTx.amount;
        setOwedAmount(numberToInputString(owedVal));
      }
    } else {
      handleUpdateSubItems(prev => prev.filter(row => row.id !== subItemId));
    }

    setExtractSuccessMessage(
      isIt
        ? 'Voce estratta in una spesa separata.'
        : 'Extracted into a separate expense.'
    );
  };

  const handleRequestExtractSubItem = (subItemId: string) => {
    if (!transaction || !transaction.subItems) return;
    setSplitError(null);
    setExtractSuccessMessage(null);
    if (transaction.subItems.length <= 2) {
      setPendingExtractItemId(prev => (prev === subItemId ? null : subItemId));
      return;
    }
    executeExtractSubItem(subItemId);
  };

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
    if (
      !transaction ||
      isOwedExceeded ||
      isInvalidAmount ||
      isInvalidTransferAccounts ||
      Boolean(invalidSubItemReason)
    ) {
      return;
    }

    const numRate = isForeign ? (parseItalianNumber(exchangeRateStr) || 1) : 1;

    // Build normalized subItems if present
    let builtSubItems: TransactionSubItem[] | undefined;
    let numMainAmount = round2(parsedMainAmount);
    let numOrigAmount = isForeign ? round2(parsedOriginalAmount) : numMainAmount;

    if (hasSubItems) {
      const origDraftTotal = round2(
        subItems.reduce((sum, s) => sum + Math.max(0, round2(parseItalianNumber(s.amountStr || '0'))), 0)
      );
      if (isForeign) {
        numOrigAmount = origDraftTotal;
        numMainAmount = round2(origDraftTotal * numRate);
      } else {
        numMainAmount = origDraftTotal;
        numOrigAmount = origDraftTotal;
      }

      const rawSubs: TransactionSubItem[] = subItems.map(s => {
        const rawAmt = Math.max(0, round2(parseItalianNumber(s.amountStr || '0')));
        const mainSubAmt = isForeign ? round2(rawAmt * numRate) : rawAmt;
        const origSubAmt = isForeign ? rawAmt : undefined;

        const origSub = transaction.subItems?.find(prev => prev.id === s.id);
        let subMainOwed: number | undefined;
        let subOrigOwed: number | undefined;
        let subSettled: boolean | undefined;
        let subSettledAt: string | undefined;
        let subSettledRepaymentId: string | undefined;

        if (s.owedByPersonId) {
          const parsedSubOwed = s.owedAmountStr.trim() ? parseItalianNumber(s.owedAmountStr) : rawAmt;
          const rawOwed = round2(
            Math.min(
              rawAmt,
              Math.max(0, Number.isFinite(parsedSubOwed) ? parsedSubOwed : rawAmt)
            )
          );
          if (isForeign) {
            subOrigOwed = rawOwed;
            subMainOwed = Math.min(mainSubAmt, round2(rawOwed * numRate));
          } else {
            subMainOwed = Math.min(mainSubAmt, rawOwed);
          }
          if (origSub && origSub.owedByPersonId === s.owedByPersonId) {
            subSettled = Boolean(origSub.isSettled);
            subSettledAt = origSub.settledAt;
            subSettledRepaymentId = origSub.settledRepaymentId;
          } else {
            subSettled = false;
          }
        }

        return {
          id: s.id,
          name: s.name.trim().slice(0, 150),
          amount: mainSubAmt,
          originalAmount: origSubAmt,
          itemType: normalizeItemType(s.itemType) || undefined,
          categoryId: s.categoryId || undefined,
          subcategoryId: s.categoryId && s.subcategoryId ? s.subcategoryId : undefined,
          owedByPersonId: s.owedByPersonId || undefined,
          owedAmount: subMainOwed,
          originalOwedAmount: subOrigOwed,
          isSettled: subSettled,
          settledAt: subSettledAt,
          settledRepaymentId: subSettledRepaymentId,
          quantity: s.quantity && s.quantity > 1 ? round2(s.quantity) : undefined,
        };
      });

      // Reconcile any 1-cent FX rounding drift on largest sub-item
      const sumMainSubs = round2(rawSubs.reduce((sum, item) => sum + item.amount, 0));
      if (rawSubs.length > 0 && Math.abs(sumMainSubs - numMainAmount) > 0.0001) {
        let maxIdx = 0;
        for (let i = 1; i < rawSubs.length; i++) {
          if (rawSubs[i].amount > rawSubs[maxIdx].amount) maxIdx = i;
        }
        rawSubs[maxIdx].amount = round2(rawSubs[maxIdx].amount + (numMainAmount - sumMainSubs));
      }

      builtSubItems = rawSubs;
    }

    const parentGroup = categoryGroups.find(g =>
      g.categories.some(c => c.id === categoryId)
    );

    const effectiveOwedPersonId = hasPerSubItemOwed ? '' : owedPersonId;

    const rawParentOwedFallback = isForeign ? numOrigAmount : numMainAmount;
    const parsedParentOwed = owedAmount.trim() ? parseItalianNumber(owedAmount) : rawParentOwedFallback;
    let numOwedInput = effectiveOwedPersonId
      ? round2(Number.isFinite(parsedParentOwed) ? parsedParentOwed : rawParentOwedFallback)
      : undefined;

    const totalForParentOwedCap = isForeign ? numOrigAmount : numMainAmount;
    if (numOwedInput !== undefined) {
      numOwedInput = round2(Math.min(Math.max(0, numOwedInput), totalForParentOwedCap));
    }

    const numOrigOwed = !isIncome && !isTransfer && isForeign ? numOwedInput : undefined;
    const numMainOwed =
      !isIncome && !isTransfer && numOwedInput !== undefined
        ? isForeign
          ? Math.min(numMainAmount, round2(numOwedInput * numRate))
          : Math.min(numMainAmount, numOwedInput)
        : undefined;

    const fallbackAuto = computeAutoTitle(location, categoryId, subcategoryId);
    const trimmedNote = note.trim();
    const finalIsCustom = Boolean(isCustomTitle && trimmedNote);
    const finalNote = finalIsCustom ? trimmedNote : fallbackAuto;

    const legacyGroupObj = mergedTags.find(t => selectedTags.includes(t.name) || selectedTags.includes(t.id));

    const parsedRecv = isTransfer && receivedAmountStr.trim() ? round2(parseItalianNumber(receivedAmountStr)) : undefined;
    const validRecv = parsedRecv !== undefined && parsedRecv > 0 ? parsedRecv : undefined;
    const transferDiff =
      isTransfer && validRecv !== undefined && Math.abs(numMainAmount - validRecv) > 0.0001
        ? round2(numMainAmount - validRecv)
        : undefined;

    const preservedIsSettled = !effectiveOwedPersonId
      ? undefined
      : effectiveOwedPersonId === transaction.owedByPersonId
      ? Boolean(transaction.isSettled)
      : false;

    const previousSnapshot = JSON.parse(JSON.stringify(transaction)) as Transaction;

    updateTransaction(transaction.id, {
      ...(isBalanceAdjustment ? { type: adjustmentType } : {}),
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
      toAccountId: isTransfer ? toAccountId || undefined : undefined,
      categoryId: categoryId || undefined,
      subcategoryId: subcategoryId || undefined,
      groupId: parentGroup?.id,
      tags: !isIncome && !isTransfer && !isBalanceAdjustment ? selectedTags : isBalanceAdjustment ? ['balance_adjustment'] : undefined,
      occasionGroupId: !isIncome && !isTransfer && !isBalanceAdjustment ? legacyGroupObj?.id : undefined,
      owedByPersonId: !isIncome && !isTransfer && !isBalanceAdjustment ? effectiveOwedPersonId || undefined : undefined,
      owedAmount: !isBalanceAdjustment ? numMainOwed : undefined,
      originalOwedAmount: !isBalanceAdjustment ? numOrigOwed : undefined,
      isSettled: !isBalanceAdjustment ? preservedIsSettled : undefined,
      location: !isBalanceAdjustment ? location || undefined : undefined,
      subItems: canEditSubItems ? builtSubItems : undefined,
    });

    pushUndoNotice({
      kind: 'edit',
      count: 1,
      title: finalNote,
      snapshot: {
        restoreTxs: [previousSnapshot],
      },
    });

    if (onSaved) onSaved();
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

  return (
    <>
      <ResponsiveSheet
        isOpen={isOpen && !!transaction}
        onClose={onClose}
        zIndexClass={zIndexClass}
        maxWidthClass="sm:max-w-lg"
        cardClassName="text-xs"
      >
        {transaction && (
          <>
            {/* Sticky Header */}
            <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-zinc-100 dark:border-zinc-800 shrink-0 bg-white dark:bg-zinc-900">
              <div className="min-w-0 pr-2">
                <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                  {isBalanceAdjustment
                    ? isIt
                      ? 'Modifica Rettifica Saldo'
                      : 'Edit Balance Adjustment'
                    : isIt
                    ? 'Modifica Movimento'
                    : 'Edit Transaction'}
                </h3>
                <p className="text-zinc-500 dark:text-zinc-400 text-[11px] mt-0.5">
                  {isBalanceAdjustment
                    ? isIt
                      ? 'Aggiorna segno, importo, data, conto o note (escluso dalle statistiche)'
                      : 'Update direction, amount, date, account, or notes (excluded from stats)'
                    : isIt
                    ? 'Aggiorna dettagli, categoria, quota che ti devono o luogo'
                    : 'Update details, category, debt split, or location'}
                </p>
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

        {/* Scrollable Form Body */}
        <form id="edit-tx-form" onSubmit={handleSave} className="p-4 pt-3 sm:p-6 space-y-4 overflow-y-auto overflow-x-hidden flex-1 min-w-0">
          {/* Balance Adjustment Direction Toggle */}
          {isBalanceAdjustment && (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60">
              <span className="text-[11px] font-semibold text-sky-900 dark:text-sky-200">
                {isIt ? 'Direzione rettifica' : 'Adjustment direction'}
              </span>
              <div className="inline-flex items-center p-0.5 bg-sky-100/90 dark:bg-zinc-900 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => setAdjustmentType('expense')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    adjustmentType === 'expense'
                      ? 'bg-white dark:bg-zinc-800 text-sky-700 dark:text-sky-300 shadow-2xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  - Deficit
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustmentType('income')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    adjustmentType === 'income'
                      ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  + Surplus
                </button>
              </div>
            </div>
          )}

          {/* Amount, Currency & Date Row */}
          <div className="space-y-3 min-w-0">
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 min-w-0 max-w-full">
              <div className="min-w-0">
                <div className="flex items-center justify-between mb-1 gap-1">
                  <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] truncate">
                    {isForeign
                      ? `${isIt ? 'Importo Originale' : 'Original Amount'} (${originalCurrency})`
                      : isTransfer
                      ? `${isIt ? 'Importo Inviato' : 'Amount Sent'} (${getCurrencySymbol(txMainCurrency)})`
                      : `${t.common.amount} (${getCurrencySymbol(txMainCurrency)})`}
                  </label>
                  {!isTransfer && !isBalanceAdjustment && (
                    <button
                      type="button"
                      onClick={() => setIsCurrencyPickerOpen(true)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-[10px] font-mono font-bold text-zinc-800 dark:text-zinc-200 transition-colors cursor-pointer shrink-0"
                      title={isIt ? 'Cambia valuta' : 'Change currency'}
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
                    readOnly={hasSubItems}
                    placeholder="0,00"
                    value={originalAmount}
                    onChange={e => {
                      if (hasSubItems) return;
                      const nextOrig = normalizeDecimalInput(e.target.value);
                      setOriginalAmount(nextOrig);
                      const origNum = parseItalianNumber(nextOrig);
                      setAmount(numberToInputString(round2(origNum * parsedRate)));
                    }}
                    onBlur={() => {
                      if (hasSubItems) return;
                      const roundedOrig = roundDecimalString(originalAmount, false);
                      setOriginalAmount(roundedOrig);
                      const origNum = parseItalianNumber(roundedOrig);
                      setAmount(numberToInputString(round2(origNum * parsedRate)));
                    }}
                    className={`w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-sm font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300 ${
                      hasSubItems ? 'opacity-80 cursor-default' : ''
                    }`}
                  />
                ) : (
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    readOnly={hasSubItems}
                    placeholder="0,00"
                    value={amount}
                    onChange={e => {
                      if (hasSubItems) return;
                      setAmount(normalizeDecimalInput(e.target.value));
                    }}
                    onBlur={() => {
                      if (hasSubItems) return;
                      setAmount(roundDecimalString(amount, false));
                    }}
                    className={`w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-sm font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300 ${
                      hasSubItems ? 'opacity-80 cursor-default' : ''
                    }`}
                  />
                )}
                {hasSubItems && (
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1">
                    {isIt
                      ? `Somma automatica di ${subItems.length} sotto-voci`
                      : `Auto-summed from ${subItems.length} sub-items`}
                  </p>
                )}
                {isInvalidAmount && (
                  <p role="alert" className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400 mt-1">
                    {t.validation.invalidAmount}
                  </p>
                )}
              </div>

              <div className="min-w-0">
                <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                  {t.common.date}
                </label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                />
              </div>
            </div>

            {/* Foreign Currency Rate & Converted Main Amount Panel */}
            {isForeign && (
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 space-y-2.5 min-w-0">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {isIt ? 'Conversione Valuta' : 'Currency Conversion'} ({originalCurrency} → {txMainCurrency})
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
                        {isIt ? 'Conferma Tasso' : 'Confirm Rate'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isFetchingRate}
                      onClick={() => fetchRateForEdit(originalCurrency, date, originalAmount)}
                      className="px-2 py-0.5 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      title={isIt ? `Aggiorna tasso storico del ${date}` : `Fetch historical rate for ${date}`}
                    >
                      {isFetchingRate ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      <span>{isIt ? `Tasso ${date}` : `Fetch ${date} rate`}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 min-w-0">
                  <div className="min-w-0">
                    <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1 truncate">
                      {isIt ? 'Tasso' : 'Rate'} (1 {originalCurrency} = ? {txMainCurrency})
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
                          setAmount(numberToInputString(round2(parsedOriginalAmount * nextRate)));
                        }
                      }}
                      placeholder="0,5113"
                      className="w-full min-w-0 max-w-full px-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1 truncate">
                      {isIt ? 'Convertito' : 'Converted'} ({getCurrencySymbol(txMainCurrency)} {txMainCurrency})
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
                      onBlur={() => {
                        const roundedMain = roundDecimalString(amount, false);
                        setAmount(roundedMain);
                        const nextMain = parseItalianNumber(roundedMain);
                        if (parsedOriginalAmount > 0 && nextMain > 0) {
                          setExchangeRateStr(numberToInputString(nextMain / parsedOriginalAmount, false, 6));
                        }
                      }}
                      placeholder="0,00"
                      className="w-full min-w-0 max-w-full px-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                    />
                  </div>
                </div>

                {date !== initialDate && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-[10.5px] text-zinc-600 dark:text-zinc-300">
                    <span>
                      {isIt ? `Data cambiata al ${date}. Aggiornare il tasso storico?` : `Date changed to ${date}. Update historical rate?`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setInitialDate(date);
                        fetchRateForEdit(originalCurrency, date, originalAmount);
                      }}
                      className="font-bold text-zinc-950 dark:text-white underline cursor-pointer shrink-0"
                    >
                      {isIt ? 'Aggiorna tasso' : 'Update rate'}
                    </button>
                  </div>
                )}

                {isRateUnconfirmed && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-300 text-[10.5px] font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      {isIt
                        ? 'Tasso di riserva non confermato · Scarica tasso, modifica a mano o conferma.'
                        : 'Unconfirmed fallback rate · Fetch rate, adjust manually, or click Confirm Rate.'}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Transfer Received Amount & Difference Panel */}
            {isTransfer && (
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 items-end min-w-0">
                <div className="min-w-0">
                  <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1 truncate">
                    {isIt ? 'Importo Ricevuto' : 'Amount Received'} ({getCurrencySymbol(txMainCurrency)})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={receivedAmountStr}
                    onChange={e => setReceivedAmountStr(normalizeDecimalInput(e.target.value))}
                    onBlur={() => {
                      if (receivedAmountStr.trim()) {
                        setReceivedAmountStr(roundDecimalString(receivedAmountStr, true));
                      }
                    }}
                    placeholder={amount || '0,00'}
                    className="w-full min-w-0 max-w-full px-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs font-bold text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="pb-1.5 text-right min-w-0">
                  {receivedAmountStr.trim() && parseItalianNumber(receivedAmountStr) > 0 ? (
                    <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-300">
                      {isIt ? 'Diff. / Comm.:' : 'FX Diff / Fee:'}{' '}
                      <strong className="text-amber-700 dark:text-amber-400">
                        {formatCurrency(parsedMainAmount - parseItalianNumber(receivedAmountStr), txMainCurrency)}
                      </strong>
                    </span>
                  ) : (
                    <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500">
                      {isIt ? 'Lascia vuoto se uguale all’importo inviato' : 'Leave empty if received equals sent'}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Note / Description */}
          <div className="min-w-0">
            <div className="flex items-center justify-between mb-1 gap-2">
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                {isIt ? 'Titolo / Esercente' : 'Title / Merchant'}
              </label>
              {isCustomTitle ? (
                <div className="flex items-center gap-2 text-[10px]">
                  <span className="text-zinc-400 dark:text-zinc-500 font-medium">{isIt ? 'Personalizzato' : 'Custom'}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomTitle(false);
                      setNote(autoTitlePreview);
                    }}
                    className="font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white underline cursor-pointer"
                  >
                    {isIt ? 'Usa auto' : 'Use auto'}
                  </button>
                </div>
              ) : (
                <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium">
                  Auto
                  {autoNoteSource === 'location'
                    ? isIt ? ' · Luogo' : ' · Location'
                    : autoNoteSource === 'subcategory'
                    ? isIt ? ' · Sottocategoria' : ' · Sub-category'
                    : autoNoteSource === 'category'
                    ? isIt ? ' · Categoria' : ' · Category'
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
              className="w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
            />
          </div>

          {/* Dedicated Multiline Memo / Notes */}
          <div className="min-w-0">
            <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
              {isIt ? 'Dettagli / Promemoria (Opzionale)' : 'Notes / Memo (Optional)'}
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder={isIt ? 'Aggiungi dettagli, articoli o promemoria...' : 'Add details, itemization, receipt info, or reminders...'}
              className="w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300 resize-none"
            />
          </div>

          {/* Account Selector */}
          <div className="space-y-3">
            <div>
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1.5">
                {isTransfer
                  ? isIt ? 'Conto di Partenza' : 'From Account'
                  : isBalanceAdjustment
                  ? isIt ? 'Conto Rettificato' : 'Adjusted Account'
                  : adjustmentType === 'income' || transaction.type === 'income'
                  ? isIt ? 'Ricevuto su Conto' : 'Received In Account'
                  : isIt ? 'Pagato con Conto' : 'Paid With Account'}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {accounts.map(acc => {
                  const AccIcon = getIcon(acc.icon);
                  const isSelected = accountId === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        if (isTransfer && acc.id === toAccountId) {
                          setToAccountId(accountId);
                        }
                        setAccountId(acc.id);
                      }}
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
                        <div className="truncate flex items-center gap-1.5">
                          <span className="truncate">{acc.name}</span>
                          {acc.isShared &&
                            (() => {
                              const sharedWith = getSharedWithMembers(acc, currentUser?.uid);
                              return sharedWith.length > 0 ? (
                                <SharedAvatarStack
                                  members={sharedWith}
                                  size="xs"
                                  max={2}
                                  ringClassName={
                                    isSelected
                                      ? 'ring-2 ring-zinc-950 dark:ring-zinc-100'
                                      : 'ring-2 ring-zinc-50 dark:ring-zinc-800'
                                  }
                                />
                              ) : (
                                <Users
                                  className={`w-3 h-3 shrink-0 ${
                                    isSelected ? 'text-indigo-300 dark:text-indigo-600' : 'text-indigo-600 dark:text-indigo-400'
                                  }`}
                                />
                              );
                            })()}
                        </div>
                        <div
                          className={`text-[9.5px] uppercase font-mono leading-none mt-0.5 ${
                            isSelected ? 'text-zinc-300 dark:text-zinc-700' : 'text-zinc-400 dark:text-zinc-500'
                          }`}
                        >
                          {getLocalizedAccountTypeLabel(acc.type, language)}
                          {acc.isShared ? ` · ${t.common.shared}` : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {isTransfer && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                    {isIt ? 'Conto di Destinazione' : 'To Account'}
                  </label>
                  {accountId && toAccountId && accountId !== toAccountId && (
                    <button
                      type="button"
                      onClick={() => {
                        const prevFrom = accountId;
                        setAccountId(toAccountId);
                        setToAccountId(prevFrom);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                      title={isIt ? 'Scambia conto di origine e destinazione' : 'Swap From and To accounts'}
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>{isIt ? 'Scambia Da ↔ A' : 'Swap From ↔ To'}</span>
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {accounts.map(acc => {
                    const AccIcon = getIcon(acc.icon);
                    const isSelected = toAccountId === acc.id;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          if (acc.id === accountId) {
                            setAccountId(toAccountId);
                          }
                          setToAccountId(acc.id);
                        }}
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
                          <div className="truncate flex items-center gap-1.5">
                            <span className="truncate">{acc.name}</span>
                            {acc.isShared &&
                              (() => {
                                const sharedWith = getSharedWithMembers(acc, currentUser?.uid);
                                return sharedWith.length > 0 ? (
                                  <SharedAvatarStack
                                    members={sharedWith}
                                    size="xs"
                                    max={2}
                                    ringClassName={
                                      isSelected
                                        ? 'ring-2 ring-zinc-950 dark:ring-zinc-100'
                                        : 'ring-2 ring-zinc-50 dark:ring-zinc-800'
                                    }
                                  />
                                ) : (
                                  <Users
                                    className={`w-3 h-3 shrink-0 ${
                                      isSelected ? 'text-indigo-300 dark:text-indigo-600' : 'text-indigo-600 dark:text-indigo-400'
                                    }`}
                                  />
                                );
                              })()}
                          </div>
                          <div
                            className={`text-[9.5px] uppercase font-mono leading-none mt-0.5 ${
                              isSelected ? 'text-zinc-300 dark:text-zinc-700' : 'text-zinc-400 dark:text-zinc-500'
                            }`}
                          >
                            {getLocalizedAccountTypeLabel(acc.type, language)}
                            {acc.isShared ? ` · ${t.common.shared}` : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {isInvalidTransferAccounts && (
                  <p role="alert" className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400 mt-1">
                    {isIt ? 'Seleziona un conto di destinazione diverso.' : 'Select a different destination account.'}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Main Category */}
          {!isTransfer && (
            <div>
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1">
                {t.common.category}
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
                ariaLabel={t.common.category}
                placeholder={t.quickLog.chooseCategory}
                options={[
                  { value: '', label: t.quickLog.chooseCategory },
                  ...relevantCategories.map(cat => {
                    const CatIcon = getIcon(cat.icon);
                    const catMembers = sharedCategoryMembers[cat.id] || [];
                    return {
                      value: cat.id,
                      label: getLocalizedCategoryName(cat.id, cat.name, language),
                      icon: (
                        <CatIcon
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: resolveCategoryColor(cat) }}
                        />
                      ),
                      trailing: catMembers.length > 0 ? (
                        <SharedAvatarStack members={catMembers} size="xs" max={2} />
                      ) : undefined,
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
                  {t.common.subcategory}
                </label>
                <button
                  type="button"
                  onClick={() => setIsAddingSubcategory(!isAddingSubcategory)}
                  className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>{isIt ? 'Nuova' : 'New Sub'}</span>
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
                        placeholder={isIt ? 'Nome sottocategoria...' : 'Subcategory name...'}
                        maxLength={100}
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
                        title={isIt ? 'Aggiungi sottocategoria' : 'Add sub-category'}
                        aria-label={isIt ? 'Aggiungi sottocategoria' : 'Add sub-category'}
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
                        title={t.common.cancel}
                        aria-label={t.common.cancel}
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
                  {isIt ? 'Nessuna (Generale)' : 'None (General)'}
                </button>
                {availableSubcategories.map(sub => {
                  const subMembers = sharedSubcategoryMembers[sub.id] || [];
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setSubcategoryId(sub.id);
                        if (!isCustomTitle) {
                          setNote(computeAutoTitle(location, categoryId, sub.id));
                        }
                      }}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
                        subcategoryId === sub.id
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-2xs'
                          : 'bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                      }`}
                    >
                      <span>{getLocalizedSubcategoryName(sub.id, sub.name, language)}</span>
                      {subMembers.length > 0 && (
                        <SharedAvatarStack members={subMembers} size="xs" max={2} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tags Multi-select (Expense only) */}
          {!isIncome && !isTransfer && !isBalanceAdjustment && mergedTags.length > 0 && (
            <div>
              <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1.5">
                {t.common.tags}
              </label>
              <div className="flex flex-wrap gap-1.5 p-2 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200 dark:border-zinc-700">
                {mergedTags.map(tag => {
                  const isSelected = selectedTags.includes(tag.name) || selectedTags.includes(tag.id);
                  const tagMembers =
                    sharedTagMembers[tag.id] ||
                    sharedTagMembers[tag.name.toLowerCase()] ||
                    [];
                  return (
                    <motion.button
                      key={tag.id}
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={() => {
                        setSelectedTags(prev => {
                          if (prev.includes(tag.name) || prev.includes(tag.id)) {
                            return prev.filter(name => name !== tag.name && name !== tag.id);
                          }
                          return [...prev, tag.name];
                        });
                      }}
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-[background-color,border-color,box-shadow,color] duration-120 cursor-pointer border ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                      }`}
                    >
                      <EmojiGlyph emoji={tag.emoji} fallback="🏷️" />
                      <span>#{tag.name}</span>
                      {tagMembers.length > 0 && (
                        <SharedAvatarStack
                          members={tagMembers}
                          size="xs"
                          max={2}
                          ringClassName={isSelected ? 'ring-2 ring-indigo-600' : 'ring-2 ring-white dark:ring-zinc-800'}
                        />
                      )}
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

          {/* Sub-items Section (Grouped Expense / Itemization) */}
          {canEditSubItems && (
            <div className="space-y-2.5 p-3 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/35">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Layers className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-300 shrink-0" />
                  <span className="font-bold text-zinc-700 dark:text-zinc-200 uppercase tracking-wider text-[10px]">
                    {t.movements.subItemsTitle}
                    {hasSubItems ? ` (${subItems.length})` : ''}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {transaction.subItems && transaction.subItems.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSplitIntoSeparateExpenses}
                      className="px-2 py-1 rounded-lg text-[10.5px] font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors inline-flex items-center gap-1 cursor-pointer"
                      title={t.movements.splitGroupAction}
                    >
                      <Split className="w-3 h-3" />
                      <span className="hidden sm:inline">{t.movements.splitGroupAction}</span>
                      <span className="sm:hidden">{isIt ? 'Separa' : 'Split'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={subItems.length >= 80}
                    onClick={handleAddSubItem}
                    className="px-2.5 py-1 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40 text-[10.5px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3 stroke-[2.5]" />
                    <span>
                      {hasSubItems
                        ? isIt
                          ? 'Aggiungi voce'
                          : 'Add item'
                        : isIt
                        ? 'Aggiungi sotto-voci'
                        : 'Add sub-items'}
                    </span>
                  </button>
                </div>
              </div>

              {splitError && (
                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">
                  {splitError}
                </div>
              )}

              {extractSuccessMessage && (
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{extractSuccessMessage}</span>
                </div>
              )}

              {hasSubItems ? (
                <div className="space-y-2">
                  {subItems.map((item, idx) => {
                    const activeCurr = isForeign ? originalCurrency : txMainCurrency;
                    const activeSym = getCurrencySymbol(activeCurr);
                    const itemAmtNum = Math.max(0, round2(parseItalianNumber(item.amountStr || '0')));
                    const isCustomItemType =
                      Boolean(item.itemType) &&
                      !SUBITEM_TYPE_PRESETS.some(p => p.id === item.itemType.toLowerCase());
                    const itemCat = allCategories.find(c => c.id === (item.categoryId || categoryId));
                    const typeColor = item.itemType ? getItemTypeColor(item.itemType, idx) : '#a1a1aa';
                    const isSavedSubItem = Boolean(
                      transaction.subItems?.some(orig => orig.id === item.id)
                    );
                    const isConfirmingExtract = pendingExtractItemId === item.id;
                    const remainingOtherItem =
                      isConfirmingExtract && transaction.subItems
                        ? transaction.subItems.find(orig => orig.id !== item.id)
                        : null;
                    const qtyValue =
                      item.quantity && Number.isFinite(item.quantity) && item.quantity > 1
                        ? item.quantity
                        : 1;

                    return (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: typeColor }}
                          />
                          <input
                            type="text"
                            value={item.name}
                            onChange={e => {
                              const val = e.target.value;
                              handleUpdateSubItems(prev =>
                                prev.map(row => (row.id === item.id ? { ...row, name: val } : row))
                              );
                            }}
                            onBlur={() => {
                              if (!item.itemType && item.name.trim()) {
                                const suggested = inferSubItemType(item.name);
                                if (suggested) {
                                  handleUpdateSubItems(prev =>
                                    prev.map(row =>
                                      row.id === item.id ? { ...row, itemType: suggested } : row
                                    )
                                  );
                                }
                              }
                            }}
                            placeholder={
                              isIt ? `Voce #${idx + 1} (es. Petto di pollo)` : `Item #${idx + 1} (e.g. Chicken breast)`
                            }
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-950 dark:text-white focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                          />

                          <div className="flex items-center bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 w-24 shrink-0">
                            <span className="text-[11px] font-mono text-zinc-400 mr-1">
                              {activeSym}
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.amountStr}
                              onChange={e => {
                                const nextAmt = normalizeDecimalInput(e.target.value);
                                handleUpdateSubItems(prev =>
                                  prev.map(row =>
                                    row.id === item.id ? { ...row, amountStr: nextAmt } : row
                                  )
                                );
                              }}
                              onBlur={() => {
                                const rounded = roundDecimalString(item.amountStr || '0', false);
                                handleUpdateSubItems(prev =>
                                  prev.map(row =>
                                    row.id === item.id ? { ...row, amountStr: rounded } : row
                                  )
                                );
                              }}
                              className="w-full py-1.5 bg-transparent font-mono text-xs font-bold text-right text-zinc-950 dark:text-white focus:outline-none tabular-nums"
                            />
                          </div>

                          {isSavedSubItem && (
                            <button
                              type="button"
                              onClick={() => handleRequestExtractSubItem(item.id)}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                                isConfirmingExtract
                                  ? 'text-amber-700 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/40'
                                  : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                              }`}
                              title={isIt ? 'Estrai come spesa separata' : 'Extract as separate expense'}
                              aria-label={isIt ? 'Estrai come spesa separata' : 'Extract as separate expense'}
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              if (pendingExtractItemId === item.id) setPendingExtractItemId(null);
                              handleUpdateSubItems(prev => prev.filter(row => row.id !== item.id));
                            }}
                            className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer shrink-0"
                            title={t.common.delete}
                            aria-label={t.common.delete}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {isConfirmingExtract && (
                          <div className="p-2.5 rounded-lg bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 space-y-2">
                            <div className="flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                              <span>
                                {isIt
                                  ? `Estraendo "${item.name.trim() || 'questa voce'}" rimarrà una sola voce (${
                                      remainingOtherItem?.name || 'voce rimanente'
                                    }), che verrà convertita automaticamente in una spesa normale.`
                                  : `Extracting "${item.name.trim() || 'this item'}" leaves only 1 item (${
                                      remainingOtherItem?.name || 'remaining item'
                                    }), which will automatically unwrap into a normal expense.`}
                              </span>
                            </div>
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPendingExtractItemId(null)}
                                className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors cursor-pointer"
                              >
                                {t.common.cancel}
                              </button>
                              <button
                                type="button"
                                onClick={() => executeExtractSubItem(item.id)}
                                className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-600 text-white hover:bg-amber-700 transition-colors cursor-pointer"
                              >
                                {isIt ? 'Estrai e separa' : 'Extract & Unwrap'}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Quantity, Type tag, Category override, and Per-item Owed controls */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          <div className="h-8 px-2 rounded-lg bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-1">
                            <span className="text-[10.5px] font-semibold text-zinc-500 dark:text-zinc-400">
                              {isIt ? 'Qtà' : 'Qty'}
                            </span>
                            <div className="flex items-center gap-1">
                              <span className="text-[11px] font-mono text-zinc-400">×</span>
                              <input
                                type="number"
                                min={1}
                                step={1}
                                value={qtyValue}
                                onChange={e => {
                                  const raw = parseInt(e.target.value, 10);
                                  const nextQty = Number.isFinite(raw) && raw > 1 ? raw : undefined;
                                  handleUpdateSubItems(prev =>
                                    prev.map(row =>
                                      row.id === item.id ? { ...row, quantity: nextQty } : row
                                    )
                                  );
                                }}
                                aria-label={isIt ? 'Quantità' : 'Quantity'}
                                className="w-10 bg-transparent text-right font-mono text-[11px] font-bold text-zinc-900 dark:text-zinc-100 tabular-nums focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="min-w-0">
                            <CustomSelect
                              size="compact"
                              value={item.itemType}
                              onChange={nextType => {
                                handleUpdateSubItems(prev =>
                                  prev.map(row =>
                                    row.id === item.id ? { ...row, itemType: nextType } : row
                                  )
                                );
                              }}
                              ariaLabel={t.movements.itemTypeLabel}
                              options={[
                                {
                                  value: '',
                                  label: isIt ? 'Tipo: Nessuno' : 'Type: None',
                                },
                                ...SUBITEM_TYPE_PRESETS.map((preset, presetIdx) => ({
                                  value: preset.id,
                                  label: getLocalizedItemTypeLabel(preset.id, language),
                                  colorDot: getItemTypeColor(preset.id, presetIdx),
                                })),
                                ...(isCustomItemType
                                  ? [{ value: item.itemType, label: item.itemType }]
                                  : []),
                              ]}
                            />
                          </div>

                          <div className="min-w-0">
                            <CustomSelect
                              size="compact"
                              value={item.categoryId}
                              onChange={nextCatId => {
                                handleUpdateSubItems(prev =>
                                  prev.map(row =>
                                    row.id === item.id
                                      ? { ...row, categoryId: nextCatId, subcategoryId: '' }
                                      : row
                                  )
                                );
                              }}
                              ariaLabel={t.common.category}
                              options={[
                                {
                                  value: '',
                                  label: isIt ? 'Cat: Principale' : 'Cat: Inherit parent',
                                },
                                ...relevantCategories
                                  .filter(
                                    c =>
                                      ![
                                        'cat-balance-adjustment',
                                        'cat-repayment-extras',
                                        'cat-unrecovered-debt',
                                      ].includes(c.id)
                                  )
                                  .map(c => {
                                    const SubRowCatIcon = getIcon(c.icon);
                                    return {
                                      value: c.id,
                                      label: getLocalizedCategoryName(c.id, c.name, language),
                                      icon: (
                                        <SubRowCatIcon
                                          className="w-3.5 h-3.5 shrink-0"
                                          style={{ color: resolveCategoryColor(c) }}
                                        />
                                      ),
                                    };
                                  }),
                              ]}
                            />
                          </div>

                          <div className="min-w-0">
                            <CustomSelect
                              size="compact"
                              align="right"
                              value={item.owedByPersonId}
                              onChange={nextPerson => {
                                handleUpdateSubItems(prev =>
                                  prev.map(row =>
                                    row.id === item.id
                                      ? {
                                          ...row,
                                          owedByPersonId: nextPerson,
                                          owedAmountStr: nextPerson
                                            ? row.owedAmountStr || row.amountStr || '0,00'
                                            : '',
                                          isSettled:
                                            nextPerson && nextPerson === row.owedByPersonId
                                              ? row.isSettled
                                              : false,
                                        }
                                      : row
                                  )
                                );
                              }}
                              ariaLabel={t.quickLog.owedBy}
                              options={[
                                {
                                  value: '',
                                  label: isIt ? 'Debito: Nessuno' : 'Owed: None',
                                },
                                ...selectablePeople.map(p => ({
                                  value: p.id,
                                  label: p.name,
                                })),
                              ]}
                            />
                          </div>
                        </div>

                        {/* Subcategory override if sub-item overrides category with subcategories */}
                        {item.categoryId && itemCat && (itemCat.subcategories?.length || 0) > 0 && (
                          <div className="flex items-center gap-2">
                            <div className="min-w-[180px] max-w-full">
                              <CustomSelect
                                size="compact"
                                triggerClassName="h-7"
                                value={item.subcategoryId}
                                onChange={nextSub => {
                                  handleUpdateSubItems(prev =>
                                    prev.map(row =>
                                      row.id === item.id ? { ...row, subcategoryId: nextSub } : row
                                    )
                                  );
                                }}
                                ariaLabel={t.common.subcategory}
                                options={[
                                  {
                                    value: '',
                                    label: isIt ? 'Sottocat: Generale' : 'Subcat: General',
                                  },
                                  ...itemCat.subcategories!.map(sc => ({
                                    value: sc.id,
                                    label: getLocalizedSubcategoryName(sc.id, sc.name, language),
                                    colorDot: resolveCategoryColor(itemCat, sc.id),
                                  })),
                                ]}
                              />
                            </div>
                          </div>
                        )}

                        {/* Per-item Owed Amount + Quick Split */}
                        {item.owedByPersonId && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-100 dark:border-zinc-800 text-[11px]">
                            <div className="flex items-center gap-1.5">
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                {isIt ? 'Dovuto:' : 'Owes:'}
                              </span>
                              <div className="flex items-center bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 w-20">
                                <span className="text-[10.5px] font-mono text-zinc-400 mr-1">
                                  {activeSym}
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={item.owedAmountStr}
                                  onChange={e => {
                                    const nextOwed = normalizeDecimalInput(e.target.value);
                                    handleUpdateSubItems(prev =>
                                      prev.map(row =>
                                        row.id === item.id
                                          ? { ...row, owedAmountStr: nextOwed }
                                          : row
                                      )
                                    );
                                  }}
                                  className="w-full py-1 bg-transparent font-mono text-[11px] font-bold text-right text-zinc-950 dark:text-white focus:outline-none tabular-nums"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateSubItems(prev =>
                                    prev.map(row =>
                                      row.id === item.id
                                        ? {
                                            ...row,
                                            owedAmountStr: numberToInputString(
                                              round2(itemAmtNum / 2)
                                            ),
                                          }
                                        : row
                                    )
                                  )
                                }
                                className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                              >
                                50%
                              </button>
                            </div>

                            {item.isSettled && (
                              <span className="text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                                ✓ {t.movements.settledBadge}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {invalidSubItemReason && (
                    <p
                      role="alert"
                      className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 px-1"
                    >
                      {invalidSubItemReason}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {isIt
                    ? 'Suddividi uno scontrino in sotto-voci con tag Tipo (es. carne, snack) e chi te lo deve per singolo articolo.'
                    : 'Break down a receipt into sub-items with Type tags (e.g. meat, snacks) and per-item owed tracking.'}
                </p>
              )}
            </div>
          )}

          {/* UN-NESTED Debt Recovery Section */}
          {!isIncome && !isTransfer && !isBalanceAdjustment && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px]">
                  {isIt ? 'Chi ti deve' : 'Owed'}
                </label>
                {!hasPerSubItemOwed && owedPersonId && (
                  <button
                    type="button"
                    onClick={() => {
                      setOwedPersonId('');
                      setOwedAmount('');
                      setIsSettled(false);
                    }}
                    className="text-[10px] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 font-semibold"
                  >
                    {isIt ? 'Rimuovi' : 'Clear owed'}
                  </button>
                )}
              </div>

              {hasPerSubItemOwed ? (
                <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-300 flex items-center justify-between gap-2">
                  <span>
                    {isIt
                      ? 'Gestito per singola sotto-voce nella sezione sopra.'
                      : 'Managed per sub-item in the section above.'}
                  </span>
                  <span className="font-mono font-bold tabular-nums shrink-0">
                    {formatCurrency(
                      round2(
                        subItems.reduce((sum, s) => {
                          if (!s.owedByPersonId) return sum;
                          const amt = Math.max(0, round2(parseItalianNumber(s.amountStr || '0')));
                          const parsedSubOwed = s.owedAmountStr.trim()
                            ? parseItalianNumber(s.owedAmountStr)
                            : amt;
                          const owed = Math.min(
                            amt,
                            Math.max(0, round2(Number.isFinite(parsedSubOwed) ? parsedSubOwed : amt))
                          );
                          return sum + owed;
                        }, 0)
                      ),
                      isForeign ? originalCurrency : txMainCurrency
                    )}
                  </span>
                </div>
              ) : (
                <>
                  <CustomSelect
                    value={owedPersonId}
                    onChange={val => {
                      setOwedPersonId(val);
                      if (val && !owedAmount) {
                        setOwedAmount((isForeign ? originalAmount : amount) || '0');
                      }
                    }}
                    ariaLabel={t.quickLog.owedBy}
                    options={[
                      { value: '', label: isIt ? 'Nessuno (Pagato interamente da me)' : 'None (Paid entirely by me)' },
                      ...selectablePeople.map(p => {
                        const pMembers = sharedPersonMembers[p.id] || [];
                        return {
                          value: p.id,
                          label: p.isArchived ? `${p.name} (${t.common.archived})` : p.name,
                          icon: <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />,
                          trailing: pMembers.length > 0 ? (
                            <SharedAvatarStack members={pMembers} size="xs" max={2} />
                          ) : undefined,
                        };
                      }),
                    ]}
                  />

                  <AnimatePresence initial={false}>
                    {owedPersonId && (() => {
                      const activeOwedCurr = isForeign ? originalCurrency : txMainCurrency;
                      const activeOwedSym = getCurrencySymbol(activeOwedCurr);
                      const parsedOwedInput = parseItalianNumber(owedAmount || '0');
                      const lockedMainEquivalent = isForeign
                        ? round2(parsedOwedInput * parsedRate)
                        : round2(parsedOwedInput);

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
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 min-w-0">
                          <div className="min-w-0">
                            <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1 truncate">
                              {t.quickLog.owedAmountLabel} ({activeOwedSym}{isForeign ? ` ${activeOwedCurr}` : ''})
                            </label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={owedAmount}
                              onChange={e => setOwedAmount(normalizeDecimalInput(e.target.value))}
                              onBlur={() => {
                                if (owedAmount.trim()) {
                                  setOwedAmount(roundDecimalString(owedAmount, false));
                                }
                              }}
                              placeholder="0,00"
                              className={`w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-mono text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none ${
                                isOwedExceeded
                                  ? 'border-rose-500 text-rose-600 dark:text-rose-400 focus:border-rose-500'
                                  : 'border-zinc-200 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-300'
                              }`}
                            />
                            {isForeign && (
                              <div className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 mt-1">
                                {isIt ? 'Equivalente:' : 'Locked equivalent:'}{' '}
                                <strong className="text-zinc-800 dark:text-zinc-200">{formatCurrency(lockedMainEquivalent, txMainCurrency)}</strong>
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
                                  const half = round2(activeReferenceTotal / 2).toFixed(2).replace('.', ',');
                                  setOwedAmount(half);
                                }}
                                className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                              >
                                50% ({formatCurrency(round2(activeReferenceTotal / 2), activeOwedCurr)})
                              </button>
                            </div>
                          </div>

                          <div className="min-w-0">
                            <label className="block font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-[10px] mb-1 truncate">
                              {isIt ? 'Stato Rimborso' : 'Repayment Status'}
                            </label>
                            <div
                              className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 ${
                                isSettled && owedPersonId === transaction.owedByPersonId
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                              }`}
                            >
                              {isSettled && owedPersonId === transaction.owedByPersonId ? (
                                <>
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                  <span>{isIt ? 'Saldato' : 'Repaid & Settled'}</span>
                                </>
                              ) : (
                                <>
                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                  <span>{isIt ? 'In attesa di rimborso' : 'Awaiting Repayment'}</span>
                                </>
                              )}
                            </div>
                            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 leading-tight">
                              {isIt
                                ? 'Salda o abbuona da Conti → Persone.'
                                : 'Settle or write off from Accounts → People.'}
                            </p>
                          </div>
                        </div>

                        {isOwedExceeded && (
                          <div role="alert" className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-[11px] font-semibold flex items-center gap-1.5">
                            <span>
                              {t.validation.owedExceedsAmount} ({formatCurrency(activeReferenceTotal, activeOwedCurr)})
                            </span>
                          </div>
                        )}
                          </div>
                        </motion.div>
                      );
                    })()}
                  </AnimatePresence>
                </>
              )}
            </div>
          )}

          {/* Location & Map Editor */}
          {!isBalanceAdjustment && (
            <TransactionMapEditor
              location={location}
              onChangeLocation={handleLocationChange}
            />
          )}
        </form>

        {/* Sticky Footer */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-zinc-100 dark:border-zinc-800 shrink-0 bg-zinc-50/70 dark:bg-zinc-900/70 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsDeleteModalOpen(true)}
            className="p-2 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors cursor-pointer"
            title={t.quickLog.deleteMovement}
            aria-label={t.quickLog.deleteMovement}
          >
            <Trash2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {t.common.cancel}
          </button>
          <motion.button
            type="submit"
            form="edit-tx-form"
            whileTap={
              !isOwedExceeded && !isInvalidAmount && !isInvalidTransferAccounts && !invalidSubItemReason
                ? { scale: 0.97 }
                : undefined
            }
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            disabled={
              isOwedExceeded ||
              isInvalidAmount ||
              isInvalidTransferAccounts ||
              Boolean(invalidSubItemReason)
            }
            className={`flex-1 py-2.5 text-xs font-semibold rounded-xl shadow-xs transition-colors cursor-pointer ${
              isOwedExceeded || isInvalidAmount || isInvalidTransferAccounts || invalidSubItemReason
                ? 'bg-zinc-300 dark:bg-zinc-800 text-zinc-400 dark:text-zinc-600 cursor-not-allowed'
                : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200'
            }`}
          >
            {isIt ? 'Salva Modifiche' : 'Save Changes'}
          </motion.button>
        </div>
          </>
        )}
      </ResponsiveSheet>

      {/* Delete Confirmation Modal */}
      <DeleteMovementModal
        isOpen={isDeleteModalOpen}
        transaction={transaction}
        zIndexClass="z-[125]"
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
        title={isIt ? 'Valuta Movimento' : 'Transaction Currency'}
        subtitle={isIt ? `Conversione in ${txMainCurrency} il ${date}` : `Converts to ${txMainCurrency} on ${date}`}
        zIndexClass="z-[125]"
      />
    </>
  );
};
