import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  MessageSquare,
  X,
  Send,
  Mic,
  MicOff,
  Square,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
  RotateCcw,
  Edit3,
  AlertTriangle,
  Loader2,
  AudioLines,
  ScanLine,
  Layers,
  ChevronDown,
  BarChart3,
  MapPin,
  Users,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { useLiveVoice } from '../hooks/useLiveVoice';
import { useVoiceDictation } from '../hooks/useVoiceDictation';
import { useAISettings } from '../hooks/useAISettings';
import { useAIUsage } from '../hooks/useAIUsage';
import { useFloatingToastLift } from '../utils/floatingToastSignal';
import {
  AIRequestError,
  runChatTurnWithTools,
  stripImagesFromContents,
  type GeminiContentPayload,
  type GeminiPartPayload,
  type ResolvedTier,
  type RoutingMode,
} from '../services/aiService';
import { type AIActionCard, type LedgerToolBridge } from '../utils/ledgerTools';
import {
  prepareImageAttachment,
  type PreparedImageAttachment,
} from '../utils/imageAttachment';
import { runReceiptOcr, type ReceiptOcrResult } from '../utils/receiptOcr';
import { formatShortDate, formatTime24 } from '../utils/format';
import { ACCORDION_TRANSITION } from '../utils/motion';
import { getItemTypeColor, getLocalizedItemTypeLabel } from '../utils/itemTypes';
import { TransactionEditModal } from './TransactionEditModal';
import type { Transaction } from '../types';

interface MessageImagePreview {
  id: string;
  name: string;
  previewUrl: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  images?: MessageImagePreview[];
  source: 'text' | 'voice';
  timestamp: string; // ISO
  modelLabel?: string;
  tier?: ResolvedTier | 'live';
  status: 'streaming' | 'complete' | 'error';
  actionCards?: AIActionCard[];
}

interface StoredSessionState {
  messages: ChatMessage[];
  contents: GeminiContentPayload[];
  mode: RoutingMode;
}

interface PendingImageAttachment extends PreparedImageAttachment {
  ocrStatus: 'scanning' | 'done' | 'error';
  ocr?: ReceiptOcrResult;
}

const MAX_IMAGES_PER_MESSAGE = 4;

const getRateLimitBanner = (isIt: boolean) =>
  isIt
    ? 'Limite IA raggiunto, riprova tra un minuto (il limite giornaliero si azzera a mezzanotte PT)'
    : 'AI limit reached, try again in a minute (daily limit resets at midnight Pacific time)';

function formatElapsedClock(totalSeconds: number): string {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60);
  const secs = Math.max(0, totalSeconds) % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const getStarterPrompts = (isIt: boolean) =>
  isIt
    ? [
        'Quanto ho speso questo mese?',
        'Chi mi deve dei soldi adesso?',
        'Registra €14,50 pranzo sulla carta predefinita',
        'Analizza il ritmo di spesa e le categorie',
      ]
    : [
        'How much have I spent this month?',
        'Who owes me money right now?',
        'Log €14,50 lunch on my default card',
        'Analyze my spending velocity and categories',
      ];

const getModeOptions = (isIt: boolean): { id: RoutingMode; label: string; title: string }[] =>
  isIt
    ? [
        { id: 'auto', label: 'Auto', title: 'Instrada tra gemini-3.5-flash-lite e gemini-4-hydrogen' },
        { id: 'fast', label: 'Veloce', title: 'gemini-3.5-flash-lite' },
        { id: 'standard', label: 'Standard', title: 'gemini-4-hydrogen' },
        { id: 'deep', label: 'Approfondita', title: 'gemini-4-hydrogen (ragionamento esteso)' },
      ]
    : [
        { id: 'auto', label: 'Auto', title: 'Routes between gemini-3.5-flash-lite and gemini-4-hydrogen' },
        { id: 'fast', label: 'Fast', title: 'gemini-3.5-flash-lite' },
        { id: 'standard', label: 'Standard', title: 'gemini-4-hydrogen' },
        { id: 'deep', label: 'Deep', title: 'gemini-4-hydrogen (extended thinking)' },
      ];

function formatTierMeta(tier?: ResolvedTier | 'live', modelLabel?: string, isIt = false): string {
  if (tier === 'live') return `${isIt ? 'Voce' : 'Voice'} · ${modelLabel || 'gemini-4-live'}`;
  if (tier === 'fast') return `${isIt ? 'Veloce' : 'Fast'} · ${modelLabel || 'gemini-3.5-flash-lite'}`;
  if (tier === 'deep') return `${isIt ? 'Approfondita' : 'Deep'} · ${modelLabel || 'gemini-4-hydrogen'}`;
  if (tier === 'standard') return `Standard · ${modelLabel || 'gemini-4-hydrogen'}`;
  return modelLabel || '';
}

function renderFormattedLine(line: string, keyPrefix: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={`${keyPrefix}-${idx}`} className="font-semibold text-zinc-950 dark:text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={`${keyPrefix}-${idx}`}
          className="font-mono text-[12px] px-1 py-0.5 rounded-md bg-zinc-200/70 dark:bg-zinc-700/70"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={`${keyPrefix}-${idx}`}>{tok}</React.Fragment>;
  });
}

function RichMessageText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed break-words">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={i} className="h-1" />;
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          const content = trimmed.replace(/^[-*•]\s+/, '');
          return (
            <div key={i} className="flex items-start gap-2 pl-0.5">
              <span className="text-zinc-400 dark:text-zinc-500 select-none mt-0.5">•</span>
              <span className="flex-1 min-w-0">{renderFormattedLine(content, `li-${i}`)}</span>
            </div>
          );
        }
        const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={i} className="flex items-start gap-2 pl-0.5">
              <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5 shrink-0">
                {numMatch[1]}
              </span>
              <span className="flex-1 min-w-0">{renderFormattedLine(numMatch[2], `ol-${i}`)}</span>
            </div>
          );
        }
        return <p key={i}>{renderFormattedLine(line, `p-${i}`)}</p>;
      })}
    </div>
  );
}

interface AIAssistantDrawerProps {
  hideTrigger?: boolean;
  onOpenUsageSettings?: () => void;
  pendingReceiptLaunch?: { id: string; files: File[] } | null;
  onConsumeReceiptLaunch?: () => void;
}

export const AIAssistantDrawer: React.FC<AIAssistantDrawerProps> = ({
  hideTrigger = false,
  onOpenUsageSettings,
  pendingReceiptLaunch,
  onConsumeReceiptLaunch,
}) => {
  const ledger = useLedger();
  const isIt = ledger.language === 'it';
  const starterPrompts = useMemo(() => getStarterPrompts(isIt), [isIt]);
  const modeOptions = useMemo(() => getModeOptions(isIt), [isIt]);
  const { theme, setTheme } = useTheme();
  const { isTouchDevice } = useDeviceInput();
  const {
    assistantEnabled,
    showAdvancedSelector,
    setAssistantEnabled,
    setShowAdvancedSelector,
  } = useAISettings();
  const { refreshUsage } = useAIUsage();

  const sessionStorageKey = useMemo(
    () => `skei_ai_session_v1_${ledger.currentUser?.uid || 'guest'}`,
    [ledger.currentUser?.uid]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<RoutingMode>('auto');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [geminiContents, setGeminiContents] = useState<GeminiContentPayload[]>([]);
  const [inputText, setInputText] = useState('');
  const [pendingImages, setPendingImages] = useState<PendingImageAttachment[]>([]);
  const [lowConfidenceTurn, setLowConfidenceTurn] = useState<{
    text: string;
    images: PendingImageAttachment[];
  } | null>(null);
  const [isPreparingImages, setIsPreparingImages] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastFailedTurn, setLastFailedTurn] = useState<{
    text: string;
    images: PendingImageAttachment[];
    sendImageOnce?: boolean;
  } | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeVoiceUserMsgIdRef = useRef<string | null>(null);
  const activeVoiceAssistantMsgIdRef = useRef<string | null>(null);
  const hydratedKeyRef = useRef<string | null>(null);
  const consumedReceiptLaunchIdRef = useRef<string | null>(null);
  const showAdvancedSelectorRef = useRef(showAdvancedSelector);
  showAdvancedSelectorRef.current = showAdvancedSelector;

  // Reset mode back to automatic whenever advanced selector is turned off in Settings
  useEffect(() => {
    if (!showAdvancedSelector) {
      setMode('auto');
    }
  }, [showAdvancedSelector]);

  // Hydrate session-only history once per user scope
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(sessionStorageKey);
      if (!raw) {
        setMessages([]);
        setGeminiContents([]);
        return;
      }
      const parsed = JSON.parse(raw) as Partial<StoredSessionState>;
      if (Array.isArray(parsed.messages)) {
        setMessages(parsed.messages.filter((m) => m && m.status !== 'streaming'));
      }
      if (Array.isArray(parsed.contents)) {
        setGeminiContents(stripImagesFromContents(parsed.contents));
      }
      if (
        showAdvancedSelectorRef.current &&
        (parsed.mode === 'auto' ||
          parsed.mode === 'fast' ||
          parsed.mode === 'standard' ||
          parsed.mode === 'deep')
      ) {
        setMode(parsed.mode);
      }
    } catch {
      // Ignore corrupt session storage
    } finally {
      hydratedKeyRef.current = sessionStorageKey;
    }
  }, [sessionStorageKey]);

  // Persist current session state safely to sessionStorage after hydration completes
  useEffect(() => {
    if (hydratedKeyRef.current !== sessionStorageKey) {
      return;
    }
    try {
      const cleanMessages = messages.map((m) => ({
        ...m,
        status: m.status === 'streaming' ? ('complete' as const) : m.status,
        // Keep light image metadata without bloating sessionStorage
        images: m.images?.map((img) => ({ id: img.id, name: img.name, previewUrl: '' })),
      }));
      const cleanContents: GeminiContentPayload[] = stripImagesFromContents(geminiContents);
      const state: StoredSessionState = {
        messages: cleanMessages,
        contents: cleanContents,
        mode,
      };
      sessionStorage.setItem(sessionStorageKey, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [messages, geminiContents, mode, sessionStorageKey]);

  const ledgerBridge: LedgerToolBridge = useMemo(
    () => ({
      accounts: ledger.accounts,
      categoryGroups: ledger.categoryGroups,
      transactions: ledger.transactions,
      recurringMovements: ledger.recurringMovements,
      people: ledger.people,
      tags: ledger.tags,
      activeTagIds: ledger.activeTagIds,
      calculatedBalances: ledger.calculatedBalances,
      totalNetWorth: ledger.totalNetWorth,
      mainCurrency: ledger.mainCurrency,
      personDebtSummaries: ledger.personDebtSummaries,
      totalPendingOwed: ledger.totalPendingOwed,
      monthStats: ledger.monthStats,
      categoryGroupStats: ledger.categoryGroupStats,
      formatCurrency: ledger.formatCurrency,
      addTransaction: ledger.addTransaction,
      updateTransaction: ledger.updateTransaction,
      deleteTransaction: ledger.deleteTransaction,
      transferFunds: ledger.transferFunds,
      addRecurringMovement: ledger.addRecurringMovement,
      updateRecurringMovement: ledger.updateRecurringMovement,
      deleteRecurringMovement: ledger.deleteRecurringMovement,
      toggleRecurringMovementActive: ledger.toggleRecurringMovementActive,
      addAccount: ledger.addAccount,
      updateAccount: ledger.updateAccount,
      deleteAccount: ledger.deleteAccount,
      setDefaultAccount: ledger.setDefaultAccount,
      reorderAccounts: ledger.reorderAccounts,
      updateCategoryGroupTarget: ledger.updateCategoryGroupTarget,
      addCategoryItem: ledger.addCategoryItem,
      updateCategoryItem: ledger.updateCategoryItem,
      deleteCategoryItem: ledger.deleteCategoryItem,
      addSubcategory: ledger.addSubcategory,
      updateSubcategory: ledger.updateSubcategory,
      deleteSubcategory: ledger.deleteSubcategory,
      reorderCategories: ledger.reorderCategories,
      addPerson: ledger.addPerson,
      updatePerson: ledger.updatePerson,
      deletePerson: ledger.deletePerson,
      reorderPeople: ledger.reorderPeople,
      settleRepayment: ledger.settleRepayment,
      addTag: ledger.addTag,
      updateTag: ledger.updateTag,
      deleteTag: ledger.deleteTag,
      reorderTags: ledger.reorderTags,
      togglePinTag: ledger.togglePinTag,
      toggleSessionTag: ledger.toggleSessionTag,
      setSessionTagIds: ledger.setSessionTagIds,
      clearSessionTags: ledger.clearSessionTags,
      language: ledger.language,
      setLanguage: ledger.setLanguage,
      setMainCurrency: ledger.setMainCurrency,
      theme,
      setTheme,
      includeSharedInTotals: ledger.includeSharedInTotals,
      setIncludeSharedInTotals: ledger.setIncludeSharedInTotals,
      assistantEnabled,
      showAdvancedSelector,
      setAssistantEnabled,
      setShowAdvancedSelector,
      cloudSyncStatus: ledger.cloudSyncStatus,
      dataCheckReport: ledger.dataCheckReport,
      syncNow: ledger.syncNow,
      exportJSON: ledger.exportJSON,
      exportCSV: ledger.exportCSV,
    }),
    [
      ledger,
      theme,
      setTheme,
      assistantEnabled,
      showAdvancedSelector,
      setAssistantEnabled,
      setShowAdvancedSelector,
    ]
  );

  // Voice transcript handlers appending into the same scrollable thread
  const handleVoiceInputTranscript = useCallback((chunk: string, isFinal: boolean) => {
    if (chunk) {
      if (!activeVoiceUserMsgIdRef.current) {
        const id = `msg-v-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        activeVoiceUserMsgIdRef.current = id;
        setMessages((prev) => [
          ...prev,
          {
            id,
            role: 'user',
            text: chunk,
            source: 'voice',
            timestamp: new Date().toISOString(),
            status: 'streaming',
          },
        ]);
      } else {
        const targetId = activeVoiceUserMsgIdRef.current;
        setMessages((prev) =>
          prev.map((m) => (m.id === targetId ? { ...m, text: m.text + chunk } : m))
        );
      }
    }
    if (isFinal && activeVoiceUserMsgIdRef.current) {
      const targetId = activeVoiceUserMsgIdRef.current;
      activeVoiceUserMsgIdRef.current = null;
      setMessages((prev) =>
        prev.map((m) => (m.id === targetId ? { ...m, status: 'complete' } : m))
      );
    }
  }, []);

  const handleVoiceOutputTranscript = useCallback((chunk: string, isFinal: boolean) => {
    if (chunk) {
      if (!activeVoiceAssistantMsgIdRef.current) {
        const id = `msg-v-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        activeVoiceAssistantMsgIdRef.current = id;
        setMessages((prev) => [
          ...prev,
          {
            id,
            role: 'assistant',
            text: chunk,
            source: 'voice',
            tier: 'live',
            modelLabel: 'gemini-4-live',
            timestamp: new Date().toISOString(),
            status: 'streaming',
          },
        ]);
      } else {
        const targetId = activeVoiceAssistantMsgIdRef.current;
        setMessages((prev) =>
          prev.map((m) => (m.id === targetId ? { ...m, text: m.text + chunk } : m))
        );
      }
    }
    if (isFinal && activeVoiceAssistantMsgIdRef.current) {
      const targetId = activeVoiceAssistantMsgIdRef.current;
      activeVoiceAssistantMsgIdRef.current = null;
      setMessages((prev) =>
        prev.map((m) => (m.id === targetId ? { ...m, status: 'complete' } : m))
      );
    }
  }, []);

  const handleVoiceActionCard = useCallback((card: AIActionCard) => {
    const targetId = activeVoiceAssistantMsgIdRef.current;
    if (targetId) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === targetId
            ? { ...m, actionCards: [...(m.actionCards || []), card] }
            : m
        )
      );
    } else {
      const id = `msg-v-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      activeVoiceAssistantMsgIdRef.current = id;
      setMessages((prev) => [
        ...prev,
        {
          id,
          role: 'assistant',
          text: '',
          source: 'voice',
          tier: 'live',
          modelLabel: 'gemini-4-live',
          timestamp: new Date().toISOString(),
          status: 'streaming',
          actionCards: [card],
        },
      ]);
    }
  }, []);

  const {
    voiceState,
    isMuted,
    micLevel,
    voiceSecondsElapsed,
    startSession,
    stopSession,
    toggleMute,
  } = useLiveVoice({
    ledger: ledgerBridge,
    onInputTranscript: handleVoiceInputTranscript,
    onOutputTranscript: handleVoiceOutputTranscript,
    onActionCard: handleVoiceActionCard,
    onError: (msg) => {
      setErrorBanner(msg);
    },
    onNotice: (msg) => {
      setErrorBanner(msg);
    },
    onVoiceEnded: () => {
      void refreshUsage();
    },
  });

  const isVoiceActive =
    voiceState === 'connecting' || voiceState === 'listening' || voiceState === 'speaking';

  const {
    isDictating,
    isTranscribing,
    toggleDictation,
    stopDictation,
  } = useVoiceDictation({
    language: ledger.language,
    currentText: inputText,
    onTextChange: setInputText,
    onError: (msg) => setErrorBanner(msg),
  });

  // 60-second rate-limit cooldown countdown after 429 responses
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  // If assistant is turned off in Settings, cleanly stop active voice and close drawer
  useEffect(() => {
    if (!assistantEnabled) {
      stopDictation({ abort: true });
      if (isVoiceActive) {
        stopSession();
      }
      setIsOpen(false);
    }
  }, [assistantEnabled, isVoiceActive, stopSession, stopDictation]);

  // Auto-scroll thread smoothly on new content
  useEffect(() => {
    if (!isOpen) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, toolStatus, isOpen, voiceState, pendingImages.length]);

  // Close drawer on Escape (unless edit modal is open)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingTx && !e.defaultPrevented) {
        stopDictation({ abort: true });
        if (isVoiceActive) {
          stopSession();
        }
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, editingTx, isVoiceActive, stopSession, stopDictation]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [inputText, isVoiceActive]);

  const handleCloseDrawer = () => {
    stopDictation({ abort: true });
    if (isVoiceActive) {
      stopSession();
    }
    setIsOpen(false);
  };

  const handleClearSession = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    stopDictation({ abort: true });
    if (isVoiceActive) {
      stopSession();
    }
    setMessages([]);
    setGeminiContents([]);
    setPendingImages([]);
    setLowConfidenceTurn(null);
    setErrorBanner(null);
    setLastFailedTurn(null);
    setToolStatus(null);
    setIsSending(false);
    try {
      sessionStorage.removeItem(sessionStorageKey);
    } catch {
      // Ignore
    }
  };

  const handleAddFiles = async (
    files: FileList | File[]
  ): Promise<PendingImageAttachment[]> => {
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return [];

    const remainingSlots = Math.max(0, MAX_IMAGES_PER_MESSAGE - pendingImages.length);
    if (remainingSlots === 0) {
      setErrorBanner(
        isIt
          ? `Puoi allegare fino a ${MAX_IMAGES_PER_MESSAGE} immagini per messaggio.`
          : `You can attach up to ${MAX_IMAGES_PER_MESSAGE} images per message.`
      );
      return [];
    }

    setErrorBanner(null);
    setLowConfidenceTurn(null);
    setIsPreparingImages(true);
    try {
      const prepared = await Promise.all(
        imageFiles.slice(0, remainingSlots).map((f) => prepareImageAttachment(f))
      );
      const initialAttachments: PendingImageAttachment[] = prepared.map((img) => ({
        ...img,
        ocrStatus: 'scanning',
      }));
      setPendingImages((prev) =>
        [...prev, ...initialAttachments].slice(0, MAX_IMAGES_PER_MESSAGE)
      );
      setIsPreparingImages(false);

      // Run browser-side Tesseract OCR in background for each attached image
      const completedAttachments = await Promise.all(
        initialAttachments.map(async (item): Promise<PendingImageAttachment> => {
          const ocrResult = await runReceiptOcr(item.previewUrl);
          const updatedItem: PendingImageAttachment = {
            ...item,
            ocrStatus: ocrResult.error && !ocrResult.text ? 'error' : 'done',
            ocr: ocrResult,
          };
          setPendingImages((prev) =>
            prev.map((p) => (p.id === item.id ? updatedItem : p))
          );
          return updatedItem;
        })
      );
      return completedAttachments;
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile allegare l’immagine.'
          : 'Could not attach image.'
      );
      setIsPreparingImages(false);
      return [];
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void handleAddFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedFiles = items
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);

    if (pastedFiles.length > 0) {
      e.preventDefault();
      void handleAddFiles(pastedFiles);
    }
  };

  const handleDrawerDragOver = (e: React.DragEvent) => {
    if (Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      setIsDragOver(true);
    }
  };

  const handleDrawerDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) {
      setIsDragOver(false);
    }
  };

  const handleDrawerDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleAddFiles(e.dataTransfer.files);
    }
  };

  const handleUndoActionCard = (msgId: string, card: AIActionCard) => {
    if (card.undone) return;
    if (card.action === 'created' || card.action === 'transfer') {
      ledger.deleteTransaction(card.transactionId);
    } else if (card.action === 'updated' && card.previousSnapshot) {
      ledger.updateTransaction(card.transactionId, card.previousSnapshot);
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              actionCards: m.actionCards?.map((c) =>
                c.id === card.id ? { ...c, undone: true } : c
              ),
            }
          : m
      )
    );
  };

  const handleInspectActionCard = (transactionId: string) => {
    const found = ledger.transactions.find((t) => t.id === transactionId);
    if (found) {
      setEditingTx(found);
    }
  };

  const sendMessage = async (
    overrideText?: string,
    overrideImages?: PendingImageAttachment[],
    options?: { sendImageOnce?: boolean; clearPending?: boolean }
  ) => {
    const sendImageOnce = Boolean(options?.sendImageOnce);
    const attached = overrideImages ?? pendingImages;
    const rawText = (overrideText ?? inputText).trim();
    const isAnyScanning = attached.some((img) => img.ocrStatus === 'scanning');

    if (isSending || cooldownSeconds > 0 || isAnyScanning) return;

    const ocrBlocks = attached
      .map((img, idx) => {
        const text = img.ocr?.text?.trim() || '';
        if (!text) return '';
        const label = attached.length > 1 ? `Receipt/Image ${idx + 1} (${img.name})` : `Receipt OCR (${img.name})`;
        return `[${label}]\n${text}`;
      })
      .filter(Boolean);

    const hasLowOcr = attached.some((img) => img.ocr?.isLowQuality || !img.ocr?.text?.trim());

    if (!rawText && attached.length === 0) return;

    // Never send inlineData by default; if photo text couldn't be read and user typed nothing, ask with credit warning
    if (!sendImageOnce && !rawText && ocrBlocks.length === 0) {
      setErrorBanner(
        isIt
          ? 'Impossibile leggere bene la foto. Puoi inviare la foto direttamente all’IA qui sotto (usa più crediti IA giornalieri) oppure scrivere i dettagli.'
          : 'Could not read the photo clearly. You can send the photo directly to the AI below (uses more daily AI credits) or type the details.'
      );
      return;
    }

    const basePrompt =
      rawText ||
      (sendImageOnce
        ? 'Extract the items, date, currency, and total from this image and let me know or log it if clear.'
        : 'Extract the items, date, currency, and total from the OCR text below and let me know or log it if clear.');

    const combinedText =
      ocrBlocks.length > 0 ? `${basePrompt}\n\n${ocrBlocks.join('\n\n')}` : basePrompt;

    if (isVoiceActive) {
      stopSession();
    }

    setErrorBanner(null);
    setLastFailedTurn(null);
    if (!sendImageOnce && hasLowOcr && attached.length > 0) {
      setLowConfidenceTurn({ text: rawText, images: attached });
    } else {
      setLowConfidenceTurn(null);
    }

    if (!overrideText) {
      stopDictation({ abort: true });
      setInputText('');
    }
    if (!overrideImages || options?.clearPending) {
      setPendingImages([]);
    }

    const userMsgId = `msg-u-${Date.now()}`;
    const assistantMsgId = `msg-a-${Date.now() + 1}`;
    const nowIso = new Date().toISOString();

    const userMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      text:
        rawText ||
        (attached.length === 1
          ? isIt
            ? 'Foto scontrino / spesa'
            : 'Receipt / expense photo'
          : isIt
          ? `${attached.length} foto scontrini`
          : `${attached.length} receipt photos`),
      images: attached.map((img) => ({
        id: img.id,
        name: img.name,
        previewUrl: img.previewUrl,
      })),
      source: 'text',
      timestamp: nowIso,
      status: 'complete',
    };

    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      source: 'text',
      timestamp: nowIso,
      status: 'streaming',
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setIsSending(true);
    setToolStatus(
      sendImageOnce ? (isIt ? 'Analisi foto in corso…' : 'Analyzing photo…') : null
    );

    // Send ONLY extracted OCR text by default; include inlineData ONLY for explicit one-shot sends
    const userParts: GeminiPartPayload[] = sendImageOnce
      ? [
          ...attached.map((img) => ({
            inlineData: {
              mimeType: img.mimeType,
              data: img.base64Data,
            },
          })),
          { text: combinedText },
        ]
      : [{ text: combinedText }];

    const priorSanitizedContents = stripImagesFromContents(geminiContents);
    const nextContents: GeminiContentPayload[] = [
      ...priorSanitizedContents,
      { role: 'user', parts: userParts },
    ];

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const effectiveMode: RoutingMode = showAdvancedSelector ? mode : 'auto';

    let streamedText = '';
    let collectedCardCount = 0;

    try {
      const { finalContents, resolvedMeta } = await runChatTurnWithTools({
        initialContents: nextContents,
        mode: effectiveMode,
        ledger: ledgerBridge,
        signal: controller.signal,
        callbacks: {
          onMeta: (meta) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, tier: meta.tier, modelLabel: meta.model }
                  : m
              )
            );
          },
          onDelta: (chunk) => {
            streamedText += chunk;
            setToolStatus(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, text: m.text + chunk } : m
              )
            );
          },
          onToolStatus: (label) => {
            setToolStatus(label);
          },
          onActionCard: (card) => {
            collectedCardCount += 1;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, actionCards: [...(m.actionCards || []), card] }
                  : m
              )
            );
          },
        },
      });

      const finalText = streamedText.trim()
        ? streamedText
        : collectedCardCount > 0
        ? isIt
          ? 'Fatto.'
          : 'Done.'
        : isIt
        ? 'Nessuna risposta generata.'
        : 'No response generated.';

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== assistantMsgId) return m;
          if (resolvedMeta) {
            return {
              ...m,
              text: finalText,
              tier: resolvedMeta.tier,
              modelLabel: resolvedMeta.model,
              status: 'complete',
            };
          }
          return { ...m, text: finalText, status: 'complete' };
        })
      );

      // Strip any image payloads immediately after the turn so images are never kept in geminiContents
      const historyWithoutImages = stripImagesFromContents(finalContents);
      setGeminiContents([
        ...historyWithoutImages,
        ...(finalText ? [{ role: 'model' as const, parts: [{ text: finalText }] }] : []),
      ]);
    } catch (err) {
      // Ensure geminiContents remains completely image-free even if the turn failed
      setGeminiContents((prev) => stripImagesFromContents(prev));

      if ((err as Error)?.name === 'AbortError') {
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
      } else {
        const isRateLimit =
          (err instanceof AIRequestError &&
            (err.code === 'RESOURCE_EXHAUSTED' || err.status === 429)) ||
          (err instanceof Error &&
            (err.message.includes('429') || err.message.includes('AI limit reached')));

        if (isRateLimit) {
          setErrorBanner(getRateLimitBanner(isIt));
          setCooldownSeconds(60);
          setLastFailedTurn(null);
        } else {
          const errMsg =
            err instanceof Error
              ? err.message
              : isIt
              ? 'Impossibile raggiungere Gemini in questo momento.'
              : 'Unable to reach Gemini right now.';
          setErrorBanner(errMsg);
          setLastFailedTurn({ text: rawText, images: attached, sendImageOnce });
        }
        setMessages((prev) =>
          prev.flatMap((m) => {
            if (m.id !== assistantMsgId) return [m];
            if (!m.text.trim() && !m.actionCards?.length) return [];
            return [{ ...m, status: 'error' as const }];
          })
        );
      }
    } finally {
      setIsSending(false);
      setToolStatus(null);
      abortControllerRef.current = null;
    }
  };

  const handleToggleVoice = () => {
    setErrorBanner(null);
    if (isVoiceActive) {
      stopSession();
      return;
    }
    if (inputText.trim() || pendingImages.length > 0) {
      return;
    }
    stopDictation({ abort: true });
    void startSession();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const receiptLaunchActionsRef = useRef({
    setAssistantEnabled,
    handleAddFiles,
    sendMessage,
    onConsumeReceiptLaunch,
  });
  receiptLaunchActionsRef.current = {
    setAssistantEnabled,
    handleAddFiles,
    sendMessage,
    onConsumeReceiptLaunch,
  };

  useEffect(() => {
    if (!pendingReceiptLaunch || !pendingReceiptLaunch.files.length) return;
    if (consumedReceiptLaunchIdRef.current === pendingReceiptLaunch.id) return;
    consumedReceiptLaunchIdRef.current = pendingReceiptLaunch.id;

    const {
      setAssistantEnabled: enableAssistant,
      handleAddFiles: addFiles,
      sendMessage: dispatchMessage,
      onConsumeReceiptLaunch: consumeLaunch,
    } = receiptLaunchActionsRef.current;

    enableAssistant(true);
    setIsOpen(true);
    consumeLaunch?.();

    void (async () => {
      const processed = await addFiles(pendingReceiptLaunch.files);
      if (processed.length === 0) return;
      const hasClearOcr = processed.some(
        (img) => !img.ocr?.isLowQuality && Boolean(img.ocr?.text?.trim())
      );
      if (hasClearOcr) {
        await dispatchMessage('', processed, { clearPending: true });
      }
    })();
  }, [pendingReceiptLaunch]);

  const toastLiftPx = useFloatingToastLift();

  if (!assistantEnabled) {
    return null;
  }

  const triggerButton = (
    <AnimatePresence>
      {!isOpen && !hideTrigger && (
        <motion.button
          key="skei-assistant-trigger"
          type="button"
          initial={{ opacity: 0, scale: 0.9, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: -toastLiftPx }}
          exit={{ opacity: 0, scale: 0.9, y: 12 }}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
          onClick={() => setIsOpen(true)}
          aria-label={isIt ? 'Apri Assistente Skei' : 'Open Skei Assistant'}
          title={isIt ? 'Apri Assistente IA Skei' : 'Open Skei AI Assistant'}
          className={`fixed z-40 flex items-center justify-center gap-2 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 shadow-lg border border-zinc-800/40 dark:border-zinc-300/40 cursor-pointer ${
            isTouchDevice
              ? 'bottom-[calc(env(safe-area-inset-bottom,0px)+5.75rem)] right-4 w-12 h-12 rounded-2xl'
              : 'bottom-6 right-6 h-12 px-4 rounded-2xl'
          }`}
        >
          <MessageSquare className="w-5 h-5 shrink-0" />
          {!isTouchDevice && (
            <span className="text-xs font-semibold whitespace-nowrap">
              {isIt ? 'Assistente' : 'Assistant'}
            </span>
          )}
        </motion.button>
      )}
    </AnimatePresence>
  );

  const drawerContent = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="skei-assistant-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={isTouchDevice ? (e) => {
            if (e.target === e.currentTarget) handleCloseDrawer();
          } : undefined}
          className={
            isTouchDevice
              ? 'fixed inset-0 z-50 flex items-end justify-center bg-zinc-950/60 backdrop-blur-xs'
              : 'fixed inset-0 z-50 pointer-events-none'
          }
        >
          <motion.aside
            role="dialog"
            aria-label="Skei AI Assistant"
            drag={isTouchDevice ? 'y' : false}
            dragConstraints={isTouchDevice ? { top: 0 } : undefined}
            dragElastic={isTouchDevice ? { top: 0.05, bottom: 0.5 } : undefined}
            onDragEnd={
              isTouchDevice
                ? (_, info) => {
                    if (info.offset.y > 100 || info.velocity.y > 400) {
                      handleCloseDrawer();
                    }
                  }
                : undefined
            }
            initial={
              isTouchDevice
                ? { opacity: 0, y: '100%' }
                : { opacity: 0, x: 24, scale: 0.98 }
            }
            animate={
              isTouchDevice
                ? { opacity: 1, y: 0 }
                : { opacity: 1, x: 0, scale: 1 }
            }
            exit={
              isTouchDevice
                ? { opacity: 0, y: '100%' }
                : { opacity: 0, x: 24, scale: 0.98 }
            }
            transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
            onDragOver={handleDrawerDragOver}
            onDragLeave={handleDrawerDragLeave}
            onDrop={handleDrawerDrop}
            onClick={(e) => e.stopPropagation()}
            className={
              isTouchDevice
                ? 'relative w-full h-[86dvh] max-h-[92dvh] rounded-t-[32px] bg-white dark:bg-zinc-900 border-t border-zinc-200/90 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden pb-safe pointer-events-auto'
                : 'fixed bottom-5 right-5 w-[400px] max-w-[calc(100vw-2rem)] h-[540px] max-h-[calc(100vh-2.5rem)] rounded-3xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden pointer-events-auto'
            }
          >
            {/* Mobile Pull-Down Handle matching SettingsModal */}
            {isTouchDevice && (
              <div className="w-12 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2.5 mb-1 shrink-0 cursor-grab active:cursor-grabbing" />
            )}

            {/* Drag-and-Drop OCR Overlay */}
            <AnimatePresence>
              {isDragOver && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="absolute inset-0 z-30 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center pointer-events-none"
                >
                  <div className="w-12 h-12 rounded-2xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center mb-3 shadow-sm">
                    <ScanLine className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-bold text-zinc-950 dark:text-white">
                    {isIt ? 'Rilascia scontrino o elenco spese' : 'Drop receipt or expense list'}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    {isIt
                      ? 'Rilascia per estrarre importi, date e categorie'
                      : 'Release to extract amounts, dates, and categories'}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Header */}
            <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 flex flex-col gap-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0 shadow-2xs">
                    <MessageSquare className="w-4 h-4 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-zinc-950 dark:text-white leading-tight truncate">
                      {isIt ? 'Assistente Skei' : 'Skei Assistant'}
                    </h2>
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      <span>{isIt ? 'Memoria sessione' : 'Session memory'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {ledger.formatCurrency(ledger.totalNetWorth, ledger.mainCurrency)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearSession}
                      className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap"
                      title={isIt ? 'Svuota conversazione della sessione' : 'Clear session conversation'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isIt ? 'Pulisci' : 'Clear'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCloseDrawer}
                    className="min-h-[40px] min-w-[40px] rounded-xl text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 flex items-center justify-center transition-all cursor-pointer"
                    aria-label={isIt ? 'Chiudi Assistente' : 'Close Assistant'}
                    title={isIt ? 'Chiudi' : 'Close'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Advanced Model Mode Switch (Only shown if enabled in Settings > Assistant) */}
              <AnimatePresence initial={false}>
                {showAdvancedSelector && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="overflow-hidden"
                  >
                    <div
                      className="grid grid-cols-4 gap-1 p-1 bg-zinc-100 dark:bg-zinc-800/90 rounded-2xl border border-zinc-200/60 dark:border-zinc-700/50"
                      role="tablist"
                      aria-label="Model depth mode"
                    >
                      {modeOptions.map((opt) => {
                        const active = mode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            title={opt.title}
                            onClick={() => setMode(opt.id)}
                            className={`relative py-1.5 px-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer active:scale-95 ${
                              active
                                ? 'text-zinc-950 dark:text-white font-bold'
                                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                            }`}
                          >
                            {active && (
                              <motion.div
                                layoutId="assistant-mode-pill"
                                transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                                className="absolute inset-0 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-700 shadow-2xs pointer-events-none"
                              />
                            )}
                            <span className="relative z-10">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Link to AI Usage in Settings */}
            {onOpenUsageSettings && (
              <button
                type="button"
                onClick={() => {
                  handleCloseDrawer();
                  onOpenUsageSettings();
                }}
                className="w-full px-4 py-2 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60 flex items-center justify-between gap-2 text-[11px] font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors shrink-0 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500" />
                  <span>{isIt ? 'Utilizzo IA giornaliero' : 'Daily AI usage'}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400">
                  <span>{isIt ? 'Impostazioni' : 'Settings'}</span>
                  <ArrowUpRight className="w-3 h-3" />
                </span>
              </button>
            )}

            {/* Scrollable Thread */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5 overscroll-contain"
            >
              {messages.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="min-h-full flex flex-col justify-start sm:justify-center py-1 space-y-3"
                >
                  <div className="space-y-1">
                    <h3 className="text-[15px] font-bold text-zinc-950 dark:text-white tracking-tight">
                      {isIt
                        ? 'Chiedi, incolla o registra'
                        : 'Ask, paste, or log'}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      {isIt
                        ? 'Controlla i saldi, scansiona uno scontrino o usa la modalità vocale per parlare in tempo reale.'
                        : 'Query balances, scan a receipt or list, or tap Voice mode to talk in real time.'}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    {starterPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={cooldownSeconds > 0 || isSending}
                        onClick={() => void sendMessage(prompt)}
                        className="w-full text-left px-3.5 py-2 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-all cursor-pointer min-h-[40px] flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{prompt}</span>
                        <span className="text-zinc-400 shrink-0">→</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="w-full text-left px-3.5 py-2 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 active:scale-[0.99] text-xs font-semibold text-zinc-900 dark:text-zinc-100 transition-all cursor-pointer min-h-[40px] flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <ScanLine className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                        <span>
                          {isIt
                            ? 'Scansiona scontrino o lista spese'
                            : 'Scan receipt or expense list'}
                        </span>
                      </span>
                      <span className="text-zinc-400 shrink-0">→</span>
                    </button>
                  </div>
                </motion.div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const timeStr = formatTime24(new Date(msg.timestamp));
                  const metaLine = !isUser && showAdvancedSelector
                    ? formatTierMeta(msg.tier, msg.modelLabel, isIt)
                    : !isUser && msg.source === 'voice'
                    ? isIt
                      ? 'Voce'
                      : 'Voice'
                    : '';

                  return (
                    <motion.div
                      key={msg.id}
                      initial={{ opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-1.5`}
                    >
                      {/* Attached images inside user turn */}
                      {isUser && msg.images && msg.images.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-1.5 max-w-[88%]">
                          {msg.images.map((img) =>
                            img.previewUrl ? (
                              <img
                                key={img.id}
                                src={img.previewUrl}
                                alt={img.name}
                                className="w-24 h-24 object-cover rounded-2xl border border-zinc-200 dark:border-zinc-700 shadow-2xs"
                              />
                            ) : (
                              <div
                                key={img.id}
                                className="px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[11px] text-zinc-600 dark:text-zinc-300 flex items-center gap-1.5"
                              >
                                <ScanLine className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate max-w-[140px]">{img.name}</span>
                              </div>
                            )
                          )}
                        </div>
                      )}

                      {(msg.text || msg.status === 'streaming') && (
                        <div
                          className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 ${
                            isUser
                              ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                              : 'bg-zinc-100/90 dark:bg-zinc-800/80 text-zinc-900 dark:text-zinc-100'
                          }`}
                        >
                          {msg.text ? (
                            isUser ? (
                              <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">
                                {msg.text}
                              </p>
                            ) : (
                              <RichMessageText text={msg.text} />
                            )
                          ) : (
                            <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              <span>{toolStatus || (isIt ? 'Elaborazione…' : 'Thinking…')}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Ledger Action Cards (with Expandable Stacked Sub-Items Preview) */}
                      {msg.actionCards && msg.actionCards.length > 0 && (
                        <div className="w-full max-w-[94%] space-y-1.5">
                          {msg.actionCards.map((card) => {
                            const subItemsList = card.subItems || [];
                            const subCount = subItemsList.length || card.subItemCount || 0;
                            const isStacked = subCount > 0;
                            const isExpanded = Boolean(expandedCardIds[card.id]);
                            const toggleExpand = () => {
                              if (subItemsList.length === 0) return;
                              setExpandedCardIds((prev) => ({
                                ...prev,
                                [card.id]: !prev[card.id],
                              }));
                            };

                            return (
                              <motion.div
                                key={card.id}
                                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                                className={`rounded-2xl border border-zinc-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900 shadow-2xs overflow-hidden transition-opacity ${
                                  card.undone ? 'opacity-55' : ''
                                }`}
                              >
                                <div
                                  onClick={subItemsList.length > 0 ? toggleExpand : undefined}
                                  className={`p-3 flex items-center justify-between gap-2.5 ${
                                    subItemsList.length > 0
                                      ? 'cursor-pointer hover:bg-zinc-50/70 dark:hover:bg-zinc-800/35 transition-colors'
                                      : ''
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div
                                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                        card.type === 'income'
                                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                                          : card.type === 'transfer'
                                          ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400'
                                          : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200'
                                      }`}
                                    >
                                      {isStacked ? (
                                        <Layers className="w-4 h-4" />
                                      ) : card.type === 'income' ? (
                                        <ArrowDownLeft className="w-4 h-4" />
                                      ) : card.type === 'transfer' ? (
                                        <ArrowRightLeft className="w-4 h-4" />
                                      ) : (
                                        <ArrowUpRight className="w-4 h-4" />
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                                          {card.note}
                                        </span>
                                        <span className="font-mono text-xs font-bold tabular-nums text-zinc-950 dark:text-white shrink-0">
                                          {card.type === 'income' ? '+' : card.type === 'expense' ? '-' : ''}
                                          {ledger.formatCurrency(card.amount, card.currency)}
                                        </span>
                                      </div>
                                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                                        <span>
                                          {card.undone
                                            ? isIt
                                              ? 'Annullato'
                                              : 'Reverted'
                                            : card.action === 'updated'
                                            ? isIt
                                              ? 'Aggiornato'
                                              : 'Updated'
                                            : card.action === 'transfer'
                                            ? `${card.accountName} → ${card.toAccountName}`
                                            : isIt
                                            ? 'Registrato'
                                            : 'Logged'}
                                          {card.action !== 'transfer' && ` · ${card.accountName}`}
                                        </span>
                                        {card.categoryName && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="text-zinc-700 dark:text-zinc-300 font-medium">
                                              {card.categoryName}
                                              {card.subcategoryName && (
                                                <span className="text-zinc-500 dark:text-zinc-400 font-normal">
                                                  {' › '}
                                                  {card.subcategoryName}
                                                </span>
                                              )}
                                            </span>
                                          </>
                                        )}
                                        {subCount > 0 && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            {subItemsList.length > 0 ? (
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  toggleExpand();
                                                }}
                                                aria-expanded={isExpanded}
                                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-semibold transition-colors cursor-pointer"
                                              >
                                                <span className="tabular-nums">
                                                  {subCount}{' '}
                                                  {isIt
                                                    ? subCount === 1
                                                      ? 'voce'
                                                      : 'voci'
                                                    : subCount === 1
                                                    ? 'item'
                                                    : 'items'}
                                                </span>
                                                <ChevronDown
                                                  className={`w-2.5 h-2.5 transition-transform duration-150 ${
                                                    isExpanded ? 'rotate-180' : ''
                                                  }`}
                                                />
                                              </button>
                                            ) : (
                                              <span className="tabular-nums">
                                                {subCount}{' '}
                                                {isIt
                                                  ? subCount === 1
                                                    ? 'voce'
                                                    : 'voci'
                                                  : subCount === 1
                                                  ? 'item'
                                                  : 'items'}
                                              </span>
                                            )}
                                          </>
                                        )}
                                        {card.locationName && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span
                                              className="inline-flex items-center gap-0.5 text-sky-700 dark:text-sky-400 font-medium max-w-[140px] truncate"
                                              title={card.locationAddress || card.locationName}
                                            >
                                              <MapPin className="w-2.5 h-2.5 shrink-0" />
                                              <span className="truncate">{card.locationName}</span>
                                            </span>
                                          </>
                                        )}
                                        <span aria-hidden="true">·</span>
                                        <span>{formatShortDate(card.date, ledger.language)}</span>
                                      </div>
                                    </div>
                                  </div>

                                  {!card.undone && (
                                    <div
                                      className="flex items-center gap-1 shrink-0"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleInspectActionCard(card.transactionId)}
                                        className="p-1.5 rounded-xl text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
                                        title={isIt ? 'Modifica movimento' : 'Edit movement'}
                                        aria-label={isIt ? 'Modifica movimento' : 'Edit movement'}
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleUndoActionCard(msg.id, card)}
                                        className="p-1.5 rounded-xl text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 active:scale-95 transition-all cursor-pointer"
                                        title={isIt ? 'Annulla modifica' : 'Undo change'}
                                        aria-label={isIt ? 'Annulla modifica' : 'Undo change'}
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <AnimatePresence initial={false}>
                                  {subItemsList.length > 0 && isExpanded && (
                                    <motion.div
                                      key="card-subitems-preview"
                                      initial={{ height: 0, opacity: 0 }}
                                      animate={{ height: 'auto', opacity: 1 }}
                                      exit={{ height: 0, opacity: 0 }}
                                      transition={ACCORDION_TRANSITION}
                                      className="overflow-hidden border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/35"
                                    >
                                      <div className="px-3 py-2 space-y-1.5">
                                        {subItemsList.map((sub, idx) => {
                                          const typeColor = getItemTypeColor(sub.itemType, idx);
                                          return (
                                            <div
                                              key={sub.id || `${card.id}-sub-${idx}`}
                                              className="flex items-start justify-between gap-2 text-[11.5px]"
                                            >
                                              <div className="flex items-start gap-2 min-w-0 flex-1">
                                                <span
                                                  className="w-2 h-2 rounded-full shrink-0 mt-1.5"
                                                  style={{
                                                    backgroundColor: sub.itemType ? typeColor : '#a1a1aa',
                                                  }}
                                                />
                                                <div className="min-w-0 flex-1">
                                                  <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                                                      {sub.name}
                                                    </span>
                                                    {sub.quantity && sub.quantity > 1 && (
                                                      <span className="font-mono text-[10.5px] font-bold px-1 py-0.2 rounded bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 tabular-nums shrink-0">
                                                        ×{sub.quantity}
                                                      </span>
                                                    )}
                                                  </div>
                                                  {(sub.itemType || sub.categoryName || sub.owedPersonName) && (
                                                    <div className="flex flex-wrap items-center gap-x-1.5 text-[10.5px] text-zinc-500 dark:text-zinc-400">
                                                      {sub.itemType && (
                                                        <span className="font-medium" style={{ color: typeColor }}>
                                                          {getLocalizedItemTypeLabel(sub.itemType, ledger.language)}
                                                        </span>
                                                      )}
                                                      {sub.categoryName && (
                                                        <span>
                                                          {sub.itemType && '· '}
                                                          {sub.categoryName}
                                                        </span>
                                                      )}
                                                      {sub.owedPersonName && (
                                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-amber-50/90 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border border-amber-200/90 dark:border-amber-800/60 font-semibold">
                                                          <Users className="w-2.5 h-2.5 text-amber-700 dark:text-amber-400 shrink-0" />
                                                          <span>{sub.owedPersonName}</span>
                                                        </span>
                                                      )}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums shrink-0">
                                                {ledger.formatCurrency(sub.amount, card.currency)}
                                              </span>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </motion.div>
                                  )}
                                </AnimatePresence>
                              </motion.div>
                            );
                          })}
                        </div>
                      )}

                      {/* Unboxed Metadata Footer */}
                      <div className="px-1 text-[10.5px] text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                        {isUser ? (
                          <span>
                            {msg.source === 'voice'
                              ? `${isIt ? 'Voce' : 'Voice'} · ${timeStr}`
                              : timeStr}
                          </span>
                        ) : (
                          <>
                            {metaLine && <span>{metaLine}</span>}
                            {metaLine && <span aria-hidden="true">·</span>}
                            <span>{timeStr}</span>
                          </>
                        )}
                      </div>
                    </motion.div>
                  );
                })
              )}

              {toolStatus && messages[messages.length - 1]?.text && (
                <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 px-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{toolStatus}</span>
                </div>
              )}
            </div>

            {/* Error Banner */}
            <AnimatePresence>
              {errorBanner && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  transition={{ duration: 0.16 }}
                  className="mx-4 mb-2 p-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-200 shrink-0"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span className="leading-snug break-words">{errorBanner}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {cooldownSeconds > 0 && (
                      <span className="font-mono text-[11px] tabular-nums px-1.5 text-amber-800 dark:text-amber-300">
                        {cooldownSeconds}s
                      </span>
                    )}
                    {lastFailedTurn && cooldownSeconds === 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          void sendMessage(lastFailedTurn.text, lastFailedTurn.images, {
                            sendImageOnce: lastFailedTurn.sendImageOnce,
                          })
                        }
                        className="px-2.5 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-semibold text-[11px] transition-all cursor-pointer"
                      >
                        {isIt ? 'Riprova' : 'Retry'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setErrorBanner(null)}
                      className="p-1 rounded-xl hover:bg-amber-200/60 dark:hover:bg-amber-900/50 transition-colors cursor-pointer"
                      aria-label={isIt ? 'Chiudi errore' : 'Dismiss error'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Low-Confidence Image Resend Fallback After Send (Credit Warning) */}
            <AnimatePresence>
              {lowConfidenceTurn && pendingImages.length === 0 && !isSending && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  transition={{ duration: 0.16 }}
                  className="mx-4 mb-2 px-3 py-2.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between gap-2.5 text-xs shrink-0"
                >
                  <div className="min-w-0 space-y-0.5">
                    <span className="block font-medium text-amber-950 dark:text-amber-100">
                      {isIt
                        ? 'La foto non era del tutto leggibile. Vuoi inviare la foto direttamente all’IA?'
                        : 'The photo was not fully clear. Send the photo directly to the AI?'}
                    </span>
                    <span className="block text-[10.5px] text-amber-800/90 dark:text-amber-300/90">
                      {isIt
                        ? 'Attenzione: inviare la foto usa più crediti IA giornalieri.'
                        : 'Heads up: sending the photo uses more of your daily AI credits.'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={cooldownSeconds > 0}
                      onClick={() =>
                        void sendMessage(lowConfidenceTurn.text, lowConfidenceTurn.images, {
                          sendImageOnce: true,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold text-[11px] hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40 transition-all cursor-pointer whitespace-nowrap"
                    >
                      {isIt ? 'Invia foto' : 'Send photo'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLowConfidenceTurn(null)}
                      className="p-1 rounded-lg text-amber-700/70 dark:text-amber-300/70 hover:text-amber-950 dark:hover:text-amber-100 cursor-pointer"
                      aria-label={isIt ? 'Chiudi opzione foto' : 'Dismiss photo option'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Pending Image Thumbnails (Silent background prep; credit warning shown only if unreadable) */}
            <AnimatePresence>
              {(pendingImages.length > 0 || isPreparingImages) && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="px-3.5 pt-2.5 pb-1.5 border-t border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shrink-0 space-y-2"
                >
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {pendingImages.map((img) => (
                      <motion.div
                        key={img.id}
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                        className="relative shrink-0 group"
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.name}
                          className="w-14 h-14 object-cover rounded-2xl border border-zinc-200 dark:border-zinc-700"
                        />
                        {img.ocrStatus === 'scanning' && (
                          <div className="absolute inset-0 rounded-2xl bg-zinc-950/55 flex items-center justify-center">
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPendingImages((prev) => prev.filter((p) => p.id !== img.id))
                          }
                          aria-label={isIt ? `Rimuovi ${img.name}` : `Remove ${img.name}`}
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shadow-sm hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </motion.div>
                    ))}
                    {isPreparingImages && (
                      <div className="w-14 h-14 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <Loader2 className="w-4 h-4 animate-spin text-zinc-500" />
                      </div>
                    )}
                  </div>

                  {pendingImages.some((img) => img.ocrStatus === 'scanning') ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      <span>
                        {isIt ? 'Preparazione foto…' : 'Preparing photo…'}
                      </span>
                    </div>
                  ) : pendingImages.some(
                      (img) =>
                        img.ocr?.isLowQuality ||
                        img.ocrStatus === 'error' ||
                        (img.ocrStatus === 'done' && !img.ocr?.text?.trim())
                    ) ? (
                    <div className="flex items-center justify-between gap-2.5 text-[11px] bg-amber-50/80 dark:bg-amber-950/35 px-2.5 py-2 rounded-xl border border-amber-200/80 dark:border-amber-800/60">
                      <div className="min-w-0">
                        <span className="block font-medium text-amber-950 dark:text-amber-100">
                          {isIt
                            ? 'Foto difficile da leggere. Vuoi inviarla direttamente all’IA?'
                            : 'Photo is hard to read. Send the photo directly to the AI?'}
                        </span>
                        <span className="block text-[10px] text-amber-800/90 dark:text-amber-300/90">
                          {isIt
                            ? 'Usa più crediti IA giornalieri.'
                            : 'Uses more of your daily AI credits.'}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isSending || cooldownSeconds > 0}
                        onClick={() =>
                          void sendMessage(undefined, pendingImages, { sendImageOnce: true })
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40 transition-all cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {isIt ? 'Invia foto' : 'Send photo'}
                      </button>
                    </div>
                  ) : null}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Hidden File Input for Image OCR */}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFileInputChange}
              className="hidden"
            />

            {/* Composer */}
            <div className="p-3 border-t border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0">
              {isVoiceActive ? (
                <div className="flex items-center justify-between gap-2 bg-zinc-100/90 dark:bg-zinc-800/80 rounded-2xl p-1.5 pl-3 border border-emerald-500/40 dark:border-emerald-400/35 min-h-[56px]">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="flex items-end gap-0.5 h-4 shrink-0" aria-hidden="true">
                      {[0.4, 0.85, 0.6, 1, 0.5].map((scale, idx) => {
                        const heightPx =
                          voiceState === 'speaking'
                            ? 10 + (idx % 2) * 5
                            : Math.max(3, Math.round(3 + micLevel * 13 * scale));
                        return (
                          <span
                            key={idx}
                            style={{ height: `${heightPx}px` }}
                            className={`w-1 rounded-full transition-all duration-75 ${
                              voiceState === 'speaking'
                                ? 'bg-indigo-600 dark:bg-indigo-400'
                                : isMuted
                                ? 'bg-zinc-300 dark:bg-zinc-600'
                                : 'bg-emerald-600 dark:bg-emerald-400'
                            }`}
                          />
                        );
                      })}
                    </div>
                    <div className="min-w-0 flex items-center gap-1.5 text-xs">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {voiceState === 'connecting'
                          ? isIt
                            ? 'Connessione…'
                            : 'Connecting…'
                          : voiceState === 'speaking'
                          ? isIt
                            ? 'Assistente parla'
                            : 'Speaking'
                          : isMuted
                          ? isIt
                            ? 'Muto'
                            : 'Muted'
                          : isIt
                          ? 'In ascolto'
                          : 'Listening'}
                      </span>
                      <span aria-hidden="true" className="text-zinc-400">
                        ·
                      </span>
                      <span className="font-mono text-[11px] tabular-nums font-semibold text-zinc-600 dark:text-zinc-300 shrink-0">
                        {formatElapsedClock(voiceSecondsElapsed)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={
                        isMuted
                          ? isIt
                            ? 'Riattiva microfono'
                            : 'Unmute microphone'
                          : isIt
                          ? 'Silenzia microfono'
                          : 'Mute microphone'
                      }
                      title={
                        isMuted
                          ? isIt
                            ? 'Riattiva microfono'
                            : 'Unmute microphone'
                          : isIt
                          ? 'Silenzia microfono'
                          : 'Mute microphone'
                      }
                      className={`min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center transition-all active:scale-95 cursor-pointer border ${
                        isMuted
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-700'
                      }`}
                    >
                      {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={stopSession}
                      aria-label={isIt ? 'Termina modalità vocale' : 'End voice mode'}
                      title={isIt ? 'Termina modalità vocale' : 'End voice mode'}
                      className="min-h-[42px] min-w-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95 flex items-center justify-center shrink-0 transition-all cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-end gap-1.5 bg-zinc-100/90 dark:bg-zinc-800/80 rounded-2xl p-1.5 border border-zinc-200/60 dark:border-zinc-700/60">
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={isSending || pendingImages.length >= MAX_IMAGES_PER_MESSAGE}
                    aria-label={isIt ? 'Scansiona scontrino o lista' : 'Scan receipt or list'}
                    title={
                      isIt
                        ? 'Scansiona scontrino o lista spese'
                        : 'Scan receipt or expense list'
                    }
                    className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 border border-zinc-200/80 dark:border-zinc-700"
                  >
                    <ScanLine className="w-4 h-4" />
                  </button>

                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onPaste={handleComposerPaste}
                    placeholder={
                      cooldownSeconds > 0
                        ? isIt
                          ? `Attendi ${cooldownSeconds}s…`
                          : `Wait ${cooldownSeconds}s…`
                        : isTranscribing
                        ? isIt
                          ? 'Trascrizione…'
                          : 'Transcribing…'
                        : isDictating
                        ? isIt
                          ? 'In ascolto…'
                          : 'Listening…'
                        : pendingImages.length > 0
                        ? isIt
                          ? 'Aggiungi nota…'
                          : 'Add note…'
                        : isIt
                        ? 'Chiedi o incolla…'
                        : 'Ask or paste…'
                    }
                    className="flex-1 bg-transparent px-1.5 py-2.5 text-[13.5px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none resize-none max-h-[120px] min-w-0"
                  />

                  <button
                    type="button"
                    onClick={toggleDictation}
                    disabled={isSending || isTranscribing || cooldownSeconds > 0}
                    aria-label={
                      isDictating
                        ? isIt
                          ? 'Ferma dettatura'
                          : 'Stop dictation'
                        : isIt
                        ? 'Detta messaggio'
                        : 'Dictate message'
                    }
                    title={
                      isDictating
                        ? isIt
                          ? 'Ferma dettatura'
                          : 'Stop dictation'
                        : isIt
                        ? 'Detta messaggio'
                        : 'Dictate message'
                    }
                    className={`min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isDictating
                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                        : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 border border-zinc-200/80 dark:border-zinc-700'
                    }`}
                  >
                    {isTranscribing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>

                  {inputText.trim().length > 0 ||
                  pendingImages.length > 0 ||
                  isSending ||
                  cooldownSeconds > 0 ? (
                    <button
                      type="button"
                      disabled={
                        isSending ||
                        cooldownSeconds > 0 ||
                        pendingImages.some((img) => img.ocrStatus === 'scanning')
                      }
                      onClick={() => void sendMessage()}
                      aria-label={isIt ? 'Invia messaggio' : 'Send message'}
                      title={
                        cooldownSeconds > 0
                          ? isIt
                            ? `Disponibile tra ${cooldownSeconds}s`
                            : `Available in ${cooldownSeconds}s`
                          : isIt
                          ? 'Invia messaggio'
                          : 'Send message'
                      }
                      className="min-h-[42px] min-w-[42px] rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 disabled:opacity-40 hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95 flex items-center justify-center shrink-0 transition-all cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isSending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : cooldownSeconds > 0 ? (
                        <span className="font-mono text-[11px] tabular-nums font-bold">
                          {cooldownSeconds}
                        </span>
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      aria-label={
                        isIt
                          ? 'Avvia modalità vocale'
                          : 'Start voice mode'
                      }
                      title={
                        isIt
                          ? 'Modalità vocale live'
                          : 'Live voice mode'
                      }
                      className="min-h-[42px] min-w-[42px] rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95 flex items-center justify-center shrink-0 transition-all cursor-pointer"
                    >
                      <AudioLines className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      {triggerButton}
      {typeof document !== 'undefined' ? createPortal(drawerContent, document.body) : drawerContent}
      <TransactionEditModal
        isOpen={!!editingTx}
        onClose={() => setEditingTx(null)}
        transaction={editingTx}
        zIndexClass="z-[110]"
      />
    </>
  );
};
