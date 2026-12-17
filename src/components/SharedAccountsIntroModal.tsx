import React from 'react';
import { ArrowRight, Globe, Link2, ShieldCheck, Users, X } from 'lucide-react';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';
import { SharedMemberProfile } from '../types';
import { useLedger } from '../context/LedgerContext';
import { TRANSLATIONS } from '../utils/i18n';
import { LanguageSwitcher } from './LanguageSwitcher';

interface SharedAccountsIntroModalProps {
  isOpen: boolean;
  onDismiss: () => void;
  onExploreSharing: () => void;
  onJoinWithCode: () => void;
}

const SAMPLE_COLLABORATORS: SharedMemberProfile[] = [
  {
    uid: 'intro-anna',
    displayName: 'Anna Rossi',
    role: 'manager',
    joinedAt: '2026-10-01T10:00:00Z',
  },
  {
    uid: 'intro-luca',
    displayName: 'Luca Verdi',
    role: 'editor',
    joinedAt: '2026-10-03T12:00:00Z',
  },
  {
    uid: 'intro-sara',
    displayName: 'Sara Bianchi',
    role: 'editor',
    joinedAt: '2026-10-05T15:00:00Z',
  },
];

export const SharedAccountsIntroModal: React.FC<SharedAccountsIntroModalProps> = ({
  isOpen,
  onDismiss,
  onExploreSharing,
  onJoinWithCode,
}) => {
  const { language } = useLedger();
  const t = TRANSLATIONS[language].sharedIntro;

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onDismiss}
      zIndexClass="z-[65]"
      maxWidthClass="sm:max-w-md"
    >
      <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-3 min-w-0">
            <div className="flex items-center gap-3">
              <SharedAvatarStack members={SAMPLE_COLLABORATORS} size="lg" max={3} />
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                {language === 'it' ? 'Nuova Funzione' : 'New Feature'}
              </span>
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
                {t.title}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                {t.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="w-10 h-10 -mr-1 -mt-1 rounded-xl flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label={language === 'it' ? 'Chiudi annuncio' : 'Close announcement'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Hairline-divided capability list */}
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 border-y border-zinc-100 dark:border-zinc-800/80">
          <div className="py-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center justify-center shrink-0 mt-0.5">
              <Link2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-zinc-950 dark:text-white">
                {t.item1Title}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                {t.item1Desc}
              </p>
            </div>
          </div>

          <div className="py-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-zinc-950 dark:text-white">
                {t.item2Title}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                {t.item2Desc}
              </p>
            </div>
          </div>

          <div className="py-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center justify-center shrink-0 mt-0.5">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-zinc-950 dark:text-white">
                {t.item3Title}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                {t.item3Desc}
              </p>
            </div>
          </div>

          <div className="py-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
              <Globe className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <p className="text-xs sm:text-sm font-semibold text-zinc-950 dark:text-white">
                  {t.item4Title}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  {t.item4Desc}
                </p>
              </div>
              <div className="pt-0.5">
                <LanguageSwitcher variant="compact" layoutId="shared-intro-language" />
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="space-y-2.5 pt-0.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onExploreSharing}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs active:scale-[0.98]"
            >
              <span>{t.setupSharing}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onJoinWithCode}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap active:scale-[0.98]"
            >
              <Link2 className="w-4 h-4" />
              <span>{t.joinWithCode}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="w-full min-h-[40px] py-2 rounded-xl text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:bg-zinc-100/70 dark:hover:bg-zinc-800/70 transition-colors cursor-pointer"
          >
            {t.gotIt}
          </button>
        </div>
      </div>
    </ResponsiveSheet>
  );
};
