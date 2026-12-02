import type { SettingBinding } from './ElementBindingMenu';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ImagePlus, Plus, Trash2, Upload } from 'lucide-react';
import { validCustomTag, voidTags, youtubeId, type ElementCode } from './customElements';
import { supportsDirectHtmlText } from '../shared/htmlElementProperties';
import { EditField } from './fields';
import type { ElementNode } from './model';
import { AssetThumbnail } from './AssetThumbnail';
import { imageName, imageSource, type ImageAsset } from './assets';
import { imageFileTypes } from './imageFile';

type ChangeNode = (change: (item: ElementNode) => void) => void;
type SetAttribute = (name: string, value: string) => void;

function ImageSummary({ src, asset }: { src: string; asset?: ImageAsset }) {
  const [dimensions, setDimensions] = useState('');
  const name = asset?.name || imageName(src);
  return <div className="element-image-summary">
    <AssetThumbnail src={src} onLoad={(width,height) => setDimensions(width + ' × ' + height + ' px')} />
    <div><strong data-control-tip={name}>{name}</strong>
      {dimensions && <small>{dimensions}</small>}
      {asset?.size && <small>{Math.max(1,Math.round(asset.size/1000))} kB</small>}
    </div>
  </div>;
}

export function ImageElementSettings({ node, assets, setAttr, onLibrary, onUpload, sourceBinding, altBinding }: {
  node: ElementNode; assets: ImageAsset[]; setAttr: SetAttribute; onLibrary: () => void; onUpload: (file: File) => Promise<void>;
  sourceBinding?: ReactNode; altBinding?: ReactNode;
}) {
  const src = imageSource(node.attrs.src);
  return <>
    <div className="control-row element-image-row"><span>Imagen</span><div className="element-image-card">
      {sourceBinding}
      {src && <ImageSummary key={src} src={src} asset={assets.find(asset => asset.src === src)} />}
      {!node.bindings?.src && <button type="button" className="button secondary" onClick={onLibrary}>
        <ImagePlus size={13} />{src ? 'Reemplazar imagen…' : 'Elegir de Recursos'}
      </button>}
      <div className="element-image-actions">
        <label className="button secondary file-button"><Upload size={13} />Subir imagen
          <input type="file" accept={imageFileTypes} onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void onUpload(file);
          }} />
        </label>
        {src && !node.bindings?.src && <button type="button" className="icon-button" data-control-tip="Quitar imagen" aria-label="Quitar imagen"
          onClick={() => setAttr('src','')}><Trash2 size={14} /></button>}
      </div>
    </div></div>
    <EditField label="URL de imagen" placeholder="https://…" value={src.startsWith('data:') ? '' : node.attrs.src ?? ''}
      onChange={value => setAttr('src',value)} />
    <EditField label="Texto alternativo" value={node.attrs.alt ?? ''} suffix={altBinding} onChange={value => setAttr('alt',value)} />
  </>;
}

export function CustomElementSettings({ node, onNode }: { node: ElementNode; onNode: ChangeNode }) {
  const [error, setError] = useState('');
  const suggestions = useId();
  const tag = node.customTag || 'div';
  return <div className="element-settings-group">
    <h3>Elemento personalizado</h3>
    <EditField label="Etiqueta HTML" value={tag} list={suggestions} onChange={raw => {
      const next = raw.trim().toLowerCase();
      if (!validCustomTag(next)) { setError('Usa una etiqueta HTML de contenido o un nombre personalizado con guion.'); return; }
      if (voidTags.has(next) && node.hasContent) { setError('Mueve el contenido antes de elegir una etiqueta vacía.'); return; }
      setError(''); onNode(item => { item.customTag = next; });
    }} />
    <datalist id={suggestions}>{['div', 'section', 'article', 'aside', 'figure', 'figcaption', 'span', 'time', 'mi-tarjeta'].map(tag => <option key={tag} value={tag} />)}</datalist>
    {!voidTags.has(tag) && <EditField label="Texto" value={node.customText ?? ''} multiline
      disabledReason={supportsDirectHtmlText(tag) ? undefined : `Escribí el texto en un elemento hijo de <${tag}>.`}
      onChange={next => onNode(item => { if (supportsDirectHtmlText(item.customTag || 'div')) item.customText = next; })} />}
    {error && <p className="element-field-error" role="alert">{error}</p>}
  </div>;
}

export function CodeSettings({ node, onNode }: { node: ElementNode; onNode: ChangeNode }) {
  const [language, setLanguage] = useState<keyof ElementCode>('html');
  const languages = { html: 'HTML', css: 'CSS', js: 'JavaScript' };
  const source = node.code?.[language] ?? '';
  const input = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  useLayoutEffect(() => {
    // Preserve the caret while typing and reflect model changes from undo or redo.
    if (input.current && input.current.value !== source) input.current.value = source;
  }, [language, source]);
  return <div className="element-settings-group">
    <h3>Código embebido</h3>
    <div className="panel-tabs" role="group" aria-label="Lenguaje del bloque">
      {(Object.keys(languages) as (keyof ElementCode)[]).map(key => <button type="button" key={key} className={key === language ? 'active' : ''}
        aria-pressed={key === language} onClick={() => setLanguage(key)}>{languages[key]}</button>)}
    </div>
    <div className="field embed-code-field">
      <label className="field-label" htmlFor={inputId}>Código {languages[language]}</label>
      <span className="field-input"><textarea key={language} ref={input} id={inputId} defaultValue={source} rows={8}
        spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={event => {
          const value = event.currentTarget.value;
          onNode(item => { if (item.code) item.code[language] = value; });
        }} /></span>
    </div>
    <p className="muted-note">Prueba el código en Vista previa. El CSS se aplica a esta página y JavaScript recibe el contenedor del bloque en <code>element</code>.</p>
  </div>;
}

export function SettingCheck({ label, checked, onChange, binding, disabledReason }: {
  label: string; checked: boolean; onChange: (value: boolean) => void; binding?: ReactNode; disabledReason?: string;
}) {
  return <div className="element-check-control"><label className="check-line" data-control-tip={disabledReason}>
    <input type="checkbox" disabled={!!disabledReason} aria-description={disabledReason} checked={checked} onChange={event => onChange(event.target.checked)} />{label}
  </label>{binding}</div>;
}

export function MediaSettings({ node, setAttr, binding }: { node: ElementNode; setAttr: SetAttribute; binding: SettingBinding }) {
  const [error, setError] = useState('');
  if (node.kind === 'youtube') return <div className="element-settings-group">
    <h3>Reproductor de YouTube</h3>
    <EditField label="URL de YouTube" suffix={binding('data-youtube-url','URL de YouTube')} value={node.attrs['data-youtube-url'] ?? ''} placeholder="https://youtu.be/…" onChange={value => {
      const trimmed = value.trim();
      if (trimmed && !youtubeId(trimmed)) { setError('Introduce un enlace de YouTube o el ID de un vídeo.'); return; }
      setError(''); setAttr('data-youtube-url', trimmed);
    }} />
    <EditField label="Título del vídeo" suffix={binding('aria-label','Título del vídeo')} value={node.attrs['aria-label'] ?? ''} onChange={value => setAttr('aria-label', value)} />
    {error && <p role="alert" className="element-field-error">{error}</p>}
  </div>;
  return <div className="element-settings-group">
    <h3>Vídeo</h3>
    <EditField label="URL del vídeo" suffix={binding('video-src','URL del vídeo')} placeholder="https://…/video.mp4" value={node.attrs.src ?? ''} onChange={value => setAttr('src', value)} />
    <EditField label="URL de la portada" suffix={binding('poster','URL de la portada')} placeholder="https://…/portada.jpg" value={node.attrs.poster ?? ''} onChange={value => setAttr('poster', value)} />
    <EditField label="Etiqueta accesible" suffix={binding('aria-label','Etiqueta accesible')} value={node.attrs['aria-label'] ?? ''} onChange={value => setAttr('aria-label', value)} />
    {([['controls','Mostrar controles'], ['muted','Silenciado'], ['loop','Repetir'], ['autoplay','Reproducción automática']] as const).map(([key,label]) =>
      <SettingCheck key={key} label={label} checked={key in node.attrs} binding={binding(key,label)}
        onChange={checked => setAttr(key,checked ? 'true' : '')} />)}
  </div>;
}

export function GoogleMapSettings({ node, setAttr, binding }: { node: ElementNode; setAttr: SetAttribute; binding: SettingBinding }) {
  const [error,setError] = useState('');
  const fields = [
    {key:'data-map-lat',label:'Latitud',min:-90,max:90},
    {key:'data-map-lng',label:'Longitud',min:-180,max:180},
    {key:'data-map-zoom',label:'Zoom del mapa',min:0,max:22},
  ] as const;
  return <div className="element-settings-group">
    <h3>Mapa de Google</h3>
    {fields.map(({key,label,min,max}) => <EditField key={key} label={label} suffix={binding(key,label)} value={node.attrs[key] ?? ''} onChange={input => {
      const value = Number(input.trim().replace(',','.'));
      if (!input.trim() || !Number.isFinite(value) || value < min || value > max || (key==='data-map-zoom' && !Number.isInteger(value))) {
        setError(label+' debe estar entre '+min+' y '+max+'.'); return;
      }
      setError(''); setAttr(key,String(value));
    }} />)}
    <EditField label="Etiqueta accesible del mapa" suffix={binding('aria-label','Etiqueta accesible del mapa')} value={node.attrs['aria-label'] ?? ''} onChange={value => setAttr('aria-label',value)} />
    {error && <p role="alert" className="element-field-error">{error}</p>}
  </div>;
}

export function SelectOptions({ node, onNode }: { node: ElementNode; onNode: ChangeNode }) {
  const options = node.options ?? [];
  return <div className="element-settings-group">
    <div className="element-settings-heading"><h3>Opciones del selector</h3><button type="button" className="icon-button" aria-label="Añadir opción"
      onClick={() => onNode(item => { item.options?.push({ label: 'Opción ' + (options.length + 1), value: 'opcion-' + (options.length + 1) }); })}><Plus size={15} /></button></div>
    {options.map((option, index) => <div className="element-option" key={option.id ?? index}>
      <div className="element-settings-heading"><h4>Opción {index + 1}</h4><button className="icon-button" type="button" aria-label={'Quitar opción ' + (index + 1)}
        onClick={() => onNode(item => { item.options?.splice(index, 1); })}><Trash2 size={13} /></button></div>
      <EditField label="Etiqueta de la opción" value={option.label} onChange={value => onNode(item => { if (item.options) item.options[index].label = value; })} />
      <EditField label="Valor de la opción" value={option.value} onChange={value => onNode(item => { if (item.options) item.options[index].value = value; })} />
    </div>)}
  </div>;
}
