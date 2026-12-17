import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, LayoutGroup, MotionConfig } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { useScrollLock, useBottomSheetPull } from '../hooks/useBottomSheet';
import { CategoryItem, CategoryKind } from '../types';
import { TagEditContent } from './TagEditModal';
import { AccountEditContent } from './AccountEditModal';
import { PersonEditContent } from './PersonEditModal';
import { CategoryEditContent } from './CategoryEditModal';
import { RecurringManageContent } from './RecurringManageModal';
import { CurrencyPickerContent } from './CurrencyPickerModal';
import { BalanceCheckContent } from './BalanceCheckModal';
import { JoinAccountContent } from './JoinAccountModal';
import { ShareAccountContent } from './ShareAccountModal';
import { SharedAvatarStack } from './SharedAvatarStack';
import { BudgetSettingsPanel } from './BudgetSettingsPanel';
import { BudgetProgressBar } from './BudgetProgressBar';
import { formatFrequencyLabel, estimateMonthlyCost } from '../utils/recurring';
import { getCurrencyInfo } from '../utils/currencies';
import {
  canManageAccountSettings,
  formatSharedWithLabel,
  getSharedWithMembers,
  getSharedWithTooltip,
} from '../utils/accountSharing';
import {
  getOverallReconciliationStatus,
  getAccountCheckupStatus,
} from '../utils/reconciliation';
import {
  TRANSLATIONS,
  getLocalizedCategoryGroupName,
  getLocalizedCategoryName,
  getLocalizedSubcategoryName,
  getLocalizedAccountTypeLabel,
} from '../utils/i18n';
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
  Link2,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
} from 'lucide-react';
import { EmojiGlyph } from './EmojiGlyph';
import { getIcon } from '../utils/icons';
import { resolveAccountColor, resolveCategoryColor } from '../utils/colors';
import { PWAInstallButton } from './PWAInstallButton';
import { AppleShortcutGuideCard } from './AppleShortcutGuideCard';
import { SyncHubCard } from './SyncHubCard';
import {
  GoogleLogoSvg,
  GoogleSignInDriveButton,
  RestoreBackupContent,
} from './DriveBackupRestoreContent';
import { BackupPreview, parseBackupPreview } from '../utils/backupFormat';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  DriveAccountMismatchError,
  DriveAuthExpiredError,
  getDriveAccessToken,
  getDriveConnectedEmail,
  subscribeDriveAuth,
  uploadJsonBackupToDrive,
} from '../utils/googleDriveBackup';
import { useTheme } from '../context/ThemeContext';
import { useAISettings } from '../hooks/useAISettings';
import { AIUsageMeter } from './AIUsageMeter';
import { ACCORDION_TRANSITION, BACKDROP_TRANSITION } from '../utils/motion';
import { ReorderList } from './ReorderList';
import { LanguageSwitcher } from './LanguageSwitcher';

const getEntityId = <T extends { id: string }>(item: T) => item.id;

export type SettingsInitialTab =
  | 'overview'
  | 'groups'
  | 'tags'
  | 'categories'
  | 'accounts'
  | 'recurring'
  | 'people'
  | 'budget'
  | 'data'
  | 'assistant';

export type SettingsSubView =
  | { kind: 'currency-picker' }
  | { kind: 'balance-check'; accountId?: string | null }
  | { kind: 'account-form'; accountId?: string | null }
  | { kind: 'account-share'; accountId: string }
  | { kind: 'account-join'; initialCode?: string }
  | { kind: 'person-form'; personId?: string | null }
  | {
      kind: 'category-form';
      categoryId?: string | null;
      initialKind?: CategoryKind;
      initialGroupId?: string;
    }
  | { kind: 'tag-form'; tagId?: string | null }
  | { kind: 'recurring-form'; ruleId?: string | null }
  | { kind: 'restore-backup' };

export type SettingsOpenRequest =
  | SettingsInitialTab
  | { tab: SettingsInitialTab; subView?: SettingsSubView; focusSection?: 'usage' };

type SettingsSection =
  | 'general'
  | 'assistant'
  | 'accounts'
  | 'categories'
  | 'tags'
  | 'people'
  | 'recurring'
  | 'budget'
  | 'data';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsInitialTab;
  openRequest?: { target: SettingsOpenRequest; key: number };
}

const mapInitialTabToSection = (tab?: SettingsInitialTab): SettingsSection => {
  switch (tab) {
    case 'groups':
    case 'tags':
      return 'tags';
    case 'categories':
    case 'accounts':
    case 'recurring':
    case 'people':
    case 'budget':
    case 'data':
    case 'assistant':
      return tab;
    case 'overview':
    default:
      return 'general';
  }
};

const SPRING_PILL = { type: 'spring' as const, stiffness: 420, damping: 28, mass: 0.8 };
const SPRING_TAP = { type: 'spring' as const, stiffness: 520, damping: 24 };
const EASE_SETTLE = [0.16, 1, 0.3, 1] as const;

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'overview',
  openRequest,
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
    language,
    formatCurrency,
    formatEUR,
    exportCSV,
    getBackupJson,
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
    archivePerson,
    updateAccount,
    updateCategoryItem,
    updateTag,
    updatePerson,
    dataCheckReport,
    sharedCategoryMembers,
    sharedSubcategoryMembers,
    sharedTagMembers,
    sharedPersonMembers,
    derivedSharedTags,
    derivedSharedPeople,
    openOnboardingTour,
    budgetConfig,
    budgetSnapshot,
  } = useLedger();

  const { theme, resolvedTheme, setTheme } = useTheme();
  const {
    assistantEnabled,
    showAdvancedSelector,
    setAssistantEnabled,
    setShowAdvancedSelector,
  } = useAISettings();
  const t = TRANSLATIONS[language];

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
  const [inlineSubView, setInlineSubView] = useState<SettingsSubView | null>(null);
  const [isEditingBalanceTx, setIsEditingBalanceTx] = useState(false);

  // Category & inline deletion states (defined early so open effect can reset them)
  const [categoryActiveKind, setCategoryActiveKind] = useState<CategoryKind>('expense');
  const [expandedCatIds, setExpandedCatIds] = useState<Record<string, boolean>>({});
  const [addingSubcatForCatId, setAddingSubcatForCatId] = useState<string | null>(null);
  const [newSubcatName, setNewSubcatName] = useState('');
  const [subcatError, setSubcatError] = useState<string | null>(null);
  const [editingSubcat, setEditingSubcat] = useState<{
    catId: string;
    subId: string;
    name: string;
  } | null>(null);
  const [editSubcatError, setEditSubcatError] = useState<string | null>(null);
  const [confirmDeleteSubcatKey, setConfirmDeleteSubcatKey] = useState<string | null>(null);
  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);
  const [isDataCheckOpen, setIsDataCheckOpen] = useState(false);

  const desktopScrollRef = useRef<HTMLDivElement>(null);
  const mobileScrollRef = useRef<HTMLDivElement>(null);
  const usageSectionRef = useRef<HTMLDivElement>(null);
  const pendingFocusUsageRef = useRef(false);
  const [usageExpandKey, setUsageExpandKey] = useState(0);

  useEffect(() => {
    if (isOpen) {
      const target = openRequest?.target ?? initialTab;
      const targetTab = typeof target === 'string' ? target : target.tab;
      const targetSubView = typeof target === 'string' ? null : target.subView ?? null;
      const targetFocus = typeof target === 'string' ? undefined : target.focusSection;
      pendingFocusUsageRef.current = targetFocus === 'usage';
      setActiveSection(mapInitialTabToSection(targetTab));
      setMobilePane(targetTab !== 'overview' || targetSubView ? 'detail' : 'menu');
      setInlineSubView(targetSubView);
      setMobileNavDir(1);
      setConfirmDeleteRuleId(null);
      setConfirmDeleteSubcatKey(null);
      if (targetSubView?.kind === 'category-form' && targetSubView.initialKind) {
        setCategoryActiveKind(targetSubView.initialKind);
      }
      if (targetFocus === 'usage') {
        setUsageExpandKey(k => k + 1);
        window.setTimeout(() => {
          pendingFocusUsageRef.current = false;
          if (desktopScrollRef.current) {
            desktopScrollRef.current.scrollTo({
              top: desktopScrollRef.current.scrollHeight,
              behavior: 'smooth',
            });
          }
          if (mobileScrollRef.current) {
            mobileScrollRef.current.scrollTo({
              top: mobileScrollRef.current.scrollHeight,
              behavior: 'smooth',
            });
          }
          usageSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
        }, 280);
      }
    } else {
      pendingFocusUsageRef.current = false;
      setInlineSubView(null);
      setIsEditingBalanceTx(false);
      setConfirmDeleteRuleId(null);
      setConfirmDeleteSubcatKey(null);
      setIsDataCheckOpen(false);
      setPendingLocalRestore(null);
      setDriveStatus(null);
      setMobileSheetBodyHeight(null);
    }
  }, [isOpen, initialTab, openRequest?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset pane scroll to top when switching sections or opening inline subviews (unless jumping to usage)
  useEffect(() => {
    if (pendingFocusUsageRef.current) return;
    desktopScrollRef.current?.scrollTo({ top: 0 });
    mobileScrollRef.current?.scrollTo({ top: 0 });
  }, [activeSection, inlineSubView]);

  const { sheetRef, pullY, onHandlePointerDown } = useBottomSheetPull({
    isOpen: isOpen && !isEditingBalanceTx,
    isMobile,
    onClose,
  });
  const mobileHeaderRef = useRef<HTMLDivElement>(null);
  const mobileContentMeasureRef = useRef<HTMLDivElement>(null);
  const [mobileSheetBodyHeight, setMobileSheetBodyHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen || !isMobile) {
      setMobileSheetBodyHeight(null);
      return;
    }

    const updateHeight = () => {
      const contentEl = mobileContentMeasureRef.current;
      if (!contentEl) return;
      const headerH = mobileHeaderRef.current?.offsetHeight || 72;
      const viewportH = window.visualViewport?.height || window.innerHeight;
      const maxBodyH = Math.max(220, Math.floor(viewportH * 0.92 - headerH));
      const measuredH = Math.ceil(contentEl.scrollHeight);
      setMobileSheetBodyHeight(Math.min(measuredH, maxBodyH));
    };

    const rafId = window.requestAnimationFrame(updateHeight);
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            updateHeight();
          })
        : null;
    if (observer && mobileContentMeasureRef.current) {
      observer.observe(mobileContentMeasureRef.current);
    }
    window.addEventListener('resize', updateHeight);
    window.visualViewport?.addEventListener('resize', updateHeight);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', updateHeight);
      window.visualViewport?.removeEventListener('resize', updateHeight);
    };
  }, [isOpen, isMobile, mobilePane, activeSection, inlineSubView]);

  const [justMovedId, setJustMovedId] = useState<string | null>(null);

  const triggerMovedHighlight = (id: string) => {
    setJustMovedId(id);
    setTimeout(() => {
      setJustMovedId(prev => (prev === id ? null : prev));
    }, 480);
  };

  useScrollLock(isOpen);

  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [confirmWipeCloud, setConfirmWipeCloud] = useState(false);
  const [importStatus, setImportStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(() => getDriveAccessToken());
  const [driveEmail, setDriveEmail] = useState<string | null>(() => getDriveConnectedEmail());
  const [isBackingUpToDrive, setIsBackingUpToDrive] = useState(false);
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [driveStatus, setDriveStatus] = useState<{
    type: 'success' | 'error';
    message: string;
    webViewLink?: string;
  } | null>(null);
  const [pendingLocalRestore, setPendingLocalRestore] = useState<{
    filename: string;
    preview: BackupPreview;
  } | null>(null);

  useEffect(() => {
    const syncDrive = () => {
      setDriveToken(getDriveAccessToken());
      setDriveEmail(getDriveConnectedEmail());
    };
    syncDrive();
    return subscribeDriveAuth(syncDrive);
  }, []);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const monthlyRunRate = useMemo(() => estimateMonthlyCost(recurringMovements), [recurringMovements]);
  const activeAccounts = useMemo(() => accounts.filter(a => !a.isArchived), [accounts]);
  const archivedAccounts = useMemo(() => accounts.filter(a => a.isArchived), [accounts]);
  const activePeople = useMemo(() => people.filter(p => !p.isArchived), [people]);
  const archivedPeople = useMemo(() => people.filter(p => p.isArchived), [people]);
  const reconciliationOverview = useMemo(
    () => getOverallReconciliationStatus(accounts, transactions, new Date(), language),
    [accounts, transactions, language]
  );
  const sortedTags = useMemo(
    () => [...tags].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [tags]
  );
  const externalSharedTags = useMemo(
    () => derivedSharedTags.filter(dt => !tags.some(pt => pt.id === dt.id || pt.name.toLowerCase() === dt.name.toLowerCase())),
    [derivedSharedTags, tags]
  );
  const externalSharedPeople = useMemo(
    () => derivedSharedPeople.filter(dp => !people.some(pp => pp.id === dp.id)),
    [derivedSharedPeople, people]
  );

  // Keyboard Escape listener (steps out of inline confirmations -> inlineSubView -> mobile detail -> modal)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isEditingBalanceTx) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (confirmDeleteRuleId) {
        setConfirmDeleteRuleId(null);
        return;
      }
      if (confirmDeleteSubcatKey) {
        setConfirmDeleteSubcatKey(null);
        return;
      }
      if (inlineSubView) {
        setInlineSubView(null);
        return;
      }
      if (isMobile && mobilePane === 'detail') {
        setMobileNavDir(-1);
        setMobilePane('menu');
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    isEditingBalanceTx,
    confirmDeleteRuleId,
    confirmDeleteSubcatKey,
    inlineSubView,
    isMobile,
    mobilePane,
    onClose,
  ]);

  if (typeof document === 'undefined') return null;

  const totalCategories = categoryGroups.reduce((sum, g) => sum + g.categories.length, 0);
  const pinnedTag = sortedTags.find(g => g.isPinnedAlwaysActive && !g.isArchived);
  const currInfo = getCurrencyInfo(mainCurrency);

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = event => {
      try {
        const text = event.target?.result as string;
        const parsed = parseBackupPreview(text || '');
        if (!parsed.valid) {
          setImportStatus({
            type: 'error',
            message:
              language === 'it'
                ? 'Impossibile leggere il file di backup JSON. Verifica che sia un backup Skei valido.'
                : 'Failed to parse backup JSON file. Make sure it is a valid Skei backup.',
          });
          return;
        }
        setImportStatus(null);
        setPendingLocalRestore({
          filename: file.name,
          preview: parsed.preview,
        });
        if (inlineSubView?.kind !== 'restore-backup') {
          setMobileNavDir(1);
          setInlineSubView({ kind: 'restore-backup' });
        }
      } catch {
        setImportStatus({
          type: 'error',
          message: language === 'it' ? 'Formato file non valido.' : 'Invalid file format.',
        });
      }
    };
    reader.readAsText(file);
    if (e.target) e.target.value = '';
  };

  const handleRestoreConfirmed = async (
    rawJson: string,
    source: 'local' | 'drive',
    filename: string
  ): Promise<boolean> => {
    const success = await importJSON(rawJson);
    if (success) {
      setImportStatus({
        type: 'success',
        message:
          language === 'it'
            ? `Backup "${filename}" ripristinato da ${source === 'drive' ? 'Google Drive' : 'dispositivo'}!`
            : `Restored "${filename}" from ${source === 'drive' ? 'Google Drive' : 'device'}!`,
      });
    }
    return success;
  };

  const handleConnectDriveOnly = async () => {
    setIsConnectingDrive(true);
    setDriveStatus(null);
    try {
      const res = await connectGoogleDrive();
      setDriveToken(res.token);
      setDriveEmail(res.email);
    } catch (err) {
      if (err instanceof DriveAccountMismatchError) {
        setDriveStatus({
          type: 'error',
          message:
            language === 'it'
              ? 'Seleziona lo stesso account Google con cui hai effettuato l’accesso a Skei.'
              : 'Please select the same Google account you are signed into Skei with.',
        });
      } else {
        const code = (err as { code?: string })?.code || '';
        if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
          setDriveStatus({
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : language === 'it'
                ? 'Connessione a Google Drive non riuscita.'
                : 'Failed to connect to Google Drive.',
          });
        }
      }
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleBackupToDrive = async () => {
    setIsBackingUpToDrive(true);
    setDriveStatus(null);
    try {
      let token = getDriveAccessToken();
      if (!token) {
        const res = await connectGoogleDrive();
        token = res.token;
        setDriveToken(res.token);
        setDriveEmail(res.email);
      }

      const { filename, content } = getBackupJson();
      const uploaded = await uploadJsonBackupToDrive(token, filename, content);
      setDriveStatus({
        type: 'success',
        message:
          language === 'it'
            ? `Backup "${uploaded.name}" salvato su Google Drive (cartella Skei Backups).`
            : `Saved "${uploaded.name}" to Google Drive (Skei Backups folder).`,
        webViewLink: uploaded.webViewLink,
      });
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveToken(null);
        setDriveStatus({
          type: 'error',
          message:
            language === 'it'
              ? 'La sessione Google Drive è scaduta. Riprova per riconnetterti.'
              : 'Your Google Drive session expired. Click again to reconnect.',
        });
      } else if (err instanceof DriveAccountMismatchError) {
        setDriveStatus({
          type: 'error',
          message:
            language === 'it'
              ? 'Seleziona lo stesso account Google con cui hai effettuato l’accesso a Skei.'
              : 'Please select the same Google account you are signed into Skei with.',
        });
      } else {
        const code = (err as { code?: string })?.code || '';
        if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
          setDriveStatus({
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : language === 'it'
                ? 'Upload su Google Drive non riuscito.'
                : 'Failed to upload backup to Google Drive.',
          });
        }
      }
    } finally {
      setIsBackingUpToDrive(false);
    }
  };

  // Subcategory helpers
  const toggleCatExpand = (catId: string) => {
    setExpandedCatIds(prev => ({ ...prev, [catId]: !prev[catId] }));
    setAddingSubcatForCatId(null);
    setSubcatError(null);
    setEditingSubcat(null);
    setEditSubcatError(null);
  };

  const handleAddSubcat = (catId: string) => {
    const trimmed = newSubcatName.trim();
    if (!trimmed) {
      setSubcatError(t.validation.subcategoryNameRequired);
      return;
    }
    setSubcatError(null);
    addSubcategory(catId, trimmed);
    setNewSubcatName('');
    setAddingSubcatForCatId(null);
  };

  const handleSaveSubcatEdit = () => {
    if (!editingSubcat) return;
    const trimmed = editingSubcat.name.trim();
    if (!trimmed) {
      setEditSubcatError(t.validation.subcategoryNameRequired);
      return;
    }
    setEditSubcatError(null);
    updateSubcategory(editingSubcat.catId, editingSubcat.subId, trimmed);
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
      title: language === 'it' ? 'Preferenze' : 'Preferences',
      items: [
        {
          id: 'general',
          label: language === 'it' ? 'Generale' : 'General',
          description: language === 'it'
            ? 'Aspetto tema, lingua, valuta principale e tour'
            : 'Theme appearance, language, display currency, and onboarding tour',
          mobileSummary: `${theme === 'system' ? (language === 'it' ? 'Sistema' : 'System') : theme === 'dark' ? (language === 'it' ? 'Scuro' : 'Dark') : (language === 'it' ? 'Chiaro' : 'Light')} · ${currInfo.code}`,
          icon: SlidersHorizontal,
          iconClass: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200',
        },
        {
          id: 'assistant',
          label: language === 'it' ? 'Assistente IA' : 'AI Assistant',
          description: language === 'it'
            ? 'Gestisci assistente, livello di ragionamento, voce e scontrini'
            : 'Manage floating assistant, reasoning depth, and voice/OCR tools',
          mobileSummary: assistantEnabled
            ? showAdvancedSelector
              ? (language === 'it' ? 'Attivo · Selettore avanzato' : 'Enabled · Advanced selector')
              : (language === 'it' ? 'Attivo · Instradamento auto' : 'Enabled · Auto routing')
            : (language === 'it' ? 'Disattivato' : 'Disabled'),
          icon: MessageSquare,
          iconClass: 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950',
        },
      ],
    },
    {
      title: language === 'it' ? 'Configurazione Registro' : 'Ledger Setup',
      items: [
        {
          id: 'accounts',
          label: language === 'it' ? 'Conti' : 'Accounts',
          description: language === 'it'
            ? 'Riordina conti, verifica i saldi reali e imposta il conto predefinito'
            : 'Reorder accounts, check real balances, and set Quick Log default',
          mobileSummary: reconciliationOverview.isAnyOverdue
            ? `${activeAccounts.length} ${activeAccounts.length === 1 ? (language === 'it' ? 'conto' : 'account') : (language === 'it' ? 'conti' : 'accounts')} · ${language === 'it' ? 'Verifica necessaria' : 'Balance check due'}`
            : `${activeAccounts.length} ${activeAccounts.length === 1 ? (language === 'it' ? 'conto' : 'account') : (language === 'it' ? 'conti' : 'accounts')}`,
          icon: CreditCard,
          iconClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300',
          count: activeAccounts.length,
          overdueBadge: reconciliationOverview.isAnyOverdue ? '7d+' : undefined,
        },
        {
          id: 'categories',
          label: language === 'it' ? 'Categorie' : 'Categories',
          description: language === 'it'
            ? 'Personalizza categorie di spesa ed entrata e sottocategorie'
            : 'Customize expense & income categories and inline sub-tags',
          mobileSummary: `${totalCategories} ${language === 'it' ? 'categorie' : 'categories'} · ${categoryGroups.length} ${language === 'it' ? 'gruppi' : 'groups'}`,
          icon: LayoutGrid,
          iconClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
          count: totalCategories,
        },
        {
          id: 'tags',
          label: language === 'it' ? 'Tag' : 'Tags',
          description: language === 'it'
            ? 'Organizza viaggi o progetti, imposta budget e fissa tag automatici'
            : 'Organize trips or projects, set budgets, and pin auto-tags',
          mobileSummary: pinnedTag
            ? `${sortedTags.length} ${language === 'it' ? 'tag' : (sortedTags.length === 1 ? 'tag' : 'tags')} · #${pinnedTag.name} ${language === 'it' ? 'fissato' : 'pinned'}`
            : `${sortedTags.length} ${language === 'it' ? 'tag' : (sortedTags.length === 1 ? 'tag' : 'tags')}`,
          icon: Tag,
          iconClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300',
          count: sortedTags.length,
        },
        {
          id: 'people',
          label: language === 'it' ? 'Persone' : 'People',
          description: language === 'it'
            ? 'Gestisci i contatti per spese condivise e chi ti deve soldi'
            : 'Manage contacts for split bills and owed balances',
          mobileSummary:
            totalPendingOwed > 0
              ? `${people.length} ${language === 'it' ? 'contatti' : 'contacts'} · ${formatEUR(totalPendingOwed)} ${language === 'it' ? 'ti devono' : 'owed'}`
              : `${people.length} ${people.length === 1 ? (language === 'it' ? 'contatto' : 'contact') : (language === 'it' ? 'contatti' : 'contacts')}`,
          icon: Users,
          iconClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
          count: people.length,
        },
        {
          id: 'recurring',
          label: language === 'it' ? 'Ricorrenti' : 'Recurring',
          description: language === 'it'
            ? 'Abbonamenti automatici, entrate periodiche e trasferimenti programmati'
            : 'Automated subscriptions, income, and scheduled transfers',
          mobileSummary: `${recurringMovements.filter(r => r.isActive).length} ${language === 'it' ? 'attivi' : 'active'} · ${formatEUR(monthlyRunRate.monthlyExpenses)}/${language === 'it' ? 'mese' : 'mo'}`,
          icon: Repeat,
          iconClass: 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300',
          count: recurringMovements.length,
        },
        {
          id: 'budget',
          label: t.budget.title,
          description: t.budget.subtitle,
          mobileSummary: budgetConfig.enabled
            ? (budgetConfig.globalMonthlyLimit
                ? `${t.common.active} · ${formatEUR(budgetConfig.globalMonthlyLimit)}`
                : t.common.active)
            : t.common.paused,
          icon: Gauge,
          iconClass: 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950',
        },
      ],
    },
    {
      title: language === 'it' ? 'Cloud e Dati' : 'Cloud & Data',
      items: [
        {
          id: 'data',
          label: language === 'it' ? 'Sincronizzazione e Backup' : 'Sync & Backup',
          description: language === 'it'
            ? 'Stato sincronizzazione Google Cloud, esportazioni JSON/CSV e ripristino'
            : 'Google Cloud sync status, JSON/CSV exports, and reset tools',
          mobileSummary:
            cloudSyncStatus === 'synced'
              ? (language === 'it' ? 'Sincronizzato · Esporta' : 'Synced · Export & reset')
              : cloudSyncStatus === 'syncing'
              ? (language === 'it' ? 'Sincronizzazione...' : 'Syncing...')
              : (language === 'it' ? 'In coda offline' : 'Offline queue'),
          icon: Database,
          iconClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
        },
      ],
    },
  ];

  const allNavItems = navGroups.flatMap(g => g.items);
  const currentSectionMeta = allNavItems.find(item => item.id === activeSection) || allNavItems[0];

  const handleSelectDesktopSection = (sectionId: SettingsSection) => {
    setActiveSection(sectionId);
    setInlineSubView(null);
    setConfirmDeleteRuleId(null);
    setConfirmDeleteSubcatKey(null);
  };

  const openMobileSection = (sectionId: SettingsSection) => {
    setMobileNavDir(1);
    setActiveSection(sectionId);
    setInlineSubView(null);
    setConfirmDeleteRuleId(null);
    setConfirmDeleteSubcatKey(null);
    setMobilePane('detail');
  };

  const backToMobileMenu = () => {
    setMobileNavDir(-1);
    setInlineSubView(null);
    setMobilePane('menu');
  };

  const handleMobileBack = () => {
    if (inlineSubView) {
      setMobileNavDir(-1);
      setInlineSubView(null);
    } else {
      backToMobileMenu();
    }
  };

  const getInlineSubViewMeta = (): {
    title: string;
    subtitle: string;
    backLabel: string;
  } | null => {
    if (!inlineSubView) return null;
    const isIt = language === 'it';
    switch (inlineSubView.kind) {
      case 'currency-picker':
        return {
          title: isIt ? 'Valuta Principale' : 'Main Display Currency',
          subtitle: isIt
            ? 'Imposta la valuta per saldi, statistiche e nuovi movimenti'
            : 'Sets currency for balances, stats, and future entries',
          backLabel: isIt ? 'Generale' : 'General',
        };
      case 'balance-check':
        return {
          title: isIt ? 'Verifica Saldi' : 'Balance Check',
          subtitle: isIt
            ? 'Confronta i saldi reali di banca e contanti con Skei'
            : 'Compare actual wallet & bank balances with Skei',
          backLabel: isIt ? 'Conti' : 'Accounts',
        };
      case 'account-form': {
        const acc = inlineSubView.accountId
          ? accounts.find(a => a.id === inlineSubView.accountId) || null
          : null;
        return {
          title: acc ? (isIt ? 'Modifica Conto' : 'Edit Account') : (isIt ? 'Nuovo Conto' : 'Add New Account'),
          subtitle: acc
            ? (isIt ? `Modifica i dettagli di ${acc.name}` : `Modify details for ${acc.name}`)
            : (isIt ? 'Crea un conto corrente, risparmio, contanti o condiviso' : 'Create a checking, savings, cash wallet, or shared account'),
          backLabel: isIt ? 'Conti' : 'Accounts',
        };
      }
      case 'account-share': {
        const acc = accounts.find(a => a.id === inlineSubView.accountId) || null;
        const memberCount = acc?.memberUids?.length || 1;
        return {
          title: acc ? (isIt ? `Condividi "${acc.name}"` : `Share "${acc.name}"`) : (isIt ? 'Condividi Conto' : 'Share Account'),
          subtitle: acc?.isShared
            ? `${isIt ? 'Proprietario' : 'Owner'}: ${acc.ownerName || (isIt ? 'Proprietario' : 'Owner')} · ${memberCount} ${memberCount === 1 ? (isIt ? 'membro' : 'member') : (isIt ? 'membri' : 'members')}`
            : (isIt ? 'Invita un altro utente Skei a collaborare' : 'Invite another Skei user to collaborate'),
          backLabel: isIt ? 'Conti' : 'Accounts',
        };
      }
      case 'account-join':
        return {
          title: isIt ? 'Unisciti a un Conto Condiviso' : 'Join Shared Account',
          subtitle: isIt ? 'Inserisci un codice d’invito o incolla il link' : 'Enter an invite code or paste a share link',
          backLabel: isIt ? 'Conti' : 'Accounts',
        };
      case 'person-form': {
        const p = inlineSubView.personId
          ? people.find(item => item.id === inlineSubView.personId) || null
          : null;
        return {
          title: p ? (isIt ? 'Modifica Persona' : 'Edit Person') : (isIt ? 'Nuova Persona' : 'Add Person'),
          subtitle: p
            ? (isIt ? `Aggiorna ${p.name}` : `Update ${p.name}`)
            : (isIt ? 'Aggiungi un amico o contatto per dividere le spese' : 'Add a friend, roommate, or contact for split bills'),
          backLabel: isIt ? 'Persone' : 'People',
        };
      }
      case 'category-form': {
        let cat: CategoryItem | null = null;
        if (inlineSubView.categoryId) {
          for (const g of categoryGroups) {
            const match = g.categories.find(c => c.id === inlineSubView.categoryId);
            if (match) {
              cat = match;
              break;
            }
          }
        }
        return {
          title: cat ? (isIt ? 'Modifica Categoria' : 'Edit Category') : (isIt ? 'Nuova Categoria' : 'Add Category'),
          subtitle: cat
            ? `${isIt ? 'Personalizza' : 'Customize'} ${getLocalizedCategoryName(cat.id, cat.name, language)}`
            : (isIt ? 'Crea una categoria personalizzata con icona e colore' : 'Create a custom category with icon & color'),
          backLabel: isIt ? 'Categorie' : 'Categories',
        };
      }
      case 'tag-form': {
        const tg = inlineSubView.tagId
          ? tags.find(item => item.id === inlineSubView.tagId) || null
          : null;
        return {
          title: tg ? (isIt ? 'Modifica Tag' : 'Edit Tag') : (isIt ? 'Nuovo Tag' : 'Add Tag'),
          subtitle: tg
            ? `${isIt ? 'Configura' : 'Configure'} #${tg.name}`
            : (isIt ? 'Crea un viaggio, evento o budget personalizzato' : 'Create a trip, event, or custom budget tag'),
          backLabel: isIt ? 'Tag' : 'Tags',
        };
      }
      case 'recurring-form': {
        const r = inlineSubView.ruleId
          ? recurringMovements.find(item => item.id === inlineSubView.ruleId) || null
          : null;
        return {
          title: r
            ? (isIt ? 'Modifica Movimento Ricorrente' : 'Edit Recurring Movement')
            : (isIt ? 'Nuovo Movimento Ricorrente' : 'New Recurring Movement'),
          subtitle: isIt ? 'Registrato automaticamente alla scadenza' : 'Automatically posts when due',
          backLabel: isIt ? 'Ricorrenti' : 'Recurring',
        };
      }
      case 'restore-backup':
        return {
          title: isIt ? 'Ripristina Backup JSON' : 'Restore JSON Backup',
          subtitle: isIt
            ? 'Scegli un file dal dispositivo o direttamente da Google Drive'
            : 'Choose a backup file from your device or directly from Google Drive',
          backLabel: isIt ? 'Sincronizzazione e Backup' : 'Sync & Backup',
        };
    }
  };

  const inlineSubViewMeta = getInlineSubViewMeta();

  const renderInlineSubView = () => {
    if (!inlineSubView) return null;
    switch (inlineSubView.kind) {
      case 'currency-picker':
        return (
          <CurrencyPickerContent
            selectedCurrency={mainCurrency}
            onSelectCurrency={code => setMainCurrency(code)}
            onClose={() => setInlineSubView(null)}
            autoFocus={!isMobile}
            listMaxHeightClass="max-h-[420px]"
          />
        );
      case 'balance-check':
        return (
          <BalanceCheckContent
            variant="inline"
            isActive={isOpen && inlineSubView.kind === 'balance-check'}
            isMobile={isMobile}
            initialAccountId={inlineSubView.accountId ?? null}
            onEditingTransactionChange={setIsEditingBalanceTx}
            onClose={() => setInlineSubView(null)}
          />
        );
      case 'account-form': {
        const targetAcc = inlineSubView.accountId
          ? accounts.find(a => a.id === inlineSubView.accountId) || null
          : null;
        return (
          <AccountEditContent
            hideHeader
            account={targetAcc}
            onOpenShare={acc => setInlineSubView({ kind: 'account-share', accountId: acc.id })}
            onClose={() => setInlineSubView(null)}
          />
        );
      }
      case 'account-share': {
        const targetAcc = accounts.find(a => a.id === inlineSubView.accountId) || null;
        return (
          <ShareAccountContent
            hideHeader
            account={targetAcc}
            onClose={() => setInlineSubView(null)}
          />
        );
      }
      case 'account-join':
        return (
          <JoinAccountContent
            hideHeader
            initialCode={inlineSubView.initialCode}
            onClose={() => setInlineSubView(null)}
          />
        );
      case 'person-form': {
        const targetPerson = inlineSubView.personId
          ? people.find(p => p.id === inlineSubView.personId) || null
          : null;
        return (
          <PersonEditContent
            hideHeader
            person={targetPerson}
            onClose={() => setInlineSubView(null)}
          />
        );
      }
      case 'category-form': {
        let targetCat: CategoryItem | null = null;
        if (inlineSubView.categoryId) {
          for (const g of categoryGroups) {
            const match = g.categories.find(c => c.id === inlineSubView.categoryId);
            if (match) {
              targetCat = match;
              break;
            }
          }
        }
        return (
          <CategoryEditContent
            hideHeader
            category={targetCat}
            initialKind={inlineSubView.initialKind ?? categoryActiveKind}
            initialGroupId={inlineSubView.initialGroupId}
            onNavigateToBudget={() => {
              setInlineSubView(null);
              setActiveSection('budget');
              if (isMobile) setMobilePane('detail');
            }}
            onClose={() => setInlineSubView(null)}
          />
        );
      }
      case 'tag-form': {
        const targetTag = inlineSubView.tagId
          ? tags.find(t => t.id === inlineSubView.tagId) || null
          : null;
        return (
          <TagEditContent
            hideHeader
            tag={targetTag}
            onNavigateToBudget={() => {
              setInlineSubView(null);
              setActiveSection('budget');
              if (isMobile) setMobilePane('detail');
            }}
            onClose={() => setInlineSubView(null)}
          />
        );
      }
      case 'recurring-form': {
        const targetRule = inlineSubView.ruleId
          ? recurringMovements.find(r => r.id === inlineSubView.ruleId) || null
          : null;
        return (
          <RecurringManageContent
            hideHeader
            editingRule={targetRule}
            onClose={() => setInlineSubView(null)}
          />
        );
      }
      case 'restore-backup':
        return (
          <RestoreBackupContent
            onChooseLocalFile={() => fileInputRef.current?.click()}
            externalLocalCandidate={pendingLocalRestore}
            onClearExternalLocalCandidate={() => setPendingLocalRestore(null)}
            onRestoreConfirmed={handleRestoreConfirmed}
            onClose={() => {
              setPendingLocalRestore(null);
              setInlineSubView(null);
            }}
          />
        );
    }
  };

  // Contextual "+ Add" primary action for Ledger sections (hidden when in an inline sub-view)
  const renderSectionAction = () => {
    if (inlineSubView) return null;
    const isIt = language === 'it';
    switch (activeSection) {
      case 'accounts':
        return (
          <button
            type="button"
            onClick={() => setInlineSubView({ kind: 'account-form', accountId: null })}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{isIt ? 'Aggiungi Conto' : 'Add Account'}</span>
          </button>
        );
      case 'categories':
        return (
          <button
            type="button"
            onClick={() =>
              setInlineSubView({
                kind: 'category-form',
                categoryId: null,
                initialKind: categoryActiveKind,
              })
            }
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{isIt ? 'Aggiungi Categoria' : 'Add Category'}</span>
          </button>
        );
      case 'tags':
        return (
          <button
            type="button"
            onClick={() => setInlineSubView({ kind: 'tag-form', tagId: null })}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{isIt ? 'Aggiungi Tag' : 'Add Tag'}</span>
          </button>
        );
      case 'people':
        return (
          <button
            type="button"
            onClick={() => setInlineSubView({ kind: 'person-form', personId: null })}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{isIt ? 'Aggiungi Persona' : 'Add Person'}</span>
          </button>
        );
      case 'recurring':
        return (
          <button
            type="button"
            onClick={() => setInlineSubView({ kind: 'recurring-form', ruleId: null })}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>{isIt ? 'Nuova Regola' : 'New Rule'}</span>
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
                    {language === 'it' ? 'Aspetto' : 'Appearance'}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {language === 'it' ? 'Scegli Chiaro, Scuro o segui il dispositivo' : 'Choose Light, Dark, or follow your device setting'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 sm:inline-flex items-center p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl border border-zinc-200/60 dark:border-zinc-700/60 w-full sm:w-auto">
                {(['light', 'dark', 'system'] as const).map(mode => {
                  const isSelected = theme === mode;
                  const modeLabel = language === 'it'
                    ? { light: 'Chiaro', dark: 'Scuro', system: 'Sistema' }[mode]
                    : mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTheme(mode)}
                      className={`relative px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center ${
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
                      <span className="relative z-10">{modeLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Language Selector - Clean Apple Segmented Switcher (No Uppercase) */}
            <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-800 dark:text-zinc-200 shrink-0">
                  <Globe className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-zinc-950 dark:text-white text-sm block">
                    {language === 'it' ? 'Lingua' : 'Language'}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 block">
                    {language === 'it' ? 'Scegli la lingua dell’interfaccia' : 'Choose the interface language'}
                  </span>
                </div>
              </div>

              <LanguageSwitcher variant="segmented" layoutId="settings-language-pill" />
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
                      {language === 'it' ? 'Valuta Principale' : 'Main Currency'} · <span className="font-mono">{currInfo.code}</span>
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate block">
                      {currInfo.name} · {language === 'it' ? 'Anteprima' : 'Preview'}:{' '}
                      <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatCurrency(1234.56)}
                      </span>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setInlineSubView({ kind: 'currency-picker' })}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{language === 'it' ? 'Cambia' : 'Change'}</span>
                </button>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed border-t border-zinc-100 dark:border-zinc-800 pt-3">
                {language === 'it'
                  ? 'Applicata a saldi, statistiche e nuovi movimenti. Gli importi storici convertiti rimangono invariati.'
                  : 'Applies to balances, statistics, and new entries. Previously locked historical amounts remain unchanged.'}
              </p>
            </div>

            {/* App & Onboarding */}
            <div className="space-y-2.5 pt-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1 block">
                {language === 'it' ? 'Applicazione e Guida' : 'App & Walkthrough'}
              </span>

              <PWAInstallButton variant="settings" />

              <AppleShortcutGuideCard
                defaultAccountName={(accounts.find(a => a.isDefault && !a.isArchived) || accounts.find(a => !a.isArchived))?.name}
              />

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
                      {language === 'it' ? 'Tour di Benvenuto e Guida' : 'Welcome Tour & Setup Guide'}
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 block truncate">
                      {language === 'it'
                        ? 'Rivedi il tour passo-passo, la valuta e la configurazione dei conti'
                        : 'Replay the step-by-step walkthrough, currency, and account setup'}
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
      case 'assistant': {
        const isIt = language === 'it';
        return (
          <div className="space-y-4">
            <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="min-w-0">
                  <span className="font-semibold text-zinc-950 dark:text-white text-sm block">
                    {isIt ? 'Abilita Assistente IA' : 'Enable AI Assistant'}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 block leading-snug mt-0.5">
                    {isIt
                      ? 'Mostra il pulsante flottante per chat, scansione scontrini e comandi vocali'
                      : 'Show the floating assistant for chat, receipt scanning, and voice logging'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={assistantEnabled}
                aria-label={isIt ? 'Abilita Assistente IA' : 'Enable AI Assistant'}
                onClick={() => setAssistantEnabled(!assistantEnabled)}
                className={`relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 cursor-pointer ${
                  assistantEnabled
                    ? 'bg-zinc-950 dark:bg-zinc-100'
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <motion.span
                  animate={{ x: assistantEnabled ? 23 : 3 }}
                  transition={SPRING_TAP}
                  className={`block w-4.5 h-4.5 rounded-full shadow-xs ${
                    assistantEnabled
                      ? 'bg-white dark:bg-zinc-950'
                      : 'bg-white dark:bg-zinc-200'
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
                            {isIt ? 'Selettore Livello di Ragionamento' : 'Advanced Depth Selector'}
                          </span>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400 block leading-snug mt-0.5">
                            {isIt
                              ? 'Mostra controlli manuali Veloce, Standard e Approfondito nell’assistente'
                              : 'Show manual Fast, Standard, and Deep controls inside the assistant'}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={showAdvancedSelector}
                        aria-label={isIt ? 'Mostra Selettore Avanzato' : 'Show Advanced Depth Selector'}
                        onClick={() => setShowAdvancedSelector(!showAdvancedSelector)}
                        className={`relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 cursor-pointer ${
                          showAdvancedSelector
                            ? 'bg-zinc-950 dark:bg-zinc-100'
                            : 'bg-zinc-300 dark:bg-zinc-700'
                        }`}
                      >
                        <motion.span
                          animate={{ x: showAdvancedSelector ? 23 : 3 }}
                          transition={SPRING_TAP}
                          className={`block w-4.5 h-4.5 rounded-full shadow-xs ${
                            showAdvancedSelector
                              ? 'bg-white dark:bg-zinc-950'
                              : 'bg-white dark:bg-zinc-200'
                          }`}
                        />
                      </button>
                    </div>

                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed border-t border-zinc-100 dark:border-zinc-800 pt-3">
                      {isIt
                        ? 'Per impostazione predefinita, Skei sceglie automaticamente il modello migliore. Attiva questa opzione per forzare analisi approfondite.'
                        : 'By default, Skei routes requests automatically for instant responses. Turn this on if you want to manually force Deep reasoning on complex financial audits.'}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/30 divide-y divide-zinc-200/60 dark:divide-zinc-800">
                    <div className="px-4 py-3">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-white">
                        {isIt ? 'Funzionalità Incluse' : 'Included Capabilities'}
                      </span>
                    </div>
                    <div className="p-4 flex items-start gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                      <ImagePlus className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-zinc-900 dark:text-zinc-200">
                          {isIt ? 'Foto Scontrini e Liste:' : 'Receipt & List Photos:'}
                        </strong>{' '}
                        {isIt
                          ? 'Carica, incolla o trascina foto di scontrini o liste di spese per estrarle automaticamente.'
                          : 'Upload, paste, or drop photos of receipts or expense lists to extract and log entries automatically.'}
                      </span>
                    </div>
                    <div className="p-4 flex items-start gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                      <Mic className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-zinc-900 dark:text-zinc-200">
                          {isIt ? 'Voce Live:' : 'Live Voice:'}
                        </strong>{' '}
                        {isIt
                          ? 'Conversazioni vocali in tempo reale e registrazione a mani libere.'
                          : 'Real-time spoken conversations and hands-free ledger updates.'}
                      </span>
                    </div>
                    <div className="p-4 flex items-start gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                      <Clock className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-zinc-900 dark:text-zinc-200">
                          {isIt ? 'Memoria di Sessione:' : 'Session Memory:'}
                        </strong>{' '}
                        {isIt
                          ? 'La cronologia della chat resta solo nella scheda attiva e si cancella alla chiusura.'
                          : 'Chat history stays only in your active browser tab and clears when closed.'}
                      </span>
                    </div>
                  </div>

                  <div ref={usageSectionRef}>
                    <AIUsageMeter forceExpandKey={usageExpandKey} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      }

      // =========================================================================
      // ACCOUNTS
      // =========================================================================
      case 'accounts': {
        const isIt = language === 'it';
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
                {isIt
                  ? 'Trascina o usa le frecce per riordinare. Il conto predefinito resta selezionato in Registrazione Rapida.'
                  : 'Drag handle or use arrows to reorder. Your default account stays pre-selected in Quick Log.'}
              </p>
              {isMobile && renderSectionAction()}
            </div>

            {/* Balance Check & Join Shared Launcher Bar */}
            {activeAccounts.length > 0 && (
              <div className="px-4 py-3 rounded-xl bg-zinc-900 dark:bg-zinc-950 border border-zinc-800 dark:border-zinc-800 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Scale className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                    <span className="font-semibold text-white text-xs sm:text-[13px]">
                      {isIt ? 'Verifica Saldi' : 'Balance Check'}
                    </span>
                    {reconciliationOverview.isAnyOverdue ? (
                      <span className="text-[11px] font-semibold text-amber-300">
                        · {isIt ? 'Oltre 7gg' : '7d+ overdue'}
                      </span>
                    ) : reconciliationOverview.checkedCount > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{isIt ? 'Aggiornato' : 'Up to date'}</span>
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {reconciliationOverview.summaryLabel} · {isIt ? 'Confronta con app bancarie' : 'Compare wallet & bank apps'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto flex-wrap">
                  <button
                    type="button"
                    onClick={() => setInlineSubView({ kind: 'account-join' })}
                    className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold bg-zinc-800 text-zinc-100 hover:bg-zinc-700 border border-zinc-700 transition-colors cursor-pointer shrink-0 flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{t.accounts.joinShared}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setInlineSubView({ kind: 'balance-check', accountId: null })}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-white text-zinc-950 hover:bg-zinc-100 transition-colors cursor-pointer shrink-0 flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <span>{t.accounts.checkBalances}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {activeAccounts.length > 0 && (
              <div className="pt-1 flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                  {isIt ? `Conti Attivi (${activeAccounts.length})` : `Active Accounts (${activeAccounts.length})`}
                </span>
              </div>
            )}

            {activeAccounts.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2.5">
                <CreditCard className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {isIt ? 'Nessun conto attivo' : 'No active accounts'}
                </p>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setInlineSubView({ kind: 'account-form', accountId: null })}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
                  >
                    + {t.accounts.addAccount}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInlineSubView({ kind: 'account-join' })}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{t.accounts.joinShared}</span>
                  </button>
                </div>
              </div>
            ) : (
              <ReorderList
                items={activeAccounts}
                getId={getEntityId}
                onReorderIds={reorderAccounts}
                renderItem={(acc, index, totalCount, startDrag, isDragging) => {
                  const bal = calculatedBalances[acc.id] ?? acc.initialBalance;
                  const Icon = getIcon(acc.icon, Landmark);
                  const checkStatus = getAccountCheckupStatus(acc, transactions, new Date(), language);
                  const isJustMoved = justMovedId === acc.id;
                  const disableUp = index === 0;
                  const disableDown = index === totalCount - 1;
                  const canManageAcc = canManageAccountSettings(acc, currentUser?.uid);
                  const sharedWith = getSharedWithMembers(acc, currentUser?.uid);
                  const sharedLabel = formatSharedWithLabel(acc, currentUser?.uid, language);
                  const shareTooltip = getSharedWithTooltip(acc, currentUser?.uid, language);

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
                          data-no-sheet-drag="true"
                          onPointerDown={e => {
                            e.preventDefault();
                            startDrag(e);
                          }}
                          className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                          title={isIt ? 'Trascina per riordinare' : 'Drag to reorder'}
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
                                <span>{t.accounts.defaultBadge}</span>
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {acc.institution ? `${acc.institution} · ` : ''}
                            {getLocalizedAccountTypeLabel(acc.type, language)}
                            {acc.isShared && (
                              <span className="text-indigo-600 dark:text-indigo-400 font-medium normal-case">
                                {' · '}
                                {sharedLabel}
                              </span>
                            )}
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
                            {acc.isHiddenInQuickLog && (
                              <span className="text-zinc-400 dark:text-zinc-500">
                                {' · '}
                                {isIt ? 'Nascosto in Quick Log' : 'Hidden in Quick Log'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right Zone */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono font-bold text-xs sm:text-[13px] text-zinc-950 dark:text-white tabular-nums hidden sm:inline mr-1">
                          {formatEUR(bal)}
                        </span>

                        <button
                          type="button"
                          onClick={() => updateAccount(acc.id, { isHiddenInQuickLog: !acc.isHiddenInQuickLog })}
                          aria-pressed={Boolean(acc.isHiddenInQuickLog)}
                          className={`p-2 rounded-xl transition-colors cursor-pointer ${
                            acc.isHiddenInQuickLog
                              ? 'text-zinc-800 dark:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 ring-1 ring-zinc-200/80 dark:ring-zinc-700/80'
                              : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                          title={
                            acc.isHiddenInQuickLog
                              ? (isIt ? 'Nascosto in Quick Log · Tocca per mostrare' : 'Hidden in Quick Log · Tap to show')
                              : (isIt ? 'Nascondi da Quick Log' : 'Hide from Quick Log')
                          }
                          aria-label={
                            acc.isHiddenInQuickLog
                              ? (isIt ? `Mostra ${acc.name} in Quick Log` : `Show ${acc.name} in Quick Log`)
                              : (isIt ? `Nascondi ${acc.name} da Quick Log` : `Hide ${acc.name} from Quick Log`)
                          }
                        >
                          {acc.isHiddenInQuickLog ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setDefaultAccount(acc.isDefault ? null : acc.id)}
                          aria-pressed={Boolean(acc.isDefault)}
                          className={`p-2 rounded-xl transition-colors cursor-pointer ${
                            acc.isDefault
                              ? 'text-amber-600 dark:text-amber-400 bg-amber-100/80 dark:bg-amber-950/60 hover:bg-amber-200/70 dark:hover:bg-amber-950/90 ring-1 ring-amber-200/80 dark:ring-amber-800/60'
                              : 'text-zinc-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                          }`}
                          title={acc.isDefault ? t.accounts.unpinDefault : t.accounts.pinAsDefault}
                          aria-label={
                            acc.isDefault
                              ? (language === 'it' ? `Rimuovi fissaggio da ${acc.name}` : `Remove pin from ${acc.name}`)
                              : (language === 'it' ? `Imposta ${acc.name} come predefinito` : `Set ${acc.name} as default`)
                          }
                        >
                          <Pin className={`w-3.5 h-3.5 rotate-45 ${acc.isDefault ? 'fill-current' : ''}`} />
                        </button>

                        <button
                          type="button"
                          onClick={() => setInlineSubView({ kind: 'account-share', accountId: acc.id })}
                          className={`rounded-xl transition-colors cursor-pointer flex items-center justify-center ${
                            sharedWith.length > 0
                              ? 'px-1.5 py-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                              : acc.isShared
                              ? 'p-2 text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70'
                              : 'p-2 text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                          title={shareTooltip}
                          aria-label={shareTooltip}
                        >
                          {sharedWith.length > 0 ? (
                            <SharedAvatarStack
                              members={sharedWith}
                              size="sm"
                              max={3}
                              ringClassName={
                                acc.isDefault
                                  ? 'ring-2 ring-amber-50 dark:ring-amber-950'
                                  : 'ring-2 ring-white dark:ring-zinc-900'
                              }
                            />
                          ) : (
                            <Users className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <div className="flex flex-col">
                          <motion.button
                            type="button"
                            whileTap={disableUp ? undefined : { scale: 0.78, y: -2 }}
                            transition={SPRING_TAP}
                            onClick={() => handleMoveAccount(index, 'up')}
                            disabled={disableUp}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title={isIt ? 'Sposta su' : 'Move Up'}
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
                            title={isIt ? 'Sposta giù' : 'Move Down'}
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setInlineSubView({ kind: 'account-form', accountId: acc.id })}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {canManageAcc ? t.common.edit : (isIt ? 'Vedi' : 'View')}
                        </button>
                      </div>
                    </div>
                  );
                }}
              />
            )}

            {/* Archived Accounts */}
            {archivedAccounts.length > 0 && (
              <div className="pt-2 space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1 block">
                  {t.accounts.archivedAccounts} ({archivedAccounts.length})
                </span>
                <div className="space-y-2">
                  {archivedAccounts.map(acc => {
                    const Icon = getIcon(acc.icon, Landmark);
                    const bal = calculatedBalances[acc.id] ?? acc.initialBalance;
                    return (
                      <div
                        key={acc.id}
                        className="p-3 rounded-2xl border border-zinc-200/75 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/50 flex items-center justify-between gap-3 opacity-85"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4 text-zinc-500" />
                          </div>
                          <div className="min-w-0">
                            <span className="font-semibold text-xs sm:text-sm text-zinc-800 dark:text-zinc-200 truncate block">
                              {acc.name}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                              {formatEUR(bal)}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateAccount(acc.id, { isArchived: false })}
                            className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                          >
                            {t.common.unarchive}
                          </button>
                          <button
                            type="button"
                            onClick={() => setInlineSubView({ kind: 'account-form', accountId: acc.id })}
                            className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                          >
                            {t.common.edit}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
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

        const isIt = language === 'it';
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
                {isIt
                  ? 'Trascina per riordinare nel gruppo. Espandi le sottocategorie per gestirle.'
                  : 'Drag handle to reorder within a group. Expand Sub-tags to manage inline items.'}
              </p>
              {isMobile && renderSectionAction()}
            </div>

            <button
              type="button"
              onClick={() => {
                setInlineSubView(null);
                setActiveSection('budget');
                if (isMobile) setMobilePane('detail');
              }}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 flex items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0 truncate">
                <Gauge className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span className="truncate">{t.budget.editInBudgetSettings}</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>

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
                  {t.movements.filterExpense} (<span className="font-mono tabular-nums">{expenseCount}</span>)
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
                  {t.movements.filterIncome} (<span className="font-mono tabular-nums">{incomeCount}</span>)
                </span>
              </button>
            </div>

            {allCategoriesOfKind.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 text-zinc-400 dark:text-zinc-500 text-xs">
                {isIt ? 'Nessuna categoria trovata.' : `No categories found for ${categoryActiveKind}.`}
              </div>
            ) : (
              <div className="space-y-4">
                {filteredCategoryGroups.map(group => {
                  const groupCats = group.categories.filter(
                    c => c.kind === categoryActiveKind || (!c.kind && categoryActiveKind === 'expense')
                  );
                  if (groupCats.length === 0) return null;
                  const groupDisplayName = getLocalizedCategoryGroupName(group.id, group.name, language);

                  return (
                    <div key={group.id} className="space-y-2">
                      {filteredCategoryGroups.length > 1 && (
                        <div className="px-1 flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
                            {groupDisplayName}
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
                          const catDisplayName = getLocalizedCategoryName(cat.id, cat.name, language);
                          const catSharedMembers = sharedCategoryMembers[cat.id] || [];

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
                                    data-no-sheet-drag="true"
                                    onPointerDown={e => {
                                      e.preventDefault();
                                      startDrag(e);
                                    }}
                                    className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                                    title={isIt ? 'Trascina per riordinare' : 'Drag to reorder'}
                                  >
                                    <GripVertical className="w-4 h-4" />
                                  </div>

                              <div
                                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                                style={{
                                  backgroundColor: `${resolveCategoryColor(cat)}18`,
                                  color: resolveCategoryColor(cat),
                                }}
                              >
                                <Icon className="w-4.5 h-4.5" />
                              </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-semibold text-zinc-950 dark:text-white text-[13px] sm:text-sm truncate">
                                      {catDisplayName}
                                    </span>
                                    {catSharedMembers.length > 0 && (
                                      <SharedAvatarStack members={catSharedMembers} size="xs" max={3} />
                                    )}
                                    {isSortLater && (
                                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                                        <Pin className="w-3 h-3 rotate-45" />
                                        <span>{t.accounts.defaultBadge}</span>
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                                    {groupDisplayName} · <span className="font-mono tabular-nums">{subcats.length}</span>{' '}
                                    {isIt
                                      ? subcats.length === 1 ? 'sottocategoria' : 'sottocategorie'
                                      : subcats.length === 1 ? 'sub-tag' : 'sub-tags'}
                                    {cat.isHiddenInQuickLog && (
                                      <span className="text-zinc-400 dark:text-zinc-500">
                                        {' · '}
                                        {isIt ? 'Nascosto in Quick Log' : 'Hidden in Quick Log'}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateCategoryItem(cat.id, {
                                      isHiddenInQuickLog: !cat.isHiddenInQuickLog,
                                    })
                                  }
                                  aria-pressed={Boolean(cat.isHiddenInQuickLog)}
                                  className={`p-2 rounded-xl transition-colors cursor-pointer ${
                                    cat.isHiddenInQuickLog
                                      ? 'text-zinc-800 dark:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 ring-1 ring-zinc-200/80 dark:ring-zinc-700/80'
                                      : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                  }`}
                                  title={
                                    cat.isHiddenInQuickLog
                                      ? (isIt ? 'Nascosto in Quick Log · Tocca per mostrare' : 'Hidden in Quick Log · Tap to show')
                                      : (isIt ? 'Nascondi da Quick Log' : 'Hide from Quick Log')
                                  }
                                  aria-label={
                                    cat.isHiddenInQuickLog
                                      ? (isIt ? `Mostra ${catDisplayName} in Quick Log` : `Show ${catDisplayName} in Quick Log`)
                                      : (isIt ? `Nascondi ${catDisplayName} da Quick Log` : `Hide ${catDisplayName} from Quick Log`)
                                  }
                                >
                                  {cat.isHiddenInQuickLog ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => toggleCatExpand(cat.id)}
                                  className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors flex items-center gap-1 cursor-pointer"
                                  title={isIt ? 'Gestisci sottocategorie' : 'View & manage sub-categories'}
                                >
                                  <span className="hidden sm:inline">{isIt ? 'Sottocategorie' : 'Sub-tags'}</span>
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
                                    title={isIt ? 'Sposta su' : 'Move Up'}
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
                                    title={isIt ? 'Sposta giù' : 'Move Down'}
                                  >
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  </motion.button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setInlineSubView({
                                      kind: 'category-form',
                                      categoryId: cat.id,
                                      initialKind: categoryActiveKind,
                                    })
                                  }
                                  className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                                >
                                  {t.common.edit}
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
                                      {isIt ? `Sottocategorie per ${catDisplayName}` : `Sub-tags for ${catDisplayName}`}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAddingSubcatForCatId(cat.id);
                                        setNewSubcatName('');
                                        setSubcatError(null);
                                      }}
                                      className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 hover:underline flex items-center gap-1 cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>{isIt ? 'Aggiungi Sottocategoria' : 'Add Sub-tag'}</span>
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
                                        className="overflow-hidden space-y-1.5"
                                      >
                                        <div
                                          className="flex items-center gap-1.5 p-1.5 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-700"
                                          onClick={e => e.stopPropagation()}
                                          onKeyDown={e => e.stopPropagation()}
                                          onKeyUp={e => e.stopPropagation()}
                                        >
                                          <input
                                            type="text"
                                            maxLength={100}
                                            value={newSubcatName}
                                            onChange={e => {
                                              setNewSubcatName(e.target.value);
                                              if (subcatError) setSubcatError(null);
                                            }}
                                            placeholder={isIt ? 'es. Supermercato, Bar, Panificio...' : 'e.g. Supermarket, Coffee, Bakery...'}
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
                                                setSubcatError(null);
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
                                            title={isIt ? 'Aggiungi sottocategoria' : 'Add sub-tag'}
                                            aria-label={isIt ? 'Aggiungi sottocategoria' : 'Add sub-tag'}
                                          >
                                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                          </button>
                                          <button
                                            type="button"
                                            onMouseDown={e => {
                                              e.preventDefault();
                                              e.stopPropagation();
                                            }}
                                            onClick={() => {
                                              setAddingSubcatForCatId(null);
                                              setSubcatError(null);
                                            }}
                                            className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 rounded-lg cursor-pointer"
                                            title={t.common.cancel}
                                            aria-label={t.common.cancel}
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                        {subcatError && (
                                          <p role="alert" className="text-[11px] text-rose-600 dark:text-rose-400 px-1">
                                            {subcatError}
                                          </p>
                                        )}
                                      </motion.div>
                                    )}
                                  </AnimatePresence>

                              {subcats.length === 0 ? (
                                <div className="text-center py-2 text-zinc-400 dark:text-zinc-500 text-xs">
                                  {isIt
                                    ? 'Nessuna sottocategoria. Tocca Aggiungi Sottocategoria per crearne una.'
                                    : 'No sub-tags yet. Tap Add Sub-tag to create one.'}
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {subcats.map(sub => {
                                    const isEditingThis =
                                      editingSubcat?.catId === cat.id && editingSubcat?.subId === sub.id;
                                    const subDisplayName = getLocalizedSubcategoryName(sub.id, sub.name, language);
                                    const subSharedMembers =
                                      sharedSubcategoryMembers[`${cat.id}::${sub.id}`] ||
                                      sharedSubcategoryMembers[sub.id] ||
                                      [];

                                    if (isEditingThis) {
                                      return (
                                        <div key={sub.id} className="space-y-1">
                                          <div
                                            className="p-1.5 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-300 dark:border-zinc-700 flex items-center gap-1.5"
                                            onClick={e => e.stopPropagation()}
                                            onKeyDown={e => e.stopPropagation()}
                                            onKeyUp={e => e.stopPropagation()}
                                          >
                                            <input
                                              type="text"
                                              maxLength={100}
                                              value={editingSubcat.name}
                                              onChange={e => {
                                                setEditingSubcat({ ...editingSubcat, name: e.target.value });
                                                if (editSubcatError) setEditSubcatError(null);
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
                                                  setEditSubcatError(null);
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
                                              title={t.common.save}
                                            >
                                              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                            </button>
                                            <button
                                              type="button"
                                              onMouseDown={e => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                              }}
                                              onClick={() => {
                                                setEditingSubcat(null);
                                                setEditSubcatError(null);
                                              }}
                                              className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300 cursor-pointer"
                                              title={t.common.cancel}
                                            >
                                              <X className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                          {editSubcatError && (
                                            <p role="alert" className="text-[11px] text-rose-600 dark:text-rose-400 px-1">
                                              {editSubcatError}
                                            </p>
                                          )}
                                        </div>
                                      );
                                    }

                                    const subcatConfirmKey = `${cat.id}:${sub.id}`;
                                    const isConfirmingSubcatDelete = confirmDeleteSubcatKey === subcatConfirmKey;

                                    if (isConfirmingSubcatDelete) {
                                      return (
                                        <div
                                          key={sub.id}
                                          className="px-2.5 py-1.5 bg-rose-50 dark:bg-rose-950/35 rounded-xl border border-rose-200 dark:border-rose-800/70 flex items-center justify-between gap-2"
                                        >
                                          <span className="font-semibold text-rose-900 dark:text-rose-200 truncate text-xs">
                                            {isIt ? `Eliminare "${subDisplayName}"?` : `Delete "${subDisplayName}"?`}
                                          </span>
                                          <div className="flex items-center gap-1 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => setConfirmDeleteSubcatKey(null)}
                                              className="px-2 py-1 rounded-lg text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                            >
                                              {t.common.cancel}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setConfirmDeleteSubcatKey(null);
                                                deleteSubcategory(cat.id, sub.id);
                                              }}
                                              className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
                                            >
                                              {t.common.delete}
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    }

                                    return (
                                      <div
                                        key={sub.id}
                                        className="px-3 py-2 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2 group/sub"
                                      >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate text-xs">
                                            {subDisplayName}
                                          </span>
                                          {subSharedMembers.length > 0 && (
                                            <SharedAvatarStack members={subSharedMembers} size="xs" max={2} />
                                          )}
                                        </div>
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditSubcatError(null);
                                              setEditingSubcat({
                                                catId: cat.id,
                                                subId: sub.id,
                                                name: sub.name,
                                              });
                                            }}
                                            className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                            title={isIt ? 'Rinomina sottocategoria' : 'Rename sub-tag'}
                                          >
                                            <Edit2 className="w-3 h-3" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteSubcatKey(subcatConfirmKey)}
                                            className="p-1 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                            title={isIt ? 'Elimina sottocategoria' : 'Delete sub-tag'}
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
        const isIt = language === 'it';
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
                {isIt
                  ? 'Trascina per riordinare. Fissa un tag per applicarlo automaticamente ai nuovi movimenti.'
                  : 'Drag handle to reorder. Pin a tag to automatically apply it to new movements.'}
              </p>
              {isMobile && renderSectionAction()}
            </div>

            <button
              type="button"
              onClick={() => {
                setInlineSubView(null);
                setActiveSection('budget');
                if (isMobile) setMobilePane('detail');
              }}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 flex items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0 truncate">
                <Gauge className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span className="truncate">{t.budget.editInBudgetSettings}</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>

            {sortedTags.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2.5">
                <Tag className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {isIt ? 'Nessun tag creato' : 'No tags created yet'}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto">
                  {isIt
                    ? 'Tieni traccia di viaggi, eventi o budget personalizzati tra uscite, entrate e trasferimenti.'
                    : 'Track trips, events, or custom budgets across expenses, income, and transfers.'}
                </p>
                <button
                  type="button"
                  onClick={() => setInlineSubView({ kind: 'tag-form', tagId: null })}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
                >
                  + {isIt ? 'Aggiungi Tag' : 'Add Tag'}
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
                  const income = summary?.totalIncome || 0;
                  const transferred = summary?.totalTransferred || 0;
                  const tagSharedMembers =
                    sharedTagMembers[tag.id] ||
                    sharedTagMembers[tag.name] ||
                    sharedTagMembers[tag.name.trim().toLowerCase()] ||
                    [];
                  const tagBudget = budgetSnapshot.enabled ? budgetSnapshot.tags[tag.id] : undefined;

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
                          data-no-sheet-drag="true"
                          onPointerDown={e => {
                            e.preventDefault();
                            startDrag(e);
                          }}
                          className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                          title={isIt ? 'Trascina per riordinare' : 'Drag to reorder'}
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-lg shrink-0">
                          <EmojiGlyph emoji={tag.emoji} fallback="🏷️" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-zinc-950 dark:text-white text-[13px] sm:text-sm truncate">
                              #{tag.name}
                            </span>
                            {tagSharedMembers.length > 0 && (
                              <SharedAvatarStack members={tagSharedMembers} size="xs" max={3} />
                            )}
                            {tag.isPinnedAlwaysActive && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                                <Pin className="w-3 h-3 rotate-45" />
                                <span>{isIt ? 'Fissato' : 'Pinned'}</span>
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            <span className="font-mono tabular-nums">{formatEUR(spent)}</span> {isIt ? 'spesi' : 'spent'}
                            {income > 0 && (
                              <>
                                {' · '}
                                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                  +{formatEUR(income)}
                                </span>{' '}
                                {isIt ? 'entrate' : 'in'}
                              </>
                            )}
                            {transferred > 0 && (
                              <>
                                {' · '}
                                <span className="font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                                  {formatEUR(transferred)}
                                </span>{' '}
                                {isIt ? 'trasferiti' : 'moved'}
                              </>
                            )}
                            {tag.description ? <> · {tag.description}</> : null}
                            {tag.isHiddenInQuickLog && (
                              <span className="text-zinc-400 dark:text-zinc-500">
                                {' · '}
                                {isIt ? 'Nascosto in Quick Log' : 'Hidden in Quick Log'}
                              </span>
                            )}
                          </div>
                          {tagBudget && (
                            <div
                              onClick={() => {
                                setInlineSubView(null);
                                setActiveSection('budget');
                                if (isMobile) setMobilePane('detail');
                              }}
                              className="mt-2 space-y-1 cursor-pointer group/budget"
                              title={t.budget.tagsSectionBudgetLink}
                            >
                              <BudgetProgressBar meter={tagBudget} variant="compact" />
                              <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums">
                                <span className="text-zinc-500 dark:text-zinc-400 truncate">
                                  {tagBudget.mode === 'project'
                                    ? t.budget.modeProject
                                    : t.budget.modeMonthly}{' '}
                                  · {formatEUR(tagBudget.spent)} / {formatEUR(tagBudget.effectiveLimit)}
                                </span>
                                <span
                                  className={`font-bold shrink-0 ${
                                    tagBudget.status === 'over'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : tagBudget.status === 'warning'
                                      ? 'text-orange-600 dark:text-orange-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {tagBudget.overage > 0
                                    ? t.budget.overLimitLabel.replace('{amount}', formatEUR(tagBudget.overage))
                                    : t.budget.remainingLabel.replace('{amount}', formatEUR(tagBudget.remaining))}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateTag(tag.id, { isHiddenInQuickLog: !tag.isHiddenInQuickLog })}
                          aria-pressed={Boolean(tag.isHiddenInQuickLog)}
                          className={`p-2 rounded-xl transition-colors cursor-pointer ${
                            tag.isHiddenInQuickLog
                              ? 'text-zinc-800 dark:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 ring-1 ring-zinc-200/80 dark:ring-zinc-700/80'
                              : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                          title={
                            tag.isHiddenInQuickLog
                              ? (isIt ? 'Nascosto in Quick Log · Tocca per mostrare' : 'Hidden in Quick Log · Tap to show')
                              : (isIt ? 'Nascondi da Quick Log' : 'Hide from Quick Log')
                          }
                          aria-label={
                            tag.isHiddenInQuickLog
                              ? (isIt ? `Mostra #${tag.name} in Quick Log` : `Show #${tag.name} in Quick Log`)
                              : (isIt ? `Nascondi #${tag.name} da Quick Log` : `Hide #${tag.name} from Quick Log`)
                          }
                        >
                          {tag.isHiddenInQuickLog ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>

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
                              ? (isIt ? 'Rimuovi fissaggio automatico' : 'Unpin auto-tag')
                              : (isIt ? 'Fissa come sempre attivo sui nuovi movimenti' : 'Pin as always active on new movements')
                          }
                          aria-label={isIt ? `Attiva o disattiva fissaggio per ${tag.name}` : `Toggle pin for ${tag.name}`}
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
                            title={isIt ? 'Sposta su' : 'Move Up'}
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
                            title={isIt ? 'Sposta giù' : 'Move Down'}
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setInlineSubView({ kind: 'tag-form', tagId: tag.id })}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          {t.common.edit}
                        </button>
                      </div>
                    </div>
                  );
                }}
              />
            )}

            {externalSharedTags.length > 0 && (
              <div className="pt-2 space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1 block">
                  {isIt ? 'Tag da Conti Condivisi' : 'Tags from Shared Accounts'} ({externalSharedTags.length})
                </span>
                <div className="space-y-2">
                  {externalSharedTags.map(tag => {
                    const members =
                      sharedTagMembers[tag.id] ||
                      sharedTagMembers[tag.name] ||
                      sharedTagMembers[tag.name.trim().toLowerCase()] ||
                      [];
                    const summary = tagSummaries.find(s => s.tag.id === tag.id || s.tag.name.toLowerCase() === tag.name.toLowerCase());
                    return (
                      <div
                        key={tag.id}
                        className="p-3 rounded-2xl border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/30 dark:bg-indigo-950/15 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-white dark:bg-zinc-900 flex items-center justify-center text-base shrink-0">
                            <EmojiGlyph emoji={tag.emoji} fallback="🏷️" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 truncate">
                                #{tag.name}
                              </span>
                              {members.length > 0 && <SharedAvatarStack members={members} size="xs" max={3} />}
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                              {formatEUR(summary?.totalSpent || 0)} {isIt ? 'spesi' : 'spent'}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      }

      // =========================================================================
      // BUDGET
      // =========================================================================
      case 'budget': {
        return <BudgetSettingsPanel />;
      }

      // =========================================================================
      // PEOPLE
      // =========================================================================
      case 'people': {
        const isIt = language === 'it';
        const handleMovePerson = (index: number, direction: 'up' | 'down') => {
          const targetIndex = direction === 'up' ? index - 1 : index + 1;
          if (targetIndex < 0 || targetIndex >= activePeople.length) return;
          const movingPerson = activePeople[index];
          const nextActive = [...activePeople];
          const [moved] = nextActive.splice(index, 1);
          nextActive.splice(targetIndex, 0, moved);
          if (movingPerson) triggerMovedHighlight(movingPerson.id);
          reorderPeople([...nextActive, ...archivedPeople].map(p => p.id));
        };

        return (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {isIt
                  ? 'Trascina per riordinare i contatti mostrati nelle spese condivise.'
                  : 'Drag handle to reorder contacts shown in Quick Log split expenses.'}
              </p>
              {isMobile && renderSectionAction()}
            </div>

            {activePeople.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2.5">
                <Users className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  {t.accounts.noPeopleTitle}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto">
                  {t.accounts.noPeopleDesc}
                </p>
                <button
                  type="button"
                  onClick={() => setInlineSubView({ kind: 'person-form', personId: null })}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
                >
                  + {t.accounts.addPerson}
                </button>
              </div>
            ) : (
              <ReorderList
                items={activePeople}
                getId={getEntityId}
                onReorderIds={ids => reorderPeople([...ids, ...archivedPeople.map(p => p.id)])}
                renderItem={(person, index, totalCount, startDrag, isDragging) => {
                  const isJustMoved = justMovedId === person.id;
                  const summary = personDebtSummaries.find(s => s.person.id === person.id);
                  const hasOpenDebt = summary && summary.totalOwed > 0;
                  const sharedMembers = sharedPersonMembers[person.id] || [];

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
                          data-no-sheet-drag="true"
                          onPointerDown={e => {
                            e.preventDefault();
                            startDrag(e);
                          }}
                          className="touch-none p-1 -ml-1 cursor-grab active:cursor-grabbing text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500 dark:group-hover:text-zinc-400 transition-colors shrink-0"
                          title={isIt ? 'Trascina per riordinare' : 'Drag to reorder'}
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/50 flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-zinc-950 dark:text-white text-[13px] sm:text-sm truncate">
                              {person.name}
                            </span>
                            {sharedMembers.length > 0 && (
                              <SharedAvatarStack members={sharedMembers} size="xs" max={3} />
                            )}
                          </div>
                          <span className="text-xs font-mono tabular-nums block mt-0.5 truncate">
                            {hasOpenDebt ? (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                {isIt ? 'Ti deve' : 'Owes'} {formatEUR(summary.totalOwed)} · {summary.openCount}{' '}
                                {summary.openCount === 1 ? t.accounts.item : t.accounts.items}
                              </span>
                            ) : (
                              <span className="text-zinc-400 dark:text-zinc-500 font-sans">
                                {t.accounts.allSettled}
                              </span>
                            )}
                            {person.isHiddenInQuickLog && (
                              <span className="text-zinc-400 dark:text-zinc-500 font-sans">
                                {' · '}
                                {isIt ? 'Nascosto in Quick Log' : 'Hidden in Quick Log'}
                              </span>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            updatePerson(person.id, {
                              isHiddenInQuickLog: !person.isHiddenInQuickLog,
                            })
                          }
                          aria-pressed={Boolean(person.isHiddenInQuickLog)}
                          className={`p-2 rounded-xl transition-colors cursor-pointer ${
                            person.isHiddenInQuickLog
                              ? 'text-zinc-800 dark:text-zinc-100 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 ring-1 ring-zinc-200/80 dark:ring-zinc-700/80'
                              : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                          title={
                            person.isHiddenInQuickLog
                              ? (isIt ? 'Nascosto in Quick Log · Tocca per mostrare' : 'Hidden in Quick Log · Tap to show')
                              : (isIt ? 'Nascondi da Quick Log' : 'Hide from Quick Log')
                          }
                          aria-label={
                            person.isHiddenInQuickLog
                              ? (isIt ? `Mostra ${person.name} in Quick Log` : `Show ${person.name} in Quick Log`)
                              : (isIt ? `Nascondi ${person.name} da Quick Log` : `Hide ${person.name} from Quick Log`)
                          }
                        >
                          {person.isHiddenInQuickLog ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <div className="flex flex-col">
                          <motion.button
                            type="button"
                            whileTap={index === 0 ? undefined : { scale: 0.78, y: -2 }}
                            transition={SPRING_TAP}
                            onClick={() => handleMovePerson(index, 'up')}
                            disabled={index === 0}
                            className="p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white disabled:opacity-20 rounded cursor-pointer disabled:cursor-default transition-colors"
                            title={isIt ? 'Sposta su' : 'Move Up'}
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
                            title={isIt ? 'Sposta giù' : 'Move Down'}
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </motion.button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setInlineSubView({ kind: 'person-form', personId: person.id })}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          {t.common.edit}
                        </button>
                      </div>
                    </div>
                  );
                }}
              />
            )}

            {externalSharedPeople.length > 0 && (
              <div className="pt-2 space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1 block">
                  {isIt ? 'Persone da Conti Condivisi' : 'People from Shared Accounts'} ({externalSharedPeople.length})
                </span>
                <div className="space-y-2">
                  {externalSharedPeople.map(person => {
                    const members = sharedPersonMembers[person.id] || [];
                    const summary = personDebtSummaries.find(s => s.person.id === person.id);
                    const hasOpen = summary && summary.totalOwed > 0;
                    return (
                      <div
                        key={person.id}
                        className="p-3 rounded-2xl border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/30 dark:bg-indigo-950/15 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/40 flex items-center justify-center shrink-0">
                            <Users className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 truncate">
                                {person.name}
                              </span>
                              {members.length > 0 && <SharedAvatarStack members={members} size="xs" max={3} />}
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                              {hasOpen ? `${formatEUR(summary!.totalOwed)} ${t.accounts.openOwed}` : t.accounts.allSettled}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {archivedPeople.length > 0 && (
              <div className="pt-2 space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1 block">
                  {t.accounts.archivedPeople} ({archivedPeople.length})
                </span>
                <div className="space-y-2">
                  {archivedPeople.map(person => (
                    <div
                      key={person.id}
                      className="p-3 rounded-2xl border border-zinc-200/75 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/50 flex items-center justify-between gap-3 opacity-85"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                        </div>
                        <span className="font-semibold text-xs sm:text-sm text-zinc-800 dark:text-zinc-200 truncate">
                          {person.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => archivePerson(person.id, false)}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                        >
                          {t.common.unarchive}
                        </button>
                        <button
                          type="button"
                          onClick={() => setInlineSubView({ kind: 'person-form', personId: person.id })}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                        >
                          {t.common.edit}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      }

      // =========================================================================
      // RECURRING
      // =========================================================================
      case 'recurring': {
        const isIt = language === 'it';
        return (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {isIt
                  ? 'Abbonamenti, entrate e trasferimenti automatici elaborati alla scadenza.'
                  : 'Automated subscriptions, income, and scheduled transfers processed on due dates.'}
              </p>
              {isMobile && renderSectionAction()}
            </div>

            {/* Monthly Run-Rate Metrics Bar */}
            <div className="grid grid-cols-3 gap-3 p-4 bg-zinc-50/80 dark:bg-zinc-800/40 rounded-2xl border border-zinc-200/80 dark:border-zinc-800">
              <div>
                <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  {isIt ? 'Uscite Stimate' : 'Scheduled Out'}
                </div>
                <div className="text-sm font-bold text-rose-600 dark:text-rose-400 font-mono tabular-nums mt-0.5">
                  {formatEUR(monthlyRunRate.monthlyExpenses)}
                  <span className="text-[11px] text-zinc-400 font-normal">/{isIt ? 'mese' : 'mo'}</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  {isIt ? 'Entrate Stimate' : 'Scheduled In'}
                </div>
                <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                  +{formatEUR(monthlyRunRate.monthlyIncome)}
                  <span className="text-[11px] text-zinc-400 font-normal">/{isIt ? 'mese' : 'mo'}</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                  {isIt ? 'Regole Attive' : 'Active Rules'}
                </div>
                <div className="text-sm font-bold text-zinc-950 dark:text-white font-mono tabular-nums mt-0.5">
                  {monthlyRunRate.activeCount}{' '}
                  <span className="text-[11px] text-zinc-400 font-normal">
                    {isIt ? `di ${recurringMovements.length}` : `of ${recurringMovements.length}`}
                  </span>
                </div>
              </div>
            </div>

            {recurringMovements.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 space-y-2.5">
                <Repeat className="w-8 h-8 text-zinc-400 mx-auto" />
                <div>
                  <h4 className="text-xs font-bold text-zinc-900 dark:text-white">
                    {isIt ? 'Nessuna regola ricorrente' : 'No recurring movements yet'}
                  </h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto mt-0.5">
                    {isIt
                      ? 'Configura abbonamenti, stipendi, affitto o trasferimenti automatici.'
                      : 'Set up subscriptions, salaries, rent, or transfers to log automatically.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInlineSubView({ kind: 'recurring-form', ruleId: null })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isIt ? 'Crea Regola Ricorrente' : 'Create Recurring Rule'}</span>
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
                        categoryName = getLocalizedCategoryName(cat.id, cat.name, language);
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
                                    ? (isIt ? 'Trasferimento' : 'Account Transfer')
                                    : categoryName || (isIt ? 'Movimento Ricorrente' : 'Recurring Movement'))}
                              </span>
                              {!rule.isActive && (
                                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 shrink-0">
                                  · {t.common.paused}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                                {formatFrequencyLabel(rule, language)}
                              </span>
                              <span>·</span>
                              <span>{isIt ? 'Prossimo:' : 'Next:'} {rule.nextDueDate}</span>
                              <span>·</span>
                              <span className="truncate">
                                {sourceAcc?.name || t.common.account}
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
                              title={rule.isActive ? (isIt ? 'Metti in pausa' : 'Pause rule') : (isIt ? 'Riprendi' : 'Resume rule')}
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
                              onClick={() => setInlineSubView({ kind: 'recurring-form', ruleId: rule.id })}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100/80 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer"
                            >
                              {t.common.edit}
                            </button>

                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRuleId(rule.id)}
                              title={isIt ? 'Elimina regola' : 'Delete rule'}
                              className="p-1.5 rounded-xl text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {confirmDeleteRuleId === rule.id && (
                        <div className="mt-3 pt-3 border-t border-rose-200/80 dark:border-rose-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <span className="text-xs text-rose-700 dark:text-rose-300">
                            {isIt
                              ? 'Eliminare questa regola? I movimenti futuri automatici si fermeranno; quelli passati restano.'
                              : 'Delete this rule? Future automatic entries will stop; past entries remain.'}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRuleId(null)}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                            >
                              {t.common.cancel}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setConfirmDeleteRuleId(null);
                                await deleteRecurringMovement(rule.id);
                              }}
                              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
                            >
                              {isIt ? 'Elimina Regola' : 'Delete Rule'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      }

      // =========================================================================
      // SYNC & BACKUP + READ-ONLY DATA CHECK
      // =========================================================================
      case 'data': {
        const isIt = language === 'it';
        const unbackedCount = dataCheckReport.unbackedSettledDebts.length;
        const missingPersonCount = dataCheckReport.missingOwedPersonTransactions.length;
        const totalIssues = unbackedCount + missingPersonCount;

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
                    {isIt ? 'Chiudi' : 'Dismiss'}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Cloud Sync Hub */}
            <SyncHubCard />

            {/* Read-Only Collapsible Data Check Card (NO automatic fixes) */}
            <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsDataCheckOpen(prev => !prev)}
                aria-expanded={isDataCheckOpen}
                className="w-full p-4 sm:p-5 flex items-start justify-between gap-3 text-left hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      totalIssues === 0
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {totalIssues === 0 ? (
                      <ShieldCheck className="w-4 h-4" />
                    ) : (
                      <AlertTriangle className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-semibold text-zinc-950 dark:text-white text-sm">
                      {t.dataCheck.title}
                    </h4>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                      {t.dataCheck.subtitle}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 pt-0.5">
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold whitespace-nowrap ${
                      totalIssues === 0
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {totalIssues === 0
                      ? t.dataCheck.noIssues
                      : t.dataCheck.issuesFound.replace('{count}', String(totalIssues))}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
                      isDataCheckOpen ? 'rotate-180' : ''
                    }`}
                  />
                </div>
              </button>

              <AnimatePresence initial={false}>
                {isDataCheckOpen && (
                  <motion.div
                    key="settings-data-check-body"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={ACCORDION_TRANSITION}
                    className="overflow-hidden"
                  >
                    <div className="px-4 pb-4 sm:px-5 sm:pb-5 pt-0 border-t border-zinc-100 dark:border-zinc-800/80">
                      <div className="pt-3.5">
                        {totalIssues === 0 ? (
                          <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 space-y-0.5">
                            <div className="font-semibold">{t.dataCheck.healthyTitle}</div>
                            <div className="text-[11px] opacity-90 leading-relaxed">{t.dataCheck.healthyDesc}</div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {unbackedCount > 0 && (
                              <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/60 space-y-2">
                                <div>
                                  <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                                    {t.dataCheck.unbackedSettledTitle} ({unbackedCount})
                                  </div>
                                  <p className="text-[11px] text-amber-800/85 dark:text-amber-300/85 leading-snug mt-0.5">
                                    {t.dataCheck.unbackedSettledDesc}
                                  </p>
                                </div>
                                <ul className="divide-y divide-amber-200/60 dark:divide-amber-900/40 bg-white/80 dark:bg-zinc-900/70 rounded-lg border border-amber-200/60 dark:border-amber-900/40 overflow-hidden">
                                  {dataCheckReport.unbackedSettledDebts.map(tx => (
                                    <li key={tx.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                                      <div className="min-w-0">
                                        <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                          {tx.note || t.quickLog.expense}
                                        </div>
                                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">
                                          {tx.date} · {tx.settledRepaymentId || t.dataCheck.missingIdLabel}
                                        </div>
                                      </div>
                                      <span className="font-mono font-bold tabular-nums text-amber-800 dark:text-amber-300 shrink-0">
                                        {formatEUR(tx.owedAmount ?? tx.amount)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {missingPersonCount > 0 && (
                              <div className="p-3 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/60 space-y-2">
                                <div>
                                  <div className="text-xs font-bold text-rose-900 dark:text-rose-200">
                                    {t.dataCheck.missingPersonTitle} ({missingPersonCount})
                                  </div>
                                  <p className="text-[11px] text-rose-800/85 dark:text-rose-300/85 leading-snug mt-0.5">
                                    {t.dataCheck.missingPersonDesc}
                                  </p>
                                </div>
                                <ul className="divide-y divide-rose-200/60 dark:divide-rose-900/40 bg-white/80 dark:bg-zinc-900/70 rounded-lg border border-rose-200/60 dark:border-rose-900/40 overflow-hidden">
                                  {dataCheckReport.missingOwedPersonTransactions.map(tx => (
                                    <li key={tx.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                                      <div className="min-w-0">
                                        <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                          {tx.note || t.quickLog.expense}
                                        </div>
                                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">
                                          {tx.date} · {tx.owedByPersonId}
                                        </div>
                                      </div>
                                      <span className="font-mono font-bold tabular-nums text-rose-800 dark:text-rose-300 shrink-0">
                                        {formatEUR(tx.owedAmount ?? tx.amount)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Export & Restore */}
            <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
              <div>
                <h4 className="font-semibold text-zinc-950 dark:text-white text-sm">
                  {isIt ? 'Esporta e Ripristina Backup' : 'Export & Restore Backup'}
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  {isIt
                    ? 'Salva uno snapshot JSON su Google Drive o sul computer, esporta in CSV o ripristina un backup.'
                    : 'Back up your full JSON snapshot to Google Drive or computer, export CSV, or restore from a backup.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={isBackingUpToDrive}
                  onClick={handleBackupToDrive}
                  className="px-3.5 py-2 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 rounded-xl font-semibold text-xs flex items-center gap-2 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isBackingUpToDrive ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <GoogleLogoSvg className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {isBackingUpToDrive
                      ? isIt
                        ? 'Salvataggio su Drive...'
                        : 'Backing up to Drive...'
                      : isIt
                      ? 'Backup su Google Drive'
                      : 'Back up to Google Drive'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={exportJSON}
                  className="px-3.5 py-2 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-semibold text-xs flex items-center gap-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isIt ? 'Scarica JSON' : 'Download JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={exportCSV}
                  className="px-3.5 py-2 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-semibold text-xs flex items-center gap-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isIt ? 'Esporta CSV' : 'Export CSV'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingLocalRestore(null);
                    setMobileNavDir(1);
                    setInlineSubView({ kind: 'restore-backup' });
                  }}
                  className="px-3.5 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 rounded-xl font-semibold text-xs flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isIt ? 'Ripristina JSON' : 'Restore JSON'}</span>
                </button>
              </div>

              {/* Google Drive Connection & Upload Status */}
              <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                {driveStatus && (
                  <div
                    className={`p-3 rounded-xl text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
                      driveStatus.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
                    }`}
                  >
                    <span className="min-w-0 flex-1">{driveStatus.message}</span>
                    {driveStatus.webViewLink && (
                      <a
                        href={driveStatus.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                      >
                        <span>{isIt ? 'Apri in Drive' : 'Open in Drive'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}

                {driveToken ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      <span className="truncate">
                        {isIt
                          ? `Google Drive connesso${driveEmail ? ` (${driveEmail})` : ''}`
                          : `Google Drive connected${driveEmail ? ` (${driveEmail})` : ''}`}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        disconnectGoogleDrive();
                        setDriveStatus(null);
                      }}
                      className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer shrink-0"
                    >
                      {isIt ? 'Disconnetti Drive' : 'Disconnect Drive'}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isIt
                        ? 'Accedi con Google per salvare e sfogliare i backup JSON su Google Drive.'
                        : 'Sign in with Google to upload and browse JSON backups in Google Drive.'}
                    </span>
                    <GoogleSignInDriveButton
                      label={isIt ? 'Accedi con Google' : 'Sign in with Google'}
                      loading={isConnectingDrive}
                      onClick={handleConnectDriveOnly}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Session & Reset Actions */}
            <div className="space-y-3 pt-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 px-1 block">
                {isIt ? 'Dispositivo e Ripristino Cloud' : 'Device & Cloud Reset'}
              </span>

              <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 space-y-3">
                <div className="flex items-center gap-2 text-zinc-950 dark:text-white">
                  <HardDrive className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                  <span className="font-semibold text-sm">
                    {isIt ? 'Svuota Cache Locale e Esci' : 'Clear Local Device Cache & Sign Out'}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  {isIt
                    ? 'Elimina la cache offline salvata su questo browser ed esce. Il tuo account Google Cloud e gli altri dispositivi restano intatti.'
                    : 'Purges offline cache saved on this browser and signs you out. Your Google Cloud account and other devices stay intact.'}
                </p>

                {confirmClearCache ? (
                  <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 space-y-2.5">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {isIt
                        ? 'Svuotare la cache di questo dispositivo e tornare alla schermata di accesso?'
                        : 'Clear device cache now and return to the login screen?'}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClearCache(false)}
                        className="flex-1 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        {t.common.cancel}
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
                        {isIt ? 'Svuota Cache ed Esci' : 'Clear Cache & Sign Out'}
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
                    <span>{isIt ? 'Svuota Cache Locale ed Esci' : 'Clear Device Cache & Sign Out'}</span>
                  </button>
                )}
              </div>

              <div className="p-4 sm:p-5 bg-rose-50/60 dark:bg-rose-950/20 rounded-2xl border border-rose-200/90 dark:border-rose-900/60 space-y-3">
                <div className="flex items-center gap-2 text-rose-950 dark:text-rose-200">
                  <AlertOctagon className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span className="font-semibold text-sm">
                    {isIt ? 'Cancella Database Cloud e Ricomincia' : 'Wipe Cloud Database & Start Fresh'}
                  </span>
                </div>
                <p className="text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
                  {isIt
                    ? 'Elimina definitivamente tutti i movimenti, contatti e tag da Firestore e riporta i saldi a 0,00.'
                    : 'Permanently deletes all logged movements, contacts, and custom groups from Firestore and resets account balances to 0.00.'}
                </p>

                {confirmWipeCloud ? (
                  <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-900 border border-rose-300 dark:border-rose-800 space-y-2.5">
                    <p className="text-xs font-semibold text-rose-900 dark:text-rose-200 leading-snug">
                      {isIt
                        ? 'Cancellare definitivamente il registro su Google Cloud? Tutti i movimenti andranno persi in modo irreversibile.'
                        : 'Permanently wipe your Google Cloud ledger? All transactions will be lost and cannot be recovered.'}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmWipeCloud(false)}
                        className="flex-1 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        {t.common.cancel}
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
                        {isIt ? 'Sì, Cancella Database Cloud' : 'Yes, Wipe Cloud Database'}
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
                    <span>{isIt ? 'Cancella Database Cloud e Ricomincia' : 'Wipe Cloud Database & Start Fresh'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      }
    }
  };

  return createPortal(
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="settings-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={BACKDROP_TRANSITION}
            onClick={e => {
              if (e.target === e.currentTarget) onClose();
            }}
            className="fixed inset-0 z-[90] flex items-end md:items-center justify-center p-0 md:p-6 bg-zinc-950/60 backdrop-blur-xs cursor-pointer touch-none overscroll-none"
          >
            <motion.div
              key="settings-sheet-frame"
              initial={{ opacity: 0, y: isMobile ? '100%' : 12, scale: isMobile ? 1 : 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: isMobile ? '100%' : 12, scale: isMobile ? 1 : 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
              className="w-full md:max-w-4xl flex justify-center pointer-events-none"
            >
              <motion.div
                key="settings-sheet-dialog"
                ref={isMobile ? sheetRef : undefined}
                style={isMobile ? { y: pullY } : undefined}
                onClick={e => e.stopPropagation()}
                className="pointer-events-auto bg-white dark:bg-zinc-900 rounded-t-[32px] md:rounded-3xl border-t md:border border-zinc-200/90 dark:border-zinc-800 shadow-2xl w-full max-h-[92dvh] md:h-[82vh] md:max-h-[760px] flex flex-col md:flex-row overflow-hidden transition-colors cursor-default touch-auto overscroll-contain"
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
                      {language === 'it' ? 'Impostazioni' : 'Settings'}
                    </h2>
                  </div>

                  {/* Grouped Navigation */}
                  <LayoutGroup id="settings-desktop-sidebar">
                    <nav className="space-y-4" aria-label={language === 'it' ? 'Sezioni impostazioni' : 'Settings sections'}>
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
                                    onClick={() => handleSelectDesktopSection(item.id)}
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
                    onClick={() => handleSelectDesktopSection('data')}
                  className="p-3.5 m-3 mt-0 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  {currentUser?.photoURL ? (
                    <img
                      src={currentUser.photoURL}
                      alt={language === 'it' ? 'Profilo' : 'Profile'}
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
                      {currentUser?.displayName || (language === 'it' ? 'Account Cloud' : 'Cloud Account')}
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
                        ? (language === 'it' ? 'Sincronizzato' : 'Cloud synced')
                        : cloudSyncStatus === 'syncing'
                        ? (language === 'it' ? 'Sincronizzazione...' : 'Syncing...')
                        : (language === 'it' ? 'In coda offline' : 'Offline queue')}
                    </div>
                  </div>
                </button>
              </aside>

              {/* Right Content Pane */}
              <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-zinc-900">
                {/* Pane Header */}
                <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    {inlineSubView && inlineSubViewMeta && (
                      <button
                        type="button"
                        onClick={() => setInlineSubView(null)}
                        className="px-2.5 py-1.5 -ml-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 flex items-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>{inlineSubViewMeta.backLabel}</span>
                      </button>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                        {inlineSubViewMeta ? inlineSubViewMeta.title : currentSectionMeta.label}
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {inlineSubViewMeta ? inlineSubViewMeta.subtitle : currentSectionMeta.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {renderSectionAction()}
                    <button
                      type="button"
                      onClick={onClose}
                      className="p-2 text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      aria-label={language === 'it' ? 'Chiudi impostazioni' : 'Close settings'}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Scrollable Content */}
                <div ref={desktopScrollRef} className="flex-1 overflow-y-auto overscroll-contain p-6">
                  <div className="max-w-2xl">
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={inlineSubView ? `${activeSection}-${inlineSubView.kind}` : activeSection}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: EASE_SETTLE }}
                      >
                        {inlineSubView ? renderInlineSubView() : renderSectionContent()}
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
                ref={mobileHeaderRef}
                data-sheet-handle="true"
                onPointerDown={onHandlePointerDown}
                className="shrink-0 touch-none select-none"
              >
                <div className="w-12 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2.5 mb-1 cursor-grab active:cursor-grabbing" />

                <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800 gap-2">
                  {mobilePane === 'detail' ? (
                    <>
                      <div className="flex-1 basis-0 min-w-0 flex items-center justify-start">
                        <button
                          type="button"
                          onClick={handleMobileBack}
                          className="min-h-[44px] px-2 -ml-2 flex items-center gap-1 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer max-w-full"
                        >
                          <ChevronLeft className="w-4 h-4 shrink-0" />
                          <span className="truncate">
                            {inlineSubViewMeta ? inlineSubViewMeta.backLabel : (language === 'it' ? 'Impostazioni' : 'Settings')}
                          </span>
                        </button>
                      </div>

                      <h2 className="text-sm font-bold text-zinc-950 dark:text-white truncate px-1 text-center shrink min-w-0">
                        {inlineSubViewMeta ? inlineSubViewMeta.title : currentSectionMeta.label}
                      </h2>

                      <div className="flex-1 basis-0 min-w-0 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={onClose}
                          className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl transition-colors cursor-pointer shrink-0"
                          aria-label={language === 'it' ? 'Chiudi impostazioni' : 'Close settings'}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-2.5 min-h-[44px]">
                        <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                          <Settings className="w-4 h-4 stroke-[2.2]" />
                        </div>
                        <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                          {language === 'it' ? 'Impostazioni' : 'Settings'}
                        </h2>
                      </div>

                      <button
                        type="button"
                        onClick={onClose}
                        className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl transition-colors cursor-pointer shrink-0"
                        aria-label={language === 'it' ? 'Chiudi impostazioni' : 'Close settings'}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Scrollable Mobile Content with Smooth Height Interpolation & Directional Slide */}
              <motion.div
                ref={mobileScrollRef}
                animate={mobileSheetBodyHeight !== null ? { height: mobileSheetBodyHeight } : undefined}
                transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.85 }}
                className="overflow-y-auto overscroll-contain overflow-x-hidden"
              >
                <div
                  ref={mobileContentMeasureRef}
                  className="p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] relative"
                >
                  <AnimatePresence mode="popLayout" initial={false} custom={mobileNavDir}>
                    {mobilePane === 'menu' ? (
                      <motion.div
                        key="mobile-menu"
                        custom={mobileNavDir}
                        initial={{ opacity: 0, x: -24 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -24 }}
                        transition={{ duration: 0.2, ease: EASE_SETTLE }}
                        className="w-full space-y-5"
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
                                {currentUser?.displayName || (language === 'it' ? 'Account Google' : 'Google Account')}
                              </span>
                              <span className="text-xs text-zinc-500 dark:text-zinc-400 block truncate">
                                {currentUser?.email || (language === 'it' ? 'Account Google' : 'Google Account')} ·{' '}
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
                                    ? (language === 'it' ? 'Sincronizzato' : 'In sync')
                                    : cloudSyncStatus === 'syncing'
                                    ? (language === 'it' ? 'Sincronizzazione' : 'Syncing')
                                    : (language === 'it' ? 'Non in linea' : 'Offline')}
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
                        key={
                          inlineSubView
                            ? `mobile-detail-${activeSection}-${inlineSubView.kind}`
                            : `mobile-detail-${activeSection}`
                        }
                        custom={mobileNavDir}
                        initial={{ opacity: 0, x: 24 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: 24 }}
                        transition={{ duration: 0.2, ease: EASE_SETTLE }}
                        className="w-full"
                      >
                        {inlineSubView ? renderInlineSubView() : renderSectionContent()}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            </div>
          )}
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>,
    document.body
  );
};
