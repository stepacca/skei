import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { BarChart3, ChevronDown } from 'lucide-react';
import { getNextPacificMidnight, useAIUsage } from '../hooks/useAIUsage';
import { useLedger } from '../context/LedgerContext';
import { ACCORDION_TRANSITION } from '../utils/motion';

interface AIUsageMeterProps {
  defaultExpanded?: boolean;
  forceExpandKey?: number;
}

function getBarColorClass(pct: number): string {
  if (pct >= 92) return 'bg-rose-600 dark:bg-rose-500';
  if (pct >= 75) return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-zinc-900 dark:bg-zinc-100';
}

export const AIUsageMeter: React.FC<AIUsageMeterProps> = ({
  defaultExpanded = false,
  forceExpandKey = 0,
}) => {
  const { usage } = useAIUsage();
  const { language } = useLedger();
  const isIt = language === 'it';

  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

  useEffect(() => {
    if (forceExpandKey > 0) {
      setIsExpanded(true);
    }
  }, [forceExpandKey]);

  const chatPct = Math.min(100, Math.round((usage.chatRequests / usage.chatLimit) * 100));
  const voicePct = Math.min(
    100,
    Math.round((usage.voiceMinutes / usage.voiceMinuteLimit) * 100)
  );

  const localResetTime = new Intl.DateTimeFormat(isIt ? 'it-IT' : undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(getNextPacificMidnight());

  return (
    <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
      <button
        type="button"
        onClick={() => setIsExpanded(prev => !prev)}
        aria-expanded={isExpanded}
        className="w-full min-h-[48px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <BarChart3 className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
          <span className="font-semibold text-zinc-950 dark:text-white text-sm truncate">
            {isExpanded
              ? isIt
                ? 'Nascondi utilizzo giornaliero'
                : 'Hide daily usage'
              : isIt
              ? 'Visualizza utilizzo giornaliero'
              : 'View daily usage'}
          </span>
        </div>

        <ChevronDown
          className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-150 ${
            isExpanded ? 'rotate-180' : ''
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            key="usage-bars"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={ACCORDION_TRANSITION}
            className="overflow-hidden border-t border-zinc-100 dark:border-zinc-800"
          >
            <div className="p-4 sm:p-5 space-y-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    {isIt ? 'Chat assistente' : 'Assistant chat'}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {isIt ? `${chatPct}% usato` : `${chatPct}% used`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${getBarColorClass(chatPct)}`}
                    style={{ width: `${chatPct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    {isIt ? 'Voce live' : 'Live voice'}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    {isIt ? `${voicePct}% usato` : `${voicePct}% used`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${getBarColorClass(voicePct)}`}
                    style={{ width: `${voicePct}%` }}
                  />
                </div>
              </div>

              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                {isIt
                  ? `I crediti si rinnovano ogni giorno alle ${localResetTime}.`
                  : `Daily credits refresh automatically at ${localResetTime}.`}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
