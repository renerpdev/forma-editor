import { api, ApiError, syncNow } from './cloudClient';
import type { SiteFolder, SiteSummary } from './accountStore';
import { withRecords } from './records';

export type SiteAction =
  | { kind: 'new-site' }
  | { kind: 'new-folder'; id: string }
  | { kind: 'rename-folder' | 'delete-folder'; folder: SiteFolder }
  | { kind: 'move' | 'archive' | 'restore' | 'transfer' | 'delete'; site: SiteSummary }
  | { kind: 'duplicate'; site: SiteSummary; id: string };

export interface ActionValues { name: string; target: string; requestId?: string }
export interface SiteCopy { siteId: string; id: string; name: string; workspaceId: string }

function requestCopy({ siteId, id, name, workspaceId }: SiteCopy, signal: AbortSignal) {
  return api<{ id: string; pending?: boolean }>('/sites/' + encodeURIComponent(siteId) + '/duplicate', {
    method: 'POST', signal, body: JSON.stringify({ id, name, workspaceId }),
  });
}

export async function waitForSiteCopy(copy: SiteCopy, signal: AbortSignal) {
  let delay = 500;
  for (;;) {
    await pause(delay, signal);
    delay = Math.min(delay * 1.65, 8000);
    if (!navigator.onLine) continue;
    try {
      const result = await requestCopy(copy, signal);
      if (!result.pending) return;
    } catch (error) {
      if (signal.aborted || !(error instanceof TypeError || (error instanceof ApiError && (error.status >= 500 || error.status === 429)))) throw error;
    }
  }
}

export async function organizeSite(
  workspaceId: string, action: Exclude<SiteAction, { kind: 'new-site' }>, values: ActionValues, signal: AbortSignal,
) {
  const space = '/workspaces/' + encodeURIComponent(workspaceId);
  const request = (path: string, method: string, data?: object) =>
    api<{ id?: string; pending?: boolean }>(path, { method, signal, body: data && JSON.stringify(data) });
  if (action.kind === 'duplicate' || action.kind === 'transfer') {
    const key = 'queue:' + action.site.id;
    for (let attempt = 0; await withRecords([key], 'readonly', (r) => !!r[key]); attempt++) {
      signal.throwIfAborted();
      if (attempt === 3) throw new Error('Espera a que se sincronicen los cambios pendientes del sitio.');
      await syncNow(action.site.id);
    }
  }
  switch (action.kind) {
    case 'new-folder': return request(space + '/folders', 'POST', { id: action.id, name: values.name });
    case 'rename-folder': return request(space + '/folders/' + encodeURIComponent(action.folder.id), 'PATCH', { name: values.name });
    case 'delete-folder': return request(space + '/folders/' + encodeURIComponent(action.folder.id), 'DELETE');
    case 'duplicate': {
      return requestCopy({ siteId: action.site.id, id: action.id, name: values.name, workspaceId }, signal);
    }
    default: {
      const site = space + '/sites/' + encodeURIComponent(action.site.id);
      if (action.kind === 'transfer') return request(site + '/transfer', 'POST', { workspaceId: values.target, requestId: values.requestId });
      if (action.kind === 'move') return request(site, 'PATCH', { folderId: values.target || null });
      if (action.kind === 'archive' || action.kind === 'restore') return request(site, 'PATCH', { archived: action.kind === 'archive' });
      throw new Error('Acción de organización no válida.');
    }
  }
}

function pause(milliseconds: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, milliseconds);
    function cancel() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

export function publishedSiteUrl(host?: string | null) {
  if (!host || !/^[a-z\d](?:[a-z\d.-]*[a-z\d])?$/i.test(host)) return undefined;
  try { return new URL('https://' + host).href; } catch { return undefined; }
}
