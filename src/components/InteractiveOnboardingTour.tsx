import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { Account, AccountInvite, AccountType } from '../types';
import { CategoryManagerContent } from './CategoryCustomizerModal';
import { CurrencyPickerModal } from './CurrencyPickerModal';
import { LanguageSwitcher } from './LanguageSwitcher';
import { getIcon } from '../utils/icons';
import { buildInviteUrl } from '../utils/accountSharing';
import { ACCOUNT_TYPE_COLORS, resolveAccountColor } from '../utils/colors';
import { getCurrencyInfo } from '../utils/currencies';
import { TRANSLATIONS } from '../utils/i18n';
import {
  normalizeDecimalInput,
  numberToInputString,
  parseItalianNumber,
  round2,
  roundDecimalString,
} from '../utils/format';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calculator,
  Car,
  Check,
  Clock,
  Copy,
  Delete,
  Edit2,
  Film,
  Globe,
  Link2,
  Loader2,
  Plus,
  ScanLine,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Users,
  Utensils,
  X,
} from 'lucide-react';

type AppTab = 'log' | 'movements' | 'accounts' | 'stats';

interface InteractiveOnboardingTourProps {
  isOpen: boolean;
  onClose: (options?: { markSharedIntroSeen?: boolean }) => void;
  onNavigateTab: (tab: AppTab) => void;
}

interface TourStepConfig {
  id: 'welcome' | 'quick-log' | 'review-stats' | 'accounts-setup' | 'categories';
  tab: AppTab;
  tabLabel: string;
  title: string;
  subtitle: string;
}

const POPULAR_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD'];

const getAccountTypes = (
  language: 'en' | 'it'
): { type: AccountType; label: string; icon: string }[] =>
  language === 'it'
    ? [
        { type: 'checking', label: 'Conto Corrente', icon: 'Landmark' },
        { type: 'savings', label: 'Risparmi', icon: 'Vault' },
        { type: 'credit', label: 'Carta di Credito', icon: 'CreditCard' },
        { type: 'cash', label: 'Contanti', icon: 'Banknote' },
        { type: 'investment', label: 'Investimenti', icon: 'TrendingUp' },
      ]
    : [
        { type: 'checking', label: 'Checking', icon: 'Landmark' },
        { type: 'savings', label: 'Savings', icon: 'Vault' },
        { type: 'credit', label: 'Credit Card', icon: 'CreditCard' },
        { type: 'cash', label: 'Cash', icon: 'Banknote' },
        { type: 'investment', label: 'Investment', icon: 'TrendingUp' },
      ];

const ICON_FOR_ACCOUNT_TYPE: Record<AccountType, string> = {
  checking: 'Landmark',
  savings: 'Vault',
  credit: 'CreditCard',
  cash: 'Banknote',
  investment: 'TrendingUp',
};

const getBalanceHintByType = (language: 'en' | 'it'): Record<AccountType, string> =>
  language === 'it'
    ? {
        checking: 'Controlla la tua app bancaria per il saldo attuale del conto.',
        savings: 'Inserisci il saldo attuale di questo conto risparmi.',
        credit: 'Inserisci il saldo attuale della carta (usa il segno meno se negativo).',
        cash: 'Conta i contanti che hai attualmente nel portafoglio.',
        investment: 'Inserisci il valore attuale di questo conto investimenti.',
      }
    : {
        checking: 'Check your banking app for your current checking balance.',
        savings: 'Enter the current balance in this savings account.',
        credit: 'Enter your current card balance (use a minus sign if owed).',
        cash: 'Count the physical cash you currently have in your wallet.',
        investment: 'Enter the current value of this investment account.',
      };

/* ============================================================================ */
/* STEP 2 INTERACTIVE PREVIEW: QUICK LOG + RECEIPT AI */
/* ============================================================================ */
const MiniCaptureMockup: React.FC<{
  formatCurrency: (amount: number) => string;
  currencySymbol: string;
  language: 'en' | 'it';
}> = ({ formatCurrency, currencySymbol, language }) => {
  const isIt = language === 'it';
  const [previewMode, setPreviewMode] = useState<'keypad' | 'receipt'>('keypad');
  const [cents, setCents] = useState<number>(1250);
  const [owedActive, setOwedActive] = useState<boolean>(false);
  const [tripTagActive, setTripTagActive] = useState<boolean>(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [receiptLogged, setReceiptLogged] = useState<boolean>(false);

  const handleDigit = (d: string) => {
    setFeedback(null);
    setCents(prev => {
      const next = prev * 10 + Number(d);
      return next > 9999999 ? prev : next;
    });
  };

  const handleBackspace = () => {
    setFeedback(null);
    setCents(prev => Math.floor(prev / 10));
  };

  const handlePickCategory = (catName: string) => {
    const val = cents / 100;
    if (val <= 0) {
      setFeedback(
        isIt ? 'Digita prima un importo sul tastierino.' : 'Enter an amount on the numpad first.'
      );
      return;
    }
    const debtSuffix = owedActive
      ? isIt
        ? ' · Marco ti deve metà'
        : ' · Marco owes half'
      : '';
    const tagSuffix = tripTagActive
      ? isIt
        ? ' · #WeekendRoma'
        : ' · #RomeWeekend'
      : '';
    setFeedback(
      isIt
        ? `Registrato: ${formatCurrency(val)} in ${catName}${tagSuffix}${debtSuffix}`
        : `Logged: ${formatCurrency(val)} in ${catName}${tagSuffix}${debtSuffix}`
    );
    setCents(0);
  };

  const sampleCats = [
    {
      id: 'food',
      name: isIt ? 'Cibo e Bar' : 'Food & Dining',
      icon: Utensils,
      color: '#059669',
    },
    {
      id: 'transport',
      name: isIt ? 'Trasporti' : 'Transport',
      icon: Car,
      color: '#4f46e5',
    },
    {
      id: 'fun',
      name: isIt ? 'Tempo Libero' : 'Lifestyle',
      icon: Film,
      color: '#7c3aed',
    },
    {
      id: 'sort',
      name: isIt ? 'Da Smistare' : 'Sort Later',
      icon: Clock,
      color: '#d97706',
    },
  ];

  return (
    <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 sm:p-5 shadow-xs space-y-3.5">
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setPreviewMode('keypad')}
          className={`min-h-[36px] px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            previewMode === 'keypad'
              ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Calculator className="w-3.5 h-3.5 shrink-0" />
          <span>{isIt ? 'Tastierino' : 'Quick Log'}</span>
        </button>
        <button
          type="button"
          onClick={() => setPreviewMode('receipt')}
          className={`min-h-[36px] px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            previewMode === 'receipt'
              ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <ScanLine className="w-3.5 h-3.5 shrink-0" />
          <span>{isIt ? 'Scontrini & IA' : 'Receipt & AI'}</span>
        </button>
      </div>

      {previewMode === 'keypad' ? (
        <div className="space-y-3">
          <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {isIt ? `Conto (${currencySymbol})` : `Wallet (${currencySymbol})`}
            </span>
            <span className="font-mono text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(cents / 100)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTripTagActive(v => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1 ${
                tripTagActive
                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                  : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
              }`}
            >
              <Tag className="w-3 h-3" />
              <span>{isIt ? '#WeekendRoma' : '#RomeWeekend'}</span>
            </button>

            <button
              type="button"
              onClick={() => setOwedActive(v => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1 ${
                owedActive
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                  : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
              }`}
            >
              <Users className="w-3 h-3" />
              <span>{isIt ? 'Marco mi deve' : 'Marco owes me'}</span>
            </button>
          </div>

          <div className="grid grid-cols-12 gap-2.5">
            <div className="col-span-6 grid grid-cols-3 gap-1.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDigit(d)}
                  className="h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100 active:scale-95 transition-all cursor-pointer"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setCents(0);
                  setFeedback(null);
                }}
                className="h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-[11px] font-bold text-zinc-500 dark:text-zinc-400 active:scale-95 transition-all cursor-pointer"
              >
                C
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100 active:scale-95 transition-all cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                className="h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-300 active:scale-95 transition-all cursor-pointer"
                aria-label={isIt ? 'Cancella' : 'Backspace'}
              >
                <Delete className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="col-span-6 grid grid-cols-1 gap-1.5">
              {sampleCats.map(cat => {
                const Icon = cat.icon;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handlePickCategory(cat.name)}
                    className="px-2.5 py-1.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/60 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-2 text-left transition-colors active:scale-[0.98] cursor-pointer"
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: cat.color }} />
                    <span className="text-[11px] font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {cat.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {feedback && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-zinc-950 dark:text-white block">
                {isIt ? 'Scontrino Supermercato' : 'Supermarket Receipt'}
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isIt ? 'Diviso in automatico dall’IA' : 'Automatically grouped by AI'}
              </span>
            </div>
            <span className="font-mono text-base font-extrabold tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(34.8)}
            </span>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden text-xs">
            <div className="px-3 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-zinc-900">
              <span className="text-zinc-700 dark:text-zinc-300 truncate">
                {isIt ? 'Spesa alimentare e freschi' : 'Groceries & fresh produce'}
              </span>
              <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-white shrink-0">
                {formatCurrency(21.4)}
              </span>
            </div>
            <div className="px-3 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-zinc-900">
              <span className="text-zinc-700 dark:text-zinc-300 truncate">
                {isIt ? 'Casa e detersivi' : 'Household & cleaning'}
              </span>
              <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-white shrink-0">
                {formatCurrency(8.9)}
              </span>
            </div>
            <div className="px-3 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-zinc-900">
              <span className="text-zinc-700 dark:text-zinc-300 truncate">
                {isIt ? 'Snack e bevande' : 'Snacks & drinks'}
              </span>
              <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-white shrink-0">
                {formatCurrency(4.5)}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">
                {isIt ? 'Puoi anche chiedere spese a voce o in chat' : 'Or ask questions in chat or voice'}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setReceiptLogged(v => !v)}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                receiptLogged
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
              }`}
            >
              {receiptLogged
                ? isIt
                  ? 'Salvato ✓'
                  : 'Logged ✓'
                : isIt
                ? 'Salva tutto'
                : 'Log split'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================ */
/* STEP 3 INTERACTIVE PREVIEW: STATS, TAGS & DEBTS */
/* ============================================================================ */
const MiniReviewStatsMockup: React.FC<{
  formatCurrency: (amount: number) => string;
  language: 'en' | 'it';
}> = ({ formatCurrency, language }) => {
  const isIt = language === 'it';
  const [view, setView] = useState<'stats' | 'debts'>('stats');
  const [period, setPeriod] = useState<'W' | 'M' | 'Y'>('M');
  const [debtSettled, setDebtSettled] = useState(false);

  const dataByPeriod = {
    W: {
      expenses: 184,
      income: 0,
      points: '0,44 36,41 72,38 108,35 144,30 180,26 216,22',
      bars: [
        { name: isIt ? 'Cibo e Bar' : 'Food & Dining', pct: 56, amt: 103, color: '#059669' },
        { name: isIt ? 'Trasporti' : 'Transport', pct: 26, amt: 48, color: '#4f46e5' },
        { name: isIt ? 'Tempo Libero' : 'Lifestyle', pct: 18, amt: 33, color: '#7c3aed' },
      ],
    },
    M: {
      expenses: 1320,
      income: 2400,
      points: '0,52 36,46 72,20 108,26 144,31 180,24 216,12',
      bars: [
        { name: isIt ? 'Casa e Bollette' : 'Housing & Bills', pct: 52, amt: 686, color: '#0284c7' },
        { name: isIt ? 'Cibo e Bar' : 'Food & Dining', pct: 28, amt: 370, color: '#059669' },
        { name: isIt ? 'Tempo Libero' : 'Lifestyle & Fun', pct: 20, amt: 264, color: '#7c3aed' },
      ],
    },
    Y: {
      expenses: 14850,
      income: 28800,
      points: '0,56 36,48 72,42 108,36 144,28 180,18 216,8',
      bars: [
        { name: isIt ? 'Casa e Bollette' : 'Housing & Bills', pct: 48, amt: 7128, color: '#0284c7' },
        { name: isIt ? 'Cibo e Bar' : 'Food & Dining', pct: 27, amt: 4010, color: '#059669' },
        { name: isIt ? 'Viaggi e Svago' : 'Travel & Fun', pct: 25, amt: 3712, color: '#0891b2' },
      ],
    },
  }[period];

  return (
    <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 sm:p-5 shadow-xs space-y-3.5">
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setView('stats')}
          className={`min-h-[36px] px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            view === 'stats'
              ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5 shrink-0" />
          <span>{isIt ? 'Statistiche e #Tag' : 'Stats & #Tags'}</span>
        </button>
        <button
          type="button"
          onClick={() => setView('debts')}
          className={`min-h-[36px] px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
            view === 'debts'
              ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span>{isIt ? 'Debiti e Condivisi' : 'Debts & Shared'}</span>
        </button>
      </div>

      {view === 'stats' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold">
              {(['W', 'M', 'Y'] as const).map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                    period === p
                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {p === 'W'
                    ? isIt
                      ? 'Sett.'
                      : 'Week'
                    : p === 'M'
                    ? isIt
                      ? 'Mese'
                      : 'Month'
                    : isIt
                    ? 'Anno'
                    : 'Year'}
                </button>
              ))}
            </div>

            <div className="text-right text-[11px] font-mono tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                +{formatCurrency(dataByPeriod.income)}
              </span>
              <span className="text-zinc-400 mx-1">·</span>
              <span className="text-zinc-900 dark:text-zinc-100 font-semibold">
                -{formatCurrency(dataByPeriod.expenses)}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/70 dark:border-zinc-800">
            <svg viewBox="0 0 216 56" className="w-full h-12 overflow-visible">
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={dataByPeriod.points}
                className="text-emerald-600 dark:text-emerald-400 transition-all duration-200"
              />
            </svg>
          </div>

          <div className="space-y-2">
            {dataByPeriod.bars.map(b => (
              <div key={b.name} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">{b.name}</span>
                  <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    {b.pct}% · {formatCurrency(b.amt)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{ width: `${b.pct}%`, backgroundColor: b.color }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="p-2.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 shrink-0" />
              <span>{isIt ? '#WeekendRoma' : '#RomeWeekend'}</span>
            </span>
            <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(342)}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/40 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="font-semibold text-xs text-zinc-950 dark:text-white block">
                Marco
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block truncate">
                {debtSettled
                  ? isIt
                    ? `Rimborso registrato · +${formatCurrency(18)}`
                    : `Repayment logged · +${formatCurrency(18)}`
                  : isIt
                  ? `Ti deve ${formatCurrency(18)} dalla cena`
                  : `Owes you ${formatCurrency(18)} from dinner`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDebtSettled(v => !v)}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                debtSettled
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
              }`}
            >
              {debtSettled ? (isIt ? 'Saldato ✓' : 'Settled ✓') : isIt ? 'Salda' : 'Settle'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/40 space-y-0.5">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                {isIt ? 'Conto Personale' : 'Personal Bank'}
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-zinc-950 dark:text-white block">
                {formatCurrency(debtSettled ? 1768 : 1750)}
              </span>
            </div>
            <div className="p-3 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/25 space-y-0.5">
              <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 block truncate">
                {isIt ? 'Conto Casa (Condiviso)' : 'House Wallet (Shared)'}
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-zinc-950 dark:text-white block">
                {formatCurrency(420)}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
            {isIt
              ? 'Condividi un portafoglio per casa, coppia o viaggi con chi vuoi e controlla tutto da qualsiasi dispositivo.'
              : 'Share a wallet for home, partner, or trips and review every entry from any device.'}
          </p>
        </div>
      )}
    </div>
  );
};

/* ============================================================================ */
/* MAIN FULL-SCREEN WIZARD */
/* ============================================================================ */
export const InteractiveOnboardingTour: React.FC<InteractiveOnboardingTourProps> = ({
  isOpen,
  onClose,
  onNavigateTab,
}) => {
  const {
    currentUser,
    accounts,
    people,
    mainCurrency,
    mainCurrencySymbol,
    setMainCurrency,
    formatCurrency,
    addAccount,
    createSharedAccount,
    updateAccount,
    deleteAccount,
    setDefaultAccount,
    addPerson,
    archivePerson,
    deletePerson,
    onboardingStepIndex,
    setOnboardingStepIndex,
    language,
  } = useLedger();
  const isIt = language === 'it';
  const t = TRANSLATIONS[language].onboarding;
  const accountTypes = useMemo(() => getAccountTypes(language), [language]);
  const balanceHints = useMemo(() => getBalanceHintByType(language), [language]);
  const { resolvedTheme } = useTheme();

  const TOUR_STEPS = useMemo<TourStepConfig[]>(() => {
    return [
      {
        id: 'welcome',
        tab: 'log',
        tabLabel: isIt ? 'Benvenuto' : 'Welcome',
        title: t.welcomeTitle,
        subtitle: t.welcomeSubtitle,
      },
      {
        id: 'quick-log',
        tab: 'log',
        tabLabel: isIt ? 'Registra' : 'Capture',
        title: t.quickLogTitle,
        subtitle: t.quickLogSubtitle,
      },
      {
        id: 'review-stats',
        tab: 'stats',
        tabLabel: isIt ? 'Stats e Debiti' : 'Stats & Debts',
        title: t.reviewStatsTitle,
        subtitle: t.reviewStatsSubtitle,
      },
      {
        id: 'accounts-setup',
        tab: 'accounts',
        tabLabel: isIt ? 'I tuoi Saldi' : 'Your Balances',
        title: t.balancesTitle,
        subtitle: t.balancesSubtitle,
      },
      {
        id: 'categories',
        tab: 'log',
        tabLabel: isIt ? 'Categorie' : 'Categories',
        title: t.categoriesTitle,
        subtitle: t.categoriesSubtitle,
      },
    ];
  }, [isIt, t]);

  const [stepIndex, setStepIndex] = useState(
    Math.max(0, Math.min(4, onboardingStepIndex || 0))
  );
  const [isCurrencyPickerOpen, setIsCurrencyPickerOpen] = useState(false);

  // Direct balance draft strings per account (Step 4)
  const [balanceDrafts, setBalanceDrafts] = useState<Record<string, string>>({});

  // Inline Add/Edit Account Details form (Step 4)
  const [isEditingAccountForm, setIsEditingAccountForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('checking');
  const [accInstitution, setAccInstitution] = useState('');
  const [accInitialBalance, setAccInitialBalance] = useState('0,00');
  const [shareOnCreate, setShareOnCreate] = useState(false);
  const [shareManagementOnCreate, setShareManagementOnCreate] = useState(false);
  const [isSubmittingAccount, setIsSubmittingAccount] = useState(false);
  const [accountFormError, setAccountFormError] = useState<string | null>(null);
  const [createdSharedInvite, setCreatedSharedInvite] = useState<{
    account: Account;
    invite: AccountInvite;
  } | null>(null);
  const [copiedInviteField, setCopiedInviteField] = useState<'code' | 'link' | null>(null);
  const [accountConfirmDeleteId, setAccountConfirmDeleteId] = useState<string | null>(null);
  const [stepAccountDeleteError, setStepAccountDeleteError] = useState<{
    accountId: string;
    message: string;
  } | null>(null);

  // Quick People setup (Step 4)
  const [newPersonName, setNewPersonName] = useState('');
  const [personError, setPersonError] = useState<string | null>(null);
  const [personConfirmDeleteId, setPersonConfirmDeleteId] = useState<string | null>(null);
  const [personBlockedDeleteId, setPersonBlockedDeleteId] = useState<string | null>(null);

  const activeAccounts = useMemo(() => accounts.filter(a => !a.isArchived), [accounts]);
  const activePeople = useMemo(() => people.filter(p => !p.isArchived), [people]);

  const goToStep = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(TOUR_STEPS.length - 1, nextIdx));
    setStepIndex(clamped);
    setOnboardingStepIndex(clamped);
  };

  useEffect(() => {
    if (!isOpen) return;
    setBalanceDrafts(prev => {
      const next: Record<string, string> = {};
      for (const acc of activeAccounts) {
        next[acc.id] =
          prev[acc.id] !== undefined
            ? prev[acc.id]
            : numberToInputString(acc.initialBalance);
      }
      return next;
    });
  }, [isOpen, activeAccounts]);

  useEffect(() => {
    if (isOpen) {
      const clamped = Math.max(0, Math.min(TOUR_STEPS.length - 1, onboardingStepIndex || 0));
      setStepIndex(clamped);
      setIsEditingAccountForm(false);
      setEditingAccount(null);
      setCreatedSharedInvite(null);
      setAccountConfirmDeleteId(null);
      setStepAccountDeleteError(null);
      setAccountFormError(null);
      setNewPersonName('');
      setPersonError(null);
      setPersonConfirmDeleteId(null);
      setPersonBlockedDeleteId(null);
      const initialMap: Record<string, string> = {};
      for (const acc of activeAccounts) {
        initialMap[acc.id] = numberToInputString(acc.initialBalance);
      }
      setBalanceDrafts(initialMap);
    }
  }, [isOpen]);

  useEffect(() => {
    if (TOUR_STEPS[stepIndex]?.id !== 'accounts-setup') {
      setIsEditingAccountForm(false);
      setEditingAccount(null);
      setCreatedSharedInvite(null);
      setAccountConfirmDeleteId(null);
      setStepAccountDeleteError(null);
      setAccountFormError(null);
      setPersonConfirmDeleteId(null);
      setPersonBlockedDeleteId(null);
    }
  }, [stepIndex, TOUR_STEPS]);

  const commitAllBalanceDrafts = () => {
    for (const acc of activeAccounts) {
      const draft = balanceDrafts[acc.id];
      if (draft !== undefined) {
        const parsed = round2(parseItalianNumber(draft));
        if (parsed !== acc.initialBalance) {
          updateAccount(acc.id, { initialBalance: parsed });
        }
      }
    }
  };

  const handleFinishTour = () => {
    commitAllBalanceDrafts();
    onNavigateTab('log');
    onClose({ markSharedIntroSeen: stepIndex >= 2 });
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isCurrencyPickerOpen) {
        handleFinishTour();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isCurrencyPickerOpen, stepIndex]);

  if (!isOpen || typeof document === 'undefined') return null;

  const currentStep = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
  const isFirstStep = stepIndex === 0;
  const isLastStep = stepIndex === TOUR_STEPS.length - 1;
  const currencyInfo = getCurrencyInfo(mainCurrency);

  const startingNetBalance = activeAccounts.reduce((sum, acc) => {
    const val =
      balanceDrafts[acc.id] !== undefined
        ? parseItalianNumber(balanceDrafts[acc.id])
        : Number(acc.initialBalance) || 0;
    return sum + val;
  }, 0);

  const handleDirectBalanceChange = (acc: Account, rawVal: string) => {
    const normalized = normalizeDecimalInput(rawVal);
    setBalanceDrafts(prev => ({ ...prev, [acc.id]: normalized }));
  };

  const handleDirectBalanceBlur = (acc: Account) => {
    const draft = balanceDrafts[acc.id] ?? '';
    const parsed = round2(parseItalianNumber(draft));
    const formatted = numberToInputString(parsed);
    setBalanceDrafts(prev => ({ ...prev, [acc.id]: formatted }));
    if (parsed !== acc.initialBalance) {
      updateAccount(acc.id, { initialBalance: parsed });
    }
  };

  const openAddAccountForm = () => {
    setEditingAccount(null);
    setAccName('');
    setAccType('checking');
    setAccInstitution('');
    setAccInitialBalance('0,00');
    setShareOnCreate(false);
    setShareManagementOnCreate(false);
    setAccountFormError(null);
    setCreatedSharedInvite(null);
    setAccountConfirmDeleteId(null);
    setStepAccountDeleteError(null);
    setIsEditingAccountForm(true);
  };

  const openEditAccountForm = (acc: Account) => {
    commitAllBalanceDrafts();
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccInstitution(acc.institution || '');
    setAccInitialBalance(balanceDrafts[acc.id] ?? numberToInputString(acc.initialBalance));
    setShareOnCreate(false);
    setShareManagementOnCreate(false);
    setAccountFormError(null);
    setCreatedSharedInvite(null);
    setAccountConfirmDeleteId(null);
    setStepAccountDeleteError(null);
    setIsEditingAccountForm(true);
  };

  const handleCopyInvite = async (text: string, field: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedInviteField(field);
      setTimeout(() => setCopiedInviteField(prev => (prev === field ? null : prev)), 2200);
    } catch {
      setAccountFormError(
        isIt
          ? 'Accesso agli appunti bloccato. Copia manualmente.'
          : 'Clipboard access was blocked. Please copy manually.'
      );
    }
  };

  const handleSaveAccountForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingAccount) return;
    if (!accName.trim()) {
      setAccountFormError(TRANSLATIONS[language].validation.accountNameRequired);
      return;
    }

    setAccountFormError(null);
    const initialBalanceNum = round2(parseItalianNumber(accInitialBalance));
    const icon = ICON_FOR_ACCOUNT_TYPE[accType] || 'CreditCard';
    const color = resolveAccountColor({
      name: accName.trim(),
      type: accType,
      icon,
      color: editingAccount
        ? accType !== editingAccount.type
          ? undefined
          : editingAccount.color
        : ACCOUNT_TYPE_COLORS[accType],
    });

    if (editingAccount) {
      updateAccount(editingAccount.id, {
        name: accName.trim(),
        type: accType,
        initialBalance: initialBalanceNum,
        institution: accInstitution.trim() || undefined,
        icon,
        color,
      });
      setBalanceDrafts(prev => ({
        ...prev,
        [editingAccount.id]: numberToInputString(initialBalanceNum),
      }));
      setIsEditingAccountForm(false);
      setEditingAccount(null);
      return;
    }

    const newAccountData: Omit<Account, 'id'> = {
      name: accName.trim(),
      type: accType,
      initialBalance: initialBalanceNum,
      currency: mainCurrency,
      color,
      icon,
      institution: accInstitution.trim() || undefined,
    };

    if (!shareOnCreate) {
      addAccount(newAccountData);
      setIsEditingAccountForm(false);
      setEditingAccount(null);
      return;
    }

    if (!currentUser) {
      setAccountFormError(
        isIt
          ? 'Accedi per creare un conto condiviso.'
          : 'Please sign in to create a shared account.'
      );
      return;
    }

    setIsSubmittingAccount(true);
    try {
      const result = await createSharedAccount(
        newAccountData,
        shareManagementOnCreate ? 'manager' : 'editor'
      );
      if (!result) {
        setAccountFormError(
          isIt
            ? 'Impossibile creare il conto condiviso. Riprova.'
            : 'Could not create shared account. Please try again.'
        );
        return;
      }
      if (result.invite) {
        setCreatedSharedInvite({ account: result.account, invite: result.invite });
      } else {
        setIsEditingAccountForm(false);
      }
    } catch (err) {
      setAccountFormError(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile abilitare la condivisione per questo conto.'
          : 'Unable to enable sharing for this account.'
      );
    } finally {
      setIsSubmittingAccount(false);
    }
  };

  const handleQuickAddPerson = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPersonName.trim();
    if (!trimmed) {
      setPersonError(TRANSLATIONS[language].validation.personNameRequired);
      setPersonBlockedDeleteId(null);
      return;
    }
    if (people.some(p => p.name.toLowerCase() === trimmed.toLowerCase())) {
      setPersonError(
        isIt ? 'Questa persona è già stata aggiunta.' : 'That person is already added.'
      );
      setPersonBlockedDeleteId(null);
      return;
    }
    setPersonError(null);
    setPersonBlockedDeleteId(null);
    addPerson({ name: trimmed, emoji: '👤' });
    setNewPersonName('');
  };

  const handleNext = () => {
    commitAllBalanceDrafts();
    if (isLastStep) {
      handleFinishTour();
      return;
    }
    goToStep(stepIndex + 1);
  };

  const handleBack = () => {
    commitAllBalanceDrafts();
    goToStep(stepIndex - 1);
  };

  return createPortal(
    <>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={isIt ? 'Configurazione guidata Skei' : 'Skei Setup'}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-[85] bg-[#FAFAFA] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 flex flex-col overflow-hidden"
      >
        {/* Top Header */}
        <header className="w-full border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md shrink-0 pt-[env(safe-area-inset-top,0px)]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center font-mono font-bold shrink-0 ${
                  mainCurrencySymbol.length > 2
                    ? 'text-[10px]'
                    : mainCurrencySymbol.length > 1
                    ? 'text-xs'
                    : 'text-sm'
                }`}
              >
                {mainCurrencySymbol}
              </div>
              <div className="min-w-0">
                <span className="font-bold text-sm sm:text-base text-zinc-950 dark:text-white block leading-tight">
                  Skei
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums block leading-tight truncate">
                  {t.stepLabel} {stepIndex + 1} {t.ofLabel} {TOUR_STEPS.length} · {currentStep.tabLabel}
                </span>
              </div>
            </div>

            {/* Desktop Step Progress Segments */}
            <div
              className="hidden md:flex items-center gap-1.5 flex-1 max-w-xs"
              role="tablist"
              aria-label={isIt ? 'Passaggi di configurazione' : 'Setup steps'}
            >
              {TOUR_STEPS.map((s, idx) => {
                const isCurrent = idx === stepIndex;
                const isDone = idx < stepIndex;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    onClick={() => goToStep(idx)}
                    title={`${idx + 1}. ${s.tabLabel}`}
                    className={`h-2 flex-1 rounded-full transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-zinc-950 dark:bg-zinc-100'
                        : isDone
                        ? 'bg-emerald-500 dark:bg-emerald-400'
                        : 'bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700'
                    }`}
                  />
                );
              })}
            </div>

            {/* Header Actions */}
            <div className="flex items-center gap-2 shrink-0">
              <LanguageSwitcher variant="compact" layoutId="tour-header-lang" />
              <button
                type="button"
                onClick={handleFinishTour}
                className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{t.skipTour}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Mobile Step Progress Bar */}
          <div className="md:hidden px-4 pb-2.5">
            <div className="grid grid-cols-5 gap-1.5">
              {TOUR_STEPS.map((s, idx) => {
                const isCurrent = idx === stepIndex;
                const isDone = idx < stepIndex;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => goToStep(idx)}
                    aria-label={s.tabLabel}
                    className={`h-1.5 rounded-full transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-zinc-950 dark:bg-zinc-100'
                        : isDone
                        ? 'bg-emerald-500 dark:bg-emerald-400'
                        : 'bg-zinc-200 dark:bg-zinc-800'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        </header>

        {/* Scrollable Main Content */}
        <main className="flex-1 overflow-y-auto">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={currentStep.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="space-y-5 sm:space-y-6"
              >
                {/* Step Heading */}
                <div className="space-y-1 max-w-2xl">
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-950 dark:text-white text-balance">
                    {currentStep.title}
                  </h1>
                  <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {currentStep.subtitle}
                  </p>
                </div>

                {/* ========================================================= */}
                {/* STEP 1: WELCOME, LANGUAGE & CURRENCY */}
                {/* ========================================================= */}
                {currentStep.id === 'welcome' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
                    <div className="lg:col-span-7 space-y-4">
                      {/* Language Picker */}
                      <div className="p-4 sm:p-5 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3.5 shadow-2xs">
                        <div>
                          <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                            {t.chooseLanguage}
                          </h2>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                            {t.chooseLanguageSubtitle}
                          </p>
                        </div>
                        <LanguageSwitcher variant="hero" layoutId="tour-welcome-language-hero" />
                      </div>

                      {/* Three Simple Highlights */}
                      <div className="p-4 sm:p-5 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
                        <div className="space-y-2.5">
                          <div className="flex items-start gap-3">
                            <Calculator className="w-4 h-4 text-zinc-900 dark:text-zinc-100 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                                {t.feature1Title}
                              </span>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                                {t.feature1Desc}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-start gap-3">
                            <ScanLine className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                                {t.feature2Title}
                              </span>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                                {t.feature2Desc}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-start gap-3">
                            <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                                {t.feature3Title}
                              </span>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                                {t.feature3Desc}
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed space-y-1">
                          <p>
                            {t.scheiPitch}{' '}
                            <strong className="text-zinc-800 dark:text-zinc-200">
                              {currentUser?.email || (isIt ? 'il tuo account Google' : 'your Google account')}
                            </strong>
                            .
                          </p>
                          <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                            {t.scheiMeaning}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Currency Card */}
                    <div className="lg:col-span-5 p-4 sm:p-5 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
                      <div>
                        <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                          {t.chooseCurrency}
                        </h2>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                          {t.chooseCurrencySubtitle}
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/70 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-sm text-zinc-950 dark:text-white block">
                            {currencyInfo.symbol} · {currencyInfo.code}
                          </span>
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate block">
                            {currencyInfo.name}
                          </span>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-zinc-700 dark:text-zinc-300 shrink-0">
                          {formatCurrency(1234.56)}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {POPULAR_CURRENCIES.map(code => {
                          const info = getCurrencyInfo(code);
                          const isSelected = mainCurrency === code;
                          return (
                            <button
                              key={code}
                              type="button"
                              onClick={() => setMainCurrency(code)}
                              className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                                isSelected
                                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                              }`}
                            >
                              <span className="font-mono">{info.symbol}</span>
                              <span className="font-mono">{code}</span>
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsCurrencyPickerOpen(true)}
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-900 dark:text-zinc-100 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Globe className="w-4 h-4 shrink-0" />
                        <span>
                          {isIt ? 'Tutte le valute' : 'Browse all currencies'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 2: LOG IN SECONDS, RECEIPTS & AI */}
                {/* ========================================================= */}
                {currentStep.id === 'quick-log' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
                    <div className="lg:col-span-5 p-4 sm:p-5 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
                      <div className="flex items-start gap-3">
                        <Calculator className="w-4 h-4 text-zinc-900 dark:text-zinc-100 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            {isIt ? 'Due tocchi alla cassa' : 'Two taps at checkout'}
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            {isIt ? (
                              <>
                                Digita l’importo e tocca una categoria. Se vai di fretta usa{' '}
                                <strong>Da Smistare</strong> e sistema tutto più tardi da telefono o PC.
                              </>
                            ) : (
                              <>
                                Type an amount and tap a category. In a hurry? Tap{' '}
                                <strong>Sort Later</strong> and organize it calmly when you get home.
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <ScanLine className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            {isIt ? 'Scontrini della spesa e Assistente IA' : 'Grocery receipts & AI assistant'}
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            {isIt
                              ? 'Fotografa uno scontrino del supermercato per separare alimentare, casa e snack in automatico, oppure chiedi all’assistente cosa hai speso.'
                              : 'Snap a supermarket receipt to split groceries, household items, and snacks automatically—or ask the assistant about your spending.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <Tag className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            {isIt ? '#Tag per viaggi e quote divise' : '#Tags for trips & split bills'}
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            {isIt
                              ? 'Aggiungi un #tag come #WeekendRoma o segna subito quando un amico ti deve la sua parte.'
                              : 'Attach a #tag like #RomeWeekend or mark when a friend owes you their share.'}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <MiniCaptureMockup
                        formatCurrency={formatCurrency}
                        currencySymbol={mainCurrencySymbol}
                        language={language}
                      />
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 3: REVIEW CALMLY, DEBTS & STATS */}
                {/* ========================================================= */}
                {currentStep.id === 'review-stats' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
                    <div className="lg:col-span-5 p-4 sm:p-5 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
                      <div className="flex items-start gap-3">
                        <BookOpen className="w-4 h-4 text-zinc-900 dark:text-zinc-100 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            {isIt ? 'Controlla con calma ovunque' : 'Review calmly on any device'}
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            {isIt
                              ? 'Cerca, modifica categorie o unisci più voci dal computer o dal telefono, e imposta spese ricorrenti come affitto e abbonamenti.'
                              : 'Search, recategorize, or group entries anytime from desktop or mobile, and automate monthly rent or subscriptions.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <Users className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            {isIt ? 'Debiti e portafogli condivisi' : 'Debts & shared wallets'}
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            {isIt
                              ? 'Vedi chi ti deve dei soldi e chiudi il conto quando ti rimborsa. Puoi anche condividere un portafoglio per casa, coppia o vacanze.'
                              : 'See everyone who owes you and settle up when paid back. Share a wallet anytime for home, couples, or group trips.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            {isIt ? 'Statistiche chiare a colpo d’occhio' : 'Clear stats at a glance'}
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            {isIt
                              ? 'Scopri subito come cambia il saldo, quanto incide ogni categoria e quanto ti è costato un viaggio taggato.'
                              : 'See how your balance is trending, where money goes by category, and exact totals for every #tagged trip.'}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <MiniReviewStatsMockup formatCurrency={formatCurrency} language={language} />
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 4: REAL BANK & CASH BALANCES + OPTIONAL PEOPLE */}
                {/* ========================================================= */}
                {currentStep.id === 'accounts-setup' && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-3xl border border-emerald-300/80 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-emerald-950 dark:text-emerald-200 block">
                          {isIt
                            ? 'Controlla la tua app bancaria e conta i contanti'
                            : 'Check your bank app and count your cash'}
                        </span>
                        <p className="text-xs text-emerald-900/90 dark:text-emerald-300/90 leading-relaxed">
                          {isIt
                            ? 'Inserisci i saldi reali qui sotto così Skei parte allineato. Puoi aggiungere altri conti o modificare tutto anche dopo.'
                            : 'Enter your current balances below so Skei matches reality right away. You can add more accounts or edit anytime.'}
                        </p>
                      </div>

                      <div className="p-3 rounded-2xl bg-white dark:bg-zinc-900 border border-emerald-200/80 dark:border-emerald-800/60 shrink-0 text-right">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 block">
                          {isIt ? 'Totale Iniziale' : 'Starting Total'}
                        </span>
                        <span className="font-mono text-base sm:text-lg font-extrabold tabular-nums text-zinc-950 dark:text-white">
                          {formatCurrency(startingNetBalance)}
                        </span>
                      </div>
                    </div>

                    {createdSharedInvite ? (
                      <div className="p-4 sm:p-5 rounded-3xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 space-y-4 shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-sm text-zinc-950 dark:text-white block">
                              {isIt
                                ? `Condividi "${createdSharedInvite.account.name}"`
                                : `Share "${createdSharedInvite.account.name}"`}
                            </span>
                            <span className="text-xs text-zinc-500 dark:text-zinc-400">
                              {isIt
                                ? 'Invia questo codice o link a chi condivide il conto con te'
                                : 'Send this invite code or link to someone sharing this wallet'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setCreatedSharedInvite(null);
                              setIsEditingAccountForm(false);
                            }}
                            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                          >
                            {isIt ? 'Fatto' : 'Done'}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/70 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                                {isIt ? 'Codice Invito' : 'Invite Code'}
                              </span>
                              <span className="font-mono text-sm font-bold text-zinc-950 dark:text-white">
                                {createdSharedInvite.invite.code}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyInvite(createdSharedInvite.invite.code, 'code')}
                              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              {copiedInviteField === 'code' ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>{isIt ? 'Copiato' : 'Copied'}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>{isIt ? 'Copia' : 'Copy'}</span>
                                </>
                              )}
                            </button>
                          </div>

                          <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/70 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                                {isIt ? 'Link Invito' : 'Invite Link'}
                              </span>
                              <span className="text-xs text-zinc-600 dark:text-zinc-300 truncate block">
                                {buildInviteUrl(createdSharedInvite.invite.code)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyInvite(buildInviteUrl(createdSharedInvite.invite.code), 'link')
                              }
                              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              {copiedInviteField === 'link' ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>{isIt ? 'Copiato' : 'Copied'}</span>
                                </>
                              ) : (
                                <>
                                  <Link2 className="w-3.5 h-3.5" />
                                  <span>{isIt ? 'Copia Link' : 'Copy Link'}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : isEditingAccountForm ? (
                      <form
                        onSubmit={handleSaveAccountForm}
                        noValidate
                        className="p-4 sm:p-5 rounded-3xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 space-y-4 shadow-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-zinc-950 dark:text-white">
                            {editingAccount
                              ? isIt
                                ? `Modifica "${editingAccount.name}"`
                                : `Edit "${editingAccount.name}"`
                              : isIt
                              ? 'Aggiungi Nuovo Conto'
                              : 'Add New Account'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingAccountForm(false);
                              setEditingAccount(null);
                              setAccountFormError(null);
                            }}
                            className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                          >
                            {isIt ? 'Annulla' : 'Cancel'}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                              {isIt ? 'Nome del Conto' : 'Account Name'}
                            </label>
                            <input
                              type="text"
                              maxLength={100}
                              value={accName}
                              onChange={e => {
                                setAccName(e.target.value);
                                if (accountFormError) setAccountFormError(null);
                              }}
                              placeholder={
                                isIt
                                  ? 'es. Intesa Principale, Revolut, Contanti'
                                  : 'e.g. Main Bank, Revolut, Wallet Cash'
                              }
                              className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                              autoFocus
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                              {isIt ? 'Banca / Istituto (Opzionale)' : 'Bank / Institution (Optional)'}
                            </label>
                            <input
                              type="text"
                              value={accInstitution}
                              onChange={e => setAccInstitution(e.target.value)}
                              placeholder={
                                isIt ? 'es. Fineco, N26, Contanti Fisici' : 'e.g. Chase, Revolut, Physical Cash'
                              }
                              className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                            {isIt ? 'Tipo di Conto' : 'Account Type'}
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {accountTypes.map(item => {
                              const isSelected = accType === item.type;
                              return (
                                <button
                                  key={item.type}
                                  type="button"
                                  onClick={() => setAccType(item.type)}
                                  className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent font-bold'
                                      : 'bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                                  }`}
                                >
                                  {item.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                            {isIt ? `Saldo Attuale (${mainCurrencySymbol})` : `Current Balance (${mainCurrencySymbol})`}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={accInitialBalance}
                            onChange={e => setAccInitialBalance(normalizeDecimalInput(e.target.value))}
                            onBlur={() => setAccInitialBalance(prev => roundDecimalString(prev))}
                            placeholder="0,00"
                            className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm font-mono tabular-nums text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                          />
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                            {balanceHints[accType]}
                          </p>
                        </div>

                        {!editingAccount && currentUser && (
                          <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/70 space-y-2.5">
                            <label className="flex items-center justify-between gap-3 cursor-pointer">
                              <div className="min-w-0">
                                <span className="font-semibold text-xs text-zinc-950 dark:text-white flex items-center gap-1.5">
                                  <Users className="w-3.5 h-3.5 text-zinc-500" />
                                  <span>
                                    {isIt
                                      ? 'Condividi questo conto con altri'
                                      : 'Share this wallet with others'}
                                  </span>
                                </span>
                                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block mt-0.5">
                                  {isIt
                                    ? 'Crea un link d’invito per casa, coppia o viaggi'
                                    : 'Create an invite link for family, partners, or trips'}
                                </span>
                              </div>
                              <input
                                type="checkbox"
                                checked={shareOnCreate}
                                onChange={e => setShareOnCreate(e.target.checked)}
                                className="h-4 w-4 rounded border-zinc-300 text-zinc-950 cursor-pointer shrink-0"
                              />
                            </label>

                            {shareOnCreate && (
                              <label className="pt-2.5 border-t border-zinc-200/80 dark:border-zinc-700/60 flex items-center justify-between gap-3 cursor-pointer">
                                <div className="min-w-0">
                                  <span className="font-semibold text-[11px] text-zinc-900 dark:text-zinc-100 block">
                                    {isIt
                                      ? 'Consenti anche di gestire il conto e gli inviti'
                                      : 'Also allow managing wallet settings & invites'}
                                  </span>
                                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                                    {isIt
                                      ? 'Altrimenti i partecipanti possono solo aggiungere o modificare spese'
                                      : 'Otherwise members can only add or edit transactions'}
                                  </span>
                                </div>
                                <input
                                  type="checkbox"
                                  checked={shareManagementOnCreate}
                                  onChange={e => setShareManagementOnCreate(e.target.checked)}
                                  className="h-4 w-4 rounded border-zinc-300 text-zinc-950 cursor-pointer shrink-0"
                                />
                              </label>
                            )}
                          </div>
                        )}

                        {accountFormError && (
                          <div
                            role="alert"
                            className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300"
                          >
                            {accountFormError}
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingAccountForm(false);
                              setEditingAccount(null);
                              setAccountFormError(null);
                            }}
                            className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            {isIt ? 'Annulla' : 'Cancel'}
                          </button>
                          <button
                            type="submit"
                            disabled={isSubmittingAccount}
                            className="min-h-[44px] px-5 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-60 cursor-pointer flex items-center gap-1.5"
                          >
                            {isSubmittingAccount ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Check className="w-4 h-4" />
                            )}
                            <span>
                              {editingAccount
                                ? isIt
                                  ? 'Salva Modifiche'
                                  : 'Save Changes'
                                : shareOnCreate
                                ? isIt
                                  ? 'Crea e Condividi'
                                  : 'Create & Share'
                                : isIt
                                ? 'Aggiungi Conto'
                                : 'Add Account'}
                            </span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                              {isIt
                                ? `I tuoi Conti (${activeAccounts.length})`
                                : `Your Accounts (${activeAccounts.length})`}
                            </h2>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                              {isIt
                                ? 'Scrivi il saldo attuale in ogni scheda o aggiungi un altro conto.'
                                : 'Type your current balance in each card, or add another account.'}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={openAddAccountForm}
                            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-4 h-4" />
                            <span>{isIt ? 'Aggiungi Conto' : 'Add Account'}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {activeAccounts.map(acc => {
                            const AccIcon = getIcon(acc.icon);
                            const accColor = resolveAccountColor(acc, resolvedTheme === 'dark');
                            const isConfirmingDelete = accountConfirmDeleteId === acc.id;
                            const blockedDeleteError =
                              stepAccountDeleteError?.accountId === acc.id
                                ? stepAccountDeleteError.message
                                : null;
                            const draftVal =
                              balanceDrafts[acc.id] ?? numberToInputString(acc.initialBalance);
                            const typeLabel =
                              accountTypes.find(at => at.type === acc.type)?.label || acc.type;

                            return (
                              <div
                                key={acc.id}
                                className="p-4 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xs space-y-3"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div
                                      className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0"
                                      style={{ color: accColor }}
                                    >
                                      <AccIcon className="w-4 h-4" />
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-bold text-sm text-zinc-950 dark:text-white truncate">
                                          {acc.name}
                                        </span>
                                        {acc.isDefault && (
                                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                                            · {isIt ? 'Predefinito' : 'Default'}
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block truncate">
                                        {typeLabel}
                                        {acc.institution ? ` · ${acc.institution}` : ''}
                                        {acc.isShared ? (isIt ? ' · Condiviso' : ' · Shared') : ''}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {!acc.isDefault && (
                                      <button
                                        type="button"
                                        onClick={() => setDefaultAccount(acc.id)}
                                        className="min-h-[36px] px-2 py-1 rounded-lg text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1 cursor-pointer"
                                        title={
                                          isIt
                                            ? 'Imposta come conto predefinito'
                                            : 'Set as default account'
                                        }
                                      >
                                        <Star className="w-3 h-3" />
                                        <span className="hidden sm:inline">{isIt ? 'Predefinito' : 'Default'}</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openEditAccountForm(acc)}
                                      className="min-h-[36px] px-2 py-1 rounded-lg text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1 cursor-pointer"
                                    >
                                      <Edit2 className="w-3 h-3" />
                                      <span>{isIt ? 'Modifica' : 'Edit'}</span>
                                    </button>
                                    {activeAccounts.length > 1 && !acc.isShared && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setStepAccountDeleteError(null);
                                          setAccountConfirmDeleteId(
                                            isConfirmingDelete ? null : acc.id
                                          );
                                        }}
                                        className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors flex items-center justify-center cursor-pointer"
                                        aria-label={isIt ? `Elimina ${acc.name}` : `Delete ${acc.name}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                <div className="space-y-1.5 pt-1">
                                  <label
                                    htmlFor={`init-bal-${acc.id}`}
                                    className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300"
                                  >
                                    {isIt
                                      ? `Saldo Reale Attuale (${mainCurrencySymbol})`
                                      : `Current Real Balance (${mainCurrencySymbol})`}
                                  </label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-zinc-400 dark:text-zinc-500 pointer-events-none">
                                      {mainCurrencySymbol}
                                    </span>
                                    <input
                                      id={`init-bal-${acc.id}`}
                                      type="text"
                                      inputMode="decimal"
                                      value={draftVal}
                                      onChange={e => handleDirectBalanceChange(acc, e.target.value)}
                                      onBlur={() => handleDirectBalanceBlur(acc)}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') {
                                          e.currentTarget.blur();
                                        }
                                      }}
                                      placeholder="0,00"
                                      className="w-full pl-9 pr-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-300 rounded-xl font-mono text-base font-bold tabular-nums text-zinc-950 dark:text-white focus:outline-none transition-colors"
                                    />
                                  </div>
                                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                                    {balanceHints[acc.type]}
                                  </p>
                                </div>

                                {isConfirmingDelete && (
                                  <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-medium text-rose-900 dark:text-rose-200">
                                      {TRANSLATIONS[language].validation.confirmDeleteEmptyAccount.replace(
                                        '{name}',
                                        acc.name
                                      )}
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => setAccountConfirmDeleteId(null)}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                                      >
                                        {isIt ? 'Annulla' : 'Cancel'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const res = deleteAccount(acc.id);
                                          setAccountConfirmDeleteId(null);
                                          if (!res.success) {
                                            setStepAccountDeleteError({
                                              accountId: acc.id,
                                              message:
                                                res.error ||
                                                TRANSLATIONS[language].settings.deleteAccountDataWarning,
                                            });
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                                      >
                                        {isIt ? 'Elimina' : 'Delete'}
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {blockedDeleteError && (
                                  <div
                                    role="alert"
                                    className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2"
                                  >
                                    <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200">
                                      {blockedDeleteError}
                                    </p>
                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setStepAccountDeleteError(null)}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                                      >
                                        {isIt ? 'Chiudi' : 'Dismiss'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          updateAccount(acc.id, { isArchived: true });
                                          setStepAccountDeleteError(null);
                                        }}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
                                      >
                                        {TRANSLATIONS[language].common.archive}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* Optional People Setup */}
                        <div className="p-4 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
                          <div>
                            <h3 className="text-xs sm:text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                              <Users className="w-4 h-4 text-zinc-500" />
                              <span>
                                {isIt
                                  ? 'Persone con cui dividi le spese (Opzionale)'
                                  : 'People you split bills with (Optional)'}
                              </span>
                            </h3>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              {isIt
                                ? 'Aggiungi amici, partner o coinquilini per segnare al volo quando ti devono dei soldi.'
                                : 'Add friends, partners, or roommates to track who owes you when paying.'}
                            </p>
                          </div>

                          <form onSubmit={handleQuickAddPerson} noValidate className="flex items-center gap-2">
                            <input
                              type="text"
                              maxLength={100}
                              value={newPersonName}
                              onChange={e => {
                                setNewPersonName(e.target.value);
                                setPersonError(null);
                                setPersonBlockedDeleteId(null);
                              }}
                              placeholder={
                                isIt
                                  ? 'Nome (es. Marco, Anna)...'
                                  : 'Name (e.g. Marco, Anna)...'
                              }
                              className="flex-1 min-w-0 px-3 py-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                            />
                            <button
                              type="submit"
                              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{isIt ? 'Aggiungi' : 'Add'}</span>
                            </button>
                          </form>

                          {personError && (
                            <div
                              role="alert"
                              className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 flex items-center justify-between gap-2 text-[11px] text-rose-700 dark:text-rose-300"
                            >
                              <span>{personError}</span>
                              {personBlockedDeleteId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    archivePerson(personBlockedDeleteId, true);
                                    setPersonBlockedDeleteId(null);
                                    setPersonError(null);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold shrink-0 cursor-pointer"
                                >
                                  {TRANSLATIONS[language].common.archive}
                                </button>
                              )}
                            </div>
                          )}

                          {activePeople.length > 0 && (
                            <div className="space-y-2 pt-1">
                              <div className="flex flex-wrap gap-1.5">
                                {activePeople.map(p => (
                                  <span
                                    key={p.id}
                                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                                  >
                                    <span>{p.name}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPersonError(null);
                                        setPersonBlockedDeleteId(null);
                                        setPersonConfirmDeleteId(prev =>
                                          prev === p.id ? null : p.id
                                        );
                                      }}
                                      className="p-0.5 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                                      aria-label={isIt ? `Rimuovi ${p.name}` : `Remove ${p.name}`}
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </span>
                                ))}
                              </div>

                              {personConfirmDeleteId && (() => {
                                const target = activePeople.find(p => p.id === personConfirmDeleteId);
                                if (!target) return null;
                                return (
                                  <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-medium text-rose-900 dark:text-rose-200">
                                      {TRANSLATIONS[language].validation.confirmDeleteEmptyPerson.replace(
                                        '{name}',
                                        target.name
                                      )}
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => setPersonConfirmDeleteId(null)}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                                      >
                                        {isIt ? 'Annulla' : 'Cancel'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const res = deletePerson(target.id);
                                          setPersonConfirmDeleteId(null);
                                          if (!res.success && res.error) {
                                            setPersonError(res.error);
                                            setPersonBlockedDeleteId(target.id);
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                                      >
                                        {isIt ? 'Elimina' : 'Delete'}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 5: CATEGORIES & START */}
                {/* ========================================================= */}
                {currentStep.id === 'categories' && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xs">
                      <CategoryManagerContent isEmbedded />
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Bottom Navigation */}
        <footer className="w-full border-t border-zinc-200/80 dark:border-zinc-800/80 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md shrink-0 pb-[env(safe-area-inset-bottom,0px)]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleBack}
              disabled={isFirstStep}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.back}</span>
            </button>

            <div className="flex items-center gap-2.5">
              {(currentStep.id === 'accounts-setup' || currentStep.id === 'categories') && (
                <button
                  type="button"
                  onClick={handleNext}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap hidden sm:inline-flex items-center"
                >
                  {currentStep.id === 'categories' ? t.keepDefaults : t.keepAccounts}
                </button>
              )}

              <button
                type="button"
                onClick={handleNext}
                className="min-h-[44px] px-5 sm:px-6 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-xs sm:text-sm font-semibold transition-all active:scale-[0.99] flex items-center gap-2 shadow-xs cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{isLastStep ? t.startLogging : t.next}</span>
                {isLastStep ? (
                  <Check className="w-4 h-4 stroke-[2.5]" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </footer>
      </motion.div>

      <CurrencyPickerModal
        isOpen={isCurrencyPickerOpen}
        onClose={() => setIsCurrencyPickerOpen(false)}
        selectedCurrency={mainCurrency}
        onSelectCurrency={code => setMainCurrency(code)}
        title={isIt ? 'Scegli Valuta Principale' : 'Choose Main Currency'}
        subtitle={
          isIt
            ? 'Si applica a saldi, statistiche e nuovi movimenti'
            : 'Applies to balances, dashboards, and new entries'
        }
        zIndexClass="z-[110]"
      />
    </>,
    document.body
  );
};
