import React from 'react';
import type { BudgetMeterSnapshot } from '../utils/budgetMath';

interface BudgetProgressBarProps {
  meter: Pick<
    BudgetMeterSnapshot,
    | 'status'
    | 'remaining'
    | 'overage'
    | 'effectiveLimit'
    | 'remainingPercent'
    | 'reservedRemainingPercent'
  >;
  variant?: 'bar' | 'compact' | 'edge';
  inverse?: boolean;
  className?: string;
}

/**
 * Countdown-style budget bar:
 * - Full green when full budget remains
 * - Shrinks down as spending/commitments grow
 * - Shifts to orangish in warning zone (>= 80% used / <= 20% left)
 * - Shifts to reddish alert bar when over limit
 */
export const BudgetProgressBar: React.FC<BudgetProgressBarProps> = ({
  meter,
  variant = 'compact',
  inverse = false,
  className = '',
}) => {
  const heightClass =
    variant === 'bar'
      ? 'h-2 rounded-full'
      : variant === 'compact'
      ? 'h-1.5 rounded-full'
      : 'h-[3px]';

  const isOver = meter.status === 'over';
  const isWarning = meter.status === 'warning';

  const trackClass = isOver
    ? inverse
      ? 'bg-rose-400/35'
      : 'bg-rose-500/20 dark:bg-rose-500/25'
    : inverse
    ? 'bg-white/20 dark:bg-zinc-900/20'
    : 'bg-zinc-200/85 dark:bg-zinc-700/70';

  if (isOver) {
    const overRatio =
      meter.effectiveLimit > 0 ? (meter.overage / meter.effectiveLimit) * 100 : 100;
    const overWidth = Math.min(100, Math.max(22, overRatio));
    const overFillClass = inverse ? 'bg-rose-300' : 'bg-rose-500';

    return (
      <span
        aria-hidden="true"
        className={`w-full flex overflow-hidden ${heightClass} ${trackClass} ${className}`}
      >
        <span
          className={`h-full transition-all duration-300 ${overFillClass}`}
          style={{ width: `${overWidth}%` }}
        />
      </span>
    );
  }

  const visibleRemaining =
    meter.remaining > 0 ? Math.max(variant === 'edge' ? 6 : 3, meter.remainingPercent) : 0;

  const fillClass = isWarning
    ? inverse
      ? 'bg-orange-300'
      : 'bg-orange-500 dark:bg-orange-400'
    : inverse
    ? 'bg-emerald-300'
    : 'bg-emerald-500';

  const reservedClass = inverse
    ? 'bg-amber-200/60'
    : 'bg-amber-400/55 dark:bg-amber-300/45';

  return (
    <span
      aria-hidden="true"
      className={`w-full flex overflow-hidden ${heightClass} ${trackClass} ${className}`}
    >
      <span
        className={`h-full transition-all duration-300 ${fillClass}`}
        style={{ width: `${visibleRemaining}%` }}
      />
      {meter.reservedRemainingPercent > 0 && (
        <span
          className={`h-full transition-all duration-300 ${reservedClass}`}
          style={{
            width: `${Math.min(
              Math.max(0, 100 - visibleRemaining),
              meter.reservedRemainingPercent
            )}%`,
          }}
        />
      )}
    </span>
  );
};
