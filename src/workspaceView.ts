import { type AccountWorkspace, type SiteSummary, type WorkspaceSummary } from './accountStore';
import { selectedWorkspace, type AccountRoute } from './accountRoutes';
import { api, ApiError, refreshDirectory, refreshWorkspace } from './cloudClient';
import { requireStorageScope } from './records';
import { cachedDirectory, cachedSiteWorkspace, cachedWorkspace } from './workspaceCache';

export interface WorkspaceView {
  workspace?: AccountWorkspace | WorkspaceSummary;
  directory: WorkspaceSummary[];
}

function activeWorkspace(spaces: WorkspaceSummary[], preferred: string) {
  return spaces.find(space => space.id === preferred && !space.archivedAt) ?? spaces.find(space => !space.archivedAt);
}

async function loadDirectory(actor: string, activeId: string, show: (view: WorkspaceView) => void) {
  function present(spaces: WorkspaceSummary[]) {
    requireStorageScope(actor);
    show({ workspace: activeWorkspace(spaces, activeId), directory: spaces });
  }
  if (navigator.onLine) {
    try { return present(await refreshDirectory()); }
    catch (cause) { if (!(cause instanceof TypeError)) throw cause; }
  }
  const saved = await cachedDirectory();
  if (saved?.length) return present(saved);
  throw new Error('Conéctate para cargar tus espacios por primera vez.');
}

export async function loadWorkspaceView(route: AccountRoute, actor: string, show: (view: WorkspaceView) => void) {
  const siteId = 'siteId' in route ? route.siteId : undefined;
  const explicit = 'workspaceId' in route && route.workspaceId;
  let space = explicit || selectedWorkspace(actor);
  if (space === 'default') space = actor;
  if (route.type === 'workspaces' || route.type === 'account') return loadDirectory(actor, space, show);
  function destination(spaces: WorkspaceSummary[], preferred: string) {
    if (siteId) return preferred;
    if (!explicit) return activeWorkspace(spaces, preferred)?.id;
    if (route.type !== 'workspace' && spaces.some(w => w.id === preferred && w.archivedAt)) return undefined;
    return preferred;
  }
  const directory = await cachedDirectory();
  requireStorageScope(actor);
  if (siteId) space = (await cachedSiteWorkspace(siteId)) ?? space;
  requireStorageScope(actor);
  const cachedDestination = directory ? destination(directory, space) : space;
  if (!cachedDestination && directory && !navigator.onLine) return show({ directory });
  space = cachedDestination ?? space;
  let cached = await cachedWorkspace(space, actor);
  const containsSite = (w?: AccountWorkspace) => !!w && (!siteId || w.sites.some((s) => s.id === siteId));
  const member = (spaces: WorkspaceSummary[], id: string) => spaces.some((w) => w.id === id);
  if (siteId && !containsSite(cached) && space !== actor) {
    requireStorageScope(actor);
    const personal = await cachedWorkspace(actor, actor);
    if (containsSite(personal)) { cached = personal; space = actor; }
  }
  const hasCache = !!cachedDestination && !!cached && containsSite(cached) && (!directory || member(directory, space));
  const knownMembership = directory?.find(entry => entry.id === space);
  const savedView = cached && hasCache ? {
    workspace: { ...cached, ...knownMembership }, directory: directory ?? [cached],
  } : undefined;
  // Online settings show administrative controls only after checking the current membership.
  const checkAccess = route.type === 'workspace' || route.type === 'team' || route.type === 'editor' ||
    route.type === 'settings' || route.type === 'new-ai-site';
  if (savedView && (!navigator.onLine || !checkAccess)) show(savedView);
  if (!navigator.onLine) {
    if (hasCache) return;
    throw new Error('Conéctate para abrir este espacio o sitio por primera vez.');
  }
  try {
    requireStorageScope(actor);
    const spaces = await refreshDirectory();
    requireStorageScope(actor);
    const next = destination(spaces, space);
    if (!next) return show({ directory: spaces });
    space = next;
    async function locateSite() {
      const metadata = await api<SiteSummary>('/sites/' + encodeURIComponent(siteId!));
      return metadata.workspaceId ?? actor;
    }
    if (siteId && (!hasCache || !member(spaces, space))) space = await locateSite();
    else if (!member(spaces, space)) {
      if (explicit) throw new ApiError(404, 'No tienes acceso a este espacio.');
      space = actor;
    }
    requireStorageScope(actor);
    let workspace = await refreshWorkspace(space);
    if (siteId && !containsSite(workspace)) {
      const actual = await locateSite();
      if (actual !== space) workspace = await refreshWorkspace(actual);
      if (!containsSite(workspace)) throw new ApiError(404, 'No tienes acceso a este sitio.');
    }
    show({ workspace, directory: spaces });
  } catch (e) {
    if (savedView && !(e instanceof ApiError) && (e instanceof TypeError || !navigator.onLine)) {
      if (checkAccess) show(savedView);
      return;
    }
    throw e;
  }
}
