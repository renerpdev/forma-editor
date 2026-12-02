import { automaticPreviewTarget, type Environment } from '../shared/publishTypes';
import type { CmsRecordSelection } from '../shared/cmsPublishing';
import { api, cloudUser, syncNow } from './cloudClient';
import { withRecords } from './records';
import { invalidatePublications } from './publishingStore';

export const environments: Environment[] = ['preview', 'production'];
export const environmentLabel = { preview: 'Staging', production: 'Producción' };
export const publicationTargetLabel = (target: string) => target === automaticPreviewTarget ? 'URL automática de Vercel' : target;

export async function unpublishSite(siteId: string, environment: Environment, releaseId: string, domain: string) {
  const actor = cloudUser()?.id;
  try {
    await api('/sites/'+encodeURIComponent(siteId)+'/releases/unpublish',{
      method:'POST', body:JSON.stringify({environment,releaseId,requestId:crypto.randomUUID(),domain}),
    });
  } finally {
    if (actor === cloudUser()?.id) invalidatePublications(siteId, 'release');
  }
}

export async function syncPublicationDraft(siteId: string) {
  const queueKey = 'queue:' + siteId;
  for (let attempt = 0; attempt < 4; attempt++) {
    await syncNow(siteId);
    const pending = await withRecords([queueKey], 'readonly', records => records[queueKey]);
    if (!pending) break;
    if (attempt === 3) throw new Error('Espera a que se sincronicen las ediciones pendientes.');
  }
}

export async function publishSite(
  siteId: string, selected: Environment[], progress: (message: string) => void,
  domains: Record<Environment, string>, records?: CmsRecordSelection[], recordAction?: 'unpublish',
) {
  if (!selected.length) return;
  const actor = cloudUser()?.id;
  progress('Sincronizando los cambios…');
  await syncPublicationDraft(siteId);
  progress('Preparando la publicación…');
  const results = await Promise.allSettled(selected.map(environment => api('/sites/' + encodeURIComponent(siteId) + '/releases', {
    method: 'POST',
    body: JSON.stringify({ environment, requestId: crypto.randomUUID(), domain: domains[environment], records, recordAction }),
  })));
  if (actor === cloudUser()?.id) invalidatePublications(siteId, 'release');
  const errors = results.flatMap((result, index) => result.status === 'rejected'
    ? [environmentLabel[selected[index]] + ' · ' + (result.reason instanceof Error ? result.reason.message : 'No se pudo iniciar la publicación.')]
    : []);
  if (errors.length) throw new Error(errors.join(' '));
}
