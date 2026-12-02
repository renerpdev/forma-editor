import { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

export function AssetThumbnail({ src, onLoad }: { src: string; onLoad?: (width: number, height: number) => void }) {
  const [failed, setFailed] = useState('');
  return <span className="asset-thumbnail">{!src || failed === src ? <ImageIcon size={21} strokeWidth={1.4} aria-label="Vista previa no disponible" />
    : <img src={src} alt="" loading="lazy" decoding="async" draggable={false} referrerPolicy="no-referrer"
      onLoad={event => onLoad?.(event.currentTarget.naturalWidth,event.currentTarget.naturalHeight)} onError={() => setFailed(src)} />}</span>;
}
