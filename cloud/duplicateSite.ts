import { siteFontsError } from '../shared/siteFonts';
import { checkStoredFonts } from './assets';
import { requestSiteHosting } from './siteHosting';
import { type Actor, body, type Env, HttpError, json, validId } from './types';
import { textName } from './workspaces';

interface Duplication {
  site_id: string;
  source_id: string;
  workspace_id: string;
  actor: string;
  name: string;
  state: 'copying' | 'cleanup' | 'complete' | 'failed';
  failure_status: number | null;
  failure_message: string | null;
}

const leaseDuration = 180_000;
const mediaPerPass = 6;
const sourceAccess = `EXISTS (
  SELECT 1 FROM sites s JOIN workspace_members m ON m.workspace_id=s.workspace_id
  WHERE s.id=site_duplications.source_id AND s.workspace_id=site_duplications.workspace_id
    AND m.user_id=site_duplications.actor AND m.role='admin'
    AND NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id)
)`;
const activeLease = "EXISTS(SELECT 1 FROM site_duplications WHERE site_id=?1 AND lease=?2 AND state='copying')";

function receipt(db: D1Database, id: string) {
  return db.prepare('SELECT * FROM site_duplications WHERE site_id=?').bind(id).first<Duplication>();
}

const mediaPath = /^(?:\/api\/sites\/([\w-]+)\/assets|\/media\/published\/([\w-]+))\/([a-f0-9]{64})$/;
const mediaOrUrl =
  /(?:https?:)?\/\/[^\s"'\\<>(){},]+|(?:\/api\/sites\/[\w-]+\/assets|\/media\/published\/[\w-]+)\/[a-f0-9]{64}(?![a-f0-9])/gi;

function rewriteMedia(value: string, job: Duplication, hashes: Set<string>, origin: string) {
  // Normalize JSON escapes before scanning. Media appear in HTML, CSS, nested CMS lists and library records.
  const normalized = JSON.stringify(JSON.parse(value, (key, item) => key === 'formaComments' ? undefined : item));
  return normalized.replace(mediaOrUrl, (token) => {
    let url: URL;
    try {
      url = new URL(token, origin);
    } catch {
      return token;
    }
    if (url.origin !== origin) return token;
    const match = mediaPath.exec(url.pathname);
    if (!match) return token;
    const [, privateSite, publicSite, sha] = match;
    if (publicSite && publicSite !== job.source_id) return token;
    if ((privateSite ?? publicSite) !== job.source_id) {
      throw new HttpError(409, 'El diseño contiene un recurso de otro sitio.');
    }
    hashes.add(sha);
    return '/api/sites/' + job.site_id + '/assets/' + sha + url.search + url.hash;
  });
}

async function copySettings(db: D1Database, value: string, job: Duplication, hashes: Set<string>, origin: string) {
  const { fonts, ...rest } = JSON.parse(value);
  const rewritten = rewriteMedia(JSON.stringify(rest), job, hashes, origin);
  if (fonts === undefined) return rewritten;
  if (siteFontsError(fonts, job.source_id)) throw new HttpError(409, 'La biblioteca de fuentes del sitio de origen no es válida.');
  await checkStoredFonts(db, job.source_id, fonts, 409);
  // Licenses are verbatim text. Only the declared font files represent media references.
  for (const family of fonts) for (const face of family.faces) for (const file of face.files) {
    const sha = file.src.slice(-64);
    hashes.add(sha);
    file.src = '/api/sites/' + job.site_id + '/assets/' + sha;
  }
  return JSON.stringify({ ...JSON.parse(rewritten), fonts });
}

async function prepareResources(env: Env, job: Duplication, lease: string) {
  const db = env.DB;
  const sizes = await db.prepare(`SELECT key,length(CAST(value AS BLOB)) AS bytes
    FROM site_duplication_resources WHERE site_id=? AND prepared=0 ORDER BY key LIMIT 16`)
    .bind(job.site_id).all<{ key: string; bytes: number }>();
  if (!sizes.results.length) return;
  const keys: string[] = [];
  let bytes = 0;
  for (const row of sizes.results) {
    if (keys.length && bytes + row.bytes > 1_800_000) break;
    keys.push(row.key);
    bytes += row.bytes;
  }
  const rows = await db.prepare(`SELECT key,value FROM site_duplication_resources WHERE site_id=?
    AND key IN (SELECT value FROM json_each(?))`).bind(job.site_id, JSON.stringify(keys))
    .all<{ key: string; value: string }>();
  const hashes = new Set<string>();
  const origin = new URL(env.APP_ORIGIN).origin;
  const changes: D1PreparedStatement[] = [];
  for (const row of rows.results) {
    const value = row.key === 'settings'
      ? await copySettings(db, row.value, job, hashes, origin)
      : rewriteMedia(row.value, job, hashes, origin);
    changes.push(db.prepare(
      'UPDATE site_duplication_resources SET value=?4,prepared=1 WHERE site_id=?1 AND key=?3 AND ' + activeLease,
    ).bind(job.site_id, lease, row.key, value));
  }
  if (hashes.size) {
    const requested = JSON.stringify([...hashes]);
    const registered = await db.prepare(`SELECT count(*) AS total FROM site_assets WHERE site_id=?
      AND sha IN (SELECT value FROM json_each(?))`).bind(job.source_id, requested).first<number>('total');
    if (registered !== hashes.size) {
      throw new HttpError(409, 'Hay archivos del sitio que todavía no están disponibles.');
    }
    changes.push(
      db.prepare(
        `INSERT OR IGNORE INTO site_duplication_assets(site_id,sha,mime)
      SELECT ?1,sha,mime FROM site_assets WHERE site_id=?3 AND sha IN (SELECT value FROM json_each(?4)) AND ` +
          activeLease,
      )
        .bind(job.site_id, lease, job.source_id, requested),
    );
  }
  if (changes.length) await db.batch(changes);
}

async function copyMedia(env: Env, job: Duplication, lease: string) {
  const db = env.DB;
  const assets = await db.prepare(`SELECT sha,mime FROM site_duplication_assets
    WHERE site_id=? AND copied=0 ORDER BY sha LIMIT ?`).bind(job.site_id, mediaPerPass)
    .all<{ sha: string; mime: string }>();
  for (const asset of assets.results) {
    // The binary source is always the authorized site's namespace and a digest registered to that site.
    const object = await env.FILES.get('assets/' + job.source_id + '/' + asset.sha);
    if (!object) throw new HttpError(409, 'Falta un archivo en el sitio de origen.');
    const key = 'assets/' + job.site_id + '/' + asset.sha;
    await env.FILES.put(key, object.body, { httpMetadata: { contentType: asset.mime } });
    const marked = await db.prepare(
      'UPDATE site_duplication_assets SET copied=1 WHERE site_id=?1 AND sha=?3 AND ' + activeLease,
    ).bind(job.site_id, lease, asset.sha).run();
    if (!marked.meta.changes) {
      // A delayed PUT may finish after cancellation or after deletion of an already completed copy.
      const discarded = await db.prepare(`SELECT 1 FROM site_duplications j WHERE j.site_id=?1
        AND (j.state IN ('cleanup','failed') OR EXISTS(SELECT 1 FROM deleted_sites WHERE site_id=?1))`)
        .bind(job.site_id).first();
      if (discarded) await env.FILES.delete(key);
      return;
    }
  }
}

async function cleanCopy(env: Env, job: Duplication, lease: string) {
  // This prefix is reserved before the first write. Never remove an existing site's objects.
  const existing = await env.DB.prepare('SELECT 1 FROM sites WHERE id=?').bind(job.site_id).first();
  if (!existing) {
    const page = await env.FILES.list({ prefix: 'assets/' + job.site_id + '/', limit: 1000 });
    if (page.objects.length) await env.FILES.delete(page.objects.map((object) => object.key));
    if (page.truncated) return;
  }
  await env.DB.prepare(
    "UPDATE site_duplications SET state='failed' WHERE site_id=? AND lease=? AND state='cleanup'",
  )
    .bind(job.site_id, lease).run();
}

async function processCopy(env: Env, id: string) {
  const db = env.DB;
  const lease = crypto.randomUUID();
  const now = Date.now();
  const job = await db.prepare(`UPDATE site_duplications SET lease=?2,lease_until=?3
    WHERE site_id=?1 AND state IN ('copying','cleanup') AND lease_until<=?4 AND next_attempt<=?4 RETURNING *`)
    .bind(id, lease, now + leaseDuration, now).first<Duplication>();
  if (!job) return false;
  let retry = now;
  try {
    if (job.state === 'cleanup') {
      await cleanCopy(env, job, lease);
      return false;
    }
    const allowed = () =>
      db.prepare('SELECT 1 FROM site_duplications WHERE site_id=? AND ' + sourceAccess)
        .bind(id).first();
    if (!(await allowed())) throw new HttpError(403, 'El sitio de origen ya no está disponible en este espacio.');
    await prepareResources(env, job, lease);
    await copyMedia(env, job, lease);
    const result = await db.prepare(
      `UPDATE site_duplications SET state='committing'
      WHERE site_id=?1 AND state='copying' AND lease=?2 AND lease_until>?3
      AND NOT EXISTS(SELECT 1 FROM site_duplication_resources WHERE site_id=?1 AND prepared=0)
      AND NOT EXISTS(SELECT 1 FROM site_duplication_assets WHERE site_id=?1 AND copied=0)
      AND NOT EXISTS(SELECT 1 FROM deleted_sites WHERE site_id=?1)
      AND NOT EXISTS(SELECT 1 FROM sites WHERE id=?1) AND ` + sourceAccess,
    ).bind(id, lease, Date.now()).run();
    if (result.meta.changes) return true;
    if (!(await allowed())) throw new HttpError(403, 'El sitio de origen ya no está disponible en este espacio.');
    return false;
  } catch (error) {
    if (error instanceof HttpError || error instanceof SyntaxError) {
      const failure = error instanceof HttpError
        ? error
        : new HttpError(409, 'Hay datos del diseño que no se pueden duplicar.');
      const canceled = await db.prepare(
        `UPDATE site_duplications SET state='cleanup',failure_status=?,failure_message=?
        WHERE site_id=? AND lease=? AND state='copying'`,
      ).bind(failure.status, failure.message, id, lease).run();
      if (canceled.meta.changes) await cleanCopy(env, job, lease);
    } else {
      retry = Date.now() + 5_000;
      console.warn('forma_site_duplication_retry', { operation: job.state });
    }
    return false;
  } finally {
    await db.prepare(
      'UPDATE site_duplications SET lease=NULL,lease_until=0,next_attempt=? WHERE site_id=? AND lease=?',
    )
      .bind(retry, id, lease).run();
  }
}

export async function processSiteDuplications(env: Env, workspaceId?: string) {
  const now = Date.now();
  const jobs = await env.DB.prepare(`SELECT site_id FROM site_duplications
    WHERE state IN ('copying','cleanup') AND lease_until<=?1 AND next_attempt<=?1
      AND (?2 IS NULL OR workspace_id=?2)
    ORDER BY next_attempt,created LIMIT 2`).bind(now, workspaceId ?? null).all<{ site_id: string }>();
  for (const row of jobs.results) await processCopy(env, row.site_id);
}

export async function duplicateSite(req: Request, env: Env, actor: Actor, source: string, ctx?: ExecutionContext) {
  if (req.method !== 'POST') throw new HttpError(405, 'Método no admitido.');
  const data = await body(req, 2048);
  const id = data?.id, workspace = data?.workspaceId, name = textName(data?.name);
  if (!validId(id) || !validId(source) || !validId(workspace) || id === source) {
    throw new HttpError(400, 'Identificador de copia no válido.');
  }
  const db = env.DB;
  const role = await db.prepare('SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?')
    .bind(workspace, actor.id).first<string>('role');
  if (!role) throw new HttpError(404, 'Espacio de trabajo no disponible.');
  if (role !== 'admin') throw new HttpError(403, 'Necesitas administrar el espacio para duplicar un sitio.');
  const inserted = await db.prepare(
    `INSERT INTO site_duplications(site_id,source_id,workspace_id,actor,name,source_revision,created)
    SELECT ?1,s.id,s.workspace_id,m.user_id,?5,s.seq,?6 FROM sites s
    JOIN workspace_members m ON m.workspace_id=s.workspace_id AND m.user_id=?4 AND m.role='admin'
    JOIN resources settings ON settings.site_id=s.id AND settings.key='settings' AND settings.value IS NOT NULL
    JOIN resources pages ON pages.site_id=s.id AND pages.key='pages' AND json_array_length(pages.value)>0
    WHERE s.id=?2 AND s.workspace_id=?3 AND NOT EXISTS(SELECT 1 FROM sites WHERE id=?1)
      AND NOT EXISTS(SELECT 1 FROM site_duplications WHERE site_id=?1)
      AND NOT EXISTS(SELECT 1 FROM deleted_sites WHERE site_id IN (?1,?2))
      AND NOT EXISTS(SELECT 1 FROM json_each(pages.value) p WHERE NOT EXISTS(
        SELECT 1 FROM resources item WHERE item.site_id=s.id AND item.key='page/'||p.value AND item.value IS NOT NULL
      ))
    ON CONFLICT(site_id) DO NOTHING`,
  ).bind(id, source, workspace, actor.id, name, Date.now()).run();
  const job = await receipt(db, id);
  if (!job) {
    const available = await db.prepare(`SELECT 1 FROM sites WHERE id=?1 AND workspace_id=?2
      AND NOT EXISTS(SELECT 1 FROM deleted_sites WHERE site_id=?1)`).bind(source, workspace).first();
    if (!available) throw new HttpError(404, 'Sitio de origen no disponible.');
    if (await db.prepare('SELECT 1 FROM deleted_sites WHERE site_id=?').bind(id).first()) {
      throw new HttpError(410, 'La copia fue eliminada.');
    }
    if (await db.prepare('SELECT 1 FROM sites WHERE id=?').bind(id).first()) {
      throw new HttpError(409, 'El identificador de la copia ya está ocupado.');
    }
    throw new HttpError(409, 'Sincroniza el diseño del sitio antes de duplicarlo.');
  }
  if (job.source_id !== source || job.actor !== actor.id || job.workspace_id !== workspace || job.name !== name) {
    throw new HttpError(409, 'El identificador de la copia ya está ocupado.');
  }
  if (job.state === 'copying') {
    if (await processCopy(env, id)) ctx?.waitUntil(requestSiteHosting(env, id));
  }
  const current = job.state === 'copying' ? await receipt(db, id) : job;
  if (!current) throw new HttpError(409, 'No se pudo confirmar la copia.');
  if (current.failure_message) throw new HttpError(current.failure_status ?? 409, current.failure_message);
  if (current.state !== 'complete') return json({ id, pending: true }, 202);
  const exists = await db.prepare(`SELECT 1 FROM sites WHERE id=?1 AND workspace_id=?2
    AND NOT EXISTS(SELECT 1 FROM deleted_sites WHERE site_id=?1)`).bind(id, workspace).first();
  if (!exists) throw new HttpError(410, 'La copia ya no está disponible en este espacio.');
  return json({ id }, inserted.meta.changes ? 201 : 200);
}
