import {
  buildLedgerContextSnapshot,
  executeLedgerToolCall,
  type AIActionCard,
  type LedgerToolBridge,
} from '../utils/ledgerTools';

export type RoutingMode = 'auto' | 'fast' | 'standard' | 'deep';
export type ResolvedTier = 'fast' | 'standard' | 'deep';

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
}

const TOOL_LABELS: Record<string, string> = {
  query_ledger_summary: 'Checking balances & monthly summary…',
  search_transactions: 'Searching recent movements…',
  get_debt_summary: 'Reviewing open debts…',
  log_transaction: 'Logging movement…',
  update_transaction: 'Updating movement…',
  create_transfer: 'Recording account transfer…',
};

async function runSingleStreamRequest(params: {
  contents: GeminiContentPayload[];
  mode: RoutingMode;
  fixedTier?: ResolvedTier;
  ledgerContext: string;
  signal?: AbortSignal;
  onMeta?: (meta: { model: string; tier: ResolvedTier }) => void;
  onDelta: (textChunk: string) => void;
}): Promise<{
  toolCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
  modelContent?: GeminiContentPayload;
  resolvedMeta?: { model: string; tier: ResolvedTier };
}> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      contents: params.contents,
      mode: params.mode,
      fixedTier: params.fixedTier,
      ledgerContext: params.ledgerContext,
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Request failed with status ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let resolvedMeta: { model: string; tier: ResolvedTier } | undefined;
  let pendingToolCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }> = [];
  let modelContent: GeminiContentPayload | undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() ?? '';

    for (const block of lines) {
      const dataLines = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim());

      if (dataLines.length === 0) continue;
      const jsonStr = dataLines.join('\n');

      let event: {
        type?: string;
        model?: string;
        tier?: ResolvedTier;
        text?: string;
        calls?: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
        modelContent?: GeminiContentPayload;
        message?: string;
      };
      try {
        event = JSON.parse(jsonStr);
      } catch {
        continue;
      }

      if (event.type === 'meta' && event.model && event.tier) {
        resolvedMeta = { model: event.model, tier: event.tier };
        params.onMeta?.(resolvedMeta);
      } else if (event.type === 'delta' && typeof event.text === 'string') {
        params.onDelta(event.text);
      } else if (event.type === 'tool_calls' && Array.isArray(event.calls)) {
        pendingToolCalls = event.calls;
        modelContent = event.modelContent;
      } else if (event.type === 'error') {
        throw new Error(event.message || 'AI assistant error');
      }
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

  // Up to 5 sequential tool rounds to guard against infinite loops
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
    });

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
    finalContents: workingContents,
    resolvedMeta,
  };
}
