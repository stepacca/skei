import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { Account, AccountType } from '../types';
import { CategoryManagerContent } from './CategoryCustomizerModal';
import { CurrencyPickerModal } from './CurrencyPickerModal';
import { getIcon } from '../utils/icons';
import { ACCOUNT_TYPE_COLORS, resolveAccountColor } from '../utils/colors';
import { getCurrencyInfo } from '../utils/currencies';
import { normalizeDecimalInput, numberToInputString, parseItalianNumber } from '../utils/format';
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  BarChart3,
  BookOpen,
  Calculator,
  Check,
  Clock,
  Delete,
  Edit2,
  FolderTree,
  Globe,
  Landmark,
  Plus,
  Receipt,
  Repeat,
  Search,
  Star,
  Tag,
  Trash2,
  Users,
  Utensils,
  Car,
  Film,
  Wallet,
  X,
} from 'lucide-react';

type AppTab = 'log' | 'movements' | 'accounts' | 'stats';

interface InteractiveOnboardingTourProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (tab: AppTab) => void;
}

interface TourStepConfig {
  id: 'welcome' | 'quick-log' | 'movements' | 'accounts-tour' | 'stats' | 'accounts-setup' | 'categories';
  tab: AppTab;
  tabLabel: string;
  title: string;
  subtitle: string;
  icon: React.ElementType;
}

const TOUR_STEPS: TourStepConfig[] = [
  {
    id: 'welcome',
    tab: 'log',
    tabLabel: 'Welcome',
    title: 'Welcome to Skei',
    subtitle: 'Your private, multi-device ledger synced across every screen.',
    icon: BookOpen,
  },
  {
    id: 'quick-log',
    tab: 'log',
    tabLabel: 'Quick Log',
    title: '1. Quick Log — Record in seconds',
    subtitle: 'Your daily POS terminal for expenses, income, and transfers.',
    icon: Calculator,
  },
  {
    id: 'movements',
    tab: 'movements',
    tabLabel: 'Movements',
    title: '2. Movements — Search & Recurring',
    subtitle: 'Every logged movement, filter, inline edit, and automated bill.',
    icon: Receipt,
  },
  {
    id: 'accounts-tour',
    tab: 'accounts',
    tabLabel: 'Accounts',
    title: '3. Accounts — Wallets & Debts',
    subtitle: 'Track bank balances, transfers, and money friends owe you.',
    icon: Wallet,
  },
  {
    id: 'stats',
    tab: 'stats',
    tabLabel: 'Stats',
    title: '4. Stats — Trends & Targets',
    subtitle: 'See your net balance curve, category breakdown, and trip totals.',
    icon: BarChart3,
  },
  {
    id: 'accounts-setup',
    tab: 'accounts',
    tabLabel: 'Your Balances',
    title: 'Enter your real Bank & Cash balances',
    subtitle: 'Check your banking app and count your wallet cash so Skei matches reality.',
    icon: Landmark,
  },
  {
    id: 'categories',
    tab: 'log',
    tabLabel: 'Categories',
    title: 'Customize your categories',
    subtitle: 'Keep the built-in categories or tailor them to how you spend.',
    icon: FolderTree,
  },
];

const POPULAR_CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD'];

const ACCOUNT_TYPES: { type: AccountType; label: string; icon: string }[] = [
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

const BALANCE_HINT_BY_TYPE: Record<AccountType, string> = {
  checking: 'Check your banking app for your current checking balance.',
  savings: 'Enter the current balance in this savings account.',
  credit: 'Enter your current card balance (use a minus sign if owed).',
  cash: 'Count the physical cash you currently have in your wallet.',
  investment: 'Enter the current value of this investment account.',
};

/* ============================================================================ */
/* IN-WIZARD TOP TAB BAR PREVIEW */
/* ============================================================================ */
const WizardTopBarPreview: React.FC<{
  activePreviewTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  netBalanceLabel: string;
  currencySymbol: string;
}> = ({ activePreviewTab, onSelectTab, netBalanceLabel, currencySymbol }) => {
  const tabs: { id: AppTab; label: string; icon: React.ElementType }[] = [
    { id: 'log', label: 'Quick Log', icon: Calculator },
    { id: 'movements', label: 'Movements', icon: Receipt },
    { id: 'accounts', label: 'Accounts', icon: Wallet },
    { id: 'stats', label: 'Stats', icon: BarChart3 },
  ];

  return (
    <div className="w-full space-y-1.5">
      <div className="w-full rounded-full bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 shadow-sm px-3 sm:px-4 h-12 sm:h-13 flex items-center justify-between gap-2 overflow-hidden">
        {/* Brand */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center font-mono text-xs font-bold">
            {currencySymbol}
          </div>
          <span className="text-xs sm:text-sm font-bold text-zinc-950 dark:text-white hidden sm:inline">
            Skei
          </span>
        </div>

        {/* Segmented Tab Bar Replica */}
        <div
          className="flex items-center gap-0.5 sm:gap-1 p-1 rounded-full bg-zinc-100 dark:bg-zinc-800/90 border border-zinc-200/70 dark:border-zinc-700/70 overflow-x-auto scrollbar-none"
          role="navigation"
          aria-label="Skei top tab preview"
        >
          {tabs.map(t => {
            const Icon = t.icon;
            const isActive = activePreviewTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTab(t.id)}
                className={`relative px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'text-zinc-950 dark:text-white font-bold'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="wizard-topbar-preview-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-white dark:bg-zinc-700 shadow-xs pointer-events-none"
                  />
                )}
                <Icon className="w-3.5 h-3.5 relative z-10 shrink-0" />
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Net Balance Preview */}
        <div className="text-right shrink-0">
          <span className="text-[9px] uppercase font-mono text-zinc-400 dark:text-zinc-500 hidden md:block leading-none">
            Net Balance
          </span>
          <span className="font-mono text-xs font-bold text-zinc-950 dark:text-white tabular-nums">
            {netBalanceLabel}
          </span>
        </div>
      </div>

      <p className="text-[11px] text-center text-zinc-400 dark:text-zinc-500">
        App top bar preview — tap any tab above to jump to its overview
      </p>
    </div>
  );
};

/* ============================================================================ */
/* STEP 2 INTERACTIVE MOCKUP: QUICK LOG */
/* ============================================================================ */
const MiniQuickLogMockup: React.FC<{
  formatCurrency: (amount: number) => string;
  currencySymbol: string;
}> = ({ formatCurrency, currencySymbol }) => {
  const [mode, setMode] = useState<'expense' | 'income'>('expense');
  const [cents, setCents] = useState<number>(1250);
  const [owedActive, setOwedActive] = useState<boolean>(false);
  const [tripTagActive, setTripTagActive] = useState<boolean>(true);
  const [feedback, setFeedback] = useState<string | null>(null);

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
      setFeedback('Enter an amount on the numpad first.');
      return;
    }
    const sign = mode === 'income' ? '+' : '-';
    const debtSuffix = owedActive && mode === 'expense' ? ' · Marco owes half' : '';
    setFeedback(`Preview saved: ${sign}${formatCurrency(val)} in ${catName}${debtSuffix}`);
    setCents(0);
  };

  const sampleCats =
    mode === 'expense'
      ? [
          { id: 'food', name: 'Food & Dining', icon: Utensils, color: '#059669' },
          { id: 'transport', name: 'Transport', icon: Car, color: '#4f46e5' },
          { id: 'fun', name: 'Lifestyle', icon: Film, color: '#7c3aed' },
          { id: 'sort', name: 'Sort Later', icon: Clock, color: '#d97706' },
        ]
      : [
          { id: 'salary', name: 'Salary', icon: Landmark, color: '#10b981' },
          { id: 'other', name: 'Reimbursement', icon: Receipt, color: '#8b5cf6' },
        ];

  return (
    <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('expense');
              setFeedback(null);
            }}
            className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
              mode === 'expense'
                ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            Expense
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('income');
              setOwedActive(false);
              setFeedback(null);
            }}
            className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
              mode === 'income'
                ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            Income
          </button>
        </div>

        <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
          Interactive preview
        </span>
      </div>

      {/* Display */}
      <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          Bank ({currencySymbol})
        </span>
        <span className="font-mono text-2xl font-bold tabular-nums text-zinc-950 dark:text-white">
          {formatCurrency(cents / 100)}
        </span>
      </div>

      {/* Context Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setTripTagActive(v => !v)}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1 ${
            tripTagActive
              ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
              : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
          }`}
        >
          <Tag className="w-3 h-3" />
          <span>#RomeTrip</span>
        </button>

        {mode === 'expense' && (
          <button
            type="button"
            onClick={() => setOwedActive(v => !v)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer flex items-center gap-1 ${
              owedActive
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
            }`}
          >
            <Users className="w-3 h-3" />
            <span>Marco owes me</span>
          </button>
        )}
      </div>

      {/* Mini Numpad + Sample Categories */}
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
            aria-label="Backspace"
          >
            <Delete className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="col-span-6 flex flex-col gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            Tap category to log
          </span>
          <div className="grid grid-cols-1 gap-1.5 flex-1">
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
      </div>

      {feedback && (
        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
    </div>
  );
};

/* ============================================================================ */
/* STEP 3 INTERACTIVE MOCKUP: MOVEMENTS */
/* ============================================================================ */
const MiniMovementsMockup: React.FC<{
  formatCurrency: (amount: number) => string;
}> = ({ formatCurrency }) => {
  const [view, setView] = useState<'movements' | 'recurring'>('movements');
  const [filter, setFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [coffeeTitle, setCoffeeTitle] = useState('Caffè Vergnano');
  const [isEditingCoffee, setIsEditingCoffee] = useState(false);

  const sampleMovements = [
    {
      id: 'm1',
      title: coffeeTitle,
      account: 'Cash',
      cat: 'Food & Dining',
      type: 'expense' as const,
      amount: 3.2,
      note: 'Tap title to rename inline',
      editable: true,
    },
    {
      id: 'm2',
      title: 'Dinner w/ Marco',
      account: 'Bank',
      cat: 'Food & Dining',
      type: 'expense' as const,
      amount: 36.0,
      note: 'Marco owes ' + formatCurrency(18),
      editable: false,
    },
    {
      id: 'm3',
      title: 'Monthly Salary',
      account: 'Bank',
      cat: 'Salary & Wages',
      type: 'income' as const,
      amount: 2400.0,
      note: 'Today',
      editable: false,
    },
  ].filter(m => filter === 'all' || m.type === filter);

  return (
    <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setView('movements')}
            className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
              view === 'movements'
                ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            Movements
          </button>
          <button
            type="button"
            onClick={() => setView('recurring')}
            className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
              view === 'recurring'
                ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <Repeat className="w-3 h-3" />
            <span>Recurring</span>
          </button>
        </div>

        {view === 'movements' && (
          <div className="flex items-center gap-1">
            {(['all', 'expense', 'income'] as const).map(f => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold capitalize transition-colors cursor-pointer ${
                  filter === f
                    ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        )}
      </div>

      {view === 'movements' ? (
        <div className="space-y-2">
          <div className="px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/70 flex items-center gap-2 text-[11px] text-zinc-400">
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span>Search notes, venues, #tags, or amounts...</span>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden">
            {sampleMovements.map(item => (
              <div
                key={item.id}
                className="p-3 flex items-center justify-between gap-2 text-xs bg-white dark:bg-zinc-900"
              >
                <div className="min-w-0 flex-1">
                  {item.editable && isEditingCoffee ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={coffeeTitle}
                        onChange={e => setCoffeeTitle(e.target.value)}
                        onBlur={() => setIsEditingCoffee(false)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') setIsEditingCoffee(false);
                        }}
                        autoFocus
                        className="px-2 py-0.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-semibold text-zinc-950 dark:text-white w-40 focus:outline-none"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (item.editable) setIsEditingCoffee(true);
                      }}
                      className={`font-bold text-zinc-950 dark:text-white truncate block text-left ${
                        item.editable
                          ? 'hover:underline decoration-dotted cursor-text'
                          : 'cursor-default'
                      }`}
                    >
                      {item.title}
                    </button>
                  )}
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block truncate">
                    {item.account} · {item.cat} · {item.note}
                  </span>
                </div>

                <span
                  className={`font-mono font-bold tabular-nums shrink-0 ${
                    item.type === 'income'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-zinc-950 dark:text-zinc-100'
                  }`}
                >
                  {item.type === 'income' ? '+' : '-'}
                  {formatCurrency(item.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden">
          <div className="p-3 flex items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-bold text-zinc-950 dark:text-white block">
                Apartment Rent
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Every month · Auto-logs on 1st · Bank
              </span>
            </div>
            <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-100">
              -{formatCurrency(850)}
            </span>
          </div>
          <div className="p-3 flex items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-bold text-zinc-950 dark:text-white block">
                Music Subscription
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Every month · Auto-logs on 15th · Bank
              </span>
            </div>
            <span className="font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-100">
              -{formatCurrency(10.99)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================ */
/* STEP 4 INTERACTIVE MOCKUP: ACCOUNTS & DEBTS */
/* ============================================================================ */
const MiniAccountsMockup: React.FC<{
  formatCurrency: (amount: number) => string;
}> = ({ formatCurrency }) => {
  const [bankBal, setBankBal] = useState(1750);
  const [cashBal, setCashBal] = useState(140);
  const [debtSettled, setDebtSettled] = useState(false);

  const handleSampleTransfer = () => {
    if (bankBal >= 50) {
      setBankBal(b => b - 50);
      setCashBal(c => c + 50);
    } else {
      setBankBal(1750);
      setCashBal(140);
    }
  };

  const handleToggleDebt = () => {
    if (!debtSettled) {
      setDebtSettled(true);
      setBankBal(b => b + 18);
    } else {
      setDebtSettled(false);
      setBankBal(b => b - 18);
    }
  };

  return (
    <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 block">
            Sample Total Net Balance
          </span>
          <span className="font-mono text-lg font-bold tabular-nums text-zinc-950 dark:text-white">
            {formatCurrency(bankBal + cashBal)}
          </span>
        </div>

        <button
          type="button"
          onClick={handleSampleTransfer}
          className="px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <ArrowRightLeft className="w-3 h-3" />
          <span>Withdraw {formatCurrency(50)}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/50 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
            <span>Bank</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Default</span>
          </div>
          <span className="font-mono text-sm font-bold tabular-nums text-zinc-950 dark:text-white block">
            {formatCurrency(bankBal)}
          </span>
        </div>

        <div className="p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/50 space-y-1">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Cash Wallet</span>
          <span className="font-mono text-sm font-bold tabular-nums text-zinc-950 dark:text-white block">
            {formatCurrency(cashBal)}
          </span>
        </div>
      </div>

      {/* People & Debts Sample Row */}
      <div className="p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/30 flex items-center justify-between gap-2">
        <div>
          <span className="font-semibold text-xs text-zinc-950 dark:text-white block">
            Marco
          </span>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            {debtSettled
              ? `Settled · +${formatCurrency(18)} received in Bank`
              : `Owes you ${formatCurrency(18)} from Dinner`}
          </span>
        </div>
        <button
          type="button"
          onClick={handleToggleDebt}
          className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
            debtSettled
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
          }`}
        >
          {debtSettled ? 'Settled ✓' : 'Settle'}
        </button>
      </div>
    </div>
  );
};

/* ============================================================================ */
/* STEP 5 INTERACTIVE MOCKUP: STATS */
/* ============================================================================ */
const MiniStatsMockup: React.FC<{
  formatCurrency: (amount: number) => string;
}> = ({ formatCurrency }) => {
  const [period, setPeriod] = useState<'W' | 'M' | 'Y'>('M');

  const dataByPeriod = {
    W: {
      expenses: 184,
      income: 0,
      points: '0,44 36,41 72,38 108,35 144,30 180,26 216,22',
      bars: [
        { name: 'Food & Dining', pct: 56, amt: 103, color: '#059669' },
        { name: 'Transport', pct: 26, amt: 48, color: '#4f46e5' },
        { name: 'Lifestyle', pct: 18, amt: 33, color: '#7c3aed' },
      ],
    },
    M: {
      expenses: 1320,
      income: 2400,
      points: '0,52 36,46 72,20 108,26 144,31 180,24 216,12',
      bars: [
        { name: 'Housing & Bills', pct: 52, amt: 686, color: '#0284c7' },
        { name: 'Food & Dining', pct: 28, amt: 370, color: '#059669' },
        { name: 'Lifestyle & Fun', pct: 20, amt: 264, color: '#7c3aed' },
      ],
    },
    Y: {
      expenses: 14850,
      income: 28800,
      points: '0,56 36,48 72,42 108,36 144,28 180,18 216,8',
      bars: [
        { name: 'Housing & Bills', pct: 48, amt: 7128, color: '#0284c7' },
        { name: 'Food & Dining', pct: 27, amt: 4010, color: '#059669' },
        { name: 'Travel & Fun', pct: 25, amt: 3712, color: '#0891b2' },
      ],
    },
  }[period];

  return (
    <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold">
          {(['W', 'M', 'Y'] as const).map(p => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                period === p
                  ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-2xs'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {p === 'W' ? 'Week' : p === 'M' ? 'Month' : 'Year'}
            </button>
          ))}
        </div>

        <div className="text-right text-[11px] font-mono tabular-nums">
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
            +{formatCurrency(dataByPeriod.income)}
          </span>
          <span className="text-zinc-400 mx-1.5">·</span>
          <span className="text-zinc-900 dark:text-zinc-100 font-semibold">
            -{formatCurrency(dataByPeriod.expenses)}
          </span>
        </div>
      </div>

      {/* Mini SVG Trend Chart */}
      <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/70 dark:border-zinc-800">
        <div className="flex items-center justify-between text-[10px] text-zinc-400 dark:text-zinc-500 mb-1">
          <span>Net Balance Trend</span>
          <span>Sample preview</span>
        </div>
        <svg viewBox="0 0 216 64" className="w-full h-14 overflow-visible">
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

      {/* Category Breakdown Bars */}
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
    mainCurrency,
    mainCurrencySymbol,
    setMainCurrency,
    formatCurrency,
    addAccount,
    updateAccount,
    deleteAccount,
    setDefaultAccount,
  } = useLedger();
  const { resolvedTheme } = useTheme();

  const [stepIndex, setStepIndex] = useState(0);
  const [isCurrencyPickerOpen, setIsCurrencyPickerOpen] = useState(false);

  // Direct balance draft strings per account (Step 6)
  const [balanceDrafts, setBalanceDrafts] = useState<Record<string, string>>({});

  // Inline Add/Edit Account Details form (Step 6)
  const [isEditingAccountForm, setIsEditingAccountForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('checking');
  const [accInstitution, setAccInstitution] = useState('');
  const [accInitialBalance, setAccInitialBalance] = useState('0,00');
  const [accountConfirmDeleteId, setAccountConfirmDeleteId] = useState<string | null>(null);

  const activeAccounts = useMemo(
    () => accounts.filter(a => !a.isArchived),
    [accounts]
  );

  // Sync balance drafts when tour opens or accounts list changes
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

  // Reset to Step 1 whenever tour opens
  useEffect(() => {
    if (isOpen) {
      setStepIndex(0);
      setIsEditingAccountForm(false);
      setEditingAccount(null);
      setAccountConfirmDeleteId(null);
      const initialMap: Record<string, string> = {};
      for (const acc of activeAccounts) {
        initialMap[acc.id] = numberToInputString(acc.initialBalance);
      }
      setBalanceDrafts(initialMap);
    }
  }, [isOpen]);

  // Close inline form when leaving accounts setup step
  useEffect(() => {
    if (TOUR_STEPS[stepIndex]?.id !== 'accounts-setup') {
      setIsEditingAccountForm(false);
      setEditingAccount(null);
      setAccountConfirmDeleteId(null);
    }
  }, [stepIndex]);

  const commitAllBalanceDrafts = () => {
    for (const acc of activeAccounts) {
      const draft = balanceDrafts[acc.id];
      if (draft !== undefined) {
        const parsed = parseItalianNumber(draft);
        if (parsed !== acc.initialBalance) {
          updateAccount(acc.id, { initialBalance: parsed });
        }
      }
    }
  };

  const handleFinishTour = () => {
    commitAllBalanceDrafts();
    onNavigateTab('log');
    onClose();
  };

  // Escape key closes tour (unless currency picker is open)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isCurrencyPickerOpen) {
        handleFinishTour();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isCurrencyPickerOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const currentStep = TOUR_STEPS[stepIndex];
  const StepIcon = currentStep.icon;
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

  const handleJumpFromTopBarPreview = (tab: AppTab) => {
    commitAllBalanceDrafts();
    const targetIdx = TOUR_STEPS.findIndex(
      s => s.tab === tab && s.id !== 'welcome' && s.id !== 'accounts-setup' && s.id !== 'categories'
    );
    if (targetIdx !== -1) {
      setStepIndex(targetIdx);
    }
  };

  const handleDirectBalanceChange = (acc: Account, rawVal: string) => {
    const normalized = normalizeDecimalInput(rawVal);
    setBalanceDrafts(prev => ({ ...prev, [acc.id]: normalized }));
  };

  const handleDirectBalanceBlur = (acc: Account) => {
    const draft = balanceDrafts[acc.id] ?? '';
    const parsed = parseItalianNumber(draft);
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
    setAccountConfirmDeleteId(null);
    setIsEditingAccountForm(true);
  };

  const openEditAccountForm = (acc: Account) => {
    commitAllBalanceDrafts();
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccInstitution(acc.institution || '');
    setAccInitialBalance(balanceDrafts[acc.id] ?? numberToInputString(acc.initialBalance));
    setAccountConfirmDeleteId(null);
    setIsEditingAccountForm(true);
  };

  const handleSaveAccountForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;

    const initialBalanceNum = parseItalianNumber(accInitialBalance);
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
    } else {
      addAccount({
        name: accName.trim(),
        type: accType,
        initialBalance: initialBalanceNum,
        currency: mainCurrency,
        color,
        icon,
        institution: accInstitution.trim() || undefined,
      });
    }

    setIsEditingAccountForm(false);
    setEditingAccount(null);
  };

  const handleNext = () => {
    commitAllBalanceDrafts();
    if (isLastStep) {
      handleFinishTour();
      return;
    }
    setStepIndex(prev => Math.min(TOUR_STEPS.length - 1, prev + 1));
  };

  const handleBack = () => {
    commitAllBalanceDrafts();
    setStepIndex(prev => Math.max(0, prev - 1));
  };

  return createPortal(
    <>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Skei Welcome Wizard"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-[85] bg-[#FAFAFA] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 flex flex-col overflow-hidden"
      >
        {/* Full-Screen Top Header */}
        <header className="w-full border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md shrink-0 pt-[env(safe-area-inset-top,0px)]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
            {/* Brand & Step Counter */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center font-mono text-sm font-bold shrink-0">
                {mainCurrencySymbol}
              </div>
              <div className="min-w-0">
                <span className="font-bold text-sm sm:text-base text-zinc-950 dark:text-white block leading-tight">
                  Skei Setup
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums block leading-tight truncate">
                  Step {stepIndex + 1} of {TOUR_STEPS.length} · {currentStep.tabLabel}
                </span>
              </div>
            </div>

            {/* Desktop Step Progress Segments */}
            <div
              className="hidden md:flex items-center gap-1.5 flex-1 max-w-xs"
              role="tablist"
              aria-label="Setup steps"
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
                    onClick={() => setStepIndex(idx)}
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

            {/* Skip Action */}
            <button
              type="button"
              onClick={handleFinishTour}
              className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Skip tour</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Mobile Step Progress Bar */}
          <div className="md:hidden px-4 pb-2.5">
            <div className="grid grid-cols-7 gap-1.5">
              {TOUR_STEPS.map((s, idx) => {
                const isCurrent = idx === stepIndex;
                const isDone = idx < stepIndex;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStepIndex(idx)}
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
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
            {/* In-Wizard Top Tab Bar Preview on Steps 2..7 */}
            {currentStep.id !== 'welcome' && (
              <WizardTopBarPreview
                activePreviewTab={currentStep.tab}
                onSelectTab={handleJumpFromTopBarPreview}
                netBalanceLabel={
                  currentStep.id === 'accounts-setup'
                    ? formatCurrency(startingNetBalance)
                    : currentStep.id === 'accounts-tour'
                    ? formatCurrency(1890)
                    : formatCurrency(startingNetBalance)
                }
                currencySymbol={mainCurrencySymbol}
              />
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={currentStep.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="space-y-6"
              >
                {/* Step Heading */}
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shrink-0 shadow-xs">
                    <StepIcon className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-white text-balance">
                      {currentStep.title}
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                      {currentStep.subtitle}
                    </p>
                  </div>
                </div>

                {/* ========================================================= */}
                {/* STEP 1: WELCOME & MAIN CURRENCY */}
                {/* ========================================================= */}
                {currentStep.id === 'welcome' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-7 space-y-4">
                      <div className="p-4 sm:p-5 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
                        <p className="text-xs sm:text-sm text-amber-800 dark:text-amber-300 font-medium">
                          <em>Schei</em> means money in Veneto dialect.
                        </p>
                        <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                          Skei keeps your personal finances simple: log an expense in two taps, track every card and cash wallet, split bills with friends, and keep everything synced in real time under{' '}
                          <strong className="text-zinc-950 dark:text-white">
                            {currentUser?.email || 'your Google account'}
                          </strong>
                          .
                        </p>
                      </div>

                      <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl bg-white dark:bg-zinc-900 overflow-hidden">
                        <div className="p-4 space-y-1">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            4 focused tabs, zero clutter
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            Next we will walk through <strong>Quick Log</strong>, <strong>Movements</strong>, <strong>Accounts</strong>, and <strong>Stats</strong> with interactive previews.
                          </p>
                        </div>
                        <div className="p-4 space-y-1">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            AI Assistant, Receipt OCR &amp; Live Voice
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            Ask spending questions, drop or snap a receipt or expense list for automatic entry, or talk hands-free in real time—and customize or turn it off anytime in <strong>Settings &gt; Assistant</strong>.
                          </p>
                        </div>
                        <div className="p-4 space-y-1">
                          <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                            Set your real balances &amp; categories
                          </span>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            At the end of the tour, you will enter your actual bank and cash balances and tailor your categories—or start with the defaults.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-5 p-4 sm:p-5 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-4">
                      <div>
                        <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                          Choose your Main Currency
                        </h2>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                          Used for your Net Balance, totals, and dashboards.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/70 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-mono font-bold text-sm flex items-center justify-center shrink-0">
                            {currencyInfo.symbol}
                          </div>
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-sm text-zinc-950 dark:text-white block">
                              {currencyInfo.code}
                            </span>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate block">
                              {currencyInfo.name}
                            </span>
                          </div>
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
                        <Globe className="w-4 h-4" />
                        <span>Browse all world currencies</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 2: QUICK LOG TAB + INTERACTIVE MINI MOCKUP */}
                {/* ========================================================= */}
                {currentStep.id === 'quick-log' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-5 divide-y divide-zinc-200/70 dark:divide-zinc-800 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl bg-white dark:bg-zinc-900 overflow-hidden">
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Tap digits, pick a category
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Enter the amount on the POS numpad and tap any category tile to log immediately. Switch between <strong>Expense</strong>, <strong>Income</strong>, and <strong>Transfer</strong> anytime.
                        </p>
                      </div>
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          #Tags, Place &amp; Shared Bills
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Tag trips (like <strong>#RomeTrip</strong>), attach a venue, switch currency abroad, or tap <strong>Someone owes me</strong> when paying for a friend.
                        </p>
                      </div>
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Sort Later for instant capture
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Standing at checkout? Tap <strong>Sort Later</strong> to save the amount right away and pick the proper category later.
                        </p>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <MiniQuickLogMockup
                        formatCurrency={formatCurrency}
                        currencySymbol={mainCurrencySymbol}
                      />
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 3: MOVEMENTS TAB + INTERACTIVE MINI MOCKUP */}
                {/* ========================================================= */}
                {currentStep.id === 'movements' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-5 divide-y divide-zinc-200/70 dark:divide-zinc-800 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl bg-white dark:bg-zinc-900 overflow-hidden">
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Search &amp; Multi-Filter
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Find any movement by merchant, note, account, category, person, tag, or currency — and sort by date or amount.
                        </p>
                      </div>
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Quick inline edits
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Click a title directly to rename it (try tapping <em>Caffè Vergnano</em> in the preview), or tap a row to edit its category, date, or split.
                        </p>
                      </div>
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Automated Recurring Rules
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Switch to <strong>Recurring</strong> to schedule rent, salary, or subscriptions so they log automatically on their due date.
                        </p>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <MiniMovementsMockup formatCurrency={formatCurrency} />
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 4: ACCOUNTS TAB + INTERACTIVE MINI MOCKUP */}
                {/* ========================================================= */}
                {currentStep.id === 'accounts-tour' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-5 divide-y divide-zinc-200/70 dark:divide-zinc-800 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl bg-white dark:bg-zinc-900 overflow-hidden">
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Cards, Banks &amp; Physical Cash
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Keep separate balances for your checking account, savings, cards, and cash wallet. Your <strong>Net Balance</strong> sums them together automatically.
                        </p>
                      </div>
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Transfers stay out of spending stats
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Withdrawing cash at an ATM or moving money between your own accounts adjusts both balances without inflating expenses.
                        </p>
                      </div>
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          People &amp; Debt Recovery
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          See everyone who owes you money and tap <strong>Settle</strong> when they pay you back in cash or by bank transfer.
                        </p>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <MiniAccountsMockup formatCurrency={formatCurrency} />
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 5: STATS TAB + INTERACTIVE MINI MOCKUP */}
                {/* ========================================================= */}
                {currentStep.id === 'stats' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-5 divide-y divide-zinc-200/70 dark:divide-zinc-800 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl bg-white dark:bg-zinc-900 overflow-hidden">
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Timeframe &amp; Net Balance Curve
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Switch between <strong>Day, Week, Month, Year, All Time</strong>, or custom dates to see how your balance grows over time.
                        </p>
                      </div>
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Category Breakdown &amp; Targets
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Track your top categories and compare actual spending against group targets (e.g. 50% Essentials / 30% Lifestyle).
                        </p>
                      </div>
                      <div className="p-4 space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-zinc-950 dark:text-white block">
                          Trip &amp; Tag Recaps
                        </span>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          Tap any <strong>#tag</strong> summary card to see exactly what a vacation, event, or project cost.
                        </p>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <MiniStatsMockup formatCurrency={formatCurrency} />
                    </div>
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 6: DEDICATED GUIDED STEP FOR REAL BANK & CASH BALANCES */}
                {/* ========================================================= */}
                {currentStep.id === 'accounts-setup' && (
                  <div className="space-y-4">
                    {/* Clear Advisory Callout */}
                    <div className="p-4 rounded-3xl border border-emerald-300/80 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <span className="font-bold text-xs sm:text-sm text-emerald-950 dark:text-emerald-200 block">
                          Check your bank app and count your cash
                        </span>
                        <p className="text-xs text-emerald-900/90 dark:text-emerald-300/90 leading-relaxed">
                          For Skei to work accurately, open your bank or card app to see your current balance, count the cash in your wallet, and enter both amounts below. You can also add extra cards or edit account names anytime.
                        </p>
                      </div>

                      <div className="p-3 rounded-2xl bg-white dark:bg-zinc-900 border border-emerald-200/80 dark:border-emerald-800/60 shrink-0 text-right">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 block">
                          Starting Net Balance
                        </span>
                        <span className="font-mono text-base sm:text-lg font-extrabold tabular-nums text-zinc-950 dark:text-white">
                          {formatCurrency(startingNetBalance)}
                        </span>
                      </div>
                    </div>

                    {/* Inline Add/Edit Account Details Form OR Guided Balance Cards */}
                    {isEditingAccountForm ? (
                      <form
                        onSubmit={handleSaveAccountForm}
                        className="p-4 sm:p-5 rounded-3xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 space-y-4 shadow-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-sm text-zinc-950 dark:text-white">
                            {editingAccount ? `Edit "${editingAccount.name}"` : 'Add New Account'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingAccountForm(false);
                              setEditingAccount(null);
                            }}
                            className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                              Account Name
                            </label>
                            <input
                              type="text"
                              required
                              value={accName}
                              onChange={e => setAccName(e.target.value)}
                              placeholder="e.g. Intesa Main, Revolut, Wallet Cash"
                              className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                              autoFocus
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                              Bank / Institution (Optional)
                            </label>
                            <input
                              type="text"
                              value={accInstitution}
                              onChange={e => setAccInstitution(e.target.value)}
                              placeholder="e.g. Fineco, N26, Physical Cash"
                              className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                            Account Type
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {ACCOUNT_TYPES.map(t => {
                              const isSelected = accType === t.type;
                              return (
                                <button
                                  key={t.type}
                                  type="button"
                                  onClick={() => setAccType(t.type)}
                                  className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent font-bold'
                                      : 'bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                                  }`}
                                >
                                  {t.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                            Current Balance ({mainCurrencySymbol})
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={accInitialBalance}
                            onChange={e => setAccInitialBalance(normalizeDecimalInput(e.target.value))}
                            placeholder="0,00"
                            className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl text-sm font-mono tabular-nums text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
                          />
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                            {BALANCE_HINT_BY_TYPE[accType]}
                          </p>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingAccountForm(false);
                              setEditingAccount(null);
                            }}
                            className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="min-h-[44px] px-5 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 cursor-pointer flex items-center gap-1.5"
                          >
                            <Check className="w-4 h-4" />
                            <span>{editingAccount ? 'Save Changes' : 'Add Account'}</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                              Your Accounts ({activeAccounts.length})
                            </h2>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                              Type your current balance directly into each card, or add another account.
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={openAddAccountForm}
                            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Add Account</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {activeAccounts.map(acc => {
                            const AccIcon = getIcon(acc.icon);
                            const accColor = resolveAccountColor(acc, resolvedTheme === 'dark');
                            const isConfirmingDelete = accountConfirmDeleteId === acc.id;
                            const draftVal =
                              balanceDrafts[acc.id] ?? numberToInputString(acc.initialBalance);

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
                                            · Default
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 capitalize block truncate">
                                        {acc.type}
                                        {acc.institution ? ` · ${acc.institution}` : ''}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {!acc.isDefault && (
                                      <button
                                        type="button"
                                        onClick={() => setDefaultAccount(acc.id)}
                                        className="min-h-[36px] px-2 py-1 rounded-lg text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1 cursor-pointer"
                                        title="Set as default Quick Log account"
                                      >
                                        <Star className="w-3 h-3" />
                                        <span>Default</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openEditAccountForm(acc)}
                                      className="min-h-[36px] px-2 py-1 rounded-lg text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1 cursor-pointer"
                                    >
                                      <Edit2 className="w-3 h-3" />
                                      <span>Edit</span>
                                    </button>
                                    {activeAccounts.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setAccountConfirmDeleteId(
                                            isConfirmingDelete ? null : acc.id
                                          )
                                        }
                                        className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors flex items-center justify-center cursor-pointer"
                                        aria-label={`Delete ${acc.name}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* Direct Initial Balance Input */}
                                <div className="space-y-1.5 pt-1">
                                  <label
                                    htmlFor={`init-bal-${acc.id}`}
                                    className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300"
                                  >
                                    Current Real Balance ({mainCurrencySymbol})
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
                                    {BALANCE_HINT_BY_TYPE[acc.type]}
                                  </p>
                                </div>

                                {isConfirmingDelete && (
                                  <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-medium text-rose-900 dark:text-rose-200">
                                      Delete "{acc.name}"?
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => setAccountConfirmDeleteId(null)}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          deleteAccount(acc.id);
                                          setAccountConfirmDeleteId(null);
                                        }}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ========================================================= */}
                {/* STEP 7: CUSTOMIZE CATEGORIES & LAUNCH */}
                {/* ========================================================= */}
                {currentStep.id === 'categories' && (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                      Your default Expense and Income categories are ready to use on <strong>Quick Log</strong>. Add, rename, reorder, or customize icons below—or click <strong>Start Logging</strong> whenever you are ready.
                    </div>

                    <div className="p-4 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xs">
                      <CategoryManagerContent isEmbedded />
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Full-Screen Sticky Bottom Navigation */}
        <footer className="w-full border-t border-zinc-200/80 dark:border-zinc-800/80 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md shrink-0 pb-[env(safe-area-inset-bottom,0px)]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleBack}
              disabled={isFirstStep}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <div className="flex items-center gap-2.5">
              {(currentStep.id === 'accounts-setup' || currentStep.id === 'categories') && (
                <button
                  type="button"
                  onClick={handleNext}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap hidden sm:inline-flex items-center"
                >
                  {currentStep.id === 'categories' ? 'Keep defaults & Start' : 'Keep current accounts'}
                </button>
              )}

              <button
                type="button"
                onClick={handleNext}
                className="min-h-[44px] px-5 sm:px-6 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-xs sm:text-sm font-semibold transition-all active:scale-[0.99] flex items-center gap-2 shadow-xs cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{isLastStep ? 'Start Logging' : 'Next'}</span>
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
        title="Choose Main Currency"
        subtitle="Applies to balances, dashboards, and new entries"
        zIndexClass="z-[110]"
      />
    </>,
    document.body
  );
};
