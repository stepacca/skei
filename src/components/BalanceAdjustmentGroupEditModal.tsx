import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Landmark, Scale, Trash2, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { Transaction } from '../types';
import { resolveAccountColor } from '../utils/colors';
import { getCurrencySymbol } from '../utils/currencies';
import {
  getLocalTodayDateString,
  normalizeDecimalInput,
  numberToInputString,
  parseItalianNumber,
  round2,
  roundDecimalString,
} from '../utils/format';
import { TRANSLATIONS } from '../utils/i18n';
import { getIcon } from '../utils/icons';
import { CustomSelect } from './CustomSelect';
import { DeleteMovementModal } from './DeleteMovementModal';
import { ResponsiveSheet } from './ResponsiveSheet';

interface AdjustmentDraft {
  id: string;
  accountId: string;
  type: 'income' | 'expense';
  amountStr: string;
  note: string;
  notes: string;
  markedForDelete: boolean;
  mainCurrency: string;
}

interface BalanceAdjustmentGroupEditModalProps {
  isOpen: boolean;
  transactions: Transaction[];
  onClose: () => void;
  zIndexClass?: string;
}

export const BalanceAdjustmentGroupEditModal: React.FC<
  BalanceAdjustmentGroupEditModalProps
> = ({ isOpen, transactions, onClose, zIndexClass = 'z-[90]' }) => {
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    mainCurrency,
    formatCurrency,
    batchUpdateTransactions,
    batchDeleteTransactions,
    pushUndoNotice,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [date, setDate] = useState('');
  const [drafts, setDrafts] = useState<AdjustmentDraft[]>([]);
  const [isDeleteAllOpen, setIsDeleteAllOpen] = useState(false);

  const txIdsSignature = transactions.map(tx => tx.id).join('|');

  useEffect(() => {
    if (!isOpen || transactions.length === 0) return;
    setDate(transactions[0]?.date || getLocalTodayDateString());
    setDrafts(
      transactions.map(tx => ({
        id: tx.id,
        accountId: tx.accountId || accounts[0]?.id || '',
        type: tx.type === 'income' ? 'income' : 'expense',
        amountStr: numberToInputString(tx.amount),
        note: tx.note || '',
        notes: tx.notes || '',
        markedForDelete: false,
        mainCurrency: tx.mainCurrency || mainCurrency,
      }))
    );
    setIsDeleteAllOpen(false);
  }, [isOpen, txIdsSignature, transactions, accounts, mainCurrency]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleteAllOpen) {
        if (document.querySelector('[role="listbox"]')) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isDeleteAllOpen, onClose]);

  const activeDrafts = useMemo(
    () => drafts.filter(d => !d.markedForDelete),
    [drafts]
  );

  const invalidReason = useMemo(() => {
    if (!date) {
      return isIt ? 'Seleziona una data valida.' : 'Select a valid date.';
    }
    if (activeDrafts.length === 0) {
      return isIt
        ? 'Mantieni almeno una rettifica o elimina l’intero gruppo.'
        : 'Keep at least one adjustment or delete the entire group.';
    }
    for (const d of activeDrafts) {
      const val = round2(parseItalianNumber(d.amountStr || '0'));
      if (!Number.isFinite(val) || val <= 0) {
        const accName =
          accounts.find(a => a.id === d.accountId)?.name ||
          (isIt ? 'conto' : 'account');
        return isIt
          ? `Inserisci un importo valido per ${accName}.`
          : `Enter a valid amount for ${accName}.`;
      }
    }
    return null;
  }, [date, activeDrafts, accounts, isIt]);

  const netDelta = useMemo(() => {
    return round2(
      activeDrafts.reduce((sum, d) => {
        const amt = Math.max(0, round2(parseItalianNumber(d.amountStr || '0')));
        return sum + (d.type === 'income' ? amt : -amt);
      }, 0)
    );
  }, [activeDrafts]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (invalidReason) return;

    const idsToDelete = drafts.filter(d => d.markedForDelete).map(d => d.id);
    const updatesToApply = drafts
      .filter(d => !d.markedForDelete)
      .map(d => {
        const numAmt = round2(parseItalianNumber(d.amountStr || '0'));
        const acc = accounts.find(a => a.id === d.accountId);
        const fallbackNote = acc
          ? isIt
            ? `Rettifica saldo (${acc.name})`
            : `Balance adjustment (${acc.name})`
          : isIt
          ? 'Rettifica saldo'
          : 'Balance adjustment';

        return {
          id: d.id,
          partial: {
            date,
            accountId: d.accountId,
            type: d.type,
            amount: numAmt,
            note: d.note.trim() || fallbackNote,
            isNoteCustom: true,
            notes: d.notes.trim() || undefined,
          },
        };
      });

    const delRes =
      idsToDelete.length > 0
        ? batchDeleteTransactions(idsToDelete)
        : { deletedTxs: [], preReopenSnapshots: [], hadDebtReopened: false };
    const updRes =
      updatesToApply.length > 0
        ? batchUpdateTransactions(updatesToApply)
        : { updatedIds: [], previousSnapshots: [] };

    const restoreTxs = [
      ...delRes.deletedTxs,
      ...delRes.preReopenSnapshots,
      ...updRes.previousSnapshots,
    ];
    if (restoreTxs.length > 0) {
      pushUndoNotice({
        kind: 'batch_edit',
        count: delRes.deletedTxs.length + updRes.updatedIds.length,
        snapshot: {
          restoreTxs,
          clearDebtReopenedNotice: delRes.hadDebtReopened,
        },
      });
    }

    onClose();
  };

  const netSign = netDelta > 0.0001 ? '+' : netDelta < -0.0001 ? '-' : '';

  return (
    <>
      <ResponsiveSheet
        isOpen={isOpen && transactions.length > 0}
        onClose={onClose}
        zIndexClass={zIndexClass}
        maxWidthClass="sm:max-w-lg"
        cardClassName="text-xs"
      >
        {transactions.length > 0 && (
          <>
            {/* Sticky Header */}
            <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-zinc-100 dark:border-zinc-800 shrink-0 bg-white dark:bg-zinc-900">
              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <Scale className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-zinc-950 dark:text-white truncate">
                    {isIt ? 'Modifica Rettifiche di Saldo' : 'Edit Balance Adjustments'}
                  </h3>
                  <p className="text-zinc-500 dark:text-zinc-400 text-[11px] mt-0.5 truncate">
                    {isIt
                      ? `${activeDrafts.length} rettifiche · Escluse dalle statistiche`
                      : `${activeDrafts.length} adjustments · Excluded from stats`}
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

            {/* Scrollable Body */}
            <form
              id="edit-balance-adj-group-form"
              onSubmit={handleSave}
              className="p-4 pt-3 sm:p-6 space-y-4 overflow-y-auto overflow-x-hidden flex-1 min-w-0"
            >
              {/* Shared Date + Live Net Delta */}
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 sm:items-end">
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

                <div className="px-3 py-2 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60 text-right">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                    {isIt ? 'Saldo netto' : 'Net delta'}
                  </span>
                  <span
                    className={`font-mono font-bold text-sm tabular-nums ${
                      netDelta > 0.0001
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-sky-700 dark:text-sky-300'
                    }`}
                  >
                    {netSign}
                    {formatCurrency(Math.abs(netDelta), mainCurrency)}
                  </span>
                </div>
              </div>

              {/* All Adjustments List */}
              <div className="space-y-2.5">
                {drafts.map((item, idx) => {
                  if (item.markedForDelete) return null;
                  const acc = accounts.find(a => a.id === item.accountId);
                  const sym = getCurrencySymbol(item.mainCurrency);

                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-2xl bg-zinc-50/80 dark:bg-zinc-800/50 border border-zinc-200/90 dark:border-zinc-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <CustomSelect
                            size="compact"
                            surface="card"
                            value={item.accountId}
                            onChange={nextAccId => {
                              setDrafts(prev =>
                                prev.map(row =>
                                  row.id === item.id ? { ...row, accountId: nextAccId } : row
                                )
                              );
                            }}
                            ariaLabel={isIt ? `Conto #${idx + 1}` : `Account #${idx + 1}`}
                            options={accounts.map(a => {
                              const RowAccIcon = getIcon(a.icon, Landmark);
                              const rowColor = resolveAccountColor(a, resolvedTheme === 'dark');
                              return {
                                value: a.id,
                                label: a.name,
                                icon: (
                                  <RowAccIcon
                                    className="w-3.5 h-3.5 shrink-0"
                                    style={{ color: rowColor }}
                                  />
                                ),
                              };
                            })}
                          />
                        </div>

                        {/* Surplus / Deficit Direction Pill */}
                        <div className="inline-flex items-center p-0.5 bg-zinc-200/75 dark:bg-zinc-900 rounded-xl shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setDrafts(prev =>
                                prev.map(row =>
                                  row.id === item.id ? { ...row, type: 'expense' } : row
                                )
                              )
                            }
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer ${
                              item.type === 'expense'
                                ? 'bg-white dark:bg-zinc-800 text-sky-700 dark:text-sky-300 shadow-2xs'
                                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                            }`}
                          >
                            - {isIt ? 'Deficit' : 'Deficit'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDrafts(prev =>
                                prev.map(row =>
                                  row.id === item.id ? { ...row, type: 'income' } : row
                                )
                              )
                            }
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer ${
                              item.type === 'income'
                                ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                            }`}
                          >
                            + {isIt ? 'Surplus' : 'Surplus'}
                          </button>
                        </div>

                        {activeDrafts.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDrafts(prev =>
                                prev.map(row =>
                                  row.id === item.id ? { ...row, markedForDelete: true } : row
                                )
                              )
                            }
                            className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer shrink-0"
                            title={t.common.delete}
                            aria-label={t.common.delete}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2">
                        <input
                          type="text"
                          value={item.note}
                          onChange={e => {
                            const nextNote = e.target.value;
                            setDrafts(prev =>
                              prev.map(row =>
                                row.id === item.id ? { ...row, note: nextNote } : row
                              )
                            );
                          }}
                          placeholder={
                            isIt
                              ? `Rettifica saldo (${acc?.name || ''})`
                              : `Balance adjustment (${acc?.name || ''})`
                          }
                          className="w-full min-w-0 px-2.5 py-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-medium text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                        />

                        <div className="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 focus-within:border-zinc-950 dark:focus-within:border-zinc-300">
                          <span
                            className={`text-[11px] font-mono font-bold mr-1 ${
                              item.type === 'income'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-sky-600 dark:text-sky-400'
                            }`}
                          >
                            {item.type === 'income' ? '+' : '-'}
                            {sym}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={item.amountStr}
                            onChange={e => {
                              const nextAmt = normalizeDecimalInput(e.target.value);
                              setDrafts(prev =>
                                prev.map(row =>
                                  row.id === item.id ? { ...row, amountStr: nextAmt } : row
                                )
                              );
                            }}
                            onBlur={() => {
                              const rounded = roundDecimalString(item.amountStr || '0', false);
                              setDrafts(prev =>
                                prev.map(row =>
                                  row.id === item.id ? { ...row, amountStr: rounded } : row
                                )
                              );
                            }}
                            className="w-full py-1.5 bg-transparent font-mono text-xs font-bold text-right text-zinc-950 dark:text-white focus:outline-none tabular-nums"
                          />
                        </div>
                      </div>

                      <input
                        type="text"
                        value={item.notes}
                        onChange={e => {
                          const nextNotes = e.target.value;
                          setDrafts(prev =>
                            prev.map(row =>
                              row.id === item.id ? { ...row, notes: nextNotes } : row
                            )
                          );
                        }}
                        placeholder={
                          isIt ? 'Dettagli o promemoria (opzionale)...' : 'Details / memo (optional)...'
                        }
                        className="w-full min-w-0 px-2.5 py-1.5 bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-700/80 rounded-xl text-[11px] text-zinc-600 dark:text-zinc-300 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                      />
                    </div>
                  );
                })}
              </div>

              {invalidReason && (
                <p
                  role="alert"
                  className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 px-1"
                >
                  {invalidReason}
                </p>
              )}
            </form>

            {/* Sticky Footer */}
            <div className="px-4 py-3 sm:px-6 sm:py-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-zinc-100 dark:border-zinc-800 shrink-0 bg-zinc-50/70 dark:bg-zinc-900/70 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsDeleteAllOpen(true)}
                className="p-2 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-colors cursor-pointer"
                title={isIt ? 'Elimina tutte le rettifiche' : 'Delete all adjustments'}
                aria-label={isIt ? 'Elimina tutte le rettifiche' : 'Delete all adjustments'}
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
                form="edit-balance-adj-group-form"
                whileTap={!invalidReason ? { scale: 0.97 } : undefined}
                transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                disabled={Boolean(invalidReason)}
                className={`flex-1 py-2.5 text-xs font-semibold rounded-xl shadow-xs transition-colors cursor-pointer ${
                  invalidReason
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

      <DeleteMovementModal
        isOpen={isDeleteAllOpen}
        transaction={null}
        transactions={transactions}
        zIndexClass="z-[125]"
        onClose={() => setIsDeleteAllOpen(false)}
        onConfirm={() => {
          setIsDeleteAllOpen(false);
          onClose();
        }}
      />
    </>
  );
};
