import type { DocumentMap } from '../shared/documents';
import { isAutomaticPreview, type Environment } from '../shared/publishTypes';
import { digest, type Env } from './types';
import { hostingFor, managedLink, serviceApi } from './vercel';
import { processJob } from './releases';

interface Task {
  id: string; site_id: string; env: Environment; domain: string; project_id: string;
  keys: string; release_id: string | null; attempts: number;
}
const running = "('queued','building','sending','pending','unknown')";

// Redaction jobs can only remove records from the currently live version. They never read editor drafts.
function redact(manifest: DocumentMap, keys: string[]) {
  const result = { ...manifest }, collections = new Set<string>();
  for (const key of keys) {
    delete result[key];
    collections.add(key.split('/')[1]);
  }
  for (const cid of collections) {
    const order = 'entries/' + cid;
    if (result[order]) result[order] = JSON.stringify((JSON.parse(result[order]) as string[])
      .filter(id => Object.hasOwn(result,'entry/' + cid + '/' + id)));
  }
  return result;
}

async function runWithdrawal(env: Env, id: string) {
  const db = env.DB, lease = crypto.randomUUID(), now = Date.now();
  const task = await db.prepare(`UPDATE cms_record_withdrawals SET lease=?2,lease_until=?3
    WHERE id=?1 AND state IN ('pending','submitted') AND next_attempt<=?4 AND lease_until<=?4 RETURNING *`)
    .bind(id,lease,now + 180_000,now).first<Task>();
  if (!task) return;
  const site = task.site_id, target = task.env, host = task.domain;
  const finish = () => db.prepare("UPDATE cms_record_withdrawals SET state='complete',last_error=NULL WHERE id=? AND lease=?")
    .bind(id,lease).run();
  const delay = (message: string | null, ms: number) => db.prepare('UPDATE cms_record_withdrawals SET next_attempt=?,last_error=? WHERE id=? AND lease=?')
    .bind(Date.now()+ms,message,id,lease).run();
  async function follow(releaseId: string) {
    await processJob(env,releaseId);
    const state = await db.prepare('SELECT state FROM releases WHERE id=? AND cms_withdrawal_id=?').bind(releaseId,id).first<string>('state');
    if (state === 'ready') { await finish(); return; }
    if (state === 'failed' || state === 'reassigned' || !state) {
      await db.prepare(`UPDATE cms_record_withdrawals SET state='pending',release_id=NULL,attempts=attempts+1,next_attempt=?,
        last_error='La retirada se reintentará.' WHERE id=? AND lease=?`)
        .bind(Date.now()+Math.min(300_000,5000*2**Math.min(task!.attempts,6)),id,lease).run();
    } else await delay(null,3000);
  }
  try {
    if (task.release_id) { await follow(task.release_id); return; }
    const row = await hostingFor(env,site), link = managedLink(row);
    if (!row || row.state === 'deleting' || (row.project_id && row.project_id !== task.project_id)) { await finish(); return; }
    if (!link) { await delay('Esperando al alojamiento del sitio.',10_000); return; }
    const busy = await db.prepare('SELECT id FROM releases WHERE site_id=? AND env=? AND state IN '+running+' LIMIT 1')
      .bind(site,target).first<string>('id');
    if (busy) { await processJob(env,busy); await delay(null,3000); return; }
    const live = await db.prepare(`SELECT r.id,r.request_key,r.remote_id,r.host,r.created FROM live_releases l JOIN releases r ON r.id=l.release_id
      WHERE l.site_id=? AND l.env=? AND l.domain=? AND r.link=? AND r.state='ready'`)
      .bind(site,target,host,link.projectId).first<{id:string;request_key:string|null;remote_id:string|null;host:string|null;created:number}>();
    if (!live) { await finish(); return; }
    const file = await env.FILES.get('releases/'+site+'/'+(live.request_key ?? live.id)+'/manifest.json');
    if (!file) throw new Error('missing-manifest');
    const base = await file.json<DocumentMap>();
    const keys = (JSON.parse(task.keys) as string[]).filter(key => Object.hasOwn(base,key));
    if (!keys.length) { await finish(); return; }
    const api = serviceApi(env,row), project = await api.validate(link,false);
    const automatic = isAutomaticPreview(target,host);
    const stillLive = live.remote_id && (automatic
      ? !!live.host && (await api.generatedPreviewHost(link,live.remote_id,live.request_key ?? live.id,live.created)) === live.host
      : (await api.alias(link,host))?.deploymentId === live.remote_id);
    if (!stillLive) {
      // Another deployment already serves this address. Never claim an externally reassigned alias.
      await db.batch([
        db.prepare(`DELETE FROM live_releases WHERE site_id=?1 AND env=?2 AND domain=?3 AND release_id=?4
          AND NOT EXISTS(SELECT 1 FROM releases WHERE site_id=?1 AND env=?2 AND state IN ${running})
          AND EXISTS(SELECT 1 FROM cms_record_withdrawals WHERE id=?5 AND lease=?6)`).bind(site,target,host,live.id,id,lease),
        db.prepare(`UPDATE cms_record_withdrawals SET state='complete',last_error=NULL WHERE id=?1 AND lease=?2
          AND NOT EXISTS(SELECT 1 FROM live_releases WHERE site_id=?3 AND env=?4 AND domain=?5 AND release_id=?6)`)
          .bind(id,lease,site,target,host,live.id),
      ]);
      return;
    }
    if (!automatic) await api.validateDomain({...link,domain:host},target,project);
    const releaseId = await digest(JSON.stringify(['cms-withdrawal',id,live.id,task.attempts]));
    const objectKey = 'releases/'+site+'/'+releaseId+'/manifest.json';
    await env.FILES.put(objectKey,JSON.stringify(redact(base,keys)),{onlyIf:{etagDoesNotMatch:'*'},customMetadata:{publicationDomain:host}});
    const [,submitted] = await db.batch([
      db.prepare(`INSERT INTO releases(id,site_id,actor,env,link,revision,state,created,updated,target_domain,previous_deployment_id,cms_queue_receipts,cms_withdrawal_id,cms_index_selection)
        SELECT ?1,w.site_id,u.id,w.env,w.project_id,s.seq,'queued',?2,?2,w.domain,?3,'[]',w.id,?7
        FROM cms_record_withdrawals w JOIN sites s ON s.id=w.site_id LEFT JOIN user u ON u.id=w.actor
        JOIN managed_hosting h ON h.site_id=w.site_id AND h.project_id=w.project_id AND h.state='ready'
        JOIN live_releases l ON l.site_id=w.site_id AND l.env=w.env AND l.domain=w.domain AND l.release_id=?4
        WHERE w.id=?5 AND w.lease=?6 AND w.state='pending' AND w.lease_until>?2 ON CONFLICT DO NOTHING`)
        .bind(releaseId,Date.now(),live.remote_id,live.id,id,lease,JSON.stringify({base:live.id,keys})),
      db.prepare(`UPDATE cms_record_withdrawals SET state='submitted',release_id=?1,last_error=NULL
        WHERE id=?2 AND lease=?3 AND EXISTS(SELECT 1 FROM releases WHERE id=?1 AND cms_withdrawal_id=?2)`)
        .bind(releaseId,id,lease),
    ]);
    if (submitted.meta.changes) await follow(releaseId);
    else await delay(null,3000);
  } catch {
    await delay('No se pudo confirmar la retirada. Forma volverá a intentarlo.',30_000);
  } finally {
    await db.prepare('UPDATE cms_record_withdrawals SET lease=NULL,lease_until=0 WHERE id=? AND lease=?').bind(id,lease).run();
  }
}

export async function processCmsWithdrawals(env: Env, site?: string) {
  if (!env.VERCEL_TOKEN) return;
  const now = Date.now();
  const rows = await env.DB.prepare(`SELECT id FROM cms_record_withdrawals WHERE state IN ('pending','submitted')
    AND next_attempt<=?1 AND lease_until<=?1 ${site ? 'AND site_id=?2' : ''} ORDER BY next_attempt,created_at,id LIMIT 8`)
    .bind(now,...(site ? [site] : [])).all<{id:string}>();
  for (const task of rows.results) await runWithdrawal(env,task.id);
}
