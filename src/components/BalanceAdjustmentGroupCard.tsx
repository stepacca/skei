import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Edit2, Landmark, Layers, Scale, Trash2 } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { Transaction } from '../types';
import { resolveAccountColor } from '../utils/colors';
import { round2 } from '../utils/format';
import { getLocalizedCategoryName } from '../utils/i18n';
import { getIcon } from '../utils/icons';
import { ACCORDION_TRANSITION, SPRING_TAP } from '../utils/motion';

interface BalanceAdjustmentGroupCardProps {
  transactions: Transaction[];
  highlightQuery?: string;
  selectionMode?: boolean;
  showDateBadge?: boolean;
  onOpenEdit: (tx: Transaction) => void;
  onRequestDelete: (tx: Transaction) => void;
  onEditGroup?: (txs: Transaction[]) => void;
  onRequestDeleteGroup?: (txs: Transaction[]) => void;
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

export const BalanceAdjustmentGroupCard: React.FC<BalanceAdjustmentGroupCardProps> = ({
  transactions,
  highlightQuery = '',
  selectionMode = false,
  showDateBadge = false,
  onOpenEdit,
  onRequestDelete,
  onEditGroup,
  onRequestDeleteGroup,
}) => {
  const { resolvedTheme } = useTheme();
  const { isTouchDevice } = useDeviceInput();
  const { accounts, mainCurrency, formatCurrency, language } = useLedger();

  const isIt = language === 'it';
  const dateLocale = isIt ? 'it-IT' : 'en-US';
  const [isExpanded, setIsExpanded] = useState(false);

  const shortGroupDate = useMemo(() => {
    const isoDate = transactions[0]?.date;
    if (!showDateBadge || !isoDate) return '';
    const d = new Date(`${isoDate}T00:00:00`);
    if (isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString(dateLocale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [showDateBadge, transactions, dateLocale]);

  const normalizedQuery = highlightQuery.trim().toLowerCase();
  const groupTitle = getLocalizedCategoryName(
    'cat-balance-adjustment',
    'Balance Adjustments',
    language
  );

  const hasSearchMatch = useMemo(() => {
    if (!normalizedQuery) return false;
    return transactions.some(tx => {
      if ((tx.note || '').toLowerCase().includes(normalizedQuery)) return true;
      if ((tx.notes || '').toLowerCase().includes(normalizedQuery)) return true;
      if (tx.amount.toString().includes(normalizedQuery)) return true;
      const acc = accounts.find(a => a.id === tx.accountId);
      if ((acc?.name || tx.fromAccountNameSnapshot || '').toLowerCase().includes(normalizedQuery)) {
        return true;
      }
      return false;
    });
  }, [normalizedQuery, transactions, accounts]);

  useEffect(() => {
    if (normalizedQuery) {
      setIsExpanded(hasSearchMatch);
    } else {
      setIsExpanded(false);
    }
  }, [normalizedQuery, hasSearchMatch]);

  const netDelta = useMemo(() => {
    return round2(
      transactions.reduce(
        (sum, tx) => sum + (tx.type === 'income' ? Number(tx.amount) || 0 : -(Number(tx.amount) || 0)),
        0
      )
    );
  }, [transactions]);

  const distinctAccounts = useMemo(() => {
    const seen = new Set<string>();
    const list: { id: string; name: string; account?: (typeof accounts)[number] }[] = [];
    for (const tx of transactions) {
      const acc = accounts.find(a => a.id === tx.accountId);
      const name = acc?.name || tx.fromAccountNameSnapshot || (isIt ? 'Conto' : 'Account');
      const key = acc?.id || tx.accountId || name;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ id: key, name, account: acc });
    }
    return list;
  }, [transactions, accounts, isIt]);

  const countLabel = isIt
    ? `${transactions.length} rettifiche`
    : `${transactions.length} adjustments`;

  const netSign = netDelta > 0.0001 ? '+' : netDelta < -0.0001 ? '-' : '';
  const absNet = Math.abs(netDelta);

  return (
    <div className={`transition-colors ${selectionMode ? 'opacity-50' : ''}`}>
      <motion.div
        role="button"
        tabIndex={0}
        aria-expanded={!selectionMode ? isExpanded : undefined}
        data-interactive="true"
        whileTap={{ scale: selectionMode ? 1 : 0.992 }}
        transition={SPRING_TAP}
        onClick={() => {
          if (selectionMode) return;
          setIsExpanded(prev => !prev);
        }}
        onKeyDown={e => {
          if (e.target !== e.currentTarget || selectionMode) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsExpanded(prev => !prev);
          }
        }}
        className={`px-3.5 py-3 sm:px-4 sm:py-3.5 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 transition-colors flex items-center justify-between gap-3 text-xs group ${
          selectionMode ? 'cursor-not-allowed' : 'cursor-pointer'
        }`}
        title={
          selectionMode
            ? isIt
              ? 'Solo le spese possono essere unite'
              : 'Only expenses can be united'
            : isExpanded
            ? isIt
              ? 'Comprimi rettifiche'
              : 'Collapse adjustments'
            : isIt
            ? 'Espandi rettifiche'
            : 'Expand adjustments'
        }
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400">
            <Scale className="w-4 h-4" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-zinc-950 dark:text-zinc-100 text-[13.5px] sm:text-sm truncate leading-snug">
                {renderHighlightedText(groupTitle, highlightQuery)}
              </span>
              {shortGroupDate && (
                <span
                  className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 shrink-0 tabular-nums"
                  title={transactions[0]?.date}
                >
                  {shortGroupDate}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              {distinctAccounts.slice(0, 2).map((entry, idx) => {
                const AccIcon = entry.account ? getIcon(entry.account.icon, Landmark) : Landmark;
                return (
                  <React.Fragment key={entry.id}>
                    {idx > 0 && (
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                        ,
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
                      <AccIcon
                        className="w-3 h-3 shrink-0"
                        style={
                          entry.account
                            ? { color: resolveAccountColor(entry.account, resolvedTheme === 'dark') }
                            : undefined
                        }
                      />
                      <span>{renderHighlightedText(entry.name, highlightQuery)}</span>
                    </span>
                  </React.Fragment>
                );
              })}
              {distinctAccounts.length > 2 && (
                <span className="text-zinc-400 dark:text-zinc-500 font-mono">
                  +{distinctAccounts.length - 2}
                </span>
              )}

              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                ·
              </span>

              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  if (!selectionMode) setIsExpanded(prev => !prev);
                }}
                aria-expanded={isExpanded}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-300 font-semibold transition-colors cursor-pointer"
              >
                <Layers className="w-3 h-3 shrink-0" />
                <span className="tabular-nums">{countLabel}</span>
                <ChevronDown
                  className={`w-2.5 h-2.5 transition-transform duration-150 ${
                    isExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                ·
              </span>
              <span className="text-sky-600 dark:text-sky-400 font-semibold">
                {isIt ? 'Escluso dalle statistiche' : 'Excluded from stats'}
              </span>
            </div>
          </div>
        </div>

        {!selectionMode && isTouchDevice ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="text-right">
              <span
                className={`font-mono font-bold text-sm sm:text-[15px] tabular-nums block leading-tight ${
                  netDelta > 0.0001
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-sky-600 dark:text-sky-400'
                }`}
              >
                {netSign}
                {formatCurrency(absNet, mainCurrency)}
              </span>
              <span className="text-[10.5px] font-mono text-zinc-400 dark:text-zinc-500 block mt-0.5">
                {isIt ? 'Saldo netto' : 'Net delta'}
              </span>
            </div>

            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                if (onRequestDeleteGroup) {
                  onRequestDeleteGroup(transactions);
                } else if (transactions[0]) {
                  onRequestDelete(transactions[0]);
                }
              }}
              className="p-2 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors cursor-pointer shrink-0"
              title={isIt ? 'Elimina rettifiche' : 'Delete adjustments'}
              aria-label={isIt ? 'Elimina rettifiche' : 'Delete adjustments'}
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
                  netDelta > 0.0001
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-sky-600 dark:text-sky-400'
                }`}
              >
                {netSign}
                {formatCurrency(absNet, mainCurrency)}
              </span>
              <span className="text-[10.5px] font-mono text-zinc-400 dark:text-zinc-500 block mt-0.5">
                {isIt ? 'Saldo netto' : 'Net delta'}
              </span>
            </div>

            {!selectionMode && (
              <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 translate-x-1.5 pointer-events-none group-hover:opacity-100 group-hover:translate-x-0 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:translate-x-0 group-focus-within:pointer-events-auto transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    if (onEditGroup) {
                      onEditGroup(transactions);
                    } else if (transactions[0]) {
                      onOpenEdit(transactions[0]);
                    }
                  }}
                  className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
                  title={isIt ? 'Modifica rettifiche' : 'Edit adjustments'}
                  aria-label={isIt ? 'Modifica rettifiche' : 'Edit adjustments'}
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    if (onRequestDeleteGroup) {
                      onRequestDeleteGroup(transactions);
                    } else if (transactions[0]) {
                      onRequestDelete(transactions[0]);
                    }
                  }}
                  className="w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors cursor-pointer"
                  title={isIt ? 'Elimina rettifiche' : 'Delete adjustments'}
                  aria-label={isIt ? 'Elimina rettifiche' : 'Delete adjustments'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </motion.div>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            key="balance-adjustments-drawer"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={ACCORDION_TRANSITION}
            className="overflow-hidden border-t border-zinc-100 dark:border-zinc-800/70 bg-zinc-50/60 dark:bg-zinc-950/35"
          >
            <div className="pl-12 pr-3.5 sm:pl-16 sm:pr-4 py-2 space-y-1.5">
              {transactions.map(adjTx => {
                const acc = accounts.find(a => a.id === adjTx.accountId);
                const AccIcon = acc ? getIcon(acc.icon, Landmark) : Landmark;
                const accColor = acc
                  ? resolveAccountColor(acc, resolvedTheme === 'dark')
                  : undefined;
                const accName =
                  acc?.name || adjTx.fromAccountNameSnapshot || (isIt ? 'Conto eliminato' : 'Deleted Account');
                const txBaseCurr = adjTx.mainCurrency || mainCurrency;
                const isSurplus = adjTx.type === 'income';

                return (
                  <div
                    key={adjTx.id}
                    onClick={() => {
                      if (!selectionMode) onOpenEdit(adjTx);
                    }}
                    className="py-1 flex items-center justify-between gap-2.5 text-[11.5px] cursor-pointer hover:bg-zinc-100/70 dark:hover:bg-zinc-800/40 rounded-lg px-2 -mx-2 transition-colors group/adj"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="w-2 h-2 rounded-full shrink-0 bg-sky-500" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <AccIcon
                            className="w-3 h-3 shrink-0"
                            style={accColor ? { color: accColor } : undefined}
                          />
                          <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                            {renderHighlightedText(
                              adjTx.note || (isIt ? `Rettifica saldo (${accName})` : `Balance adjustment (${accName})`),
                              highlightQuery
                            )}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">
                          <span>{renderHighlightedText(accName, highlightQuery)}</span>
                          {adjTx.notes && (
                            <>
                              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                                ·
                              </span>
                              <span className="truncate max-w-xs text-zinc-400 dark:text-zinc-500">
                                {renderHighlightedText(adjTx.notes, highlightQuery)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {!selectionMode && isTouchDevice ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            isSurplus
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          {isSurplus ? '+' : '-'}
                          {formatCurrency(adjTx.amount, txBaseCurr)}
                        </span>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            onRequestDelete(adjTx);
                          }}
                          className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer"
                          title={isIt ? 'Elimina rettifica' : 'Delete adjustment'}
                          aria-label={isIt ? 'Elimina rettifica' : 'Delete adjustment'}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="relative flex items-center justify-end shrink-0">
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            isSurplus
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-sky-600 dark:text-sky-400'
                          } ${
                            !selectionMode
                              ? 'transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/adj:-translate-x-[54px] group-focus-within/adj:-translate-x-[54px]'
                              : ''
                          }`}
                        >
                          {isSurplus ? '+' : '-'}
                          {formatCurrency(adjTx.amount, txBaseCurr)}
                        </span>
                        {!selectionMode && (
                          <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 translate-x-1 pointer-events-none group-hover/adj:opacity-100 group-hover/adj:translate-x-0 group-hover/adj:pointer-events-auto group-focus-within/adj:opacity-100 group-focus-within/adj:translate-x-0 group-focus-within/adj:pointer-events-auto transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]">
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onOpenEdit(adjTx);
                              }}
                              className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70 rounded-lg transition-colors cursor-pointer"
                              title={isIt ? 'Modifica rettifica' : 'Edit adjustment'}
                              aria-label={isIt ? 'Modifica rettifica' : 'Edit adjustment'}
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onRequestDelete(adjTx);
                              }}
                              className="w-6 h-6 flex items-center justify-center text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-colors cursor-pointer"
                              title={isIt ? 'Elimina rettifica' : 'Delete adjustment'}
                              aria-label={isIt ? 'Elimina rettifica' : 'Delete adjustment'}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {!selectionMode && onEditGroup && (
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onEditGroup(transactions);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-sky-800 dark:text-sky-300 bg-sky-100/80 dark:bg-sky-950/50 hover:bg-sky-200/80 dark:hover:bg-sky-900/60 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3" />
                    <span>{isIt ? 'Modifica tutte le rettifiche' : 'Edit all adjustments'}</span>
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
