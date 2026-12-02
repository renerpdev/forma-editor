import { inflateSync } from 'node:zlib';
import {
  ACCOUNT_AVATAR_BYTES, ACCOUNT_AVATAR_SIZE, ACCOUNT_NAME_MAX, ACCOUNT_USERNAME_MAX,
  ACCOUNT_USERNAME_PATTERN, type AccountProfile,
} from '../shared/accountProfile';
import { body, bytes, digest, HttpError, json, validId, type Actor, type Env } from './types';

const control = /[\p{Cc}\p{Zl}\p{Zp}]/u;
const avatarPath = (userId: string, version: string) => '/api/account/avatar/' + encodeURIComponent(userId) + '?v=' + version;

export function accountImageUrl(value: unknown, userId: string): string | null {
  if (typeof value !== 'string' || value.length > 4096 || control.test(value)) return null;
  const text = value.trim();
  const prefix = '/api/account/avatar/' + encodeURIComponent(userId) + '?v=';
  if (text.startsWith(prefix) && /^[a-f0-9]{64}$/.test(text.slice(prefix.length))) return text;
  if (!/^https:\/\//i.test(text) || text.includes('\\')) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
    return url.href;
  } catch { return null; }
}

function registrationDate(raw: string | number) {
  let date: Date;
  if (typeof raw === 'number' || /^-?\d+(?:\.\d+)?$/.test(raw)) {
    const value = Number(raw);
    date = new Date(Math.abs(value) < 10_000_000_000 ? value * 1000 : value);
  } else {
    // Better Auth stores ISO timestamps. SQLite's older UTC timestamps can omit the zone.
    const utc = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/.exec(raw);
    date = new Date(utc ? utc[1] + 'T' + utc[2] + 'Z' : raw);
  }
  if (!Number.isFinite(date.getTime())) throw new HttpError(500, 'No se pudo leer la fecha de registro.');
  return date.toISOString();
}

async function getProfile(db: D1Database, id: string): Promise<AccountProfile> {
  const row = await db.prepare(`WITH active_sites AS (
    SELECT s.id FROM site_access access JOIN sites s ON s.id=access.site_id JOIN workspaces w ON w.id=s.workspace_id
    WHERE access.user_id=?1 AND s.archived_at IS NULL AND w.archived_at IS NULL
  ), counts AS (
    SELECT count(*) AS siteCount, count(production.site_id) AS publishedSiteCount FROM active_sites s
    LEFT JOIN site_production_links production ON production.site_id=s.id AND production.position=1
  ) SELECT u.name,u.email,u.image,u.createdAt,coalesce(p.first_name,u.name) AS firstName,coalesce(p.last_name,'') AS lastName,
    coalesce(p.username,'') AS username,p.avatar_version AS avatarVersion,counts.siteCount,counts.publishedSiteCount,
    (SELECT count(*) FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
       WHERE m.user_id=?1 AND w.archived_at IS NULL) AS workspaceCount
    FROM user u CROSS JOIN counts LEFT JOIN account_profiles p ON p.user_id=u.id WHERE u.id=?1`)
    .bind(id).first<Omit<AccountProfile,'createdAt'> & {createdAt: number | string; avatarVersion: string | null}>();
  if (!row) throw new HttpError(404, 'Cuenta no disponible.');
  const { createdAt, avatarVersion, image, ...profile } = row;
  return { ...profile, createdAt: registrationDate(createdAt),
    image: avatarVersion ? avatarPath(id, avatarVersion) : accountImageUrl(image, id) };
}

function namePart(value: unknown, required: boolean) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || control.test(value)) throw new HttpError(400, 'Revisa el nombre y el apellido.');
  const name = value.trim();
  if ((required && !name) || Array.from(name).length > ACCOUNT_NAME_MAX)
    throw new HttpError(400, 'Revisa el nombre y el apellido.');
  return name;
}

function optionalUsername(value: unknown) {
  if (typeof value !== 'string' || control.test(value)) throw new HttpError(400, 'Nombre de usuario no válido.');
  const username = value.trim().toLowerCase();
  if (username && (username.length > ACCOUNT_USERNAME_MAX || !ACCOUNT_USERNAME_PATTERN.test(username)))
    throw new HttpError(400, 'Nombre de usuario no válido.');
  return username || null;
}

async function updateProfile(req: Request, db: D1Database, id: string) {
  const data = await body(req, 8192);
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length
    || Object.keys(data).some(key => !['firstName','lastName','username'].includes(key)))
    throw new HttpError(400, 'Selecciona un campo del perfil para actualizar.');
  const first = namePart(data.firstName, true), last = namePart(data.lastName, false);
  const editUsername = Object.hasOwn(data,'username');
  const username = editUsername ? optionalUsername(data.username) : null;
  const statements = [
    db.prepare('INSERT INTO account_profiles(user_id) SELECT id FROM user WHERE id=? ON CONFLICT(user_id) DO NOTHING').bind(id),
    db.prepare(`UPDATE account_profiles SET
      first_name=CASE WHEN ?2 IS NULL AND ?3 IS NULL THEN first_name ELSE coalesce(?2,first_name,(SELECT name FROM user WHERE id=?1)) END,
      last_name=coalesce(?3,last_name), username=CASE WHEN ?4 THEN ?5 ELSE username END WHERE user_id=?1`)
      .bind(id,first,last,editUsername ? 1 : 0,username),
  ];
  if (first !== null || last !== null)
    statements.push(db.prepare(`UPDATE user SET name=(SELECT first_name || CASE WHEN last_name='' THEN '' ELSE ' ' || last_name END
      FROM account_profiles WHERE user_id=?1),updatedAt=?2 WHERE id=?1`).bind(id,new Date().toISOString()));
  try { await db.batch(statements); }
  catch (error) {
    if (/UNIQUE constraint failed: account_profiles\.username/i.test(String(error) + ' ' + String((error as Error)?.cause)))
      throw new HttpError(409, 'Ese nombre de usuario ya está en uso.');
    throw error;
  }
  return json(await getProfile(db,id));
}

const pngSignature = Uint8Array.of(137,80,78,71,13,10,26,10);
const crcTable = Uint32Array.from({ length: 256 }, (_, seed) => {
  let n = seed;
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function checksum(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function invalidPng(): never { throw new HttpError(422, 'Selecciona una imagen PNG válida de hasta 256 × 256 píxeles.'); }

const colorTypes: Record<number, { channels: number; depths: number[] }> = {
  0: { channels: 1, depths: [1,2,4,8,16] }, 2: { channels: 3, depths: [8,16] }, 3: { channels: 1, depths: [1,2,4,8] },
  4: { channels: 2, depths: [8,16] }, 6: { channels: 4, depths: [8,16] },
};
const adam7 = [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]];

function avatarPng(input: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  if (input.length < 45 || !pngSignature.every((byte,index) => input[index] === byte)) invalidPng();
  const view = new DataView(input.buffer,input.byteOffset,input.byteLength);
  const compressed: Uint8Array[] = [], retained: Uint8Array[] = [pngSignature];
  let width = 0, height = 0, color = 0, depth = 0, interlace = 0, palette = 0;
  let transparency = false, closedData = false, end = false;
  for (let at = 8; at < input.length;) {
    if (at + 12 > input.length) invalidPng();
    const length = view.getUint32(at), next = at + 12 + length;
    if (next > input.length) invalidPng();
    const type = String.fromCharCode(...input.subarray(at + 4,at + 8));
    if (!/^[A-Za-z]{4}$/.test(type) || checksum(input.subarray(at + 4,next - 4)) !== view.getUint32(next - 4)) invalidPng();
    const start = at + 8;
    if (at === 8 && type !== 'IHDR') invalidPng();
    if (type !== 'IDAT' && compressed.length) closedData = true;
    if (type === 'IHDR') {
      if (at !== 8 || length !== 13) invalidPng();
      width = view.getUint32(start); height = view.getUint32(start + 4);
      depth = input[start + 8]; color = input[start + 9]; interlace = input[start + 12];
      if (!width || !height || width > ACCOUNT_AVATAR_SIZE || height > ACCOUNT_AVATAR_SIZE
        || !colorTypes[color]?.depths.includes(depth) || input[start + 10] !== 0 || input[start + 11] !== 0 || interlace > 1) invalidPng();
    } else if (type === 'PLTE') {
      palette = !palette && !compressed.length && length % 3 === 0 ? length / 3 : 0;
      if (!palette || palette > 256 || color === 0 || color === 4 || (color === 3 && palette > 2 ** depth)) invalidPng();
    } else if (type === 'tRNS') {
      if (transparency || compressed.length || !(color === 0 && length === 2 || color === 2 && length === 6
        || color === 3 && length > 0 && length <= palette)) invalidPng();
      transparency = true;
    } else if (type === 'IDAT') {
      if (closedData || (color === 3 && !palette)) invalidPng();
      compressed.push(input.subarray(start,start + length));
    } else if (type === 'IEND') {
      if (!compressed.length || length || next !== input.length) invalidPng();
      end = true;
    } else {
      // Canvas avatars are static. Discard optional metadata before sharing the raster.
      if (type[0] === type[0].toUpperCase() || ['acTL','fcTL','fdAT'].includes(type)) invalidPng();
      at = next;
      continue;
    }
    retained.push(input.subarray(at,next));
    at = next;
  }
  if (!end) invalidPng();
  const rows: number[] = [];
  const bits = depth * colorTypes[color].channels;
  for (const [x,y,dx,dy] of interlace ? adam7 : [[0,0,1,1]]) {
    const columns = Math.ceil((width-x)/dx);
    if (columns <= 0) continue;
    const rowBytes = 1 + Math.ceil(columns * bits / 8);
    for (let scanline = y; scanline < height; scanline += dy) rows.push(rowBytes);
  }
  const expected = rows.reduce((sum,n) => sum + n,0);
  try {
    const pixels = inflateSync(Buffer.concat(compressed),{maxOutputLength:expected});
    if (pixels.length !== expected) invalidPng();
    let offset = 0;
    for (const length of rows) {
      if (pixels[offset] > 4) invalidPng();
      offset += length;
    }
  } catch { invalidPng(); }
  return Uint8Array.from(Buffer.concat(retained));
}

async function updateAvatar(req: Request, db: D1Database, id: string) {
  if (req.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase() !== 'image/png')
    throw new HttpError(415, 'Envía la foto en formato PNG.');
  const image = avatarPng(await bytes(req, ACCOUNT_AVATAR_BYTES));
  const version = await digest(image);
  await db.batch([
    db.prepare(`INSERT INTO account_profiles(user_id,avatar,avatar_version) SELECT id,?2,?3 FROM user WHERE id=?1
      ON CONFLICT(user_id) DO UPDATE SET avatar=excluded.avatar,avatar_version=excluded.avatar_version`).bind(id,image.buffer,version),
    db.prepare('UPDATE user SET image=?,updatedAt=? WHERE id=?').bind(avatarPath(id,version),new Date().toISOString(),id),
  ]);
  return json(await getProfile(db,id));
}

async function readAvatar(req: Request, db: D1Database, actor: string, id: string) {
  const version = new URL(req.url).searchParams.get('v');
  if (version !== null && !/^[a-f0-9]{64}$/.test(version)) throw new HttpError(404, 'Foto no disponible.');
  const head = req.method === 'HEAD';
  const row = await db.prepare(`SELECT ${head ? 'NULL' : 'p.avatar'} AS image,length(p.avatar) AS size
    FROM account_profiles p WHERE p.user_id=?1 AND p.avatar IS NOT NULL AND (?3 IS NULL OR p.avatar_version=?3) AND
    (?1=?2 OR EXISTS (SELECT 1 FROM workspace_members them JOIN workspace_members me ON me.workspace_id=them.workspace_id
      JOIN workspaces w ON w.id=them.workspace_id WHERE them.user_id=?1 AND me.user_id=?2 AND w.archived_at IS NULL)
    OR EXISTS (SELECT 1 FROM site_access them JOIN site_access me ON me.site_id=them.site_id
      JOIN sites s ON s.id=them.site_id JOIN workspaces w ON w.id=s.workspace_id
      WHERE them.user_id=?1 AND me.user_id=?2 AND s.archived_at IS NULL AND w.archived_at IS NULL))`)
    .bind(id,actor,version).first<{ image: number[]; size: number }>();
  if (!row) throw new HttpError(404, 'Foto no disponible.');
  return new Response(head ? null : Uint8Array.from(row.image),{headers:{
    'Content-Type':'image/png','Content-Length':String(row.size),'Cache-Control':'private, no-store',
    'Vary':'Cookie, X-Forma-User', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; sandbox",
  }});
}

export async function accountProfileRoute(req: Request, env: Env, user: Actor, path: string[]) {
  if (path.length === 1 && path[0] === 'profile') {
    if (req.method === 'GET') return json(await getProfile(env.DB,user.id));
    if (req.method === 'PATCH') return updateProfile(req,env.DB,user.id);
  }
  if (path[0] === 'avatar') {
    if (path.length === 1 && req.method === 'PUT') return updateAvatar(req, env.DB, user.id);
    if (path.length === 2 && validId(path[1]) && (req.method === 'GET' || req.method === 'HEAD'))
      return readAvatar(req,env.DB,user.id,path[1]);
  }
  throw new HttpError(404, 'Ruta no disponible.');
}
