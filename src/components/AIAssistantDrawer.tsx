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
  ImagePlus,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { useLiveVoice } from '../hooks/useLiveVoice';
import { useAISettings } from '../hooks/useAISettings';
import {
  runChatTurnWithTools,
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
import { formatShortDate, formatTime24 } from '../utils/format';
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

const MAX_IMAGES_PER_MESSAGE = 4;

const STARTER_PROMPTS = [
  'How much have I spent this month?',
  'Who owes me money right now?',
  'Log €14,50 lunch on my default card',
  'Analyze my spending velocity and categories',
];

const MODE_OPTIONS: { id: RoutingMode; label: string; title: string }[] = [
  { id: 'auto', label: 'Auto', title: 'Automatically picks Fast, Standard, or Deep per task' },
  { id: 'fast', label: 'Fast', title: 'gemini-3.1-flash-lite for instant lookups' },
  { id: 'standard', label: 'Standard', title: 'gemini-4-hydrogen for balanced Q&A and logging' },
  { id: 'deep', label: 'Deep', title: 'gemini-4-hydrogen (XHIGH) for deep spending audits' },
];

function formatTierMeta(tier?: ResolvedTier | 'live', modelLabel?: string): string {
  if (tier === 'live') return 'Voice · gemini-3.8-live';
  if (tier === 'fast') return `Fast · ${modelLabel || 'gemini-3.1-flash-lite'}`;
  if (tier === 'deep') return `Deep · ${modelLabel || 'gemini-4-hydrogen'}`;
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
}

export const AIAssistantDrawer: React.FC<AIAssistantDrawerProps> = ({ hideTrigger = false }) => {
  const ledger = useLedger();
  const { isTouchDevice } = useDeviceInput();
  const { assistantEnabled, showAdvancedSelector } = useAISettings();

  const sessionStorageKey = useMemo(
    () => `skei_ai_session_v1_${ledger.currentUser?.uid || 'guest'}`,
    [ledger.currentUser?.uid]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<RoutingMode>('auto');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [geminiContents, setGeminiContents] = useState<GeminiContentPayload[]>([]);
  const [inputText, setInputText] = useState('');
  const [pendingImages, setPendingImages] = useState<PreparedImageAttachment[]>([]);
  const [isPreparingImages, setIsPreparingImages] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastFailedTurn, setLastFailedTurn] = useState<{
    text: string;
    images: PreparedImageAttachment[];
  } | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeVoiceUserMsgIdRef = useRef<string | null>(null);
  const activeVoiceAssistantMsgIdRef = useRef<string | null>(null);

  // Reset mode back to automatic whenever advanced selector is turned off in Settings
  useEffect(() => {
    if (!showAdvancedSelector) {
      setMode('auto');
    }
  }, [showAdvancedSelector]);

  // Hydrate session-only history when user scope resolves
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
        setGeminiContents(parsed.contents);
      }
      if (
        showAdvancedSelector &&
        (parsed.mode === 'auto' ||
          parsed.mode === 'fast' ||
          parsed.mode === 'standard' ||
          parsed.mode === 'deep')
      ) {
        setMode(parsed.mode);
      }
    } catch {
      // Ignore corrupt session storage
    }
  }, [sessionStorageKey, showAdvancedSelector]);

  // Persist current session state safely to sessionStorage
  useEffect(() => {
    try {
      const cleanMessages = messages.map((m) => ({
        ...m,
        status: m.status === 'streaming' ? ('complete' as const) : m.status,
        // Keep light image metadata without bloating sessionStorage
        images: m.images?.map((img) => ({ id: img.id, name: img.name, previewUrl: '' })),
      }));
      const cleanContents: GeminiContentPayload[] = geminiContents.map((c) => ({
        ...c,
        parts: c.parts.map((p) =>
          p.inlineData
            ? { text: '[Attached receipt or list image]' }
            : p
        ),
      }));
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
      people: ledger.people,
      tags: ledger.tags,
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
      transferFunds: ledger.transferFunds,
    }),
    [
      ledger.accounts,
      ledger.categoryGroups,
      ledger.transactions,
      ledger.people,
      ledger.tags,
      ledger.calculatedBalances,
      ledger.totalNetWorth,
      ledger.mainCurrency,
      ledger.personDebtSummaries,
      ledger.totalPendingOwed,
      ledger.monthStats,
      ledger.categoryGroupStats,
      ledger.formatCurrency,
      ledger.addTransaction,
      ledger.updateTransaction,
      ledger.transferFunds,
    ]
  );

  // Voice transcript handlers appending into the same scrollable thread
  const handleVoiceInputTranscript = useCallback((chunk: string, isFinal: boolean) => {
    if (chunk) {
      if (!activeVoiceUserMsgIdRef.current) {
        const id = `msg-v-u-${Date.now()}`;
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
        const id = `msg-v-a-${Date.now()}`;
        activeVoiceAssistantMsgIdRef.current = id;
        setMessages((prev) => [
          ...prev,
          {
            id,
            role: 'assistant',
            text: chunk,
            source: 'voice',
            tier: 'live',
            modelLabel: 'gemini-3.8-live',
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
      const id = `msg-v-a-${Date.now()}`;
      activeVoiceAssistantMsgIdRef.current = id;
      setMessages((prev) => [
        ...prev,
        {
          id,
          role: 'assistant',
          text: '',
          source: 'voice',
          tier: 'live',
          modelLabel: 'gemini-3.8-live',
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
  });

  const isVoiceActive =
    voiceState === 'connecting' || voiceState === 'listening' || voiceState === 'speaking';

  // If assistant is turned off in Settings, cleanly stop active voice and close drawer
  useEffect(() => {
    if (!assistantEnabled) {
      if (isVoiceActive) {
        stopSession();
      }
      setIsOpen(false);
    }
  }, [assistantEnabled, isVoiceActive, stopSession]);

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
      if (e.key === 'Escape' && !editingTx) {
        if (isVoiceActive) {
          stopSession();
        }
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, editingTx, isVoiceActive, stopSession]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [inputText]);

  const handleCloseDrawer = () => {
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
    if (isVoiceActive) {
      stopSession();
    }
    setMessages([]);
    setGeminiContents([]);
    setPendingImages([]);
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

  const handleAddFiles = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return;

    const remainingSlots = Math.max(0, MAX_IMAGES_PER_MESSAGE - pendingImages.length);
    if (remainingSlots === 0) {
      setErrorBanner(`You can attach up to ${MAX_IMAGES_PER_MESSAGE} images per message.`);
      return;
    }

    setErrorBanner(null);
    setIsPreparingImages(true);
    try {
      const prepared = await Promise.all(
        imageFiles.slice(0, remainingSlots).map((f) => prepareImageAttachment(f))
      );
      setPendingImages((prev) => [...prev, ...prepared].slice(0, MAX_IMAGES_PER_MESSAGE));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not attach image.');
    } finally {
      setIsPreparingImages(false);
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
    overrideImages?: PreparedImageAttachment[]
  ) => {
    const attached = overrideImages ?? pendingImages;
    const rawText = (overrideText ?? inputText).trim();
    const effectiveText =
      rawText ||
      (attached.length > 0
        ? 'Extract the items, date, currency, and total from this image and let me know or log it if clear.'
        : '');

    if ((!rawText && attached.length === 0) || isSending) return;

    if (isVoiceActive) {
      stopSession();
    }

    setErrorBanner(null);
    setLastFailedTurn(null);
    if (!overrideText) {
      setInputText('');
    }
    if (!overrideImages) {
      setPendingImages([]);
    }

    const userMsgId = `msg-u-${Date.now()}`;
    const assistantMsgId = `msg-a-${Date.now() + 1}`;
    const nowIso = new Date().toISOString();

    const userMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      text: rawText || (attached.length === 1 ? 'Scan this receipt / list' : `Scan ${attached.length} images`),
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
    setToolStatus(attached.length > 0 ? 'Reading image…' : null);

    const userParts: GeminiPartPayload[] = [
      ...attached.map((img) => ({
        inlineData: {
          mimeType: img.mimeType,
          data: img.base64Data,
        },
      })),
      { text: effectiveText },
    ];

    const nextContents: GeminiContentPayload[] = [
      ...geminiContents,
      { role: 'user', parts: userParts },
    ];

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const effectiveMode: RoutingMode = showAdvancedSelector ? mode : 'auto';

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

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== assistantMsgId) return m;
          const finalText = m.text.trim()
            ? m.text
            : m.actionCards && m.actionCards.length > 0
            ? 'Done.'
            : 'No response generated.';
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

      setMessages((latest) => {
        const finalMsg = latest.find((m) => m.id === assistantMsgId);
        const assistantText = finalMsg?.text || '';
        setGeminiContents([
          ...finalContents,
          ...(assistantText ? [{ role: 'model' as const, parts: [{ text: assistantText }] }] : []),
        ]);
        return latest;
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
      } else {
        const errMsg = err instanceof Error ? err.message : 'Unable to reach Gemini right now.';
        setErrorBanner(errMsg);
        setLastFailedTurn({ text: rawText, images: attached });
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantMsgId && !m.text.trim() && !m.actionCards?.length))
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
    } else {
      void startSession();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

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
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 12 }}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
          onClick={() => setIsOpen(true)}
          aria-label="Open Skei Assistant"
          title="Open Skei AI Assistant"
          className={`fixed z-40 flex items-center justify-center gap-2 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 shadow-lg border border-zinc-800/40 dark:border-zinc-300/40 cursor-pointer ${
            isTouchDevice
              ? 'bottom-[calc(env(safe-area-inset-bottom,0px)+5.75rem)] right-4 w-12 h-12 rounded-2xl'
              : 'bottom-6 right-6 h-12 px-4 rounded-2xl'
          }`}
        >
          <MessageSquare className="w-5 h-5 shrink-0" />
          {!isTouchDevice && <span className="text-xs font-semibold whitespace-nowrap">Assistant</span>}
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
                : 'fixed top-4 right-4 bottom-4 w-[420px] max-w-[calc(100vw-2rem)] rounded-3xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl flex flex-col overflow-hidden pointer-events-auto'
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
                    <ImagePlus className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-bold text-zinc-950 dark:text-white">
                    Drop receipt or expense list
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    Release to extract amounts, dates, and categories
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
                      Skei Assistant
                    </h2>
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      <span>Session memory</span>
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
                      title="Clear session conversation"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCloseDrawer}
                    className="min-h-[40px] min-w-[40px] rounded-xl text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 flex items-center justify-center transition-all cursor-pointer"
                    aria-label="Close Assistant"
                    title="Close"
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
                      {MODE_OPTIONS.map((opt) => {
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

            {/* Active Live Voice Status Bar */}
            <AnimatePresence initial={false}>
              {isVoiceActive && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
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
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 block truncate">
                        {voiceState === 'connecting'
                          ? 'Connecting live voice…'
                          : voiceState === 'speaking'
                          ? 'Assistant speaking'
                          : isMuted
                          ? 'Microphone muted'
                          : 'Listening'}
                      </span>
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block truncate">
                        gemini-3.8-live · Speak naturally
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={toggleMute}
                      className={`min-h-[36px] min-w-[36px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border transition-all active:scale-95 cursor-pointer ${
                        isMuted
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                      title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    >
                      {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{isMuted ? 'Muted' : 'Mute'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopSession}
                      className="min-h-[36px] px-2.5 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95 flex items-center gap-1 transition-all cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>End</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Scrollable Thread */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto px-4 py-4 space-y-4 overscroll-contain"
            >
              {messages.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full flex flex-col justify-center py-6 space-y-5"
                >
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-zinc-950 dark:text-white tracking-tight">
                      Ask, scan a receipt, or log by voice
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      Query balances, upload a receipt or expense list photo for OCR, or tap Voice to talk in real time.
                    </p>
                  </div>

                  <div className="space-y-2">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="w-full text-left px-3.5 py-2.5 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-[0.99] text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-all cursor-pointer min-h-[44px] flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{prompt}</span>
                        <span className="text-zinc-400 shrink-0">→</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="w-full text-left px-3.5 py-2.5 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 active:scale-[0.99] text-xs font-semibold text-zinc-900 dark:text-zinc-100 transition-all cursor-pointer min-h-[44px] flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <ImagePlus className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                        <span>Scan receipt or expense list photo</span>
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
                    ? formatTierMeta(msg.tier, msg.modelLabel)
                    : !isUser && msg.source === 'voice'
                    ? 'Voice'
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
                                <ImagePlus className="w-3.5 h-3.5 shrink-0" />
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
                              <span>{toolStatus || 'Thinking…'}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Ledger Action Cards */}
                      {msg.actionCards && msg.actionCards.length > 0 && (
                        <div className="w-full max-w-[92%] space-y-1.5">
                          {msg.actionCards.map((card) => (
                            <motion.div
                              key={card.id}
                              initial={{ opacity: 0, y: 6, scale: 0.98 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                              className={`p-3 rounded-2xl border border-zinc-200/90 dark:border-zinc-700/80 bg-white dark:bg-zinc-900 shadow-2xs flex items-center justify-between gap-2.5 transition-opacity ${
                                card.undone ? 'opacity-55' : ''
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
                                  {card.type === 'income' ? (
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
                                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                                    {card.undone
                                      ? 'Reverted'
                                      : card.action === 'updated'
                                      ? 'Updated'
                                      : card.action === 'transfer'
                                      ? `${card.accountName} → ${card.toAccountName}`
                                      : 'Logged'}
                                    {card.action !== 'transfer' && ` · ${card.accountName}`}
                                    {card.categoryName && ` · ${card.categoryName}`}
                                    {` · ${formatShortDate(card.date)}`}
                                  </div>
                                </div>
                              </div>

                              {!card.undone && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleInspectActionCard(card.transactionId)}
                                    className="p-1.5 rounded-xl text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
                                    title="Edit movement"
                                    aria-label="Edit movement"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUndoActionCard(msg.id, card)}
                                    className="p-1.5 rounded-xl text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 active:scale-95 transition-all cursor-pointer"
                                    title="Undo change"
                                    aria-label="Undo change"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </motion.div>
                          ))}
                        </div>
                      )}

                      {/* Unboxed Metadata Footer */}
                      <div className="px-1 text-[10.5px] text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                        {isUser ? (
                          <span>{msg.source === 'voice' ? `Voice · ${timeStr}` : timeStr}</span>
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
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="truncate">{errorBanner}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {lastFailedTurn && (
                      <button
                        type="button"
                        onClick={() => void sendMessage(lastFailedTurn.text, lastFailedTurn.images)}
                        className="px-2.5 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-semibold text-[11px] transition-all cursor-pointer"
                      >
                        Retry
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setErrorBanner(null)}
                      className="p-1 rounded-xl hover:bg-amber-200/60 dark:hover:bg-amber-900/50 transition-colors cursor-pointer"
                      aria-label="Dismiss error"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Pending Image OCR Thumbnails */}
            <AnimatePresence>
              {(pendingImages.length > 0 || isPreparingImages) && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="px-3.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shrink-0"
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
                        <button
                          type="button"
                          onClick={() =>
                            setPendingImages((prev) => prev.filter((p) => p.id !== img.id))
                          }
                          aria-label={`Remove ${img.name}`}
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
              <div className="flex items-end gap-1.5 bg-zinc-100/90 dark:bg-zinc-800/80 rounded-2xl p-1.5 border border-zinc-200/60 dark:border-zinc-700/60">
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  aria-label={isVoiceActive ? 'Stop live voice' : 'Start live voice conversation'}
                  title={isVoiceActive ? 'Stop live voice' : 'Talk with gemini-3.8-live'}
                  className={`min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer ${
                    isVoiceActive
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 border border-zinc-200/80 dark:border-zinc-700'
                  }`}
                >
                  {isVoiceActive ? (
                    <AudioLines className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={isSending || pendingImages.length >= MAX_IMAGES_PER_MESSAGE}
                  aria-label="Import receipt or list image"
                  title="Import receipt or expense list photo"
                  className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 border border-zinc-200/80 dark:border-zinc-700"
                >
                  <ImagePlus className="w-4 h-4" />
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={handleComposerPaste}
                  placeholder={
                    isVoiceActive
                      ? 'Voice active, or type to switch…'
                      : pendingImages.length > 0
                      ? 'Add instructions (e.g. log to Revolut)…'
                      : 'Ask, paste a receipt, or log…'
                  }
                  className="flex-1 bg-transparent px-1.5 py-2.5 text-[13.5px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none resize-none max-h-[120px] min-w-0"
                />

                <button
                  type="button"
                  disabled={isSending || (!inputText.trim() && pendingImages.length === 0)}
                  onClick={() => void sendMessage()}
                  aria-label="Send message"
                  className="min-h-[42px] min-w-[42px] rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 disabled:opacity-40 hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95 flex items-center justify-center shrink-0 transition-all cursor-pointer disabled:cursor-not-allowed"
                >
                  {isSending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </div>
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
      />
    </>
  );
};
