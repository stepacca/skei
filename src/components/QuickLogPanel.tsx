import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, LayoutGroup, AnimatePresence } from 'motion/react';
import { setFloatingToastLift } from '../utils/floatingToastSignal';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import type { SettingsOpenRequest } from './SettingsModal';
import { TransactionEditModal } from './TransactionEditModal';
import { DeleteMovementModal } from './DeleteMovementModal';
import { CurrencyPickerModal } from './CurrencyPickerModal';
import { SharedAvatarStack } from './SharedAvatarStack';
import { EmojiGlyph } from './EmojiGlyph';
import { BudgetProgressBar } from './BudgetProgressBar';
import { formatSharedWithLabel, getSharedWithMembers } from '../utils/accountSharing';
import { TransactionType, CategoryItem, Transaction, TransactionLocation, RateSource } from '../types';
import { getSilentCurrentLocation, searchNearbyPlaces } from '../services/locationService';
import { fetchHistoricalExchangeRate } from '../services/fxService';
import { getCurrencySymbol, formatExchangeRate } from '../utils/currencies';
import { normalizeDecimalInput, parseItalianNumber, numberToInputString, getLocalTodayDateString, round2, roundDecimalString } from '../utils/format';
import {
  TRANSLATIONS,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
} from '../utils/i18n';
import { resolveAutoTransactionNote, isTransactionNoteAutoManaged } from '../utils/transactionNaming';
import { ParsedExpenseIntake, parseExpenseText, resolveAccountMatch } from '../utils/quickLogIntake';
import { EASE_SETTLE, ACCORDION_TRANSITION } from '../utils/motion';
import {
  Check,
  X,
  Plus,
  Landmark,
  Pin,
  Tag as TagIcon,
  ChevronDown,
  ScanLine,
  Users,
  Sliders,
  MapPin,
  Loader2,
  Trash2,
  RefreshCw,
  Edit2,
  AlertTriangle,
  ClipboardPaste,
} from 'lucide-react';

interface QuickLogPanelProps {
  onSuccess?: () => void;
  isModal?: boolean;
  onClose?: () => void;
  initialDate?: string;
  openSettings?: (target?: SettingsOpenRequest) => void;
  onScanReceiptFiles?: (files: File[]) => void;
  launchPrefill?: (ParsedExpenseIntake & { id: string }) | null;
  onConsumeLaunchPrefill?: () => void;
}

export const QuickLogPanel: React.FC<QuickLogPanelProps> = ({
  onSuccess,
  isModal = false,
  onClose,
  initialDate,
  openSettings,
  onScanReceiptFiles,
  launchPrefill,
  onConsumeLaunchPrefill,
}) => {
  const scanReceiptInputRef = useRef<HTMLInputElement>(null);
  const { isTouchDevice } = useDeviceInput();
  const { resolvedTheme } = useTheme();
  const {
    currentUser,
    accounts,
    categoryGroups,
    transactions,
    people,
    derivedSharedPeople,
    tags,
    derivedSharedTags,
    sharedCategoryMembers,
    sharedSubcategoryMembers,
    sharedTagMembers,
    sharedPersonMembers,
    activeTagIds,
    toggleSessionTag,
    addTransaction,
    updateTransaction,
    undoNotice,
    dismissUndoNotice,
    transferFunds,
    mainCurrency,
    mainCurrencySymbol,
    formatCurrency,
    formatEUR,
    budgetSnapshot,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [txType, setTxType] = useState<TransactionType>('expense');

  // POS Terminal Numpad: integer cents (450 = 4,50 €)
  const [cents, setCents] = useState<number>(0);

  const visibleAccounts = useMemo(
    () => accounts.filter(a => !a.isArchived && !a.isHiddenInQuickLog),
    [accounts]
  );

  // Paid With Account (prioritize default account among visible Quick Log accounts)
  const defaultAccId =
    visibleAccounts.find(a => a.isDefault)?.id ||
    visibleAccounts[0]?.id ||
    accounts.find(a => !a.isArchived)?.id ||
    '';
  const [selectedAccountId, setSelectedAccountId] = useState<string>(defaultAccId);

  // Keep selectedAccountId synced if accounts load, default changes, or selected account is hidden in Quick Log
  useEffect(() => {
    if (visibleAccounts.length > 0) {
      const preferredAcc = visibleAccounts.find(a => a.isDefault) || visibleAccounts[0];
      if (!selectedAccountId || !visibleAccounts.some(a => a.id === selectedAccountId)) {
        setSelectedAccountId(preferredAcc.id);
      }
    } else if (!selectedAccountId) {
      const anyActive = accounts.find(a => !a.isArchived);
      if (anyActive) setSelectedAccountId(anyActive.id);
    }
  }, [accounts, visibleAccounts, selectedAccountId]);

  // Single-use chip: Someone owes me for this (turns off automatically after 1 log)
  const [activeOwedPersonId, setActiveOwedPersonId] = useState<string | null>(null);

  const navigateToSettings = (target: SettingsOpenRequest) => {
    if (!openSettings) return;
    if (isModal && onClose) {
      onClose();
    }
    openSettings(target);
  };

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

  // Smart Clipboard & Custom URL Intake state
  const [intakeFeedback, setIntakeFeedback] = useState<string | null>(null);
  const [isPasting, setIsPasting] = useState<boolean>(false);
  const intakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAutoClipboardRef = useRef<string>('');
  const consumedPrefillIdRef = useRef<string | null>(null);
  const noteInputRef = useRef<HTMLInputElement | null>(null);

  const showIntakeFeedback = (message: string) => {
    if (intakeTimerRef.current) clearTimeout(intakeTimerRef.current);
    setIntakeFeedback(message);
    intakeTimerRef.current = setTimeout(() => {
      setIntakeFeedback(null);
    }, 2800);
  };

  useEffect(() => {
    return () => {
      if (intakeTimerRef.current) clearTimeout(intakeTimerRef.current);
    };
  }, []);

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
  const panelRef = useRef<HTMLDivElement>(null);
  const mobileCatGridRef = useRef<HTMLDivElement>(null);
  const mobileSnippetRef = useRef<HTMLDivElement>(null);
  const desktopSnippetRef = useRef<HTMLDivElement>(null);
  const preSubcatScrollRef = useRef<{
    windowY: number;
    panelTop: number;
    mobileGridTop: number;
  } | null>(null);
  const wasSubcatExpandedRef = useRef<boolean>(false);

  // Auto-scroll mobile view down to subcategory selector on open, and smoothly back up when selected/closed
  useEffect(() => {
    if (expandedCategoryForSub) {
      wasSubcatExpandedRef.current = true;
      const timer = window.setTimeout(() => {
        const isMobileVisible =
          mobileSnippetRef.current !== null && mobileSnippetRef.current.offsetParent !== null;
        if (isMobileVisible) {
          mobileSnippetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (desktopSnippetRef.current && desktopSnippetRef.current.offsetParent !== null) {
          desktopSnippetRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 120);
      return () => window.clearTimeout(timer);
    }

    if (wasSubcatExpandedRef.current) {
      wasSubcatExpandedRef.current = false;
      const saved = preSubcatScrollRef.current;
      preSubcatScrollRef.current = null;
      if (!saved) return;

      const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
      if (!isMobileViewport) return;

      const timer = window.setTimeout(() => {
        if (mobileCatGridRef.current && mobileCatGridRef.current.scrollTop !== saved.mobileGridTop) {
          mobileCatGridRef.current.scrollTo({ top: saved.mobileGridTop, behavior: 'smooth' });
        }
        if (isModal && panelRef.current) {
          panelRef.current.scrollTo({ top: saved.panelTop, behavior: 'smooth' });
        } else if (typeof window !== 'undefined') {
          window.scrollTo({ top: saved.windowY, behavior: 'smooth' });
        }
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [expandedCategoryForSub, isModal]);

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
  const bottomToastBoxRef = useRef<HTMLDivElement>(null);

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

  // Dismiss quicklog toast if a global undo notice appears
  useEffect(() => {
    if (undoNotice && bottomToast) {
      setBottomToast(null);
    }
  }, [undoNotice, bottomToast]);

  // Coordinate vertical lift with the floating AI assistant bubble while toast is visible
  useEffect(() => {
    if (!bottomToast) {
      setFloatingToastLift('quicklog-toast', 0);
      return;
    }

    const syncLift = () => {
      if (typeof window === 'undefined') return;
      const shouldLift = isTouchDevice || window.innerWidth < 920;
      if (!shouldLift) {
        setFloatingToastLift('quicklog-toast', 0);
        return;
      }
      const boxHeight = Math.ceil(bottomToastBoxRef.current?.getBoundingClientRect().height || 44);
      const extraClearance = isTouchDevice ? (window.innerWidth >= 640 ? 24 : 16) : 12;
      setFloatingToastLift('quicklog-toast', boxHeight + extraClearance);
    };

    const rafId = window.requestAnimationFrame(syncLift);
    const el = bottomToastBoxRef.current;
    const observer =
      el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncLift) : null;
    if (observer && el) observer.observe(el);
    window.addEventListener('resize', syncLift);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', syncLift);
      setFloatingToastLift('quicklog-toast', 0);
    };
  }, [bottomToast, isTouchDevice]);

  // Filter ONLY MAIN categories by Expense vs Income, and GUARANTEE Sort Later is #1
  const activeMainCategories: CategoryItem[] = useMemo(() => {
    const systemAutoCategoryIds = new Set([
      'cat-balance-adjustment',
      'cat-repayment-extras',
      'cat-unrecovered-debt',
    ]);

    if (txType === 'income') {
      const incGroup = categoryGroups.find(g => g.kind === 'income');
      const rawIncome = incGroup
        ? incGroup.categories
        : categoryGroups.flatMap(g => g.categories.filter(c => c.kind === 'income'));
      return rawIncome.filter(c => !systemAutoCategoryIds.has(c.id) && !c.isHiddenInQuickLog);
    }

    // Expense mode
    const allExpenseCats = categoryGroups
      .filter(g => g.kind !== 'income')
      .flatMap(g => g.categories)
      .filter(c => !systemAutoCategoryIds.has(c.id));

    const existingSortLater = allExpenseCats.find(
      c => c.isDefaultSortLater || c.id === 'cat-sort-later'
    );
    let sortLater: CategoryItem | null = existingSortLater || {
      id: 'cat-sort-later',
      groupId: categoryGroups[0]?.id || 'grp-essentials',
      name: 'Sort Later',
      icon: 'Clock',
      color: '#f59e0b',
      kind: 'expense',
      isDefaultSortLater: true,
      subcategories: [],
    };
    if (sortLater.isHiddenInQuickLog) {
      sortLater = null;
    }

    const others = allExpenseCats.filter(
      c => !c.isHiddenInQuickLog && (!existingSortLater || c.id !== existingSortLater.id)
    );
    return sortLater ? [sortLater, ...others] : others;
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
    return activeMainCategories.filter(c =>
      matchesTypeahead(getLocalizedCategoryName(c.id, c.name, language), typeaheadQuery)
    );
  }, [activeMainCategories, typeaheadQuery, language]);

  // Currently expanded category and matched subcategories
  const currentExpandedCat = useMemo(() => {
    if (!expandedCategoryForSub) return null;
    return activeMainCategories.find(c => c.id === expandedCategoryForSub.catId) || null;
  }, [expandedCategoryForSub, activeMainCategories]);

  const matchedSubcategories = useMemo(() => {
    if (!currentExpandedCat || !typeaheadQuery) return [];
    const subs = currentExpandedCat.subcategories || [];
    return subs.filter(s =>
      matchesTypeahead(getLocalizedSubcategoryName(s.id, s.name, language), typeaheadQuery)
    );
  }, [currentExpandedCat, typeaheadQuery, language]);

  // Tags sorted by custom order (merged with active shared tags)
  const sortedTags = useMemo(() => {
    const map = new Map<string, (typeof tags)[number]>();
    for (const tag of tags) {
      map.set(tag.name.toLowerCase(), tag);
    }
    for (const tag of derivedSharedTags) {
      if (!map.has(tag.name.toLowerCase())) {
        map.set(tag.name.toLowerCase(), tag);
      }
    }
    return Array.from(map.values())
      .filter(tag => !tag.isArchived && !tag.isHiddenInQuickLog)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [tags, derivedSharedTags]);

  const activePeople = useMemo(() => {
    const map = new Map<string, (typeof people)[number]>();
    for (const p of people) {
      map.set(p.id, p);
    }
    for (const p of derivedSharedPeople) {
      if (!map.has(p.id)) {
        map.set(p.id, p);
      }
    }
    return Array.from(map.values()).filter(p => !p.isArchived && !p.isHiddenInQuickLog);
  }, [people, derivedSharedPeople]);

  useEffect(() => {
    if (activeOwedPersonId && !activePeople.some(p => p.id === activeOwedPersonId)) {
      setActiveOwedPersonId(null);
    }
  }, [activeOwedPersonId, activePeople]);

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
    setIntakeFeedback(null);
  };

  const applyParsedIntake = (
    parsed: ParsedExpenseIntake,
    source: 'url' | 'clipboard'
  ) => {
    const targetType = parsed.type || txType;
    if (parsed.type) {
      setTxType(parsed.type);
    }

    if (parsed.accountQuery) {
      const matchedAccount = resolveAccountMatch(accounts, parsed.accountQuery);
      if (matchedAccount) {
        setSelectedAccountId(matchedAccount.id);
      }
    }

    const hasAmount = parsed.cents !== null && parsed.cents > 0;
    if (hasAmount && parsed.cents !== null) {
      if (expandedCategoryForSub) setExpandedCategoryForSub(null);
      setZeroWarning(false);
      setCents(parsed.cents);

      if (parsed.currency && targetType !== 'transfer') {
        setSelectedCurrency(parsed.currency);
        setFxSource('auto');
        setIsEditingRate(false);
        setManualRateInput('');
      }
    }

    if (parsed.note) {
      setNote(parsed.note);
      setShowOptionalDetails(true);
    }

    if (source === 'url') {
      showIntakeFeedback(
        hasAmount
          ? isIt ? 'Precompilato dal link' : 'Pre-filled from link'
          : isIt ? 'Nota precompilata dal link' : 'Note pre-filled from link'
      );
    } else if (hasAmount && parsed.note) {
      showIntakeFeedback(isIt ? 'Incollati importo e nota' : 'Pasted amount & note');
    } else if (hasAmount) {
      showIntakeFeedback(isIt ? 'Incollato dagli appunti' : 'Pasted from clipboard');
    } else if (parsed.note) {
      showIntakeFeedback(isIt ? 'Nota incollata — inserisci importo' : 'Pasted note — enter amount');
    } else {
      showIntakeFeedback(isIt ? 'Nessun importo trovato negli appunti' : 'No amount found in clipboard');
    }
  };

  const handlePasteFromClipboard = async () => {
    if (isPasting) return;
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      setShowOptionalDetails(true);
      showIntakeFeedback(isIt ? 'Tieni premuto Nota per incollare' : 'Long-press Note to paste');
      requestAnimationFrame(() => noteInputRef.current?.focus());
      return;
    }

    setIsPasting(true);
    try {
      const raw = await navigator.clipboard.readText();
      if (!raw || !raw.trim()) {
        showIntakeFeedback(isIt ? 'Appunti vuoti' : 'Clipboard is empty');
        return;
      }
      lastAutoClipboardRef.current = raw;
      const parsed = parseExpenseText(raw, mainCurrency);
      applyParsedIntake(parsed, 'clipboard');
    } catch {
      // iOS or browser blocked programmatic clipboard read: guide cleanly to Note input
      setShowOptionalDetails(true);
      showIntakeFeedback(isIt ? 'Tocca Nota e incolla a mano' : 'Tap Note & paste manually');
      requestAnimationFrame(() => noteInputRef.current?.focus());
    } finally {
      setIsPasting(false);
    }
  };

  // Apply URL query parameter prefill (?amount=...&note=...&account=...)
  useEffect(() => {
    if (!launchPrefill) return;
    if (consumedPrefillIdRef.current === launchPrefill.id) return;
    consumedPrefillIdRef.current = launchPrefill.id;
    applyParsedIntake(launchPrefill, 'url');
    onConsumeLaunchPrefill?.();
  }, [launchPrefill]);

  // Opportunistic silent clipboard check ONLY when permission is already granted (zero unsolicited popups)
  useEffect(() => {
    if (isModal || launchPrefill) return;

    const trySilentRead = async () => {
      if (cents !== 0) return;
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') return;
      try {
        if (!navigator.permissions || typeof navigator.permissions.query !== 'function') return;
        const perm = await navigator.permissions.query({
          name: 'clipboard-read' as PermissionName,
        });
        if (perm.state !== 'granted') return;
        const raw = await navigator.clipboard.readText();
        if (!raw || !raw.trim() || raw === lastAutoClipboardRef.current) return;
        const parsed = parseExpenseText(raw, mainCurrency);
        if (parsed.cents !== null && parsed.cents > 0) {
          lastAutoClipboardRef.current = raw;
          applyParsedIntake(parsed, 'clipboard');
        }
      } catch {
        // Silently ignore unsupported permissions API or WebKit denials
      }
    };

    void trySilentRead();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void trySilentRead();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isModal, launchPrefill, cents, mainCurrency]);

  // Desktop Cmd+V / Ctrl+V paste support anywhere on Quick Log
  useEffect(() => {
    const handleGlobalPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (isEditModalOpen || isCurrencyPickerOpen) {
        return;
      }
      const raw = e.clipboardData?.getData('text');
      if (!raw || !raw.trim()) return;
      e.preventDefault();
      lastAutoClipboardRef.current = raw;
      const parsed = parseExpenseText(raw, mainCurrency);
      applyParsedIntake(parsed, 'clipboard');
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [
    isEditModalOpen,
    isCurrencyPickerOpen,
    mainCurrency,
    accounts,
    txType,
  ]);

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
        categoryName: `${cat ? getLocalizedCategoryName(cat.id, cat.name, language) : ''} › ${sub ? getLocalizedSubcategoryName(sub.id, sub.name, language) : ''}`,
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

  const keyboardActionsRef = useRef({
    handleSelectSubcategory,
    handleTapCategory: (_cat: CategoryItem) => {},
    handleBackspace,
    handleClear,
    handleDigit,
  });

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

      if (isEditModalOpen || isCurrencyPickerOpen) {
        return;
      }

      const actions = keyboardActionsRef.current;

      // Enter key confirms selection when there is an active matching query
      if (e.key === 'Enter') {
        if (expandedCategoryForSub && matchedSubcategories.length > 0) {
          e.preventDefault();
          actions.handleSelectSubcategory(matchedSubcategories[0].id);
          setTypeaheadQuery('');
          return;
        }

        if (matchedCategories.length > 0) {
          e.preventDefault();
          const chosen = matchedCategories[0];
          setTypeaheadQuery('');
          actions.handleTapCategory(chosen);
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
        actions.handleBackspace();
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
        actions.handleBackspace();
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
        actions.handleClear();
        return;
      }

      // Digits 0-9: POS Terminal numpad input (clears letter search query)
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        if (typeaheadQuery.length > 0) {
          setTypeaheadQuery('');
        }
        actions.handleDigit(parseInt(e.key, 10));
        return;
      }

      // 'c' or 'C': clear numpad (only when not in the middle of typing a word)
      if ((e.key === 'c' || e.key === 'C') && typeaheadQuery.length === 0) {
        e.preventDefault();
        actions.handleClear();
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
            const nextSubMatches = subs.filter(s =>
              matchesTypeahead(getLocalizedSubcategoryName(s.id, s.name, language), nextQ)
            );
            if (nextSubMatches.length === 1) {
              // Exactly 1 subcategory matches! Auto-select immediately
              actions.handleSelectSubcategory(nextSubMatches[0].id);
              setTypeaheadQuery('');
              return;
            }
            return;
          }

          // 2. Main Categories matching
          const nextMatches = activeMainCategories.filter(c =>
            matchesTypeahead(getLocalizedCategoryName(c.id, c.name, language), nextQ)
          );
          if (nextMatches.length === 1) {
            // Exactly 1 category matches! As user requested:
            // "when there's no other option, it gets sent automatically"
            const chosen = nextMatches[0];
            setTypeaheadQuery('');
            actions.handleTapCategory(chosen);
            return;
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isEditModalOpen,
    isCurrencyPickerOpen,
    expandedCategoryForSub,
    currentExpandedCat,
    activeMainCategories,
    matchedCategories,
    matchedSubcategories,
    typeaheadQuery,
    language,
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

    const targetAccount = selectedAccountId || visibleAccounts[0]?.id || accounts[0]?.id || '';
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
    const selectedTagObjects = sortedTags.filter(t => activeTagIds.includes(t.id));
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
      if (!expandedCategoryForSub) {
        preSubcatScrollRef.current = {
          windowY: typeof window !== 'undefined' ? window.scrollY : 0,
          panelTop: panelRef.current ? panelRef.current.scrollTop : 0,
          mobileGridTop: mobileCatGridRef.current ? mobileCatGridRef.current.scrollTop : 0,
        };
      }
      setExpandedCategoryForSub({
        catId: category.id,
        txId: generatedId,
      });
    } else {
      setExpandedCategoryForSub(null);
    }

    // Show small bottom pop up note with Edit button
    dismissUndoNotice();
    setBottomToast({
      tx: loggedTx,
      categoryName: getLocalizedCategoryName(category.id, category.name, language),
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

  keyboardActionsRef.current = {
    handleSelectSubcategory,
    handleTapCategory,
    handleBackspace,
    handleClear,
    handleDigit,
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
      ? round2(parseItalianNumber(transferReceivedStr))
      : undefined;
    const validRecv = parsedRecv !== undefined && parsedRecv > 0 ? parsedRecv : undefined;
    const convDiff =
      validRecv !== undefined && Math.abs(posOriginalAmount - validRecv) > 0.0001
        ? round2(posOriginalAmount - validRecv)
        : undefined;

    const hasCustomNote = Boolean(note.trim());
    transferFunds({
      fromAccountId: selectedAccountId,
      toAccountId,
      amount: posOriginalAmount,
      receivedAmount: validRecv,
      conversionDifference: convDiff,
      note: note.trim() || t.quickLog.transfer,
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

  // 1. Mode Switcher + Scan Receipt Button
  const renderModeSwitcher = (layoutVariant: 'mobile' | 'desktop') => {
    const scopeId = `${isModal ? 'modal' : 'inline'}-${layoutVariant}`;
    return (
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-zinc-100 dark:border-zinc-800">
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
                  <span className="relative z-10">
                    {language === 'it'
                      ? { expense: 'Uscita', income: 'Entrata', transfer: 'Trasferimento' }[type]
                      : type}
                  </span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        {onScanReceiptFiles && (
          <button
            type="button"
            onClick={() => scanReceiptInputRef.current?.click()}
            className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] -my-1.5 sm:my-0 flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100/70 dark:hover:bg-zinc-800/60 rounded-xl transition-colors active:scale-95 cursor-pointer shrink-0"
            title={isIt ? 'Scansiona scontrino' : 'Scan receipt'}
            aria-label={isIt ? 'Scansiona scontrino' : 'Scan receipt'}
          >
            <ScanLine className="w-4 h-4" />
          </button>
        )}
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
        <div className="flex items-center gap-1 text-xs min-w-0 max-w-full">
          <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300 flex items-center gap-1 shrink-0 select-none">
            <TagIcon className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
            <span>{t.quickLog.tagsLabel}:</span>
          </span>

          <LayoutGroup id={`quicklog-tags-${scopeId}`}>
            <div
              onWheel={handleHorizontalWheel}
              onPointerDown={handleRailPointerDown}
              onClickCapture={handleRailClickCapture}
              className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-1 -my-1.5 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
            >
              {sortedTags.map(tag => {
                const isSelected = activeTagIds.includes(tag.id);
                const isPinned = !!tag.isPinnedAlwaysActive;
                const tagMembers =
                  sharedTagMembers[tag.id] ||
                  sharedTagMembers[tag.name.toLowerCase()] ||
                  [];
                const tagBudget = budgetSnapshot.enabled ? budgetSnapshot.tags[tag.id] : undefined;
                return (
                  <motion.button
                    key={tag.id}
                    layout="position"
                    whileTap={{ scale: 0.93 }}
                    transition={{ type: 'spring', stiffness: 480, damping: 30, mass: 0.72 }}
                    type="button"
                    onClick={() => toggleSessionTag(tag.id)}
                    aria-pressed={isSelected}
                    className={`relative overflow-hidden cursor-pointer px-2.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors duration-150 flex items-center shrink-0 select-none ${
                      isSelected
                        ? 'text-white bg-indigo-600 dark:bg-indigo-500 border border-indigo-600 dark:border-indigo-500 shadow-xs ring-2 ring-indigo-300/80 dark:ring-indigo-700/80'
                        : isPinned
                        ? 'bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-900 dark:text-indigo-300 border border-indigo-200/90 dark:border-indigo-800/70 shadow-2xs'
                        : 'bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 border border-zinc-200/90 dark:border-zinc-700/80 shadow-2xs'
                    }`}
                    title={
                      isPinned
                        ? isIt ? 'Tag predefinito fissato · Tocca per attivare' : 'Pinned default tag · Tap to toggle'
                        : isIt ? 'Tocca per selezionare più tag' : 'Tap to toggle multi-select'
                    }
                  >
                    <span className="relative z-10 flex items-center gap-1">
                      <span className="flex items-center gap-1">
                        {isPinned && (
                          <Pin
                            className={`w-2.5 h-2.5 rotate-45 shrink-0 transition-colors duration-150 ${
                              isSelected ? 'text-indigo-100' : 'text-indigo-500 dark:text-indigo-400'
                            }`}
                          />
                        )}
                        <EmojiGlyph emoji={tag.emoji} fallback="🏷️" />
                        <span>#{tag.name}</span>
                      </span>
                      {tagMembers.length > 0 && (
                        <SharedAvatarStack
                          members={tagMembers}
                          size="xs"
                          max={2}
                          ringClassName={isSelected ? 'ring-2 ring-indigo-600' : 'ring-2 ring-zinc-50 dark:ring-zinc-800'}
                        />
                      )}
                      <AnimatePresence initial={false}>
                        {isSelected && tagBudget && (
                          <motion.span
                            key="tag-budget-rem-badge"
                            initial={{ width: 0, opacity: 0, scale: 0.5, marginLeft: 0 }}
                            animate={{ width: 'auto', opacity: 1, scale: 1, marginLeft: 4 }}
                            exit={{ width: 0, opacity: 0, scale: 0.5, marginLeft: 0 }}
                            transition={{ type: 'spring', stiffness: 520, damping: 32, mass: 0.65 }}
                            className="inline-flex items-center justify-center overflow-hidden shrink-0"
                          >
                            <span
                              className={`inline-flex items-center justify-center text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded-md whitespace-nowrap tabular-nums ${
                                tagBudget.status === 'over'
                                  ? 'bg-rose-500 text-white'
                                  : tagBudget.status === 'warning'
                                  ? 'bg-amber-400 text-zinc-950'
                                  : 'bg-indigo-700/90 dark:bg-indigo-600 text-white'
                              }`}
                            >
                              {tagBudget.overage > 0
                                ? `+${formatEUR(tagBudget.overage)}`
                                : formatEUR(tagBudget.remaining)}
                            </span>
                          </motion.span>
                        )}
                      </AnimatePresence>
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
                            <span className="inline-flex items-center justify-center text-[9px] bg-indigo-700/90 dark:bg-indigo-600 px-1 py-0.5 rounded font-mono whitespace-nowrap">
                              ✓
                            </span>
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>
                    {tagBudget && (
                      <BudgetProgressBar
                        meter={tagBudget}
                        variant="edge"
                        inverse={isSelected}
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px]"
                      />
                    )}
                  </motion.button>
                );
              })}

              {sortedTags.length === 0 && (
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 italic px-1 whitespace-nowrap">
                  {t.quickLog.noTagsYet}
                </span>
              )}
            </div>
          </LayoutGroup>

          {openSettings && (
            <motion.button
              whileTap={{ scale: 0.93 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              type="button"
              onClick={() => navigateToSettings('tags')}
              className="p-1.5 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-800 hover:border-indigo-600 dark:hover:border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
              title={isIt ? 'Modifica o aggiungi tag in Impostazioni' : 'Edit, reorder, or add tags in Settings'}
              aria-label={isIt ? 'Gestisci tag' : 'Edit tags'}
            >
              <Sliders className="w-3.5 h-3.5" />
            </motion.button>
          )}
        </div>

        {/* Someone Owes Me Rail */}
        <div className="flex items-center gap-1 text-xs min-w-0 max-w-full">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-300 flex items-center gap-1 shrink-0 select-none">
            <Users className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
            <span>{isIt ? 'Ti deve:' : 'Owed:'}</span>
          </span>

          <LayoutGroup id={`quicklog-owed-${scopeId}`}>
            <div
              onWheel={handleHorizontalWheel}
              onPointerDown={handleRailPointerDown}
              onClickCapture={handleRailClickCapture}
              className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-1 -my-1.5 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
            >
              {activePeople.map(person => {
                const isActive = activeOwedPersonId === person.id;
                const personMembers = sharedPersonMembers[person.id] || [];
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
                    title={isIt ? 'Tocca per indicare chi ti deve questa spesa' : 'Tap to mark owed'}
                  >
                    <span className="relative z-10 flex items-center gap-1">
                      <Users
                        className={`w-3 h-3 shrink-0 ${
                          isActive ? 'text-white' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      />
                      <span>{person.name}</span>
                      {personMembers.length > 0 && (
                        <SharedAvatarStack
                          members={personMembers}
                          size="xs"
                          max={2}
                          ringClassName={isActive ? 'ring-2 ring-amber-500' : 'ring-2 ring-amber-50 dark:ring-amber-950'}
                        />
                      )}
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
                            <span className="inline-flex items-center justify-center text-[9px] bg-amber-600 dark:bg-amber-500 px-1 py-0.5 rounded font-mono whitespace-nowrap">
                              ✓
                            </span>
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </span>
                  </motion.button>
                );
              })}

              {activePeople.length === 0 && (
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 italic px-1 whitespace-nowrap">
                  {t.quickLog.noActivePeople}
                </span>
              )}
            </div>
          </LayoutGroup>

          {openSettings && (
            <motion.button
              whileTap={{ scale: 0.93 }}
              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
              type="button"
              onClick={() => navigateToSettings('people')}
              className="p-1.5 rounded-xl border border-dashed border-amber-300 dark:border-amber-800 hover:border-amber-600 dark:hover:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/50 text-amber-800 dark:text-amber-300 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
              title={isIt ? 'Modifica o aggiungi persone in Impostazioni' : 'Edit, reorder, or add people in Settings'}
              aria-label={isIt ? 'Gestisci persone' : 'Edit people'}
            >
              <Sliders className="w-3.5 h-3.5" />
            </motion.button>
          )}
        </div>
      </div>
    );
  };

  // 3. Paid With / Received In Account
  const renderAccountSelector = (layoutVariant: 'mobile' | 'desktop') => {
    const scopeId = `${isModal ? 'modal' : 'inline'}-${layoutVariant}`;
    return (
      <div className="flex items-center gap-1 text-xs min-w-0 max-w-full">
        <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 shrink-0 select-none">
          {txType === 'income'
            ? (language === 'it' ? 'RICEVUTO SU:' : 'RECEIVED IN:')
            : (language === 'it' ? 'PAGATO CON:' : 'PAID WITH:')}
        </span>
        <LayoutGroup id={`quicklog-account-${scopeId}`}>
          <div
            onWheel={handleHorizontalWheel}
            onPointerDown={handleRailPointerDown}
            onClickCapture={handleRailClickCapture}
            className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-1 -my-1.5 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
          >
            <div className="flex gap-1.5 items-center shrink-0 relative">
              {visibleAccounts.map(acc => {
                  const isSelected = selectedAccountId === acc.id;
                  const AccIcon = getIcon(acc.icon);
                  const iconOnDarkBg = isSelected
                    ? resolvedTheme === 'light'
                    : resolvedTheme === 'dark';
                  const iconColor = resolveAccountColor(acc, iconOnDarkBg);
                  const sharedWith = getSharedWithMembers(acc, currentUser?.uid);
                  const sharedLabel = formatSharedWithLabel(acc, currentUser?.uid, language);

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
                        acc.isShared && sharedLabel
                          ? `${acc.name} · ${sharedLabel}`
                          : acc.isDefault
                          ? isIt ? 'Conto predefinito (fissato) · Tocca per selezionare' : 'Default Account (Pinned) · Tap to select'
                          : isIt ? 'Tocca per selezionare il conto' : 'Tap to select account'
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
                        {acc.isShared &&
                          (sharedWith.length > 0 ? (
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
                            <Users
                              className={`w-3 h-3 shrink-0 ${
                                isSelected ? 'text-indigo-300 dark:text-indigo-600' : 'text-indigo-600 dark:text-indigo-400'
                              }`}
                            />
                          ))}
                      </span>
                    </motion.button>
                  );
                })}
              {visibleAccounts.length === 0 && (
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 italic px-1 whitespace-nowrap">
                  {isIt ? 'Nessun conto in Quick Log' : 'No accounts in Quick Log'}
                </span>
              )}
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
        className={`rounded-2xl py-2 px-3 sm:py-2.5 sm:px-3.5 text-center select-none shadow-2xs relative transition-colors space-y-1.5 ${
          zeroWarning
            ? 'bg-red-50 dark:bg-red-950/40 border-2 border-red-400 dark:border-red-700'
            : 'bg-zinc-50 dark:bg-zinc-950/80 border border-zinc-200/90 dark:border-zinc-800'
        }`}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={zeroWarning ? 'zero-warn' : intakeFeedback ? `intake-${intakeFeedback}` : txType}
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 30 }}
            className={`text-[9px] sm:text-[10px] font-mono uppercase tracking-wider block truncate px-2 ${
              zeroWarning
                ? 'text-red-600 dark:text-red-400 font-bold'
                : intakeFeedback
                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                : 'text-zinc-400 dark:text-zinc-500'
            }`}
          >
            {zeroWarning
              ? (language === 'it' ? 'Inserisci prima l’importo' : 'Please enter amount first')
              : intakeFeedback
              ? intakeFeedback
              : txType === 'expense'
              ? (language === 'it' ? 'Uscita' : 'Expense')
              : txType === 'income'
              ? (language === 'it' ? 'Entrata' : 'Income')
              : (language === 'it' ? 'Trasferimento' : 'Transfer')}
          </motion.span>
        </AnimatePresence>

        <div className="relative flex items-center justify-center min-h-[42px] sm:min-h-[48px]">
          <div className="px-16 sm:px-20 text-2xl sm:text-4xl font-mono font-bold tracking-tight text-zinc-950 dark:text-white tabular-nums flex items-center justify-center gap-1.5 min-w-0">
            <span>{formattedPosDisplay}</span>
            {txType !== 'transfer' ? (
              <button
                type="button"
                onClick={() => setIsCurrencyPickerOpen(true)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl border text-base sm:text-xl font-semibold transition-colors cursor-pointer min-h-[36px] shrink-0 ${
                  isForeignCurrency
                    ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent shadow-xs'
                    : 'bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'
                }`}
                title={isIt ? 'Cambia valuta del movimento' : 'Change transaction currency'}
                aria-label={isIt ? 'Cambia valuta del movimento' : 'Change transaction currency'}
              >
                <span>{activeSymbol}</span>
                {isForeignCurrency && activeSymbol !== selectedCurrency && (
                  <span className="text-[10px] font-mono opacity-80">{selectedCurrency}</span>
                )}
                <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              </button>
            ) : (
              <span className="text-lg sm:text-2xl font-semibold text-zinc-400 dark:text-zinc-500 shrink-0">
                {activeSymbol}
              </span>
            )}
          </div>

          {cents > 0 ? (
            <button
              type="button"
              onClick={handleClear}
              className="absolute right-0 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-red-600 dark:hover:text-red-400 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 py-1.5 min-h-[36px] shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isIt ? 'Azzera' : 'Clear'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handlePasteFromClipboard}
              disabled={isPasting}
              className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500 hover:text-zinc-950 dark:hover:text-white px-2 py-1.5 min-h-[36px] rounded-lg active:scale-95 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              title={isIt ? 'Incolla importo o esercente dagli appunti' : 'Paste expense amount or merchant from clipboard'}
              aria-label={t.quickLog.pasteShortcut}
            >
              {isPasting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{t.quickLog.pasteShortcut}</span>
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
                    <span>{isIt ? `Carico tasso ${txDate}...` : `Fetching ${txDate} rate...`}</span>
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
                  title={isIt ? 'Modifica tasso manualmente' : 'Edit exchange rate manually'}
                >
                  <Edit2 className="w-2.5 h-2.5" />
                  <span>{isEditingRate ? t.common.done : (isIt ? 'Tasso' : 'Rate')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFxSource('auto');
                    setIsEditingRate(false);
                    setFxRefreshKey(k => k + 1);
                  }}
                  className="p-1 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                  title={isIt ? `Aggiorna tasso per ${txDate}` : `Refresh rate for ${txDate}`}
                >
                  <RefreshCw className={`w-3 h-3 ${fxLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCurrency(mainCurrency)}
                  className="px-1.5 py-0.5 rounded-lg text-[10px] font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                  title={isIt ? `Ripristina ${mainCurrency}` : `Reset to ${mainCurrency}`}
                >
                  {isIt ? 'Ripristina' : 'Reset'}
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
                    ? isIt
                      ? 'Tasso salvato non confermato (modificabile dopo)'
                      : 'Using cached fallback rate · Unconfirmed (editable later)'
                    : isIt
                    ? 'Tasso non disponibile · Inserisci a mano o salva (1:1)'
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
                {showTransferDiff
                  ? isIt ? '− Importo esatto (nessuna commissione)' : '− Exact match (no fee/diff)'
                  : isIt ? '+ Importo ricevuto diverso / commissione' : '+ Different received amount / FX fee'}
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
                  {isIt ? 'Ricevuto' : 'Received'} ({mainCurrencySymbol}):
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={transferReceivedStr}
                  onChange={e => setTransferReceivedStr(normalizeDecimalInput(e.target.value))}
                  onBlur={() => {
                    if (transferReceivedStr.trim()) {
                      setTransferReceivedStr(roundDecimalString(transferReceivedStr, true));
                    }
                  }}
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
  const renderNearbyVenues = (layoutVariant: 'mobile' | 'desktop') => {
    if (txType === 'transfer') return null;
    if (!isDetectingLocation && nearbyVenues.length === 0 && !selectedVenue) return null;

    return (
      <div className="flex items-center gap-1 text-xs min-w-0 max-w-full">
        <div
          className="flex items-center gap-1 text-zinc-500 dark:text-zinc-400 shrink-0 select-none cursor-help"
          title={isIt ? 'Negozi e luoghi vicini rilevati tramite GPS' : 'Nearby stores & venues detected via your device GPS'}
        >
          <MapPin className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          <span className="text-[10px] uppercase font-bold tracking-wider">{isIt ? 'Vicini:' : 'Nearby:'}</span>
        </div>

        <LayoutGroup id={`quicklog-nearby-venues-${isModal ? 'modal' : 'inline'}-${layoutVariant}`}>
          <div
            onWheel={handleHorizontalWheel}
            onPointerDown={handleRailPointerDown}
            onClickCapture={handleRailClickCapture}
            className="flex items-center gap-1.5 overflow-x-auto py-1.5 px-1 -my-1.5 scrollbar-none flex-1 min-w-0 select-none data-[dragging=true]:cursor-grabbing [&[data-dragging=true]_*]:cursor-grabbing"
          >
            {isDetectingLocation && nearbyVenues.length === 0 && (
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 italic shrink-0 flex items-center gap-1 whitespace-nowrap">
                <Loader2 className="w-2.5 h-2.5 animate-spin" /> {isIt ? 'Ricerca luogo...' : 'Detecting venue...'}
              </span>
            )}

            <div className="flex items-center gap-1.5 shrink-0 relative">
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
                    title={
                      isIt
                        ? `Tocca per ${isSelected ? 'deselezionare' : 'selezionare'} ${venue.name}`
                        : `Tap to ${isSelected ? 'unselect' : 'select'} ${venue.name}`
                    }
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
          </div>
        </LayoutGroup>

        {selectedVenue && (
          <motion.button
            whileTap={{ scale: 0.9 }}
            type="button"
            onClick={() => setSelectedVenue(null)}
            className="px-1.5 py-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 text-[10px] rounded-lg shrink-0 cursor-pointer"
            title={isIt ? 'Rimuovi luogo' : 'Clear venue'}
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
        aria-label={isIt ? 'Cancella cifra' : 'Backspace'}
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
            ? (language === 'it' ? 'Destinazione' : 'Transfer To')
            : (language === 'it' ? 'Categoria' : 'Category')}
        </span>

        {txType !== 'transfer' && openSettings && (
          <button
            type="button"
            onClick={() => navigateToSettings('categories')}
            className="hidden sm:flex px-2.5 py-1 rounded-xl text-xs font-semibold border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-zinc-900 dark:hover:border-zinc-300 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition-all items-center gap-1 shadow-2xs cursor-pointer"
            title={isIt ? 'Gestisci categorie e sottocategorie nelle Impostazioni' : 'Manage categories & subcategories in Settings'}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{language === 'it' ? 'Gestisci Categorie' : 'Manage Categories'}</span>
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
                {isIt ? 'Filtro:' : 'Filtering:'}{' '}
                <strong className="font-mono font-bold tracking-wide">"{typeaheadQuery}"</strong>
              </span>
              <span className="text-[11px] opacity-75 shrink-0 tabular-nums">
                ({matchedCategories.length}{' '}
                {isIt
                  ? matchedCategories.length === 1
                    ? 'risultato · Invio per registrare'
                    : 'risultati'
                  : matchedCategories.length === 1
                  ? 'match · Enter to log'
                  : 'matches'}
                )
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTypeaheadQuery('')}
              className="inline-flex items-center gap-1 text-[11px] opacity-75 hover:opacity-100 px-1.5 py-0.5 rounded-lg cursor-pointer shrink-0 transition-opacity"
              title={isIt ? 'Annulla filtro' : 'Cancel filtering'}
            >
              <span>{isIt ? 'Azzera' : 'Clear'}</span>
              <kbd className="px-1 py-0.5 rounded bg-white/15 dark:bg-zinc-950/15 font-mono text-[10px]">Esc</kbd>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {txType === 'transfer' ? (
        <LayoutGroup id={`quicklog-transfer-accounts-${isModal ? 'modal' : 'inline'}-${layoutVariant}`}>
          <div className="grid grid-cols-3 md:grid-cols-2 lg:grid-cols-3 gap-1.5 sm:gap-2 lg:gap-2.5 max-h-[440px] overflow-y-auto p-1.5 -m-1">
            {visibleAccounts
              .filter(a => a.id !== selectedAccountId)
              .map(acc => {
                const Icon = getIcon(acc.icon, Landmark);
                const sharedWith = getSharedWithMembers(acc, currentUser?.uid);
                return (
                  <motion.button
                    key={acc.id}
                    layout="position"
                    whileTap={{ scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                    type="button"
                    onClick={() => handleTapDestinationAccount(acc.id)}
                    className="px-2 py-1.5 sm:px-3 sm:py-2.5 rounded-xl sm:rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/30 hover:bg-indigo-600 hover:text-white text-indigo-950 dark:text-indigo-200 text-left transition-colors shadow-2xs group flex items-center gap-1.5 sm:gap-2.5 select-none min-h-[44px] sm:min-h-[50px] cursor-pointer"
                    title={isIt ? `Trasferisci su ${acc.name}` : `Transfer to ${acc.name}`}
                  >
                    <div className="w-6.5 h-6.5 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 group-hover:bg-indigo-700 group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                      <Icon
                        className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 group-hover:!text-white transition-colors"
                        style={{ color: resolveAccountColor(acc, resolvedTheme === 'dark') }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[10.5px] sm:text-[13px] font-bold leading-tight line-clamp-1 flex items-center gap-1.5">
                        <span className="truncate">{acc.name}</span>
                        {acc.isShared &&
                          (sharedWith.length > 0 ? (
                            <SharedAvatarStack
                              members={sharedWith}
                              size="xs"
                              max={2}
                              ringClassName="ring-2 ring-indigo-50 dark:ring-indigo-950"
                            />
                          ) : (
                            <Users className="w-3 h-3 shrink-0 opacity-75" />
                          ))}
                      </div>
                      <div className="text-[9px] uppercase font-mono opacity-60">
                        {isIt
                          ? acc.isShared ? 'Invia · Condiviso' : 'Invia'
                          : acc.isShared ? 'Send · Shared' : 'Send'}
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
          <div
            ref={layoutVariant === 'mobile' ? mobileCatGridRef : undefined}
            className="grid grid-cols-3 md:grid-cols-2 lg:grid-cols-3 gap-1.5 sm:gap-2 lg:gap-2.5 max-h-[440px] overflow-y-auto p-1.5 -m-1"
          >
            {activeMainCategories.map(cat => {
              const Icon = getIcon(cat.icon);
              const isSortLater = cat.isDefaultSortLater || cat.id === 'cat-sort-later';
              const isExpanded = expandedCategoryForSub?.catId === cat.id;
              const subcategories = cat.subcategories || [];

              // Duolingo-style Typeahead Highlight
              const isMatched = typeaheadQuery.length > 0 && matchedCategories.some(m => m.id === cat.id);
              const isDimmed = typeaheadQuery.length > 0 && !isMatched;
              const catDisplayName = getLocalizedCategoryName(cat.id, cat.name, language);
              const catBudget =
                budgetSnapshot.enabled && txType === 'expense' && !isSortLater
                  ? budgetSnapshot.categories[cat.id]
                  : undefined;

              return (
                <React.Fragment key={cat.id}>
                  <motion.button
                    layout="position"
                    animate={{ scale: isMatched ? 1.02 : isDimmed ? 0.98 : 1 }}
                    whileTap={{ scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                    type="button"
                    data-category-card="true"
                    onClick={() => {
                      setTypeaheadQuery('');
                      handleTapCategory(cat);
                    }}
                    className={`px-2 py-1.5 sm:px-3 sm:py-2.5 rounded-xl sm:rounded-2xl border text-left flex items-center gap-1.5 sm:gap-2.5 transition-colors select-none shadow-2xs group relative overflow-hidden min-h-[44px] sm:min-h-[50px] cursor-pointer ${
                      isMatched
                        ? 'border-emerald-500 dark:border-emerald-400 ring-2 ring-emerald-400/90 dark:ring-emerald-500/90 bg-emerald-50/90 dark:bg-emerald-950/60 text-emerald-950 dark:text-emerald-100 shadow-md'
                        : isDimmed
                        ? 'opacity-25 grayscale-[50%]'
                        : isExpanded
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200 ring-2 ring-emerald-400 dark:ring-emerald-600'
                        : isSortLater
                        ? 'border-amber-400 dark:border-amber-500/80 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-950 dark:text-amber-200 font-bold ring-1 ring-amber-300 dark:ring-amber-700/60'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-700 hover:border-zinc-300 dark:hover:border-zinc-600 text-zinc-800 dark:text-zinc-200'
                    }`}
                    title={isIt ? `Registra in ${catDisplayName}` : `Log to ${catDisplayName}`}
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
                      <span className="inline-flex items-center gap-1 flex-wrap">
                        <span>{renderHighlightedName(catDisplayName, typeaheadQuery)}</span>
                        {(sharedCategoryMembers[cat.id] || []).length > 0 && (
                          <SharedAvatarStack members={sharedCategoryMembers[cat.id]} size="xs" max={2} />
                        )}
                      </span>
                      {subcategories.length > 0 && (
                        <span className="block text-[9px] font-normal text-zinc-400 dark:text-zinc-500 mt-0.5">
                          {subcategories.length} {isIt ? (subcategories.length === 1 ? 'sottocat.' : 'sottocat.') : (subcategories.length === 1 ? 'subcat' : 'subcats')}
                        </span>
                      )}
                    </span>
                    {catBudget && (
                      <BudgetProgressBar
                        meter={catBudget}
                        variant="edge"
                        className="pointer-events-none absolute inset-x-0 bottom-0"
                      />
                    )}
                  </motion.button>

                {/* Subcategory Snippet: Expands directly beneath clicked category card with smooth spring */}
                <AnimatePresence initial={false}>
                  {isExpanded && subcategories.length > 0 && (
                    <motion.div
                      key={`subcat-snippet-${cat.id}`}
                      ref={layoutVariant === 'mobile' ? mobileSnippetRef : desktopSnippetRef}
                      data-subcategory-snippet="true"
                      layout="position"
                      initial={{ opacity: 0, height: 0, scale: 0.96 }}
                      animate={{ opacity: 1, height: 'auto', scale: 1 }}
                      exit={{ opacity: 0, height: 0, scale: 0.96 }}
                      transition={{ type: 'spring', stiffness: 380, damping: 28, mass: 0.8 }}
                      className="col-span-full overflow-hidden z-20"
                    >
                      <div className="py-1.5 px-0.5">
                        <div className="p-3 sm:p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-lg border border-zinc-200 dark:border-zinc-700 ring-2 ring-emerald-500/20 dark:ring-emerald-500/30">
                          <div className="flex items-center justify-between mb-2.5 px-0.5 gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 min-w-0">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                              <span className="truncate">
                                {isIt ? 'Scegli sottocategoria per' : 'Select Subcategory for'}{' '}
                                <strong className="text-zinc-950 dark:text-white font-bold">{catDisplayName}</strong>:
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <motion.button
                                whileTap={{ scale: 0.94 }}
                                transition={{ type: 'spring', stiffness: 480, damping: 28 }}
                                type="button"
                                onClick={handleDismissSubcategories}
                                className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white px-2.5 py-1 rounded-xl bg-zinc-200/70 dark:bg-zinc-700/70 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                title={isIt ? 'Mantieni il movimento nella categoria principale' : 'Keep movement categorized under general main category'}
                              >
                                <span>{isIt ? 'Mantieni Generale' : 'Keep General'}</span>
                                <Check className="w-3 h-3 text-emerald-500" />
                              </motion.button>
                              <motion.button
                                whileTap={{ scale: 0.9 }}
                                transition={{ type: 'spring', stiffness: 480, damping: 28 }}
                                type="button"
                                onClick={handleDismissSubcategories}
                                className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-200/50 dark:hover:bg-zinc-700/50 transition-colors cursor-pointer"
                                title={t.common.close}
                              >
                                <X className="w-3.5 h-3.5" />
                              </motion.button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {subcategories.map((sub, subIdx) => {
                              const isSelected = expandedCategoryForSub.selectedSubId === sub.id;
                              const isSubMatched = typeaheadQuery.length > 0 && matchedSubcategories.some(s => s.id === sub.id);
                              const isSubDimmed = typeaheadQuery.length > 0 && !isSubMatched;
                              const subMembers = sharedSubcategoryMembers[sub.id] || [];

                              return (
                                <motion.button
                                  key={sub.id}
                                  type="button"
                                  initial={{ opacity: 0, y: 6, scale: 0.92 }}
                                  animate={{ opacity: 1, y: 0, scale: 1 }}
                                  whileTap={{ scale: 0.93 }}
                                  transition={{
                                    type: 'spring',
                                    stiffness: 460,
                                    damping: 26,
                                    mass: 0.72,
                                    delay: Math.min(subIdx * 0.02, 0.14),
                                  }}
                                  onClick={() => {
                                    setTypeaheadQuery('');
                                    handleSelectSubcategory(sub.id);
                                  }}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 select-none cursor-pointer ${
                                    isSubMatched
                                      ? 'bg-emerald-600 dark:bg-emerald-500 text-white ring-2 ring-emerald-300 dark:ring-emerald-700 shadow-sm'
                                      : isSubDimmed
                                      ? 'opacity-25'
                                      : isSelected
                                      ? 'bg-emerald-600 dark:bg-emerald-500 text-white shadow-xs ring-2 ring-emerald-300 dark:ring-emerald-700 border border-transparent'
                                      : 'bg-white dark:bg-zinc-900 hover:bg-emerald-50 hover:border-emerald-300 dark:hover:bg-emerald-950/40 dark:hover:border-emerald-700 text-zinc-800 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white border border-zinc-200 dark:border-zinc-700 shadow-2xs'
                                  }`}
                                >
                                  <TagIcon className="w-3 h-3 text-emerald-500 shrink-0" />
                                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                  <span>
                                    {renderHighlightedName(
                                      getLocalizedSubcategoryName(sub.id, sub.name, language),
                                      typeaheadQuery
                                    )}
                                  </span>
                                  {subMembers.length > 0 && (
                                    <SharedAvatarStack members={subMembers} size="xs" max={2} />
                                  )}
                                </motion.button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </React.Fragment>
            );
          })}

          {/* Manage / Add category button */}
          {openSettings && (
            <motion.button
              layout="position"
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 450, damping: 30 }}
              type="button"
              onClick={() => navigateToSettings('categories')}
              className="px-2 py-1.5 sm:px-3 sm:py-2.5 rounded-xl sm:rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-zinc-900 dark:hover:border-zinc-300 bg-zinc-50/50 dark:bg-zinc-800/30 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white text-[10.5px] sm:text-xs font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition-colors min-h-[44px] sm:min-h-[50px] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{isIt ? 'Gestisci' : 'Manage'}</span>
            </motion.button>
          )}
        </div>
        </LayoutGroup>
      )}
    </div>
  );

  // 7. Optional Note & Date Accordion
  const renderOptionalDetails = () => {
    const todayStr = getLocalTodayDateString();
    const isFuture = txDate > todayStr;
    return (
    <div className="min-w-0 max-w-full">
      <button
        type="button"
        onClick={() => setShowOptionalDetails(!showOptionalDetails)}
        className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 flex items-center gap-1 transition-colors px-1 cursor-pointer"
      >
        <span>
          {showOptionalDetails
            ? isIt ? '− Nascondi Nota / Data' : '− Hide Note / Date'
            : `+ ${isIt ? 'Nota / Data' : 'Note / Date'} (${
                txDate === todayStr ? t.common.today : txDate
              }${isFuture ? ` · ${t.movements.futureBadge}` : ''})`}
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
            <div className="mt-1.5 p-2.5 bg-zinc-50 dark:bg-zinc-950 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-xs space-y-2 min-w-0 max-w-full">
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 min-w-0 max-w-full">
                <div className="min-w-0">
                  <input
                    ref={noteInputRef}
                    type="text"
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder={isIt ? 'Nota / Esercente (opzionale)' : 'Note / Merchant (optional)'}
                    className="w-full min-w-0 max-w-full px-2.5 py-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-100"
                  />
                </div>
                <div className="min-w-0">
                  <input
                    type="date"
                    value={txDate}
                    onChange={e => setTxDate(e.target.value)}
                    className="w-full min-w-0 max-w-full px-2.5 py-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-100"
                  />
                </div>
              </div>
              {isFuture && (
                <p className="text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50 rounded-xl px-2.5 py-1.5">
                  {t.quickLog.futureDateHint}
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    );
  };

  return (
    <div
      ref={panelRef}
      className={`bg-white dark:bg-zinc-900 relative transition-colors min-w-0 max-w-full overflow-x-hidden ${
        isModal
          ? 'w-full p-4 pt-2 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 flex-1 overflow-y-auto overscroll-contain'
          : 'rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-xl overflow-hidden p-2.5 sm:p-5 w-full mx-auto max-w-lg md:max-w-5xl'
      }`}
    >
      {onScanReceiptFiles && (
        <input
          ref={scanReceiptInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            const picked = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            if (picked.length > 0) {
              onScanReceiptFiles(picked);
            }
          }}
          className="hidden"
        />
      )}
      {/* Modal Top Header with Title and Close Button */}
      {isModal && (
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm sm:text-base text-zinc-950 dark:text-zinc-50">
              {initialDate ? t.quickLog.logMovement : t.nav.quickLog}
            </span>
            {initialDate && (
              <span className="text-[11px] font-mono bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 px-2 py-0.5 rounded-lg font-semibold">
                {initialDate === getLocalTodayDateString() ? t.common.today : initialDate}
              </span>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              aria-label={t.common.close}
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
        {renderNearbyVenues('mobile')}
        {renderKeypad()}
        {renderCategories('mobile')}
        {renderOptionalDetails()}
      </div>

      {/* ========================================================================= */}
      {/* DESKTOP LAYOUT (md: and up): 2-COLUMN SPLIT WORKSTATION                  */}
      {/* ========================================================================= */}
      <div className="hidden md:grid md:grid-cols-12 md:gap-6 md:items-start min-w-0 max-w-full">
        {/* Left Column: Fixed Keypad Panel */}
        <div className="md:col-span-5 flex flex-col space-y-3 min-w-0">
          {renderModeSwitcher('desktop')}
          {renderAmountDisplay()}
          {renderNearbyVenues('desktop')}
          {renderAccountSelector('desktop')}
          {renderKeypad()}
          {renderOptionalDetails()}
        </div>

        {/* Right Column: Tags & Categories */}
        <div className="md:col-span-7 flex flex-col space-y-3 border-l border-zinc-100 dark:border-zinc-800 pl-6 min-w-0">
          {renderTagsSection('desktop')}
          {renderCategories('desktop')}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* BOTTOM POP-UP NOTE WITH EDIT & BIN DELETE BUTTONS (Portaled above nav bar) */}
      {/* ========================================================================= */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {bottomToast && (
              <div
                className={`fixed ${
                  isTouchDevice
                    ? 'bottom-[calc(6.125rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(6.625rem+env(safe-area-inset-bottom,0px))]'
                    : 'bottom-6'
                } left-1/2 -translate-x-1/2 z-[95] max-w-sm w-[92vw] sm:w-auto pointer-events-none`}
              >
                <motion.div
                  ref={bottomToastBoxRef}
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
                      {isIt ? 'Movimento registrato' : 'Transaction logged'} · <strong className="font-mono">{bottomToast.amountStr}</strong> {isIt ? 'in' : 'in'} {bottomToast.categoryName}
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
                      {t.common.edit}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTxToDelete(bottomToast.tx);
                        setBottomToast(null);
                      }}
                      className="p-1.5 text-zinc-400 hover:text-red-400 dark:hover:text-red-500 hover:bg-red-500/20 rounded-lg transition-colors cursor-pointer"
                      title={t.quickLog.deleteMovement}
                      aria-label={t.quickLog.deleteMovement}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Delete Confirmation Modal for Newly Logged Movement */}
      <DeleteMovementModal
        isOpen={!!txToDelete}
        transaction={txToDelete}
        onClose={() => setTxToDelete(null)}
        zIndexClass="z-[110]"
      />

      {/* Transaction Edit Modal (Triggered by Edit button in bottom toast) */}
      <TransactionEditModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingTransaction(null);
        }}
        transaction={editingTransaction}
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
        title={isIt ? 'Valuta Movimento' : 'Transaction Currency'}
        subtitle={isIt ? `Conversione automatica in ${mainCurrency} il ${txDate}` : `Converts automatically to ${mainCurrency} on ${txDate}`}
        zIndexClass="z-[115]"
      />
    </div>
  );
};
