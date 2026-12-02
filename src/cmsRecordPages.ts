import type { CmsRecordsPage } from '../shared/cmsPublishing';
import { api, ApiError, cloudUser, onCloud, subscribeCloudUser } from './cloudClient';

interface PageEntry {
  value?: { page: CmsRecordsPage; publication: string; storedAt: number; freshUntil: number };
  pending?: { publication: string; controller: AbortController; result: Promise<CmsRecordsPage> };
}

const freshFor = 30_000;
const retainFor = 5 * 60_000;
const maxQueries = 48;
const actorId = () => cloudUser()?.id;

export function cmsRecordsAccessLost(cause: unknown): cause is ApiError {
  return cause instanceof ApiError && [401, 403, 404, 410].includes(cause.status);
}

function createPageSource(remove: () => void) {
  const actor = actorId();
  const pages = new Map<string, PageEntry>();
  const listeners = new Set<() => void>();
  let snapshot: { revision: number; denial?: string } = { revision: 0 };
  let expiration: ReturnType<typeof setTimeout> | undefined;

  function invalidate(discard = false, denial = discard ? undefined : snapshot.denial) {
    for (const entry of pages.values()) {
      entry.pending?.controller.abort();
      entry.pending = undefined;
      if (entry.value) entry.value.freshUntil = 0;
    }
    if (discard) pages.clear();
    snapshot = { revision: snapshot.revision + 1, denial };
    for (const listener of listeners) listener();
  }

  function prune() {
    const oldest = Date.now() - retainFor;
    for (const [key, entry] of pages) {
      if (pages.size > maxQueries || (!entry.pending && (entry.value?.storedAt ?? 0) < oldest)) {
        entry.pending?.controller.abort();
        pages.delete(key);
      }
    }
  }

  function cached(url: string) {
    const value = pages.get(url)?.value;
    if (actor === actorId() && !snapshot.denial && value && Date.now() - value.storedAt < retainFor) return value.page;
  }

  function fresh(url: string, publication: string) {
    const value = pages.get(url)?.value;
    if (value?.publication === publication && value.freshUntil > Date.now()) return cached(url);
  }

  function read(url: string, publication: string, force = false) {
    if (!actor || actor !== actorId() || snapshot.denial) return Promise.reject(new ApiError(403, snapshot.denial || 'Cambió la cuenta.'));
    const entry = pages.get(url) ?? {};
    // Insertion order keeps recently visited queries while bounding searches and cached pages.
    pages.delete(url);
    pages.set(url, entry);
    if (entry.pending?.publication === publication) return entry.pending.result;
    const saved = !force && fresh(url, publication);
    if (saved) return Promise.resolve(saved);
    entry.pending?.controller.abort();
    const controller = new AbortController();
    const result = api<CmsRecordsPage>(url, { signal: controller.signal }).then(page => {
      controller.signal.throwIfAborted();
      const storedAt = Date.now();
      entry.value = { page, publication, storedAt, freshUntil: storedAt + freshFor };
      return page;
    }).catch(cause => {
      if (!controller.signal.aborted && cmsRecordsAccessLost(cause)) {
        entry.value = undefined;
        // A removed collection can still be in a prefetched sidebar without revoking the site.
        if (cause.status !== 404 || cause.message !== 'Colección no disponible.') invalidate(true, cause.message);
      }
      throw cause;
    }).finally(() => {
      if (entry.pending?.controller === controller) entry.pending = undefined;
      prune();
    });
    entry.pending = { publication, controller, result };
    prune();
    return result;
  }

  return {
    cached, fresh, read, invalidate,
    status: () => snapshot,
    subscribe(listener: () => void) {
      clearTimeout(expiration);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) expiration = setTimeout(() => { invalidate(true); remove(); }, retainFor);
      };
    },
  };
}

const sources = new Map<string, ReturnType<typeof createPageSource>>();
let owner = actorId();

export function cmsRecordPages(siteId: string) {
  const existing = sources.get(siteId);
  if (existing) return existing;
  const source = createPageSource(() => {
    if (sources.get(siteId) === source) sources.delete(siteId);
  });
  sources.set(siteId, source);
  return source;
}

subscribeCloudUser(() => {
  if (owner === actorId()) return;
  owner = actorId();
  for (const source of sources.values()) source.invalidate(true);
  sources.clear();
});
onCloud('changed', event => sources.get((event as CustomEvent<string>).detail)?.invalidate());
onCloud('resources-synced', event => sources.get((event as CustomEvent<string>).detail)?.invalidate());
onCloud('role-changed', event => sources.get((event as CustomEvent<string>).detail)?.invalidate(true));
onCloud('revoked', event => sources.get((event as CustomEvent<string>).detail)?.invalidate(true, 'Ya no tenés acceso a los registros del sitio.'));
