import React, { useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { PENDING_JOIN_CODE_STORAGE_KEY } from '../utils/accountSharing';
import { LanguageSwitcher } from './LanguageSwitcher';
import {
  Sun,
  Moon,
  AlertCircle,
  RefreshCw,
  Users,
  Lock,
  Sparkles,
  ScanLine,
  BarChart3,
  Calculator,
  Clock,
  Tag,
  Check,
} from 'lucide-react';

type ShowcaseTab = 'quicklog' | 'receipts' | 'stats';

export const AuthGate: React.FC = () => {
  const { signInWithGoogle, isAuthReady, language } = useLedger();
  const isIt = language === 'it';
  const { resolvedTheme, toggleTheme } = useTheme();
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeShowcase, setActiveShowcase] = useState<ShowcaseTab>('quicklog');
  const [pendingInviteCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return sessionStorage.getItem(PENDING_JOIN_CODE_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  const handleSignIn = async () => {
    try {
      setIsSigningIn(true);
      setErrorMessage(null);
      await signInWithGoogle();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : isIt
          ? 'Accesso annullato o si è verificato un errore.'
          : 'Sign-in was cancelled or encountered an error.';
      setErrorMessage(msg);
    } finally {
      setIsSigningIn(false);
    }
  };

  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#09090b] flex flex-col items-center justify-center p-4 text-zinc-900 dark:text-zinc-100 transition-colors">
        <div className="w-12 h-12 rounded-2xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center font-mono text-xl font-bold shadow-sm">
          €
        </div>
        <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
          {isIt ? 'Caricamento…' : 'Loading…'}
        </p>
      </div>
    );
  }

  const showcaseTabs: { id: ShowcaseTab; label: string; icon: React.ElementType }[] = [
    {
      id: 'quicklog',
      label: isIt ? 'Registra al volo' : 'Quick Log',
      icon: Calculator,
    },
    {
      id: 'receipts',
      label: isIt ? 'Scontrini & IA' : 'Receipts & AI',
      icon: ScanLine,
    },
    {
      id: 'stats',
      label: isIt ? 'Debiti & Stats' : 'Debts & Stats',
      icon: BarChart3,
    },
  ];

  return (
    <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#09090b] flex flex-col justify-between px-4 py-5 sm:px-8 sm:py-7 font-sans text-zinc-900 dark:text-zinc-100 antialiased transition-colors">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 flex items-center justify-center text-white dark:text-zinc-950 font-mono text-sm font-bold shadow-2xs shrink-0">
            €
          </div>
          <span className="font-bold text-base tracking-tight text-zinc-950 dark:text-white">
            Skei
          </span>
        </div>

        <div className="flex items-center gap-2">
          <LanguageSwitcher variant="compact" layoutId="authgate-lang" />
          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:border-zinc-300 dark:hover:border-zinc-700 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title={
              isIt
                ? `Passa alla modalità ${resolvedTheme === 'dark' ? 'chiara' : 'scura'}`
                : `Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`
            }
            aria-label={isIt ? 'Cambia tema' : 'Toggle theme'}
          >
            {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto my-auto py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Hero & Sign-in */}
          <section className="lg:col-span-6 space-y-6 min-w-0">
            <div className="space-y-3.5">
              <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-extrabold tracking-tight text-zinc-950 dark:text-white leading-[1.08] text-balance">
                {isIt
                  ? 'Segna ogni spesa in un attimo. Controllala con calma dopo.'
                  : 'Log expenses in seconds. Review them calmly later.'}
              </h1>
              <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-lg">
                {isIt
                  ? 'Inserisci l’importo alla cassa in due tocchi, fotografa gli scontrini della spesa, tieni traccia di chi ti deve soldi e rivedi tutto con chiarezza da telefono o computer.'
                  : 'Tap in an amount at checkout, scan grocery receipts, track who owes you, and review everything clearly later on phone, tablet, or desktop.'}
              </p>
              <p className="text-xs text-zinc-400 dark:text-zinc-500">
                {isIt
                  ? '“Schei” significa soldi in dialetto veneto.'
                  : '“Schei” means money in Veneto dialect.'}
              </p>
            </div>

            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-5 sm:p-6 shadow-2xs space-y-4">
              {pendingInviteCode && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 rounded-xl flex items-center gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                  <Users className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="leading-snug">
                    {isIt ? (
                      <>
                        Accedi con Google per unirti al conto condiviso{' '}
                        <strong className="font-mono tracking-wide">{pendingInviteCode}</strong>.
                      </>
                    ) : (
                      <>
                        Sign in with Google to join shared wallet{' '}
                        <strong className="font-mono tracking-wide">{pendingInviteCode}</strong>.
                      </>
                    )}
                  </span>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="truncate">{errorMessage}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleSignIn}
                disabled={isSigningIn}
                className="w-full min-h-[48px] py-3.5 px-4 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold text-sm rounded-xl shadow-2xs flex items-center justify-center gap-3 transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {isSigningIn ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-zinc-400 dark:text-zinc-600 shrink-0" />
                ) : (
                  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                )}
                <span>
                  {isSigningIn
                    ? isIt
                      ? 'Connessione a Google…'
                      : 'Connecting to Google…'
                    : isIt
                    ? 'Continua con Google'
                    : 'Continue with Google'}
                </span>
              </button>

              <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <Lock className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {isIt
                    ? 'Privato sul tuo account Google. Nessun accesso bancario o pubblicità.'
                    : 'Private to your Google account. No bank logins, trackers, or ads.'}
                </span>
              </div>
            </div>
          </section>

          {/* Right Product Preview */}
          <aside className="lg:col-span-6 min-w-0">
            <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden">
              {/* Interactive Tab Switcher */}
              <div className="p-2 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50">
                <div className="grid grid-cols-3 gap-1">
                  {showcaseTabs.map(tab => {
                    const Icon = tab.icon;
                    const isActive = activeShowcase === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveShowcase(tab.id)}
                        className={`min-h-[38px] px-2.5 py-2 rounded-xl text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          isActive
                            ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-2xs border border-zinc-200/80 dark:border-zinc-700/80'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Showcase Canvas */}
              <div className="p-5 sm:p-6 space-y-5">
                {activeShowcase === 'quicklog' && (
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-zinc-100 dark:border-zinc-800">
                      <div>
                        <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                          {isIt ? 'Alla cassa · 2 secondi' : 'At checkout · 2 taps'}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {isIt
                            ? 'Segna ora, sistema i dettagli più tardi anche dal PC'
                            : 'Log fast now, tidy up details later on any device'}
                        </p>
                      </div>
                      <span className="font-mono text-2xl font-extrabold tabular-nums text-zinc-950 dark:text-white shrink-0">
                        €18,50
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/70 dark:border-zinc-700/70 flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {isIt ? 'Cibo e Bar' : 'Food & Dining'}
                        </span>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      </div>
                      <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 flex items-center gap-2 text-amber-900 dark:text-amber-200">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-semibold truncate">
                          {isIt ? 'Da Smistare' : 'Sort Later'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300">
                        <Tag className="w-3 h-3" />
                        <span>{isIt ? '#WeekendRoma' : '#RomeWeekend'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                        <Users className="w-3 h-3" />
                        <span>{isIt ? 'Marco ti deve €9,25' : 'Marco owes €9.25'}</span>
                      </span>
                    </div>
                  </div>
                )}

                {activeShowcase === 'receipts' && (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                          <ScanLine className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>{isIt ? 'Scontrino Spesa · Riconosciuto' : 'Grocery Receipt · Scanned'}</span>
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                          {isIt
                            ? 'Diviso automaticamente per reparto in un clic'
                            : 'Split cleanly by grocery section in one tap'}
                        </p>
                      </div>
                      <span className="font-mono text-lg font-extrabold tabular-nums text-zinc-950 dark:text-white shrink-0">
                        €34,80
                      </span>
                    </div>

                    <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                      <div className="py-2 flex items-center justify-between gap-2">
                        <span className="text-zinc-700 dark:text-zinc-300 truncate">
                          {isIt ? 'Frutta, verdura e dispensa' : 'Produce & pantry staples'}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-white shrink-0">
                          €21,40
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-2">
                        <span className="text-zinc-700 dark:text-zinc-300 truncate">
                          {isIt ? 'Casa e detersivi' : 'Household & cleaning'}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-white shrink-0">
                          €8,90
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-2">
                        <span className="text-zinc-700 dark:text-zinc-300 truncate">
                          {isIt ? 'Snack e bevande' : 'Snacks & drinks'}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-white shrink-0">
                          €4,50
                        </span>
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 flex items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                      <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">
                        {isIt
                          ? '“Quanto ho speso di spesa questo mese?”'
                          : '“How much did I spend on groceries this month?”'}
                      </span>
                    </div>
                  </div>
                )}

                {activeShowcase === 'stats' && (
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 block">
                          {isIt ? 'Quadro mensile' : 'Monthly snapshot'}
                        </span>
                        <span className="font-mono text-xl font-extrabold tabular-nums text-zinc-950 dark:text-white">
                          +€1.080
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        {isIt ? 'In linea con il budget' : 'On track'}
                      </span>
                    </div>

                    <svg viewBox="0 0 216 56" className="w-full h-14 overflow-visible">
                      <polyline
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points="0,44 36,40 72,22 108,26 144,29 180,20 216,10"
                        className="text-emerald-600 dark:text-emerald-400"
                      />
                    </svg>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 space-y-0.5">
                        <span className="text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold block truncate">
                          {isIt ? '#WeekendRoma' : '#RomeWeekend'}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-white block">
                          €342,00
                        </span>
                      </div>
                      <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 space-y-0.5">
                        <span className="text-[11px] text-amber-800 dark:text-amber-300 font-semibold block truncate">
                          {isIt ? 'Da ricevere · Marco' : 'Owed · Marco'}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-white block">
                          €18,50
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-2 gap-x-4 gap-y-2 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="truncate">
                      {isIt ? 'Da Smistare per dopo' : 'Sort Later when rushed'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ScanLine className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="truncate">
                      {isIt ? 'Lettura scontrini spesa' : 'Grocery receipt scan'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Tag className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="truncate">
                      {isIt ? '#Tag viaggi e debiti' : '#Tags, trips & debts'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Users className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="truncate">
                      {isIt ? 'Portafogli condivisi' : 'Shared house wallets'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto pt-4 flex items-center justify-between text-[11px] text-zinc-400 dark:text-zinc-500">
        <span>Skei</span>
        <span>
          {isIt ? 'Telefono · Tablet · Computer' : 'Phone · Tablet · Desktop'}
        </span>
      </footer>
    </div>
  );
};
