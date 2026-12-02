import type { PublishedSiteApps } from '../shared/publishedSiteApps';
import { api, ApiError, cloudUser } from './cloudClient';
import { requireStorageScope, withRecords } from './records';

export async function refreshExportApps(site: string, signal?: AbortSignal) {
  const actor = cloudUser()?.id;
  if (!actor) return undefined;
  const key = 'public-apps:' + site;
  const context = await api<PublishedSiteApps>('/sites/' + encodeURIComponent(site) + '/integrations/public', { signal });
  requireStorageScope(actor);
  try { await withRecords([key], 'readwrite', (_, write) => write(key, context)); }
  catch { /* A full offline cache must not prevent an online export. */ }
  requireStorageScope(actor);
  return context;
}

export async function readExportApps(site: string): Promise<{ context?: PublishedSiteApps; notice?: string }> {
  const actor = cloudUser()?.id;
  if (!actor) return {};
  if (navigator.onLine) {
    try { return { context: await refreshExportApps(site) }; }
    catch (error) {
      requireStorageScope(actor);
      if (error instanceof ApiError && error.status === 404) {
        const queue = 'queue:' + site;
        if (await withRecords([queue], 'readonly', records => (records[queue] as {create?:boolean})?.create)) return {};
      }
      if (!(error instanceof TypeError)) throw error;
    }
  }
  requireStorageScope(actor);
  const key = 'public-apps:' + site;
  const context = await withRecords([key], 'readonly', records => records[key] as PublishedSiteApps | undefined);
  return {context, notice:context ? 'Se usó la última configuración de integraciones sincronizada.'
    : 'Para incluir las integraciones de este sitio, exportá con conexión.'};
}
