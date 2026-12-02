import { defaultProductionDomain, isVercelProjectId, VercelError, type RemoteProject, type VercelApi } from './vercelApi';
import { HttpError, json, type Env } from './types';
import { hostingFor, serviceApi, type HostingRow } from './vercel';
import { canDeleteSite, siteDeletionAuthority } from './workspaces';
import { automaticPreviewTarget } from '../shared/publishTypes';

const leaseDuration = 180_000;
const retryDelay = 30_000;
const isMissing = (error: unknown) => error instanceof VercelError && error.status === 404;

async function findProject(api: VercelApi, idOrName: string, team: string) {
  try {
    return await api.project(idOrName, team);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function recoveredProject(api: VercelApi, row: HostingRow, team: string, account: string) {
  const project = await findProject(api, row.project_name, team);
  if (!project) return { kind: 'missing' } as const;
  if (!isVercelProjectId(project.id) || project.accountId !== account || project.name !== row.project_name)
    throw new HttpError(409, 'No se pudo confirmar el alojamiento del sitio.');
  if (!(await api.hasOwnershipKey(project.id, team, row.ownership_key)))
    return { kind: 'foreign' } as const;
  return { kind: 'owned', project } as const;
}

async function provision(env: Env, row: HostingRow, lease: string) {
  const api = serviceApi(env, row);
  const pinnedTeam = row.team_id ?? env.VERCEL_TEAM_ID;
  const { team, account } = pinnedTeam
    ? { team: pinnedTeam, account: pinnedTeam }
    : await api.defaultScope();
  if (row.account_id !== null && row.account_id !== account)
    throw new HttpError(409, 'No se pudo verificar la cuenta de alojamiento.');
  let projectId = row.project_id;
  let project: RemoteProject;
  if (!projectId) {
    let candidate = row.attempted_at === null
      ? { kind: 'missing' } as const
      : await recoveredProject(api, row, team, account);
    if (candidate.kind === 'missing') {
      // Pin the scope and record the attempt before the POST, including when its response never arrives.
      const claimed = await env.DB.prepare(
        `UPDATE managed_hosting SET team_id=?,account_id=?,attempted_at=?,lease_until=?
         WHERE site_id=? AND state='pending' AND lease=? AND lease_until>?`,
      ).bind(team, account, Date.now(), Date.now() + leaseDuration, row.site_id, lease, Date.now()).run();
      if (!claimed.meta.changes) return;
      try {
        candidate = { kind: 'owned', project: await api.createProject(row.project_name, team, row.ownership_key) };
      } catch (error) {
        if (!(error instanceof VercelError) || error.status !== 409) throw error;
        candidate = await recoveredProject(api, row, team, account);
        if (candidate.kind === 'missing') throw error;
      }
    }
    if (candidate.kind === 'foreign') {
      // A name collision is not proof of ownership. Retry under a fresh unrelated name.
      await env.DB.prepare(
        `UPDATE managed_hosting SET project_name='forma-' || lower(hex(randomblob(12))),attempted_at=NULL
         WHERE site_id=? AND lease=? AND state='pending'`,
      ).bind(row.site_id, lease).run();
      return;
    }
    project = candidate.project;
    if (!isVercelProjectId(project.id) || project.name !== row.project_name || project.accountId !== account)
      throw new HttpError(409, 'No se pudo confirmar el alojamiento del sitio.');
    projectId = project.id;
    // Keep the receipt even if deletion was requested while the provider was creating the project.
    const receipt = await env.DB.prepare('UPDATE managed_hosting SET project_id=? WHERE site_id=? AND lease=?')
      .bind(projectId, row.site_id, lease).run();
    if (!receipt.meta.changes) return;
  } else {
    project = await api.project(projectId,team);
    if (project.id !== projectId || project.accountId !== account)
      throw new HttpError(409, 'No se pudo confirmar el alojamiento del sitio.');
  }
  const options = await api.domains(projectId,team,project);
  const domain = defaultProductionDomain(options,project.name,row.project_name);
  await env.DB.prepare(
    `UPDATE managed_hosting SET state='ready',domain=CASE WHEN domain='' THEN ? ELSE domain END,
      staging_domain=CASE WHEN staging_domain='' THEN ? ELSE staging_domain END WHERE site_id=? AND state='pending' AND lease=?`,
  ).bind(domain, automaticPreviewTarget, row.site_id, lease).run();
}

async function removeRemote(env: Env, row: HostingRow, lease: string) {
  if (row.attempted_at !== null || row.project_id) {
    const api = serviceApi(env, row);
    const team = row.team_id ?? '';
    // An inaccessible scope can mask a project as a 404. Verify scope before accepting absence.
    const account = await api.accountId(team);
    if (account !== row.account_id) throw new HttpError(409, 'No se pudo verificar el alojamiento.');
    let id = row.project_id;
    if (id) {
      if (!isVercelProjectId(id)) throw new HttpError(409, 'No se pudo verificar el alojamiento.');
      const project = await findProject(api, id, team);
      if (!project) id = null;
      else if (project.id !== id || project.accountId !== account)
        throw new HttpError(409, 'No se pudo verificar el alojamiento.');
    } else {
      const result = await recoveredProject(api, row, team, account);
      if (result.kind === 'owned') {
        id = result.project.id;
        const receipt = await env.DB.prepare('UPDATE managed_hosting SET project_id=? WHERE site_id=? AND lease=?')
          .bind(id, row.site_id, lease).run();
        if (!receipt.meta.changes) return false;
      } else if (result.kind === 'missing' && row.attempted_at !== null && Date.now() < row.attempted_at + leaseDuration) {
        // The accepted POST can still be in flight after a timeout. Check again before completing.
        return false;
      }
    }
    if (id) {
      try {
        await api.deleteProject(id, team);
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    }
  }
  const receipt = await env.DB.prepare(
    "UPDATE managed_hosting SET remote_deleted=1 WHERE site_id=? AND state='deleting' AND lease=?",
  ).bind(row.site_id, lease).run();
  return !!receipt.meta.changes;
}

async function finishDeletion(env: Env, row: HostingRow, lease: string) {
  const site = row.site_id;
  // A deployment already accepted for sending must finish or time out before its project is removed.
  const active = await env.DB.prepare('SELECT 1 FROM releases WHERE site_id=? AND lease_until>? LIMIT 1')
    .bind(site, Date.now()).first();
  if (active) return;
  if (!row.remote_deleted && !(await removeRemote(env, row, lease))) return;
  for (const prefix of ['assets/', 'releases/']) {
    const page = await env.FILES.list({ prefix: prefix + site + '/', limit: 1000 });
    if (page.objects.length) await env.FILES.delete(page.objects.map(object => object.key));
    // Continue a large purge with the same durable record on the next pass.
    if (page.truncated) return;
  }
  const db = env.DB;
  await db.batch([
    db.prepare('DELETE FROM live_releases WHERE site_id=?').bind(site),
    db.prepare('DELETE FROM release_assets WHERE release_id IN (SELECT id FROM releases WHERE site_id=?)').bind(site),
    ...['releases', 'site_assets', 'resources', 'mutations', 'invitations', 'preferences'].map(
      table => db.prepare('DELETE FROM ' + table + ' WHERE site_id=?').bind(site),
    ),
    db.prepare("DELETE FROM preferences WHERE site_id='' AND key='route' AND value IN (?,?)")
      .bind('#/sitios/' + site + '/diseno', '#/sitios/' + site + '/cms'),
    db.prepare('DELETE FROM sites WHERE id=?').bind(site),
  ]);
}

async function processSite(env: Env, site: string) {
  const now = Date.now();
  const lease = crypto.randomUUID();
  const row = await env.DB.prepare(
    `UPDATE managed_hosting SET lease=?,lease_until=?
     WHERE site_id=? AND state!='ready' AND lease_until<=? AND next_attempt<=? RETURNING *`,
  ).bind(lease, now + leaseDuration, site, now, now).first<HostingRow>();
  if (!row) return;
  let retry = row.state === 'deleting' ? Date.now() + 1000 : 0;
  try {
    if (row.state === 'deleting') await finishDeletion(env, row, lease);
    else if (env.VERCEL_TOKEN) await provision(env, row, lease);
  } catch (error) {
    retry = Date.now() + retryDelay;
    console.warn('forma_hosting_retry', {
      operation: row.state,
      status: error instanceof VercelError || error instanceof HttpError ? error.status : 'internal',
    });
  } finally {
    await env.DB.prepare('UPDATE managed_hosting SET lease=NULL,lease_until=0,next_attempt=? WHERE site_id=? AND lease=?')
      .bind(retry, site, lease).run();
  }
}

export async function requestSiteHosting(env: Env, site: string) {
  // Insertion and migration both enqueue the intent in the same transaction as the site.
  if (env.VERCEL_TOKEN) await processSite(env, site);
}

export async function processHostingDue(env: Env) {
  const now = Date.now();
  const rows = await env.DB.prepare(
    `SELECT site_id FROM managed_hosting WHERE (state='deleting' OR (state='pending' AND ?))
     AND lease_until<=? AND next_attempt<=? ORDER BY next_attempt,site_id LIMIT 8`,
  ).bind(env.VERCEL_TOKEN ? 1 : 0, now, now).all<{ site_id: string }>();
  for (const row of rows.results) await processSite(env, row.site_id);
}

export async function deleteManagedSite(env: Env, site: string, actor: string): Promise<Response> {
  if (!(await canDeleteSite(env.DB, actor, site)))
    throw new HttpError(403, 'No tienes permiso para eliminar este sitio.');
  await env.DB.prepare(
    'INSERT OR IGNORE INTO deleted_sites(site_id,actor,deleted) SELECT ?1,?2,?3 WHERE EXISTS (' + siteDeletionAuthority + ')',
  ).bind(site, actor, Date.now()).run();
  if (!(await env.DB.prepare('SELECT 1 FROM deleted_sites WHERE site_id=?').bind(site).first()))
    throw new HttpError(403, 'No tienes permiso para eliminar este sitio.');
  await processSite(env, site);
  if (await hostingFor(env, site)) return json({ deleted: false, hosting: 'deleting' }, 202);
  return json({ deleted: true });
}
