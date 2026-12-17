import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, BookOpen, RotateCcw, X } from 'lucide-react';
import { EASE_SETTLE } from '../utils/motion';
import { useLedger } from '../context/LedgerContext';
import { TRANSLATIONS } from '../utils/i18n';

interface OnboardingContinueBannerProps {
  stepIndex: number;
  totalSteps?: number;
  onContinue: () => void;
  onRestart: () => void;
  onJumpToBalances: () => void;
  onDismissForSession: () => void;
}

export const OnboardingContinueBanner: React.FC<OnboardingContinueBannerProps> = ({
  stepIndex,
  totalSteps = 5,
  onContinue,
  onRestart,
  onJumpToBalances,
  onDismissForSession,
}) => {
  const { language } = useLedger();
  const b = TRANSLATIONS[language].banner;
  const hasPausedProgress = stepIndex > 0 && stepIndex < totalSteps;
  const displayStep = Math.min(totalSteps, Math.max(1, stepIndex + 1));

  return (
    <motion.div
      key="onboarding-continue-banner"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.18, ease: EASE_SETTLE }}
      className="max-w-lg md:max-w-5xl mx-auto mb-3 sm:mb-4 p-3.5 sm:p-4 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
          <BookOpen className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs sm:text-sm font-bold text-zinc-950 dark:text-white leading-snug">
            {hasPausedProgress
              ? `${b.continueSetup} · ${b.stepOf} ${displayStep} ${b.of} ${totalSteps}`
              : b.finishSetup}
          </p>
          <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed mt-0.5">
            {hasPausedProgress ? b.pausedDesc : b.untouchedDesc}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismissForSession}
          className="sm:hidden p-2 -mr-1 -mt-1 rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          aria-label={b.hideForNow}
          title={b.hideForNow}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        <button
          type="button"
          onClick={onRestart}
          className="min-h-[40px] px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap active:scale-[0.98]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{hasPausedProgress ? b.startAgain : b.startTourAgain}</span>
        </button>

        <button
          type="button"
          onClick={hasPausedProgress ? onContinue : onJumpToBalances}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-2xs active:scale-[0.98]"
        >
          <span>{hasPausedProgress ? b.continueTour : b.continueToBalances}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onDismissForSession}
          className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          aria-label={b.hideForNow}
          title={b.hideForNow}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </motion.div>
  );
};
