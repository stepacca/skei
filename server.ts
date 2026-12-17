import "dotenv/config";
import http from "node:http";
import path from "node:path";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import { Modality } from "@google/genai";
import type { Content, LiveServerMessage } from "@google/genai";
import { LEDGER_TOOL_DECLARATIONS, buildSkeiSystemInstruction } from "./server/tools.ts";
import {
  extractGeminiErrorInfo,
  generateBudgetPulse,
  getLiveGeminiClient,
  runBalanceDetectiveAnalysis,
  streamChatWithTools,
  suggestGroupedCategory,
  transcribeAudioSnippet,
  type BalanceDetectivePayload,
  type BudgetPulsePayload,
  type GroupedCategorySuggestionPayload,
  type ResolvedTier,
  type RoutingMode,
} from "./server/gemini.ts";
import { verifyFirebaseIdToken } from "./server/firebaseAdmin.ts";
import {
  getDailyUsage,
  recordChatUsage,
  recordVoiceUsage,
  type AIUsageSummary,
} from "./server/usage.ts";

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const VOICE_SILENCE_TIMEOUT_MS = 30 * 1000;
const VOICE_MAX_DURATION_MS = 5 * 60 * 1000;

function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== "string") return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "10mb" }));

  // Health probe
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Read daily AI usage summary for the authenticated Firebase user
  app.get("/api/ai/usage", async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    try {
      const uid = await verifyFirebaseIdToken(token);
      const usage = await getDailyUsage(uid);
      res.json(usage);
    } catch {
      res.status(401).json({ error: "Invalid or expired authentication token." });
    }
  });

  // Streaming multi-turn chat endpoint with client-executed ledger tool bridge
  app.post("/api/ai/chat", async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    let verifiedUid: string | null = null;

    if (token) {
      try {
        verifiedUid = await verifyFirebaseIdToken(token);
      } catch {
        res.status(401).json({ error: "Authentication expired. Please sign in again." });
        return;
      }
    }

    const body = req.body as {
      contents?: Content[];
      mode?: RoutingMode;
      fixedTier?: ResolvedTier;
      ledgerContext?: string;
    };

    if (!body || !Array.isArray(body.contents) || body.contents.length === 0) {
      res.status(400).json({ error: "Invalid chat request: contents array is required." });
      return;
    }

    const mode: RoutingMode =
      body.mode === "fast" || body.mode === "standard" || body.mode === "deep"
        ? body.mode
        : "auto";
    const fixedTier: ResolvedTier | undefined =
      body.fixedTier === "fast" || body.fixedTier === "standard" || body.fixedTier === "deep"
        ? body.fixedTier
        : undefined;
    const ledgerContext = typeof body.ledgerContext === "string" ? body.ledgerContext : "";

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    let latestUsage: AIUsageSummary | null = null;

    try {
      await streamChatWithTools({
        contents: body.contents,
        mode,
        fixedTier,
        ledgerContext,
        onMeta: (decision) => {
          sendEvent({
            type: "meta",
            model: decision.model,
            tier: decision.tier,
          });
        },
        onDelta: (text) => {
          sendEvent({ type: "delta", text });
        },
        onToolCalls: ({ calls, modelContent }) => {
          sendEvent({
            type: "tool_calls",
            calls,
            modelContent,
          });
        },
        onAttemptUsage: async (delta) => {
          latestUsage = await recordChatUsage(verifiedUid, delta);
        },
      });
      if (latestUsage) {
        sendEvent({ type: "usage", usage: latestUsage });
      }
      sendEvent({ type: "done" });
    } catch (err) {
      if (latestUsage) {
        sendEvent({ type: "usage", usage: latestUsage });
      }
      const info = extractGeminiErrorInfo(err);
      sendEvent({
        type: "error",
        code: info.code,
        message: info.message,
        retryable: info.retryable,
      });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Optional AI Detective for Balance Check cross-account inspection
  app.post("/api/ai/balance-detective", async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    let verifiedUid: string | null = null;

    if (token) {
      try {
        verifiedUid = await verifyFirebaseIdToken(token);
      } catch {
        res.status(401).json({ error: "Authentication expired. Please sign in again." });
        return;
      }
    }

    const body = req.body as Partial<BalanceDetectivePayload> | undefined;
    if (!body || !Array.isArray(body.accounts) || body.accounts.length === 0) {
      res.status(400).json({ error: "Invalid balance detective request: accounts array is required." });
      return;
    }

    const payload: BalanceDetectivePayload = {
      mainCurrency: typeof body.mainCurrency === "string" ? body.mainCurrency : "EUR",
      todayDate: typeof body.todayDate === "string" ? body.todayDate : new Date().toISOString().slice(0, 10),
      windowDays:
        typeof body.windowDays === "number" && body.windowDays > 0
          ? Math.min(30, Math.max(1, Math.round(body.windowDays)))
          : 7,
      windowReason: typeof body.windowReason === "string" ? body.windowReason : "Last 7 days",
      accounts: body.accounts.slice(0, 25),
      recentTransactions: Array.isArray(body.recentTransactions)
        ? body.recentTransactions.slice(0, 80)
        : [],
      activeRecurring: Array.isArray(body.activeRecurring)
        ? body.activeRecurring.slice(0, 30)
        : [],
    };

    let latestUsage: AIUsageSummary | null = null;

    try {
      const result = await runBalanceDetectiveAnalysis({
        payload,
        onAttemptUsage: async (delta) => {
          latestUsage = await recordChatUsage(verifiedUid, delta);
        },
      });
      res.json({ result, usage: latestUsage });
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      const status =
        info.code === "RESOURCE_EXHAUSTED"
          ? 429
          : info.is503
          ? 503
          : info.code === "API_KEY_INVALID" || info.code === "PERMISSION_DENIED"
          ? 403
          : 500;
      res.status(status).json({
        error: info.message,
        code: info.code,
        retryable: info.retryable,
        usage: latestUsage,
      });
    }
  });

  // Fast category + subcategory suggestion when uniting or categorizing grouped expenses
  app.post("/api/ai/suggest-category", async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    let verifiedUid: string | null = null;

    if (token) {
      try {
        verifiedUid = await verifyFirebaseIdToken(token);
      } catch {
        res.status(401).json({ error: "Authentication expired. Please sign in again." });
        return;
      }
    }

    const body = req.body as Partial<GroupedCategorySuggestionPayload> | undefined;
    if (!body || !Array.isArray(body.categories) || body.categories.length === 0) {
      res.status(400).json({ error: "Invalid category suggestion request." });
      return;
    }

    const payload: GroupedCategorySuggestionPayload = {
      title: typeof body.title === "string" ? body.title.slice(0, 200) : "",
      language: body.language === "it" ? "it" : "en",
      locations: Array.isArray(body.locations)
        ? body.locations.filter((l): l is string => typeof l === "string").slice(0, 10)
        : undefined,
      tags: Array.isArray(body.tags)
        ? body.tags.filter((tg): tg is string => typeof tg === "string").slice(0, 10)
        : undefined,
      items: Array.isArray(body.items) ? body.items.slice(0, 60) : [],
      categories: body.categories.slice(0, 40),
    };

    let latestUsage: AIUsageSummary | null = null;

    try {
      const result = await suggestGroupedCategory({
        payload,
        onAttemptUsage: async (delta) => {
          latestUsage = await recordChatUsage(verifiedUid, delta);
        },
      });
      res.json({ result, usage: latestUsage });
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      const status =
        info.code === "RESOURCE_EXHAUSTED"
          ? 429
          : info.is503
          ? 503
          : info.code === "API_KEY_INVALID" || info.code === "PERMISSION_DENIED"
          ? 403
          : 500;
      res.status(status).json({
        error: info.message,
        code: info.code,
        usage: latestUsage,
      });
    }
  });

  // Fallback audio transcription for dictation when Web Speech API is unavailable
  app.post("/api/ai/transcribe", async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    let verifiedUid: string | null = null;

    if (token) {
      try {
        verifiedUid = await verifyFirebaseIdToken(token);
      } catch {
        res.status(401).json({ error: "Authentication expired. Please sign in again." });
        return;
      }
    }

    const body = req.body as {
      audioBase64?: unknown;
      mimeType?: unknown;
      language?: unknown;
    } | undefined;

    const audioBase64 = typeof body?.audioBase64 === "string" ? body.audioBase64.trim() : "";
    const rawMime = typeof body?.mimeType === "string" ? body.mimeType.trim().toLowerCase() : "audio/webm";
    const mimeType = rawMime.startsWith("audio/") ? rawMime.split(";")[0] : "audio/webm";
    const language = body?.language === "it" ? "it" : "en";

    if (!audioBase64 || audioBase64.length > 10_000_000) {
      res.status(400).json({ error: "Valid audio payload is required." });
      return;
    }

    let latestUsage: AIUsageSummary | null = null;

    try {
      const text = await transcribeAudioSnippet({
        audioBase64,
        mimeType,
        language,
        onAttemptUsage: async (delta) => {
          latestUsage = await recordChatUsage(verifiedUid, delta);
        },
      });
      res.json({ text, usage: latestUsage });
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      const status =
        info.code === "RESOURCE_EXHAUSTED"
          ? 429
          : info.is503
          ? 503
          : info.code === "API_KEY_INVALID" || info.code === "PERMISSION_DENIED"
          ? 403
          : 500;
      res.status(status).json({
        error: info.message,
        code: info.code,
        usage: latestUsage,
      });
    }
  });

  // Crisp 1-sentence AI budget pulse for Budget Overview
  app.post("/api/ai/budget-pulse", async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    let verifiedUid: string | null = null;

    if (token) {
      try {
        verifiedUid = await verifyFirebaseIdToken(token);
      } catch {
        res.status(401).json({ error: "Authentication expired. Please sign in again." });
        return;
      }
    }

    const body = req.body as Partial<BudgetPulsePayload> | undefined;
    if (!body || !body.cycle || !Array.isArray(body.categories) || !Array.isArray(body.tags)) {
      res.status(400).json({ error: "Invalid budget pulse request." });
      return;
    }

    const payload: BudgetPulsePayload = {
      language: body.language === "it" ? "it" : "en",
      currencySymbol: typeof body.currencySymbol === "string" ? body.currencySymbol.slice(0, 6) : "€",
      cycle: body.cycle,
      global: body.global ?? null,
      categories: body.categories.slice(0, 15),
      tags: body.tags.slice(0, 12),
      highlights: Array.isArray(body.highlights) ? body.highlights.slice(0, 8) : undefined,
    };

    let latestUsage: AIUsageSummary | null = null;

    try {
      const sentence = await generateBudgetPulse({
        payload,
        onAttemptUsage: async (delta) => {
          latestUsage = await recordChatUsage(verifiedUid, delta);
        },
      });
      res.json({ sentence, usage: latestUsage });
    } catch (err) {
      const info = extractGeminiErrorInfo(err);
      const status =
        info.code === "RESOURCE_EXHAUSTED"
          ? 429
          : info.is503
          ? 503
          : info.code === "API_KEY_INVALID" || info.code === "PERMISSION_DENIED"
          ? 403
          : 500;
      res.status(status).json({
        error: info.message,
        code: info.code,
        usage: latestUsage,
      });
    }
  });

  const server = http.createServer(app);

  // Mount Vite middleware in development or static dist in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: { server },
        allowedHosts: true,
        ws: {
          server,
          path: "/__vite_hmr",
        },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve("dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    try {
      const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
      if (url.pathname === "/ws/live") {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  const LIVE_MODEL = "gemini-4-live";

  wss.on("connection", (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<ReturnType<typeof getLiveGeminiClient>["live"]["connect"]>> | null = null;
    let isConnecting = false;
    let setupCompleted = false;
    let isClosing = false;
    let verifiedUid: string | null = null;
    let sessionStartedAt = 0;
    let usageRecorded = false;
    let silenceTimer: ReturnType<typeof setTimeout> | null = null;
    let maxDurationTimer: ReturnType<typeof setTimeout> | null = null;

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const clearVoiceTimers = () => {
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
      if (maxDurationTimer) {
        clearTimeout(maxDurationTimer);
        maxDurationTimer = null;
      }
    };

    const finalizeAndCleanup = async () => {
      if (isClosing) return;
      isClosing = true;
      clearVoiceTimers();

      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }

      if (!usageRecorded && sessionStartedAt > 0) {
        usageRecorded = true;
        const elapsedSeconds = Math.max(1, Math.round((Date.now() - sessionStartedAt) / 1000));
        try {
          const usage = await recordVoiceUsage(verifiedUid, elapsedSeconds);
          sendToClient({ type: "usage", usage });
        } catch {
          // Ignore usage persistence failures on socket teardown
        }
      }

      if (
        clientWs.readyState === WebSocket.OPEN ||
        clientWs.readyState === WebSocket.CONNECTING
      ) {
        try {
          clientWs.close();
        } catch {
          // Ignore close errors
        }
      }
    };

    const resetSilenceTimer = () => {
      if (isClosing) return;
      if (silenceTimer) {
        clearTimeout(silenceTimer);
      }
      silenceTimer = setTimeout(() => {
        sendToClient({
          type: "autoDisconnect",
          reason: "silence_timeout",
          message: "Voice disconnected after 30 seconds without speech.",
        });
        void finalizeAndCleanup();
      }, VOICE_SILENCE_TIMEOUT_MS);
    };

    const markReady = () => {
      if (isClosing || setupCompleted) return;
      setupCompleted = true;
      sessionStartedAt = Date.now();
      resetSilenceTimer();
      maxDurationTimer = setTimeout(() => {
        sendToClient({
          type: "autoDisconnect",
          reason: "max_duration",
          message: "Voice session ended after 5 minutes.",
        });
        void finalizeAndCleanup();
      }, VOICE_MAX_DURATION_MS);
      sendToClient({ type: "ready", model: LIVE_MODEL });
    };

    clientWs.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          idToken?: string;
          ledgerContext?: string;
          audio?: string;
          hasSpeech?: boolean;
          text?: string;
          responses?: Array<{
            id?: string;
            name: string;
            response: Record<string, unknown>;
          }>;
        };

        if (msg.type === "init") {
          if (liveSession || isConnecting || isClosing) return;
          isConnecting = true;

          try {
            if (typeof msg.idToken === "string" && msg.idToken.trim()) {
              try {
                verifiedUid = await verifyFirebaseIdToken(msg.idToken.trim());
              } catch {
                sendToClient({
                  type: "error",
                  code: "UNAUTHENTICATED",
                  message: "Authentication expired. Please sign in again.",
                });
                void finalizeAndCleanup();
                return;
              }
            }

            const ai = getLiveGeminiClient();
            const systemInstruction = buildSkeiSystemInstruction(msg.ledgerContext || "", true);

            const connectedSession = await ai.live.connect({
              model: LIVE_MODEL,
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: "Zephyr" },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                tools: [{ functionDeclarations: LEDGER_TOOL_DECLARATIONS }],
                systemInstruction,
              },
              callbacks: {
                onopen: () => {
                  // Wait for setupComplete + liveSession assignment before streaming mic audio
                },
                onmessage: (message: LiveServerMessage) => {
                  if (message.setupComplete && liveSession) {
                    markReady();
                  }

                  const content = message.serverContent;

                  if (content?.inputTranscription?.text) {
                    resetSilenceTimer();
                    sendToClient({
                      type: "inputTranscript",
                      text: content.inputTranscription.text,
                    });
                  }

                  if (content?.outputTranscription?.text) {
                    resetSilenceTimer();
                    sendToClient({
                      type: "outputTranscript",
                      text: content.outputTranscription.text,
                    });
                  }

                  for (const part of content?.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data) {
                      resetSilenceTimer();
                      sendToClient({
                        type: "audio",
                        data: part.inlineData.data,
                      });
                    }
                  }

                  if (content?.interrupted) {
                    sendToClient({ type: "interrupted" });
                  }

                  if (content?.turnComplete) {
                    resetSilenceTimer();
                    sendToClient({ type: "turnComplete" });
                  }

                  if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
                    resetSilenceTimer();
                    sendToClient({
                      type: "toolCall",
                      calls: message.toolCall.functionCalls.map((fc) => ({
                        id: fc.id,
                        name: fc.name || "",
                        args: (fc.args as Record<string, unknown>) || {},
                      })),
                    });
                  }
                },
                onerror: (e: unknown) => {
                  const info = extractGeminiErrorInfo(e);
                  sendToClient({
                    type: "error",
                    code: info.code,
                    message: info.message,
                  });
                },
                onclose: (e?: { code?: number; reason?: string }) => {
                  if (!isClosing) {
                    const code = e?.code;
                    const reason = typeof e?.reason === "string" ? e.reason.trim() : "";
                    if ((code && code !== 1000 && code !== 1001) || !setupCompleted) {
                      sendToClient({
                        type: "error",
                        code: "LIVE_CLOSED",
                        message:
                          reason ||
                          `Live voice connection closed unexpectedly${code ? ` (${code})` : ""}.`,
                      });
                    } else {
                      sendToClient({ type: "closed" });
                    }
                  }
                  void finalizeAndCleanup();
                },
              },
            });

            if (isClosing) {
              try {
                connectedSession.close();
              } catch {
                // Ignore close errors
              }
              return;
            }

            liveSession = connectedSession;
            // Ensure ready fires once session is assigned (setupComplete often arrives just before connect() resolves)
            markReady();
          } catch (err) {
            const info = extractGeminiErrorInfo(err);
            sendToClient({
              type: "error",
              code: info.code,
              message: info.message,
            });
            void finalizeAndCleanup();
          } finally {
            isConnecting = false;
          }
          return;
        }

        if (!liveSession || isClosing) return;

        if (msg.type === "audio" && typeof msg.audio === "string" && msg.audio.length > 0) {
          if (msg.hasSpeech) {
            resetSilenceTimer();
          }
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.audio,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
          resetSilenceTimer();
          liveSession.sendRealtimeInput({ text: msg.text.trim() });
        } else if (msg.type === "toolResponse" && Array.isArray(msg.responses)) {
          resetSilenceTimer();
          liveSession.sendToolResponse({
            functionResponses: msg.responses.map((r) => ({
              id: r.id,
              name: r.name,
              response: r.response,
            })),
          });
        }
      } catch (err) {
        const info = extractGeminiErrorInfo(err);
        sendToClient({
          type: "error",
          code: info.code,
          message: info.message,
        });
      }
    });

    clientWs.on("close", () => {
      void finalizeAndCleanup();
    });
    clientWs.on("error", () => {
      void finalizeAndCleanup();
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Skei server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Skei server:", err);
  process.exit(1);
});
