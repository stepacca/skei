import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Smartphone, ChevronDown, Copy, Check, Play, Link2, ClipboardPaste } from 'lucide-react';
import { ACCORDION_TRANSITION } from '../utils/motion';
import { ParsedExpenseIntake } from '../utils/quickLogIntake';
import { useLedger } from '../context/LedgerContext';

interface AppleShortcutGuideCardProps {
  defaultAccountName?: string;
}

export const AppleShortcutGuideCard: React.FC<AppleShortcutGuideCardProps> = ({
  defaultAccountName,
}) => {
  const { language } = useLedger();
  const isIt = language === 'it';

  const [isExpanded, setIsExpanded] = useState(false);
  const [mode, setMode] = useState<'url' | 'pwa'>('url');
  const [includeNote, setIncludeNote] = useState(true);
  const [includeAccount, setIncludeAccount] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://skei-app.ai.studio';

  const hostOnly = useMemo(() => {
    try {
      return new URL(origin).host;
    } catch {
      return 'skei-app.ai.studio';
    }
  }, [origin]);

  const templateUrl = useMemo(() => {
    const params: string[] = ['amount=[Amount]'];
    if (includeNote) params.push('note=[URL Encoded Merchant]');
    if (includeAccount) params.push('account=[URL Encoded Card]');
    return `${origin}/?${params.join('&')}`;
  }, [origin, includeNote, includeAccount]);

  const sampleCopyExample = includeNote ? '12.50 | Coffee Shop' : '12.50';

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId(prev => (prev === id ? null : prev));
      }, 2000);
    } catch {
      // Ignore clipboard write errors in restricted contexts
    }
  };

  const handleTestPrefill = () => {
    const detail: ParsedExpenseIntake = {
      cents: 1450,
      amount: 14.5,
      note: includeNote ? 'Coffee Shop' : undefined,
      accountQuery: includeAccount ? defaultAccountName : undefined,
    };
    window.dispatchEvent(new CustomEvent('skei-quicklog-prefill', { detail }));
  };

  return (
    <div className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden transition-colors">
      <button
        type="button"
        onClick={() => setIsExpanded(prev => !prev)}
        aria-expanded={isExpanded}
        className="w-full p-4 text-left hover:bg-zinc-50/70 dark:hover:bg-zinc-800/50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4 stroke-[2.1]" />
          </div>
          <div className="min-w-0">
            <span className="font-semibold text-zinc-950 dark:text-white text-sm block">
              {isIt ? 'Comandi Rapidi iPhone (Tap-to-Pay)' : 'iPhone Tap-to-Pay Shortcut'}
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 block truncate">
              {isIt
                ? 'Compilazione URL automatica o Incolla su schermata Home per Apple Wallet'
                : 'Custom URL auto-fill or Home Screen Paste for Apple Wallet'}
            </span>
          </div>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-200 ${
            isExpanded ? 'rotate-180 text-zinc-900 dark:text-zinc-100' : ''
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            key="shortcut-guide-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={ACCORDION_TRANSITION}
            className="overflow-hidden border-t border-zinc-100 dark:border-zinc-800"
          >
            <div className="p-4 space-y-3.5 text-xs">
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 dark:bg-zinc-800/80 rounded-xl border border-zinc-200/60 dark:border-zinc-700/60">
                <button
                  type="button"
                  onClick={() => setMode('url')}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    mode === 'url'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{isIt ? 'URL Personalizzato' : 'Custom URL (Auto)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('pwa')}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    mode === 'pwa'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                  <span>{isIt ? 'Schermata Home (Incolla)' : 'Home Screen (Paste)'}</span>
                </button>
              </div>

              {mode === 'url' ? (
                <div className="space-y-3">
                  <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {isIt
                      ? 'Apre Skei in Safari precompilando subito importo ed esercente di Apple Wallet, senza conferme dagli appunti.'
                      : 'Opens Skei in Safari with the Wallet amount and merchant pre-filled immediately—no clipboard prompt needed.'}
                  </p>

                  {/* Parameter Toggles */}
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none text-zinc-700 dark:text-zinc-300 font-medium">
                      <input
                        type="checkbox"
                        checked={includeNote}
                        onChange={e => setIncludeNote(e.target.checked)}
                        className="rounded border-zinc-300 dark:border-zinc-600 text-zinc-950 focus:ring-0 cursor-pointer"
                      />
                      <span>{isIt ? 'Includi Esercente' : 'Include Merchant Note'}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none text-zinc-700 dark:text-zinc-300 font-medium">
                      <input
                        type="checkbox"
                        checked={includeAccount}
                        onChange={e => setIncludeAccount(e.target.checked)}
                        className="rounded border-zinc-300 dark:border-zinc-600 text-zinc-950 focus:ring-0 cursor-pointer"
                      />
                      <span>{isIt ? 'Abbina Carta/Conto' : 'Match Card Account'}</span>
                    </label>
                  </div>

                  {/* URL Template Preview */}
                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
                    <div className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 break-all leading-relaxed select-all">
                      {templateUrl}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleCopy('url', templateUrl)}
                        className="px-3 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                      >
                        {copiedId === 'url' ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {copiedId === 'url'
                            ? (isIt ? 'Copiato' : 'Copied')
                            : (isIt ? 'Copia Modello' : 'Copy Template')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleTestPrefill}
                        className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5 shrink-0" />
                        <span>{isIt ? 'Prova in Registrazione' : 'Test in Quick Log'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Apple Shortcuts Steps */}
                  <ol className="space-y-1.5 text-zinc-600 dark:text-zinc-400 list-decimal list-inside leading-relaxed">
                    <li>
                      {isIt ? (
                        <>
                          Automazione: <strong className="text-zinc-900 dark:text-zinc-200">Transazione</strong> · Quando viene toccata <strong className="text-zinc-900 dark:text-zinc-200">Qualsiasi carta</strong>.
                        </>
                      ) : (
                        <>
                          Trigger: <strong className="text-zinc-900 dark:text-zinc-200">Transaction</strong> · When <strong className="text-zinc-900 dark:text-zinc-200">Any Card</strong> is tapped.
                        </>
                      )}
                    </li>
                    {includeNote || includeAccount ? (
                      <li>
                        {isIt ? (
                          <>
                            Aggiungi <strong className="text-zinc-900 dark:text-zinc-200">Codifica URL</strong> per{' '}
                            {includeNote ? 'Esercente' : ''}
                            {includeNote && includeAccount ? ' e ' : ''}
                            {includeAccount ? 'Carta o Pass' : ''} per gestire gli spazi.
                          </>
                        ) : (
                          <>
                            Add <strong className="text-zinc-900 dark:text-zinc-200">URL Encode</strong> for{' '}
                            {includeNote ? 'Merchant' : ''}
                            {includeNote && includeAccount ? ' and ' : ''}
                            {includeAccount ? 'Card or Pass' : ''} so spaces stay valid.
                          </>
                        )}
                      </li>
                    ) : null}
                    <li>
                      {isIt ? (
                        <>
                          Aggiungi <strong className="text-zinc-900 dark:text-zinc-200">URL</strong> con il modello sopra sostituendo le parentesi con le variabili Wallet, poi <strong className="text-zinc-900 dark:text-zinc-200">Apri URL</strong>.
                        </>
                      ) : (
                        <>
                          Add <strong className="text-zinc-900 dark:text-zinc-200">URL</strong> with the template above, replacing brackets with Apple Wallet variables, then <strong className="text-zinc-900 dark:text-zinc-200">Open URLs</strong>.
                        </>
                      )}
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {isIt ? (
                      <>
                        Il launcher <span className="font-mono text-zinc-900 dark:text-zinc-200">webapp://{hostOnly}/</span> rimuove i parametri URL e blocca la lettura automatica: usa un tocco rapido su <strong className="text-zinc-900 dark:text-zinc-200">Incolla</strong> in Registrazione Rapida.
                      </>
                    ) : (
                      <>
                        Apple&apos;s <span className="font-mono text-zinc-900 dark:text-zinc-200">webapp://{hostOnly}/</span> launcher drops URL parameters and blocks silent clipboard reads on launch, so use one quick tap on <strong className="text-zinc-900 dark:text-zinc-200">Paste</strong> inside Quick Log.
                      </>
                    )}
                  </p>

                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isIt
                        ? 'Formato consigliato negli appunti (copia importo e negozio):'
                        : 'Recommended clipboard format (copies both amount and store):'}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 select-all">
                      [Amount] | [Merchant]
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('pwa', sampleCopyExample)}
                      className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                    >
                      {copiedId === 'pwa' ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {copiedId === 'pwa'
                          ? (isIt ? 'Esempio Copiato' : 'Copied Sample')
                          : (isIt ? `Copia Esempio (${sampleCopyExample})` : `Copy Sample (${sampleCopyExample})`)}
                      </span>
                    </button>
                  </div>

                  <ol className="space-y-1.5 text-zinc-600 dark:text-zinc-400 list-decimal list-inside leading-relaxed">
                    <li>
                      {isIt ? (
                        <>
                          Aggiorna l&apos;azione <strong className="text-zinc-900 dark:text-zinc-200">Copia negli appunti</strong> in <strong className="text-zinc-900 dark:text-zinc-200">[Importo] | [Esercente]</strong> (o solo <strong className="text-zinc-900 dark:text-zinc-200">[Importo]</strong>).
                        </>
                      ) : (
                        <>
                          Update your <strong className="text-zinc-900 dark:text-zinc-200">Copy to clipboard</strong> action from Merchant-only to <strong className="text-zinc-900 dark:text-zinc-200">[Amount] | [Merchant]</strong> (or just <strong className="text-zinc-900 dark:text-zinc-200">[Amount]</strong>).
                        </>
                      )}
                    </li>
                    <li>
                      {isIt ? (
                        <>
                          Mantieni <strong className="text-zinc-900 dark:text-zinc-200">Apri webapp://{hostOnly}/</strong> come azione finale.
                        </>
                      ) : (
                        <>
                          Keep <strong className="text-zinc-900 dark:text-zinc-200">Open webapp://{hostOnly}/</strong> as your launch action.
                        </>
                      )}
                    </li>
                    <li>
                      {isIt ? (
                        <>
                          Tocca <strong className="text-zinc-900 dark:text-zinc-200">Incolla</strong> sul display di Registrazione Rapida, poi tocca la categoria.
                        </>
                      ) : (
                        <>
                          Tap <strong className="text-zinc-900 dark:text-zinc-200">Paste</strong> on Skei&apos;s Quick Log display, then tap your category card.
                        </>
                      )}
                    </li>
                  </ol>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
