import { getAdminFirestore } from "./firebaseAdmin.ts";

export const DAILY_CHAT_LIMIT = 300;
export const DAILY_VOICE_MINUTE_LIMIT = 10;
export const PACIFIC_TIMEZONE = "America/Los_Angeles";

export interface AIUsageSummary {
  date: string;
  chatRequests: number;
  voiceSeconds: number;
  voiceMinutes: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  chatLimit: number;
  voiceMinuteLimit: number;
  persisted: boolean;
  updatedAt: string;
}

const memoryStore = new Map<string, AIUsageSummary>();
let hasWarnedIam = false;

export function getPacificDateString(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PACIFIC_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function emptyUsage(date: string, persisted: boolean): AIUsageSummary {
  return {
    date,
    chatRequests: 0,
    voiceSeconds: 0,
    voiceMinutes: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    chatLimit: DAILY_CHAT_LIMIT,
    voiceMinuteLimit: DAILY_VOICE_MINUTE_LIMIT,
    persisted,
    updatedAt: new Date().toISOString(),
  };
}

function toVoiceMinutes(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.round((seconds / 60) * 10) / 10;
}

function warnIfIamDenied(err: unknown) {
  if (hasWarnedIam) return;
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("PERMISSION_DENIED") || msg.includes("7 ")) {
    hasWarnedIam = true;
    console.warn(
      "[aiUsage] Firestore Admin write/read denied (grant roles/datastore.user to the preview service account in IAM). Using in-memory session counters until granted."
    );
  } else {
    console.warn("[aiUsage] Firestore operation failed:", msg);
  }
}

export async function getDailyUsage(uid: string | null): Promise<AIUsageSummary> {
  const date = getPacificDateString();
  const key = `${uid || "guest"}::${date}`;
  const cached = memoryStore.get(key);

  if (!uid) {
    return cached || emptyUsage(date, false);
  }

  const db = getAdminFirestore();
  if (!db) {
    return cached || emptyUsage(date, false);
  }

  try {
    const snap = await db.doc(`users/${uid}/aiUsage/${date}`).get();
    if (!snap.exists) {
      return cached ? { ...cached, persisted: true } : emptyUsage(date, true);
    }
    const data = snap.data() || {};
    const voiceSeconds = Number(data.voiceSeconds || 0);
    const summary: AIUsageSummary = {
      date,
      chatRequests: Number(data.chatRequests || 0),
      voiceSeconds,
      voiceMinutes:
        typeof data.voiceMinutes === "number"
          ? data.voiceMinutes
          : toVoiceMinutes(voiceSeconds),
      inputTokens: Number(data.inputTokens || 0),
      outputTokens: Number(data.outputTokens || 0),
      totalTokens: Number(data.totalTokens || 0),
      chatLimit: DAILY_CHAT_LIMIT,
      voiceMinuteLimit: DAILY_VOICE_MINUTE_LIMIT,
      persisted: true,
      updatedAt:
        typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
    };
    memoryStore.set(key, summary);
    return summary;
  } catch (err) {
    warnIfIamDenied(err);
    return cached || emptyUsage(date, false);
  }
}

export async function recordChatUsage(
  uid: string | null,
  delta: {
    requests: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  }
): Promise<AIUsageSummary> {
  const date = getPacificDateString();
  const key = `${uid || "guest"}::${date}`;
  const addRequests = Math.max(0, Math.round(delta.requests || 0));
  const addInput = Math.max(0, Math.round(delta.inputTokens || 0));
  const addOutput = Math.max(0, Math.round(delta.outputTokens || 0));
  const addTotal = Math.max(0, Math.round(delta.totalTokens || addInput + addOutput));
  const nowIso = new Date().toISOString();

  const current = memoryStore.get(key) || emptyUsage(date, false);
  const optimistic: AIUsageSummary = {
    ...current,
    date,
    chatRequests: current.chatRequests + addRequests,
    inputTokens: current.inputTokens + addInput,
    outputTokens: current.outputTokens + addOutput,
    totalTokens: current.totalTokens + addTotal,
    updatedAt: nowIso,
  };
  memoryStore.set(key, optimistic);

  if (!uid) {
    return optimistic;
  }

  const db = getAdminFirestore();
  if (!db) {
    return optimistic;
  }

  try {
    const docRef = db.doc(`users/${uid}/aiUsage/${date}`);
    const persistedSummary = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const existing = snap.exists ? snap.data() || {} : {};
      const nextVoiceSeconds = Number(existing.voiceSeconds || 0);
      const nextData = {
        date,
        chatRequests: Number(existing.chatRequests || 0) + addRequests,
        voiceSeconds: nextVoiceSeconds,
        voiceMinutes:
          typeof existing.voiceMinutes === "number"
            ? existing.voiceMinutes
            : toVoiceMinutes(nextVoiceSeconds),
        inputTokens: Number(existing.inputTokens || 0) + addInput,
        outputTokens: Number(existing.outputTokens || 0) + addOutput,
        totalTokens: Number(existing.totalTokens || 0) + addTotal,
        updatedAt: nowIso,
      };
      tx.set(docRef, nextData, { merge: true });
      return {
        ...nextData,
        chatLimit: DAILY_CHAT_LIMIT,
        voiceMinuteLimit: DAILY_VOICE_MINUTE_LIMIT,
        persisted: true,
      } satisfies AIUsageSummary;
    });
    memoryStore.set(key, persistedSummary);
    return persistedSummary;
  } catch (err) {
    warnIfIamDenied(err);
    return optimistic;
  }
}

export async function recordVoiceUsage(
  uid: string | null,
  durationSeconds: number
): Promise<AIUsageSummary> {
  const date = getPacificDateString();
  const key = `${uid || "guest"}::${date}`;
  const addSeconds = Math.max(0, Math.round(durationSeconds || 0));
  const nowIso = new Date().toISOString();

  const current = memoryStore.get(key) || emptyUsage(date, false);
  const nextMemSeconds = current.voiceSeconds + addSeconds;
  const optimistic: AIUsageSummary = {
    ...current,
    date,
    voiceSeconds: nextMemSeconds,
    voiceMinutes: toVoiceMinutes(nextMemSeconds),
    updatedAt: nowIso,
  };
  memoryStore.set(key, optimistic);

  if (!uid || addSeconds === 0) {
    return optimistic;
  }

  const db = getAdminFirestore();
  if (!db) {
    return optimistic;
  }

  try {
    const docRef = db.doc(`users/${uid}/aiUsage/${date}`);
    const persistedSummary = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const existing = snap.exists ? snap.data() || {} : {};
      const nextSeconds = Number(existing.voiceSeconds || 0) + addSeconds;
      const nextMinutes = toVoiceMinutes(nextSeconds);
      const nextData = {
        date,
        chatRequests: Number(existing.chatRequests || 0),
        voiceSeconds: nextSeconds,
        voiceMinutes: nextMinutes,
        inputTokens: Number(existing.inputTokens || 0),
        outputTokens: Number(existing.outputTokens || 0),
        totalTokens: Number(existing.totalTokens || 0),
        updatedAt: nowIso,
      };
      tx.set(docRef, nextData, { merge: true });
      return {
        ...nextData,
        chatLimit: DAILY_CHAT_LIMIT,
        voiceMinuteLimit: DAILY_VOICE_MINUTE_LIMIT,
        persisted: true,
      } satisfies AIUsageSummary;
    });
    memoryStore.set(key, persistedSummary);
    return persistedSummary;
  } catch (err) {
    warnIfIamDenied(err);
    return optimistic;
  }
}
