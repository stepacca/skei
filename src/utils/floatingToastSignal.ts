import { useEffect, useState } from 'react';

const toastLiftBySource = new Map<string, number>();
const listeners = new Set<(liftPx: number) => void>();

function getMaxLiftPx(): number {
  let max = 0;
  for (const val of toastLiftBySource.values()) {
    if (val > max) max = val;
  }
  return max;
}

function notifyListeners() {
  const next = getMaxLiftPx();
  for (const listener of listeners) {
    listener(next);
  }
}

export function setFloatingToastLift(sourceId: string, liftPx: number) {
  const normalized = Math.max(0, Math.round(liftPx));
  const prev = toastLiftBySource.get(sourceId) ?? 0;
  if (normalized === 0) {
    if (!toastLiftBySource.has(sourceId)) return;
    toastLiftBySource.delete(sourceId);
  } else {
    if (prev === normalized) return;
    toastLiftBySource.set(sourceId, normalized);
  }
  notifyListeners();
}

export function useFloatingToastLift(): number {
  const [liftPx, setLiftPx] = useState<number>(() => getMaxLiftPx());

  useEffect(() => {
    const sync = (next: number) => setLiftPx(next);
    listeners.add(sync);
    setLiftPx(getMaxLiftPx());
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return liftPx;
}
