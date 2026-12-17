import React, { useEffect, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { Transaction, TransactionLocation } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { ResponsiveSheet } from './ResponsiveSheet';
import { TransactionMapEditor } from './TransactionMapEditor';

interface LocationAssignModalProps {
  transaction: Transaction | null;
  onClose: () => void;
  onSaveLocation: (location?: TransactionLocation) => void;
  zIndexClass?: string;
}

export const LocationAssignModal: React.FC<LocationAssignModalProps> = ({
  transaction,
  onClose,
  onSaveLocation,
  zIndexClass = 'z-[90]',
}) => {
  const { mainCurrency, formatCurrency, language } = useLedger();
  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [draftLocation, setDraftLocation] = useState<TransactionLocation | undefined>(
    transaction?.location
  );

  useEffect(() => {
    setDraftLocation(transaction?.location);
  }, [transaction]);

  useEffect(() => {
    if (!transaction) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [transaction, onClose]);

  const handleSave = () => {
    onSaveLocation(draftLocation);
    onClose();
  };

  return (
    <ResponsiveSheet
      isOpen={!!transaction}
      onClose={onClose}
      zIndexClass={zIndexClass}
      maxWidthClass="sm:max-w-lg"
    >
      {transaction && (
        <div className="p-4 pt-2 sm:p-5 flex flex-col min-h-0 flex-1 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-3 shrink-0">
            <div className="min-w-0 pr-2">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>{isIt ? 'Modifica Luogo' : 'Edit Location'}</span>
              </h3>
              <p className="text-xs text-zinc-400 dark:text-zinc-500 truncate mt-0.5">
                {transaction.note || (isIt ? 'Movimento' : 'Movement')} ·{' '}
                {formatCurrency(
                  transaction.amount,
                  transaction.mainCurrency || mainCurrency
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
              aria-label={t.common.close}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Map & Venue Search */}
          <div className="overflow-y-auto overscroll-contain flex-1 min-h-0 pr-0.5">
            <TransactionMapEditor
              location={draftLocation}
              onChangeLocation={setDraftLocation}
            />
          </div>

          {/* Footer */}
          <div className="pt-3 mt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2 text-xs font-semibold border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 py-2 text-xs font-semibold rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 shadow-xs transition-colors cursor-pointer"
            >
              {t.common.save}
            </button>
          </div>
        </div>
      )}
    </ResponsiveSheet>
  );
};
