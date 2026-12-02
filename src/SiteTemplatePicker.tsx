import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Check, Folder, LoaderCircle, PanelsTopLeft } from 'lucide-react';
import { Modal } from './Dialogs';
import { bindInertNavigation, focusPageFragment } from './inertPageDocument';
import type { Backup } from './workspace';
import { copySiteTemplate, openSiteTemplate, siteTemplates } from './siteTemplates/catalog';
import { whenIdle } from './whenIdle';
import './siteTemplatePicker.css';

type Sample = ReturnType<typeof openSiteTemplate>;

function TemplateFrame({ sample, path, onPage }: { sample: Sample; path: string; onPage: (path: string) => void }) {
  const shopSession = useMemo(() => ({ value: '' }), [sample]);
  const fragment = useRef<{ path: string; id: string }>(undefined);
  const surface = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [rendered, setRendered] = useState<{ sample: Sample; path: string; html?: string }>();
  useLayoutEffect(() => {
    const host = surface.current;
    if (!host) return;
    const measure = () => setSize({ width: host.clientWidth, height: host.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);
  useEffect(() => whenIdle(() => {
    try { setRendered({ sample, path, html: sample.document(path) }); }
    catch { setRendered({ sample, path }); }
  }), [sample, path]);
  const current = rendered?.sample === sample && rendered.path === path ? rendered : undefined;
  const canvasWidth = size.width > 500 ? 1120 : size.width;
  const scale = canvasWidth ? size.width / canvasWidth : 1;
  return <div className={'template-frame' + (current?.html ? '' : ' template-loading')} ref={surface}>
    {current?.html ? canvasWidth > 0 && <iframe title={'Vista previa de ' + sample.template.name} sandbox="allow-same-origin" referrerPolicy="no-referrer"
      srcDoc={current.html} style={{ width: canvasWidth, height: size.height / scale, transform: 'scale(' + scale + ')' }}
      onLoad={event => {
        const frame = event.currentTarget;
        bindInertNavigation(frame, sample.routes.map(route => route.path), (nextPath, id) => {
          fragment.current = id ? { path: nextPath, id } : undefined;
          onPage(nextPath);
        }, shopSession);
        if (fragment.current?.path === path && frame.contentDocument) focusPageFragment(frame.contentDocument, fragment.current.id);
        fragment.current = undefined;
      }} /> :
      <span role="status">{current ? 'Vista previa no disponible' : 'Cargando vista previa…'}</span>}
  </div>;
}

export default function SiteTemplatePicker({ destination, onClose, onCreate }: {
  destination: string; onClose: () => void;
  onCreate: (name: string, backup: Backup, signal: AbortSignal) => Promise<void>;
}) {
  const [template, setTemplate] = useState(siteTemplates[0]);
  const [sample, setSample] = useState<Sample>();
  const [path, setPath] = useState('/');
  const [customName, setCustomName] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController>(null);
  const first = useRef<HTMLInputElement>(null);
  const selectedChoice = useRef<HTMLLabelElement>(null);
  const name = customName ?? template.name;
  const preview = sample?.template === template ? sample : undefined;
  useEffect(() => {
    try { setSample(openSiteTemplate(template)); }
    catch { setSample(undefined); setError('No se pudo cargar la plantilla. Vuelve a elegirla desde el catálogo.'); }
  }, [template]);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  useLayoutEffect(() => {
    const choice = selectedChoice.current, list = choice?.parentElement;
    if (!choice || !list) return;
    const reveal = () => {
      if (list.scrollWidth <= list.clientWidth) return;
      const bounds = list.getBoundingClientRect(), item = choice.getBoundingClientRect();
      if (item.left < bounds.left) list.scrollLeft += item.left - bounds.left - 6;
      else if (item.right > bounds.right) list.scrollLeft += item.right - bounds.right + 6;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [template]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || !preview || !name.trim()) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError('');
    try {
      const backup = await copySiteTemplate(template, name.trim(), controller.signal);
      controller.signal.throwIfAborted();
      await onCreate(name.trim(), backup, controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError ? 'No se pudieron cargar los recursos de la plantilla. Comprueba la conexión y vuelve a intentarlo.' :
        cause instanceof Error ? cause.message : 'No se pudo crear el sitio.');
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }

  return <Modal title="Crear sitio desde una plantilla" className="site-template-picker" initialFocus={first} closeDisabled={busy} onClose={onClose}>
    <div className="template-picker-body">
      <fieldset className="template-list" aria-label="Plantillas disponibles" disabled={busy}>
        {siteTemplates.map((item, index) => <label className="template-choice" key={item.id} ref={item === template ? selectedChoice : undefined}>
          <input ref={index === 0 ? first : undefined} type="radio" name="site-template" checked={template.id === item.id} aria-label={item.name + ' · ' + item.category}
            onChange={() => { setTemplate(item); setPath('/'); setError(''); }} />
          <img src={'/media/plantillas/vista-' + item.id + '.webp'} alt="" loading="lazy" decoding="async" className="template-thumb"
            onError={event => { if (event.currentTarget.getAttribute('src') !== item.cover.src) event.currentTarget.src = item.cover.src; }} />
          <span><strong>{item.name}</strong><small>{item.category}</small></span>
          {item === template && <Check className="template-selected" size={15} aria-hidden="true" />}
        </label>)}
      </fieldset>
      <section className="template-inspect" aria-label="Detalle de la plantilla">
        <div className="template-details">
          <div className="template-info">
            <h3>{template.name}</h3><p>{template.description}</p>
            {preview && <span className="template-format">{preview.pageCount === 1 ? '1 página' : preview.pageCount + ' páginas'}
              {preview.detailCollections.length > 0 ? ' + fichas del CMS de ' + preview.detailCollections.join(', ').toLocaleLowerCase('es')
                : preview.collections.length > 0 && ' · CMS de ' + preview.collections.join(', ').toLocaleLowerCase('es')}</span>}
          </div>
          {preview && preview.routes.length > 1 && <label className="template-page-select"><span><PanelsTopLeft size={13} />Página de muestra</span>
            <select value={path} disabled={busy || !preview} onChange={event => setPath(event.target.value)}>
              {preview?.routes.map(route => <option value={route.path} key={route.path}>
                {route.entry ? route.entry.values.title || route.entry.slug : route.page.name}
              </option>)}
            </select>
          </label>}
        </div>
        {preview ? <TemplateFrame sample={preview} path={path} onPage={setPath} /> :
          <div className="template-frame template-loading" role="status">{error ? 'Vista previa no disponible' : 'Cargando plantilla…'}</div>}
      </section>
    </div>
    <form className="template-create-form" onSubmit={submit}>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="template-create-row">
        <label className="field"><span className="field-label">Nombre del sitio</span>
          <input value={name} maxLength={160} required disabled={busy} onChange={event => setCustomName(event.target.value)} />
        </label>
        <span className="template-destination" data-control-tip={destination}><Folder size={14} />{destination}</span>
        <div className="template-create-actions">
          <button className="button secondary" type="button" disabled={busy} onClick={onClose}>Cancelar</button>
          <button className="button primary" type="submit" disabled={!preview || busy || !name.trim()}>
            {busy && <LoaderCircle className="template-spinner" size={15} />}{busy ? 'Creando sitio…' : 'Crear sitio'}
          </button>
        </div>
      </div>
    </form>
  </Modal>;
}
