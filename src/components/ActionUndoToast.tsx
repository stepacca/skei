import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Layers, RotateCcw, Split, Trash2, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useDeviceInput } from '../hooks/useDeviceInput';
import { setFloatingToastLift } from '../utils/floatingToastSignal';

const TOAST_SOURCE_ID = 'action-undo-toast';
const AUTO_DISMISS_MS = 5500;

export const ActionUndoToast: React.FC = () => {
  const { undoNotice, triggerUndo, dismissUndoNotice, language } = useLedger();
  const { isTouchDevice } = useDeviceInput();
  const isIt = language === 'it';

  const toastBoxRef = useRef<HTMLDivElement>(null);
  const [isHoverPaused, setIsHoverPaused] = useState(false);

  useEffect(() => {
    setIsHoverPaused(false);
  }, [undoNotice?.id]);

  // Auto-dismiss after 5.5s unless hovered
  useEffect(() => {
    if (!undoNotice || isHoverPaused) return;
    const timer = window.setTimeout(() => {
      dismissUndoNotice();
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [undoNotice, isHoverPaused, dismissUndoNotice]);

  // Coordinate vertical lift with the floating AI assistant bubble
  useEffect(() => {
    if (!undoNotice) {
      setFloatingToastLift(TOAST_SOURCE_ID, 0);
      return;
    }

    const syncLift = () => {
      if (typeof window === 'undefined') return;
      const shouldLift = isTouchDevice || window.innerWidth < 920;
      if (!shouldLift) {
        setFloatingToastLift(TOAST_SOURCE_ID, 0);
        return;
      }
      const boxHeight = Math.ceil(toastBoxRef.current?.getBoundingClientRect().height || 44);
      const extraClearance = isTouchDevice ? (window.innerWidth >= 640 ? 24 : 16) : 12;
      setFloatingToastLift(TOAST_SOURCE_ID, boxHeight + extraClearance);
    };

    const rafId = window.requestAnimationFrame(syncLift);
    const el = toastBoxRef.current;
    const observer =
      el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncLift) : null;
    if (observer && el) observer.observe(el);
    window.addEventListener('resize', syncLift);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', syncLift);
      setFloatingToastLift(TOAST_SOURCE_ID, 0);
    };
  }, [undoNotice, isTouchDevice]);

  if (typeof document === 'undefined') return null;

  const renderMessage = () => {
    if (!undoNotice) return null;
    const titleSuffix = undoNotice.title?.trim() ? ` · ${undoNotice.title.trim()}` : '';
    switch (undoNotice.kind) {
      case 'edit':
        return (
          <>
            <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600 stroke-[2.5] shrink-0" />
            <span className="truncate">
              {isIt ? 'Modifiche salvate' : 'Changes saved'}
              {titleSuffix}
            </span>
          </>
        );
      case 'batch_edit':
        return (
          <>
            <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600 stroke-[2.5] shrink-0" />
            <span className="truncate">
              {isIt
                ? `${undoNotice.count} movimenti aggiornati`
                : `${undoNotice.count} movements updated`}
            </span>
          </>
        );
      case 'unite':
        return (
          <>
            <Layers className="w-4 h-4 text-emerald-400 dark:text-emerald-600 stroke-[2.25] shrink-0" />
            <span className="truncate">
              {isIt
                ? `${undoNotice.count} spese unite`
                : `${undoNotice.count} expenses united`}
            </span>
          </>
        );
      case 'delete':
        return (
          <>
            <Trash2 className="w-4 h-4 text-rose-400 dark:text-rose-600 stroke-[2.25] shrink-0" />
            <span className="truncate">
              {isIt ? 'Movimento eliminato' : 'Transaction deleted'}
              {titleSuffix}
            </span>
          </>
        );
      case 'batch_delete':
        return (
          <>
            <Trash2 className="w-4 h-4 text-rose-400 dark:text-rose-600 stroke-[2.25] shrink-0" />
            <span className="truncate">
              {isIt
                ? `${undoNotice.count} movimenti eliminati`
                : `${undoNotice.count} movements deleted`}
            </span>
          </>
        );
      case 'split':
        return (
          <>
            <Split className="w-4 h-4 text-emerald-400 dark:text-emerald-600 stroke-[2.25] shrink-0" />
            <span className="truncate">
              {isIt
                ? `${undoNotice.count} voci separate`
                : `${undoNotice.count} items split`}
            </span>
          </>
        );
      case 'extract':
        return (
          <>
            <Split className="w-4 h-4 text-emerald-400 dark:text-emerald-600 stroke-[2.25] shrink-0" />
            <span className="truncate">
              {isIt ? 'Voce estratta dal gruppo' : 'Item extracted from group'}
            </span>
          </>
        );
      default:
        return null;
    }
  };

  return createPortal(
    <AnimatePresence>
      {undoNotice && (
        <div
          className={`fixed ${
            isTouchDevice
              ? 'bottom-[calc(6.125rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(6.625rem+env(safe-area-inset-bottom,0px))]'
              : 'bottom-6'
          } left-1/2 -translate-x-1/2 z-[95] max-w-sm w-[92vw] sm:w-auto pointer-events-none`}
        >
          <motion.div
            ref={toastBoxRef}
            key={undoNotice.id}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 450, damping: 28 }}
            onMouseEnter={() => setIsHoverPaused(true)}
            onMouseLeave={() => setIsHoverPaused(false)}
            className="pointer-events-auto bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 px-3.5 py-2.5 rounded-2xl text-xs font-semibold shadow-2xl flex items-center gap-3 border border-zinc-800 dark:border-zinc-300 w-full justify-between"
          >
            <div className="flex items-center gap-2 min-w-0 truncate">{renderMessage()}</div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={triggerUndo}
                className="px-2.5 py-1 rounded-xl bg-zinc-800 dark:bg-zinc-200 hover:bg-zinc-700 dark:hover:bg-zinc-300 active:scale-95 text-white dark:text-zinc-950 font-bold text-xs shadow-xs transition-all cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3 shrink-0" />
                <span>{isIt ? 'Annulla' : 'Undo'}</span>
              </button>
              <button
                type="button"
                onClick={dismissUndoNotice}
                className="p-1.5 text-zinc-400 hover:text-white dark:hover:text-zinc-950 hover:bg-white/10 dark:hover:bg-zinc-900/10 rounded-lg transition-colors cursor-pointer"
                aria-label={isIt ? 'Chiudi avviso' : 'Dismiss notice'}
                title={isIt ? 'Chiudi' : 'Dismiss'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
