import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { SharedMemberProfile } from '../types';
import { getMemberInitials } from '../utils/accountSharing';
import { SPRING_SNAPPY } from '../utils/motion';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'w-4 h-4 text-[7px]',
  sm: 'w-5 h-5 text-[8.5px]',
  md: 'w-6 h-6 text-[9.5px]',
  lg: 'w-8 h-8 text-[11px]',
};

const STACK_OVERLAP_CLASSES: Record<AvatarSize, string> = {
  xs: '-space-x-1.5',
  sm: '-space-x-1.5',
  md: '-space-x-2',
  lg: '-space-x-2.5',
};

const FALLBACK_PALETTE = [
  'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-800 dark:text-indigo-200',
  'bg-sky-100 dark:bg-sky-950/80 text-sky-800 dark:text-sky-200',
  'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200',
  'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-200',
  'bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-100',
];

function getFallbackColorClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length];
}

interface MemberAvatarProps {
  member: Pick<SharedMemberProfile, 'uid' | 'displayName' | 'photoURL'>;
  size?: AvatarSize;
  ringClassName?: string;
  className?: string;
  title?: string;
}

export const MemberAvatar: React.FC<MemberAvatarProps> = ({
  member,
  size = 'sm',
  ringClassName = 'ring-2 ring-white dark:ring-zinc-900',
  className = '',
  title,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [member.photoURL]);

  const showImg = Boolean(member.photoURL && !imgFailed);
  const initials = getMemberInitials(member.displayName);
  const fallbackPalette = getFallbackColorClass(member.uid || member.displayName || 'user');
  const label = title || member.displayName || 'Collaborator';

  return (
    <span
      title={label}
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 aspect-square select-none ${
        SIZE_CLASSES[size]
      } ${ringClassName} ${!showImg ? `${fallbackPalette} font-bold tracking-tight` : 'bg-zinc-100 dark:bg-zinc-800'} ${className}`}
    >
      {showImg ? (
        <img
          src={member.photoURL}
          alt={label}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover aspect-square block"
        />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </span>
  );
};

interface SharedAvatarStackProps {
  members: SharedMemberProfile[];
  max?: number;
  size?: AvatarSize;
  ringClassName?: string;
  className?: string;
}

export const SharedAvatarStack: React.FC<SharedAvatarStackProps> = ({
  members,
  max = 3,
  size = 'sm',
  ringClassName = 'ring-2 ring-white dark:ring-zinc-900',
  className = '',
}) => {
  if (members.length === 0) return null;

  const visibleMembers = members.slice(0, max);
  const overflowCount = Math.max(0, members.length - visibleMembers.length);

  return (
    <span
      className={`inline-flex items-center ${STACK_OVERLAP_CLASSES[size]} shrink-0 ${className}`}
    >
      <AnimatePresence initial={false} mode="popLayout">
        {visibleMembers.map((member, idx) => (
          <motion.span
            key={member.uid}
            layout="position"
            initial={{ opacity: 0, scale: 0.72 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.72 }}
            transition={SPRING_SNAPPY}
            style={{ zIndex: visibleMembers.length - idx }}
            className="inline-flex shrink-0"
          >
            <MemberAvatar
              member={member}
              size={size}
              ringClassName={ringClassName}
            />
          </motion.span>
        ))}

        {overflowCount > 0 && (
          <motion.span
            key="avatar-overflow"
            layout="position"
            initial={{ opacity: 0, scale: 0.72 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.72 }}
            transition={SPRING_SNAPPY}
            style={{ zIndex: 0 }}
            title={`+${overflowCount} more ${overflowCount === 1 ? 'collaborator' : 'collaborators'}`}
            className={`relative inline-flex items-center justify-center rounded-full shrink-0 aspect-square font-mono font-bold tabular-nums bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 select-none ${SIZE_CLASSES[size]} ${ringClassName}`}
          >
            +{overflowCount}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
};
