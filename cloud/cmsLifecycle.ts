import { type CmsLifecycleChange, type CmsLifecycleResult, validCmsSelection } from '../shared/cmsPublishing';
import type { Environment } from '../shared/publishTypes';
import { canManageContent, canPublish, roleIds } from '../shared/roles';
import { ensureCmsLiveIndex, ensureCmsRecordHistory } from './cmsQueue';
import { reconcileProductionDomains } from './publicationDomains';
import { body, digest, HttpError, json, roleFor, sqlRoles, validId, type Actor, type Env } from './types';
import { hostingFor, managedLink, serviceApi } from './vercel';

const readers = sqlRoles(roleIds.filter(canManageContent));

async function indexActiveAddresses(env: Env, site: string, actor: string) {
  // A site may have changed its preferred domain since the earlier publication.
  const {results} = await env.DB.prepare(`SELECT l.env,l.domain FROM live_releases l
    JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env AND r.state='ready'
    JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link AND h.state='ready'
    LEFT JOIN cms_live_indexes i ON i.site_id=l.site_id AND i.env=l.env AND i.domain=l.domain
    WHERE l.site_id=?1 AND l.domain!='' AND i.release_id IS NOT r.id
      AND EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?2 AND role IN (${readers}))`)
    .bind(site,actor).all<{env:Environment;domain:string}>();
  for (const row of results)
    await ensureCmsLiveIndex(env,site,row.env,row.domain,undefined,{actor,publishing:false,allDomains:true});
}

async function discoverLegacyAliases(env: Env, site: string, actor: string) {
  const legacy = await env.DB.prepare(`SELECT 1 FROM live_releases l JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id
    JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link AND h.state='ready'
    WHERE l.site_id=?1 AND l.env='production' AND r.state='ready' AND r.target_domain IS NULL AND r.remote_id IS NOT NULL
      AND EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?2 AND role IN (${readers})) LIMIT 1`)
    .bind(site,actor).first();
  if (!legacy) return;
  const row = await hostingFor(env,site), link = managedLink(row);
  if (!row || !link) return;
  const api = serviceApi(env,row), project = await api.validate(link,false);
  const domains = await api.domains(link.projectId,link.teamId,project);
  await roleFor(env.DB,actor,site,canManageContent);
  await reconcileProductionDomains(env.DB,api,site,link,domains.production);
}

export async function cmsLifecycleRoute(req: Request, env: Env, actor: Actor, site: string, _ctx?: ExecutionContext) {
  if (req.method!=='POST') throw new HttpError(405,'Método no admitido.');
  const role = await roleFor(env.DB,actor.id,site,canManageContent);
  const input = await body(req,320_000) as CmsLifecycleChange | null;
  if (!input || !validId(input.requestId) || !['archive','unarchive','delete'].includes(input.action) ||
      !Array.isArray(input.entries) || !validCmsSelection(input.entries.map(entry=>({...entry,queueToken:null}))))
    throw new HttpError(400,'Revisa la acción y los registros seleccionados.');
  const {requestId,action} = input;
  const entries = input.entries.map(({key,revision})=>({key,revision})).sort((a,b)=>a.key<b.key ? -1 : a.key>b.key ? 1 : 0);
  const fingerprint = await digest(JSON.stringify([action,entries]));
  async function receipt() {
    const row = await env.DB.prepare(`SELECT op.actor,op.digest,op.revision,
      (SELECT count(*) FROM cms_record_withdrawals w WHERE w.site_id=op.site_id AND w.operation_id=op.id
        AND w.state IN ('pending','submitted')) AS pendingWithdrawals
      FROM cms_lifecycle_requests op WHERE op.site_id=?1 AND op.id=?2
        AND EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?3 AND role IN (${readers}))`)
      .bind(site,requestId,actor.id).first<{actor:string;digest:string;revision:number;pendingWithdrawals:number}>();
    if (!row) return;
    if (row.actor!==actor.id || row.digest!==fingerprint)
      throw new HttpError(409,'Esta solicitud ya corresponde a otra operación del CMS.');
    return json({ok:true,revision:row.revision,pendingWithdrawals:row.pendingWithdrawals} satisfies CmsLifecycleResult);
  }
  const prior = await receipt();
  if (prior) return prior;
  if (action!=='unarchive') await discoverLegacyAliases(env,site,actor.id);
  for (let attempt=0;attempt<3;attempt++) {
    await indexActiveAddresses(env,site,actor.id);
    if (!canPublish(role)) {
      const earliest = await env.DB.prepare(`SELECT min(coalesce(m.created_at,0)) AS at FROM json_each(?2) item
        LEFT JOIN cms_entry_metadata m ON m.site_id=?1 AND m.key=item.value->>'$.key'`)
        .bind(site,JSON.stringify(entries)).first<{at:number}>();
      await ensureCmsRecordHistory(env,site,actor.id,earliest?.at ?? 0);
    }
    try {
      await env.DB.prepare(`INSERT INTO cms_lifecycle_requests(site_id,id,actor,action,entries,digest,revision,created_at)
        SELECT id,?2,?3,?4,?5,?6,seq+1,?7 FROM sites WHERE id=?1 ON CONFLICT(site_id,id) DO NOTHING`)
        .bind(site,requestId,actor.id,action,JSON.stringify(entries),fingerprint,Date.now()).run();
    } catch (error) {
      const replay = await receipt();
      if (replay) return replay;
      const reason = String(error)+' '+String((error as Error).cause);
      if (reason.includes('cms_lifecycle_index_changed') || reason.includes('revision_changed')) continue;
      if (reason.includes('cms_lifecycle_forbidden') || reason.includes('permission_changed')) {
        await roleFor(env.DB,actor.id,site,canManageContent);
        throw new HttpError(403,'Se necesita permiso de publicación para cambiar registros con historial o cola de publicación.');
      }
      if (reason.includes('cms_lifecycle_stale') || reason.includes('cms_record_deleted'))
        throw new HttpError(409,'Cambió al menos un registro. Actualiza la selección antes de continuar.');
      throw error;
    }
    const result = await receipt();
    if (result) return result;
    await roleFor(env.DB,actor.id,site,canManageContent);
  }
  throw new HttpError(409,'Las publicaciones del sitio cambiaron. Actualiza el CMS y vuelve a intentarlo.');
}
