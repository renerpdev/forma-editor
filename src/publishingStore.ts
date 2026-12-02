import type { Environment, PublishRun } from '../shared/publishTypes';
import { useCallback, useSyncExternalStore } from 'react';
import { api, ApiError, cloudUser, onCloud, subscribeCloudUser } from './cloudClient';

export type { PublishRun } from '../shared/publishTypes';

export interface PublishingSite {
  hosting: 'pending' | 'ready' | 'deleting' | 'unavailable';
  domain?: string;
  stagingDomain?: string;
  previewEnabled?: boolean;
  productionBusy?: boolean;
  previewBusy?: boolean;
  runs: Partial<Record<Environment, PublishRun>>;
  live: Partial<Record<Environment, { id: string; host: string; at: number }>>;
}

export function destinationDomain(site: PublishingSite | undefined, environment: Environment) {
  return (environment === 'preview' ? site?.stagingDomain : site?.domain) || '';
}

export function destinationBusy(site: PublishingSite | undefined, environment: Environment) {
  return unfinished(site?.runs[environment]) || Boolean(environment === 'preview' ? site?.previewBusy : site?.productionBusy);
}

export const unfinished = (run?: PublishRun) =>
  !!run && ['sending', 'pending', 'unknown', 'unpublishing'].includes(run.state);

interface PublicationStatus { site?: PublishingSite; error?: string }
interface CacheEntry {
  status: PublicationStatus;
  checkedAt: number;
  listeners: Set<() => void>;
  retainers: number;
  pending?: { controller: AbortController; result: Promise<PublishingSite> };
  timer?: ReturnType<typeof setTimeout>;
}

const empty: PublicationStatus = {};
const unavailable: PublishingSite = { hosting: 'unavailable', runs: {}, live: {} };
const local: PublicationStatus = { site: unavailable };
const entries = new Map<string, CacheEntry>();
const freshFor = 30_000;
const retainFor = 5 * 60_000;
const accountId = () => cloudUser()?.id;
let owner = accountId();

function entryFor(siteId: string) {
  let entry = entries.get(siteId);
  if (!entry) {
    entry = { status: empty, checkedAt: 0, listeners: new Set(), retainers: 0 };
    entries.set(siteId, entry);
  }
  return entry;
}

function pollDelay(site?: PublishingSite) {
  if (destinationBusy(site, 'preview') || destinationBusy(site, 'production')) return 3000;
  return site?.hosting === 'pending' ? 10000 : 0;
}

function schedule(siteId: string, entry: CacheEntry) {
  clearTimeout(entry.timer);
  if (entry.pending) return;
  if (!entry.listeners.size) {
    if (!entry.retainers) entry.timer = setTimeout(() => entries.delete(siteId), retainFor);
    return;
  }
  const delay = pollDelay(entry.status.site);
  if (delay) {
    const remaining = entry.status.error ? delay : Math.max(0, entry.checkedAt + delay - Date.now());
    entry.timer = setTimeout(() => refreshPublications(siteId), remaining);
  }
}

function notify(entry: CacheEntry) {
  for (const listener of entry.listeners) listener();
}

export function publishingSite(siteId: string, force = false): Promise<PublishingSite> {
  if (!accountId()) return Promise.resolve(unavailable);
  const entry = entryFor(siteId);
  if (entry.pending) return entry.pending.result;
  const { site, error } = entry.status;
  if (!force && site && !error && Date.now() - entry.checkedAt < (pollDelay(site) || freshFor))
    return Promise.resolve(site);

  clearTimeout(entry.timer);
  const controller = new AbortController();
  const result = api<PublishingSite>('/sites/' + encodeURIComponent(siteId) + '/releases', { signal: controller.signal })
    .then(site => {
      controller.signal.throwIfAborted();
      entry.status = { site };
      entry.checkedAt = Date.now();
      return site;
    }).catch(cause => {
      if (!controller.signal.aborted) {
        const denied = cause instanceof ApiError && [401,403,404,410].includes(cause.status);
        entry.status = { site: denied ? undefined : entry.status.site,
          error: cause instanceof Error ? cause.message : 'No se pudo comprobar la publicación.' };
      }
      throw cause;
    }).finally(() => {
      if (entry.pending?.controller !== controller) return;
      entry.pending = undefined;
      schedule(siteId, entry);
      notify(entry);
    });
  entry.pending = { controller, result };
  return result;
}

export function refreshPublications(siteId: string, force = true) {
  // Readers get the result or error through their subscription.
  void publishingSite(siteId, force).catch(() => {});
}

export function preloadPublications(siteId: string) {
  if (navigator.onLine) refreshPublications(siteId, false);
}

// Keep the current project's last response available during long editing sessions.
// Polling active deployments is reserved for a visible consumer.
export function retainPublications(siteId: string) {
  const entry = entryFor(siteId);
  entry.retainers++;
  const preload = () => preloadPublications(siteId);
  preload();
  schedule(siteId, entry);
  window.addEventListener('online', preload);
  return () => {
    window.removeEventListener('online', preload);
    entry.retainers--;
    if (entries.get(siteId) === entry) schedule(siteId, entry);
  };
}

function clearEntry(entry: CacheEntry, status: PublicationStatus) {
  clearTimeout(entry.timer);
  entry.pending?.controller.abort();
  entry.pending = undefined;
  entry.checkedAt = 0;
  entry.status = status;
  notify(entry);
}

function invalidateSite(siteId: string, discard: boolean) {
  const entry = entries.get(siteId);
  if (!entry) return;
  // A read started before a write must never put the old destination back in the cache.
  clearEntry(entry, discard ? empty : entry.status);
  if (entry.listeners.size || entry.retainers) refreshPublications(siteId);
  else entries.delete(siteId);
}

type PublicationChange = 'domains' | 'release';
const channel = typeof window !== 'undefined' && window.BroadcastChannel ? new BroadcastChannel('forma-publications') : undefined;
if (channel) channel.onmessage = ({ data }) => {
  if (owner && data?.actor === owner && typeof data.siteId === 'string' && (data.change === 'release' || data.change === 'domains'))
    invalidateSite(data.siteId, data.change === 'domains');
};

export function invalidatePublications(siteId: string, change: PublicationChange) {
  invalidateSite(siteId, change === 'domains');
  if (owner) channel?.postMessage({ actor: owner, siteId, change });
}

subscribeCloudUser(() => {
  if (owner === accountId()) return;
  owner = accountId();
  for (const entry of entries.values()) clearEntry(entry, empty);
  entries.clear();
});
onCloud('revoked', event => {
  const siteId = (event as CustomEvent<string>).detail;
  const entry = entries.get(siteId);
  if (!entry) return;
  clearEntry(entry, { error: 'Ya no tenés acceso a este sitio.' });
  if (!entry.listeners.size && !entry.retainers) entries.delete(siteId);
});
onCloud('role-changed', event => invalidateSite((event as CustomEvent<string>).detail, true));

export function usePublicationStatus(siteId: string, enabled = true) {
  const actor = useSyncExternalStore(subscribeCloudUser, accountId);
  const subscribe = useCallback((listener: () => void) => {
    if (!enabled || !actor) return () => {};
    const entry = entryFor(siteId);
    entry.listeners.add(listener);
    const revalidate = () => refreshPublications(siteId, false);
    revalidate();
    schedule(siteId, entry);
    window.addEventListener('focus', revalidate);
    window.addEventListener('online', revalidate);
    return () => {
      entry.listeners.delete(listener);
      window.removeEventListener('focus', revalidate);
      window.removeEventListener('online', revalidate);
      if (entries.get(siteId) === entry) schedule(siteId, entry);
    };
  }, [siteId, actor, enabled]);
  return useSyncExternalStore(subscribe, () => {
    if (!enabled) return empty;
    return actor ? entries.get(siteId)?.status ?? empty : local;
  });
}
