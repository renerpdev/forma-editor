import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { canonicalBaseUrl, defaultSiteSeo, seoTextError, seoTextLimit, siteSeoError, type SiteSeoSettings } from '../shared/siteSeo';
import { SettingsSkeleton } from './SettingsSkeleton';
import './siteSeo.css';

const groups = {
  indexing: { title: 'Indexación', keys: ['indexStaging', 'robotsText', 'allowIndexing', 'allowAiTraining', 'linkSitemap'] },
  sitemap: { title: 'Sitemap', keys: ['generateSitemap', 'sitemapUsesCanonical'] },
  verification: { title: 'Verificación de Google', keys: ['googleVerification'] },
  canonical: { title: 'URL canónica global', keys: ['canonicalBase'] },
  llms: { title: 'llms.txt', keys: ['llmsText'] },
} as const;
type Group = keyof typeof groups;
type Key = keyof SiteSeoSettings;

function Toggle({ checked, disabled, onChange, children }: {
  checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; children: ReactNode;
}) {
  return <label className="seo-switch-label">
    <input className="forma-switch" type="checkbox" role="switch" checked={checked} disabled={disabled}
      onChange={event => onChange(event.target.checked)} />
    <span>{children}</span>
  </label>;
}

interface Props {
  value?: SiteSeoSettings; busy: boolean; loading?: boolean;
  onSave: (settings: SiteSeoSettings) => Promise<void>; onDirtyChange: (dirty: boolean) => void;
}

export function SiteSeoPanel({ value, busy, loading = false, onSave, onDirtyChange }: Props) {
  const id = useId();
  const [edits, setEdits] = useState<SiteSeoSettings>({});
  const [feedback, setFeedback] = useState<{ group: Group; text: string; error?: boolean }>();
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const saved = { ...defaultSiteSeo, ...value }, draft = { ...saved, ...edits };
  const dirty = (Object.keys(edits) as Key[]).some(key => draft[key] !== saved[key]);
  const locked = busy || loading || reading;
  useEffect(() => { onDirtyChange(dirty || reading); }, [dirty, reading, onDirtyChange]);

  function change<K extends Key>(key: K, next: typeof defaultSiteSeo[K]) {
    setEdits(previous => ({ ...previous, [key]: next }));
    setFeedback(undefined);
  }
  async function save(group: Group) {
    if (saving.current || locked) return;
    const keys: readonly Key[] = groups[group].keys;
    const next = { ...saved, ...Object.fromEntries(keys.map(key => [key, draft[key]])) };
    next.googleVerification = next.googleVerification.trim();
    next.canonicalBase = next.canonicalBase.trim();
    const error = siteSeoError(next);
    if (error) { setFeedback({ group, text: error, error: true }); return; }
    next.canonicalBase = canonicalBaseUrl(next.canonicalBase);
    const settings = Object.fromEntries((Object.keys(next) as Key[]).filter(key => next[key] !== defaultSiteSeo[key]).map(key => [key, next[key]]));
    saving.current = true;
    try {
      await onSave(settings);
      setEdits(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => !keys.includes(key as Key))));
      setFeedback({ group, text: 'Cambios guardados.' });
    } catch (cause) { setFeedback({ group, text: cause instanceof Error ? cause.message : 'No se pudieron guardar los ajustes SEO.', error: true }); }
    finally { saving.current = false; }
  }
  async function readFile(file?: File) {
    if (!file || locked) return;
    setReading(true);
    try {
      if (file.size > seoTextLimit) throw new Error('El archivo supera el límite de 128 KiB.');
      if (!/\.(?:txt|md)$/i.test(file.name)) throw new Error('Elegí un archivo de texto .txt o .md.');
      const contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      const error = seoTextError(contents);
      if (error || !contents.trim()) throw new Error(error || 'El archivo está vacío.');
      change('llmsText', contents);
    } catch (cause) {
      setFeedback({ group: 'llms', text: cause instanceof Error && !(cause instanceof TypeError)
        ? cause.message : 'El archivo debe contener texto UTF-8.', error: true });
    } finally { setReading(false); }
  }
  function section(group: Group, content: ReactNode) {
    const { title, keys } = groups[group];
    const label = id + '-section-' + group;
    return <form className="seo-section" aria-labelledby={label} onSubmit={event => { event.preventDefault(); void save(group); }}>
      <div className="site-settings-section-title"><h3 id={label}>{title}</h3>
        <button type="submit" className="button secondary" aria-label={'Guardar ' + title}
          disabled={locked || !keys.some(key => draft[key] !== saved[key])}>Guardar</button>
      </div>
      <fieldset disabled={locked}>{content}</fieldset>
      {feedback?.group === group && <p className={feedback.error ? 'form-error' : 'account-success'}
        role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
    </form>;
  }

  return <section className="site-seo" aria-labelledby={id + '-title'} aria-busy={loading || undefined}>
    <header className="seo-intro"><h2 id={id + '-title'}>Optimización para buscadores</h2>
      <p>Los títulos, las descripciones y Open Graph se editan en cada página. Publicá el diseño del sitio para aplicar estos ajustes globales.</p>
    </header>
    {section('indexing', <>
      <div className="seo-row"><div>
        <Toggle checked={draft.allowIndexing && draft.indexStaging} disabled={!draft.allowIndexing} onChange={next => change('indexStaging', next)}>Permitir indexación en Staging</Toggle>
      </div><p>Controla si los buscadores pueden indexar el dominio de pruebas.</p></div>
      <div className="seo-row"><label className="field account-field" htmlFor={id+'-robots'}><span className="field-label">robots.txt</span>
        <textarea id={id+'-robots'} aria-describedby={id+'-robots-help'} spellCheck={false} value={draft.robotsText}
          onChange={event => change('robotsText', event.target.value)} placeholder={loading ? 'Cargando…' : 'User-agent: *\nDisallow: /interno/'} />
      </label><p id={id+'-robots-help'}>Reglas personalizadas para los rastreadores. Los bloqueos que actives aquí tienen prioridad. Hasta 128 KiB.</p></div>
      <div className="seo-row"><div className="seo-toggles">
        <span className="field-label">Controles de rastreo</span>
        <Toggle checked={draft.allowIndexing} onChange={next => change('allowIndexing', next)}>Permitir rastreo e indexación del sitio</Toggle>
        <Toggle checked={draft.allowIndexing && draft.allowAiTraining} disabled={!draft.allowIndexing} onChange={next => change('allowAiTraining', next)}>Permitir bots de entrenamiento de IA</Toggle>
      </div><p>Al desactivar el rastreo del sitio, Forma publica un bloqueo general y marca las páginas con <code>noindex</code>. El control de IA aplica a GPTBot, ClaudeBot y Google-Extended.</p></div>
      <Toggle checked={draft.generateSitemap && draft.linkSitemap} disabled={!draft.generateSitemap} onChange={next => change('linkSitemap', next)}>Añadir automáticamente el sitemap a robots.txt</Toggle>
    </>)}
    {section('sitemap', <div className="seo-row"><div className="seo-toggles">
      <Toggle checked={draft.generateSitemap} onChange={next => change('generateSitemap', next)}>Generar sitemap.xml automáticamente</Toggle>
      <Toggle checked={draft.generateSitemap && draft.sitemapUsesCanonical} disabled={!draft.generateSitemap} onChange={next => change('sitemapUsesCanonical', next)}>Usar la URL canónica global como base del sitemap</Toggle>
    </div><p>Al publicar se incluyen las páginas y entradas del CMS que admiten indexación. La dirección de cada entrada usa el dominio del destino o la base canónica que elijas.</p></div>)}
    {section('verification', <div className="seo-row"><label className="field account-field" htmlFor={id+'-google'}>
      <span className="field-label">ID de verificación de Google</span>
      <input id={id+'-google'} autoCapitalize="none" spellCheck={false} value={draft.googleVerification} placeholder={loading ? 'Cargando…' : undefined}
        onChange={event => change('googleVerification', event.target.value)} aria-describedby={id+'-google-help'} />
    </label><p id={id+'-google-help'}>Pegá el valor de <code>content</code> de la etiqueta HTML. Publicá la portada en Producción y completá la verificación en <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer">Google Search Console</a>.</p></div>)}
    {section('canonical', <div className="seo-row"><label className="field account-field" htmlFor={id+'-canonical'}>
      <span className="field-label">URL base canónica</span>
      <input id={id+'-canonical'} type="text" inputMode="url" autoCapitalize="none" spellCheck={false} placeholder={loading ? 'Cargando…' : 'https://ejemplo.com'}
        aria-describedby={id+'-canonical-help'} value={draft.canonicalBase} onChange={event => change('canonicalBase', event.target.value)} />
    </label><p id={id+'-canonical-help'}>Forma añade la ruta de cada página a esta URL. La canónica definida en una página tiene prioridad.</p></div>)}
    {section('llms', <div className="seo-row"><div className="seo-upload">
      <input hidden type="file" ref={fileInput} aria-label="Archivo llms.txt" accept=".txt,.md,text/plain,text/markdown"
        onChange={event => { void readFile(event.target.files?.[0]); event.target.value = ''; }} />
      {loading ? <SettingsSkeleton width="9ch" /> : draft.llmsText && <span className="seo-filename"><FileText size={15} aria-hidden="true" />llms.txt</span>}
      <button type="button" className="button secondary" onClick={() => fileInput.current?.click()}><Upload size={14} />
        {reading ? 'Leyendo…' : draft.llmsText ? 'Reemplazar archivo' : 'Subir archivo'}</button>
      {draft.llmsText && <button type="button" className="icon-button" aria-label="Quitar llms.txt" data-control-tip="Quitar llms.txt"
        onClick={() => change('llmsText', '')}><X size={15} /></button>}
    </div><p>Subí una guía con enlaces y contenido para asistentes de IA. Forma la publicará en <code>/llms.txt</code>. Texto UTF-8, hasta 128 KiB.</p></div>)}
  </section>;
}
