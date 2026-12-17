import React, { useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { Calculator, Receipt, Wallet, BarChart3, Settings, Sun, Moon, RefreshCw, WifiOff } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { AppleSegmentedControl } from './AppleSegmentedControl';

interface NavbarProps {
  activeTab: 'log' | 'movements' | 'accounts' | 'stats';
  setActiveTab: (tab: 'log' | 'movements' | 'accounts' | 'stats') => void;
  openSettings: () => void;
  onOpenNetBalance: () => void;
  dragProgressIndex?: number | null;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  openSettings,
  onOpenNetBalance,
  dragProgressIndex,
}) => {
  const { totalNetWorth, formatEUR, mainCurrencySymbol, currentUser, cloudSyncStatus, syncProgress, syncNow, language } = useLedger();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { isTouchDevice } = useDeviceInput();
  const isOnline = useOnlineStatus();
  const [isSyncing, setIsSyncing] = useState(false);

  const handleSyncClick = async () => {
    try {
      setIsSyncing(true);
      await Promise.all([
        syncNow(),
        new Promise(resolve => setTimeout(resolve, 320)),
      ]);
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
    {
      id: 'log',
      fullLabel: language === 'it' ? 'Registrazione Rapida' : 'Quick Log',
      shortLabel: language === 'it' ? 'Registra' : 'Log',
      icon: Calculator,
    },
    {
      id: 'movements',
      fullLabel: language === 'it' ? 'Movimenti' : 'Movements',
      shortLabel: language === 'it' ? 'Movimenti' : 'Movements',
      icon: Receipt,
    },
    {
      id: 'accounts',
      fullLabel: language === 'it' ? 'Conti' : 'Accounts',
      shortLabel: language === 'it' ? 'Conti' : 'Accounts',
      icon: Wallet,
    },
    {
      id: 'stats',
      fullLabel: language === 'it' ? 'Statistiche' : 'Stats',
      shortLabel: language === 'it' ? 'Statistiche' : 'Stats',
      icon: BarChart3,
    },
  ];

  const isOfflineState = !isOnline || cloudSyncStatus === 'offline';
  const isSyncActive = isSyncing || (!isOfflineState && cloudSyncStatus === 'syncing');

  return (
    <header
      className="fixed top-[calc(env(safe-area-inset-top,0px)+0.625rem)] sm:top-3.5 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-5xl rounded-full bg-white/15 dark:bg-neutral-900/25 backdrop-blur-2xl backdrop-saturate-[180%] border border-zinc-950/[0.1] dark:border-white/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.65),inset_0_-1px_2px_rgba(0,0,0,0.12),0_12px_32px_rgba(0,0,0,0.12)] transition-all px-2.5 sm:px-4 h-13 sm:h-14 flex items-center justify-between gap-1.5 sm:gap-2.5"
    >
      {/* Left: Brand Lockup + Minimal Sync Action */}
      <div className={`flex items-center gap-1.5 sm:gap-2 min-w-0 ${!isTouchDevice ? 'flex-1 justify-start' : 'shrink-0'}`}>
          <button
            type="button"
            onClick={() => setActiveTab('log')}
            className="flex items-center gap-2 group text-left focus:outline-none cursor-pointer shrink-0"
            title="Skei - Home"
          >
            <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center font-mono font-bold shadow-2xs group-hover:scale-105 transition-transform shrink-0 aspect-square ${
              mainCurrencySymbol.length > 2 ? 'text-[9px]' : mainCurrencySymbol.length > 1 ? 'text-[11px]' : 'text-xs sm:text-sm'
            }`}>
              {mainCurrencySymbol}
            </div>
            <span className="text-sm sm:text-base font-bold tracking-tight text-zinc-950 dark:text-white leading-tight whitespace-nowrap shrink-0">
              Skei
            </span>
          </button>

          {/* Subtle Hairline Divider & Minimal Sync Button */}
          {currentUser && (
            <>
              <span
                className="h-4 w-px bg-zinc-950/10 dark:bg-white/10 shrink-0"
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={handleSyncClick}
                disabled={isSyncActive}
                className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-2 py-1.5 min-h-[32px] rounded-xl text-[11px] sm:text-xs font-medium transition-colors active:scale-95 cursor-pointer shrink-0 whitespace-nowrap ${
                  isSyncActive
                    ? 'text-zinc-950 dark:text-white bg-zinc-950/5 dark:bg-white/10'
                    : isOfflineState
                    ? 'text-amber-700 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/15'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-950/5 dark:hover:bg-white/10'
                }`}
                title={
                  isSyncActive
                    ? language === 'it'
                      ? 'Verifica connessione...'
                      : 'Checking connection...'
                    : isOfflineState
                    ? language === 'it'
                      ? 'Modalità offline · Tocca per riprovare'
                      : 'Offline mode · Tap to retry connection'
                    : language === 'it'
                    ? 'Sincronizzato · Tocca per aggiornare'
                    : 'Synced · Tap to refresh'
                }
                aria-label={
                  isSyncActive
                    ? language === 'it'
                      ? 'Verifica connessione'
                      : 'Checking connection'
                    : isOfflineState
                    ? language === 'it'
                      ? 'Modalità offline, tocca per riprovare'
                      : 'Offline mode, tap to retry connection'
                    : language === 'it'
                    ? 'Sincronizza ora'
                    : 'Sync now'
                }
              >
                {isSyncActive ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span className="font-mono tabular-nums text-[11px]">
                      {!isOfflineState && syncProgress > 0
                        ? `${syncProgress}%`
                        : language === 'it'
                        ? 'Riprova'
                        : 'Retry'}
                    </span>
                  </>
                ) : isOfflineState ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">{language === 'it' ? 'Non in linea' : 'Offline'}</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden lg:inline">{language === 'it' ? 'Sincronizza' : 'Sync'}</span>
                  </>
                )}
              </button>
            </>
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
            title={
              language === 'it'
                ? resolvedTheme === 'dark'
                  ? 'Passa al tema chiaro'
                  : 'Passa al tema scuro'
                : resolvedTheme === 'dark'
                ? 'Switch to Light Mode'
                : 'Switch to Dark Mode'
            }
            aria-label={language === 'it' ? 'Cambia tema' : 'Toggle Dark Mode'}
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
            title={language === 'it' ? 'Mostra andamento Patrimonio Netto' : 'View Net Balance over time'}
            aria-label={`${language === 'it' ? 'Patrimonio Netto' : 'Net Balance'} ${formatEUR(totalNetWorth)}, ${language === 'it' ? 'apri grafico nelle Statistiche' : 'view chart in Stats'}`}
          >
            <span className="text-[10px] uppercase font-mono text-zinc-400 dark:text-zinc-500 hidden xl:block tracking-wider leading-none mb-0.5">
              {language === 'it' ? 'Patrimonio Netto' : 'Net Balance'}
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
              title={`${currentUser.displayName || currentUser.email} (${language === 'it' ? 'Impostazioni e Account' : 'Settings & Account'})`}
              aria-label={language === 'it' ? 'Impostazioni' : 'Settings'}
            >
              <div className="w-full h-full rounded-full overflow-hidden ring-1 ring-zinc-950/10 dark:ring-white/15 group-hover:ring-zinc-950/30 dark:group-hover:ring-white/35 transition-all">
                <img
                  src={currentUser.photoURL}
                  alt="Profile"
                  className="w-full h-full object-cover shrink-0 aspect-square block"
                  referrerPolicy="no-referrer"
                />
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={openSettings}
              className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center shrink-0 aspect-square text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-xl transition-all active:scale-95 border border-zinc-200/50 dark:border-zinc-800 cursor-pointer"
              title={language === 'it' ? 'Impostazioni e Strumenti' : 'Settings & Reset Tools'}
              aria-label={language === 'it' ? 'Impostazioni' : 'Settings'}
            >
              <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            </button>
          )}
        </div>
    </header>
  );
};
