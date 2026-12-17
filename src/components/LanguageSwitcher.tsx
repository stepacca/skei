import React from 'react';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { AppLanguage } from '../utils/i18n';
import { EmojiGlyph } from './EmojiGlyph';

interface LanguageSwitcherProps {
  layoutId?: string;
  variant?: 'segmented' | 'compact' | 'hero';
  className?: string;
}

const LANGUAGES: { id: AppLanguage; label: string; nativeName: string; flag: string }[] = [
  { id: 'en', label: 'English', nativeName: 'English', flag: '🇬🇧' },
  { id: 'it', label: 'Italiano', nativeName: 'Italiano', flag: '🇮🇹' },
];

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  layoutId = 'language-switch-pill',
  variant = 'segmented',
  className = '',
}) => {
  const { language, setLanguage } = useLedger();

  if (variant === 'compact') {
    return (
      <div
        className={`inline-flex items-center p-0.5 rounded-xl bg-zinc-100/90 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 ${className}`}
        role="group"
        aria-label="Language selection"
      >
        {LANGUAGES.map(lang => {
          const isSelected = language === lang.id;
          return (
            <button
              key={lang.id}
              type="button"
              onClick={() => setLanguage(lang.id)}
              aria-pressed={isSelected}
              className={`relative px-2.5 py-1.5 rounded-[10px] text-xs font-medium transition-colors cursor-pointer select-none whitespace-nowrap ${
                isSelected
                  ? 'text-zinc-950 dark:text-white font-semibold'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {isSelected && (
                <motion.div
                  layoutId={`${layoutId}-compact`}
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  className="absolute inset-0 rounded-[10px] bg-white dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70 shadow-2xs pointer-events-none"
                />
              )}
              <span className="relative z-10">{lang.nativeName}</span>
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === 'hero') {
    return (
      <div className={`grid grid-cols-2 gap-2.5 w-full ${className}`}>
        {LANGUAGES.map(lang => {
          const isSelected = language === lang.id;
          return (
            <button
              key={lang.id}
              type="button"
              onClick={() => setLanguage(lang.id)}
              className={`relative p-3 sm:p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-3 active:scale-[0.98] ${
                isSelected
                  ? 'border-zinc-950 dark:border-white bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 shadow-xs'
                  : 'border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0 ${
                  isSelected
                    ? 'bg-white/15 dark:bg-zinc-950/10'
                    : 'bg-zinc-100 dark:bg-zinc-800'
                }`}
              >
                <EmojiGlyph emoji={lang.flag} label={lang.nativeName} />
              </div>
              <div className="min-w-0">
                <span className="text-xs sm:text-sm font-bold block truncate leading-tight">
                  {lang.nativeName}
                </span>
                <span
                  className={`text-[11px] block truncate mt-0.5 ${
                    isSelected ? 'opacity-80' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {lang.id === 'it' ? 'Interfaccia in italiano' : 'English interface'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  // Standard Segmented control
  return (
    <div
      className={`grid grid-cols-2 sm:inline-flex items-center p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl border border-zinc-200/70 dark:border-zinc-700/70 shadow-2xs w-full sm:w-auto ${className}`}
      role="group"
      aria-label="Language selection"
    >
      {LANGUAGES.map(lang => {
        const isSelected = language === lang.id;
        return (
          <button
            key={lang.id}
            type="button"
            onClick={() => setLanguage(lang.id)}
            aria-pressed={isSelected}
            className={`relative px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer select-none flex items-center justify-center whitespace-nowrap ${
              isSelected
                ? 'text-zinc-950 dark:text-white font-bold'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            {isSelected && (
              <motion.div
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-700 shadow-2xs pointer-events-none"
              />
            )}
            <span className="relative z-10 flex items-center justify-center gap-1.5">
              <EmojiGlyph emoji={lang.flag} label={lang.nativeName} />
              <span>{lang.nativeName}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
