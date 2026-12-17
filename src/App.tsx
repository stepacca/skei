import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { LedgerProvider, useLedger } from './context/LedgerContext';
import { ThemeProvider } from './context/ThemeContext';
import { EASE_SETTLE } from './utils/motion';
import { Navbar } from './components/Navbar';
import { BottomTabBar } from './components/BottomTabBar';
import { QuickLogPanel } from './components/QuickLogPanel';
import { MovementsView } from './components/MovementsView';
import { AccountsView } from './components/AccountsView';
import { StatsView } from './components/StatsView';
import { TransferModal } from './components/TransferModal';
import { SettingsModal, SettingsOpenRequest } from './components/SettingsModal';
import { InteractiveOnboardingTour } from './components/InteractiveOnboardingTour';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthGate } from './components/AuthGate';
import { SyncConflictModal } from './components/SyncConflictModal';
import { TransactionEditModal } from './components/TransactionEditModal';
import { DeleteMovementModal } from './components/DeleteMovementModal';
import { TransactionCard } from './components/TransactionCard';
import { BalanceAdjustmentGroupCard } from './components/BalanceAdjustmentGroupCard';
import { BalanceAdjustmentGroupEditModal } from './components/BalanceAdjustmentGroupEditModal';
import { CategoryAssignModal } from './components/CategoryAssignModal';
import { TagAssignModal } from './components/TagAssignModal';
import { OwedAssignModal } from './components/OwedAssignModal';
import { LocationAssignModal } from './components/LocationAssignModal';
import { TabSwipeCarousel } from './components/TabSwipeCarousel';
import { AIAssistantDrawer } from './components/AIAssistantDrawer';
import { JoinAccountModal } from './components/JoinAccountModal';
import { OnboardingContinueBanner } from './components/OnboardingContinueBanner';
import { SharedAccountsIntroModal } from './components/SharedAccountsIntroModal';
import { ActionUndoToast } from './components/ActionUndoToast';
import { Transaction } from './types';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { TRANSLATIONS } from './utils/i18n';
import { isTransactionNoteAutoManaged, resolveAutoTransactionNote } from './utils/transactionNaming';
import {
  PENDING_JOIN_CODE_STORAGE_KEY,
  parseInviteCodeFromInput,
} from './utils/accountSharing';
import {
  ParsedExpenseIntake,
  parseQuickLogUrlParams,
  stripQuickLogUrlParams,
} from './utils/quickLogIntake';

function QuickLogMainView({
  onNavigateToMovements,
  openSettings,
  onScanReceiptFiles,
  launchPrefill,
  onConsumeLaunchPrefill,
}: {
  onNavigateToMovements: () => void;
  openSettings: (target?: SettingsOpenRequest) => void;
  onScanReceiptFiles: (files: File[]) => void;
  launchPrefill?: (ParsedExpenseIntake & { id: string }) | null;
  onConsumeLaunchPrefill?: () => void;
}) {
  const { transactions, categoryGroups, updateTransaction, recentlyRestoredTxIds, language } = useLedger();
  const recentlyRestoredSet = React.useMemo(
    () => new Set(recentlyRestoredTxIds),
    [recentlyRestoredTxIds]
  );
  const quickLogT = TRANSLATIONS[language].quickLog;
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [categorizingTx, setCategorizingTx] = useState<Transaction | null>(null);
  const [taggingTx, setTaggingTx] = useState<Transaction | null>(null);
  const [editingOwedTx, setEditingOwedTx] = useState<Transaction | null>(null);
  const [editingLocationTx, setEditingLocationTx] = useState<Transaction | null>(null);
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  const [editingAdjGroup, setEditingAdjGroup] = useState<Transaction[] | null>(null);
  const [adjGroupToDelete, setAdjGroupToDelete] = useState<Transaction[] | null>(null);

  // Inline title editing directly on click
  const [editingTitleTxId, setEditingTitleTxId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');

  const allCategories = React.useMemo(
    () => categoryGroups.flatMap(g => g.categories),
    [categoryGroups]
  );

  useEffect(() => {
    if (!editingTitleTxId) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !editingTx &&
        !editingAdjGroup?.length &&
        !categorizingTx &&
        !taggingTx &&
        !editingOwedTx &&
        !editingLocationTx &&
        !txToDelete &&
        !adjGroupToDelete?.length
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
    editingAdjGroup,
    categorizingTx,
    taggingTx,
    editingOwedTx,
    editingLocationTx,
    txToDelete,
    adjGroupToDelete,
  ]);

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

  // Recent Movements sorted strictly by insertion date (newest created first),
  // stacking same-day 2+ balance adjustments consistently with MovementsView.
  const recentEntries = React.useMemo(() => {
    const sorted = [...transactions].sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (aTime !== bTime) {
        return bTime - aTime;
      }
      return b.date.localeCompare(a.date);
    });

    const adjByDate = new Map<string, Transaction[]>();
    for (const tx of sorted) {
      if (tx.varianceTag === 'balance_adjustment') {
        const list = adjByDate.get(tx.date) || [];
        list.push(tx);
        adjByDate.set(tx.date, list);
      }
    }

    const emittedAdjDates = new Set<string>();
    const entries: Array<
      | { kind: 'tx'; tx: Transaction }
      | { kind: 'adjGroup'; date: string; txs: Transaction[] }
    > = [];

    for (const tx of sorted) {
      if (entries.length >= 5) break;
      if (tx.varianceTag === 'balance_adjustment') {
        const dayAdjustments = adjByDate.get(tx.date) || [];
        if (dayAdjustments.length >= 2) {
          if (emittedAdjDates.has(tx.date)) continue;
          emittedAdjDates.add(tx.date);
          entries.push({ kind: 'adjGroup', date: tx.date, txs: dayAdjustments });
          continue;
        }
      }
      entries.push({ kind: 'tx', tx });
    }

    return entries;
  }, [transactions]);

  return (
    <div className="space-y-2.5 sm:space-y-4 min-w-0">
      {/* Primary Hero: The POS Terminal Quick Log Numpad */}
      <QuickLogPanel
        openSettings={openSettings}
        onScanReceiptFiles={onScanReceiptFiles}
        launchPrefill={launchPrefill}
        onConsumeLaunchPrefill={onConsumeLaunchPrefill}
      />

      {/* Recent quick transactions below numpad matching MovementsView design */}
      <AnimatePresence initial={false}>
        {recentEntries.length > 0 && (
          <motion.div
            key="quicklog-recent-card"
            initial={{ opacity: 0, height: 0, y: 8 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{
              opacity: 0,
              height: 0,
              scale: 0.98,
              transition: {
                opacity: { duration: 0.18, ease: EASE_SETTLE },
                scale: { duration: 0.22, ease: EASE_SETTLE },
                height: { duration: 0.26, delay: 0.05, ease: EASE_SETTLE },
              },
            }}
            transition={{ duration: 0.22, ease: EASE_SETTLE }}
            className="w-full max-w-lg md:max-w-5xl mx-auto bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-xs transition-colors overflow-hidden min-w-0"
          >
            <div className="flex items-center justify-between p-3.5 sm:p-4 border-b border-zinc-100 dark:border-zinc-800">
              <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                {quickLogT.recentMovements} ({recentEntries.length})
              </span>
              <button
                type="button"
                onClick={onNavigateToMovements}
                className="text-[11px] font-semibold text-zinc-950 dark:text-zinc-200 hover:underline flex items-center gap-1 cursor-pointer active:scale-95 transition-transform"
              >
                <span>{quickLogT.viewAllMovements}</span>
                <span>→</span>
              </button>
            </div>

            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              <AnimatePresence initial={false}>
                {recentEntries.map(entry => {
                  const rowKey =
                    entry.kind === 'adjGroup'
                      ? `recent-adj-group-${entry.date}`
                      : entry.tx.id;
                  const isRestored =
                    entry.kind === 'adjGroup'
                      ? entry.txs.some(t => recentlyRestoredSet.has(t.id))
                      : recentlyRestoredSet.has(entry.tx.id);
                  return (
                    <motion.div
                      key={rowKey}
                      initial={
                        isRestored
                          ? { opacity: 0, x: -24, scale: 0.97, height: 0 }
                          : { opacity: 0, height: 0, y: -6 }
                      }
                      animate={
                        isRestored
                          ? {
                              opacity: 1,
                              x: 0,
                              scale: 1,
                              height: 'auto',
                              transition: {
                                height: { duration: 0.24, ease: EASE_SETTLE },
                                opacity: { duration: 0.2, delay: 0.06, ease: EASE_SETTLE },
                                x: { duration: 0.24, delay: 0.06, ease: EASE_SETTLE },
                                scale: { duration: 0.24, delay: 0.06, ease: EASE_SETTLE },
                              },
                            }
                          : {
                              opacity: 1,
                              height: 'auto',
                              y: 0,
                              transition: {
                                opacity: { duration: 0.2, ease: EASE_SETTLE },
                                y: { duration: 0.22, ease: EASE_SETTLE },
                                height: { duration: 0.24, ease: EASE_SETTLE },
                              },
                            }
                      }
                      exit={{
                        opacity: 0,
                        x: -24,
                        scale: 0.97,
                        height: 0,
                        borderTopWidth: 0,
                        transition: {
                          opacity: { duration: 0.18, ease: EASE_SETTLE },
                          x: { duration: 0.22, ease: EASE_SETTLE },
                          scale: { duration: 0.22, ease: EASE_SETTLE },
                          height: { duration: 0.26, delay: 0.06, ease: EASE_SETTLE },
                          borderTopWidth: { duration: 0.26, delay: 0.06, ease: EASE_SETTLE },
                        },
                      }}
                      className="overflow-hidden"
                    >
                      {entry.kind === 'adjGroup' ? (
                        <BalanceAdjustmentGroupCard
                          transactions={entry.txs}
                          showDateBadge={true}
                          onOpenEdit={setEditingTx}
                          onRequestDelete={setTxToDelete}
                          onEditGroup={setEditingAdjGroup}
                          onRequestDeleteGroup={setAdjGroupToDelete}
                        />
                      ) : (
                        <TransactionCard
                          transaction={entry.tx}
                          showDateBadge={true}
                          isEditingTitle={editingTitleTxId === entry.tx.id}
                          editingTitleValue={editingTitleValue}
                          onChangeEditingTitle={setEditingTitleValue}
                          onStartTitleEdit={e => handleStartTitleEdit(e, entry.tx)}
                          onSaveTitleEdit={() => handleSaveTitleEdit(entry.tx.id)}
                          onCancelTitleEdit={() => setEditingTitleTxId(null)}
                          onOpenEdit={() => setEditingTx(entry.tx)}
                          onOpenCategoryPicker={() => setCategorizingTx(entry.tx)}
                          onOpenTagPicker={() => setTaggingTx(entry.tx)}
                          onOpenOwedPicker={() => setEditingOwedTx(entry.tx)}
                          onOpenLocationPicker={() => setEditingLocationTx(entry.tx)}
                          onRequestDelete={() => setTxToDelete(entry.tx)}
                        />
                      )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fast 1-Tap Recategorize Drawer */}
      <CategoryAssignModal
        transaction={categorizingTx}
        onClose={() => setCategorizingTx(null)}
        onSelectCategory={handleSelectCategory}
        onOpenManageCategories={() => {
          setCategorizingTx(null);
          openSettings('categories');
        }}
      />

      {/* Quick Tag, Owed & Location Pickers */}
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
        onOpenManageTags={() => {
          setTaggingTx(null);
          openSettings('tags');
        }}
      />

      <OwedAssignModal
        transaction={editingOwedTx}
        onClose={() => setEditingOwedTx(null)}
        onSaveOwed={partial => {
          if (!editingOwedTx) return;
          updateTransaction(editingOwedTx.id, partial);
        }}
        onOpenManagePeople={() => {
          setEditingOwedTx(null);
          openSettings('people');
        }}
      />

      <LocationAssignModal
        transaction={editingLocationTx}
        onClose={() => setEditingLocationTx(null)}
        onSaveLocation={handleSaveLocation}
      />

      {/* Transaction Edit Modal for Recent Activity */}
      <TransactionEditModal
        isOpen={!!editingTx}
        onClose={() => setEditingTx(null)}
        transaction={editingTx}
      />

      {/* Grouped Balance Adjustment Edit Modal */}
      <BalanceAdjustmentGroupEditModal
        isOpen={Boolean(editingAdjGroup?.length)}
        onClose={() => setEditingAdjGroup(null)}
        transactions={editingAdjGroup || []}
      />

      {/* Delete Confirmation Modal (Consistent across all tabs) */}
      <DeleteMovementModal
        isOpen={!!txToDelete}
        transaction={txToDelete}
        onClose={() => setTxToDelete(null)}
      />

      {/* Batch Delete Confirmation Modal for Stacked Balance Adjustments */}
      <DeleteMovementModal
        isOpen={Boolean(adjGroupToDelete?.length)}
        transaction={null}
        transactions={adjGroupToDelete || []}
        onClose={() => setAdjGroupToDelete(null)}
      />
    </div>
  );
}

export function AppContent() {
  const {
    currentUser,
    isAuthReady,
    mainCurrency,
    clearSessionGroup,
    syncError,
    dismissSyncError,
    isSessionExpired,
    reauthenticate,
    syncNow,
    isOnboardingOpen,
    completeOnboarding,
    isCloudHydrated,
    isUntouchedLedger,
    onboardingCompleted,
    onboardingStepIndex,
    openOnboardingTour,
    sharedAccountsIntroDismissed,
    dismissSharedAccountsIntro,
    debtReopenedNotice,
    dismissDebtReopenedNotice,
    language,
  } = useLedger();
  const isIt = language === 'it';
  const movementsT = TRANSLATIONS[language].movements;
  const [launchPrefill, setLaunchPrefill] = useState<(ParsedExpenseIntake & { id: string }) | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseQuickLogUrlParams(window.location.search, mainCurrency);
    if (!parsed) return null;
    return { ...parsed, id: `url-${Date.now()}` };
  });
  const [activeTab, setActiveTab] = useState<'log' | 'movements' | 'accounts' | 'stats'>('log');

  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsLaunchRequest, setSettingsLaunchRequest] = useState<{
    target: SettingsOpenRequest;
    key: number;
  }>({ target: 'overview', key: 0 });
  const [isJoinModalOpen, setIsJoinModalOpen] = useState(false);
  const [joinInitialCode, setJoinInitialCode] = useState('');
  const [transferFromId, setTransferFromId] = useState<string | undefined>();
  const [transferToId, setTransferToId] = useState<string | undefined>();
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [tabDragProgress, setTabDragProgress] = useState<number | null>(null);
  const [openNetChartSignal, setOpenNetChartSignal] = useState(0);
  const [sessionContinueDismissed, setSessionContinueDismissed] = useState(false);
  const [isSharedIntroOpen, setIsSharedIntroOpen] = useState(false);
  const [pendingReceiptLaunch, setPendingReceiptLaunch] = useState<{
    id: string;
    files: File[];
  } | null>(null);

  const handleScanReceiptFiles = (files: File[]) => {
    if (!files.length) return;
    setPendingReceiptLaunch({
      id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      files,
    });
  };

  // Reset session-scoped prompt states when user changes
  useEffect(() => {
    setSessionContinueDismissed(false);
    setIsSharedIntroOpen(false);
  }, [currentUser?.uid]);

  // Capture ?join= invite code immediately (even before Google Sign-In)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      const rawJoin = url.searchParams.get('join');
      if (!rawJoin) return;
      const code = parseInviteCodeFromInput(rawJoin);
      if (code) {
        sessionStorage.setItem(PENDING_JOIN_CODE_STORAGE_KEY, code);
      }
      url.searchParams.delete('join');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, document.title, nextUrl);
    } catch {
      // ignore URL parsing errors
    }
  }, []);

  // Open pending shared-account invite after user signs in and onboarding finishes
  useEffect(() => {
    if (!currentUser || !isAuthReady || isOnboardingOpen) return;
    if (typeof window === 'undefined') return;
    try {
      const pending = sessionStorage.getItem(PENDING_JOIN_CODE_STORAGE_KEY);
      if (pending) {
        sessionStorage.removeItem(PENDING_JOIN_CODE_STORAGE_KEY);
        setJoinInitialCode(pending);
        setIsJoinModalOpen(true);
      }
    } catch {
      // ignore sessionStorage failures
    }
  }, [currentUser, isAuthReady, isOnboardingOpen]);

  useEffect(() => {
    if (launchPrefill) {
      stripQuickLogUrlParams();
      setActiveTab('log');
    }
  }, [launchPrefill]);

  useEffect(() => {
    const handleCustomPrefill = (event: Event) => {
      const detail = (event as CustomEvent<ParsedExpenseIntake>).detail;
      if (!detail) return;
      setLaunchPrefill({ ...detail, id: `test-${Date.now()}` });
      setActiveTab('log');
      setIsSettingsOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('skei-quicklog-prefill', handleCustomPrefill);
    return () => window.removeEventListener('skei-quicklog-prefill', handleCustomPrefill);
  }, []);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  // Show one-time Shared Accounts announcement popup to active existing users
  useEffect(() => {
    if (
      !currentUser ||
      !isAuthReady ||
      !isCloudHydrated ||
      isOnboardingOpen ||
      onboardingCompleted === false ||
      isUntouchedLedger ||
      sharedAccountsIntroDismissed !== false ||
      isJoinModalOpen ||
      isSettingsOpen ||
      isTransferModalOpen
    ) {
      if (sharedAccountsIntroDismissed !== false || isUntouchedLedger || isOnboardingOpen) {
        setIsSharedIntroOpen(false);
      }
      return;
    }

    if (typeof window !== 'undefined') {
      try {
        if (sessionStorage.getItem(PENDING_JOIN_CODE_STORAGE_KEY)) {
          return;
        }
      } catch {
        // ignore sessionStorage failures
      }
    }

    const timer = window.setTimeout(() => {
      setIsSharedIntroOpen(true);
    }, 650);

    return () => window.clearTimeout(timer);
  }, [
    currentUser,
    isAuthReady,
    isCloudHydrated,
    isOnboardingOpen,
    onboardingCompleted,
    isUntouchedLedger,
    sharedAccountsIntroDismissed,
    isJoinModalOpen,
    isSettingsOpen,
    isTransferModalOpen,
  ]);

  const shouldShowContinueBanner = Boolean(
    currentUser &&
      isCloudHydrated &&
      !isOnboardingOpen &&
      isUntouchedLedger &&
      !sessionContinueDismissed
  );

  const isModalActive =
    isTransferModalOpen ||
    isSettingsOpen ||
    isOnboardingOpen ||
    isJoinModalOpen ||
    isSharedIntroOpen;

  const handleSwitchTab = (tab: 'log' | 'movements' | 'accounts' | 'stats') => {
    clearSessionGroup();
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenSettings = (target: SettingsOpenRequest = 'overview') => {
    setSettingsLaunchRequest(prev => ({ target, key: prev.key + 1 }));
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
        if (e.defaultPrevented || isOnboardingOpen) return;
        if (isSharedIntroOpen) {
          setIsSharedIntroOpen(false);
          void dismissSharedAccountsIntro();
        }
        if (isJoinModalOpen) {
          setIsJoinModalOpen(false);
          setJoinInitialCode('');
        }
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
  }, [
    isSettingsOpen,
    isTransferModalOpen,
    isOnboardingOpen,
    isJoinModalOpen,
    isSharedIntroOpen,
    dismissSharedAccountsIntro,
  ]);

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
            {isIt
              ? 'Quota di Google Maps Platform raggiunta. Se sei il proprietario dell’app, visita il '
              : 'Google Maps Platform quota reached. If you are the app owner, visit '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              {isIt ? 'sito sviluppatori Maps' : 'maps developer site'}
            </a>{' '}
            {isIt
              ? 'per istruzioni su come aggiornare il tuo account.'
              : 'for instructions to update your account.'}
          </span>
          <button
            onClick={() => setQuotaExceeded(false)}
            className="p-1 hover:bg-amber-100 rounded text-amber-800 ml-2"
            title={isIt ? 'Chiudi' : 'Dismiss'}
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
        openSettings={() => handleOpenSettings('overview')}
        onOpenNetBalance={handleOpenNetBalanceChart}
        dragProgressIndex={tabDragProgress}
      />

      {/* Main Viewport Content (Safe Area offset to clear fixed top header and fixed bottom bar) */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 mobile-safe-layout min-w-0">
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
                  <span className="font-bold text-sm block">
                    {isIt ? 'Sessione Google Cloud Scaduta' : 'Google Cloud Session Expired'}
                  </span>
                  <span className="text-[11px] text-zinc-600 dark:text-zinc-300 block">
                    {isIt
                      ? 'Il token di sicurezza è scaduto. Riautenticati per riprendere la sincronizzazione in tempo reale senza perdere i movimenti offline.'
                      : 'Your 1-hour security token expired. Re-authenticate to resume real-time sync without losing offline entries.'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={reauthenticate}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-bold rounded-xl text-xs transition-all shrink-0 cursor-pointer shadow-xs"
              >
                {isIt ? 'Riautentica Ora' : 'Re-authenticate Now'}
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Debt Re-opened Integrity Notice */}
        <AnimatePresence initial={false}>
          {debtReopenedNotice && (
            <motion.div
              key={`debt-reopened-${debtReopenedNotice.id}`}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: EASE_SETTLE }}
              role="status"
              className="mb-4 p-3 sm:p-3.5 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded-2xl flex items-start sm:items-center justify-between gap-3 text-xs text-sky-950 dark:text-sky-100 shadow-sm"
            >
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
                <div className="min-w-0 space-y-0.5">
                  <span className="font-bold block">
                    {debtReopenedNotice.reason === 'repayment_deleted'
                      ? movementsT.repaymentDeletedReason
                      : movementsT.settledDeletedReason}
                  </span>
                  <span className="text-[11px] opacity-90 block">
                    {debtReopenedNotice.reopenedCount === 1
                      ? movementsT.debtReopenedSingle
                      : movementsT.debtReopenedPlural.replace(
                          '{count}',
                          String(debtReopenedNotice.reopenedCount)
                        )}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissDebtReopenedNotice}
                className="p-1 rounded-lg hover:bg-sky-200/60 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 shrink-0 transition-colors cursor-pointer"
                aria-label={TRANSLATIONS[language].common.close}
                title={TRANSLATIONS[language].common.close}
              >
                <X className="w-4 h-4" />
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
                  <span className="font-bold block">
                    {isIt ? 'Avviso Sincronizzazione Cloud:' : 'Cloud Sync Notice:'}
                  </span>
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
                  {isIt ? 'Riprova Sync' : 'Retry Sync'}
                </button>
                <button
                  type="button"
                  onClick={dismissSyncError}
                  className="p-1 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0 transition-colors cursor-pointer"
                  title={isIt ? 'Chiudi avviso' : 'Dismiss notice'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Inline Offline Mode Notice */}
        <OfflineIndicator />

        {/* Continue / Restart Setup Prompt for Untouched Ledgers */}
        <AnimatePresence initial={false}>
          {shouldShowContinueBanner && (
            <OnboardingContinueBanner
              stepIndex={onboardingStepIndex}
              onContinue={() => openOnboardingTour('continue')}
              onRestart={() => openOnboardingTour('restart')}
              onJumpToBalances={() => openOnboardingTour(3)}
              onDismissForSession={() => setSessionContinueDismissed(true)}
            />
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
                onScanReceiptFiles={handleScanReceiptFiles}
                launchPrefill={launchPrefill}
                onConsumeLaunchPrefill={() => setLaunchPrefill(null)}
              />
            ),
            movements: (
              <MovementsView
                openSettings={handleOpenSettings}
                onScanReceiptFiles={handleScanReceiptFiles}
              />
            ),
            accounts: (
              <AccountsView
                onOpenTransfer={handleOpenTransfer}
                openSettings={handleOpenSettings}
              />
            ),
            stats: (
              <StatsView
                openNetChartSignal={openNetChartSignal}
                openSettings={handleOpenSettings}
              />
            ),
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
        openRequest={settingsLaunchRequest}
      />

      {/* Join Shared Account Modal */}
      <JoinAccountModal
        isOpen={isJoinModalOpen}
        onClose={() => {
          setIsJoinModalOpen(false);
          setJoinInitialCode('');
        }}
        initialCode={joinInitialCode}
        onJoined={() => handleSwitchTab('accounts')}
      />

      {/* One-time Shared Accounts Feature Announcement for Active Users */}
      <SharedAccountsIntroModal
        isOpen={isSharedIntroOpen}
        onDismiss={() => {
          setIsSharedIntroOpen(false);
          void dismissSharedAccountsIntro();
        }}
        onExploreSharing={() => {
          setIsSharedIntroOpen(false);
          void dismissSharedAccountsIntro();
          handleOpenSettings('accounts');
        }}
        onJoinWithCode={() => {
          setIsSharedIntroOpen(false);
          void dismissSharedAccountsIntro();
          setIsJoinModalOpen(true);
        }}
      />

      {/* Step-by-Step Interactive Welcome Tour & Setup Wizard */}
      <InteractiveOnboardingTour
        isOpen={isOnboardingOpen}
        onClose={completeOnboarding}
        onNavigateTab={handleSwitchTab}
      />

      {/* Modern Mobile Bottom Tab Bar with Safe Area Bottom */}
      <BottomTabBar
        activeTab={activeTab}
        setActiveTab={handleSwitchTab}
        dragProgressIndex={tabDragProgress}
      />

      {/* Floating AI Assistant Drawer (Multi-turn Gemini Chat + Live Voice) */}
      <AIAssistantDrawer
        hideTrigger={isModalActive}
        pendingReceiptLaunch={pendingReceiptLaunch}
        onConsumeReceiptLaunch={() => setPendingReceiptLaunch(null)}
        onOpenUsageSettings={() =>
          handleOpenSettings({ tab: 'assistant', focusSection: 'usage' })
        }
      />

      {/* Global Undo Notice Toast */}
      <ActionUndoToast />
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
