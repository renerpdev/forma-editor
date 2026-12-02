import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { Archive, ArchiveRestore, ArrowLeft, ChevronDown, Copy, ListPlus, Save, Send, Trash2 } from 'lucide-react';
import type { Environment } from '../shared/publishTypes';
import type { ImageAsset } from './assets';
import { lookupCmsRecord, useCmsPublication } from './cmsPublicationClient';
import { invalidEntryField, RecordFields } from './CmsRecordFields';
import { CmsDestination, recordStatusText } from './CmsRecordStatus';
import { controlTip } from './controlTip';
import { ActionItem, DashboardPopover } from './DashboardPopover';
import { lowerSlug, type Collection, type Entry, type Page, type Project } from './model';
import { usePersonalDraft } from './personalDraft';
import { routesFor } from './render';
import { AiRecordDialog } from './AiRecordDialog';
import { environmentLabel } from './publishing';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';

export function duplicateRoute(project: Project) {
  const routes = routesFor(project).map((route) => route.path);
  return new Set(routes).size !== routes.length;
}

export function PanelHeading({ title, children }: { title: string; children: ReactNode }) {
  return <header className="cms-heading"><h2>{title}</h2><div className="cms-actions">{children}</div></header>;
}

export interface CmsDraftHandle { discard: () => void; busy?: () => boolean }
type SaveIntent = 'save' | 'queue' | 'publish';
interface EntryProps {
  draftRef: Ref<CmsDraftHandle>;
  siteId: string;
  visible: boolean;
  recordId: string;
  project: Project;
  collection: Collection;
  entry?: Entry;
  source?: Entry;
  template?: Page;
  assets?: ImageAsset[];
  canPublish: boolean;
  readOnly?: boolean;
  environment: Environment;
  onEnvironment: (next: Environment) => void;
  beforeCmsAction?: () => Promise<void>;
  onSave: (saved: Entry, original?: Entry) => Promise<void>;
  onComplete: () => void;
  onCancel: () => void;
  onDuplicate: (sourceId: string) => void;
  onDirty: (dirty: boolean) => void;
  closeAi?: () => void;
}

function duplicateSlug(collection: Collection, source: Entry) {
  const base = source.slug + '-copia';
  const used = new Set(collection.entries.map(row => row.slug));
  let slug = base;
  for (let suffix = 2; used.has(slug); suffix++) slug = base + '-' + suffix;
  return slug;
}

export function EntryEditor({ draftRef, siteId, visible, recordId, project, collection, entry, source, template, assets, canPublish, readOnly = false,
  environment, onEnvironment, beforeCmsAction, onSave, onCancel, onDuplicate, onComplete, onDirty, closeAi }: EntryProps) {
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [baseline, setBaseline] = useState(entry);
  const [values, setValues] = useState<Record<string, string>>(() => entry?.values ?? { ...source?.values });
  const [slug, setSlug] = useState<string | null>(() => entry?.slug ?? (source ? duplicateSlug(collection, source) : null));
  const [copyNoIndex] = useState(() => source?.noIndex);
  const [error, setError] = useState('');
  const [sending, setSending] = useState('');
  const lock = useRef(false);
  const touched = useRef(false);
  const host = useCmsPublication(siteId, collection, { environment, entryId: recordId, page: 1, pageSize: 1 }, beforeCmsAction, visible);
  const row = host.page?.items.find(item => item.id === recordId);
  const domain = host.domains[environment];
  const destinationLabel = environmentLabel[environment];
  const currentTarget = useRef({ environment, domain });
  currentTarget.current = { environment, domain };
  const title = collection.fields.find(field => field.type === 'text');
  const shownSlug = slug ?? lowerSlug((title && values[title.key]) || '');
  const savedSlug = baseline?.slug ?? '';
  const safeSlug = lowerSlug(shownSlug);
  const name = (title && values[title.key]) || shownSlug || 'Nuevo registro';
  const slugChanged = shownSlug !== savedSlug && safeSlug !== savedSlug;
  const dirty = slugChanged || collection.fields.some(({ key, type }) => {
    const value = values[key] ?? '';
    const saved = baseline?.values[key] ?? '';
    return type === 'switch' ? (value === 'true') !== (saved === 'true') : value !== saved;
  });
  const draftKey = 'entry-' + collection.id + '-' + (entry?.id ?? (source ? 'copy-' + recordId : 'new'));
  const localDraft = usePersonalDraft(draftKey, JSON.stringify(baseline ?? null), { values, slug }, data => {
    touched.current = true;
    setValues(data.values); setSlug(data.slug);
  }, true, !readOnly);
  useImperativeHandle(draftRef, () => ({ discard: localDraft.clear, busy: () => lock.current }));
  useEffect(() => {
    onDirty(dirty);
    if (!dirty && touched.current && !lock.current) { touched.current = false; localDraft.clear(); }
  }, [dirty, values, slug]);
  const busy = !!sending || host.busy;
  const canSend = !readOnly && canPublish && !!domain && !host.localOnly && !host.error && !baseline?.archived && !row?.archived;
  const canManageRecord = !readOnly && !!baseline && !!row && !host.localOnly && !host.loading && !host.error && !busy &&
    (canPublish || (!row.queued && row.publishedAt === null));
  const archived = row?.archived ?? baseline?.archived ?? false;
  const manageHint = !baseline ? 'Guarda el registro para habilitar esta acción.' : host.localOnly ? 'Conéctate para actualizar el registro en todos los destinos.'
    : !row || host.loading || host.error ? 'Espera a que se compruebe el estado del registro.'
      : !canPublish && (row.queued || row.publishedAt !== null) ? 'Se necesitan permisos de publicación para modificar este registro.' : '';
  const publishHint = archived ? 'Desarchiva el registro para publicarlo.' : host.localOnly ? 'Conéctate para publicar o modificar la cola.'
    : !domain ? 'Configura un dominio en Ajustes del sitio → Publicación.' : host.error ? 'Vuelve a consultar el estado de publicación.' : '';
  const queueHint = publishHint || (row?.queued ? 'El registro ya está en la cola de este destino.'
    : (dirty ? 'Guarda el registro y márcalo para la próxima publicación en ' : 'Agrega el registro a la próxima publicación en ') + destinationLabel + '.');
  const publishActionHint = publishHint || (dirty ? 'Guarda y publica este registro en ' : 'Publica este registro en ') + destinationLabel + '.';
  const primary: SaveIntent = baseline && !dirty && canSend ? 'publish' : 'save';
  const saveHint = dirty ? 'Guarda los cambios en el borrador del sitio.' : 'No hay cambios para guardar.';
  function canSubmit(intent: SaveIntent) {
    return !busy && (intent === 'save' ? !readOnly && dirty : canSend);
  }
  function mark() { touched.current = true; localDraft.touch(); setError(''); }
  async function save(intent: SaveIntent) {
    if (lock.current || !canSubmit(intent) || !form.current?.reportValidity()) return;
    if ((title && !values[title.key]?.trim()) || !safeSlug) { setError('Completa el nombre y un slug válido.'); return; }
    const invalid = invalidEntryField(collection.fields, values);
    if (invalid) { setError('Revisa el valor del campo «' + invalid.name + '».'); return; }
    lock.current = true;
    setSending(intent === 'save' ? 'Guardando…' : intent === 'queue' ? 'Agregando a la cola…' : 'Enviando…');
    setError('');
    let persisted = false;
    try {
      if (!baseline || dirty) {
        const saved = { ...(baseline ?? (copyNoIndex ? { noIndex: true } : {})), id: recordId, values, slug: safeSlug };
        await onSave(saved, baseline);
        setSlug(safeSlug); setBaseline(saved);
      }
      persisted = true;
      touched.current = false; localDraft.clear(); onDirty(false);
      if (intent !== 'save') {
        await beforeCmsAction?.();
        const savedRow = await lookupCmsRecord(siteId, collection.id, recordId, environment, domain);
        if (environment !== currentTarget.current.environment || domain !== currentTarget.current.domain)
          throw new Error('Cambió el destino de publicación. Revisa el dominio antes de continuar.');
        await host.act(intent, [savedRow]);
      }
      onComplete();
    } catch (cause) {
      const issue = cause instanceof Error ? cause.message : 'No se pudo completar la operación.';
      setError(persisted && intent !== 'save' ? 'El registro está guardado. ' + issue : issue);
    } finally { lock.current = false; setSending(''); }
  }
  async function manage(action: 'delete' | 'archive' | 'unarchive') {
    if (!row || !canManageRecord || lock.current) return;
    const prompt = action === 'delete' ? '¿Eliminar definitivamente «' + row.name + '» del CMS y de todos sus dominios publicados?'
      : action === 'archive' ? '¿Archivar «' + row.name + '» y retirarlo de todos sus dominios publicados?'
        : '¿Desarchivar «' + row.name + '» y agregarlo a la cola de los dominios donde estaba publicado?';
    if (!window.confirm(prompt + (dirty ? ' Se descartarán los cambios sin guardar.' : ''))) return;
    lock.current = true;
    setSending(action === 'delete' ? 'Eliminando…' : action === 'archive' ? 'Archivando…' : 'Desarchivando…');
    setError('');
    try { await host.act(action, [row]); touched.current = false; localDraft.clear(); onDirty(false); onComplete(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo completar la operación.'); }
    finally { lock.current = false; setSending(''); }
  }
  function submit(event: FormEvent) { event.preventDefault(); void save('save'); }
  const loadingPublication = !archived && !host.localOnly && !host.error && !!baseline && !row && host.loading;
  const publication = archived ? 'Archivado' : host.localOnly || host.error ? 'Sin consultar' : !baseline ? 'Borrador'
    : row ? recordStatusText(row) : 'Sin consultar';
  return <section className="cms-document cms-entry-editor" aria-label={readOnly ? 'Consultar registro' : baseline ? 'Editar registro' : 'Nuevo registro'} aria-busy={busy}>
    <header className="cms-entry-header">
      <div className="cms-entry-heading"><button type="button" className="icon-button" aria-label="Volver a registros" {...controlTip('Vuelve a la tabla de esta colección.')}
        disabled={busy} onClick={onCancel}><ArrowLeft size={15} /></button>
        <h2 data-control-tip={name}>{name}</h2></div>
      <div className="cms-entry-actions">
        {visible && <CmsDestination domains={host.domains} environment={environment} onChange={onEnvironment} busy={busy} />}
        {dirty && <span className="cms-entry-unsaved">Sin guardar</span>}
        {row?.publishedAt != null && row.status !== 'published' && !host.localOnly && <span className="cms-previous-publication"><i className="cms-live-dot" />Publicado</span>}
        {loadingPublication ? <>
          <SettingsLoading>Consultando el estado de publicación…</SettingsLoading>
          <SettingsSkeleton width="8ch" height="10px" />
        </> : <span className={'cms-record-status is-' + (host.localOnly ? 'unknown' : row?.status ?? 'draft')} role="status">{publication}</span>}
        <div className="cms-record-split">
          <button type="button" className="button primary" disabled={!canSubmit(primary)}
            {...controlTip(busy ? 'Espera a que termine la operación.' : primary === 'publish' ? 'Publica la versión guardada en ' + destinationLabel + '.' : saveHint)}
            onClick={() => void save(primary)}>
            {sending || (primary === 'publish' ? 'Publicar ahora' : 'Guardar registro')}
          </button>
          {canPublish && !readOnly && <DashboardPopover role="menu" triggerLabel="Opciones del registro"
            description={dirty ? 'Elige guardar el borrador, agregarlo a la cola o publicarlo ahora.' : 'Elige agregar el registro a la cola o publicarlo ahora.'}
            trigger={<ChevronDown size={13} />}
            triggerClass="button primary cms-split-more" panelClass="sites-menu cms-record-menu" panelLabel="Opciones del registro" alignEnd width={231}>
            {dismiss => <>
              <ActionItem icon={<Save />} disabled={!canSubmit('save')} description={saveHint} onClick={() => { dismiss(); void save('save'); }}>Guardar registro</ActionItem>
              <ActionItem icon={<ListPlus />} disabled={!canSubmit('queue') || !!row?.queued} description={queueHint}
                onClick={() => { dismiss(); void save('queue'); }}>{dirty ? 'Guardar y agregar a la cola' : 'Agregar a la cola'}</ActionItem>
              <ActionItem icon={<Send />} disabled={!canSubmit('publish')} description={publishActionHint}
                onClick={() => { dismiss(); void save('publish'); }}>{dirty ? 'Guardar y publicar ahora' : 'Publicar ahora'}</ActionItem>
            </>}
          </DashboardPopover>}
        </div>
      </div>
    </header>
    {error && <p role="alert" className="cms-record-notice form-error">{error}</p>}
    {host.error && <div className="cms-record-notice error" role="alert"><span>{host.error}</span>
      <button type="button" className="button secondary" disabled={busy || host.loading} {...controlTip('Vuelve a consultar el estado de este registro.')} onClick={host.refresh}>Reintentar</button></div>}
    <form ref={form} id={formId} data-cms-editor className="cms-scroll" onSubmit={submit} noValidate inert={busy || undefined}>
      {localDraft.stale && <button type="button" className="button secondary" onClick={localDraft.recover}>Recuperar mi borrador y revisar los cambios del registro</button>}
      {localDraft.error && <p role="alert">{localDraft.error}</p>}
      <RecordFields fields={collection.fields} groups={collection.fieldGroups} collections={project.collections}
        values={values} slug={shownSlug} base={template?.path} assets={assets}
        onValue={readOnly ? undefined : (key, value) => { mark(); setValues(previous => ({ ...previous, [key]: value })); }}
        onSlug={readOnly ? undefined : value => { mark(); setSlug(value); }} />
    </form>
    <footer className="cms-entry-footer">
      <button type="button" className="button secondary" disabled={!canManageRecord}
        {...controlTip(manageHint || (archived ? 'Devuelve el registro al CMS activo y a la cola de los dominios donde estaba publicado.' : 'Archiva el registro y retíralo de todos sus dominios publicados.'))}
        onClick={() => void manage(archived ? 'unarchive' : 'archive')}>
        {archived ? <><ArchiveRestore size={13} />Desarchivar</> : <><Archive size={13} />Archivar</>}
      </button>
      <button type="button" className="button secondary" aria-label="Eliminar registro" disabled={!canManageRecord}
        {...controlTip(manageHint || 'Elimina definitivamente este registro del CMS y de todos sus dominios publicados.')} onClick={() => void manage('delete')}><Trash2 size={13} />Eliminar</button>
      <button type="button" className="button secondary" disabled={!baseline || busy || readOnly}
        {...controlTip(baseline ? 'Crea un borrador con los campos de este registro y un slug nuevo.' : 'Guarda el registro antes de duplicarlo.')} onClick={() => onDuplicate(recordId)}><Copy size={13} />Duplicar</button>
    </footer>
    {closeAi && visible && !baseline && !readOnly && <AiRecordDialog siteId={siteId} collectionId={collection.id} collectionName={collection.name}
      beforeGenerate={beforeCmsAction} onClose={closeAi} onDraft={generated => {
        const values = Object.fromEntries(collection.fields.flatMap(field =>
          Object.hasOwn(generated, field.key) && typeof generated[field.key] === 'string' ? [[field.key, generated[field.key]]] : []));
        mark();
        setValues(current => ({ ...values, ...current }));
        closeAi();
      }} />}
  </section>;
}
