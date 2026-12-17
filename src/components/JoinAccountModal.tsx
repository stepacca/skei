import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Link2,
  Check,
  X,
  Loader2,
  AlertCircle,
  Landmark,
  ShieldCheck,
  Shield,
  ArrowRight,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { AccountInvite } from '../types';
import { ResponsiveSheet } from './ResponsiveSheet';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import { parseInviteCodeFromInput } from '../utils/accountSharing';
import { getLocalizedAccountTypeLabel } from '../utils/i18n';

export interface JoinAccountContentProps {
  onClose: () => void;
  initialCode?: string;
  onJoined?: (accountId?: string) => void;
  hideHeader?: boolean;
}

export const JoinAccountContent: React.FC<JoinAccountContentProps> = ({
  onClose,
  initialCode = '',
  onJoined,
  hideHeader = false,
}) => {
  const { resolvedTheme } = useTheme();
  const { lookupAccountInvite, joinSharedAccount, language } = useLedger();
  const isIt = language === 'it';

  const [inputCode, setInputCode] = useState(initialCode);
  const [lookingUp, setLookingUp] = useState(false);
  const [joining, setJoining] = useState(false);
  const [previewInvite, setPreviewInvite] = useState<AccountInvite | null>(null);
  const [alreadyMember, setAlreadyMember] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runLookup = useCallback(
    async (raw: string) => {
      const normalized = parseInviteCodeFromInput(raw);
      if (!normalized) {
        setPreviewInvite(null);
        setAlreadyMember(false);
        setErrorMsg(
          isIt
            ? 'Incolla un link d’invito o inserisci un codice (es. SK-XXXX-XXXX).'
            : 'Paste an invite link or enter an invite code (e.g. SK-XXXX-XXXX).'
        );
        return;
      }

      setLookingUp(true);
      setErrorMsg(null);
      setAlreadyMember(false);

      try {
        const res = await lookupAccountInvite(normalized);
        if (res.invite) {
          setPreviewInvite(res.invite);
          setAlreadyMember(Boolean(res.alreadyMember));
          setErrorMsg(res.error || null);
        } else {
          setPreviewInvite(null);
          setErrorMsg(
            res.error ||
              (isIt ? 'Invito non trovato o non più attivo.' : 'Invite not found or no longer active.')
          );
        }
      } catch (err) {
        setPreviewInvite(null);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isIt
            ? 'Impossibile cercare l’invito.'
            : 'Unable to look up invite.'
        );
      } finally {
        setLookingUp(false);
      }
    },
    [lookupAccountInvite, isIt]
  );

  useEffect(() => {
    const trimmed = (initialCode || '').trim();
    setInputCode(trimmed);
    setErrorMsg(null);
    setPreviewInvite(null);
    setAlreadyMember(false);
    setJoining(false);

    if (trimmed) {
      runLookup(trimmed);
    }
  }, [initialCode, runLookup]);

  const handleJoin = async () => {
    const codeToJoin = previewInvite?.code || parseInviteCodeFromInput(inputCode);
    if (!codeToJoin) return;

    setJoining(true);
    setErrorMsg(null);
    try {
      const res = await joinSharedAccount(codeToJoin);
      if (res.success) {
        onJoined?.(res.accountId);
        onClose();
      } else {
        setErrorMsg(
          res.error ||
            (isIt ? 'Impossibile unirsi a questo conto condiviso.' : 'Could not join this shared account.')
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile unirsi a questo conto condiviso.'
          : 'Could not join this shared account.'
      );
    } finally {
      setJoining(false);
    }
  };

  const normalizedInput = parseInviteCodeFromInput(inputCode);
  const AccIcon = previewInvite ? getIcon(previewInvite.accountIcon, Landmark) : Landmark;
  const accColor = previewInvite
    ? resolveAccountColor(
        {
          name: previewInvite.accountName,
          type: previewInvite.accountType,
          icon: previewInvite.accountIcon,
          color: previewInvite.accountColor,
        },
        resolvedTheme === 'dark'
      )
    : undefined;

  return (
    <div className="space-y-4 text-xs min-w-0">
      {!hideHeader && (
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 flex items-center justify-center shadow-xs shrink-0">
              <Users className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                {isIt ? 'Unisciti a Conto Condiviso' : 'Join Shared Account'}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {isIt
                  ? 'Incolla un link o codice d’invito condiviso da un altro utente Skei'
                  : 'Paste an invite link or code shared by another Skei user'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label={isIt ? 'Chiudi' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Invite Code / Link Input */}
      <form
        onSubmit={e => {
          e.preventDefault();
          runLookup(inputCode);
        }}
        className="space-y-2"
      >
        <label className="block font-semibold text-zinc-700 dark:text-zinc-300">
          {isIt ? 'Link o Codice Invito' : 'Invite Link or Code'}
        </label>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Link2 className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={inputCode}
              onChange={e => {
                setInputCode(e.target.value);
                if (previewInvite) setPreviewInvite(null);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={isIt ? 'SK-XXXX-XXXX o https://...' : 'SK-XXXX-XXXX or https://...'}
              autoFocus={!initialCode}
              className="w-full min-h-[44px] pl-9 pr-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-300"
            />
          </div>
          <button
            type="submit"
            disabled={!normalizedInput || lookingUp}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-semibold text-xs shrink-0 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
          >
            {lookingUp ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <span>{isIt ? 'Anteprima' : 'Preview'}</span>
            )}
          </button>
        </div>
      </form>

      {/* Loading Lookup */}
      {lookingUp && !previewInvite && (
        <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-center gap-2 text-xs text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isIt ? 'Verifica dettagli invito...' : 'Checking invite details...'}</span>
        </div>
      )}

      {/* Error */}
      {errorMsg && (
        <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 flex items-center gap-2 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{errorMsg}</span>
        </div>
      )}

      {/* Preview Card */}
      {previewInvite && (
        <div className="p-4 rounded-2xl border border-zinc-200/90 dark:border-zinc-700/80 bg-zinc-50/70 dark:bg-zinc-800/50 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-700 flex items-center justify-center shrink-0">
              <AccIcon className="w-5 h-5" style={{ color: accColor }} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-sm text-zinc-950 dark:text-white truncate">
                {previewInvite.accountName}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                <span>{getLocalizedAccountTypeLabel(previewInvite.accountType, language)}</span>
                <span> · </span>
                <span className="font-mono">{previewInvite.currency}</span>
                <span> · </span>
                <span>{isIt ? `Condiviso da ${previewInvite.ownerName}` : `Shared by ${previewInvite.ownerName}`}</span>
              </div>
            </div>
          </div>

          <div className="pt-2.5 border-t border-zinc-200/70 dark:border-zinc-700/70 flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-300">
            {previewInvite.defaultRole === 'manager' ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Shield className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">
              {previewInvite.defaultRole === 'manager'
                ? isIt
                  ? 'Accesso da co-gestore: aggiungi, modifica ed elimina movimenti, oltre a impostazioni, verifiche saldo e membri.'
                  : 'Full co-management access: add, edit, and delete transactions, plus edit account settings, balance checks, and members.'
                : isIt
                ? 'Accesso collaboratore: aggiungi, modifica ed elimina movimenti su questo conto.'
                : 'Collaborator access: add, edit, and delete transactions on this account.'}
            </span>
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          {isIt ? 'Annulla' : 'Cancel'}
        </button>

        {alreadyMember ? (
          <button
            type="button"
            onClick={() => {
              onJoined?.(previewInvite?.accountId);
              onClose();
            }}
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Check className="w-4 h-4" />
            <span>{isIt ? 'Già Membro · Apri Conto' : 'Already Joined · Open Account'}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!previewInvite || joining || lookingUp}
            onClick={handleJoin}
            className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-45 text-white dark:text-zinc-950 font-semibold shadow-xs flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            {joining ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ArrowRight className="w-4 h-4" />
            )}
            <span>
              {joining
                ? isIt ? 'Accesso...' : 'Joining...'
                : isIt ? 'Unisciti al Conto' : 'Join Shared Account'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};

interface JoinAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCode?: string;
  onJoined?: (accountId?: string) => void;
}

export const JoinAccountModal: React.FC<JoinAccountModalProps> = ({
  isOpen,
  onClose,
  initialCode = '',
  onJoined,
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
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-[110]"
      maxWidthClass="sm:max-w-md"
      cardClassName="text-xs"
    >
      <div className="p-4 pt-2 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 overflow-y-auto overflow-x-hidden flex-1 min-w-0">
        {isOpen && (
          <JoinAccountContent
            initialCode={initialCode}
            onJoined={onJoined}
            onClose={onClose}
          />
        )}
      </div>
    </ResponsiveSheet>
  );
};
