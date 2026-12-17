import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { Content, Part } from "@google/genai";
import { LEDGER_TOOL_DECLARATIONS, buildSkeiSystemInstruction } from "./tools.ts";

export type RoutingMode = "auto" | "fast" | "standard" | "deep";
export type ResolvedTier = "fast" | "standard" | "deep";

export const FAST_MODEL = "gemini-3.5-flash-lite";
export const STANDARD_MODEL = "gemini-4-hydrogen";
export const CHAT_MODEL = FAST_MODEL;
export const RATE_LIMIT_MESSAGE =
  "AI limit reached, try again in a minute (daily limit resets at midnight Pacific time)";

export interface RouteDecision {
  model: string;
  tier: ResolvedTier;
  thinkingLevel?: ThinkingLevel;
}

export interface AttemptUsageDelta {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedLiveGeminiClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("MISSING_API_KEY");
  }
  if (!cachedGeminiClient) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedGeminiClient;
}

export function getLiveGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("MISSING_API_KEY");
  }
  if (!cachedLiveGeminiClient) {
    cachedLiveGeminiClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedLiveGeminiClient;
}

function classifyAutoTier(contents: Content[]): ResolvedTier {
  const lastUser = [...contents].reverse().find((c) => c.role === "user");
  const hasImage = Boolean(lastUser?.parts?.some((p) => Boolean(p.inlineData)));
  const lastText = (lastUser?.parts || [])
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join(" ")
    .trim();

  if (hasImage || lastText.length > 500) {
    return "standard";
  }
  return "fast";
}

export function resolveModelConfig(tier: ResolvedTier): RouteDecision {
  if (tier === "deep") {
    return {
      model: STANDARD_MODEL,
      tier,
      thinkingLevel: ThinkingLevel.HIGH,
    };
  }
  if (tier === "standard") {
    return {
      model: STANDARD_MODEL,
      tier,
      thinkingLevel: ThinkingLevel.MEDIUM,
    };
  }
  return {
    model: FAST_MODEL,
    tier: "fast",
  };
}

export function extractGeminiErrorInfo(err: unknown): {
  code: string;
  message: string;
  retryable: boolean;
  is503: boolean;
} {
  console.error("[Gemini API Error]", err);
  let raw = "Unknown error";
  let statusCode: number | undefined;
  if (err instanceof Error) {
    raw = err.message;
    statusCode = (err as { status?: number }).status;
  } else if (err && typeof err === "object") {
    const obj = err as { status?: number; message?: unknown; error?: { code?: number; message?: unknown } };
    statusCode = obj.status ?? obj.error?.code;
    if (typeof obj.error?.message === "string" && obj.error.message) {
      raw = obj.error.message;
    } else if (typeof obj.message === "string" && obj.message) {
      raw = obj.message;
    } else {
      try {
        raw = JSON.stringify(err);
      } catch {
        raw = String(err);
      }
    }
  } else if (err !== undefined && err !== null) {
    raw = String(err);
  }
  const upper = raw.toUpperCase();

  if (raw === "MISSING_API_KEY" || upper.includes("API_KEY_INVALID") || upper.includes("API KEY NOT VALID")) {
    return {
      code: "API_KEY_INVALID",
      message: "Gemini API key is missing or invalid. Please check your key in Settings > Secrets.",
      retryable: false,
      is503: false,
    };
  }
  if (statusCode === 403 || upper.includes("PERMISSION_DENIED") || /\b403\b/.test(raw)) {
    return {
      code: "PERMISSION_DENIED",
      message: "Gemini API permission denied. Please verify your API key in Settings > Secrets.",
      retryable: false,
      is503: false,
    };
  }
  if (
    statusCode === 429 ||
    upper.includes("RESOURCE_EXHAUSTED") ||
    /\b429\b/.test(raw) ||
    upper.includes("QUOTA")
  ) {
    return {
      code: "RESOURCE_EXHAUSTED",
      message: RATE_LIMIT_MESSAGE,
      retryable: false,
      is503: false,
    };
  }
  if (statusCode === 404 || upper.includes("NOT_FOUND") || /\b404\b/.test(raw)) {
    return {
      code: "NOT_FOUND",
      message: "The selected Gemini model could not be reached right now.",
      retryable: false,
      is503: false,
    };
  }
  if (
    statusCode === 503 ||
    upper.includes("UNAVAILABLE") ||
    upper.includes("HIGH DEMAND") ||
    /\b503\b/.test(raw)
  ) {
    return {
      code: "TRANSIENT_ERROR",
      message: "Gemini is temporarily busy right now. Please try again in a moment.",
      retryable: true,
      is503: true,
    };
  }
  if (statusCode === 500 || /\b500\b/.test(raw) || upper.includes("ECONNRESET")) {
    return {
      code: "TRANSIENT_ERROR",
      message: "Gemini encountered a temporary connection issue. Please try again.",
      retryable: false,
      is503: false,
    };
  }

  return {
    code: "GEMINI_ERROR",
    message: raw || "Unable to complete the AI request.",
    retryable: false,
    is503: false,
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function streamChatWithTools(params: {
  contents: Content[];
  mode: RoutingMode;
  fixedTier?: ResolvedTier;
  ledgerContext: string;
  onMeta: (decision: RouteDecision) => void;
  onDelta: (text: string) => void;
  onToolCalls: (payload: {
    calls: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
    modelContent: Content;
  }) => void;
  onAttemptUsage?: (usage: AttemptUsageDelta) => Promise<void> | void;
}) {
  const ai = getGeminiClient();

  const resolvedTier: ResolvedTier =
    params.fixedTier ??
    (params.mode === "auto" ? classifyAutoTier(params.contents) : params.mode);
  const primary = resolveModelConfig(resolvedTier);
  const fallbackModel = primary.model === FAST_MODEL ? STANDARD_MODEL : FAST_MODEL;

  const attemptPlans: Array<{
    model: string;
    tier: ResolvedTier;
    thinkingLevel?: ThinkingLevel;
    delayMs?: number;
  }> = [
    primary,
    {
      model: fallbackModel,
      tier: fallbackModel === FAST_MODEL ? "fast" : resolvedTier,
      thinkingLevel: fallbackModel === STANDARD_MODEL ? ThinkingLevel.MEDIUM : undefined,
      delayMs: 250,
    },
  ];

  const systemInstruction = buildSkeiSystemInstruction(params.ledgerContext, false);
  let lastError: unknown;

  for (let attempt = 0; attempt < attemptPlans.length; attempt++) {
    const plan = attemptPlans[attempt];
    if (plan.delayMs) {
      await sleep(plan.delayMs);
    }

    params.onMeta({ model: plan.model, tier: plan.tier });

    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let emittedOutput = false;

    try {
      const stream = await ai.models.generateContentStream({
        model: plan.model,
        contents: params.contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: LEDGER_TOOL_DECLARATIONS }],
          ...(plan.thinkingLevel
            ? { thinkingConfig: { thinkingLevel: plan.thinkingLevel } }
            : {}),
        },
      });

      const modelParts: Part[] = [];
      const pendingCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }> = [];

      for await (const chunk of stream) {
        const usageMeta = (
          chunk as {
            usageMetadata?: {
              promptTokenCount?: number;
              candidatesTokenCount?: number;
              totalTokenCount?: number;
            };
          }
        ).usageMetadata;

        if (usageMeta) {
          if (typeof usageMeta.promptTokenCount === "number") {
            inputTokens = usageMeta.promptTokenCount;
          }
          if (typeof usageMeta.candidatesTokenCount === "number") {
            outputTokens = usageMeta.candidatesTokenCount;
          }
          if (typeof usageMeta.totalTokenCount === "number") {
            totalTokens = usageMeta.totalTokenCount;
          }
        }

        const candidateParts = chunk.candidates?.[0]?.content?.parts;
        let chunkText = "";
        if (candidateParts && candidateParts.length > 0) {
          for (const part of candidateParts) {
            modelParts.push(part);
            if (typeof part.text === "string" && !part.thought) {
              chunkText += part.text;
            }
            if (part.functionCall && part.functionCall.name) {
              pendingCalls.push({
                id: part.functionCall.id,
                name: part.functionCall.name,
                args: (part.functionCall.args as Record<string, unknown>) || {},
              });
            }
          }
        } else if (chunk.text) {
          chunkText = chunk.text;
        }

        if (chunkText) {
          emittedOutput = true;
          params.onDelta(chunkText);
        }
      }

      if (pendingCalls.length > 0) {
        emittedOutput = true;
        params.onToolCalls({
          calls: pendingCalls,
          modelContent: {
            role: "model",
            parts: modelParts,
          },
        });
      }

      await params.onAttemptUsage?.({
        requests: 1,
        inputTokens,
        outputTokens,
        totalTokens: totalTokens || inputTokens + outputTokens,
      });

      return;
    } catch (err) {
      lastError = err;
      const info = extractGeminiErrorInfo(err);
      const canFallback =
        !emittedOutput &&
        attempt < attemptPlans.length - 1 &&
        (info.is503 || info.code === "NOT_FOUND");
      if (canFallback) {
        continue;
      }
      if (emittedOutput || inputTokens > 0 || outputTokens > 0) {
        await params.onAttemptUsage?.({
          requests: 1,
          inputTokens,
          outputTokens,
          totalTokens: totalTokens || inputTokens + outputTokens,
        });
      }
      throw err;
    }
  }

  throw lastError;
}

export interface BalanceDetectivePayload {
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
  kind: "discrepancy" | "unusual";
  severity: "high" | "medium" | "low";
  title: string;
  explanation: string;
  accountId?: string;
  transactionIds?: string[];
  suggestedAction?:
    | "edit_transaction"
    | "create_transfer"
    | "move_tx_account"
    | "delete_duplicate"
    | "info";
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

export async function runBalanceDetectiveAnalysis(params: {
  payload: BalanceDetectivePayload;
  onAttemptUsage?: (usage: AttemptUsageDelta) => Promise<void> | void;
}): Promise<BalanceDetectiveResult> {
  const ai = getGeminiClient();
  const models = [FAST_MODEL, STANDARD_MODEL];

  const systemInstruction = [
    "You are Skei Balance Detective, a meticulous personal-finance auditor.",
    "You are given ALL accounts with their Skei ledger balance vs user-entered actual balance, plus recent transactions, active recurring movements, and open debt metadata within the requested lookback window.",
    "Your job is twofold:",
    "1) Explain balance discrepancies across accounts together (look at net gap across accounts: e.g., Bank -20 and Cash +20 nets to 0 -> missing transfer or expense logged on wrong account; positive/negative net gap -> missing income/expense, duplicate entry, reversed transfer, amount typo like 150 vs 15.00, unconfirmed FX rate, missed/double recurring movement, or forgotten reimbursement split).",
    "2) Spot any genuine unusualities in the recent window even on accounts that match (e.g., unusual spikes vs normal pattern, back-to-back near-duplicate entries, unconfirmed FX conversions, Sort Later items, or odd balance adjustments).",
    "Rules:",
    "- NEVER invent account IDs or transaction IDs. Only cite exact IDs present in the input JSON.",
    "- Keep titles short and clear (< 65 chars) and explanations concrete with dates, account names, and numbers.",
    "- Only return suggestedTransfer or suggestedMove when both IDs exist in the input and the action directly helps fix a discrepancy.",
    "- If everything looks clean and consistent, return an empty findings array and a brief reassuring summary.",
  ].join("\n");

  const promptContent = JSON.stringify(params.payload);

  for (let attempt = 0; attempt < models.length; attempt++) {
    const model = models[attempt];
    if (attempt > 0) {
      await sleep(250);
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;

    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [{ text: `Inspect this balance check snapshot:\n${promptContent}` }],
          },
        ],
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: "1-2 sentence cross-account conclusion.",
              },
              windowDays: {
                type: Type.NUMBER,
                description: "Lookback window in days inspected.",
              },
              findings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    kind: {
                      type: Type.STRING,
                      enum: ["discrepancy", "unusual"],
                    },
                    severity: {
                      type: Type.STRING,
                      enum: ["high", "medium", "low"],
                    },
                    title: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    accountId: { type: Type.STRING },
                    transactionIds: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    suggestedAction: {
                      type: Type.STRING,
                      enum: [
                        "edit_transaction",
                        "create_transfer",
                        "move_tx_account",
                        "delete_duplicate",
                        "info",
                      ],
                    },
                    suggestedTransfer: {
                      type: Type.OBJECT,
                      properties: {
                        fromAccountId: { type: Type.STRING },
                        toAccountId: { type: Type.STRING },
                        amount: { type: Type.NUMBER },
                      },
                      required: ["fromAccountId", "toAccountId", "amount"],
                    },
                    suggestedMove: {
                      type: Type.OBJECT,
                      properties: {
                        transactionId: { type: Type.STRING },
                        toAccountId: { type: Type.STRING },
                      },
                      required: ["transactionId", "toAccountId"],
                    },
                  },
                  required: ["kind", "severity", "title", "explanation"],
                },
              },
            },
            required: ["summary", "windowDays", "findings"],
          },
        },
      });

      const usageMeta = (
        response as {
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          };
        }
      ).usageMetadata;

      if (usageMeta) {
        inputTokens = usageMeta.promptTokenCount ?? 0;
        outputTokens = usageMeta.candidatesTokenCount ?? 0;
        totalTokens = usageMeta.totalTokenCount ?? inputTokens + outputTokens;
      }

      const rawText = (response.text || "{}").trim();
      let parsed: Partial<BalanceDetectiveResult> = {};
      try {
        parsed = JSON.parse(rawText) as Partial<BalanceDetectiveResult>;
      } catch {
        parsed = {
          summary: rawText || "Review completed.",
          findings: [],
        };
      }

      const validAccountIds = new Set(params.payload.accounts.map((a) => a.id));
      const validTxIds = new Set(params.payload.recentTransactions.map((t) => t.id));

      const findings: BalanceDetectiveFinding[] = Array.isArray(parsed.findings)
        ? parsed.findings.slice(0, 8).map((f) => {
            const txIds = Array.isArray(f.transactionIds)
              ? f.transactionIds.filter((id) => typeof id === "string" && validTxIds.has(id))
              : undefined;
            const accountId =
              typeof f.accountId === "string" && validAccountIds.has(f.accountId)
                ? f.accountId
                : undefined;

            const suggestedTransfer =
              f.suggestedTransfer &&
              validAccountIds.has(f.suggestedTransfer.fromAccountId) &&
              validAccountIds.has(f.suggestedTransfer.toAccountId) &&
              f.suggestedTransfer.fromAccountId !== f.suggestedTransfer.toAccountId &&
              typeof f.suggestedTransfer.amount === "number" &&
              f.suggestedTransfer.amount > 0
                ? {
                    fromAccountId: f.suggestedTransfer.fromAccountId,
                    toAccountId: f.suggestedTransfer.toAccountId,
                    amount: Math.round(f.suggestedTransfer.amount * 100) / 100,
                  }
                : undefined;

            const suggestedMove =
              f.suggestedMove &&
              validTxIds.has(f.suggestedMove.transactionId) &&
              validAccountIds.has(f.suggestedMove.toAccountId)
                ? {
                    transactionId: f.suggestedMove.transactionId,
                    toAccountId: f.suggestedMove.toAccountId,
                  }
                : undefined;

            return {
              kind: f.kind === "unusual" ? "unusual" : "discrepancy",
              severity:
                f.severity === "high" || f.severity === "low" ? f.severity : "medium",
              title: String(f.title || "Finding").slice(0, 120),
              explanation: String(f.explanation || "").slice(0, 500),
              accountId,
              transactionIds: txIds && txIds.length > 0 ? txIds : undefined,
              suggestedAction: f.suggestedAction || "info",
              suggestedTransfer,
              suggestedMove,
            };
          })
        : [];

      await params.onAttemptUsage?.({
        requests: 1,
        inputTokens,
        outputTokens,
        totalTokens: totalTokens || inputTokens + outputTokens,
      });

      return {
        summary: String(parsed.summary || "Cross-account inspection complete."),
        windowDays:
          typeof parsed.windowDays === "number" && parsed.windowDays > 0
            ? Math.round(parsed.windowDays)
            : params.payload.windowDays,
        findings,
      };
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      if ((info.is503 || info.code === "NOT_FOUND") && attempt < models.length - 1) {
        continue;
      }
      if (inputTokens > 0 || outputTokens > 0) {
        await params.onAttemptUsage?.({
          requests: 1,
          inputTokens,
          outputTokens,
          totalTokens: totalTokens || inputTokens + outputTokens,
        });
      }
      throw err;
    }
  }

  return {
    summary: "No findings generated.",
    windowDays: params.payload.windowDays,
    findings: [],
  };
}

export interface GroupedCategorySuggestionPayload {
  title: string;
  language?: "en" | "it";
  items: Array<{
    name: string;
    amount: number;
    itemType?: string;
    date?: string;
    locationName?: string;
    currentCategoryName?: string;
  }>;
  locations?: string[];
  tags?: string[];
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

function sanitizeSuggestedTitle(raw?: string): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw
    .replace(/^["'“”`]+|["'“”`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, 80);
}

export async function suggestGroupedCategory(params: {
  payload: GroupedCategorySuggestionPayload;
  onAttemptUsage?: (usage: AttemptUsageDelta) => Promise<void> | void;
}): Promise<GroupedCategorySuggestionResult> {
  const ai = getGeminiClient();
  const models = [FAST_MODEL, STANDARD_MODEL];
  const validCategories = params.payload.categories.filter((c) => c.id !== "cat-sort-later");
  if (validCategories.length === 0) {
    return {
      categoryId: params.payload.categories[0]?.id || "cat-sort-later",
    };
  }

  const targetLang = params.payload.language === "it" ? "Italian" : "English";

  const systemInstruction = [
    "You classify a grouped personal-finance expense and suggest a crisp, natural group title.",
    "Given the items, amounts, dates, store/venue locations, tags, and the category catalog:",
    "1) Pick the single best matching categoryId and optional subcategoryId from the provided categories list. Inspect the dominant theme/items (e.g., supermarket groceries -> Food & Dining / Supermarket & Groceries, restaurant meal -> Food & Dining / Restaurants & Cafes, pharmacy items -> Health & Wellness / Pharmacy & Meds). Never return Sort Later if a specific category clearly fits the majority of items. Only return exact IDs from the provided categories list.",
    `2) Suggest a concise, descriptive group expense title in ${targetLang} (2 to 6 words, plain text, no quotes, no emojis). Examples in English: "Quick shopping run at Tesco", "Coffee & snacks at Bar Centrale", "Dinner & drinks out", "Pharmacy essentials", "Weekend groceries". Examples in Italian: "Spesa veloce da Esselunga", "Colazione al Bar Centrale", "Cena fuori", "Acquisti in farmacia".`,
    "If a clear store, merchant, or location name appears in locations or items, naturally include it in the title. Never return generic filler like 'Grouped Expense' or 'Spesa Multipla' if the items tell a clear story.",
  ].join("\n");

  const promptContent = JSON.stringify({
    currentTitle: params.payload.title,
    language: params.payload.language || "en",
    locations: params.payload.locations?.slice(0, 10) || [],
    tags: params.payload.tags?.slice(0, 10) || [],
    items: params.payload.items.slice(0, 60),
    categories: validCategories.slice(0, 40),
  });

  for (let attempt = 0; attempt < models.length; attempt++) {
    const model = models[attempt];
    if (attempt > 0) {
      await sleep(200);
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;

    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [{ text: `Suggest the best group title, categoryId, and subcategoryId:\n${promptContent}` }],
          },
        ],
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              categoryId: { type: Type.STRING },
              subcategoryId: { type: Type.STRING },
            },
            required: ["title", "categoryId"],
          },
        },
      });

      const usageMeta = (
        response as {
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          };
        }
      ).usageMetadata;

      if (usageMeta) {
        inputTokens = usageMeta.promptTokenCount ?? 0;
        outputTokens = usageMeta.candidatesTokenCount ?? 0;
        totalTokens = usageMeta.totalTokenCount ?? inputTokens + outputTokens;
      }

      const rawText = (response.text || "{}").trim();
      let parsed: { title?: string; categoryId?: string; subcategoryId?: string } = {};
      try {
        parsed = JSON.parse(rawText) as {
          title?: string;
          categoryId?: string;
          subcategoryId?: string;
        };
      } catch {
        parsed = {};
      }

      const matchedCat =
        validCategories.find((c) => c.id === parsed.categoryId) ||
        params.payload.categories.find((c) => c.id === parsed.categoryId) ||
        validCategories[0];

      const matchedSub =
        parsed.subcategoryId &&
        matchedCat.subcategories.find((s) => s.id === parsed.subcategoryId);

      const suggestedTitle = sanitizeSuggestedTitle(parsed.title);

      await params.onAttemptUsage?.({
        requests: 1,
        inputTokens,
        outputTokens,
        totalTokens: totalTokens || inputTokens + outputTokens,
      });

      return {
        ...(suggestedTitle ? { title: suggestedTitle } : {}),
        categoryId: matchedCat.id,
        ...(matchedSub ? { subcategoryId: matchedSub.id } : {}),
      };
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      if ((info.is503 || info.code === "NOT_FOUND") && attempt < models.length - 1) {
        continue;
      }
      if (inputTokens > 0 || outputTokens > 0) {
        await params.onAttemptUsage?.({
          requests: 1,
          inputTokens,
          outputTokens,
          totalTokens: totalTokens || inputTokens + outputTokens,
        });
      }
      throw err;
    }
  }

  return {
    categoryId: validCategories[0]?.id || "cat-sort-later",
  };
}

export async function transcribeAudioSnippet(params: {
  audioBase64: string;
  mimeType: string;
  language?: string;
  onAttemptUsage?: (usage: AttemptUsageDelta) => Promise<void> | void;
}): Promise<string> {
  const ai = getGeminiClient();
  const models = [FAST_MODEL, STANDARD_MODEL];
  const langHint =
    params.language === "it"
      ? "The speaker is likely speaking Italian (or mixed Italian/English financial terms)."
      : "The speaker is likely speaking English (or mixed financial terms).";

  for (let attempt = 0; attempt < models.length; attempt++) {
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    try {
      const response = await ai.models.generateContent({
        model: models[attempt],
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType: params.mimeType,
                  data: params.audioBase64,
                },
              },
              {
                text: `Transcribe the spoken audio accurately as plain text for a personal finance chat box. ${langHint} Return ONLY the verbatim transcript without quotes, commentary, or markdown. If no speech is audible, return an empty string.`,
              },
            ],
          },
        ],
      });

      const usageMeta = (
        response as {
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          };
        }
      ).usageMetadata;
      if (usageMeta) {
        inputTokens = usageMeta.promptTokenCount ?? 0;
        outputTokens = usageMeta.candidatesTokenCount ?? 0;
        totalTokens = usageMeta.totalTokenCount ?? inputTokens + outputTokens;
      }

      await params.onAttemptUsage?.({
        requests: 1,
        inputTokens,
        outputTokens,
        totalTokens: totalTokens || inputTokens + outputTokens,
      });

      return (response.text || "").trim();
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      if ((info.is503 || info.code === "NOT_FOUND") && attempt < models.length - 1) {
        continue;
      }
      if (inputTokens > 0 || outputTokens > 0) {
        await params.onAttemptUsage?.({
          requests: 1,
          inputTokens,
          outputTokens,
          totalTokens: totalTokens || inputTokens + outputTokens,
        });
      }
      throw err;
    }
  }

  return "";
}

export interface BudgetPulsePayload {
  language?: "en" | "it";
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
    status: "normal" | "warning" | "over";
  } | null;
  categories: Array<{
    name: string;
    spent: number;
    committedRecurring: number;
    effectiveLimit: number;
    remaining: number;
    overage: number;
    status: "normal" | "warning" | "over";
  }>;
  tags: Array<{
    name: string;
    mode: "monthly" | "project";
    spent: number;
    committedRecurring: number;
    effectiveLimit: number;
    remaining: number;
    overage: number;
    status: "normal" | "warning" | "over";
  }>;
  highlights?: Array<{
    label: string;
    amount: number;
    categoryName?: string;
  }>;
}

export async function generateBudgetPulse(params: {
  payload: BudgetPulsePayload;
  onAttemptUsage?: (usage: AttemptUsageDelta) => Promise<void> | void;
}): Promise<string> {
  const ai = getGeminiClient();
  const models = [FAST_MODEL, STANDARD_MODEL];
  const isIt = params.payload.language === "it";

  const systemInstruction = [
    "You write a single ultra-short, punchy budget status sentence for a personal finance app called Skei.",
    `Language: ${isIt ? "Italian" : "English"}.`,
    "Rules:",
    "- Output EXACTLY ONE short, natural sentence (maximum 18 words).",
    "- Tone: crisp, warm, occasionally lightly playful when someone overspent on fun stuff (like drinks, dining out, shopping, trips), or reassuring when pacing well.",
    "- Be concrete when helpful using the given categories, tags, or spending highlights (never invent numbers or merchants not in the data).",
    "- Do NOT give multi-sentence advice, bullet points, disclaimers, or tell them how to fix things (the user has a separate AI Assistant chat for deeper help).",
    "- Return plain text only (no quotes, no markdown, no emojis spam—at most 1 subtle emoji if natural, or none).",
  ].join("\n");

  const inputPayload = JSON.stringify({
    currency: params.payload.currencySymbol,
    cycle: params.payload.cycle,
    global: params.payload.global || null,
    categories: params.payload.categories.slice(0, 15),
    tags: params.payload.tags.slice(0, 12),
    topSpendingItems: (params.payload.highlights || []).slice(0, 8),
  });

  for (let attempt = 0; attempt < models.length; attempt++) {
    const model = models[attempt];
    if (attempt > 0) {
      await sleep(200);
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;

    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: `Summarize how this user's budgets are going right now in one short sentence:\n${inputPayload}`,
        store: false,
      });

      const usage = interaction.usage as
        | {
            total_input_tokens?: number;
            total_output_tokens?: number;
            total_tokens?: number;
          }
        | undefined;
      if (usage) {
        inputTokens = usage.total_input_tokens ?? 0;
        outputTokens = usage.total_output_tokens ?? 0;
        totalTokens = usage.total_tokens ?? inputTokens + outputTokens;
      }

      await params.onAttemptUsage?.({
        requests: 1,
        inputTokens,
        outputTokens,
        totalTokens: totalTokens || inputTokens + outputTokens,
      });

      const raw = (interaction.output_text || "").trim();
      const cleaned = raw
        .replace(/^["'“”`]+|["'“”`]+$/g, "")
        .replace(/\s+/g, " ")
        .trim();
      return cleaned.slice(0, 220);
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      if ((info.is503 || info.code === "NOT_FOUND") && attempt < models.length - 1) {
        continue;
      }
      if (inputTokens > 0 || outputTokens > 0) {
        await params.onAttemptUsage?.({
          requests: 1,
          inputTokens,
          outputTokens,
          totalTokens: totalTokens || inputTokens + outputTokens,
        });
      }
      throw err;
    }
  }

  return "";
}




