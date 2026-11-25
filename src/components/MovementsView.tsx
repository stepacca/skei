import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, LayoutGroup } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Transaction, RecurringMovement } from '../types';
import { getIcon } from '../utils/icons';
import { CategoryCustomizerModal } from './CategoryCustomizerModal';
import { QuickLogPanel } from './QuickLogPanel';
import { TransactionEditModal } from './TransactionEditModal';
import { RecurringManageModal } from './RecurringManageModal';
import { DeleteMovementModal } from './DeleteMovementModal';
import {
  MovementsFilterSheet,
  MovementTypeFilter,
  DebtStatusFilter,
} from './MovementsFilterSheet';
import { formatFrequencyLabel, estimateMonthlyCost } from '../utils/recurring';
import { resolveCategoryColor, resolveAccountColor } from '../utils/colors';
import { formatExchangeRate } from '../utils/currencies';
import { formatShortDate, formatWeekdayDayMonth, getLocalTodayDateString, getLocalYesterdayDateString } from '../utils/format';
import { resolveAutoTransactionNote, isTransactionNoteAutoManaged } from '../utils/transactionNaming';
import { useTheme } from '../context/ThemeContext';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import {
  Search,
  ArrowRightLeft,
  ArrowDownLeft,
  ArrowUpRight,
  Trash2,
  Edit3,
  X,
  Sliders,
  SlidersHorizontal,
  ChevronDown,
  Clock,
  Plus,
  Calendar,
  MapPin,
  Repeat,
  Play,
  Pause,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Landmark,
  Pin,
  Check,
  Users,
  Tag as TagIcon,
} from 'lucide-react';

const BATCH_SIZE = 35;

export const MovementsView: React.FC = () => {
  const { resolvedTheme } = useTheme();
  const {
    transactions,
    recurringMovements,
    accounts,
    people,
    personDebtSummaries,
    tags,
    categoryGroups,
    mainCurrency,
    formatCurrency,
    formatEUR,
    updateTransaction,
    deleteRecurringMovement,
    toggleRecurringMovementActive,
  } = useLedger();

  const [viewMode, setViewMode] = useState<'movements' | 'recurring'>('movements');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<MovementTypeFilter>('all');
  const [selectedPersonIds, setSelectedPersonIds] = useState<string[]>([]);
  const [debtStatusFilter, setDebtStatusFilter] = useState<DebtStatusFilter>('all');
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedTagNames, setSelectedTagNames] = useState<string[]>([]);
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [onlyUnconfirmedRates, setOnlyUnconfirmedRates] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');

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

  // Sticky dock measurement & scroll context
  const headerRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const [dockHeight, setDockHeight] = useState<number>(88);
  const [isDockPinned, setIsDockPinned] = useState<boolean>(false);
  const [isScrolledPastHeader, setIsScrolledPastHeader] = useState<boolean>(false);
  const [isSmUp, setIsSmUp] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 640px)').matches : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const handleChange = (e: MediaQueryListEvent) => setIsSmUp(e.matches);
    setIsSmUp(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const checkPinned = useCallback(() => {
    const dockEl = dockRef.current;
    if (!dockEl) return;
    const rect = dockEl.getBoundingClientRect();
    if (rect.height === 0 || rect.width === 0) {
      setIsDockPinned(false);
      return;
    }
    const stickyTopPx = parseFloat(window.getComputedStyle(dockEl).top) || 0;
    const headerRect = headerRef.current?.getBoundingClientRect();
    const headerScrolledPast = headerRect ? headerRect.bottom <= stickyTopPx + 4 : window.scrollY > 24;
    setIsDockPinned(window.scrollY > 12 && headerScrolledPast && rect.top <= stickyTopPx + 1.5);
  }, []);

  useEffect(() => {
    const el = dockRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      setDockHeight(Math.ceil(el.getBoundingClientRect().height));
      checkPinned();
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewMode, checkPinned]);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        if (!entry) return;
        if (el.getBoundingClientRect().height === 0) {
          setIsScrolledPastHeader(false);
          setIsDockPinned(false);
          return;
        }
        setIsScrolledPastHeader(!entry.isIntersecting);
        checkPinned();
      },
      { threshold: 0, rootMargin: '-76px 0px 0px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [checkPinned]);

  useEffect(() => {
    checkPinned();
    window.addEventListener('scroll', checkPinned, { passive: true });
    window.addEventListener('resize', checkPinned);
    return () => {
      window.removeEventListener('scroll', checkPinned);
      window.removeEventListener('resize', checkPinned);
    };
  }, [isSmUp, viewMode, checkPinned]);

  const stickyDayTop = isSmUp
    ? `calc(4.75rem + ${dockHeight}px + 10px)`
    : `calc(env(safe-area-inset-top, 0px) + 4.125rem + ${dockHeight}px + 10px)`;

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
    setSelectedPersonIds([]);
    setDebtStatusFilter('all');
    setSelectedAccountIds([]);
    setSelectedCategoryIds([]);
    setSelectedTagNames([]);
    setSelectedCurrencies([]);
    setOnlyUnconfirmedRates(false);
  }, []);

  // Recurring modal states
  const [isRecurringModalOpen, setIsRecurringModalOpen] = useState(false);
  const [editingRecurringRule, setEditingRecurringRule] = useState<RecurringMovement | null>(null);
  const [recurringToDelete, setRecurringToDelete] = useState<RecurringMovement | null>(null);

  // Modal / Drawer states
  const [categorizingTx, setCategorizingTx] = useState<Transaction | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  const [isCategoryCustomizerOpen, setIsCategoryCustomizerOpen] = useState(false);
  const [isCategoryCreating, setIsCategoryCreating] = useState(false);

  // Add expense on specific day modal
  const [addDayModalDate, setAddDayModalDate] = useState<string | null>(null);

  // Inline title editing directly on click
  const [editingTitleTxId, setEditingTitleTxId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (txToDelete) setTxToDelete(null);
        else if (recurringToDelete) setRecurringToDelete(null);
        else if (editingTx) setEditingTx(null);
        else if (categorizingTx) setCategorizingTx(null);
        else if (openFilterDropdown) setOpenFilterDropdown(null);
        else if (isFilterSheetOpen) setIsFilterSheetOpen(false);
        else if (addDayModalDate) setAddDayModalDate(null);
        else if (isCategoryCustomizerOpen) {
          setIsCategoryCustomizerOpen(false);
          setIsCategoryCreating(false);
        } else if (isRecurringModalOpen) {
          setIsRecurringModalOpen(false);
          setEditingRecurringRule(null);
        } else if (editingTitleTxId) {
          setEditingTitleTxId(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    txToDelete,
    recurringToDelete,
    editingTx,
    categorizingTx,
    openFilterDropdown,
    isFilterSheetOpen,
    addDayModalDate,
    isCategoryCustomizerOpen,
    isRecurringModalOpen,
    editingTitleTxId,
  ]);

  const allCategories = useMemo(
    () => categoryGroups.flatMap(g => g.categories),
    [categoryGroups]
  );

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

  const handleTitleKeyDown = (e: React.KeyboardEvent, txId: string) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveTitleEdit(txId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditingTitleTxId(null);
    }
  };

  // Count unsorted items
  const unsortedCount = useMemo(() => {
    return transactions.filter(
      t => t.type === 'expense' && (t.categoryId === sortLaterCat?.id || !t.categoryId)
    ).length;
  }, [transactions, sortLaterCat]);

  // Projected monthly recurring commitment
  const recurringStats = useMemo(() => {
    return estimateMonthlyCost(recurringMovements);
  }, [recurringMovements]);

  const sortedTags = useMemo(
    () => [...tags].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [tags]
  );

  const sortedPeople = useMemo(
    () => [...people].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [people]
  );

  const filterAccounts = useMemo(
    () => accounts.filter(a => !a.isArchived || selectedAccountIds.includes(a.id)),
    [accounts, selectedAccountIds]
  );

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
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

  // Filter & sort recurring movements
  const filteredRecurring = useMemo(() => {
    // Scheduled rules do not track person debts or unconfirmed FX rates
    if (selectedPersonIds.length > 0 || debtStatusFilter !== 'all' || onlyUnconfirmedRates) {
      return [];
    }

    const matching = recurringMovements.filter(rule => {
      if (typeFilter === 'unsorted') {
        if (rule.type !== 'expense') return false;
        if (rule.categoryId && rule.categoryId !== sortLaterCat?.id) return false;
      } else if (typeFilter !== 'all' && rule.type !== typeFilter) {
        return false;
      }

      if (selectedAccountIds.length > 0) {
        const matchesAcc =
          selectedAccountIds.includes(rule.accountId) ||
          (rule.toAccountId ? selectedAccountIds.includes(rule.toAccountId) : false);
        if (!matchesAcc) return false;
      }

      if (selectedCategoryIds.length > 0) {
        const matchesCat =
          (rule.categoryId && selectedCategoryIds.includes(rule.categoryId)) ||
          (sortLaterCat &&
            selectedCategoryIds.includes(sortLaterCat.id) &&
            rule.type === 'expense' &&
            !rule.categoryId);
        if (!matchesCat) return false;
      }

      if (selectedTagNames.length > 0) {
        const normalizedSelected = selectedTagNames.map(s => s.toLowerCase());
        const ruleTags = (rule.tags || []).map(t => t.replace(/^#+/, '').toLowerCase());
        const legacyTag = rule.occasionGroupId
          ? tags.find(g => g.id === rule.occasionGroupId)
          : undefined;
        const matchesTag =
          ruleTags.some(t => normalizedSelected.includes(t)) ||
          (rule.occasionGroupId &&
            (selectedTagNames.includes(rule.occasionGroupId) ||
              (legacyTag && normalizedSelected.includes(legacyTag.name.toLowerCase()))));
        if (!matchesTag) return false;
      }

      if (selectedCurrencies.length > 0) {
        const acc = accounts.find(a => a.id === rule.accountId);
        const ruleCurr = (acc?.currency || mainCurrency).toUpperCase();
        if (!selectedCurrencies.includes(ruleCurr)) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const acc = accounts.find(a => a.id === rule.accountId);
        const toAcc = rule.toAccountId ? accounts.find(a => a.id === rule.toAccountId) : null;
        const cat = allCategories.find(c => c.id === rule.categoryId);
        const sub = cat?.subcategories?.find(s => s.id === rule.subcategoryId);
        const tagTextMatch = (rule.tags || []).some(t =>
          t.toLowerCase().includes(q.replace(/^#+/, ''))
        );
        const match =
          (rule.note || '').toLowerCase().includes(q) ||
          (rule.notes || '').toLowerCase().includes(q) ||
          (acc?.name || '').toLowerCase().includes(q) ||
          (toAcc?.name || '').toLowerCase().includes(q) ||
          (cat?.name || '').toLowerCase().includes(q) ||
          (sub?.name || '').toLowerCase().includes(q) ||
          rule.frequency.toLowerCase().includes(q) ||
          rule.amount.toString().includes(q) ||
          tagTextMatch;
        if (!match) return false;
      }

      return true;
    });

    return [...matching].sort((a, b) => {
      if (sortBy === 'amount') {
        const diff = sortDirection === 'desc' ? b.amount - a.amount : a.amount - b.amount;
        if (Math.abs(diff) > 0.0001) return diff;
      }
      // For 'date' sort in Scheduled: default soonest first when 'desc' (or toggle direction)
      return sortDirection === 'desc'
        ? (a.nextDueDate || '').localeCompare(b.nextDueDate || '')
        : (b.nextDueDate || '').localeCompare(a.nextDueDate || '');
    });
  }, [
    recurringMovements,
    searchQuery,
    typeFilter,
    selectedPersonIds,
    debtStatusFilter,
    onlyUnconfirmedRates,
    selectedAccountIds,
    selectedCategoryIds,
    selectedTagNames,
    selectedCurrencies,
    accounts,
    allCategories,
    tags,
    sortLaterCat,
    mainCurrency,
    sortBy,
    sortDirection,
  ]);

  // Filter ALL-TIME transactions cleanly across all dimensions
  const filtered = useMemo(() => {
    const normalizedSelectedTags = selectedTagNames.map(s => s.toLowerCase());

    return transactions.filter(t => {
      if (typeFilter === 'unsorted') {
        if (t.type !== 'expense') return false;
        if (t.categoryId !== sortLaterCat?.id && t.categoryId) return false;
      } else if (typeFilter !== 'all' && t.type !== typeFilter) {
        return false;
      }

      if (selectedPersonIds.length > 0) {
        if (!t.owedByPersonId || !selectedPersonIds.includes(t.owedByPersonId)) {
          return false;
        }
      }

      if (debtStatusFilter === 'pending') {
        if (!t.owedByPersonId || t.isSettled) return false;
      } else if (debtStatusFilter === 'settled') {
        if (!t.owedByPersonId || !t.isSettled) return false;
      }

      if (selectedAccountIds.length > 0) {
        const matchesAcc =
          selectedAccountIds.includes(t.accountId) ||
          (t.toAccountId ? selectedAccountIds.includes(t.toAccountId) : false);
        if (!matchesAcc) return false;
      }

      if (selectedCategoryIds.length > 0) {
        const matchesCat =
          (t.categoryId && selectedCategoryIds.includes(t.categoryId)) ||
          (sortLaterCat &&
            selectedCategoryIds.includes(sortLaterCat.id) &&
            t.type === 'expense' &&
            !t.categoryId);
        if (!matchesCat) return false;
      }

      if (normalizedSelectedTags.length > 0) {
        const txTags = (t.tags || [])
          .filter(tag => tag !== 'debt_repayment')
          .map(tag => tag.replace(/^#+/, '').toLowerCase());
        const legacyGrp = t.occasionGroupId
          ? tags.find(g => g.id === t.occasionGroupId)
          : undefined;
        const hasLegacyMatch =
          !!t.occasionGroupId &&
          (selectedTagNames.includes(t.occasionGroupId) ||
            (legacyGrp ? normalizedSelectedTags.includes(legacyGrp.name.toLowerCase()) : false));
        const matchesAnyTag =
          txTags.some(tag => normalizedSelectedTags.includes(tag)) || hasLegacyMatch;
        if (!matchesAnyTag) return false;
      }

      if (selectedCurrencies.length > 0) {
        const txCurr = (t.originalCurrency || t.mainCurrency || mainCurrency).toUpperCase();
        if (!selectedCurrencies.includes(txCurr)) return false;
      }

      if (onlyUnconfirmedRates && !t.isRateUnconfirmed) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const qNoHash = q.replace(/^#+/, '');
        const noteMatch = (t.note || '').toLowerCase().includes(q);
        const notesMatch = (t.notes || '').toLowerCase().includes(q);
        const locationMatch =
          (t.location?.name || '').toLowerCase().includes(q) ||
          (t.location?.address || '').toLowerCase().includes(q);
        const amountMatch = t.amount.toString().includes(q);
        const origAmountMatch =
          t.originalAmount !== undefined && t.originalAmount.toString().includes(q);
        const currMatch = (t.originalCurrency || t.mainCurrency || '').toLowerCase().includes(q);
        const cat = allCategories.find(c => c.id === t.categoryId);
        const catName = cat?.name.toLowerCase() || '';
        const subCatName =
          cat?.subcategories?.find(s => s.id === t.subcategoryId)?.name.toLowerCase() || '';
        const accName = accounts.find(a => a.id === t.accountId)?.name.toLowerCase() || '';
        const toAccName = t.toAccountId
          ? accounts.find(a => a.id === t.toAccountId)?.name.toLowerCase() || ''
          : '';
        const personName = t.owedByPersonId
          ? people.find(p => p.id === t.owedByPersonId)?.name.toLowerCase() || ''
          : '';
        const tagMatch = (t.tags || []).some(tag => tag.toLowerCase().includes(qNoHash));
        const legacyGroupMatch =
          tags.find(g => g.id === t.occasionGroupId)?.name.toLowerCase().includes(qNoHash) || false;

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
          legacyGroupMatch
        );
      }
      return true;
    });
  }, [
    transactions,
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
    people,
    tags,
    sortLaterCat,
    mainCurrency,
  ]);

  // Reset pagination batch back to 30 whenever filters, sort, or mode change
  useEffect(() => {
    setVisibleCount(BATCH_SIZE);
  }, [
    viewMode,
    searchQuery,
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

  // Summary figures across ALL filtered movements
  const filteredSummary = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const t of filtered) {
      if (t.varianceTag === 'balance_adjustment') continue;
      if (t.type === 'income') inflow += t.amount;
      else if (t.type === 'expense') outflow += t.amount;
    }
    return {
      inflow,
      outflow,
      net: inflow - outflow,
    };
  }, [filtered]);

  // Full day totals across ALL filtered items (so sticky day headers stay exact even across batch boundary)
  const fullDayStatsByDate = useMemo(() => {
    const map = new Map<string, { total: number; count: number }>();
    for (const t of filtered) {
      const prev = map.get(t.date) || { total: 0, count: 0 };
      const delta = t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0;
      map.set(t.date, {
        total: prev.total + delta,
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
    if (!hasMoreMovements || viewMode !== 'movements') return;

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
  }, [hasMoreMovements, visibleCount, viewMode, loadMoreBatch]);

  // Group visible batch by date when sorted by date
  const groupedVisibleTransactions = useMemo(() => {
    const todayStr = getLocalTodayDateString();
    const currentYear = todayStr.slice(0, 4);
    const yesterdayStr = getLocalYesterdayDateString();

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
          label = 'Today';
          secondaryLabel = formatWeekdayDayMonth(tx.date);
        } else if (tx.date === yesterdayStr) {
          label = 'Yesterday';
          secondaryLabel = formatWeekdayDayMonth(tx.date);
        } else if (tx.date.slice(0, 4) === currentYear) {
          label = formatWeekdayDayMonth(tx.date) || tx.date;
        } else {
          label = `${formatWeekdayDayMonth(tx.date) || tx.date} ${tx.date.slice(0, 4)}`;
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
  }, [visibleTransactions, fullDayStatsByDate]);

  // Group Scheduled rules cleanly by status (Overdue/Due Today, Upcoming, Paused)
  const groupedRecurring = useMemo(() => {
    const todayStr = getLocalTodayDateString();
    const dueOrOverdue: RecurringMovement[] = [];
    const upcoming: RecurringMovement[] = [];
    const paused: RecurringMovement[] = [];

    for (const rule of filteredRecurring) {
      if (!rule.isActive) {
        paused.push(rule);
      } else if ((rule.nextDueDate || '') <= todayStr) {
        dueOrOverdue.push(rule);
      } else {
        upcoming.push(rule);
      }
    }

    return { dueOrOverdue, upcoming, paused };
  }, [filteredRecurring]);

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

    updateTransaction(categorizingTx.id, {
      categoryId: catId,
      subcategoryId: subId || undefined,
      groupId: parentGroup?.id,
      ...(isAuto && nextAutoNote ? { note: nextAutoNote, isNoteCustom: false } : {}),
    });
    setCategorizingTx(null);
  };

  const handleOpenEdit = (tx: Transaction) => {
    setEditingTx(tx);
  };

  const renderMovementRow = (tx: Transaction, showDateBadge: boolean) => {
    const account = accounts.find(a => a.id === tx.accountId);
    const toAccount = tx.toAccountId ? accounts.find(a => a.id === tx.toAccountId) : null;
    const category = allCategories.find(c => c.id === tx.categoryId);
    const subcategory = category?.subcategories?.find(s => s.id === tx.subcategoryId);
    const isSortLater = category?.isDefaultSortLater || (!category && tx.type === 'expense');
    const mainCategoryColor = resolveCategoryColor(category);
    const CatIcon = category ? getIcon(category.icon) : Clock;

    const INTERNAL_SYSTEM_TAGS = new Set([
      'debt_repayment',
      'repayment_extra',
      'unrecovered_discount',
      'balance_adjustment',
      'recurring',
    ]);
    const renderedTags: string[] = [];
    if (tx.tags && tx.tags.length > 0) {
      renderedTags.push(...tx.tags.filter(tag => !INTERNAL_SYSTEM_TAGS.has(tag)));
    } else if (tx.occasionGroupId) {
      const legacyGrp = tags.find(g => g.id === tx.occasionGroupId);
      if (legacyGrp) renderedTags.push(legacyGrp.name);
    }

    const owedPerson = tx.owedByPersonId
      ? people.find(p => p.id === tx.owedByPersonId)
      : undefined;

    return (
      <motion.div
        key={tx.id}
        role="button"
        tabIndex={0}
        data-interactive="true"
        whileTap={{ scale: 0.992 }}
        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
        onClick={() => {
          if (editingTitleTxId === tx.id) {
            handleSaveTitleEdit(tx.id);
            return;
          }
          handleOpenEdit(tx);
        }}
        onKeyDown={e => {
          if (e.target !== e.currentTarget || editingTitleTxId === tx.id) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpenEdit(tx);
          }
        }}
        className={`px-3.5 py-3 sm:px-4 sm:py-3.5 hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 transition-colors flex items-center justify-between gap-3 text-xs cursor-pointer group ${
          isSortLater && tx.type === 'expense' ? 'bg-amber-50/35 dark:bg-amber-950/15' : ''
        }`}
        title="Tap to view or edit details"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* Direction Badge */}
          <div
            className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
              isSortLater && tx.type === 'expense'
                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                : tx.type === 'expense'
                ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200'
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
            {/* Title Line */}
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
                  className="font-semibold text-zinc-950 dark:text-zinc-100 text-[13.5px] sm:text-sm truncate leading-snug cursor-text hover:underline decoration-dotted decoration-zinc-400 dark:decoration-zinc-500 rounded px-1 -mx-1 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors"
                >
                  {tx.note || (tx.type === 'transfer' ? 'Transfer' : 'Expense')}
                </span>
              )}
              {showDateBadge && (
                <span
                  className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 shrink-0 tabular-nums"
                  title={tx.date}
                >
                  {formatShortDate(tx.date)}
                </span>
              )}
            </div>

            {tx.notes && (
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate mt-0.5 max-w-md">
                {tx.notes}
              </p>
            )}

            {/* Clean Typographic Metadata Line (Interactive Category Button + Unboxed Metadata) */}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
                {tx.type === 'transfer' ? (
                  <>
                    {account &&
                      (() => {
                        const FromAccIcon = getIcon(account.icon, Landmark);
                        return (
                          <FromAccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>{account?.name || 'Deleted Account'}</span>
                    <span className="text-zinc-400">→</span>
                    {toAccount &&
                      (() => {
                        const ToAccIcon = getIcon(toAccount.icon, Landmark);
                        return (
                          <ToAccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(toAccount, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>{toAccount?.name || 'Deleted Account'}</span>
                  </>
                ) : (
                  <>
                    {account &&
                      (() => {
                        const AccIcon = getIcon(account.icon, Landmark);
                        return (
                          <AccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>{account?.name || 'Deleted Account'}</span>
                  </>
                )}
              </span>

              {tx.type !== 'transfer' && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setCategorizingTx(tx);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 font-semibold rounded-md transition-colors cursor-pointer ${
                      isSortLater
                        ? 'bg-amber-100/90 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900'
                        : 'bg-zinc-100 dark:bg-zinc-800/90 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200'
                    }`}
                    title="Tap to change category"
                  >
                    <CatIcon className="w-3 h-3 shrink-0" style={{ color: mainCategoryColor }} />
                    <span>{category?.name || 'Sort Later'}</span>
                    {subcategory && (
                      <>
                        <span className="text-zinc-400 dark:text-zinc-500">›</span>
                        <span className="text-zinc-950 dark:text-zinc-100">{subcategory.name}</span>
                      </>
                    )}
                    <ChevronDown className="w-2.5 h-2.5 opacity-60" />
                  </button>
                </>
              )}

              {renderedTags.map(tagText => {
                const matchedTag = tags.find(
                  t => t.name.toLowerCase() === tagText.toLowerCase()
                );
                return (
                  <React.Fragment key={tagText}>
                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-indigo-700 dark:text-indigo-300 font-medium">
                      <span>{matchedTag?.emoji || '#'}</span>
                      <span>{tagText.replace(/^#+/, '')}</span>
                    </span>
                  </React.Fragment>
                );
              })}

              {owedPerson !== undefined || tx.owedByPersonId ? (
                (() => {
                  const txBaseCurr = tx.mainCurrency || mainCurrency;
                  const owedAmt = tx.owedAmount !== undefined ? tx.owedAmount : tx.amount;
                  const origOwedStr =
                    tx.originalOwedAmount !== undefined &&
                    tx.originalCurrency &&
                    tx.originalCurrency !== txBaseCurr
                      ? ` (${formatCurrency(tx.originalOwedAmount, tx.originalCurrency)})`
                      : '';
                  return (
                    <>
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                        ·
                      </span>
                      {tx.isSettled ? (
                        <span className="text-zinc-500 dark:text-zinc-400 font-medium">
                          {owedPerson?.emoji || '👤'} Settled · {owedPerson?.name || 'Person'}
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">
                          {owedPerson?.emoji || '👤'} {owedPerson?.name || 'Person'} owes{' '}
                          <span className="font-mono tabular-nums">
                            {formatCurrency(owedAmt, txBaseCurr)}
                            {origOwedStr}
                          </span>
                        </span>
                      )}
                    </>
                  );
                })()
              ) : null}

              {tx.isRateUnconfirmed && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span
                    className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold"
                    title="Click movement to confirm exchange rate"
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>Unconfirmed rate</span>
                  </span>
                </>
              )}

              {tx.varianceTag === 'unrecovered_discount' && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                    Unrecovered discount
                  </span>
                </>
              )}

              {tx.varianceTag === 'repayment_extra' && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Repayment extra
                  </span>
                </>
              )}

              {tx.tags?.includes('debt_repayment') && !tx.varianceTag && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    Debt reimbursement
                  </span>
                </>
              )}

              {tx.varianceTag === 'balance_adjustment' && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span
                    className="text-sky-600 dark:text-sky-400 font-semibold"
                    title="Excluded from spending and income stats"
                  >
                    Balance adjustment
                  </span>
                </>
              )}

              {tx.location && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span
                    className="inline-flex items-center gap-0.5 text-sky-700 dark:text-sky-400 font-medium max-w-[150px] truncate"
                    title={tx.location.address || tx.location.name}
                  >
                    <MapPin className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">
                      {tx.location.name === 'Current Location' ? 'Device GPS' : tx.location.name}
                    </span>
                  </span>
                </>
              )}

              {(tx.recurringRuleId || tx.tags?.includes('recurring')) && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span
                    className="inline-flex items-center gap-0.5 text-cyan-700 dark:text-cyan-400 font-medium"
                    title="Auto-posted from recurring schedule"
                  >
                    <Repeat className="w-2.5 h-2.5 shrink-0" />
                    <span>Recurring</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Amount & Delete Action */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="text-right">
            <span
              className={`font-mono font-bold text-sm sm:text-[15px] tabular-nums block leading-tight ${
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
            {tx.type === 'transfer' &&
              tx.conversionDifference !== undefined &&
              Math.abs(tx.conversionDifference) > 0.0001 && (
                <span className="font-mono text-[10.5px] text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5">
                  Recv {formatCurrency(tx.receivedAmount ?? tx.amount, tx.mainCurrency || mainCurrency)} · Diff{' '}
                  {formatCurrency(tx.conversionDifference, tx.mainCurrency || mainCurrency)}
                </span>
              )}
          </div>

          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setTxToDelete(tx);
            }}
            className="p-2 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-all sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
            title="Delete movement"
            aria-label="Delete movement"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </motion.div>
    );
  };

  const renderRecurringRow = (rule: RecurringMovement) => {
    const account = accounts.find(a => a.id === rule.accountId);
    const toAccount = rule.toAccountId ? accounts.find(a => a.id === rule.toAccountId) : null;
    const category = allCategories.find(c => c.id === rule.categoryId);
    const subcategory = category?.subcategories?.find(s => s.id === rule.subcategoryId);
    const CatIcon = category ? getIcon(category.icon) : Clock;

    const todayStr = getLocalTodayDateString();
    const isOverdue = rule.isActive && rule.nextDueDate && rule.nextDueDate < todayStr;
    const isDueToday = rule.isActive && rule.nextDueDate === todayStr;

    return (
      <div
        key={rule.id}
        className={`px-3.5 py-3.5 sm:px-4 flex items-center justify-between gap-3 text-xs hover:bg-zinc-50/70 dark:hover:bg-zinc-800/50 transition-colors group ${
          !rule.isActive ? 'opacity-65 bg-zinc-50/40 dark:bg-zinc-900/40' : ''
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
              rule.type === 'expense'
                ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200'
                : rule.type === 'income'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                : 'bg-cyan-50 dark:bg-cyan-950/40 text-cyan-600 dark:text-cyan-400'
            }`}
          >
            {rule.type === 'expense' ? (
              <ArrowUpRight className="w-4 h-4" />
            ) : rule.type === 'income' ? (
              <ArrowDownLeft className="w-4 h-4" />
            ) : (
              <ArrowRightLeft className="w-4 h-4" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold text-zinc-950 dark:text-zinc-100 text-[13.5px] sm:text-sm truncate">
                {rule.note || (rule.type === 'transfer' ? 'Scheduled Transfer' : 'Recurring Movement')}
              </span>
              {!rule.isActive ? (
                <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 shrink-0 flex items-center gap-1">
                  <Pause className="w-3 h-3" />
                  <span>Paused</span>
                </span>
              ) : isOverdue ? (
                <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" />
                  <span>Overdue</span>
                </span>
              ) : isDueToday ? (
                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 shrink-0 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>Due today</span>
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {formatFrequencyLabel(rule)}
              </span>
              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400" title={rule.nextDueDate}>
                Next: {formatShortDate(rule.nextDueDate)}
              </span>
              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
                {rule.type === 'transfer' ? (
                  <>
                    {account &&
                      (() => {
                        const FromAccIcon = getIcon(account.icon, Landmark);
                        return (
                          <FromAccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>{account?.name || 'Deleted Account'}</span>
                    <span className="text-zinc-400">→</span>
                    {toAccount &&
                      (() => {
                        const ToAccIcon = getIcon(toAccount.icon, Landmark);
                        return (
                          <ToAccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(toAccount, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>{toAccount?.name || 'Deleted Account'}</span>
                  </>
                ) : (
                  <>
                    {account &&
                      (() => {
                        const AccIcon = getIcon(account.icon, Landmark);
                        return (
                          <AccIcon
                            className="w-3 h-3 shrink-0"
                            style={{ color: resolveAccountColor(account, resolvedTheme === 'dark') }}
                          />
                        );
                      })()}
                    <span>{account?.name || 'Deleted Account'}</span>
                  </>
                )}
              </span>
              {category && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CatIcon className="w-3 h-3" style={{ color: resolveCategoryColor(category) }} />
                    <span>{category.name}</span>
                    {subcategory && <span>› {subcategory.name}</span>}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span
            className={`font-mono font-bold text-sm sm:text-[15px] tabular-nums mr-1 ${
              rule.type === 'expense'
                ? 'text-zinc-950 dark:text-zinc-100'
                : rule.type === 'income'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-cyan-600 dark:text-cyan-400'
            }`}
          >
            {rule.type === 'income' ? '+' : rule.type === 'expense' ? '-' : ''}
            {formatEUR(rule.amount)}
          </span>

          <button
            type="button"
            onClick={() => toggleRecurringMovementActive(rule.id)}
            className={`p-2 rounded-xl transition-colors cursor-pointer ${
              rule.isActive
                ? 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
            title={rule.isActive ? 'Pause schedule' : 'Resume schedule'}
            aria-label={rule.isActive ? 'Pause schedule' : 'Resume schedule'}
          >
            {rule.isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingRecurringRule(rule);
              setIsRecurringModalOpen(true);
            }}
            className="p-2 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
            title="Edit schedule"
            aria-label="Edit schedule"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setRecurringToDelete(rule)}
            className="p-2 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition-colors cursor-pointer"
            title="Delete recurring rule"
            aria-label="Delete recurring rule"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 w-full max-w-lg md:max-w-5xl mx-auto pb-16 min-w-0 max-w-full">
      {/* ========================================================================= */}
      {/* TOP HEADER CARD (Scrolls naturally out of view on scroll) */}
      {/* ========================================================================= */}
      <div
        ref={headerRef}
        className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs transition-colors min-w-0 max-w-full"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
                Movements
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {viewMode === 'movements'
                  ? 'Complete all-time ledger · Tap a movement to edit'
                  : 'Automated recurring expenses, incomes, and transfers'}
              </p>
            </div>

            {/* History / Scheduled Mode Switcher */}
            <div className="relative flex items-center p-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl select-none shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('movements')}
                className={`relative z-10 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer select-none whitespace-nowrap ${
                  viewMode === 'movements'
                    ? 'text-zinc-950 dark:text-zinc-50'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {viewMode === 'movements' && (
                  <motion.div
                    layoutId="movements-mode-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-900 shadow-xs -z-10"
                  />
                )}
                History
              </button>
              <button
                type="button"
                onClick={() => setViewMode('recurring')}
                className={`relative z-10 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap ${
                  viewMode === 'recurring'
                    ? 'text-zinc-950 dark:text-zinc-50'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {viewMode === 'recurring' && (
                  <motion.div
                    layoutId="movements-mode-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-900 shadow-xs -z-10"
                  />
                )}
                <Repeat className="w-3 h-3 shrink-0" />
                <span>Scheduled</span>
                {recurringStats.activeCount > 0 && (
                  <span className="text-[10px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                    {recurringStats.activeCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Contextual Right Summary / Action (No Edit Categories button) */}
          <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-zinc-100 dark:border-zinc-800">
            {viewMode === 'movements' ? (
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                <div className="text-left sm:text-right">
                  <span className="text-[10px] font-sans text-zinc-400 dark:text-zinc-500 block">
                    Showing
                  </span>
                  <div className="overflow-hidden">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={filtered.length}
                        initial={{ opacity: 0, y: 6, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.95 }}
                        transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                        className="font-bold text-zinc-900 dark:text-zinc-100 inline-block"
                      >
                        {filtered.length}
                      </motion.span>
                    </AnimatePresence>
                  </div>
                </div>
                <span aria-hidden="true" className="h-5 w-px bg-zinc-200 dark:bg-zinc-800" />
                <div className="text-left sm:text-right">
                  <span className="text-[10px] font-sans text-zinc-400 dark:text-zinc-500 block">
                    Filtered Net
                  </span>
                  <div className="overflow-hidden">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={filteredSummary.net.toFixed(2)}
                        initial={{ opacity: 0, y: 6, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.95 }}
                        transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                        className={`font-bold inline-block ${
                          filteredSummary.net >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-zinc-950 dark:text-zinc-100'
                        }`}
                      >
                        {(filteredSummary.net > 0 ? '+' : '') + formatEUR(filteredSummary.net)}
                      </motion.span>
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingRecurringRule(null);
                  setIsRecurringModalOpen(true);
                }}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-zinc-950 dark:bg-zinc-100 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Schedule</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* STICKY LEDGER DOCK (Pins below fixed Navbar while scrolling) */}
      {/* ========================================================================= */}
      <div
        ref={dockRef}
        className="sticky top-[calc(env(safe-area-inset-top,0px)+4.125rem)] sm:top-[4.75rem] z-30 min-w-0 max-w-full"
      >
        {/* Solid top backdrop shield when scrolled so movements & dates cleanly disappear behind dock & Navbar */}
        {isDockPinned && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 -bottom-1.5 -inset-x-6 bg-[#FAFAFA] dark:bg-[#09090b]"
          />
        )}

        <div className="relative z-10 bg-white dark:bg-zinc-900 rounded-2xl sm:rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-2.5 sm:p-3 shadow-xs space-y-2 transition-colors min-w-0 max-w-full">
          {/* Row 1: Compact Search + Filter Sheet Trigger + Sort Control + Scroll Top */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search title, person, place, tag..."
                className="w-full h-9 pl-8 pr-7 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200/90 dark:border-zinc-700/80 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-800 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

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
              title="Open all filters (Type, People, Accounts, Categories, Tags, Currency)"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xs:inline sm:inline">Filters</span>
              {sheetFilterCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-md text-[10px] font-mono tabular-nums bg-white/20 dark:bg-zinc-950/15">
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
                    viewMode === 'movements'
                      ? 'Sort by date (tap to toggle newest/oldest)'
                      : 'Sort by next due date'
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
                  <span className="hidden sm:inline">
                    {viewMode === 'movements' ? 'Date' : 'Due'}
                  </span>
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
                  title="Sort by amount (tap to toggle highest/lowest)"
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
                  <span className="hidden sm:inline">Amount</span>
                </button>
              </div>
            </LayoutGroup>

            {/* Jump back to top when scrolled down */}
            <AnimatePresence initial={false}>
              {isScrolledPastHeader && (
                <motion.button
                  key="scroll-top-btn"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={{ duration: 0.14 }}
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="h-9 w-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  title="Scroll to top"
                  aria-label="Scroll to top"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>

          {/* Row 2: Compact Single-Line Pills (All, Expenses, Income, Transfers) + Dropdown Triggers (Owed, Accounts, Tags) */}
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 max-w-full">
            <LayoutGroup id="movements-filter-rail">
              <div
                data-no-swipe="true"
                onWheel={handleHorizontalWheel}
                onPointerDown={handleRailPointerDown}
                onClickCapture={handleRailClickCapture}
                className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto py-0.5 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
              >
                {/* Type Pills: All, Expenses, Income, Transfers (Sliding Spring Pill like Paid With & Stats) */}
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'expense', label: 'Expenses' },
                    { id: 'income', label: 'Income' },
                    { id: 'transfer', label: 'Transfers' },
                  ] as const
                ).map(tp => {
                  const isSelected = typeFilter === tp.id;
                  return (
                    <motion.button
                      key={tp.id}
                      layout="position"
                      whileTap={{ scale: 0.93 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                      type="button"
                      onClick={() =>
                        setTypeFilter(prev =>
                          tp.id === 'all' ? 'all' : prev === tp.id ? 'all' : tp.id
                        )
                      }
                      aria-pressed={isSelected}
                      className={`relative px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer select-none border ${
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
                    </motion.button>
                  );
                })}

                {(unsortedCount > 0 || typeFilter === 'unsorted') && viewMode === 'movements' && (
                  <motion.button
                    layout="position"
                    whileTap={{ scale: 0.93 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                    type="button"
                    onClick={() =>
                      setTypeFilter(prev => (prev === 'unsorted' ? 'all' : 'unsorted'))
                    }
                    aria-pressed={typeFilter === 'unsorted'}
                    title="Sort Later movements"
                    className={`px-2 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 cursor-pointer select-none border ${
                      typeFilter === 'unsorted'
                        ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                        : 'bg-amber-50/80 dark:bg-amber-950/35 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-900 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                    }`}
                  >
                    <Clock className="w-3 h-3 shrink-0" />
                    <span className="hidden md:inline">Sort Later</span>
                    <span className="font-mono text-[10px] opacity-90">{unsortedCount}</span>
                  </motion.button>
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
                      ? 'Settled'
                      : singlePerson
                      ? singlePerson.name
                      : 'Owed';
                  return (
                    <motion.button
                      ref={peopleDropdownBtnRef}
                      layout="position"
                      whileTap={{ scale: 0.93 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                      type="button"
                      onClick={() => handleToggleDropdown('people')}
                      aria-expanded={openFilterDropdown === 'people'}
                      title="Filter by owed / people"
                      className={`px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 cursor-pointer select-none border ${
                        isOwedActive
                          ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                          : openFilterDropdown === 'people'
                          ? 'bg-amber-100/80 dark:bg-amber-900/40 text-amber-950 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                          : 'bg-amber-50/55 dark:bg-amber-950/25 hover:bg-amber-100/80 dark:hover:bg-amber-900/40 text-amber-950 dark:text-amber-200 border-amber-200/75 dark:border-amber-800/55'
                      }`}
                    >
                      {singlePerson ? (
                        <span className="text-[11px] leading-none">{singlePerson.emoji || '👤'}</span>
                      ) : (
                        <Users className="w-3 h-3 shrink-0" />
                      )}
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
                    </motion.button>
                  );
                })()}

                {/* Accounts Compact Icon Dropdown Button */}
                {filterAccounts.length > 0 && (() => {
                  const count = selectedAccountIds.length;
                  const singleAcc =
                    count === 1 ? filterAccounts.find(a => a.id === selectedAccountIds[0]) : null;
                  const SingleAccIcon = singleAcc ? getIcon(singleAcc.icon, Landmark) : Landmark;
                  return (
                    <motion.button
                      ref={accountsDropdownBtnRef}
                      layout="position"
                      whileTap={{ scale: 0.93 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                      type="button"
                      onClick={() => handleToggleDropdown('accounts')}
                      aria-expanded={openFilterDropdown === 'accounts'}
                      title="Filter by account"
                      className={`px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 cursor-pointer select-none border ${
                        count > 0
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-2xs'
                          : openFilterDropdown === 'accounts'
                          ? 'bg-zinc-200/80 dark:bg-zinc-700 text-zinc-900 dark:text-white border-zinc-300 dark:border-zinc-600'
                          : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <SingleAccIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className={`${count === 1 ? 'inline max-w-[76px] truncate' : 'hidden sm:inline'}`}>
                        {singleAcc ? singleAcc.name : 'Accounts'}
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
                    </motion.button>
                  );
                })()}

                {/* Tags Compact Icon Dropdown Button */}
                {sortedTags.length > 0 && (() => {
                  const count = selectedTagNames.length;
                  const singleTag =
                    count === 1 ? sortedTags.find(t => t.name === selectedTagNames[0]) : null;
                  return (
                    <motion.button
                      ref={tagsDropdownBtnRef}
                      layout="position"
                      whileTap={{ scale: 0.93 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                      type="button"
                      onClick={() => handleToggleDropdown('tags')}
                      aria-expanded={openFilterDropdown === 'tags'}
                      title="Filter by tag"
                      className={`px-2 sm:px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 cursor-pointer select-none border ${
                        count > 0
                          ? 'bg-indigo-600 dark:bg-indigo-500 text-white border-indigo-600 dark:border-indigo-500 shadow-2xs'
                          : openFilterDropdown === 'tags'
                          ? 'bg-indigo-100/80 dark:bg-indigo-900/40 text-indigo-900 dark:text-indigo-200 border-indigo-300 dark:border-indigo-700'
                          : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-indigo-50/70 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      {singleTag ? (
                        <span className="text-[11px] leading-none">{singleTag.emoji || '🏷️'}</span>
                      ) : (
                        <TagIcon className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className={`${count === 1 ? 'inline max-w-[76px] truncate' : 'hidden sm:inline'}`}>
                        {singleTag ? `#${singleTag.name}` : 'Tags'}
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
                    </motion.button>
                  );
                })()}

                {/* Quick Reset Pill when filters are active */}
                <AnimatePresence initial={false}>
                  {activeFilterCount > 0 && (
                    <motion.button
                      key="movements-clear-pill"
                      initial={{ opacity: 0, scale: 0.85 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.85 }}
                      whileTap={{ scale: 0.92 }}
                      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                      type="button"
                      onClick={clearAllFilters}
                      title="Clear all filters"
                      className="px-2 py-1 rounded-xl text-[11px] font-semibold whitespace-nowrap shrink-0 bg-zinc-200/75 dark:bg-zinc-800 hover:bg-zinc-300/80 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <X className="w-3 h-3" />
                      <span className="hidden md:inline">Clear</span>
                    </motion.button>
                  )}
                </AnimatePresence>
              </div>
            </LayoutGroup>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* MAIN CONTENT: RECURRING SCHEDULE OR CONTINUOUS INFINITE-SCROLL LEDGER */}
      {/* ========================================================================= */}
      <AnimatePresence mode="wait" initial={false}>
        {viewMode === 'recurring' ? (
          <motion.div
            key="view-recurring"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="space-y-4"
          >
            {/* Monthly Commitment Run-Rate Card */}
            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-4 sm:p-5 shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <Repeat className="w-4 h-4 text-zinc-500" />
                  <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Monthly Commitment Run-Rate
                  </span>
                </div>
                <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {recurringStats.activeCount} active
                  {recurringMovements.length - recurringStats.activeCount > 0
                    ? ` · ${recurringMovements.length - recurringStats.activeCount} paused`
                    : ''}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-3 text-center sm:text-left">
                <div>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                    Scheduled Outflow
                  </span>
                  <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                    {formatEUR(recurringStats.monthlyExpenses)}
                  </span>
                  <span className="text-[10px] text-zinc-400 block">/ month</span>
                </div>
                <div>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                    Scheduled Inflow
                  </span>
                  <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    {formatEUR(recurringStats.monthlyIncome)}
                  </span>
                  <span className="text-[10px] text-zinc-400 block">/ month</span>
                </div>
                <div>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                    Net Monthly
                  </span>
                  <span
                    className={`text-sm sm:text-base font-bold font-mono tabular-nums ${
                      recurringStats.netScheduled >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {(recurringStats.netScheduled >= 0 ? '+' : '') +
                      formatEUR(recurringStats.netScheduled)}
                  </span>
                  <span className="text-[10px] text-zinc-400 block">/ month</span>
                </div>
              </div>
            </div>

            {/* Recurring Rules List */}
            {filteredRecurring.length === 0 ? (
              <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 p-8 text-center text-zinc-400 dark:text-zinc-500 text-xs shadow-xs space-y-3">
                <Repeat className="w-8 h-8 text-zinc-300 dark:text-zinc-700 mx-auto" />
                <p>
                  {selectedPersonIds.length > 0 || debtStatusFilter !== 'all' || onlyUnconfirmedRates
                    ? 'Recurring schedules do not track person debts or unconfirmed FX rates.'
                    : 'No recurring schedule rules match your active filters.'}
                </p>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-semibold text-xs transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Clear filters</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRecurringRule(null);
                      setIsRecurringModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-950 dark:bg-zinc-100 dark:text-zinc-950 rounded-xl hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors shadow-xs cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Schedule</span>
                  </button>
                </div>
              </div>
            ) : sortBy === 'amount' ? (
              <section>
                <div style={{ top: stickyDayTop }} className="sticky z-20">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-2.5 inset-x-0 bottom-0 bg-[#FAFAFA] dark:bg-[#09090b]"
                  />
                  <div className="relative bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 border border-zinc-200/90 dark:border-zinc-700/80 flex items-center justify-between text-xs rounded-t-3xl">
                    <span className="font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                      <ArrowDown
                        className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${
                          sortDirection === 'asc' ? 'rotate-180' : ''
                        }`}
                      />
                      <span>
                        Schedules by Amount ({sortDirection === 'desc' ? 'Highest' : 'Lowest'})
                      </span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                      {filteredRecurring.length}
                    </span>
                  </div>
                </div>
                <div className="bg-white dark:bg-zinc-900 rounded-b-3xl border-x border-b border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {filteredRecurring.map(renderRecurringRow)}
                </div>
              </section>
            ) : (
              <div className="space-y-2.5">
                {groupedRecurring.dueOrOverdue.length > 0 && (
                  <section>
                    <div style={{ top: stickyDayTop }} className="sticky z-20">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-2.5 inset-x-0 bottom-0 bg-[#FAFAFA] dark:bg-[#09090b]"
                      />
                      <div className="relative bg-amber-50 dark:bg-amber-950 px-4 py-2.5 border border-amber-200/80 dark:border-amber-900/70 rounded-t-3xl flex items-center justify-between text-xs">
                        <span className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Due & Overdue</span>
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-amber-700 dark:text-amber-400">
                          {groupedRecurring.dueOrOverdue.length}
                        </span>
                      </div>
                    </div>
                    <div className="bg-white dark:bg-zinc-900 rounded-b-3xl border-x border-b border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
                      {groupedRecurring.dueOrOverdue.map(renderRecurringRow)}
                    </div>
                  </section>
                )}

                {groupedRecurring.upcoming.length > 0 && (
                  <section>
                    <div style={{ top: stickyDayTop }} className="sticky z-20">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-2.5 inset-x-0 bottom-0 bg-[#FAFAFA] dark:bg-[#09090b]"
                      />
                      <div className="relative bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 border border-zinc-200/90 dark:border-zinc-700/80 rounded-t-3xl flex items-center justify-between text-xs">
                        <span className="font-bold text-zinc-800 dark:text-zinc-200">
                          Upcoming Schedules
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                          {groupedRecurring.upcoming.length}
                        </span>
                      </div>
                    </div>
                    <div className="bg-white dark:bg-zinc-900 rounded-b-3xl border-x border-b border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
                      {groupedRecurring.upcoming.map(renderRecurringRow)}
                    </div>
                  </section>
                )}

                {groupedRecurring.paused.length > 0 && (
                  <section>
                    <div style={{ top: stickyDayTop }} className="sticky z-20">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-2.5 inset-x-0 bottom-0 bg-[#FAFAFA] dark:bg-[#09090b]"
                      />
                      <div className="relative bg-zinc-100 dark:bg-zinc-800 px-4 py-2.5 border border-zinc-200/90 dark:border-zinc-700/80 rounded-t-3xl flex items-center justify-between text-xs">
                        <span className="font-semibold text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
                          <Pause className="w-3.5 h-3.5" />
                          <span>Paused</span>
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                          {groupedRecurring.paused.length}
                        </span>
                      </div>
                    </div>
                    <div className="bg-white dark:bg-zinc-900 rounded-b-3xl border-x border-b border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
                      {groupedRecurring.paused.map(renderRecurringRow)}
                    </div>
                  </section>
                )}
              </div>
            )}
          </motion.div>
        ) : filtered.length === 0 ? (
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
                  ? 'Great job! No movements waiting to be sorted.'
                  : 'No movements match your active filters.'}
              </p>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-semibold text-xs transition-all active:scale-95 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear all filters</span>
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
            <section>
              <div style={{ top: stickyDayTop }} className="sticky z-20">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-2.5 inset-x-0 bottom-0 bg-[#FAFAFA] dark:bg-[#09090b]"
                />
                <div className="relative bg-zinc-50 dark:bg-zinc-800 px-4 py-2.5 border border-zinc-200/90 dark:border-zinc-700/80 flex items-center justify-between text-xs rounded-t-3xl">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                      <ArrowDown
                        className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${
                          sortDirection === 'asc' ? 'rotate-180' : ''
                        }`}
                      />
                      <span>
                        Sorted by Amount ({sortDirection === 'desc' ? 'Highest first' : 'Lowest first'})
                      </span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                      ({orderedTransactions.length})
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

              <div className="bg-white dark:bg-zinc-900 rounded-b-3xl border-x border-b border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {visibleTransactions.map(tx => renderMovementRow(tx, true))}

                {/* Progressive Infinite Scroll Footer (auto-loads on scroll) */}
                <div
                  ref={loadMoreSentinelRef}
                  className="px-4 py-3 bg-zinc-50/70 dark:bg-zinc-900/70 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    Showing {visibleTransactions.length} of {orderedTransactions.length} movements
                  </span>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                    {hasMoreMovements ? 'Loading more…' : 'End of history'}
                  </span>
                </div>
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
            className="space-y-2.5"
          >
            {groupedVisibleTransactions.map((group, groupIdx) => {
              const cardDelay = Math.min(groupIdx * 0.028, 0.16);
              return (
                <section key={group.date}>
                  {/* Sticky Day Divider Header (with page-bg corner mask so rows never peek through rounded-t-3xl corners) */}
                  <div
                    style={{ top: stickyDayTop }}
                    className="sticky z-20"
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-2.5 inset-x-0 bottom-0 bg-[#FAFAFA] dark:bg-[#09090b]"
                    />
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.985 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{
                        type: 'spring',
                        stiffness: 420,
                        damping: 26,
                        mass: 0.85,
                        delay: cardDelay,
                      }}
                      className="relative bg-zinc-50 dark:bg-zinc-800 px-3.5 sm:px-4 py-2.5 border border-zinc-200/90 dark:border-zinc-700/80 rounded-t-3xl flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-bold text-zinc-900 dark:text-zinc-100 truncate">
                          {group.label}
                        </span>
                        {group.secondaryLabel && (
                          <span className="text-[11px] text-zinc-400 dark:text-zinc-500 hidden xs:inline sm:inline truncate">
                            {group.secondaryLabel}
                          </span>
                        )}
                        <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0">
                          ({group.dayCount})
                        </span>
                        <motion.button
                          whileTap={{ scale: 0.9 }}
                          transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                          type="button"
                          onClick={() => setAddDayModalDate(group.date)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-zinc-200/80 dark:bg-zinc-700/90 hover:bg-zinc-950 dark:hover:bg-zinc-100 hover:text-white dark:hover:text-zinc-950 text-zinc-700 dark:text-zinc-200 font-semibold text-[11px] transition-colors cursor-pointer shrink-0"
                          title={`Add movement on ${group.label}`}
                        >
                          <Plus className="w-3 h-3 stroke-[2.5]" />
                          <span>Add</span>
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
                    </motion.div>
                  </div>

                  <motion.div
                    initial={{ opacity: 0, y: 12, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{
                      type: 'spring',
                      stiffness: 400,
                      damping: 26,
                      mass: 0.85,
                      delay: cardDelay,
                    }}
                    className="bg-white dark:bg-zinc-900 rounded-b-3xl border-x border-b border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800/80"
                  >
                    {group.txs.map(tx => renderMovementRow(tx, false))}
                  </motion.div>
                </section>
              );
            })}

            {/* Progressive Infinite Scroll Sentinel (auto-loads on scroll) */}
            <div
              ref={loadMoreSentinelRef}
              className="px-4 py-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/80 flex items-center justify-between gap-3 text-xs"
            >
              <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                Showing {visibleTransactions.length} of {orderedTransactions.length} movements
              </span>
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                {hasMoreMovements ? 'Loading more…' : 'End of history'}
              </span>
            </div>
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
                        Owed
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
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="px-2.5 pt-2 pb-1.5 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
                      <div className="grid grid-cols-3 gap-1 p-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl text-[11px]">
                        {(
                          [
                            { id: 'all', label: 'Any' },
                            { id: 'pending', label: 'Owed' },
                            { id: 'settled', label: 'Settled' },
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
                          No people added yet
                        </div>
                      ) : (
                        sortedPeople.map(person => {
                          const isSelected = selectedPersonIds.includes(person.id);
                          const summary = personDebtSummaries.find(s => s.person.id === person.id);
                          const openOwed = summary?.totalOwed || 0;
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
                                <span>{person.emoji || '👤'}</span>
                                <span className="truncate">{person.name}</span>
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
                        Accounts
                      </span>
                      {selectedAccountIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedAccountIds([])}
                          className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="p-1.5 overflow-y-auto space-y-0.5 flex-1">
                      {filterAccounts.map(acc => {
                        const isSelected = selectedAccountIds.includes(acc.id);
                        const AccIcon = getIcon(acc.icon, Landmark);
                        const iconColor = resolveAccountColor(acc, resolvedTheme === 'dark');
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
                        Tags
                      </span>
                      {selectedTagNames.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedTagNames([])}
                          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="p-1.5 overflow-y-auto space-y-0.5 flex-1">
                      {sortedTags.map(tag => {
                        const isSelected = selectedTagNames.includes(tag.name);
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
                              <span>{tag.emoji || '🏷️'}</span>
                              <span className="truncate">#{tag.name}</span>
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
        viewMode={viewMode}
        typeFilter={typeFilter}
        setTypeFilter={setTypeFilter}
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
        matchingCount={viewMode === 'movements' ? filtered.length : filteredRecurring.length}
        activeFilterCount={activeFilterCount}
        unsortedCount={unsortedCount}
        usedCurrencies={usedCurrencies}
        hasUnconfirmedRates={hasUnconfirmedRates}
        filterAccounts={filterAccounts}
        sortedPeople={sortedPeople}
        sortedTags={sortedTags}
        categoryGroups={categoryGroups}
        personDebtSummaries={personDebtSummaries}
        formatEUR={formatEUR}
        resolvedTheme={resolvedTheme}
      />

      {/* Recategorize Drawer with Subcategory selection */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {categorizingTx && (
              <motion.div
                key="recategorize-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={BACKDROP_TRANSITION}
                onClick={e => {
                  if (e.target === e.currentTarget) setCategorizingTx(null);
                }}
                className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
              >
                <motion.div
                  key="recategorize-card"
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                  transition={SPRING_MODAL}
                  onClick={e => e.stopPropagation()}
                  className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-md w-full p-5 relative transition-colors max-h-[85vh] flex flex-col cursor-default"
                >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3 shrink-0">
                <div className="min-w-0 pr-2">
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Assign Category & Subcategory
                  </h3>
                  <p className="text-xs text-zinc-400 dark:text-zinc-500 truncate">
                    {categorizingTx.note || 'Movement'} ·{' '}
                    {formatCurrency(
                      categorizingTx.amount,
                      categorizingTx.mainCurrency || mainCurrency
                    )}
                    {categorizingTx.originalCurrency &&
                    categorizingTx.originalCurrency !==
                      (categorizingTx.mainCurrency || mainCurrency)
                      ? ` (${formatCurrency(
                          categorizingTx.originalAmount ?? categorizingTx.amount,
                          categorizingTx.originalCurrency
                        )})`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCategoryCreating(true);
                      setIsCategoryCustomizerOpen(true);
                    }}
                    className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 hover:text-black dark:hover:text-white flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCategoryCreating(false);
                      setIsCategoryCustomizerOpen(true);
                    }}
                    className="text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Manage</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCategorizingTx(null)}
                    className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg cursor-pointer"
                    aria-label="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-3 overflow-y-auto pr-1 flex-1">
                {categoryGroups
                  .filter(g =>
                    categorizingTx.type === 'income' ? g.kind === 'income' : g.kind !== 'income'
                  )
                  .map(group => (
                    <div key={group.id} className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 px-1 block">
                        {group.name}
                      </span>
                      <div className="space-y-1.5">
                        {group.categories.map(cat => {
                          const isCurrent = categorizingTx.categoryId === cat.id;
                          const Icon = getIcon(cat.icon);
                          const subcats = cat.subcategories || [];

                          return (
                            <div
                              key={cat.id}
                              onClick={
                                subcats.length === 0 ? () => handleSelectCategory(cat.id) : undefined
                              }
                              className={`p-2 rounded-2xl border transition-colors ${
                                subcats.length === 0 ? 'cursor-pointer' : ''
                              } ${
                                isCurrent
                                  ? 'border-zinc-950 dark:border-zinc-200 bg-zinc-50 dark:bg-zinc-800/90'
                                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-800/40 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleSelectCategory(cat.id)}
                                  className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex-1 text-left cursor-pointer"
                                >
                                  <Icon
                                    className="w-4 h-4 shrink-0"
                                    style={{ color: resolveCategoryColor(cat) }}
                                  />
                                  <span className="truncate">{cat.name}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleSelectCategory(cat.id)}
                                  className="px-2 py-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-700 hover:bg-zinc-950 hover:text-white dark:hover:bg-zinc-200 dark:hover:text-zinc-950 text-[10px] font-bold text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                                >
                                  Select
                                </button>
                              </div>

                              {subcats.length > 0 && (
                                <div className="mt-2 pt-1.5 border-t border-zinc-100 dark:border-zinc-700/60 flex flex-wrap gap-1">
                                  {subcats.map(sub => {
                                    const isSubCurrent =
                                      categorizingTx.categoryId === cat.id &&
                                      categorizingTx.subcategoryId === sub.id;

                                    return (
                                      <button
                                        key={sub.id}
                                        type="button"
                                        onClick={() => handleSelectCategory(cat.id, sub.id)}
                                        className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold transition-all cursor-pointer ${
                                          isSubCurrent
                                            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-2xs'
                                            : 'bg-zinc-100/80 dark:bg-zinc-700/70 hover:bg-zinc-200 dark:hover:bg-zinc-600 text-zinc-700 dark:text-zinc-300'
                                        }`}
                                      >
                                        {sub.name}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
              </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Shared Transaction Edit Modal */}
      <TransactionEditModal
        isOpen={!!editingTx}
        onClose={() => setEditingTx(null)}
        transaction={editingTx}
      />

      {/* Add on Specific Day Modal */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {addDayModalDate && (
              <motion.div
                key="add-day-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={BACKDROP_TRANSITION}
                onClick={e => {
                  if (e.target === e.currentTarget) setAddDayModalDate(null);
                }}
                className="fixed inset-0 z-[90] overflow-y-auto bg-zinc-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 cursor-pointer"
              >
                <motion.div
                  key="add-day-card"
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                  transition={SPRING_MODAL}
                  onClick={e => e.stopPropagation()}
                  className="relative w-full max-w-lg md:max-w-3xl cursor-default my-auto"
                >
                  <QuickLogPanel
                    isModal={true}
                    initialDate={addDayModalDate}
                    onClose={() => setAddDayModalDate(null)}
                    onSuccess={() => setAddDayModalDate(null)}
                  />
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Category Customizer Modal (reachable from Recategorize sheet) */}
      <CategoryCustomizerModal
        isOpen={isCategoryCustomizerOpen}
        initialCreating={isCategoryCreating}
        zIndexClass="z-60"
        onClose={() => {
          setIsCategoryCustomizerOpen(false);
          setIsCategoryCreating(false);
        }}
      />

      {/* In-App Delete Confirmation Modal */}
      <DeleteMovementModal
        isOpen={!!txToDelete}
        transaction={txToDelete}
        onClose={() => setTxToDelete(null)}
      />

      {/* Recurring Rule Manage / Edit Modal */}
      <RecurringManageModal
        isOpen={isRecurringModalOpen}
        onClose={() => {
          setIsRecurringModalOpen(false);
          setEditingRecurringRule(null);
        }}
        editingRule={editingRecurringRule}
      />

      {/* Delete Confirmation Modal for Recurring Movement */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {recurringToDelete && (
              <motion.div
                key="delete-recurring-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={BACKDROP_TRANSITION}
                onClick={e => {
                  if (e.target === e.currentTarget) setRecurringToDelete(null);
                }}
                className="fixed inset-0 z-[90] overflow-y-auto bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
              >
                <motion.div
                  key="delete-recurring-card"
                  initial={{ opacity: 0, scale: 0.95, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 8 }}
                  transition={SPRING_MODAL}
                  onClick={e => e.stopPropagation()}
                  className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 relative text-zinc-900 dark:text-zinc-100 cursor-default"
                >
                  <div className="flex items-center gap-3 mb-3 text-red-600 dark:text-red-400">
                    <div className="w-9 h-9 rounded-2xl bg-red-50 dark:bg-red-950/40 flex items-center justify-center shrink-0">
                      <Trash2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-sm">Delete Recurring Schedule</h3>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Past transactions will be kept.
                      </p>
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 mb-4 text-xs space-y-1 text-left">
                    <div className="font-bold text-zinc-950 dark:text-zinc-100">
                      {recurringToDelete.note ||
                        (recurringToDelete.type === 'transfer'
                          ? 'Scheduled Transfer'
                          : 'Recurring Movement')}
                    </div>
                    <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-[11px]">
                      <span>{formatFrequencyLabel(recurringToDelete)}</span>
                      <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-100">
                        {formatEUR(recurringToDelete.amount)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setRecurringToDelete(null)}
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-xl text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all active:scale-95 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteRecurringMovement(recurringToDelete.id);
                        setRecurringToDelete(null);
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-red-600 hover:bg-red-700 text-white transition-all active:scale-95 shadow-xs cursor-pointer"
                    >
                      Delete Rule
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
