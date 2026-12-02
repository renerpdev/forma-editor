import { type CmsQueueChange, type CmsRecordRow, type CmsRecordsPage, cmsRecordSorts, cmsRecordStatuses,
  validCmsSelection } from '../shared/cmsPublishing';
import { type DocumentMap, safeKey } from '../shared/documents';
import { isAutomaticPreview, publicationHost, type Environment } from '../shared/publishTypes';
import { canManageContent, canPublish, publishRoles, roleIds } from '../shared/roles';
import { defaultSiteSeo } from '../shared/siteSeo';
import { body, HttpError, json, roleFor, sqlRoles, validId, type Actor, type Env } from './types';

const publishers = sqlRoles(publishRoles);
const readers = sqlRoles(roleIds.filter(canManageContent));
interface IndexReader { actor: string; publishing: boolean; allDomains?: boolean }
const configured = `EXISTS(SELECT 1 FROM managed_hosting h WHERE h.site_id=?1 AND h.state='ready'
  AND h.project_id IS NOT NULL AND h.account_id IS NOT NULL AND h.team_id IS NOT NULL
  AND CASE ?2 WHEN 'preview' THEN h.staging_domain ELSE h.domain END=?3)`;
const livePointer = `EXISTS(SELECT 1 FROM live_releases l JOIN releases r ON r.id=l.release_id
  AND r.site_id=l.site_id AND r.env=l.env AND r.state='ready'
  JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link AND h.state='ready'
  WHERE l.site_id=?1 AND l.env=?2 AND l.domain=?3 AND l.release_id=?4)`;

// These helpers interpolate SQL placeholders supplied by release submission, never request data.
export function cmsSelectionGuard(input: string, site: string, environment: string, domain: string) {
  return `NOT EXISTS(SELECT 1 FROM json_each(${input}) i
    LEFT JOIN resources r ON r.site_id=${site} AND r.key=i.value->>'$.key'
    LEFT JOIN cms_publication_queue q ON q.site_id=${site} AND q.env=${environment} AND q.domain=${domain}
      AND q.key=i.value->>'$.key'
    WHERE coalesce(r.rev,0) IS NOT (i.value->>'$.revision') OR q.token IS NOT (i.value->>'$.queueToken')
      OR EXISTS(SELECT 1 FROM cms_deleted_records d WHERE d.site_id=${site} AND d.key=i.value->>'$.key')
      OR (r.value IS NULL AND q.token IS NULL AND NOT EXISTS(SELECT 1 FROM cms_current_live_entries l
        WHERE l.site_id=${site} AND l.env=${environment} AND l.domain=${domain} AND l.key=i.value->>'$.key')))`;
}

export function cmsQueueCaptureStatement(db: D1Database, site: string, environment: Environment, domain: string, keys?: string[]) {
  return db.prepare(`SELECT q.key,q.token,coalesce(r.rev,0) AS revision FROM cms_publication_queue q
    LEFT JOIN resources r ON r.site_id=q.site_id AND r.key=q.key
    WHERE q.site_id=?1 AND q.env=?2 AND q.domain=?3
    ${keys ? 'AND q.key IN (SELECT value FROM json_each(?4))' : ''} ORDER BY q.key`)
    .bind(site,environment,domain,...(keys ? [JSON.stringify(keys)] : []));
}

export function cmsQueueCaptureGuard(input: string, site: string, environment: string, domain: string, all: boolean) {
  const scope = `q.site_id=${site} AND q.env=${environment} AND q.domain=${domain}`;
  const count = all ? `(SELECT count(*) FROM cms_publication_queue q WHERE ${scope})=json_array_length(${input}) AND ` : '';
  return `(${count}NOT EXISTS(SELECT 1 FROM json_each(${input}) i
    LEFT JOIN cms_publication_queue q ON ${scope} AND q.key=i.value->>'$.key'
    LEFT JOIN resources r ON r.site_id=${site} AND r.key=i.value->>'$.key'
    WHERE q.token IS NOT (i.value->>'$.token') OR coalesce(r.rev,0) IS NOT (i.value->>'$.revision')))`;
}

function destination(environment: unknown, domain: unknown, allowEmpty: boolean): asserts environment is Environment {
  if (environment !== 'preview' && environment !== 'production') throw new HttpError(400,'Entorno no válido.');
  if (!isAutomaticPreview(environment,domain) && !(allowEmpty && domain === '') && (typeof domain !== 'string' || !domain || publicationHost(domain) !== domain))
    throw new HttpError(400,'Elige un dominio de publicación válido.');
}

async function changeQueue(req: Request, env: Env, actor: Actor, site: string) {
  const change = await body(req,320_000) as CmsQueueChange | null;
  if (!change || !['enqueue','dequeue'].includes(change.action) || !validCmsSelection(change.entries))
    throw new HttpError(400,'Selecciona un lote válido de registros.');
  const { environment,domain,action,entries } = change;
  destination(environment,domain,false);
  await ensureCmsLiveIndex(env,site,environment,domain,undefined,{actor:actor.id,publishing:true});
  // The entire selection must match the revisions and queue tokens the editor saw.
  // Materializing the decision also keeps an upsert from invalidating its own bulk guard.
  const guard = `WITH permitted AS MATERIALIZED (SELECT 1 WHERE ${configured}
    AND EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?4 AND role IN (${publishers}))
    AND ${cmsSelectionGuard('?5','?1','?2','?3')}
    ${action==='enqueue' ? `AND NOT EXISTS(SELECT 1 FROM json_each(?5) i JOIN cms_entry_metadata m
      ON m.site_id=?1 AND m.key=i.value->>'$.key' WHERE m.present=1 AND m.archived=1)` : ''})`;
  const params = [site,environment,domain,actor.id,JSON.stringify(entries)];
  const mutation = action === 'enqueue'
    ? `INSERT INTO cms_publication_queue(site_id,env,domain,key,token)
       SELECT ?1,?2,?3,i.value->>'$.key',lower(hex(randomblob(16))) FROM json_each(?5) i
       WHERE EXISTS(SELECT 1 FROM permitted)
       ON CONFLICT(site_id,env,domain,key) DO UPDATE SET token=excluded.token`
    : `DELETE FROM cms_publication_queue WHERE site_id=?1 AND env=?2 AND domain=?3
       AND key IN (SELECT value->>'$.key' FROM json_each(?5)) AND EXISTS(SELECT 1 FROM permitted)`;
  const [allowed] = await env.DB.batch([
    env.DB.prepare(guard + ' SELECT 1 FROM permitted').bind(...params),
    env.DB.prepare(guard + ' ' + mutation).bind(...params),
  ]);
  if (!allowed.results.length) {
    await roleFor(env.DB,actor.id,site,canPublish);
    throw new HttpError(409,'Cambió el destino, un registro o su cola. Actualiza la lista y vuelve a intentarlo.');
  }
  return json({ok:true});
}

interface IndexDelta { base: string; keys: string[]; updateTitles: boolean }

// The selected keys are recorded at manifest capture. An entry-only release
// inherits its complete design, including the title fields, from the base.
export async function prepareCmsLiveStatements(db: D1Database, site: string, environment: Environment, domain: string,
  releaseId: string, manifest: DocumentMap, at: number, indexSelection: string|null, receipts: string|null) {
  let delta: IndexDelta | undefined;
  if (indexSelection) {
    const plan = JSON.parse(indexSelection);
    if (plan && typeof plan.base==='string' && (plan.keys===null || Array.isArray(plan.keys))) {
      const keys = plan.keys ?? (JSON.parse(receipts ?? '[]') as {key:string}[]).map(row=>row.key);
      const current = keys.every((key:unknown)=>safeKey(key) && key.startsWith('entry/')) &&
        await db.prepare(`SELECT 1 FROM cms_live_indexes i JOIN live_releases l USING(site_id,env,domain,release_id)
          JOIN releases r ON r.id=l.release_id AND r.state='ready' JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link
          WHERE i.site_id=? AND i.env=? AND i.domain=? AND i.release_id=?`).bind(site,environment,domain,plan.base).first();
      if (current) delta={base:plan.base,keys,updateTitles:plan.keys===null};
    }
  }
  return cmsLiveStatements(db,site,environment,domain,releaseId,manifest,at,undefined,delta);
}

// Up to 30 rows use 96 bindings. Each large entry is bound separately so JSON
// escaping cannot double the size of a supported sync document inside D1.
export function cmsLiveStatements(db: D1Database, site: string, environment: Environment, domain: string,
  releaseId: string, manifest: DocumentMap, at: number, reader?: IndexReader, delta?: IndexDelta): D1PreparedStatement[] {
  const scope = [site,environment,domain,releaseId,reader?.actor ?? null], statements: D1PreparedStatement[] = [];
  const guard = livePointer + ` AND (?5 IS NULL OR EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?5
    AND role IN (${reader?.publishing ? publishers : readers})))`;
  const keys = delta ? delta.keys.filter(key=>Object.hasOwn(manifest,key)) :
    Object.keys(manifest).filter(key=>key.startsWith('entry/') && safeKey(key)).sort();
  const titles = new Map<string,string | null>();
  function titleKey(collection: string) {
    if (!titles.has(collection)) {
      const schema = JSON.parse(manifest['schema/' + collection] ?? '{}');
      const field = Array.isArray(schema.fields) && schema.fields.find((item: {type?:string} | null)=>item?.type==='text');
      titles.set(collection,typeof field?.key==='string' ? field.key : null);
    }
    return titles.get(collection) ?? null;
  }
  if (delta) {
    statements.push(db.prepare(`INSERT INTO cms_index_assertions(site_id,env,domain,expected)
      SELECT ?1,?2,?3,?6 WHERE ${guard}`).bind(...scope,delta.base));
    const removed = delta.keys.filter(key=>!Object.hasOwn(manifest,key));
    for (let start=0;start<removed.length;start+=500)
      statements.push(db.prepare(`DELETE FROM cms_live_entries WHERE site_id=?1 AND env=?2 AND domain=?3
        AND key IN (SELECT value FROM json_each(?6)) AND ${guard}`).bind(...scope,JSON.stringify(removed.slice(start,start+500))));
    if (delta.updateTitles) {
      const schemas = Object.keys(manifest).filter(key=>key.startsWith('schema/') && safeKey(key));
      for (let start=0;start<schemas.length;start+=30) {
        const collections = schemas.slice(start,start+30).map(key=>key.slice(7));
        const values = collections.map((_,i)=>`(?${6+i*3},?${7+i*3},?${8+i*3})`);
        statements.push(db.prepare(`WITH titles(first,last,title_key) AS (VALUES ${values.join(',')})
          UPDATE cms_live_entries SET title_key=t.title_key FROM titles t WHERE site_id=?1 AND env=?2 AND domain=?3
          AND key>=t.first AND key<t.last AND cms_live_entries.title_key IS NOT t.title_key AND ${guard}`)
          .bind(...scope,...collections.flatMap(id=>['entry/'+id+'/','entry/'+id+'0',titleKey(id)])));
      }
    }
  } else {
    // A new hosting project may acquire the same address. Its first publication
    // starts fresh even when the former project's last record happened to match.
    statements.push(db.prepare(`DELETE FROM cms_live_entries WHERE site_id=?1 AND env=?2 AND domain=?3 AND ${guard}
      AND EXISTS(SELECT 1 FROM cms_live_indexes i JOIN releases old ON old.id=i.release_id JOIN releases current ON current.id=?4
        WHERE i.site_id=?1 AND i.env=?2 AND i.domain=?3 AND old.link!=current.link)`).bind(...scope));
  }
  let previous = '';
  for (let start=0;start<keys.length;start+=30) {
    const group = keys.slice(start,start+30);
    const values = group.map((_,index)=>`(?${7+3*index},?${8+3*index},?${9+3*index})`);
    statements.push(db.prepare(`WITH records(key,value,title_key) AS (VALUES ${values.join(',')})
      INSERT INTO cms_live_entries(site_id,env,domain,key,value,title_key,published_at,matches_draft)
      SELECT ?1,?2,?3,i.key,i.value,i.title_key,?6,r.value IS i.value FROM records i
      LEFT JOIN resources r ON r.site_id=?1 AND r.key=i.key WHERE ${guard}
      ON CONFLICT(site_id,env,domain,key) DO UPDATE SET value=excluded.value,title_key=excluded.title_key,
        published_at=CASE WHEN cms_live_entries.value IS excluded.value THEN cms_live_entries.published_at ELSE excluded.published_at END,
        matches_draft=excluded.matches_draft
      WHERE cms_live_entries.value IS NOT excluded.value OR cms_live_entries.title_key IS NOT excluded.title_key
        OR cms_live_entries.matches_draft!=excluded.matches_draft`)
      .bind(...scope,at,...group.flatMap(key=>[key,manifest[key],titleKey(key.split('/')[1])])));
    if (!delta) {
      const last = group[group.length-1];
      statements.push(db.prepare(`DELETE FROM cms_live_entries WHERE site_id=?1 AND env=?2 AND domain=?3
        AND key>?6 AND key<=?7 AND key NOT IN (SELECT value FROM json_each(?8)) AND ${guard}`)
        .bind(...scope,previous,last,JSON.stringify(group)));
      previous = last;
    }
  }
  if (!delta) statements.push(db.prepare(`DELETE FROM cms_live_entries WHERE site_id=?1 AND env=?2 AND domain=?3 AND key>?6 AND ${guard}`)
    .bind(...scope,previous));
  statements.push(
    db.prepare(`INSERT INTO cms_live_indexes(site_id,env,domain,release_id)
      SELECT ?1,?2,?3,?4 WHERE ${guard} ON CONFLICT(site_id,env,domain) DO UPDATE SET release_id=excluded.release_id
      WHERE cms_live_indexes.release_id!=excluded.release_id`).bind(...scope),
    db.prepare(`INSERT OR IGNORE INTO cms_scanned_releases(release_id) SELECT ?4 WHERE ${guard}`).bind(...scope),
    // Publication can have been in flight when the record was archived or deleted.
    // A new source release gets a new durable withdrawal, even after an earlier one finished.
    db.prepare(`INSERT INTO cms_record_withdrawals(id,site_id,env,domain,project_id,actor,reason,keys,operation_id,source_release_id,created_at)
      SELECT lower(hex(randomblob(16))),?1,?2,?3,r.link,op.actor,op.action,json_group_array(e.key),op.id,?4,?6
      FROM cms_record_restrictions restricted JOIN cms_live_entries e ON e.site_id=restricted.site_id AND e.key=restricted.key
      JOIN cms_lifecycle_requests op ON op.site_id=restricted.site_id AND op.id=restricted.operation_id
      JOIN releases r ON r.id=?4
      WHERE e.site_id=?1 AND e.env=?2 AND e.domain=?3 AND ${guard} GROUP BY op.id
      ON CONFLICT(site_id,env,domain,source_release_id,operation_id) DO NOTHING`).bind(...scope,at),
    db.prepare(`DELETE FROM cms_publication_queue AS q WHERE q.site_id=?1 AND q.env=?2 AND q.domain=?3 AND ${guard}
      AND (q.key,q.token,coalesce((SELECT rev FROM resources r WHERE r.site_id=q.site_id AND r.key=q.key),0)) IN
      (SELECT i.value->>'$.key',i.value->>'$.token',i.value->>'$.revision'
       FROM releases r,json_each(r.cms_queue_receipts) i WHERE r.id=?4)`).bind(...scope),
  );
  return statements;
}

export async function ensureCmsLiveIndex(env: Env, site: string, environment: Environment, domain: string,
  source?: { releaseId: string; manifest: DocumentMap }, reader?: IndexReader) {
  if (!domain) return;
  const current = await env.DB.prepare(`SELECT r.id,r.request_key,coalesce(r.ready_at,r.updated) AS at
    FROM live_releases l JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env AND r.state='ready'
    JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link
    LEFT JOIN cms_live_indexes i ON i.site_id=l.site_id AND i.env=l.env AND i.domain=l.domain
    WHERE l.site_id=?1 AND l.env=?2 AND l.domain=?3 AND ${reader?.allDomains ? "h.state='ready'" : configured} AND i.release_id IS NOT r.id
      AND (?4 IS NULL OR EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?4
        AND role IN (${reader?.publishing ? publishers : readers})))`)
    .bind(site,environment,domain,reader?.actor ?? null).first<{id:string;request_key:string|null;at:number}>();
  if (!current) return;
  let manifest = source?.releaseId===current.id ? source.manifest : undefined;
  if (!manifest) {
    const object = await env.FILES.get('releases/' + site + '/' + (current.request_key ?? current.id) + '/manifest.json');
    if (!object) throw new HttpError(409,'No se pudo consultar el contenido de la versión publicada.');
    manifest = await object.json<DocumentMap>();
  }
  await env.DB.batch(cmsLiveStatements(env.DB,site,environment,domain,current.id,manifest,current.at,reader));
}

// Historical jobs predate the per-record index. Cache their key sets once,
// including an empty manifest, before deciding what a content editor can delete.
export async function ensureCmsRecordHistory(env: Env, site: string, actor: string, since = 0, readLimit = Infinity) {
  const allowed = `EXISTS(SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?2 AND role IN (${readers}))`;
  let checked = 0;
  while (checked<readLimit) {
    const {results} = await env.DB.prepare(`SELECT id,request_key FROM cms_unscanned_publications
      WHERE site_id=?1 AND created>=?3 AND ${allowed} ORDER BY created DESC,id LIMIT ?4`)
      .bind(site,actor,since,Math.min(8,readLimit-checked)).all<{id:string;request_key:string|null}>();
    if (!results.length) return;
    for (const release of results) {
      await roleFor(env.DB,actor,site,canManageContent);
      const record = await env.FILES.get('releases/'+site+'/'+(release.request_key ?? release.id)+'/manifest.json');
      if (!record) {
        if (Number.isFinite(readLimit)) return;
        throw new HttpError(409,'No se pudo verificar el historial de publicación de los registros.');
      }
      const manifest = await record.json<DocumentMap>();
      const keys = Object.keys(manifest).filter(key=>key.startsWith('entry/') && safeKey(key));
      const statements: D1PreparedStatement[] = [];
      const guard = allowed + ' AND EXISTS(SELECT 1 FROM cms_unscanned_publications WHERE site_id=?1 AND id=?3)';
      for (let start=0;start<keys.length;start+=500)
        statements.push(env.DB.prepare(`INSERT OR IGNORE INTO cms_published_records(site_id,key)
          SELECT ?1,i.value FROM json_each(?4) i WHERE ${guard}`).bind(site,actor,release.id,JSON.stringify(keys.slice(start,start+500))));
      statements.push(env.DB.prepare(`INSERT OR IGNORE INTO cms_scanned_releases(release_id) SELECT ?3 WHERE ${guard}`)
        .bind(site,actor,release.id));
      await env.DB.batch(statements);
      checked++;
    }
  }
}

function foldSpanish(column: string) {
  let expression = 'lower(' + column + ')';
  for (const [letters,base] of [['áÁ','a'],['éÉ','e'],['íÍ','i'],['óÓ','o'],['úÚüÜ','u'],['ñÑ','n'],['\u0301\u0303\u0308','']])
    for (const letter of letters) expression = `replace(${expression},'${letter}','${base}')`;
  return expression;
}

function integerParam(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number<1 || number>max)
    throw new HttpError(400,'Paginación no válida.');
  return number;
}

function since(value: string | null, now: number) {
  if (value === null || value === 'all') return null;
  const days = value==='24h' ? 1 : value==='7d' ? 7 : value==='30d' ? 30 : 0;
  if (!days) throw new HttpError(400,'Intervalo de fechas no válido.');
  return now - days*86_400_000;
}

export async function cmsRecordsRoute(req: Request, env: Env, actor: Actor, site: string) {
  if (req.method!=='GET' && req.method!=='PATCH') throw new HttpError(405,'Método no admitido.');
  const role = await roleFor(env.DB,actor.id,site,req.method==='PATCH' ? canPublish : canManageContent);
  if (req.method==='PATCH') return changeQueue(req,env,actor,site);
  const params = new URL(req.url).searchParams;
  const environment = params.get('environment'), domain = params.get('domain') ?? '';
  destination(environment,domain,true);
  const collection = params.get('collectionId'), entryId = params.get('entryId');
  if (!validId(collection) || !safeKey('schema/'+collection) || entryId!==null && (!validId(entryId) || !safeKey('entry/'+collection+'/'+entryId)))
    throw new HttpError(400,'Colección o registro no válido.');
  const status = params.get('status') ?? 'all', sort = params.get('sort') ?? 'name', direction = params.get('direction') ?? 'asc';
  if (!(status==='all' || cmsRecordStatuses.some(item=>item===status)) || !cmsRecordSorts.some(item=>item===sort) ||
    (direction!=='asc' && direction!=='desc')) throw new HttpError(400,'Filtro u orden no válido.');
  const search = (params.get('search') ?? '').trim();
  if (search.length>512) throw new HttpError(400,'La búsqueda es demasiado larga.');
  const pageSize = integerParam(params.get('pageSize'),50,100);
  const page = integerParam(params.get('page'),1,Math.floor(Number.MAX_SAFE_INTEGER/pageSize));
  const now = Date.now(), windows = ['publishedWithin','createdWithin','modifiedWithin'].map(key=>since(params.get(key),now));
  const indexing = params.get('indexing') ?? 'all';
  if (!['all','yes','no'].includes(indexing)) throw new HttpError(400,'Filtro de indexación no válido.');
  const prefix = 'entry/'+collection+'/', lower = prefix+(entryId ?? ''), upper = entryId ? lower : 'entry/'+collection+'0';
  const within = (key: string) => `${key}>=?5 AND ${key}${entryId ? '<=' : '<'}?6`;
  const sorted = sort==='name' || sort==='slug' ? foldSpanish(sort) : sort;
  const orderBy = `${sorted} ${direction} NULLS LAST,key ASC`;
  await ensureCmsLiveIndex(env,site,environment,domain,undefined,{actor:actor.id,publishing:false});
  if (!canPublish(role)) await ensureCmsRecordHistory(env,site,actor.id,0,4);
  const query = `WITH
    eligible AS MATERIALIZED (SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?4 AND role IN (${readers})
      AND (?3='' OR (${configured} AND NOT EXISTS(SELECT 1 FROM live_releases l
        JOIN releases r ON r.id=l.release_id AND r.state='ready' JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link
        LEFT JOIN cms_live_indexes i ON i.site_id=l.site_id AND i.env=l.env AND i.domain=l.domain
        WHERE l.site_id=?1 AND l.env=?2 AND l.domain=?3 AND i.release_id IS NOT r.id)))),
    unknown_history AS (SELECT max(created) AS at FROM cms_unscanned_publications WHERE site_id=?1),
    publishing AS MATERIALIZED (SELECT key FROM cms_inflight_records WHERE site_id=?1),
    indexable AS (SELECT coalesce(json_extract(settings.value,'$.seo.allowIndexing'),${Number(defaultSiteSeo.allowIndexing)})=1
      AND (?2!='preview' OR coalesce(json_extract(settings.value,'$.seo.indexStaging'),${Number(defaultSiteSeo.indexStaging)})=1)
      AND EXISTS(SELECT 1 FROM resources ordered,json_each(ordered.value) id JOIN resources p ON p.site_id=?1 AND p.key='page/'||id.value
        WHERE ordered.site_id=?1 AND ordered.key='pages' AND p.value IS NOT NULL
        AND json_extract(p.value,'$.frames[0].component.formaPage.collectionId')=?11
        AND coalesce(json_extract(p.value,'$.frames[0].component.formaPage.kind'),'') NOT IN ('template','not-found')
        AND coalesce(json_extract(p.value,'$.frames[0].component.formaPage.noIndex'),0)=0) AS allowed
      FROM (SELECT 1) LEFT JOIN resources settings ON settings.site_id=?1 AND settings.key='settings'),
    queued AS MATERIALIZED (SELECT key,token FROM cms_publication_queue
      WHERE site_id=?1 AND env=?2 AND domain=?3 AND ?3!='' AND ${within('key')}),
    live AS MATERIALIZED (SELECT e.key,e.published_at,e.matches_draft,
      CASE WHEN coalesce(m.present,0)=0 THEN json_extract(e.value,'$.slug') END AS slug,
      CASE WHEN coalesce(m.present,0)=0 AND e.title_key IS NOT NULL
        THEN nullif(json_extract(e.value,'$.values.'||json_quote(e.title_key)),'') END AS title
      FROM cms_current_live_entries e LEFT JOIN cms_entry_metadata m ON m.site_id=e.site_id AND m.key=e.key
      WHERE e.site_id=?1 AND e.env=?2 AND e.domain=?3 AND ?3!='' AND ${within('e.key')}),
    keys AS (SELECT key FROM cms_entry_metadata WHERE site_id=?1 AND present=1 AND ${within('key')}
      UNION SELECT key FROM live UNION SELECT key FROM queued),
    records AS (SELECT k.key,substr(k.key,instr(substr(k.key,7),'/')+7) AS id,
      coalesce(l.title,l.slug,m.title,m.slug,k.key) AS name,coalesce(l.slug,m.slug,'') AS slug,
      coalesce(m.revision,(SELECT rev FROM resources r WHERE r.site_id=?1 AND r.key=k.key),0) AS revision,
      coalesce(m.present,0)=0 AS removed,q.token IS NOT NULL AS queued,q.token AS queueToken,
      coalesce(m.present AND m.archived,0) AS archived,coalesce(m.present AND m.no_index,0) AS noIndex,
      (EXISTS(SELECT 1 FROM cms_published_records p WHERE p.site_id=?1 AND p.key=k.key)
        OR EXISTS(SELECT 1 FROM cms_publication_queue any_q WHERE any_q.site_id=?1 AND any_q.key=k.key)
        OR k.key IN (SELECT key FROM publishing)
        OR coalesce(coalesce(m.created_at,0)<=(SELECT at FROM unknown_history),0)
        OR EXISTS(SELECT 1 FROM cms_archived_destinations d WHERE d.site_id=?1 AND d.key=k.key)) AS requiresPublisher,
      m.created_at AS createdAt,m.modified_at AS modifiedAt,l.published_at AS publishedAt,
      CASE WHEN m.present AND m.archived THEN 'archived' WHEN q.token IS NOT NULL THEN 'queued' WHEN coalesce(m.present,0)=0 THEN 'removed'
        WHEN l.key IS NULL THEN 'draft' WHEN l.matches_draft THEN 'published' ELSE 'changed' END AS status
      FROM keys k LEFT JOIN cms_entry_metadata m ON m.site_id=?1 AND m.key=k.key
      LEFT JOIN live l ON l.key=k.key LEFT JOIN queued q ON q.key=k.key),
    matches AS MATERIALIZED (SELECT * FROM records WHERE NOT EXISTS(
      SELECT 1 FROM cms_deleted_records d WHERE d.site_id=?1 AND d.key=records.key) AND (?7='all' OR status=?7)
      AND (?8='' OR instr(${foldSpanish("name||' '||slug")},?8)>0)
      AND (?12 IS NULL OR publishedAt>=?12) AND (?13 IS NULL OR createdAt>=?13)
      AND (?14 IS NULL OR modifiedAt>=?14)
      AND (?15 IS NULL OR ((removed=0) AND archived=0 AND noIndex=0 AND (SELECT allowed FROM indexable))=?15)),
    totals AS (SELECT count(*) AS total FROM matches),
    page AS (SELECT * FROM matches ORDER BY ${orderBy} LIMIT ?9
      OFFSET (SELECT min(?10,CAST(max(total-1,0)/?9 AS INTEGER)*?9) FROM totals))
    SELECT totals.total,page.*,(totals.total>0 OR
      EXISTS(SELECT 1 FROM resources WHERE site_id=?1 AND key='schema/'||?11 AND value IS NOT NULL) OR
      EXISTS(SELECT 1 FROM cms_entry_metadata WHERE site_id=?1 AND present=1 AND key>='entry/'||?11||'/' AND key<'entry/'||?11||'0') OR
      EXISTS(SELECT 1 FROM cms_current_live_entries WHERE site_id=?1 AND env=?2 AND domain=?3 AND ?3!=''
        AND key>='entry/'||?11||'/' AND key<'entry/'||?11||'0') OR
      EXISTS(SELECT 1 FROM cms_publication_queue WHERE site_id=?1 AND env=?2 AND domain=?3 AND ?3!=''
        AND key>='entry/'||?11||'/' AND key<'entry/'||?11||'0')) AS knownCollection
    FROM totals LEFT JOIN page ON 1 WHERE EXISTS(SELECT 1 FROM eligible)
    ORDER BY ${orderBy}`;
  const folded = search.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const result = await env.DB.prepare(query).bind(site,environment,domain,actor.id,lower,upper,status,folded,pageSize,(page-1)*pageSize,
    collection,...windows,indexing==='all' ? null : Number(indexing==='yes'))
    .all<CmsRecordRow & {total:number;knownCollection:number}>();
  if (!result.results.length) {
    await roleFor(env.DB,actor.id,site,canManageContent);
    throw new HttpError(409,'Cambió el dominio o su publicación. Actualiza los destinos.');
  }
  if (!result.results[0].knownCollection) throw new HttpError(404,'Colección no disponible.');
  const total = result.results[0].total;
  const items = result.results.filter(row=>row.key!==null).map(({total: _total, knownCollection: _knownCollection, ...row})=>({
    ...row,removed:Boolean(row.removed),queued:Boolean(row.queued),archived:Boolean(row.archived),noIndex:Boolean(row.noIndex),
    requiresPublisher:Boolean(row.requiresPublisher),
  }));
  return json({items,total,page:Math.min(page,Math.max(1,Math.ceil(total/pageSize))),pageSize} satisfies CmsRecordsPage);
}
