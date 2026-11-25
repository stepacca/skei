import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useId } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { TrendingUp, TrendingDown, ChevronDown, LineChart } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { APP_DATE_LOCALE } from '../utils/format';

export type ChartRange = '1M' | '3M' | '6M' | '1Y' | 'ALL';

interface BalancePoint {
  key: string;
  label: string;
  shortLabel: string;
  balance: number;
  bucketDelta: number;
  txCount: number;
}

const toLocalDateStr = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const parseLocalDate = (dateStr: string): Date => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

/**
 * Fritsch-Carlson monotone cubic interpolation for SVG path generation.
 * Ensures smooth curves without unnatural overshoot on flat balance plateaus.
 */
function buildMonotonePath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  if (coords.length === 2) {
    return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)} L ${coords[1].x.toFixed(2)} ${coords[1].y.toFixed(2)}`;
  }

  const n = coords.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(0.0001, coords[i + 1].x - coords[i].x);
    const dyi = coords[i + 1].y - coords[i].y;
    dx.push(dxi);
    dy.push(dyi);
    slopes.push(dyi / dxi);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const common = dx[i - 1] + dx[i];
      tangents[i] =
        (3 * common) /
        ((common + dx[i]) / slopes[i - 1] + (common + dx[i - 1]) / slopes[i]);
    }
  }

  let d = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = coords[i].x + h;
    const cp1y = coords[i].y + h * tangents[i];
    const cp2x = coords[i + 1].x - h;
    const cp2y = coords[i + 1].y - h * tangents[i + 1];
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${coords[i + 1].x.toFixed(2)} ${coords[i + 1].y.toFixed(2)}`;
  }
  return d;
}

const RANGE_OPTIONS: Array<{ id: ChartRange; label: string }> = [
  { id: '1M', label: '1M' },
  { id: '3M', label: '3M' },
  { id: '6M', label: '6M' },
  { id: '1Y', label: '1Y' },
  { id: 'ALL', label: 'All' },
];

interface NetBalanceChartProps {
  openSignal?: number;
}

export const NetBalanceChart: React.FC<NetBalanceChartProps> = ({ openSignal }) => {
  const { accounts, transactions, totalNetWorth, formatEUR, mainCurrencySymbol } = useLedger();

  const [isExpanded, setIsExpanded] = useState(false);
  const [isBodyAnimating, setIsBodyAnimating] = useState(false);
  const [range, setRange] = useState<ChartRange>('1M');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const chartAreaRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [tooltipWidth, setTooltipWidth] = useState<number>(176);
  const [chartSize, setChartSize] = useState<{ width: number; height: number }>({
    width: 640,
    height: 132,
  });

  const gradientId = useId();

  useEffect(() => {
    if (openSignal && openSignal > 0) {
      setIsExpanded(true);
      setActiveIndex(null);
    }
  }, [openSignal]);

  useEffect(() => {
    if (!isExpanded) return;
    const el = chartAreaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setChartSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };

    update();
    const raf = window.requestAnimationFrame(update);
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [isExpanded, openSignal]);

  const activeAccounts = useMemo(() => accounts.filter(a => !a.isArchived), [accounts]);

  // Build chronologically sorted balance series matching LedgerContext.calculatedBalances
  const series = useMemo<BalancePoint[]>(() => {
    const activeIds = new Set(activeAccounts.map(a => a.id));
    const baseInitial = activeAccounts.reduce(
      (sum, a) => sum + (Number(a.initialBalance) || 0),
      0
    );

    const txEvents = transactions
      .filter(tx => Boolean(tx.date))
      .map(tx => {
        let delta = 0;
        if (tx.varianceTag !== 'unrecovered_discount') {
          const amt = Number(tx.amount) || 0;
          if (tx.type === 'expense') {
            if (activeIds.has(tx.accountId)) delta -= amt;
          } else if (tx.type === 'income') {
            if (activeIds.has(tx.accountId)) delta += amt;
          } else if (tx.type === 'transfer') {
            if (activeIds.has(tx.accountId)) delta -= amt;
            if (tx.toAccountId && activeIds.has(tx.toAccountId)) {
              const recv = typeof tx.receivedAmount === 'number' ? tx.receivedAmount : amt;
              delta += recv;
            }
          }
        }
        return { date: tx.date, delta };
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayStr = toLocalDateStr(today);
    const latestTxDateStr = txEvents.length > 0 ? txEvents[txEvents.length - 1].date : todayStr;
    const endDateStr = latestTxDateStr > todayStr ? latestTxDateStr : todayStr;
    const endDate = parseLocalDate(endDateStr);

    const earliestTxDateStr = txEvents.length > 0 ? txEvents[0].date : todayStr;

    let windowStartDate = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
    if (range === '1M') {
      windowStartDate.setDate(windowStartDate.getDate() - 29);
    } else if (range === '3M') {
      windowStartDate.setMonth(windowStartDate.getMonth() - 3);
      windowStartDate.setDate(windowStartDate.getDate() + 1);
    } else if (range === '6M') {
      windowStartDate.setMonth(windowStartDate.getMonth() - 6);
      windowStartDate.setDate(windowStartDate.getDate() + 1);
    } else if (range === '1Y') {
      windowStartDate.setFullYear(windowStartDate.getFullYear() - 1);
      windowStartDate.setDate(windowStartDate.getDate() + 1);
    } else {
      const earliest = parseLocalDate(earliestTxDateStr);
      windowStartDate = earliest < endDate ? earliest : new Date(endDate);
      // Keep at least a 14-day daily window for short histories and guard against extreme multi-decade outlier dates
      const minSpan = new Date(endDate);
      minSpan.setDate(minSpan.getDate() - 13);
      if (windowStartDate > minSpan) windowStartDate = minSpan;
      const maxSpan = new Date(endDate);
      maxSpan.setFullYear(maxSpan.getFullYear() - 10);
      if (windowStartDate < maxSpan) windowStartDate = maxSpan;
    }

    interface BucketDef {
      key: string;
      startStr: string;
      endStr: string;
      label: string;
      shortLabel: string;
    }

    const buckets: BucketDef[] = [];
    const spansMultipleYears = windowStartDate.getFullYear() !== endDate.getFullYear();

    const cursor = new Date(
      windowStartDate.getFullYear(),
      windowStartDate.getMonth(),
      windowStartDate.getDate()
    );
    while (cursor <= endDate) {
      const dStr = toLocalDateStr(cursor);
      buckets.push({
        key: dStr,
        startStr: dStr,
        endStr: dStr,
        label: cursor.toLocaleDateString(APP_DATE_LOCALE, {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
        shortLabel: cursor.toLocaleDateString(APP_DATE_LOCALE, {
          day: 'numeric',
          month: 'short',
          ...(spansMultipleYears ? { year: '2-digit' } : {}),
        }),
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    if (buckets.length === 0) return [];

    let running = baseInitial;
    let txIdx = 0;
    const firstStartStr = buckets[0].startStr;

    while (txIdx < txEvents.length && txEvents[txIdx].date < firstStartStr) {
      running += txEvents[txIdx].delta;
      txIdx++;
    }

    const points: BalancePoint[] = [];
    for (const b of buckets) {
      let bucketDelta = 0;
      let txCount = 0;
      while (txIdx < txEvents.length && txEvents[txIdx].date <= b.endStr) {
        bucketDelta += txEvents[txIdx].delta;
        txCount += 1;
        txIdx++;
      }
      running += bucketDelta;
      points.push({
        key: b.key,
        label: b.label,
        shortLabel: b.shortLabel,
        balance: Math.round(running * 100) / 100,
        bucketDelta: Math.round(bucketDelta * 100) / 100,
        txCount,
      });
    }

    return points;
  }, [activeAccounts, transactions, range]);

  const startBalance = series.length > 0 ? series[0].balance - series[0].bucketDelta : totalNetWorth;
  const endBalance = series.length > 0 ? series[series.length - 1].balance : totalNetWorth;
  const periodChange = Math.round((endBalance - startBalance) * 100) / 100;
  const periodPct =
    Math.abs(startBalance) > 0.01 ? (periodChange / Math.abs(startBalance)) * 100 : null;
  const isPositiveTrend = periodChange >= 0;

  const activePoint =
    activeIndex !== null && activeIndex >= 0 && activeIndex < series.length
      ? series[activeIndex]
      : null;

  const displayedBalance = activePoint ? activePoint.balance : totalNetWorth;
  const displayedDelta = activePoint ? activePoint.bucketDelta : periodChange;
  const displayedIsUp = displayedDelta >= 0;

  const padLeft = 48;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 20;
  const plotW = Math.max(80, chartSize.width - padLeft - padRight);
  const plotH = Math.max(48, chartSize.height - padTop - padBottom);

  const { yMin, yMax, yTicks, coords, linePath, areaPath, zeroY } = useMemo(() => {
    if (series.length === 0) {
      return {
        yMin: 0,
        yMax: 100,
        yTicks: [0, 50, 100],
        coords: [] as Array<{ x: number; y: number }>,
        linePath: '',
        areaPath: '',
        zeroY: null as number | null,
      };
    }

    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (const pt of series) {
      if (pt.balance < rawMin) rawMin = pt.balance;
      if (pt.balance > rawMax) rawMax = pt.balance;
    }

    let minV = rawMin;
    let maxV = rawMax;
    if (Math.abs(maxV - minV) < 0.01) {
      const cushion = Math.max(50, Math.abs(maxV) * 0.12);
      minV = maxV - cushion;
      maxV = maxV + cushion;
    } else {
      const pad = (maxV - minV) * 0.14;
      minV -= pad;
      maxV += pad;
    }

    const span = Math.max(0.01, maxV - minV);
    const toY = (val: number) => padTop + plotH - ((val - minV) / span) * plotH;

    const pts = series.map((pt, i) => {
      const x =
        series.length === 1
          ? padLeft + plotW / 2
          : padLeft + (i / (series.length - 1)) * plotW;
      const y = toY(pt.balance);
      return { x, y };
    });

    const line = buildMonotonePath(pts);
    const baselineY = padTop + plotH;
    const area =
      pts.length >= 2
        ? `${line} L ${pts[pts.length - 1].x.toFixed(2)} ${baselineY.toFixed(2)} L ${pts[0].x.toFixed(2)} ${baselineY.toFixed(2)} Z`
        : '';

    const ticks = [minV, (minV + maxV) / 2, maxV];
    const zY = minV < 0 && maxV > 0 ? toY(0) : null;

    return { yMin: minV, yMax: maxV, yTicks: ticks, coords: pts, linePath: line, areaPath: area, zeroY: zY };
  }, [series, plotW, plotH]);

  const xTickIndices = useMemo(() => {
    const n = series.length;
    if (n === 0) return [];
    if (n === 1) return [0];
    const maxLabels = chartSize.width < 400 ? 4 : 6;
    if (n <= maxLabels) return series.map((_, i) => i);

    const indices = new Set<number>([0, n - 1]);
    const steps = maxLabels - 1;
    for (let s = 1; s < steps; s++) {
      indices.add(Math.round((s / steps) * (n - 1)));
    }
    return Array.from(indices).sort((a, b) => a - b);
  }, [series, chartSize.width]);

  const formatCompactAxis = (val: number): string => {
    const sign = val < 0 ? '-' : '';
    const abs = Math.abs(val);
    if (abs >= 1_000_000) {
      const s = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',');
      return `${sign}${mainCurrencySymbol}${s}M`;
    }
    if (abs >= 1_000) {
      const s = (abs / 1_000)
        .toFixed(abs >= 10_000 ? 0 : 1)
        .replace(/\.0$/, '')
        .replace('.', ',');
      return `${sign}${mainCurrencySymbol}${s}k`;
    }
    return `${sign}${mainCurrencySymbol}${Math.round(abs)}`;
  };

  const updateIndexFromClientX = (clientX: number) => {
    const el = chartAreaRef.current;
    if (!el || series.length === 0) return;
    const rect = el.getBoundingClientRect();
    const relX = clientX - rect.left - padLeft;
    const ratio = Math.max(0, Math.min(1, relX / Math.max(1, plotW)));
    const idx = series.length === 1 ? 0 : Math.round(ratio * (series.length - 1));
    setActiveIndex(idx);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    updateIndexFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    updateIndexFromClientX(e.clientX);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (series.length === 0) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveIndex(prev => (prev === null ? series.length - 1 : Math.max(0, prev - 1)));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveIndex(prev => (prev === null ? 0 : Math.min(series.length - 1, prev + 1)));
    } else if (e.key === 'Escape') {
      setActiveIndex(null);
    }
  };

  const strokeColor = isPositiveTrend ? '#10b981' : '#f43f5e';
  const activeCoord = activeIndex !== null ? coords[activeIndex] : null;
  const lastCoord = coords.length > 0 ? coords[coords.length - 1] : null;

  useLayoutEffect(() => {
    if (!activePoint || !tooltipRef.current) return;
    const w = Math.round(tooltipRef.current.getBoundingClientRect().width);
    if (w > 0 && Math.abs(w - tooltipWidth) > 1) {
      setTooltipWidth(w);
    }
  }, [activePoint, tooltipWidth]);

  // Place tooltip above the plot box ("high end") and flip cleanly left/right of the crosshair so it is always visible
  const tooltipLeftPx = useMemo(() => {
    if (!activeCoord) return 0;
    const plotMidX = padLeft + plotW / 2;
    const gap = 10;
    const rawLeft =
      activeCoord.x < plotMidX
        ? activeCoord.x + gap
        : activeCoord.x - tooltipWidth - gap;
    const maxLeft = Math.max(0, chartSize.width - tooltipWidth);
    return Math.round(Math.max(0, Math.min(maxLeft, rawLeft)));
  }, [activeCoord, chartSize.width, plotW, tooltipWidth]);

  return (
    <div
      data-no-swipe="true"
      className={`bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-xs transition-colors ${
        isExpanded && !isBodyAnimating ? 'overflow-visible' : 'overflow-hidden'
      }`}
    >
      {/* Compact Expandable Net Balance Header */}
      <button
        type="button"
        onClick={() => {
          setIsExpanded(prev => !prev);
          setActiveIndex(null);
        }}
        aria-expanded={isExpanded}
        className={`w-full px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-3 text-left hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer ${
          isExpanded ? 'rounded-t-3xl' : 'rounded-3xl'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="font-semibold text-zinc-600 dark:text-zinc-300">
              {activePoint ? activePoint.label : 'Total Net Balance'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">
              {activePoint
                ? `${activePoint.txCount} ${activePoint.txCount === 1 ? 'movement' : 'movements'}`
                : `All ${activeAccounts.length} ${activeAccounts.length === 1 ? 'account' : 'accounts'}`}
            </span>
          </div>

          <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
            <span className="font-mono text-lg sm:text-xl font-bold tracking-tight text-zinc-950 dark:text-white tabular-nums">
              {formatEUR(displayedBalance)}
            </span>

            <span
              className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums ${
                displayedIsUp
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {displayedIsUp ? (
                <TrendingUp className="w-3 h-3 shrink-0" />
              ) : (
                <TrendingDown className="w-3 h-3 shrink-0" />
              )}
              <span>
                {displayedDelta >= 0 ? '+' : ''}
                {formatEUR(displayedDelta)}
              </span>
              {!activePoint && (
                <span className="text-zinc-400 dark:text-zinc-500 font-normal">
                  {periodPct !== null
                    ? `(${periodPct >= 0 ? '+' : ''}${periodPct.toFixed(1).replace('.', ',')}%, ${range === 'ALL' ? 'All' : range})`
                    : `(${range === 'ALL' ? 'All' : range})`}
                </span>
              )}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[11px] font-semibold shrink-0 whitespace-nowrap">
          <LineChart className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
          <span className="hidden sm:inline">{isExpanded ? 'Hide chart' : 'Over time'}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${
              isExpanded ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {/* Expandable Interactive Balance Over Time Graph */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            key="net-balance-chart-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            onAnimationStart={() => setIsBodyAnimating(true)}
            onAnimationComplete={() => setIsBodyAnimating(false)}
            className={isBodyAnimating ? 'overflow-hidden' : 'overflow-visible'}
          >
            <div className="px-3.5 pb-3.5 pt-2.5 sm:px-4 sm:pb-4 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
              {/* Controls: Range + Daily indicator */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-0.5 text-[11px]">
                  {RANGE_OPTIONS.map(opt => {
                    const isSelected = range === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setRange(opt.id);
                          setActiveIndex(null);
                        }}
                        className={`px-2 py-1 rounded-lg font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'text-zinc-950 dark:text-white bg-zinc-100 dark:bg-zinc-800'
                            : 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <span className="text-[11px] font-mono font-medium text-zinc-400 dark:text-zinc-500 whitespace-nowrap">
                  Daily
                </span>
              </div>

              {/* Interactive SVG Area Chart */}
              <div
                ref={chartAreaRef}
                data-no-swipe="true"
                data-interactive="true"
                tabIndex={0}
                role="img"
                aria-label={`Net balance over time (daily, ${range})`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={() => {}}
                onPointerLeave={() => setActiveIndex(null)}
                onPointerCancel={() => setActiveIndex(null)}
                onKeyDown={handleKeyDown}
                onBlur={() => setActiveIndex(null)}
                className="relative w-full h-[126px] sm:h-[138px] select-none touch-pan-y cursor-crosshair focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 rounded-2xl"
              >
                <AnimatePresence>
                  {activePoint && activeCoord && (
                    <motion.div
                      ref={tooltipRef}
                      key="chart-tooltip"
                      initial={{ opacity: 0, y: 4, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.96 }}
                      transition={{ duration: 0.12 }}
                      style={{ left: `${tooltipLeftPx}px` }}
                      className="pointer-events-none absolute bottom-[calc(100%+6px)] z-40 px-3 py-1.5 rounded-2xl bg-zinc-950/92 dark:bg-white/95 text-white dark:text-zinc-950 border border-white/15 dark:border-zinc-200/80 shadow-[0_12px_28px_-6px_rgba(0,0,0,0.35)] dark:shadow-[0_12px_28px_-6px_rgba(0,0,0,0.65)] leading-tight whitespace-nowrap backdrop-blur-md"
                    >
                      <div className="flex items-center gap-1.5 text-[10px] font-medium text-zinc-300 dark:text-zinc-500">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: strokeColor }}
                        />
                        <span>{activePoint.label}</span>
                      </div>
                      <div className="font-mono text-xs font-bold tabular-nums flex items-center gap-1.5 mt-0.5">
                        <span>{formatEUR(activePoint.balance)}</span>
                        {activePoint.bucketDelta !== 0 && (
                          <span
                            className={`text-[10.5px] font-semibold ${
                              activePoint.bucketDelta > 0
                                ? 'text-emerald-400 dark:text-emerald-600'
                                : 'text-rose-400 dark:text-rose-600'
                            }`}
                          >
                            {activePoint.bucketDelta > 0 ? '+' : ''}
                            {formatEUR(activePoint.bucketDelta)}
                          </span>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <svg
                  width={chartSize.width}
                  height={chartSize.height}
                  viewBox={`0 0 ${chartSize.width} ${chartSize.height}`}
                  className="overflow-visible block"
                >
                  <defs>
                    <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
                      <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {yTicks.map((tickVal, idx) => {
                    const span = Math.max(0.01, yMax - yMin);
                    const y = padTop + plotH - ((tickVal - yMin) / span) * plotH;
                    return (
                      <g key={idx}>
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={padLeft + plotW}
                          y2={y}
                          className="stroke-zinc-200/80 dark:stroke-zinc-800"
                          strokeWidth={1}
                          strokeDasharray={idx === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={padLeft - 6}
                          y={y + 3}
                          textAnchor="end"
                          className="fill-zinc-400 dark:fill-zinc-500 font-mono text-[10px] tabular-nums"
                        >
                          {formatCompactAxis(tickVal)}
                        </text>
                      </g>
                    );
                  })}

                  {zeroY !== null && (
                    <line
                      x1={padLeft}
                      y1={zeroY}
                      x2={padLeft + plotW}
                      y2={zeroY}
                      className="stroke-zinc-400/60 dark:stroke-zinc-600/60"
                      strokeWidth={1}
                      strokeDasharray="2 2"
                    />
                  )}

                  {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}

                  {linePath && (
                    <path
                      d={linePath}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={2.25}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {xTickIndices.map(idx => {
                    const coord = coords[idx];
                    const pt = series[idx];
                    if (!coord || !pt) return null;
                    const anchor =
                      idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle';
                    return (
                      <text
                        key={pt.key}
                        x={coord.x}
                        y={chartSize.height - 4}
                        textAnchor={anchor}
                        className="fill-zinc-400 dark:fill-zinc-500 font-mono text-[10px]"
                      >
                        {pt.shortLabel}
                      </text>
                    );
                  })}

                  {!activeCoord && lastCoord && (
                    <g>
                      <circle
                        cx={lastCoord.x}
                        cy={lastCoord.y}
                        r={5.5}
                        fill={strokeColor}
                        fillOpacity={0.18}
                      />
                      <circle
                        cx={lastCoord.x}
                        cy={lastCoord.y}
                        r={3.2}
                        fill={strokeColor}
                        className="stroke-white dark:stroke-zinc-900"
                        strokeWidth={1.5}
                      />
                    </g>
                  )}

                  {activeCoord && (
                    <g>
                      <line
                        x1={activeCoord.x}
                        y1={-4}
                        x2={activeCoord.x}
                        y2={padTop + plotH}
                        className="stroke-zinc-400 dark:stroke-zinc-500"
                        strokeWidth={1}
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={activeCoord.x}
                        cy={activeCoord.y}
                        r={7}
                        fill={strokeColor}
                        fillOpacity={0.22}
                      />
                      <circle
                        cx={activeCoord.x}
                        cy={activeCoord.y}
                        r={4}
                        fill={strokeColor}
                        className="stroke-white dark:stroke-zinc-900"
                        strokeWidth={2}
                      />
                    </g>
                  )}
                </svg>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
