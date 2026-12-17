import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { RecurringMovement, RecurrenceFrequency, TransactionType } from '../types';
import { formatDate, parseDate, formatFrequencyLabel } from '../utils/recurring';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import { useTheme } from '../context/ThemeContext';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString, roundDecimalString, round2 } from '../utils/format';
import {
  TRANSLATIONS,
  getLocalizedCategoryGroupName,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
  getLocalizedAccountTypeLabel,
} from '../utils/i18n';
import { CustomSelect } from './CustomSelect';
import { ResponsiveSheet } from './ResponsiveSheet';
import {
  X,
  Repeat,
  ArrowRightLeft,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Wallet,
  Tag,
  AlertCircle,
  Clock,
} from 'lucide-react';

export interface RecurringManageContentProps {
  onClose: () => void;
  editingRule?: RecurringMovement | null;
  hideHeader?: boolean;
}

interface RecurringManageModalProps extends RecurringManageContentProps {
  isOpen: boolean;
}

export const RecurringManageContent: React.FC<RecurringManageContentProps> = ({
  onClose,
  editingRule,
  hideHeader = false,
}) => {
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    categoryGroups,
    tags,
    mainCurrency,
    mainCurrencySymbol,
    addRecurringMovement,
    updateRecurringMovement,
    language,
  } = useLedger();
  const isIt = language === 'it';
  const validationT = TRANSLATIONS[language].validation;

  const todayStr = useMemo(() => formatDate(new Date()), []);

  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [accountId, setAccountId] = useState<string>('');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [subcategoryId, setSubcategoryId] = useState<string>('');
  const [occasionGroupId, setOccasionGroupId] = useState<string>('');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('monthly');
  const [interval, setIntervalVal] = useState<number>(1);
  const [dayOfMonth, setDayOfMonth] = useState<number>(1);
  const [dayOfWeek, setDayOfWeek] = useState<number>(1); // Monday default
  const [startDate, setStartDate] = useState<string>(todayStr);
  const [hasEndDate, setHasEndDate] = useState<boolean>(false);
  const [endDate, setEndDate] = useState<string>('');
  const [isActive, setIsActive] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Initialize or reset form when editingRule changes
  useEffect(() => {
    if (editingRule) {
      setType(editingRule.type);
      setAmount(editingRule.amount ? numberToInputString(editingRule.amount, true) : '');
      setNote(editingRule.note || '');
      setNotes(editingRule.notes || '');
      setAccountId(editingRule.accountId || '');
      setToAccountId(editingRule.toAccountId || '');
      setCategoryId(editingRule.categoryId || '');
      setSubcategoryId(editingRule.subcategoryId || '');
      const resolvedTagId = editingRule.occasionGroupId
        ? tags.find(
            tg =>
              tg.id === editingRule.occasionGroupId ||
              tg.name.trim().toLowerCase() === editingRule.occasionGroupId!.trim().toLowerCase()
          )?.id || editingRule.occasionGroupId
        : '';
      setOccasionGroupId(resolvedTagId);
      setFrequency(editingRule.frequency || 'monthly');
      setIntervalVal(editingRule.interval || 1);
      setDayOfMonth(editingRule.dayOfMonth || (editingRule.startDate ? parseDate(editingRule.startDate).getDate() : 1));
      setDayOfWeek(editingRule.dayOfWeek !== undefined ? editingRule.dayOfWeek : 1);
      setStartDate(editingRule.startDate || todayStr);
      setHasEndDate(!!editingRule.endDate);
      setEndDate(editingRule.endDate || '');
      setIsActive(editingRule.isActive !== undefined ? editingRule.isActive : true);
    } else {
      // Defaults for new rule
      setType('expense');
      setAmount('');
      setNote('');
      setNotes('');
      const defaultAcc = accounts.find(a => a.isDefault && !a.isArchived) || accounts.find(a => !a.isArchived);
      setAccountId(defaultAcc ? defaultAcc.id : accounts[0]?.id || '');
      const otherAcc = accounts.find(a => a.id !== defaultAcc?.id && !a.isArchived);
      setToAccountId(otherAcc ? otherAcc.id : '');
      setCategoryId('');
      setSubcategoryId('');
      setOccasionGroupId('');
      setFrequency('monthly');
      setIntervalVal(1);
      const todayDate = new Date();
      setDayOfMonth(todayDate.getDate());
      setDayOfWeek(todayDate.getDay());
      setStartDate(todayStr);
      setHasEndDate(false);
      setEndDate('');
      setIsActive(true);
    }
    setError(null);
  }, [editingRule, accounts, tags, todayStr]);

  // Adjust default category based on type
  const availableCategoryGroups = useMemo(() => {
    if (type === 'transfer') return [];
    return categoryGroups.filter(g => (type === 'income' ? g.kind === 'income' : g.kind !== 'income'));
  }, [categoryGroups, type]);

  const allAvailableCategories = useMemo(() => {
    return availableCategoryGroups.flatMap(g => g.categories);
  }, [availableCategoryGroups]);

  // If selected category does not match type, pick default
  useEffect(() => {
    if (type === 'transfer') {
      setCategoryId('');
      setSubcategoryId('');
    } else if (categoryId) {
      const match = allAvailableCategories.find(c => c.id === categoryId);
      if (!match) {
        setCategoryId(allAvailableCategories[0]?.id || '');
        setSubcategoryId('');
      }
    } else if (allAvailableCategories.length > 0) {
      setCategoryId(allAvailableCategories[0].id);
      setSubcategoryId('');
    }
  }, [type, allAvailableCategories, categoryId]);

  const selectedCategory = useMemo(() => {
    return allAvailableCategories.find(c => c.id === categoryId);
  }, [allAvailableCategories, categoryId]);

  // Synchronize dayOfMonth if user picks a start date
  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    try {
      const d = parseDate(val);
      if (frequency === 'monthly' || frequency === 'yearly') {
        setDayOfMonth(d.getDate());
      }
      if (frequency === 'weekly') {
        setDayOfWeek(d.getDay());
      }
    } catch {}
  };

  // Preview next due date
  const previewRule: RecurringMovement = useMemo(() => {
    return {
      id: editingRule?.id || 'temp',
      type,
      amount: parseItalianNumber(amount),
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : undefined,
      categoryId: type !== 'transfer' ? categoryId : undefined,
      subcategoryId: type !== 'transfer' ? subcategoryId : undefined,
      occasionGroupId: occasionGroupId || undefined,
      note: note.trim(),
      frequency,
      interval: Math.max(1, interval || 1),
      dayOfMonth,
      dayOfWeek,
      startDate: startDate || todayStr,
      endDate: hasEndDate && endDate ? endDate : undefined,
      nextDueDate: startDate || todayStr,
      isActive,
      createdAt: new Date().toISOString(),
    };
  }, [
    editingRule,
    type,
    amount,
    accountId,
    toAccountId,
    categoryId,
    subcategoryId,
    occasionGroupId,
    note,
    frequency,
    interval,
    dayOfMonth,
    dayOfWeek,
    startDate,
    hasEndDate,
    endDate,
    isActive,
    todayStr,
  ]);

  const naturalFrequencyText = useMemo(() => {
    return formatFrequencyLabel(previewRule, language);
  }, [previewRule, language]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = parseItalianNumber(amount);
    if (!amount || isNaN(numAmount) || numAmount <= 0) {
      setError(validationT.invalidAmount);
      return;
    }

    if (!accountId) {
      setError(isIt ? 'Seleziona un conto.' : 'Please select an account');
      return;
    }

    if (type === 'transfer') {
      if (!toAccountId) {
        setError(
          isIt
            ? 'Seleziona un conto di destinazione per il trasferimento.'
            : 'Please select a destination account for the transfer'
        );
        return;
      }
      if (toAccountId === accountId) {
        setError(
          isIt
            ? 'Il conto di destinazione deve essere diverso dal conto di origine.'
            : 'Destination account must be different from source account'
        );
        return;
      }
    }

    if (!startDate) {
      setError(isIt ? 'Inserisci una data di inizio valida.' : 'Please provide a valid start date');
      return;
    }

    if (hasEndDate && endDate && endDate < startDate) {
      setError(
        isIt
          ? 'La data di fine non può essere precedente alla data di inizio.'
          : 'End date cannot be earlier than start date'
      );
      return;
    }

    // Determine initial nextDueDate
    let calculatedNextDue = startDate;
    if (editingRule && editingRule.nextDueDate) {
      // If editing and start date didn't change, keep existing nextDueDate
      if (editingRule.startDate === startDate && editingRule.frequency === frequency) {
        calculatedNextDue = editingRule.nextDueDate;
      } else {
        calculatedNextDue = startDate;
      }
    }

    const payload: Omit<RecurringMovement, 'id' | 'createdAt'> = {
      type,
      amount: round2(numAmount),
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : undefined,
      categoryId: type !== 'transfer' ? (categoryId || undefined) : undefined,
      subcategoryId: type !== 'transfer' ? (subcategoryId || undefined) : undefined,
      occasionGroupId: occasionGroupId || undefined,
      note:
        note.trim() ||
        (type === 'transfer'
          ? isIt
            ? 'Trasferimento Programmato'
            : 'Scheduled Transfer'
          : isIt
          ? 'Movimento Ricorrente'
          : 'Recurring Movement'),
      notes: notes.trim() || undefined,
      frequency,
      interval: Math.max(1, interval || 1),
      dayOfMonth: frequency === 'monthly' || frequency === 'yearly' ? dayOfMonth : undefined,
      dayOfWeek: frequency === 'weekly' ? dayOfWeek : undefined,
      startDate,
      endDate: hasEndDate && endDate ? endDate : undefined,
      nextDueDate: calculatedNextDue,
      isActive,
      lastGeneratedDate: editingRule?.lastGeneratedDate,
      tags: ['recurring'],
    };

    if (editingRule) {
      updateRecurringMovement(editingRule.id, payload);
    } else {
      addRecurringMovement(payload);
    }

    onClose();
  };

  const typePillLayoutId = hideHeader ? 'recurring-type-pill-inline' : 'recurring-type-pill';

  return (
    <div className={hideHeader ? 'min-w-0' : 'flex flex-col flex-1 min-h-0 min-w-0'}>
      {!hideHeader && (
        <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-zinc-100 dark:border-zinc-900 bg-zinc-50/50 dark:bg-zinc-900/40 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shadow-xs shrink-0">
              <Repeat className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50 truncate">
                {editingRule
                  ? isIt
                    ? 'Modifica Movimento Ricorrente'
                    : 'Edit Recurring Movement'
                  : isIt
                  ? 'Nuovo Movimento Ricorrente'
                  : 'New Recurring Movement'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {isIt ? 'Registrato automaticamente alla scadenza' : 'Automatically posts when due'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-lg transition-colors cursor-pointer shrink-0"
            aria-label={TRANSLATIONS[language].common.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className={
          hideHeader
            ? 'space-y-4 min-w-0'
            : 'p-4 pt-3 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6 space-y-5 overflow-y-auto overflow-x-hidden flex-1 min-w-0'
        }
      >
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 p-3 text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-xl"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Type Selector (Segmented buttons) */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              {isIt ? 'Tipo di Movimento' : 'Movement Type'}
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-xl">
              <button
                type="button"
                onClick={() => setType('expense')}
                className={`relative z-10 flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  type === 'expense'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {type === 'expense' && (
                  <motion.div
                    layoutId={typePillLayoutId}
                    transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-800 -z-10 shadow-xs"
                  />
                )}
                <ArrowUpRight className="w-3.5 h-3.5" />
                {TRANSLATIONS[language].quickLog.expense}
              </button>
              <button
                type="button"
                onClick={() => setType('income')}
                className={`relative z-10 flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  type === 'income'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {type === 'income' && (
                  <motion.div
                    layoutId={typePillLayoutId}
                    transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-800 -z-10 shadow-xs"
                  />
                )}
                <ArrowDownLeft className="w-3.5 h-3.5" />
                {TRANSLATIONS[language].quickLog.income}
              </button>
              <button
                type="button"
                onClick={() => setType('transfer')}
                className={`relative z-10 flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  type === 'transfer'
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {type === 'transfer' && (
                  <motion.div
                    layoutId={typePillLayoutId}
                    transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-800 -z-10 shadow-xs"
                  />
                )}
                <ArrowRightLeft className="w-3.5 h-3.5" />
                {TRANSLATIONS[language].quickLog.transfer}
              </button>
            </div>
          </div>

          {/* Amount & Description */}
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3.5 min-w-0">
            <div className="space-y-1.5 min-w-0">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {TRANSLATIONS[language].common.amount} ({mainCurrency})
              </label>
              <div className="flex items-center bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 focus-within:ring-2 focus-within:ring-zinc-950 dark:focus-within:ring-zinc-100 transition-all min-w-0">
                <span className="text-sm font-semibold text-zinc-400 mr-2 shrink-0 select-none">
                  {mainCurrencySymbol}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={amount}
                  onChange={e => setAmount(normalizeDecimalInput(e.target.value))}
                  onBlur={() => setAmount(prev => roundDecimalString(prev))}
                  className="w-full min-w-0 py-2 text-sm font-semibold bg-transparent focus:outline-none text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                {isIt ? 'Descrizione / Esercente' : 'Description / Merchant'}
              </label>
              <input
                type="text"
                maxLength={255}
                placeholder={
                  type === 'transfer'
                    ? isIt
                      ? 'Accantonamento automatico'
                      : 'Auto-deposit savings'
                    : isIt
                    ? 'es. Spotify, Affitto, Stipendio'
                    : 'e.g. Spotify, Rent, Salary'
                }
                value={note}
                onChange={e => setNote(e.target.value)}
                className="w-full min-w-0 max-w-full px-3 py-2 text-sm bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-100 transition-all text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>

          {/* Account Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                {(() => {
                  const selectedAcc = accounts.find(a => a.id === accountId);
                  const AccIcon = selectedAcc ? getIcon(selectedAcc.icon) : Wallet;
                  return <AccIcon className="w-3.5 h-3.5 shrink-0" style={selectedAcc ? { color: resolveAccountColor(selectedAcc, resolvedTheme === 'dark') } : undefined} />;
                })()}
                <span>
                  {type === 'transfer'
                    ? isIt
                      ? 'Conto di Origine'
                      : 'From Account'
                    : TRANSLATIONS[language].common.account}
                </span>
              </label>
              <CustomSelect
                size="sm"
                value={accountId}
                onChange={setAccountId}
                ariaLabel={
                  type === 'transfer'
                    ? isIt
                      ? 'Conto di Origine'
                      : 'From Account'
                    : TRANSLATIONS[language].common.account
                }
                options={accounts
                  .filter(a => !a.isArchived)
                  .map(acc => {
                    const AccIcon = getIcon(acc.icon);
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
                  })}
              />
            </div>

            {type === 'transfer' ? (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  {(() => {
                    const destAcc = accounts.find(a => a.id === toAccountId);
                    const DestIcon = destAcc ? getIcon(destAcc.icon) : ArrowRightLeft;
                    return <DestIcon className="w-3.5 h-3.5 shrink-0" style={destAcc ? { color: resolveAccountColor(destAcc, resolvedTheme === 'dark') } : undefined} />;
                  })()}
                  <span>{isIt ? 'Conto di Destinazione' : 'To Account'}</span>
                </label>
                <CustomSelect
                  size="sm"
                  value={toAccountId}
                  onChange={setToAccountId}
                  ariaLabel={isIt ? 'Conto di Destinazione' : 'To Account'}
                  placeholder={isIt ? 'Seleziona destinazione...' : 'Select destination...'}
                  options={[
                    { value: '', label: isIt ? 'Seleziona destinazione...' : 'Select destination...' },
                    ...accounts
                      .filter(a => !a.isArchived && a.id !== accountId)
                      .map(acc => {
                        const DestIcon = getIcon(acc.icon);
                        return {
                          value: acc.id,
                          label: acc.name,
                          subtitle: getLocalizedAccountTypeLabel(acc.type, language),
                          icon: (
                            <DestIcon
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: resolveAccountColor(acc, resolvedTheme === 'dark') }}
                            />
                          ),
                        };
                      }),
                  ]}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-zinc-400" />
                  {TRANSLATIONS[language].common.category}
                </label>
                <CustomSelect
                  size="sm"
                  value={categoryId}
                  onChange={val => {
                    setCategoryId(val);
                    setSubcategoryId('');
                  }}
                  ariaLabel={TRANSLATIONS[language].common.category}
                  groups={availableCategoryGroups.map(grp => ({
                    label: getLocalizedCategoryGroupName(grp.id, grp.name, language),
                    options: grp.categories.map(cat => {
                      const CatIcon = getIcon(cat.icon);
                      return {
                        value: cat.id,
                        label: getLocalizedCategoryName(cat.id, cat.name, language),
                        icon: (
                          <CatIcon
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: cat.color || undefined }}
                          />
                        ),
                      };
                    }),
                  }))}
                />
              </div>
            )}
          </div>

          {/* Subcategory & Tag (if expense/income) */}
          {type !== 'transfer' && (() => {
            const hasSubcategories = Boolean(
              selectedCategory &&
                selectedCategory.subcategories &&
                selectedCategory.subcategories.length > 0
            );
            const selectableTags = tags.filter(t => !t.isArchived || t.id === occasionGroupId);
            const hasTags = selectableTags.length > 0;
            if (!hasSubcategories && !hasTags) return null;

            return (
              <div className={`grid grid-cols-1 ${hasSubcategories && hasTags ? 'sm:grid-cols-2' : ''} gap-3.5`}>
                {hasSubcategories && selectedCategory?.subcategories && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      {TRANSLATIONS[language].common.subcategory} ({TRANSLATIONS[language].common.optional})
                    </label>
                    <CustomSelect
                      size="sm"
                      value={subcategoryId}
                      onChange={setSubcategoryId}
                      ariaLabel={TRANSLATIONS[language].common.subcategory}
                      options={[
                        { value: '', label: isIt ? 'Nessuna / Predefinita' : 'None / Default' },
                        ...selectedCategory.subcategories.map(sub => ({
                          value: sub.id,
                          label: getLocalizedSubcategoryName(sub.id, sub.name, language),
                        })),
                      ]}
                    />
                  </div>
                )}

                {hasTags && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Tag ({TRANSLATIONS[language].common.optional})
                    </label>
                    <CustomSelect
                      size="sm"
                      value={occasionGroupId}
                      onChange={setOccasionGroupId}
                      ariaLabel="Tag"
                      options={[
                        { value: '', label: TRANSLATIONS[language].common.none },
                        ...selectableTags.map(t => ({
                          value: t.id,
                          label: `#${t.name}`,
                          emoji: t.emoji || '🏷️',
                        })),
                      ]}
                    />
                  </div>
                )}
              </div>
            );
          })()}

          {/* Recurrence Frequency */}
          <div className="space-y-3 pt-2 border-t border-zinc-100 dark:border-zinc-900">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                {isIt ? 'Pianificazione e Frequenza' : 'Schedule & Frequency'}
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-xl">
              {(
                [
                  { id: 'daily', label: isIt ? 'Giornaliero' : 'Daily' },
                  { id: 'weekly', label: isIt ? 'Settimanale' : 'Weekly' },
                  { id: 'monthly', label: isIt ? 'Mensile' : 'Monthly' },
                  { id: 'yearly', label: isIt ? 'Annuale' : 'Yearly' },
                  { id: 'custom', label: isIt ? 'Personaliz.' : 'Custom' },
                ] as { id: RecurrenceFrequency; label: string }[]
              ).map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFrequency(f.id)}
                  className={`py-1.5 px-2 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                    frequency === f.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Custom Interval Settings */}
            {frequency === 'custom' && (
              <div className="flex items-center gap-2 p-3 bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200/80 dark:border-zinc-800 rounded-xl">
                <span className="text-xs text-zinc-600 dark:text-zinc-400">
                  {isIt ? 'Ripeti ogni' : 'Repeat every'}
                </span>
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={interval}
                  onChange={e => setIntervalVal(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-16 px-2.5 py-1 text-sm font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-center text-zinc-900 dark:text-zinc-100"
                />
                <span className="text-xs text-zinc-600 dark:text-zinc-400">
                  {isIt ? 'giorni' : 'days'}
                </span>
              </div>
            )}

            {/* Weekly Day of Week Picker */}
            {frequency === 'weekly' && (
              <div className="space-y-1.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {isIt ? 'Ripeti il' : 'Repeat on'}
                </span>
                <div className="grid grid-cols-7 gap-1">
                  {(isIt
                    ? [
                        { label: 'D', day: 0 },
                        { label: 'L', day: 1 },
                        { label: 'M', day: 2 },
                        { label: 'M', day: 3 },
                        { label: 'G', day: 4 },
                        { label: 'V', day: 5 },
                        { label: 'S', day: 6 },
                      ]
                    : [
                        { label: 'S', day: 0 },
                        { label: 'M', day: 1 },
                        { label: 'T', day: 2 },
                        { label: 'W', day: 3 },
                        { label: 'T', day: 4 },
                        { label: 'F', day: 5 },
                        { label: 'S', day: 6 },
                      ]
                  ).map(({ label, day }) => (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setDayOfWeek(day)}
                      className={`h-8 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        dayOfWeek === day
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Monthly Day of Month Picker */}
            {frequency === 'monthly' && (
              <div className="flex flex-wrap items-center gap-2 p-3 bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200/80 dark:border-zinc-800 rounded-xl">
                <span className="text-xs text-zinc-600 dark:text-zinc-400">
                  {isIt ? 'Giorno del mese:' : 'Day of month:'}
                </span>
                <div className="w-24 shrink-0">
                  <CustomSelect
                    size="xs"
                    value={String(dayOfMonth)}
                    onChange={val => setDayOfMonth(parseInt(val, 10))}
                    ariaLabel={isIt ? 'Giorno del mese' : 'Day of month'}
                    options={Array.from({ length: 31 }, (_, i) => i + 1).map(d => {
                      const suffix = isIt
                        ? '°'
                        : d === 1 || d === 21 || d === 31
                        ? 'st'
                        : d === 2 || d === 22
                        ? 'nd'
                        : d === 3 || d === 23
                        ? 'rd'
                        : 'th';
                      return {
                        value: String(d),
                        label: `${d}${suffix}`,
                      };
                    })}
                  />
                </div>
                <span className="text-xs text-zinc-400">
                  {isIt ? '(adattato ai mesi più corti)' : '(adjusted for shorter months)'}
                </span>
              </div>
            )}

            {/* Start and End Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3.5 pt-2 min-w-0">
              <div className="space-y-1.5 min-w-0">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span>{isIt ? 'Prima Esecuzione / Inizio' : 'First Execution / Start Date'}</span>
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={e => handleStartDateChange(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3 py-2 text-sm bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-100 text-zinc-900 dark:text-zinc-100"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {isIt ? 'Data Fine' : 'End Date'}
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-zinc-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasEndDate}
                      onChange={e => setHasEndDate(e.target.checked)}
                      className="rounded border-zinc-300 dark:border-zinc-700 text-zinc-900 focus:ring-zinc-900"
                    />
                    {isIt ? 'Scade' : 'Expires'}
                  </label>
                </div>
                {hasEndDate ? (
                  <input
                    type="date"
                    value={endDate}
                    min={startDate}
                    onChange={e => setEndDate(e.target.value)}
                    className="w-full min-w-0 max-w-full px-3 py-2 text-sm bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-100 text-zinc-900 dark:text-zinc-100"
                  />
                ) : (
                  <div className="px-3 py-2 text-xs text-zinc-400 bg-zinc-50/50 dark:bg-zinc-900/30 border border-zinc-200/50 dark:border-zinc-800/50 rounded-xl">
                    {isIt ? 'Senza scadenza' : 'Never expires (indefinite)'}
                  </div>
                )}
              </div>
            </div>

            {/* Active / Paused Switch */}
            <div className="flex items-center justify-between p-3 bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200/80 dark:border-zinc-800 rounded-xl">
              <div>
                <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 block">
                  {isIt ? 'Stato Registrazione Automatica' : 'Automated Posting Status'}
                </span>
                <span className="text-xs text-zinc-500">
                  {isActive
                    ? isIt
                      ? 'Attiva — genera automaticamente i movimenti alla scadenza'
                      : 'Active — automatically generates movements when due'
                    : isIt
                    ? 'In pausa — la regola non genererà nuovi movimenti'
                    : 'Paused — rule will not generate movements'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsActive(!isActive)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  isActive ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    isActive ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Live Schedule Summary Banner */}
            <div className="p-3 bg-zinc-100 dark:bg-zinc-900 rounded-xl flex items-center gap-2.5 text-xs text-zinc-600 dark:text-zinc-300">
              <Repeat className="w-4 h-4 text-zinc-500 shrink-0" />
              <div>
                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                  {isIt ? 'Riepilogo pianificazione: ' : 'Schedule summary: '}
                </span>
                <span>{naturalFrequencyText}</span>
                <span className="text-zinc-400">
                  {' '}
                  · {isIt ? 'Dal' : 'Starts'} {startDate}
                </span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-900">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 rounded-xl transition-colors cursor-pointer"
            >
              {TRANSLATIONS[language].common.cancel}
            </button>
            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              className="px-5 py-2 text-xs font-medium bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 rounded-xl transition-all shadow-xs cursor-pointer"
            >
              {editingRule
                ? isIt
                  ? 'Salva Modifiche'
                  : 'Save Changes'
                : isIt
                ? 'Crea Regola Ricorrente'
                : 'Create Recurring Rule'}
            </motion.button>
          </div>
      </form>
    </div>
  );
};

export const RecurringManageModal: React.FC<RecurringManageModalProps> = ({
  isOpen,
  onClose,
  editingRule,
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
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-[100]"
      maxWidthClass="sm:max-w-lg"
      cardClassName="dark:bg-zinc-950"
    >
      <RecurringManageContent editingRule={editingRule} onClose={onClose} />
    </ResponsiveSheet>
  );
};
