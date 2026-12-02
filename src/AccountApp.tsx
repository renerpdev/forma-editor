import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CircleAlert, HardDrive, Layers2, X } from 'lucide-react';
import { api, ApiError, cloudUser, createWorkspace, logout, onCloud, patchWorkspace, resumePendingSync, subscribeCloudUser, updateCloudIdentity } from './cloudClient';
import { readAccount, siteRole, type AccountWorkspace, type SiteSummary } from './accountStore';
import { canDesign, canManageSiteSettings, siteEditorMode, type EditorMode } from '../shared/roles';
import { accountPath, currentAccountRoute, rememberWorkspace, UnsavedDraft, type AccountRoute, type NavigationGuard } from './accountRoutes';
import { AccountColumns, Dashboard, WorkspaceSettings, WorkspaceSidebar } from './Dashboard';
import { AccountSettings } from './AccountSettings';
import { AccountDeletion } from './AccountDeletion';
import { CreateWorkspaceDialog, WorkspaceDirectory } from './WorkspaceDirectory';
import { WorkspaceTeam } from './WorkspaceTeam';
import { AccountMenu } from './AccountMenu';
import { FormaAssistant } from './FormaAssistant';
import { SiteShareDialog } from './SiteShareDialog';
import { retainPublications } from './publishingStore';
import { Modal } from './Dialogs';
import type { ThemeControl } from './theme';
import { ThemeDialog } from './ThemeDialog';
import { LoadingScreen } from './LoadingScreen';
import { loadWorkspaceView, type WorkspaceView } from './workspaceView';
import { SiteSettingsLayout, preloadSiteSettings } from './SiteSettingsLayout';

const loadEditor = () => import('./App');
const App = lazy(() => loadEditor().then((m) => ({ default: m.App })));
const PublishedPreview = lazy(() => import('./PublishedPreview').then((m) => ({ default: m.PublishedPreview })));
const AiSiteBuilder = lazy(() => import('./AiSiteBuilder').then(m => ({ default: m.AiSiteBuilder })));

function workspaceViewPath(route: AccountRoute) {
  if (route.type === 'settings') return accountPath({ type: 'settings', siteId: route.siteId });
  if (route.type === 'editor') return accountPath({ ...route, comment: undefined });
  return accountPath(route);
}

export function AccountApp({ theme }: { theme: ThemeControl }) {
  const [route, setRoute] = useState(currentAccountRoute);
  const [view, setView] = useState<WorkspaceView & { path: string }>();
  const [error, setError] = useState('');
  const [navigating, setNavigating] = useState(false);
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [sharingSite, setSharingSite] = useState<SiteSummary>();
  const [themeOpen, setThemeOpen] = useState(false);
  const [pending, setPending] = useState<{ route: AccountRoute; history: boolean }>();
  const activeRoute = useRef(route);
  const guard = useRef<NavigationGuard>(null);
  const navigationLock = useRef(false);
  const loading = useRef(0);
  const user = useSyncExternalStore(subscribeCloudUser, cloudUser);
  const actor = user?.id;
  const openTheme = () => setThemeOpen(true);
  const path = accountPath(route);
  const viewPath = workspaceViewPath(route);
  const current = view?.path === viewPath ? view : undefined;
  const activeSpace = current?.workspace;
  const workspace = activeSpace && 'sites' in activeSpace ? activeSpace : undefined;
  const available = current?.directory.filter(space => !space.archivedAt) ?? [];
  const knownSpace = current ? activeSpace : view?.workspace;
  const sidebarSpace = knownSpace?.archivedAt ? undefined : knownSpace;
  const updateIdentity = useCallback((identity: { name: string; image: string | null }) => {
    if (actor) updateCloudIdentity(actor, identity);
  }, [actor]);

  const load = useCallback(async () => {
    const target = activeRoute.current;
    if (workspaceViewPath(target) !== viewPath) return;
    const version = ++loading.current;
    const active = () => version === loading.current && actor === cloudUser()?.id && workspaceViewPath(activeRoute.current) === viewPath;
    const show = (next: WorkspaceView) => {
      if (!active()) return;
      setError('');
      setView({ ...next, path: viewPath });
      if (actor && next.workspace && !next.workspace.archivedAt) rememberWorkspace(actor, next.workspace.id);
    };
    try {
      if (actor) await loadWorkspaceView(target, actor, show);
      else { const local = await readAccount(); show({ workspace: local, directory: [local] }); }
    } catch (cause) {
      if (!active()) return;
      if (cause instanceof ApiError && [403, 404, 410].includes(cause.status)) setView(undefined);
      setError(cause instanceof Error ? cause.message : 'No se pudo abrir el espacio de trabajo.');
    }
  }, [viewPath, actor]);

  useEffect(() => {
    void load();
    const reload = () => { void load(); };
    const reconnect = () => { reload(); void resumePendingSync().catch(() => {}); };
    const revoked = onCloud('revoked', reload);
    const registered = onCloud('registered', reload);
    const roleChanged = onCloud('role-changed', reload);
    const channel = new BroadcastChannel('forma-workspaces');
    channel.onmessage = ({ data }) => { if (data.actor === actor && (data.removed || data.archiveChanged)) reload(); };
    window.addEventListener('online', reconnect);
    window.addEventListener('focus', reconnect);
    return () => {
      loading.current++;
      channel.close(); revoked(); registered(); roleChanged();
      window.removeEventListener('online', reconnect); window.removeEventListener('focus', reconnect);
    };
  }, [actor, load]);

  useEffect(() => { void resumePendingSync().catch(() => {}); }, [actor]);

  const navigate = useCallback(async (next: AccountRoute, fromHistory = false, discard = false) => {
    const previous = activeRoute.current;
    const nextPath = accountPath(next);
    if (navigationLock.current || (nextPath === accountPath(previous) && !discard)) return;
    navigationLock.current = true;
    setNavigating(true); setError(''); setPending(undefined);
    try {
      if (await guard.current?.beforeLeave(discard) === false) {
        if (fromHistory) history.replaceState(null, '', accountPath(previous));
        return;
      }
      if (!fromHistory) {
        const fromDirectory = next.type === 'workspace' && previous.type === 'workspaces';
        history.pushState(fromDirectory ? { fromWorkspaceDirectory: true } : null, '', nextPath);
      }
      else if (location.hash !== nextPath) history.replaceState(null, '', nextPath);
      activeRoute.current = next;
      setSharingSite(undefined);
      if (previous.type === 'sites' && next.type === 'sites' && next.workspaceId)
        setView(last => last?.workspace && last.workspace.id === next.workspaceId && 'sites' in last.workspace ? { ...last, path: nextPath } : last);
      setRoute(next);
    } catch (cause) {
      if (fromHistory) history.replaceState(null, '', accountPath(previous));
      if (cause instanceof UnsavedDraft) setPending({ route: next, history: fromHistory });
      else setError(cause instanceof Error ? cause.message : 'No se pudo cambiar de pantalla.');
    } finally { navigationLock.current = false; setNavigating(false); }
  }, []);

  useEffect(() => {
    const changed = () => {
      const next = currentAccountRoute();
      if (next.type === 'settings' && next.showZipExport && location.hash !== accountPath(next)) {
        history.replaceState(history.state, '', accountPath(next));
      }
      void navigate(next, true);
    };
    changed();
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, [navigate]);

  useEffect(() => {
    if (current && !activeSpace && route.type !== 'workspaces' && route.type !== 'account')
      void navigate({ type: 'workspaces' }, true);
  }, [current, activeSpace, route.type, navigate]);

  function showDashboard() {
    if (current && !sidebarSpace) { showDirectory(); return; }
    const next: AccountRoute = { type: 'sites', workspaceId: actor ? sidebarSpace?.id ?? actor : undefined,
      folderId: site?.folderId ?? undefined };
    if (accountPath(next) === path) void load();
    else void navigate(next);
  }
  function openEditor(siteId: string) {
    const item = workspace?.sites.find(s => s.id === siteId);
    void navigate({ type: 'editor', siteId, mode: item ? siteEditorMode(siteRole(item, !!actor)) : undefined });
  }
  function openCms(siteId: string) { void navigate({ type: 'editor', siteId, mode: 'cms' }); }
  function openFolder(folderId?: string) { if (workspace) void navigate({ type: 'sites', workspaceId: workspace.id, folderId }); }
  function openSettings(siteId: string) { void navigate({ type: 'settings', siteId }); }
  function openAiBuilder(folderId?: string) {
    if (workspace && user?.aiAvailable && workspace.role === 'admin')
      void navigate({ type: 'new-ai-site', workspaceId: workspace.id, folderId });
  }
  function closeAiBuilder() {
    if (route.type === 'new-ai-site') void navigate({ ...route, type: 'sites' });
  }
  function showDirectory() { void navigate({ type: 'workspaces' }); }
  function showTeam() { if (sidebarSpace) void navigate({ type: 'team', workspaceId: sidebarSpace.id }); }
  function selectWorkspace(workspaceId: string) { void navigate({ type: 'sites', workspaceId }); }
  function openWorkspaceSettings(workspaceId?: string) { void navigate({ type: 'workspace', workspaceId }); }
  async function addWorkspace(name: string, requestId: string) {
    const created = await createWorkspace(name, requestId);
    await navigate({ type: 'sites', workspaceId: created.id });
  }
  async function archiveWorkspace(id: string, archived: boolean) {
    await patchWorkspace(id, { archived });
    if (actor === cloudUser()?.id && activeRoute.current.type === 'workspaces') await load();
  }
  function updateWorkspace(next: AccountWorkspace) {
    setView((last) => last?.workspace?.id === next.id ? {
      ...last, workspace: next, directory: last.directory.map((s) => s.id === next.id ? next : s),
    } : last);
  }
  async function signOut() {
    try { if (await guard.current?.beforeLeave(false) !== false) await logout(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cerrar la sesión.'); }
  }

  const site = 'siteId' in route ? workspace?.sites.find((s) => s.id === route.siteId) : undefined;
  const role = site ? siteRole(site, !!actor) : undefined;
  const editorMode: EditorMode | undefined = route.type === 'editor' && role ? siteEditorMode(role, route.mode) : undefined;
  const redirectEditor = route.type === 'editor' && editorMode !== undefined && editorMode !== (route.mode ?? 'design');
  const allowedSettings = canManageSiteSettings(role);
  const hasPublicationControls = (route.type === 'settings' && allowedSettings) ||
    (route.type === 'editor' && !redirectEditor && editorMode !== 'review' && canDesign(role));
  const publicationSite = hasPublicationControls && !site?.pendingCreation ? site?.id : undefined;
  useEffect(() => {
    if (actor && publicationSite) return retainPublications(publicationSite);
  }, [actor, publicationSite]);
  useEffect(() => {
    if (redirectEditor && site) void navigate({ type: 'editor', siteId: site.id, mode: editorMode }, true);
  }, [redirectEditor, editorMode, site?.id, navigate]);
  useEffect(() => {
    if (!actor || !workspace || workspace.archivedAt) return;
    let recent: { route: string; site?: string } | undefined;
    if (route.type === 'sites') recent = { route: accountPath({ type: 'sites', workspaceId: workspace.id }) };
    else if (route.type === 'editor' && site && !redirectEditor) recent = { route: accountPath({...route,comment:undefined}), site: site.id };
    if (recent) void api('/recent', { method: 'PUT', body: JSON.stringify(recent) }).catch(() => {});
  }, [actor, path, route.type, workspace?.id, workspace?.archivedAt, site?.id, redirectEditor]);

  const accountMenu = user && <AccountMenu user={user} onSettings={() => void navigate({ type: 'account' })}
    onWorkspaces={showDirectory} onTheme={openTheme} onLogout={() => void signOut()} />;
  const loadFeedback = error ? <section className="account-opening">
    <CircleAlert size={24} /><p role="alert">{error}</p>
    <button className="button secondary" onClick={() => { setError(''); void load(); }}>Reintentar</button>
    <button className="button secondary" onClick={showDashboard}>Ir a mis sitios</button>
  </section> : <p className="account-loading" role="status">Cargando el espacio de trabajo…</p>;
  const directory = current && <WorkspaceDirectory activeId={sidebarSpace?.id} workspaces={current.directory}
    onOpen={selectWorkspace} onSettings={openWorkspaceSettings} onCreate={actor ? () => setCreatingWorkspace(true) : undefined}
    onArchiveChange={actor ? archiveWorkspace : undefined} />;
  const accountContent = route.type === 'account' && user ? <AccountSettings key={user.id} user={user} navRef={guard} onIdentityChange={updateIdentity}>
    <AccountDeletion actor={user.id} />
  </AccountSettings> : !current && error ? loadFeedback : current && (route.type === 'workspaces' || !activeSpace) ? directory :
    route.type === 'team' ? (!current || (actor && workspace?.role === 'admin')
      ? <WorkspaceTeam key={route.workspaceId + (route.invite ? '/invitar' : '')} workspaceId={route.workspaceId}
          workspace={workspace} onRefresh={load} invite={route.invite} />
      : <section className="account-opening"><p role="alert">Necesitas el rol de administrador para gestionar el equipo.</p>
          <button type="button" className="button secondary" onClick={showDashboard}>Ver sitios</button></section>) :
    route.type === 'workspace' ? <WorkspaceSettings key={route.workspaceId ?? 'current'} workspace={workspace} workspaceId={route.workspaceId}
      navRef={guard} onSave={updateWorkspace} onRefresh={load}
      onDirectory={actor && history.state?.fromWorkspaceDirectory ? showDirectory : undefined} /> :
    !current ? loadFeedback : workspace && <Dashboard key={workspace.id} workspace={workspace} workspaces={available}
      folderId={route.type === 'sites' ? route.folderId : undefined} onFolder={openFolder}
      onOpen={openEditor} onCms={openCms} onShare={setSharingSite} onRefreshWorkspace={load} onSettings={openSettings}
      onPreloadEditor={() => { void loadEditor().catch(() => {}); }} onPreloadSettings={preloadSiteSettings}
      onNewWithAi={openAiBuilder}
      onCreated={(siteId, updated) => { updateWorkspace(updated); openEditor(siteId); }} onUpdated={updateWorkspace} />;
  const shell = route.type === 'settings' ?
    <SiteSettingsLayout key={route.siteId} siteId={route.siteId} section={route.section ?? 'general'} formsView={route.formsView} showZipExport={route.showZipExport}
      context={site && workspace && allowedSettings ? { site, workspace, workspaces: available } : undefined}
      fallback={!current ? (error ? loadFeedback : undefined) : allowedSettings ? undefined : <section className="account-opening">
        <p role="alert">Necesitas el rol de administrador o gestor de sitios para cambiar estos ajustes.</p>
        {site && <button className="button secondary" onClick={() => openEditor(site.id)}>Abrir sitio</button>}
      </section>}
      onSection={(section, formsView) => void navigate({ type: 'settings', siteId: route.siteId, section, formsView })} navRef={guard} onDashboard={showDashboard}
      onEditor={() => openEditor(route.siteId)} onUpdated={() => void load()} /> :
    <AccountColumns sidebar={<WorkspaceSidebar workspace={sidebarSpace} workspaces={current ? available : view?.directory.filter(space => !space.archivedAt) ?? []}
      selected={route.type === 'sites' || route.type === 'team' || route.type === 'workspace' ? route.type : undefined}
      onSelect={selectWorkspace} onWorkspaces={showDirectory} onCreate={() => setCreatingWorkspace(true)}
      onSites={showDashboard} onTeam={() => showTeam()}
      onSettings={() => openWorkspaceSettings(actor ? sidebarSpace?.id : undefined)} />}>
      {accountContent}
    </AccountColumns>;

  return <Suspense fallback={<LoadingScreen label="Cargando el sitio" />}>
    <div className="app-viewport" aria-busy={navigating} inert={navigating || undefined}>
      {!current && !error && (route.type === 'editor' || route.type === 'preview' || route.type === 'new-ai-site') ?
        <LoadingScreen label="Cargando el sitio" /> :
        route.type === 'editor' && site && editorMode ? (redirectEditor ? <LoadingScreen label="Abriendo el sitio" /> :
        <App key={site.id + '/' + role + '/' + editorMode} siteId={site.id} siteName={site.name} role={role} initialMode={editorMode} comment={route.comment}
          navRef={guard} accountMenu={accountMenu} onTheme={openTheme} onDashboard={showDashboard} onSiteSettings={() => openSettings(site.id)} />) :
        route.type === 'preview' && site ? <PublishedPreview key={path} siteId={site.id} backupId={route.backupId} onDashboard={showDashboard} /> :
        route.type === 'new-ai-site' && workspace ? (user?.aiAvailable && workspace.role === 'admin' && !workspace.archivedAt ?
          <AiSiteBuilder key={path} workspace={workspace} folderId={route.folderId} imageAvailable={!!user.aiImagesAvailable} navRef={guard} onCancel={closeAiBuilder}
            onCreated={(siteId, updated) => { updateWorkspace(updated); openEditor(siteId); }} /> :
          <main className="account-opening"><p role="alert">La generación de sitios con IA no está disponible en este espacio.</p>
            <button type="button" className="button secondary" onClick={closeAiBuilder}>Volver a sitios</button></main>) :
        <div className="account-shell">
          <header className="account-topbar">
            <button className="account-brand" aria-label="Forma · Dashboard" onClick={showDashboard}><Layers2 size={22} strokeWidth={2.2} />Forma</button>
            <div className="account-topbar-divider" /><span className="account-topbar-label">Dashboard</span>
            {accountMenu ? <div className="account-topbar-end">{accountMenu}</div> :
              <span className="account-local"><HardDrive size={15} />En este navegador</span>}
          </header>
          {shell}
        </div>}
      {current && route.type !== 'editor' && route.type !== 'preview' &&
        (route.type === 'settings' ? site && !site.archivedAt && allowedSettings &&
          <FormaAssistant scope="sites" scopeId={site.id} role={role} context={{ surface: 'settings', section: route.section ?? 'general' }} /> :
          sidebarSpace && <FormaAssistant scope="workspaces" scopeId={sidebarSpace.id} role={sidebarSpace.role} context={{ surface: route.type }} />)}
    </div>
    {current && error && <div className="toast account-toast" role="alert"><CircleAlert size={17} /><span>{error}</span>
      <button className="icon-button" aria-label="Cerrar aviso" onClick={() => setError('')}><X size={16} /></button></div>}
    {user && creatingWorkspace && <CreateWorkspaceDialog onCreate={addWorkspace} onClose={() => setCreatingWorkspace(false)} />}
    {themeOpen && <ThemeDialog control={theme} onClose={() => setThemeOpen(false)} />}
    {sharingSite && route.type === 'sites' && workspace?.sites.some(item => item.id === sharingSite.id) &&
      <SiteShareDialog key={sharingSite.id} siteId={sharingSite.id} name={sharingSite.name} onClose={() => setSharingSite(undefined)} />}
    {pending && <Modal title="Hay cambios sin guardar" onClose={() => setPending(undefined)}>
      <div className="modal-body"><p>Guarda los cambios en esta pantalla o sal del borrador.</p></div>
      <div className="modal-actions"><button className="button secondary" onClick={() => setPending(undefined)}>Seguir editando</button>
        <button className="button primary" onClick={() => void navigate(pending.route, pending.history, true)}>Salir del borrador</button></div>
    </Modal>}
  </Suspense>;
}
