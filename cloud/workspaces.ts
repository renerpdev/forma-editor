import { sendMail } from './auth';
import { accountImageUrl } from './accountProfile';
import { body, digest, HttpError, json, roleFor, sqlRoles, validId, validRole, type Actor, type Env, type Role } from './types';
import { canManageSiteSettings, defaultInviteRole as initialInviteRole, roleIds } from '../shared/roles';
import { publicationHost } from '../shared/publishTypes';
import {
  changeSiteOrganization, createFolder, deleteFolder, folderSummary, renameFolder,
  transferSite, validFolderId, workspaceFolders, type FolderRow,
} from './siteOrganization';

export function textName(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 160)
    throw new HttpError(400, 'Nombre no válido.');
  return value.trim();
}

interface WorkspaceRow {
  id: string;
  name: string;
  description: string;
  defaultInviteRole: Role;
  siteCount: number;
  memberCount: number;
  created: number;
  archived_at: number | null;
  role: Role;
}

function workspaceSummary({ created, archived_at, ...row }: WorkspaceRow) {
  return { ...row, createdAt: new Date(created).toISOString(), archivedAt: archived_at === null ? null : new Date(archived_at).toISOString() };
}

function workspaceChanges(data: Record<string, unknown> | null) {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new HttpError(400, 'Ajustes de espacio no válidos.');
  const { name, description, defaultInviteRole } = data;
  if (description !== undefined && (typeof description !== 'string' || Array.from(description).length > 300))
    throw new HttpError(400, 'La descripción admite hasta 300 caracteres.');
  if (defaultInviteRole !== undefined && !validRole(defaultInviteRole))
    throw new HttpError(400, 'Rol de invitación no válido.');
  return {
    name: name === undefined ? null : textName(name),
    description: description ?? null,
    defaultInviteRole: defaultInviteRole ?? null,
  };
}

function ensurePersonalWorkspace(db: D1Database, user: string) {
  return db.prepare(`INSERT INTO workspaces(id,owner,name,created) VALUES(?,?,'Mi espacio de trabajo',?)
    ON CONFLICT(id) DO NOTHING`).bind(user, user, Date.now()).run();
}

const workspaceMembership = `FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.user_id=?1`;
const workspaceQuery = `SELECT w.id,w.name,w.description,w.default_invite_role AS defaultInviteRole,w.created,w.archived_at,m.role,
  (SELECT count(*) FROM sites s WHERE s.workspace_id=w.id AND s.archived_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id)) AS siteCount,
  (SELECT count(*) FROM workspace_members accepted WHERE accepted.workspace_id=w.id) AS memberCount
  ${workspaceMembership}`;

export async function requireWorkspaceAdmin(db: D1Database, user: string, workspace: string) {
  if (workspace === user) await ensurePersonalWorkspace(db, user);
  const row = await db.prepare('SELECT w.name,w.archived_at,m.role ' + workspaceMembership + ' AND w.id=?2')
    .bind(user, workspace).first<{ name: string; archived_at: number | null; role: Role }>();
  if (!row) throw new HttpError(404, 'Espacio de trabajo no disponible.');
  if (row.role !== 'admin') throw new HttpError(403, 'Necesitas el rol de administrador.');
  return row;
}

interface SiteRow {
  id: string;
  name: string;
  created: number;
  updated: number;
  pages: number;
  seq: number;
  role: Role;
  workspace_id: string;
  workspace_role: Role | null;
  folder_id: string | null;
  archived_at: number | null;
  published_at: number | null;
  published_host: string | null;
}

const siteQuery = `SELECT s.id,s.name,s.created,s.updated,s.pages,s.seq,a.role,a.workspace_id,a.workspace_role,
  CASE WHEN a.workspace_role IS NOT NULL THEN s.folder_id END AS folder_id, s.archived_at,
  production.published_at,production.host AS published_host
  FROM site_access a JOIN sites s ON s.id=a.site_id
  LEFT JOIN site_production_links production ON production.site_id=s.id AND production.position=1
  WHERE a.user_id=?1`;

function siteSummary(row: SiteRow, user: string) {
  return {
    id: row.id, name: row.name, pages: row.pages, seq: row.seq, role: row.role,
    shared: !row.workspace_role, canDelete: row.workspace_role === 'admin',
    // Site-only collaborators open shared projects from their own dashboard.
    workspaceId: row.workspace_role ? row.workspace_id : user,
    folderId: row.folder_id,
    archivedAt: row.archived_at === null ? null : new Date(row.archived_at).toISOString(),
    lastPublishedAt: row.published_at === null ? null : new Date(row.published_at).toISOString(),
    publishedHost: publicationHost(row.published_host) || null,
    createdAt: new Date(row.created).toISOString(), updatedAt: new Date(row.updated).toISOString(),
  };
}

export async function getSite(db: D1Database, user: string, site: string) {
  const row = await db.prepare(siteQuery + ' AND s.id=?2').bind(user, site).first<SiteRow>();
  if (!row) throw new HttpError(404, 'Sitio no disponible.');
  return siteSummary(row, user);
}

// In deletion transactions ?1 is the site ID and ?2 the actor. The original
// actor can safely retry a completed deletion after the site row has gone.
export const siteDeletionAuthority = `SELECT 1 FROM sites s JOIN workspace_members m ON m.workspace_id=s.workspace_id
  WHERE s.id=?1 AND m.user_id=?2 AND m.role='admin'
  UNION ALL SELECT 1 FROM deleted_sites WHERE site_id=?1 AND actor=?2`;

export async function canDeleteSite(db: D1Database, user: string, site: string) {
  return Boolean(await db.prepare(siteDeletionAuthority).bind(site, user).first());
}

async function detail(db: D1Database, user: string, workspace: string) {
  if (workspace === user) await ensurePersonalWorkspace(db, user);
  const visible = workspace === user
    ? '(s.workspace_id=?2 OR a.workspace_role IS NULL)'
    : 's.workspace_id=?2 AND a.workspace_role IS NOT NULL';
  const [header, sites, folders] = await db.batch([
    db.prepare(workspaceQuery + ' AND w.id=?2').bind(user, workspace),
    db.prepare(siteQuery + ' AND ' + visible + ' ORDER BY s.created,s.id').bind(user, workspace),
    workspaceFolders(db, user, workspace),
  ]);
  const row = header.results[0] as WorkspaceRow | undefined;
  if (!row) throw new HttpError(404, 'Espacio de trabajo no disponible.');
  return {
    ...workspaceSummary(row),
    sites: (sites.results as SiteRow[]).map(site => siteSummary(site, user)),
    folders: (folders.results as FolderRow[]).map(folderSummary),
  };
}

export async function createSite(db: D1Database, user: string, data: { id: unknown; name: unknown; workspaceId?: unknown; folderId?: unknown }) {
  if (!validId(data?.id)) throw new HttpError(400, 'ID no válido.');
  const workspace = data.workspaceId === undefined || data.workspaceId === 'default' ? user : data.workspaceId;
  if (!validId(workspace)) throw new HttpError(400, 'Espacio de trabajo no válido.');
  if (data.folderId != null && !validFolderId(data.folderId)) throw new HttpError(400, 'Carpeta no válida.');
  const folder = data.folderId?.toLowerCase() ?? null;
  const name = textName(data.name);
  await requireWorkspaceAdmin(db, user, workspace);
  const now = Date.now();
  const admin = "EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=?2 AND user_id=?3 AND role='admin')";
  const removed = 'EXISTS(SELECT 1 FROM deleted_sites WHERE site_id=?1)';
  const folderScope = 'SELECT 1 FROM site_folders WHERE id=?4 AND workspace_id=?2';
  const available = `(?4 IS NULL OR EXISTS (${folderScope} AND deleted IS NULL))`;
  interface Registration { workspace: string | null; removed: number; allowed: number; folderAvailable: number; folderOwned: number }
  const [, , result] = await db.batch<Registration>([
    db.prepare(`INSERT INTO sites(id,workspace_id,folder_id,name,created,updated) SELECT ?1,?2,?4,?5,?6,?6
      WHERE ${admin} AND NOT ${removed} AND ${available} ON CONFLICT(id) DO NOTHING`)
      .bind(data.id, workspace, user, folder, name, now),
    db.prepare(`INSERT INTO audit(actor,site_id,event,target,time)
      SELECT ?1,?2,'site.create',?2,?3 WHERE changes()>0`).bind(user, data.id, now),
    db.prepare(`SELECT (SELECT workspace_id FROM sites WHERE id=?1) AS workspace, ${removed} AS removed, ${admin} AS allowed,
      ${available} AS folderAvailable, EXISTS (${folderScope}) AS folderOwned`).bind(data.id, workspace, user, folder),
  ]);
  const row = result.results[0];
  if (!row.allowed) throw new HttpError(403, 'Necesitas el rol de administrador.');
  if (row.removed) throw new HttpError(410, 'Este sitio fue eliminado.');
  if (row.workspace !== null && row.workspace !== workspace) throw new HttpError(409, 'Identificador ocupado.');
  if (!row.folderAvailable && !(row.workspace === workspace && row.folderOwned))
    throw new HttpError(404, 'Carpeta no disponible.');
  if (row.workspace !== workspace) throw new HttpError(409, 'Identificador ocupado.');
}

export async function workspacesRoute(req: Request, env: Env, user: Actor, path: string[]) {
  const db = env.DB;
  const [scope, id, section, sub] = path;
  const legacy = scope === 'workspace';
  if (legacy && id) throw new HttpError(404, 'Ruta no disponible.');
  if (!legacy && !id) {
    if (req.method === 'GET') {
      await ensurePersonalWorkspace(db, user.id);
      const list = await db.prepare(workspaceQuery + ' ORDER BY (w.id=?1) DESC,w.created,w.id')
        .bind(user.id).all<WorkspaceRow>();
      return json({ workspaces: list.results.map(workspaceSummary) });
    }
    if (req.method === 'POST') {
      const data = await body(req, 8192);
      const { name, description, defaultInviteRole } = workspaceChanges(data);
      if (!name) throw new HttpError(400, 'Nombre no válido.');
      if (data.requestId !== undefined && !validId(data.requestId))
        throw new HttpError(400, 'Identificador de creación no válido.');
      // Retrying a form submission after a lost response returns the same owner's workspace.
      const workspace = data.requestId
        ? 'ws-' + await digest(JSON.stringify([user.id, data.requestId]))
        : crypto.randomUUID();
      const inserted = await db.prepare(`INSERT INTO workspaces(id,owner,name,created,description,default_invite_role)
        VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`)
        .bind(workspace, user.id, name, Date.now(), description ?? '', defaultInviteRole ?? initialInviteRole).run();
      return json(await detail(db, user.id, workspace), inserted.meta.changes ? 201 : 200);
    }
  }
  const workspace = legacy || id === 'default' ? user.id : id;
  if (!validId(workspace) || path.length > 5) throw new HttpError(404, 'Ruta no disponible.');
  if (section === 'folders' && path.length <= 4) {
    await requireWorkspaceAdmin(db, user.id, workspace);
    if (!sub && req.method === 'POST') {
      const input = await body(req, 4096);
      return createFolder(db, user.id, workspace, input?.id, textName(input?.name));
    }
    if (validFolderId(sub) && req.method === 'PATCH')
      return renameFolder(db, user.id, workspace, sub.toLowerCase(), textName((await body(req, 4096))?.name));
    if (validFolderId(sub) && req.method === 'DELETE') return deleteFolder(db, user.id, workspace, sub.toLowerCase());
  }
  if (section === 'sites' && validId(sub)) {
    await requireWorkspaceAdmin(db, user.id, workspace);
    if (path.length === 4 && req.method === 'PATCH') {
      await changeSiteOrganization(db, user.id, workspace, sub, await body(req, 2048));
      return json(await getSite(db, user.id, sub));
    }
    if (path[4] === 'transfer' && req.method === 'POST') {
      const data = await body(req, 2048);
      const destination = data?.workspaceId === 'default' ? user.id : data?.workspaceId;
      if (!validId(destination)) throw new HttpError(400, 'Espacio de destino no válido.');
      if (data.requestId !== undefined && !validId(data.requestId)) throw new HttpError(400, 'Identificador de transferencia no válido.');
      await requireWorkspaceAdmin(db, user.id, destination);
      await transferSite(db, user.id, workspace, sub, destination, data.requestId);
      return json(await getSite(db, user.id, sub));
    }
  }
  if (path.length > 4) throw new HttpError(404, 'Ruta no disponible.');
  if (!section && req.method === 'GET') return json(await detail(db, user.id, workspace));
  if (!section && req.method === 'PATCH') {
    await requireWorkspaceAdmin(db, user.id, workspace);
    const input = await body(req, 8192);
    const { name, description, defaultInviteRole } = workspaceChanges(input);
    const { archived } = input;
    if (archived !== undefined && typeof archived !== 'boolean') throw new HttpError(400, 'Estado de archivo no válido.');
    if (name === null && description === null && defaultInviteRole === null && archived === undefined)
      throw new HttpError(400, 'Selecciona un ajuste del espacio.');
    const changed = await db.prepare(`UPDATE workspaces SET name=coalesce(?3,name),description=coalesce(?4,description),
      default_invite_role=coalesce(?5,default_invite_role),
      archived_at=CASE ?6 WHEN 1 THEN coalesce(archived_at,?7) WHEN 0 THEN NULL ELSE archived_at END
      WHERE id=?1 AND EXISTS
      (SELECT 1 FROM workspace_members WHERE workspace_id=?1 AND user_id=?2 AND role='admin')`)
      .bind(workspace, user.id, name, description, defaultInviteRole, archived === undefined ? null : Number(archived), Date.now()).run();
    if (!changed.meta.changes) throw new HttpError(403, 'Necesitas el rol de administrador.');
    return json(await detail(db, user.id, workspace));
  }
  if (section === 'members' || section === 'invites')
    return membershipRoute(req, env, user, 'workspace', workspace, section, sub);
  throw new HttpError(404, 'Ruta no disponible.');
}

// These identifiers are fixed server-side. Values from requests are always bound.
const membershipScopes = {
  workspace: {
    key: 'workspace_id', access: 'workspace_members', members: 'workspace_members', invites: 'workspace_invitations',
    owner: 'SELECT owner FROM workspaces WHERE id=?1',
  },
  site: {
    key: 'site_id', access: 'site_access', members: 'members', invites: 'invitations',
    owner: 'SELECT w.owner FROM sites s JOIN workspaces w ON w.id=s.workspace_id WHERE s.id=?1',
  },
} as const;
type MembershipScope = keyof typeof membershipScopes;

export async function membershipRoute(
  req: Request, env: Env, user: Actor, scope: MembershipScope, id: string, section: string, sub?: string,
) {
  const db = env.DB;
  const workspace = scope === 'workspace' ? await requireWorkspaceAdmin(db, user.id, id) : null;
  if (scope === 'site') await roleFor(db, user.id, id, canManageSiteSettings);
  const target = membershipScopes[scope];
  const manager = scope === 'workspace' ? "role='admin'" : `role IN (${sqlRoles(roleIds.filter(canManageSiteSettings))})`;
  const admin = `EXISTS(SELECT 1 FROM ${target.access} WHERE ${target.key}=?1 AND user_id=?2 AND ${manager})`;
  if (section === 'members' && !sub && req.method === 'GET') {
    const extra = scope === 'site'
      ? ', (a.site_role IS NULL) AS inherited, a.workspace_role AS inheritedRole, a.site_role AS directRole'
      : '';
    const [members, invites] = await db.batch<{ id: string; image?: string | null }>([
      db.prepare(`SELECT u.id,u.name,u.email,u.image,a.role, (u.id=(${target.owner})) AS owner ${extra}
        FROM ${target.access} a JOIN user u ON u.id=a.user_id WHERE a.${target.key}=?1 AND ${admin}
        ORDER BY owner DESC,u.name,u.id`).bind(id, user.id),
      db.prepare(`SELECT id,email,role,expires FROM ${target.invites} WHERE ${target.key}=?1 AND ${admin}
        AND expires>?3 ORDER BY email`).bind(id, user.id, Date.now()),
    ]);
    return json({ members: members.results.map(m => ({ ...m, image: accountImageUrl(m.image, m.id) })), invites: invites.results });
  }
  if (section === 'members' && validId(sub) && (req.method === 'PATCH' || req.method === 'DELETE')) {
    const patch = req.method === 'PATCH';
    const role = patch ? (await body(req))?.role : undefined;
    if (patch && !validRole(role)) throw new HttpError(400, 'Rol no válido.');
    const guard = `WHERE ${target.key}=?1 AND user_id=?3 AND user_id!=(${target.owner}) AND ${admin}`;
    const change = patch
      ? db.prepare(`UPDATE ${target.members} SET role=?4 ${guard}`).bind(id, user.id, sub, role)
      : db.prepare(`DELETE FROM ${target.members} ${guard}`).bind(id, user.id, sub);
    const statements = [change];
    if (scope === 'site')
      statements.push(db.prepare(`INSERT INTO audit(actor,site_id,event,target,time)
        SELECT ?,?,?,?,? WHERE changes()>0`).bind(user.id, id, patch ? 'member.role' : 'member.remove', sub, Date.now()));
    const [result] = await db.batch(statements);
    if (!result.meta.changes) throw new HttpError(409, 'No se pudo modificar este miembro.');
    return json({ ok: true });
  }
  if (section === 'invites' && validId(sub) && req.method === 'DELETE') {
    await db.prepare(`DELETE FROM ${target.invites} WHERE ${target.key}=?1 AND id=?3 AND ${admin}`)
      .bind(id, user.id, sub).run();
    return json({ ok: true });
  }
  if (section === 'invites' && !sub && req.method === 'POST') {
    const data = await body(req);
    const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
    const role = data?.role;
    const useDefault = scope === 'workspace' && role === undefined;
    if ((!useDefault && !validRole(role)) || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))
      throw new HttpError(400, 'Revisa el correo y el rol.');
    const token = crypto.randomUUID() + crypto.randomUUID();
    const inviteRole = scope === 'workspace' ? 'coalesce(?5,(SELECT default_invite_role FROM workspaces WHERE id=?1))' : '?5';
    const result = await db.prepare(`INSERT INTO ${target.invites}(id,${target.key},email,role,digest,expires,inviter)
      SELECT ?3,?1,?4,${inviteRole},?6,?7,?2 WHERE ${admin} AND NOT EXISTS (
        SELECT 1 FROM ${target.members} m JOIN user u ON u.id=m.user_id
        WHERE m.${target.key}=?1 AND u.email=?4 COLLATE NOCASE
      ) AND NOT EXISTS (SELECT 1 FROM user u WHERE u.id=(${target.owner}) AND u.email=?4 COLLATE NOCASE)
      ON CONFLICT(${target.key},email) DO UPDATE SET role=excluded.role,digest=excluded.digest,
        expires=excluded.expires,inviter=excluded.inviter`)
      .bind(id, user.id, crypto.randomUUID(), email, role ?? null, await digest(token), Date.now() + 7 * 86400000).run();
    if (!result.meta.changes) throw new HttpError(409, 'No se pudo invitar a este miembro.');
    const subject = workspace
      ? 'Invitación al espacio «' + workspace.name.replace(/\s+/g, ' ').trim() + '» en Forma'
      : 'Invitación a un sitio en Forma';
    await sendMail(env, email, subject, env.APP_ORIGIN + '/login#invitacion=' + token);
    return json({ ok: true });
  }
  throw new HttpError(404, 'Ruta no disponible.');
}

export async function acceptInvitation(req: Request, env: Env, user: Actor) {
  const token = (await body(req))?.token;
  if (typeof token !== 'string' || !token || token.length > 150)
    throw new HttpError(400, 'Invitación no válida.');
  const db = env.DB;
  const hash = await digest(token);
  const email = user.email.toLowerCase();
  const now = Date.now();
  function consume(scope: MembershipScope) {
    const { key, invites, members } = membershipScopes[scope];
    const valid = 'digest=?1 AND email=?2 AND expires>?3' + (scope === 'site'
      ? ' AND NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=invitations.site_id)' : '');
    return [
      db.prepare(`INSERT INTO ${members}(${key},user_id,role) SELECT ${key},?4,role FROM ${invites}
        WHERE ${valid} ON CONFLICT(${key},user_id) DO NOTHING`).bind(hash, email, now, user.id),
      db.prepare(`DELETE FROM ${invites} WHERE ${valid} RETURNING ${key} AS id`).bind(hash, email, now),
    ];
  }
  const [, workspace, , site] = await db.batch<{ id: string }>([...consume('workspace'), ...consume('site')]);
  if (workspace.results.length) return json({ workspaceId: workspace.results[0].id });
  if (site.results.length) {
    const siteId = site.results[0].id;
    return json({ siteId, workspaceId: (await getSite(db, user.id, siteId)).workspaceId });
  }
  throw new HttpError(404, 'Invitación vencida o dirigida a otro correo.');
}
