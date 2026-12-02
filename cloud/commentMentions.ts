import { commentLink, validMentions, type CommentContent, type MentionPerson } from '../shared/commentMentions';
import type { Edit, Resource } from '../shared/documents';
import { canComment, roleIds } from '../shared/roles';
import { sendMail } from './auth';
import { json, roleFor, sqlRoles, type Actor, type Env } from './types';

const commentRoles = sqlRoles(roleIds.filter(canComment));
const people = `FROM site_access a JOIN user u ON u.id=a.user_id
  LEFT JOIN account_profiles p ON p.user_id=u.id
  WHERE a.site_id=?1 AND a.role IN (${commentRoles}) AND u.emailVerified=1
  AND NOT EXISTS (SELECT 1 FROM account_deletions d WHERE d.user_id=u.id AND d.state='processing')`;

export async function mentionCandidates(db: D1Database, actor: string, site: string, search: string) {
  await roleFor(db,actor,site,canComment);
  const rows = await db.prepare(`SELECT u.id,u.name,p.username ${people}
    AND (instr(lower(u.name),lower(?2))>0 OR instr(lower(coalesce(p.username,'')),lower(?2))>0 OR ?2='')
    ORDER BY u.name COLLATE NOCASE,u.id LIMIT 20`).bind(site, search.trim()).all<MentionPerson>();
  return json({ people: rows.results });
}

// Run after conflict/ownership checks and include the returned statement in the content transaction.
export async function queueCommentMentions(db: D1Database, site: string, actor: Actor, edits: Edit[], current: Map<string,Resource>) {
  const messages: { edit: Edit; message: CommentContent; previous: Set<string> }[] = [];
  const requested = new Set<string>();
  for (const edit of edits) {
    if (!edit.key.startsWith('message/') || !edit.value) continue;
    const message: CommentContent = JSON.parse(edit.value);
    if (!message.mentions?.length) continue;
    const old = current.get(edit.key)?.value;
    const prior: CommentContent | undefined = old ? JSON.parse(old) : undefined;
    const previous = new Set(prior && validMentions(prior.text,prior.mentions) ? prior.mentions?.map(m=>m.userId) : []);
    for (const m of message.mentions) if (!previous.has(m.userId)) requested.add(m.userId);
    messages.push({ edit, message, previous });
  }
  if (!requested.size) return;
  const rows = await db.prepare(`SELECT u.id ${people} AND u.id IN (SELECT value FROM json_each(?2))`)
    .bind(site,JSON.stringify([...requested])).all<{id:string}>();
  const eligible = new Set(rows.results.map(row=>row.id));
  const notifications: { key: string; page: string; recipients: string[] }[] = [];
  for (const { edit, message, previous } of messages) {
    // A collaborator can lose access while another person's draft is offline. Keep the text.
    const kept = message.mentions!.filter(m=>previous.has(m.userId) || eligible.has(m.userId));
    if (kept.length) message.mentions = kept;
    else delete message.mentions;
    edit.value = JSON.stringify(message);
    const recipients = [...new Set(kept.map(m=>m.userId))].filter(id=>!previous.has(id));
    if (recipients.length) notifications.push({ key:edit.key, page:edit.key.split('/')[1], recipients });
  }
  if (!notifications.length) return;
  return db.prepare(`INSERT INTO comment_mention_notifications(site_id,message_key,recipient_id,sender_name,site_name,page_name,due_at)
    SELECT s.id,n.value->>'key',a.user_id,?3,s.name,coalesce(pg.value->>'$.frames[0].component.formaPage.name',pg.value->>'name',n.value->>'page'),?4
    FROM json_each(?2) n JOIN json_each(n.value,'$.recipients') recipient JOIN sites s ON s.id=?1
    JOIN site_access a ON a.site_id=s.id AND a.user_id=recipient.value AND a.role IN (${commentRoles})
    LEFT JOIN resources pg ON pg.site_id=s.id AND pg.key='page/'||(n.value->>'page')
    WHERE true ON CONFLICT(site_id,message_key,recipient_id) DO NOTHING`)
    .bind(site,JSON.stringify(notifications),actor.name,Date.now());
}

interface Notice {
  id: number; site_id: string; message_key: string; recipient_id: string; sender_name: string;
  site_name: string; page_name: string; delivery_key: string; attempts: number;
}
async function deliver(env: Env, id: number) {
  const db = env.DB, lease = crypto.randomUUID(), now = Date.now();
  const notice = await db.prepare(`UPDATE comment_mention_notifications SET lease=?2,due_at=?3,attempts=attempts+1
    WHERE id=?1 AND due_at<=?4 RETURNING *`).bind(id,lease,now+90000,now).first<Notice>();
  if (!notice) return;
  const [,pageId,threadId,messageId] = notice.message_key.split('/');
  const retry = () => db.prepare('UPDATE comment_mention_notifications SET due_at=?,lease=NULL WHERE id=? AND lease=?')
    .bind(Date.now()+Math.min(3600000,30000*2**Math.min(7,notice.attempts-1)),id,lease).run();
  try {
    const recipient = await db.prepare(`SELECT recipient.email,
      coalesce(p.value->>'$.frames[0].component.formaPage.name',p.value->>'name',?6) AS page_name, CASE
      WHEN (p.rev IS NOT NULL AND p.value IS NULL) OR (t.rev IS NOT NULL AND t.value IS NULL) THEN 'deleted'
      WHEN p.rev IS NULL OR t.rev IS NULL THEN 'waiting' ELSE 'ready' END AS location
      FROM (SELECT u.email ${people} AND u.id=?2) recipient
      JOIN resources msg ON msg.site_id=?1 AND msg.key=?3
      LEFT JOIN resources t ON t.site_id=?1 AND t.key=?4 LEFT JOIN resources p ON p.site_id=?1 AND p.key=?5
      WHERE EXISTS (SELECT 1 FROM json_each(msg.value,'$.mentions') m WHERE m.value->>'userId'=?2)`)
      .bind(notice.site_id,notice.recipient_id,notice.message_key,'thread/'+pageId+'/'+threadId,'page/'+pageId,notice.page_name)
      .first<{email:string;page_name:string;location:'deleted'|'waiting'|'ready'}>();
    // A large offline snapshot can upload the parent in a separate sync batch.
    if (recipient?.location==='waiting') { await retry(); return; }
    if (recipient?.location==='ready') {
      await sendMail(env,recipient.email,'Te mencionaron en Forma',new URL('/'+commentLink(notice.site_id,{pageId,threadId,messageId}),env.APP_ORIGIN).href,{
        description: `${notice.sender_name} te mencionó en un comentario de la página «${recipient.page_name}» del sitio «${notice.site_name}».`,
        action:'Abrir conversación', deliveryKey:'comment-mention/'+notice.delivery_key,
      });
    }
    await db.prepare('UPDATE comment_mention_notifications SET due_at=NULL,lease=NULL WHERE id=? AND lease=?').bind(id,lease).run();
  } catch {
    await retry();
    console.warn('forma_comment_mention_retry', { attempt: notice.attempts });
  }
}

export async function deliverCommentMentions(env: Env, site?: string) {
  const rows = await env.DB.prepare(`SELECT id FROM comment_mention_notifications WHERE due_at<=?1
    ${site ? 'AND site_id=?2' : ''} ORDER BY due_at,id LIMIT 16`).bind(Date.now(),...(site ? [site] : [])).all<{id:number}>();
  for (let i=0;i<rows.results.length;i+=4) await Promise.all(rows.results.slice(i,i+4).map(row=>deliver(env,row.id)));
}
