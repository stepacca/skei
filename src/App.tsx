import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { LedgerProvider, useLedger } from './context/LedgerContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { EASE_SETTLE } from './utils/motion';
import { Navbar } from './components/Navbar';
import { BottomTabBar } from './components/BottomTabBar';
import { QuickLogPanel } from './components/QuickLogPanel';
import { MovementsView } from './components/MovementsView';
import { AccountsView } from './components/AccountsView';
import { StatsView } from './components/StatsView';
import { TransferModal } from './components/TransferModal';
import { SettingsModal } from './components/SettingsModal';
import { InteractiveOnboardingTour } from './components/InteractiveOnboardingTour';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthGate } from './components/AuthGate';
import { SyncConflictModal } from './components/SyncConflictModal';
import { TransactionEditModal } from './components/TransactionEditModal';
import { DeleteMovementModal } from './components/DeleteMovementModal';
import { TabSwipeCarousel } from './components/TabSwipeCarousel';
import { AIAssistantDrawer } from './components/AIAssistantDrawer';
import { Transaction } from './types';
import { APIProvider } from '@vis.gl/react-google-maps';
import { ArrowRightLeft, ArrowDownLeft, ArrowUpRight, AlertTriangle, X, Edit3, Trash2, ChevronDown, Tag, Calendar, MapPin, Check } from 'lucide-react';
import { getIcon } from './utils/icons';
import { resolveCategoryColor, resolveAccountColor } from './utils/colors';
import { formatExchangeRate } from './utils/currencies';
import { formatShortDate } from './utils/format';
import { resolveAutoTransactionNote } from './utils/transactionNaming';

function QuickLogMainView({
  onNavigateToMovements,
  openSettings,
}: {
  onNavigateToMovements: () => void;
  openSettings: (tab?: 'overview' | 'groups' | 'categories' | 'accounts' | 'people' | 'data' | 'assistant') => void;
}) {
  const { resolvedTheme } = useTheme();
  const { transactions, accounts, categoryGroups, people, tags, deleteTransaction, updateTransaction, mainCurrency, formatCurrency, formatEUR } = useLedger();
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);

  // Inline title editing directly on click
  const [editingTitleTxId, setEditingTitleTxId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');

  const handleStartTitleEdit = (e: React.MouseEvent, tx: Transaction) => {
    e.stopPropagation();
    setEditingTitleTxId(tx.id);
    setEditingTitleValue(tx.note || '');
  };

  const handleSaveTitleEdit = (txId: string) => {
    const trimmed = editingTitleValue.trim();
    const currentTx = transactions.find(t => t.id === txId);
    if (currentTx) {
      if (!trimmed) {
        const allCats = categoryGroups.flatMap(g => g.categories);
        const cat = allCats.find(c => c.id === currentTx.categoryId) || null;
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

  const handleTitleKeyDown = (e: React.KeyboardEvent, txId: string) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveTitleEdit(txId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setEditingTitleTxId(null);
    }
  };

  // Recent Movements sorted strictly by insertion date (newest created first)
  const recentLogs = React.useMemo(() => {
    return [...transactions]
      .sort((a, b) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (aTime !== bTime) {
          return bTime - aTime;
        }
        return b.date.localeCompare(a.date);
      })
      .slice(0, 5);
  }, [transactions]);

  const allCategories = categoryGroups.flatMap(g => g.categories);

  const formatTxDate = (dateStr: string) => {
    return formatShortDate(dateStr);
  };

  return (
    <div className="space-y-2.5 sm:space-y-4 min-w-0 max-w-full">
      {/* Primary Hero: The POS Terminal Quick Log Numpad */}
      <QuickLogPanel openSettings={openSettings} />

      {/* Recent quick transactions below numpad matching MovementsView design */}
      {recentLogs.length > 0 && (
        <div className="max-w-lg md:max-w-5xl mx-auto bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-xs transition-colors overflow-hidden min-w-0 max-w-full">
          <div className="flex items-center justify-between p-3.5 sm:p-4 border-b border-zinc-100 dark:border-zinc-800">
            <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
              Recent Movements ({recentLogs.length})
            </span>
            <button
              type="button"
              onClick={onNavigateToMovements}
              className="text-[11px] font-semibold text-zinc-950 dark:text-zinc-200 hover:underline flex items-center gap-1 cursor-pointer active:scale-95 transition-transform"
            >
              <span>View All Movements</span>
              <span>→</span>
            </button>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {recentLogs.map(tx => {
              const account = accounts.find(a => a.id === tx.accountId);
              const toAccount = tx.toAccountId ? accounts.find(a => a.id === tx.toAccountId) : null;
              const category = allCategories.find(c => c.id === tx.categoryId);
              const subcategory = category?.subcategories?.find(s => s.id === tx.subcategoryId);
              const mainCategoryColor = resolveCategoryColor(category);
              const CatIcon = getIcon(category?.icon || 'Tag', Tag);
              const isSortLater = category?.isDefaultSortLater || tx.categoryId === 'cat-sort-later';

              return (
                <div
                  key={tx.id}
                  role="button"
                  tabIndex={0}
                  data-interactive="true"
                  onClick={() => {
                    if (editingTitleTxId === tx.id) {
                      handleSaveTitleEdit(tx.id);
                      return;
                    }
                    setEditingTx(tx);
                  }}
                  onKeyDown={e => {
                    if (e.target !== e.currentTarget || editingTitleTxId === tx.id) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setEditingTx(tx);
                    }
                  }}
                  className={`p-3.5 sm:p-4 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/60 transition-colors flex items-center justify-between gap-3 text-xs cursor-pointer group ${
                    isSortLater && tx.type === 'expense' ? 'bg-amber-50/30 dark:bg-amber-950/20' : ''
                  }`}
                  title="Click to view and edit details"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {/* Direction Arrow Badge: clean neutral styling */}
                    <div
                      className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                        isSortLater && tx.type === 'expense'
                          ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-400'
                          : tx.type === 'expense'
                          ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200'
                          : tx.type === 'income'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                          : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400'
                      }`}
                    >
                      {tx.type === 'expense' ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : tx.type === 'income' ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowRightLeft className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      {/* Note / Description with click-to-edit on PC & Clear Transaction Date */}
                      <div className="flex items-center gap-2 min-w-0">
                        {editingTitleTxId === tx.id ? (
                          <div
                            className="flex items-center gap-1.5 min-w-0 flex-1 max-w-xs"
                            onClick={e => e.stopPropagation()}
                            onKeyDown={e => e.stopPropagation()}
                            onKeyUp={e => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              autoFocus
                              value={editingTitleValue}
                              onChange={e => setEditingTitleValue(e.target.value)}
                              onBlur={() => handleSaveTitleEdit(tx.id)}
                              onKeyDown={e => handleTitleKeyDown(e, tx.id)}
                              onClick={e => e.stopPropagation()}
                              placeholder="Title / Description..."
                              className="px-2.5 py-1 bg-zinc-50 dark:bg-zinc-800/90 border border-zinc-300 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-300 rounded-xl text-[13.5px] sm:text-sm font-semibold text-zinc-950 dark:text-white focus:outline-none transition-colors w-full min-w-0 shadow-2xs"
                            />
                            <button
                              type="button"
                              onMouseDown={e => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onClick={e => {
                                e.stopPropagation();
                                handleSaveTitleEdit(tx.id);
                              }}
                              className="w-7 h-7 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors shadow-2xs cursor-pointer"
                              title="Save title"
                              aria-label="Save title"
                            >
                              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                            </button>
                          </div>
                        ) : (
                          <span
                            onClick={e => handleStartTitleEdit(e, tx)}
                            title="Click to edit title"
                            className="font-bold text-zinc-950 dark:text-zinc-100 text-sm truncate leading-tight cursor-text hover:underline decoration-dotted decoration-zinc-400 dark:decoration-zinc-500 rounded px-1 -mx-1 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors"
                          >
                            {tx.note || (tx.type === 'transfer' ? 'Transfer' : 'Expense')}
                          </span>
                        )}
                        {/* Transaction Date Badge */}
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-400 bg-zinc-100/90 dark:bg-zinc-800/90 border border-zinc-200/60 dark:border-zinc-700/60 px-1.5 py-0.5 rounded-md shrink-0 select-none">
                          <Calendar className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
                          <span>{formatTxDate(tx.date)}</span>
                        </span>
                      </div>

                      {/* Multiline Notes preview if present */}
                      {tx.notes && (
                        <p className="text-[11px] text-zinc-400 dark:text-zinc-500 italic truncate mt-0.5 max-w-md">
                          “{tx.notes}”
                        </p>
                      )}

                      {/* Account, Category Pill, Group & Debt Badges */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                        <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 truncate">
                          {tx.type === 'transfer' ? (
                            <>
                              {account && (() => {
                                const FromAccIcon = getIcon(account.icon);
                                return <FromAccIcon className="w-3 h-3 shrink-0" style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }} />;
                              })()}
                              <span>{account?.name || 'Deleted Account'}</span>
                              <span className="text-zinc-400">→</span>
                              {toAccount && (() => {
                                const ToAccIcon = getIcon(toAccount.icon);
                                return <ToAccIcon className="w-3 h-3 shrink-0" style={{ color: resolveAccountColor(toAccount, resolvedTheme === 'dark') }} />;
                              })()}
                              <span>{toAccount?.name || 'Deleted Account'}</span>
                            </>
                          ) : (
                            <>
                              {account && (() => {
                                const AccIcon = getIcon(account.icon);
                                return <AccIcon className="w-3 h-3 shrink-0" style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }} />;
                              })()}
                              <span>{account?.name || 'Deleted Account'}</span>
                            </>
                          )}
                        </span>

                        {tx.type !== 'transfer' && (
                          <>
                            <span>·</span>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setEditingTx(tx);
                              }}
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 font-semibold rounded-lg transition-colors cursor-pointer ${
                                isSortLater
                                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900 ring-1 ring-amber-300 dark:ring-amber-700'
                                  : 'bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200'
                              }`}
                              title="Click to edit or change category"
                            >
                              <CatIcon className="w-3.5 h-3.5 shrink-0" style={{ color: mainCategoryColor }} />
                              <span>{category?.name || 'Sort Later'}</span>
                              {subcategory && (
                                <>
                                  <span className="text-zinc-400 dark:text-zinc-500">›</span>
                                  <span className="text-zinc-950 dark:text-zinc-100 font-bold">{subcategory.name}</span>
                                </>
                              )}
                              <ChevronDown className="w-3 h-3 opacity-60" />
                            </button>
                          </>
                        )}

                        {/* Tags Badges */}
                        {(() => {
                          const tagList: string[] = [];
                          if (tx.tags && tx.tags.length > 0) {
                            tagList.push(...tx.tags.filter(t => t !== 'debt_repayment' && t !== 'balance_adjustment'));
                          } else if (tx.occasionGroupId) {
                            const grp = tags.find(g => g.id === tx.occasionGroupId);
                            if (grp) tagList.push(grp.name);
                          }
                          if (tagList.length === 0) return null;
                          return (
                            <div className="inline-flex items-center gap-1 flex-wrap">
                              {tagList.map(tagVal => {
                                const tagObj = tags.find(t => t.name.toLowerCase() === tagVal.toLowerCase() || t.id === tagVal);
                                return (
                                  <span
                                    key={tagVal}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 text-[10px] font-semibold"
                                  >
                                    <span>{tagObj?.emoji || '🏷️'}</span>
                                    <span>#{tagObj ? tagObj.name : tagVal}</span>
                                  </span>
                                );
                              })}
                            </div>
                          );
                        })()}

                        {/* Debt Badge: Someone owes me */}
                        {tx.owedByPersonId && (() => {
                          const owedPerson = people.find(p => p.id === tx.owedByPersonId);
                          const txBaseCurr = tx.mainCurrency || mainCurrency;
                          const owedAmt = tx.owedAmount !== undefined ? tx.owedAmount : tx.amount;
                          const origOwedStr =
                            tx.originalOwedAmount !== undefined &&
                            tx.originalCurrency &&
                            tx.originalCurrency !== txBaseCurr
                              ? ` (${formatCurrency(tx.originalOwedAmount, tx.originalCurrency)})`
                              : '';
                          return tx.isSettled ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700 text-[10px] font-medium">
                              <span>Settled · {owedPerson?.name || 'Person'}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-medium">
                              <span>{owedPerson?.name || 'Person'} owes {formatCurrency(owedAmt, txBaseCurr)}{origOwedStr}</span>
                            </span>
                          );
                        })()}

                        {/* Unconfirmed FX Rate Badge */}
                        {tx.isRateUnconfirmed && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 text-[10px] font-semibold"
                            title="Tap movement to confirm or update exchange rate"
                          >
                            <AlertTriangle className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>Unconfirmed rate</span>
                          </span>
                        )}

                        {/* Variance Badges */}
                        {tx.varianceTag === 'unrecovered_discount' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 text-[10px] font-semibold">
                            Unrecovered Discount
                          </span>
                        )}
                        {tx.varianceTag === 'repayment_extra' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-[10px] font-semibold">
                            Repayment Extra
                          </span>
                        )}
                        {tx.tags?.includes('debt_repayment') && !tx.varianceTag && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-[10px] font-medium">
                            Debt Reimbursement
                          </span>
                        )}
                        {tx.varianceTag === 'balance_adjustment' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/60 text-[10px] font-semibold">
                            Balance Adjustment
                          </span>
                        )}

                        {/* Location / Venue Badge */}
                        {tx.location && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/60 text-[10px] font-semibold max-w-[150px] truncate"
                            title={tx.location.address || tx.location.name}
                          >
                            <MapPin className="w-2.5 h-2.5 shrink-0 text-sky-500" />
                            <span className="truncate">{tx.location.name}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span
                        className={`font-mono font-bold text-sm sm:text-base tabular-nums block leading-tight ${
                          tx.type === 'expense'
                            ? 'text-zinc-950 dark:text-zinc-100'
                            : tx.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-indigo-600 dark:text-indigo-400'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                        {formatCurrency(tx.amount, tx.mainCurrency || mainCurrency)}
                      </span>
                      {tx.originalCurrency && tx.originalCurrency !== (tx.mainCurrency || mainCurrency) && (
                        <span
                          className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5"
                          title={
                            tx.exchangeRate
                              ? `Locked rate: 1 ${tx.originalCurrency} = ${formatExchangeRate(tx.exchangeRate)} ${tx.mainCurrency || mainCurrency}`
                              : undefined
                          }
                        >
                          {formatCurrency(tx.originalAmount ?? tx.amount, tx.originalCurrency)}
                        </span>
                      )}
                      {tx.type === 'transfer' && tx.conversionDifference !== undefined && Math.abs(tx.conversionDifference) > 0.0001 && (
                        <span className="font-mono text-[10.5px] text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5">
                          Recv {formatCurrency(tx.receivedAmount ?? tx.amount, tx.mainCurrency || mainCurrency)} · Diff {formatCurrency(tx.conversionDifference, tx.mainCurrency || mainCurrency)}
                        </span>
                      )}
                    </div>

                    {/* Delete button: accessible on mobile, on desktop shown on hover */}
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        setTxToDelete(tx);
                      }}
                      className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg transition-all sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                      title="Delete movement"
                      aria-label="Delete movement"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Transaction Edit Modal for Recent Activity */}
      <TransactionEditModal
        isOpen={!!editingTx}
        onClose={() => setEditingTx(null)}
        transaction={editingTx}
      />

      {/* Delete Confirmation Modal (Consistent across all tabs) */}
      <DeleteMovementModal
        isOpen={!!txToDelete}
        transaction={txToDelete}
        onClose={() => setTxToDelete(null)}
      />
    </div>
  );
}

export function AppContent() {
  const {
    currentUser,
    clearSessionGroup,
    syncError,
    dismissSyncError,
    isSessionExpired,
    reauthenticate,
    syncNow,
    isOnboardingOpen,
    completeOnboarding,
  } = useLedger();
  const [activeTab, setActiveTab] = useState<'log' | 'movements' | 'accounts' | 'stats'>('log');

  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    'overview' | 'groups' | 'categories' | 'accounts' | 'people' | 'data' | 'assistant'
  >('overview');
  const [transferFromId, setTransferFromId] = useState<string | undefined>();
  const [transferToId, setTransferToId] = useState<string | undefined>();
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [tabDragProgress, setTabDragProgress] = useState<number | null>(null);
  const [openNetChartSignal, setOpenNetChartSignal] = useState(0);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  const isModalActive = isTransferModalOpen || isSettingsOpen || isOnboardingOpen;

  const handleSwitchTab = (tab: 'log' | 'movements' | 'accounts' | 'stats') => {
    clearSessionGroup();
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenSettings = (
    tab: 'overview' | 'groups' | 'categories' | 'accounts' | 'people' | 'data' | 'assistant' = 'overview'
  ) => {
    setSettingsTab(tab);
    setIsSettingsOpen(true);
  };

  const handleOpenTransfer = (fromId?: string, toId?: string) => {
    setTransferFromId(fromId);
    setTransferToId(toId);
    setIsTransferModalOpen(true);
  };

  const handleOpenNetBalanceChart = () => {
    handleSwitchTab('stats');
    setOpenNetChartSignal(prev => prev + 1);
  };

  // Global Keyboard Shortcuts (Alt+1/2/3/4 for tabs, Escape for modals)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (isSettingsOpen) setIsSettingsOpen(false);
        if (isTransferModalOpen) setIsTransferModalOpen(false);
        return;
      }

      if (!isInput && e.altKey) {
        if (e.key === '1') {
          e.preventDefault();
          handleSwitchTab('log');
        } else if (e.key === '2') {
          e.preventDefault();
          handleSwitchTab('movements');
        } else if (e.key === '3') {
          e.preventDefault();
          handleSwitchTab('accounts');
        } else if (e.key === '4') {
          e.preventDefault();
          handleSwitchTab('stats');
        } else if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          handleOpenSettings('overview');
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isSettingsOpen, isTransferModalOpen]);

  // If user is not logged in, enforce the mandatory Google Sign-In Gate
  if (!currentUser) {
    return <AuthGate />;
  }

  return (
    <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#09090b] flex flex-col font-sans text-zinc-900 dark:text-zinc-100 antialiased transition-colors w-full max-w-full overflow-x-clip">
      {/* Google Maps Platform Quota Notice Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm flex items-center justify-between">
          <span className="flex-1">
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
          <button
            onClick={() => setQuotaExceeded(false)}
            className="p-1 hover:bg-amber-100 rounded text-amber-800 ml-2"
            title="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Interactive Cloud vs Local Divergence Dialog */}
      <SyncConflictModal />

      {/* Top Header with Safe Area Notch Support */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={handleSwitchTab}
        openTransfer={() => handleOpenTransfer()}
        openSettings={() => handleOpenSettings('overview')}
        onOpenNetBalance={handleOpenNetBalanceChart}
        dragProgressIndex={tabDragProgress}
      />

      {/* Main Viewport Content (Safe Area offset to clear fixed top header and fixed bottom bar) */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 mobile-safe-layout min-w-0 max-w-full">
        {/* Session Expiration Interactive Alert */}
        <AnimatePresence initial={false}>
          {isSessionExpired && (
            <motion.div
              key="session-expired-alert"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: EASE_SETTLE }}
              className="mb-4 p-3.5 sm:p-4 bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-500/80 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-100 shadow-sm"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <AlertTriangle className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div>
                  <span className="font-bold text-sm block">Google Cloud Session Expired</span>
                  <span className="text-[11px] text-zinc-600 dark:text-zinc-300 block">
                    Your 1-hour security token expired. Re-authenticate to resume real-time sync without losing offline entries.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={reauthenticate}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-bold rounded-xl text-xs transition-all shrink-0 cursor-pointer shadow-xs"
              >
                Re-authenticate Now
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {syncError && !isSessionExpired && (
            <motion.div
              key="sync-error-alert"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: EASE_SETTLE }}
              className="mb-4 p-3 sm:p-3.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-200 shadow-sm"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <span className="font-bold block">Cloud Sync Notice:</span>
                  <span className="text-[11px] opacity-90 truncate block">{syncError}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => {
                    syncNow();
                  }}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-lg text-[11px] font-bold transition-all shadow-2xs cursor-pointer"
                >
                  Retry Sync
                </button>
                <button
                  type="button"
                  onClick={dismissSyncError}
                  className="p-1 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0 transition-colors cursor-pointer"
                  title="Dismiss notice"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <TabSwipeCarousel
          activeTab={activeTab}
          onTabChange={handleSwitchTab}
          disabled={isModalActive}
          onDragOffset={setTabDragProgress}
        >
          {{
            log: (
              <QuickLogMainView
                onNavigateToMovements={() => handleSwitchTab('movements')}
                openSettings={handleOpenSettings}
              />
            ),
            movements: <MovementsView />,
            accounts: <AccountsView onOpenTransfer={handleOpenTransfer} />,
            stats: <StatsView openNetChartSignal={openNetChartSignal} />,
          }}
        </TabSwipeCarousel>
      </main>

      {/* Global Transfer Modal */}
      <TransferModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        defaultFromAccountId={transferFromId}
        defaultToAccountId={transferToId}
      />

      {/* Settings & Customization Hub Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        initialTab={settingsTab}
      />

      {/* Step-by-Step Interactive Welcome Tour & Setup Wizard */}
      <InteractiveOnboardingTour
        isOpen={isOnboardingOpen}
        onClose={completeOnboarding}
        onNavigateTab={handleSwitchTab}
      />

      {/* Offline Mode Alert Toast */}
      <OfflineIndicator />

      {/* Modern Mobile Bottom Tab Bar with Safe Area Bottom */}
      <BottomTabBar
        activeTab={activeTab}
        setActiveTab={handleSwitchTab}
        dragProgressIndex={tabDragProgress}
      />

      {/* Floating AI Assistant Drawer (Multi-turn Gemini Chat + Live Voice) */}
      <AIAssistantDrawer hideTrigger={isModalActive} />
    </div>
  );
}

export default function App() {
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <LedgerProvider>
          <APIProvider
            apiKey={mapsApiKey}
            libraries={['places', 'marker', 'geometry']}
            solutionChannel="gmp_mcp_codeassist_v1_aistudio"
          >
            <AppContent />
          </APIProvider>
        </LedgerProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}
