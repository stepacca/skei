import React, { useState, useEffect } from 'react';
import {
  Users,
  Link2,
  Copy,
  Check,
  RefreshCw,
  Shield,
  ShieldCheck,
  UserMinus,
  LogOut,
  Share2,
  X,
  Loader2,
  Ban,
  Landmark,
  AlertCircle,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { useTheme } from '../context/ThemeContext';
import { Account, AccountInvite } from '../types';
import { ResponsiveSheet } from './ResponsiveSheet';
import { MemberAvatar } from './SharedAvatarStack';
import { getIcon } from '../utils/icons';
import { resolveAccountColor } from '../utils/colors';
import {
  buildInviteUrl,
  canManageAccountSettings,
  getAccountRole,
  getSortedSharedMembers,
} from '../utils/accountSharing';

export interface ShareAccountContentProps {
  onClose: () => void;
  account: Account | null;
  hideHeader?: boolean;
}

interface ShareAccountModalProps extends ShareAccountContentProps {
  isOpen: boolean;
}

export const ShareAccountContent: React.FC<ShareAccountContentProps> = ({
  onClose,
  account,
  hideHeader = false,
}) => {
  const { resolvedTheme } = useTheme();
  const {
    accounts,
    currentUser,
    shareAccount,
    getSharedInviteForAccount,
    updateSharedInviteRole,
    regenerateAccountInvite,
    revokeAccountInvite,
    updateSharedMemberRole,
    removeSharedMember,
    leaveSharedAccount,
    language,
  } = useLedger();
  const isIt = language === 'it';

  // Always resolve freshest snapshot from LedgerContext
  const liveAccount = account
    ? accounts.find(a => a.id === account.id) || account
    : null;

  const [invite, setInvite] = useState<AccountInvite | null>(null);
  const [loadingInvite, setLoadingInvite] = useState(false);
  const [shareManagementOnEnable, setShareManagementOnEnable] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'link' | 'code' | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const accountId = liveAccount?.id;
  const isShared = Boolean(liveAccount?.isShared);
  const role = getAccountRole(liveAccount || undefined, currentUser?.uid);
  const isOwner = Boolean(liveAccount && (!liveAccount.isShared || liveAccount.ownerUid === currentUser?.uid));
  const canManageSettings = canManageAccountSettings(liveAccount || undefined, currentUser?.uid);
  const members = getSortedSharedMembers(liveAccount || undefined);

  useEffect(() => {
    setShareManagementOnEnable(false);
    setCopiedField(null);
    setConfirmRemoveUid(null);
    setConfirmLeave(false);
    setErrorMsg(null);
    setBusyAction(null);
  }, [accountId]);

  useEffect(() => {
    if (!accountId || !isShared || !canManageSettings) {
      setInvite(null);
      return;
    }

    let cancelled = false;
    setLoadingInvite(true);
    getSharedInviteForAccount(accountId)
      .then(inv => {
        if (!cancelled) setInvite(inv);
      })
      .catch(() => {
        if (!cancelled) setInvite(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingInvite(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accountId, isShared, canManageSettings, getSharedInviteForAccount]);

  useEffect(() => {
    if (!confirmRemoveUid && !confirmLeave) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setConfirmRemoveUid(null);
        setConfirmLeave(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [confirmRemoveUid, confirmLeave]);

  const handleCopy = async (text: string, field: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField(prev => (prev === field ? null : prev));
      }, 2200);
    } catch {
      setErrorMsg(
        isIt
          ? 'Accesso agli appunti bloccato. Copia manualmente.'
          : 'Clipboard access was blocked. Please copy manually.'
      );
    }
  };

  const handleEnableSharing = async () => {
    if (!liveAccount) return;
    setBusyAction('enable');
    setErrorMsg(null);
    try {
      const defaultRole = shareManagementOnEnable ? 'manager' : 'editor';
      const result = await shareAccount(liveAccount.id, defaultRole);
      if (result?.inviteCode) {
        const fetched = await getSharedInviteForAccount(liveAccount.id);
        setInvite(fetched);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile abilitare la condivisione per questo conto.'
          : 'Could not enable sharing for this account.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleInviteRole = async () => {
    if (!liveAccount || !invite) return;
    const nextRole = invite.defaultRole === 'manager' ? 'editor' : 'manager';
    setBusyAction('toggle-invite-role');
    setErrorMsg(null);
    try {
      await updateSharedInviteRole(liveAccount.id, nextRole);
      setInvite(prev => (prev ? { ...prev, defaultRole: nextRole } : prev));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile aggiornare i permessi dell’invito.'
          : 'Unable to update invite permissions.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegenerateInvite = async (roleOverride?: 'editor' | 'manager') => {
    if (!liveAccount) return;
    setBusyAction('regenerate');
    setErrorMsg(null);
    try {
      const next = await regenerateAccountInvite(
        liveAccount.id,
        roleOverride || invite?.defaultRole || 'editor'
      );
      setInvite(next);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile generare un nuovo link d’invito.'
          : 'Unable to generate a new invite link.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeInvite = async () => {
    if (!liveAccount) return;
    setBusyAction('revoke');
    setErrorMsg(null);
    try {
      await revokeAccountInvite(liveAccount.id);
      setInvite(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile revocare il link d’invito.'
          : 'Unable to revoke invite link.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMemberRole = async (targetUid: string, currentMemberRole: 'owner' | 'manager' | 'editor') => {
    if (!liveAccount || currentMemberRole === 'owner') return;
    const nextRole: 'editor' | 'manager' = currentMemberRole === 'manager' ? 'editor' : 'manager';
    setBusyAction(`role-${targetUid}`);
    setErrorMsg(null);
    try {
      await updateSharedMemberRole(liveAccount.id, targetUid, nextRole);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile aggiornare i permessi del membro.'
          : 'Unable to update member permissions.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveMember = async (targetUid: string) => {
    if (!liveAccount) return;
    setBusyAction(`remove-${targetUid}`);
    setErrorMsg(null);
    try {
      await removeSharedMember(liveAccount.id, targetUid);
      setConfirmRemoveUid(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile rimuovere il collaboratore.'
          : 'Unable to remove collaborator.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleLeaveAccount = async () => {
    if (!liveAccount) return;
    setBusyAction('leave');
    setErrorMsg(null);
    try {
      await leaveSharedAccount(liveAccount.id);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isIt
          ? 'Impossibile lasciare il conto condiviso.'
          : 'Unable to leave shared account.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleNativeShare = async () => {
    if (!invite || !liveAccount || typeof navigator === 'undefined' || !navigator.share) return;
    const url = buildInviteUrl(invite.code);
    try {
      await navigator.share({
        title: isIt ? `Unisciti a "${liveAccount.name}" su Skei` : `Join "${liveAccount.name}" on Skei`,
        text: isIt
          ? `Condividi il conto "${liveAccount.name}" su Skei. Codice invito: ${invite.code}`
          : `Share the "${liveAccount.name}" account on Skei. Invite code: ${invite.code}`,
        url,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  if (!liveAccount) return null;

  const AccIcon = getIcon(liveAccount.icon, Landmark);
  const accColor = resolveAccountColor(liveAccount, resolvedTheme === 'dark');
  const inviteUrl = invite?.isActive ? buildInviteUrl(invite.code) : '';
  const canUseWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className={hideHeader ? 'text-xs space-y-4 min-w-0' : 'p-4 pt-2 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 overflow-y-auto overflow-x-hidden flex-1 min-w-0 space-y-4'}>
      {!hideHeader && (
        <div className="flex items-center justify-between pb-3.5 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
              <AccIcon className="w-4.5 h-4.5" style={{ color: accColor }} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-zinc-950 dark:text-white leading-tight truncate">
                {isIt ? `Condividi "${liveAccount.name}"` : `Share "${liveAccount.name}"`}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {isShared
                  ? isIt
                    ? `Proprietario: ${liveAccount.ownerName || 'Proprietario'} · ${members.length} ${members.length === 1 ? 'membro' : 'membri'}`
                    : `Owner: ${liveAccount.ownerName || 'Owner'} · ${members.length} ${members.length === 1 ? 'member' : 'members'}`
                  : isIt
                  ? 'Invita un altro utente Skei a collaborare'
                  : 'Invite another Skei user to collaborate'}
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

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 flex items-center gap-2 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="flex-1">{errorMsg}</span>
          </div>
        )}

        {/* PRE-SHARE SETUP STATE */}
        {!isShared ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/70 space-y-2">
              <div className="flex items-center gap-2 font-bold text-zinc-950 dark:text-white text-xs">
                <Users className="w-4 h-4 text-zinc-700 dark:text-zinc-300 shrink-0" />
                <span>{isIt ? 'Registro Condiviso in Tempo Reale' : 'Real-time Shared Ledger'}</span>
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                {isIt
                  ? 'Sposta questo conto e i suoi movimenti esistenti in uno spazio condiviso. Chi si unisce con il link o codice d’invito può '
                  : 'Move this account and its existing movements into a shared workspace. Anyone who joins with your invite link or code can '}
                <strong className="text-zinc-950 dark:text-white">
                  {isIt ? 'aggiungere, modificare ed eliminare movimenti' : 'add, edit, and delete transactions'}
                </strong>
                {isIt ? ' in tempo reale.' : ' in real time.'}
              </p>
            </div>

            <label className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-700/80 bg-white dark:bg-zinc-900 flex items-start gap-3 cursor-pointer hover:border-zinc-300 dark:hover:border-zinc-600 transition-colors">
              <input
                type="checkbox"
                checked={shareManagementOnEnable}
                onChange={e => setShareManagementOnEnable(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-zinc-950 focus:ring-zinc-950 cursor-pointer shrink-0"
              />
              <div className="min-w-0 space-y-0.5">
                <span className="font-semibold text-xs text-zinc-950 dark:text-white block">
                  {isIt
                    ? 'Condividi anche impostazioni del conto, verifica saldi e gestione membri'
                    : 'Also share account settings, balance checks & member management'}
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block leading-relaxed">
                  {isIt
                    ? 'Lascia deselezionato per consentire solo i movimenti. Puoi cambiare i permessi per membro in qualsiasi momento.'
                    : 'Leave unchecked for transactions-only access. You can change permissions per member anytime.'}
                </span>
              </div>
            </label>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {isIt ? 'Annulla' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleEnableSharing}
                disabled={busyAction === 'enable'}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'enable' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Link2 className="w-4 h-4" />
                )}
                <span>
                  {busyAction === 'enable'
                    ? isIt ? 'Attivazione...' : 'Enabling Sharing...'
                    : isIt ? 'Attiva Condivisione e Crea Link' : 'Enable Sharing & Create Invite Link'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          /* SHARED MANAGEMENT STATE */
          <div className="space-y-4">
            {/* Current user's permission summary */}
            <div className="flex items-center justify-between px-3 py-2.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/70">
              <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                {canManageSettings ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <Shield className="w-4 h-4 text-zinc-500 shrink-0" />
                )}
                <span>
                  {isIt ? 'Il tuo accesso:' : 'Your access:'}{' '}
                  <strong className="text-zinc-950 dark:text-white">
                    {role === 'owner'
                      ? isIt ? 'Proprietario (Controllo completo)' : 'Owner (Full control)'
                      : role === 'manager'
                      ? isIt ? 'Co-gestore (Movimenti e Impostazioni)' : 'Co-Manager (Transactions & Settings)'
                      : isIt ? 'Collaboratore (Solo movimenti)' : 'Collaborator (Transactions only)'}
                  </strong>
                </span>
              </div>
            </div>

            {/* Invite Link & Code Section (Owners & Co-Managers only) */}
            {canManageSettings && (
              <div className="p-4 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {isIt ? 'Link e Codice d’Invito' : 'Invite Link & Code'}
                  </span>
                  {invite?.isActive && (
                    <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                      {invite.useCount} {isIt ? (invite.useCount === 1 ? 'accesso' : 'accessi') : (invite.useCount === 1 ? 'join' : 'joins')}
                    </span>
                  )}
                </div>

                {loadingInvite ? (
                  <div className="py-4 flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isIt ? 'Caricamento invito...' : 'Loading active invite...'}</span>
                  </div>
                ) : invite && invite.isActive ? (
                  <div className="space-y-3">
                    {/* Invite Code Box */}
                    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold tracking-wider text-zinc-400 dark:text-zinc-500 block">
                          {isIt ? 'Codice Invito' : 'Invite Code'}
                        </span>
                        <span className="font-mono text-base font-bold tracking-wider tabular-nums text-zinc-950 dark:text-white select-all">
                          {invite.code}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(invite.code, 'code')}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          {copiedField === 'code' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedField === 'code' ? (isIt ? 'Copiato' : 'Copied') : (isIt ? 'Codice' : 'Code')}</span>
                        </button>
                      </div>
                    </div>

                    {/* Share Link Row */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(inviteUrl, 'link')}
                        className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-950 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-2xs"
                      >
                        {copiedField === 'link' ? (
                          <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
                        ) : (
                          <Link2 className="w-4 h-4" />
                        )}
                        <span>
                          {copiedField === 'link'
                            ? isIt ? 'Link Invito Copiato' : 'Invite Link Copied'
                            : isIt ? 'Copia Link Invito' : 'Copy Invite Link'}
                        </span>
                      </button>

                      {canUseWebShare && (
                        <button
                          type="button"
                          onClick={handleNativeShare}
                          className="min-h-[42px] px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                          title={isIt ? 'Condividi dal dispositivo' : 'Share via system sheet'}
                        >
                          <Share2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* Co-Management Permission Option */}
                    <label className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={invite.defaultRole === 'manager'}
                        disabled={busyAction === 'toggle-invite-role'}
                        onChange={handleToggleInviteRole}
                        className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-zinc-950 focus:ring-zinc-950 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <span className="font-semibold text-[11.5px] text-zinc-900 dark:text-zinc-100 block">
                          {isIt
                            ? 'Condividi anche impostazioni, verifica saldi e membri'
                            : 'Also share account settings, balance checks & member management'}
                        </span>
                        <span className="text-[10.5px] text-zinc-500 dark:text-zinc-400 block">
                          {isIt
                            ? `I nuovi collaboratori ricevono accesso ${invite.defaultRole === 'manager' ? 'da co-gestore completo' : 'solo movimenti'}.`
                            : `New collaborators joining via this link receive ${invite.defaultRole === 'manager' ? 'full co-manager access' : 'transaction-only access'}.`}
                        </span>
                      </div>
                    </label>

                    {/* Rotate / Revoke */}
                    <div className="flex items-center justify-between pt-1 text-[11px]">
                      <button
                        type="button"
                        disabled={busyAction === 'regenerate'}
                        onClick={() => handleRegenerateInvite()}
                        className="px-2 py-1 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'regenerate' ? 'animate-spin' : ''}`} />
                        <span>{isIt ? 'Nuovo Codice' : 'New Code'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'revoke'}
                        onClick={handleRevokeInvite}
                        className="px-2 py-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{isIt ? 'Revoca Link' : 'Revoke Link'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-dashed border-zinc-200 dark:border-zinc-700 text-center space-y-2.5">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {isIt ? 'Nessun link di invito attivo. I membri esistenti mantengono l’accesso.' : 'No active invite link. Existing members still have access.'}
                    </p>
                    <button
                      type="button"
                      disabled={busyAction === 'regenerate'}
                      onClick={() => handleRegenerateInvite('editor')}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors disabled:opacity-50"
                    >
                      {busyAction === 'regenerate' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5" />
                      )}
                      <span>{isIt ? 'Genera Link Invito' : 'Generate Invite Link'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Members List */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block px-1">
                {isIt ? `Collaboratori (${members.length})` : `Collaborators (${members.length})`}
              </span>

              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
                {members.map(member => {
                  const isSelf = member.uid === currentUser?.uid;
                  const isMemberOwner = member.role === 'owner' || member.uid === liveAccount.ownerUid;
                  const isConfirmingRemove = confirmRemoveUid === member.uid;

                  return (
                    <div
                      key={member.uid}
                      className="p-3 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MemberAvatar
                          member={member}
                          size="lg"
                          ringClassName="ring-1 ring-zinc-200 dark:ring-zinc-700"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-zinc-950 dark:text-white truncate">
                            {member.displayName}
                            {isSelf && (
                              <span className="text-zinc-400 dark:text-zinc-500 font-normal"> ({isIt ? 'Tu' : 'You'})</span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {isMemberOwner
                              ? isIt ? 'Proprietario · Controllo completo' : 'Owner · Full control'
                              : member.role === 'manager'
                              ? isIt ? 'Co-gestore · Movimenti e Impostazioni' : 'Co-Manager · Transactions & Settings'
                              : isIt ? 'Collaboratore · Solo movimenti' : 'Collaborator · Transactions only'}
                          </div>
                        </div>
                      </div>

                      {!isMemberOwner && canManageSettings && !isSelf && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busyAction === `role-${member.uid}`}
                            onClick={() => handleToggleMemberRole(member.uid, member.role)}
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                              member.role === 'manager'
                                ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-transparent'
                                : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700'
                            }`}
                            title={isIt ? 'Cambia permessi impostazioni, saldi e membri' : 'Toggle settings, balance check & member permissions'}
                          >
                            {member.role === 'manager' ? (isIt ? 'Co-gestore' : 'Co-Manager') : (isIt ? 'Solo mov.' : 'Tx Only')}
                          </button>

                          {isConfirmingRemove ? (
                            <button
                              type="button"
                              disabled={busyAction === `remove-${member.uid}`}
                              onClick={() => handleRemoveMember(member.uid)}
                              className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                            >
                              {isIt ? 'Rimuovi?' : 'Remove?'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveUid(member.uid)}
                              className="p-1.5 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                              title={isIt ? 'Rimuovi collaboratore' : 'Remove collaborator'}
                              aria-label={`${isIt ? 'Rimuovi' : 'Remove'} ${member.displayName}`}
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Leave Account for Collaborators */}
            {!isOwner && (
              <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800">
                {confirmLeave ? (
                  <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 space-y-2">
                    <p className="text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                      {isIt ? 'Vuoi abbandonare' : 'Leave'} <strong>{liveAccount.name}</strong>?{' '}
                      {isIt
                        ? 'Non vedrai più questo conto o i suoi movimenti a meno di essere invitato di nuovo.'
                        : 'You will no longer see this account or its movements unless invited again.'}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmLeave(false)}
                        className="flex-1 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-zinc-700 dark:text-zinc-300 cursor-pointer"
                      >
                        {isIt ? 'Annulla' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'leave'}
                        onClick={handleLeaveAccount}
                        className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        {busyAction === 'leave'
                          ? isIt ? 'Uscita...' : 'Leaving...'
                          : isIt ? 'Sì, Abbandona Conto' : 'Yes, Leave Account'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="w-full min-h-[42px] py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{isIt ? 'Abbandona Conto Condiviso' : 'Leave Shared Account'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
  );
};

export const ShareAccountModal: React.FC<ShareAccountModalProps> = ({
  isOpen,
  onClose,
  account,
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
      zIndexClass="z-[110]"
      maxWidthClass="sm:max-w-md"
      cardClassName="text-xs"
    >
      <ShareAccountContent account={account} onClose={onClose} />
    </ResponsiveSheet>
  );
};
