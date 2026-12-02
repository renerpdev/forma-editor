import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { ImageAsset } from './assets';

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  multiline?: boolean;
  suffix?: ReactNode;
  type?: 'text' | 'url';
  list?: string;
  className?: string;
  ariaLabel?: string;
  disabledReason?: string;
}

export function EditField({ label, value, onChange, placeholder, hint, multiline, suffix, type = 'text', list, className, ariaLabel, disabledReason }: FieldProps) {
  const inputId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { if (disabledReason) setDraft(null); }, [disabledReason]);
  const displayed = disabledReason ? value : draft ?? value;
  const commit = () => {
    if (!disabledReason && draft !== null && draft !== value) onChange(draft);
    setDraft(null);
  };
  const attributes = { id: inputId, 'aria-label': ariaLabel, disabled: !!disabledReason, 'aria-description': disabledReason };
  return <div className={`field${className ? ` ${className}` : ''}`} data-control-tip={disabledReason ?? ariaLabel} data-unavailable={disabledReason ? true : undefined}>
    <label htmlFor={inputId} className="field-label">{label}{hint && <small>{hint}</small>}</label>
    <span className={`field-input${suffix ? ' with-suffix' : ''}`}>
      {multiline
        ? <textarea {...attributes} value={displayed} placeholder={placeholder} rows={3} onChange={(event) => setDraft(event.target.value)} onBlur={commit} />
        : <input {...attributes} type={type} list={list} value={displayed} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)} onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') setDraft(null);
            }} />}
      {suffix}
    </span>
  </div>;
}

export function SelectField({ label, value, onChange, children, indicator, ariaLabel, disabledReason }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  indicator?: ReactNode;
  ariaLabel?: string;
  disabledReason?: string;
}) {
  const id = useId();
  const title = disabledReason ?? ariaLabel;
  const control = <select id={id} aria-label={ariaLabel} disabled={!!disabledReason} aria-description={disabledReason} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>;
  if (indicator) return <div className="field" data-control-tip={disabledReason} data-unavailable={disabledReason ? true : undefined}>
    <label className="field-label" data-control-tip={title} htmlFor={id}>{label}</label>
    <div className="field-input">{control}{indicator}</div>
  </div>;
  return <label className="field" data-control-tip={disabledReason} data-unavailable={disabledReason ? true : undefined}><span className="field-label" data-control-tip={title}>{label}</span>{control}</label>;
}

export function ResourceSelect({ assets, source, label = 'Elegir de Recursos', ariaLabel, allowClear, onChange }: {
  assets: ImageAsset[]; source?: string; label?: string; ariaLabel?: string; allowClear?: boolean; onChange: (src: string) => void;
}) {
  const id = assets.find((asset) => asset.src === source)?.id ?? '';
  return <SelectField label={label} ariaLabel={ariaLabel} value={id} onChange={(key) => {
    if (key === 'clear') onChange('');
    else {
      const asset = assets.find((item) => item.id === key);
      if (asset) onChange(asset.src);
    }
  }}>
    <option value="" disabled>Selecciona una imagen</option>
    {allowClear && source && <option value="clear">Quitar imagen</option>}
    {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
  </SelectField>;
}
