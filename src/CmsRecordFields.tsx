import { useId, useRef, type ReactNode } from 'react';
import { Bold, Image, Italic, Link, X } from 'lucide-react';
import { lowerSlug, type Collection, type Field } from './model';
import { ResourceSelect } from './fields';
import { imageSource, type ImageAsset } from './assets';
import { encodeList, entryLabel, listValues } from './cmsValues';
import { controlTip } from './controlTip';
import { safeUrl } from './render';

type FieldGroup = NonNullable<Collection['fieldGroups']>[number];

export function fieldSections(fields: Field[], groups: FieldGroup[] = []) {
  const primary = fields.find(f => f.type === 'text');
  const groupIds = new Set(groups.map(group => group.id));
  const custom = fields.filter(f => f !== primary);
  return [
    { id: '', name: 'Campos personalizados', fields: custom.filter(f => !f.groupId || !groupIds.has(f.groupId)) },
    ...groups.map(group => ({ ...group, fields: custom.filter(f => f.groupId === group.id) })),
  ];
}

function RichInput({ id, value, onChange, required }: { id: string; value: string; onChange?: (value: string) => void; required: boolean }) {
  const editor = useRef<HTMLTextAreaElement>(null);
  function mark(delimiter: string) {
    const el = editor.current;
    if (!el || !onChange) return;
    const start = el.selectionStart, end = el.selectionEnd;
    const selected = value.slice(start, end) || 'texto';
    onChange(value.slice(0, start) + delimiter + selected + delimiter + value.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + delimiter.length, start + delimiter.length + selected.length);
    });
  }
  return <div className="cms-rich-input">
    {onChange && <div role="group" aria-label="Formato del texto">
      <button className="icon-button" type="button" aria-label="Negrita" {...controlTip('Aplica negrita al texto seleccionado.')} onClick={() => mark('**')}><Bold size={14} /></button>
      <button className="icon-button" type="button" aria-label="Cursiva" {...controlTip('Aplica cursiva al texto seleccionado.')} onClick={() => mark('_')}><Italic size={14} /></button>
    </div>}
    <textarea ref={editor} id={id} value={value} rows={3} readOnly={!onChange} tabIndex={onChange ? undefined : -1} required={required} onChange={e => onChange?.(e.target.value)} />
  </div>;
}

function GalleryInput({ id, field, value, assets, onChange, required }: { id: string; field: Field; value: string; assets: ImageAsset[]; onChange?: (value: string) => void; required: boolean }) {
  const urls = listValues(value);
  function update(next: string[]) { onChange?.(encodeList(next.filter(Boolean))); }
  return <div className="cms-gallery-input">
    {[...urls, ''].map((src, index) => <div key={index}>
      <Image size={15} aria-hidden="true" />
      <input id={index === 0 ? id : undefined} aria-label={field.name + ' · imagen ' + (index + 1)} value={/^data:/i.test(src) ? '' : src}
        readOnly={!onChange} tabIndex={onChange ? undefined : -1} required={required && !urls.length && index === 0}
        placeholder={src.startsWith('data:') ? 'Imagen incorporada' : 'URL de la imagen'}
        onChange={e => { const next = [...urls]; next[index] = e.target.value; update(next); }} />
      {src && onChange && <button type="button" className="icon-button" aria-label={'Quitar imagen ' + (index + 1)}
        {...controlTip('Quita esta imagen del campo de galería.')}
        onClick={() => update(urls.filter((_, i) => i !== index))}><X size={14} /></button>}
    </div>)}
    {!!onChange && assets.length > 0 && <ResourceSelect assets={assets} label={field.name + ' · Añadir de Recursos'} onChange={src => update([...urls, src])} />}
  </div>;
}

function RecordField({ field, value, primary, collections, assets, onChange, active }: {
  field: Field; value: string; primary?: boolean; collections: Collection[]; assets: ImageAsset[];
  onChange?: (value: string) => void; active?: boolean;
}) {
  const id = useId();
  const readOnly = !onChange, required = !readOnly && !!(primary || field.required);
  const props = { id, value, readOnly, required, tabIndex: readOnly ? -1 : undefined };
  const embedded = field.type === 'image' && /^data:image\//i.test(value);
  let control: ReactNode;
  switch (field.type) {
    case 'richtext':
      control = <RichInput id={id} value={value} required={required} onChange={onChange} />;
      break;
    case 'longtext':
      control = <textarea {...props} rows={3} onChange={e => onChange?.(e.target.value)} />;
      break;
    case 'images':
      control = <GalleryInput id={id} field={field} value={value} assets={assets} required={required} onChange={onChange} />;
      break;
    case 'switch':
      control = <div className="cms-switch-row"><input id={id} type="checkbox" role="switch" checked={value === 'true'} disabled={readOnly}
        onChange={e => onChange?.(String(e.target.checked))} /><span>{value === 'true' ? 'Sí' : 'No'}</span></div>;
      break;
    case 'option':
      control = <select id={id} value={value} disabled={readOnly} required={required} onChange={e => onChange?.(e.target.value)}>
        <option value="">Selecciona una opción</option>{!readOnly && field.options?.map(option => <option key={option}>{option}</option>)}
      </select>;
      break;
    case 'reference':
    case 'references': {
      const destination = collections.find(c => c.id === field.collectionId);
      const multiple = field.type === 'references';
      control = <select id={id} disabled={readOnly} multiple={multiple} required={required} value={multiple ? listValues(value) : value}
        onChange={e => onChange?.(multiple ? encodeList(Array.from(e.target.selectedOptions, option => option.value)) : e.target.value)}>
        {!multiple && <option value="">{destination?.entries.length ? 'Selecciona un registro' : 'Sin registros disponibles'}</option>}
        {!readOnly && destination?.entries.map(entry => <option key={entry.id} value={entry.id}>{entryLabel(destination, entry)}</option>)}
      </select>;
      break;
    }
    case 'color':
      control = <div className="cms-color-input">
        <input aria-label={'Elegir color para ' + field.name} type="color" value={/^#[\da-f]{6}$/i.test(value) ? value : '#000000'} disabled={readOnly} onChange={e => onChange?.(e.target.value)} />
        <input {...props} placeholder="#RRGGBB" pattern="#[A-Fa-f0-9]{6}" onChange={e => onChange?.(e.target.value)} />
      </div>;
      break;
    default: {
      const types = { email: 'email', phone: 'tel', number: 'number', datetime: 'datetime-local', video: 'url' } as const;
      const type = types[field.type as keyof typeof types] || 'text';
      const hint = { image: 'URL de la imagen', link: 'URL, ruta o ancla', file: 'URL del archivo', video: 'https://…' } as Record<string, string>;
      control = <input {...props} type={type} step={type === 'number' ? 'any' : undefined}
        placeholder={embedded ? 'Imagen incorporada' : readOnly ? undefined : hint[field.type]} value={embedded ? '' : value} required={required && !embedded}
        onChange={e => onChange?.(e.target.value)} />;
    }
  }
  return <div className={'field cms-record-field' + (active ? ' cms-draft-field' : '')}>
    <label className="field-label" htmlFor={id}>{field.name}{(primary || field.required) && <span aria-hidden="true">*</span>}</label>
    {control}
    {field.type === 'image' && onChange && (assets.length > 0 || embedded) &&
      <ResourceSelect assets={assets} source={value} label={field.name + ' · Recursos'} allowClear onChange={onChange} />}
  </div>;
}

export function RecordFields({ fields, groups, collections, values, slug, base, assets = [], activeKey, onValue, onSlug }: {
  fields: Field[]; groups?: FieldGroup[]; collections: Collection[]; values: Record<string, string>; slug: string; base?: string;
  assets?: ImageAsset[]; activeKey?: string; onValue?: (key: string, value: string) => void; onSlug?: (value: string) => void;
}) {
  const primary = fields.find(f => f.type === 'text');
  const control = (f: Field) => <RecordField key={f.key} field={f} value={values[f.key] ?? ''} primary={f === primary}
    collections={collections} assets={assets} active={activeKey === f.key} onChange={onValue && (value => onValue(f.key, value))} />;
  return <>
    <section className="cms-section cms-fields"><h3>Información básica</h3>
      {primary && control(primary)}
      <label className="field"><span className="field-label">Slug <span aria-hidden="true">*</span></span>
        <input value={slug} readOnly={!onValue} tabIndex={onValue ? undefined : -1} required={!!onValue} onChange={e => onSlug?.(e.target.value)} />
      </label>
      {base && <span className="cms-url"><Link size={12} />{base}{lowerSlug(slug) || 'ejemplo'}/</span>}
    </section>
    {fieldSections(fields, groups).filter(group => group.fields.length).map(group =>
      <section key={group.id} className="cms-section cms-fields"><h3>{group.name}</h3>{group.fields.map(control)}</section>)}
  </>;
}

export function invalidEntryField(fields: Field[], values: Record<string, string>) {
  return fields.find(field => {
    const value = values[field.key]?.trim() || '';
    if (!value) return field.required && field.type !== 'switch';
    if (field.type === 'images') {
      const images = listValues(value);
      return (!images.length && field.required) || images.some(src => !imageSource(src));
    }
    if (field.type === 'image') return !imageSource(value);
    if (['file', 'link', 'video'].includes(field.type)) {
      if (!safeUrl(value) || /[\u0000-\u001f]/.test(value)) return true;
      try {
        const url = new URL(value, 'https://forma.invalid');
        return field.type !== 'link' && !/^https?:$/.test(url.protocol);
      } catch { return true; }
    }
    return false;
  });
}
