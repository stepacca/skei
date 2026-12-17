import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useLedger } from '../context/LedgerContext';
import { WifiOff, RefreshCw } from 'lucide-react';
import { EASE_SETTLE } from '../utils/motion';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { currentUser, cloudSyncStatus, isSessionExpired, syncNow, language } = useLedger();
  const isIt = language === 'it';
  const [isRetrying, setIsRetrying] = useState(false);

  const isOffline = !isOnline || (Boolean(currentUser) && cloudSyncStatus === 'offline');

  const handleRetry = async () => {
    if (isRetrying) return;
    setIsRetrying(true);
    try {
      await Promise.all([
        syncNow(),
        new Promise(resolve => setTimeout(resolve, 320)),
      ]);
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <AnimatePresence initial={false}>
      {isOffline && !isSessionExpired && (
        <motion.div
          key="offline-indicator"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.16, ease: EASE_SETTLE }}
          className="max-w-lg md:max-w-5xl mx-auto mb-3 sm:mb-4 px-3.5 py-2.5 rounded-2xl bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md border border-zinc-200/90 dark:border-zinc-800 shadow-xs flex items-center justify-between gap-3"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/12 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <WifiOff className="w-4 h-4 stroke-[2]" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-semibold text-zinc-950 dark:text-zinc-100 block leading-tight">
                {isIt ? 'Modalità offline' : 'Offline mode'}
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block truncate">
                {isIt
                  ? 'I movimenti restano salvati sul dispositivo e si sincronizzeranno al ripristino'
                  : 'Entries stay saved locally and sync when reconnected'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRetry}
            disabled={isRetrying}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-900 dark:text-zinc-100 active:scale-95 transition-all cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-60"
            title={isIt ? 'Riprova connessione cloud' : 'Retry cloud connection'}
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isRetrying ? 'animate-spin' : ''}`} />
            <span>
              {isRetrying
                ? isIt
                  ? 'Controllo...'
                  : 'Checking'
                : isIt
                ? 'Riprova'
                : 'Retry'}
            </span>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
