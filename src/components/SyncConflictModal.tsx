import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Cloud, Smartphone, AlertTriangle, Check, Layers, RefreshCw } from 'lucide-react';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';

export const SyncConflictModal: React.FC = () => {
  const { pendingConflict, resolveConflict, language } = useLedger();
  const isIt = language === 'it';
  const [isResolving, setIsResolving] = useState(false);

  const handleResolve = async (resolution: 'merge' | 'cloud' | 'local') => {
    try {
      setIsResolving(true);
      await resolveConflict(resolution);
    } finally {
      setIsResolving(false);
    }
  };

  return (
    <AnimatePresence>
      {pendingConflict && (
        <motion.div
          key="sync-conflict-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          className="fixed inset-0 z-50 bg-zinc-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <motion.div
            key="sync-conflict-card"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={SPRING_MODAL}
            className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl max-w-lg w-full p-6 space-y-5"
          >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <h3 className="font-bold text-base text-zinc-950 dark:text-white">
              {isIt ? 'Sincronizzazione Dati Multi-Dispositivo' : 'Multi-Device Data Sync'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {isIt
                ? 'Sono stati rilevati nuovi record tra questo dispositivo e il tuo registro Google Cloud.'
                : 'New records were found between this device and your Google Cloud ledger.'}
            </p>
          </div>
        </div>

        {/* Primary Recommended Option: Granular Smart Merge */}
        <div className="p-4.5 rounded-2xl border-2 border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-500 text-white flex items-center justify-center shadow-xs">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-sm text-zinc-950 dark:text-white block">
                  {isIt ? 'Unione Intelligente (Unisci Entrambi)' : 'Smart Merge (Combine Both)'}
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                  {isIt
                    ? 'Conserva i movimenti di entrambi i dispositivi senza perdere dati.'
                    : 'Preserves transactions from both devices with zero data loss.'}
                </span>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500 text-white shadow-2xs">
              {isIt ? 'Consigliato' : 'Recommended'}
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs font-mono text-zinc-600 dark:text-zinc-300 pt-1">
            <span className="flex items-center gap-1.5">
              <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              {pendingConflict.cloudCount} {isIt ? 'elementi cloud' : 'cloud items'}
            </span>
            <span className="text-zinc-300 dark:text-zinc-700">•</span>
            <span className="flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-zinc-500" />
              {pendingConflict.localCount} {isIt ? 'elementi locali' : 'device items'}
            </span>
          </div>

          <button
            onClick={() => handleResolve('merge')}
            disabled={isResolving}
            className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-semibold rounded-xl text-xs shadow-sm flex items-center justify-center gap-2 transition-all disabled:opacity-60 cursor-pointer"
          >
            {isResolving ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>{isIt ? 'Unisci e Sincronizza Tutto' : 'Merge & Synchronize Everything'}</span>
          </button>
        </div>

        {/* Secondary manual override options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {/* Cloud Only */}
          <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-800/40 space-y-2.5 flex flex-col justify-between">
            <div>
              <span className="font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                {isIt ? 'Mantieni Solo Cloud' : 'Keep Cloud Only'}
              </span>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                {isIt
                  ? 'Scarta le modifiche locali non sincronizzate e usa i dati cloud.'
                  : 'Discard uncommitted device changes and adopt cloud state.'}
              </p>
            </div>

            <button
              onClick={() => handleResolve('cloud')}
              disabled={isResolving}
              className="w-full py-2 px-2.5 bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold rounded-xl text-[11px] transition-all disabled:opacity-60 cursor-pointer"
            >
              {isIt ? 'Usa Stato Cloud' : 'Use Cloud State'}
            </button>
          </div>

          {/* Local Only */}
          <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-800/40 space-y-2.5 flex flex-col justify-between">
            <div>
              <span className="font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                {isIt ? 'Mantieni Solo Dispositivo' : 'Keep Device Only'}
              </span>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                {isIt
                  ? 'Sovrascrivi il database cloud con i dati di questo dispositivo.'
                  : "Force overwrite cloud database with this device's data."}
              </p>
            </div>

            <button
              onClick={() => handleResolve('local')}
              disabled={isResolving}
              className="w-full py-2 px-2.5 bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold rounded-xl text-[11px] transition-all disabled:opacity-60 cursor-pointer"
            >
              {isIt ? 'Sovrascrivi Cloud' : 'Overwrite Cloud'}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-zinc-400 dark:text-zinc-500 text-center">
          {isIt
            ? 'L’Unione Intelligente confronta i timestamp di ogni elemento per mantenere le aggiunte fatte su dispositivi diversi.'
            : 'Smart Merge compares individual item timestamps so concurrent additions on different devices are both kept.'}
        </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
