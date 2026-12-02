import {
  body,
  digest,
  HttpError,
  json,
  localMode,
  roleFor,
  validId,
  type Actor,
  type Env,
  type Role,
} from './types';
import { safeKey, settingNames, syncEditByteLimit, syncEditBytes, type Edit, type Resource } from '../shared/documents';
import { siteSeoError } from '../shared/siteSeo';
import { siteFontsError } from '../shared/siteFonts';
import { validPagePublicationSettings } from '../shared/pageSettings';
import { breakpoints, validLargeBreakpoints } from '../shared/breakpoints';
import { canWriteResource } from '../shared/resourceAccess';
import { canManageSiteSettings } from '../shared/roles';
import { composePage } from './composePage';
import { checkStoredFonts } from './assets';
import { sitePreview } from './sitePreview';
import { siteBackupsRoute } from './siteBackups';
import { cmsRecordsRoute } from './cmsQueue';
import { cmsLifecycleRoute } from './cmsLifecycle';
import { processCmsWithdrawals } from './cmsWithdrawals';
import { acceptInvitation, createSite, getSite, membershipRoute, textName, workspacesRoute } from './workspaces';
import { requestSiteHosting } from './siteHosting';
import { processSiteDuplications } from './duplicateSite';
import { validMentions } from '../shared/commentMentions';
import { deliverCommentMentions, mentionCandidates, queueCommentMentions } from './commentMentions';

export async function workspaceRoute(req: Request, env: Env, user: Actor, path: string[], ctx: ExecutionContext) {
  const [scope, id, section, sub] = path;
  if (scope === 'workspace' || scope === 'workspaces') {
    const response = await workspacesRoute(req, env, user, path);
    // Local Wrangler does not run scheduled events. Revisiting a workspace advances its outstanding copies.
    if (response.ok && req.method === 'GET' && !section && (id || scope === 'workspace') && localMode(env))
      ctx.waitUntil(processSiteDuplications(env, !id || id === 'default' ? user.id : id));
    return response;
  }
  if (scope === 'sites' && !id && req.method === 'POST') {
    const data = await body(req);
    await createSite(env.DB, user.id, data);
    ctx.waitUntil(requestSiteHosting(env, data.id));
    return json({ id: data.id }, 201);
  }
  if (scope === 'invitations' && id === 'accept' && path.length === 2 && req.method === 'POST')
    return acceptInvitation(req, env, user);
  if (scope === 'sites' && section === 'backups') return siteBackupsRoute(req, env, user, id, path.slice(3));
  if (scope !== 'sites' || !validId(id) || path.length > 4)
    throw new HttpError(404, 'Ruta no disponible.');
  if (section === 'cms' && sub === 'records') return cmsRecordsRoute(req, env, user, id);
  if (section === 'cms' && sub === 'lifecycle') {
    const response = await cmsLifecycleRoute(req,env,user,id,ctx);
    ctx.waitUntil(processCmsWithdrawals(env,id));
    return response;
  }
  if (!section && req.method === 'GET') return json(await getSite(env.DB, user.id, id));
  if (section === 'mention-candidates' && !sub && req.method === 'GET')
    return mentionCandidates(env.DB,user.id,id,new URL(req.url).searchParams.get('q') ?? '');
  if (section === 'card-preview' && !sub && req.method === 'GET') return sitePreview(req, env.DB, id, user.id);
  if (section === 'members' || section === 'invites')
    return membershipRoute(req, env, user, 'site', id, section, sub);
  const role = await roleFor(env.DB, user.id, id);
  if (section === 'pages' && sub === 'compose' && req.method === 'POST')
    return composePage(req, env.DB, user, id, role);
  if (section === 'sync' && req.method === 'GET') {
    const q = new URL(req.url).searchParams,
      since = Math.max(0, Number(q.get('since')) || 0);
    const latest = Number(
      await env.DB.prepare('SELECT seq FROM sites WHERE id=?').bind(id).first('seq'),
    );
    const until = Math.min(latest, q.has('until') ? Number(q.get('until')) : latest);
    const content =
      "(key LIKE 'entry/%' OR key LIKE 'entries/%' OR key LIKE 'thread/%' OR key LIKE 'message/%')";
    const page = (after: string, phase?: 'design' | 'content') =>
      env.DB.prepare(
        'SELECT key,value,rev FROM resources WHERE site_id=?1 AND rev>?2 AND rev<=?3 AND key>?4' +
          ' AND EXISTS (SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?5)' +
          (phase === 'design' ? ' AND NOT ' + content : phase === 'content' ? ' AND ' + content : '') +
          ' ORDER BY key LIMIT 40',
      )
        .bind(id, since, until, after, user.id)
        .all<Resource>();
    if (q.get('stream') === '1') {
      let after = '',
        started = false,
        phase: 'design' | 'content' | undefined =
          since === 0 && q.get('first') === 'design' ? 'design' : undefined;
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (!started) {
            started = true;
            controller.enqueue(encoder.encode(JSON.stringify({ until }) + '\n'));
            return;
          }
          const { results } = await page(after, phase);
          for (const row of results) controller.enqueue(encoder.encode(JSON.stringify(row) + '\n'));
          if (results.length < 40 && phase === 'design') {
            controller.enqueue(encoder.encode('{"designReady":true}\n'));
            phase = 'content';
            after = '';
            return;
          }
          if (results.length < 40) {
            controller.enqueue(encoder.encode('{"done":true}\n'));
            controller.close();
          } else after = results[results.length - 1].key;
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const { results } = await page(q.get('after') ?? '');
    return json({ until, rows: results, after: results.length === 40 ? results.at(-1)!.key : null });
  }
  if (section === 'sync' && req.method === 'POST') return syncWrite(req, env, user, id, role, ctx);
  if (section === 'preferences' && validId(sub)) {
    if (req.method === 'GET')
      return json(
        JSON.parse(
          (await env.DB.prepare('SELECT value FROM preferences WHERE user_id=? AND site_id=? AND key=?')
            .bind(user.id, id, sub)
            .first<string>('value')) ?? 'null',
        ),
      );
    if (req.method === 'PUT') {
      const data = await body(req, 96000);
      const result = await env.DB.prepare(`INSERT INTO preferences SELECT ?1,?2,?3,?4
        WHERE EXISTS (SELECT 1 FROM site_access WHERE user_id=?1 AND site_id=?2)
        ON CONFLICT DO UPDATE SET value=excluded.value`)
        .bind(user.id, id, sub, JSON.stringify(data))
        .run();
      if (!result.meta.changes) throw new HttpError(404, 'Sitio no disponible.');
      return json({ ok: true });
    }
  }
  throw new HttpError(404, 'Ruta no disponible.');
}
function checkEdit(e: Edit, role: Role, user: Actor, old: Resource | undefined, site: string) {
  if (
    !safeKey(e.key) ||
    !Number.isSafeInteger(e.base) ||
    e.base < 0 ||
    (e.value !== null && typeof e.value !== 'string')
  )
    throw new HttpError(400, 'Recurso no válido.');
  if (!canWriteResource(role, e.key))
    throw new HttpError(403, 'Tu rol no permite cambiar este recurso.');
  const [kind, first, second, third] = e.key.split('/');
  const prior = old?.value ? JSON.parse(old.value) : null;
  if (kind === 'message' && prior && role !== 'admin' && prior.authorId !== user.id)
    throw new HttpError(403, 'Este comentario pertenece a otra persona.');
  if (kind === 'thread' && prior && role !== 'admin' && prior.authorId !== user.id)
    throw new HttpError(403, 'Este hilo pertenece a otra persona.');
  if (e.value === null) {
    if (e.key === 'design/site' && !canManageSiteSettings(role) && changesSiteSettings(prior, null))
      throw new HttpError(403, 'Tu rol no permite cambiar los ajustes del sitio.');
    return;
  }
  let v: any;
  try {
    v = JSON.parse(e.value, (k, x) => {
      if (['__proto__', 'constructor', 'prototype', 'formaSite', 'formaComments'].includes(k))
        throw Error();
      return x;
    });
  } catch {
    throw new HttpError(400, 'Datos de recurso no válidos.');
  }
  if (!v || typeof v !== 'object') throw new HttpError(400, 'Contenido no válido.');
  if (e.key === 'design/site' && !validLargeBreakpoints(v.largeBreakpoints))
    throw new HttpError(400, 'Revisa los breakpoints grandes del sitio.');
  if (e.key === 'design/site' && !canManageSiteSettings(role) && changesSiteSettings(prior, v))
    throw new HttpError(403, 'Tu rol no permite cambiar los ajustes del sitio.');
  if (e.key === 'design/site' && Object.hasOwn(v, 'fonts'))
    throw new HttpError(400, 'Las fuentes se guardan en los ajustes del sitio.');
  if (kind === 'settings') {
    textName(v.name);
    const error = siteSeoError(v.seo) || siteFontsError(v.fonts, site);
    if (error) throw new HttpError(400, error);
    if (v.fonts !== undefined && syncEditBytes(e) > syncEditByteLimit)
      throw new HttpError(413, 'Los ajustes del sitio superan el tamaño que se puede sincronizar.');
  }
  if (
    kind === 'page' &&
    (v.id !== first ||
      v.frames?.length !== 1 ||
      v.frames[0]?.component?.type !== 'wrapper' ||
      v.frames[0].component?.formaPage?.id !== first ||
      !validPagePublicationSettings(v.frames[0].component.formaPage))
  )
    throw new HttpError(400, 'Página no válida.');
  if (
    (kind === 'pages' || kind === 'collections' || kind === 'entries') &&
    (!Array.isArray(v) || !v.every(validId) || new Set(v).size !== v.length)
  )
    throw new HttpError(400, 'Orden no válido.');
  if (kind === 'schema' && (v.id !== first || !Array.isArray(v.fields) || 'entries' in v))
    throw new HttpError(400, 'Colección no válida.');
  if (
    kind === 'entry' &&
    (v.id !== second ||
      (v.archived !== undefined && typeof v.archived !== 'boolean') ||
      (v.noIndex !== undefined && typeof v.noIndex !== 'boolean') ||
      typeof v.slug !== 'string' ||
      !v.slug ||
      !v.values ||
      Array.isArray(v.values) ||
      typeof v.values !== 'object' ||
      Object.values(v.values).some((x) => typeof x !== 'string'))
  )
    throw new HttpError(400, 'Entrada no válida.');
  if (role === 'content-editor' && kind === 'entry'
    && ((v.slug !== prior?.slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.slug))
      || Object.keys(v).some(key => !['id','slug','values','archived','noIndex'].includes(key) && JSON.stringify(v[key]) !== JSON.stringify(prior?.[key]))))
    throw new HttpError(400, 'Revisa el identificador y los campos del registro.');
  if (kind === 'thread') {
    if (
      v.id !== second ||
      typeof v.resolved !== 'boolean' ||
      (v.device !== undefined && (typeof v.device !== 'string' || !Object.hasOwn(breakpoints, v.device))) ||
      !v.anchor ||
      !Number.isFinite(v.anchor.x) ||
      !Number.isFinite(v.anchor.y)
    )
      throw new HttpError(400, 'Hilo no válido.');
    if (prior?.authorId || !prior) v.authorId = prior?.authorId ?? user.id;
    e.value = JSON.stringify(v);
  }
  if (kind === 'message') {
    if (
      v.id !== third ||
      typeof v.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(v.createdAt)) ||
      typeof v.text !== 'string' ||
      !v.text.trim() ||
      v.text.length > 16000 || !validMentions(v.text,v.mentions)
    )
      throw new HttpError(400, 'Comentario no válido.');
    if (prior) {
      v.author = prior.author;
      v.authorId = prior.authorId;
      v.createdAt = prior.createdAt;
    } else {
      v.author = user.name;
      v.authorId = user.id;
    }
    e.value = JSON.stringify(v);
  }
}

function changesSiteSettings(prior: Record<string, unknown> | null, next: Record<string, unknown> | null) {
  // Old shadow values are dropped when a designer edits the rest of the design.
  return settingNames.some(key => key === 'fonts' ? next?.fonts !== undefined :
    JSON.stringify(prior?.[key]) !== JSON.stringify(next?.[key]));
}

async function syncWrite(req: Request, env: Env, user: Actor, site: string, role: Role, ctx: ExecutionContext) {
  const raw = await body(req, 1800000),
    edits: Edit[] = raw.edits;
  if (
    !validId(raw.id) ||
    !Array.isArray(edits) ||
    !edits.length ||
    edits.length > 64 ||
    edits.some((e) => !e || !safeKey(e.key)) ||
    new Set(edits.map((e) => e.key)).size !== edits.length
  )
    throw new HttpError(400, 'Lote de cambios no válido.');
  const fingerprint = await digest(JSON.stringify(edits)),
    db = env.DB;
  const replay = async () => {
    const old = await db
      .prepare('SELECT actor,digest,revision FROM mutations WHERE site_id=? AND id=?')
      .bind(site, raw.id)
      .first<any>();
    if (!old) return;
    if (old.actor !== user.id || old.digest !== fingerprint)
      throw new HttpError(409, 'El identificador de operación ya está en uso.');
    return json({ revision: old.revision, replayed: true });
  };
  const done = await replay();
  if (done) return done;
  const keys = new Set(edits.map(e => e.key));
  const parents = new Map<string, string>();
  for (const edit of edits) {
    const [kind, first, second] = edit.key.split('/');
    if (role === 'content-editor' && (kind === 'entry' || kind === 'entries')) {
      keys.add('collections');
      parents.set(edit.key, 'schema/' + first);
    }
    if (role === 'reviewer' && (kind === 'message' || kind === 'thread')) {
      parents.set(edit.key, kind === 'message' ? 'thread/' + first + '/' + second : 'page/' + first);
    }
  }
  for (const key of parents.values()) keys.add(key);
  const removedThreads = role === 'reviewer'
    ? edits.filter(e => e.value === null && e.key.startsWith('thread/')).map(e => 'message/' + e.key.slice(7) + '/')
    : [];
  for (let attempt = 0; attempt < 4; attempt++) {
    const changes = edits.map(edit=>({...edit}));
    const reads = [
      db.prepare('SELECT seq FROM sites WHERE id=?').bind(site),
      db
        .prepare(
          'SELECT key,value,rev FROM resources WHERE site_id=? AND key IN (SELECT value FROM json_each(?))',
        )
        .bind(site, JSON.stringify([...keys])),
    ];
    if (removedThreads.length)
      reads.push(db.prepare(`SELECT 1 FROM resources reply JOIN json_each(?2) thread ON reply.key GLOB thread.value||'*'
        WHERE reply.site_id=?1 AND reply.value IS NOT NULL AND json_extract(reply.value,'$.authorId') IS NOT ?3 LIMIT 1`)
        .bind(site, JSON.stringify(removedThreads), user.id));
    const [seq, previous, foreignReplies] = await db.batch(reads);
    if (foreignReplies?.results.length) throw new HttpError(403, 'Este hilo contiene comentarios de otra persona.');
    if (!seq.results.length) throw new HttpError(404, 'Sitio no disponible.');
    const current = new Map((previous.results as unknown as Resource[]).map((r) => [r.key, r]));
    for (const e of changes) {
      const row = current.get(e.key);
      checkEdit(e, role, user, row, site);
      const parent = parents.get(e.key);
      if (parent && e.value !== null) {
        const edited = edits.find(item => item.key === parent);
        if (!(edited ? edited.value : current.get(parent)?.value))
          throw new HttpError(404, 'El recurso al que pertenece este cambio ya no está disponible.');
        if (role === 'content-editor' && !JSON.parse(current.get('collections')?.value ?? '[]').includes(e.key.split('/')[1]))
          throw new HttpError(404, 'Colección no disponible.');
      }
      if ((row?.rev ?? 0) !== e.base)
        return json(
          {
            message: 'Hay cambios simultáneos.',
            conflicts: edits.filter((x) => (current.get(x.key)?.rev ?? 0) !== x.base).map((x) => x.key),
          },
          409,
        );
    }
    const revision = Number((seq.results[0] as { seq: number }).seq) + 1;
    const statements = [
      db
        .prepare('INSERT INTO mutations(site_id,id,actor,digest,revision,role) VALUES(?,?,?,?,?,?)')
        .bind(site, raw.id, user.id, fingerprint, revision, role),
    ];
    const notices = await queueCommentMentions(db,site,user,changes,current);
    for (const e of changes)
      statements.push(
        db
          .prepare(
            'INSERT INTO resources VALUES(?,?,?,?) ON CONFLICT(site_id,key) DO UPDATE SET value=excluded.value,rev=excluded.rev',
          )
          .bind(site, e.key, e.value, revision),
      );
    const settings = edits.find((e) => e.key === 'settings'),
      pages = edits.find((e) => e.key === 'pages');
    const siteSettings = settings?.value ? JSON.parse(settings.value) : undefined;
    await checkStoredFonts(db, site, siteSettings?.fonts);
    statements.push(
      db
        .prepare('UPDATE sites SET updated=?,name=coalesce(?,name),pages=coalesce(?,pages) WHERE id=?')
        .bind(
          Date.now(),
          siteSettings?.name ?? null,
          pages?.value ? JSON.parse(pages.value).length : null,
          site,
        ),
    );
    if (notices) statements.push(notices);
    try {
      await db.batch(statements);
    } catch (err) {
      const old = await replay();
      if (old) return old;
      const reason = String(err) + ' ' + String((err as Error)?.cause);
      if (reason.includes('cms_record_deleted')) throw new HttpError(409,'Este registro se eliminó definitivamente. Actualizá el CMS.');
      if (reason.includes('cms_lifecycle_required')) throw new HttpError(409,'Usá las acciones del CMS para archivar, desarchivar o eliminar un registro.');
      if (reason.includes('permission_changed'))
        throw new HttpError(403, 'Tus permisos cambiaron durante el guardado.');
      if (reason.includes('revision_changed')) continue;
      throw err;
    }
    if (notices) ctx.waitUntil(deliverCommentMentions(env,site));
    return json({ revision });
  }
  throw new HttpError(409, 'El sitio recibió más ediciones. Vuelve a sincronizar.');
}
