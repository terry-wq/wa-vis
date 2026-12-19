import React, { useState } from 'react';
import { Users } from 'lucide-react';
import { avatarToneClass, getInitials } from '../utils/formatters';

interface AvatarProps {
  name: string;
  src?: string;
  isGroup?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
};

export const Avatar: React.FC<AvatarProps> = ({
  name,
  src,
  isGroup = false,
  size = 'md',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${SIZE_MAP[size]} rounded-xl object-cover shrink-0 border border-black/5 dark:border-white/10 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${SIZE_MAP[size]} rounded-xl shrink-0 flex items-center justify-center font-semibold tracking-tight ${avatarToneClass(
        name
      )} border border-black/5 dark:border-white/10 ${className}`}
    >
      {isGroup ? <Users className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} /> : getInitials(name)}
    </div>
  );
};
