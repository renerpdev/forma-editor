import { publicationHost } from '../shared/publishTypes';
import { canManageSiteSettings, roleIds } from '../shared/roles';
import type { SiteFormSubmission, SiteFormSubmissionPage } from '../shared/siteIntegrations';
import { authorizedFormNotification, formNotificationPayload } from './formNotification';
import { publicFormReceiverOrigin } from './publishedSiteApps';
import { sessionStore } from './sessionStore';
import { readFormIntegrationRuntime, readFormReception } from './siteIntegrations';
import { bytes, digest, HttpError, json, roleFor, sqlRoles, validId, type Actor, type Env } from './types';
import { isVercelProjectId } from './vercelApi';

type Integration = Awaited<ReturnType<typeof readFormIntegrationRuntime>>;
type Fields = SiteFormSubmission['fields'];
interface Source {
  host: string;
  account_id: string;
  team_id: string;
  project_id: string;
}
interface Submission {
  requestId: string;
  formName: string;
  pagePath: string;
  fields: Fields;
  captchaToken?: string;
}
interface Delivery {
  id: string;
  site_id: string;
  source_host: string;
  source_project: string;
  source_account: string;
  source_team: string;
  attempts: number;
  first_attempt_at: number;
  delivery_payload: string;
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const control = /[\x00-\x1f\x7f]/;
const fieldControl = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const reservedFields = new Set(['__proto__','constructor','prototype','g-recaptcha-response','cf-turnstile-response','captchatoken']);
const managerRoles = sqlRoles(roleIds.filter(canManageSiteSettings));
const originColumns = 'SELECT host,project_id,account_id,team_id FROM form_publication_origins WHERE site_id=?1 AND host=?2';
const sameHosting = ' AND project_id=?3 AND account_id=?4 AND team_id=?5';
const isObject = (value: unknown): value is Record<string,unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const invalidInput = () => new HttpError(400,'Revisa los datos del formulario.');
const unavailable = () => new HttpError(503,'El servicio de formularios no está disponible en este momento.');
const invalidProof = () => new HttpError(422,'Vuelve a completar la verificación del formulario.');

function parseSubmission(value: unknown): Submission {
  if (!isObject(value) || typeof value.requestId !== 'string' || !uuid.test(value.requestId) ||
      typeof value.formName !== 'string' || !value.formName.trim() || value.formName.length > 120 || control.test(value.formName) ||
      typeof value.pagePath !== 'string' || value.pagePath.length > 1024 || !value.pagePath.startsWith('/') ||
      value.pagePath.startsWith('//') || /[?#\\]/.test(value.pagePath) || control.test(value.pagePath) || !isObject(value.fields))
    throw invalidInput();
  if (value.captchaToken !== undefined && (typeof value.captchaToken !== 'string' || value.captchaToken.length > 8192))
    throw invalidInput();
  const entries = Object.entries(value.fields);
  if (!entries.length || entries.length > 50) throw invalidInput();
  const fields: Fields = Object.create(null);
  const validValue = (item: unknown): item is string => typeof item === 'string' && item.length <= 4096 && !fieldControl.test(item);
  for (const [name,field] of entries) {
    if (!name.trim() || name.length > 120 || control.test(name) || reservedFields.has(name.toLowerCase())) throw invalidInput();
    if (validValue(field)) fields[name] = field;
    else if (Array.isArray(field) && field.length <= 20 && field.every(validValue)) fields[name] = field;
    else throw invalidInput();
  }
  return {requestId:value.requestId.toLowerCase(),formName:value.formName.trim(),pagePath:value.pagePath,fields,captchaToken:value.captchaToken};
}

function allowedHost(req: Request, env: Env) {
  const receiver = new URL(req.url).origin;
  if (receiver !== new URL(env.APP_ORIGIN).origin && receiver !== publicFormReceiverOrigin(env)) return '';
  const origin = req.headers.get('Origin');
  if (!origin?.startsWith('https://')) return '';
  const host = publicationHost(origin.slice(8));
  return host && origin === 'https://' + host ? host : '';
}

function publicResponse(response: Response, origin?: string) {
  response.headers.set('Vary','Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
  response.headers.set('Cache-Control','no-store');
  if (origin) response.headers.set('Access-Control-Allow-Origin',origin);
  return response;
}

async function submissionQuota(env: Env, site: string, ip: string) {
  // Cloudflare supplies CF-Connecting-IP at the edge. Missing addresses share a
  // bucket. Check the individual bucket first so a single client cannot exhaust the site allowance.
  const store = sessionStore(env);
  const client = 'form-client:' + site + ':' + env.BETTER_AUTH_SECRET + ':' + (ip || 'unknown');
  if (await store.increment(client,60) > 12 || await store.increment('form-site:' + site,60) > 120)
    throw new HttpError(429,'Hay demasiados envíos. Espera un minuto y vuelve a intentarlo.');
}

async function boundedJson(input: Request | Response, max = 16_384) {
  const raw = await bytes(input,max);
  const value: unknown = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  return isObject(value) ? value : null;
}

async function verifyCaptcha(runtime: Integration, token: string | undefined, site: string, host: string, ip: string) {
  const provider = runtime.forms.captcha;
  if (provider === 'none') return null;
  if (!runtime.captcha || runtime.captcha.provider !== provider) throw unavailable();
  if (!token || (provider === 'turnstile' && token.length > 2048)) throw invalidProof();
  const turnstile = provider === 'turnstile';
  const url = turnstile ? 'https://challenges.cloudflare.com/turnstile/v0/siteverify' : 'https://www.google.com/recaptcha/api/siteverify';
  const data = new URLSearchParams({secret:runtime.captcha.secret,response:token});
  if (ip) data.set('remoteip',ip);
  let proof: Record<string,unknown> | null;
  try {
    const response = await fetch(url,{ method:'POST', body:data, redirect:'error', signal:AbortSignal.timeout(8000) });
    if (!response.ok) throw unavailable();
    proof = await boundedJson(response);
  } catch {
    throw unavailable();
  }
  if (!proof || typeof proof.success !== 'boolean') throw unavailable();
  const codes = proof['error-codes'];
  if (Array.isArray(codes) && codes.some(code => ['internal-error','invalid-input-secret','missing-input-secret'].includes(code)))
    throw unavailable();
  if (!proof.success || publicationHost(proof.hostname) !== host || (turnstile ? proof.action !== 'forma_submit' : 'score' in proof))
    throw invalidProof();
  // Preserve proof uniqueness across parallel requests even when a verifier accepts a replay.
  return digest(JSON.stringify([site,provider,token]));
}

async function acceptSubmission(req: Request, env: Env, site: string, source: Source, ctx: ExecutionContext) {
  const db = env.DB, ip = (req.headers.get('CF-Connecting-IP') ?? '').slice(0,64);
  await submissionQuota(env,site,ip);
  const runtime = await readFormReception(env,site);
  if (!runtime.forms.enabled) throw new HttpError(403,'La recepción de formularios está desactivada.');
  if (req.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase() !== 'application/json')
    throw new HttpError(415,'Se esperaba un formulario en JSON.');
  let input: Submission;
  try {
    input = parseSubmission(await boundedJson(req,65_536));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw invalidInput();
  }
  const keys = Object.keys(input.fields).sort();
  const hash = await digest(JSON.stringify([source.host,source.project_id,source.account_id,source.team_id,input.formName,input.pagePath,
    keys.map(key => [key,input.fields[key]])]));
  const existing = async () => {
    const prior = await db.prepare('SELECT request_hash FROM form_submissions WHERE site_id=? AND request_id=?')
      .bind(site,input.requestId).first<string>('request_hash');
    if (prior && prior !== hash) throw new HttpError(409,'Ese identificador ya se usó para otro envío.');
    return prior !== null;
  };
  if (await existing()) return;
  let proof: string | null;
  try {
    proof = await verifyCaptcha(runtime,input.captchaToken,site,source.host,ip);
  } catch (error) {
    if (await existing()) return;
    throw error;
  }
  const id = crypto.randomUUID();
  const payload = formNotificationPayload(runtime.forms, runtime.resend?.sender, {
    siteName: runtime.siteName, formName: input.formName, fields: input.fields,
    dashboardUrl: new URL(env.APP_ORIGIN).origin + '/#/sitios/' + encodeURIComponent(site) + '/ajustes/formularios',
  });
  const deliveryStatus = payload ? 'pending' : runtime.forms.delivery === 'resend' ? 'failed' : 'stored';
  const saved = await db.prepare(`INSERT INTO form_submissions(id,site_id,request_id,request_hash,proof_hash,form_name,page_path,fields,created_at,
    source_host,source_project,source_account,source_team,delivery_status,delivery_payload)
    SELECT ?6,o.site_id,?7,?8,?9,?10,?11,?12,?13,o.host,o.project_id,o.account_id,o.team_id,?14,?15
    FROM form_publication_origins o JOIN site_integrations i ON i.site_id=o.site_id
    WHERE o.site_id=?1 AND o.host=?2 AND o.project_id=?3 AND o.account_id=?4 AND o.team_id=?5
      AND i.revision=?16 AND json_extract(i.forms,'$.enabled')=1
    LIMIT 1 ON CONFLICT DO NOTHING`)
    .bind(site,source.host,source.project_id,source.account_id,source.team_id,id,input.requestId,hash,proof,input.formName,
      input.pagePath,JSON.stringify(input.fields),Date.now(),deliveryStatus,payload,runtime.revision).run();
  if (saved.meta.changes) {
    if (payload) ctx.waitUntil(deliverForm(env,id));
    return;
  }
  if (await existing()) return;
  if (proof && await db.prepare('SELECT 1 FROM form_submissions WHERE site_id=? AND proof_hash=?').bind(site,proof).first())
    throw invalidProof();
  throw new HttpError(409,'La publicación o la configuración cambió. Vuelve a cargar la página.');
}

export async function publicSiteFormRoute(req: Request, env: Env, site: string, ctx: ExecutionContext) {
  let origin: string | undefined;
  try {
    const host = allowedHost(req,env);
    const source = host && validId(site) ? await env.DB.prepare(originColumns).bind(site,host).first<Source>() : null;
    if (!source || !isVercelProjectId(source.project_id)) throw new HttpError(403,'Origen de formulario no autorizado.');
    origin = 'https://' + host;
    if (req.headers.has('Cookie') || req.headers.has('Authorization')) throw new HttpError(403,'Envía el formulario sin credenciales.');
    if (req.method === 'OPTIONS') {
      const method = req.headers.get('Access-Control-Request-Method');
      const headers = req.headers.get('Access-Control-Request-Headers')?.split(',').map(h => h.trim().toLowerCase()) ?? [];
      if ((method && method !== 'POST') || headers.some(h => h !== 'content-type')) throw new HttpError(403,'Solicitud de origen no autorizada.');
      return publicResponse(new Response(null,{status:204,headers:{
        'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'300',
      }}),origin);
    }
    if (req.method !== 'POST') throw new HttpError(405,'Método no admitido.');
    await acceptSubmission(req,env,site,source,ctx);
    return publicResponse(json({ok:true}),origin);
  } catch (error) {
    const safe = error instanceof HttpError ? error : unavailable();
    const response = publicResponse(json({message:safe.message},safe.status),origin);
    if (safe.status === 429) response.headers.set('Retry-After','60');
    return response;
  }
}

export async function siteFormSubmissionsRoute(req: Request, env: Env, actor: Actor, site: string) {
  if (req.method !== 'GET') throw new HttpError(405,'Método no admitido.');
  await roleFor(env.DB,actor.id,site,canManageSiteSettings);
  const query = new URL(req.url).searchParams;
  const limit = Number(query.get('limit') ?? 25), cursor = query.get('cursor'), form = query.get('form');
  const page = cursor?.match(/^(\d{1,16})\.([\da-f-]{36})$/i);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 ||
    (cursor !== null && (!page || !Number.isSafeInteger(Number(page[1])) || !uuid.test(page[2]))))
    throw new HttpError(400,'Página de envíos no válida.');
  if (form !== null && (!form.trim() || form.length > 120 || control.test(form)))
    throw new HttpError(400,'Nombre de formulario no válido.');

  const grant = `SELECT site_id FROM site_access WHERE site_id=? AND user_id=? AND role IN (${managerRoles})`;
  const conditions = [`site_id=(${grant})`];
  const values: (string | number)[] = [site, actor.id];
  if (form !== null) {
    conditions.push('form_name=?');
    values.push(form.trim());
  }
  if (page) {
    conditions.push('(created_at,id)<(?,?)');
    values.push(Number(page[1]), page[2]);
  }

  // Counts, page keys and permissions must describe the same snapshot. The lookahead
  // reads only index keys so private field values stay within the requested page.
  const [countsResult, pageResult] = await env.DB.batch([
    env.DB.prepare(`SELECT f.form_name AS name,COUNT(f.form_name) AS count FROM (${grant}) granted
      LEFT JOIN form_submissions f ON f.site_id=granted.site_id
      GROUP BY f.form_name ORDER BY f.form_name COLLATE NOCASE, f.form_name`).bind(site, actor.id),
    env.DB.prepare(`WITH page_keys AS (
        SELECT id,created_at FROM form_submissions WHERE ${conditions.join(' AND ')}
        ORDER BY created_at DESC,id DESC LIMIT ?
      ), visible_keys AS (
        SELECT id,created_at FROM page_keys ORDER BY created_at DESC,id DESC LIMIT ?
      )
      SELECT s.id,s.form_name AS formName,s.page_path AS pagePath,s.source_host AS sourceHost,
        s.created_at AS createdAt,s.fields,s.delivery_status AS deliveryStatus,
        (SELECT COUNT(*) FROM page_keys) AS keyCount
      FROM visible_keys p JOIN form_submissions s ON s.id=p.id
      ORDER BY p.created_at DESC,p.id DESC`).bind(...values, limit + 1, limit),
  ]);
  if (!countsResult.results.length) throw new HttpError(403,'Tu rol no permite esta acción.');
  const counts = countsResult.results as { name: string | null; count: number }[];
  const forms = counts.flatMap(({name,count}) => name === null ? [] : [{name,count}]);
  const total = forms.reduce((sum, form) => sum + form.count, 0);
  const rows = pageResult.results as (Omit<SiteFormSubmission,'fields'> & { fields: string; keyCount: number })[];
  const submissions = rows.map(({fields,keyCount,...row}) => ({...row,fields:JSON.parse(fields) as Fields}));
  const last = submissions.at(-1);
  const nextCursor = last && rows[0].keyCount > limit ? last.createdAt + '.' + last.id : null;
  return json({submissions,nextCursor,total,forms} satisfies SiteFormSubmissionPage);
}

type DeliveryResult = 'sent' | 'failed' | 'pending';
const attemptsLimit = 8;
// Resend keeps idempotency keys for 24 hours. Never replay an ambiguous send after that guarantee expires.
const retryWindow = 23 * 60 * 60 * 1000;

async function sendNotification(env: Env, job: Delivery, lease: string): Promise<DeliveryResult> {
  if (job.attempts > attemptsLimit || Date.now() >= job.first_attempt_at + retryWindow) return 'failed';
  const runtime = await readFormIntegrationRuntime(env,job.site_id,'deliver');
  if (!runtime.forms.enabled || runtime.forms.delivery !== 'resend' || !runtime.resend?.secret) return 'failed';
  if (!authorizedFormNotification(job.delivery_payload, runtime.resend.sender, runtime.forms.recipient)) return 'failed';

  // The release may be replaced on the same alias. Dispatch is fenced by the source hosting
  // account, project, current integration revision and lease immediately before contacting Resend.
  const scope = [job.site_id,job.source_host,job.source_project,job.source_account,job.source_team];
  const owns = await env.DB.prepare(`SELECT 1 FROM form_submissions f JOIN site_integrations i ON i.site_id=f.site_id
    WHERE f.id=?6 AND f.site_id=?1 AND f.delivery_status='pending' AND f.lease=?7 AND f.due_at>?8 AND i.revision=?9
      AND EXISTS(${originColumns + sameHosting})`)
    .bind(...scope,job.id,lease,Date.now(),runtime.revision).first();
  if (!owns) return await env.DB.prepare(originColumns + sameHosting).bind(...scope).first() ? 'pending' : 'failed';

  const response = await fetch('https://api.resend.com/emails',{ method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer ' + runtime.resend.secret,'Idempotency-Key':'forma-form/' + job.id},
    body:job.delivery_payload });
  if (response.ok) {
    const receipt = await boundedJson(response);
    return typeof receipt?.id === 'string' && receipt.id.trim() ? 'sent' : 'pending';
  }
  if (response.status === 409) {
    const conflict = await boundedJson(response);
    return conflict?.name === 'invalid_idempotent_request' ? 'failed' : 'pending';
  }
  if (response.status === 408 || response.status === 425 || response.status === 429 || response.status >= 500) return 'pending';
  return 'failed';
}

async function deliverForm(env: Env, id: string) {
  const now = Date.now(), lease = crypto.randomUUID();
  const job = await env.DB.prepare(`UPDATE form_submissions SET lease=?2,due_at=?3,attempts=attempts+1,first_attempt_at=coalesce(first_attempt_at,?4)
    WHERE id=?1 AND delivery_status='pending' AND due_at<=?4
    RETURNING id,site_id,source_host,source_project,source_account,source_team,attempts,first_attempt_at,delivery_payload`)
    .bind(id,lease,now+90_000,now).first<Delivery>();
  if (!job) return;
  let result: DeliveryResult;
  try {
    result = await sendNotification(env,job,lease);
  } catch (error) {
    result = error instanceof HttpError && error.status === 404 ? 'failed' : 'pending';
  }
  const next = Date.now() + Math.min(3_600_000,30_000 * 2 ** Math.min(job.attempts-1,7));
  if (result === 'pending' && (job.attempts >= attemptsLimit || next >= job.first_attempt_at + retryWindow)) result = 'failed';
  // A revocation cancels future attempts. A confirmed receipt for a request already in flight
  // may still arrive, and belongs to the original lease.
  await env.DB.prepare(`UPDATE form_submissions SET
    delivery_status=CASE WHEN delivery_status='pending' OR ?3='sent' THEN ?3 ELSE delivery_status END,
    due_at=?4,lease=NULL,delivery_payload=CASE WHEN ?3='pending' AND delivery_status='pending' THEN delivery_payload END
    WHERE id=?1 AND lease=?2`).bind(id,lease,result,result === 'pending' ? next : 0).run();
}

export async function processFormDeliveries(env: Env) {
  const jobs = await env.DB.prepare("SELECT id FROM form_submissions WHERE delivery_status='pending' AND due_at<=? ORDER BY due_at,id LIMIT 16")
    .bind(Date.now()).all<{id:string}>();
  for (let i=0;i<jobs.results.length;i+=4)
    await Promise.all(jobs.results.slice(i,i+4).map(job => deliverForm(env,job.id)));
}
