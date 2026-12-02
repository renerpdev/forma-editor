import { safeKey, type DocumentMap } from '../shared/documents';
import { canManageSiteSettings, roleIds } from '../shared/roles';
import { siteFontsError } from '../shared/siteFonts';
import { previewSiteBackup, type SiteBackup, type SiteBackupCreated, type SiteBackupPage, type SiteBackupPreview, type SiteBackupRestored } from '../shared/siteBackups';
import { body, digest, HttpError, json, roleFor, sqlRoles, validId, type Actor, type Env, type Role } from './types';
import { checkStoredFonts } from './assets';

const interval = 15 * 60_000;
const retryDelay = 2 * 60_000;
const managers = sqlRoles(roleIds.filter(canManageSiteSettings));
const accessible = 'EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?2)';
const available = 'NOT EXISTS(SELECT 1 FROM deleted_sites WHERE site_id=?1)';
const fields = 'id,kind,created_at AS createdAt,revision,pages,styles,elements,entries';
const due = 'covered_revision<changed_revision AND next_at<=?2';
const backupId = (value: unknown): value is string => typeof value === 'string' && /^(?:b|r)-[\w-]{1,105}$/.test(value);
const unavailable = () => new HttpError(409, 'Los datos de esta versión están incompletos.');
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
type Counts = Pick<SiteBackup, 'pages' | 'styles' | 'elements' | 'entries'>;
type Stored = SiteBackup & { release_id: string | null; object_key: string };
type Draft = { revision: number; map: DocumentMap };

function documents(input: unknown): DocumentMap {
  if (!object(input)) throw unavailable();
  const map: DocumentMap = Object.create(null);
  for (const [key, value] of Object.entries(input)) {
    if (!safeKey(key) || key.startsWith('thread/') || key.startsWith('message/')) continue;
    if (typeof value !== 'string') throw unavailable();
    // Older page payloads may still carry their own copy of site metadata or discussions.
    if (key.startsWith('page/') && (value.includes('"formaComments"') || value.includes('"formaSite"'))) {
      const page = JSON.parse(value);
      const root = page?.frames?.[0]?.component;
      if (!object(root)) throw unavailable();
      delete root.formaComments;
      delete root.formaSite;
      map[key] = JSON.stringify(page);
    } else map[key] = value;
  }
  return map;
}

function listValue(map: DocumentMap, key: string): unknown[] {
  const value: unknown = JSON.parse(map[key] ?? '[]');
  if (!Array.isArray(value)) throw unavailable();
  return value;
}

function serialize(map: DocumentMap) {
  // Values are already serialized documents. Canonical key order also deduplicates restored release manifests.
  return JSON.stringify(map, Object.keys(map).sort());
}

function counts(map: DocumentMap): Counts {
  const pages = listValue(map, 'pages');
  if (!pages.length || !object(JSON.parse(map.settings ?? 'null'))) throw unavailable();
  let elements: number | null = 0;
  for (const id of pages) {
    if (typeof id !== 'string' || !map['page/' + id]) throw unavailable();
    const root = JSON.parse(map['page/' + id])?.frames?.[0]?.component;
    if (!object(root)) throw unavailable();
    const stack: unknown[] = [root.components];
    while (stack.length) {
      const item = stack.pop();
      if (Array.isArray(item)) {
        for (const child of item) stack.push(child);
      } else if (object(item)) {
        if (item.type !== 'textnode' && item.type !== 'comment' && elements !== null) elements++;
        stack.push(item.components);
      } else if (typeof item === 'string' && /<[a-z]/i.test(item)) {
        // Raw markup has no stored component tree from which to count elements.
        elements = null;
      }
    }
  }
  let entries = 0;
  for (const id of listValue(map, 'collections')) {
    if (typeof id !== 'string' || !map['schema/' + id]) throw unavailable();
    const ordered = listValue(map, 'entries/' + id);
    if (ordered.some(key => typeof key !== 'string' || !map['entry/' + id + '/' + key])) throw unavailable();
    entries += ordered.length;
  }
  return { pages: pages.length, styles: listValue(map, 'design/styles').length, elements, entries };
}

async function draft(env: Env, site: string, actor: string | null): Promise<Draft> {
  // The sequence and all live documents are read in the same D1 transaction.
  const guard = available + ' AND (?2 IS NULL OR ' + accessible + ')';
  const [head, rows] = await env.DB.batch([
    env.DB.prepare('SELECT seq FROM sites WHERE id=?1 AND ' + guard).bind(site, actor),
    env.DB.prepare(`SELECT key,value FROM resources WHERE site_id=?1 AND value IS NOT NULL
      AND key NOT GLOB 'thread/*' AND key NOT GLOB 'message/*' AND ` + guard + ' ORDER BY key').bind(site, actor),
  ]);
  const revision = (head.results[0] as { seq: number } | undefined)?.seq;
  if (revision === undefined) throw new HttpError(404, 'Sitio no disponible.');
  return { revision, map: documents(Object.fromEntries((rows.results as { key: string; value: string }[]).map(row => [row.key, row.value]))) };
}

async function manifest(env: Env, row: Stored) {
  const stored = await env.FILES.get(row.object_key);
  if (!stored) throw new HttpError(409, 'El archivo de esta versión ya no está disponible.');
  try { return documents(await stored.json()); }
  catch (error) { if (error instanceof SyntaxError) throw unavailable(); throw error; }
}

function publicBackup(row: SiteBackup): SiteBackup {
  const { id, kind, createdAt, revision, pages, styles, elements, entries } = row;
  return { id, kind, createdAt, revision, pages, styles, elements, entries };
}

async function lookup(env: Env, site: string, id: string, actor: string) {
  const row = await env.DB.prepare('SELECT ' + fields + ',object_key,release_id FROM site_backup_history WHERE site_id=?1 AND id=?3 AND ' + accessible)
    .bind(site, actor, id).first<Stored>();
  if (!row) throw new HttpError(404, 'Versión no disponible.');
  return row;
}

async function history(env: Env, site: string, actor: string, query: URLSearchParams) {
  const limit = Number(query.get('limit') ?? 10);
  const cursor = query.get('cursor');
  const position = cursor?.match(/^(\d{1,16})\.([\w-]+)$/);
  if (!Number.isInteger(limit) || limit < 1 || limit > 25 ||
    (cursor !== null && (!position || !Number.isSafeInteger(Number(position[1])) || !backupId(position[2]))))
    throw new HttpError(400, 'Página de historial no válida.');
  const [head, page] = await env.DB.batch([
    env.DB.prepare('SELECT seq FROM sites WHERE id=?1 AND ' + accessible).bind(site, actor),
    env.DB.prepare('SELECT ' + fields + ',object_key,release_id FROM site_backup_history WHERE site_id=?1 AND ' + accessible +
      ' AND (?3 IS NULL OR (created_at,id)<(?3,?4)) ORDER BY created_at DESC,id DESC LIMIT ?5')
      .bind(site, actor, position ? Number(position[1]) : null, position?.[2] ?? '', limit + 1),
  ]);
  if (!head.results.length) throw new HttpError(404, 'Sitio no disponible.');
  const rows = (page.results as unknown as Stored[]).slice(0, limit);
  const missing = rows.filter(row => row.release_id && row.pages === null);
  const cache: D1PreparedStatement[] = [];
  // Read only the visible page of old manifests once. A missing archive must never borrow today's counts.
  for (const row of missing) {
    try {
      const found = counts(await manifest(env, row));
      Object.assign(row, found);
      cache.push(env.DB.prepare(`INSERT OR IGNORE INTO release_backup_counts(release_id,pages,styles,elements,entries)
        SELECT id,?3,?4,?5,?6 FROM releases WHERE site_id=?1 AND id=?2`)
        .bind(site, row.release_id, found.pages, found.styles, found.elements, found.entries));
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 409) && !(error instanceof SyntaxError)) throw error;
    }
  }
  if (cache.length) await env.DB.batch(cache);
  const last = rows.at(-1);
  return json({
    backups: rows.map(publicBackup), revision: (head.results[0] as { seq: number }).seq,
    nextCursor: last && page.results.length > limit ? last.createdAt + '.' + last.id : null,
  } satisfies SiteBackupPage);
}

function makeBackup(current: Draft, kind: SiteBackup['kind'], now: number): SiteBackup {
  return { id: 'b-' + crypto.randomUUID(), kind, createdAt: now, revision: current.revision, ...counts(current.map) };
}

function insertBackup(db: D1Database, site: string, backup: SiteBackup, actor: string | null, request: string | null) {
  const { id, kind, createdAt, revision, pages, styles, elements, entries } = backup;
  return db.prepare(`INSERT INTO site_backups(site_id,id,kind,created_at,revision,actor,request_id,pages,styles,elements,entries)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11 FROM sites WHERE id=?1 AND ` + available + `
    AND (?6 IS NULL OR EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?6 AND role IN (${managers})))
    AND (?3!='automatic' OR EXISTS(SELECT 1 FROM site_backup_schedule WHERE site_id=?1
      AND covered_revision<?5 AND next_at<=?4))
    ` + (kind === 'before-restore' ? '' : 'ON CONFLICT DO NOTHING'))
    .bind(site, id, kind, createdAt, revision, actor, request, pages, styles, elements, entries);
}

function cover(db: D1Database, site: string, backup: SiteBackup, revision: number, fingerprint: string | null) {
  // A concurrently edited revision remains dirty. A competing request cannot acknowledge its own failed insert.
  return db.prepare(`INSERT INTO site_backup_schedule(site_id,changed_revision,covered_revision,next_at,fingerprint)
    SELECT ?1,?3,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM site_backups WHERE site_id=?1 AND id=?2)
    ON CONFLICT(site_id) DO UPDATE SET changed_revision=max(changed_revision,excluded.changed_revision),
      covered_revision=excluded.covered_revision,next_at=excluded.next_at,fingerprint=excluded.fingerprint
    WHERE covered_revision<=excluded.covered_revision`).bind(site, backup.id, revision, backup.createdAt + interval, fingerprint);
}

async function commitFile(env: Env, site: string, backup: SiteBackup, serialized: string, statements: D1PreparedStatement[]) {
  // The site's existing deletion worker sweeps this reserved namespace along with release archives.
  const key = 'releases/' + site + '/.backups/' + backup.id + '.json';
  try {
    await env.FILES.put(key, serialized, { httpMetadata: { contentType: 'application/json' } });
    const result = await env.DB.batch(statements);
    if (result[0].meta.changes) return true;
  } catch (error) {
    // A lost D1 acknowledgement may follow a successful commit. Delete only an unreferenced attempt.
    if (!(await env.DB.prepare('SELECT 1 FROM site_backups WHERE site_id=? AND id=?').bind(site, backup.id).first()))
      await env.FILES.delete(key);
    throw error;
  }
  await env.FILES.delete(key);
  return false;
}

async function manual(env: Env, site: string, actor: string, request: string) {
  const receipt = async () => {
    const row = await env.DB.prepare('SELECT ' + fields + ",actor FROM site_backups WHERE site_id=? AND kind='manual' AND request_id=?")
      .bind(site, request).first<SiteBackup & { actor: string | null }>();
    if (row && row.actor !== actor) throw new HttpError(409, 'El identificador de operación ya está en uso.');
    return row && publicBackup(row);
  };
  const existing = await receipt();
  if (existing) return json({ backup: existing } satisfies SiteBackupCreated);
  const current = await draft(env, site, actor);
  const backup = makeBackup(current, 'manual', Date.now()), serialized = serialize(current.map);
  const saved = await commitFile(env, site, backup, serialized, [
    insertBackup(env.DB, site, backup, actor, request),
    cover(env.DB, site, backup, current.revision, await digest(serialized)),
  ]);
  if (saved) return json({ backup } satisfies SiteBackupCreated, 201);
  await roleFor(env.DB, actor, site, canManageSiteSettings);
  const replay = await receipt();
  if (replay) return json({ backup: replay } satisfies SiteBackupCreated);
  throw new HttpError(409, 'El sitio cambió mientras se guardaba el respaldo.');
}

async function automatic(env: Env, site: string, now: number) {
  const queue = await env.DB.prepare('SELECT fingerprint FROM site_backup_schedule WHERE site_id=?1 AND ' + due + ' AND ' + available)
    .bind(site, now).first<{ fingerprint: string | null }>();
  if (!queue) return;
  const current = await draft(env, site, null);
  const backup = makeBackup(current, 'automatic', now), serialized = serialize(current.map);
  const hash = await digest(serialized);
  if (queue.fingerprint === hash) {
    await env.DB.prepare('UPDATE site_backup_schedule SET covered_revision=?3,next_at=?4 WHERE site_id=?1 AND ' + due +
      ' AND covered_revision<?3 AND fingerprint=?5').bind(site, now, current.revision, now + interval, hash).run();
    return;
  }
  await commitFile(env, site, backup, serialized, [
    insertBackup(env.DB, site, backup, null, null), cover(env.DB, site, backup, current.revision, hash),
  ]);
}

export async function processDueSiteBackups(env: Env, now = Date.now()) {
  const { results } = await env.DB.prepare(`SELECT q.site_id FROM site_backup_schedule q
    WHERE q.covered_revision<q.changed_revision AND q.next_at<=?
    AND NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=q.site_id)
    ORDER BY q.next_at,q.site_id LIMIT 5`).bind(now).all<{ site_id: string }>();
  for (const row of results) {
    try { await automatic(env, row.site_id, now); }
    catch (error) {
      await env.DB.prepare('UPDATE site_backup_schedule SET next_at=?3 WHERE site_id=?1 AND ' + due)
        .bind(row.site_id, now, now + retryDelay).run();
      if (!(error instanceof HttpError && (error.status === 404 || error.status === 409)))
        console.warn('forma_site_backup_retry', { site: row.site_id });
    }
  }
}

function mergeInventory(saved: unknown[], current: unknown[], property: 'src' | 'id') {
  const key = (item: unknown) => object(item) ? item[property] ?? JSON.stringify(item) : item;
  const keys = new Set(saved.map(key));
  return [...saved, ...current.filter(item => !keys.has(key(item)))];
}

function restoredDocuments(saved: DocumentMap, current: DocumentMap): DocumentMap {
  const next = { ...saved };
  // Restore editorial settings; keep the current hosting, domain and other operational metadata.
  const settings = JSON.parse(current.settings ?? '{}');
  const savedSettings = JSON.parse(saved.settings);
  for (const key of ['name','language','favicon','seo','fonts']) {
    if (Object.hasOwn(savedSettings, key)) settings[key] = savedSettings[key];
    else delete settings[key];
  }
  next.settings = JSON.stringify(settings);
  const design = JSON.parse(saved['design/site'] ?? '{}');
  delete design.fonts;
  const currentDesign = JSON.parse(current['design/site'] ?? '{}');
  for (const key of ['hosting','domain']) {
    if (Object.hasOwn(currentDesign, key)) design[key] = currentDesign[key];
    else delete design[key];
  }
  if (Array.isArray(currentDesign.assetFolders))
    design.assetFolders = mergeInventory(design.assetFolders ?? [], currentDesign.assetFolders, 'id');
  if (Object.keys(design).length || saved['design/site']) next['design/site'] = JSON.stringify(design);
  // Releases intentionally store an empty asset library. Site uploads and newer inventory survive a restore.
  if (current['design/assets'])
    next['design/assets'] = JSON.stringify(mergeInventory(listValue(saved, 'design/assets'), listValue(current, 'design/assets'), 'src'));
  return next;
}

async function preserveCmsLifecycle(db: D1Database, site: string, snapshot: DocumentMap) {
  const keys = Object.keys(snapshot).filter(key => key.startsWith('entry/'));
  const deleted = new Set<string>();
  for (let i=0;i<keys.length;i+=500) {
    const group = keys.slice(i,i+500);
    const {results} = await db.prepare(`SELECT k.value AS key, d.key IS NOT NULL AS deleted, a.key IS NOT NULL AS archived
      FROM json_each(?2) k LEFT JOIN cms_deleted_records d ON d.site_id=?1 AND d.key=k.value
      LEFT JOIN cms_archived_records a ON a.site_id=?1 AND a.key=k.value`).bind(site,JSON.stringify(group))
      .all<{key:string;deleted:number;archived:number}>();
    for (const row of results) {
      if (row.deleted) { delete snapshot[row.key]; deleted.add(row.key); continue; }
      const data = JSON.parse(snapshot[row.key]);
      if (Boolean(data.archived) === Boolean(row.archived)) continue;
      if (row.archived) data.archived = true;
      else delete data.archived;
      snapshot[row.key] = JSON.stringify(data);
    }
  }
  if (deleted.size) for (const id of listValue(snapshot,'collections')) {
    const order = 'entries/'+id;
    if (snapshot[order]) snapshot[order] = JSON.stringify(listValue(snapshot,order).filter(key => !deleted.has('entry/'+id+'/'+key)));
  }
}

async function restore(env: Env, site: string, actor: string, role: Role, id: string, request: string, expected: number) {
  const db = env.DB, operation = 'backup-restore:' + request;
  const fingerprint = await digest(JSON.stringify([id, expected]));
  const receipt = async (): Promise<SiteBackupRestored | undefined> => {
    const row = await db.prepare(`SELECT m.actor,m.digest,m.revision,b.id AS previousBackupId
      FROM mutations m JOIN site_backups b ON b.site_id=m.site_id AND b.kind='before-restore' AND b.request_id=?3
      WHERE m.site_id=?1 AND m.id=?2`).bind(site, operation, request)
      .first<SiteBackupRestored & { actor: string; digest: string }>();
    if (!row) return;
    if (row.actor !== actor || row.digest !== fingerprint) throw new HttpError(409, 'El identificador de operación ya está en uso.');
    return { revision: row.revision, previousBackupId: row.previousBackupId };
  };
  const prior = await receipt();
  if (prior) return json(prior);
  const source = await lookup(env, site, id, actor);
  const current = await draft(env, site, actor);
  if (current.revision !== expected) {
    const replay = await receipt();
    if (replay) return json(replay);
    throw new HttpError(409, 'El borrador cambió. Actualiza el historial antes de restaurar.');
  }
  const saved = await manifest(env, source);
  counts(saved);
  const snapshot = restoredDocuments(saved, current.map);
  await preserveCmsLifecycle(db, site, snapshot);
  const fonts = JSON.parse(snapshot.settings).fonts;
  if (siteFontsError(fonts, site)) throw unavailable();
  await checkStoredFonts(db, site, fonts, 409);
  const before = makeBackup(current, 'before-restore', Date.now()), revision = current.revision + 1;
  const statements = [
    db.prepare('INSERT INTO mutations(site_id,id,actor,digest,revision,role) VALUES(?,?,?,?,?,?)')
      .bind(site, operation, actor, fingerprint, revision, role),
    insertBackup(db, site, before, actor, request),
  ];
  const change = db.prepare(`INSERT INTO resources(site_id,key,value,rev) VALUES(?,?,?,?)
    ON CONFLICT(site_id,key) DO UPDATE SET value=excluded.value,rev=excluded.rev`);
  for (const key of new Set([...Object.keys(current.map), ...Object.keys(snapshot)])) {
    if (current.map[key] !== snapshot[key])
      statements.push(change.bind(site, key, snapshot[key] ?? null, revision));
  }
  statements.push(
    db.prepare('UPDATE sites SET pages=?,name=coalesce(?,name),updated=? WHERE id=?')
      .bind(listValue(snapshot, 'pages').length, JSON.parse(snapshot.settings).name ?? null, before.createdAt, site),
    cover(db, site, before, revision, await digest(serialize(snapshot))),
    db.prepare("INSERT INTO audit(actor,site_id,event,target,time) VALUES(?,?,'backup.restore',?,?)")
      .bind(actor, site, id, before.createdAt),
  );
  try {
    await commitFile(env, site, before, serialize(current.map), statements);
  } catch (error) {
    const replay = await receipt();
    if (replay) return json(replay);
    const reason = String(error) + ' ' + String((error as Error)?.cause);
    if (reason.includes('permission_changed')) throw new HttpError(403, 'Tus permisos cambiaron durante la restauración.');
    if (reason.includes('revision_changed')) throw new HttpError(409, 'El borrador cambió. Actualiza el historial antes de restaurar.');
    throw error;
  }
  return json({ revision, previousBackupId: before.id } satisfies SiteBackupRestored);
}

export async function siteBackupsRoute(req: Request, env: Env, actor: Actor, site: string, path: string[]) {
  if (!validId(site) || !(path.length === 0 || (path.length === 2 && backupId(path[0]) && ['restore','preview'].includes(path[1]))))
    throw new HttpError(404, 'Ruta no disponible.');
  const [id, action] = path;
  const writing = req.method === 'POST';
  if ((!writing && req.method !== 'GET') || (action === 'restore' && !writing) || (action === 'preview' && writing))
    throw new HttpError(405, 'Método no admitido.');
  const role = await roleFor(env.DB, actor.id, site, writing ? canManageSiteSettings : undefined);
  if (!writing && !id) return history(env, site, actor.id, new URL(req.url).searchParams);
  if (!writing) {
    const row = await lookup(env, site, id, actor.id);
    const map = await manifest(env, row);
    counts(map);
    const snapshot = previewSiteBackup(map, row.createdAt);
    await roleFor(env.DB, actor.id, site);
    return json({ snapshot } satisfies SiteBackupPreview);
  }
  const input = await body(req, 2048);
  if (!validId(input?.requestId)) throw new HttpError(400, 'Identificador de operación no válido.');
  if (!id) return manual(env, site, actor.id, input.requestId);
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
    throw new HttpError(400, 'Falta la revisión actual del borrador.');
  return restore(env, site, actor.id, role, id, input.requestId, input.expectedRevision);
}
