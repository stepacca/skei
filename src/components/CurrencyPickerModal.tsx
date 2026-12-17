import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X, Search, Check, Globe } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { getAllCurrencies, getCurrencyInfo, CurrencyInfo } from '../utils/currencies';
import { BACKDROP_TRANSITION, SPRING_MODAL } from '../utils/motion';
import { useScrollLock, useBottomSheetPull } from '../hooks/useBottomSheet';

export interface CurrencyPickerContentProps {
  selectedCurrency: string;
  onSelectCurrency: (currencyCode: string) => void;
  onClose: () => void;
  autoFocus?: boolean;
  listMaxHeightClass?: string;
}

export const CurrencyPickerContent: React.FC<CurrencyPickerContentProps> = ({
  selectedCurrency,
  onSelectCurrency,
  onClose,
  autoFocus = true,
  listMaxHeightClass = '',
}) => {
  const { mainCurrency, recentCurrencies, language } = useLedger();
  const isIt = language === 'it';
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const allCurrencies = useMemo(() => getAllCurrencies(), []);

  useEffect(() => {
    if (!autoFocus) return;
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [autoFocus]);

  const recentCurrencyItems = useMemo(() => {
    const ordered = Array.from(new Set([mainCurrency, ...recentCurrencies]))
      .map(c => c.toUpperCase())
      .filter(Boolean);
    return ordered.map(code => getCurrencyInfo(code));
  }, [mainCurrency, recentCurrencies]);

  const filteredCurrencies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allCurrencies;

    return allCurrencies
      .filter(
        c =>
          c.code.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.symbol.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const aCodeExact = a.code.toLowerCase() === q ? 0 : a.code.toLowerCase().startsWith(q) ? 1 : 2;
        const bCodeExact = b.code.toLowerCase() === q ? 0 : b.code.toLowerCase().startsWith(q) ? 1 : 2;
        if (aCodeExact !== bCodeExact) return aCodeExact - bCodeExact;
        const aNameStart = a.name.toLowerCase().startsWith(q) ? 0 : 1;
        const bNameStart = b.name.toLowerCase().startsWith(q) ? 0 : 1;
        if (aNameStart !== bNameStart) return aNameStart - bNameStart;
        return a.code.localeCompare(b.code);
      });
  }, [allCurrencies, searchQuery]);

  const normalizedSelected = (selectedCurrency || mainCurrency).toUpperCase();

  const handleSelect = (code: string) => {
    onSelectCurrency(code.toUpperCase());
    onClose();
  };

  const renderCurrencyRow = (item: CurrencyInfo, keyPrefix: string) => {
    const isSelected = item.code === normalizedSelected;
    const isBase = item.code === mainCurrency;

    return (
      <button
        key={`${keyPrefix}-${item.code}`}
        type="button"
        onClick={() => handleSelect(item.code)}
        className={`w-full min-h-[46px] px-3 py-2 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
          isSelected
            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
            : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/80 text-zinc-900 dark:text-zinc-100'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-8 rounded-xl flex items-center justify-center font-mono text-xs font-bold shrink-0 border ${
              isSelected
                ? 'bg-zinc-800 dark:bg-zinc-200 text-white dark:text-zinc-950 border-zinc-700 dark:border-zinc-300'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700'
            }`}
          >
            {item.symbol}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-bold text-xs tracking-wide">{item.code}</span>
              {isBase && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                    isSelected
                      ? 'bg-zinc-700 dark:bg-zinc-300 text-zinc-100 dark:text-zinc-900'
                      : 'bg-zinc-200/80 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200'
                  }`}
                >
                  {isIt ? 'Principale' : 'Base'}
                </span>
              )}
            </div>
            <p
              className={`text-[11px] truncate ${
                isSelected ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {item.name}
            </p>
          </div>
        </div>

        {isSelected && <Check className="w-4 h-4 shrink-0 stroke-[2.5]" />}
      </button>
    );
  };

  return (
    <div className="flex flex-col min-h-0 flex-1">
      {/* Search Input */}
      <div className="pb-3 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={
              isIt
                ? 'Cerca valuta (es. CHF, USD, Sterlina, ¥)...'
                : 'Search currency (e.g. BAM, USD, Pound, ¥)...'
            }
            className="w-full pl-9 pr-8 py-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-0.5 cursor-pointer"
              aria-label={isIt ? 'Cancella ricerca' : 'Clear search'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Currency List */}
      <div className={`pt-3 overflow-y-auto overscroll-contain flex-1 space-y-4 ${listMaxHeightClass}`}>
        {!searchQuery.trim() && recentCurrencyItems.length > 0 && (
          <div className="space-y-1">
            <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              {isIt ? 'Recenti e Comuni' : 'Recent & Common'}
            </div>
            <div className="space-y-1">
              {recentCurrencyItems.map(item => renderCurrencyRow(item, 'recent'))}
            </div>
          </div>
        )}

        <div className="space-y-1">
          <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            {searchQuery.trim()
              ? isIt
                ? `Risultati (${filteredCurrencies.length})`
                : `Matches (${filteredCurrencies.length})`
              : isIt
              ? `Tutte le Valute (${allCurrencies.length})`
              : `All World Currencies (${allCurrencies.length})`}
          </div>
          {filteredCurrencies.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-400 dark:text-zinc-500">
              {isIt
                ? `Nessuna valuta corrispondente a "${searchQuery}"`
                : `No currencies matching "${searchQuery}"`}
            </div>
          ) : (
            <div className="space-y-1">
              {filteredCurrencies.map(item => renderCurrencyRow(item, 'all'))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface CurrencyPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCurrency: string;
  onSelectCurrency: (currencyCode: string) => void;
  title?: string;
  subtitle?: string;
  zIndexClass?: string;
}

export const CurrencyPickerModal: React.FC<CurrencyPickerModalProps> = ({
  isOpen,
  onClose,
  selectedCurrency,
  onSelectCurrency,
  title,
  subtitle,
  zIndexClass = 'z-[110]',
}) => {
  const { language } = useLedger();
  const isIt = language === 'it';
  const resolvedTitle = title ?? (isIt ? 'Seleziona Valuta' : 'Select Currency');
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640
  );
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useScrollLock(isOpen);
  const { sheetRef, pullY, onHandlePointerDown } = useBottomSheetPull({
    isOpen,
    isMobile,
    onClose,
  });

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="currency-picker-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          onClick={e => {
            if (e.target === e.currentTarget) onClose();
          }}
          className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center p-0 sm:p-4 bg-zinc-950/60 backdrop-blur-xs cursor-pointer touch-none overscroll-none`}
        >
          <motion.div
            key="currency-picker-card-frame"
            initial={isMobile ? { opacity: 1, y: '100%' } : { opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={isMobile ? { opacity: 1, y: '100%' } : { opacity: 0, y: 14, scale: 0.97 }}
            transition={
              isMobile
                ? { type: 'spring', stiffness: 420, damping: 34, mass: 0.85 }
                : SPRING_MODAL
            }
            onClick={e => e.stopPropagation()}
            className="w-full sm:max-w-md flex justify-center"
          >
            <motion.div
              ref={sheetRef}
              style={isMobile ? { y: pullY } : undefined}
              className="bg-white dark:bg-zinc-900 rounded-t-[28px] sm:rounded-3xl border-t sm:border border-zinc-200/90 dark:border-zinc-800 shadow-2xl w-full max-h-[88dvh] flex flex-col overflow-hidden cursor-default touch-pan-y overscroll-contain"
            >
              {/* Mobile Grab Handle + Header */}
              <div
                data-sheet-handle="true"
                onPointerDown={onHandlePointerDown}
                className="shrink-0 touch-none sm:touch-auto select-none"
              >
                {isMobile && (
                  <div className="pt-2.5 pb-1 flex justify-center">
                    <div className="w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 cursor-grab active:cursor-grabbing" />
                  </div>
                )}

                <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center justify-center shrink-0">
                      <Globe className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-zinc-950 dark:text-white truncate">{resolvedTitle}</h3>
                      {subtitle && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{subtitle}</p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-2 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    aria-label={isIt ? 'Chiudi selettore valuta' : 'Close currency picker'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="px-4 pt-3 pb-3 flex flex-col min-h-0 flex-1">
                <CurrencyPickerContent
                  selectedCurrency={selectedCurrency}
                  onSelectCurrency={onSelectCurrency}
                  onClose={onClose}
                />
              </div>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
