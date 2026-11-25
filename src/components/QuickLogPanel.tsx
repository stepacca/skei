import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, LayoutGroup, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import { CategoryCustomizerModal } from './CategoryCustomizerModal';
import { TagManageModal } from './TagManageModal';
import { PersonManageModal } from './PersonManageModal';
import { TransactionEditModal } from './TransactionEditModal';
import { CurrencyPickerModal } from './CurrencyPickerModal';
import { TransactionType, CategoryItem, Transaction, TransactionLocation, RateSource } from '../types';
import { getSilentCurrentLocation, searchNearbyPlaces } from '../services/locationService';
import { fetchHistoricalExchangeRate } from '../services/fxService';
import { getCurrencySymbol, formatExchangeRate } from '../utils/currencies';
import { normalizeDecimalInput, parseItalianNumber, numberToInputString, getLocalTodayDateString } from '../utils/format';
import { resolveAutoTransactionNote, isTransactionNoteAutoManaged } from '../utils/transactionNaming';
import { EASE_SETTLE, BACKDROP_TRANSITION, SPRING_MODAL, ACCORDION_TRANSITION } from '../utils/motion';
import {
  Check,
  X,
  Plus,
  Clock,
  Landmark,
  Pin,
  Tag as TagIcon,
  ChevronDown,
  Settings,
  Users,
  Sliders,
  MapPin,
  Loader2,
  Trash2,
  RefreshCw,
  Edit2,
  AlertTriangle,
} from 'lucide-react';

interface QuickLogPanelProps {
  onSuccess?: () => void;
  isModal?: boolean;
  onClose?: () => void;
  initialDate?: string;
  openSettings?: (initialTab?: 'overview' | 'groups' | 'categories' | 'accounts' | 'people' | 'data') => void;
}

export const QuickLogPanel: React.FC<QuickLogPanelProps> = ({
  onSuccess,
  isModal = false,
  onClose,
  initialDate,
  openSettings,
}) => {
  const { isTouchDevice } = useDeviceInput();
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    categoryGroups,
    transactions,
    people,
    tags,
    activeTagIds,
    toggleSessionTag,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    transferFunds,
    mainCurrency,
    mainCurrencySymbol,
    formatCurrency,
    formatEUR,
  } = useLedger();

  const [txType, setTxType] = useState<TransactionType>('expense');

  // Tag & People management modals
  const [isTagModalOpen, setIsTagModalOpen] = useState(false);

  // POS Terminal Numpad: integer cents (450 = 4,50 €)
  const [cents, setCents] = useState<number>(0);

  // Paid With Account (prioritize default account)
  const defaultAccId = accounts.find(a => a.isDefault)?.id || accounts[0]?.id || '';
  const [selectedAccountId, setSelectedAccountId] = useState<string>(defaultAccId);

  // Keep selectedAccountId synced if accounts load or default changes
  useEffect(() => {
    const defaultAcc = accounts.find(a => a.isDefault) || accounts[0];
    if (defaultAcc && (!selectedAccountId || !accounts.some(a => a.id === selectedAccountId))) {
      setSelectedAccountId(defaultAcc.id);
    }
  }, [accounts, selectedAccountId]);

  // Single-use chip: Someone owes me for this (turns off automatically after 1 log)
  const [activeOwedPersonId, setActiveOwedPersonId] = useState<string | null>(null);

  // Management modals
  const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState(false);
  const [isPersonModalOpen, setIsPersonModalOpen] = useState(false);

  // Quick edit modal for bottom toast
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Optional Note & Date
  const [showOptionalDetails, setShowOptionalDetails] = useState<boolean>(!!initialDate);
  const [note, setNote] = useState<string>('');
  const [txDate, setTxDate] = useState<string>(
    initialDate || getLocalTodayDateString()
  );

  // Flash warning if category clicked when cents == 0
  const [zeroWarning, setZeroWarning] = useState(false);

  // Per-transaction currency & FX rate state
  const [selectedCurrency, setSelectedCurrency] = useState<string>(mainCurrency);
  const prevMainCurrencyRef = useRef<string>(mainCurrency);
  const [isCurrencyPickerOpen, setIsCurrencyPickerOpen] = useState<boolean>(false);
  const [fxRate, setFxRate] = useState<number | null>(null);
  const [fxSource, setFxSource] = useState<RateSource>('auto');
  const [fxIsUnconfirmed, setFxIsUnconfirmed] = useState<boolean>(false);
  const [fxLoading, setFxLoading] = useState<boolean>(false);
  const [manualRateInput, setManualRateInput] = useState<string>('');
  const [isEditingRate, setIsEditingRate] = useState<boolean>(false);
  const [fxRefreshKey, setFxRefreshKey] = useState<number>(0);

  // Transfer FX conversion difference / fee state
  const [showTransferDiff, setShowTransferDiff] = useState<boolean>(false);
  const [transferReceivedStr, setTransferReceivedStr] = useState<string>('');

  // Keep selectedCurrency synced with mainCurrency changes if user wasn't using a foreign currency
  useEffect(() => {
    if (prevMainCurrencyRef.current !== mainCurrency) {
      if (selectedCurrency === prevMainCurrencyRef.current) {
        setSelectedCurrency(mainCurrency);
      }
      prevMainCurrencyRef.current = mainCurrency;
    }
  }, [mainCurrency, selectedCurrency]);

  // Transfers remain in mainCurrency
  useEffect(() => {
    if (txType === 'transfer' && selectedCurrency !== mainCurrency) {
      setSelectedCurrency(mainCurrency);
    }
  }, [txType, selectedCurrency, mainCurrency]);

  // Fetch historical exchange rate whenever foreign currency or txDate changes
  useEffect(() => {
    if (txType === 'transfer' || selectedCurrency === mainCurrency) {
      setFxRate(1);
      setFxSource('auto');
      setFxIsUnconfirmed(false);
      setFxLoading(false);
      setIsEditingRate(false);
      setManualRateInput('');
      return;
    }

    const controller = new AbortController();
    setFxLoading(true);

    fetchHistoricalExchangeRate(selectedCurrency, mainCurrency, txDate, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        setFxRate(result.rate);
        setFxSource(result.source);
        setFxIsUnconfirmed(result.isUnconfirmed);
        setFxLoading(false);
        if (result.rate && result.rate > 0) {
          setManualRateInput(numberToInputString(result.rate, true, 6));
        } else {
          setManualRateInput('');
        }
      })
      .catch(err => {
        if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) return;
        setFxLoading(false);
        setFxRate(null);
        setFxSource('pending');
        setFxIsUnconfirmed(true);
      });

    return () => controller.abort();
  }, [selectedCurrency, mainCurrency, txDate, txType, fxRefreshKey]);

  // Silent background GPS location and nearby venue detection
  const [detectedCoords, setDetectedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [nearbyVenues, setNearbyVenues] = useState<TransactionLocation[]>([]);
  const [selectedVenue, setSelectedVenue] = useState<TransactionLocation | null>(null);
  const [isDetectingLocation, setIsDetectingLocation] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    setIsDetectingLocation(true);
    getSilentCurrentLocation(6000)
      .then(async coords => {
        if (!isMounted || !coords) {
          if (isMounted) setIsDetectingLocation(false);
          return;
        }
        setDetectedCoords(coords);
        const places = await searchNearbyPlaces(coords.lat, coords.lng, 200);
        if (isMounted) {
          setIsDetectingLocation(false);
          if (places.length > 0) {
            setNearbyVenues(places.slice(0, 5));
            setSelectedVenue(null); // Keep location options visible but none selected by default
          }
        }
      })
      .catch(err => {
        if (isMounted) setIsDetectingLocation(false);
        console.warn('Silent location acquisition warning:', err);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Duolingo-style typeahead query buffer (e.g. typing 't' -> 'tr' -> 'tra' -> 'trav')
  const [typeaheadQuery, setTypeaheadQuery] = useState<string>('');

  // Subcategory instant expansion snippet directly beneath clicked category
  const [expandedCategoryForSub, setExpandedCategoryForSub] = useState<{
    catId: string;
    txId: string;
    selectedSubId?: string;
  } | null>(null);
  const mobileSnippetRef = useRef<HTMLDivElement>(null);
  const desktopSnippetRef = useRef<HTMLDivElement>(null);

  // Auto-scroll visible subcategory snippet into view when expanded
  useEffect(() => {
    if (!expandedCategoryForSub) return;
    const timer = setTimeout(() => {
      const visibleSnippet =
        mobileSnippetRef.current?.offsetParent !== null
          ? mobileSnippetRef.current
          : desktopSnippetRef.current;
      visibleSnippet?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
    return () => clearTimeout(timer);
  }, [expandedCategoryForSub]);

  // Close subcategory snippet only on direct outside taps (IGNORES mobile scroll drags & taps inside either mobile/desktop snippet)
  useEffect(() => {
    if (!expandedCategoryForSub) return;

    let startX = 0;
    let startY = 0;
    let hasPointerDown = false;
    let pointerDownInside = false;
    let isDragScroll = false;

    const isProtectedTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(
        el?.closest?.('[data-subcategory-snippet="true"], [data-category-card="true"]')
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      startX = e.clientX;
      startY = e.clientY;
      hasPointerDown = true;
      isDragScroll = false;
      pointerDownInside = isProtectedTarget(e.target);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!hasPointerDown) return;
      // If finger moved more than 8px, user is scrolling/dragging, NOT tapping outside!
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) {
        isDragScroll = true;
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!hasPointerDown || isDragScroll) {
        hasPointerDown = false;
        return;
      }
      const startedInside = pointerDownInside;
      hasPointerDown = false;
      pointerDownInside = false;

      if (startedInside || isProtectedTarget(e.target)) {
        return;
      }
      setExpandedCategoryForSub(null);
    };

    // Small delay so the opening tap's pointerup finishes before attaching outside-tap listener
    const timer = setTimeout(() => {
      document.addEventListener('pointerdown', handlePointerDown, true);
      document.addEventListener('pointermove', handlePointerMove, true);
      document.addEventListener('pointerup', handlePointerUp, true);
    }, 60);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointermove', handlePointerMove, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
    };
  }, [expandedCategoryForSub]);

  // Allow mouse-wheel vertical scrolling to scroll horizontal rails smoothly on desktop
  // Allow mouse-wheel vertical scrolling and click-to-drag horizontal scrolling on rails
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

  // Bottom Pop-up Toast note with Edit button (as requested by user)
  const [bottomToast, setBottomToast] = useState<{
    tx: Transaction;
    categoryName: string;
    amountStr: string;
  } | null>(null);

  // Cancellation & quick deletion confirmation modal for newly logged entry
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);

  useEffect(() => {
    if (initialDate) {
      setTxDate(initialDate);
      setShowOptionalDetails(true);
    }
  }, [initialDate]);

  // Auto-dismiss bottom toast after 4.5 seconds
  useEffect(() => {
    if (!bottomToast) return;
    const timer = setTimeout(() => {
      setBottomToast(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [bottomToast]);

  // Filter ONLY MAIN categories by Expense vs Income, and GUARANTEE Sort Later is #1
  const activeMainCategories: CategoryItem[] = useMemo(() => {
    if (txType === 'income') {
      const incGroup = categoryGroups.find(g => g.kind === 'income');
      if (incGroup) return incGroup.categories;
      return categoryGroups.flatMap(g => g.categories.filter(c => c.kind === 'income'));
    }

    // Expense mode
    const allExpenseCats = categoryGroups
      .filter(g => g.kind !== 'income')
      .flatMap(g => g.categories);

    let sortLater = allExpenseCats.find(c => c.isDefaultSortLater || c.id === 'cat-sort-later');
    if (!sortLater) {
      sortLater = {
        id: 'cat-sort-later',
        groupId: categoryGroups[0]?.id || 'grp-essentials',
        name: 'Sort Later',
        icon: 'Clock',
        color: '#f59e0b',
        kind: 'expense',
        isDefaultSortLater: true,
        subcategories: [],
      };
    }

    const others = allExpenseCats.filter(c => c.id !== sortLater?.id);
    return [sortLater, ...others];
  }, [categoryGroups, txType]);

  // Helper: Match category/subcategory name against the typed prefix/words
  const matchesTypeahead = (name: string, query: string): boolean => {
    if (!query) return false;
    const q = query.trim().toLowerCase();
    const n = name.toLowerCase();
    if (n.startsWith(q)) return true;
    const words = n.split(/[\s/&,-]+/);
    return words.some(w => w.startsWith(q));
  };

  // Helper: Highlight matching characters in name
  const renderHighlightedName = (name: string, query: string) => {
    if (!query) return name;
    const q = query.trim().toLowerCase();
    const lower = name.toLowerCase();
    let idx = lower.indexOf(q);
    if (idx === -1) {
      const words = name.split(/([\s/&,-]+)/);
      let cur = 0;
      for (const seg of words) {
        if (seg.toLowerCase().startsWith(q)) {
          idx = cur;
          break;
        }
        cur += seg.length;
      }
    }
    if (idx === -1) return name;
    return (
      <>
        {name.slice(0, idx)}
        <span className="font-black text-emerald-600 dark:text-emerald-400 underline underline-offset-2">
          {name.slice(idx, idx + q.length)}
        </span>
        {name.slice(idx + q.length)}
      </>
    );
  };

  // Matched categories for active typeahead buffer
  const matchedCategories = useMemo(() => {
    if (!typeaheadQuery) return [];
    return activeMainCategories.filter(c => matchesTypeahead(c.name, typeaheadQuery));
  }, [activeMainCategories, typeaheadQuery]);

  // Currently expanded category and matched subcategories
  const currentExpandedCat = useMemo(() => {
    if (!expandedCategoryForSub) return null;
    return activeMainCategories.find(c => c.id === expandedCategoryForSub.catId) || null;
  }, [expandedCategoryForSub, activeMainCategories]);

  const matchedSubcategories = useMemo(() => {
    if (!currentExpandedCat || !typeaheadQuery) return [];
    const subs = currentExpandedCat.subcategories || [];
    return subs.filter(s => matchesTypeahead(s.name, typeaheadQuery));
  }, [currentExpandedCat, typeaheadQuery]);

  // Tags sorted by custom order
  const sortedTags = useMemo(() => {
    return [...tags].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [tags]);

  // POS Keypad handler (collapses subcategory snippet on any tap)
  const handleDigit = (digit: number) => {
    setZeroWarning(false);
    if (expandedCategoryForSub) setExpandedCategoryForSub(null);
    setCents(prev => {
      if (prev >= 9999999) return prev;
      return prev * 10 + digit;
    });
  };

  const handleBackspace = () => {
    if (expandedCategoryForSub) setExpandedCategoryForSub(null);
    setCents(prev => Math.floor(prev / 10));
  };

  const handleClear = () => {
    if (expandedCategoryForSub) setExpandedCategoryForSub(null);
    setCents(0);
  };

  // Instant 1-click subcategory selection: assign subcategory and immediately close
  const handleSelectSubcategory = (subId: string) => {
    if (!expandedCategoryForSub) return;
    const cat = activeMainCategories.find(c => c.id === expandedCategoryForSub.catId);
    const sub = cat?.subcategories?.find(s => s.id === subId);

    // Look up transaction to check whether note is auto-managed
    const currentTx =
      transactions.find(t => t.id === expandedCategoryForSub.txId) ||
      (bottomToast?.tx.id === expandedCategoryForSub.txId ? bottomToast.tx : undefined);
    const prevSub = cat?.subcategories?.find(s => s.id === currentTx?.subcategoryId) || null;
    const shouldAutoName = currentTx
      ? isTransactionNoteAutoManaged({
          tx: currentTx,
          category: cat || null,
          subcategory: prevSub,
        })
      : true;
    const nextAutoNote = shouldAutoName
      ? resolveAutoTransactionNote({
          type: currentTx?.type || (txType === 'income' ? 'income' : 'expense'),
          location: currentTx?.location,
          category: cat || null,
          subcategory: sub || null,
        })
      : undefined;

    updateTransaction(expandedCategoryForSub.txId, {
      subcategoryId: subId,
      ...(shouldAutoName && nextAutoNote ? { note: nextAutoNote, isNoteCustom: false } : {}),
    });

    setBottomToast(prev => {
      if (!prev || prev.tx.id !== expandedCategoryForSub.txId) return prev;
      return {
        ...prev,
        categoryName: `${cat?.name || ''} › ${sub?.name || ''}`,
        tx: {
          ...prev.tx,
          subcategoryId: subId,
          ...(shouldAutoName && nextAutoNote ? { note: nextAutoNote, isNoteCustom: false } : {}),
        },
      };
    });

    setExpandedCategoryForSub(null);
    if (onSuccess) onSuccess();
  };

  const handleDismissSubcategories = () => {
    setExpandedCategoryForSub(null);
    setTypeaheadQuery('');
    if (onSuccess) onSuccess();
  };

  // Physical Keyboard Input Support: Duolingo-style Typeahead + Numpad
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (isCategoryManagerOpen || isTagModalOpen || isPersonModalOpen || isEditModalOpen || isCurrencyPickerOpen) {
        return;
      }

      // Enter key confirms selection when there is an active matching query
      if (e.key === 'Enter') {
        if (expandedCategoryForSub && matchedSubcategories.length > 0) {
          e.preventDefault();
          handleSelectSubcategory(matchedSubcategories[0].id);
          setTypeaheadQuery('');
          return;
        }

        if (matchedCategories.length > 0) {
          e.preventDefault();
          const chosen = matchedCategories[0];
          setTypeaheadQuery('');
          handleTapCategory(chosen);
          return;
        }
      }

      // Backspace: if typeahead has characters, pop the last character; else numpad backspace
      if (e.key === 'Backspace') {
        if (typeaheadQuery.length > 0) {
          e.preventDefault();
          setTypeaheadQuery(prev => prev.slice(0, -1));
          return;
        }
        e.preventDefault();
        handleBackspace();
        return;
      }

      // Delete key: clear typeahead query if any
      if (e.key === 'Delete') {
        if (typeaheadQuery.length > 0) {
          e.preventDefault();
          setTypeaheadQuery('');
          return;
        }
        e.preventDefault();
        handleBackspace();
        return;
      }

      // Escape: clears typeahead query first, or closes subcategory/clears numpad
      if (e.key === 'Escape') {
        e.preventDefault();
        if (typeaheadQuery.length > 0) {
          setTypeaheadQuery('');
          return;
        }
        if (expandedCategoryForSub) {
          setExpandedCategoryForSub(null);
          return;
        }
        handleClear();
        return;
      }

      // Digits 0-9: POS Terminal numpad input (clears letter search query)
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        if (typeaheadQuery.length > 0) {
          setTypeaheadQuery('');
        }
        handleDigit(parseInt(e.key, 10));
        return;
      }

      // 'c' or 'C': clear numpad (only when not in the middle of typing a word)
      if ((e.key === 'c' || e.key === 'C') && typeaheadQuery.length === 0) {
        e.preventDefault();
        handleClear();
        return;
      }

      // Letters a-z (and space if query already started): Duolingo Typeahead matching
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const char = e.key.toLowerCase();
        if ((char >= 'a' && char <= 'z') || (char === ' ' && typeaheadQuery.length > 0)) {
          e.preventDefault();
          const nextQ = typeaheadQuery + char;
          setTypeaheadQuery(nextQ);

          // 1. If Subcategory Snippet is open: match within subcategories
          if (expandedCategoryForSub && currentExpandedCat) {
            const subs = currentExpandedCat.subcategories || [];
            const nextSubMatches = subs.filter(s => matchesTypeahead(s.name, nextQ));
            if (nextSubMatches.length === 1) {
              // Exactly 1 subcategory matches! Auto-select immediately
              handleSelectSubcategory(nextSubMatches[0].id);
              setTypeaheadQuery('');
              return;
            }
            return;
          }

          // 2. Main Categories matching
          const nextMatches = activeMainCategories.filter(c => matchesTypeahead(c.name, nextQ));
          if (nextMatches.length === 1) {
            // Exactly 1 category matches! As user requested:
            // "when there's no other option, it gets sent automatically"
            const chosen = nextMatches[0];
            setTypeaheadQuery('');
            handleTapCategory(chosen);
            return;
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isCategoryManagerOpen,
    isTagModalOpen,
    isPersonModalOpen,
    isEditModalOpen,
    isCurrencyPickerOpen,
    expandedCategoryForSub,
    currentExpandedCat,
    activeMainCategories,
    matchedCategories,
    matchedSubcategories,
    typeaheadQuery,
    cents,
    selectedAccountId,
    accounts,
    activeTagIds,
    activeOwedPersonId,
    txDate,
    note,
    txType,
    selectedCurrency,
    mainCurrency,
    fxRate,
    fxSource,
    fxIsUnconfirmed,
    manualRateInput,
  ]);

  const posOriginalAmount = cents / 100;
  const isForeignCurrency = txType !== 'transfer' && selectedCurrency !== mainCurrency;
  const parsedManualRate = parseItalianNumber(manualRateInput);
  const hasManualRate = fxSource === 'manual' && parsedManualRate > 0;
  const effectiveFxRate = !isForeignCurrency
    ? 1
    : hasManualRate
    ? parsedManualRate
    : fxRate && fxRate > 0
    ? fxRate
    : 1;
  const effectiveRateUnconfirmed = isForeignCurrency
    ? hasManualRate
      ? false
      : fxRate && fxRate > 0
      ? fxIsUnconfirmed
      : true
    : false;
  const convertedMainAmount = isForeignCurrency
    ? Number((posOriginalAmount * effectiveFxRate).toFixed(2))
    : posOriginalAmount;

  // Instant 1-Tap Category Log Action
  const handleTapCategory = (category: CategoryItem) => {
    if (cents <= 0) {
      if (expandedCategoryForSub) {
        setExpandedCategoryForSub(null);
      }
      setZeroWarning(true);
      setTimeout(() => setZeroWarning(false), 1600);
      return;
    }

    const parentGroup = categoryGroups.find(g =>
      g.categories.some(c => c.id === category.id)
    );

    const targetAccount = selectedAccountId || accounts[0]?.id || '';
    const nowIso = new Date().toISOString();
    const generatedId = `tx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    const targetLocation = selectedVenue || undefined;
    const hasCustomNote = Boolean(note.trim());

    const defaultNote = resolveAutoTransactionNote({
      type: txType === 'income' ? 'income' : 'expense',
      location: targetLocation,
      category,
    });

    // Resolve active tags for this transaction
    const selectedTagObjects = tags.filter(t => activeTagIds.includes(t.id));
    const assignedTags = selectedTagObjects.map(t => t.name);

    const effectiveSource: RateSource = !isForeignCurrency
      ? 'auto'
      : hasManualRate
      ? 'manual'
      : fxRate && fxRate > 0
      ? fxSource
      : 'pending';

    const loggedTx: Transaction = {
      id: generatedId,
      type: txType === 'income' ? 'income' : 'expense',
      amount: convertedMainAmount,
      mainCurrency,
      ...(isForeignCurrency
        ? {
            originalAmount: posOriginalAmount,
            originalCurrency: selectedCurrency,
            exchangeRate: effectiveFxRate,
            rateSource: effectiveSource,
            isRateUnconfirmed: effectiveRateUnconfirmed,
          }
        : {}),
      accountId: targetAccount,
      categoryId: category.id,
      groupId: parentGroup?.id,
      occasionGroupId: selectedTagObjects[0]?.id || undefined, // legacy bridge
      tags: assignedTags.length > 0 ? assignedTags : undefined,
      note: note.trim() || defaultNote,
      isNoteCustom: hasCustomNote,
      date: txDate,
      owedByPersonId: activeOwedPersonId || undefined,
      owedAmount: activeOwedPersonId ? convertedMainAmount : undefined,
      ...(activeOwedPersonId && isForeignCurrency
        ? { originalOwedAmount: posOriginalAmount }
        : {}),
      isSettled: false,
      location: targetLocation,
      createdAt: nowIso,
    };

    addTransaction(loggedTx);

    // Expand subcategory snippet directly beneath the clicked category card if it has subcategories
    const hasSubcategories = Boolean(category.subcategories && category.subcategories.length > 0);
    if (hasSubcategories) {
      setExpandedCategoryForSub({
        catId: category.id,
        txId: generatedId,
      });
    } else {
      setExpandedCategoryForSub(null);
    }

    // Show small bottom pop up note with Edit button
    setBottomToast({
      tx: loggedTx,
      categoryName: category.name,
      amountStr: isForeignCurrency
        ? `${formatCurrency(convertedMainAmount)} (${formatCurrency(posOriginalAmount, selectedCurrency)})`
        : formatCurrency(convertedMainAmount),
    });

    // Reset temporary per-transaction states
    setActiveOwedPersonId(null);
    setCents(0);
    setNote('');
    setShowOptionalDetails(false);
    setSelectedCurrency(mainCurrency);
    setIsEditingRate(false);
    setManualRateInput('');

    // Only close modal immediately if there are NO subcategories to choose from.
    // If subcategories exist, the snippet remains open so the user can select one or choose Keep General.
    if (!hasSubcategories && onSuccess) {
      onSuccess();
    }
  };

  // Instant 1-Tap Transfer Action
  const handleTapDestinationAccount = (toAccountId: string) => {
    if (cents <= 0) {
      setZeroWarning(true);
      setTimeout(() => setZeroWarning(false), 1600);
      return;
    }

    if (toAccountId === selectedAccountId) {
      return;
    }

    const parsedRecv = showTransferDiff && transferReceivedStr.trim()
      ? parseItalianNumber(transferReceivedStr)
      : undefined;
    const validRecv = parsedRecv !== undefined && parsedRecv > 0 ? parsedRecv : undefined;
    const convDiff =
      validRecv !== undefined && Math.abs(posOriginalAmount - validRecv) > 0.0001
        ? Number((posOriginalAmount - validRecv).toFixed(2))
        : undefined;

    const hasCustomNote = Boolean(note.trim());
    transferFunds({
      fromAccountId: selectedAccountId,
      toAccountId,
      amount: posOriginalAmount,
      receivedAmount: validRecv,
      conversionDifference: convDiff,
      note: note.trim() || 'Transfer',
      isNoteCustom: hasCustomNote,
      date: txDate,
    });

    setCents(0);
    setNote('');
    setShowOptionalDetails(false);
    setShowTransferDiff(false);
    setTransferReceivedStr('');

    if (onSuccess) onSuccess();
  };

  const formattedPosDisplay = (cents / 100).toLocaleString('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  // =========================================================================
  // SUB-RENDER COMPONENTS
  // =========================================================================

  // 1. Mode Switcher + Mobile Settings Button
  const renderModeSwitcher = (layoutVariant: 'mobile' | 'desktop') => {
    const scopeId = `${isModal ? 'modal' : 'inline'}-${layoutVariant}`;
    return (
      <div className="flex items-center justify-between pb-1 border-b border-zinc-100 dark:border-zinc-800">
        <LayoutGroup id={`quicklog-mode-${scopeId}`}>
          <div className="relative flex items-center p-0.5 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl select-none">
            {(['expense', 'income', 'transfer'] as TransactionType[]).map(type => {
              const isActive = txType === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    setTxType(type);
                    setZeroWarning(false);
                    if (expandedCategoryForSub) setExpandedCategoryForSub(null);
                  }}
                  className={`relative z-10 px-3 py-1.5 text-xs font-semibold rounded-lg capitalize active:scale-95 transition-transform duration-150 select-none cursor-pointer ${
                    isActive
                      ? 'text-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId={`quicklog-type-pill-${scopeId}`}
                      transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                      className={`absolute inset-0 rounded-lg -z-10 shadow-xs ${
                        type === 'expense'
                          ? 'bg-zinc-950 dark:bg-zinc-100'
                          : type === 'income'
                          ? 'bg-emerald-600 dark:bg-emerald-500'
                          : 'bg-indigo-600 dark:bg-indigo-500'
                      }`}
                    />
                  )}
                  <span className="relative z-10">{type}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        <div className="flex items-center gap-1.5">
          {openSettings && (
            <button
              type="button"
              onClick={() => openSettings('overview')}
              className="sm:hidden p-1.5 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-xl transition-colors"
              title="Settings & Customization"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  };

  // 2. Multi-Select Tags Rail + Someone Owes Me Rail (Consistent Side Edit Buttons)
  const renderTagsSection = (layoutVariant: 'mobile' | 'desktop') => {
    if (txType !== 'expense') return null;
    const scopeId = `${isModal ? 'modal' : 'inline'}-${layoutVariant}`;

    return (
      <div className="space-y-1.5 py-0.5 min-w-0 max-w-full">
        {/* Tags Rail */}
        <div className="flex items-center gap-1.5 text-xs min-w-0 max-w-full">
          <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300 flex items-center gap-1 shrink-0 select-none">
            <TagIcon className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
            <span>Tags:</span>
          </span>

          <LayoutGroup id={`quicklog-tags-${scopeId}`}>
            <div
              onWheel={handleHorizontalWheel}
              onPointerDown={handleRailPointerDown}
              onClickCapture={handleRailClickCapture}
              className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-1.5 -my-1 -mx-1 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
            >
              {sortedTags.map(tag => {
                const isSelected = activeTagIds.includes(tag.id);
                const isPinned = !!tag.isPinnedAlwaysActive;
                return (
                  <motion.button
                    key={tag.id}
                    layout="position"
                    whileTap={{ scale: 0.93 }}
                    transition={{ type: 'spring', stiffness: 480, damping: 30, mass: 0.72 }}
                    type="button"
                    onClick={() => toggleSessionTag(tag.id)}
                    aria-pressed={isSelected}
                    className={`relative cursor-pointer px-2.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors duration-150 flex items-center shrink-0 select-none ${
                      isSelected
                        ? 'text-white bg-indigo-600 dark:bg-indigo-500 border border-indigo-600 dark:border-indigo-500 shadow-xs ring-2 ring-indigo-300/80 dark:ring-indigo-700/80'
                        : isPinned
                        ? 'bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-900 dark:text-indigo-300 border border-indigo-200/90 dark:border-indigo-800/70 shadow-2xs'
                        : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 border border-zinc-200/90 dark:border-zinc-700/80 shadow-2xs'
                    }`}
                    title={
                      isPinned
                        ? 'Pinned default tag · Tap to toggle'
                        : 'Tap to toggle multi-select'
                    }
                  >
                    <span className="relative z-10 flex items-center">
                      <span className="flex items-center gap-1">
                        {isPinned && (
                          <Pin
                            className={`w-2.5 h-2.5 rotate-45 shrink-0 transition-colors duration-150 ${
                              isSelected ? 'text-indigo-100' : 'text-indigo-500 dark:text-indigo-400'
                            }`}
                          />
                        )}
                        <span>{tag.emoji || '🏷️'}</span>
                        <span>#{tag.name}</span>
                      </span>
                      <AnimatePresence initial={false}>
                        {isSelected && (
                          <motion.span
                            key="check-badge"
                            initial={{ width: 0, opacity: 0, scale: 0.4, marginLeft: 0 }}
                            animate={{ width: 'auto', opacity: 1, scale: 1, marginLeft: 5 }}
                            exit={{ width: 0, opacity: 0, scale: 0.4, marginLeft: 0 }}
                            transition={{ type: 'spring', stiffness: 520, damping: 32, mass: 0.65 }}
                            className="inline-flex items-center justify-center overflow-hidden shrink-0"
                          >
                            <span className="inline-flex items-center justify-center text-[9px] bg-indigo-700/90 dark:bg-indigo-600 px-1 py-0.2 rounded font-mono whitespace-nowrap">
                              ✓
                            </span>
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>
                  </motion.button>
                );
              })}

              {sortedTags.length === 0 && (
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 italic px-1 whitespace-nowrap">
                  No tags yet
                </span>
              )}
            </div>
          </LayoutGroup>

          <motion.button
            whileTap={{ scale: 0.93 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            type="button"
            onClick={() => setIsTagModalOpen(true)}
            className="p-1.5 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-800 hover:border-indigo-600 dark:hover:border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
            title="Edit, reorder, or add tags"
            aria-label="Edit tags"
          >
            <Sliders className="w-3.5 h-3.5" />
          </motion.button>
        </div>

        {/* Someone Owes Me Rail */}
        <div className="flex items-center gap-1.5 text-xs min-w-0 max-w-full">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-300 flex items-center gap-1 shrink-0 select-none">
            <Users className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
            <span>Owed:</span>
          </span>

          <LayoutGroup id={`quicklog-owed-${scopeId}`}>
            <div
              onWheel={handleHorizontalWheel}
              onPointerDown={handleRailPointerDown}
              onClickCapture={handleRailClickCapture}
              className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-1.5 -my-1 -mx-1 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
            >
              {people.map(person => {
                const isActive = activeOwedPersonId === person.id;
                return (
                  <motion.button
                    key={person.id}
                    layout="position"
                    whileTap={{ scale: 0.93 }}
                    transition={{ type: 'spring', stiffness: 480, damping: 30, mass: 0.72 }}
                    type="button"
                    onClick={() =>
                      setActiveOwedPersonId(prev => (prev === person.id ? null : person.id))
                    }
                    aria-pressed={isActive}
                    className={`relative cursor-pointer px-2.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors duration-150 flex items-center shrink-0 select-none ${
                      isActive
                        ? 'text-white bg-amber-500 dark:bg-amber-600 border border-amber-500 dark:border-amber-600 shadow-xs ring-2 ring-amber-300/80 dark:ring-amber-700/80'
                        : 'bg-amber-50/60 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-900 dark:text-amber-300 border border-amber-200/90 dark:border-amber-800/60 shadow-2xs'
                    }`}
                    title="Tap to mark owed"
                  >
                    <span className="relative z-10 flex items-center">
                      <span>{person.name}</span>
                      <AnimatePresence initial={false}>
                        {isActive && (
                          <motion.span
                            key="owed-check-badge"
                            initial={{ width: 0, opacity: 0, scale: 0.4, marginLeft: 0 }}
                            animate={{ width: 'auto', opacity: 1, scale: 1, marginLeft: 5 }}
                            exit={{ width: 0, opacity: 0, scale: 0.4, marginLeft: 0 }}
                            transition={{ type: 'spring', stiffness: 520, damping: 32, mass: 0.65 }}
                            className="inline-flex items-center justify-center overflow-hidden shrink-0"
                          >
                            <span className="inline-flex items-center justify-center text-[9px] bg-amber-600 dark:bg-amber-500 px-1 py-0.2 rounded font-mono whitespace-nowrap">
                              ✓
                            </span>
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>
                  </motion.button>
                );
              })}

              {people.length === 0 && (
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 italic px-1 whitespace-nowrap">
                  No people yet
                </span>
              )}
            </div>
          </LayoutGroup>

          <motion.button
            whileTap={{ scale: 0.93 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
            type="button"
            onClick={() => setIsPersonModalOpen(true)}
            className="p-1.5 rounded-xl border border-dashed border-amber-300 dark:border-amber-800 hover:border-amber-600 dark:hover:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/50 text-amber-800 dark:text-amber-300 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
            title="Edit, reorder, or add people"
            aria-label="Edit people"
          >
            <Sliders className="w-3.5 h-3.5" />
          </motion.button>
        </div>
      </div>
    );
  };

  // 3. Paid With / Received In Account
  const renderAccountSelector = (layoutVariant: 'mobile' | 'desktop') => {
    const scopeId = `${isModal ? 'modal' : 'inline'}-${layoutVariant}`;
    return (
      <div className="flex items-center gap-1.5 text-xs min-w-0 max-w-full">
        <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 shrink-0 select-none">
          {txType === 'income' ? 'RECEIVED IN:' : 'PAID WITH:'}
        </span>
        <LayoutGroup id={`quicklog-account-${scopeId}`}>
          <div
            onWheel={handleHorizontalWheel}
            onPointerDown={handleRailPointerDown}
            onClickCapture={handleRailClickCapture}
            className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-1.5 -my-1 -mx-1 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
          >
            <div className="flex gap-1.5 items-center shrink-0 relative">
              {accounts
                .filter(a => !a.isArchived)
                .map(acc => {
                  const isSelected = selectedAccountId === acc.id;
                  const AccIcon = getIcon(acc.icon);
                  const iconOnDarkBg = isSelected
                    ? resolvedTheme === 'light'
                    : resolvedTheme === 'dark';
                  const iconColor = resolveAccountColor(acc, iconOnDarkBg);

                  return (
                    <motion.button
                      key={acc.id}
                      layout="position"
                      whileTap={{ scale: 0.94 }}
                      transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                      type="button"
                      onClick={() => setSelectedAccountId(acc.id)}
                      className={`relative cursor-pointer px-2.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors shrink-0 select-none ${
                        isSelected
                          ? 'text-white dark:text-zinc-950 border border-transparent'
                          : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300'
                      }`}
                      title={
                        acc.isDefault
                          ? 'Default Account (Pinned) · Tap to select'
                          : 'Tap to select account'
                      }
                    >
                      {isSelected && (
                        <motion.div
                          layoutId={`quicklog-account-pill-${scopeId}`}
                          transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
                          className="absolute inset-0 rounded-xl bg-zinc-950 dark:bg-zinc-100 z-0 shadow-xs pointer-events-none"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1.5">
                        {acc.isDefault && (
                          <Pin className={`w-2.5 h-2.5 rotate-45 shrink-0 ${isSelected ? 'text-amber-400 dark:text-amber-600' : 'text-amber-500'}`} />
                        )}
                        <AccIcon
                          className="w-3.5 h-3.5 shrink-0 transition-colors"
                          style={{ color: iconColor }}
                        />
                        <span>{acc.name}</span>
                      </span>
                    </motion.button>
                  );
                })}
            </div>
          </div>
        </LayoutGroup>
      </div>
    );
  };

  // 4. POS Terminal Display (with clickable Currency Selector & Historical FX preview)
  const renderAmountDisplay = () => {
    const activeSymbol = txType === 'transfer' ? mainCurrencySymbol : getCurrencySymbol(selectedCurrency);
    const parsedRecv = transferReceivedStr.trim() ? parseItalianNumber(transferReceivedStr) : posOriginalAmount;
    const transferDiff = posOriginalAmount > 0 ? posOriginalAmount - parsedRecv : 0;

    return (
      <div
        className={`rounded-2xl py-2 px-3 sm:py-2.5 sm:px-3.5 text-center select-none shadow-2xs relative transition-all space-y-1.5 ${
          zeroWarning
            ? 'bg-red-50 dark:bg-red-950/40 border-2 border-red-300 dark:border-red-800 animate-pulse'
            : 'bg-zinc-50 dark:bg-zinc-950/80 border border-zinc-200/90 dark:border-zinc-800'
        }`}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={zeroWarning ? 'zero-warn' : txType}
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 30 }}
            className="text-[9px] sm:text-[10px] font-mono uppercase tracking-wider text-zinc-400 dark:text-zinc-500 block"
          >
            {zeroWarning
              ? '⚠️ Please enter amount first'
              : txType === 'expense'
              ? 'Expense'
              : txType === 'income'
              ? 'Income'
              : 'Transfer'}
          </motion.span>
        </AnimatePresence>

        <div className="relative flex items-center justify-center">
          <div className="text-2xl sm:text-4xl font-mono font-bold tracking-tight text-zinc-950 dark:text-white tabular-nums flex items-center justify-center gap-1.5">
            <span>{formattedPosDisplay}</span>
            {txType !== 'transfer' ? (
              <button
                type="button"
                onClick={() => setIsCurrencyPickerOpen(true)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl border text-base sm:text-xl font-semibold transition-colors cursor-pointer min-h-[36px] ${
                  isForeignCurrency
                    ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-xs'
                    : 'bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'
                }`}
                title="Change transaction currency"
                aria-label="Change transaction currency"
              >
                <span>{activeSymbol}</span>
                {isForeignCurrency && activeSymbol !== selectedCurrency && (
                  <span className="text-[10px] font-mono opacity-80">{selectedCurrency}</span>
                )}
                <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              </button>
            ) : (
              <span className="text-lg sm:text-2xl font-semibold text-zinc-400 dark:text-zinc-500">
                {activeSymbol}
              </span>
            )}
          </div>

          {cents > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="absolute right-0 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg px-2 py-1 shadow-xs transition-colors cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {/* Foreign Currency Conversion Strip */}
        {isForeignCurrency && (
          <div className="pt-1.5 border-t border-zinc-200/80 dark:border-zinc-800 text-[11px] space-y-1.5 text-left">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                {fxLoading ? (
                  <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 font-mono">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Fetching {txDate} rate...</span>
                  </span>
                ) : (
                  <span className="font-mono text-zinc-600 dark:text-zinc-300 truncate">
                    1 {selectedCurrency} = <strong>{formatExchangeRate(effectiveFxRate)}</strong> {mainCurrency}
                    {cents > 0 && (
                      <span className="text-zinc-950 dark:text-white font-bold ml-1.5">
                        ≈ {formatCurrency(convertedMainAmount)}
                      </span>
                    )}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (!isEditingRate && !manualRateInput) {
                      setManualRateInput(numberToInputString(effectiveFxRate, true, 6));
                    }
                    setIsEditingRate(prev => !prev);
                  }}
                  className="px-2 py-0.5 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                  title="Edit exchange rate manually"
                >
                  <Edit2 className="w-2.5 h-2.5" />
                  <span>{isEditingRate ? 'Done' : 'Rate'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFxSource('auto');
                    setIsEditingRate(false);
                    setFxRefreshKey(k => k + 1);
                  }}
                  className="p-1 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                  title={`Refresh rate for ${txDate}`}
                >
                  <RefreshCw className={`w-3 h-3 ${fxLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCurrency(mainCurrency)}
                  className="px-1.5 py-0.5 rounded-lg text-[10px] font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                  title={`Reset to ${mainCurrency}`}
                >
                  Reset
                </button>
              </div>
            </div>

            {isEditingRate && (
              <div className="flex items-center gap-2 bg-white dark:bg-zinc-900 p-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700">
                <span className="text-[10px] font-mono text-zinc-500 shrink-0 pl-1">
                  1 {selectedCurrency} =
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={manualRateInput}
                  onChange={e => {
                    const cleaned = normalizeDecimalInput(e.target.value, 6);
                    setManualRateInput(cleaned);
                    setFxSource('manual');
                  }}
                  placeholder="0,5113"
                  className="flex-1 min-w-0 px-2 py-1 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg font-mono text-xs font-bold text-zinc-950 dark:text-white focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                />
                <span className="text-[10px] font-mono text-zinc-500 shrink-0 pr-1">
                  {mainCurrency}
                </span>
              </div>
            )}

            {!fxLoading && effectiveRateUnconfirmed && (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-amber-900 dark:text-amber-300 text-[10px] font-medium">
                <AlertTriangle className="w-3 h-3 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  {fxRate && fxRate > 0
                    ? 'Using cached fallback rate · Unconfirmed (editable later)'
                    : 'Rate unavailable · Enter manual rate or save unconfirmed (1:1 fallback)'}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Transfer Optional Conversion Difference / Fee Strip */}
        {txType === 'transfer' && cents > 0 && (
          <div className="pt-1.5 border-t border-zinc-200/80 dark:border-zinc-800 text-[11px] text-left space-y-1.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  if (!showTransferDiff) {
                    setTransferReceivedStr(numberToInputString(posOriginalAmount));
                  } else {
                    setTransferReceivedStr('');
                  }
                  setShowTransferDiff(prev => !prev);
                }}
                className="text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {showTransferDiff ? '− Exact match (no fee/diff)' : '+ Different received amount / FX fee'}
              </button>
              {showTransferDiff && Math.abs(transferDiff) > 0.0001 && (
                <span className="font-mono text-[10.5px] font-semibold text-amber-700 dark:text-amber-400">
                  Diff: {formatCurrency(transferDiff)}
                </span>
              )}
            </div>

            {showTransferDiff && (
              <div className="flex items-center gap-2 bg-white dark:bg-zinc-900 p-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700">
                <span className="text-[10px] font-semibold text-zinc-500 shrink-0 pl-1">
                  Received ({mainCurrencySymbol}):
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={transferReceivedStr}
                  onChange={e => setTransferReceivedStr(normalizeDecimalInput(e.target.value))}
                  placeholder="0,00"
                  className="flex-1 min-w-0 px-2 py-1 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg font-mono text-xs font-bold text-zinc-950 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // 4b. Nearby Venue Auto-Suggestion & 1-Tap Switcher
  const renderNearbyVenues = () => {
    if (txType === 'transfer') return null;
    if (!isDetectingLocation && nearbyVenues.length === 0 && !selectedVenue) return null;

    return (
      <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-1.5 -my-1 -mx-1 scrollbar-none text-xs min-w-0 max-w-full">
        <div
          className="flex items-center gap-1 text-zinc-500 dark:text-zinc-400 shrink-0 select-none cursor-help"
          title="Nearby stores & venues detected via your device GPS"
        >
          <MapPin className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          <span className="text-[10px] uppercase font-bold tracking-wider">Nearby:</span>
        </div>

        {isDetectingLocation && nearbyVenues.length === 0 && (
          <span className="text-[11px] text-zinc-400 dark:text-zinc-500 italic shrink-0 flex items-center gap-1">
            <Loader2 className="w-2.5 h-2.5 animate-spin" /> Detecting venue...
          </span>
        )}

        <LayoutGroup id="quicklog-nearby-venues">
          <div className="flex items-center gap-1.5">
            {nearbyVenues.map(venue => {
              const isSelected = selectedVenue?.name === venue.name;
              return (
                <motion.button
                  key={venue.placeId || venue.name}
                  layout="position"
                  whileTap={{ scale: 0.93 }}
                  transition={{ type: 'spring', stiffness: 480, damping: 30, mass: 0.72 }}
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      setSelectedVenue(null);
                    } else {
                      setSelectedVenue(venue);
                    }
                  }}
                  className={`px-2.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors duration-150 flex items-center shrink-0 cursor-pointer select-none ${
                    isSelected
                      ? 'bg-sky-500 dark:bg-sky-600 text-white shadow-xs ring-2 ring-sky-300 dark:ring-sky-700'
                      : 'bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-900 dark:text-sky-300 border border-sky-200/90 dark:border-sky-800/60 shadow-2xs'
                  }`}
                  title={`Tap to ${isSelected ? 'unselect' : 'select'} ${venue.name}`}
                >
                  <span>{venue.name}</span>
                  <AnimatePresence initial={false}>
                    {isSelected && (
                      <motion.span
                        key="venue-check"
                        initial={{ width: 0, opacity: 0, scale: 0.4, marginLeft: 0 }}
                        animate={{ width: 'auto', opacity: 1, scale: 1, marginLeft: 4 }}
                        exit={{ width: 0, opacity: 0, scale: 0.4, marginLeft: 0 }}
                        transition={{ type: 'spring', stiffness: 520, damping: 32, mass: 0.65 }}
                        className="inline-flex items-center justify-center overflow-hidden shrink-0"
                      >
                        <Check className="w-3 h-3 text-white stroke-[2.5]" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>
              );
            })}
          </div>
        </LayoutGroup>

        {selectedVenue && (
          <motion.button
            whileTap={{ scale: 0.9 }}
            type="button"
            onClick={() => setSelectedVenue(null)}
            className="px-1.5 py-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 text-[10px] rounded-lg shrink-0 cursor-pointer"
            title="Clear venue"
          >
            ✕
          </motion.button>
        )}
      </div>
    );
  };

  // 5. POS Keypad (1 - 9, C, 0, ⌫)
  const renderKeypad = () => (
    <div className="grid grid-cols-3 gap-1 sm:gap-1.5 select-none">
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
        <motion.button
          key={num}
          type="button"
          whileTap={{ scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 500, damping: 25 }}
          onClick={() => handleDigit(num)}
          className="h-9 sm:h-11 md:h-12 bg-zinc-100 dark:bg-zinc-800/90 hover:bg-zinc-200 dark:hover:bg-zinc-700 active:bg-zinc-300 dark:active:bg-zinc-600 font-mono text-lg sm:text-2xl font-bold text-zinc-950 dark:text-white rounded-xl sm:rounded-2xl flex items-center justify-center focus:outline-none shadow-2xs border border-transparent dark:border-zinc-700/40 cursor-pointer"
        >
          {num}
        </motion.button>
      ))}
      {/* Row 4: C, 0, Backspace */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        transition={{ type: 'spring', stiffness: 500, damping: 25 }}
        onClick={handleClear}
        className="h-9 sm:h-11 md:h-12 bg-zinc-100 dark:bg-zinc-800/90 hover:bg-zinc-200 dark:hover:bg-zinc-700 active:bg-zinc-300 dark:active:bg-zinc-600 text-zinc-500 dark:text-zinc-400 font-bold text-xs sm:text-base rounded-xl sm:rounded-2xl flex items-center justify-center focus:outline-none shadow-2xs border border-transparent dark:border-zinc-700/40 cursor-pointer"
      >
        C
      </motion.button>
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        transition={{ type: 'spring', stiffness: 500, damping: 25 }}
        onClick={() => handleDigit(0)}
        className="h-9 sm:h-11 md:h-12 bg-zinc-100 dark:bg-zinc-800/90 hover:bg-zinc-200 dark:hover:bg-zinc-700 active:bg-zinc-300 dark:active:bg-zinc-600 font-mono text-lg sm:text-2xl font-bold text-zinc-950 dark:text-white rounded-xl sm:rounded-2xl flex items-center justify-center focus:outline-none shadow-2xs border border-transparent dark:border-zinc-700/40 cursor-pointer"
      >
        0
      </motion.button>
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        transition={{ type: 'spring', stiffness: 500, damping: 25 }}
        onClick={handleBackspace}
        className="h-9 sm:h-11 md:h-12 bg-zinc-100 dark:bg-zinc-800/90 hover:bg-zinc-200 dark:hover:bg-zinc-700 active:bg-zinc-300 dark:active:bg-zinc-600 text-zinc-700 dark:text-zinc-300 rounded-xl sm:rounded-2xl flex items-center justify-center focus:outline-none shadow-2xs border border-transparent dark:border-zinc-700/40 cursor-pointer"
        aria-label="Backspace"
      >
        ⌫
      </motion.button>
    </div>
  );

  // 6. Main Categories or Destination Accounts Grid (Tap to log)
  const renderCategories = (layoutVariant: 'mobile' | 'desktop') => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between px-1">
        <span className="text-[10px] uppercase font-bold text-zinc-500 dark:text-zinc-400 tracking-wider">
          {txType === 'transfer'
            ? 'Transfer To (Tap account to send)'
            : 'Category (Tap category to log)'}
        </span>

        {txType !== 'transfer' && (
          <button
            type="button"
            onClick={() => {
              if (openSettings) {
                openSettings('categories');
              } else {
                setIsCategoryManagerOpen(true);
              }
            }}
            className="hidden sm:flex px-2.5 py-1 rounded-xl text-xs font-semibold border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-zinc-900 dark:hover:border-zinc-300 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition-all items-center gap-1 shadow-2xs"
            title="Manage categories & subcategories"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Manage Categories</span>
          </button>
        )}
      </div>

      {/* Duolingo Typeahead Query Banner */}
      <AnimatePresence initial={false}>
        {typeaheadQuery && (
          <motion.div
            key="typeahead-query-banner"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: EASE_SETTLE }}
            className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-medium shadow-xs select-none"
          >
            <div className="flex items-center gap-2 truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 dark:bg-emerald-600 shrink-0" />
              <span className="truncate">
                Filtering: <strong className="font-mono font-bold tracking-wide">"{typeaheadQuery}"</strong>
              </span>
              <span className="text-[11px] opacity-75 shrink-0 tabular-nums">
                ({matchedCategories.length} {matchedCategories.length === 1 ? 'match · Enter to log' : 'matches'})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTypeaheadQuery('')}
              className="inline-flex items-center gap-1 text-[11px] opacity-75 hover:opacity-100 px-1.5 py-0.5 rounded-lg cursor-pointer shrink-0 transition-opacity"
              title="Cancel filtering"
            >
              <span>Clear</span>
              <kbd className="px-1 py-0.2 rounded bg-white/15 dark:bg-zinc-950/15 font-mono text-[10px]">Esc</kbd>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {txType === 'transfer' ? (
        <LayoutGroup id={`quicklog-transfer-accounts-${isModal ? 'modal' : 'inline'}-${layoutVariant}`}>
          <div className="grid grid-cols-3 md:grid-cols-2 lg:grid-cols-3 gap-1.5 sm:gap-2 lg:gap-2.5 max-h-[440px] overflow-y-auto p-1.5 -m-1">
            {accounts
              .filter(a => !a.isArchived && a.id !== selectedAccountId)
              .map(acc => {
                const Icon = getIcon(acc.icon, Landmark);
                return (
                  <motion.button
                    key={acc.id}
                    layout="position"
                    whileTap={{ scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                    type="button"
                    onClick={() => handleTapDestinationAccount(acc.id)}
                    className="px-2 py-1.5 sm:px-3 sm:py-2.5 rounded-xl sm:rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30 hover:bg-indigo-600 hover:text-white text-indigo-950 dark:text-indigo-200 text-left transition-colors shadow-2xs group flex items-center gap-1.5 sm:gap-2.5 select-none min-h-[44px] sm:min-h-[50px] cursor-pointer"
                    title={`Transfer to ${acc.name}`}
                  >
                    <div className="w-6.5 h-6.5 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 group-hover:bg-indigo-700 group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                      <Icon
                        className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 group-hover:!text-white transition-colors"
                        style={{ color: resolveAccountColor(acc, resolvedTheme === 'dark') }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10.5px] sm:text-[13px] font-bold leading-tight line-clamp-1">{acc.name}</div>
                      <div className="text-[9px] uppercase font-mono opacity-60">
                        Send
                      </div>
                    </div>
                  </motion.button>
                );
              })}
          </div>
        </LayoutGroup>
      ) : (
        /* Main Categories Grid: Instant 1-Tap Commit + Inline Subcategory Expansion directly beneath clicked card */
        <LayoutGroup id={`quicklog-categories-${isModal ? 'modal' : 'inline'}-${layoutVariant}`}>
          <div className="grid grid-cols-3 md:grid-cols-2 lg:grid-cols-3 gap-1.5 sm:gap-2 lg:gap-2.5 max-h-[440px] overflow-y-auto p-1.5 -m-1">
            {activeMainCategories.map(cat => {
              const Icon = getIcon(cat.icon);
              const isSortLater = cat.isDefaultSortLater || cat.id === 'cat-sort-later';
              const isExpanded = expandedCategoryForSub?.catId === cat.id;
              const subcategories = cat.subcategories || [];

              // Duolingo-style Typeahead Highlight
              const isMatched = typeaheadQuery.length > 0 && matchedCategories.some(m => m.id === cat.id);
              const isDimmed = typeaheadQuery.length > 0 && !isMatched;

              return (
                <React.Fragment key={cat.id}>
                  <motion.button
                    layout="position"
                    whileTap={{ scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                    type="button"
                    data-category-card="true"
                    onClick={() => {
                      setTypeaheadQuery('');
                      handleTapCategory(cat);
                    }}
                    className={`px-2 py-1.5 sm:px-3 sm:py-2.5 rounded-xl sm:rounded-2xl border text-left flex items-center gap-1.5 sm:gap-2.5 transition-colors select-none shadow-2xs group relative min-h-[44px] sm:min-h-[50px] cursor-pointer ${
                      isMatched
                        ? 'border-emerald-500 dark:border-emerald-400 ring-2 ring-emerald-400/90 dark:ring-emerald-500/90 bg-emerald-50/90 dark:bg-emerald-950/60 text-emerald-950 dark:text-emerald-100 shadow-md scale-[1.03]'
                        : isDimmed
                        ? 'opacity-25 grayscale-[50%] scale-[0.98]'
                        : isExpanded
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200 ring-2 ring-emerald-400 dark:ring-emerald-600'
                        : isSortLater
                        ? 'border-amber-400 dark:border-amber-500/80 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-950 dark:text-amber-200 font-bold ring-1 ring-amber-300 dark:ring-amber-700/60'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 hover:border-zinc-300 dark:hover:border-zinc-600 text-zinc-800 dark:text-zinc-200'
                    }`}
                    title={isSortLater ? 'Log to Sort Later' : `Log to ${cat.name}`}
                  >
                    <div
                      className={`w-6.5 h-6.5 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        isMatched || isExpanded
                          ? 'bg-emerald-500 text-white'
                          : isSortLater
                          ? 'bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-300 group-hover:bg-amber-300 dark:group-hover:bg-amber-800'
                          : 'bg-zinc-100 dark:bg-zinc-700/60 text-zinc-700 dark:text-zinc-300 group-hover:bg-zinc-200 dark:group-hover:bg-zinc-600'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    </div>
                    <span className="text-[10.5px] sm:text-xs font-semibold leading-[1.15] flex-1 break-words line-clamp-2">
                      {renderHighlightedName(cat.name, typeaheadQuery)}
                      {subcategories.length > 0 && (
                        <span className="block text-[9px] font-normal text-zinc-400 dark:text-zinc-500 mt-0.5">
                          {subcategories.length} {subcategories.length === 1 ? 'subcat' : 'subcats'}
                        </span>
                      )}
                    </span>
                  </motion.button>

                {/* Subcategory Snippet: Expands directly beneath clicked category card */}
                <AnimatePresence initial={false}>
                  {isExpanded && subcategories.length > 0 && (
                    <motion.div
                      key={`subcat-snippet-${cat.id}`}
                      ref={layoutVariant === 'mobile' ? mobileSnippetRef : desktopSnippetRef}
                      data-subcategory-snippet="true"
                      initial={{ opacity: 0, y: -4, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.98 }}
                      transition={{ duration: 0.15, ease: EASE_SETTLE }}
                      className="col-span-full my-2 p-3 sm:p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-lg border border-zinc-200 dark:border-zinc-700 ring-2 ring-emerald-500/20 dark:ring-emerald-500/30 z-20"
                    >
                    <div className="flex items-center justify-between mb-2.5 px-0.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                        <span>
                          Select Subcategory for <strong className="text-zinc-950 dark:text-white font-bold">{cat.name}</strong>:
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleDismissSubcategories}
                          className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white px-2.5 py-1 rounded-xl bg-zinc-200/70 dark:bg-zinc-700/70 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors flex items-center gap-1 cursor-pointer"
                          title="Keep movement categorized under general main category"
                        >
                          <span>Keep General</span>
                          <Check className="w-3 h-3 text-emerald-500" />
                        </button>
                        <button
                          type="button"
                          onClick={handleDismissSubcategories}
                          className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-200/50 dark:hover:bg-zinc-700/50 transition-colors cursor-pointer"
                          title="Close"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {subcategories.map(sub => {
                        const isSelected = expandedCategoryForSub.selectedSubId === sub.id;
                        const isSubMatched = typeaheadQuery.length > 0 && matchedSubcategories.some(s => s.id === sub.id);
                        const isSubDimmed = typeaheadQuery.length > 0 && !isSubMatched;

                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => {
                              setTypeaheadQuery('');
                              handleSelectSubcategory(sub.id);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 select-none cursor-pointer active:scale-95 ${
                              isSubMatched
                                ? 'bg-emerald-600 dark:bg-emerald-500 text-white ring-2 ring-emerald-300 dark:ring-emerald-700 shadow-sm scale-[1.02]'
                                : isSubDimmed
                                ? 'opacity-25'
                                : isSelected
                                ? 'bg-emerald-600 dark:bg-emerald-500 text-white shadow-xs ring-2 ring-emerald-300 dark:ring-emerald-700 scale-[1.02] border border-transparent'
                                : 'bg-white dark:bg-zinc-900 hover:bg-emerald-50 hover:border-emerald-300 dark:hover:bg-emerald-950/40 dark:hover:border-emerald-700 text-zinc-800 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white border border-zinc-200 dark:border-zinc-700 shadow-2xs'
                            }`}
                          >
                            <TagIcon className="w-3 h-3 text-emerald-500 shrink-0" />
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                            <span>{renderHighlightedName(sub.name, typeaheadQuery)}</span>
                          </button>
                        );
                      })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </React.Fragment>
            );
          })}

          {/* Manage / Add category button */}
          <motion.button
            layout="position"
            whileTap={{ scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 450, damping: 30 }}
            type="button"
            onClick={() => setIsCategoryManagerOpen(true)}
            className="px-2 py-1.5 sm:px-3 sm:py-2.5 rounded-xl sm:rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-zinc-900 dark:hover:border-zinc-300 bg-zinc-50/50 dark:bg-zinc-800/30 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white text-[10.5px] sm:text-xs font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition-colors min-h-[44px] sm:min-h-[50px] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Manage</span>
          </motion.button>
        </div>
        </LayoutGroup>
      )}
    </div>
  );

  // 7. Optional Note & Date Accordion
  const renderOptionalDetails = () => (
    <div>
      <button
        type="button"
        onClick={() => setShowOptionalDetails(!showOptionalDetails)}
        className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 flex items-center gap-1 transition-colors px-1 cursor-pointer"
      >
        <span>
          {showOptionalDetails
            ? '− Hide Note / Date'
            : `+ Note / Date (${
                txDate === getLocalTodayDateString() ? 'Today' : txDate
              })`}
        </span>
      </button>

      <AnimatePresence initial={false}>
        {showOptionalDetails && (
          <motion.div
            key="quicklog-optional-details"
            initial={{ opacity: 0, height: 0, y: -4 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0, y: -4 }}
            transition={ACCORDION_TRANSITION}
            className="overflow-hidden"
          >
            <div className="mt-1.5 p-2.5 bg-zinc-50 dark:bg-zinc-950 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-xs grid grid-cols-2 gap-2">
              <div>
                <input
                  type="text"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="Note / Merchant (optional)"
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-100"
                />
              </div>
              <div>
                <input
                  type="date"
                  value={txDate}
                  onChange={e => setTxDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-100"
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  return (
    <div
      className={`bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-xl relative transition-colors min-w-0 max-w-full overflow-hidden ${
        isModal
          ? 'w-full p-4 sm:p-6 max-h-[90vh] overflow-y-auto'
          : 'p-2.5 sm:p-5 w-full mx-auto max-w-lg md:max-w-5xl'
      }`}
    >
      {/* Modal Top Header with Title and Close Button */}
      {isModal && (
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm sm:text-base text-zinc-950 dark:text-zinc-50">
              {initialDate ? 'Log Movement' : 'Quick Log'}
            </span>
            {initialDate && (
              <span className="text-[11px] font-mono bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 px-2 py-0.5 rounded-lg font-semibold">
                {initialDate === getLocalTodayDateString() ? 'Today' : initialDate}
              </span>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
      {/* ========================================================================= */}
      {/* MOBILE LAYOUT (<md)                                                      */}
      {/* ========================================================================= */}
      <div className="md:hidden space-y-1.5 sm:space-y-2 min-w-0 max-w-full">
        {renderModeSwitcher('mobile')}
        {renderTagsSection('mobile')}
        {renderAccountSelector('mobile')}
        {renderAmountDisplay()}
        {renderNearbyVenues()}
        {renderKeypad()}
        {renderCategories('mobile')}
        {renderOptionalDetails()}
      </div>

      {/* ========================================================================= */}
      {/* DESKTOP LAYOUT (md: and up): 2-COLUMN SPLIT WORKSTATION                  */}
      {/* ========================================================================= */}
      <div className="hidden md:grid md:grid-cols-12 md:gap-6 md:items-start min-w-0 max-w-full">
        {/* Left Column: Fixed Keypad Panel */}
        <div className="md:col-span-5 flex flex-col space-y-3">
          {renderModeSwitcher('desktop')}
          {renderAmountDisplay()}
          {renderNearbyVenues()}
          {renderAccountSelector('desktop')}
          {renderKeypad()}
          {renderOptionalDetails()}
        </div>

        {/* Right Column: Tags & Categories */}
        <div className="md:col-span-7 flex flex-col space-y-3 border-l border-zinc-100 dark:border-zinc-800 pl-6">
          {renderTagsSection('desktop')}
          {renderCategories('desktop')}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* BOTTOM POP-UP NOTE WITH EDIT & BIN DELETE BUTTONS (As requested by user!)  */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {bottomToast && (
          <div className={`fixed ${isTouchDevice ? 'bottom-20' : 'bottom-6'} left-1/2 -translate-x-1/2 z-50 max-w-sm w-[92vw] sm:w-auto pointer-events-none`}>
            <motion.div
              key={bottomToast.tx.id}
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 450, damping: 28 }}
              className="pointer-events-auto bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 px-3.5 py-2.5 rounded-2xl text-xs font-semibold shadow-2xl flex items-center gap-3 border border-zinc-800 dark:border-zinc-300 w-full justify-between"
            >
              <div className="flex items-center gap-2 truncate">
                <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600 stroke-[2.5] shrink-0" />
                <span className="truncate">
                  Transaction logged · <strong className="font-mono">{bottomToast.amountStr}</strong> in {bottomToast.categoryName}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const latestTx = transactions.find(t => t.id === bottomToast.tx.id) || bottomToast.tx;
                    setEditingTransaction(latestTx);
                    setIsEditModalOpen(true);
                    setBottomToast(null);
                  }}
                  className="px-2.5 py-1 rounded-xl bg-zinc-800 dark:bg-zinc-200 hover:bg-zinc-700 dark:hover:bg-zinc-300 text-white dark:text-zinc-950 font-bold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTxToDelete(bottomToast.tx);
                    setBottomToast(null);
                  }}
                  className="p-1.5 text-zinc-400 hover:text-red-400 dark:hover:text-red-500 hover:bg-red-500/20 rounded-lg transition-colors cursor-pointer"
                  title="Delete this transaction"
                  aria-label="Delete movement"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal for Newly Logged Movement */}
      <AnimatePresence>
        {txToDelete && (
          <motion.div
            key="quicklog-delete-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={BACKDROP_TRANSITION}
            onClick={e => {
              if (e.target === e.currentTarget) setTxToDelete(null);
            }}
            className="fixed inset-0 z-50 overflow-y-auto bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
          >
            <motion.div
              key="quicklog-delete-card"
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
                  <h3 className="font-bold text-sm">Delete Movement</h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">This action cannot be undone.</p>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 mb-4 text-xs space-y-1">
                <div className="font-bold text-zinc-950 dark:text-zinc-100">
                  {txToDelete.note || (txToDelete.type === 'transfer' ? 'Transfer' : 'Expense')}
                </div>
                <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-[11px]">
                  <span>{txToDelete.date}</span>
                  <div className="text-right">
                    <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-100 block">
                      {formatCurrency(txToDelete.amount, txToDelete.mainCurrency || mainCurrency)}
                    </span>
                    {txToDelete.originalCurrency && txToDelete.originalCurrency !== (txToDelete.mainCurrency || mainCurrency) && (
                      <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                        {formatCurrency(txToDelete.originalAmount ?? txToDelete.amount, txToDelete.originalCurrency)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTxToDelete(null)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-xl text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteTransaction(txToDelete.id);
                    setTxToDelete(null);
                  }}
                  className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-red-600 hover:bg-red-700 active:scale-95 text-white transition-all shadow-xs cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Transaction Edit Modal (Triggered by Edit button in bottom toast) */}
      <TransactionEditModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingTransaction(null);
        }}
        transaction={editingTransaction}
      />

      {/* Unified Category Manager Modal */}
      <CategoryCustomizerModal
        isOpen={isCategoryManagerOpen}
        onClose={() => setIsCategoryManagerOpen(false)}
        initialKind={txType === 'income' ? 'income' : 'expense'}
      />

      {/* Tag Manager Modal */}
      <TagManageModal
        isOpen={isTagModalOpen}
        onClose={() => setIsTagModalOpen(false)}
      />

      {/* Person & Debt Manager Modal */}
      <PersonManageModal
        isOpen={isPersonModalOpen}
        onClose={() => setIsPersonModalOpen(false)}
      />

      {/* Per-Transaction Currency Selector */}
      <CurrencyPickerModal
        isOpen={isCurrencyPickerOpen}
        onClose={() => setIsCurrencyPickerOpen(false)}
        selectedCurrency={selectedCurrency}
        onSelectCurrency={code => {
          setSelectedCurrency(code);
          setFxSource('auto');
          setIsEditingRate(false);
        }}
        title="Transaction Currency"
        subtitle={`Converts automatically to ${mainCurrency} on ${txDate}`}
        zIndexClass="z-[115]"
      />
    </div>
  );
};
