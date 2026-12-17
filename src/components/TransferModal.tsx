import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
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
import { TRANSLATIONS } from '../utils/i18n';
import { ACCORDION_TRANSITION } from '../utils/motion';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';
import { getSharedWithMembers } from '../utils/accountSharing';
import { X, ArrowRightLeft, Check, Users } from 'lucide-react';

interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultFromAccountId?: string;
  defaultToAccountId?: string;
}

export const TransferModal: React.FC<TransferModalProps> = ({
  isOpen,
  onClose,
  defaultFromAccountId,
  defaultToAccountId,
}) => {
  const { resolvedTheme } = useTheme();
  const { currentUser, accounts, calculatedBalances, transferFunds, mainCurrencySymbol, formatCurrency, formatEUR, language } = useLedger();
  const t = TRANSLATIONS[language];
  const isIt = language === 'it';
  const defaultNoteLabel = isIt ? 'Trasferimento tra conti' : 'Account transfer';

  const activeAccounts = accounts.filter(a => !a.isArchived);

  const [fromAccountId, setFromAccountId] = useState<string>(() => {
    return defaultFromAccountId && accounts.some(a => a.id === defaultFromAccountId && !a.isArchived)
      ? defaultFromAccountId
      : activeAccounts[0]?.id || '';
  });
  const [toAccountId, setToAccountId] = useState<string>(() => {
    return defaultToAccountId && accounts.some(a => a.id === defaultToAccountId && !a.isArchived)
      ? defaultToAccountId
      : activeAccounts[1]?.id || activeAccounts[0]?.id || '';
  });
  const [amountStr, setAmountStr] = useState<string>('');
  const [hasConversionDiff, setHasConversionDiff] = useState<boolean>(false);
  const [receivedAmountStr, setReceivedAmountStr] = useState<string>('');
  const [note, setNote] = useState<string>(defaultNoteLabel);
  const [date, setDate] = useState<string>(() => getLocalTodayDateString());
  const [error, setError] = useState<string>('');

  const activeAccountsRef = useRef(activeAccounts);
  activeAccountsRef.current = activeAccounts;
  const defaultNoteLabelRef = useRef(defaultNoteLabel);
  defaultNoteLabelRef.current = defaultNoteLabel;

  useEffect(() => {
    if (!isOpen) return;
    const currentAccounts = activeAccountsRef.current;
    const validFrom = defaultFromAccountId && currentAccounts.some(a => a.id === defaultFromAccountId)
      ? defaultFromAccountId
      : currentAccounts[0]?.id || '';

    const validTo = defaultToAccountId && currentAccounts.some(a => a.id === defaultToAccountId)
      ? defaultToAccountId
      : (currentAccounts.find(a => a.id !== validFrom)?.id || currentAccounts[1]?.id || validFrom);

    setFromAccountId(validFrom);
    setToAccountId(validTo);
    setAmountStr('');
    setNote(defaultNoteLabelRef.current);
    setDate(getLocalTodayDateString());
    setHasConversionDiff(false);
    setReceivedAmountStr('');
    setError('');
  }, [isOpen, defaultFromAccountId, defaultToAccountId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const fromAccount = activeAccounts.find(a => a.id === fromAccountId);
  const toAccount = activeAccounts.find(a => a.id === toAccountId);

  const fromBalance = fromAccount ? calculatedBalances[fromAccount.id] ?? fromAccount.initialBalance : 0;
  const toBalance = toAccount ? calculatedBalances[toAccount.id] ?? toAccount.initialBalance : 0;

  const parsedAmount = round2(parseItalianNumber(amountStr));
  const parsedReceived = hasConversionDiff && receivedAmountStr.trim()
    ? round2(parseItalianNumber(receivedAmountStr))
    : parsedAmount;
  const effectiveReceived = hasConversionDiff && parsedReceived > 0 ? parsedReceived : parsedAmount;
  const conversionDiff = parsedAmount > 0 ? round2(parsedAmount - effectiveReceived) : 0;

  const handleSwap = () => {
    const temp = fromAccountId;
    setFromAccountId(toAccountId);
    setToAccountId(temp);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedAmount <= 0) {
      setError(
        isIt
          ? `Inserisci un importo maggiore di ${formatCurrency(0)}.`
          : `Please enter an amount greater than ${formatCurrency(0)}.`
      );
      return;
    }
    if (hasConversionDiff && effectiveReceived <= 0) {
      setError(
        isIt
          ? `Inserisci un importo ricevuto maggiore di ${formatCurrency(0)}.`
          : `Please enter a received amount greater than ${formatCurrency(0)}.`
      );
      return;
    }
    if (fromAccountId === toAccountId) {
      setError(
        isIt
          ? 'Scegli due conti diversi per il trasferimento.'
          : 'Please choose two different accounts to transfer between.'
      );
      return;
    }
    if (!fromAccountId || !toAccountId) {
      setError(
        isIt
          ? 'Seleziona conti validi per il trasferimento.'
          : 'Please select valid accounts for the transfer.'
      );
      return;
    }

    const hasDiff = hasConversionDiff && Math.abs(conversionDiff) > 0.0001;

    transferFunds({
      fromAccountId,
      toAccountId,
      amount: parsedAmount,
      receivedAmount: hasConversionDiff ? effectiveReceived : undefined,
      conversionDifference: hasDiff ? conversionDiff : undefined,
      note: note.trim() || defaultNoteLabel,
      date,
    });

    onClose();
  };

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-50"
      maxWidthClass="sm:max-w-md"
    >
      <div className="p-4 pt-2 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 overflow-y-auto overflow-x-hidden flex-1 min-w-0">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                {isIt ? 'Sposta Fondi' : 'Move Money'}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {isIt ? 'Trasferimento istantaneo tra i tuoi conti' : 'Instant transfer between your accounts'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label={t.common.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-xl text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs min-w-0">
          {/* Amount Input */}
          <div className="space-y-2">
            <div>
              <label className="block text-[11px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                {hasConversionDiff
                  ? `${isIt ? 'Importo Inviato' : 'Amount Sent'} (${mainCurrencySymbol})`
                  : `${t.common.amount} (${mainCurrencySymbol})`}
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-zinc-400 dark:text-zinc-500 text-lg font-medium">
                  {mainCurrencySymbol}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={amountStr}
                  onChange={e => {
                    setAmountStr(normalizeDecimalInput(e.target.value));
                    setError('');
                  }}
                  onBlur={() => {
                    if (amountStr.trim()) {
                      setAmountStr(roundDecimalString(amountStr, true));
                    }
                  }}
                  placeholder="0,00"
                  autoFocus
                  className="w-full pl-11 pr-4 py-3 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl font-mono text-2xl font-bold text-zinc-950 dark:text-white focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-800 tabular-nums"
                />
              </div>
            </div>

            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  if (!hasConversionDiff && parsedAmount > 0 && !receivedAmountStr) {
                    setReceivedAmountStr(numberToInputString(parsedAmount));
                  }
                  setHasConversionDiff(prev => !prev);
                }}
                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {hasConversionDiff
                  ? isIt
                    ? '− Trasferimento esatto (nessuna commissione)'
                    : '− Exact transfer (no conversion fee)'
                  : isIt
                  ? '+ Registra commissione / importo ricevuto diverso'
                  : '+ Record exchange fee / different received amount'}
              </button>
              {hasConversionDiff && Math.abs(conversionDiff) > 0.0001 && (
                <span className="text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-400">
                  {isIt ? 'Diff:' : 'Diff:'} {formatCurrency(conversionDiff)}
                </span>
              )}
            </div>

            <AnimatePresence initial={false}>
              {hasConversionDiff && (
                <motion.div
                  key="transfer-conversion-diff"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={ACCORDION_TRANSITION}
                  className="overflow-hidden"
                >
                  <div className="p-2.5 bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-2xl space-y-1.5">
                    <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                      {isIt ? 'Importo Ricevuto' : 'Amount Received'} ({mainCurrencySymbol})
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-zinc-400 dark:text-zinc-500 text-sm font-medium">
                        {mainCurrencySymbol}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={receivedAmountStr}
                        onChange={e => {
                          setReceivedAmountStr(normalizeDecimalInput(e.target.value));
                          setError('');
                        }}
                        onBlur={() => {
                          if (receivedAmountStr.trim()) {
                            setReceivedAmountStr(roundDecimalString(receivedAmountStr, true));
                          }
                        }}
                        placeholder={amountStr || '0,00'}
                        className="w-full pl-9 pr-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-sm font-bold text-zinc-950 dark:text-white focus:outline-none focus:border-indigo-500 tabular-nums"
                      />
                    </div>
                    <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400">
                      {conversionDiff > 0
                        ? isIt
                          ? `Registra ${formatCurrency(conversionDiff)} come commissione / perdita cambio.`
                          : `Records ${formatCurrency(conversionDiff)} fee / conversion loss.`
                        : conversionDiff < 0
                        ? isIt
                          ? `Registra ${formatCurrency(Math.abs(conversionDiff))} come guadagno cambio.`
                          : `Records ${formatCurrency(Math.abs(conversionDiff))} conversion gain.`
                        : isIt
                        ? 'Inserisci l’importo ricevuto per calcolare la differenza.'
                        : 'Enter received amount to auto-calculate conversion difference.'}
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Account Route: From -> Swap -> To */}
          <div className="space-y-2 pt-1">
            <div>
              <label className="block text-[11px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">
                {isIt ? 'Conto di Partenza' : 'From Account'}
              </label>
              <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto pr-0.5">
                {activeAccounts.map(acc => {
                  const bal = calculatedBalances[acc.id] ?? acc.initialBalance;
                  const AccIcon = getIcon(acc.icon);
                  const isSelected = fromAccountId === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        setFromAccountId(acc.id);
                        setError('');
                      }}
                      className={`px-2.5 py-2 rounded-xl text-left flex items-center gap-2 border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100 shadow-xs'
                          : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200'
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
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate flex items-center gap-1.5">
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
                                <Users className="w-3 h-3 shrink-0 opacity-75" />
                              );
                            })()}
                        </div>
                        <div className={`text-[10px] font-mono truncate ${isSelected ? 'text-zinc-300 dark:text-zinc-700' : 'text-zinc-500 dark:text-zinc-400'}`}>
                          {formatEUR(bal)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Swap Button */}
            <div className="flex justify-center -my-1">
              <motion.button
                type="button"
                onClick={handleSwap}
                whileTap={{ scale: 0.85, rotate: 180 }}
                transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                className="p-1.5 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white shadow-xs transition-colors cursor-pointer"
                title={isIt ? 'Inverti conti' : 'Swap accounts'}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
              </motion.button>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">
                {isIt ? 'Conto di Destinazione' : 'To Account'}
              </label>
              <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto pr-0.5">
                {activeAccounts.map(acc => {
                  const bal = calculatedBalances[acc.id] ?? acc.initialBalance;
                  const AccIcon = getIcon(acc.icon);
                  const isSelected = toAccountId === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        setToAccountId(acc.id);
                        setError('');
                      }}
                      className={`px-2.5 py-2 rounded-xl text-left flex items-center gap-2 border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-600 dark:bg-indigo-500 text-white border-indigo-600 dark:border-indigo-500 shadow-xs'
                          : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200'
                      }`}
                    >
                      <AccIcon
                        className={`w-4 h-4 shrink-0 ${isSelected ? 'text-white' : ''}`}
                        style={!isSelected ? { color: resolveAccountColor(acc, resolvedTheme === 'dark') } : undefined}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate flex items-center gap-1.5">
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
                                      ? 'ring-2 ring-indigo-600 dark:ring-indigo-500'
                                      : 'ring-2 ring-zinc-50 dark:ring-zinc-800'
                                  }
                                />
                              ) : (
                                <Users className="w-3 h-3 shrink-0 opacity-75" />
                              );
                            })()}
                        </div>
                        <div className={`text-[10px] font-mono truncate ${isSelected ? 'text-indigo-100' : 'text-zinc-500 dark:text-zinc-400'}`}>
                          {formatEUR(bal)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Impact preview */}
          {parsedAmount > 0 && fromAccount && toAccount && (
            <div className="p-3 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200 dark:border-zinc-700/80 text-xs space-y-1">
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1.5">
                  {(() => {
                    const FromIcon = getIcon(fromAccount.icon);
                    return <FromIcon className="w-3 h-3 shrink-0" style={{ color: resolveAccountColor(fromAccount, resolvedTheme === 'dark') }} />;
                  })()}
                  <span>{fromAccount.name}:</span>
                </span>
                <span className="text-zinc-900 dark:text-zinc-200">{formatEUR(fromBalance - parsedAmount)}</span>
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1.5">
                  {(() => {
                    const ToIcon = getIcon(toAccount.icon);
                    return <ToIcon className="w-3 h-3 shrink-0" style={{ color: resolveAccountColor(toAccount, resolvedTheme === 'dark') }} />;
                  })()}
                  <span>{toAccount.name}:</span>
                </span>
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{formatEUR(toBalance + effectiveReceived)}</span>
              </div>
            </div>
          )}

          {/* Note & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 min-w-0 max-w-full">
            <div className="min-w-0">
              <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                {t.common.note}
              </label>
              <input
                type="text"
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder={isIt ? 'es. Trasferimento risparmi' : 'e.g. Savings deposit'}
                className="w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-1">
                {t.common.date}
              </label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full min-w-0 max-w-full px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="pt-2 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all active:scale-[0.98] cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              disabled={parsedAmount <= 0 || fromAccountId === toAccountId || !fromAccountId || !toAccountId}
              className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white disabled:opacity-40 transition-colors flex items-center justify-center gap-1.5 shadow-xs disabled:cursor-not-allowed cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{isIt ? 'Conferma Trasferimento' : 'Confirm Transfer'}</span>
            </motion.button>
          </div>
        </form>
      </div>
    </ResponsiveSheet>
  );
};
