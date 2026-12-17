import { Account, SharedAccountRole, SharedMemberProfile } from '../types';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates a high-entropy, human-readable invite code (e.g. SK-7K4M-9P2X)
 * that matches Firestore's isValidId regex (^[a-zA-Z0-9_\-]+$).
 */
export function generateInviteCode(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const chars = Array.from(bytes, b => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('');
  return `SK-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

/**
 * Extracts a normalized invite code from either a raw code or a full ?join=... URL.
 */
export function parseInviteCodeFromInput(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';

  // Handle full URL or query string containing ?join=... or &join=...
  try {
    if (trimmed.includes('://') || trimmed.includes('join=')) {
      const url = trimmed.includes('://')
        ? new URL(trimmed)
        : new URL(`https://skei.local/${trimmed.startsWith('?') ? trimmed : `?${trimmed}`}`);
      const joinParam = url.searchParams.get('join');
      if (joinParam) {
        return joinParam.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      }
    }
  } catch {
    // Fall through to raw normalization
  }

  return trimmed.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

/**
 * Builds a shareable invite URL pointing back to the current Skei origin.
 */
export function buildInviteUrl(code: string): string {
  if (typeof window === 'undefined') return `?join=${encodeURIComponent(code)}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', code);
  return url.toString();
}

/**
 * Returns the current user's role on an account ('owner' for personal accounts).
 */
export function getAccountRole(account: Account | undefined, uid?: string | null): SharedAccountRole | null {
  if (!account) return null;
  if (!account.isShared) return 'owner';
  if (!uid) return null;
  if (account.ownerUid === uid) return 'owner';
  const profile = account.memberProfiles?.[uid];
  if (profile?.role) return profile.role;
  if (account.memberUids?.includes(uid)) return 'editor';
  return null;
}

/**
 * True if the user can edit account settings, balance reconciliation, and manage members/invites.
 */
export function canManageAccountSettings(account: Account | undefined, uid?: string | null): boolean {
  const role = getAccountRole(account, uid);
  return role === 'owner' || role === 'manager';
}

/**
 * True if the user can permanently delete the account (personal owner or original shared owner).
 */
export function canDeleteAccount(account: Account | undefined, uid?: string | null): boolean {
  if (!account) return false;
  if (!account.isShared) return true;
  return Boolean(uid && account.ownerUid === uid);
}

/**
 * Returns sorted member profiles for a shared account (owner first, then managers, then editors).
 */
export function getSortedSharedMembers(account: Account | undefined): SharedMemberProfile[] {
  if (!account?.memberProfiles) return [];
  const rank: Record<SharedAccountRole, number> = {
    owner: 0,
    manager: 1,
    editor: 2,
  };
  return Object.values(account.memberProfiles).sort((a, b) => {
    const rDiff = (rank[a.role] ?? 2) - (rank[b.role] ?? 2);
    if (rDiff !== 0) return rDiff;
    return (a.joinedAt || '').localeCompare(b.joinedAt || '');
  });
}

export function getMemberInitials(displayName?: string): string {
  const cleaned = (displayName || '').trim();
  if (!cleaned) return 'U';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function getMemberFirstName(displayName?: string): string {
  const cleaned = (displayName || '').trim();
  if (!cleaned) return 'User';
  return cleaned.split(/\s+/)[0] || cleaned;
}

/**
 * Returns the collaborators an account is shared with (excluding the current user).
 */
export function getSharedWithMembers(
  account: Account | undefined,
  currentUid?: string | null
): SharedMemberProfile[] {
  if (!account?.isShared) return [];
  const sorted = getSortedSharedMembers(account);
  const others = currentUid ? sorted.filter(m => m.uid !== currentUid) : sorted;
  if (others.length > 0) return others;

  // Fallback for legacy/partial records where ownerName exists without owner profile entry
  if (account.ownerUid && account.ownerUid !== currentUid && account.ownerName) {
    return [
      {
        uid: account.ownerUid,
        displayName: account.ownerName,
        role: 'owner',
        joinedAt: account.createdAt || '',
      },
    ];
  }

  return [];
}

/**
 * Concise, human-readable "Shared with ..." label for account metadata subtitles.
 */
export function formatSharedWithLabel(
  account: Account | undefined,
  currentUid?: string | null,
  language: 'en' | 'it' = 'en'
): string {
  if (!account?.isShared) return '';
  const isIt = language === 'it';
  const sharedWith = getSharedWithMembers(account, currentUid);
  if (sharedWith.length === 0) return isIt ? 'Condiviso' : 'Shared';

  const isOwner = Boolean(currentUid && account.ownerUid === currentUid);
  if (sharedWith.length === 1) {
    const personName = getMemberFirstName(sharedWith[0].displayName);
    return isOwner
      ? isIt
        ? `Condiviso con ${personName}`
        : `Shared with ${personName}`
      : isIt
      ? `Condiviso da ${getMemberFirstName(account.ownerName) || personName}`
      : `Shared by ${getMemberFirstName(account.ownerName) || personName}`;
  }

  if (sharedWith.length === 2) {
    const first = getMemberFirstName(sharedWith[0].displayName);
    const second = getMemberFirstName(sharedWith[1].displayName);
    return isIt ? `Condiviso con ${first}, ${second}` : `Shared with ${first}, ${second}`;
  }

  const first = getMemberFirstName(sharedWith[0].displayName);
  return isIt
    ? `Condiviso con ${first} +${sharedWith.length - 1}`
    : `Shared with ${first} +${sharedWith.length - 1}`;
}

export function getSharedWithTooltip(
  account: Account | undefined,
  currentUid?: string | null,
  language: 'en' | 'it' = 'en'
): string {
  const isIt = language === 'it';
  if (!account?.isShared) {
    return isIt ? 'Condividi conto con un altro utente' : 'Share account with another user';
  }
  const sharedWith = getSharedWithMembers(account, currentUid);
  if (sharedWith.length === 0) {
    return isIt ? 'Conto condiviso · Invita collaboratori' : 'Shared account · Invite collaborators';
  }
  const names = sharedWith
    .map(m => m.displayName || (isIt ? 'Collaboratore' : 'Collaborator'))
    .join(', ');
  return isIt
    ? `Condiviso con ${names} · Gestisci condivisione`
    : `Shared with ${names} · Manage sharing`;
}

export const PENDING_JOIN_CODE_STORAGE_KEY = 'skei_pending_join_code_v1';
