import { roleIds, type Role } from '../shared/roles';
export type { Role } from '../shared/roles';

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  BROWSER: Fetcher;
  APP_ORIGIN: string;
  BETTER_AUTH_SECRET: string;
  VERCEL_TOKEN?: string;
  VERCEL_TEAM_ID?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  LOCAL_MAIL?: string;
  SITE_INTEGRATIONS_KEY?: string;
  FORMS_PUBLIC_ORIGIN?: string;
  FORMA_AI_MODEL?: string;
  FORMA_AI_API_KEY?: string;
  FORMA_AI_REASONING_EFFORT?: string;
  FORMA_AI_IMAGE_MODEL?: string;
  FORMA_AI_IMAGE_API_KEY?: string;
}
export interface Actor {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
export async function bytes(request: Pick<Request, 'headers' | 'body'>, max: number) {
  if (Number(request.headers.get('Content-Length')) > max)
    throw new HttpError(413, 'El archivo supera el tamaño admitido.');
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) {
      await reader.cancel();
      throw new HttpError(413, 'El envío supera el tamaño admitido.');
    }
    chunks.push(value);
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
export async function body(request: Pick<Request, 'headers' | 'body'>, max = 256000) {
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    throw new HttpError(415, 'Se esperaba JSON.');
  try {
    return JSON.parse(new TextDecoder().decode(await bytes(request, max)));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'Datos no válidos.');
  }
}
export const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
export const validRole = (role: unknown): role is Role =>
  roleIds.some(id => id === role);
export function localMode(env: Env) {
  const host = new URL(env.APP_ORIGIN).hostname;
  return env.LOCAL_MAIL === '1' && ['localhost', '127.0.0.1', '[::1]'].includes(host);
}
export async function digest(value: string | ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    typeof value === 'string' ? new TextEncoder().encode(value) : value,
  );
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
}
// Called only with the application's fixed role lists, never a request value.
export const sqlRoles = (roles: readonly Role[]) => roles.map(role => "'" + role + "'").join(',');

export async function roleFor(db: D1Database, user: string, site: string, allowed?: (role: Role) => boolean): Promise<Role> {
  const row = await db
    .prepare('SELECT role FROM site_access WHERE user_id=? AND site_id=?')
    .bind(user, site)
    .first<{ role: Role }>();
  if (!row || !validRole(row.role)) throw new HttpError(404, 'Sitio no disponible.');
  if (allowed && !allowed(row.role)) throw new HttpError(403, 'Tu rol no permite esta acción.');
  return row.role;
}
