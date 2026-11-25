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
  getLiveGeminiClient,
  streamChatWithTools,
  type ResolvedTier,
  type RoutingMode,
} from "./server/gemini.ts";

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "10mb" }));

  // Health probe
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Streaming multi-turn chat endpoint with client-executed ledger tool bridge
  app.post("/api/ai/chat", async (req, res) => {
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
      });
      sendEvent({ type: "done" });
    } catch (err) {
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

  // Mount Vite middleware in development or static dist in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    try {
      const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
      if (url.pathname === "/ws/live") {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
        });
      }
      // Let Vite middleware handle any other upgrade requests (or ignore)
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<ReturnType<typeof getLiveGeminiClient>["live"]["connect"]>> | null = null;
    let isClosing = false;

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    };

    clientWs.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          ledgerContext?: string;
          audio?: string;
          text?: string;
          responses?: Array<{
            id?: string;
            name: string;
            response: Record<string, unknown>;
          }>;
        };

        if (msg.type === "init") {
          if (liveSession) return;
          const ai = getLiveGeminiClient();
          const systemInstruction = buildSkeiSystemInstruction(msg.ledgerContext || "", true);

          liveSession = await ai.live.connect({
            model: "gemini-3.8-live",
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
                sendToClient({ type: "ready", model: "gemini-3.8-live" });
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;

                if (content?.inputTranscription?.text) {
                  sendToClient({
                    type: "inputTranscript",
                    text: content.inputTranscription.text,
                  });
                }

                if (content?.outputTranscription?.text) {
                  sendToClient({
                    type: "outputTranscript",
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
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
                  sendToClient({ type: "turnComplete" });
                }

                if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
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
              onclose: () => {
                if (!isClosing) {
                  sendToClient({ type: "closed" });
                }
                cleanup();
              },
            },
          });
          return;
        }

        if (!liveSession) return;

        if (msg.type === "audio" && typeof msg.audio === "string" && msg.audio.length > 0) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.audio,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
          liveSession.sendRealtimeInput({ text: msg.text.trim() });
        } else if (msg.type === "toolResponse" && Array.isArray(msg.responses)) {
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

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Skei server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Skei server:", err);
  process.exit(1);
});
