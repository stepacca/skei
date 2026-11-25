import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { Content, Part } from "@google/genai";
import { LEDGER_TOOL_DECLARATIONS, buildSkeiSystemInstruction } from "./tools.ts";

export type RoutingMode = "auto" | "fast" | "standard" | "deep";
export type ResolvedTier = "fast" | "standard" | "deep";

export interface RouteDecision {
  model: string;
  tier: ResolvedTier;
  thinkingLevel?: ThinkingLevel;
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("MISSING_API_KEY");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function getLiveGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("MISSING_API_KEY");
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function resolveModelConfig(tier: ResolvedTier): RouteDecision {
  if (tier === "fast") {
    return {
      model: "gemini-3.1-flash-lite",
      tier: "fast",
    };
  }
  if (tier === "deep") {
    return {
      model: "gemini-4-hydrogen",
      tier: "deep",
      thinkingLevel: ThinkingLevel.XHIGH,
    };
  }
  return {
    model: "gemini-4-hydrogen",
    tier: "standard",
  };
}

function heuristicTierForPrompt(prompt: string): ResolvedTier | null {
  const trimmed = prompt.trim().toLowerCase();
  if (!trimmed) return "fast";

  // Deep analytical / multi-step planning patterns
  const deepPatterns = [
    /\b(analy[sz]e|audit|deep dive|root cause|why did|compare|forecast|project|optimi[sz]e|reallocate|strategy|trend|anomal|overspend|budget plan|multi[- ]?month|across months|break ?down.*vs)\b/i,
  ];
  if (deepPatterns.some((re) => re.test(trimmed)) || trimmed.length > 260) {
    return "deep";
  }

  // Fast greeting / single balance or quick fact check (no mutation or multi-filter)
  const fastPatterns = [
    /^(hi|hello|hey|thanks|thank you|ok|okay|ping|test)[!.\s]*$/i,
    /^(what('s| is) my (net worth|balance|total)|how much do i have)\??$/i,
  ];
  if (fastPatterns.some((re) => re.test(trimmed))) {
    return "fast";
  }

  // Direct action or standard query -> let classifier or standard handle
  if (/\b(log|add|record|spent|paid|transfer|edit|update|change|fix|move|owe|split)\b/i.test(trimmed)) {
    return "standard";
  }

  return null;
}

export async function routeTaskModel(
  ai: GoogleGenAI,
  mode: RoutingMode,
  latestUserText: string,
  hasImages = false
): Promise<RouteDecision> {
  if (mode !== "auto") {
    return resolveModelConfig(mode);
  }

  const heuristic = heuristicTierForPrompt(latestUserText);
  if (heuristic === "deep") {
    return resolveModelConfig("deep");
  }
  if (hasImages) {
    return resolveModelConfig("standard");
  }
  if (heuristic) {
    return resolveModelConfig(heuristic);
  }

  try {
    const classification = await ai.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: [
                "Classify this finance assistant user message into exactly one tier word: FAST, STANDARD, or DEEP.",
                "- FAST: trivial greeting, yes/no question, single balance lookup.",
                "- STANDARD: everyday spending question, searching transactions, logging/editing movements.",
                "- DEEP: complex multi-factor analysis, spending audit, budget optimization, anomaly diagnosis, multi-month comparison.",
                `Message: ${JSON.stringify(latestUserText.slice(0, 500))}`,
                "Reply with one word only: FAST, STANDARD, or DEEP.",
              ].join("\n"),
            },
          ],
        },
      ],
    });

    const verdict = (classification.text || "").trim().toUpperCase();
    if (verdict.includes("DEEP")) return resolveModelConfig("deep");
    if (verdict.includes("FAST")) return resolveModelConfig("fast");
    return resolveModelConfig("standard");
  } catch {
    return resolveModelConfig("standard");
  }
}

export function extractGeminiErrorInfo(err: unknown): {
  code: string;
  message: string;
  retryable: boolean;
} {
  console.error("[Gemini API Error]", err);
  let raw = "Unknown error";
  if (err instanceof Error) {
    raw = err.message;
  } else if (err && typeof err === "object") {
    const obj = err as { message?: unknown; error?: { message?: unknown } };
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
    };
  }
  if (upper.includes("PERMISSION_DENIED") || upper.includes("403")) {
    return {
      code: "PERMISSION_DENIED",
      message: "Gemini API permission denied. Please verify your API key in Settings > Secrets.",
      retryable: false,
    };
  }
  if (upper.includes("RESOURCE_EXHAUSTED") || upper.includes("429") || upper.includes("QUOTA")) {
    return {
      code: "RESOURCE_EXHAUSTED",
      message: "Google API rate limit reached for this moment. Please wait a few seconds and retry.",
      retryable: true,
    };
  }
  if (upper.includes("NOT_FOUND") || upper.includes("404")) {
    return {
      code: "NOT_FOUND",
      message: "The selected Gemini model could not be reached right now.",
      retryable: false,
    };
  }
  if (upper.includes("UNAVAILABLE") || upper.includes("503") || upper.includes("500") || upper.includes("ECONNRESET")) {
    return {
      code: "TRANSIENT_ERROR",
      message: "Gemini is temporarily busy right now. Please try again in a moment.",
      retryable: true,
    };
  }

  return {
    code: "GEMINI_ERROR",
    message: raw || "Unable to complete the AI request.",
    retryable: true,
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
}) {
  const ai = getGeminiClient();

  let latestUserText = "";
  let latestUserHasImages = false;
  for (let i = params.contents.length - 1; i >= 0; i--) {
    const c = params.contents[i];
    if (c.role === "user") {
      const textPart = c.parts?.find((p) => typeof p.text === "string" && p.text.trim().length > 0);
      if (textPart?.text) {
        latestUserText = textPart.text;
      }
      latestUserHasImages = Boolean(
        c.parts?.some((p) => Boolean((p as { inlineData?: { data?: string } }).inlineData?.data))
      );
      break;
    }
  }

  const decision = params.fixedTier
    ? resolveModelConfig(params.fixedTier)
    : await routeTaskModel(ai, params.mode, latestUserText, latestUserHasImages);

  params.onMeta(decision);

  const systemInstruction = buildSkeiSystemInstruction(params.ledgerContext, false);
  const maxAttempts = 3;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const stream = await ai.models.generateContentStream({
        model: decision.model,
        contents: params.contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: LEDGER_TOOL_DECLARATIONS }],
          ...(decision.thinkingLevel
            ? { thinkingConfig: { thinkingLevel: decision.thinkingLevel } }
            : {}),
        },
      });

      const modelParts: Part[] = [];
      const pendingCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }> = [];

      for await (const chunk of stream) {
        const candidateParts = chunk.candidates?.[0]?.content?.parts;
        if (candidateParts && candidateParts.length > 0) {
          for (const part of candidateParts) {
            modelParts.push(part);
            if (part.functionCall && part.functionCall.name) {
              pendingCalls.push({
                id: part.functionCall.id,
                name: part.functionCall.name,
                args: (part.functionCall.args as Record<string, unknown>) || {},
              });
            }
          }
        }

        if (chunk.text) {
          params.onDelta(chunk.text);
        }
      }

      if (pendingCalls.length > 0) {
        params.onToolCalls({
          calls: pendingCalls,
          modelContent: {
            role: "model",
            parts: modelParts,
          },
        });
      }

      return;
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      if (info.retryable && attempt < maxAttempts - 1 && info.code !== "RESOURCE_EXHAUSTED") {
        await sleep(600);
        continue;
      }
      throw err;
    }
  }
}
