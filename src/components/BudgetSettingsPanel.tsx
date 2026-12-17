import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { useAISettings } from '../hooks/useAISettings';
import {
  BudgetPeriodMode,
  CategoryBudgetRule,
  CategoryItem,
  TagBudgetRule,
} from '../types';
import {
  DEFAULT_BUDGET_CONFIG,
  clampCycleStartDay,
  computeBudgetSnapshot,
  computeCategoryMonthlyAverages,
  getBudgetCycleBounds,
  getEffectiveIncludedAccountIds,
} from '../utils/budgetMath';
import {
  getLocalTodayDateString,
  normalizeDecimalInput,
  numberToInputString,
  parseItalianNumber,
  round2,
  roundDecimalString,
} from '../utils/format';
import { getPersonalExpenseShare, getTxCategoryAllocations } from '../utils/ledgerMath';
import { getIcon } from '../utils/icons';
import { resolveCategoryColor } from '../utils/colors';
import {
  getLocalizedCategoryGroupName,
  getLocalizedCategoryName,
  TRANSLATIONS,
} from '../utils/i18n';
import { ACCORDION_TRANSITION } from '../utils/motion';
import { requestBudgetPulse, type BudgetPulsePayloadInput } from '../services/aiService';
import { EmojiGlyph } from './EmojiGlyph';
import { BudgetProgressBar } from './BudgetProgressBar';
import {
  Gauge,
  Calendar,
  Repeat,
  SlidersHorizontal,
  RotateCcw,
  Plus,
  X,
  Check,
  Shield,
  ChevronDown,
  Sparkles,
  RefreshCw,
  Pencil,
  Trash2,
  HelpCircle,
  AlertTriangle,
  ArrowRight,
  Tag as TagIcon,
} from 'lucide-react';

const SYSTEM_HIDDEN_CAT_IDS = new Set([
  'cat-sort-later',
  'cat-unrecovered-debt',
  'cat-balance-adjustment',
  'cat-repayment-extras',
]);

const PULSE_CACHE_PREFIX = 'skei_budget_pulse_v1::';

interface BudgetToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}

const BudgetToggle: React.FC<BudgetToggleProps> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
      checked ? 'bg-zinc-950 dark:bg-zinc-100' : 'bg-zinc-200 dark:bg-zinc-700'
    }`}
  >
    <span
      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-xs transition duration-200 ${
        checked
          ? 'translate-x-5 bg-white dark:bg-zinc-950'
          : 'translate-x-0 bg-white dark:bg-zinc-300'
      }`}
    />
  </button>
);

interface TagBudgetDraftState {
  tagId: string;
  isNew: boolean;
  mode: BudgetPeriodMode;
  limitInput: string;
  startDate: string;
  endDate: string;
  isolateFromCategories: boolean;
  rolloverEnabled: boolean;
  rolloverResetCycleStart?: string;
  excludedCategoryIds: string[];
  error?: string;
}

function getDaysBetweenInclusive(startStr: string, endStr: string): number {
  const s = new Date(`${startStr}T00:00:00`).getTime();
  const e = new Date(`${endStr}T00:00:00`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
  return Math.max(0, Math.round((e - s) / 86400000) + 1);
}

export const BudgetSettingsPanel: React.FC = () => {
  const {
    budgetConfig,
    budgetSnapshot,
    updateBudgetConfig,
    resetCategoryRollover,
    resetTagRollover,
    accounts,
    categoryGroups,
    tags,
    transactions,
    recurringMovements,
    includeSharedInTotals,
    mainCurrencySymbol,
    formatEUR,
    language,
  } = useLedger();

  const { assistantEnabled } = useAISettings();

  const t = TRANSLATIONS[language];
  const tb = t.budget;
  const isIt = language === 'it';
  const todayStr = getLocalTodayDateString();

  const hasAnyBudgetRules = useMemo(() => {
    const hasGlobal = Boolean(
      typeof budgetConfig.globalMonthlyLimit === 'number' && budgetConfig.globalMonthlyLimit > 0
    );
    const hasCats = Object.values(budgetConfig.categoryLimits || {}).some(
      r => r && r.limit > 0
    );
    const hasTags = Object.values(budgetConfig.tagBudgets || {}).some(
      r => r && r.limit > 0
    );
    return hasGlobal || hasCats || hasTags;
  }, [budgetConfig]);

  // Default to Overview when any rules are already configured, Edit & Setup when starting fresh
  const [viewMode, setViewMode] = useState<'overview' | 'edit'>(() =>
    hasAnyBudgetRules ? 'overview' : 'edit'
  );
  const [showAllGuides, setShowAllGuides] = useState<boolean>(false);

  // Preview snapshot even if master toggle is temporarily paused so Overview can still summarize saved limits cleanly
  const displaySnapshot = useMemo(() => {
    if (budgetSnapshot.enabled) return budgetSnapshot;
    if (!hasAnyBudgetRules) return budgetSnapshot;
    return computeBudgetSnapshot({
      config: { ...budgetConfig, enabled: true },
      transactions,
      recurringMovements,
      accounts,
      categoryGroups,
      tags,
      includeSharedInTotals,
      refDateStr: todayStr,
      todayStr,
      scaleFactor: 1,
    });
  }, [
    budgetSnapshot,
    hasAnyBudgetRules,
    budgetConfig,
    transactions,
    recurringMovements,
    accounts,
    categoryGroups,
    tags,
    includeSharedInTotals,
    todayStr,
  ]);

  // Refs for jumping smoothly from Overview "Edit" buttons into Edit & Setup
  const globalCapInputRef = useRef<HTMLInputElement | null>(null);
  const catRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const tagSectionRef = useRef<HTMLDivElement | null>(null);
  const [highlightedCatId, setHighlightedCatId] = useState<string | null>(null);

  // Global cap local draft string
  const [globalLimitDraft, setGlobalLimitDraft] = useState<string>(() =>
    budgetConfig.globalMonthlyLimit && budgetConfig.globalMonthlyLimit > 0
      ? numberToInputString(budgetConfig.globalMonthlyLimit, true)
      : ''
  );
  useEffect(() => {
    setGlobalLimitDraft(
      budgetConfig.globalMonthlyLimit && budgetConfig.globalMonthlyLimit > 0
        ? numberToInputString(budgetConfig.globalMonthlyLimit, true)
        : ''
    );
  }, [budgetConfig.globalMonthlyLimit]);

  const [globalJustSaved, setGlobalJustSaved] = useState(false);

  // Per-category draft strings so typing commas/decimals feels smooth + explicit Save feedback
  const [catDrafts, setCatDrafts] = useState<Record<string, string>>({});
  const [justSavedCatId, setJustSavedCatId] = useState<string | null>(null);
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const [catId, rule] of Object.entries(budgetConfig.categoryLimits)) {
      if (rule && rule.limit > 0) {
        next[catId] = numberToInputString(rule.limit, true);
      }
    }
    setCatDrafts(next);
  }, [budgetConfig.categoryLimits]);

  // Calibration preview drawer
  const [showCalibratePanel, setShowCalibratePanel] = useState(false);

  // Tag budget explicit Add / Edit draft state
  const [selectedTagToAdd, setSelectedTagToAdd] = useState<string>('');
  const [tagDraftForm, setTagDraftForm] = useState<TagBudgetDraftState | null>(null);
  const [showDraftExclusions, setShowDraftExclusions] = useState<boolean>(false);

  // Inline Reset All Budgeting confirmation
  const [confirmResetAll, setConfirmResetAll] = useState<boolean>(false);

  // AI Pulse state
  const [aiPulseText, setAiPulseText] = useState<string>('');
  const [aiPulseLoading, setAiPulseLoading] = useState<boolean>(false);
  const [aiPulseError, setAiPulseError] = useState<string | null>(null);

  const activeAccounts = useMemo(() => accounts.filter(a => !a.isArchived), [accounts]);
  const effectiveIncludedIds = useMemo(
    () => getEffectiveIncludedAccountIds(accounts, budgetConfig, includeSharedInTotals),
    [accounts, budgetConfig, includeSharedInTotals]
  );

  const expenseCategories = useMemo<Array<{ cat: CategoryItem; groupName: string }>>(() => {
    const list: Array<{ cat: CategoryItem; groupName: string }> = [];
    for (const grp of categoryGroups) {
      if (grp.kind === 'income') continue;
      const groupName = getLocalizedCategoryGroupName(grp.id, grp.name, language);
      for (const cat of grp.categories) {
        if (cat.kind === 'income') continue;
        if (cat.isDefaultSortLater || SYSTEM_HIDDEN_CAT_IDS.has(cat.id)) continue;
        list.push({ cat, groupName });
      }
    }
    return list;
  }, [categoryGroups, language]);

  const sortedTags = useMemo(
    () => [...tags].filter(tg => !tg.isArchived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [tags]
  );

  const budgetedTagItems = useMemo(
    () =>
      sortedTags.filter(
        tg => Boolean(budgetConfig.tagBudgets[tg.id]) && budgetConfig.tagBudgets[tg.id].limit > 0
      ),
    [sortedTags, budgetConfig.tagBudgets]
  );

  const unbudgetedTagItems = useMemo(
    () =>
      sortedTags.filter(
        tg => !budgetConfig.tagBudgets[tg.id] || !(budgetConfig.tagBudgets[tg.id].limit > 0)
      ),
    [sortedTags, budgetConfig.tagBudgets]
  );

  const totalAllocatedToCategories = useMemo(
    () =>
      round2(
        Object.values(budgetConfig.categoryLimits).reduce(
          (sum, rule) => sum + (rule?.limit > 0 ? rule.limit : 0),
          0
        )
      ),
    [budgetConfig.categoryLimits]
  );

  const calibrationResult = useMemo(() => {
    if (!showCalibratePanel) return null;
    return computeCategoryMonthlyAverages({
      transactions,
      accounts,
      config: budgetConfig,
      includeSharedInTotals,
      categoryGroups,
      tags,
      todayStr,
      monthsCount: 3,
    });
  }, [
    showCalibratePanel,
    transactions,
    accounts,
    budgetConfig,
    includeSharedInTotals,
    categoryGroups,
    tags,
    todayStr,
  ]);

  // Build lightweight payload + cache key for the 1-sentence AI Quick Pulse
  const pulsePayloadAndKey = useMemo<{
    payload: BudgetPulsePayloadInput;
    cacheKey: string;
  } | null>(() => {
    if (!hasAnyBudgetRules || !budgetConfig.enabled) return null;

    const cycleStart = displaySnapshot.cycle.cycleStartStr;
    const cycleEnd = displaySnapshot.cycle.cycleEndStr;
    const daysLeft = getDaysBetweenInclusive(
      todayStr > cycleStart ? todayStr : cycleStart,
      cycleEnd
    );

    const catMap = new Map<string, string>();
    for (const { cat } of expenseCategories) {
      catMap.set(cat.id, getLocalizedCategoryName(cat.id, cat.name, language));
    }

    const categoriesSummary = Object.values(displaySnapshot.categories)
      .sort((a, b) => b.percentUsed - a.percentUsed)
      .map(c => ({
        name: getLocalizedCategoryName(c.category.id, c.category.name, language),
        spent: c.spent,
        committedRecurring: c.committedRecurring,
        effectiveLimit: c.effectiveLimit,
        remaining: c.remaining,
        overage: c.overage,
        status: c.status,
      }));

    const tagsSummary = Object.values(displaySnapshot.tags)
      .sort((a, b) => b.percentUsed - a.percentUsed)
      .map(tg => ({
        name: `#${tg.tag.name}`,
        mode: tg.mode,
        spent: tg.spent,
        committedRecurring: tg.committedRecurring,
        effectiveLimit: tg.effectiveLimit,
        remaining: tg.remaining,
        overage: tg.overage,
        status: tg.status,
      }));

    // Top recent cycle spend items/notes so AI can reference real patterns like "drinks out" or groceries
    const itemTotals = new Map<string, { label: string; amount: number; categoryName?: string }>();
    for (const tx of transactions) {
      if (!tx.date || tx.date < cycleStart || tx.date > cycleEnd) continue;
      if (tx.type !== 'expense' || tx.varianceTag === 'balance_adjustment') continue;
      if (!effectiveIncludedIds.has(tx.accountId)) continue;
      const share = getPersonalExpenseShare(tx);
      if (share <= 0) continue;
      const allocs = getTxCategoryAllocations(tx, share);
      const firstCatName = allocs[0]?.categoryId ? catMap.get(allocs[0].categoryId) : undefined;
      const locLabel =
        typeof tx.location === 'string' ? tx.location : tx.location?.name || '';
      const rawLabel = (locLabel || tx.note || firstCatName || '').trim();
      if (!rawLabel) continue;
      const key = rawLabel.toLowerCase();
      const existing = itemTotals.get(key);
      if (existing) {
        existing.amount = round2(existing.amount + share);
      } else {
        itemTotals.set(key, {
          label: rawLabel.slice(0, 48),
          amount: round2(share),
          categoryName: firstCatName,
        });
      }
    }
    const highlights = Array.from(itemTotals.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);

    const globalSummary = displaySnapshot.global
      ? {
          spent: displaySnapshot.global.spent,
          committedRecurring: displaySnapshot.global.committedRecurring,
          effectiveLimit: displaySnapshot.global.effectiveLimit,
          remaining: displaySnapshot.global.remaining,
          overage: displaySnapshot.global.overage,
          status: displaySnapshot.global.status,
        }
      : null;

    const payload: BudgetPulsePayloadInput = {
      language,
      currencySymbol: mainCurrencySymbol,
      cycle: {
        start: cycleStart,
        end: cycleEnd,
        daysLeft,
        daysInCycle: displaySnapshot.cycle.daysInCycle,
      },
      global: globalSummary,
      categories: categoriesSummary,
      tags: tagsSummary,
      highlights,
    };

    const sigParts = [
      language,
      cycleStart,
      cycleEnd,
      globalSummary
        ? `${globalSummary.spent}:${globalSummary.committedRecurring}:${globalSummary.effectiveLimit}`
        : 'none',
      categoriesSummary
        .map(c => `${c.name}=${c.spent}/${c.committedRecurring}/${c.effectiveLimit}`)
        .join(','),
      tagsSummary
        .map(tg => `${tg.name}=${tg.spent}/${tg.committedRecurring}/${tg.effectiveLimit}`)
        .join(','),
    ].join('|');

    return { payload, cacheKey: `${PULSE_CACHE_PREFIX}${sigParts}` };
  }, [
    hasAnyBudgetRules,
    budgetConfig.enabled,
    displaySnapshot,
    todayStr,
    expenseCategories,
    language,
    transactions,
    effectiveIncludedIds,
    mainCurrencySymbol,
  ]);

  const fetchPulse = useCallback(
    async (forceRefresh = false, signal?: AbortSignal) => {
      if (!pulsePayloadAndKey || !assistantEnabled) return;
      const { payload, cacheKey } = pulsePayloadAndKey;

      if (!forceRefresh) {
        try {
          const cached = sessionStorage.getItem(cacheKey);
          if (cached) {
            setAiPulseText(cached);
            setAiPulseError(null);
            return;
          }
        } catch {
          // Ignore storage unavailability
        }
      }

      setAiPulseLoading(true);
      setAiPulseError(null);
      try {
        const sentence = await requestBudgetPulse(payload, signal);
        if (signal?.aborted) return;
        setAiPulseText(sentence);
        try {
          sessionStorage.setItem(cacheKey, sentence);
        } catch {
          // Ignore storage unavailability
        }
      } catch (err) {
        if (signal?.aborted) return;
        const msg = err instanceof Error ? err.message : tb.aiPulseError;
        setAiPulseError(msg || tb.aiPulseError);
      } finally {
        if (!signal?.aborted) {
          setAiPulseLoading(false);
        }
      }
    },
    [pulsePayloadAndKey, assistantEnabled, tb.aiPulseError]
  );

  useEffect(() => {
    if (viewMode !== 'overview' || !pulsePayloadAndKey || !assistantEnabled) return;
    const controller = new AbortController();
    fetchPulse(false, controller.signal);
    return () => controller.abort();
  }, [viewMode, pulsePayloadAndKey, assistantEnabled, fetchPulse]);

  const commitGlobalLimit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setGlobalLimitDraft('');
      updateBudgetConfig(prev => ({ ...prev, globalMonthlyLimit: null }));
      return;
    }
    const parsed = round2(parseItalianNumber(trimmed));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setGlobalLimitDraft('');
      updateBudgetConfig(prev => ({ ...prev, globalMonthlyLimit: null }));
      return;
    }
    setGlobalLimitDraft(roundDecimalString(trimmed, true));
    updateBudgetConfig(prev => ({ ...prev, globalMonthlyLimit: parsed }));
    setGlobalJustSaved(true);
    window.setTimeout(() => setGlobalJustSaved(false), 1800);
  };

  const handleToggleAccount = (accountId: string) => {
    updateBudgetConfig(prev => {
      const currentExplicit = prev.includedAccountIds;
      const baseSet =
        currentExplicit && currentExplicit.length > 0
          ? new Set(currentExplicit)
          : new Set(effectiveIncludedIds);
      if (baseSet.has(accountId)) {
        if (baseSet.size <= 1) {
          return prev;
        }
        baseSet.delete(accountId);
      } else {
        baseSet.add(accountId);
      }
      const nextIds = Array.from(baseSet);
      return {
        ...prev,
        includedAccountIds: nextIds.length >= activeAccounts.length ? undefined : nextIds,
      };
    });
  };

  const commitCategoryLimit = (categoryId: string, raw: string) => {
    const trimmed = raw.trim();
    const parsed = trimmed ? round2(parseItalianNumber(trimmed)) : 0;
    updateBudgetConfig(prev => {
      const nextLimits = { ...prev.categoryLimits };
      if (!Number.isFinite(parsed) || parsed <= 0) {
        delete nextLimits[categoryId];
      } else {
        const existing = nextLimits[categoryId];
        nextLimits[categoryId] = {
          limit: parsed,
          rolloverEnabled: existing?.rolloverEnabled ?? false,
          ...(existing?.rolloverResetCycleStart
            ? { rolloverResetCycleStart: existing.rolloverResetCycleStart }
            : {}),
        };
      }
      return { ...prev, categoryLimits: nextLimits };
    });
    if (Number.isFinite(parsed) && parsed > 0) {
      setCatDrafts(prev => ({
        ...prev,
        [categoryId]: roundDecimalString(trimmed, true),
      }));
      setJustSavedCatId(categoryId);
      window.setTimeout(() => {
        setJustSavedCatId(curr => (curr === categoryId ? null : curr));
      }, 1600);
    }
  };

  const toggleCategoryRollover = (categoryId: string, enabled: boolean) => {
    const cycle = getBudgetCycleBounds(todayStr, budgetConfig.cycleStartDay);
    updateBudgetConfig(prev => {
      const existing = prev.categoryLimits[categoryId];
      if (!existing) return prev;
      const updated: CategoryBudgetRule = {
        ...existing,
        rolloverEnabled: enabled,
        ...(enabled && !existing.rolloverResetCycleStart
          ? { rolloverResetCycleStart: cycle.cycleStartStr }
          : {}),
      };
      return {
        ...prev,
        categoryLimits: {
          ...prev.categoryLimits,
          [categoryId]: updated,
        },
      };
    });
  };

  const handleApplyCalibration = () => {
    if (!calibrationResult) return;
    updateBudgetConfig(prev => {
      const nextLimits: Record<string, CategoryBudgetRule> = { ...prev.categoryLimits };
      for (const { cat } of expenseCategories) {
        const avg = calibrationResult.averagesByCategory[cat.id] || 0;
        if (avg > 0) {
          const existing = nextLimits[cat.id];
          nextLimits[cat.id] = {
            limit: avg,
            rolloverEnabled: existing?.rolloverEnabled ?? false,
            ...(existing?.rolloverResetCycleStart
              ? { rolloverResetCycleStart: existing.rolloverResetCycleStart }
              : {}),
          };
        }
      }
      return { ...prev, categoryLimits: nextLimits };
    });
    setShowCalibratePanel(false);
  };

  // Start creating a NEW tag budget (explicit Save required before committing!)
  const startNewTagBudgetDraft = (tagId: string) => {
    if (!tagId) return;
    setShowDraftExclusions(false);
    setTagDraftForm({
      tagId,
      isNew: true,
      mode: 'monthly',
      limitInput: '200',
      startDate: '',
      endDate: '',
      isolateFromCategories: false,
      rolloverEnabled: false,
      excludedCategoryIds: [],
    });
    setSelectedTagToAdd('');
  };

  // Open existing tag budget in explicit Edit form
  const startEditTagBudget = (tagId: string) => {
    const rule = budgetConfig.tagBudgets[tagId];
    if (!rule) return;
    setShowDraftExclusions(false);
    setTagDraftForm({
      tagId,
      isNew: false,
      mode: rule.mode === 'project' ? 'project' : 'monthly',
      limitInput: numberToInputString(rule.limit, true),
      startDate: rule.startDate || '',
      endDate: rule.endDate || '',
      isolateFromCategories: Boolean(rule.isolateFromCategories),
      rolloverEnabled: Boolean(rule.rolloverEnabled),
      rolloverResetCycleStart: rule.rolloverResetCycleStart,
      excludedCategoryIds: [...(rule.excludedCategoryIds || [])],
    });
  };

  const handleSaveTagBudgetForm = () => {
    if (!tagDraftForm) return;
    const parsedLimit = round2(parseItalianNumber(tagDraftForm.limitInput.trim()));
    if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      setTagDraftForm(prev => (prev ? { ...prev, error: tb.invalidLimitMsg } : null));
      return;
    }

    const cycle = getBudgetCycleBounds(todayStr, budgetConfig.cycleStartDay);
    const cleanRule: TagBudgetRule = {
      mode: tagDraftForm.mode,
      limit: parsedLimit,
      ...(tagDraftForm.mode === 'project' && tagDraftForm.startDate
        ? { startDate: tagDraftForm.startDate }
        : {}),
      ...(tagDraftForm.mode === 'project' && tagDraftForm.endDate
        ? { endDate: tagDraftForm.endDate }
        : {}),
      isolateFromCategories: tagDraftForm.isolateFromCategories,
      rolloverEnabled: tagDraftForm.mode === 'monthly' ? tagDraftForm.rolloverEnabled : false,
      ...(tagDraftForm.mode === 'monthly' && tagDraftForm.rolloverEnabled
        ? {
            rolloverResetCycleStart:
              tagDraftForm.rolloverResetCycleStart || cycle.cycleStartStr,
          }
        : {}),
      ...(tagDraftForm.excludedCategoryIds.length > 0
        ? { excludedCategoryIds: tagDraftForm.excludedCategoryIds }
        : {}),
    };

    updateBudgetConfig(prev => ({
      ...prev,
      tagBudgets: {
        ...prev.tagBudgets,
        [tagDraftForm.tagId]: cleanRule,
      },
    }));
    setTagDraftForm(null);
    setShowDraftExclusions(false);
  };

  const removeTagBudget = (tagId: string) => {
    updateBudgetConfig(prev => {
      const next = { ...prev.tagBudgets };
      delete next[tagId];
      return { ...prev, tagBudgets: next };
    });
    if (tagDraftForm?.tagId === tagId) {
      setTagDraftForm(null);
    }
  };

  const handleResetAllBudgeting = () => {
    updateBudgetConfig(() => ({
      ...DEFAULT_BUDGET_CONFIG,
      categoryLimits: {},
      tagBudgets: {},
    }));
    setGlobalLimitDraft('');
    setCatDrafts({});
    setTagDraftForm(null);
    setSelectedTagToAdd('');
    setShowCalibratePanel(false);
    setConfirmResetAll(false);
    setAiPulseText('');
    setAiPulseError(null);
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(PULSE_CACHE_PREFIX)) {
          sessionStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore storage errors
    }
  };

  const jumpToEditGlobal = () => {
    setViewMode('edit');
    window.setTimeout(() => {
      globalCapInputRef.current?.focus();
      globalCapInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  };

  const jumpToEditCategory = (catId: string) => {
    setViewMode('edit');
    setHighlightedCatId(catId);
    window.setTimeout(() => {
      catRowRefs.current[catId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => setHighlightedCatId(null), 1800);
    }, 80);
  };

  const jumpToEditTag = (tagId: string) => {
    setViewMode('edit');
    startEditTagBudget(tagId);
    window.setTimeout(() => {
      tagSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const currentCycle = displaySnapshot.cycle;
  const daysLeftInCycle = getDaysBetweenInclusive(
    todayStr > currentCycle.cycleStartStr ? todayStr : currentCycle.cycleStartStr,
    currentCycle.cycleEndStr
  );
  const isCustomAccounts =
    Boolean(budgetConfig.includedAccountIds && budgetConfig.includedAccountIds.length > 0) &&
    effectiveIncludedIds.size < activeAccounts.length;

  const sortedOverviewCategories = useMemo(() => {
    return Object.values(displaySnapshot.categories).sort((a, b) => {
      const rank = { over: 0, warning: 1, normal: 2 };
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      return b.percentUsed - a.percentUsed;
    });
  }, [displaySnapshot.categories]);

  const sortedOverviewTags = useMemo(() => {
    return Object.values(displaySnapshot.tags).sort((a, b) => {
      const rank = { over: 0, warning: 1, normal: 2 };
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      return b.percentUsed - a.percentUsed;
    });
  }, [displaySnapshot.tags]);

  const renderStatusPill = (status: 'normal' | 'warning' | 'over') => {
    if (status === 'over') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/70 shrink-0">
          {tb.statusOver}
        </span>
      );
    }
    if (status === 'warning') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border border-orange-200/80 dark:border-orange-800/70 shrink-0">
          {tb.statusWarning}
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 shrink-0">
        {tb.statusNormal}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* 1. Master Activation Card + View Mode Switcher */}
      <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
              <Gauge className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h4 className="font-semibold text-sm text-zinc-950 dark:text-white">
                {tb.masterToggleTitle}
              </h4>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                {tb.masterToggleDesc}
              </p>
            </div>
          </div>
          <BudgetToggle
            checked={budgetConfig.enabled}
            onChange={enabled => updateBudgetConfig(prev => ({ ...prev, enabled }))}
            ariaLabel={tb.masterToggleTitle}
          />
        </div>

        {/* Overview vs Edit & Setup switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div className="inline-flex p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/70">
            <button
              type="button"
              onClick={() => setViewMode('overview')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'overview'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {tb.viewOverview}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('edit')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'edit'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-2xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {tb.viewConfigure}
            </button>
          </div>

          {viewMode === 'edit' && (
            <button
              type="button"
              onClick={() => setShowAllGuides(prev => !prev)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                showAllGuides
                  ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                  : 'bg-zinc-50 dark:bg-zinc-800/70 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{tb.guideBadge}</span>
            </button>
          )}
        </div>
      </div>

      {/* =================================================================== */}
      {/* MODE A: BUDGET OVERVIEW (First thing first: check how everything goes) */}
      {/* =================================================================== */}
      {viewMode === 'overview' && (
        <div className="space-y-4">
          {/* Clear Overview Orientation + CTA */}
          <div className="p-4 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-zinc-950 dark:text-white">
                  {tb.overviewLeadTitle}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {tb.cycleRange
                    .replace('{start}', currentCycle.cycleStartStr.slice(5))
                    .replace('{end}', currentCycle.cycleEndStr.slice(5))}{' '}
                  · {tb.daysLeftLabel.replace('{days}', String(daysLeftInCycle))}
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                {tb.overviewLeadDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setViewMode('edit')}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer self-start sm:self-center"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{tb.editBudgetsBtn}</span>
            </button>
          </div>

          {!hasAnyBudgetRules ? (
            <div className="p-6 sm:p-8 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-center space-y-3">
              <Gauge className="w-8 h-8 text-zinc-400 mx-auto" />
              <div className="space-y-1 max-w-sm mx-auto">
                <h5 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  {tb.emptyOverviewTitle}
                </h5>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  {tb.emptyOverviewDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
              >
                <span>{tb.editBudgetsBtn}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <>
              {/* AI Quick Pulse Card (1 crisp sentence) */}
              {assistantEnabled && (
                <div className="p-3.5 sm:p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-indigo-600 dark:bg-indigo-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 block">
                        {tb.aiPulseTitle}
                      </span>
                      {!budgetConfig.enabled ? (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                          {tb.aiPulsePromptDisabled}
                        </p>
                      ) : aiPulseLoading ? (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 animate-pulse">
                          {tb.aiPulseLoading}
                        </p>
                      ) : aiPulseError ? (
                        <p className="text-xs text-rose-600 dark:text-rose-400 mt-0.5">
                          {aiPulseError}
                        </p>
                      ) : (
                        <p className="text-xs sm:text-[13px] font-medium text-zinc-900 dark:text-zinc-100 mt-0.5 leading-snug">
                          {aiPulseText || tb.aiPulseLoading}
                        </p>
                      )}
                    </div>
                  </div>

                  {budgetConfig.enabled && (
                    <button
                      type="button"
                      disabled={aiPulseLoading}
                      onClick={() => fetchPulse(true)}
                      className="p-1.5 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50 transition-colors shrink-0 cursor-pointer disabled:opacity-40"
                      title={tb.aiPulseRefresh}
                      aria-label={tb.aiPulseRefresh}
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${aiPulseLoading ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                </div>
              )}

              {/* Global Monthly Cap Overview */}
              {displaySnapshot.global && (() => {
                const g = displaySnapshot.global;
                const unsortedTotal = round2(g.unsortedSpent + g.unsortedCommitted);
                return (
                  <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <h4 className="font-semibold text-sm text-zinc-950 dark:text-white truncate">
                          {tb.globalBudgetCardTitle}
                        </h4>
                        {renderStatusPill(g.status)}
                      </div>
                      <button
                        type="button"
                        onClick={jumpToEditGlobal}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{tb.editBudgetBtn}</span>
                      </button>
                    </div>

                    <div className="flex items-baseline justify-between gap-2 flex-wrap">
                      <div className="font-mono tabular-nums text-xs text-zinc-600 dark:text-zinc-300">
                        <span className="text-base font-bold text-zinc-950 dark:text-white">
                          {formatEUR(g.spent)}
                        </span>
                        {g.committedRecurring > 0 && (
                          <span className="text-amber-600 dark:text-amber-400">
                            {' '}
                            + {formatEUR(g.committedRecurring)} {tb.committedLabel.toLowerCase()}
                          </span>
                        )}{' '}
                        <span className="text-zinc-400 dark:text-zinc-500">
                          {tb.ofLimitLabel.replace('{limit}', formatEUR(g.effectiveLimit))}
                        </span>
                      </div>

                      <span
                        className={`font-mono font-bold text-sm tabular-nums ${
                          g.status === 'over'
                            ? 'text-rose-600 dark:text-rose-400'
                            : g.status === 'warning'
                            ? 'text-orange-600 dark:text-orange-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {g.overage > 0
                          ? tb.overLimitLabel.replace('{amount}', formatEUR(g.overage))
                          : tb.remainingLabel.replace('{amount}', formatEUR(g.remaining))}
                      </span>
                    </div>

                    <BudgetProgressBar meter={g} variant="bar" />

                    {(unsortedTotal > 0 || g.unrecoveredSpent > 0) && (
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                        {unsortedTotal > 0 && (
                          <span>
                            {tb.unsortedDeducted.replace('{amount}', formatEUR(unsortedTotal))}
                          </span>
                        )}
                        {g.unrecoveredSpent > 0 && (
                          <span>
                            {tb.unrecoveredDeducted.replace(
                              '{amount}',
                              formatEUR(g.unrecoveredSpent)
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Macro-Categories Overview */}
              {sortedOverviewCategories.length > 0 && (
                <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-semibold text-sm text-zinc-950 dark:text-white">
                      {tb.macroCategoriesTitle} ({sortedOverviewCategories.length})
                    </h4>
                  </div>

                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 border border-zinc-200/80 dark:border-zinc-800 rounded-xl overflow-hidden">
                    {sortedOverviewCategories.map(snap => {
                      const Icon = getIcon(snap.category.icon);
                      const catColor = resolveCategoryColor(snap.category);
                      const catName = getLocalizedCategoryName(
                        snap.category.id,
                        snap.category.name,
                        language
                      );

                      return (
                        <div
                          key={snap.category.id}
                          className="p-3 bg-white dark:bg-zinc-900 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                                style={{ backgroundColor: `${catColor}18`, color: catColor }}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </div>
                              <span className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                                {catName}
                              </span>
                              {renderStatusPill(snap.status)}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-xs font-mono font-bold tabular-nums ${
                                  snap.status === 'over'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : snap.status === 'warning'
                                    ? 'text-orange-600 dark:text-orange-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {snap.overage > 0
                                  ? tb.overLimitLabel.replace('{amount}', formatEUR(snap.overage))
                                  : tb.remainingLabel.replace(
                                      '{amount}',
                                      formatEUR(snap.remaining)
                                    )}
                              </span>
                              <button
                                type="button"
                                onClick={() => jumpToEditCategory(snap.category.id)}
                                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                title={tb.editBudgetBtn}
                                aria-label={tb.editBudgetBtn}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <BudgetProgressBar meter={snap} variant="compact" />

                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                            <span>
                              {formatEUR(snap.spent)}
                              {snap.committedRecurring > 0 && (
                                <span className="text-amber-600 dark:text-amber-400">
                                  {' '}
                                  + {formatEUR(snap.committedRecurring)}
                                </span>
                              )}{' '}
                              {tb.ofLimitLabel.replace('{limit}', formatEUR(snap.effectiveLimit))}
                            </span>
                            {snap.rolloverEnabled && Math.abs(snap.rolloverDelta) > 0.005 && (
                              <span>
                                {tb.rolloverBadge.replace(
                                  '{delta}',
                                  `${snap.rolloverDelta >= 0 ? '+' : ''}${formatEUR(
                                    snap.rolloverDelta
                                  )}`
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tag & Project Budgets Overview */}
              {sortedOverviewTags.length > 0 && (
                <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-semibold text-sm text-zinc-950 dark:text-white">
                      {tb.tagBudgetsTitle} ({sortedOverviewTags.length})
                    </h4>
                  </div>

                  <div className="space-y-2.5">
                    {sortedOverviewTags.map(snap => (
                      <div
                        key={snap.tag.id}
                        className="p-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/40 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-base shrink-0">
                              <EmojiGlyph emoji={snap.tag.emoji} fallback="🏷️" />
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                                  #{snap.tag.name}
                                </span>
                                {renderStatusPill(snap.status)}
                              </div>
                              <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 flex-wrap">
                                <span>
                                  {snap.mode === 'project'
                                    ? snap.windowStartStr && snap.windowEndStr
                                      ? tb.projectDates
                                          .replace('{start}', snap.windowStartStr)
                                          .replace('{end}', snap.windowEndStr)
                                      : tb.modeProject
                                    : tb.modeMonthly}
                                </span>
                                {snap.rule.isolateFromCategories && (
                                  <span>· {tb.isolatedBadge}</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-xs font-mono font-bold tabular-nums ${
                                snap.status === 'over'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : snap.status === 'warning'
                                  ? 'text-orange-600 dark:text-orange-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {snap.overage > 0
                                ? tb.overLimitLabel.replace('{amount}', formatEUR(snap.overage))
                                : tb.remainingLabel.replace('{amount}', formatEUR(snap.remaining))}
                            </span>
                            <button
                              type="button"
                              onClick={() => jumpToEditTag(snap.tag.id)}
                              className="px-2.5 py-1 rounded-lg text-xs font-semibold text-zinc-700 dark:text-zinc-200 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700 flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>{tb.editBudgetBtn}</span>
                            </button>
                          </div>
                        </div>

                        <BudgetProgressBar meter={snap} variant="compact" />

                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          <span>
                            {formatEUR(snap.spent)}
                            {snap.committedRecurring > 0 && (
                              <span className="text-amber-600 dark:text-amber-400">
                                {' '}
                                + {formatEUR(snap.committedRecurring)}
                              </span>
                            )}{' '}
                            {tb.ofLimitLabel.replace('{limit}', formatEUR(snap.effectiveLimit))}
                          </span>
                          {(snap.rule.excludedCategoryIds?.length ?? 0) > 0 && (
                            <span>
                              {tb.excludedCountBadge.replace(
                                '{count}',
                                String(snap.rule.excludedCategoryIds!.length)
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE B: EDIT & SETUP (With guided hints & explicit Save/Edit flows)   */}
      {/* =================================================================== */}
      {viewMode === 'edit' && (
        <div
          className={`space-y-4 transition-opacity ${
            budgetConfig.enabled ? 'opacity-100' : 'opacity-75'
          }`}
        >
          {/* 2. Global Monthly Cap & Cycle Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div>
                <h4 className="font-semibold text-sm text-zinc-950 dark:text-white">
                  {tb.globalCapTitle}
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  {showAllGuides ? tb.guideGlobalCap : tb.globalCapDesc}
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0">
                {tb.cycleRange
                  .replace('{start}', currentCycle.cycleStartStr.slice(5))
                  .replace('{end}', currentCycle.cycleEndStr.slice(5))}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Overall monthly cap input + Save */}
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-1.5">
                  {tb.globalCapTitle}
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex items-center flex-1">
                    <span className="absolute left-3 text-xs font-semibold text-zinc-400 select-none">
                      {mainCurrencySymbol}
                    </span>
                    <input
                      ref={globalCapInputRef}
                      type="text"
                      inputMode="decimal"
                      value={globalLimitDraft}
                      onChange={e => setGlobalLimitDraft(normalizeDecimalInput(e.target.value))}
                      onBlur={() => commitGlobalLimit(globalLimitDraft)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      placeholder={tb.globalCapPlaceholder}
                      className="w-full pl-8 pr-8 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono tabular-nums text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                    />
                    {globalLimitDraft && (
                      <button
                        type="button"
                        onClick={() => commitGlobalLimit('')}
                        className="absolute right-2.5 p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                        aria-label={t.common.delete}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => commitGlobalLimit(globalLimitDraft)}
                    className={`px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 flex items-center gap-1 ${
                      globalJustSaved
                        ? 'bg-emerald-600 text-white'
                        : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{globalJustSaved ? tb.savedBadge : t.common.save}</span>
                  </button>
                </div>
              </div>

              {/* Cycle start day */}
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-1.5">
                  {tb.cycleStartDay}
                </label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={clampCycleStartDay(budgetConfig.cycleStartDay)}
                    onChange={e =>
                      updateBudgetConfig(prev => ({
                        ...prev,
                        cycleStartDay: clampCycleStartDay(Number(e.target.value)),
                      }))
                    }
                    className="w-full pl-8 pr-8 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-semibold text-zinc-950 dark:text-zinc-100 appearance-none focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400 cursor-pointer"
                  >
                    {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                      <option key={day} value={day}>
                        {tb.dayLabel.replace('{day}', String(day))}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                  {tb.cycleStartDayHint}
                </p>
              </div>
            </div>

            {/* Included Accounts */}
            <div className="pt-1 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {tb.includedAccounts}
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {isCustomAccounts
                    ? tb.selectedAccountsCount
                        .replace('{count}', String(effectiveIncludedIds.size))
                        .replace('{total}', String(activeAccounts.length))
                    : tb.allActiveAccounts}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {tb.guideAccounts}
              </p>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => updateBudgetConfig(prev => ({ ...prev, includedAccountIds: undefined }))}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    !isCustomAccounts
                      ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                      : 'bg-zinc-50 dark:bg-zinc-800/70 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {tb.allActiveAccounts}
                </button>
                {activeAccounts.map(acc => {
                  const isSelected = effectiveIncludedIds.has(acc.id);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => handleToggleAccount(acc.id)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white border-zinc-300 dark:border-zinc-600 shadow-2xs'
                          : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-400 dark:text-zinc-500 border-zinc-200/70 dark:border-zinc-800 opacity-70 hover:opacity-100'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: acc.color }}
                      />
                      <span className="truncate max-w-[140px]">{acc.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pre-allocate Recurring toggle */}
            <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Repeat className="w-4 h-4 text-zinc-500 dark:text-zinc-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-900 dark:text-white">
                    {tb.preallocateRecurring}
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed mt-0.5">
                    {tb.preallocateRecurringDesc}
                  </p>
                </div>
              </div>
              <BudgetToggle
                checked={Boolean(budgetConfig.preallocateRecurring)}
                onChange={preallocateRecurring =>
                  updateBudgetConfig(prev => ({ ...prev, preallocateRecurring }))
                }
                ariaLabel={tb.preallocateRecurring}
              />
            </div>
          </div>

          {/* 3. Macro-Category Limits Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
              <div className="min-w-0">
                <h4 className="font-semibold text-sm text-zinc-950 dark:text-white">
                  {tb.macroCategoriesTitle}
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  {showAllGuides ? tb.guideCategories : tb.macroCategoriesDesc}
                </p>
                {totalAllocatedToCategories > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                    {budgetConfig.globalMonthlyLimit && budgetConfig.globalMonthlyLimit > 0 ? (
                      <>
                        <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                          {tb.allocatedVsGlobal
                            .replace('{allocated}', formatEUR(totalAllocatedToCategories))
                            .replace('{global}', formatEUR(budgetConfig.globalMonthlyLimit))}
                        </span>
                        {totalAllocatedToCategories <= budgetConfig.globalMonthlyLimit ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            ·{' '}
                            {tb.unallocatedInGlobal.replace(
                              '{amount}',
                              formatEUR(
                                round2(budgetConfig.globalMonthlyLimit - totalAllocatedToCategories)
                              )
                            )}
                          </span>
                        ) : (
                          <span className="text-orange-600 dark:text-orange-400">
                            ·{' '}
                            {tb.overGlobalAllocation.replace(
                              '{amount}',
                              formatEUR(
                                round2(totalAllocatedToCategories - budgetConfig.globalMonthlyLimit)
                              )
                            )}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="font-semibold text-zinc-600 dark:text-zinc-400">
                        {tb.allocatedTotalOnly.replace(
                          '{allocated}',
                          formatEUR(totalAllocatedToCategories)
                        )}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowCalibratePanel(prev => !prev)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer self-start"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{tb.calibrateFromAverages}</span>
              </button>
            </div>

            {showAllGuides && (
              <p className="text-[11px] text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/60 rounded-xl px-3 py-2 leading-relaxed">
                {tb.guideCalibrate} · {tb.guideRollover}
              </p>
            )}

            {/* Calibration preview accordion */}
            <AnimatePresence initial={false}>
              {showCalibratePanel && calibrationResult && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={ACCORDION_TRANSITION}
                  className="overflow-hidden"
                >
                  <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {tb.calibratePreviewTitle.replace(
                          '{cycles}',
                          String(Math.max(1, calibrationResult.cycleCount))
                        )}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        {formatEUR(calibrationResult.totalAverageSpend)}/{isIt ? 'mese' : 'mo'}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {tb.guideCalibrate}
                    </p>

                    {calibrationResult.cycleCount === 0 ? (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {tb.calibrateNoHistory}
                      </p>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1">
                          {expenseCategories.map(({ cat }) => {
                            const avg = calibrationResult.averagesByCategory[cat.id] || 0;
                            if (avg <= 0) return null;
                            return (
                              <div
                                key={cat.id}
                                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="truncate text-zinc-700 dark:text-zinc-300">
                                  {getLocalizedCategoryName(cat.id, cat.name, language)}
                                </span>
                                <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-white shrink-0">
                                  {formatEUR(avg)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setShowCalibratePanel(false)}
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            {t.common.cancel}
                          </button>
                          <button
                            type="button"
                            onClick={handleApplyCalibration}
                            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{tb.calibrateApplySelected}</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Macro-categories list */}
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 border border-zinc-200/80 dark:border-zinc-800 rounded-xl overflow-hidden">
              {expenseCategories.map(({ cat, groupName }) => {
                const Icon = getIcon(cat.icon);
                const catColor = resolveCategoryColor(cat);
                const catName = getLocalizedCategoryName(cat.id, cat.name, language);
                const rule = budgetConfig.categoryLimits[cat.id];
                const snap = displaySnapshot.categories[cat.id];
                const draft = catDrafts[cat.id] ?? '';
                const hasLimit = Boolean(rule && rule.limit > 0);
                const parsedDraft = draft.trim() ? round2(parseItalianNumber(draft.trim())) : 0;
                const isDirty =
                  (hasLimit && Math.abs((rule?.limit || 0) - parsedDraft) > 0.005 && parsedDraft > 0) ||
                  (!hasLimit && parsedDraft > 0);

                return (
                  <div
                    key={cat.id}
                    ref={el => {
                      catRowRefs.current[cat.id] = el;
                    }}
                    className={`p-3 space-y-2 transition-colors ${
                      highlightedCatId === cat.id
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                        : 'bg-white dark:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div
                          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                          style={{ backgroundColor: `${catColor}18`, color: catColor }}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                              {catName}
                            </span>
                            {justSavedCatId === cat.id && (
                              <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                ✓ {tb.savedBadge}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">
                            {groupName}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="relative flex items-center w-24 sm:w-28">
                          <span className="absolute left-2.5 text-[11px] font-semibold text-zinc-400 select-none">
                            {mainCurrencySymbol}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={draft}
                            onChange={e =>
                              setCatDrafts(prev => ({
                                ...prev,
                                [cat.id]: normalizeDecimalInput(e.target.value),
                              }))
                            }
                            onBlur={() => commitCategoryLimit(cat.id, draft)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            placeholder={tb.limitPlaceholder}
                            className="w-full pl-6 pr-6 py-1.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs font-mono tabular-nums text-right text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                          />
                          {draft && (
                            <button
                              type="button"
                              onClick={() => {
                                setCatDrafts(prev => {
                                  const copy = { ...prev };
                                  delete copy[cat.id];
                                  return copy;
                                });
                                commitCategoryLimit(cat.id, '');
                              }}
                              className="absolute right-1.5 p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                              aria-label={tb.removeBudget}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        {isDirty && (
                          <button
                            type="button"
                            onMouseDown={e => {
                              // Save before input blur fires so click is immediate and crisp
                              e.preventDefault();
                              commitCategoryLimit(cat.id, draft);
                            }}
                            className="px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer shrink-0"
                          >
                            {t.common.save}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Countdown bar + remaining/overage inline on active categories */}
                    {hasLimit && snap && (
                      <div className="pl-10 space-y-1">
                        <BudgetProgressBar meter={snap} variant="compact" />
                        <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums">
                          <span className="text-zinc-500 dark:text-zinc-400">
                            {formatEUR(snap.spent)}
                            {snap.committedRecurring > 0
                              ? ` + ${formatEUR(snap.committedRecurring)}`
                              : ''}{' '}
                            / {formatEUR(snap.effectiveLimit)}
                          </span>
                          <span
                            className={`font-bold ${
                              snap.status === 'over'
                                ? 'text-rose-600 dark:text-rose-400'
                                : snap.status === 'warning'
                                ? 'text-orange-600 dark:text-orange-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {snap.overage > 0
                              ? tb.overLimitLabel.replace('{amount}', formatEUR(snap.overage))
                              : tb.remainingLabel.replace('{amount}', formatEUR(snap.remaining))}
                          </span>
                        </div>
                      </div>
                    )}

                    {hasLimit && rule && (
                      <div className="pl-10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <label
                          className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300 cursor-pointer select-none"
                          title={tb.guideRollover}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(rule.rolloverEnabled)}
                            onChange={e => toggleCategoryRollover(cat.id, e.target.checked)}
                            className="w-3.5 h-3.5 rounded accent-zinc-950 dark:accent-zinc-100 cursor-pointer"
                          />
                          <span>{tb.rolloverLabel}</span>
                        </label>

                        {rule.rolloverEnabled && (
                          <div className="flex items-center gap-2">
                            {snap && Math.abs(snap.rolloverDelta) > 0.005 && (
                              <span
                                className={`font-mono tabular-nums font-medium ${
                                  snap.rolloverDelta >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {snap.rolloverDelta >= 0 ? '+' : ''}
                                {formatEUR(snap.rolloverDelta)}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => resetCategoryRollover(cat.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{tb.resetRollover}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Tag & Project Budgets Card (Explicit Save & Prominent Edit) */}
          <div
            ref={tagSectionRef}
            className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3.5"
          >
            <div>
              <h4 className="font-semibold text-sm text-zinc-950 dark:text-white">
                {tb.tagBudgetsTitle}
              </h4>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                {showAllGuides ? tb.guideTagMode : tb.tagBudgetsDesc}
              </p>
            </div>

            {sortedTags.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 italic">
                {tb.noTagsAvailable}
              </p>
            ) : (
              <>
                {/* Add tag budget picker (opens explicit Configure & Save form!) */}
                {unbudgetedTagItems.length > 0 && !tagDraftForm && (
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <select
                        value={selectedTagToAdd}
                        onChange={e => {
                          const id = e.target.value;
                          setSelectedTagToAdd(id);
                          if (id) {
                            startNewTagBudgetDraft(id);
                          }
                        }}
                        className="w-full pl-3 pr-8 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-medium text-zinc-900 dark:text-zinc-100 appearance-none focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400 cursor-pointer"
                      >
                        <option value="">{tb.addTagBudget}...</option>
                        {unbudgetedTagItems.map(tg => (
                          <option key={tg.id} value={tg.id}>
                            {tg.emoji} #{tg.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                    <button
                      type="button"
                      disabled={!selectedTagToAdd}
                      onClick={() => startNewTagBudgetDraft(selectedTagToAdd)}
                      className="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 disabled:opacity-40 flex items-center gap-1 cursor-pointer disabled:cursor-default shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isIt ? 'Configura' : 'Configure'}</span>
                    </button>
                  </div>
                )}

                {/* Explicit Tag Budget Add / Edit Form with Clear SAVE Button */}
                {tagDraftForm && (() => {
                  const targetTag = sortedTags.find(tg => tg.id === tagDraftForm.tagId);
                  if (!targetTag) return null;
                  return (
                    <div className="p-4 rounded-2xl border-2 border-zinc-950/80 dark:border-zinc-200/70 bg-zinc-50/90 dark:bg-zinc-950/60 space-y-3.5 shadow-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-lg shrink-0">
                            <EmojiGlyph emoji={targetTag.emoji} fallback="🏷️" />
                          </span>
                          <span className="text-xs sm:text-sm font-bold text-zinc-950 dark:text-white truncate">
                            {tagDraftForm.isNew
                              ? tb.newTagBudgetTitle.replace('{name}', targetTag.name)
                              : tb.editingTagTitle.replace('{name}', targetTag.name)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTagDraftForm(null)}
                          className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                          aria-label={t.common.cancel}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Mode & Amount */}
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_150px] gap-2.5">
                          <div className="flex p-0.5 rounded-xl bg-zinc-200/70 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700/80">
                            {(['monthly', 'project'] as BudgetPeriodMode[]).map(mode => {
                              const active = tagDraftForm.mode === mode;
                              return (
                                <button
                                  key={mode}
                                  type="button"
                                  onClick={() =>
                                    setTagDraftForm(prev =>
                                      prev
                                        ? {
                                            ...prev,
                                            mode,
                                            rolloverEnabled:
                                              mode === 'project' ? false : prev.rolloverEnabled,
                                          }
                                        : null
                                    )
                                  }
                                  className={`flex-1 py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                                  }`}
                                >
                                  {mode === 'monthly' ? tb.modeMonthly : tb.modeProject}
                                </button>
                              );
                            })}
                          </div>

                          <div className="relative flex items-center">
                            <span className="absolute left-3 text-xs font-semibold text-zinc-400 select-none">
                              {mainCurrencySymbol}
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              autoFocus
                              value={tagDraftForm.limitInput}
                              onChange={e =>
                                setTagDraftForm(prev =>
                                  prev
                                    ? {
                                        ...prev,
                                        limitInput: normalizeDecimalInput(e.target.value),
                                        error: undefined,
                                      }
                                    : null
                                )
                              }
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveTagBudgetForm();
                                }
                              }}
                              placeholder="200"
                              className="w-full pl-7 pr-3 py-2 bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 rounded-xl text-xs font-mono font-bold tabular-nums text-right text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          {tb.guideTagMode}
                        </p>
                        {tagDraftForm.error && (
                          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                            {tagDraftForm.error}
                          </p>
                        )}
                      </div>

                      {/* Dates for Project OR Rollover for Monthly */}
                      {tagDraftForm.mode === 'project' ? (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                              {tb.startDate} ({t.common.optional})
                            </label>
                            <input
                              type="date"
                              value={tagDraftForm.startDate}
                              onChange={e =>
                                setTagDraftForm(prev =>
                                  prev ? { ...prev, startDate: e.target.value } : null
                                )
                              }
                              className="w-full px-2.5 py-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg text-[11px] font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                              {tb.endDate} ({t.common.optional})
                            </label>
                            <input
                              type="date"
                              value={tagDraftForm.endDate}
                              onChange={e =>
                                setTagDraftForm(prev =>
                                  prev ? { ...prev, endDate: e.target.value } : null
                                )
                              }
                              className="w-full px-2.5 py-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg text-[11px] font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none"
                            />
                          </div>
                        </div>
                      ) : (
                        <label className="flex items-start gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={tagDraftForm.rolloverEnabled}
                            onChange={e =>
                              setTagDraftForm(prev =>
                                prev ? { ...prev, rolloverEnabled: e.target.checked } : null
                              )
                            }
                            className="w-3.5 h-3.5 mt-0.5 rounded accent-zinc-950 dark:accent-zinc-100 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-zinc-900 dark:text-white block">
                              {tb.rolloverLabel}
                            </span>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                              {tb.guideRollover}
                            </span>
                          </div>
                        </label>
                      )}

                      {/* Isolate from categories */}
                      <label className="flex items-start gap-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={tagDraftForm.isolateFromCategories}
                          onChange={e =>
                            setTagDraftForm(prev =>
                              prev
                                ? { ...prev, isolateFromCategories: e.target.checked }
                                : null
                            )
                          }
                          className="w-3.5 h-3.5 mt-0.5 rounded accent-zinc-950 dark:accent-zinc-100 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-zinc-900 dark:text-white flex items-center gap-1">
                            <Shield className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span>{tb.isolateFromCategories}</span>
                          </span>
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block leading-relaxed">
                            {tb.guideTagIsolate}
                          </span>
                        </div>
                      </label>

                      {/* Excluded categories */}
                      <div className="pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                        <button
                          type="button"
                          onClick={() => setShowDraftExclusions(prev => !prev)}
                          className="w-full flex items-center justify-between text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
                        >
                          <span>{tb.excludedCategories}</span>
                          <span className="font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                            {tagDraftForm.excludedCategoryIds.length > 0
                              ? `${tagDraftForm.excludedCategoryIds.length}`
                              : tb.excludedCategoriesNone}
                          </span>
                        </button>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                          {tb.guideTagExclude}
                        </p>

                        <AnimatePresence initial={false}>
                          {showDraftExclusions && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={ACCORDION_TRANSITION}
                              className="overflow-hidden"
                            >
                              <div className="pt-2 flex flex-wrap gap-1.5">
                                {expenseCategories.map(({ cat }) => {
                                  const isExcluded =
                                    tagDraftForm.excludedCategoryIds.includes(cat.id);
                                  const catName = getLocalizedCategoryName(
                                    cat.id,
                                    cat.name,
                                    language
                                  );
                                  return (
                                    <button
                                      key={cat.id}
                                      type="button"
                                      onClick={() =>
                                        setTagDraftForm(prev => {
                                          if (!prev) return null;
                                          const cur = new Set(prev.excludedCategoryIds);
                                          if (cur.has(cat.id)) cur.delete(cat.id);
                                          else cur.add(cat.id);
                                          return {
                                            ...prev,
                                            excludedCategoryIds: Array.from(cur),
                                          };
                                        })
                                      }
                                      className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                                        isExcluded
                                          ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 border-orange-300 dark:border-orange-800'
                                          : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                      }`}
                                    >
                                      {isExcluded ? '✕ ' : ''}
                                      {catName}
                                    </button>
                                  );
                                })}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      {/* Prominent SAVE / CANCEL / REMOVE row */}
                      <div className="pt-2 border-t border-zinc-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                        {!tagDraftForm.isNew ? (
                          <button
                            type="button"
                            onClick={() => removeTagBudget(tagDraftForm.tagId)}
                            className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{tb.removeBudget}</span>
                          </button>
                        ) : (
                          <span />
                        )}

                        <div className="flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            onClick={() => setTagDraftForm(null)}
                            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            {t.common.cancel}
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveTagBudgetForm}
                            className="px-4 py-2 rounded-xl text-xs font-bold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center gap-1.5 shadow-xs cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>
                              {tagDraftForm.isNew ? tb.saveBudgetBtn : tb.saveChangesBtn}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Saved Tag Budgets List (with Live Countdown Bar & Big Edit Button) */}
                {budgetedTagItems.length > 0 && (
                  <div className="space-y-2.5">
                    {budgetedTagItems.map(tg => {
                      if (tagDraftForm?.tagId === tg.id) return null;
                      const rule = budgetConfig.tagBudgets[tg.id];
                      if (!rule) return null;
                      const snap = displaySnapshot.tags[tg.id];

                      return (
                        <div
                          key={tg.id}
                          className="p-3.5 rounded-xl border border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/40 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-base shrink-0">
                                <EmojiGlyph emoji={tg.emoji} fallback="🏷️" />
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                                    #{tg.name}
                                  </span>
                                  {snap && renderStatusPill(snap.status)}
                                </div>
                                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {rule.mode === 'project'
                                    ? rule.startDate && rule.endDate
                                      ? tb.projectDates
                                          .replace('{start}', rule.startDate)
                                          .replace('{end}', rule.endDate)
                                      : tb.modeProject
                                    : tb.modeMonthly}
                                  {rule.isolateFromCategories ? ` · ${tb.isolatedBadge}` : ''}
                                  {(rule.excludedCategoryIds?.length ?? 0) > 0
                                    ? ` · ${tb.excludedCountBadge.replace(
                                        '{count}',
                                        String(rule.excludedCategoryIds!.length)
                                      )}`
                                    : ''}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditTagBudget(tg.id)}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center gap-1.5 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{tb.editBudgetBtn}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => removeTagBudget(tg.id)}
                                className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-colors cursor-pointer"
                                title={tb.removeBudget}
                                aria-label={tb.removeBudget}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {snap && (
                            <div className="space-y-1">
                              <BudgetProgressBar meter={snap} variant="compact" />
                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                                <span className="text-zinc-500 dark:text-zinc-400">
                                  {formatEUR(snap.spent)}
                                  {snap.committedRecurring > 0
                                    ? ` + ${formatEUR(snap.committedRecurring)}`
                                    : ''}{' '}
                                  / {formatEUR(snap.effectiveLimit)}
                                </span>
                                <span
                                  className={`font-bold ${
                                    snap.status === 'over'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : snap.status === 'warning'
                                      ? 'text-orange-600 dark:text-orange-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {snap.overage > 0
                                    ? tb.overLimitLabel.replace('{amount}', formatEUR(snap.overage))
                                    : tb.remainingLabel.replace(
                                        '{amount}',
                                        formatEUR(snap.remaining)
                                      )}
                                </span>
                              </div>
                            </div>
                          )}

                          {rule.mode === 'monthly' && rule.rolloverEnabled && (
                            <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-zinc-200/60 dark:border-zinc-800/80">
                              <span className="text-zinc-500 dark:text-zinc-400">
                                {snap && Math.abs(snap.rolloverDelta) > 0.005
                                  ? tb.rolloverBadge.replace(
                                      '{delta}',
                                      `${snap.rolloverDelta >= 0 ? '+' : ''}${formatEUR(
                                        snap.rolloverDelta
                                      )}`
                                    )
                                  : tb.rolloverLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => resetTagRollover(tg.id)}
                                className="inline-flex items-center gap-1 font-semibold text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>{tb.resetRollover}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {budgetedTagItems.length === 0 && !tagDraftForm && (
                  <div className="flex items-center gap-2 text-xs text-zinc-400 dark:text-zinc-500 py-1">
                    <TagIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tb.guideTagMode}</span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* 5. Reset All Budgeting Danger Zone */}
          {(hasAnyBudgetRules ||
            budgetConfig.enabled ||
            budgetConfig.preallocateRecurring ||
            budgetConfig.cycleStartDay !== 1 ||
            (budgetConfig.includedAccountIds && budgetConfig.includedAccountIds.length > 0)) && (
            <div className="p-4 rounded-2xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/15 space-y-2.5">
              {!confirmResetAll ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                      {tb.resetAllBtn}
                    </div>
                    <p className="text-[11px] text-rose-600/80 dark:text-rose-400/80 mt-0.5">
                      {tb.resetAllConfirmDesc}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(true)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 transition-colors cursor-pointer shrink-0 flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{tb.resetAllBtn}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-bold text-rose-700 dark:text-rose-300">
                        {tb.resetAllConfirmTitle}
                      </div>
                      <p className="text-[11px] text-rose-600/85 dark:text-rose-400/85 mt-0.5">
                        {tb.resetAllConfirmDesc}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmResetAll(false)}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetAllBudgeting}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                    >
                      {tb.resetAllConfirmAction}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
