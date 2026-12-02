import { useState } from 'react';

function avatarSource(image?: string | null) {
  if (!image) return undefined;
  if (/^\/api\/account\/avatar\/[\w-]+(?:\?v=[\w-]+)?$/.test(image)) return image;
  try {
    const url = new URL(image);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

export function AccountAvatar({ name, image, className = 'account-avatar' }: { name: string; image?: string | null; className?: string }) {
  const [failed, setFailed] = useState<string>();
  const src = avatarSource(image);
  const parts = name.trim().split(/\s+/);
  const initials = [parts[0], ...(parts.length > 1 ? [parts[parts.length - 1]] : [])]
    .map(part => Array.from(part)[0]).join('').toLocaleUpperCase('es');
  return <span className={'user-avatar ' + className} aria-hidden="true">
    {src && src !== failed ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} /> : initials}
  </span>;
}
