import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Transaction } from '../types';
import { getIcon } from '../utils/icons';
import { ResponsiveSheet } from './ResponsiveSheet';
import { EmojiGlyph } from './EmojiGlyph';
import { BudgetProgressBar } from './BudgetProgressBar';
import type { SettingsOpenRequest } from './SettingsModal';
import { QuickLogPanel } from './QuickLogPanel';
import { TransactionEditModal } from './TransactionEditModal';
import { DeleteMovementModal } from './DeleteMovementModal';
import {
  MovementsFilterSheet,
  MovementTypeFilter,
  DebtStatusFilter,
  RecurringFilter,
} from './MovementsFilterSheet';
import { TransactionCard } from './TransactionCard';
import { BalanceAdjustmentGroupCard } from './BalanceAdjustmentGroupCard';
import { BalanceAdjustmentGroupEditModal } from './BalanceAdjustmentGroupEditModal';
import { useTabCarouselState } from './TabSwipeCarousel';
import { CategoryAssignModal } from './CategoryAssignModal';
import { TagAssignModal } from './TagAssignModal';
import { OwedAssignModal } from './OwedAssignModal';
import { LocationAssignModal } from './LocationAssignModal';
import { UniteExpensesModal } from './UniteExpensesModal';
import { BatchEditTransactionsModal } from './BatchEditTransactionsModal';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { EASE_SETTLE } from '../utils/motion';
import { setFloatingToastLift } from '../utils/floatingToastSignal';
import { resolveAccountColor } from '../utils/colors';
import { formatShortDate, getLocalTodayDateString, getLocalYesterdayDateString, round2 } from '../utils/format';
import { resolveAutoTransactionNote, isTransactionNoteAutoManaged } from '../utils/transactionNaming';
import { useTheme } from '../context/ThemeContext';
import { SharedAvatarStack } from './SharedAvatarStack';
import { getSharedWithMembers } from '../utils/accountSharing';
import { getLocalizedItemTypeLabel } from '../utils/itemTypes';
import {
  formatMovementCount,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
  TRANSLATIONS,
} from '../utils/i18n';
import {
  Search,
  X,
  SlidersHorizontal,
  Clock,
  Plus,
  Calendar,
  CalendarClock,
  ArrowDown,
  ArrowUpDown,
  Landmark,
  Pin,
  Check,
  Minus,
  CheckSquare,
  Layers,
  Users,
  Tag as TagIcon,
  Repeat,
  ChevronDown,
  Edit2,
  Trash2,
  Gauge,
} from 'lucide-react';

const BATCH_SIZE = 35;

const MOVEMENTS_ROW_VARIANTS = {
  restoredInitial: {
    opacity: 0,
    x: -24,
    scale: 0.97,
    height: 0,
    overflow: 'hidden' as const,
  },
  enter: {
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
  },
  exit: (skipExitAnim: boolean) =>
    skipExitAnim
      ? { opacity: 0, transition: { duration: 0 } }
      : {
          opacity: 0,
          x: -24,
          scale: 0.97,
          height: 0,
          borderTopWidth: 0,
          overflow: 'hidden' as const,
          transition: {
            opacity: { duration: 0.18, ease: EASE_SETTLE },
            x: { duration: 0.22, ease: EASE_SETTLE },
            scale: { duration: 0.22, ease: EASE_SETTLE },
            height: { duration: 0.26, delay: 0.06, ease: EASE_SETTLE },
            borderTopWidth: { duration: 0.26, delay: 0.06, ease: EASE_SETTLE },
          },
        },
};

const MOVEMENTS_SECTION_VARIANTS = {
  restoredInitial: {
    opacity: 0,
    x: -20,
    scale: 0.97,
    height: 0,
    overflow: 'hidden' as const,
  },
  enter: {
    opacity: 1,
    x: 0,
    scale: 1,
    height: 'auto',
    transitionEnd: { overflow: 'visible' as const },
    transition: {
      height: { duration: 0.24, ease: EASE_SETTLE },
      opacity: { duration: 0.2, delay: 0.06, ease: EASE_SETTLE },
      x: { duration: 0.24, delay: 0.06, ease: EASE_SETTLE },
      scale: { duration: 0.24, delay: 0.06, ease: EASE_SETTLE },
    },
  },
  exit: (skipExitAnim: boolean) =>
    skipExitAnim
      ? { opacity: 0, transition: { duration: 0 } }
      : {
          opacity: 0,
          x: -20,
          scale: 0.97,
          height: 0,
          paddingBottom: 0,
          overflow: 'hidden' as const,
          transition: {
            opacity: { duration: 0.18, ease: EASE_SETTLE },
            x: { duration: 0.22, ease: EASE_SETTLE },
            scale: { duration: 0.22, ease: EASE_SETTLE },
            height: { duration: 0.26, delay: 0.06, ease: EASE_SETTLE },
            paddingBottom: { duration: 0.26, delay: 0.06, ease: EASE_SETTLE },
          },
        },
};

interface MovementsViewProps {
  openSettings?: (target?: SettingsOpenRequest) => void;
  onScanReceiptFiles?: (files: File[]) => void;
}

export const MovementsView: React.FC<MovementsViewProps> = ({
  openSettings,
  onScanReceiptFiles,
}) => {
  const { resolvedTheme } = useTheme();
  const { isTouchDevice } = useDeviceInput();
  const {
    currentUser,
    transactions,
    accounts,
    people,
    derivedSharedPeople,
    personDebtSummaries,
    tags,
    derivedSharedTags,
    categoryGroups,
    derivedSharedCategories,
    sharedPersonMembers,
    sharedTagMembers,
    mainCurrency,
    budgetSnapshot,
    formatEUR,
    updateTransaction,
    pushUndoNotice,
    recentlyRestoredTxIds,
    language,
  } = useLedger();

  const recentlyRestoredSet = useMemo(
    () => new Set(recentlyRestoredTxIds),
    [recentlyRestoredTxIds]
  );

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';
  const dateLocale = isIt ? 'it-IT' : 'en-GB';

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<MovementTypeFilter>('all');
  const [showFuture, setShowFuture] = useState<boolean>(false);
  const [recurringFilter, setRecurringFilter] = useState<RecurringFilter>('all');
  const [selectedPersonIds, setSelectedPersonIds] = useState<string[]>([]);
  const [debtStatusFilter, setDebtStatusFilter] = useState<DebtStatusFilter>('all');
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedTagNames, setSelectedTagNames] = useState<string[]>([]);
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [onlyUnconfirmedRates, setOnlyUnconfirmedRates] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');

  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 640
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const syncViewport = () => setIsCompactViewport(mq.matches);
    syncViewport();
    mq.addEventListener('change', syncViewport);
    return () => mq.removeEventListener('change', syncViewport);
  }, []);

  // Progressive infinite-scroll pagination
  const [visibleCount, setVisibleCount] = useState<number>(BATCH_SIZE);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  // Filter drawer sheet & inline compact dropdown menus
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState<boolean>(false);
  const [openFilterDropdown, setOpenFilterDropdown] = useState<'people' | 'accounts' | 'tags' | null>(null);
  const [dropdownCoords, setDropdownCoords] = useState<{ top: number; left: number; maxHeight: number }>({
    top: 120,
    left: 16,
    maxHeight: 300,
  });
  const peopleDropdownBtnRef = useRef<HTMLButtonElement>(null);
  const accountsDropdownBtnRef = useRef<HTMLButtonElement>(null);
  const tagsDropdownBtnRef = useRef<HTMLButtonElement>(null);
  const dropdownPanelRef = useRef<HTMLDivElement>(null);

  // Dock fixed-pin tracking & height measurement (prevents scroll-induced jiggle and bleed-through)
  const { activeTab, isCarouselSettled } = useTabCarouselState();
  const dockRef = useRef<HTMLDivElement>(null);
  const dockSlotRef = useRef<HTMLDivElement>(null);
  const dockSentinelRef = useRef<HTMLDivElement>(null);
  const [dockHeight, setDockHeight] = useState<number>(96);
  const [dockSlotWidth, setDockSlotWidth] = useState<number>(0);
  const [isSentinelAtPin, setIsSentinelAtPin] = useState<boolean>(true);

  const isDockFixed =
    activeTab === 'movements' && isCarouselSettled && isSentinelAtPin;

  useLayoutEffect(() => {
    if (
      typeof window === 'undefined' ||
      activeTab !== 'movements' ||
      !isCarouselSettled
    ) {
      return;
    }

    const sentinel = dockSentinelRef.current;
    const mainEl = sentinel?.closest('main') || null;

    const checkPin = () => {
      if (!sentinel) return;
      const pinTop = mainEl
        ? parseFloat(window.getComputedStyle(mainEl).paddingTop) || 0
        : 0;
      const rect = sentinel.getBoundingClientRect();
      const shouldPin = rect.top <= pinTop + 1;
      setIsSentinelAtPin(prev => (prev === shouldPin ? prev : shouldPin));
    };

    checkPin();
    window.addEventListener('scroll', checkPin, { passive: true });
    window.addEventListener('resize', checkPin);

    let mainObserver: ResizeObserver | undefined;
    if (mainEl && typeof ResizeObserver !== 'undefined') {
      mainObserver = new ResizeObserver(checkPin);
      mainObserver.observe(mainEl);
    }

    return () => {
      window.removeEventListener('scroll', checkPin);
      window.removeEventListener('resize', checkPin);
      mainObserver?.disconnect();
    };
  }, [activeTab, isCarouselSettled]);

  useLayoutEffect(() => {
    const slotEl = dockSlotRef.current;
    if (!slotEl) return;

    const updateWidth = () => {
      const next = slotEl.getBoundingClientRect().width;
      if (next > 0) {
        setDockSlotWidth(prev => (Math.abs(prev - next) < 0.25 ? prev : next));
      }
    };

    updateWidth();
    window.addEventListener('resize', updateWidth);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateWidth);
      observer.observe(slotEl);
    }

    return () => {
      window.removeEventListener('resize', updateWidth);
      observer?.disconnect();
    };
  }, [activeTab, isCarouselSettled, isDockFixed]);

  useEffect(() => {
    const el = dockRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const next = Math.ceil(el.getBoundingClientRect().height);
      if (next > 0) {
        setDockHeight(prev => (prev === next ? prev : next));
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const updateDropdownPosition = useCallback((kind: 'people' | 'accounts' | 'tags') => {
    const btn =
      kind === 'people'
        ? peopleDropdownBtnRef.current
        : kind === 'accounts'
        ? accountsDropdownBtnRef.current
        : tagsDropdownBtnRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const panelWidth = kind === 'accounts' ? 252 : 244;
    const maxLeft = Math.max(12, window.innerWidth - panelWidth - 12);
    const left = Math.max(12, Math.min(maxLeft, rect.left));
    const top = Math.round(rect.bottom + 6);
    const maxHeight = Math.max(180, Math.min(320, window.innerHeight - top - 16));
    setDropdownCoords({ top, left, maxHeight });
  }, []);

  const handleToggleDropdown = useCallback(
    (kind: 'people' | 'accounts' | 'tags') => {
      setOpenFilterDropdown(prev => {
        if (prev === kind) return null;
        updateDropdownPosition(kind);
        return kind;
      });
    },
    [updateDropdownPosition]
  );

  useEffect(() => {
    if (!openFilterDropdown) return;
    const reposition = () => updateDropdownPosition(openFilterDropdown);
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (dropdownPanelRef.current?.contains(target)) return;
      if (peopleDropdownBtnRef.current?.contains(target)) return;
      if (accountsDropdownBtnRef.current?.contains(target)) return;
      if (tagsDropdownBtnRef.current?.contains(target)) return;
      setOpenFilterDropdown(null);
    };
    window.addEventListener('scroll', reposition, { passive: true });
    window.addEventListener('resize', reposition);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('scroll', reposition);
      window.removeEventListener('resize', reposition);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [openFilterDropdown, updateDropdownPosition]);

  // Horizontal click-to-drag & mouse-wheel scrolling for unified quick-filter rail
  const suppressRailClickRef = useRef<boolean>(false);
  const railDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      railDragCleanupRef.current?.();
    };
  }, []);

  const handleHorizontalWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const handleRailPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    const container = e.currentTarget;
    if (container.scrollWidth <= container.clientWidth) return;

    railDragCleanupRef.current?.();
    suppressRailClickRef.current = false;

    const startX = e.clientX;
    const startScrollLeft = container.scrollLeft;
    let hasDragged = false;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!hasDragged && Math.abs(dx) > 5) {
        hasDragged = true;
        container.dataset.dragging = 'true';
      }
      if (hasDragged) {
        container.scrollLeft = startScrollLeft - dx;
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleEnd);
      delete container.dataset.dragging;
      railDragCleanupRef.current = null;
    };

    const handleEnd = () => {
      if (hasDragged) {
        suppressRailClickRef.current = true;
        setTimeout(() => {
          suppressRailClickRef.current = false;
        }, 50);
      }
      cleanup();
    };

    railDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);
  };

  const handleRailClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressRailClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressRailClickRef.current = false;
    }
  };

  // Multi-select toggles
  const togglePersonFilter = useCallback((personId: string) => {
    setSelectedPersonIds(prev =>
      prev.includes(personId) ? prev.filter(id => id !== personId) : [...prev, personId]
    );
  }, []);

  const toggleAccountFilter = useCallback((accId: string) => {
    setSelectedAccountIds(prev =>
      prev.includes(accId) ? prev.filter(id => id !== accId) : [...prev, accId]
    );
  }, []);

  const toggleCategoryFilter = useCallback((catId: string) => {
    setSelectedCategoryIds(prev =>
      prev.includes(catId) ? prev.filter(id => id !== catId) : [...prev, catId]
    );
  }, []);

  const toggleTagFilter = useCallback((tagName: string) => {
    setSelectedTagNames(prev =>
      prev.includes(tagName) ? prev.filter(n => n !== tagName) : [...prev, tagName]
    );
  }, []);

  const toggleCurrencyFilter = useCallback((code: string) => {
    setSelectedCurrencies(prev =>
      prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]
    );
  }, []);

  const clearAllFilters = useCallback(() => {
    setSearchQuery('');
    setTypeFilter('all');
    setShowFuture(false);
    setRecurringFilter('all');
    setSelectedPersonIds([]);
    setDebtStatusFilter('all');
    setSelectedAccountIds([]);
    setSelectedCategoryIds([]);
    setSelectedTagNames([]);
    setSelectedCurrencies([]);
    setOnlyUnconfirmedRates(false);
  }, []);

  // Modal / Drawer states
  const [categorizingTx, setCategorizingTx] = useState<Transaction | null>(null);
  const [taggingTx, setTaggingTx] = useState<Transaction | null>(null);
  const [editingOwedTx, setEditingOwedTx] = useState<Transaction | null>(null);
  const [editingLocationTx, setEditingLocationTx] = useState<Transaction | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  const [editingAdjGroup, setEditingAdjGroup] = useState<Transaction[] | null>(null);
  const [adjGroupToDelete, setAdjGroupToDelete] = useState<Transaction[] | null>(null);

  // Add expense on specific day modal
  const [addDayModalDate, setAddDayModalDate] = useState<string | null>(null);

  // Multi-select mode for batch Delete, batch Edit, and Unite into a Grouped Expense
  const [isSelectMode, setIsSelectMode] = useState<boolean>(false);
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [isUniteModalOpen, setIsUniteModalOpen] = useState<boolean>(false);
  const [isBatchEditOpen, setIsBatchEditOpen] = useState<boolean>(false);
  const [isBatchDeleteOpen, setIsBatchDeleteOpen] = useState<boolean>(false);
  const multiSelectBarRef = useRef<HTMLDivElement>(null);

  const isTxSelectable = useCallback(
    (tx: Transaction) => tx.varianceTag !== 'balance_adjustment',
    []
  );

  useEffect(() => {
    const validIds = new Set(transactions.filter(isTxSelectable).map(tx => tx.id));
    setSelectedTxIds(prev => {
      const next = prev.filter(id => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [transactions, isTxSelectable]);

  useEffect(() => {
    if (!isSelectMode) {
      setFloatingToastLift('movements-multiselect-bar', 0);
      return;
    }

    const syncLift = () => {
      if (typeof window === 'undefined') return;
      const shouldLift = isTouchDevice || window.innerWidth < 920;
      if (!shouldLift) {
        setFloatingToastLift('movements-multiselect-bar', 0);
        return;
      }
      const boxHeight = Math.ceil(
        multiSelectBarRef.current?.getBoundingClientRect().height || 86
      );
      setFloatingToastLift('movements-multiselect-bar', boxHeight + 14);
    };

    const rafId = window.requestAnimationFrame(syncLift);
    const el = multiSelectBarRef.current;
    const observer =
      el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncLift) : null;
    if (observer && el) observer.observe(el);
    window.addEventListener('resize', syncLift);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', syncLift);
      setFloatingToastLift('movements-multiselect-bar', 0);
    };
  }, [isSelectMode, isTouchDevice]);

  const toggleSelectTx = useCallback((txId: string) => {
    setSelectedTxIds(prev =>
      prev.includes(txId) ? prev.filter(id => id !== txId) : [...prev, txId]
    );
  }, []);

  const exitSelectMode = useCallback(() => {
    setIsSelectMode(false);
    setSelectedTxIds([]);
    setIsUniteModalOpen(false);
    setIsBatchEditOpen(false);
    setIsBatchDeleteOpen(false);
  }, []);

  const enterSelectModeWithTx = useCallback(
    (tx: Transaction) => {
      if (!isTxSelectable(tx)) return;
      setEditingTitleTxId(null);
      setOpenFilterDropdown(null);
      setIsSelectMode(true);
      setSelectedTxIds(prev => (prev.includes(tx.id) ? prev : [...prev, tx.id]));
    },
    [isTxSelectable]
  );

  // Inline title editing directly on click
  const [editingTitleTxId, setEditingTitleTxId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (
        txToDelete ||
        editingTx ||
        editingAdjGroup?.length ||
        adjGroupToDelete?.length ||
        categorizingTx ||
        taggingTx ||
        editingOwedTx ||
        editingLocationTx ||
        isFilterSheetOpen ||
        isUniteModalOpen ||
        isBatchEditOpen ||
        isBatchDeleteOpen
      ) {
        return;
      }
      if (openFilterDropdown) {
        e.preventDefault();
        setOpenFilterDropdown(null);
      } else if (addDayModalDate) {
        e.preventDefault();
        setAddDayModalDate(null);
      } else if (editingTitleTxId) {
        e.preventDefault();
        setEditingTitleTxId(null);
      } else if (isSelectMode) {
        e.preventDefault();
        exitSelectMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    txToDelete,
    editingTx,
    editingAdjGroup,
    adjGroupToDelete,
    categorizingTx,
    taggingTx,
    editingOwedTx,
    editingLocationTx,
    openFilterDropdown,
    isFilterSheetOpen,
    isUniteModalOpen,
    isBatchEditOpen,
    isBatchDeleteOpen,
    addDayModalDate,
    editingTitleTxId,
    isSelectMode,
    exitSelectMode,
  ]);

  const allCategories = useMemo(() => {
    const local = categoryGroups.flatMap(g => g.categories);
    const localIds = new Set(local.map(c => c.id));
    return [...local, ...derivedSharedCategories.filter(c => !localIds.has(c.id))];
  }, [categoryGroups, derivedSharedCategories]);

  const filterCategoryGroups = useMemo(() => {
    if (derivedSharedCategories.length === 0) return categoryGroups;
    const existingIds = new Set(categoryGroups.flatMap(g => g.categories.map(c => c.id)));
    const extraShared = derivedSharedCategories.filter(c => !existingIds.has(c.id));
    if (extraShared.length === 0) return categoryGroups;
    return [
      ...categoryGroups,
      {
        id: 'grp-shared-derived',
        name: isIt ? 'Condivise' : 'Shared',
        type: 'expense' as const,
        targetAllocationPercent: 0,
        categories: extraShared,
      },
    ];
  }, [categoryGroups, derivedSharedCategories, isIt]);

  const sortLaterCat = useMemo(
    () => allCategories.find(c => c.isDefaultSortLater || c.id === 'cat-sort-later'),
    [allCategories]
  );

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

  const todayStr = getLocalTodayDateString();
  const sortLaterId = sortLaterCat?.id || 'cat-sort-later';

  // Count unsorted items (exclude balance adjustments and match current future-date visibility)
  const unsortedCount = useMemo(() => {
    return transactions.filter(
      tr =>
        (!showFuture ? !tr.date || tr.date <= todayStr : true) &&
        tr.type === 'expense' &&
        tr.varianceTag !== 'balance_adjustment' &&
        (tr.categoryId === sortLaterId || !tr.categoryId)
    ).length;
  }, [transactions, sortLaterId, showFuture, todayStr]);

  const futureCount = useMemo(
    () => transactions.filter(tr => Boolean(tr.date && tr.date > todayStr)).length,
    [transactions, todayStr]
  );

  const allKnownTags = useMemo(() => {
    const localIds = new Set(tags.map(tg => tg.id));
    const localNames = new Set(tags.map(tg => tg.name.trim().toLowerCase()));
    return [
      ...tags,
      ...derivedSharedTags.filter(
        tg => !localIds.has(tg.id) && !localNames.has(tg.name.trim().toLowerCase())
      ),
    ];
  }, [tags, derivedSharedTags]);

  const sortedTags = useMemo(
    () => [...allKnownTags].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [allKnownTags]
  );

  const allKnownPeople = useMemo(() => {
    const localIds = new Set(people.map(p => p.id));
    return [...people, ...derivedSharedPeople.filter(p => !localIds.has(p.id))];
  }, [people, derivedSharedPeople]);

  const sortedPeople = useMemo(
    () =>
      [...allKnownPeople]
        .filter(p => !p.isArchived || selectedPersonIds.includes(p.id))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [allKnownPeople, selectedPersonIds]
  );

  const filterAccounts = useMemo(
    () => accounts.filter(a => !a.isArchived || selectedAccountIds.includes(a.id)),
    [accounts, selectedAccountIds]
  );

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    (showFuture ? 1 : 0) +
    (recurringFilter !== 'all' ? 1 : 0) +
    selectedPersonIds.length +
    (debtStatusFilter !== 'all' ? 1 : 0) +
    selectedAccountIds.length +
    selectedCategoryIds.length +
    selectedTagNames.length +
    selectedCurrencies.length +
    (onlyUnconfirmedRates ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const sheetFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    (showFuture ? 1 : 0) +
    (recurringFilter !== 'all' ? 1 : 0) +
    selectedPersonIds.length +
    (debtStatusFilter !== 'all' ? 1 : 0) +
    selectedAccountIds.length +
    selectedCategoryIds.length +
    selectedTagNames.length +
    selectedCurrencies.length +
    (onlyUnconfirmedRates ? 1 : 0);

  // Distinct original currencies used across transactions & accounts
  const { usedCurrencies, hasUnconfirmedRates } = useMemo(() => {
    const set = new Set<string>();
    let unconfirmed = false;
    for (const t of transactions) {
      set.add((t.originalCurrency || t.mainCurrency || mainCurrency).toUpperCase());
      if (t.isRateUnconfirmed) unconfirmed = true;
    }
    return {
      usedCurrencies: Array.from(set).sort((a, b) =>
        a === mainCurrency ? -1 : b === mainCurrency ? 1 : a.localeCompare(b)
      ),
      hasUnconfirmedRates: unconfirmed,
    };
  }, [transactions, mainCurrency]);

  // Filter ALL-TIME transactions cleanly across all dimensions
  const filtered = useMemo(() => {
    const normalizedSelectedTags = selectedTagNames.map(s => s.toLowerCase());
    const excludedSystemTags = new Set([
      'debt_repayment',
      'repayment_extra',
      'unrecovered_discount',
      'balance_adjustment',
      'recurring',
    ]);

    return transactions.filter(tr => {
      if (!showFuture && tr.date && tr.date > todayStr) {
        return false;
      }

      if (recurringFilter !== 'all') {
        const isRecurringTx = Boolean(tr.recurringRuleId || tr.tags?.includes('recurring'));
        if (recurringFilter === 'recurring' && !isRecurringTx) return false;
        if (recurringFilter === 'non_recurring' && isRecurringTx) return false;
      }

      if (typeFilter === 'unsorted') {
        if (tr.type !== 'expense' || tr.varianceTag === 'balance_adjustment') return false;
        if (tr.categoryId !== sortLaterId && tr.categoryId) return false;
      } else if (typeFilter !== 'all' && tr.type !== typeFilter) {
        return false;
      }

      if (selectedPersonIds.length > 0) {
        const matchesParent = Boolean(
          tr.owedByPersonId && selectedPersonIds.includes(tr.owedByPersonId)
        );
        const matchesSub = Boolean(
          tr.subItems?.some(s => s.owedByPersonId && selectedPersonIds.includes(s.owedByPersonId))
        );
        if (!matchesParent && !matchesSub) {
          return false;
        }
      }

      if (debtStatusFilter === 'pending') {
        const hasOpenParent = Boolean(tr.owedByPersonId && !tr.isSettled);
        const hasOpenSub = Boolean(tr.subItems?.some(s => s.owedByPersonId && !s.isSettled));
        if (!hasOpenParent && !hasOpenSub) return false;
      } else if (debtStatusFilter === 'settled') {
        const hasSettledParent = Boolean(tr.owedByPersonId && tr.isSettled);
        const hasSettledSub = Boolean(tr.subItems?.some(s => s.owedByPersonId && s.isSettled));
        if (!hasSettledParent && !hasSettledSub) return false;
      }

      if (selectedAccountIds.length > 0) {
        const matchesAcc =
          selectedAccountIds.includes(tr.accountId) ||
          (tr.toAccountId ? selectedAccountIds.includes(tr.toAccountId) : false);
        if (!matchesAcc) return false;
      }

      if (selectedCategoryIds.length > 0) {
        const matchesCat =
          (tr.categoryId && selectedCategoryIds.includes(tr.categoryId)) ||
          Boolean(tr.subItems?.some(s => s.categoryId && selectedCategoryIds.includes(s.categoryId))) ||
          (sortLaterCat &&
            selectedCategoryIds.includes(sortLaterCat.id) &&
            tr.type === 'expense' &&
            !tr.categoryId);
        if (!matchesCat) return false;
      }

      if (normalizedSelectedTags.length > 0) {
        const txTags = (tr.tags || [])
          .filter(tag => !excludedSystemTags.has(tag))
          .map(tag => tag.replace(/^#+/, '').toLowerCase());
        const legacyGrp = tr.occasionGroupId
          ? allKnownTags.find(g => g.id === tr.occasionGroupId)
          : undefined;
        const hasLegacyMatch =
          !!tr.occasionGroupId &&
          (selectedTagNames.includes(tr.occasionGroupId) ||
            (legacyGrp ? normalizedSelectedTags.includes(legacyGrp.name.toLowerCase()) : false));
        const matchesAnyTag =
          txTags.some(tag => normalizedSelectedTags.includes(tag)) || hasLegacyMatch;
        if (!matchesAnyTag) return false;
      }

      if (selectedCurrencies.length > 0) {
        const txCurr = (tr.originalCurrency || tr.mainCurrency || mainCurrency).toUpperCase();
        if (!selectedCurrencies.includes(txCurr)) return false;
      }

      if (onlyUnconfirmedRates && !tr.isRateUnconfirmed) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const qNoHash = q.replace(/^#+/, '');
        const noteMatch = (tr.note || '').toLowerCase().includes(q);
        const notesMatch = (tr.notes || '').toLowerCase().includes(q);
        const locationMatch =
          (tr.location?.name || '').toLowerCase().includes(q) ||
          (tr.location?.address || '').toLowerCase().includes(q);
        const amountMatch = tr.amount.toString().includes(q);
        const origAmountMatch =
          tr.originalAmount !== undefined && tr.originalAmount.toString().includes(q);
        const currMatch = (tr.originalCurrency || tr.mainCurrency || '').toLowerCase().includes(q);
        const cat = allCategories.find(c => c.id === tr.categoryId);
        const catName = cat
          ? `${cat.name} ${getLocalizedCategoryName(cat.id, cat.name, language)}`.toLowerCase()
          : (tr.categorySnapshot?.name || '').toLowerCase();
        const subCat = cat?.subcategories?.find(s => s.id === tr.subcategoryId);
        const subCatName = subCat
          ? `${subCat.name} ${getLocalizedSubcategoryName(subCat.id, subCat.name, language)}`.toLowerCase()
          : (tr.subcategorySnapshot?.name || '').toLowerCase();
        const accName = accounts.find(a => a.id === tr.accountId)?.name.toLowerCase() || '';
        const toAccName = tr.toAccountId
          ? accounts.find(a => a.id === tr.toAccountId)?.name.toLowerCase() || ''
          : '';
        const personName = tr.owedByPersonId
          ? (
              allKnownPeople.find(p => p.id === tr.owedByPersonId)?.name ||
              tr.owedByPersonSnapshot?.name ||
              ''
            ).toLowerCase()
          : '';
        const tagMatch = (tr.tags || []).some(tag => tag.toLowerCase().includes(qNoHash));
        const legacyGroupMatch =
          allKnownTags.find(g => g.id === tr.occasionGroupId)?.name.toLowerCase().includes(qNoHash) ||
          false;
        const subItemsMatch = (tr.subItems || []).some(s => {
          if ((s.name || '').toLowerCase().includes(q)) return true;
          if ((s.notes || '').toLowerCase().includes(q)) return true;
          if (s.amount.toString().includes(q)) return true;
          if (s.originalAmount !== undefined && s.originalAmount.toString().includes(q)) {
            return true;
          }
          if (s.itemType) {
            const localizedType = getLocalizedItemTypeLabel(s.itemType, language).toLowerCase();
            if (s.itemType.toLowerCase().includes(q) || localizedType.includes(q)) return true;
          }
          if (s.categoryId) {
            const sCat = allCategories.find(c => c.id === s.categoryId);
            const sCatStr = sCat
              ? `${sCat.name} ${getLocalizedCategoryName(sCat.id, sCat.name, language)}`.toLowerCase()
              : (s.categorySnapshot?.name || '').toLowerCase();
            if (sCatStr.includes(q)) return true;
            if (s.subcategoryId) {
              const sSub = sCat?.subcategories?.find(sb => sb.id === s.subcategoryId);
              const sSubStr = sSub
                ? `${sSub.name} ${getLocalizedSubcategoryName(sSub.id, sSub.name, language)}`.toLowerCase()
                : (s.subcategorySnapshot?.name || '').toLowerCase();
              if (sSubStr.includes(q)) return true;
            }
          }
          if (s.owedByPersonId) {
            const pName = (
              allKnownPeople.find(p => p.id === s.owedByPersonId)?.name ||
              s.owedByPersonSnapshot?.name ||
              ''
            ).toLowerCase();
            if (pName.includes(q)) return true;
          }
          return false;
        });

        return (
          noteMatch ||
          notesMatch ||
          locationMatch ||
          amountMatch ||
          origAmountMatch ||
          currMatch ||
          catName.includes(q) ||
          subCatName.includes(q) ||
          accName.includes(q) ||
          toAccName.includes(q) ||
          personName.includes(q) ||
          tagMatch ||
          legacyGroupMatch ||
          subItemsMatch
        );
      }
      return true;
    });
  }, [
    transactions,
    showFuture,
    todayStr,
    recurringFilter,
    typeFilter,
    selectedPersonIds,
    debtStatusFilter,
    selectedAccountIds,
    selectedCategoryIds,
    selectedTagNames,
    selectedCurrencies,
    onlyUnconfirmedRates,
    searchQuery,
    allCategories,
    accounts,
    allKnownPeople,
    allKnownTags,
    sortLaterCat,
    mainCurrency,
    language,
  ]);

  const activeBudgetStrips = useMemo(() => {
    if (!budgetSnapshot.enabled) return [];
    const strips: Array<{
      key: string;
      title: string;
      emoji?: string;
      periodText: string;
      spent: number;
      committedRecurring: number;
      effectiveLimit: number;
      remaining: number;
      overage: number;
      remainingPercent: number;
      reservedRemainingPercent: number;
      status: 'normal' | 'warning' | 'over';
    }> = [];

    if (selectedCategoryIds.length === 1) {
      const catBudget = budgetSnapshot.categories[selectedCategoryIds[0]];
      if (catBudget) {
        strips.push({
          key: `cat-${catBudget.id}`,
          title: getLocalizedCategoryName(
            catBudget.category.id,
            catBudget.category.name,
            language
          ),
          periodText: t.budget.cycleRange
            .replace('{start}', formatShortDate(budgetSnapshot.cycle.cycleStartStr, language))
            .replace('{end}', formatShortDate(budgetSnapshot.cycle.cycleEndStr, language)),
          spent: catBudget.spent,
          committedRecurring: catBudget.committedRecurring,
          effectiveLimit: catBudget.effectiveLimit,
          remaining: catBudget.remaining,
          overage: catBudget.overage,
          remainingPercent: catBudget.remainingPercent,
          reservedRemainingPercent: catBudget.reservedRemainingPercent,
          status: catBudget.status,
        });
      }
    }

    if (selectedTagNames.length === 1) {
      const targetName = selectedTagNames[0].trim().toLowerCase();
      const matchedTag = allKnownTags.find(
        tg => tg.name.trim().toLowerCase() === targetName || tg.id === selectedTagNames[0]
      );
      const tagBudget = matchedTag ? budgetSnapshot.tags[matchedTag.id] : undefined;
      if (tagBudget) {
        const periodText =
          tagBudget.mode === 'project'
            ? tagBudget.windowStartStr && tagBudget.windowEndStr
              ? t.budget.projectDates
                  .replace('{start}', formatShortDate(tagBudget.windowStartStr, language))
                  .replace('{end}', formatShortDate(tagBudget.windowEndStr, language))
              : t.budget.projectOpenEnded
            : t.budget.cycleRange
                .replace('{start}', formatShortDate(budgetSnapshot.cycle.cycleStartStr, language))
                .replace('{end}', formatShortDate(budgetSnapshot.cycle.cycleEndStr, language));
        strips.push({
          key: `tag-${tagBudget.id}`,
          title: `#${tagBudget.tag.name}`,
          emoji: tagBudget.tag.emoji,
          periodText,
          spent: tagBudget.spent,
          committedRecurring: tagBudget.committedRecurring,
          effectiveLimit: tagBudget.effectiveLimit,
          remaining: tagBudget.remaining,
          overage: tagBudget.overage,
          remainingPercent: tagBudget.remainingPercent,
          reservedRemainingPercent: tagBudget.reservedRemainingPercent,
          status: tagBudget.status,
        });
      }
    }

    return strips;
  }, [
    budgetSnapshot,
    selectedCategoryIds,
    selectedTagNames,
    allKnownTags,
    language,
    t.budget.cycleRange,
    t.budget.projectDates,
    t.budget.projectOpenEnded,
  ]);

  // Reset pagination batch back to 35 whenever filters or sort change
  const filterSignature = `${searchQuery}|${typeFilter}|${showFuture}|${recurringFilter}|${selectedPersonIds.join(',')}|${debtStatusFilter}|${selectedAccountIds.join(',')}|${selectedCategoryIds.join(',')}|${selectedTagNames.join(',')}|${selectedCurrencies.join(',')}|${onlyUnconfirmedRates}|${sortBy}|${sortDirection}`;
  const prevFilterSigRef = useRef(filterSignature);
  const isFilterTransition = prevFilterSigRef.current !== filterSignature;
  useEffect(() => {
    prevFilterSigRef.current = filterSignature;
  }, [filterSignature]);

  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [
    searchQuery,
    showFuture,
    recurringFilter,
    typeFilter,
    selectedPersonIds,
    debtStatusFilter,
    selectedAccountIds,
    selectedCategoryIds,
    selectedTagNames,
    selectedCurrencies,
    onlyUnconfirmedRates,
    sortBy,
    sortDirection,
  ]);

  // Flat sorted transactions (across entire filtered dataset)
  const orderedTransactions = useMemo(() => {
    if (sortBy === 'amount') {
      return [...filtered].sort((a, b) => {
        const diff = sortDirection === 'desc' ? b.amount - a.amount : a.amount - b.amount;
        if (Math.abs(diff) > 0.0001) return diff;
        const dComp = b.date.localeCompare(a.date);
        if (dComp !== 0) return dComp;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
    }
    return [...filtered].sort((a, b) => {
      const dateComp =
        sortDirection === 'asc'
          ? a.date.localeCompare(b.date)
          : b.date.localeCompare(a.date);
      if (dateComp !== 0) return dateComp;
      return sortDirection === 'asc'
        ? (a.createdAt || '').localeCompare(b.createdAt || '')
        : (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [filtered, sortBy, sortDirection]);

  // Summary figures across ALL filtered movements (full movement amounts, excl. balance adjustments)
  const filteredSummary = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const tr of filtered) {
      if (tr.varianceTag === 'balance_adjustment') continue;
      if (tr.type === 'income') inflow = round2(inflow + tr.amount);
      else if (tr.type === 'expense') outflow = round2(outflow + tr.amount);
    }
    return {
      inflow,
      outflow,
      net: round2(inflow - outflow),
    };
  }, [filtered]);

  // Full day totals across ALL filtered items (exclude balance adjustments from income-expense net)
  const fullDayStatsByDate = useMemo(() => {
    const map = new Map<string, { total: number; count: number }>();
    for (const tr of filtered) {
      const prev = map.get(tr.date) || { total: 0, count: 0 };
      const delta =
        tr.varianceTag === 'balance_adjustment'
          ? 0
          : tr.type === 'income'
          ? tr.amount
          : tr.type === 'expense'
          ? -tr.amount
          : 0;
      map.set(tr.date, {
        total: round2(prev.total + delta),
        count: prev.count + 1,
      });
    }
    return map;
  }, [filtered]);

  // Sliced visible batch for progressive scroll rendering
  const visibleTransactions = useMemo(
    () => orderedTransactions.slice(0, visibleCount),
    [orderedTransactions, visibleCount]
  );

  const hasMoreMovements = visibleCount < orderedTransactions.length;

  const loadMoreBatch = useCallback(() => {
    setVisibleCount(prev => {
      if (prev >= orderedTransactions.length) return prev;
      return Math.min(orderedTransactions.length, prev + BATCH_SIZE);
    });
  }, [orderedTransactions.length]);

  // Reliable automatic infinite-scroll loader (scroll listener + IntersectionObserver + fill-viewport check)
  useEffect(() => {
    if (!hasMoreMovements) return;

    const checkAndLoad = () => {
      const sentinel = loadMoreSentinelRef.current;
      if (!sentinel) return;
      const rect = sentinel.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 650) {
        loadMoreBatch();
      }
    };

    const raf = window.requestAnimationFrame(checkAndLoad);

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined' && loadMoreSentinelRef.current) {
      observer = new IntersectionObserver(
        entries => {
          if (entries[0]?.isIntersecting) {
            loadMoreBatch();
          }
        },
        { rootMargin: '650px 0px', threshold: 0 }
      );
      observer.observe(loadMoreSentinelRef.current);
    }

    window.addEventListener('scroll', checkAndLoad, { passive: true });
    window.addEventListener('resize', checkAndLoad);

    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('scroll', checkAndLoad);
      window.removeEventListener('resize', checkAndLoad);
    };
  }, [hasMoreMovements, visibleCount, loadMoreBatch]);

  // Group visible batch by date when sorted by date
  const groupedVisibleTransactions = useMemo(() => {
    const todayStr = getLocalTodayDateString();
    const currentYear = todayStr.slice(0, 4);
    const yesterdayStr = getLocalYesterdayDateString();

    const formatLocaleWeekdayDayMonth = (isoDate: string) => {
      if (!isoDate) return '';
      const d = new Date(`${isoDate}T00:00:00`);
      if (isNaN(d.getTime())) return isoDate;
      return d.toLocaleDateString(dateLocale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
    };

    const groups: {
      date: string;
      label: string;
      secondaryLabel?: string;
      txs: Transaction[];
      dayTotal: number;
      dayCount: number;
    }[] = [];
    const groupMap = new Map<string, (typeof groups)[number]>();

    for (const tx of visibleTransactions) {
      let existing = groupMap.get(tx.date);
      if (!existing) {
        let label = tx.date;
        let secondaryLabel: string | undefined;

        if (tx.date === todayStr) {
          label = t.common.today;
          secondaryLabel = formatLocaleWeekdayDayMonth(tx.date);
        } else if (tx.date === yesterdayStr) {
          label = t.common.yesterday;
          secondaryLabel = formatLocaleWeekdayDayMonth(tx.date);
        } else if (tx.date.slice(0, 4) === currentYear) {
          label = formatLocaleWeekdayDayMonth(tx.date) || tx.date;
        } else {
          label = `${formatLocaleWeekdayDayMonth(tx.date) || tx.date} ${tx.date.slice(0, 4)}`;
        }

        const stats = fullDayStatsByDate.get(tx.date) || { total: 0, count: 0 };
        existing = {
          date: tx.date,
          label,
          secondaryLabel,
          txs: [],
          dayTotal: stats.total,
          dayCount: stats.count,
        };
        groupMap.set(tx.date, existing);
        groups.push(existing);
      }
      existing.txs.push(tx);
    }

    return groups;
  }, [visibleTransactions, fullDayStatsByDate, dateLocale, t.common.today, t.common.yesterday]);

  const prevVisibleDatesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    prevVisibleDatesRef.current = new Set(groupedVisibleTransactions.map(g => g.date));
  }, [groupedVisibleTransactions]);



  const handleSelectCategory = (catId: string, subId?: string) => {
    if (!categorizingTx) return;
    const parentGroup = categoryGroups.find(g => g.categories.some(c => c.id === catId));
    const prevCat = allCategories.find(c => c.id === categorizingTx.categoryId) || null;
    const prevSub =
      prevCat?.subcategories?.find(s => s.id === categorizingTx.subcategoryId) || null;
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

    const prevSnapshot = JSON.parse(JSON.stringify(categorizingTx)) as Transaction;
    updateTransaction(categorizingTx.id, {
      categoryId: catId,
      subcategoryId: subId || undefined,
      groupId: parentGroup?.id,
      ...(isAuto && nextAutoNote ? { note: nextAutoNote, isNoteCustom: false } : {}),
    });
    pushUndoNotice({
      kind: 'edit',
      count: 1,
      title: isAuto && nextAutoNote ? nextAutoNote : categorizingTx.note,
      snapshot: { restoreTxs: [prevSnapshot] },
    });
    setCategorizingTx(null);
  };

  const handleOpenEdit = (tx: Transaction) => {
    setEditingTx(tx);
  };

  const selectedTransactions = useMemo(
    () => transactions.filter(tx => selectedTxIds.includes(tx.id)),
    [transactions, selectedTxIds]
  );

  const canUniteSelected = useMemo(
    () =>
      selectedTransactions.length >= 2 &&
      selectedTransactions.every(
        tx => tx.type === 'expense' && tx.varianceTag !== 'balance_adjustment'
      ),
    [selectedTransactions]
  );

  const visibleSelectableTxIds = useMemo(
    () => visibleTransactions.filter(isTxSelectable).map(tx => tx.id),
    [visibleTransactions, isTxSelectable]
  );

  const daySelectableIdsByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const tx of filtered) {
      if (!isTxSelectable(tx)) continue;
      const list = map.get(tx.date);
      if (list) {
        list.push(tx.id);
      } else {
        map.set(tx.date, [tx.id]);
      }
    }
    return map;
  }, [filtered, isTxSelectable]);

  const handleToggleSelectDay = useCallback(
    (date: string) => {
      const dayIds = daySelectableIdsByDate.get(date) || [];
      if (dayIds.length === 0) return;
      setEditingTitleTxId(null);
      setOpenFilterDropdown(null);
      setIsSelectMode(true);
      setSelectedTxIds(prev => {
        const daySet = new Set(dayIds);
        const allSelected = dayIds.every(id => prev.includes(id));
        if (allSelected) {
          return prev.filter(id => !daySet.has(id));
        }
        return Array.from(new Set([...prev, ...dayIds]));
      });
    },
    [daySelectableIdsByDate]
  );

  const areAllVisibleSelected =
    visibleSelectableTxIds.length > 0 &&
    visibleSelectableTxIds.every(id => selectedTxIds.includes(id));

  const handleToggleSelectAllVisible = () => {
    if (areAllVisibleSelected) {
      setSelectedTxIds(prev => prev.filter(id => !visibleSelectableTxIds.includes(id)));
    } else {
      setSelectedTxIds(prev => Array.from(new Set([...prev, ...visibleSelectableTxIds])));
    }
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
    const prevSnapshot = JSON.parse(JSON.stringify(editingLocationTx)) as Transaction;
    updateTransaction(editingLocationTx.id, {
      location: location || undefined,
      ...(isAuto && nextAutoNote ? { note: nextAutoNote, isNoteCustom: false } : {}),
    });
    pushUndoNotice({
      kind: 'edit',
      count: 1,
      title: isAuto && nextAutoNote ? nextAutoNote : editingLocationTx.note,
      snapshot: { restoreTxs: [prevSnapshot] },
    });
    setEditingLocationTx(null);
  };

  const renderMovementRow = (tx: Transaction, showDateBadge: boolean) => (
    <TransactionCard
      key={tx.id}
      transaction={tx}
      showDateBadge={showDateBadge}
      highlightQuery={searchQuery.trim()}
      isEditingTitle={editingTitleTxId === tx.id}
      editingTitleValue={editingTitleValue}
      onChangeEditingTitle={setEditingTitleValue}
      onStartTitleEdit={e => handleStartTitleEdit(e, tx)}
      onSaveTitleEdit={() => handleSaveTitleEdit(tx.id)}
      onCancelTitleEdit={() => setEditingTitleTxId(null)}
      onOpenEdit={() => handleOpenEdit(tx)}
      onOpenCategoryPicker={() => setCategorizingTx(tx)}
      onOpenTagPicker={() => setTaggingTx(tx)}
      onOpenOwedPicker={() => setEditingOwedTx(tx)}
      onOpenLocationPicker={() => setEditingLocationTx(tx)}
      onRequestDelete={() => setTxToDelete(tx)}
      selectionMode={isSelectMode}
      isSelected={selectedTxIds.includes(tx.id)}
      isSelectable={isTxSelectable(tx)}
      onToggleSelect={() => toggleSelectTx(tx.id)}
      onRequestEnterSelection={() => enterSelectModeWithTx(tx)}
    />
  );

  return (
    <div
      style={{ '--dock-h': `${dockHeight}px` } as React.CSSProperties}
      className="w-full max-w-lg md:max-w-5xl mx-auto pb-16 min-w-0"
    >
      {/* ========================================================================= */}
      {/* FIXED / STICKY LEDGER DOCK (Pins smoothly below Navbar with full-bleed opaque backdrop) */}
      {/* ========================================================================= */}
      <div ref={dockSlotRef} className="min-w-0 w-full">
        <div ref={dockSentinelRef} className="h-0 w-full" aria-hidden="true" />
        {isDockFixed && (
          <div style={{ height: dockHeight }} aria-hidden="true" />
        )}
        <div
          className={
            isDockFixed
              ? 'fixed top-0 inset-x-0 z-30 movements-dock-fixed bg-[#FAFAFA] dark:bg-[#09090b]'
              : 'relative z-30 min-w-0 w-full'
          }
        >
          <div className={isDockFixed ? 'w-full' : 'min-w-0 w-full'}>
            <div
              ref={dockRef}
              style={
                isDockFixed && dockSlotWidth > 0
                  ? { width: `${dockSlotWidth}px` }
                  : undefined
              }
              className={
                isDockFixed
                  ? dockSlotWidth > 0
                    ? 'mx-auto pb-2.5 min-w-0'
                    : 'w-full max-w-lg md:max-w-5xl mx-auto px-3 sm:px-6 pb-2.5 min-w-0'
                  : 'relative pb-2.5 min-w-0 w-full'
              }
            >
              {!isDockFixed && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-24 bottom-2.5 -inset-x-6 bg-[#FAFAFA] dark:bg-[#09090b]"
                />
              )}

              {isDockFixed && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 -bottom-0.5 h-1.5 bg-[#FAFAFA] dark:bg-[#09090b]"
                />
              )}

              <div className="relative z-10 w-full bg-white dark:bg-zinc-900 rounded-2xl sm:rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-2.5 sm:p-3 shadow-xs space-y-2 transition-colors min-w-0">
          {/* Row 1: Compact Search + Filter Sheet Trigger + Sort Control */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={
                  isCompactViewport
                    ? t.movements.searchShort
                    : t.movements.searchPlaceholder
                }
                className="w-full h-9 pl-8 pr-7 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200/90 dark:border-zinc-700/80 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-800 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                  aria-label={isIt ? 'Cancella ricerca' : 'Clear search'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Multi-select Button (PC & Mobile) */}
            <button
              type="button"
              onClick={() => {
                if (isSelectMode) {
                  exitSelectMode();
                } else {
                  setOpenFilterDropdown(null);
                  setEditingTitleTxId(null);
                  setIsSelectMode(true);
                }
              }}
              aria-pressed={isSelectMode}
              className={`h-9 px-2.5 sm:px-3 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap ${
                isSelectMode
                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-2xs'
                  : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/90 dark:border-zinc-700/80'
              }`}
              title={isSelectMode ? t.movements.cancelSelect : t.movements.selectMode}
            >
              {isSelectMode ? (
                <X className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="hidden xs:inline sm:inline">
                {isSelectMode ? t.movements.cancelSelect : t.movements.selectMode}
              </span>
            </button>

            {/* Unified Filters Drawer Button */}
            <button
              type="button"
              onClick={() => {
                setOpenFilterDropdown(null);
                setIsFilterSheetOpen(true);
              }}
              className={`h-9 px-2.5 sm:px-3 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap ${
                sheetFilterCount > 0
                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-2xs'
                  : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/90 dark:border-zinc-700/80'
              }`}
              title={
                isIt
                  ? 'Apri tutti i filtri'
                  : 'Open all filters'
              }
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xs:inline sm:inline">{t.movements.filters}</span>
              {sheetFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-white/20 dark:bg-zinc-950/15">
                  {sheetFilterCount}
                </span>
              )}
            </button>

            {/* Sort Pill */}
            <LayoutGroup id="movements-sort-group">
              <div className="relative inline-flex items-center p-0.5 h-9 bg-zinc-100 dark:bg-zinc-800 rounded-xl select-none text-[11px] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (sortBy === 'date') {
                      setSortDirection(prev => (prev === 'desc' ? 'asc' : 'desc'));
                    } else {
                      setSortBy('date');
                      setSortDirection('desc');
                    }
                  }}
                  className={`relative z-10 h-8 px-2 sm:px-2.5 rounded-lg font-semibold flex items-center gap-1 transition-colors cursor-pointer select-none whitespace-nowrap ${
                    sortBy === 'date'
                      ? 'text-zinc-950 dark:text-white'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                  title={
                    isIt
                      ? 'Ordina per data (tocca per invertire)'
                      : 'Sort by date (tap to toggle newest/oldest)'
                  }
                >
                  {sortBy === 'date' && (
                    <motion.div
                      layoutId="movements-sort-pill"
                      transition={{ type: 'spring', stiffness: 440, damping: 30, mass: 0.8 }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-900 shadow-2xs -z-10"
                    />
                  )}
                  <Calendar className="w-3 h-3 shrink-0" />
                  <span className="hidden sm:inline">{t.movements.sortByDate}</span>
                  {sortBy === 'date' && (
                    <motion.span
                      animate={{ rotate: sortDirection === 'asc' ? 180 : 0 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                      className="inline-flex items-center justify-center origin-center"
                    >
                      <ArrowDown className="w-3 h-3 stroke-[2.5]" />
                    </motion.span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (sortBy === 'amount') {
                      setSortDirection(prev => (prev === 'desc' ? 'asc' : 'desc'));
                    } else {
                      setSortBy('amount');
                      setSortDirection('desc');
                    }
                  }}
                  className={`relative z-10 h-8 px-2 sm:px-2.5 rounded-lg font-semibold flex items-center gap-1 transition-colors cursor-pointer select-none whitespace-nowrap ${
                    sortBy === 'amount'
                      ? 'text-zinc-950 dark:text-white'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                  title={
                    isIt
                      ? 'Ordina per importo (tocca per invertire)'
                      : 'Sort by amount (tap to toggle highest/lowest)'
                  }
                >
                  {sortBy === 'amount' && (
                    <motion.div
                      layoutId="movements-sort-pill"
                      transition={{ type: 'spring', stiffness: 440, damping: 30, mass: 0.8 }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-900 shadow-2xs -z-10"
                    />
                  )}
                  {sortBy === 'amount' ? (
                    <motion.span
                      animate={{ rotate: sortDirection === 'asc' ? 180 : 0 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                      className="inline-flex items-center justify-center origin-center shrink-0"
                    >
                      <ArrowDown className="w-3 h-3 stroke-[2.5]" />
                    </motion.span>
                  ) : (
                    <ArrowUpDown className="w-3 h-3 shrink-0" />
                  )}
                  <span className="hidden sm:inline">{t.movements.sortByAmount}</span>
                </button>
              </div>
            </LayoutGroup>
          </div>

          {/* Row 2: Compact Single-Line Pills (All, Expenses, Income, Transfers, Future, Owed, Accounts, Tags) */}
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 max-w-full">
            <div
              data-no-swipe="true"
              onWheel={handleHorizontalWheel}
              onPointerDown={handleRailPointerDown}
              onClickCapture={handleRailClickCapture}
              className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto py-0.5 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
            >
              {/* Type Pills */}
              <LayoutGroup id="movements-type-group">
                {(
                  [
                    { id: 'all', label: t.movements.filterAll },
                    { id: 'expense', label: t.movements.filterExpense },
                    { id: 'income', label: t.movements.filterIncome },
                    { id: 'transfer', label: t.movements.filterTransfers },
                  ] as const
                ).map(tp => {
                  const isSelected = typeFilter === tp.id;
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() =>
                        setTypeFilter(prev =>
                          tp.id === 'all' ? 'all' : prev === tp.id ? 'all' : tp.id
                        )
                      }
                      aria-pressed={isSelected}
                      className={`relative px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 cursor-pointer select-none border ${
                        isSelected
                          ? 'text-white dark:text-zinc-950 border-transparent'
                          : 'bg-zinc-50 dark:bg-zinc-800/75 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200/80 dark:border-zinc-700/70'
                      }`}
                    >
                      {isSelected && (
                        <motion.div
                          layoutId="movements-type-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                          className="absolute inset-0 rounded-xl bg-zinc-950 dark:bg-zinc-100 z-0 shadow-2xs pointer-events-none"
                        />
                      )}
                      <span className="relative z-10">{tp.label}</span>
                    </button>
                  );
                })}
              </LayoutGroup>

              {(unsortedCount > 0 || typeFilter === 'unsorted') && (
                <button
                  type="button"
                  onClick={() =>
                    setTypeFilter(prev => (prev === 'unsorted' ? 'all' : 'unsorted'))
                  }
                  aria-pressed={typeFilter === 'unsorted'}
                  title={isIt ? 'Movimenti Da Smistare' : 'Sort Later movements'}
                  className={`px-2 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 flex items-center gap-1 cursor-pointer select-none border ${
                    typeFilter === 'unsorted'
                      ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                      : 'bg-amber-50/80 dark:bg-amber-950/35 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-900 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                  }`}
                >
                  <Clock className="w-3 h-3 shrink-0" />
                  <span className="hidden md:inline">{t.quickLog.sortLater}</span>
                  <span className="font-mono text-[10px] opacity-90">{unsortedCount}</span>
                </button>
              )}

              {(futureCount > 0 || showFuture) && (
                <button
                  type="button"
                  onClick={() => setShowFuture(prev => !prev)}
                  aria-pressed={showFuture}
                  title={t.movements.showFuture}
                  className={`px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 flex items-center gap-1 cursor-pointer select-none border ${
                    showFuture
                      ? 'bg-violet-600 dark:bg-violet-500 text-white border-violet-600 dark:border-violet-500 shadow-2xs'
                      : 'bg-zinc-50 dark:bg-zinc-800/75 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200/80 dark:border-zinc-700/70'
                  }`}
                >
                  <CalendarClock className="w-3 h-3 shrink-0" />
                  <span>{t.movements.futureChip}</span>
                  {futureCount > 0 && (
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        showFuture ? 'opacity-90' : 'text-zinc-400 dark:text-zinc-500'
                      }`}
                    >
                      {futureCount}
                    </span>
                  )}
                </button>
              )}

              {recurringFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setRecurringFilter('all')}
                  title={isIt ? 'Rimuovi filtro ricorrenza' : 'Clear recurrence filter'}
                  className="px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 flex items-center gap-1 cursor-pointer select-none border bg-cyan-600 dark:bg-cyan-500 text-white border-cyan-600 dark:border-cyan-500 shadow-2xs"
                >
                  <Repeat className="w-3 h-3 shrink-0" />
                  <span>
                    {recurringFilter === 'recurring'
                      ? t.movements.recurring
                      : t.movements.notRecurring}
                  </span>
                  <X className="w-2.5 h-2.5 opacity-85 shrink-0" />
                </button>
              )}

              {(sortedPeople.length > 0 ||
                debtStatusFilter !== 'all' ||
                filterAccounts.length > 0 ||
                sortedTags.length > 0) && (
                <span
                  aria-hidden="true"
                  className="h-4 w-px bg-zinc-200 dark:bg-zinc-700 shrink-0 mx-0.5"
                />
              )}

              {/* Owed / People Dropdown Button */}
              {(sortedPeople.length > 0 || debtStatusFilter !== 'all') && (() => {
                const isOwedActive = selectedPersonIds.length > 0 || debtStatusFilter !== 'all';
                const singlePerson =
                  selectedPersonIds.length === 1
                    ? sortedPeople.find(p => p.id === selectedPersonIds[0])
                    : null;
                const owedLabel =
                  debtStatusFilter === 'settled' && selectedPersonIds.length === 0
                    ? t.movements.settledBadge
                    : singlePerson
                    ? singlePerson.name
                    : t.movements.owedBadge;
                return (
                  <button
                    ref={peopleDropdownBtnRef}
                    type="button"
                    onClick={() => handleToggleDropdown('people')}
                    aria-expanded={openFilterDropdown === 'people'}
                    title={isIt ? 'Filtra per persone / debiti' : 'Filter by owed / people'}
                    className={`px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 flex items-center gap-1 cursor-pointer select-none border ${
                      isOwedActive
                        ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                        : openFilterDropdown === 'people'
                        ? 'bg-amber-100/80 dark:bg-amber-900/40 text-amber-950 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                        : 'bg-amber-50/55 dark:bg-amber-950/25 hover:bg-amber-100/80 dark:hover:bg-amber-900/40 text-amber-950 dark:text-amber-200 border-amber-200/75 dark:border-amber-800/55'
                    }`}
                  >
                    <Users className="w-3 h-3 shrink-0" />
                    <span className="max-w-[72px] truncate">{owedLabel}</span>
                    {selectedPersonIds.length > 1 && (
                      <span className="px-1 rounded-md bg-white/25 text-[10px] font-mono tabular-nums">
                        {selectedPersonIds.length}
                      </span>
                    )}
                    <ChevronDown
                      className={`w-3 h-3 opacity-75 transition-transform duration-150 shrink-0 ${
                        openFilterDropdown === 'people' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                );
              })()}

              {/* Accounts Compact Icon Dropdown Button */}
              {filterAccounts.length > 0 && (() => {
                const count = selectedAccountIds.length;
                const singleAcc =
                  count === 1 ? filterAccounts.find(a => a.id === selectedAccountIds[0]) : null;
                const SingleAccIcon = singleAcc ? getIcon(singleAcc.icon, Landmark) : Landmark;
                return (
                  <button
                    ref={accountsDropdownBtnRef}
                    type="button"
                    onClick={() => handleToggleDropdown('accounts')}
                    aria-expanded={openFilterDropdown === 'accounts'}
                    title={isIt ? 'Filtra per conto' : 'Filter by account'}
                    className={`px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 flex items-center gap-1 cursor-pointer select-none border ${
                      count > 0
                        ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-2xs'
                        : openFilterDropdown === 'accounts'
                        ? 'bg-zinc-200/80 dark:bg-zinc-700 text-zinc-900 dark:text-white border-zinc-300 dark:border-zinc-600'
                        : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                    }`}
                  >
                    <SingleAccIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className={`${count === 1 ? 'inline max-w-[76px] truncate' : 'hidden sm:inline'}`}>
                      {singleAcc ? singleAcc.name : t.settings.accounts}
                    </span>
                    {count > 1 && (
                      <span className="px-1 rounded-md bg-white/20 dark:bg-zinc-950/15 text-[10px] font-mono tabular-nums">
                        {count}
                      </span>
                    )}
                    <ChevronDown
                      className={`w-3 h-3 opacity-75 transition-transform duration-150 shrink-0 ${
                        openFilterDropdown === 'accounts' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                );
              })()}

              {/* Tags Compact Icon Dropdown Button */}
              {sortedTags.length > 0 && (() => {
                const count = selectedTagNames.length;
                const singleTag =
                  count === 1 ? sortedTags.find(tg => tg.name === selectedTagNames[0]) : null;
                return (
                  <button
                    ref={tagsDropdownBtnRef}
                    type="button"
                    onClick={() => handleToggleDropdown('tags')}
                    aria-expanded={openFilterDropdown === 'tags'}
                    title={isIt ? 'Filtra per tag' : 'Filter by tag'}
                    className={`px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 flex items-center gap-1 cursor-pointer select-none border ${
                      count > 0
                        ? 'bg-indigo-600 dark:bg-indigo-500 text-white border-indigo-600 dark:border-indigo-500 shadow-2xs'
                        : openFilterDropdown === 'tags'
                        ? 'bg-indigo-100/80 dark:bg-indigo-900/40 text-indigo-900 dark:text-indigo-200 border-indigo-300 dark:border-indigo-700'
                        : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-indigo-50/70 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                    }`}
                  >
                    {singleTag ? (
                      <span className="text-[11px] leading-none flex items-center">
                        <EmojiGlyph emoji={singleTag.emoji} fallback="🏷️" />
                      </span>
                    ) : (
                      <TagIcon className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className={`${count === 1 ? 'inline max-w-[76px] truncate' : 'hidden sm:inline'}`}>
                      {singleTag ? `#${singleTag.name}` : t.common.tags}
                    </span>
                    {count > 1 && (
                      <span className="px-1 rounded-md bg-white/25 text-[10px] font-mono tabular-nums">
                        {count}
                      </span>
                    )}
                    <ChevronDown
                      className={`w-3 h-3 opacity-75 transition-transform duration-150 shrink-0 ${
                        openFilterDropdown === 'tags' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                );
              })()}

              {/* Quick Reset Pill when filters are active */}
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  title={isIt ? 'Rimuovi tutti i filtri' : 'Clear all filters'}
                  className="px-2 py-1 rounded-xl text-[11px] font-semibold whitespace-nowrap shrink-0 bg-zinc-200/75 dark:bg-zinc-800 hover:bg-zinc-300/80 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                >
                  <X className="w-3 h-3" />
                  <span className="hidden md:inline">{isIt ? 'Pulisci' : 'Clear'}</span>
                </button>
              )}
            </div>
          </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Minimal single-line summary only when filters are active */}
      {activeFilterCount > 0 && filtered.length > 0 && (
        <div className="px-1.5 mb-2.5 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
          <span className="font-medium">{formatMovementCount(orderedTransactions.length, language)}</span>
          {filteredSummary.net !== 0 && (
            <span
              className={`font-mono font-semibold ${
                filteredSummary.net > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-zinc-700 dark:text-zinc-300'
              }`}
            >
              {(filteredSummary.net > 0 ? '+' : '') + formatEUR(filteredSummary.net)}
            </span>
          )}
        </div>
      )}

      {/* Compact Budget Status Strip when filtering by a budgeted Category or Tag */}
      {activeBudgetStrips.length > 0 && (
        <div className="mb-2.5 space-y-2">
          {activeBudgetStrips.map(strip => (
            <div
              key={strip.key}
              className="px-3.5 py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 shadow-2xs space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  {strip.emoji ? (
                    <span className="text-sm shrink-0 flex items-center">
                      <EmojiGlyph emoji={strip.emoji} fallback="🏷️" />
                    </span>
                  ) : (
                    <Gauge className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                  )}
                  <span className="font-bold text-zinc-950 dark:text-white truncate">
                    {strip.title}
                  </span>
                  <span className="text-[10.5px] text-zinc-400 dark:text-zinc-500 truncate hidden xs:inline sm:inline">
                    · {strip.periodText}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[11px]">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    {formatEUR(strip.spent)}
                    {strip.committedRecurring > 0 && (
                      <span className="text-amber-600 dark:text-amber-400">
                        {' '}
                        + {formatEUR(strip.committedRecurring)}
                      </span>
                    )}{' '}
                    / {formatEUR(strip.effectiveLimit)}
                  </span>
                  <span
                    className={`font-bold ${
                      strip.status === 'over'
                        ? 'text-rose-600 dark:text-rose-400'
                        : strip.status === 'warning'
                        ? 'text-orange-600 dark:text-orange-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {strip.overage > 0
                      ? t.budget.overLimitLabel.replace('{amount}', formatEUR(strip.overage))
                      : t.budget.remainingLabel.replace('{amount}', formatEUR(strip.remaining))}
                  </span>
                </div>
              </div>

              <BudgetProgressBar meter={strip} variant="compact" />
            </div>
          ))}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MAIN CONTENT: CONTINUOUS INFINITE-SCROLL LEDGER */}
      {/* ========================================================================= */}
      <AnimatePresence mode="wait" initial={false}>
        {filtered.length === 0 ? (
          <motion.div
            key="view-empty"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-8 text-center text-zinc-400 dark:text-zinc-500 text-xs shadow-xs"
          >
            <div className="space-y-3">
              <p>
                {typeFilter === 'unsorted' && activeFilterCount === 1
                  ? isIt
                    ? 'Ottimo lavoro! Nessun movimento in attesa di smistamento.'
                    : 'Great job! No movements waiting to be sorted.'
                  : isIt
                  ? 'Nessun movimento corrisponde ai filtri attivi.'
                  : 'No movements match your active filters.'}
              </p>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-semibold text-xs transition-all active:scale-95 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{isIt ? 'Rimuovi tutti i filtri' : 'Clear all filters'}</span>
                </button>
              )}
            </div>
          </motion.div>
        ) : sortBy === 'amount' ? (
          /* AMOUNT-SORTED INFINITE CONTINUOUS LEDGER */
          <motion.div
            key={`view-amount-${sortDirection}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            <section className="relative isolate">
              <div className="sticky z-20 movements-day-sticky transform-gpu">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 bottom-px bg-[#FAFAFA] dark:bg-[#09090b]"
                />
                <div className="relative bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 border border-zinc-200/90 dark:border-zinc-800 border-b-zinc-200/90 dark:border-b-zinc-700/80 flex items-center justify-between text-xs rounded-t-3xl">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                      <ArrowDown
                        className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${
                          sortDirection === 'asc' ? 'rotate-180' : ''
                        }`}
                      />
                      <span>
                        {isIt
                          ? `Ordinati per Importo (${
                              sortDirection === 'desc' ? 'Dal più alto' : 'Dal più basso'
                            })`
                          : `Sorted by Amount (${
                              sortDirection === 'desc' ? 'Highest first' : 'Lowest first'
                            })`}
                      </span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                      {formatMovementCount(orderedTransactions.length, language)}
                    </span>
                  </div>

                  <span
                    className={`font-mono font-semibold text-[11px] tabular-nums ${
                      filteredSummary.net < 0
                        ? 'text-zinc-600 dark:text-zinc-400'
                        : filteredSummary.net > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    {filteredSummary.net !== 0
                      ? (filteredSummary.net > 0 ? '+' : '') + formatEUR(filteredSummary.net)
                      : ''}
                  </span>
                </div>
              </div>

              <div className="relative z-0 bg-white dark:bg-zinc-900 rounded-b-3xl border-x border-b border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
                <AnimatePresence initial={false} custom={isFilterTransition}>
                  {visibleTransactions.map(tx => (
                    <motion.div
                      key={tx.id}
                      custom={isFilterTransition}
                      variants={MOVEMENTS_ROW_VARIANTS}
                      initial={recentlyRestoredSet.has(tx.id) ? 'restoredInitial' : false}
                      animate="enter"
                      exit="exit"
                      className="overflow-hidden"
                    >
                      {renderMovementRow(tx, true)}
                    </motion.div>
                  ))}
                </AnimatePresence>

                {hasMoreMovements && (
                  <div
                    ref={loadMoreSentinelRef}
                    className="px-4 py-3 bg-zinc-50/70 dark:bg-zinc-900/70 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      {isIt
                        ? `Mostrati ${visibleTransactions.length} di ${formatMovementCount(
                            orderedTransactions.length,
                            language
                          )}`
                        : `Showing ${visibleTransactions.length} of ${formatMovementCount(
                            orderedTransactions.length,
                            language
                          )}`}
                    </span>
                    <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                      {isIt ? 'Caricamento…' : 'Loading more…'}
                    </span>
                  </div>
                )}
              </div>
            </section>
          </motion.div>
        ) : (
          /* DATE-SORTED CONTINUOUS LEDGER WITH ROUNDED OPAQUE STICKY DAY CARDS & AUTO INFINITE SCROLL */
          <motion.div
            key={`view-date-${sortDirection}-${typeFilter}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
          >
            <AnimatePresence initial={false} custom={isFilterTransition}>
              {groupedVisibleTransactions.map(group => {
                const daySelectableIds = daySelectableIdsByDate.get(group.date) || [];
                const allDaySelected =
                  daySelectableIds.length > 0 &&
                  daySelectableIds.every(id => selectedTxIds.includes(id));
                const someDaySelected =
                  !allDaySelected &&
                  daySelectableIds.some(id => selectedTxIds.includes(id));

                const balanceAdjustments = group.txs.filter(
                  tx => tx.varianceTag === 'balance_adjustment'
                );
                const shouldStackAdjustments = balanceAdjustments.length >= 2;
                let renderedAdjustmentGroup = false;
                const dayRows: Array<{ key: string; isRestored: boolean; element: React.ReactNode }> = [];
                for (const tx of group.txs) {
                  if (shouldStackAdjustments && tx.varianceTag === 'balance_adjustment') {
                    if (renderedAdjustmentGroup) continue;
                    renderedAdjustmentGroup = true;
                    dayRows.push({
                      key: `adj-group-${group.date}`,
                      isRestored: balanceAdjustments.some(t => recentlyRestoredSet.has(t.id)),
                      element: (
                        <BalanceAdjustmentGroupCard
                          transactions={balanceAdjustments}
                          highlightQuery={searchQuery.trim()}
                          selectionMode={isSelectMode}
                          onOpenEdit={handleOpenEdit}
                          onRequestDelete={setTxToDelete}
                          onEditGroup={setEditingAdjGroup}
                          onRequestDeleteGroup={setAdjGroupToDelete}
                        />
                      ),
                    });
                  } else {
                    dayRows.push({
                      key: tx.id,
                      isRestored: recentlyRestoredSet.has(tx.id),
                      element: renderMovementRow(tx, false),
                    });
                  }
                }

                const isSectionRestored =
                  dayRows.some(r => r.isRestored) && !prevVisibleDatesRef.current.has(group.date);

                return (
                  <motion.section
                    key={group.date}
                    custom={isFilterTransition}
                    variants={MOVEMENTS_SECTION_VARIANTS}
                    initial={isSectionRestored ? 'restoredInitial' : false}
                    animate="enter"
                    exit="exit"
                    className="relative isolate pb-2.5 last:pb-0"
                  >
                  {/* Sticky Day Divider Header (with top-bounded page-bg corner mask so rows tuck cleanly behind rounded-t-3xl corners without overlapping previous cards) */}
                  <div className="sticky z-20 movements-day-sticky transform-gpu">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 bottom-px bg-[#FAFAFA] dark:bg-[#09090b]"
                    />
                    <div className="relative bg-zinc-50 dark:bg-zinc-800 px-3.5 sm:px-4 py-2.5 border border-zinc-200/90 dark:border-zinc-800 border-b-zinc-200/90 dark:border-b-zinc-700/80 rounded-t-3xl flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <AnimatePresence initial={false}>
                          {isSelectMode && daySelectableIds.length > 0 && (
                            <motion.div
                              key={`day-select-${group.date}`}
                              initial={{ opacity: 0, width: 0, scale: 0.75, marginRight: -8 }}
                              animate={{ opacity: 1, width: 20, scale: 1, marginRight: 0 }}
                              exit={{ opacity: 0, width: 0, scale: 0.75, marginRight: -8 }}
                              transition={{
                                type: 'spring',
                                stiffness: 460,
                                damping: 32,
                                mass: 0.8,
                              }}
                              className="flex items-center justify-center shrink-0 overflow-hidden"
                            >
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={
                                  allDaySelected ? true : someDaySelected ? 'mixed' : false
                                }
                                aria-label={
                                  allDaySelected
                                    ? isIt
                                      ? `Deseleziona tutti i movimenti di ${group.label}`
                                      : `Deselect all movements from ${group.label}`
                                    : isIt
                                    ? `Seleziona tutti i movimenti di ${group.label}`
                                    : `Select all movements from ${group.label}`
                                }
                                title={
                                  allDaySelected
                                    ? isIt
                                      ? `Deseleziona tutto (${group.label})`
                                      : `Deselect all (${group.label})`
                                    : isIt
                                    ? `Seleziona tutto (${group.label})`
                                    : `Select all (${group.label})`
                                }
                                onClick={() => handleToggleSelectDay(group.date)}
                                className={`w-5 h-5 rounded-[6px] border-2 flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                                  allDaySelected
                                    ? 'border-zinc-950 dark:border-zinc-100 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-2xs'
                                    : someDaySelected
                                    ? 'border-zinc-700 dark:border-zinc-300 bg-zinc-200 dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100'
                                    : 'border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 hover:border-zinc-500 dark:hover:border-zinc-400'
                                }`}
                              >
                                {allDaySelected ? (
                                  <Check className="w-3 h-3 stroke-[3]" />
                                ) : someDaySelected ? (
                                  <Minus className="w-3 h-3 stroke-[3]" />
                                ) : null}
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>
                        <span className="font-bold text-zinc-900 dark:text-zinc-100 truncate capitalize">
                          {group.label}
                        </span>
                        {group.secondaryLabel && (
                          <span className="text-[11px] text-zinc-400 dark:text-zinc-500 hidden xs:inline sm:inline truncate">
                            {group.secondaryLabel}
                          </span>
                        )}
                        <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0">
                          {formatMovementCount(group.dayCount, language)}
                        </span>
                        <motion.button
                          whileTap={{ scale: 0.9 }}
                          transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                          type="button"
                          onClick={() => setAddDayModalDate(group.date)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-zinc-200/80 dark:bg-zinc-700/90 hover:bg-zinc-950 dark:hover:bg-zinc-100 hover:text-white dark:hover:text-zinc-950 text-zinc-700 dark:text-zinc-200 font-semibold text-[11px] transition-colors cursor-pointer shrink-0"
                          title={
                            isIt
                              ? `Aggiungi movimento per ${group.label}`
                              : `Add movement on ${group.label}`
                          }
                        >
                          <Plus className="w-3 h-3 stroke-[2.5]" />
                          <span>{isIt ? 'Aggiungi' : 'Add'}</span>
                        </motion.button>
                      </div>

                      <div className="overflow-hidden shrink-0">
                        <AnimatePresence mode="popLayout" initial={false}>
                          <motion.span
                            key={group.dayTotal.toFixed(2)}
                            initial={{ opacity: 0, y: 5, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -5, scale: 0.95 }}
                            transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                            className={`font-mono font-semibold text-[11px] tabular-nums inline-block ${
                              group.dayTotal < 0
                                ? 'text-zinc-600 dark:text-zinc-300'
                                : group.dayTotal > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-400 dark:text-zinc-500'
                            }`}
                          >
                            {group.dayTotal !== 0
                              ? (group.dayTotal > 0 ? '+' : '') + formatEUR(group.dayTotal)
                              : ''}
                          </motion.span>
                        </AnimatePresence>
                      </div>
                    </div>
                  </div>

                  <div className="relative z-0 bg-white dark:bg-zinc-900 rounded-b-3xl border-x border-b border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
                    <AnimatePresence initial={false} custom={isFilterTransition}>
                      {dayRows.map(row => (
                        <motion.div
                          key={row.key}
                          custom={isFilterTransition}
                          variants={MOVEMENTS_ROW_VARIANTS}
                          initial={!isSectionRestored && row.isRestored ? 'restoredInitial' : false}
                          animate="enter"
                          exit="exit"
                          className="overflow-hidden"
                        >
                          {row.element}
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                </motion.section>
              );
            })}
            </AnimatePresence>

            {hasMoreMovements && (
              <div
                ref={loadMoreSentinelRef}
                className="px-4 py-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/80 flex items-center justify-between gap-3 text-xs"
              >
                <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {isIt
                    ? `Mostrati ${visibleTransactions.length} di ${formatMovementCount(
                        orderedTransactions.length,
                        language
                      )}`
                    : `Showing ${visibleTransactions.length} of ${formatMovementCount(
                        orderedTransactions.length,
                        language
                      )}`}
                </span>
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                  {isIt ? 'Caricamento…' : 'Loading more…'}
                </span>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* PORTALED COMPACT FILTER DROPDOWN POPOVER (Owed / Accounts / Tags) */}
      {/* ========================================================================= */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {openFilterDropdown && (
              <motion.div
                ref={dropdownPanelRef}
                key={`filter-dropdown-${openFilterDropdown}`}
                initial={{ opacity: 0, y: -6, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -5, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                style={{
                  top: `${dropdownCoords.top}px`,
                  left: `${dropdownCoords.left}px`,
                  width: openFilterDropdown === 'accounts' ? '252px' : '244px',
                  maxHeight: `${dropdownCoords.maxHeight}px`,
                }}
                className="fixed z-[80] bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden"
              >
                {openFilterDropdown === 'people' && (
                  <>
                    <div className="px-3 py-2 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {t.movements.owedBadge}
                      </span>
                      {(selectedPersonIds.length > 0 || debtStatusFilter !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPersonIds([]);
                            setDebtStatusFilter('all');
                          }}
                          className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          {isIt ? 'Pulisci' : 'Clear'}
                        </button>
                      )}
                    </div>

                    <div className="px-2.5 pt-2 pb-1.5 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
                      <div className="grid grid-cols-3 gap-1 p-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl text-[11px]">
                        {(
                          [
                            { id: 'all', label: isIt ? 'Tutti' : 'Any' },
                            { id: 'pending', label: t.movements.owedBadge },
                            { id: 'settled', label: t.movements.settledBadge },
                          ] as const
                        ).map(st => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setDebtStatusFilter(st.id)}
                            className={`py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                              debtStatusFilter === st.id
                                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs'
                                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="p-1.5 overflow-y-auto space-y-0.5 flex-1">
                      {sortedPeople.length === 0 ? (
                        <div className="px-2.5 py-3 text-center text-xs text-zinc-400 dark:text-zinc-500">
                          {t.accounts.noPeopleTitle}
                        </div>
                      ) : (
                        sortedPeople.map(person => {
                          const isSelected = selectedPersonIds.includes(person.id);
                          const summary = personDebtSummaries.find(s => s.person.id === person.id);
                          const openOwed = summary?.totalOwed || 0;
                          const sharedMembers = sharedPersonMembers[person.id] || [];
                          return (
                            <button
                              key={person.id}
                              type="button"
                              onClick={() => togglePersonFilter(person.id)}
                              className={`w-full px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer text-left ${
                                isSelected
                                  ? 'bg-amber-50 dark:bg-amber-950/45 text-amber-950 dark:text-amber-200'
                                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/80 text-zinc-800 dark:text-zinc-200'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Users className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                                <span className="truncate">{person.name}</span>
                                {sharedMembers.length > 0 && (
                                  <SharedAvatarStack members={sharedMembers} size="xs" max={2} />
                                )}
                              </span>
                              <span className="flex items-center gap-1.5 shrink-0">
                                {openOwed > 0 && (
                                  <span className="text-[10.5px] font-mono tabular-nums text-amber-600 dark:text-amber-400">
                                    {formatEUR(openOwed)}
                                  </span>
                                )}
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 stroke-[2.5]" />
                                )}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                )}

                {openFilterDropdown === 'accounts' && (
                  <>
                    <div className="px-3 py-2 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {t.settings.accounts}
                      </span>
                      {selectedAccountIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedAccountIds([])}
                          className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 hover:underline cursor-pointer"
                        >
                          {isIt ? 'Pulisci' : 'Clear'}
                        </button>
                      )}
                    </div>

                    <div className="p-1.5 overflow-y-auto space-y-0.5 flex-1">
                      {filterAccounts.map(acc => {
                        const isSelected = selectedAccountIds.includes(acc.id);
                        const AccIcon = getIcon(acc.icon, Landmark);
                        const iconColor = resolveAccountColor(acc, resolvedTheme === 'dark');
                        const sharedMembers = acc.isShared
                          ? getSharedWithMembers(acc, currentUser?.uid)
                          : [];
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => toggleAccountFilter(acc.id)}
                            className={`w-full px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer text-left ${
                              isSelected
                                ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-950 dark:text-white'
                                : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/70 text-zinc-700 dark:text-zinc-200'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <AccIcon className="w-3.5 h-3.5 shrink-0" style={{ color: iconColor }} />
                              <span className="truncate">{acc.name}</span>
                              {acc.isShared &&
                                (sharedMembers.length > 0 ? (
                                  <SharedAvatarStack members={sharedMembers} size="xs" max={2} />
                                ) : (
                                  <Users className="w-3 h-3 text-indigo-500 shrink-0" />
                                ))}
                              {acc.isDefault && (
                                <Pin className="w-2.5 h-2.5 rotate-45 text-amber-500 shrink-0" />
                              )}
                            </span>
                            <span className="flex items-center gap-1.5 shrink-0">
                              {acc.currency && (
                                <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500">
                                  {acc.currency}
                                </span>
                              )}
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-zinc-950 dark:text-white stroke-[2.5]" />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {openFilterDropdown === 'tags' && (
                  <>
                    <div className="px-3 py-2 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                      <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {t.common.tags}
                      </span>
                      {selectedTagNames.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedTagNames([])}
                          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          {isIt ? 'Pulisci' : 'Clear'}
                        </button>
                      )}
                    </div>

                    <div className="p-1.5 overflow-y-auto space-y-0.5 flex-1">
                      {sortedTags.map(tag => {
                        const isSelected = selectedTagNames.includes(tag.name);
                        const sharedMembers =
                          sharedTagMembers[tag.id] ||
                          sharedTagMembers[tag.name] ||
                          sharedTagMembers[tag.name.trim().toLowerCase()] ||
                          [];
                        return (
                          <button
                            key={tag.id}
                            type="button"
                            onClick={() => toggleTagFilter(tag.name)}
                            className={`w-full px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer text-left ${
                              isSelected
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-950 dark:text-indigo-200'
                                : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/70 text-zinc-800 dark:text-zinc-200'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <EmojiGlyph emoji={tag.emoji} fallback="🏷️" />
                              <span className="truncate">#{tag.name}</span>
                              {sharedMembers.length > 0 && (
                                <SharedAvatarStack members={sharedMembers} size="xs" max={2} />
                              )}
                              {tag.isPinnedAlwaysActive && (
                                <Pin className="w-2.5 h-2.5 rotate-45 text-indigo-500 shrink-0" />
                              )}
                            </span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 stroke-[2.5] shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* ========================================================================= */}
      {/* PORTALED MODALS & SHEETS */}
      {/* ========================================================================= */}

      {/* Unified Multi-Select Filter Sheet */}
      <MovementsFilterSheet
        isOpen={isFilterSheetOpen}
        onClose={() => setIsFilterSheetOpen(false)}
        typeFilter={typeFilter}
        setTypeFilter={setTypeFilter}
        showFuture={showFuture}
        setShowFuture={setShowFuture}
        futureCount={futureCount}
        recurringFilter={recurringFilter}
        setRecurringFilter={setRecurringFilter}
        selectedPersonIds={selectedPersonIds}
        togglePersonFilter={togglePersonFilter}
        debtStatusFilter={debtStatusFilter}
        setDebtStatusFilter={setDebtStatusFilter}
        selectedAccountIds={selectedAccountIds}
        toggleAccountFilter={toggleAccountFilter}
        selectedCategoryIds={selectedCategoryIds}
        toggleCategoryFilter={toggleCategoryFilter}
        selectedTagNames={selectedTagNames}
        toggleTagFilter={toggleTagFilter}
        selectedCurrencies={selectedCurrencies}
        toggleCurrencyFilter={toggleCurrencyFilter}
        onlyUnconfirmedRates={onlyUnconfirmedRates}
        setOnlyUnconfirmedRates={setOnlyUnconfirmedRates}
        onClearAll={clearAllFilters}
        onOpenRecurringSettings={
          openSettings ? () => openSettings({ tab: 'recurring' }) : undefined
        }
        matchingCount={filtered.length}
        activeFilterCount={activeFilterCount}
        unsortedCount={unsortedCount}
        usedCurrencies={usedCurrencies}
        hasUnconfirmedRates={hasUnconfirmedRates}
        filterAccounts={filterAccounts}
        sortedPeople={sortedPeople}
        sortedTags={sortedTags}
        categoryGroups={filterCategoryGroups}
        personDebtSummaries={personDebtSummaries}
        formatEUR={formatEUR}
        resolvedTheme={resolvedTheme}
      />

      {/* Recategorize Drawer with Subcategory selection */}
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

      {/* Quick Tag, Owed & Location Pickers */}
      <TagAssignModal
        transaction={taggingTx}
        onClose={() => setTaggingTx(null)}
        onSaveTags={(nextTags, legacyOccasionGroupId) => {
          if (!taggingTx) return;
          const prevSnapshot = JSON.parse(JSON.stringify(taggingTx)) as Transaction;
          updateTransaction(taggingTx.id, {
            tags: nextTags,
            occasionGroupId: legacyOccasionGroupId,
          });
          pushUndoNotice({
            kind: 'edit',
            count: 1,
            title: taggingTx.note,
            snapshot: { restoreTxs: [prevSnapshot] },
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
          const prevSnapshot = JSON.parse(JSON.stringify(editingOwedTx)) as Transaction;
          updateTransaction(editingOwedTx.id, partial);
          pushUndoNotice({
            kind: 'edit',
            count: 1,
            title: editingOwedTx.note,
            snapshot: { restoreTxs: [prevSnapshot] },
          });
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

      {/* Shared Transaction Edit Modal */}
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

      {/* Add on Specific Day Modal */}
      <ResponsiveSheet
        isOpen={!!addDayModalDate}
        onClose={() => setAddDayModalDate(null)}
        zIndexClass="z-[90]"
        maxWidthClass="sm:max-w-lg md:max-w-3xl"
        backdropClassName="bg-zinc-950/50"
      >
        {addDayModalDate && (
          <QuickLogPanel
            isModal={true}
            initialDate={addDayModalDate}
            openSettings={openSettings}
            onScanReceiptFiles={
              onScanReceiptFiles
                ? (files) => {
                    setAddDayModalDate(null);
                    onScanReceiptFiles(files);
                  }
                : undefined
            }
            onClose={() => setAddDayModalDate(null)}
            onSuccess={() => setAddDayModalDate(null)}
          />
        )}
      </ResponsiveSheet>

      {/* In-App Delete Confirmation Modal */}
      <DeleteMovementModal
        isOpen={!!txToDelete}
        transaction={txToDelete}
        onClose={() => setTxToDelete(null)}
      />

      {/* In-App Batch Delete Confirmation Modal for Balance Adjustment Groups */}
      <DeleteMovementModal
        isOpen={Boolean(adjGroupToDelete?.length)}
        transaction={null}
        transactions={adjGroupToDelete || []}
        onClose={() => setAdjGroupToDelete(null)}
      />

      {/* Batch Delete Confirmation Modal for Selected Movements */}
      <DeleteMovementModal
        isOpen={isBatchDeleteOpen}
        transaction={null}
        transactions={selectedTransactions}
        onClose={() => setIsBatchDeleteOpen(false)}
        onConfirm={exitSelectMode}
      />

      {/* Batch Edit Modal for Selected Movements */}
      <BatchEditTransactionsModal
        isOpen={isBatchEditOpen}
        onClose={() => setIsBatchEditOpen(false)}
        selectedTransactions={selectedTransactions}
        onSuccess={exitSelectMode}
      />

      {/* Unite Selected Expenses Modal */}
      <UniteExpensesModal
        isOpen={isUniteModalOpen}
        onClose={() => setIsUniteModalOpen(false)}
        selectedTransactions={selectedTransactions}
        onSuccess={exitSelectMode}
      />

      {/* Sticky Bottom Action Bar during Multi-Select */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isSelectMode && (
              <motion.div
                key="movements-multiselect-bar"
                initial={{ opacity: 0, y: 20, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 16, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                className="fixed inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] sm:bottom-5 z-[75] sm:w-full sm:max-w-lg"
              >
                <div
                  ref={multiSelectBarRef}
                  className="bg-zinc-950 dark:bg-zinc-900 text-white border border-zinc-800 dark:border-zinc-700 rounded-2xl shadow-2xl px-3.5 py-2.5 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="text-xs font-bold tabular-nums whitespace-nowrap">
                        {t.movements.selectedCount.replace(
                          '{count}',
                          String(selectedTransactions.length)
                        )}
                      </span>
                      {selectedTransactions.length > 0 && (
                        <span className="text-xs font-mono tabular-nums text-zinc-300 truncate">
                          ·{' '}
                          {formatEUR(
                            round2(
                              selectedTransactions.reduce(
                                (sum, tx) => sum + (Number(tx.amount) || 0),
                                0
                              )
                            )
                          )}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {visibleSelectableTxIds.length > 0 && (
                        <button
                          type="button"
                          onClick={handleToggleSelectAllVisible}
                          className="px-2.5 py-1 rounded-xl text-[11px] font-semibold bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {areAllVisibleSelected
                            ? isIt
                              ? 'Deselez.'
                              : 'None'
                            : t.movements.selectAllVisible}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={exitSelectMode}
                        className="px-2 py-1 rounded-xl text-[11px] font-semibold text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer flex items-center gap-1"
                        aria-label={t.movements.cancelSelect}
                      >
                        <X className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{t.movements.cancelSelect}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={selectedTransactions.length === 0}
                      onClick={() => setIsBatchDeleteOpen(true)}
                      className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t.common.delete}</span>
                    </button>

                    <button
                      type="button"
                      disabled={selectedTransactions.length === 0}
                      onClick={() => setIsBatchEditOpen(true)}
                      className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t.common.edit}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!canUniteSelected}
                      title={
                        !canUniteSelected && selectedTransactions.length >= 2
                          ? isIt
                            ? 'Puoi unire solo 2 o più spese'
                            : 'You can only unite 2 or more expenses'
                          : undefined
                      }
                      onClick={() => setIsUniteModalOpen(true)}
                      className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-white text-zinc-950 hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{isIt ? 'Unisci' : 'Unite'}</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
