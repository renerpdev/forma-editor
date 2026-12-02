import { automaticPreviewTarget, isAutomaticPreview, publicationHost, type Environment, type ProductionDomains } from '../shared/publishTypes';
import { canManageSiteSettings, roleIds } from '../shared/roles';
import { body, HttpError, json, roleFor, sqlRoles, type Actor, type Env } from './types';
import { hostingFor, hostingStatus, managedLink, serviceApi, type HostingRow } from './vercel';
import { defaultProductionDomain, VercelError, type ProjectDomains, type VercelApi, type VercelLink } from './vercelApi';

export const configuredDomain = (row: HostingRow, environment: Environment) =>
  environment === 'preview' ? row.staging_domain : row.domain;

export function domainSettings(row: HostingRow, options: ProjectDomains) {
  const domains = options.production, stagingDomains = [automaticPreviewTarget, ...options.preview];
  return { domains, stagingDomains, selected: domains.includes(row.domain) ? row.domain : '',
    stagingSelected: stagingDomains.includes(row.staging_domain) ? row.staging_domain : '' };
}

export async function readPublicationDomains(db: D1Database, api: VercelApi, row: HostingRow, link: VercelLink) {
  const project = await api.validate(link,false);
  const options = await api.domains(link.projectId,link.teamId,project);
  const fallback = !row.domain && defaultProductionDomain(options,project.name,row.project_name);
  if (fallback || !row.staging_domain) {
    // Preserve concurrent selections and let a legacy live release recover its actual alias first.
    const current = await db.prepare(`UPDATE managed_hosting SET domain=CASE WHEN domain='' AND NOT EXISTS(
      SELECT 1 FROM live_releases l JOIN releases r ON r.id=l.release_id WHERE l.site_id=?2 AND l.env='production'
      AND l.domain='' AND r.link=?3 AND r.target_domain IS NULL AND r.state='ready') THEN ?1 ELSE domain END,
      staging_domain=CASE WHEN staging_domain='' THEN ?4 ELSE staging_domain END
      WHERE site_id=?2 AND project_id=?3 AND state='ready' RETURNING *`).bind(fallback || '',row.site_id,link.projectId,automaticPreviewTarget).first<HostingRow>();
    if (!current) throw new HttpError(409,'El alojamiento cambió. Actualizá los destinos de publicación.');
    row = current;
  }
  return { row, options, project };
}

// Older releases could serve several aliases while Forma recorded only one.
// Import confirmed aliases before replacing their shared release or withdrawing one of them.
export async function reconcileProductionDomains(db: D1Database, api: VercelApi, site: string, link: VercelLink, domains: string[]) {
  if (!domains.length) return;
  const live = await db.prepare(`SELECT l.domain,r.id,r.remote_id,r.target_domain FROM live_releases l
    JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env
    WHERE l.site_id=? AND l.env='production' AND r.link=? AND r.state='ready'`)
    .bind(site,link.projectId).all<{domain:string;id:string;remote_id:string|null;target_domain:string|null}>();
  const missing = new Set(domains);
  const legacy = new Map<string,string>();
  for (const row of live.results) {
    missing.delete(row.domain);
    if (row.target_domain === null && row.remote_id) legacy.set(row.id,row.remote_id);
  }
  for (const [id,remote] of legacy) {
    if (!missing.size) break;
    let aliases: string[];
    try { aliases = await api.deploymentAliases(remote,link.teamId); }
    catch (error) {
      if (error instanceof VercelError && error.status===404) continue;
      throw error;
    }
    const confirmed = aliases.filter(host=>missing.delete(host));
    if (!confirmed.length) continue;
    await db.prepare(`INSERT INTO live_releases(site_id,env,release_id,domain)
      SELECT ?1,'production',?2,n.value FROM json_each(?3) n
      WHERE EXISTS(SELECT 1 FROM live_releases WHERE site_id=?1 AND env='production' AND release_id=?2)
        AND NOT EXISTS(SELECT 1 FROM releases WHERE site_id=?1 AND env='production' AND target_domain=n.value
                       AND withdraws=?2 AND state IN ('queued','sending','unpublished'))
      ON CONFLICT DO NOTHING`).bind(site,id,JSON.stringify(confirmed)).run();
  }
}

export async function productionDomainsRoute(req: Request, env: Env, actor: Actor, site: string) {
  if (req.method!=='GET' && req.method!=='PATCH') throw new HttpError(405,'Método no admitido.');
  const changing = req.method==='PATCH';
  await roleFor(env.DB,actor.id,site,canManageSiteSettings);
  let row = await hostingFor(env,site);
  const hosting = hostingStatus(env,row), link = managedLink(row);
  if (!row || !link || hosting!=='ready') {
    if (changing) throw new HttpError(409,'El alojamiento todavía no está disponible.');
    return json({hosting:hosting === 'ready' ? 'unavailable' : hosting,
      selected:'',domains:[],stagingSelected:'',stagingDomains:[]} satisfies ProductionDomains);
  }
  const api = serviceApi(env,row);
  const result = await readPublicationDomains(env.DB,api,row,link);
  const { project, options } = result;
  row = result.row;
  await reconcileProductionDomains(env.DB,api,site,link,options.production);
  const settings = domainSettings(row,options);
  if (!changing) return json({hosting,projectName:project.name,...settings} satisfies ProductionDomains);
  const input = await body(req,1024);
  const environment = input?.environment ?? 'production';
  const selected = isAutomaticPreview(environment,input?.domain) ? automaticPreviewTarget : publicationHost(input?.domain);
  if (environment !== 'production' && environment !== 'preview') throw new HttpError(400,'Entorno no válido.');
  const preview = environment === 'preview';
  if (!selected || !(preview ? settings.stagingDomains : settings.domains).includes(selected))
    throw new HttpError(409,'Elige un dominio verificado para este entorno en Vercel.');
  if (typeof input.previous!=='string') throw new HttpError(400,'Falta el dominio anterior.');
  const current = preview ? settings.stagingSelected : settings.selected;
  if (input.previous !== current && selected !== current) throw new HttpError(409,'El dominio cambió. Actualiza la lista.');
  const managers = sqlRoles(roleIds.filter(canManageSiteSettings));
  const field = preview ? 'staging_domain' : 'domain';
  const updated = await env.DB.prepare(`UPDATE managed_hosting SET ${field}=?1 WHERE site_id=?2 AND project_id=?3 AND state='ready'
    AND ${field} IN (?1,?4) AND EXISTS(SELECT 1 FROM site_access WHERE site_id=?2 AND user_id=?5 AND role IN (${managers})) RETURNING *`)
    .bind(selected,site,link.projectId,configuredDomain(row,environment),actor.id).first<HostingRow>();
  if (!updated) {
    await roleFor(env.DB,actor.id,site,canManageSiteSettings);
    throw new HttpError(409,'El dominio cambió. Actualiza la lista y vuelve a elegir.');
  }
  return json({hosting,projectName:project.name,...domainSettings(updated,options)} satisfies ProductionDomains);
}
