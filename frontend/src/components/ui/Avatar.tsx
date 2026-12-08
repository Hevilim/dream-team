import { useState } from 'react';
import type { UserPublic } from '@/api/types';
import { cn } from '@/lib/cn';
import { avatarColor, displayName, initials } from '@/lib/user';
import { Tooltip } from './Tooltip';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const sizes: Record<AvatarSize, string> = {
  xs: 'size-5 text-[9px]',
  sm: 'size-6 text-[10px]',
  md: 'size-8 text-xs',
  lg: 'size-10 text-sm',
  xl: 'size-16 text-xl',
};

export interface AvatarProps {
  /** Pass a user, or `name` (+ optional `src`). */
  user?: Pick<UserPublic, 'id' | 'username' | 'full_name' | 'avatar_url'> | null;
  name?: string;
  src?: string | null;
  size?: AvatarSize;
  /** Green presence dot. */
  online?: boolean;
  className?: string;
  /** Show the name in a tooltip. */
  title?: boolean;
}

/** User picture, or initials on a stable colour derived from the user id. */
export function Avatar({ user, name, src, size = 'md', online, className, title }: AvatarProps) {
  const label = name ?? displayName(user);
  const image = src ?? user?.avatar_url ?? null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(image) && failedSrc !== image;

  const node = (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none',
        sizes[size],
        className,
      )}
      style={showImage ? undefined : { backgroundColor: avatarColor(user?.id ?? label) }}
      role="img"
      aria-label={label}
    >
      {showImage ? (
        <img
          src={image as string}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(image)}
          className="size-full rounded-full object-cover"
        />
      ) : (
        <span aria-hidden>{initials(label)}</span>
      )}
      {online && (
        <span
          aria-hidden
          className="border-surface bg-success-solid absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2"
        />
      )}
    </span>
  );

  return title ? (
    <Tooltip content={label}>
      {
        <span tabIndex={0} className="inline-flex rounded-full">
          {node}
        </span>
      }
    </Tooltip>
  ) : (
    node
  );
}

export interface AvatarStackProps {
  users: Pick<UserPublic, 'id' | 'username' | 'full_name' | 'avatar_url'>[];
  /** Avatars shown before collapsing into "+N". */
  max?: number;
  size?: AvatarSize;
  className?: string;
}

export function AvatarStack({ users, max = 4, size = 'sm', className }: AvatarStackProps) {
  const shown = users.slice(0, max);
  const rest = users.length - shown.length;
  return (
    <div className={cn('flex items-center', className)}>
      {shown.map((u, i) => (
        <Avatar
          key={u.id}
          user={u}
          size={size}
          className={cn('ring-surface ring-2', i > 0 && '-ml-1.5')}
        />
      ))}
      {rest > 0 && (
        <span
          className={cn(
            'tabular bg-subtle text-muted ring-surface -ml-1.5 inline-flex items-center justify-center rounded-full font-semibold ring-2',
            sizes[size],
          )}
          aria-label={`+${rest}`}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}
