import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Trash2 } from 'lucide-react';
import { Transaction } from '../types';
import { useLedger } from '../context/LedgerContext';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';

export interface DeleteMovementModalProps {
  isOpen: boolean;
  transaction: Transaction | null;
  onClose: () => void;
  onConfirm?: () => void;
}

export const DeleteMovementModal: React.FC<DeleteMovementModalProps> = ({
  isOpen,
  transaction,
  onClose,
  onConfirm,
}) => {
  const { deleteTransaction, formatEUR } = useLedger();

  useEffect(() => {
    if (!isOpen || !transaction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, transaction, onClose]);

  if (typeof document === 'undefined') return null;

  const handleDelete = () => {
    if (!transaction) return;
    deleteTransaction(transaction.id);
    if (onConfirm) onConfirm();
    onClose();
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && transaction && (
        <motion.div
          key="delete-movement-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          onClick={e => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[120] overflow-y-auto bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
        >
          <motion.div
            key="delete-movement-card"
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={SPRING_MODAL}
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-sm w-full p-5 relative text-zinc-900 dark:text-zinc-100 cursor-default"
          >
            <div className="flex items-center gap-3 mb-3 text-red-600 dark:text-red-400">
              <div className="w-9 h-9 rounded-2xl bg-red-50 dark:bg-red-950/40 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm">Delete Movement</h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">This action cannot be undone.</p>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 mb-4 text-xs space-y-1 text-left">
              <div className="font-bold text-zinc-950 dark:text-zinc-100 truncate">
                {transaction.note || (transaction.type === 'transfer' ? 'Transfer' : 'Expense')}
              </div>
              <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 text-[11px]">
                <span>{transaction.date}</span>
                <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-100">
                  {formatEUR(transaction.amount)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-red-600 hover:bg-red-700 active:scale-95 text-white transition-all shadow-xs cursor-pointer"
              >
                Delete
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
