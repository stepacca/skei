import React, { useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { Cloud, Check, RefreshCw, AlertTriangle, Clock } from 'lucide-react';
import { formatTime24 } from '../utils/format';

export const SyncHubCard: React.FC = () => {
  const {
    currentUser,
    cloudSyncStatus,
    syncProgress,
    syncStage,
    lastSyncedAt,
    syncNow,
  } = useLedger();

  const [isSyncing, setIsSyncing] = useState(false);

  const handleManualSync = async () => {
    try {
      setIsSyncing(true);
      await syncNow();
    } catch {
      // Handled in context
    } finally {
      setIsSyncing(false);
    }
  };

  const formatLastSync = (date: Date | null): string => {
    if (!date) return 'Just now';
    const seconds = Math.floor((new Date().getTime() - date.getTime()) / 1000);
    if (seconds < 15) return 'Just now';
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    return formatTime24(date);
  };

  const isSyncActive = cloudSyncStatus === 'syncing' || isSyncing;

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 p-4 sm:p-5 space-y-4 transition-colors">
      {/* Header with User Info and Sync Status */}
      <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-zinc-100 dark:border-zinc-800">
        <div className="flex items-center gap-3 min-w-0">
          {currentUser?.photoURL ? (
            <img
              src={currentUser.photoURL}
              alt="Avatar"
              className="w-10 h-10 rounded-xl object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-zinc-950 dark:bg-zinc-800 text-white flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5 text-emerald-400 stroke-[2]" />
            </div>
          )}
          <div className="min-w-0">
            <h3 className="font-bold text-sm text-zinc-950 dark:text-white truncate">
              {currentUser?.displayName || 'Cloud Synchronizer'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {currentUser?.email || 'Signed in with Google'}
            </p>
          </div>
        </div>

        {/* Clean Status Readout */}
        <div
          className={`text-xs font-semibold flex items-center gap-1.5 shrink-0 ${
            cloudSyncStatus === 'synced'
              ? 'text-emerald-700 dark:text-emerald-400'
              : cloudSyncStatus === 'syncing'
              ? 'text-indigo-700 dark:text-indigo-400'
              : 'text-amber-700 dark:text-amber-400'
          }`}
        >
          {cloudSyncStatus === 'synced' ? (
            <>
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>In Sync</span>
            </>
          ) : cloudSyncStatus === 'syncing' ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin stroke-[2.5]" />
              <span>Syncing</span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Offline Queue</span>
            </>
          )}
        </div>
      </div>

      {/* Real-time Progress Bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-zinc-700 dark:text-zinc-300">
            {syncStage}
          </span>
          <span className="font-mono font-bold text-zinc-950 dark:text-white tabular-nums">
            {syncProgress}%
          </span>
        </div>

        <div className="w-full bg-zinc-100 dark:bg-zinc-800 h-2 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ease-out ${
              cloudSyncStatus === 'synced'
                ? 'bg-emerald-500'
                : cloudSyncStatus === 'offline'
                ? 'bg-amber-500'
                : 'bg-indigo-500'
            }`}
            style={{ width: `${Math.max(5, syncProgress)}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 pt-0.5">
          <span className="flex items-center gap-1.5">
            <Clock className="w-3 h-3" />
            <span>Last synced: {formatLastSync(lastSyncedAt)}</span>
          </span>
          <span className="font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
            Firestore Cloud
          </span>
        </div>
      </div>

      {/* Manual Tap-to-Sync Button */}
      <button
        type="button"
        onClick={handleManualSync}
        disabled={isSyncActive}
        className="w-full py-2.5 px-4 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
        title="Force manual sync check with Google Cloud"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${isSyncActive ? 'animate-spin' : ''}`} />
        <span>{isSyncActive ? 'Synchronizing with Google Cloud...' : 'Sync Now'}</span>
      </button>
    </div>
  );
};
