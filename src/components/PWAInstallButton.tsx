import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useLedger } from '../context/LedgerContext';
import { Download, Share2, PlusSquare, X } from 'lucide-react';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';

export const PWAInstallButton: React.FC<{ variant?: 'header' | 'settings' | 'banner' }> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { language, mainCurrencySymbol } = useLedger();
  const isIt = language === 'it';
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showIOSGuide]);

  // If already installed, hide the button
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    if (variant === 'settings') {
      return (
        <button
          type="button"
          onClick={install}
          className="w-full p-4 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50/70 dark:hover:bg-zinc-800/50 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
              <Download className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="font-semibold text-sm text-zinc-950 dark:text-white block">
                {isIt ? 'Installa app Skei' : 'Install Skei App'}
              </span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 block truncate">
                {isIt
                  ? 'Aggiungi alla schermata Home per usarla a schermo intero anche offline'
                  : 'Add to your home screen for full-screen offline use'}
              </span>
            </div>
          </div>
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl group-hover:bg-zinc-950 group-hover:text-white dark:group-hover:bg-zinc-100 dark:group-hover:text-zinc-950 transition-colors shrink-0">
            {isIt ? 'Installa' : 'Install'}
          </span>
        </button>
      );
    }

    return (
      <button
        onClick={install}
        className="inline-flex items-center gap-1.5 px-2 xl:px-2.5 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-xl transition-colors border border-zinc-200/50 dark:border-zinc-800 shadow-2xs shrink-0 cursor-pointer"
        title={isIt ? 'Installa Skei come app' : 'Install Skei as an app'}
      >
        <Download className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-400 shrink-0" />
        <span className="hidden xl:inline">{isIt ? 'Installa' : 'Install'}</span>
      </button>
    );
  }

  // iOS Safari flow
  if (isIOS) {
    return (
      <>
        {variant === 'settings' ? (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="w-full p-4 rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50/70 dark:hover:bg-zinc-800/50 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer group"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="font-semibold text-sm text-zinc-950 dark:text-white block">
                  {isIt ? 'Installa su iPhone / iPad' : 'Install on iPhone / iPad'}
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block truncate">
                  {isIt
                    ? 'Apri a schermo intero senza le barre di Safari'
                    : 'Open full-screen without Safari browser bars'}
                </span>
              </div>
            </div>
            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl group-hover:bg-zinc-950 group-hover:text-white dark:group-hover:bg-zinc-100 dark:group-hover:text-zinc-950 transition-colors shrink-0">
              {isIt ? 'Guida' : 'How-To'}
            </span>
          </button>
        ) : (
          <button
            onClick={() => setShowIOSGuide(true)}
            className="inline-flex items-center gap-1 px-2 xl:px-2.5 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-xl transition-colors border border-zinc-200/50 dark:border-zinc-800 shrink-0 cursor-pointer"
            title={isIt ? 'Installa su iPhone / iPad' : 'Install on iPhone / iPad'}
          >
            <Download className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span className="hidden xl:inline">{isIt ? 'Installa' : 'Install'}</span>
          </button>
        )}

        <AnimatePresence>
          {showIOSGuide && (
            <motion.div
              key="ios-install-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={BACKDROP_TRANSITION}
              onClick={e => {
                if (e.target === e.currentTarget) setShowIOSGuide(false);
              }}
              className="fixed inset-0 z-[120] flex items-center justify-center bg-zinc-950/60 backdrop-blur-xs p-4 cursor-pointer"
            >
              <motion.div
                key="ios-install-card"
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 8 }}
                transition={SPRING_MODAL}
                onClick={e => e.stopPropagation()}
                className="w-full max-w-sm rounded-3xl bg-white dark:bg-zinc-900 p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800 relative cursor-default"
              >
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="absolute top-4 right-4 p-1.5 text-zinc-400 hover:text-zinc-950 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  aria-label={isIt ? 'Chiudi' : 'Close'}
                >
                  <X className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-2.5 mb-3">
                  <div
                    className={`w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center font-bold font-mono ${
                      mainCurrencySymbol.length > 2 ? 'text-[10px]' : mainCurrencySymbol.length > 1 ? 'text-xs' : 'text-sm'
                    }`}
                  >
                    {mainCurrencySymbol}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                      {isIt ? 'Installa Skei su iOS' : 'Install Skei on iOS'}
                    </h3>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isIt ? 'Aggiungi alla schermata Home' : 'Add to your Home Screen'}
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5 my-3 text-xs text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/80">
                  <div className="flex items-center gap-2.5">
                    <div className="w-6 h-6 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center shrink-0">
                      <Share2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    </div>
                    <span>
                      {isIt ? (
                        <>
                          1. Tocca il pulsante <strong>Condividi</strong> in basso su Safari.
                        </>
                      ) : (
                        <>
                          1. Tap the <strong>Share</strong> button at the bottom of Safari.
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-6 h-6 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center shrink-0">
                      <PlusSquare className="w-3.5 h-3.5 text-zinc-800 dark:text-zinc-200" />
                    </div>
                    <span>
                      {isIt ? (
                        <>
                          2. Scorri verso il basso e tocca <strong>Aggiungi alla schermata Home</strong>.
                        </>
                      ) : (
                        <>
                          2. Scroll down and tap <strong>Add to Home Screen</strong>.
                        </>
                      )}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full rounded-xl bg-zinc-950 dark:bg-zinc-100 py-2 text-xs font-semibold text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-all active:scale-[0.98] cursor-pointer"
                >
                  {isIt ? 'Ho capito' : 'Got It'}
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return null;
};
