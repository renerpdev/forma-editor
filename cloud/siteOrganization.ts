import { HttpError, json } from './types';

export const validFolderId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);

export interface FolderRow {
  id: string;
  name: string;
  created: number;
  updated: number;
}

export function folderSummary(row: FolderRow) {
  return { id: row.id, name: row.name, createdAt: new Date(row.created).toISOString(), updatedAt: new Date(row.updated).toISOString() };
}

export function workspaceFolders(db: D1Database, actor: string, workspace: string) {
  return db.prepare(`SELECT f.id,f.name,f.created,f.updated FROM site_folders f
    JOIN workspace_members m ON m.workspace_id=f.workspace_id
    WHERE m.user_id=?1 AND f.workspace_id=?2 AND f.deleted IS NULL ORDER BY f.created,f.id`).bind(actor, workspace);
}

const admin = "EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id=?2 AND user_id=?3 AND role='admin')";
const activeSite = 'id=?1 AND workspace_id=?2 AND NOT EXISTS (SELECT 1 FROM deleted_sites WHERE site_id=?1)';

export async function createFolder(db: D1Database, actor: string, workspace: string, inputId: unknown, name: string) {
  if (!validFolderId(inputId)) throw new HttpError(400, 'Identificador de carpeta no válido.');
  const id = inputId.toLowerCase();
  const time = Date.now();
  const [insert, list] = await db.batch<FolderRow & { deleted: number | null }>([
    db.prepare(`INSERT INTO site_folders(id,workspace_id,name,created,updated)
      SELECT ?1,?2,?4,?5,?5 WHERE ${admin} ON CONFLICT(id) DO NOTHING`).bind(id, workspace, actor, name, time),
    db.prepare(`SELECT id,name,created,updated,deleted FROM site_folders WHERE id=?1 AND workspace_id=?2 AND ${admin}`)
      .bind(id, workspace, actor),
  ]);
  const row = list.results[0];
  if (!row) throw new HttpError(409, 'No se pudo crear la carpeta con ese identificador.');
  if (row.deleted !== null) throw new HttpError(410, 'Esta carpeta fue eliminada.');
  return json(folderSummary(row), insert.meta.changes ? 201 : 200);
}

export async function renameFolder(db: D1Database, actor: string, workspace: string, id: string, name: string) {
  const row = await db.prepare(`UPDATE site_folders SET name=?4,updated=CASE WHEN name=?4 THEN updated ELSE max(updated,?5) END
    WHERE id=?1 AND workspace_id=?2 AND deleted IS NULL AND ${admin} RETURNING id,name,created,updated`)
    .bind(id, workspace, actor, name, Date.now()).first<FolderRow>();
  if (!row) throw new HttpError(404, 'Carpeta no disponible.');
  return json(folderSummary(row));
}

export async function deleteFolder(db: D1Database, actor: string, workspace: string, id: string) {
  const changed = await db.prepare(`UPDATE site_folders SET name='',deleted=coalesce(deleted,?4),updated=coalesce(deleted,?4)
    WHERE id=?1 AND workspace_id=?2 AND ${admin}`).bind(id, workspace, actor, Date.now()).run();
  if (!changed.meta.changes) throw new HttpError(404, 'Carpeta no disponible.');
  return json({ ok: true });
}

export async function changeSiteOrganization(
  db: D1Database, actor: string, workspace: string, site: string, input: unknown,
) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1)
    throw new HttpError(400, 'Indica una carpeta o un estado de archivo.');
  const scope = activeSite + ' AND ' + admin;
  if ('archived' in input && typeof input.archived === 'boolean') {
    const result = await db.prepare(`UPDATE sites SET archived_at=CASE WHEN ?4 THEN coalesce(archived_at,?5) ELSE NULL END
      WHERE ${scope}`).bind(site, workspace, actor, input.archived ? 1 : 0, Date.now()).run();
    if (!result.meta.changes) throw new HttpError(404, 'Sitio no disponible.');
    return;
  }
  if (!('folderId' in input) || (input.folderId !== null && !validFolderId(input.folderId)))
    throw new HttpError(400, 'Carpeta o estado de archivo no válido.');
  const folder = input.folderId?.toLowerCase() ?? null;
  const available = '(?4 IS NULL OR EXISTS (SELECT 1 FROM site_folders WHERE id=?4 AND workspace_id=?2 AND deleted IS NULL))';
  const [changed, source] = await db.batch([
    db.prepare(`UPDATE sites SET folder_id=?4 WHERE ${scope} AND ${available}`).bind(site, workspace, actor, folder),
    db.prepare(`SELECT 1 FROM sites WHERE ${scope}`).bind(site, workspace, actor),
  ]);
  if (!source.results.length) throw new HttpError(404, 'Sitio no disponible.');
  if (!changed.meta.changes) throw new HttpError(404, 'Carpeta no disponible.');
}

export async function transferSite(db: D1Database, actor: string, source: string, site: string, destination: string, requestId?: string) {
  if (source === destination) throw new HttpError(400, 'Selecciona otro espacio de destino.');
  const target = JSON.stringify(requestId ? [source, destination, requestId] : [source, destination]);
  const authorized = admin + " AND EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id=?4 AND user_id=?3 AND role='admin')";
  const recorded = "EXISTS (SELECT 1 FROM audit WHERE site_id=?1 AND actor=?3 AND event='site.transfer' AND target=?5)";
  const [, , receipt] = await db.batch<{ reached: number }>([
    db.prepare(`UPDATE sites SET workspace_id=?4,folder_id=NULL WHERE ${activeSite} AND ${authorized}
      AND (?6 IS NULL OR NOT ${recorded})`).bind(site, source, actor, destination, target, requestId ?? null),
    db.prepare(`INSERT INTO audit(actor,site_id,event,target,time) SELECT ?,?,'site.transfer',?,?
      WHERE changes()>0`).bind(actor, site, target, Date.now()),
    // Replaying a completed move must not undo a later transfer or remove newly granted access.
    db.prepare(`SELECT s.workspace_id=?4 AS reached FROM sites s WHERE s.id=?1 AND ${authorized}
      AND NOT EXISTS (SELECT 1 FROM deleted_sites WHERE site_id=?1)
      AND ${recorded}`).bind(site, source, actor, destination, target),
  ]);
  if (!receipt.results.length) throw new HttpError(404, 'Sitio no disponible en este espacio.');
  if (!receipt.results[0].reached) throw new HttpError(409, 'El sitio se volvió a transferir. Actualiza la lista.');
}
