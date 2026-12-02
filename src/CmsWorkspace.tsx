import { readPersonal, savePersonal } from './personalDraft';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import { ChevronRight, Database, Plus, Settings } from 'lucide-react';
import { EntryEditor, duplicateRoute, type CmsDraftHandle } from './CmsForms';
import { CollectionEditor, type CollectionDefinition } from './CmsCollectionEditor';
import { CmsRecords, initialCmsRecordsQuery } from './CmsRecords';
import { CmsRecordSidebar } from './CmsRecordSidebar';
import { CmsSearch, countRecords } from './CmsRecordStatus';
import { controlTip } from './controlTip';
import { id, type Entry, type Page, type Project } from './model';
import type { Environment } from '../shared/publishTypes';
import type { ImageAsset } from './assets';
import { cloudUser, subscribeCloudUser } from './cloudClient';
import { useCmsCollectionPrefetch } from './cmsPublicationClient';
import { whenIdle } from './whenIdle';
import './cmsEntryEditor.css';

type Screen =
  | { type: 'records'; collectionId?: string }
  | { type: 'settings'; collectionId?: string }
  | { type: 'record'; collectionId: string; entryId?: string; newId?: string; duplicateOf?: string };

export interface CmsNavigation {
  configureCollection: (collectionId?: string) => void;
  hasDraft: () => boolean;
  isEditingRecord: () => boolean;
  confirmLeave: () => boolean;
}

interface Props {
  ref?: Ref<CmsNavigation>;
  siteId: string;
  canPublish: boolean;
  canGenerateAi?: boolean;
  readOnly?: boolean;
  beforeCmsAction?: () => Promise<void>;
  visible: boolean;
  project: Project;
  assets?: ImageAsset[];
  onSaveCollection?: (definition: CollectionDefinition, page?: Page) => void;
  onEntries: (collectionId: string, change: (entries: Entry[]) => void) => void | Promise<void>;
  onDesignPage?: (pageId: string, slug?: string) => void;
  onRecordsView?: () => void;
}

const searchable = (s: string) => s.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const sameContent = (left: Entry, right: Entry) => left.slug === right.slug &&
  Object.keys({ ...left.values, ...right.values }).every(key => left.values[key] === right.values[key]);
export function CmsWorkspace({ ref, siteId, canPublish, canGenerateAi, readOnly = false, beforeCmsAction, visible, project, assets, onSaveCollection, onEntries, onDesignPage, onRecordsView }: Props) {
  const [screen, setScreen] = useState<Screen>({ type: 'records' });
  const [aiRecord, setAiRecord] = useState<string>();
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(false);
  const [environment, setEnvironment] = useState<Environment>('production');
  const [resumed, setResumed] = useState(false);
  const form = useRef<CmsDraftHandle>(null);
  const dirtyRef = useRef(false);
  const navigationVersion = useRef(0);
  const canEditSchema = !!onSaveCollection && !readOnly;
  const user = useSyncExternalStore(subscribeCloudUser, cloudUser);
  const showAi = !!user && !!canGenerateAi && !readOnly;
  const aiAvailable = showAi && !!user.aiAvailable;
  useEffect(() => {
    if (readOnly || !siteId || !visible || resumed) return;
    let active = true;
    const version = navigationVersion.current;
    void readPersonal<Screen>(siteId, 'cms-screen').then(last => {
      if (!active || version !== navigationVersion.current || dirtyRef.current || !last) return;
      if (last.type === 'record' && !last.entryId) setScreen({ ...last, newId: last.newId || id() });
      else if (last.type === 'settings' && !canEditSchema) setScreen({ type: 'records', collectionId: last.collectionId });
      else if (['records', 'settings', 'record'].includes(last.type)) setScreen(last);
    }).catch(() => {}).finally(() => { if (active) setResumed(true); });
    return () => { active = false; };
  }, [visible, siteId, resumed, canEditSchema, readOnly]);
  useEffect(() => { if (!readOnly && resumed && visible) void savePersonal(siteId, 'cms-screen', screen).catch(() => {}); }, [readOnly, resumed, visible, siteId, screen]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { if (dirtyRef.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const content = useRef<HTMLElement>(null);
  const newCollection = screen.type === 'settings' && !screen.collectionId;
  const requested = project.collections.find((item) => item.id === screen.collectionId);
  const collection = requested ?? project.collections[0];
  const prefetchCollection = useCmsCollectionPrefetch(siteId, environment, initialCmsRecordsQuery, visible);
  const nearbyCollections = useMemo(() => {
    const current = project.collections.findIndex(item => item.id === collection?.id);
    const start = Math.max(0, Math.min(current - 1, project.collections.length - 4));
    return project.collections.slice(start, start + 4).filter(item => item.id !== collection?.id).map(item => item.id);
  }, [project.collections, collection?.id]);
  useEffect(() => {
    if (visible && nearbyCollections.length) return whenIdle(() => nearbyCollections.forEach(prefetchCollection));
  }, [visible, nearbyCollections, prefetchCollection]);
  const template = collection && project.pages.find((page) => page.collectionId === collection.id);
  const recordId = screen.type === 'record' ? screen.entryId ?? screen.newId : undefined;
  const currentEntry = screen.type === 'record' ? collection?.entries.find((row) => row.id === recordId) : undefined;
  const lastEntry = useRef<{ collectionId: string; entry: Entry } | null>(null);
  useEffect(() => { if (collection && currentEntry) lastEntry.current = { collectionId: collection.id, entry: currentEntry }; }, [collection, currentEntry]);
  const previous = lastEntry.current;
  const entry = currentEntry ?? (dirty && previous && previous.collectionId === collection?.id && previous.entry.id === recordId ? previous.entry : undefined);
  const editingSchema = !!onSaveCollection && screen.type === 'settings' && (newCollection || !!requested);
  const editingRecord = !!requested && screen.type === 'record' && (!screen.entryId || !!entry);
  const filtered = project.collections.filter((item) => searchable(item.name).includes(searchable(query)));
  const previousCollection = useRef<string | undefined>(undefined);
  useEffect(() => { if (visible && screen.type === 'records') onRecordsView?.(); }, [visible, screen.type, onRecordsView]);
  useEffect(() => {
    if (entry && screen.type === 'record' && screen.newId === entry.id)
      setScreen({ type: 'record', collectionId: screen.collectionId, entryId: entry.id });
  }, [entry, screen]);

  function markDirty(value: boolean) { dirtyRef.current = value; setDirty(value); }
  function open(next: Screen) {
    if (next.type === 'settings' && !next.collectionId) previousCollection.current = collection?.id;
    navigationVersion.current++;
    setScreen(next); markDirty(false);
  }
  function mayLeave() {
    if (form.current?.busy?.()) return false;
    if (!dirtyRef.current) return true;
    if (!window.confirm('Tienes cambios sin guardar. ¿Descartarlos y salir?')) return false;
    form.current?.discard();
    return true;
  }
  function navigate(next: Screen) {
    if (next.type === screen.type && next.collectionId === screen.collectionId &&
      (next.type !== 'record' || (screen.type === 'record' && !!next.entryId && next.entryId === screen.entryId))) return true;
    if (!mayLeave()) return false;
    open(next);
    return true;
  }
  function visitRecord(collectionId: string, entryId?: string, withAi = false) {
    if ((readOnly && !entryId) || (withAi && !aiAvailable)) return false;
    const newId = entryId ? undefined : id();
    const opened = navigate({ type: 'record', collectionId, entryId, newId });
    if (opened) setAiRecord(withAi ? newId : undefined);
    return opened;
  }
  useImperativeHandle(ref, () => ({
    configureCollection: collectionId => { if (canEditSchema) navigate({ type: 'settings', collectionId }); },
    hasDraft: () => dirtyRef.current,
    isEditingRecord: () => editingRecord,
    confirmLeave: () => {
      if (!mayLeave()) return false;
      if (dirtyRef.current) open({ type: 'records', collectionId: collection?.id });
      return true;
    },
  }));
  async function saveEntry(saved: Entry, original?: Entry) {
    if (readOnly) throw new Error('La vista previa por rol es de solo lectura.');
    if (!collection) throw new Error('Selecciona una colección.');
    let applied = false;
    await onEntries(collection.id, (current) => {
      const index = current.findIndex((row) => row.id === saved.id);
      const previous = current[index];
      if ((original && !previous) || (previous && !sameContent(previous, saved) && (!original || !sameContent(previous, original))))
        throw new Error('El registro cambió. Revisa la versión del equipo antes de guardar.');
      if (current.some(row => row.id !== saved.id && row.slug === saved.slug)) throw new Error('Ya existe un registro con ese slug.');
      const next = { ...(previous ?? (saved.noIndex ? { noIndex: true } : {})), id: saved.id, values: saved.values, slug: saved.slug };
      const entries = previous ? current.map(row => row.id === saved.id ? next : row) : [...current, next];
      if (duplicateRoute({ ...project, collections: project.collections.map(c => c.id === collection.id ? { ...c, entries } : c) }))
        throw new Error('Este slug coincide con otra ruta del sitio.');
      if (previous) current[index] = next;
      else current.push(next);
      applied = true;
    });
    if (!applied) throw new Error('La colección ya no está disponible.');
  }
  return <div className="cms-workspace" hidden={!visible} onKeyDown={(e) => {
    // Keep shortcuts in the CMS away from the mounted design canvas.
    const inAiDialog = e.target instanceof Element && e.target.closest('.ai-record-dialog');
    if (!readOnly && !inAiDialog && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      const form = content.current?.querySelector<HTMLFormElement>('form[data-cms-editor]');
      if (!form) return;
      e.preventDefault();
      form.requestSubmit();
    }
    e.stopPropagation();
  }}>
    <aside className="cms-sidebar" aria-label="Colecciones CMS">
      <div className="cms-sidebar-title"><h2>Colecciones CMS</h2>
        {canEditSchema && <button type="button" className="icon-button" aria-label="Nueva colección" disabled={newCollection}
          {...controlTip(newCollection ? 'Ya estás configurando una colección nueva.' : 'Define una colección con sus campos y plantilla de página.')}
          onClick={() => navigate({ type: 'settings' })}><Plus size={17} /></button>}
      </div>
      {(project.collections.length > 0 || newCollection) && <div className="cms-sidebar-search"><CmsSearch label="Buscar colecciones" value={query} onChange={setQuery} /></div>}
      <nav className="cms-collection-list" aria-label="Lista de colecciones">
        {newCollection && <div className="cms-collection-row current" aria-current="true"><Database size={14} /><strong>Nueva colección</strong><ChevronRight size={13} /></div>}
        {filtered.map((item) => <div className="cms-collection-item" key={item.id}><button type="button" className={`cms-collection-row${!newCollection && collection?.id === item.id ? ' current' : ''}`}
          aria-current={!newCollection && collection?.id === item.id ? 'true' : undefined}
          onPointerEnter={() => prefetchCollection(item.id)} onFocus={() => prefetchCollection(item.id)}
          onClick={() => navigate({ type: 'records', collectionId: item.id })}>
          <Database size={14} /><span><strong>{item.name}</strong><small>{countRecords(item.entries.length)}</small></span><ChevronRight size={13} />
        </button>{canEditSchema && <button type="button" className="icon-button cms-collection-settings" aria-label={'Ajustes de ' + item.name}
          {...controlTip('Configura los campos y la ruta de «' + item.name + '».')} onClick={() => navigate({ type: 'settings', collectionId: item.id })}><Settings size={14} /></button>}</div>)}
        {!filtered.length && !newCollection && <p className="cms-sidebar-empty">{query ? 'Sin resultados.' : 'Sin colecciones'}</p>}
      </nav>
    </aside>
    <main className="cms-content" ref={content} aria-label="Gestión de contenido">
      {editingSchema && onSaveCollection ? <CollectionEditor key={'schema-' + (requested?.id ?? 'new')}
        draftRef={form} project={project} collection={requested} onDirty={markDirty}
        onCancel={() => navigate({ type: 'records', collectionId: newCollection ? previousCollection.current : collection?.id })}
        onSave={(definition, page) => {
          onSaveCollection(definition, page);
          setQuery(''); open({ type: 'records', collectionId: definition.id });
        }} />
        : editingRecord && collection && recordId ? <div className="cms-entry-layout">
          <CmsRecordSidebar collection={collection} currentId={entry?.id} readOnly={readOnly} onRecord={entryId => visitRecord(collection.id, entryId)}
            onNewWithAi={showAi ? () => visitRecord(collection.id, undefined, true) : undefined} aiAvailable={aiAvailable} />
          <EntryEditor key={recordId} draftRef={form} siteId={siteId} visible={visible} recordId={recordId}
          project={project} collection={collection} entry={entry} template={template} assets={assets} onDirty={markDirty} onSave={saveEntry}
          source={screen.type === 'record' && screen.duplicateOf ? collection.entries.find(item => item.id === screen.duplicateOf) : undefined}
          onDuplicate={sourceId => navigate({ type: 'record', collectionId: collection.id, newId: id(), duplicateOf: sourceId })}
          environment={environment} onEnvironment={setEnvironment} canPublish={canPublish} readOnly={readOnly} beforeCmsAction={beforeCmsAction}
          closeAi={aiAvailable && aiRecord === recordId ? () => setAiRecord(undefined) : undefined}
          onCancel={() => navigate({ type: 'records', collectionId: collection.id })}
          onComplete={() => open({ type: 'records', collectionId: collection.id })} /></div>
        : !collection && <section className="cms-empty"><div><span className="cms-empty-icon"><Database size={40} strokeWidth={1} /><Plus size={16} /></span>
          <h2>Aún no hay colecciones</h2>{canEditSchema && <button type="button" className="button secondary" {...controlTip('Define los campos del primer tipo de contenido de tu sitio.')}
            onClick={() => open({ type: 'settings' })}>Crear una colección</button>}
        </div></section>}
      {collection && <CmsRecords key={'records-' + collection.id} siteId={siteId} visible={visible && !editingRecord && !editingSchema}
        project={project} collection={collection} template={template} onDesignPage={onDesignPage} onEntries={onEntries}
        canPublish={canPublish} readOnly={readOnly} beforeCmsAction={beforeCmsAction} environment={environment} onEnvironment={setEnvironment}
        onSettings={canEditSchema ? () => navigate({ type: 'settings', collectionId: collection.id }) : undefined}
        onRecord={entryId => visitRecord(collection.id, entryId)}
        onNewWithAi={showAi ? () => visitRecord(collection.id, undefined, true) : undefined} aiAvailable={aiAvailable} />}
    </main>
  </div>;
}
