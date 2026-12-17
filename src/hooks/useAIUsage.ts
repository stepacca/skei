import { useState, useEffect, useCallback } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, refreshAuthToken, handleFirestoreError, OperationType } from '../lib/firebase';
import { useLedger } from '../context/LedgerContext';

export const DAILY_CHAT_LIMIT = 300;
export const DAILY_VOICE_MINUTE_LIMIT = 10;
export const PACIFIC_TIMEZONE = 'America/Los_Angeles';

const USAGE_EVENT_NAME = 'skei-ai-usage-update';

export interface AIUsageSnapshot {
  date: string;
  chatRequests: number;
  voiceSeconds: number;
  voiceMinutes: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  chatLimit: number;
  voiceMinuteLimit: number;
  persisted?: boolean;
  updatedAt?: string;
}

export function getPacificDateString(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PACIFIC_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Returns the exact Date instant for the next midnight in America/Los_Angeles,
 * accounting cleanly for PST (UTC-8) and PDT (UTC-7) transitions.
 */
export function getNextPacificMidnight(now = new Date()): Date {
  const todayPt = getPacificDateString(now);
  const [y, m, d] = todayPt.split('-').map(Number);
  const targetUtcDate = new Date(Date.UTC(y, m - 1, d + 1, 0, 0, 0));
  const tomorrowPt = targetUtcDate.toISOString().slice(0, 10);

  // Midnight PT is always between 07:00 UTC and 08:00 UTC
  for (const utcHour of [7, 8, 9, 6]) {
    const candidate = new Date(Date.UTC(y, m - 1, d + 1, utcHour, 0, 0));
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: PACIFIC_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(candidate);
    const ptYear = parts.find((p) => p.type === 'year')?.value;
    const ptMonth = parts.find((p) => p.type === 'month')?.value;
    const ptDay = parts.find((p) => p.type === 'day')?.value;
    const ptHour = parts.find((p) => p.type === 'hour')?.value;
    if (`${ptYear}-${ptMonth}-${ptDay}` === tomorrowPt && ptHour === '00') {
      return candidate;
    }
  }

  return new Date(Date.UTC(y, m - 1, d + 1, 8, 0, 0));
}

export function getPacificResetLabel(now = new Date()): string {
  const nextMidnight = getNextPacificMidnight(now);
  const localTime = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(nextMidnight);
  return `Resets midnight PT (${localTime} local)`;
}

export function publishAIUsageUpdate(usage: AIUsageSnapshot) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AIUsageSnapshot>(USAGE_EVENT_NAME, { detail: usage }));
  }
}

function emptyUsage(date: string): AIUsageSnapshot {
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
  };
}

export function useAIUsage() {
  const { currentUser } = useLedger();
  const [pacificDate, setPacificDate] = useState<string>(() => getPacificDateString());
  const [usage, setUsage] = useState<AIUsageSnapshot>(() => emptyUsage(getPacificDateString()));

  // Roll over automatically if midnight Pacific passes while open
  useEffect(() => {
    const syncDate = () => {
      const next = getPacificDateString();
      setPacificDate((prev) => {
        if (prev !== next) {
          setUsage(emptyUsage(next));
          return next;
        }
        return prev;
      });
    };

    const timer = window.setInterval(syncDate, 60_000);
    window.addEventListener('focus', syncDate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncDate);
    };
  }, []);

  const refreshUsage = useCallback(async () => {
    if (!currentUser) return;
    try {
      const token = await refreshAuthToken();
      if (!token) return;
      const res = await fetch('/api/ai/usage', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as AIUsageSnapshot;
      if (data && data.date === getPacificDateString()) {
        setUsage((prev) => ({
          ...prev,
          ...data,
          chatRequests: Math.max(prev.chatRequests, data.chatRequests || 0),
          voiceSeconds: Math.max(prev.voiceSeconds, data.voiceSeconds || 0),
          voiceMinutes: Math.max(prev.voiceMinutes, data.voiceMinutes || 0),
        }));
      }
    } catch {
      // Non-critical fallback
    }
  }, [currentUser]);

  // Real-time Firestore listener for users/{uid}/aiUsage/{pacificDate}
  useEffect(() => {
    if (!currentUser?.uid) {
      setUsage(emptyUsage(pacificDate));
      return;
    }

    const docPath = `users/${currentUser.uid}/aiUsage/${pacificDate}`;
    const docRef = doc(db, 'users', currentUser.uid, 'aiUsage', pacificDate);

    const unsubscribe = onSnapshot(
      docRef,
      (snap) => {
        if (!snap.exists()) {
          void refreshUsage();
          return;
        }
        const data = snap.data();
        const voiceSeconds = Number(data.voiceSeconds || 0);
        const voiceMinutes =
          typeof data.voiceMinutes === 'number'
            ? data.voiceMinutes
            : Math.round((voiceSeconds / 60) * 10) / 10;

        setUsage({
          date: pacificDate,
          chatRequests: Number(data.chatRequests || 0),
          voiceSeconds,
          voiceMinutes,
          inputTokens: Number(data.inputTokens || 0),
          outputTokens: Number(data.outputTokens || 0),
          totalTokens: Number(data.totalTokens || 0),
          chatLimit: DAILY_CHAT_LIMIT,
          voiceMinuteLimit: DAILY_VOICE_MINUTE_LIMIT,
          persisted: true,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, docPath);
      }
    );

    void refreshUsage();
    return () => unsubscribe();
  }, [currentUser?.uid, pacificDate, refreshUsage]);

  // Listen to immediate SSE / WebSocket usage pushes from current session
  useEffect(() => {
    const onUsageEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<AIUsageSnapshot>).detail;
      if (!detail || detail.date !== pacificDate) return;
      setUsage((prev) => ({
        ...prev,
        ...detail,
      }));
    };
    window.addEventListener(USAGE_EVENT_NAME, onUsageEvent);
    return () => window.removeEventListener(USAGE_EVENT_NAME, onUsageEvent);
  }, [pacificDate]);

  return {
    usage,
    pacificDate,
    refreshUsage,
    resetLabel: getPacificResetLabel(),
  };
}
