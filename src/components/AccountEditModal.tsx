import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLedger } from '../context/LedgerContext';
import { Account, AccountInvite, AccountType } from '../types';
import { parseItalianNumber, normalizeDecimalInput, numberToInputString, roundDecimalString } from '../utils/format';
import { ACCOUNT_TYPE_COLORS, resolveAccountColor } from '../utils/colors';
import { TRANSLATIONS, formatMovementCount, getLocalizedAccountTypeLabel } from '../utils/i18n';
import { EASE_SETTLE } from '../utils/motion';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SharedAvatarStack } from './SharedAvatarStack';
import {
  buildInviteUrl,
  canDeleteAccount,
  canManageAccountSettings,
  formatSharedWithLabel,
  getAccountRole,
  getSharedWithMembers,
} from '../utils/accountSharing';
import {
  X,
  Trash2,
  Check,
  CreditCard,
  AlertCircle,
  Users,
  Link2,
  Copy,
  Loader2,
  ChevronRight,
  Archive,
} from 'lucide-react';

export interface AccountEditContentProps {
  account?: Account | null;
  onClose: () => void;
  onOpenShare?: (account: Account) => void;
  hideHeader?: boolean;
}

interface AccountEditModalProps extends AccountEditContentProps {
  isOpen: boolean;
}

const ACCOUNT_TYPES: { type: AccountType; label: string; icon: string }[] = [
  { type: 'checking', label: 'Checking', icon: 'Landmark' },
  { type: 'savings', label: 'Savings', icon: 'Vault' },
  { type: 'credit', label: 'Credit Card', icon: 'CreditCard' },
  { type: 'cash', label: 'Cash Wallet', icon: 'Banknote' },
  { type: 'investment', label: 'Investment', icon: 'TrendingUp' },
];

export const AccountEditContent: React.FC<AccountEditContentProps> = ({
  onClose,
  account = null,
  onOpenShare,
  hideHeader = false,
}) => {
  const {
    currentUser,
    accounts,
    calculatedBalances,
    transactions,
    addAccount,
    createSharedAccount,
    updateAccount,
    deleteAccount,
    formatEUR,
    mainCurrency,
    mainCurrencySymbol,
    language,
  } = useLedger();

  const t = TRANSLATIONS[language];
  const isIt = language === 'it';

  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState<AccountType>('checking');
  const [formBalance, setFormBalance] = useState('0,00');
  const [formInstitution, setFormInstitution] = useState('');
  const [shareOnCreate, setShareOnCreate] = useState(false);
  const [shareManagementOnCreate, setShareManagementOnCreate] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<{ account: Account; invite: AccountInvite } | null>(null);
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [confirmDeleteAllTxs, setConfirmDeleteAllTxs] = useState(false);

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
    setShareOnCreate(false);
    setShareManagementOnCreate(false);
    setIsSubmitting(false);
    setSubmitError(null);
    setNameError(null);
    setCreatedInvite(null);
    setCopiedField(null);
    setShowDeleteConfirm(false);
    setConfirmDeleteAllTxs(false);
  }, [account]);

  useEffect(() => {
    if (!showDeleteConfirm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setShowDeleteConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showDeleteConfirm]);

  const isEditing = !!account;
  const activeAccounts = accounts.filter(a => !a.isArchived);
  const canManageSettings = !account || canManageAccountSettings(account, currentUser?.uid);
  const canDelete = isEditing && canDeleteAccount(account, currentUser?.uid) && activeAccounts.length > 1;
  const existingRole = account ? getAccountRole(account, currentUser?.uid) : 'owner';
  const existingMemberCount = account?.memberUids?.length || 1;

  const handleCopy = async (text: string, field: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField(prev => (prev === field ? null : prev));
      }, 2200);
    } catch {
      setSubmitError(
        isIt
          ? 'Accesso agli appunti bloccato. Copia manualmente.'
          : 'Clipboard access was blocked. Please copy manually.'
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSettings || isSubmitting) return;
    if (!formName.trim()) {
      setNameError(t.validation.accountNameRequired);
      return;
    }

    setNameError(null);
    setSubmitError(null);
    const initial = parseItalianNumber(roundDecimalString(formBalance, false));
    const iconForType: Record<AccountType, string> = {
      checking: 'Landmark',
      savings: 'Vault',
      credit: 'CreditCard',
      cash: 'Banknote',
      investment: 'TrendingUp',
    };

    const trimmedNameLower = formName.trim().toLowerCase();
    const hasBrandColorHint =
      trimmedNameLower.includes('paypal') ||
      trimmedNameLower.includes('hype') ||
      trimmedNameLower.includes('revolut') ||
      trimmedNameLower.includes('safe') ||
      trimmedNameLower.includes('vault') ||
      trimmedNameLower.includes('cassaforte');

    const colorForType = resolveAccountColor({
      name: formName.trim(),
      type: formType,
      icon: iconForType[formType] || 'CreditCard',
      color: account
        ? formType !== account.type
          ? undefined
          : account.color
        : hasBrandColorHint
        ? undefined
        : ACCOUNT_TYPE_COLORS[formType],
    });

    if (account) {
      updateAccount(account.id, {
        name: formName.trim().slice(0, 100),
        type: formType,
        initialBalance: initial,
        institution: formInstitution.trim() || undefined,
        icon: iconForType[formType] || 'CreditCard',
        color: colorForType,
      });
      onClose();
      return;
    }

    const newAccountData: Omit<Account, 'id'> = {
      name: formName.trim().slice(0, 100),
      type: formType,
      initialBalance: initial,
      currency: mainCurrency,
      color: colorForType,
      icon: iconForType[formType] || 'CreditCard',
      institution: formInstitution.trim() || undefined,
    };

    if (!shareOnCreate) {
      addAccount(newAccountData);
      onClose();
      return;
    }

    if (!currentUser) {
      setSubmitError(isIt ? 'Accedi per creare un conto condiviso.' : 'Please sign in to create a shared account.');
      return;
    }

    setIsSubmitting(true);
    try {
      const defaultRole = shareManagementOnCreate ? 'manager' : 'editor';
      const result = await createSharedAccount(newAccountData, defaultRole);
      if (!result) {
        setSubmitError(isIt ? 'Impossibile creare il conto condiviso. Riprova.' : 'Could not create shared account. Please try again.');
        return;
      }
      if (onOpenShare) {
        onOpenShare(result.account);
      } else if (result.invite) {
        setCreatedInvite({ account: result.account, invite: result.invite });
      } else {
        onClose();
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : (isIt ? 'Impossibile abilitare la condivisione.' : 'Unable to enable sharing for this account.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = (withTransactions = false) => {
    if (!account) return;
    const res = deleteAccount(account.id, { deleteTransactions: withTransactions });
    if (!res.success) {
      setSubmitError(res.error || t.validation.accountHasMovementsDeleteBlocked);
      return;
    }
    setShowDeleteConfirm(false);
    setConfirmDeleteAllTxs(false);
    onClose();
  };

  const handleArchiveToggle = () => {
    if (!account) return;
    updateAccount(account.id, { isArchived: !account.isArchived });
    setShowDeleteConfirm(false);
    onClose();
  };

  const accountTypeLabels: Record<AccountType, string> = {
    checking: getLocalizedAccountTypeLabel('checking', language),
    savings: getLocalizedAccountTypeLabel('savings', language),
    credit: getLocalizedAccountTypeLabel('credit', language),
    cash: isIt ? 'Contanti' : 'Cash Wallet',
    investment: getLocalizedAccountTypeLabel('investment', language),
  };

  return (
    <div className={hideHeader ? 'text-xs space-y-4 min-w-0' : 'p-4 pt-2 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 overflow-y-auto overflow-x-hidden flex-1 min-w-0'}>
      {!hideHeader && (
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shadow-xs shrink-0">
              <CreditCard className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                {createdInvite
                  ? `${isIt ? 'Condividi' : 'Share'} "${createdInvite.account.name}"`
                  : isEditing
                  ? (isIt ? 'Modifica Conto' : 'Edit Account')
                  : (isIt ? 'Aggiungi Nuovo Conto' : 'Add New Account')}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {createdInvite
                  ? (isIt ? 'Conto creato e pronto per i collaboratori' : 'Account created and ready for collaborators')
                  : isEditing
                  ? (isIt ? `Modifica i dettagli di ${account.name}` : `Modify details for ${account.name}`)
                  : (isIt ? 'Crea un conto corrente, risparmio, contanti o condiviso' : 'Create a checking, savings, cash wallet, or shared account')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label={t.common.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

        {/* Fallback Invite Ready State (when no external ShareAccountModal handler is wired) */}
        {createdInvite && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 block">
                  {isIt ? 'Codice Invito' : 'Invite Code'}
                </span>
                <span className="font-mono text-base font-bold tracking-wider tabular-nums text-zinc-950 dark:text-white select-all">
                  {createdInvite.invite.code}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(createdInvite.invite.code, 'code')}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
              >
                {copiedField === 'code' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedField === 'code'
                    ? (isIt ? 'Copiato' : 'Copied')
                    : (isIt ? 'Copia Codice' : 'Copy Code')}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy(buildInviteUrl(createdInvite.invite.code), 'link')}
                className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {copiedField === 'link' ? (
                  <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
                ) : (
                  <Link2 className="w-4 h-4" />
                )}
                <span>
                  {copiedField === 'link'
                    ? (isIt ? 'Link Copiato' : 'Invite Link Copied')
                    : (isIt ? 'Copia Link Invito' : 'Copy Invite Link')}
                </span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {t.common.done}
              </button>
            </div>
          </div>
        )}

        {/* Delete Confirmation Overlay */}
        {!createdInvite && showDeleteConfirm && account && (() => {
          const linkedTxs = transactions.filter(
            t => t.accountId === account.id || t.toAccountId === account.id
          );
          const currentBal = calculatedBalances[account.id] ?? account.initialBalance;
          const hasMovements = linkedTxs.length > 0;
          const movLabel = linkedTxs.length === 1 ? t.movements.movementSingular : t.movements.movementPlural;

          return (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: EASE_SETTLE }}
              className="space-y-3.5 py-1"
            >
              <div className={`flex items-center gap-2.5 ${hasMovements && !confirmDeleteAllTxs ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${hasMovements && !confirmDeleteAllTxs ? 'bg-amber-50 dark:bg-amber-950/60' : 'bg-rose-50 dark:bg-rose-950/60'}`}>
                  {hasMovements && !confirmDeleteAllTxs ? <Archive className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
                </div>
                <div>
                  <h4 className="font-bold text-sm text-zinc-950 dark:text-white">
                    {hasMovements
                      ? confirmDeleteAllTxs
                        ? `${isIt ? 'Elimina' : 'Delete'} "${account.name}" & ${formatMovementCount(linkedTxs.length, language)}`
                        : (isIt ? `Impossibile eliminare direttamente "${account.name}"` : `Manage "${account.name}"`)
                      : `${isIt ? 'Elimina' : 'Delete'} "${account.name}"?`}
                  </h4>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-mono">
                    {hasMovements ? formatMovementCount(linkedTxs.length, language) : (isIt ? 'Conto vuoto · Azione irreversibile' : 'Empty account · Permanent action')}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-zinc-50 dark:bg-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-700 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-zinc-950 dark:text-white">{account.name}</span>
                  <span className="font-mono font-bold text-xs text-zinc-950 dark:text-white">{formatEUR(currentBal)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span className="capitalize">{accountTypeLabels[account.type]} {account.institution ? `· ${account.institution}` : ''}</span>
                  <span>{formatMovementCount(linkedTxs.length, language)}</span>
                </div>
              </div>

              {hasMovements ? (
                confirmDeleteAllTxs ? (
                  <div className="space-y-3">
                    <div className="text-[11px] text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 p-3 rounded-xl border border-rose-200 dark:border-rose-800/60 leading-relaxed">
                      {t.validation.confirmDeleteAccountWithTxs
                        .replace('{name}', account.name)
                        .replace('{count}', String(linkedTxs.length))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAllTxs(false)}
                        className="flex-1 min-h-[40px] py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        {t.common.back}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmDelete(true)}
                        className="flex-1 min-h-[40px] py-2 px-3 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
                      >
                        {t.settings.deleteTransactionsAndAccount}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-[11.5px] text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-xl border border-amber-200/80 dark:border-amber-800/50 leading-relaxed">
                      {t.validation.accountHasMovementsDeleteBlocked
                        .replace('{name}', account.name)
                        .replace('{count}', String(linkedTxs.length))
                        .replace('{movements}', movLabel)}
                    </p>
                    <div className="flex flex-col gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleArchiveToggle}
                        className="w-full min-h-[40px] py-2 px-3 text-xs font-semibold rounded-xl bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>{account.isArchived ? t.common.unarchive : `${t.common.archive} "${account.name}"`}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAllTxs(true)}
                        className="w-full min-h-[38px] py-2 px-3 text-xs font-semibold rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        {t.settings.deleteTransactionsAndAccount}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(false)}
                        className="w-full min-h-[36px] py-1.5 text-xs font-semibold rounded-xl text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                      >
                        {t.common.cancel}
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {t.validation.confirmDeleteEmptyAccount.replace('{name}', account.name)}
                  </p>
                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(false)}
                      className="flex-1 min-h-[40px] py-2 text-xs font-semibold rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmDelete(false)}
                      className="flex-1 min-h-[40px] py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
                    >
                      {isIt ? `Sì, elimina "${account.name}"` : `Delete "${account.name}"`}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          );
        })()}

        {/* Normal Edit / Add Form */}
        {!createdInvite && !showDeleteConfirm && (
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {submitError && (
              <div role="alert" className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 flex items-center gap-2 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="flex-1">{submitError}</span>
              </div>
            )}

            {isEditing && !canManageSettings && (
              <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-zinc-500" />
                <span>
                  {isIt
                    ? `Le impostazioni del conto sono gestite da ${account?.ownerName || 'il proprietario'} o dai co-gestori. Puoi aggiungere, modificare ed eliminare movimenti.`
                    : `Account settings are managed by ${account?.ownerName || 'the owner'} or co-managers. You have full permission to add, edit, and delete transactions on this account.`}
                </span>
              </div>
            )}

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                {isIt ? 'Nome del Conto' : 'Account Name'}
              </label>
              <input
                type="text"
                maxLength={100}
                disabled={!canManageSettings || isSubmitting}
                value={formName}
                onChange={e => {
                  setFormName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                placeholder={isIt ? 'es. Intesa Principale, Revolut, Casa Condivisa' : 'e.g. N26 Main, Revolut, Shared Household'}
                className={`w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none disabled:opacity-60 ${
                  nameError
                    ? 'border-rose-500 focus:border-rose-500'
                    : 'border-zinc-200 dark:border-zinc-700 focus:border-zinc-950 dark:focus:border-zinc-400'
                }`}
                autoFocus={canManageSettings}
              />
              {nameError && (
                <p role="alert" className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  <span>{nameError}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                {isIt ? 'Tipo di Conto' : 'Account Type'}
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {ACCOUNT_TYPES.map(tItem => {
                  const isSelected = formType === tItem.type;
                  return (
                    <button
                      key={tItem.type}
                      type="button"
                      disabled={!canManageSettings || isSubmitting}
                      onClick={() => setFormType(tItem.type)}
                      className={`relative min-h-[38px] p-2 rounded-xl border text-center transition-all ${
                        canManageSettings && !isSubmitting ? 'cursor-pointer' : 'cursor-default opacity-75'
                      } ${
                        isSelected
                          ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent font-bold shadow-xs'
                          : 'border-zinc-200 dark:border-zinc-700/80 bg-zinc-50/70 dark:bg-zinc-800/60 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700/60'
                      }`}
                    >
                      {accountTypeLabels[tItem.type]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 min-w-0 max-w-full">
              <div className="min-w-0">
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1 truncate">
                  {isIt ? `Saldo Iniziale (${mainCurrencySymbol})` : `Initial Balance (${mainCurrencySymbol})`}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!canManageSettings || isSubmitting}
                  value={formBalance}
                  onChange={e => setFormBalance(normalizeDecimalInput(e.target.value))}
                  onBlur={() => setFormBalance(prev => roundDecimalString(prev, false))}
                  placeholder="0,00"
                  className="w-full min-w-0 max-w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-mono text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400 disabled:opacity-60"
                />
              </div>
              <div className="min-w-0">
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1 truncate">
                  {isIt ? 'Banca / Istituto' : 'Bank / Institution'}
                </label>
                <input
                  type="text"
                  maxLength={100}
                  disabled={!canManageSettings || isSubmitting}
                  value={formInstitution}
                  onChange={e => setFormInstitution(e.target.value)}
                  placeholder={isIt ? 'es. Intesa, Revolut' : 'e.g. Intesa, Revolut'}
                  className="w-full min-w-0 max-w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-400 disabled:opacity-60"
                />
              </div>
            </div>

            {/* Sharing Options: Add Account vs Edit Account */}
            {!isEditing ? (
              <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>{isIt ? 'Opzioni di Condivisione' : 'Sharing Options'}</span>
                  </span>
                  {!currentUser && (
                    <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                      {isIt ? 'Accesso richiesto' : 'Sign in required'}
                    </span>
                  )}
                </div>

                <label
                  className={`p-3 rounded-2xl border flex items-start gap-3 transition-colors ${
                    currentUser
                      ? shareOnCreate
                        ? 'border-indigo-300 dark:border-indigo-700/80 bg-indigo-50/40 dark:bg-indigo-950/20 cursor-pointer'
                        : 'border-zinc-200 dark:border-zinc-700/80 bg-zinc-50/60 dark:bg-zinc-800/50 hover:border-zinc-300 dark:hover:border-zinc-600 cursor-pointer'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-800/30 opacity-60 cursor-not-allowed'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={shareOnCreate}
                    disabled={!currentUser || isSubmitting}
                    onChange={e => {
                      setShareOnCreate(e.target.checked);
                      if (!e.target.checked) setShareManagementOnCreate(false);
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-zinc-950 focus:ring-zinc-950 cursor-pointer shrink-0"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <span className="font-semibold text-xs text-zinc-950 dark:text-white block">
                      {isIt
                        ? 'Condividi questo conto con altri utenti Skei'
                        : 'Share this account with other Skei users'}
                    </span>
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block leading-relaxed">
                      {isIt
                        ? 'Crea subito un link e un codice d’invito per aggiungere, modificare ed eliminare movimenti in tempo reale.'
                        : 'Creates an invite link and code immediately so collaborators can add, edit, and delete movements in real time.'}
                    </span>
                  </div>
                </label>

                <AnimatePresence initial={false}>
                  {shareOnCreate && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.16, ease: EASE_SETTLE }}
                      className="overflow-hidden"
                    >
                      <label className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-700/80 bg-white dark:bg-zinc-900 flex items-start gap-3 cursor-pointer hover:border-zinc-300 dark:hover:border-zinc-600 transition-colors">
                        <input
                          type="checkbox"
                          checked={shareManagementOnCreate}
                          disabled={isSubmitting}
                          onChange={e => setShareManagementOnCreate(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-zinc-950 focus:ring-zinc-950 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <span className="font-semibold text-[11.5px] text-zinc-950 dark:text-white block">
                            {isIt
                              ? 'Condividi anche impostazioni conto, verifiche saldo e gestione membri'
                              : 'Also share account settings, balance checks & member management'}
                          </span>
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block leading-relaxed">
                            {isIt
                              ? 'Lascia deselezionato per consentire solo i movimenti. Puoi cambiare i permessi in qualsiasi momento.'
                              : 'Leave unchecked for transactions-only access. You can adjust permissions per collaborator anytime.'}
                          </span>
                        </div>
                      </label>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ) : (
              account &&
              onOpenShare && (
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800">
                  {(() => {
                    const sharedWith = getSharedWithMembers(account, currentUser?.uid);
                    const sharedLabel = formatSharedWithLabel(account, currentUser?.uid, language);
                    const roleText =
                      existingRole === 'owner'
                        ? isIt
                          ? 'Proprietario'
                          : 'Owner'
                        : existingRole === 'manager'
                        ? isIt
                          ? 'Co-gestore'
                          : 'Co-Manager'
                        : isIt
                        ? 'Collaboratore'
                        : 'Collaborator';
                    return (
                      <button
                        type="button"
                        onClick={() => onOpenShare(account)}
                        className="w-full p-3 rounded-2xl border border-zinc-200/90 dark:border-zinc-700/80 bg-zinc-50/70 dark:bg-zinc-800/50 hover:bg-zinc-100/80 dark:hover:bg-zinc-800 transition-colors flex items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {sharedWith.length > 0 ? (
                            <SharedAvatarStack
                              members={sharedWith}
                              size="md"
                              max={3}
                              ringClassName="ring-2 ring-zinc-50 dark:ring-zinc-800"
                            />
                          ) : (
                            <div
                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                account.isShared
                                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400'
                                  : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400'
                              }`}
                            >
                              <Users className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="font-semibold text-xs text-zinc-950 dark:text-white block">
                              {account.isShared
                                ? (isIt ? 'Conto Condiviso e Collaboratori' : 'Shared Account & Collaborators')
                                : (isIt ? 'Condividi Conto' : 'Share Account')}
                            </span>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block truncate">
                              {account.isShared
                                ? sharedWith.length > 0
                                  ? `${sharedLabel} · ${roleText}`
                                  : isIt
                                  ? `${existingMemberCount} ${existingMemberCount === 1 ? 'membro' : 'membri'} · ${roleText}`
                                  : `${existingMemberCount} ${existingMemberCount === 1 ? 'member' : 'members'} · ${roleText}`
                                : (isIt
                                  ? 'Conto privato · Invita un altro utente a collaborare'
                                  : 'Private account · Invite another user to collaborate')}
                            </span>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                          <span>
                            {account.isShared
                              ? (isIt ? 'Gestisci' : 'Manage')
                              : (isIt ? 'Abilita' : 'Enable')}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    );
                  })()}
                </div>
              )
            )}

            {/* Modal Footer */}
            <div className="pt-3 flex items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800 flex-wrap">
              <div className="flex items-center gap-1.5">
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteAllTxs(false);
                      setShowDeleteConfirm(true);
                    }}
                    className="min-h-[40px] py-2 px-3 border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title={t.common.delete}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.common.delete}</span>
                  </button>
                )}
                {isEditing && canManageSettings && account && (
                  <button
                    type="button"
                    onClick={handleArchiveToggle}
                    className="min-h-[40px] py-2 px-2.5 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title={account.isArchived ? t.common.unarchive : t.common.archive}
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>{account.isArchived ? t.common.unarchive : t.common.archive}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="min-h-[40px] py-2 px-3.5 border border-zinc-200 dark:border-zinc-700 rounded-xl text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {canManageSettings ? t.common.cancel : t.common.close}
                </button>
                {canManageSettings && (
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="min-h-[40px] py-2 px-4 bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-50 text-white dark:text-zinc-950 font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : !isEditing && shareOnCreate ? (
                      <Link2 className="w-3.5 h-3.5" />
                    ) : (
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    )}
                    <span>
                      {isSubmitting
                        ? (isIt ? 'Creazione...' : 'Creating...')
                        : isEditing
                        ? (isIt ? 'Salva Modifiche' : 'Save Changes')
                        : shareOnCreate
                        ? (isIt ? 'Crea e Ottieni Link' : 'Create & Get Link')
                        : (isIt ? 'Crea Conto' : 'Create Account')}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </div>
  );
};

export const AccountEditModal: React.FC<AccountEditModalProps> = ({
  isOpen,
  onClose,
  account = null,
  onOpenShare,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-[100]"
      maxWidthClass="sm:max-w-md"
      cardClassName="text-xs"
    >
      <AccountEditContent
        account={account}
        onClose={onClose}
        onOpenShare={onOpenShare}
      />
    </ResponsiveSheet>
  );
};
