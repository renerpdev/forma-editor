import { aiObject, aiText } from '../shared/aiGeneration';
import {
  siteSkillDescriptionLimit, siteSkillMarkdownByteLimit, siteSkillNameLimit, siteSkillSelectionByteLimit,
  siteSkillSelectionLimit, type SiteSkill, type SiteSkillRef, type SiteSkillSummary,
} from '../shared/siteSkills';
import { body, HttpError, json, validId } from './types';
import { requireWorkspaceAdmin } from './workspaces';

// The guard is part of the data statement too, so revocation between requests or awaits takes effect.
const activeAdmin = `EXISTS (
  SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.user_id=?1 AND m.workspace_id=?2 AND m.role='admin' AND w.archived_at IS NULL
)`;
const visibleSkill = `(s.user_id=?1 OR s.workspace_id=?2) AND ${activeAdmin}`;
const latestRevision = '(SELECT max(v.revision) FROM site_skill_revisions v WHERE v.skill_id=s.id)';
const summaryColumns = `s.id,r.revision,CASE WHEN s.user_id IS NULL THEN 'workspace' ELSE 'personal' END AS scope,r.name,r.description`;
const currentSkills = `FROM site_skills s JOIN site_skill_revisions r ON r.skill_id=s.id AND r.revision=${latestRevision}
  WHERE ${visibleSkill}`;
const documentFields = ['name', 'description', 'markdown'];
// JSON can encode a single character as a six-byte Unicode escape.
const requestByteLimit = 6 * (siteSkillNameLimit + siteSkillDescriptionLimit + siteSkillMarkdownByteLimit) + 512;
const utf8 = new TextEncoder();
const unavailable = () => new HttpError(404, 'La skill o su revisión no está disponible. Revisa la biblioteca.');
const conflict = () => new HttpError(409, 'La skill cambió. Actualiza la biblioteca e inténtalo de nuevo.');

async function requireActiveWorkspace(db: D1Database, actorId: string, workspaceId: string) {
  const workspace = await requireWorkspaceAdmin(db, actorId, workspaceId);
  if (workspace.archived_at !== null) throw new HttpError(409, 'Abre un espacio activo para usar las skills.');
}

function onlyFields(value: unknown, fields: string[]) {
  const input = aiObject(value);
  if (!input || Object.keys(input).some(key => !fields.includes(key)))
    throw new HttpError(400, 'Los datos de la skill no son válidos.');
  return input;
}

function revisionOf(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    throw new HttpError(400, 'La revisión de la skill no es válida.');
  return value;
}

function readDocument(input: Record<string, unknown>) {
  const name = aiText(input.name, siteSkillNameLimit);
  const description = aiText(input.description, siteSkillDescriptionLimit);
  const markdown = input.markdown;
  if (!name || description === null) throw new HttpError(400, 'Revisa el nombre y la descripción de la skill.');
  if (typeof markdown !== 'string' || !markdown.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(markdown))
    throw new HttpError(400, 'El contenido debe ser un documento Markdown con texto.');
  if (utf8.encode(markdown).byteLength > siteSkillMarkdownByteLimit)
    throw new HttpError(413, `El documento Markdown supera los ${siteSkillMarkdownByteLimit / 1024} KiB.`);
  return { name, description, markdown };
}

function currentSkill(db: D1Database, actorId: string, workspaceId: string, id: string) {
  return db.prepare(`SELECT ${summaryColumns},r.markdown ${currentSkills} AND s.id=?3`).bind(actorId, workspaceId, id);
}

export async function siteSkillsRoute(request: Request, db: D1Database, actorId: string, workspaceId: string, id?: string) {
  await requireActiveWorkspace(db, actorId, workspaceId);
  if (request.method === 'GET') {
    if (id) {
      const skill = await currentSkill(db, actorId, workspaceId, id).first<SiteSkill>();
      if (!skill) throw unavailable();
      return json({ skill });
    }
    const { results } = await db.prepare(`SELECT ${summaryColumns} ${currentSkills} ORDER BY r.name COLLATE NOCASE,s.id`)
      .bind(actorId, workspaceId).all<SiteSkillSummary>();
    return json({ skills: results });
  }
  if (request.method === 'POST' && !id) {
    const input = onlyFields(await body(request, requestByteLimit), ['scope', ...documentFields]);
    const scope = input.scope;
    if (scope !== 'personal' && scope !== 'workspace') throw new HttpError(400, 'Elige una biblioteca personal o del espacio.');
    const document = readDocument(input);
    const skillId = crypto.randomUUID();
    const [created] = await db.batch([
      db.prepare(`INSERT INTO site_skills(id,user_id,workspace_id) SELECT ?3,?4,?5 WHERE ${activeAdmin}`)
        .bind(actorId, workspaceId, skillId, scope === 'personal' ? actorId : null, scope === 'workspace' ? workspaceId : null),
      db.prepare(`INSERT INTO site_skill_revisions(skill_id,revision,name,description,markdown)
        SELECT ?1,1,?2,?3,?4 WHERE changes()=1`).bind(skillId, document.name, document.description, document.markdown),
    ]);
    if (!created.meta.changes) throw new HttpError(403, 'Cambió tu acceso al espacio.');
    return json({ skill: { id: skillId, revision: 1, scope, ...document } }, 201);
  }
  if (id && request.method === 'PATCH') {
    const input = onlyFields(await body(request, requestByteLimit), ['revision', ...documentFields]);
    const revision = revisionOf(input.revision);
    const document = readDocument(input);
    const [write, read] = await db.batch<SiteSkill>([
      db.prepare(`INSERT INTO site_skill_revisions(skill_id,revision,name,description,markdown)
        SELECT s.id,?4+1,?5,?6,?7 FROM site_skills s
        WHERE ${visibleSkill} AND s.id=?3 AND ${latestRevision}=?4`)
        .bind(actorId, workspaceId, id, revision, document.name, document.description, document.markdown),
      currentSkill(db, actorId, workspaceId, id),
    ]);
    const skill = read.results[0];
    if (!skill) throw unavailable();
    if (!write.meta.changes) throw conflict();
    return json({ skill });
  }
  if (id && request.method === 'DELETE') {
    const input = onlyFields(await body(request, 512), ['revision']);
    const removed = await db.prepare(`DELETE FROM site_skills AS s WHERE ${visibleSkill} AND s.id=?3 AND ${latestRevision}=?4`)
      .bind(actorId, workspaceId, id, revisionOf(input.revision)).run();
    if (!removed.meta.changes) {
      if (!await currentSkill(db, actorId, workspaceId, id).first('revision')) throw unavailable();
      throw conflict();
    }
    return json({ ok: true });
  }
  throw new HttpError(405, 'Método no admitido.');
}

function readSelection(input: unknown): SiteSkillRef[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > siteSkillSelectionLimit)
    throw new HttpError(400, `Selecciona hasta ${siteSkillSelectionLimit} skills.`);
  const ids = new Set<string>();
  return input.map(value => {
    const ref = onlyFields(value, ['id', 'revision']);
    if (!validId(ref.id) || ids.has(ref.id)) throw new HttpError(400, 'La selección de skills no es válida.');
    ids.add(ref.id);
    return { id: ref.id, revision: revisionOf(ref.revision) };
  });
}

export async function openSiteSkillLibrary(db: D1Database, actorId: string, workspaceId: string) {
  await requireActiveWorkspace(db, actorId, workspaceId);
  return (input?: unknown) => readPinnedSkills(db, actorId, workspaceId, readSelection(input));
}

async function readPinnedSkills(db: D1Database, actorId: string, workspaceId: string, refs: SiteSkillRef[]): Promise<SiteSkill[]> {
  if (!refs.length) return [];
  // A membership can change while the generation request body is being read.
  const { results } = await db.prepare(`SELECT ${summaryColumns},r.markdown FROM json_each(?3) AS refs
    JOIN site_skills s ON s.id=json_extract(refs.value,'$.id')
    JOIN site_skill_revisions r ON r.skill_id=s.id AND r.revision=json_extract(refs.value,'$.revision')
    WHERE ${visibleSkill} ORDER BY refs.key`).bind(actorId, workspaceId, JSON.stringify(refs)).all<SiteSkill>();
  if (results.length !== refs.length) throw unavailable();
  if (results.reduce((total, skill) => total + utf8.encode(skill.markdown).byteLength, 0) > siteSkillSelectionByteLimit)
    throw new HttpError(413, `Las skills seleccionadas superan los ${siteSkillSelectionByteLimit / 1024} KiB de Markdown.`);
  return results;
}
