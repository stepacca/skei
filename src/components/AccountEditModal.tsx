import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Account, AccountType } from '../types';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString } from '../utils/format';
import { ACCOUNT_TYPE_COLORS, resolveAccountColor } from '../utils/colors';
import { X, Trash2, Check, Landmark, Vault, CreditCard, Banknote, TrendingUp, AlertCircle } from 'lucide-react';

interface AccountEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  account?: Account | null;
}

const ACCOUNT_TYPES: { type: AccountType; label: string; icon: string }[] = [
  { type: 'checking', label: 'Checking', icon: 'Landmark' },
  { type: 'savings', label: 'Savings', icon: 'Vault' },
  { type: 'credit', label: 'Credit Card', icon: 'CreditCard' },
  { type: 'cash', label: 'Cash Wallet', icon: 'Banknote' },
  { type: 'investment', label: 'Investment', icon: 'TrendingUp' },
];

export const AccountEditModal: React.FC<AccountEditModalProps> = ({
  isOpen,
  onClose,
  account = null,
}) => {
  const { accounts, calculatedBalances, transactions, addAccount, updateAccount, deleteAccount, formatEUR, mainCurrency, mainCurrencySymbol } =
    useLedger();

  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState<AccountType>('checking');
  const [formBalance, setFormBalance] = useState('0,00');
  const [formInstitution, setFormInstitution] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    if (account) {
      setFormName(account.name);
      setFormType(account.type);
      setFormBalance(numberToInputString(account.initialBalance));
      setFormInstitution(account.institution || '');
    } else {
      setFormName('');
      setFormType('checking');
      setFormBalance('0,00');
      setFormInstitution('');
    }
    setShowDeleteConfirm(false);
  }, [account, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showDeleteConfirm) {
          setShowDeleteConfirm(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showDeleteConfirm, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isEditing = !!account;
  const activeAccounts = accounts.filter(a => !a.isArchived);
  const canDelete = isEditing && activeAccounts.length > 1;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;

    const initial = parseItalianNumber(formBalance);
    const iconForType: Record<AccountType, string> = {
      checking: 'Landmark',
      savings: 'Vault',
      credit: 'CreditCard',
      cash: 'Banknote',
      investment: 'TrendingUp',
    };

    const colorForType = resolveAccountColor({
      name: formName.trim(),
      type: formType,
      icon: iconForType[formType] || 'CreditCard',
      color: account ? (formType !== account.type ? undefined : account.color) : ACCOUNT_TYPE_COLORS[formType],
    });

    if (account) {
      updateAccount(account.id, {
        name: formName.trim(),
        type: formType,
        initialBalance: initial,
        institution: formInstitution.trim() || undefined,
        icon: iconForType[formType] || 'CreditCard',
        color: colorForType,
      });
    } else {
      addAccount({
        name: formName.trim(),
        type: formType,
        initialBalance: initial,
        currency: mainCurrency,
        color: colorForType,
        icon: iconForType[formType] || 'CreditCard',
        institution: formInstitution.trim() || undefined,
      });
    }

    onClose();
  };

  const handleConfirmDelete = () => {
    if (!account) return;
    deleteAccount(account.id);
    setShowDeleteConfirm(false);
    onClose();
  };

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-zinc-950/60 backdrop-blur-xs cursor-pointer"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
        onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200/90 dark:border-zinc-800 shadow-2xl max-w-md w-full p-5 sm:p-6 relative text-xs text-zinc-900 dark:text-zinc-100 transition-colors cursor-default"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shadow-xs">
              <CreditCard className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight">
                {isEditing ? 'Edit Account' : 'Add New Account'}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isEditing ? `Modify details for ${account.name}` : 'Create a checking, savings, or cash wallet'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Delete Confirmation Overlay */}
        {showDeleteConfirm && account && (() => {
          const linkedTxs = transactions.filter(
            t => t.accountId === account.id || t.toAccountId === account.id
          );
          const currentBal = calculatedBalances[account.id] ?? account.initialBalance;

          return (
            <div className="space-y-3.5 animate-in fade-in py-1">
              <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
                <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-zinc-950 dark:text-white">Delete "{account.name}"?</h4>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">Permanent action</span>
                </div>
              </div>

              <div className="p-3 bg-zinc-50 dark:bg-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-700 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-zinc-950 dark:text-white">{account.name}</span>
                  <span className="font-mono font-bold text-xs text-zinc-950 dark:text-white">{formatEUR(currentBal)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="capitalize">{account.type} {account.institution ? `· ${account.institution}` : ''}</span>
                  <span>{linkedTxs.length} {linkedTxs.length === 1 ? 'movement' : 'movements'}</span>
                </div>
              </div>

              <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {linkedTxs.length > 0 ? (
                  <span className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-xl border border-amber-200/80 dark:border-amber-800/50 block leading-relaxed">
                    Notice: <strong>{linkedTxs.length} movements</strong> are on this account. They will remain in your historical logs, but this account will be removed from active use.
                  </span>
                ) : (
                  <span>This account has no logged movements and will be completely deleted.</span>
                )}
              </p>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="flex-1 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
                >
                  Yes, Delete Account
                </button>
              </div>
            </div>
          );
        })()}

        {/* Normal Edit / Add Form */}
        {!showDeleteConfirm && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Account Name
              </label>
              <input
                type="text"
                required
                value={formName}
                onChange={e => setFormName(e.target.value)}
                placeholder="e.g. N26 Main, Revolut, Cash Wallet"
                className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                autoFocus
              />
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                Account Type
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {ACCOUNT_TYPES.map(t => {
                  const isSelected = formType === t.type;
                  return (
                    <button
                      key={t.type}
                      type="button"
                      onClick={() => setFormType(t.type)}
                      className={`relative p-2 rounded-xl border text-center capitalize transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent font-bold shadow-xs'
                          : 'border-zinc-200 dark:border-zinc-700/80 bg-zinc-50/70 dark:bg-zinc-800/60 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700/60'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Initial Balance ({mainCurrencySymbol})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={formBalance}
                  onChange={e => setFormBalance(normalizeDecimalInput(e.target.value))}
                  placeholder="0,00"
                  className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Bank / Institution
                </label>
                <input
                  type="text"
                  value={formInstitution}
                  onChange={e => setFormInstitution(e.target.value)}
                  placeholder="e.g. N26, Sparkasse"
                  className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800">
              {canDelete ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="py-2 px-3 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Delete account"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="py-2 px-3.5 border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="py-2 px-4 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>{isEditing ? 'Save Changes' : 'Create Account'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </motion.div>
    </motion.div>,
    document.body
  );
};
