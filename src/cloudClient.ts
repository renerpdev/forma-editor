import type { Snapshot } from '../shared/documents';
import { withRecords, useStorageScope, clearScopedStorage, requireStorageScope } from './records';
import type { AccountWorkspace, SiteDocument, SiteSummary, WorkspaceSettingsUpdate, WorkspaceSummary } from './accountStore';
import { cachedWorkspace, cacheWorkspace, forgetSite, pendingSiteIds, writeDirectory } from './workspaceCache';
export interface CloudUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  emailVerified: boolean;
  aiAvailable?: boolean;
  aiImagesAvailable?: boolean;
  validUntil?: string;
}
export type SyncStatus =
  | 'Sincronizado'
  | 'Guardado en este dispositivo'
  | 'Sincronizando…'
  | 'Sin conexión'
  | 'Conflicto'
  | 'Error de sincronización';
let user: CloudUser | undefined;
let worker: Worker | undefined;
class WorkerUnavailable extends Error {}
const queued = new Map<string, ReturnType<typeof setTimeout>>();
const statuses = new Map<string, { label: SyncStatus; detail?: string }>();
const listeners = new EventTarget();
let counter = 0;
const savedEdits = new Map<number, { resolve: (v: SiteDocument) => void; reject: (e: Error) => void }>();
const waiters = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
export const cloudUser = () => user;
export const subscribeCloudUser = (listener: () => void) => onCloud('identity', listener);

export function updateCloudIdentity(actor: string, identity: Pick<CloudUser, 'name' | 'image'>, notifyTabs = true) {
  if (!user || user.id !== actor || (user.name === identity.name && user.image === identity.image)) return;
  user = { ...user, name: identity.name, image: identity.image ?? null };
  try { localStorage.setItem('forma-person', JSON.stringify(user)); } catch { /* The current session still has the new profile. */ }
  listeners.dispatchEvent(new Event('identity'));
  if (notifyTabs) {
    const channel = new BroadcastChannel('forma-session');
    channel.postMessage({ profile: actor });
    channel.close();
  }
}
export function setCloudUser(next?: CloudUser) {
  if (user?.id !== next?.id) {
    worker?.terminate();
    worker = undefined;
    for (const t of queued.values()) clearTimeout(t);
    queued.clear();
    statuses.clear();
    for (const w of savedEdits.values()) w.reject(new Error('Cambió la cuenta.'));
    savedEdits.clear();
    for (const w of waiters.values()) w.reject(new Error('Cambió la cuenta.'));
    waiters.clear();
  }
  user = next;
  useStorageScope(next?.id ?? '');
  listeners.dispatchEvent(new Event('identity'));
  if ('serviceWorker' in navigator) {
    const current = next?.id ?? '';
    void navigator.serviceWorker.ready.then((reg) => {
      if (current === (user?.id ?? ''))
        reg.active?.postMessage({ type: 'media-account', account: current });
    });
  }
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const actor = user?.id;
  const headers = new Headers(init.headers);
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  if (user) headers.set('X-Forma-User', user.id);
  const response = await fetch('/api' + path, {
    ...init,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('No se pudo conectar con la API de Forma.');
  const data = await response.json();
  if (actor !== user?.id) throw new Error('Cambió la cuenta.');
  if (!response.ok) {
    if (response.status === 401 && user) window.dispatchEvent(new Event('forma-session-ended'));
    throw new ApiError(response.status, data.message || 'No se pudo completar la operación.');
  }
  return data;
}
export function onCloud(event: string, fn: EventListener) {
  listeners.addEventListener(event, fn);
  return () => listeners.removeEventListener(event, fn);
}
export const announceCloudChange = (site: string) =>
  listeners.dispatchEvent(new CustomEvent('changed', { detail: site }));
export const syncStatus = (site: string) => statuses.get(site);
export function cloudWorker() {
  if (!user) throw Error('Inicia sesión.');
  if (worker) return worker;
  worker = new Worker(new URL('./syncWorker.ts', import.meta.url), { type: 'module' });
  const instance = worker;
  function failed() {
    if (worker !== instance) return;
    instance.terminate();
    worker = undefined;
    const error = new WorkerUnavailable('La sincronización se reintentará al recuperar la conexión.');
    for (const [, entry] of waiters) entry.reject(error);
    waiters.clear();
    for (const [, entry] of savedEdits) entry.reject(error);
    savedEdits.clear();
  }
  const starting = setTimeout(failed, 10000);
  instance.onerror = () => {
    clearTimeout(starting);
    failed();
  };
  instance.onmessageerror = () => {
    clearTimeout(starting);
    failed();
  };
  worker.onmessage = ({ data }) => {
    if (worker !== instance) return;
    if (data.type === 'ready') clearTimeout(starting);
    if (data.type === 'status') {
      statuses.set(data.site, { label: data.label, detail: data.detail });
      listeners.dispatchEvent(new Event('status'));
    }
    if (data.type === 'saved') {
      const pending = savedEdits.get(data.id);
      if (pending) {
        savedEdits.delete(data.id);
        if (data.error) pending.reject(new Error(data.error));
        else pending.resolve(data.doc);
      }
    }
    if (data.type === 'reschedule') cloudSync(data.site);
    if (data.type === 'registered') listeners.dispatchEvent(new Event('registered'));
    if (data.type === 'design-ready') listeners.dispatchEvent(new Event('design:' + data.site));
    if (data.type === 'changed') announceCloudChange(data.site);
    if (data.type === 'revoked' || data.type === 'role-changed' || data.type === 'resources-synced')
      listeners.dispatchEvent(new CustomEvent(data.type, { detail: data.site }));
    if (data.type === 'expired') window.dispatchEvent(new Event('forma-session-ended'));
    if (data.reply) {
      const waiter = waiters.get(data.reply);
      if (waiter) {
        waiters.delete(data.reply);
        if (data.error) waiter.reject(new Error(data.error));
        else waiter.resolve();
      }
    }
  };
  worker.postMessage({ type: 'init', user: user.id });
  return worker;
}
export async function saveEditorRevision(
  site: string,
  current: Snapshot,
  revision: string | undefined,
  basis: Snapshot,
  summary: SiteSummary,
  workspaceKey: string,
  recovery?: Snapshot,
) {
  const payload = { site, current, revision, basis, summary, workspaceKey, recovery };
  try {
    return await new Promise<SiteDocument>((resolve, reject) => {
      const w = cloudWorker(),
        id = ++counter;
      savedEdits.set(id, { resolve, reject });
      w.postMessage({ type: 'save-editor', id, ...payload });
    });
  } catch (e) {
    if (!(e instanceof WorkerUnavailable)) throw e;
    const { saveEditor } = await import('./editorCache');
    const { doc, changed, reload } = await saveEditor(payload);
    if (reload) announceCloudChange(site);
    if (changed) cloudSync(site);
    return doc;
  }
}
export function syncNow(site: string, choice?: 'local' | 'remote') {
  return new Promise<void>((resolve, reject) => {
    const id = ++counter;
    waiters.set(id, { resolve, reject });
    cloudWorker().postMessage({ type: 'sync', site, id, choice });
  });
}
export function cloudSync(site: string) {
  if (!user) return;
  statuses.set(site, { label: 'Guardado en este dispositivo' });
  listeners.dispatchEvent(new Event('status'));
  if (queued.has(site)) return;
  queued.set(
    site,
    setTimeout(() => {
      queued.delete(site);
      void syncNow(site).catch(() => {});
    }, 450),
  );
}
export async function ensureSite(site: string) {
  const actor = user?.id;
  if (!actor) return;
  const local = await withRecords(
    ['site:' + site],
    'readonly',
    (r) => r['site:' + site] as SiteDocument | undefined,
  );
  requireStorageScope(actor);
  if (local) {
    cloudSync(site);
    return local;
  }
  let off: () => void = () => {};
  const available = new Promise<void>((resolve) => {
    off = onCloud('design:' + site, () => resolve());
  });
  try {
    await Promise.race([available, syncNow(site)]);
  } finally {
    off();
  }
}
export async function refreshDirectory() {
  const actor = user!.id;
  const { workspaces } = await api<{ workspaces: WorkspaceSummary[] }>('/workspaces');
  requireStorageScope(actor);
  await writeDirectory(workspaces);
  return workspaces;
}

export async function refreshWorkspace(space: string) {
  const actor = user!.id;
  const local = await cachedWorkspace(space, actor);
  const registeredBeforeRequest = new Set(local?.sites.filter((s) => !s.pendingCreation).map((s) => s.id));
  requireStorageScope(actor);
  const remote = await api<AccountWorkspace>('/workspaces/' + encodeURIComponent(space));
  return cacheWorkspace(remote, actor, { registeredBeforeRequest });
}

export async function createWorkspace(name: string, requestId: string) {
  const actor = user!.id;
  const remote = await api<AccountWorkspace>('/workspaces', { method: 'POST', body: JSON.stringify({ name, requestId }) });
  return cacheWorkspace(remote, actor, { updateDirectory: true });
}

export async function patchWorkspace(space: string, changes: WorkspaceSettingsUpdate | { archived: boolean }) {
  const actor = user!.id;
  const remote = await api<AccountWorkspace>('/workspaces/' + encodeURIComponent(space), {
    method: 'PATCH', body: JSON.stringify(changes),
  });
  const updated = await cacheWorkspace(remote, actor, { updateDirectory: true });
  if ('archived' in changes) {
    const channel = new BroadcastChannel('forma-workspaces');
    channel.postMessage({ actor, archiveChanged: space });
    channel.close();
  }
  return updated;
}

export async function resumePendingSync() {
  if (!user || !navigator.onLine) return;
  const actor = user.id;
  const pending = await pendingSiteIds(actor);
  if (user?.id === actor) for (const site of pending) cloudSync(site);
}

export async function deleteSite(site: string, space: string) {
  const actor = user!.id;
  const remove = async () => {
    requireStorageScope(actor);
    const response = await api<{ deleted: boolean }>('/sites/' + encodeURIComponent(site), { method: 'DELETE' });
    const workspace = await forgetSite(site, space, actor);
    const timeout = queued.get(site);
    if (timeout) clearTimeout(timeout);
    queued.delete(site);
    statuses.delete(site);
    if ('caches' in window) {
      const media = await caches.open('forma-media-' + actor);
      const prefix = '/api/sites/' + site + '/assets/';
      const matches = (await media.keys()).filter((request) => new URL(request.url).pathname.startsWith(prefix));
      await Promise.all(matches.map((request) => media.delete(request)));
    }
    const channel = new BroadcastChannel('forma-workspaces');
    channel.postMessage({ actor, removed: site });
    channel.close();
    return { workspace, deleted: response.deleted };
  };
  // Serialize with all worker uploads, including those running in another tab.
  return navigator.locks ? navigator.locks.request('forma-sync:' + actor + ':' + site, remove) : remove();
}

export async function logout() {
  const actor = user!.id;
  if ((await pendingSiteIds(actor)).length) {
    if (
      !window.confirm(
        'Quedan cambios en este dispositivo. ¿Descartar esos cambios locales y cerrar sesión?',
      )
    )
      return;
  }
  await api('/auth/sign-out', { method: 'POST', body: '{}' });
  const clearing = clearScopedStorage();
  setCloudUser();
  const channel = new BroadcastChannel('forma-session');
  channel.postMessage({ logout: actor });
  channel.close();
  localStorage.removeItem('forma-person');
  await Promise.all([clearing, 'caches' in window && caches.delete('forma-media-' + actor)]);
  location.assign('/login');
}
