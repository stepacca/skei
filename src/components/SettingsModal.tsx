import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, LayoutGroup, MotionConfig, useDragControls } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { RecurringMovement, CategoryItem, CategoryKind, Account, Person, TagItem } from '../types';
import { TagEditModal } from './TagEditModal';
import { AccountEditModal } from './AccountEditModal';
import { PersonEditModal } from './PersonEditModal';
import { CategoryEditModal } from './CategoryEditModal';
import { RecurringManageModal } from './RecurringManageModal';
import { CurrencyPickerModal } from './CurrencyPickerModal';
import { BalanceCheckModal } from './BalanceCheckModal';
import { formatFrequencyLabel, estimateMonthlyCost } from '../utils/recurring';
import { getCurrencyInfo } from '../utils/currencies';
import {
  getOverallReconciliationStatus,
  getAccountCheckupStatus,
} from '../utils/reconciliation';
import {
  X,
  Settings,
  SlidersHorizontal,
  LayoutGrid,
  Tag,
  CreditCard,
  Users,
  Database,
  Cloud,
  Download,
  Upload,
  RotateCcw,
  Pin,
  ChevronRight,
  ChevronLeft,
  Plus,
  Landmark,
  HardDrive,
  AlertOctagon,
  Trash2,
  GripVertical,
  ChevronUp,
  ChevronDown,
  Repeat,
  Play,
  Pause,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
  Clock,
  Edit2,
  Check,
  Sun,
  Moon,
  Laptop,
  Globe,
  BookOpen,
  MessageSquare,
  Sliders,
  Mic,
  ImagePlus,
  Scale,
  CheckCircle2,
} from 'lucide-react';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import { PWAInstallButton } from './PWAInstallButton';
import { SyncHubCard } from './SyncHubCard';
import { useTheme } from '../context/ThemeContext';
import { useAISettings } from '../hooks/useAISettings';
import { ACCORDION_TRANSITION, BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import { ReorderList } from './ReorderList';

const getEntityId = <T extends { id: string }>(item: T) => item.id;

export type SettingsInitialTab =
  | 'overview'
  | 'groups'
  | 'categories'
  | 'accounts'
  | 'recurring'
  | 'people'
  | 'data'
  | 'assistant';

type SettingsSection =
  | 'general'
  | 'assistant'
  | 'accounts'
  | 'categories'
  | 'tags'
  | 'people'
  | 'recurring'
  | 'data';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsInitialTab;
}

const mapInitialTabToSection = (tab?: SettingsInitialTab): SettingsSection => {
  switch (tab) {
    case 'groups':
      return 'tags';
    case 'categories':
    case 'accounts':
    case 'recurring':
    case 'people':
    case 'data':
    case 'assistant':
      return tab;
    case 'overview':
    default:
      return 'general';
  }
};

const SPRING_PILL = { type: 'spring' as const, stiffness: 420, damping: 28, mass: 0.8 };
const SPRING_LIST = { type: 'spring' as const, stiffness: 460, damping: 32, mass: 0.85 };
const SPRING_TAP = { type: 'spring' as const, stiffness: 520, damping: 24 };
const EASE_SETTLE = [0.16, 1, 0.3, 1] as const;

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'overview',
}) => {
  const {
    currentUser,
    cloudSyncStatus,
    tags,
    tagSummaries,
    categoryGroups,
    accounts,
    transactions,
    people,
    recurringMovements,
    totalPendingOwed,
    calculatedBalances,
    personDebtSummaries,
    mainCurrency,
    setMainCurrency,
    formatCurrency,
    formatEUR,
    exportCSV,
    exportJSON,
    importJSON,
    clearDeviceCacheAndSignOut,
    resetCloudDatabase,
    reorderAccounts,
    reorderTags,
    reorderPeople,
    reorderCategories,
    setDefaultAccount,
    togglePinTag,
    deleteRecurringMovement,
    toggleRecurringMovementActive,
    addSubcategory,
    updateSubcategory,
    deleteSubcategory,
    openOnboardingTour,
  } = useLedger();

  const { theme, resolvedTheme, setTheme } = useTheme();
  const {
    assistantEnabled,
    showAdvancedSelector,
    setAssistantEnabled,
    setShowAdvancedSelector,
  } = useAISettings();

  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [activeSection, setActiveSection] = useState<SettingsSection>(() =>
    mapInitialTabToSection(initialTab)
  );
  const [mobilePane, setMobilePane] = useState<'menu' | 'detail'>(() =>
    initialTab && initialTab !== 'overview' ? 'detail' : 'menu'
  );
  const [mobileNavDir, setMobileNavDir] = useState<1 | -1>(1);

  useEffect(() => {
    if (isOpen) {
      setActiveSection(mapInitialTabToSection(initialTab));
      setMobilePane(initialTab && initialTab !== 'overview' ? 'detail' : 'menu');
      setMobileNavDir(1);
    }
  }, [isOpen, initialTab]);

  const dragControls = useDragControls();

  const [justMovedId, setJustMovedId] = useState<string | null>(null);

  const triggerMovedHighlight = (id: string) => {
    setJustMovedId(id);
    setTimeout(() => {
      setJustMovedId(prev => (prev === id ? null : prev));
    }, 480);
  };

  // Lock background page scroll (both PC trackpad/wheel and mobile touch) while Settings is open
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const scrollY = window.scrollY;
    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscroll = body.style.overscrollBehavior;
    const prevBodyPosition = body.style.position;
    const prevBodyTop = body.style.top;
    const prevBodyLeft = body.style.left;
    const prevBodyRight = body.style.right;
    const prevBodyWidth = body.style.width;

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscroll;
      body.style.position = prevBodyPosition;
      body.style.top = prevBodyTop;
      body.style.left = prevBodyLeft;
      body.style.right = prevBodyRight;
      body.style.width = prevBodyWidth;
      window.scrollTo({ top: scrollY, behavior: 'instant' as ScrollBehavior });
    };
  }, [isOpen]);

  // Unified single-entity Edit Modals
  const [isAccountEditModalOpen, setIsAccountEditModalOpen] = useState(false);
  const [selectedAccountForEdit, setSelectedAccountForEdit] = useState<Account | null>(null);

  const [isPersonEditModalOpen, setIsPersonEditModalOpen] = useState(false);
  const [selectedPersonForEdit, setSelectedPersonForEdit] = useState<Person | null>(null);

  const [isCategoryEditModalOpen, setIsCategoryEditModalOpen] = useState(false);
  const [selectedCategoryForEdit, setSelectedCategoryForEdit] = useState<CategoryItem | null>(null);

  const [isTagEditModalOpen, setIsTagEditModalOpen] = useState(false);
  const [selectedTagForEdit, setSelectedTagForEdit] = useState<TagItem | null>(null);

  const [isCurrencyPickerOpen, setIsCurrencyPickerOpen] = useState(false);

  const [isBalanceCheckOpen, setIsBalanceCheckOpen] = useState(false);
  const [balanceCheckInitialAccountId, setBalanceCheckInitialAccountId] = useState<string | null>(null);

  // Recurring management states
  const [isRecurringModalOpen, setIsRecurringModalOpen] = useState(false);
  const [modalEditingRecurring, setModalEditingRecurring] = useState<RecurringMovement | null>(null);
  const [recurringToDelete, setRecurringToDelete] = useState<RecurringMovement | null>(null);

  // Category view states
  const [categoryActiveKind, setCategoryActiveKind] = useState<CategoryKind>('expense');
  const [expandedCatIds, setExpandedCatIds] = useState<Record<string, boolean>>({});
  const [addingSubcatForCatId, setAddingSubcatForCatId] = useState<string | null>(null);
  const [newSubcatName, setNewSubcatName] = useState('');
  const [editingSubcat, setEditingSubcat] = useState<{
    catId: string;
    subId: string;
    name: string;
  } | null>(null);
  const [subcatToDelete, setSubcatToDelete] = useState<{
    catId: string;
    subId: string;
    name: string;
  } | null>(null);

  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [confirmWipeCloud, setConfirmWipeCloud] = useState(false);
  const [importStatus, setImportStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const monthlyRunRate = useMemo(() => estimateMonthlyCost(recurringMovements), [recurringMovements]);
  const activeAccounts = useMemo(() => accounts.filter(a => !a.isArchived), [accounts]);
  const reconciliationOverview = useMemo(
    () => getOverallReconciliationStatus(accounts, transactions),
    [accounts, transactions]
  );
  const sortedTags = useMemo(
    () => [...tags].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [tags]
  );

  // Keyboard Escape listener
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isAccountEditModalOpen) {
          setIsAccountEditModalOpen(false);
          setSelectedAccountForEdit(null);
        } else if (isPersonEditModalOpen) {
          setIsPersonEditModalOpen(false);
          setSelectedPersonForEdit(null);
        } else if (isCategoryEditModalOpen) {
          setIsCategoryEditModalOpen(false);
          setSelectedCategoryForEdit(null);
        } else if (isTagEditModalOpen) {
          setIsTagEditModalOpen(false);
          setSelectedTagForEdit(null);
        } else if (isRecurringModalOpen) {
          setIsRecurringModalOpen(false);
          setModalEditingRecurring(null);
        } else if (recurringToDelete) {
          setRecurringToDelete(null);
        } else if (subcatToDelete) {
          setSubcatToDelete(null);
        } else if (isCurrencyPickerOpen) {
          setIsCurrencyPickerOpen(false);
        } else if (isBalanceCheckOpen) {
          setIsBalanceCheckOpen(false);
          setBalanceCheckInitialAccountId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    isAccountEditModalOpen,
    isPersonEditModalOpen,
    isCategoryEditModalOpen,
    isTagEditModalOpen,
    isRecurringModalOpen,
    recurringToDelete,
    subcatToDelete,
    isCurrencyPickerOpen,
    isBalanceCheckOpen,
    onClose,
  ]);

  if (!isOpen || typeof document === 'undefined') return null;

  const totalCategories = categoryGroups.reduce((sum, g) => sum + g.categories.length, 0);
  const pinnedTag = sortedTags.find(g => g.isPinnedAlwaysActive && !g.isArchived);
  const currInfo = getCurrencyInfo(mainCurrency);

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async event => {
      try {
        const text = event.target?.result as string;
        const success = await importJSON(text);
        if (success) {
          setImportStatus({ type: 'success', message: 'Backup restored successfully!' });
        } else {
          setImportStatus({ type: 'error', message: 'Failed to parse backup JSON file.' });
        }
      } catch {
        setImportStatus({ type: 'error', message: 'Invalid file format.' });
      }
    };
    reader.readAsText(file);
    if (e.target) e.target.value = '';
  };

  // Subcategory helpers
  const toggleCatExpand = (catId: string) => {
    setExpandedCatIds(prev => ({ ...prev, [catId]: !prev[catId] }));
    setAddingSubcatForCatId(null);
    setEditingSubcat(null);
  };

  const handleAddSubcat = (catId: string) => {
    if (!newSubcatName.trim()) return;
    addSubcategory(catId, newSubcatName.trim());
    setNewSubcatName('');
    setAddingSubcatForCatId(null);
  };

  const handleSaveSubcatEdit = () => {
    if (!editingSubcat || !editingSubcat.name.trim()) return;
    updateSubcategory(editingSubcat.catId, editingSubcat.subId, editingSubcat.name.trim());
    setEditingSubcat(null);
  };

  const filteredCategoryGroups = categoryGroups.filter(g =>
    categoryActiveKind === 'income' ? g.kind === 'income' : g.kind !== 'income'
  );
  const allCategoriesOfKind: CategoryItem[] = filteredCategoryGroups.flatMap(g =>
    g.categories.filter(c => c.kind === categoryActiveKind || (!c.kind && categoryActiveKind === 'expense'))
  );

  // Navigation structure (3 logical groups)
  const navGroups: {
    title: string;
    items: {
      id: SettingsSection;
      label: string;
      description: string;
      mobileSummary: string;
      icon: React.ElementType;
      iconClass: string;
      count?: number;
      overdueBadge?: string;
    }[];
  }[] = [
    {
      title: 'Preferences',
      items: [
        {
          id: 'general',
          label: 'General',
          description: 'Theme appearance, display currency, and onboarding tour',
          mobileSummary: `${theme === 'system' ? 'System' : theme === 'dark' ? 'Dark' : 'Light'} · ${currInfo.code}`,
          icon: SlidersHorizontal,
          iconClass: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200',
        },
        {
          id: 'assistant',
          label: 'AI Assistant',
          description: 'Manage floating assistant, reasoning depth, and voice/OCR tools',
          mobileSummary: assistantEnabled
            ? showAdvancedSelector
              ? 'Enabled · Advanced selector'
              : 'Enabled · Auto routing'
            : 'Disabled',
          icon: MessageSquare,
          iconClass: 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950',
        },
      ],
    },
    {
      title: 'Ledger Setup',
      items: [
        {
          id: 'accounts',
          label: 'Accounts',
          description: 'Reorder accounts, check real balances, and set Quick Log default',
          mobileSummary: reconciliationOverview.isAnyOverdue
            ? `${activeAccounts.length} ${activeAccounts.length === 1 ? 'account' : 'accounts'} · Balance check due`
            : `${activeAccounts.length} ${activeAccounts.length === 1 ? 'account' : 'accounts'}`,
          icon: CreditCard,
          iconClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300',
          count: activeAccounts.length,
          overdueBadge: reconciliationOverview.isAnyOverdue ? '7d+' : undefined,
        },
        {
          id: 'categories',
          label: 'Categories',
          description: 'Customize expense & income categories and inline sub-tags',
          mobileSummary: `${totalCategories} categories · ${categoryGroups.length} groups`,
          icon: LayoutGrid,
          iconClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
          count: totalCategories,
        },
        {
          id: 'tags',
          label: 'Tags',
          description: 'Organize trips or projects, set budgets, and pin auto-tags',
          mobileSummary: pinnedTag
            ? `${sortedTags.length} tags · #${pinnedTag.name} pinned`
            : `${sortedTags.length} ${sortedTags.length === 1 ? 'tag' : 'tags'}`,
          icon: Tag,
          iconClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300',
          count: sortedTags.length,
        },
        {
          id: 'people',
          label: 'People',
          description: 'Manage contacts for split bills and owed balances',
          mobileSummary:
            totalPendingOwed > 0
              ? `${people.length} contacts · ${formatEUR(totalPendingOwed)} owed`
              : `${people.length} ${people.length === 1 ? 'contact' : 'contacts'}`,
          icon: Users,
          iconClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
          count: people.length,
        },
        {
          id: 'recurring',
          label: 'Recurring',
          description: 'Automated subscriptions, income, and scheduled transfers',
          mobileSummary: `${recurringMovements.filter(r => r.isActive).length} active · ${formatEUR(monthlyRunRate.monthlyExpenses)}/mo`,
          icon: Repeat,
          iconClass: 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300',
          count: recurringMovements.length,
        },
      ],
    },
    {
      title: 'Cloud & Data',
      items: [
        {
          id: 'data',
          label: 'Sync & Backup',
          description: 'Google Cloud sync status, JSON/CSV exports, and reset tools',
          mobileSummary:
            cloudSyncStatus === 'synced'
              ? 'Synced · Export & reset'
              : cloudSyncStatus === 'syncing'
              ? 'Syncing...'
              : 'Offline queue',
          icon: Database,
          iconClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
        },
      ],
    },
  ];

  const allNavItems = navGroups.flatMap(g => g.items);
  const currentSectionMeta = allNavItems.find(item => item.id === activeSection) || allNavItems[0];

  const openMobileSection = (sectionId: SettingsSection) => {
    setMobileNavDir(1);
    setActiveSection(sectionId);
    setMobilePane('detail');
  };

  const backToMobileMenu = () => {
    setMobileNavDir(-1);
    setMobilePane('menu');
  };

  // Contextual "+ Add" primary action for Ledger sections
  const renderSectionAction = () => {
    switch (activeSection) {
      case 'accounts':
        return (
          <button
            type="button"
            onClick={() => {
              setSelectedAccountForEdit(null);
              setIsAccountEditModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add Account</span>
          </button>
        );
      case 'categories':
        return (
          <button
            type="button"
            onClick={() => {
              setSelectedCategoryForEdit(null);
              setIsCategoryEditModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add Category</span>
          </button>
        );
      case 'tags':
        return (
          <button
            type="button"
            onClick={() => {
              setSelectedTagForEdit(null);
              setIsTagEditModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add Tag</span>
          </button>
        );
      case 'people':
        return (
          <button
            type="button"
            onClick={() => {
              setSelectedPersonForEdit(null);
              setIsPersonEditModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add Person</span>
          </button>
        );
      case 'recurring':
        return (
          <button
            type="button"
            onClick={() => {
              setModalEditingRecurring(null);
              setIsRecurringModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>New Rule</span>
          </button>
        );
      default:
        return null;
    }
  };

  // Shared Section Content Renderer
  const renderSectionContent = () => {
    switch (activeSection) {
      // =========================================================================
      // GENERAL
      // =========================================================================
      case 'general':
        return (
          <div className="space-y-4">
            {/* Appearance */}
            <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-800 dark:text-zinc-200 shrink-0">
                  {theme === 'dark' ? (
                    <Moon className="w-4 h-4 text-amber-400" />
                  ) : theme === 'light' ? (
                    <Sun className="w-4 h-4 text-amber-500" />
                  ) : (
                    <Laptop className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <span className="font-semibold text-zinc-950 dark:text-white text-sm block">
                    Appearance
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Choose Light, Dark, or follow your device setting
                  </span>
                </div>
              </div>

              <div className="flex items-center p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl border border-zinc-200/60 dark:border-zinc-700/60 self-start sm:self-auto">
                {(['light', 'dark', 'system'] as const).map(mode => {
                  const isSelected = theme === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTheme(mode)}
                      className={`relative px-3 py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'text-zinc-950 dark:text-white'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                      }`}
                    >
                      {isSelected && (
                        <motion.div
                          layoutId="settings-theme-pill"
                          transition={SPRING_PILL}
                          className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-700 shadow-2xs pointer-events-none"
                        />
                      )}
                      <span className="relative z-10">{mode}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Main Currency */}
            <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-900 dark:text-zinc-100 font-mono font-bold text-sm shrink-0">
                    {currInfo.symbol}
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold text-zinc-950 dark:text-white text-sm block">
                      Main Currency · <span className="font-mono">{currInfo.code}</span>
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate block">
                      {currInfo.name} · Preview:{' '}
                      <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatCurrency(1234.56)}
                      </span>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsCurrencyPickerOpen(true)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Change</span>
                </button>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed border-t border-zinc-100 dark:border-zinc-800 pt-3">
                Applies to balances, statistics, and new entries. Previously locked historical amounts remain unchanged.
              </p>
            </div>

            {/* App & Onboarding */}
            <div className="space-y-2.5 pt-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1 block">
                App &amp; Walkthrough
              </span>

              <PWAInstallButton variant="settings" />

              <button
                type="button"
                onClick={() => {
                  onClose();
                  openOnboardingTour();
                }}
                className="w-full p-4 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50/70 dark:hover:bg-zinc-800/50 text-left transition-colors flex items-center justify-between gap-3 group cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <BookOpen className="w-4 h-4 stroke-[2.1]" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-semibold text-zinc-950 dark:text-white text-sm block">
                      Welcome Tour &amp; Setup Guide
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 block truncate">
                      Replay the step-by-step walkthrough, currency, and account setup
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-zinc-100 group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            </div>
          </div>
        );

      // =========================================================================
      // AI ASSISTANT
      // =========================================================================
      case 'assistant':
        return (
          <div className="space-y-4">
            <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-zinc-950 dark:text-white text-sm block">
                    Enable AI Assistant
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 block leading-snug mt-0.5">
                    Show the floating assistant for chat, receipt scanning, and voice logging
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={assistantEnabled}
                aria-label="Enable AI Assistant"
                onClick={() => setAssistantEnabled(!assistantEnabled)}
                className={`relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 cursor-pointer ${
                  assistantEnabled
                    ? 'bg-zinc-950 dark:bg-zinc-100'
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <motion.span
                  layout
                  transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                  className={`block w-4.5 h-4.5 rounded-full shadow-xs ${
                    assistantEnabled
                      ? 'translate-x-5.5 bg-white dark:bg-zinc-950'
                      : 'translate-x-1 bg-white dark:bg-zinc-200'
                  }`}
                />
              </button>
            </div>

            <AnimatePresence initial={false}>
              {assistantEnabled && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: EASE_SETTLE }}
                  className="space-y-4"
                >
                  <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center justify-center shrink-0">
                          <Sliders className="w-4 h-4 stroke-[2]" />
                        </div>
                        <div className="min-w-0">
                          <span className="font-semibold text-zinc-950 dark:text-white text-sm block">
                            Advanced Depth Selector
                          </span>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400 block leading-snug mt-0.5">
                            Show manual Fast, Standard, and Deep controls inside the assistant
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={showAdvancedSelector}
                        aria-label="Show Advanced Depth Selector"
                        onClick={() => setShowAdvancedSelector(!showAdvancedSelector)}
                        className={`relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 cursor-pointer ${
                          showAdvancedSelector
                            ? 'bg-zinc-950 dark:bg-zinc-100'
                            : 'bg-zinc-300 dark:bg-zinc-700'
                        }`}
                      >
                        <motion.span
                          layout
                          transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                          className={`block w-4.5 h-4.5 rounded-full shadow-xs ${
                            showAdvancedSelector
                              ? 'translate-x-5.5 bg-white dark:bg-zinc-950'
                              : 'translate-x-1 bg-white dark:bg-zinc-200'
                          }`}
                        />
                      </button>
                    </div>

                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed border-t border-zinc-100 dark:border-zinc-800 pt-3">
                      By default, Skei routes requests automatically for instant responses. Turn this on if you want to manually force Deep reasoning on complex financial audits.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/30 divide-y divide-zinc-200/60 dark:divide-zinc-800">
                    <div className="px-4 py-3">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-white">
                        Included Capabilities
                      </span>
                    </div>
                    <div className="p-4 flex items-start gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                      <ImagePlus className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-zinc-900 dark:text-zinc-200">Receipt &amp; List OCR:</strong>{' '}
                        Upload, paste, or drop photos of receipts or expense lists to extract and log entries automatically.
                      </span>
                    </div>
                    <div className="p-4 flex items-start gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                      <Mic className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-zinc-900 dark:text-zinc-200">Live Voice:</strong>{' '}
                        Real-time spoken conversations and hands-free ledger updates.
                      </span>
                    </div>
                    <div className="p-4 flex items-start gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                      <Clock className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-zinc-900 dark:text-zinc-200">Session Memory:</strong>{' '}
                        Chat history stays only in your active browser tab and clears when closed.
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );

      // =========================================================================
      // ACCOUNTS
      // =========================================================================
      case 'accounts': {
        const handleMoveAccount = (index: number, direction: 'up' | 'down') => {
          const targetIndex = direction === 'up' ? index - 1 : index + 1;
          if (targetIndex < 0 || targetIndex >= activeAccounts.length) return;
          const movingAcc = activeAccounts[index];
          const next = [...activeAccounts];
          const [moved] = next.splice(index, 1);
          next.splice(targetIndex, 0, moved);
          if (movingAcc) triggerMovedHighlight(movingAcc.id);
          reorderAccounts(next.map(a => a.id));
        };

        return (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Drag handle or use arrows to reorder. Your default account stays pre-selected in Quick Log.
              </p>
              {isMobile && renderSectionAction()}
            </div>

            {/* Balance Check Tool Launcher (distinct compact utility bar) */}
            {activeAccounts.length > 0 && (
              <div className="px-4 py-3 rounded-xl bg-zinc-900 dark:bg-zinc-950 border border-zinc-800 dark:border-zinc-800 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Scale className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                    <span className="font-semibold text-white text-xs sm:text-[13px]">
                      Balance Check
                    </span>
                    {reconciliationOverview.isAnyOverdue ? (
                      <span className="text-[11px] font-semibold text-amber-300">
                        · 7d+ overdue
                      </span>
                    ) : reconciliationOverview.checkedCount > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Up to date</span>
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {reconciliationOverview.summaryLabel} · Compare wallet &amp; bank apps
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setBalanceCheckInitialAccountId(null);
                    setIsBalanceCheckOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-zinc-950 hover:bg-zinc-100 transition-colors cursor-pointer shrink-0 flex items-center justify-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
                >
                  <span>Check Balances</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {activeAccounts.length > 0 && (
              <div className="pt-1 flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                  Active Accounts ({activeAccounts.length})
                </span>
              </div>
            )}

            {activeAccounts.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2.5">
                <CreditCard className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">No active accounts</p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAccountForEdit(null);
                    setIsAccountEditModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
                >
                  + Add Account
                </button>
              </div>
            ) : (
              <ReorderList
                items={activeAccounts}
                getId={getEntityId}
                onReorderIds={reorderAccounts}
                renderItem={(acc, index, totalCount, startDrag, isDragging) => {
                  const bal = calculatedBalances[acc.id] ?? acc.initialBalance;
                  const Icon = getIcon(acc.icon, Landmark);
                  const checkStatus = getAccountCheckupStatus(acc, transactions);
                  const isJustMoved = justMovedId === acc.id;
                  const disableUp = index === 0;
                  const disableDown = index === totalCount - 1;

                  return (
                    <div
                      className={`p-3.5 sm:p-4 rounded-2xl border flex items-center justify-between gap-3 group transition-colors select-none ${
                        acc.isDefault
                          ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300/90 dark:border-amber-800/80'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200/85 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                      } ${isDragging ? 'ring-2 ring-zinc-950/20 dark:ring-white/25' : ''} ${
                        isJustMoved ? 'ring-2 ring-zinc-400/70 dark:ring-zinc-500/70' : ''
                      }`}
                    >
                      {/* Left Zone */}
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          onPointerDown={e => {
                            e.preventDefault();
                            startDrag(e);
                          }}
                          className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                          title="Drag to reorder"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                          <Icon
                            className="w-4.5 h-4.5"
                            style={{ color: resolveAccountColor(acc, resolvedTheme === 'dark') }}
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-zinc-950 dark:text-white text-[13px] sm:text-sm truncate">
                              {acc.name}
                            </span>
                            {acc.isDefault && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                                <Pin className="w-3 h-3 rotate-45" />
                                <span>Default</span>
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 capitalize truncate mt-0.5">
                            {acc.institution ? `${acc.institution} · ` : ''}
                            {acc.type}
                            {checkStatus.lastReconciledAt || checkStatus.isOverdue ? (
                              <>
                                <span> · </span>
                                <span
                                  className={
                                    checkStatus.isOverdue
                                      ? 'text-amber-700 dark:text-amber-400 font-semibold normal-case'
                                      : 'normal-case'
                                  }
                                >
                                  {checkStatus.label}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {/* Right Zone */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-xs sm:text-[13px] text-zinc-950 dark:text-white tabular-nums hidden sm:inline mr-1">
                          {formatEUR(bal)}
                        </span>

                        {!acc.isDefault && (
                          <button
                            type="button"
                            onClick={() => setDefaultAccount(acc.id)}
                            className="p-2 rounded-xl text-zinc-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors cursor-pointer"
                            title="Set as default account for Quick Log"
                            aria-label={`Set ${acc.name} as default`}
                          >
                            <Pin className="w-3.5 h-3.5 rotate-45" />
                          </button>
                        )}

                        <div className="flex flex-col">
                          <motion.button
                            type="button"
                            whileTap={disableUp ? undefined : { scale: 0.78, y: -2 }}
                            transition={SPRING_TAP}
                            onClick={() => handleMoveAccount(index, 'up')}
                            disabled={disableUp}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title="Move Up"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={disableDown ? undefined : { scale: 0.78, y: 2 }}
                            transition={SPRING_TAP}
                            onClick={() => handleMoveAccount(index, 'down')}
                            disabled={disableDown}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title="Move Down"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAccountForEdit(acc);
                            setIsAccountEditModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        );
      }

      // =========================================================================
      // CATEGORIES
      // =========================================================================
      case 'categories': {
        const handleMoveCat = (groupId: string, catId: string, direction: 'up' | 'down') => {
          const group = categoryGroups.find(g => g.id === groupId);
          if (!group) return;
          const cats = [...group.categories];
          const idx = cats.findIndex(c => c.id === catId);
          if (idx === -1) return;
          const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
          if (targetIdx < 0 || targetIdx >= cats.length) return;
          const [moved] = cats.splice(idx, 1);
          cats.splice(targetIdx, 0, moved);
          triggerMovedHighlight(catId);
          reorderCategories(groupId, cats.map(c => c.id));
        };

        const expenseCount = categoryGroups
          .filter(g => g.kind !== 'income')
          .flatMap(g => g.categories).length;
        const incomeCount = categoryGroups
          .filter(g => g.kind === 'income')
          .flatMap(g => g.categories).length;

        return (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Drag handle to reorder within a group. Expand Sub-tags to manage inline items.
              </p>
              {isMobile && renderSectionAction()}
            </div>

            {/* Expenses / Income Segmented Switch */}
            <div className="flex items-center p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-2xl border border-zinc-200/50 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setCategoryActiveKind('expense')}
                className={`relative flex-1 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                  categoryActiveKind === 'expense'
                    ? 'text-zinc-950 dark:text-white font-bold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                {categoryActiveKind === 'expense' && (
                  <motion.div
                    layoutId="category-settings-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 rounded-xl bg-white dark:bg-zinc-700 shadow-2xs pointer-events-none"
                  />
                )}
                <span className="relative z-10">
                  Expenses (<span className="font-mono tabular-nums">{expenseCount}</span>)
                </span>
              </button>
              <button
                type="button"
                onClick={() => setCategoryActiveKind('income')}
                className={`relative flex-1 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                  categoryActiveKind === 'income'
                    ? 'text-zinc-950 dark:text-white font-bold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                {categoryActiveKind === 'income' && (
                  <motion.div
                    layoutId="category-settings-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 rounded-xl bg-white dark:bg-zinc-700 shadow-2xs pointer-events-none"
                  />
                )}
                <span className="relative z-10">
                  Income (<span className="font-mono tabular-nums">{incomeCount}</span>)
                </span>
              </button>
            </div>

            {allCategoriesOfKind.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 text-zinc-400 dark:text-zinc-500 text-xs">
                No categories found for {categoryActiveKind}.
              </div>
            ) : (
              <div className="space-y-4">
                {filteredCategoryGroups.map(group => {
                  const groupCats = group.categories.filter(
                    c => c.kind === categoryActiveKind || (!c.kind && categoryActiveKind === 'expense')
                  );
                  if (groupCats.length === 0) return null;

                  return (
                    <div key={group.id} className="space-y-2">
                      {filteredCategoryGroups.length > 1 && (
                        <div className="px-1 flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                            {group.name}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                            {groupCats.length}
                          </span>
                        </div>
                      )}

                      <ReorderList
                        items={groupCats}
                        getId={getEntityId}
                        onReorderIds={orderedIds => reorderCategories(group.id, orderedIds)}
                        renderItem={(cat, index, totalCount, startDrag, isDragging) => {
                          const Icon = getIcon(cat.icon);
                          const isSortLater = cat.isDefaultSortLater || cat.id === 'cat-sort-later';
                          const isExpanded = !!expandedCatIds[cat.id];
                          const subcats = cat.subcategories || [];
                          const isFirstInGroup = index === 0;
                          const isLastInGroup = index === totalCount - 1;
                          const isJustMoved = justMovedId === cat.id;

                          return (
                            <div
                              className={`rounded-2xl border transition-colors select-none ${
                                isSortLater
                                  ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300/90 dark:border-amber-800/80'
                                  : 'bg-white dark:bg-zinc-900 border-zinc-200/85 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                              } ${isDragging ? 'ring-2 ring-zinc-950/20 dark:ring-white/25' : ''} ${
                                isJustMoved ? 'ring-2 ring-zinc-400/70 dark:ring-zinc-500/70' : ''
                              }`}
                            >
                              {/* Main Row */}
                              <div className="p-3.5 sm:p-4 flex items-center justify-between gap-3 group">
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <div
                                    onPointerDown={e => {
                                      e.preventDefault();
                                      startDrag(e);
                                    }}
                                    className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                                    title="Drag to reorder"
                                  >
                                    <GripVertical className="w-4 h-4" />
                                  </div>

                              <div
                                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                                style={{
                                  backgroundColor: `${cat.color || '#09090b'}18`,
                                  color: cat.color || '#09090b',
                                }}
                              >
                                <Icon className="w-4.5 h-4.5" />
                              </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-semibold text-zinc-950 dark:text-white text-[13px] sm:text-sm truncate">
                                      {cat.name}
                                    </span>
                                    {isSortLater && (
                                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                                        <Pin className="w-3 h-3 rotate-45" />
                                        <span>Default</span>
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                                    {group.name} · <span className="font-mono tabular-nums">{subcats.length}</span>{' '}
                                    {subcats.length === 1 ? 'sub-tag' : 'sub-tags'}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => toggleCatExpand(cat.id)}
                                  className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors flex items-center gap-1 cursor-pointer"
                                  title="View & manage sub-categories"
                                >
                                  <span className="hidden sm:inline">Sub-tags</span>
                                  <span className="font-mono tabular-nums text-[11px]">({subcats.length})</span>
                                  {isExpanded ? (
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  )}
                                </button>

                                <div className="flex flex-col">
                                  <motion.button
                                    type="button"
                                    whileTap={isFirstInGroup ? undefined : { scale: 0.78, y: -2 }}
                                    transition={SPRING_TAP}
                                    onClick={() => handleMoveCat(group.id, cat.id, 'up')}
                                    disabled={isFirstInGroup}
                                    className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                                    title="Move Up"
                                  >
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  </motion.button>
                                  <motion.button
                                    type="button"
                                    whileTap={isLastInGroup ? undefined : { scale: 0.78, y: 2 }}
                                    transition={SPRING_TAP}
                                    onClick={() => handleMoveCat(group.id, cat.id, 'down')}
                                    disabled={isLastInGroup}
                                    className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                                    title="Move Down"
                                  >
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  </motion.button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCategoryForEdit(cat);
                                    setIsCategoryEditModalOpen(true);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                                >
                                  Edit
                                </button>
                              </div>
                            </div>

                          {/* Expandable Subcategories */}
                          <AnimatePresence initial={false}>
                            {isExpanded && (
                              <motion.div
                                key={`settings-subcats-${cat.id}`}
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                transition={ACCORDION_TRANSITION}
                                className="overflow-hidden"
                              >
                                <div className="px-4 py-3.5 bg-zinc-50/70 dark:bg-zinc-950/40 border-t border-zinc-100 dark:border-zinc-800 space-y-3 rounded-b-2xl">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                                      Sub-tags for {cat.name}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAddingSubcatForCatId(cat.id);
                                        setNewSubcatName('');
                                      }}
                                      className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 hover:underline flex items-center gap-1 cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Add Sub-tag</span>
                                    </button>
                                  </div>

                                  <AnimatePresence initial={false}>
                                    {addingSubcatForCatId === cat.id && (
                                      <motion.div
                                        key={`settings-add-subcat-${cat.id}`}
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        exit={{ opacity: 0, height: 0 }}
                                        transition={ACCORDION_TRANSITION}
                                        className="overflow-hidden"
                                      >
                                        <div
                                          className="flex items-center gap-1.5 p-1.5 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-700"
                                          onClick={e => e.stopPropagation()}
                                          onKeyDown={e => e.stopPropagation()}
                                          onKeyUp={e => e.stopPropagation()}
                                        >
                                          <input
                                            type="text"
                                            value={newSubcatName}
                                            onChange={e => setNewSubcatName(e.target.value)}
                                            placeholder="e.g. Supermarket, Coffee, Bakery..."
                                            className="flex-1 px-2.5 py-1.5 bg-transparent text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none min-w-0"
                                            autoFocus
                                            onKeyDown={e => {
                                              e.stopPropagation();
                                              if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleAddSubcat(cat.id);
                                              } else if (e.key === 'Escape') {
                                                e.preventDefault();
                                                e.nativeEvent.stopImmediatePropagation();
                                                setAddingSubcatForCatId(null);
                                              }
                                            }}
                                          />
                                          <button
                                            type="button"
                                            onMouseDown={e => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                            }}
                                            onClick={() => handleAddSubcat(cat.id)}
                                            className="w-7 h-7 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                                            title="Add sub-tag"
                                            aria-label="Add sub-tag"
                                          >
                                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                          </button>
                                          <button
                                            type="button"
                                            onMouseDown={e => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                            }}
                                            onClick={() => setAddingSubcatForCatId(null)}
                                            className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 rounded-lg cursor-pointer"
                                            title="Cancel"
                                            aria-label="Cancel"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </motion.div>
                                    )}
                                  </AnimatePresence>

                              {subcats.length === 0 ? (
                                <div className="text-center py-2 text-zinc-400 dark:text-zinc-500 text-xs">
                                  No sub-tags yet. Tap Add Sub-tag to create one.
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {subcats.map(sub => {
                                    const isEditingThis =
                                      editingSubcat?.catId === cat.id && editingSubcat?.subId === sub.id;

                                    if (isEditingThis) {
                                      return (
                                        <div
                                          key={sub.id}
                                          className="p-1.5 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-300 dark:border-zinc-700 flex items-center gap-1.5"
                                          onClick={e => e.stopPropagation()}
                                          onKeyDown={e => e.stopPropagation()}
                                          onKeyUp={e => e.stopPropagation()}
                                        >
                                          <input
                                            type="text"
                                            value={editingSubcat.name}
                                            onChange={e =>
                                              setEditingSubcat({ ...editingSubcat, name: e.target.value })
                                            }
                                            onBlur={() => {
                                              if (editingSubcat.name.trim()) {
                                                handleSaveSubcatEdit();
                                              } else {
                                                setEditingSubcat(null);
                                              }
                                            }}
                                            className="flex-1 px-2 py-1 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs font-medium text-zinc-950 dark:text-white focus:outline-none min-w-0"
                                            autoFocus
                                            onKeyDown={e => {
                                              e.stopPropagation();
                                              if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleSaveSubcatEdit();
                                              } else if (e.key === 'Escape') {
                                                e.preventDefault();
                                                e.nativeEvent.stopImmediatePropagation();
                                                setEditingSubcat(null);
                                              }
                                            }}
                                          />
                                          <button
                                            type="button"
                                            onMouseDown={e => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                            }}
                                            onClick={handleSaveSubcatEdit}
                                            className="w-7 h-7 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0 cursor-pointer"
                                            title="Save"
                                          >
                                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                          </button>
                                          <button
                                            type="button"
                                            onMouseDown={e => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                            }}
                                            onClick={() => setEditingSubcat(null)}
                                            className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 cursor-pointer"
                                            title="Cancel"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      );
                                    }

                                    return (
                                      <div
                                        key={sub.id}
                                        className="px-3 py-2 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 group/sub"
                                      >
                                        <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate text-xs">
                                          {sub.name}
                                        </span>
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingSubcat({
                                                catId: cat.id,
                                                subId: sub.id,
                                                name: sub.name,
                                              })
                                            }
                                            className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                            title="Rename sub-tag"
                                          >
                                            <Edit2 className="w-3 h-3" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setSubcatToDelete({
                                                catId: cat.id,
                                                subId: sub.id,
                                                name: sub.name,
                                              })
                                            }
                                            className="p-1 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                            title="Delete sub-tag"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                }}
              />
            </div>
          );
        })}
              </div>
            )}
          </div>
        );
      }

      // =========================================================================
      // TAGS
      // =========================================================================
      case 'tags': {
        const handleMoveTag = (index: number, direction: 'up' | 'down') => {
          const targetIndex = direction === 'up' ? index - 1 : index + 1;
          if (targetIndex < 0 || targetIndex >= sortedTags.length) return;
          const movingTag = sortedTags[index];
          const next = [...sortedTags];
          const [moved] = next.splice(index, 1);
          next.splice(targetIndex, 0, moved);
          if (movingTag) triggerMovedHighlight(movingTag.id);
          reorderTags(next.map(g => g.id));
        };

        return (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Drag handle to reorder. Pin a tag to automatically apply it to new expenses.
              </p>
              {isMobile && renderSectionAction()}
            </div>

            {sortedTags.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2.5">
                <Tag className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">No tags created yet</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto">
                  Track trips, events, or custom budgets across any category.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTagForEdit(null);
                    setIsTagEditModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
                >
                  + Add Tag
                </button>
              </div>
            ) : (
              <ReorderList
                items={sortedTags}
                getId={getEntityId}
                onReorderIds={reorderTags}
                renderItem={(tag, index, totalCount, startDrag, isDragging) => {
                  const isJustMoved = justMovedId === tag.id;
                  const summary = tagSummaries.find(s => s.tag.id === tag.id);
                  const spent = summary?.totalSpent || 0;

                  return (
                    <div
                      className={`p-3.5 sm:p-4 rounded-2xl border flex items-center justify-between gap-3 group transition-colors select-none ${
                        tag.isPinnedAlwaysActive
                          ? 'bg-indigo-50/40 dark:bg-indigo-950/20 border-indigo-300/90 dark:border-indigo-800/80'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200/85 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                      } ${isDragging ? 'ring-2 ring-indigo-500/35' : ''} ${
                        isJustMoved ? 'ring-2 ring-indigo-400/70 dark:ring-indigo-500/70' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          onPointerDown={e => {
                            e.preventDefault();
                            startDrag(e);
                          }}
                          className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                          title="Drag to reorder"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-lg shrink-0">
                          {tag.emoji || '🏷️'}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-zinc-950 dark:text-white text-[13px] sm:text-sm truncate">
                              #{tag.name}
                            </span>
                            {tag.isPinnedAlwaysActive && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                                <Pin className="w-3 h-3 rotate-45" />
                                <span>Pinned</span>
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            <span className="font-mono tabular-nums">{formatEUR(spent)}</span> spent
                            {tag.budget ? (
                              <>
                                {' · '}Budget{' '}
                                <span className="font-mono tabular-nums">{formatEUR(tag.budget)}</span>
                              </>
                            ) : tag.description ? (
                              <> · {tag.description}</>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => togglePinTag(tag.id)}
                          className={`p-2 rounded-xl transition-colors cursor-pointer ${
                            tag.isPinnedAlwaysActive
                              ? 'text-indigo-600 dark:text-indigo-300 bg-indigo-100/80 dark:bg-indigo-900/50 hover:bg-indigo-200/70 dark:hover:bg-indigo-900'
                              : 'text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                          }`}
                          title={
                            tag.isPinnedAlwaysActive
                              ? 'Unpin auto-tag'
                              : 'Pin as always active on new movements'
                          }
                          aria-label={`Toggle pin for ${tag.name}`}
                        >
                          <Pin className="w-3.5 h-3.5 rotate-45" />
                        </button>

                        <div className="flex flex-col">
                          <motion.button
                            type="button"
                            whileTap={index === 0 ? undefined : { scale: 0.78, y: -2 }}
                            transition={SPRING_TAP}
                            onClick={() => handleMoveTag(index, 'up')}
                            disabled={index === 0}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title="Move Up"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={index === totalCount - 1 ? undefined : { scale: 0.78, y: 2 }}
                            transition={SPRING_TAP}
                            onClick={() => handleMoveTag(index, 'down')}
                            disabled={index === totalCount - 1}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title="Move Down"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTagForEdit(tag);
                            setIsTagEditModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        );
      }

      // =========================================================================
      // PEOPLE
      // =========================================================================
      case 'people': {
        const handleMovePerson = (index: number, direction: 'up' | 'down') => {
          const targetIndex = direction === 'up' ? index - 1 : index + 1;
          if (targetIndex < 0 || targetIndex >= people.length) return;
          const movingPerson = people[index];
          const next = [...people];
          const [moved] = next.splice(index, 1);
          next.splice(targetIndex, 0, moved);
          if (movingPerson) triggerMovedHighlight(movingPerson.id);
          reorderPeople(next.map(p => p.id));
        };

        return (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Drag handle to reorder contacts shown in Quick Log split expenses.
              </p>
              {isMobile && renderSectionAction()}
            </div>

            {people.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2.5">
                <Users className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">No people added yet</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto">
                  Add friends, roommates, or family to track who owes you for shared expenses.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPersonForEdit(null);
                    setIsPersonEditModalOpen(true);
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
                >
                  + Add Person
                </button>
              </div>
            ) : (
              <ReorderList
                items={people}
                getId={getEntityId}
                onReorderIds={reorderPeople}
                renderItem={(person, index, totalCount, startDrag, isDragging) => {
                  const isJustMoved = justMovedId === person.id;
                  const summary = personDebtSummaries.find(s => s.person.id === person.id);
                  const hasOpenDebt = summary && summary.totalOwed > 0;

                  return (
                    <div
                      className={`p-3.5 sm:p-4 rounded-2xl border flex items-center justify-between gap-3 group transition-colors select-none ${
                        hasOpenDebt
                          ? 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-200/90 dark:border-amber-900/60'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200/85 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                      } ${isDragging ? 'ring-2 ring-amber-500/35' : ''} ${
                        isJustMoved ? 'ring-2 ring-amber-400/70 dark:ring-amber-500/70' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          onPointerDown={e => {
                            e.preventDefault();
                            startDrag(e);
                          }}
                          className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                          title="Drag to reorder"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-900/40 flex items-center justify-center text-lg shrink-0">
                          {person.emoji}
                        </div>

                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-zinc-950 dark:text-white text-[13px] sm:text-sm truncate block">
                            {person.name}
                          </span>
                          <span className="text-xs font-mono tabular-nums block mt-0.5">
                            {hasOpenDebt ? (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                Owes {formatEUR(summary.totalOwed)} · {summary.openCount}{' '}
                                {summary.openCount === 1 ? 'item' : 'items'}
                              </span>
                            ) : (
                              <span className="text-zinc-400 dark:text-zinc-500 font-sans">
                                All settled
                              </span>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="flex flex-col">
                          <motion.button
                            type="button"
                            whileTap={index === 0 ? undefined : { scale: 0.78, y: -2 }}
                            transition={SPRING_TAP}
                            onClick={() => handleMovePerson(index, 'up')}
                            disabled={index === 0}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title="Move Up"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={index === totalCount - 1 ? undefined : { scale: 0.78, y: 2 }}
                            transition={SPRING_TAP}
                            onClick={() => handleMovePerson(index, 'down')}
                            disabled={index === totalCount - 1}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title="Move Down"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPersonForEdit(person);
                            setIsPersonEditModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        );
      }

      // =========================================================================
      // RECURRING
      // =========================================================================
      case 'recurring':
        return (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Automated subscriptions, income, and scheduled transfers processed on due dates.
              </p>
              {isMobile && renderSectionAction()}
            </div>

            {/* Monthly Run-Rate Metrics Bar */}
            <div className="grid grid-cols-3 gap-3 p-4 bg-zinc-50/80 dark:bg-zinc-800/40 rounded-2xl border border-zinc-200/80 dark:border-zinc-800">
              <div>
                <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Scheduled Out</div>
                <div className="text-sm font-bold text-rose-600 dark:text-rose-400 font-mono tabular-nums mt-0.5">
                  {formatEUR(monthlyRunRate.monthlyExpenses)}
                  <span className="text-[11px] text-zinc-400 font-normal">/mo</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Scheduled In</div>
                <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                  +{formatEUR(monthlyRunRate.monthlyIncome)}
                  <span className="text-[11px] text-zinc-400 font-normal">/mo</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">Active Rules</div>
                <div className="text-sm font-bold text-zinc-950 dark:text-white font-mono tabular-nums mt-0.5">
                  {monthlyRunRate.activeCount}{' '}
                  <span className="text-[11px] text-zinc-400 font-normal">of {recurringMovements.length}</span>
                </div>
              </div>
            </div>

            {recurringMovements.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2.5">
                <Repeat className="w-8 h-8 text-zinc-400 mx-auto" />
                <div>
                  <h4 className="text-xs font-bold text-zinc-900 dark:text-white">No recurring movements yet</h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto mt-0.5">
                    Set up subscriptions, salaries, rent, or transfers to log automatically.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setModalEditingRecurring(null);
                    setIsRecurringModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Recurring Rule</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {recurringMovements.map(rule => {
                  const sourceAcc = accounts.find(a => a.id === rule.accountId);
                  const destAcc = rule.toAccountId ? accounts.find(a => a.id === rule.toAccountId) : null;
                  const isExpense = rule.type === 'expense';
                  const isIncome = rule.type === 'income';

                  let categoryName = '';
                  if (rule.categoryId) {
                    for (const g of categoryGroups) {
                      const cat = g.categories.find(c => c.id === rule.categoryId);
                      if (cat) {
                        categoryName = cat.name;
                        break;
                      }
                    }
                  }

                  return (
                    <div
                      key={rule.id}
                      className={`p-3.5 sm:p-4 rounded-2xl border transition-colors ${
                        rule.isActive
                          ? 'bg-white dark:bg-zinc-900 border-zinc-200/85 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                          : 'bg-zinc-50/70 dark:bg-zinc-900/40 border-zinc-200/60 dark:border-zinc-800/60 opacity-65'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              isExpense
                                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                                : isIncome
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                                : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400'
                            }`}
                          >
                            {isExpense ? (
                              <ArrowUpRight className="w-4 h-4 stroke-[2.2]" />
                            ) : isIncome ? (
                              <ArrowDownLeft className="w-4 h-4 stroke-[2.2]" />
                            ) : (
                              <ArrowRightLeft className="w-4 h-4 stroke-[2.2]" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-zinc-950 dark:text-white text-[13px] sm:text-sm truncate">
                                {rule.note ||
                                  (rule.type === 'transfer'
                                    ? 'Account Transfer'
                                    : categoryName || 'Recurring Movement')}
                              </span>
                              {!rule.isActive && (
                                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 shrink-0">
                                  · Paused
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                                {formatFrequencyLabel(rule)}
                              </span>
                              <span>·</span>
                              <span>Next: {rule.nextDueDate}</span>
                              <span>·</span>
                              <span className="truncate">
                                {sourceAcc?.name || 'Account'}
                                {destAcc && ` → ${destAcc.name}`}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-2 shrink-0">
                          <span
                            className={`text-xs sm:text-[13px] font-bold font-mono tabular-nums ${
                              isExpense
                                ? 'text-rose-600 dark:text-rose-400'
                                : isIncome
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-indigo-600 dark:text-indigo-400'
                            }`}
                          >
                            {isExpense ? '-' : isIncome ? '+' : ''}
                            {formatEUR(rule.amount)}
                          </span>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleRecurringMovementActive(rule.id)}
                              title={rule.isActive ? 'Pause rule' : 'Resume rule'}
                              className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                                rule.isActive
                                  ? 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                  : 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {rule.isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setModalEditingRecurring(rule);
                                setIsRecurringModalOpen(true);
                              }}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => setRecurringToDelete(rule)}
                              title="Delete rule"
                              className="p-1.5 rounded-xl text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );

      // =========================================================================
      // SYNC & BACKUP
      // =========================================================================
      case 'data':
        return (
          <div className="space-y-5">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImportFile}
              accept=".json"
              className="hidden"
            />

            <AnimatePresence initial={false}>
              {importStatus && (
                <motion.div
                  key="settings-import-status"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: EASE_SETTLE }}
                  className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center justify-between ${
                    importStatus.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  <span>{importStatus.message}</span>
                  <button
                    type="button"
                    onClick={() => setImportStatus(null)}
                    className="text-xs font-bold underline ml-2 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Cloud Sync Hub */}
            <SyncHubCard />

            {/* Export & Restore */}
            <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
              <div>
                <h4 className="font-semibold text-zinc-950 dark:text-white text-sm">
                  Export &amp; Restore Backup
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Save a full JSON snapshot, export movements to CSV, or restore from an earlier backup.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={exportJSON}
                  className="px-3.5 py-2 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 rounded-xl font-semibold text-xs flex items-center gap-1.5 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download JSON</span>
                </button>
                <button
                  type="button"
                  onClick={exportCSV}
                  className="px-3.5 py-2 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-semibold text-xs flex items-center gap-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-semibold text-xs flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Restore JSON</span>
                </button>
              </div>
            </div>

            {/* Session & Reset Actions */}
            <div className="space-y-3 pt-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1 block">
                Device &amp; Cloud Reset
              </span>

              <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 space-y-3">
                <div className="flex items-center gap-2 text-zinc-950 dark:text-white">
                  <HardDrive className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                  <span className="font-semibold text-sm">Clear Local Device Cache &amp; Sign Out</span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Purges offline cache saved on this browser and signs you out. Your Google Cloud account and other devices stay intact.
                </p>

                {confirmClearCache ? (
                  <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 space-y-2.5">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Clear device cache now and return to the login screen?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClearCache(false)}
                        className="flex-1 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setConfirmClearCache(false);
                          await clearDeviceCacheAndSignOut();
                          onClose();
                        }}
                        className="flex-1 py-2 text-xs font-semibold rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 cursor-pointer"
                      >
                        Clear Cache &amp; Sign Out
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearCache(true)}
                    className="px-3.5 py-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                    <span>Clear Device Cache &amp; Sign Out</span>
                  </button>
                )}
              </div>

              <div className="p-4 sm:p-5 bg-rose-50/60 dark:bg-rose-950/20 rounded-2xl border border-rose-200/90 dark:border-rose-900/60 space-y-3">
                <div className="flex items-center gap-2 text-rose-950 dark:text-rose-200">
                  <AlertOctagon className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span className="font-semibold text-sm">Wipe Cloud Database &amp; Start Fresh</span>
                </div>
                <p className="text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
                  Permanently deletes all logged movements, contacts, and custom groups from Firestore and resets account balances to 0.00.
                </p>

                {confirmWipeCloud ? (
                  <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-rose-300 dark:border-rose-800 space-y-2.5">
                    <p className="text-xs font-semibold text-rose-900 dark:text-rose-200 leading-snug">
                      Permanently wipe your Google Cloud ledger? All transactions will be lost and cannot be recovered.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmWipeCloud(false)}
                        className="flex-1 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setConfirmWipeCloud(false);
                          await resetCloudDatabase();
                          onClose();
                        }}
                        className="flex-1 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                      >
                        Yes, Wipe Cloud Database
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmWipeCloud(true)}
                    className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Wipe Cloud Database &amp; Start Fresh</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
    }
  };

  return createPortal(
    <MotionConfig reducedMotion="user">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        onClick={e => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="fixed inset-0 z-[90] flex items-end md:items-center justify-center p-0 md:p-6 bg-zinc-950/60 backdrop-blur-xs cursor-pointer touch-none overscroll-none"
      >
        <motion.div
          drag={isMobile ? 'y' : false}
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={isMobile ? { top: 0 } : undefined}
          dragElastic={isMobile ? { top: 0.04, bottom: 0.5 } : undefined}
          onDragEnd={
            isMobile
              ? (_, info) => {
                  if (info.offset.y > 100 || info.velocity.y > 400) {
                    onClose();
                  }
                }
              : undefined
          }
          initial={{ opacity: 0, y: isMobile ? '100%' : 12, scale: isMobile ? 1 : 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
          onClick={e => e.stopPropagation()}
          className="bg-white dark:bg-zinc-900 rounded-t-[32px] md:rounded-3xl border-t md:border border-zinc-200/90 dark:border-zinc-800 shadow-2xl w-full md:max-w-4xl max-h-[92dvh] md:h-[82vh] md:max-h-[760px] flex flex-col md:flex-row overflow-hidden transition-colors cursor-default touch-auto overscroll-contain"
        >
          {/* ================================================================= */}
          {/* DESKTOP TWO-PANE LAYOUT (>= 768px)                                */}
          {/* ================================================================= */}
          {!isMobile && (
            <>
              {/* Left Navigation Rail */}
              <aside className="w-[236px] shrink-0 bg-zinc-50/85 dark:bg-zinc-950/60 border-r border-zinc-200/80 dark:border-zinc-800 flex flex-col justify-between">
                <div className="p-4 space-y-5 overflow-y-auto overscroll-contain flex-1">
                  {/* Sidebar Header */}
                  <div className="flex items-center gap-2.5 px-2 pt-0.5">
                    <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                      <Settings className="w-4 h-4 stroke-[2.2]" />
                    </div>
                    <h2 className="text-base font-bold text-zinc-950 dark:text-white tracking-tight">
                      Settings
                    </h2>
                  </div>

                  {/* Grouped Navigation */}
                  <LayoutGroup id="settings-desktop-sidebar">
                    <nav className="space-y-4" aria-label="Settings sections">
                      {navGroups.map(group => (
                        <div key={group.title} className="space-y-1">
                          <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                            {group.title}
                          </div>
                          <div className="space-y-0.5">
                            {group.items.map(item => {
                              const isActive = activeSection === item.id;
                              const Icon = item.icon;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => setActiveSection(item.id)}
                                  className={`relative w-full px-2.5 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                                    isActive
                                      ? 'text-zinc-950 dark:text-white font-semibold'
                                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/45 dark:hover:bg-zinc-800/50 font-medium'
                                  }`}
                                >
                                  {isActive && (
                                    <motion.div
                                      layoutId="settings-sidebar-active-pill"
                                      transition={SPRING_PILL}
                                      className="absolute inset-0 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80 shadow-2xs pointer-events-none"
                                    />
                                  )}
                                  <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                                    <Icon className="w-4 h-4 shrink-0" />
                                    <span className="truncate">{item.label}</span>
                                  </span>
                                  <span className="relative z-10 flex items-center gap-1.5 shrink-0">
                                    {item.overdueBadge && (
                                      <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-mono text-[10px] font-bold">
                                        {item.overdueBadge}
                                      </span>
                                    )}
                                    {item.count !== undefined && (
                                      <span className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
                                        {item.count}
                                      </span>
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </nav>
                  </LayoutGroup>
                </div>

                {/* Sidebar Account & Sync Footer */}
                <button
                  type="button"
                  onClick={() => setActiveSection('data')}
                  className="p-3.5 m-3 mt-0 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  {currentUser?.photoURL ? (
                    <img
                      src={currentUser.photoURL}
                      alt="Profile"
                      className="w-8 h-8 rounded-xl object-cover shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-800 text-white flex items-center justify-center shrink-0">
                      <Cloud className="w-4 h-4 text-emerald-400" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                      {currentUser?.displayName || 'Cloud Account'}
                    </div>
                    <div
                      className={`text-[11px] font-medium truncate ${
                        cloudSyncStatus === 'synced'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : cloudSyncStatus === 'syncing'
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {cloudSyncStatus === 'synced'
                        ? 'Cloud synced'
                        : cloudSyncStatus === 'syncing'
                        ? 'Syncing...'
                        : 'Offline queue'}
                    </div>
                  </div>
                </button>
              </aside>

              {/* Right Content Pane */}
              <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-zinc-900">
                {/* Pane Header */}
                <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-4 shrink-0">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight">
                      {currentSectionMeta.label}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {currentSectionMeta.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {renderSectionAction()}
                    <button
                      type="button"
                      onClick={onClose}
                      className="p-2 text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      aria-label="Close settings"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Scrollable Content */}
                <div className="flex-1 overflow-y-auto overscroll-contain p-6">
                  <div className="max-w-2xl">
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={activeSection}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: EASE_SETTLE }}
                      >
                        {renderSectionContent()}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ================================================================= */}
          {/* MOBILE BOTTOM SHEET & DRILL-DOWN NAVIGATION (< 768px)             */}
          {/* ================================================================= */}
          {isMobile && (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Drag Handle & Header */}
              <div
                onPointerDown={e => dragControls.start(e)}
                className="shrink-0 touch-none select-none"
              >
                <div className="w-12 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2.5 mb-1 cursor-grab active:cursor-grabbing" />

                <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800">
                  {mobilePane === 'detail' ? (
                    <button
                      type="button"
                      onClick={backToMobileMenu}
                      className="min-h-[44px] px-2 -ml-2 flex items-center gap-1 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Settings</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2.5 min-h-[44px]">
                      <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                        <Settings className="w-4 h-4 stroke-[2.2]" />
                      </div>
                      <h2 className="text-base font-bold text-zinc-950 dark:text-white">Settings</h2>
                    </div>
                  )}

                  {mobilePane === 'detail' && (
                    <h2 className="text-sm font-bold text-zinc-950 dark:text-white truncate px-2">
                      {currentSectionMeta.label}
                    </h2>
                  )}

                  <button
                    type="button"
                    onClick={onClose}
                    className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl transition-colors cursor-pointer"
                    aria-label="Close settings"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Mobile Content with Directional Slide */}
              <div className="flex-1 overflow-y-auto overscroll-contain overflow-x-hidden p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                <AnimatePresence mode="wait" custom={mobileNavDir}>
                  {mobilePane === 'menu' ? (
                    <motion.div
                      key="mobile-menu"
                      custom={mobileNavDir}
                      initial={{ opacity: 0, x: mobileNavDir * -24 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -24 }}
                      transition={{ duration: 0.2, ease: EASE_SETTLE }}
                      className="space-y-5"
                    >
                      {/* Compact Account & Sync Summary Row */}
                      <button
                        type="button"
                        onClick={() => openMobileSection('data')}
                        className="w-full p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/85 dark:border-zinc-800 flex items-center justify-between gap-3 text-left min-h-[60px] active:scale-[0.99] transition-transform cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {currentUser?.photoURL ? (
                            <img
                              src={currentUser.photoURL}
                              alt="Avatar"
                              className="w-10 h-10 rounded-xl object-cover shrink-0"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-zinc-950 dark:bg-zinc-800 text-white flex items-center justify-center shrink-0">
                              <Cloud className="w-4 h-4 text-emerald-400" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="font-semibold text-sm text-zinc-950 dark:text-white block truncate">
                              {currentUser?.displayName || 'Cloud Synchronizer'}
                            </span>
                            <span className="text-xs text-zinc-500 dark:text-zinc-400 block truncate">
                              {currentUser?.email || 'Google Account'} ·{' '}
                              <span
                                className={
                                  cloudSyncStatus === 'synced'
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : cloudSyncStatus === 'syncing'
                                    ? 'text-indigo-600 dark:text-indigo-400 font-medium'
                                    : 'text-amber-600 dark:text-amber-400 font-medium'
                                }
                              >
                                {cloudSyncStatus === 'synced'
                                  ? 'In sync'
                                  : cloudSyncStatus === 'syncing'
                                  ? 'Syncing'
                                  : 'Offline'}
                              </span>
                            </span>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                      </button>

                      {/* Grouped Menu Lists */}
                      {navGroups.map(group => (
                        <div key={group.title} className="space-y-1.5">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1.5 block">
                            {group.title}
                          </span>
                          <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-zinc-100 dark:divide-zinc-800 overflow-hidden">
                            {group.items.map(item => {
                              const Icon = item.icon;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => openMobileSection(item.id)}
                                  className="w-full px-3.5 py-3 min-h-[56px] flex items-center justify-between gap-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/50 active:bg-zinc-100/70 dark:active:bg-zinc-800 transition-colors cursor-pointer"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${item.iconClass}`}
                                    >
                                      <Icon className="w-4 h-4 stroke-[2]" />
                                    </div>
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-semibold text-sm text-zinc-950 dark:text-white block truncate">
                                            {item.label}
                                          </span>
                                          {item.overdueBadge && (
                                            <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-mono text-[10px] font-bold shrink-0">
                                              {item.overdueBadge}
                                            </span>
                                          )}
                                        </div>
                                        <span className="text-xs text-zinc-500 dark:text-zinc-400 block truncate">
                                          {item.mobileSummary}
                                        </span>
                                      </div>
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                                  </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`mobile-detail-${activeSection}`}
                      custom={mobileNavDir}
                      initial={{ opacity: 0, x: 24 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 24 }}
                      transition={{ duration: 0.2, ease: EASE_SETTLE }}
                    >
                      {renderSectionContent()}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}
        </motion.div>

        {/* Sub-modals: Tag, Category, Account, Person, Recurring */}
        <TagEditModal
          isOpen={isTagEditModalOpen}
          onClose={() => {
            setIsTagEditModalOpen(false);
            setSelectedTagForEdit(null);
          }}
          tag={selectedTagForEdit}
        />

        <AccountEditModal
          isOpen={isAccountEditModalOpen}
          onClose={() => {
            setIsAccountEditModalOpen(false);
            setSelectedAccountForEdit(null);
          }}
          account={selectedAccountForEdit}
        />

        <PersonEditModal
          isOpen={isPersonEditModalOpen}
          onClose={() => {
            setIsPersonEditModalOpen(false);
            setSelectedPersonForEdit(null);
          }}
          person={selectedPersonForEdit}
        />

        <CategoryEditModal
          isOpen={isCategoryEditModalOpen}
          onClose={() => {
            setIsCategoryEditModalOpen(false);
            setSelectedCategoryForEdit(null);
          }}
          category={selectedCategoryForEdit}
          initialKind={categoryActiveKind}
        />

        <RecurringManageModal
          isOpen={isRecurringModalOpen}
          editingRule={modalEditingRecurring}
          onClose={() => {
            setIsRecurringModalOpen(false);
            setModalEditingRecurring(null);
          }}
        />

        {/* Delete Recurring Confirmation Modal */}
        <AnimatePresence>
          {recurringToDelete && (
            <motion.div
              key="settings-delete-recurring-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={BACKDROP_TRANSITION}
              onClick={() => setRecurringToDelete(null)}
              className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-zinc-950/60 backdrop-blur-xs cursor-pointer"
            >
              <motion.div
                key="settings-delete-recurring-card"
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 8 }}
                transition={SPRING_MODAL}
                onClick={e => e.stopPropagation()}
                className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 max-w-sm w-full space-y-4 cursor-default"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Delete recurring rule?</h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Future automated transactions will stop. Existing logged transactions remain untouched.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 text-xs">
                  <div className="font-semibold text-zinc-900 dark:text-white">
                    {recurringToDelete.note || 'Recurring Movement'}
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 font-mono tabular-nums">
                    {formatEUR(recurringToDelete.amount)} · {formatFrequencyLabel(recurringToDelete)}
                  </div>
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRecurringToDelete(null)}
                    className="flex-1 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all active:scale-95 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const toDelete = recurringToDelete;
                      setRecurringToDelete(null);
                      if (toDelete) {
                        await deleteRecurringMovement(toDelete.id);
                      }
                    }}
                    className="flex-1 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-all active:scale-95 cursor-pointer"
                  >
                    Delete Rule
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Delete Subcategory Confirmation Modal */}
        <AnimatePresence>
          {subcatToDelete && (
            <motion.div
              key="settings-delete-subcat-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={BACKDROP_TRANSITION}
              onClick={() => setSubcatToDelete(null)}
              className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-zinc-950/60 backdrop-blur-xs cursor-pointer"
            >
              <motion.div
                key="settings-delete-subcat-card"
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 8 }}
                transition={SPRING_MODAL}
                onClick={e => e.stopPropagation()}
                className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 max-w-sm w-full space-y-4 cursor-default"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Delete sub-tag?</h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Transactions using this sub-tag will keep their parent category.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 text-xs font-semibold text-zinc-900 dark:text-white">
                  {subcatToDelete.name}
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSubcatToDelete(null)}
                    className="flex-1 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-all active:scale-95 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = subcatToDelete;
                      setSubcatToDelete(null);
                      if (target) {
                        deleteSubcategory(target.catId, target.subId);
                      }
                    }}
                    className="flex-1 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-all active:scale-95 cursor-pointer"
                  >
                    Delete Sub-tag
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Global Main Currency Picker */}
        <CurrencyPickerModal
          isOpen={isCurrencyPickerOpen}
          onClose={() => setIsCurrencyPickerOpen(false)}
          selectedCurrency={mainCurrency}
          onSelectCurrency={code => setMainCurrency(code)}
          title="Main Display Currency"
          subtitle="Sets currency for balances, stats, and future entries"
          zIndexClass="z-[115]"
        />

        {/* Step-by-Step Balance Check & Reconciliation Wizard */}
        <BalanceCheckModal
          isOpen={isBalanceCheckOpen}
          initialAccountId={balanceCheckInitialAccountId}
          onClose={() => {
            setIsBalanceCheckOpen(false);
            setBalanceCheckInitialAccountId(null);
          }}
        />
      </motion.div>
    </MotionConfig>,
    document.body
  );
};
