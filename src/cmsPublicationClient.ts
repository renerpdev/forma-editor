import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { validCmsSelection, type CmsQueueChange, type CmsRecordSelection, type CmsRecordsPage, type CmsRecordsQuery } from '../shared/cmsPublishing';
import { announceCloudChange, api, cloudUser, subscribeCloudUser, syncNow } from './cloudClient';
import type { Collection } from './model';
import { publishSite, syncPublicationDraft } from './publishing';
import { destinationDomain, invalidatePublications, usePublicationStatus, type PublishingSite } from './publishingStore';
import type { Environment } from '../shared/publishTypes';
import { cmsRecordPages, cmsRecordsAccessLost } from './cmsRecordPages';

type Query = Omit<CmsRecordsQuery, 'collectionId' | 'domain'>;
interface Result { key: string; pending?: boolean; error?: string; offline?: boolean }
const currentActor = () => cloudUser()?.id;
const ordering = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
const recordsEndpoint = (siteId: string) => '/sites/' + encodeURIComponent(siteId) + '/cms/records';

function publicationDomains(site?: PublishingSite) {
  return { preview: site?.previewEnabled === false ? '' : destinationDomain(site,'preview'), production: destinationDomain(site,'production') };
}

function publicationVersion(site: PublishingSite | undefined, environment: Environment) {
  return JSON.stringify([site?.live[environment]?.id, site?.runs[environment]?.state]);
}

function recordsUrl(siteId: string, collectionId: string, environment: Environment, domain: string, query: Omit<Query, 'environment'>) {
  const params = new URLSearchParams({ collectionId, environment, domain, search: query.search?.trim() || '', status: query.status ?? 'all',
    sort: query.sort ?? 'name', direction: query.direction ?? 'asc', page: String(query.page ?? 1), pageSize: String(query.pageSize ?? 50) });
  if (query.entryId) params.set('entryId', query.entryId);
  for (const filter of ['indexing','publishedWithin','createdWithin','modifiedWithin'] as const)
    if (query[filter] && query[filter] !== 'all') params.set(filter, query[filter]);
  return recordsEndpoint(siteId) + '?' + params;
}

export function useCmsCollectionPrefetch(siteId: string, environment: Environment, query: Omit<Query, 'environment'>, enabled: boolean) {
  const actor = useSyncExternalStore(subscribeCloudUser, currentActor);
  const { site } = usePublicationStatus(siteId, enabled);
  const source = cmsRecordPages(siteId);
  const status = useSyncExternalStore(source.subscribe, source.status);
  const ready = enabled && !!actor && !!site && !status.denial;
  const domain = publicationDomains(site)[environment];
  const publication = publicationVersion(site, environment);
  return useCallback((collectionId: string) => {
    if (!ready || !navigator.onLine) return;
    const url = recordsUrl(siteId, collectionId, environment, domain, query);
    void source.read(url, publication).catch(() => {});
  }, [source, status, ready, siteId, environment, domain, publication, query]);
}

export async function lookupCmsRecord(siteId: string, collectionId: string, entryId: string, environment: Environment, domain: string) {
  await syncPublicationDraft(siteId);
  const params = new URLSearchParams({ collectionId, entryId, environment, domain, pageSize:'1' });
  const page = await api<CmsRecordsPage>(recordsEndpoint(siteId) + '?' + params);
  const record = page.items.find(row => row.id === entryId);
  if (!record) throw new Error('El registro cambió. Actualizá la colección antes de publicar.');
  return record;
}

function localRecords(collection: Collection, query: Query): CmsRecordsPage {
  const title = collection.fields.find(field => field.type === 'text')?.key;
  const search = query.search?.trim().toLocaleLowerCase('es') ?? '';
  const needsOnlineFilter = [query.publishedWithin,query.createdWithin,query.modifiedWithin,query.indexing].some(value => value && value !== 'all');
  const items = collection.entries.filter(entry => !needsOnlineFilter && (!query.entryId || entry.id === query.entryId) &&
    (!query.status || query.status === 'all' || (query.status === 'archived' && entry.archived))).map(entry => ({
    id: entry.id, key: 'entry/' + collection.id + '/' + entry.id, slug: entry.slug, name: (title && entry.values[title]) || entry.slug,
    revision: 0, queueToken: null, status: entry.archived ? 'archived' as const : 'draft' as const, removed: false, queued: false,
    archived: entry.archived === true, noIndex: entry.noIndex === true, requiresPublisher: true,
    createdAt: null, modifiedAt: null, publishedAt: null,
  })).filter(row => (row.name+' '+row.slug).toLocaleLowerCase('es').includes(search));
  const column = query.sort === 'slug' ? 'slug' : 'name';
  items.sort((a,b) => (query.direction === 'desc' ? -1 : 1) * (ordering.compare(a[column],b[column]) || ordering.compare(a.id,b.id)));
  const pageSize = query.pageSize ?? 50;
  const page = Math.max(1,Math.min(query.page ?? 1, Math.ceil(items.length/pageSize)));
  return { items: items.slice((page-1)*pageSize,page*pageSize), total: items.length, page, pageSize };
}

export function useCmsPublication(siteId: string, collection: Collection, query: Query, beforeChange?: () => Promise<void>, enabled = true) {
  const actor = useSyncExternalStore(subscribeCloudUser, currentActor);
  const { site } = usePublicationStatus(siteId, enabled);
  const domains = publicationDomains(site);
  const env = query.environment, domain = domains[env];
  const source = cmsRecordPages(siteId);
  const { revision, denial } = useSyncExternalStore(source.subscribe, source.status);
  const [online,setOnline] = useState(() => navigator.onLine);
  const [result,setResult] = useState<Result>();
  const [busy,setBusy] = useState(false);
  const writing = useRef(false);
  const lifecycle = useRef<{ signature: string; requestId: string } | null>(null);
  const [search,setSearch] = useState(query.search || '');
  const refresh = useCallback(() => source.invalidate(), [source]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.search || ''), 180);
    return () => clearTimeout(timer);
  }, [query.search]);
  useEffect(() => {
    if (!enabled) return;
    const connection = () => setOnline(navigator.onLine);
    const reconnect = () => { connection(); refresh(); };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', connection);
    connection();
    return () => {
      window.removeEventListener('online',reconnect); window.removeEventListener('offline',connection);
    };
  }, [enabled, refresh]);
  const url = recordsUrl(siteId, collection.id, env, domain, { ...query, search });
  const publication = publicationVersion(site, env);
  const key = JSON.stringify([actor, url, publication, revision]);
  useEffect(() => {
    if (!enabled || !online || !actor || denial) return;
    let active = true;
    let attempt = 0;
    function load(force = false) {
      const reading = ++attempt;
      const current = () => active && reading === attempt && source.status().revision === revision;
      setResult({ key, pending: force || !source.fresh(url, publication) });
      void source.read(url, publication, force).then(() => {
        if (current()) setResult({ key });
      }).catch(cause => {
        if (current()) setResult({ key, offline: cause instanceof TypeError,
          error: cause instanceof Error ? cause.message : 'No se pudieron cargar los registros.' });
      });
    }
    load();
    const revalidate = () => load(true);
    window.addEventListener('focus', revalidate);
    // A navigation drops its observer while the shared request finishes warming the page.
    return () => { active = false; window.removeEventListener('focus', revalidate); };
  }, [enabled, online, actor, denial, key, url, publication, revision, source]);

  const matching = result?.key === key ? result : undefined;
  const localOnly = !denial && (!actor || !online || !!matching?.offline);
  const fallback = useMemo(() => enabled && localOnly ? localRecords(collection, query) : undefined,
    [enabled, localOnly, collection, query.page, query.pageSize, query.sort, query.direction, query.status, query.search,
      query.entryId,query.indexing,query.publishedWithin,query.createdWithin,query.modifiedWithin]);
  async function act(action: 'queue' | 'dequeue' | 'publish' | 'unpublish' | 'archive' | 'unarchive' | 'delete', rows: CmsRecordSelection[]) {
    if (writing.current) throw new Error('Esperá a que termine la operación actual.');
    if (!actor || !online || localOnly || denial) throw new Error('Conectate a Forma para actualizar estos registros.');
    const editorial = action === 'archive' || action === 'unarchive' || action === 'delete';
    if (!editorial && !domain) throw new Error('Elegí un dominio configurado para este sitio.');
    const entries = rows.map(({key,revision,queueToken}) => ({key,revision,queueToken}));
    if (!validCmsSelection(entries)) throw new Error('Revisá la selección de registros.');
    writing.current = true; setBusy(true);
    let discard = false;
    try {
      await beforeChange?.();
      if (currentActor() !== actor) throw new Error('Cambió la cuenta.');
      if (action === 'publish' || action === 'unpublish')
        await publishSite(siteId,[env],() => {},domains,entries,action === 'unpublish' ? 'unpublish' : undefined);
      else if (editorial) {
        await syncPublicationDraft(siteId);
        const selected = entries.map(({key,revision}) => ({key,revision})).sort((a,b) => a.key.localeCompare(b.key));
        const signature = JSON.stringify([actor,siteId,action,selected]);
        if (lifecycle.current?.signature !== signature) lifecycle.current = { signature,requestId:crypto.randomUUID() };
        await api('/sites/' + encodeURIComponent(siteId) + '/cms/lifecycle', {method:'POST',
          body:JSON.stringify({action,entries:selected,requestId:lifecycle.current.requestId})});
        lifecycle.current = null;
        invalidatePublications(siteId,'release');
        await syncNow(siteId);
        announceCloudChange(siteId);
      } else {
        await syncPublicationDraft(siteId);
        const change: CmsQueueChange = { environment:env, domain, action:action === 'queue' ? 'enqueue' : 'dequeue', entries };
        await api(recordsEndpoint(siteId), { method:'PATCH', body:JSON.stringify(change) });
      }
    } catch (cause) {
      discard = cmsRecordsAccessLost(cause);
      throw cause;
    } finally { writing.current = false; setBusy(false); source.invalidate(discard); }
  }
  const page = fallback ?? source.cached(url);
  return { page, domains, localOnly, loading: enabled && !localOnly && !denial && (matching ? !!matching.pending : !page),
    error: denial ?? matching?.error ?? '', busy, refresh, act };
}
