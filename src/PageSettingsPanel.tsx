import {
  useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type FormEvent, type ReactNode, type Ref,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { isPageWebUrl } from '../shared/pageSettings';
import type { Page, Project } from './model';
import { PageGeneralFields, PageSeoFields, pageFormIssue, usePageForm } from './PageFormFields';
import { pageMetadata, pageRoute } from './render';
import './pageSettingsPanel.css';

export interface PageSettingsPanelHandle { requestClose: () => Promise<boolean> }
interface Props {
  project: Project;
  page: Page;
  onSave: (next: Page) => void | Promise<void>;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  ref?: Ref<PageSettingsPanelHandle>;
}
type Section = 'general' | 'seo' | 'social' | 'code';
interface Issue { field?: string; message: string }

function publicationFields(page: Page) {
  return {
    head: page.customCode?.head ?? '', body: page.customCode?.body ?? '',
    indexable: page.kind !== 'not-found' && !page.noIndex, canonical: page.canonicalUrl ?? '',
    inheritTitle: !page.openGraph?.title, inheritDescription: !page.openGraph?.description,
    ogTitle: page.openGraph?.title ?? '', ogDescription: page.openGraph?.description ?? '', image: page.openGraph?.image ?? '',
  };
}
type Publication = ReturnType<typeof publicationFields>;

function publicationPage(page: Page, fields: Publication) {
  const next = { ...page };
  if (fields.head || fields.body) next.customCode = {
    ...(fields.head ? { head: fields.head } : {}), ...(fields.body ? { body: fields.body } : {}),
  };
  else delete next.customCode;
  if (next.kind === 'template') return next;
  if (!fields.indexable || next.kind === 'not-found') next.noIndex = true;
  else delete next.noIndex;
  const canonical = fields.canonical.trim();
  if (canonical) next.canonicalUrl = canonical;
  else delete next.canonicalUrl;
  const title = fields.inheritTitle ? '' : fields.ogTitle.trim();
  const description = fields.inheritDescription ? '' : fields.ogDescription.trim();
  const image = fields.image.trim();
  if (title || description || image) next.openGraph = {
    ...(title ? { title } : {}), ...(description ? { description } : {}), ...(image ? { image } : {}),
  };
  else delete next.openGraph;
  return next;
}

function SettingsSection({ label, expanded, toggle, children }: { label: string; expanded: boolean; toggle: () => void; children: ReactNode }) {
  const id = useId();
  return <section className="page-settings-section" aria-labelledby={id + '-heading'}>
    <h3 id={id + '-heading'}><button type="button" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
      {label}<ChevronDown size={14} aria-hidden="true" /></button></h3>
    <div className="page-settings-fields" hidden={!expanded} id={id}>{children}</div>
  </section>;
}

function SocialPreview({ title, description, address, image }: { title: string; description: string; address: string; image?: string }) {
  const [source, setSource] = useState('');
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (!image || !isPageWebUrl(image)) { setSource(''); return; }
    const timer = setTimeout(() => { setFailed(''); setSource(image); }, 350);
    return () => clearTimeout(timer);
  }, [image]);
  return <div className="page-preview-block">
    <p className="page-preview-label">Vista previa de Open Graph</p>
    <div className="page-social-preview">
      {source && source === image && failed !== source && <img src={source} referrerPolicy="no-referrer" loading="lazy" alt="" onError={() => setFailed(source)} />}
      <strong>{title}</strong>{description && <p>{description}</p>}{address && <small>{address}</small>}
    </div>
    {source && source === image && failed === source && <p className="page-settings-hint" role="status">No se pudo cargar la imagen de la vista previa.</p>}
  </div>;
}

function DiscardPrompt({ onAnswer }: { onAnswer: (discard: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal(); keep.current?.focus();
    return () => el?.close();
  }, []);
  return <dialog ref={dialog} role="alertdialog" className="modal page-discard-dialog" aria-labelledby={id} aria-describedby={id + '-text'}
    onCancel={event => { event.preventDefault(); onAnswer(false); }}
    onKeyDown={event => { event.stopPropagation(); }}>
    <div className="modal-heading"><h2 id={id}>Descartar cambios</h2></div>
    <div className="modal-body"><p id={id + '-text'}>Hay cambios sin guardar en los ajustes de esta página.</p></div>
    <div className="modal-actions">
      <button type="button" ref={keep} className="button secondary" onClick={() => onAnswer(false)}>Seguir editando</button>
      <button type="button" className="button danger" onClick={() => onAnswer(true)}>Descartar cambios</button>
    </div>
  </dialog>;
}

export function PageSettingsPanel(props: Props) {
  return <SettingsPanel key={props.page.id} {...props} />;
}

function SettingsPanel({ project, page, onSave, onClose, onDirtyChange, ref }: Props) {
  const form = usePageForm(project, page);
  const base = publicationFields(page);
  const [overrides, setOverrides] = useState<Partial<Publication>>({});
  const fields = { ...base, ...overrides };
  const [open, setOpen] = useState<Record<Section, boolean>>({ general: true, seo: true, social: true, code: true });
  const [issue, setIssue] = useState<Issue>();
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const lock = useRef(false);
  const active = useRef(false);
  const closeDecision = useRef<((answer: boolean) => void) | null>(null);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const resumeFocus = useRef(false);
  const dirtyNotification = useRef(onDirtyChange);
  dirtyNotification.current = onDirtyChange;
  const id = useId();
  const dirty = form.dirty || fields.head !== base.head || fields.body !== base.body || (!form.isTemplate && (
    fields.indexable !== base.indexable || fields.canonical !== base.canonical || fields.image !== base.image ||
    (fields.inheritTitle ? '' : fields.ogTitle) !== base.ogTitle ||
    (fields.inheritDescription ? '' : fields.ogDescription) !== base.ogDescription
  ));
  const next = publicationPage(form.build(), fields);
  const { path, collectionId } = next;
  const sample = useMemo(() => {
    const samplePage = { ...page, path, collectionId };
    return pageRoute({ ...project, pages: project.pages.map(p => p.id === page.id ? samplePage : p) }, samplePage);
  }, [project, page, path, collectionId]);
  const previewRoute = { ...sample, page: next };
  const meta = pageMetadata(project, previewRoute);
  const address = meta.canonicalUrl || previewRoute.path;
  const savedName = form.isTemplate ? 'Ajustes de plantilla: ' + page.name : 'Ajustes de página: ' + page.name;

  useLayoutEffect(() => { dirtyNotification.current?.(dirty); }, [dirty]);
  useLayoutEffect(() => {
    if (issue?.field) panel.current?.querySelector<HTMLElement>('[name="' + issue.field + '"]')?.focus();
  }, [issue]);
  useLayoutEffect(() => {
    if (!confirming && resumeFocus.current) {
      resumeFocus.current = false;
      (lastFocus.current ?? heading.current)?.focus({ preventScroll: true });
    }
  }, [confirming]);
  useLayoutEffect(() => {
    active.current = true;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    heading.current?.focus({ preventScroll: true });
    return () => {
      active.current = false;
      closeDecision.current?.(false); closeDecision.current = null;
      dirtyNotification.current?.(false);
      requestAnimationFrame(() => {
        if (!document.querySelector('.app-shell .editor-body') || document.querySelector('#page-settings-panel,dialog[open]')) return;
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body && document.activeElement.isConnected) return;
        const gear = [...document.querySelectorAll<HTMLElement>('[data-page-settings-trigger="' + CSS.escape(page.id) + '"]')]
          .find(element => element.getClientRects().length);
        const target = opener && opener !== document.body && opener.isConnected && opener.getClientRects().length ? opener : gear ?? document.querySelector<HTMLElement>('.page-switcher-trigger');
        target?.focus({ preventScroll: true });
      });
    };
  }, [page.id]);

  const requestClose = useCallback(() => {
    if (lock.current || closeDecision.current) return Promise.resolve(false);
    if (!dirty) { onClose(); return Promise.resolve(true); }
    setConfirming(true);
    return new Promise<boolean>(resolve => { closeDecision.current = resolve; });
  }, [dirty, onClose]);
  useImperativeHandle(ref, () => ({ requestClose }), [requestClose]);

  function answer(discard: boolean) {
    const resolve = closeDecision.current;
    closeDecision.current = null; resumeFocus.current = !discard; setConfirming(false);
    if (discard) { dirtyNotification.current?.(false); onClose(); }
    resolve?.(discard);
  }
  function change<K extends keyof Publication>(key: K, value: Publication[K]) {
    setOverrides(current => {
      const update = { ...current, [key]: value };
      if (value === base[key]) delete update[key];
      return update;
    });
    setIssue(undefined);
  }
  function sectionProps(key: Section) { return { expanded: open[key], toggle: () => setOpen(old => ({ ...old, [key]: !old[key] })) }; }
  function invalid(section: Section, field: string, message: string) {
    setIssue({ field, message }); setOpen(old => ({ ...old, [section]: true }));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (lock.current || confirming || !dirty) return;
    const general = pageFormIssue(project, next);
    if (general) { invalid('general', general.field, general.message); return; }
    if (!form.isTemplate && next.canonicalUrl && !isPageWebUrl(next.canonicalUrl)) {
      invalid('seo', 'canonical', 'Escribe una URL canónica completa con http:// o https://, sin credenciales.'); return;
    }
    if (!form.isTemplate && next.openGraph?.image && !isPageWebUrl(next.openGraph.image)) {
      invalid('social', 'ogImage', 'Escribe una URL de imagen completa con http:// o https://, sin credenciales.'); return;
    }
    lock.current = true; setSaving(true); setIssue(undefined);
    try {
      await onSave(next);
      if (active.current) { dirtyNotification.current?.(false); onClose(); }
    } catch (cause) { if (active.current) setIssue({ message: cause instanceof Error ? cause.message : 'No se pudieron guardar los ajustes de la página.' }); }
    finally { lock.current = false; if (active.current) setSaving(false); }
  }

  return <>
    <aside ref={panel} id="page-settings-panel" className="page-settings-panel" role="dialog" aria-modal="false" aria-labelledby={id + '-title'}
      onFocus={e => { if (e.target instanceof HTMLElement) lastFocus.current = e.target; }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); void requestClose(); }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
          e.preventDefault(); panel.current?.querySelector('form')?.requestSubmit();
        }
      }}>
      <form noValidate onSubmit={save} onChange={() => setIssue(undefined)}>
        <header className="page-settings-top">
          <h2 ref={heading} tabIndex={-1} id={id + '-title'} aria-label={savedName} data-control-tip={savedName}>
            <span className="page-settings-prefix">{form.isTemplate ? 'Ajustes de plantilla: ' : 'Ajustes de página: '}</span>{page.name}
          </h2>
          <div className="page-settings-actions"><button type="button" className="button secondary" disabled={saving} onClick={() => void requestClose()}>Cerrar</button>
            <button type="submit" className="button primary" disabled={saving || !dirty}>{saving ? 'Guardando…' : 'Guardar'}</button></div>
        </header>
        {issue && <p role="alert" id={id + '-error'} className="page-settings-error">{issue.message}</p>}
        <div className="page-settings-scroll" inert={saving || undefined} aria-busy={saving || undefined}>
          <SettingsSection label="General" {...sectionProps('general')}>
            <PageGeneralFields form={form} invalid={issue?.field} errorId={id + '-error'} />
          </SettingsSection>
          {!form.isTemplate && <>
            <SettingsSection label="SEO" {...sectionProps('seo')}>
              <div className="page-preview-block"><p className="page-preview-label">Vista previa del resultado de búsqueda</p>
                <div className="page-search-preview"><strong>{meta.title}</strong>{address && <span>{address}</span>}
                  {meta.description && <p>{meta.description}</p>}</div>
                {previewRoute.entry && <small className="page-settings-hint">Ejemplo con el registro «{previewRoute.entry.slug}».</small>}
              </div>
              <PageSeoFields form={form} />
              <label className="page-check"><input type="checkbox" checked={fields.indexable} disabled={form.utility}
                onChange={e => change('indexable', e.target.checked)} />Permitir indexación</label>
              {form.utility && <p className="page-settings-hint">La página 404 se excluye de los resultados de búsqueda.</p>}
              <label className="field"><span className="field-label">URL canónica</span>
                <input type="url" name="canonical" value={fields.canonical} placeholder="https://" autoCapitalize="none" spellCheck={false}
                  aria-invalid={issue?.field === 'canonical' || undefined} aria-describedby={issue?.field === 'canonical' ? id + '-error' : undefined}
                  onChange={e => change('canonical', e.target.value)} /></label>
            </SettingsSection>
            <SettingsSection label="Open Graph" {...sectionProps('social')}>
              <SocialPreview title={meta.openGraph.title} description={meta.openGraph.description} address={address} image={meta.openGraph.image} />
              <div className="page-inherited-field"><label className="field"><span className="field-label">Título de Open Graph</span>
                <input disabled={fields.inheritTitle} value={fields.inheritTitle ? meta.title : fields.ogTitle} placeholder={meta.title}
                  onChange={e => change('ogTitle', e.target.value)} /></label>
                <label className="page-check"><input type="checkbox" checked={fields.inheritTitle} onChange={e => {
                  if (!e.target.checked && !fields.ogTitle) change('ogTitle', meta.title);
                  change('inheritTitle', e.target.checked);
                }} />Usar el título SEO</label>
              </div>
              <div className="page-inherited-field"><label className="field"><span id={id + '-og-description'} className="field-label">Descripción de Open Graph</span>
                <textarea aria-labelledby={id + '-og-description'} rows={2} disabled={fields.inheritDescription} value={fields.inheritDescription ? meta.description : fields.ogDescription} placeholder={meta.description}
                  onChange={e => change('ogDescription', e.target.value)} /></label>
                <label className="page-check"><input type="checkbox" checked={fields.inheritDescription} onChange={e => {
                  if (!e.target.checked && !fields.ogDescription) change('ogDescription', meta.description);
                  change('inheritDescription', e.target.checked);
                }} />Usar la descripción SEO</label>
              </div>
              <label className="field"><span className="field-label">URL de la imagen de Open Graph</span>
                <input type="url" name="ogImage" value={fields.image} placeholder="https://" autoCapitalize="none" spellCheck={false}
                  aria-invalid={issue?.field === 'ogImage' || undefined} aria-describedby={issue?.field === 'ogImage' ? id + '-error' : undefined}
                  onChange={e => change('image', e.target.value)} /></label>
            </SettingsSection>
          </>}
          <SettingsSection label="Código personalizado" {...sectionProps('code')}>
            <p className="page-settings-hint">{form.isTemplate ? 'Los fragmentos se copian a las páginas que se crean con esta plantilla.' :
              'Los fragmentos HTML se incluyen en esta página al publicarla o exportarla.'} Puedes incluir etiquetas <code>{'<script>'}</code>, <code>{'<style>'}</code> y <code>{'<link>'}</code>.</p>
            {(['head', 'body'] as const).map(location => <label className="field page-code-field" key={location}>
              <span id={id + '-code-' + location} className="field-label">Código antes de <code>{'</' + location + '>'}</code></span>
              <textarea aria-labelledby={id + '-code-' + location} className="page-code-editor" rows={6} wrap="off" spellCheck={false} autoCapitalize="off" autoCorrect="off"
                value={fields[location]} onChange={e => change(location, e.target.value)} /></label>)}
          </SettingsSection>
        </div>
      </form>
    </aside>
    {confirming && <DiscardPrompt onAnswer={answer} />}
  </>;
}
