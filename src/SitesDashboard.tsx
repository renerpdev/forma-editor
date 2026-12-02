import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Archive, ChevronRight, Folder, FolderOpen, Folders, Search, X } from 'lucide-react';
import { createSite, type AccountWorkspace, type SiteSummary, type WorkspaceSummary } from './accountStore';
import { cloudUser, deleteSite, refreshWorkspace } from './cloudClient';
import { Modal } from './Dialogs';
import { WorkspaceInviteDialog } from './MemberInvitation';
import { FolderCard, FolderMenu, SiteCard } from './SiteCards';
import { ScopeMenu, SiteTools } from './SiteTools';
import { SiteActionDialog } from './SiteActionDialog';
import { organizeSite, waitForSiteCopy, type ActionValues, type SiteAction, type SiteCopy } from './siteOrganizationClient';
import { readSiteView, siteEntries, type SitesScope, type SiteViewPreference } from './siteDirectoryView';
import type { Backup } from './workspace';
import { requireStorageScope } from './records';
import './sites.css';

type TemplatePickerComponent = typeof import('./SiteTemplatePicker').default;
const loadTemplatePicker = () => import('./SiteTemplatePicker');
const SiteSkillLibrary = lazy(() => import('./SiteSkillLibrary'));

interface Props {
  workspace: AccountWorkspace;
  workspaces: WorkspaceSummary[];
  folderId?: string;
  onFolder: (folderId?: string) => void;
  onOpen: (id: string) => void;
  onCms: (id: string) => void;
  onShare: (site: SiteSummary) => void;
  onRefreshWorkspace: () => void;
  onSettings: (id: string) => void;
  onPreloadEditor: () => void;
  onPreloadSettings: () => void;
  onNewWithAi: (folderId?: string) => void;
  onCreated: (id: string, workspace: AccountWorkspace) => void;
  onUpdated: (workspace: AccountWorkspace) => void;
}
interface Notice { text: string; retry?: string[]; error?: boolean }
function subscribeConnection(listener: () => void) {
  window.addEventListener('online', listener); window.addEventListener('offline', listener);
  return () => { window.removeEventListener('online', listener); window.removeEventListener('offline', listener); };
}

export function Dashboard(props: Props) {
  const preferenceKey = 'forma-sites-view:' + (cloudUser()?.id ?? 'local') + ':' + props.workspace.id;
  return <SitesDirectory key={preferenceKey} {...props} preferenceKey={preferenceKey} />;
}

function SitesDirectory({ workspace, workspaces, folderId, onFolder, onOpen, onCms, onShare, onRefreshWorkspace, onSettings, onPreloadEditor,
  onPreloadSettings, onNewWithAi, onCreated, onUpdated, preferenceKey }: Props & { preferenceKey: string }) {
  const [scope, setScope] = useState<SitesScope>('active');
  const [query, setQuery] = useState('');
  const [preference, setPreference] = useState(() => readSiteView(preferenceKey));
  const { sort, ascending, layout } = preference;
  const [action, setAction] = useState<SiteAction>();
  const [inviting, setInviting] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [TemplatePicker, setTemplatePicker] = useState<TemplatePickerComponent | 'loading'>();
  const [notice, setNotice] = useState<Notice>();
  const [importing, setImporting] = useState(false);
  const importLock = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const copyWatchers = useRef(new Set<AbortController>());
  useEffect(() => {
    mounted.current = true;
    const watchers = copyWatchers.current;
    return () => { mounted.current = false; for (const controller of watchers) controller.abort(); };
  }, []);
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine);
  const user = cloudUser();
  const canCreate = !user || workspace.role === 'admin';
  const canOrganize = !!user && workspace.role === 'admin';
  const canOpenSkills = canOrganize && !workspace.archivedAt;
  const folders = workspace.folders ?? [];
  const folder = folderId ? folders.find((item) => item.id === folderId) : undefined;
  const view = folderId ? 'active' : scope;
  const searching = !!query.trim();
  const archived = view === 'archived';
  const entries = siteEntries(workspace, folderId, view, query, sort, ascending);
  const targets = workspaces.filter((w) => w.id !== workspace.id && w.role === 'admin');
  const folderNames = new Map(folders.map((f) => [f.id, f.name]));
  const folderCounts = new Map<string, number>();
  for (const site of workspace.sites) if (site.folderId && !site.archivedAt)
    folderCounts.set(site.folderId, (folderCounts.get(site.folderId) ?? 0) + 1);

  useEffect(() => {
    if (TemplatePicker !== 'loading') return;
    let current = true;
    void loadTemplatePicker().then(module => {
      if (current) setTemplatePicker(() => module.default);
    }).catch(() => {
      if (!current) return;
      setTemplatePicker(undefined);
      setNotice({ text: 'No se pudo cargar el catálogo. Comprueba la conexión y vuelve a abrir las plantillas.', error: true });
    });
    return () => { current = false; };
  }, [TemplatePicker]);

  function visitFolder(id?: string) {
    setQuery(''); setScope('active'); setNotice(undefined); onFolder(id);
  }
  function changeScope(next: SitesScope) {
    setQuery(''); setScope(next); setNotice(undefined);
    if (folderId) onFolder(undefined);
  }
  function begin(next: SiteAction) { setNotice(undefined); setAction(next); }
  async function createFromTemplate(name: string, backup: Backup, signal: AbortSignal) {
    if (user && navigator.onLine) {
      const latest = await refreshWorkspace(workspace.id).catch(cause => {
        if (cause instanceof TypeError) return workspace;
        throw cause;
      });
      if (latest.archivedAt || latest.role !== 'admin') throw new Error('Necesitas administrar este espacio para crear un sitio.');
    }
    signal.throwIfAborted();
    requireStorageScope(user?.id ?? '');
    const result = await createSite(workspace.id, name, { current: backup }, folderId);
    if (!signal.aborted && mounted.current) { setTemplatePicker(undefined); onCreated(result.site.id, result.workspace); }
  }
  function updateView(change: Partial<SiteViewPreference>) {
    const next = { ...preference, ...change };
    setPreference(next);
    try { localStorage.setItem(preferenceKey, JSON.stringify(next)); } catch { /* The current view still works in memory. */ }
  }

  async function refresh(ids: string[], text: string) {
    const results = await Promise.allSettled(ids.map((id) => refreshWorkspace(id)));
    if (!mounted.current) return;
    const failed: string[] = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        if (r.value.id === workspace.id) onUpdated(r.value);
      } else failed.push(ids[i]);
    });
    setNotice(failed.length ? { text: text + ' No se pudo actualizar la lista.', retry: failed } : { text });
  }

  async function finishCopy(copy: SiteCopy) {
    const watcher = new AbortController();
    copyWatchers.current.add(watcher);
    try {
      await waitForSiteCopy(copy, watcher.signal);
      if (!watcher.signal.aborted) await refresh([copy.workspaceId], 'Copia creada.');
    } catch (cause) {
      if (!watcher.signal.aborted && mounted.current) setNotice({ text: cause instanceof Error ? cause.message : 'No se pudo completar la copia.', error: true });
    } finally { copyWatchers.current.delete(watcher); }
  }

  async function confirm(values: ActionValues, signal: AbortSignal) {
    if (!action) return;
    if (action.kind === 'new-site') {
      const result = await createSite(workspace.id, values.name, undefined, folder?.id);
      if (!signal.aborted) { setAction(undefined); onCreated(result.site.id, result.workspace); }
      return;
    }
    if (action.kind === 'delete') {
      const result = await deleteSite(action.site.id, workspace.id);
      if (signal.aborted) return;
      onUpdated(result.workspace); setAction(undefined);
      await refresh([workspace.id], result.deleted ? 'Se eliminaron el sitio y sus publicaciones.' : 'Eliminación en curso.');
      return;
    }
    const result = await organizeSite(workspace.id, action, values, signal);
    if (signal.aborted) return;
    if (action.kind === 'duplicate' && result.pending) {
      setNotice({ text: 'Copia en curso.' }); setAction(undefined);
      void finishCopy({ siteId: action.site.id, id: action.id, name: values.name, workspaceId: workspace.id });
      return;
    }
    const messages = {
      'new-folder': 'Carpeta creada.', 'rename-folder': 'Nombre de carpeta actualizado.', 'delete-folder': 'Carpeta eliminada.',
      move: 'Sitio movido.', duplicate: 'Copia creada.',
      archive: 'Sitio archivado.', restore: 'Sitio restaurado.', transfer: 'Sitio transferido.',
    };
    const refreshIds = action.kind === 'transfer' ? [workspace.id, values.target] : [workspace.id];
    await refresh(refreshIds, messages[action.kind]);
    if (signal.aborted || !mounted.current) return;
    if (action.kind === 'new-folder') { setQuery(''); setScope('active'); if (folderId) onFolder(undefined); }
    if (action.kind === 'delete-folder' && folderId === action.folder.id) onFolder(undefined);
    setAction(undefined);
  }

  async function importBackup(file: File) {
    if (importLock.current) return;
    importLock.current = true; setImporting(true); setNotice(undefined);
    try {
      const { backupSettings, parseBackup } = await import('./workspace');
      const backup = parseBackup(await file.text());
      const bytes = new TextEncoder().encode(workspace.id + '|' + JSON.stringify(backup.data));
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const fingerprint = 'import-' + Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('').slice(0, 40);
      if (navigator.onLine) {
        try { await refreshWorkspace(workspace.id); }
        catch (cause) { if (!(cause instanceof TypeError) && navigator.onLine) throw cause; }
      }
      if (!mounted.current) return;
      const result = await createSite(workspace.id, backupSettings(backup).name, { current: backup, fingerprint }, folder?.id);
      if (mounted.current) onCreated(result.site.id, result.workspace);
    } catch (cause) {
      if (mounted.current) setNotice({ text: cause instanceof Error ? cause.message : 'No se pudo importar el sitio.', error: true });
    } finally { importLock.current = false; if (mounted.current) setImporting(false); }
  }
  if (folderId && !folder) return <section className="sites-directory">
    <div className="account-empty"><FolderOpen size={26} /><h1>Carpeta no disponible</h1>
      <button type="button" className="button secondary" onClick={() => visitFolder()}>Todos los sitios</button>
    </div>
  </section>;

  const heading = folder?.name ?? (archived ? 'Archivados' : view === 'shared' ? 'Compartidos conmigo' : view === 'own' ? 'Sitios del espacio' : 'Sitios');
  return <section className="sites-directory" aria-labelledby="sites-title">
    {(folder || archived) && <nav className="project-breadcrumb" aria-label="Ruta de sitios">
      <button type="button" onClick={() => visitFolder()}>Todos los sitios</button><ChevronRight size={13} aria-hidden="true" />
      <span aria-current="page">{heading}</span>
    </nav>}
    <header className="project-heading"><h1 id="sites-title">{heading}</h1>
      {!folder && user && <ScopeMenu scope={view} personal={workspace.id === user.id} onChange={changeScope} />}
      <span className="project-workspace" data-control-tip={workspace.name}>{workspace.name}</span>
      {folder && canOrganize && <FolderMenu folder={folder} online={online} onAction={begin} />}
    </header>
    <SiteTools sort={sort} ascending={ascending} layout={layout} query={query} onSort={sort => updateView({ sort })} onDirection={ascending => updateView({ ascending })}
      onLayout={layout => updateView({ layout })} onSearch={setQuery} canCreate={canCreate} cloud={!!user} online={online}
      aiAvailable={!!user?.aiAvailable} onNewWithAi={() => onNewWithAi(folder?.id)}
      onOpenSkills={canOpenSkills ? () => setSkillsOpen(true) : undefined}
      onTemplate={() => { setNotice(undefined); setTemplatePicker('loading'); }}
      onPreloadTemplates={() => { void loadTemplatePicker().catch(() => {}); }}
      onNewSite={() => begin({ kind: 'new-site' })} onNewFolder={() => begin({ kind: 'new-folder', id: crypto.randomUUID() })}
      onInvite={() => { setNotice(undefined); setInviting(true); }} onFile={() => input.current?.click()} />
    {canCreate && user && <input hidden ref={input} type="file" aria-label="Respaldo de Forma" accept=".json" onChange={e => {
      const file = e.target.files?.[0]; e.target.value = '';
      if (file) void importBackup(file);
    }} />}
    {notice && <div className={'project-notice' + (notice.error ? ' is-error' : '')} role={notice.error ? 'alert' : 'status'}>
      <span>{notice.text}</span>{notice.retry && <button type="button" onClick={() => void refresh(notice.retry!, 'Lista actualizada.')}>Actualizar</button>}
      <button type="button" className="icon-button" aria-label="Cerrar aviso" onClick={() => setNotice(undefined)}><X size={14} /></button>
    </div>}
    {importing && <p className="project-result-note" role="status">Importando el respaldo…</p>}
    {searching && <p className="project-result-note">{entries.length === 1 ? '1 resultado' : entries.length + ' resultados'} en {workspace.name}</p>}
    {entries.length ? <div className={'project-grid' + (layout === 'list' ? ' project-list' : '')}>
      {entries.map(entry => entry.type === 'folder' ?
        <FolderCard key={'folder:' + entry.item.id} folder={entry.item} count={folderCounts.get(entry.item.id) ?? 0} canManage={canOrganize}
          online={online} onOpen={() => visitFolder(entry.item.id)} onAction={begin} /> :
        <SiteCard key={entry.item.id} site={entry.item} sort={sort} folderName={(searching || archived) && entry.item.folderId ? folderNames.get(entry.item.folderId) : undefined}
          onPreloadEditor={onPreloadEditor} onPreloadSettings={onPreloadSettings}
          online={online} cloud={!!user} manage={canOrganize} hasTargets={targets.length > 0} hasMoveTarget={folders.length > 0 || !!entry.item.folderId}
          onOpen={() => onOpen(entry.item.id)} onSettings={() => onSettings(entry.item.id)} onCms={() => onCms(entry.item.id)}
          onShare={() => onShare(entry.item)} onAction={begin} />)}
    </div> : <div className="account-empty project-empty">
      {searching ? <Search size={26} /> : archived ? <Archive size={27} /> : folder ? <Folder size={28} /> : <Folders size={28} />}
      <h2>{searching ? 'No se encontraron coincidencias' : archived ? 'No hay sitios archivados' : folder ? 'Esta carpeta está vacía' :
        view === 'shared' ? 'Todavía no hay sitios compartidos' : canCreate ? 'Crea tu primer sitio' : 'Este espacio todavía no tiene sitios'}</h2>
      {searching && <button className="button secondary" type="button" onClick={() => setQuery('')}>Limpiar búsqueda</button>}
    </div>}
    {inviting && canOrganize && <WorkspaceInviteDialog workspaceId={workspace.id} workspaceName={workspace.name}
      defaultRole={workspace.defaultInviteRole} onClose={() => setInviting(false)}
      onInvited={() => { setInviting(false); setNotice({ text: 'Invitación enviada.' }); }}
      onPermissionLost={message => { setInviting(false); setNotice({ text: message, error: true }); onRefreshWorkspace(); }} />}
    {action && <SiteActionDialog action={action} workspace={workspace} targets={targets} folderName={folder?.name}
      onClose={() => setAction(undefined)} onConfirm={confirm} />}
    {skillsOpen && canOpenSkills && <Suspense fallback={<Modal title="Biblioteca de skills" onClose={() => setSkillsOpen(false)}>
      <p className="modal-body muted-note" role="status">Abriendo la biblioteca…</p>
    </Modal>}>
      <SiteSkillLibrary workspaceId={workspace.id} workspaceName={workspace.name} onClose={() => setSkillsOpen(false)} />
    </Suspense>}
    {TemplatePicker && canCreate && (TemplatePicker === 'loading' ?
      <Modal title="Crear sitio desde una plantilla" onClose={() => setTemplatePicker(undefined)}>
        <p className="modal-body muted-note" role="status">Cargando las plantillas…</p>
      </Modal> :
      <TemplatePicker key={folderId ?? workspace.id} destination={folder ? workspace.name + ' / ' + folder.name : workspace.name}
        onClose={() => setTemplatePicker(undefined)} onCreate={createFromTemplate} />)}
  </section>;
}
