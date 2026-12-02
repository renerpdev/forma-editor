import JSZip from 'jszip';
import { body, digest, HttpError, json, roleFor, sqlRoles, validId, type Actor, type Env } from './types';
import { canPublish, publishRoles } from '../shared/roles';
import { hostingFor, hostingStatus, managedLink, serviceApi } from './vercel';
import { requestSiteHosting } from './siteHosting';
import { configuredDomain, domainSettings, readPublicationDomains, reconcileProductionDomains } from './publicationDomains';
import { canDeleteSite } from './workspaces';
import {
  deploymentResult,
  type Deployment, type FileReference, type VercelApi, type VercelLink,
  type Environment,
  type ProjectDomains,
  type RemoteProject,
  VercelError,
} from './vercelApi';
import { isAutomaticPreview, publicationHost, type PublishRun } from '../shared/publishTypes';
import { selectManifest, type Selection } from '../shared/releaseManifest';
import { validCmsSelection, type CmsQueueReceipt, type CmsRecordSelection } from '../shared/cmsPublishing';
import { cmsLiveStatements, cmsQueueCaptureGuard, cmsQueueCaptureStatement, cmsSelectionGuard, ensureCmsLiveIndex, prepareCmsLiveStatements } from './cmsQueue';
import { siteIndexable } from '../shared/siteSeo';
import { publishedAppsKey } from '../shared/publishedSiteApps';
import { publishedAppsForSite } from './publishedSiteApps';
import { assemble, type DocumentMap } from '../shared/documents';
import { render } from './render';
interface Job {
  id: string;
  site_id: string;
  actor: string | null;
  env: Environment;
  link: string;
  revision: number;
  state: string;
  created: number;
  updated: number;
  remote_id: string | null;
  ready_at: number | null;
  request_key: string | null;
  host: string | null;
  note: string | null;
  withdraws: string | null;
  target_domain: string | null;
  bootstrap_at: number | null;
  previous_deployment_id: string | null;
  cms_queue_receipts: string | null;
  cms_withdrawal_id: string | null;
  cms_index_selection: string | null;
}
const prefix = (site: string, id: string) => 'releases/' + site + '/' + id + '/';
const previewFilesPerBatch = 8;
const productionFilesPerBatch = 24;
const uploadRetryWindow = 6 * 60_000;
const readyHosting = `EXISTS (SELECT 1 FROM managed_hosting h WHERE h.site_id=releases.site_id
  AND h.project_id=releases.link AND h.state='ready')`;
const publisherRoles = sqlRoles(publishRoles);
// Only a previously authorized lifecycle job can finish a redaction after its original author leaves.
const withdrawalAuthority = `EXISTS(SELECT 1 FROM cms_record_withdrawals w WHERE w.id=releases.cms_withdrawal_id
  AND w.release_id=releases.id AND w.site_id=releases.site_id AND w.env=releases.env AND w.domain=releases.target_domain
  AND w.project_id=releases.link AND w.state='submitted')`;
const currentPublisher = `(EXISTS(SELECT 1 FROM site_access a WHERE a.site_id=releases.site_id
  AND a.user_id=releases.actor AND a.role IN (${publisherRoles})) OR ${withdrawalAuthority})`;
const missingLiveAlias = `releases.state='ready' AND releases.env='production'
  AND releases.host IS NULL AND releases.remote_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM live_releases l WHERE l.site_id=releases.site_id
    AND l.env='production' AND l.release_id=releases.id)`;
const aliasRetryDelay = 60_000;
const liveAtDestination = `SELECT r.*,l.domain AS published_domain FROM live_releases l
  JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env
  WHERE l.site_id=?1 AND r.link=?2 AND
    ((l.env='production' AND l.domain=?3) OR (l.env='preview' AND ?4!='' AND l.domain=?4))`;

function saveCanonical(db: D1Database, site: string, release: string, host: string | null) {
  return db.prepare(
    `UPDATE managed_hosting SET domain=?1 WHERE site_id=?2 AND state='ready' AND domain='' AND ?1 IS NOT NULL
     AND EXISTS(SELECT 1 FROM live_releases WHERE site_id=?2 AND env='production' AND release_id=?3)`,
  ).bind(host, site, release);
}

async function refreshLiveAlias(env: Env, id: string) {
  const now = Date.now();
  const job = await env.DB.prepare(
    'UPDATE releases SET updated=? WHERE id=? AND updated<? AND ' + missingLiveAlias + ' AND ' + readyHosting + ' RETURNING *',
  ).bind(now, id, now - aliasRetryDelay).first<Job>();
  if (!job?.remote_id) return;
  const row = await hostingFor(env, job.site_id);
  const link = managedLink(row);
  if (!row || !link || job.link !== link.projectId) return;
  try {
    const api = serviceApi(env, row);
    const project = await api.validate(link, false);
    const current = project.targets?.production?.id;
    if (current && current !== job.remote_id) return;
    let deployment = await api.deployment(job.remote_id, link.teamId);
    if (deployment.target === undefined && current === job.remote_id)
      deployment = { ...deployment, target: 'production' };
    const domains = (await api.domains(link.projectId,link.teamId,project)).production;
    const aliases = deployment.alias?.map(publicationHost).filter(host => domains.includes(host)) ?? [];
    const host = aliases.includes(link.domain) ? link.domain : aliases[0];
    if (!host || (await api.alias(link,host))?.deploymentId !== job.remote_id) return;
    const { run } = deploymentResult({
      requestId: job.request_key ?? id, startedAt: job.created,
      state: 'ready', id: job.remote_id, readyAt: job.ready_at ?? job.created,
    }, deployment, {...link,domain:host}, 'production');
    if (run.state !== 'ready' || !run.host) return;
    await env.DB.batch([
      env.DB.prepare('UPDATE releases SET host=?,note=NULL WHERE id=? AND ' + missingLiveAlias + ' AND ' + readyHosting)
        .bind(run.host, id),
      env.DB.prepare(`UPDATE OR IGNORE live_releases SET domain=? WHERE site_id=? AND env='production' AND release_id=? AND domain=''
        AND EXISTS(SELECT 1 FROM releases WHERE id=? AND host=?)`).bind(run.host,job.site_id,id,id,run.host),
      saveCanonical(env.DB, job.site_id, id, run.host),
    ]);
  } catch (error) {
    // An unavailable provider does not invalidate an already published release.
    if (!(error instanceof VercelError || error instanceof HttpError)) throw error;
  }
}

async function manifest(env: Env, site: string, id: string) {
  const object = await env.FILES.get(prefix(site, id) + 'manifest.json');
  if (!object) throw new HttpError(409, 'La versión ya no está disponible.');
  return object.json<DocumentMap>();
}
const toRun = (j: Job): PublishRun => ({
  requestId: j.id,
  startedAt: j.created,
  note: j.note ?? undefined,
  state: j.withdraws ? (j.state === 'failed' ? 'unpublish-failed' : j.state === 'unpublished' ? 'unpublished' : 'unpublishing') :
    (
      {
        queued: 'pending',
        building: 'pending',
        sending: 'sending',
        unknown: 'unknown',
        pending: 'pending',
        ready: 'ready',
        failed: 'failed',
        reassigned: 'reassigned',
      } as const
    )[j.state as 'queued'] ?? 'failed',
});
export async function publishedPreview(env: Env, site: string, actor: string): Promise<Response> {
  await roleFor(env.DB, actor, site);
  const run = await env.DB.prepare(
    `SELECT r.id,r.request_key,r.created FROM live_releases l
     JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env
     JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link
     WHERE l.site_id=? AND l.env='preview' AND r.state='ready' AND h.state='ready'
       AND l.domain='' AND r.target_domain IS NULL`,
  ).bind(site).first<{id: string; request_key: string | null; created: number}>();
  if (!run) throw new HttpError(404, 'Todavía no hay una vista previa publicada.');
  const snapshot = assemble(await manifest(env, site, run.request_key ?? run.id), new Date(run.created).toISOString());
  return json({ snapshot });
}

export async function releaseRoute(
  req: Request,
  env: Env,
  user: Actor,
  site: string,
  ctx: ExecutionContext,
) {
  let row = await hostingFor(env, site);
  const hosting = hostingStatus(env, row);
  const subpath = new URL(req.url).pathname.split('/').filter(Boolean).slice(4).join('/');
  if (subpath && subpath !== 'unpublish') throw new HttpError(404,'Acción no disponible.');
  const withdrawal = subpath === 'unpublish';
  if (withdrawal && req.method !== 'POST')
    throw new HttpError(405,'Método no admitido.');
  if (req.method === 'GET' && hosting === 'deleting' && await canDeleteSite(env.DB, user.id, site))
    return json({ hosting, runs: {}, live: {}, history: [] });
  await roleFor(env.DB, user.id, site, req.method === 'POST' ? canPublish : undefined);
  const link = managedLink(row);
  if (req.method === 'GET' && hosting === 'pending') ctx.waitUntil(requestSiteHosting(env, site));
  let options: ProjectDomains = {production:[],preview:[]};
  let previewEnabled = false;
  if (req.method === 'GET' && row && link && hosting === 'ready') {
    const api = serviceApi(env,row);
    const result = await readPublicationDomains(env.DB,api,row,link);
    row = result.row;
    options = result.options;
    previewEnabled = isAutomaticPreview('preview',row.staging_domain)
      ? await api.hasReadyProduction(result.project,link.teamId) : options.preview.includes(row.staging_domain);
  }
  const settings = row ? domainSettings(row,options) : undefined;
  const liveProduction = row && options.production.includes(row.domain) ? row.domain : '';
  const stagingDomain = settings?.stagingSelected || '';
  if (req.method === 'GET') {
    if (!link) return json({ hosting, runs: {}, live: {}, history: [] });
    const rows = await env.DB.prepare(
      'SELECT * FROM releases WHERE site_id=? AND link=? ORDER BY created DESC,rowid DESC LIMIT 50',
    )
      .bind(site, link.projectId)
      .all<Job>();
    const current = rows.results;
    const { results } = await env.DB.prepare(liveAtDestination)
      .bind(site, link.projectId, liveProduction, stagingDomain)
      .all<Job & {published_domain:string}>();
    const belongsToDestination = (j: Job) => (j.env === 'preview'
      ? !!stagingDomain && j.target_domain === stagingDomain
      : (j.target_domain || j.host || '') === liveProduction) || results.some(live=>live.id===j.id);
    const runs: Record<string, PublishRun> = {};
    for (const j of current.filter(belongsToDestination)) runs[j.env] ??= toRun(j);
    const live: Record<string,{host:string;at:number;id:string}> = {};
    for (const release of results) {
      const target = release.published_domain;
      let host = '';
      if (row && release.remote_id) {
        const api = serviceApi(env,row);
        if (isAutomaticPreview(release.env,target)) {
          const generated = await api.generatedPreviewHost(link,release.remote_id,release.request_key ?? release.id,release.created);
          if (generated && generated === release.host) host = generated;
        } else if (options[release.env].includes(target) && (await api.alias(link,target))?.deploymentId === release.remote_id) {
          host = target;
        }
      }
      live[release.env] = {host, at:release.ready_at ?? release.updated, id:release.id};
      if (live[release.env].host && runs[release.env]?.requestId === release.id) runs[release.env].host=host;
    }
    const active = await env.DB.prepare(`SELECT * FROM releases WHERE site_id=? AND link=?
      AND state IN ('queued','building','pending','sending','unknown')`).bind(site,link.projectId).all<Job>();
    const productionBusy = active.results.some(j=>j.env==='production' && !belongsToDestination(j));
    const previewBusy = active.results.some(j=>j.env==='preview' && !belongsToDestination(j));
    for (const job of active.results) {
      if (belongsToDestination(job)) runs[job.env]=toRun(job);
      if (hosting==='ready' && Date.now()-job.updated>2500) ctx.waitUntil(processJob(env,job.id));
    }
    const missingAlias = current.find(r => r.state==='ready' && r.env === 'production' && !r.host && r.remote_id &&
      r.updated < Date.now() - aliasRetryDelay);
    if (missingAlias && hosting === 'ready') ctx.waitUntil(refreshLiveAlias(env, missingAlias.id));
    return json({
      hosting,
      domain: settings?.selected || undefined,
      stagingDomain: stagingDomain || undefined,
      ...(productionBusy && {productionBusy:true}),
      ...(previewBusy && {previewBusy:true}),
      ...(stagingDomain && {previewEnabled}),
      runs,
      live,
      history: current
        .filter((r) => r.state === 'ready')
        .map((r) => ({ id: r.id, environment: r.env, at: r.created,
          ...(r.host && (r.env==='production' || r.target_domain) && options[r.env].includes(r.host) && {domain:r.host}) })),
    });
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Método no admitido.');
  if (!link || !row || hosting !== 'ready')
    throw new HttpError(409, 'El alojamiento del sitio todavía no está disponible.');
  const data = await body(req, 320_000);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400,'Solicitud de publicación no válida.');
  const target = data.environment as Environment;
  if (data.restore !== undefined)
    throw new HttpError(409,'Restaura esta versión desde Respaldos y publica el borrador cuando esté listo.');
  if (
    !['preview', 'production'].includes(target) ||
    !validId(data.requestId) || (withdrawal && !validId(data.releaseId))
  )
    throw new HttpError(400, 'Destino no válido.');
  if (data.selection !== undefined && !(data.selection?.scope === 'site' && Array.isArray(data.selection.entries) && !data.selection.entries.length))
    throw new HttpError(409,'Actualizá Forma para gestionar los registros desde el CMS.');
  if (data.records !== undefined && (withdrawal || !validCmsSelection(data.records)))
    throw new HttpError(400,'La selección de registros no es válida.');
  if (data.recordAction !== undefined && (data.recordAction !== 'unpublish' || !data.records))
    throw new HttpError(400,'La acción de los registros no es válida.');
  const records: CmsRecordSelection[] | undefined = data.records?.map(({key,revision,queueToken}: CmsRecordSelection) => ({key,revision,queueToken}))
    .sort((a: CmsRecordSelection,b: CmsRecordSelection) => a.key.localeCompare(b.key));
  const requestHash = await digest(JSON.stringify([data.domain, records ?? 'design',data.recordAction ?? 'publish']));
  const api = serviceApi(env, row);
  const id = await digest(JSON.stringify([site, link.projectId, user.id, target, data.requestId,
      ...(withdrawal ? ['unpublish',data.releaseId] : [])]));
  async function alreadyReceived() {
    const saved = await env.DB.prepare('SELECT target_domain,cms_request_hash FROM releases WHERE id=?').bind(id).first<{target_domain:string|null;cms_request_hash:string|null}>();
    if (!saved) return false;
    if (typeof data.domain !== 'string' || data.domain !== (saved.target_domain ?? ''))
      throw new HttpError(409,'Esta solicitud ya corresponde a otro dominio.');
    if (saved.cms_request_hash && saved.cms_request_hash !== requestHash)
      throw new HttpError(409,'Esta solicitud ya corresponde a otra selección de registros.');
    return true;
  }
  if (await alreadyReceived()) return json({ id }, 202);
  const legacyPreviewWithdrawal = withdrawal && target === 'preview' && data.domain === '';
  if (!legacyPreviewWithdrawal) {
    const result = await readPublicationDomains(env.DB,api,row,link);
    row = result.row;
    options = result.options;
    if (!withdrawal && isAutomaticPreview(target,data.domain) && data.domain === row.staging_domain &&
        !await api.hasReadyProduction(result.project,link.teamId))
      throw new HttpError(409,'Publicá primero en Producción para habilitar Staging automático.');
  }
  const domain = configuredDomain(row,target);
  if (!legacyPreviewWithdrawal && (!domain || data.domain !== domain))
    throw new HttpError(409,'Confirma el dominio elegido en los ajustes de publicación antes de continuar.');
  if (!legacyPreviewWithdrawal) {
    if (!isAutomaticPreview(target,domain) && !options[target].includes(domain))
      throw new HttpError(409,'El dominio elegido ya no está disponible en este entorno de Vercel.');
    if (target === 'production') await reconcileProductionDomains(env.DB,api,site,link,options.production);
  }
  if (withdrawal) {
    const queued = await env.DB.prepare(
      `INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,withdraws,target_domain)
       SELECT ?1,l.site_id,?2,l.env,r.link,r.revision,'queued',?3,?3,r.id,l.domain
       FROM live_releases l JOIN releases r ON r.id=l.release_id AND r.env=l.env AND r.site_id=l.site_id
       JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link AND h.state='ready'
       JOIN site_access a ON a.site_id=l.site_id AND a.user_id=?2 AND a.role IN (${publisherRoles})
       WHERE l.site_id=?4 AND l.env=?5 AND r.id=?6 AND r.link=?7 AND r.state='ready'
         AND l.domain=?8 AND ((l.env='preview' AND l.domain='' AND r.target_domain IS NULL)
           OR (length(l.domain)>0 AND r.remote_id IS NOT NULL
             AND CASE l.env WHEN 'preview' THEN h.staging_domain ELSE h.domain END=?8))
       ON CONFLICT DO NOTHING`,
    ).bind(id,user.id,Date.now(),site,target,data.releaseId,link.projectId,legacyPreviewWithdrawal?'':domain).run();
    if (!queued.meta.changes) {
      if (await alreadyReceived()) return json({id},202);
      throw new HttpError(409,'El destino cambió o tiene una operación en curso. Actualiza su estado.');
    }
    ctx.waitUntil(processJob(env,id));
    return json({id},202);
  }
  const requested = JSON.stringify(records ?? []);
  // Read only editorial documents and entries that can enter this destination's manifest.
  const draftRows = records
    ? env.DB.prepare(`SELECT key,value FROM resources WHERE site_id=?1 AND value IS NOT NULL AND
        (key IN ('pages','settings') OR key GLOB 'schema/*' OR key GLOB 'entries/*'
        OR key IN (SELECT json_extract(value,'$.key') FROM json_each(?2)))`).bind(site, requested)
    : env.DB.prepare(`SELECT key,value FROM resources WHERE site_id=?1 AND value IS NOT NULL
        AND key NOT GLOB 'thread/*' AND key NOT GLOB 'message/*'
        AND (key NOT GLOB 'entry/*' OR key IN (SELECT key FROM cms_publication_queue WHERE site_id=?1 AND env=?2 AND domain=?3))`)
        .bind(site,target,domain);
  const [head, rows, queue] = await env.DB.batch([
    records ? env.DB.prepare(`SELECT seq FROM sites WHERE id=?1 AND ${cmsSelectionGuard('?2','?1','?3','?4')}`)
      .bind(site,requested,target,domain) : env.DB.prepare('SELECT seq FROM sites WHERE id=?').bind(site),
    draftRows, cmsQueueCaptureStatement(env.DB,site,target,domain,records?.map(record => record.key)),
  ]);
  if (!head.results.length) throw new HttpError(409,'Cambió el sitio o la selección de registros. Actualizá la lista.');
  const revision = Number((head.results[0] as { seq: number }).seq);
  let selected: DocumentMap;
  const previous = await env.DB.prepare(
    'SELECT r.id,r.link,r.request_key FROM live_releases l JOIN releases r ON r.id=l.release_id WHERE l.site_id=? AND l.env=? AND l.domain=?',
  )
    .bind(site, target, domain)
    .first<{ id: string; link: string; request_key: string | null }>();
  const previousDeployment = isAutomaticPreview(target,domain) ? '' : (await api.alias(link,domain))?.deploymentId ?? '';
  const captured = queue.results as unknown as CmsQueueReceipt[];
  const receipts = JSON.stringify(captured);
  if (new TextEncoder().encode(receipts).byteLength > 1_600_000)
    throw new HttpError(413,'La cola supera el tamaño de una publicación. Publicá parte de los registros desde el CMS.');
  const selection: Selection = { scope: records ? 'entry' : 'site', entries: (records ?? captured).map(record => record.key) };
  const base = previous?.link === link.projectId ? await manifest(env,site,previous.request_key ?? previous.id) : undefined;
  if (base && previous) await ensureCmsLiveIndex(env,site,target,domain,{releaseId:previous.id,manifest:base},{actor:user.id,publishing:true});
  const outstanding = await env.DB.prepare(`SELECT 1 FROM cms_record_withdrawals w, json_each(w.keys) k
    JOIN cms_current_live_entries e ON e.site_id=w.site_id AND e.domain=w.domain AND e.env=w.env AND e.key=k.value
    WHERE w.site_id=? AND w.env=? AND w.domain=? AND w.project_id=? AND w.state IN ('pending','submitted') LIMIT 1`)
    .bind(site,target,domain,link.projectId).first();
  if (outstanding) throw new HttpError(409,'Hay una retirada de registros en curso en este dominio. Volvé a publicar cuando termine.');
  const draft = Object.fromEntries((rows.results as {key:string;value:string}[]).map(row => [row.key,row.value]));
  if (records && records.some(record => !draft[record.key] && !base?.[record.key]))
    throw new HttpError(409,'Uno de los registros ya no está disponible para ese dominio.');
  if (records) {
    for (const {key} of records) {
      if (data.recordAction === 'unpublish') {
        if (!base?.[key]) throw new HttpError(409,'Uno de los registros ya no está publicado en ese dominio.');
        delete draft[key];
      } else if (draft[key] && JSON.parse(draft[key]).archived === true) {
        throw new HttpError(409,'Desarchivá el registro antes de publicarlo.');
      }
    }
  }
  try {
    selected = selectManifest(draft,base,selection);
  } catch (e) {
    throw new HttpError(409,(e as Error).message);
  }
  if (selection.scope === 'site') {
    const context = await publishedAppsForSite(env,site,true);
    if (Object.keys(context.apps).length) selected[publishedAppsKey] = JSON.stringify(context);
    else delete selected[publishedAppsKey];
  }
  const key = prefix(site,id)+'manifest.json', serialized = JSON.stringify(selected);
  const stored = await env.FILES.put(key,serialized,{
    onlyIf: { etagDoesNotMatch: '*' },
    customMetadata:{publicationDomain:domain},
  });
  if (stored === null) {
    const existing = await env.FILES.get(key);
    if (existing?.customMetadata?.publicationDomain !== domain || await existing.text() !== serialized)
      throw new HttpError(409,'La solicitud ya preparó otra versión o dominio. Vuelve a publicar.');
  }
  const now = Date.now();
  try {
    const inserted = await env.DB.prepare(
      `INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,target_domain,previous_deployment_id,cms_queue_receipts,cms_request_hash,cms_index_selection)
        SELECT ?1,?2,?3,?4,?5,?6,'queued',?7,?7,?9,?10,?11,?12,?14
        WHERE (SELECT release_id FROM live_releases WHERE site_id=?2 AND env=?4 AND domain=?9) IS ?8
        AND EXISTS(SELECT 1 FROM managed_hosting WHERE site_id=?2 AND state='ready' AND project_id=?5
          AND CASE ?4 WHEN 'preview' THEN staging_domain ELSE domain END=?9)
        AND EXISTS(SELECT 1 FROM site_access WHERE site_id=?2 AND user_id=?3 AND role IN (${publisherRoles}))
        AND ${cmsQueueCaptureGuard('?11','?2','?4','?9',!records)} AND ${cmsSelectionGuard('?13','?2','?4','?9')}`,
    )
      .bind(
        id,
        site,
        user.id,
        target,
        link.projectId,
        revision,
        now,
        previous?.id ?? null,
        domain,previousDeployment,receipts,requestHash,requested,
        JSON.stringify({base:base && previous ? previous.id : null,keys:records?.map(record=>record.key) ?? null}),
      )
      .run();
    if (!inserted.meta.changes) {
      await roleFor(env.DB, user.id, site, canPublish);
      throw new HttpError(
        409,
        'La versión publicada cambió o se modificaron los registros encolados. Actualizá los destinos e intentá de nuevo.',
      );
    }
  } catch (e) {
    if (await env.DB.prepare('SELECT 1 FROM deleted_sites WHERE site_id=?').bind(site).first()) {
      await env.FILES.delete(prefix(site, id) + 'manifest.json');
      throw new HttpError(404, 'Sitio no disponible.');
    }
    if (await alreadyReceived())
      return json({ id }, 202);
    if (/UNIQUE/.test(String(e)))
      throw new HttpError(409, 'Ya hay una publicación en curso para ese destino.');
    throw e;
  }
  ctx.waitUntil(processJob(env, id));
  return json({ id }, 202);
}
export async function processDue(env: Env) {
  if (!env.VERCEL_TOKEN) return;
  const now = Date.now();
  const pending = await env.DB.prepare(
    `SELECT releases.id,releases.state FROM releases
     JOIN managed_hosting h ON h.site_id=releases.site_id AND h.project_id=releases.link
     WHERE (?1='' OR h.team_id=?1) AND h.state='ready' AND releases.lease_until<?2 AND
      (releases.state IN ('queued','building','sending','pending','unknown')
        OR (releases.updated<?3 AND ` + missingLiveAlias + `))
     ORDER BY releases.updated LIMIT 8`,
  )
    .bind(env.VERCEL_TEAM_ID || '', now, now - aliasRetryDelay)
    .all<{ id: string; state: string }>();
  for (const row of pending.results) {
    if (row.state === 'ready') await refreshLiveAlias(env, row.id);
    else await processJob(env, row.id);
  }
}

// A ready build becomes a live release only after Vercel confirms the selected alias.
async function confirmSelectedDomain(db: D1Database, job: Job, lease: string, api: VercelApi, link: VercelLink,
  deployment: Deployment, run: PublishRun): Promise<PublishRun> {
  const remoteId = deployment.id;
  const now = Date.now(), readyAt = job.ready_at ?? now;
  if ((deployment.projectId ?? deployment.project?.id) !== link.projectId &&
      await api.findRequestId(link,job.request_key ?? job.id,job.created) !== remoteId) {
    if (now-readyAt < 120000) return {...run,readyAt,host:undefined,state:'pending',note:'Verificando el proyecto en Vercel…'};
    throw new HttpError(409,'No se pudo verificar el proyecto de la versión preparada.');
  }
  const project = await api.validate(link,false);
  if (isAutomaticPreview(job.env,job.target_domain)) {
    const host = await api.generatedPreviewHost(link,remoteId,job.request_key ?? job.id,job.created);
    if (!host) throw new HttpError(409,'No se pudo confirmar la URL de Staging en Vercel.');
    return {...run,id:remoteId,host,readyAt,state:'ready',note:undefined};
  }
  if (publicationHost(deployment.url)===link.domain) throw new HttpError(409,'Elige un dominio del proyecto en Vercel.');
  await api.validateDomain(link,job.env,project);
  const host = link.domain;
  const existing = await api.alias(link,host);
  if (existing?.deploymentId!==remoteId) {
    if (job.previous_deployment_id !== null && (existing?.deploymentId ?? '') !== job.previous_deployment_id)
      throw new HttpError(409,'El dominio cambió de versión en Vercel durante la publicación.');
    const claim = await db.prepare(`UPDATE releases SET state='sending',target_domain=?1,remote_id=?2,ready_at=?3,
      updated=?4,lease_until=?5 WHERE id=?6 AND lease=?7 AND lease_until>?4 AND ` + readyHosting + ' AND ' + currentPublisher)
      .bind(host,remoteId,readyAt,now,now+180000,job.id,lease).run();
    if (!claim.meta.changes) throw new HttpError(409,'El permiso para publicar o el destino cambió.');
    await api.assignAlias(link,remoteId);
    if ((await api.alias(link,host))?.deploymentId!==remoteId)
      throw new VercelError(503,'Esperando la confirmación del dominio elegido.');
  }
  return {...run,id:remoteId,host,readyAt,state:'ready',note:undefined};
}

async function prepareFirstPreview(db: D1Database, job: Job, lease: string, api: VercelApi, link: VercelLink, project: RemoteProject) {
  if (await api.hasReadyProduction(project,link.teamId)) return true;
  // Vercel marks a project's first deployment as production. Initialize it with a
  // content-free, unaliased static file before sending any site content to Preview.
  const requestId = job.id+'-bootstrap';
  let deployment: Deployment;
  if (job.bootstrap_at !== null) {
    const remote = await api.findRequestId(link,requestId,job.bootstrap_at);
    if (!remote) {
      if (Date.now()-job.bootstrap_at < 150000) return false;
      throw new HttpError(409,'No se pudo confirmar la preparación de staging. Vuelve a intentarlo.');
    }
    deployment = await api.deployment(remote,link.teamId);
  } else {
    const now = Date.now();
    const claim = await db.prepare(`UPDATE releases SET bootstrap_at=?1,updated=?1,lease_until=?2
      WHERE id=?3 AND lease=?4 AND lease_until>?1 AND bootstrap_at IS NULL AND `+readyHosting+' AND '+currentPublisher)
      .bind(now,now+180000,job.id,lease).run();
    if (!claim.meta.changes) throw new HttpError(409,'El permiso para publicar o el destino cambió.');
    job.bootstrap_at = now;
    deployment = await api.deploy(link,project.name,[{file:'public/404.html',data:'<!doctype html><title>404</title>'}],'production',requestId);
  }
  if (['ERROR','CANCELED','BLOCKED'].includes(deployment.readyState))
    throw new HttpError(409,'Vercel no pudo preparar el proyecto para staging.');
  if (deployment.readyState !== 'READY') return false;
  // Short creation responses can omit target or project. The scoped list provides both guarantees.
  if (await api.hasReadyProduction(project,link.teamId)) return true;
  if (deployment.target !== undefined && deployment.target !== 'production' || Date.now()-(job.bootstrap_at ?? Date.now())>150000)
    throw new HttpError(409,'Vercel no pudo confirmar el despliegue inicial para staging.');
  return false;
}

export async function processJob(env: Env, id: string) {
  const lease = crypto.randomUUID(),
    now = Date.now(),
    db = env.DB;
  const lock = await db
    .prepare(
      "UPDATE releases SET lease=?,lease_until=? WHERE id=? AND lease_until<? AND state IN ('queued','building','sending','pending','unknown') AND " + readyHosting,
    )
    .bind(lease, now + 180000, id, now)
    .run();
  if (!lock.meta.changes) return;
  const job = (await db.prepare('SELECT * FROM releases WHERE id=?').bind(id).first<Job>())!;
  const automaticPreview = isAutomaticPreview(job.env,job.target_domain);
  const update = async (
    state: string,
    note: string | null = null,
    remoteId: string | null = job.remote_id,
    host: string | null = job.host,
  ) => {
    await db
      .prepare('UPDATE releases SET state=?,note=?,remote_id=?,host=?,updated=? WHERE id=? AND lease=? AND ' + readyHosting
        + (state === 'failed' ? '' : ' AND ' + currentPublisher))
      .bind(state, note, remoteId, host, Date.now(), id, lease)
      .run();
  };
  async function destination() {
    const row = await hostingFor(env, job.site_id);
    const link = managedLink(row);
    if (!row || !link || job.link !== link.projectId)
      throw new HttpError(409, 'El destino cambió antes de publicar.');
    if (job.target_domain!==null) link.domain=job.target_domain;
    return { api: serviceApi(env, row), link };
  }
  async function authority() {
    if (job.cms_withdrawal_id) {
      if (!await db.prepare('SELECT 1 FROM releases WHERE id=? AND ' + withdrawalAuthority).bind(id).first())
        throw new HttpError(409,'La solicitud de retirada ya cambió.');
      return destination();
    }
    if (!job.actor) throw new HttpError(403, 'La cuenta que solicitó esta publicación ya no está disponible.');
    await roleFor(db, job.actor, job.site_id, canPublish);
    return destination();
  }
  let acknowledging = false;
  let uploading = false;
  try {
    // A provider may have already removed the alias before the Worker received the response.
    const checkingRemoval = !!job.withdraws && !!job.target_domain && job.state === 'sending';
    const checkingAssignment = !job.withdraws && job.target_domain!==null &&
      !!job.remote_id && job.state==='sending';
    const conn = checkingRemoval || checkingAssignment ? await destination() : await authority();
    const link = conn.link;
    if (job.withdraws) {
      const live = await db.prepare(
        `SELECT r.host,r.remote_id,r.request_key,r.created FROM live_releases l JOIN releases r ON r.id=l.release_id
         WHERE l.site_id=? AND l.env=? AND l.release_id=? AND r.link=? AND r.state='ready' AND l.domain=?`,
      ).bind(job.site_id,job.env,job.withdraws,link.projectId,job.target_domain ?? '').first<{host:string|null;remote_id:string|null;request_key:string|null;created:number}>();
      if (!live) throw new HttpError(409,'La versión publicada cambió antes de retirarla.');
      const alias = !automaticPreview && job.target_domain ? await conn.api.publicationAlias(link,job.env,live.remote_id ?? '') : undefined;
      if (!checkingRemoval || alias || automaticPreview) {
        const now = Date.now();
        const claim = await db.prepare(
          `UPDATE releases SET state='sending',updated=?1,lease_until=?2 WHERE id=?3 AND lease=?4 AND lease_until>?1
           AND EXISTS(SELECT 1 FROM live_releases l WHERE l.site_id=releases.site_id AND l.env=releases.env
             AND l.release_id=releases.withdraws AND l.domain=coalesce(releases.target_domain,''))
           AND ` + readyHosting + ' AND ' + currentPublisher,
        ).bind(now, now + 180000, id, lease).run();
        if (!claim.meta.changes) { await authority(); return; }
        if (automaticPreview) {
          if (!live.remote_id || !live.host) throw new HttpError(409,'No se pudo identificar la versión de Staging que querés retirar.');
          await conn.api.removeGeneratedPreview(link,live.remote_id,live.request_key ?? job.withdraws,live.created,live.host);
        } else if (alias) await conn.api.removeAlias(alias, link.teamId);
      }
      // The remote change is complete. Commit its receipt and disable this exact public link together.
      await db.batch([
        db.prepare("UPDATE releases SET state='unpublished',updated=?,note=NULL WHERE id=? AND lease=?")
          .bind(Date.now(),id,lease),
        db.prepare(`DELETE FROM live_releases WHERE site_id=? AND env=? AND release_id=? AND domain=?
          AND EXISTS(SELECT 1 FROM releases WHERE id=? AND lease=? AND state='unpublished')`)
          .bind(job.site_id,job.env,job.withdraws,job.target_domain ?? '',id,lease),
      ]);
      return;
    }
    let deployment;
    if (job.remote_id) deployment = await conn.api.deployment(job.remote_id, link.teamId);
    else if (job.state === 'unknown' || job.state === 'sending') {
      const found = await conn.api.findRequestId(link, id, job.created);
      if (!found) {
        if (Date.now() - job.updated > 150000)
          await update('failed', 'No se encontró la publicación solicitada.');
        return;
      }
      deployment = await conn.api.deployment(found, link.teamId);
    } else {
      await update('building');
      if (!job.target_domain) throw new HttpError(409,'Selecciona un dominio en los ajustes de publicación.');
      if (job.env === 'preview' && !automaticPreview) {
        const project = await conn.api.validate(link,false);
        await conn.api.validateDomain(link,'preview',project);
        if (!await prepareFirstPreview(db,job,lease,conn.api,link,project)) return;
      }
      const key = prefix(job.site_id, id),
        cached = await env.FILES.get(key + 'site.zip');
      const source = await manifest(env, job.site_id, id);
      let bytes: ArrayBuffer;
      if (cached) bytes = await cached.arrayBuffer();
      else {
        const result = await render(
          env,
          job.site_id,
          source,
          automaticPreview ? '' : link.domain,
          job.env === 'production',
        );
        bytes = result.bytes.buffer;
        for (const sha of result.assets)
          await db.prepare('INSERT OR IGNORE INTO release_assets VALUES(?,?)').bind(id, sha).run();
        await authority();
        await env.FILES.put(key + 'site.zip', bytes);
        if (await db.prepare('SELECT 1 FROM deleted_sites WHERE site_id=?').bind(job.site_id).first()) {
          await env.FILES.delete(key + 'site.zip');
          return;
        }
        // Staging includes the site assets in its archive. Give transfers their own Worker invocation.
        if (job.env === 'preview') {
          await update('building', 'Versión preparada. Enviando archivos a Vercel…');
          return;
        }
      }
      const zip = await JSZip.loadAsync(bytes);
      const checkpointKey = key + 'vercel-files.json';
      const checkpoint = await env.FILES.get(checkpointKey);
      const uploaded = checkpoint ? await checkpoint.json<FileReference[]>() : [];
      uploading = true;
      const batchSize = job.env === 'preview' ? previewFilesPerBatch : productionFilesPerBatch;
      const { files, remaining } = await conn.api.uploadBatch(zip, link.teamId, uploaded, batchSize);
      const verified = await authority();
      if (files.length > uploaded.length && (remaining || checkpoint)) {
        const stored = await env.FILES.put(checkpointKey, JSON.stringify(files), {
          onlyIf: checkpoint ? { etagMatches: checkpoint.etag } : { etagDoesNotMatch: '*' },
        });
        if (!stored) return;
        if (await db.prepare('SELECT 1 FROM deleted_sites WHERE site_id=?').bind(job.site_id).first()) {
          await env.FILES.delete(checkpointKey);
          return;
        }
      }
      if (remaining) {
        await update('building', `Enviando archivos a Vercel (${files.length} de ${files.length + remaining})…`);
        return;
      }
      const project = await verified.api.validate(link, false);
      if (!automaticPreview) await verified.api.validateDomain(link,job.env,project);
      if (job.env === 'preview') {
        if (!await verified.api.hasReadyProduction(project,link.teamId))
          throw new HttpError(409,'Vercel cambió el estado inicial del proyecto. Vuelve a publicar en staging.');
      }
      const claim = await db
        .prepare(
          "UPDATE releases SET state='sending',updated=?1,lease_until=?2 WHERE id=?3 AND lease=?4 AND lease_until>?1 AND " + readyHosting +
          ' AND ' + currentPublisher,
        )
        .bind(Date.now(), Date.now() + 180000, id, lease)
        .run();
      if (!claim.meta.changes) {
        await authority();
        return;
      }
      uploading = false;
      try {
        const indexStaging = job.env === 'preview' && siteIndexable(JSON.parse(source.settings).seo, true);
        deployment = await verified.api.deploy(link, project.name, files, job.env, id, indexStaging);
      } catch (e) {
        if (e instanceof VercelError && e.status >= 400 && e.status < 500) throw e;
        await update('unknown', 'Comprobando si se recibió la publicación…');
        return;
      }
    }
    const selective = job.target_domain!==null;
    // Persist the staged deployment before further provider lookups or an alias assignment can time out.
    if (selective && deployment?.id && !job.remote_id) {
      const receipt = await db.prepare('UPDATE releases SET remote_id=? WHERE id=? AND lease=? AND remote_id IS NULL')
        .bind(deployment.id,id,lease).run();
      if (!receipt.meta.changes) return;
      job.remote_id=deployment.id;
    }
    const requestKey = job.request_key ?? id;
    if (
      deployment?.id &&
      deployment.target === undefined &&
      deployment.readyState === 'READY'
    ) {
      const current = await conn.api.validate(link, false);
      if ((job.env==='production' && current.targets?.production?.id === deployment.id) || (selective &&
          await conn.api.findRequestId(link,requestKey,job.created,job.env) === deployment.id))
        deployment = { ...deployment, target: job.env };
      else if (selective && Date.now() - (job.ready_at ?? Date.now()) < 120000) {
        await db.prepare(`UPDATE releases SET state='pending',ready_at=coalesce(ready_at,?1),updated=?1,note=?2
          WHERE id=?3 AND lease=?4 AND `+readyHosting+' AND '+currentPublisher)
          .bind(Date.now(),'Verificando el entorno de publicación en Vercel…',id,lease).run();
        return;
      }
    }
    const result = deploymentResult(
      {
        requestId: job.request_key ?? id,
        startedAt: job.created,
        id: job.remote_id ?? undefined,
        readyAt: job.ready_at ?? undefined,
        state: 'pending',
      },
      deployment,
      link,
      job.env,
    );
    let r = result.run;
    if (selective && deployment?.readyState==='READY' && r.state!=='failed') {
      if (deployment.target!==job.env && !(job.env==='preview' && deployment.target===null))
        throw new HttpError(409,'No se pudo verificar el entorno de la versión preparada.');
      r = await confirmSelectedDomain(db,job,lease,conn.api,link,deployment,r);
    }
    if (r.readyAt && !job.ready_at)
      await db
        .prepare('UPDATE releases SET ready_at=? WHERE id=? AND lease=? AND ' + currentPublisher)
        .bind(r.readyAt, id, lease)
        .run();
    if (r.state === 'ready') {
      if (automaticPreview && job.cms_withdrawal_id && job.previous_deployment_id) {
        const previous = await db.prepare(`SELECT r.id,r.request_key,r.created,r.host FROM live_releases l JOIN releases r
          ON r.id=l.release_id AND r.env=l.env AND r.site_id=l.site_id WHERE l.site_id=? AND l.env='preview' AND l.domain=?
          AND r.remote_id=? AND r.link=? AND EXISTS(SELECT 1 FROM releases WHERE id=? AND lease=? AND ${currentPublisher})`)
          .bind(job.site_id,job.target_domain,job.previous_deployment_id,link.projectId,id,lease)
          .first<{id:string;request_key:string|null;created:number;host:string}>();
        if (!previous) throw new HttpError(409,'Cambió la versión de Staging que contenía los registros retirados.');
        await conn.api.removeGeneratedPreview(link,job.previous_deployment_id,previous.request_key ?? previous.id,previous.created,previous.host);
      }
      // A confirmed alias can be acknowledged after its original publisher loses access.
      const finishGuard = selective && r.host && !automaticPreview ? readyHosting : readyHosting + ' AND ' + currentPublisher;
      const confirmedAt = Date.now();
      acknowledging = Boolean(selective && r.host && !automaticPreview);
      const target = job.target_domain || r.host || '';
      const source = job.cms_queue_receipts != null && target ? await manifest(env,job.site_id,job.request_key ?? id) : undefined;
      const finish = [
        db
          .prepare(`UPDATE releases SET state='ready',host=?1,remote_id=?2,note=?3,updated=?4,ready_at=coalesce(ready_at,?4),
            target_domain=CASE WHEN env='production' AND target_domain='' THEN coalesce(?1,'') ELSE target_domain END
            WHERE id=?5 AND lease=?6 AND `
            + finishGuard)
          .bind(r.host ?? null, r.id ?? null, r.note ?? null, confirmedAt, id, lease),
        db
          .prepare(
            `INSERT INTO live_releases(site_id,env,release_id,domain)
             SELECT site_id,env,id,coalesce(nullif(target_domain,''),host,'')
             FROM releases WHERE id=? AND state='ready' AND lease=? AND ` + finishGuard +
              ' ON CONFLICT(site_id,env,domain) DO UPDATE SET release_id=excluded.release_id',
          )
          .bind(id, lease),
        saveCanonical(db, job.site_id, id, job.env === 'production' ? r.host ?? null : null),
      ];
      const cms = source ? await prepareCmsLiveStatements(db,job.site_id,job.env,target,id,source,confirmedAt,job.cms_index_selection,job.cms_queue_receipts) : [];
      let result;
      try { result = await db.batch([...finish,...cms]); }
      catch (cause) {
        if (!source || !(String(cause)+' '+String((cause as Error)?.cause)).includes('cms_index_changed')) throw cause;
        result = await db.batch([...finish,...cmsLiveStatements(db,job.site_id,job.env,target,id,source,confirmedAt)]);
      }
      if (!result[0].meta.changes) await authority();
    } else await update(r.state, r.note ?? null, r.id ?? null, r.host ?? null);
  } catch (e) {
    if (acknowledging) {
      // The provider has already assigned the domain. Retry its local receipt and CMS index together.
      await db.prepare("UPDATE releases SET state='pending',note='Confirmando el historial de publicación…',updated=? WHERE id=? AND lease=?")
        .bind(Date.now(),id,lease).run();
      return;
    }
    if (e instanceof VercelError && (e.status === 0 || e.status === 429 || e.status >= 500)) {
      if (uploading) {
        if (Date.now() - job.created < uploadRetryWindow) {
          await update('building', 'Reintentando el envío de archivos a Vercel…');
          return;
        }
      } else if (job.withdraws || job.remote_id || job.bootstrap_at !== null || job.state === 'unknown' || job.state === 'sending') return;
    }
    await update(
      'failed',
      e instanceof HttpError || e instanceof VercelError
        ? e.message
        : 'No se pudo preparar la versión. Revisa los recursos del sitio y vuelve a intentarlo.',
    );
  } finally {
    await db
      .prepare('UPDATE releases SET lease=NULL,lease_until=0 WHERE id=? AND lease=?')
      .bind(id, lease)
      .run();
  }
}
