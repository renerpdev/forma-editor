import type { AccountDeletionState, DeletionDecision } from '../shared/accountDeletion';
import { deliverAccountDeletionNotices, deletionNoticeRetryWindow } from './accountDeletionNotices';
import { auth } from './auth';
import { sessionStore } from './sessionStore';
import { deleteManagedSite } from './siteHosting';
import { type Actor, body, digest, type Env, HttpError, json, validId } from './types';

type ActiveState = Exclude<AccountDeletionState['status'], 'none'>;
interface Scope {
  id: string;
  sites: string[];
  members: string[];
}
interface Deletion {
  request_id: string;
  state: ActiveState | 'cancelled';
  requested_at: number;
  scheduled_for: number;
  snapshot: string;
  decisions: string;
}
const gracePeriod = 48 * 60 * 60 * 1000;
const planValid = `EXISTS(SELECT 1 FROM valid_account_deletions v
  WHERE v.user_id=account_deletions.user_id AND v.request_id=account_deletions.request_id)`;

async function readState(db: D1Database, actor: string, now = Date.now()) {
  const [snapshot, names, members, requests] = await db.batch([
    db.prepare('SELECT snapshot FROM account_deletion_scopes WHERE user_id=?').bind(actor),
    db.prepare('SELECT id,name FROM workspaces WHERE owner=? ORDER BY id').bind(actor),
    db.prepare(`SELECT c.workspace_id,u.id,u.name,u.email FROM account_deletion_collaborators c
      JOIN workspaces w ON w.id=c.workspace_id JOIN user u ON u.id=c.user_id
      WHERE w.owner=? AND u.emailVerified=1 AND NOT EXISTS(SELECT 1 FROM account_deletions a
        WHERE a.user_id=u.id AND a.state IN ('pending','processing')) ORDER BY u.name,u.id`).bind(actor),
    db.prepare("SELECT * FROM account_deletions WHERE user_id=? AND state!='cancelled'").bind(actor),
  ]);
  if (!snapshot.results[0]) throw new HttpError(401, 'La cuenta ya no está disponible.');
  const serialized = (snapshot.results[0] as { snapshot: string }).snapshot;
  const scopes = JSON.parse(serialized) as Scope[];
  const nameById = new Map((names.results as { id: string; name: string }[]).map((w) => [w.id, w.name]));
  const successors = new Map<string, { id: string; name: string; email: string }[]>();
  for (const row of members.results as { workspace_id: string; id: string; name: string; email: string }[]) {
    const group = successors.get(row.workspace_id) ?? [];
    group.push({ id: row.id, name: row.name, email: row.email });
    successors.set(row.workspace_id, group);
  }
  const job = requests.results[0] as unknown as Deletion | undefined;
  const state: AccountDeletionState = {
    status: job ? job.state as ActiveState : 'none',
    scopeVersion: await digest(serialized),
    requestedAt: job ? new Date(job.requested_at).toISOString() : null,
    scheduledFor: job ? new Date(job.scheduled_for).toISOString() : null,
    requestId: job?.request_id ?? null,
    canCancel: !!job && (job.state === 'needs-review' || (job.state === 'pending' && now < job.scheduled_for)),
    decisions: job ? JSON.parse(job.decisions) : [],
    workspaces: scopes.map((s) => ({
      id: s.id,
      name: nameById.get(s.id)!,
      personal: s.id === actor,
      shared: s.members.length > 0,
      siteCount: s.sites.length,
      successors: successors.get(s.id) ?? [],
    })),
  };
  return { state, serialized, scopes, job };
}

function parseDecisions(value: unknown, scope: Scope[]) {
  if (!Array.isArray(value)) throw new HttpError(400, 'Revisa qué hacer con tus espacios.');
  const choices = new Map<string, string | null>();
  for (const item of value) {
    if (
      !item || !validId(item.workspaceId) || choices.has(item.workspaceId) ||
      (item.successorId !== null && !validId(item.successorId))
    ) {
      throw new HttpError(400, 'Hay una decisión de espacio no válida.');
    }
    choices.set(item.workspaceId, item.successorId);
  }
  const normalized: DeletionDecision[] = [];
  for (const workspace of scope) {
    if (!choices.has(workspace.id)) {
      throw new HttpError(400, 'Confirma qué hacer con cada uno de tus espacios.');
    }
    const successorId = choices.get(workspace.id) ?? null;
    if (successorId && !workspace.members.includes(successorId)) {
      throw new HttpError(409, 'El sucesor debe ser un colaborador confirmado de ese espacio.');
    }
    normalized.push({ workspaceId: workspace.id, successorId });
    choices.delete(workspace.id);
  }
  if (choices.size) throw new HttpError(409, 'Cambió la lista de espacios. Revisa las decisiones.');
  return normalized;
}

export async function accountDeletionRoute(req: Request, env: Env, user: Actor, segments: string[]) {
  if (segments.length !== 1 || segments[0] !== 'deletion') throw new HttpError(404, 'Ruta no disponible.');
  const db = env.DB, actor = user.id;
  const before = await readState(db, actor);
  if (req.method === 'GET') return json(before.state);
  if (req.method !== 'POST' && req.method !== 'DELETE') throw new HttpError(405, 'Método no admitido.');
  const data = req.body ? await body(req, 256000) : {};
  if (
    !data || typeof data !== 'object' || Array.isArray(data) ||
    (data.requestId !== undefined && !validId(data.requestId))
  ) {
    throw new HttpError(400, 'Solicitud de baja no válida.');
  }
  const now = Date.now();
  if (req.method === 'DELETE') {
    const id = data.requestId ?? before.state.requestId;
    if (id && id === before.state.requestId) {
      const changed = await db.prepare(`UPDATE account_deletions SET state='cancelled',snapshot='[]',decisions='[]'
        WHERE user_id=? AND request_id=? AND (state='needs-review' OR (state='pending' AND scheduled_for>?))`)
        .bind(actor, id, now).run();
      if (!changed.meta.changes) {
        const { state } = await readState(db, actor);
        if (state.requestId === id && (state.status === 'pending' || state.status === 'processing')) {
          throw new HttpError(409, 'El plazo para cancelar la baja ya terminó.');
        }
      }
    }
    return json((await readState(db, actor)).state);
  }

  const id: string = data.requestId ?? crypto.randomUUID();
  if (typeof data.scopeVersion !== 'string' || !/^[a-f0-9]{64}$/.test(data.scopeVersion)) {
    throw new HttpError(400, 'Vuelve a revisar el alcance antes de confirmar la baja.');
  }
  const used = data.requestId
    ? await db.prepare('SELECT * FROM account_deletions WHERE user_id=? AND request_id=?')
      .bind(actor, id).first<Deletion>()
    : null;
  if (used?.state === 'cancelled') return json((await readState(db, actor)).state);
  if (used || before.job?.state === 'pending' || before.job?.state === 'processing') {
    const existing = used ?? before.job!;
    if (
      (data.requestId && existing.request_id !== id) || (await digest(existing.snapshot)) !== data.scopeVersion ||
      JSON.stringify(parseDecisions(data.decisions, JSON.parse(existing.snapshot))) !== existing.decisions
    ) {
      throw new HttpError(409, 'Ya hay una solicitud con decisiones diferentes.');
    }
    return json((await readState(db, actor)).state);
  }
  if (before.state.scopeVersion !== data.scopeVersion) {
    throw new HttpError(409, 'Cambió el alcance de la baja. Revisa las decisiones.');
  }
  const decisions = parseDecisions(data.decisions, before.scopes);
  for (const [index, workspace] of before.state.workspaces.entries()) {
    const { successorId } = decisions[index];
    if (successorId && !workspace.successors.some((person) => person.id === successorId)) {
      throw new HttpError(409, 'El sucesor elegido ya no está disponible.');
    }
  }
  try {
    await db.batch([
      db.prepare(`UPDATE account_deletions SET state='cancelled',snapshot='[]',decisions='[]'
        WHERE user_id=? AND request_id=? AND state='needs-review'`).bind(actor, before.state.requestId ?? ''),
      db.prepare(
        `INSERT INTO account_deletions(user_id,request_id,state,requested_at,scheduled_for,snapshot,decisions)
        SELECT ?1,?2,'pending',?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM user WHERE id=?1)
          AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?1 AND (request_id=?2 OR state!='cancelled'))`,
      )
        .bind(actor, id, now, now + gracePeriod, before.serialized, JSON.stringify(decisions)),
    ]);
  } catch (error) {
    if ((String(error) + ' ' + String((error as Error)?.cause)).includes('account_deletion_plan_changed')) {
      throw new HttpError(409, 'Cambió el alcance de la baja. Revisa las decisiones.');
    }
    throw error;
  }
  const saved = (await readState(db, actor)).state;
  if (saved.requestId !== id || JSON.stringify(saved.decisions) !== JSON.stringify(decisions)) {
    throw new HttpError(409, 'La solicitud cambió mientras se guardaba.');
  }
  return json(saved);
}

async function revokeSessions(env: Env, actor: string) {
  const store = sessionStore(env);
  const key = 'active-sessions-' + actor;
  const fingerprint = await digest(key);
  const index = await env.DB.prepare(
    'SELECT iv,length(ciphertext) AS bytes FROM private_auth WHERE fingerprint=? AND expires>?',
  )
    .bind(fingerprint, Date.now()).first<{ iv: string; bytes: number }>();
  // Better Auth normally deletes one record per session. Bulk-delete a long encrypted
  // index first so a single account cannot repeatedly exhaust the Worker subrequest limit.
  if (index && index.bytes > 1400) {
    const encoded = await store.get(key);
    if (typeof encoded !== 'string') return false;
    const references: { token: string }[] = JSON.parse(encoded);
    if (!Array.isArray(references) || references.some((r) => typeof r?.token !== 'string')) return false;
    for (let offset = 0; offset < references.length; offset += 1000) {
      const hashes = await Promise.all(references.slice(offset, offset + 1000).map((r) => digest(r.token)));
      await env.DB.prepare('DELETE FROM private_auth WHERE fingerprint IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(hashes)).run();
    }
    // Keep a concurrently replaced index for the next pass.
    const removed = await env.DB.prepare('DELETE FROM private_auth WHERE fingerprint=? AND iv=?')
      .bind(fingerprint, index.iv).run();
    if (!removed.meta.changes) return false;
  }
  // The library also sets the per-user watermark for sessions not present in the index.
  await (await auth(env).$context).internalAdapter.deleteUserSessions(actor);
  const remaining = await store.get(key);
  return !remaining || (typeof remaining === 'string' && JSON.parse(remaining).length === 0);
}

async function processUser(env: Env, actor: string, id: string, now: number) {
  const db = env.DB;
  // An invalid plan cannot partially transfer a workspace or mark a site for removal.
  await db.batch([
    db.prepare(
      `UPDATE account_deletions SET state='needs-review' WHERE user_id=?1 AND request_id=?2
      AND state='pending' AND scheduled_for<=?3 AND NOT ` + planValid,
    ).bind(actor, id, now),
    db.prepare(
      `UPDATE account_deletions SET state='processing',started_at=?3 WHERE user_id=?1 AND request_id=?2
      AND state='pending' AND scheduled_for<=?3 AND ` + planValid,
    ).bind(actor, id, now),
  ]);
  const lease = crypto.randomUUID();
  const claimed = await db.prepare(`UPDATE account_deletions SET lease=?3,lease_until=?4
    WHERE user_id=?1 AND request_id=?2 AND state='processing' AND next_attempt<=?5 AND lease_until<=?5`)
    .bind(actor, id, lease, now + 180000, now).run();
  if (!claimed.meta.changes) return;
  let retry = now;
  let stage = 'sessions';
  try {
    if (!(await revokeSessions(env, actor))) {
      retry = now + 1000;
      return;
    }
    const store = sessionStore(env);
    stage = 'verification';
    const resets = await db.prepare('SELECT id,identifier FROM verification WHERE value=? LIMIT 16')
      .bind(actor).all<{ id: string; identifier: string }>();
    for (const row of resets.results) await store.delete('verification:' + row.identifier);
    if (resets.results.length) {
      await db.prepare('DELETE FROM verification WHERE value=? AND id IN (SELECT value FROM json_each(?))')
        .bind(
          actor,
          JSON.stringify(resets.results.map((row) => row.id)),
        ).run();
    }
    // All such sites were marked by the checked plan (or by an earlier authorized deletion).
    stage = 'hosting';
    const sites = await db.prepare(`SELECT s.id,d.actor FROM sites s JOIN workspaces w ON w.id=s.workspace_id
      JOIN deleted_sites d ON d.site_id=s.id JOIN managed_hosting h ON h.site_id=s.id
      WHERE w.owner=?1 AND h.next_attempt<=?2 AND h.lease_until<=?2 ORDER BY h.next_attempt,s.id LIMIT 2`)
      .bind(actor, Date.now()).all<{ id: string; actor: string }>();
    for (const site of sites.results) await deleteManagedSite(env, site.id, site.actor);
    stage = 'identity';
    const cleared = `EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?1 AND request_id=?2
      AND state='processing' AND lease=?3) AND NOT EXISTS(
        SELECT 1 FROM sites s JOIN workspaces w ON w.id=s.workspace_id WHERE w.owner=?1
      ) AND NOT EXISTS(SELECT 1 FROM verification WHERE value=?1)`;
    const completed = Math.max(now, Date.now());
    const [, , result] = await db.batch([
      db.prepare(`INSERT INTO account_deletion_notices(recipient,due_at,expires_at)
        SELECT email,?4,?5 FROM user WHERE id=?1 AND ` + cleared)
        .bind(actor, id, lease, completed, completed + deletionNoticeRetryWindow),
      db.prepare(
        `DELETE FROM local_mail WHERE recipient=(SELECT email FROM user WHERE id=?1) COLLATE NOCASE AND ` +
          cleared,
      ).bind(actor, id, lease),
      db.prepare('DELETE FROM user WHERE id=?1 AND ' + cleared).bind(actor, id, lease),
    ]);
    if (!result.meta.changes) retry = now + 1000;
  } catch {
    console.warn('forma_account_deletion_retry', { stage });
    retry = now + 30000;
  } finally {
    await db.prepare(
      'UPDATE account_deletions SET lease=NULL,lease_until=0,next_attempt=? WHERE user_id=? AND request_id=? AND lease=?',
    )
      .bind(retry, actor, id, lease).run();
  }
}

export async function processAccountDeletions(env: Env, now = Date.now()) {
  const due = await env.DB.prepare(`SELECT user_id,request_id FROM account_deletions WHERE
    state IN ('pending','processing') AND scheduled_for<=?1 AND next_attempt<=?1 AND lease_until<=?1
    ORDER BY next_attempt,scheduled_for LIMIT 4`).bind(now).all<{ user_id: string; request_id: string }>();
  for (const row of due.results) {
    try {
      await processUser(env, row.user_id, row.request_id, now);
    } catch {
      console.warn('forma_account_deletion_retry', { stage: 'claim' });
      await env.DB.prepare(`UPDATE account_deletions SET next_attempt=? WHERE user_id=? AND request_id=?
        AND state IN ('pending','processing') AND lease_until<=?`).bind(
        now + 30000,
        row.user_id,
        row.request_id,
        now,
      ).run();
    }
  }
  await deliverAccountDeletionNotices(env, undefined, now);
}
