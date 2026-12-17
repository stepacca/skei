import { refreshAuthToken } from '../lib/firebase';
import { publishAIUsageUpdate, type AIUsageSnapshot } from '../hooks/useAIUsage';
import {
  buildLedgerContextSnapshot,
  executeLedgerToolCall,
  type AIActionCard,
  type LedgerToolBridge,
} from '../utils/ledgerTools';

export type RoutingMode = 'auto' | 'fast' | 'standard' | 'deep';
export type ResolvedTier = 'fast' | 'standard' | 'deep';

export class AIRequestError extends Error {
  code?: string;
  status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'AIRequestError';
    this.code = code;
    this.status = status;
  }
}

export interface GeminiPartPayload {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  functionCall?: {
    id?: string;
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, unknown>;
  };
  thought?: boolean;
  thoughtSignature?: string;
  [key: string]: unknown;
}

export interface GeminiContentPayload {
  role: 'user' | 'model';
  parts: GeminiPartPayload[];
}

export interface ChatTurnCallbacks {
  onMeta?: (meta: { model: string; tier: ResolvedTier }) => void;
  onDelta: (textChunk: string) => void;
  onToolStatus?: (statusLabel: string) => void;
  onActionCard?: (card: AIActionCard) => void;
  onUsage?: (usage: AIUsageSnapshot) => void;
}

const TOOL_LABELS: Record<string, string> = {
  query_ledger_summary: 'Checking balances & monthly summary…',
  search_transactions: 'Searching recent movements…',
  get_debt_summary: 'Reviewing open debts…',
  log_transaction: 'Logging movement…',
  update_transaction: 'Updating movement…',
  delete_transaction: 'Deleting movement…',
  create_transfer: 'Recording account transfer…',
  manage_category: 'Updating categories…',
  manage_person: 'Updating people & debts…',
  manage_tag: 'Updating tags…',
  manage_account: 'Updating accounts…',
  manage_recurring: 'Updating recurring movements…',
  update_app_settings: 'Updating settings…',
  query_item_spending: 'Analyzing itemized spending…',
};

export function stripImagesFromContents(
  contents: GeminiContentPayload[]
): GeminiContentPayload[] {
  return contents.map((c) => {
    const hasInline = c.parts.some((p) => Boolean(p.inlineData));
    if (!hasInline) return c;
    const filteredParts = c.parts.filter((p) => !p.inlineData);
    return {
      ...c,
      parts:
        filteredParts.length > 0
          ? filteredParts
          : [{ text: '[Image attached for single turn]' }],
    };
  });
}

async function fetchChatResponse(
  params: {
    contents: GeminiContentPayload[];
    mode: RoutingMode;
    fixedTier?: ResolvedTier;
    ledgerContext: string;
    signal?: AbortSignal;
  },
  forceRefreshToken = false
): Promise<{ res: Response; hadToken: boolean }> {
  const token = await refreshAuthToken(forceRefreshToken).catch(() => null);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      contents: params.contents,
      mode: params.mode,
      fixedTier: params.fixedTier,
      ledgerContext: params.ledgerContext,
    }),
  });

  return { res, hadToken: Boolean(token) };
}

async function runSingleStreamRequest(params: {
  contents: GeminiContentPayload[];
  mode: RoutingMode;
  fixedTier?: ResolvedTier;
  ledgerContext: string;
  signal?: AbortSignal;
  onMeta?: (meta: { model: string; tier: ResolvedTier }) => void;
  onDelta: (textChunk: string) => void;
  onUsage?: (usage: AIUsageSnapshot) => void;
}): Promise<{
  toolCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
  modelContent?: GeminiContentPayload;
  resolvedMeta?: { model: string; tier: ResolvedTier };
}> {
  let { res, hadToken } = await fetchChatResponse(params, false);
  if (res.status === 401 && hadToken) {
    ({ res } = await fetchChatResponse(params, true));
  }

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    let errMessage = errText;
    try {
      const parsed = JSON.parse(errText) as { error?: string; message?: string };
      errMessage = parsed.error || parsed.message || errText;
    } catch {
      // Keep raw text when response is not JSON
    }
    throw new AIRequestError(
      errMessage || `Request failed with status ${res.status}`,
      res.status === 429 ? 'RESOURCE_EXHAUSTED' : undefined,
      res.status
    );
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let resolvedMeta: { model: string; tier: ResolvedTier } | undefined;
  let pendingToolCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }> = [];
  let modelContent: GeminiContentPayload | undefined;

  const processBlock = (block: string) => {
    const dataLines = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim());

    if (dataLines.length === 0) return;
    const jsonStr = dataLines.join('\n');

    let event: {
      type?: string;
      model?: string;
      tier?: ResolvedTier;
      text?: string;
      code?: string;
      calls?: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
      modelContent?: GeminiContentPayload;
      usage?: AIUsageSnapshot;
      message?: string;
    };
    try {
      event = JSON.parse(jsonStr);
    } catch {
      return;
    }

    if (event.type === 'meta' && event.model && event.tier) {
      resolvedMeta = { model: event.model, tier: event.tier };
      params.onMeta?.(resolvedMeta);
    } else if (event.type === 'delta' && typeof event.text === 'string') {
      params.onDelta(event.text);
    } else if (event.type === 'tool_calls' && Array.isArray(event.calls)) {
      pendingToolCalls = event.calls;
      modelContent = event.modelContent;
    } else if (event.type === 'usage' && event.usage) {
      publishAIUsageUpdate(event.usage);
      params.onUsage?.(event.usage);
    } else if (event.type === 'error') {
      throw new AIRequestError(
        event.message || 'AI assistant error',
        event.code,
        event.code === 'RESOURCE_EXHAUSTED' ? 429 : undefined
      );
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const block of buffer.split(/\r?\n\r?\n/)) {
          if (block.trim()) processBlock(block);
        }
      }
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n\r?\n/);
    buffer = lines.pop() ?? '';

    for (const block of lines) {
      processBlock(block);
    }
  }

  return {
    toolCalls: pendingToolCalls,
    modelContent,
    resolvedMeta,
  };
}

export async function runChatTurnWithTools(params: {
  initialContents: GeminiContentPayload[];
  mode: RoutingMode;
  ledger: LedgerToolBridge;
  signal?: AbortSignal;
  callbacks: ChatTurnCallbacks;
}): Promise<{
  finalContents: GeminiContentPayload[];
  resolvedMeta?: { model: string; tier: ResolvedTier };
}> {
  let workingContents = [...params.initialContents];
  let resolvedMeta: { model: string; tier: ResolvedTier } | undefined;
  let fixedTier: ResolvedTier | undefined;

  for (let round = 0; round < 5; round++) {
    const ledgerContext = buildLedgerContextSnapshot(params.ledger);

    const result = await runSingleStreamRequest({
      contents: workingContents,
      mode: params.mode,
      fixedTier,
      ledgerContext,
      signal: params.signal,
      onMeta: (meta) => {
        resolvedMeta = meta;
        fixedTier = meta.tier;
        params.callbacks.onMeta?.(meta);
      },
      onDelta: params.callbacks.onDelta,
      onUsage: params.callbacks.onUsage,
    });

    // Never keep inline images past the initial request round
    workingContents = stripImagesFromContents(workingContents);

    if (result.toolCalls.length === 0 || !result.modelContent) {
      break;
    }

    workingContents = [...workingContents, result.modelContent];
    const responseParts: GeminiPartPayload[] = [];

    for (const call of result.toolCalls) {
      params.callbacks.onToolStatus?.(TOOL_LABELS[call.name] || `Running ${call.name}…`);
      const executed = await executeLedgerToolCall(call, params.ledger);
      if (executed.actionCard) {
        params.callbacks.onActionCard?.(executed.actionCard);
      }
      responseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: executed.response,
        },
      });
    }

    workingContents = [
      ...workingContents,
      {
        role: 'user',
        parts: responseParts,
      },
    ];
  }

  return {
    finalContents: stripImagesFromContents(workingContents),
    resolvedMeta,
  };
}

export interface BalanceDetectivePayloadInput {
  mainCurrency: string;
  todayDate: string;
  windowDays: number;
  windowReason: string;
  accounts: Array<{
    id: string;
    name: string;
    type: string;
    skeiBalance: number;
    actualBalance?: number | null;
    discrepancy?: number | null;
    lastReconciledAt?: string | null;
  }>;
  recentTransactions: Array<{
    id: string;
    date: string;
    type: string;
    amount: number;
    accountId: string;
    toAccountId?: string;
    note: string;
    categoryName?: string;
    isRateUnconfirmed?: boolean;
    originalCurrency?: string;
    originalAmount?: number;
    receivedAmount?: number;
    owedByPersonName?: string;
    owedAmount?: number;
    isSettled?: boolean;
    recurringRuleId?: string;
    varianceTag?: string;
  }>;
  activeRecurring: Array<{
    id: string;
    type: string;
    amount: number;
    accountId: string;
    toAccountId?: string;
    note: string;
    frequency: string;
    nextDueDate: string;
    lastGeneratedDate?: string;
  }>;
}

export interface BalanceDetectiveFinding {
  kind: 'discrepancy' | 'unusual';
  severity: 'high' | 'medium' | 'low';
  title: string;
  explanation: string;
  accountId?: string;
  transactionIds?: string[];
  suggestedAction?:
    | 'edit_transaction'
    | 'create_transfer'
    | 'move_tx_account'
    | 'delete_duplicate'
    | 'info';
  suggestedTransfer?: {
    fromAccountId: string;
    toAccountId: string;
    amount: number;
  };
  suggestedMove?: {
    transactionId: string;
    toAccountId: string;
  };
}

export interface BalanceDetectiveResult {
  summary: string;
  windowDays: number;
  findings: BalanceDetectiveFinding[];
}

export async function requestBalanceDetective(
  payload: BalanceDetectivePayloadInput,
  signal?: AbortSignal
): Promise<BalanceDetectiveResult> {
  const token = await refreshAuthToken().catch(() => null);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch('/api/ai/balance-detective', {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as {
    result?: BalanceDetectiveResult;
    usage?: AIUsageSnapshot | null;
    error?: string;
    code?: string;
  };

  if (data.usage) {
    publishAIUsageUpdate(data.usage);
  }

  if (!res.ok || !data.result) {
    throw new AIRequestError(
      data.error || `Balance Detective failed (${res.status})`,
      data.code || (res.status === 429 ? 'RESOURCE_EXHAUSTED' : undefined),
      res.status
    );
  }

  return data.result;
}

export interface GroupedCategorySuggestionPayloadInput {
  title: string;
  language?: 'en' | 'it';
  locations?: string[];
  tags?: string[];
  items: Array<{
    name: string;
    amount: number;
    itemType?: string;
    date?: string;
    locationName?: string;
    currentCategoryName?: string;
  }>;
  categories: Array<{
    id: string;
    name: string;
    subcategories: Array<{
      id: string;
      name: string;
    }>;
  }>;
}

export interface GroupedCategorySuggestionResult {
  title?: string;
  categoryId: string;
  subcategoryId?: string;
}

export async function requestGroupedCategorySuggestion(
  payload: GroupedCategorySuggestionPayloadInput,
  signal?: AbortSignal
): Promise<GroupedCategorySuggestionResult> {
  const sendReq = async (forceRefresh: boolean) => {
    const token = await refreshAuthToken(forceRefresh).catch(() => null);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return {
      hadToken: Boolean(token),
      res: await fetch('/api/ai/suggest-category', {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify(payload),
      }),
    };
  };

  let { res, hadToken } = await sendReq(false);
  if (res.status === 401 && hadToken) {
    ({ res } = await sendReq(true));
  }

  const data = (await res.json().catch(() => ({}))) as {
    result?: GroupedCategorySuggestionResult;
    usage?: AIUsageSnapshot | null;
    error?: string;
    code?: string;
  };

  if (data.usage) {
    publishAIUsageUpdate(data.usage);
  }

  if (!res.ok || !data.result) {
    throw new AIRequestError(
      data.error || `Category suggestion failed (${res.status})`,
      data.code || (res.status === 429 ? 'RESOURCE_EXHAUSTED' : undefined),
      res.status
    );
  }

  return data.result;
}

export async function transcribeDictationAudio(params: {
  audioBase64: string;
  mimeType: string;
  language: 'en' | 'it';
  signal?: AbortSignal;
}): Promise<string> {
  const sendReq = async (forceRefresh: boolean) => {
    const token = await refreshAuthToken(forceRefresh).catch(() => null);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return {
      hadToken: Boolean(token),
      res: await fetch('/api/ai/transcribe', {
        method: 'POST',
        headers,
        signal: params.signal,
        body: JSON.stringify({
          audioBase64: params.audioBase64,
          mimeType: params.mimeType,
          language: params.language,
        }),
      }),
    };
  };

  let { res, hadToken } = await sendReq(false);
  if (res.status === 401 && hadToken) {
    ({ res } = await sendReq(true));
  }

  const data = (await res.json().catch(() => ({}))) as {
    text?: string;
    usage?: AIUsageSnapshot | null;
    error?: string;
    code?: string;
  };

  if (data.usage) {
    publishAIUsageUpdate(data.usage);
  }

  if (!res.ok) {
    throw new AIRequestError(
      data.error || `Audio transcription failed (${res.status})`,
      data.code || (res.status === 429 ? 'RESOURCE_EXHAUSTED' : undefined),
      res.status
    );
  }

  return typeof data.text === 'string' ? data.text.trim() : '';
}

export interface BudgetPulsePayloadInput {
  language?: 'en' | 'it';
  currencySymbol: string;
  cycle: {
    start: string;
    end: string;
    daysLeft: number;
    daysInCycle: number;
  };
  global?: {
    spent: number;
    committedRecurring: number;
    effectiveLimit: number;
    remaining: number;
    overage: number;
    status: 'normal' | 'warning' | 'over';
  } | null;
  categories: Array<{
    name: string;
    spent: number;
    committedRecurring: number;
    effectiveLimit: number;
    remaining: number;
    overage: number;
    status: 'normal' | 'warning' | 'over';
  }>;
  tags: Array<{
    name: string;
    mode: 'monthly' | 'project';
    spent: number;
    committedRecurring: number;
    effectiveLimit: number;
    remaining: number;
    overage: number;
    status: 'normal' | 'warning' | 'over';
  }>;
  highlights?: Array<{
    label: string;
    amount: number;
    categoryName?: string;
  }>;
}

export async function requestBudgetPulse(
  payload: BudgetPulsePayloadInput,
  signal?: AbortSignal
): Promise<string> {
  const sendReq = async (forceRefresh: boolean) => {
    const token = await refreshAuthToken(forceRefresh).catch(() => null);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return {
      hadToken: Boolean(token),
      res: await fetch('/api/ai/budget-pulse', {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify(payload),
      }),
    };
  };

  let { res, hadToken } = await sendReq(false);
  if (res.status === 401 && hadToken) {
    ({ res } = await sendReq(true));
  }

  const data = (await res.json().catch(() => ({}))) as {
    sentence?: string;
    usage?: AIUsageSnapshot | null;
    error?: string;
    code?: string;
  };

  if (data.usage) {
    publishAIUsageUpdate(data.usage);
  }

  if (!res.ok) {
    throw new AIRequestError(
      data.error || `Budget pulse failed (${res.status})`,
      data.code || (res.status === 429 ? 'RESOURCE_EXHAUSTED' : undefined),
      res.status
    );
  }

  return typeof data.sentence === 'string' ? data.sentence.trim() : '';
}




