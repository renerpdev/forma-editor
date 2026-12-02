import type { Snapshot } from '../shared/documents';
import type { SitePreviewResponse } from '../shared/sitePreview';
import { readCachedSite, type SiteSummary } from './accountStore';
import { api, ApiError } from './cloudClient';
import { requireStorageScope, withRecords } from './records';

interface CachedPreview {
  version: 1;
  seq?: number;
  revision?: string;
  html: string | null;
}
export type PreviewState = 'ready' | 'empty' | 'unavailable';
type Display = (source: string) => Promise<PreviewState>;

export async function loadSitePreview({id: site, seq, pendingCreation}: Pick<SiteSummary, 'id' | 'seq' | 'pendingCreation'>, actor: string, online: boolean,
  signal: AbortSignal, display: Display) {
  const key = 'site-preview:' + site;
  const queue = 'queue:' + site;
  let cacheable = true;
  const check = () => { signal.throwIfAborted(); requireStorageScope(actor); };
  check();
  const { cached, pending } = await withRecords([key, queue], 'readonly', records => ({
    cached: (records[key] as CachedPreview | undefined)?.version === 1 ? records[key] as CachedPreview : undefined,
    pending: !!records[queue],
  }));
  check();
  async function showCached() {
    if (cached?.html && await display(cached.html) === 'unavailable' && online) await save();
  }
  async function firstDesign(snapshot: Snapshot) {
    const { sitePreviewDocuments } = await import('./workspace');
    check();
    for (const html of sitePreviewDocuments(snapshot, site)) {
      check();
      const state = await display(html);
      if (state === 'ready') return html;
      if (state === 'unavailable') cacheable = false;
    }
    return null;
  }
  async function save(value?: CachedPreview) {
    check();
    // Large designs can still be displayed without filling the account's offline storage.
    await withRecords([key], 'readwrite', (rows, write) => {
      check();
      const previous = rows[key] as CachedPreview | undefined;
      if (previous?.seq !== undefined && value?.seq !== undefined && previous.seq > value.seq) return;
      write(key, value && cacheable && (value.html?.length ?? 0) <= 512_000 ? value : undefined);
    }, true).catch(() => {});
  }
  async function showLocal() {
    const doc = await readCachedSite(site);
    check();
    if (!doc || doc.loadError) return false;
    if (cached?.revision === doc.revision) await showCached();
    else {
      const html = await firstDesign(doc.current);
      await save({ version: 1, revision: doc.revision, html });
    }
    return true;
  }
  if (!actor || pendingCreation || pending || !online) {
    if (!online && actor && !pending && !pendingCreation && cached?.seq !== undefined && cached.seq === seq) return showCached();
    if (await showLocal()) return;
    if (!online) return showCached();
    if (!actor || pendingCreation) return;
  }
  try {
    let offset: number | null = 0;
    let revision: number | undefined;
    while (offset !== null) {
      check();
      const query: string = offset ? '?offset=' + offset : cached?.seq !== undefined ? '?known=' + cached.seq : '';
      const batch: SitePreviewResponse = await api('/sites/' + encodeURIComponent(site) + '/card-preview' + query, { signal });
      check();
      if ('unchanged' in batch) return showCached();
      if (offset && revision !== batch.seq) { offset = 0; continue; }
      revision = batch.seq;
      const html = batch.snapshot ? await firstDesign(batch.snapshot) : null;
      if (html || batch.next === null) return save({ version: 1, seq: batch.seq, html });
      offset = batch.next;
    }
  } catch (error) {
    if (error instanceof ApiError && [401,403,404,410].includes(error.status)) await save();
    if (error instanceof TypeError && !signal.aborted) {
      check();
      if (cached) return showCached();
      if (await showLocal()) return;
    }
    throw error;
  }
}
