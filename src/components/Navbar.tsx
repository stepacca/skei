import React, { useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { Calculator, Receipt, Wallet, BarChart3, Settings, Sun, Moon, RefreshCw } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { AppleSegmentedControl } from './AppleSegmentedControl';

interface NavbarProps {
  activeTab: 'log' | 'movements' | 'accounts' | 'stats';
  setActiveTab: (tab: 'log' | 'movements' | 'accounts' | 'stats') => void;
  openTransfer: () => void;
  openSettings: () => void;
  onOpenNetBalance: () => void;
  dragProgressIndex?: number | null;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  openTransfer,
  openSettings,
  onOpenNetBalance,
  dragProgressIndex,
}) => {
  const { totalNetWorth, formatEUR, mainCurrencySymbol, currentUser, cloudSyncStatus, syncProgress, syncNow } = useLedger();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { isTouchDevice } = useDeviceInput();
  const [isSyncing, setIsSyncing] = useState(false);

  const handleSyncClick = async () => {
    try {
      setIsSyncing(true);
      await syncNow();
    } finally {
      setIsSyncing(false);
    }
  };

  const navLinks: {
    id: 'log' | 'movements' | 'accounts' | 'stats';
    fullLabel: string;
    shortLabel: string;
    icon: React.ElementType;
  }[] = [
    { id: 'log', fullLabel: 'Quick Log', shortLabel: 'Log', icon: Calculator },
    { id: 'movements', fullLabel: 'Movements', shortLabel: 'Movements', icon: Receipt },
    { id: 'accounts', fullLabel: 'Accounts', shortLabel: 'Accounts', icon: Wallet },
    { id: 'stats', fullLabel: 'Stats', shortLabel: 'Stats', icon: BarChart3 },
  ];

  const isSyncActive = cloudSyncStatus === 'syncing' || isSyncing;

  return (
    <header
      className="fixed top-[calc(env(safe-area-inset-top,0px)+0.625rem)] sm:top-3.5 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-5xl rounded-full bg-white/15 dark:bg-neutral-900/25 backdrop-blur-2xl backdrop-saturate-[180%] border border-zinc-950/[0.1] dark:border-white/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.65),inset_0_-1px_2px_rgba(0,0,0,0.12),0_12px_32px_rgba(0,0,0,0.12)] transition-all px-2.5 sm:px-4 h-13 sm:h-14 flex items-center justify-between gap-1.5 sm:gap-2.5"
    >
      {/* Left: Brand Logo + Interactive Sync Pill */}
      <div className={`flex items-center gap-1.5 sm:gap-2.5 min-w-0 ${!isTouchDevice ? 'flex-1 justify-start' : 'shrink-0'}`}>
          <button
            onClick={() => setActiveTab('log')}
            className="flex items-center gap-1.5 sm:gap-2 group text-left focus:outline-none cursor-pointer shrink-0"
            title="Skei - Home"
          >
            <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center font-mono font-bold shadow-2xs group-hover:scale-105 transition-transform shrink-0 aspect-square ${
              mainCurrencySymbol.length > 2 ? 'text-[9px]' : mainCurrencySymbol.length > 1 ? 'text-[11px]' : 'text-xs sm:text-sm'
            }`}>
              {mainCurrencySymbol}
            </div>
            <div className="shrink-0">
              <span className="text-sm sm:text-base font-bold tracking-tight text-zinc-950 dark:text-white block leading-tight">
                Skei
              </span>
              <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-mono hidden xl:block leading-tight">
                Multi-Device Cloud
              </span>
            </div>
          </button>

          {/* Desktop/Mobile Tap-to-Sync Button */}
          {currentUser && (
            <button
              onClick={handleSyncClick}
              disabled={isSyncActive}
              className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 min-w-[4.25rem] sm:min-w-[4.75rem] md:min-w-[5.5rem] rounded-full text-[11px] sm:text-xs font-semibold transition-colors active:scale-95 border cursor-pointer shrink-0 whitespace-nowrap ${
                isSyncActive
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                  : cloudSyncStatus === 'synced'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200/70 dark:border-emerald-800/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800'
              }`}
              title={isSyncActive ? `Syncing ${syncProgress}%` : 'Tap to sync with Google Cloud'}
            >
              {isSyncActive ? (
                <>
                  <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                  <span className="font-mono tabular-nums">{syncProgress}%</span>
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="hidden md:inline">Sync Now</span>
                  <span className="md:hidden">Sync</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Center: Top Tab Switcher - Desktop / Fine Pointer ONLY with Apple-style smooth sliding indicator & drag */}
        {!isTouchDevice && (
          <div className="shrink-0">
            <AppleSegmentedControl
              tabs={navLinks}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              dragProgressIndex={dragProgressIndex}
            />
          </div>
        )}

        {/* Right actions: Theme toggle, PWA button, Net Balance, Profile/Settings */}
        <div className={`flex items-center gap-1.5 sm:gap-2.5 min-w-0 ${!isTouchDevice ? 'flex-1 justify-end' : 'shrink-0'}`}>
          {/* Quick Dark Mode Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="p-1.5 sm:p-2 text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-xl transition-all active:scale-95 border border-zinc-200/50 dark:border-zinc-800 cursor-pointer shrink-0 aspect-square"
            title={resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle Dark Mode"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 shrink-0" />
            ) : (
              <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-zinc-600 shrink-0" />
            )}
          </button>

          {/* PWA Install Button (desktop wide) */}
          <div className="hidden lg:block">
            <PWAInstallButton variant="header" />
          </div>

          {/* Net Balance (opens Stats + expands Net Balance chart) */}
          <button
            type="button"
            onClick={onOpenNetBalance}
            className="text-right shrink-0 rounded-xl px-1.5 py-0.5 -mx-1 hover:bg-zinc-900/5 dark:hover:bg-white/10 active:scale-[0.98] transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600"
            title="View Net Balance over time"
            aria-label={`Net Balance ${formatEUR(totalNetWorth)}, view chart in Stats`}
          >
            <span className="text-[10px] uppercase font-mono text-zinc-400 dark:text-zinc-500 hidden xl:block tracking-wider leading-none mb-0.5">
              Net Balance
            </span>
            <span className="font-mono text-xs sm:text-sm font-bold text-zinc-950 dark:text-white tabular-nums block leading-tight">
              {formatEUR(totalNetWorth)}
            </span>
          </button>

          {/* User Avatar or Settings button - Strict aspect-square prevention of distortion */}
          {currentUser?.photoURL ? (
            <button
              type="button"
              onClick={openSettings}
              className="relative w-7 h-7 sm:w-8 sm:h-8 shrink-0 aspect-square focus:outline-none cursor-pointer group active:scale-95 transition-transform"
              title={`${currentUser.displayName || currentUser.email} (Settings & Cloud Hub)`}
              aria-label="Settings"
            >
              <div className="w-full h-full rounded-full overflow-hidden ring-2 ring-zinc-200 dark:ring-zinc-700 group-hover:ring-zinc-400 dark:group-hover:ring-zinc-500 transition-all">
                <img
                  src={currentUser.photoURL}
                  alt="Profile"
                  className="w-full h-full object-cover shrink-0 aspect-square block"
                  referrerPolicy="no-referrer"
                />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-zinc-900 shadow-[0_0_6px_rgba(16,185,129,0.8)] z-10 pointer-events-none" />
            </button>
          ) : (
            <button
              type="button"
              onClick={openSettings}
              className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center shrink-0 aspect-square text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-xl transition-all active:scale-95 border border-zinc-200/50 dark:border-zinc-800 cursor-pointer"
              title="Settings & Reset Tools"
              aria-label="Settings"
            >
              <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            </button>
          )}
        </div>
    </header>
  );
};
