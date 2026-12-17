import { useEffect, useRef, useState } from 'react';

async function probeServerReachable(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = window.setTimeout(() => controller?.abort(), 2500);
  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    return res.ok || res.status > 0;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const offlineVerifyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let isMounted = true;

    const clearVerifyTimer = () => {
      if (offlineVerifyTimerRef.current !== null) {
        window.clearTimeout(offlineVerifyTimerRef.current);
        offlineVerifyTimerRef.current = null;
      }
    };

    const verifyOfflineAfterDelay = (delayMs: number) => {
      clearVerifyTimer();
      offlineVerifyTimerRef.current = window.setTimeout(async () => {
        offlineVerifyTimerRef.current = null;
        if (!isMounted) return;
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          setIsOnline(true);
          return;
        }
        const reachable = await probeServerReachable();
        if (!isMounted) return;
        setIsOnline(reachable);
      }, delayMs);
    };

    const handleOnline = () => {
      clearVerifyTimer();
      if (isMounted) setIsOnline(true);
    };

    const handleOffline = () => {
      verifyOfflineAfterDelay(1500);
    };

    const handleResumeCheck = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        clearVerifyTimer();
        if (isMounted) setIsOnline(true);
      } else {
        verifyOfflineAfterDelay(250);
      }
    };

    // On initial mount, if navigator.onLine reports false, double-check via server probe
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      verifyOfflineAfterDelay(250);
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleResumeCheck);
    window.addEventListener('pageshow', handleResumeCheck);
    document.addEventListener('visibilitychange', handleResumeCheck);

    return () => {
      isMounted = false;
      clearVerifyTimer();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleResumeCheck);
      window.removeEventListener('pageshow', handleResumeCheck);
      document.removeEventListener('visibilitychange', handleResumeCheck);
    };
  }, []);

  return isOnline;
}
