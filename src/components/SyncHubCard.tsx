import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { Cloud, CloudOff, Check, RefreshCw } from 'lucide-react';
import { formatTime24 } from '../utils/format';
import { ACCORDION_TRANSITION } from '../utils/motion';

export const SyncHubCard: React.FC = () => {
  const {
    currentUser,
    cloudSyncStatus,
    syncProgress,
    syncStage,
    lastSyncedAt,
    syncNow,
    language,
  } = useLedger();
  const isIt = language === 'it';

  const isOnline = useOnlineStatus();
  const [isSyncing, setIsSyncing] = useState(false);

  const handleManualSync = async () => {
    try {
      setIsSyncing(true);
      await Promise.all([
        syncNow(),
        new Promise(resolve => setTimeout(resolve, 320)),
      ]);
    } catch {
      // Handled in context
    } finally {
      setIsSyncing(false);
    }
  };

  const formatLastSync = (date: Date | null): string => {
    if (!date) return isIt ? 'Adesso' : 'Just now';
    const seconds = Math.floor((new Date().getTime() - date.getTime()) / 1000);
    if (seconds < 15) return isIt ? 'Adesso' : 'Just now';
    if (seconds < 60) return isIt ? `${seconds}s fa` : `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return isIt ? `${minutes}m fa` : `${minutes}m ago`;
    return formatTime24(date);
  };

  const isOffline = !isOnline || cloudSyncStatus === 'offline';
  const isSyncActive = isSyncing || (!isOffline && cloudSyncStatus === 'syncing');

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 p-4 sm:p-5 space-y-4 transition-colors">
      {/* Account Identity */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {currentUser?.photoURL ? (
            <img
              src={currentUser.photoURL}
              alt="Avatar"
              className="w-10 h-10 rounded-xl object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4 stroke-[2]" />
            </div>
          )}
          <div className="min-w-0">
            <h3 className="font-semibold text-sm text-zinc-950 dark:text-white truncate">
              {currentUser?.displayName || (isIt ? 'Account Google' : 'Google Account')}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {currentUser?.email || (isIt ? 'Accesso effettuato con Google' : 'Signed in with Google')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualSync}
          disabled={isSyncActive}
          className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors active:scale-95 disabled:opacity-60 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
          title={
            isOffline
              ? isIt
                ? 'Riprova connessione cloud'
                : 'Retry cloud connection'
              : isIt
              ? 'Controlla e sincronizza con il cloud'
              : 'Check and sync with cloud'
          }
        >
          <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncActive ? 'animate-spin' : ''}`} />
          <span>
            {isSyncActive
              ? isOffline
                ? isIt
                  ? 'Controllo'
                  : 'Checking'
                : isIt
                ? 'Sincronizzo'
                : 'Syncing'
              : isOffline
              ? isIt
                ? 'Riprova'
                : 'Retry'
              : isIt
              ? 'Sincronizza'
              : 'Sync now'}
          </span>
        </button>
      </div>

      {/* Live Sync Progress (shown only while syncing) */}
      <AnimatePresence initial={false}>
        {isSyncActive && (
          <motion.div
            key="sync-progress-strip"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={ACCORDION_TRANSITION}
            className="overflow-hidden"
          >
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-600 dark:text-zinc-300 truncate pr-2">
                  {syncStage}
                </span>
                <span className="font-mono font-semibold text-zinc-950 dark:text-white tabular-nums shrink-0">
                  {syncProgress}%
                </span>
              </div>
              <div className="w-full bg-zinc-100 dark:bg-zinc-800 h-1.5 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-zinc-950 dark:bg-zinc-100 transition-all duration-300 ease-out"
                  style={{ width: `${Math.max(8, syncProgress)}%` }}
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quiet Unboxed Status Metadata */}
      <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <div
          className={`inline-flex items-center gap-1.5 font-medium ${
            isOffline
              ? 'text-amber-700 dark:text-amber-400'
              : isSyncActive
              ? 'text-zinc-900 dark:text-zinc-200'
              : 'text-zinc-700 dark:text-zinc-300'
          }`}
        >
          {isSyncActive ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{isIt ? 'Aggiornamento dati' : 'Updating records'}</span>
            </>
          ) : isOffline ? (
            <>
              <CloudOff className="w-3.5 h-3.5 shrink-0" />
              <span>{isIt ? 'Coda offline' : 'Offline queue'}</span>
            </>
          ) : (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 stroke-[2.25] shrink-0" />
              <span>{isIt ? 'Aggiornato' : 'Up to date'}</span>
            </>
          )}
        </div>

        <span className="tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500 whitespace-nowrap">
          {isIt ? 'Ultima sincr.' : 'Last synced'} · {formatLastSync(lastSyncedAt)}
        </span>
      </div>
    </div>
  );
};
