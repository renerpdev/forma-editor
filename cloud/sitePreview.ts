import { assemble, type DocumentMap } from '../shared/documents';
import { previewEntryLimit, type SitePreviewBatch } from '../shared/sitePreview';
import { HttpError, json } from './types';

const batchSize = 3;
const access = 'EXISTS (SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?2)';

// Read a few candidate pages at a time. Card requests never download the asset
// library, comments or an entire CMS collection, and never enqueue editor sync.
export async function sitePreview(req: Request, db: D1Database, site: string, actor: string) {
  const params = new URL(req.url).searchParams;
  const offset = Number(params.get('offset') ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new HttpError(400, 'Página de vista previa no válida.');
  const headQuery = db.prepare(`SELECT name,seq FROM sites WHERE id=?1 AND ${access}`).bind(site, actor);
  if (offset === 0 && params.has('known')) {
    const head = await headQuery.first<{ seq: number }>();
    if (!head) throw new HttpError(404, 'Sitio no disponible.');
    if (String(head.seq) === params.get('known')) return json({ seq: head.seq, unchanged: true });
  }
  const [head, pages, resources] = await db.batch([
    headQuery,
    db.prepare(`SELECT item.value AS id,p.value,count(*) OVER() AS total
      FROM resources list JOIN json_each(list.value) item
      JOIN resources p ON p.site_id=list.site_id AND p.key='page/'||item.value AND p.value IS NOT NULL
      WHERE list.site_id=?1 AND list.key='pages' AND ${access}
        AND coalesce(json_extract(p.value,'$.frames[0].component.formaPage.kind'),'')<>'template'
      ORDER BY CASE
        WHEN json_extract(p.value,'$.frames[0].component.formaPage.kind')='not-found' THEN 3
        WHEN json_extract(p.value,'$.frames[0].component.formaPage.collectionId') IS NOT NULL THEN 2
        WHEN json_extract(p.value,'$.frames[0].component.formaPage.path')='/' THEN 0 ELSE 1 END,
        CAST(item.key AS INTEGER) LIMIT ?3 OFFSET ?4`).bind(site, actor, batchSize, offset),
    db.prepare(`WITH sample AS (
        SELECT 'entry/'||substr(list.key,9)||'/'||item.value AS key
        FROM resources list JOIN json_each(list.value) item
        WHERE list.site_id=?1 AND list.key GLOB 'entries/*' AND item.key<?3
      ) SELECT r.key, CASE WHEN r.key='settings' THEN json_remove(r.value,'$.seo') WHEN r.key GLOB 'entries/*' THEN
        (SELECT json_group_array(value) FROM (SELECT value FROM json_each(r.value) LIMIT ?3))
        ELSE r.value END AS value
      FROM resources r WHERE r.site_id=?1 AND r.value IS NOT NULL AND ${access} AND
        (r.key IN ('settings','collections','design/site','design/styles','design/symbols','design/dataSources','design/selectors')
         OR r.key GLOB 'schema/*' OR r.key GLOB 'entries/*' OR r.key IN (SELECT key FROM sample))`)
      .bind(site, actor, previewEntryLimit),
  ]);
  const row = head.results[0] as { name: string; seq: number } | undefined;
  if (!row) throw new HttpError(404, 'Sitio no disponible.');
  const selected = pages.results as { id: string; value: string; total: number }[];
  const result: SitePreviewBatch = { seq: row.seq, snapshot: null, next: null };
  if (selected.length) {
    const map: DocumentMap = Object.fromEntries((resources.results as { key: string; value: string }[]).map(r => [r.key, r.value]));
    map.settings = JSON.stringify({ name: row.name, domain: '', hosting: 'static', ...JSON.parse(map.settings ?? '{}') });
    map.pages = JSON.stringify(selected.map(page => page.id));
    for (const page of selected) map['page/' + page.id] = page.value;
    result.snapshot = assemble(map);
    const next = offset + selected.length;
    if (next < selected[0].total) result.next = next;
  }
  return json(result);
}
