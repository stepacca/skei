import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Trash2,
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  Scale,
} from 'lucide-react';
import { Transaction } from '../types';
import { useLedger } from '../context/LedgerContext';
import { getLocalizedCategoryName, TRANSLATIONS } from '../utils/i18n';
import { getIcon } from '../utils/icons';
import { resolveCategoryColor } from '../utils/colors';
import { round2 } from '../utils/format';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import { useScrollLock } from '../hooks/useBottomSheet';

export interface DeleteMovementModalProps {
  isOpen: boolean;
  transaction: Transaction | null;
  transactions?: Transaction[];
  onClose: () => void;
  onConfirm?: () => void;
  zIndexClass?: string;
}

export const DeleteMovementModal: React.FC<DeleteMovementModalProps> = ({
  isOpen,
  transaction,
  transactions: batchTransactions,
  onClose,
  onConfirm,
  zIndexClass = 'z-[120]',
}) => {
  const {
    batchDeleteTransactions,
    pushUndoNotice,
    formatCurrency,
    mainCurrency,
    language,
    transactions,
    accounts,
    categoryGroups,
    derivedSharedCategories,
  } = useLedger();
  const t = TRANSLATIONS[language];
  const isIt = language === 'it';
  const dateLocale = isIt ? 'it-IT' : 'en-GB';

  const liveTargetList = useMemo(
    () =>
      batchTransactions && batchTransactions.length > 0
        ? batchTransactions
        : transaction
        ? [transaction]
        : [],
    [batchTransactions, transaction]
  );

  // Preserve snapshot while AnimatePresence runs its exit transition even if parent clears selection onConfirm
  const cachedListRef = useRef<Transaction[]>([]);
  if (isOpen && liveTargetList.length > 0) {
    cachedListRef.current = liveTargetList;
  }
  const targetList = isOpen ? liveTargetList : cachedListRef.current;

  const sortedTargetList = useMemo(
    () =>
      [...targetList].sort((a, b) => {
        const dComp = (b.date || '').localeCompare(a.date || '');
        if (dComp !== 0) return dComp;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      }),
    [targetList]
  );

  const isBatch = sortedTargetList.length > 1;
  const primaryTx = sortedTargetList[0] || null;
  const allBalanceAdjustments =
    sortedTargetList.length > 0 &&
    sortedTargetList.every(item => item.varianceTag === 'balance_adjustment');

  const allCategories = useMemo(() => {
    const local = categoryGroups.flatMap(g => g.categories);
    const localIds = new Set(local.map(c => c.id));
    return [...local, ...derivedSharedCategories.filter(c => !localIds.has(c.id))];
  }, [categoryGroups, derivedSharedCategories]);

  useScrollLock(isOpen && sortedTargetList.length > 0);

  useEffect(() => {
    if (!isOpen || sortedTargetList.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, sortedTargetList.length, onClose]);

  if (typeof document === 'undefined') return null;

  const targetIdSet = new Set(sortedTargetList.map(item => item.id));
  const targetRepaymentIds = new Set<string>();
  for (const item of sortedTargetList) {
    const isRepayOrWriteOff =
      (item.type === 'income' && Boolean(item.tags?.includes('debt_repayment'))) ||
      item.varianceTag === 'unrecovered_discount' ||
      Boolean(item.isSettled);
    if (isRepayOrWriteOff && item.settledRepaymentId) {
      targetRepaymentIds.add(item.settledRepaymentId);
    }
    if (item.subItems) {
      for (const sub of item.subItems) {
        if (sub.isSettled && sub.settledRepaymentId) {
          targetRepaymentIds.add(sub.settledRepaymentId);
        }
      }
    }
  }

  const linkedDebtCount =
    targetRepaymentIds.size > 0
      ? transactions.reduce((count, tx) => {
          if (targetIdSet.has(tx.id)) return count;
          if (
            tx.isSettled &&
            tx.settledRepaymentId &&
            targetRepaymentIds.has(tx.settledRepaymentId) &&
            tx.owedByPersonId
          ) {
            count += 1;
          }
          if (tx.subItems && tx.subItems.length > 0) {
            for (const sub of tx.subItems) {
              if (
                sub.isSettled &&
                sub.settledRepaymentId &&
                targetRepaymentIds.has(sub.settledRepaymentId) &&
                sub.owedByPersonId
              ) {
                count += 1;
              }
            }
          }
          return count;
        }, 0)
      : 0;

  const [isDeleting, setIsDeleting] = useState(false);
  const deleteTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setIsDeleting(false);
    }
  }, [isOpen]);

  const handleDelete = () => {
    if (sortedTargetList.length === 0 || isDeleting) return;
    setIsDeleting(true);
    const idsToDelete = sortedTargetList.map(item => item.id);
    const singleTitle = sortedTargetList.length === 1 ? sortedTargetList[0].note : undefined;

    if (onConfirm) onConfirm();
    onClose();

    if (deleteTimerRef.current !== null) {
      window.clearTimeout(deleteTimerRef.current);
    }
    deleteTimerRef.current = window.setTimeout(() => {
      deleteTimerRef.current = null;
      const res = batchDeleteTransactions(idsToDelete);
      if (res.deletedTxs.length > 0) {
        pushUndoNotice({
          kind: res.deletedTxs.length > 1 ? 'batch_delete' : 'delete',
          count: res.deletedTxs.length,
          title:
            res.deletedTxs.length === 1
              ? singleTitle || res.deletedTxs[0].note
              : undefined,
          snapshot: {
            restoreTxs: [...res.deletedTxs, ...res.preReopenSnapshots],
            clearDebtReopenedNotice: res.hadDebtReopened,
          },
        });
      }
    }, 150);
  };

  const formatShortDate = (iso: string) => {
    if (!iso) return '';
    const d = new Date(`${iso}T00:00:00`);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(dateLocale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const getAccountLabel = (item: Transaction) => {
    const fromName =
      accounts.find(a => a.id === item.accountId)?.name ||
      item.fromAccountNameSnapshot ||
      (isIt ? 'Conto' : 'Account');
    if (item.type === 'transfer') {
      const toName =
        accounts.find(a => a.id === item.toAccountId)?.name ||
        item.toAccountNameSnapshot ||
        (isIt ? 'Conto' : 'Account');
      return `${fromName} → ${toName}`;
    }
    return fromName;
  };

  const getItemFallbackTitle = (item: Transaction) => {
    if (item.note?.trim()) return item.note.trim();
    if (item.categoryId) {
      const cat = allCategories.find(c => c.id === item.categoryId);
      if (cat) return getLocalizedCategoryName(cat.id, cat.name, language);
    }
    return item.type === 'transfer'
      ? t.quickLog.transfer
      : item.type === 'income'
      ? t.quickLog.income
      : t.quickLog.expense;
  };

  const renderItemIcon = (item: Transaction) => {
    if (item.varianceTag === 'balance_adjustment') {
      return (
        <div className="w-7 h-7 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
          <Scale className="w-3.5 h-3.5" />
        </div>
      );
    }
    if (item.type === 'transfer') {
      return (
        <div className="w-7 h-7 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
          <ArrowRightLeft className="w-3.5 h-3.5" />
        </div>
      );
    }
    const cat = item.categoryId
      ? allCategories.find(c => c.id === item.categoryId)
      : undefined;
    const catColor = resolveCategoryColor(cat || item.categorySnapshot);
    const CatIcon = cat
      ? getIcon(cat.icon)
      : item.categorySnapshot?.icon
      ? getIcon(item.categorySnapshot.icon)
      : item.type === 'income'
      ? ArrowDownLeft
      : ArrowUpRight;

    return (
      <div
        className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
        style={{ backgroundColor: `${catColor}18`, color: catColor }}
      >
        <CatIcon className="w-3.5 h-3.5" />
      </div>
    );
  };

  const batchNetDelta = round2(
    sortedTargetList.reduce(
      (sum, item) =>
        sum +
        (item.type === 'income'
          ? Number(item.amount) || 0
          : item.type === 'expense'
          ? -(Number(item.amount) || 0)
          : 0),
      0
    )
  );
  const allBatchExpenses =
    isBatch && sortedTargetList.every(item => item.type === 'expense');
  const allBatchIncomes =
    isBatch && sortedTargetList.every(item => item.type === 'income');
  const allBatchTransfers =
    isBatch && sortedTargetList.every(item => item.type === 'transfer');
  const batchAbsTotal = round2(
    sortedTargetList.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
  );

  const batchSummaryLabel = (() => {
    if (!isBatch) return '';
    if (allBalanceAdjustments || (!allBatchExpenses && !allBatchIncomes && !allBatchTransfers)) {
      return isIt ? 'Impatto netto' : 'Net impact';
    }
    return t.common.total;
  })();

  const batchSummaryAmountStr = (() => {
    if (!isBatch) return '';
    if (allBatchExpenses) return `-${formatCurrency(batchAbsTotal, mainCurrency)}`;
    if (allBatchIncomes) return `+${formatCurrency(batchAbsTotal, mainCurrency)}`;
    if (allBatchTransfers) return formatCurrency(batchAbsTotal, mainCurrency);
    const sign = batchNetDelta > 0.0001 ? '+' : batchNetDelta < -0.0001 ? '-' : '';
    return `${sign}${formatCurrency(Math.abs(batchNetDelta), mainCurrency)}`;
  })();

  return createPortal(
    <AnimatePresence>
      {isOpen && primaryTx && (
        <motion.div
          key="delete-movement-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          onClick={e => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={`fixed inset-0 ${zIndexClass} overflow-y-auto bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer`}
        >
          <motion.div
            key="delete-movement-card"
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={SPRING_MODAL}
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 relative text-zinc-900 dark:text-zinc-100 cursor-default"
          >
            {/* Header */}
            <div className="flex items-center gap-3 mb-3.5 text-red-600 dark:text-red-400">
              <div className="w-9 h-9 rounded-2xl bg-red-50 dark:bg-red-950/40 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-sm truncate">
                  {isBatch
                    ? allBalanceAdjustments
                      ? isIt
                        ? `Elimina ${sortedTargetList.length} rettifiche`
                        : `Delete ${sortedTargetList.length} adjustments`
                      : isIt
                      ? `Elimina ${sortedTargetList.length} movimenti`
                      : `Delete ${sortedTargetList.length} movements`
                    : t.quickLog.deleteMovement}
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {isIt
                    ? 'I saldi verranno aggiornati (puoi annullare dopo).'
                    : 'Balances will update (undo available after).'}
                </p>
              </div>
            </div>

            {/* Single vs Multiple Preview */}
            {isBatch ? (
              <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/90 dark:border-zinc-700/60 mb-3 overflow-hidden text-left">
                <div className="max-h-52 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-700/50">
                  {sortedTargetList.map(item => {
                    const itemCurr = item.mainCurrency || mainCurrency;
                    const amtStr =
                      item.type === 'income'
                        ? `+${formatCurrency(item.amount, itemCurr)}`
                        : item.type === 'expense'
                        ? `-${formatCurrency(item.amount, itemCurr)}`
                        : formatCurrency(item.amount, itemCurr);

                    return (
                      <div
                        key={item.id}
                        className="px-3 py-2 flex items-center justify-between gap-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {renderItemIcon(item)}
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                              {getItemFallbackTitle(item)}
                            </p>
                            <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 truncate">
                              {formatShortDate(item.date)} · {getAccountLabel(item)}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            item.type === 'income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-zinc-950 dark:text-zinc-100'
                          }`}
                        >
                          {amtStr}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="px-3 py-2 bg-zinc-100/80 dark:bg-zinc-800/90 border-t border-zinc-200/80 dark:border-zinc-700/70 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-zinc-600 dark:text-zinc-300">
                    {batchSummaryLabel} ({sortedTargetList.length})
                  </span>
                  <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-100 text-xs">
                    {batchSummaryAmountStr}
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 mb-3 text-xs flex items-center justify-between gap-2.5 text-left">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {renderItemIcon(primaryTx)}
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-zinc-950 dark:text-zinc-100 truncate">
                      {getItemFallbackTitle(primaryTx)}
                    </div>
                    <div className="text-zinc-500 dark:text-zinc-400 text-[11px] truncate">
                      {formatShortDate(primaryTx.date)} · {getAccountLabel(primaryTx)}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`font-mono font-bold tabular-nums block ${
                      primaryTx.type === 'income'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-zinc-950 dark:text-zinc-100'
                    }`}
                  >
                    {primaryTx.type === 'income'
                      ? `+${formatCurrency(primaryTx.amount, primaryTx.mainCurrency || mainCurrency)}`
                      : primaryTx.type === 'expense'
                      ? `-${formatCurrency(primaryTx.amount, primaryTx.mainCurrency || mainCurrency)}`
                      : formatCurrency(primaryTx.amount, primaryTx.mainCurrency || mainCurrency)}
                  </span>
                  {primaryTx.originalCurrency &&
                    primaryTx.originalCurrency !== (primaryTx.mainCurrency || mainCurrency) && (
                      <span className="font-mono text-[10px] tabular-nums text-zinc-400 block">
                        {formatCurrency(
                          primaryTx.originalAmount ?? primaryTx.amount,
                          primaryTx.originalCurrency
                        )}
                      </span>
                    )}
                </div>
              </div>
            )}

            {linkedDebtCount > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 text-[11px] font-medium flex items-start gap-2 mb-3 text-left">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {linkedDebtCount === 1
                    ? language === 'it'
                      ? 'Eliminando questo saldo riaprirai automaticamente 1 debito collegato.'
                      : 'Deleting this settlement will automatically re-open 1 linked debt.'
                    : language === 'it'
                    ? `Eliminando questo saldo riaprirai automaticamente ${linkedDebtCount} debiti collegati.`
                    : `Deleting this settlement will automatically re-open ${linkedDebtCount} linked debts.`}
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDelete}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-red-600 hover:bg-red-700 active:scale-95 disabled:opacity-70 text-white transition-all shadow-xs cursor-pointer"
              >
                {isBatch
                  ? isIt
                    ? `Elimina (${sortedTargetList.length})`
                    : `Delete (${sortedTargetList.length})`
                  : t.common.delete}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
