import { useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { aiImageBytes, aiImageRequirements, aiImageTypes } from '../shared/aiGeneration';
import './aiControls.css';
import { controlTip } from './controlTip';

export function AiImageField({ file, onChange, disabled, compact = false, maxBytes = aiImageBytes }: {
  file?: File; onChange: (file?: File) => void; disabled?: boolean; compact?: boolean; maxBytes?: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const label = file ? 'Cambiar imagen' : 'Añadir imagen de referencia';
  const requirements = aiImageRequirements(maxBytes);
  return <div className="ai-reference">
    <input ref={input} type="file" hidden aria-label="Imagen de referencia" accept={aiImageTypes.join(',')} disabled={disabled}
      onChange={event => {
        const selected = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!selected) return;
        if (!aiImageTypes.some(type => type === selected.type) || selected.size > maxBytes) {
          setError('Elige una imagen ' + requirements + '.');
          return;
        }
        setError('');
        onChange(selected);
      }} />
    <div className="ai-reference-actions">
      <button type="button" className={compact ? 'icon-button' : 'button secondary'} disabled={disabled}
        aria-label={label} {...controlTip(compact ? label : undefined)} onClick={() => input.current?.click()}>
        <ImagePlus size={compact ? 17 : 15} />{!compact && label}
      </button>
      {file && <><small data-control-tip={file.name}>{file.name}</small>
        <button type="button" className="icon-button" aria-label="Quitar imagen de referencia" disabled={disabled}
          onClick={() => { onChange(); setError(''); }}><X size={15} /></button></>}
    </div>
    {!compact && !file && !error && <small className="muted-note">{requirements}.</small>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </div>;
}
