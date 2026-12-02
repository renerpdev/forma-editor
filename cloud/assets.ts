import { canDesign, canManageSiteSettings, roleIds } from '../shared/roles';
import { fontFileLimit, fontMime, matchesFontFormat, type FontFormat, type SiteFontFamily, type SiteFontFile } from '../shared/siteFonts';
import { siteImageByteLimit } from '../shared/siteMediaReferences';
import { bytes, digest, HttpError, json, roleFor, sqlRoles, type Env, type Actor, type Role } from './types';
const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'];
function matchesImage(bytes: Uint8Array, mime: string) {
  const h = Array.from(bytes.subarray(0, 12), (x) => x.toString(16).padStart(2, '0')).join('');
  const text = new TextDecoder('latin1').decode(bytes.subarray(0, 40));
  return mime === 'image/png'
    ? h.startsWith('89504e470d0a1a0a')
    : mime === 'image/jpeg'
      ? h.startsWith('ffd8ff')
      : mime === 'image/gif'
        ? /^GIF8[79]a/.test(text)
        : mime === 'image/webp'
          ? text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP'
          : text.slice(4, 8) === 'ftyp' && /avif|avis/.test(text.slice(8));
}

async function storeAsset(env: Env, site: string, actor: Actor, content: Request | Uint8Array<ArrayBuffer>, mime: string, expectedSha?: string) {
  const format = (Object.keys(fontMime) as FontFormat[]).find(key => fontMime[key] === mime);
  const allowed = format ? canManageSiteSettings : canDesign;
  const roles = sqlRoles(roleIds.filter(allowed));
  await roleFor(env.DB, actor.id, site, allowed);
  if (!format && !imageTypes.includes(mime)) throw new HttpError(422, 'Formato de archivo no admitido.');
  const limit = format ? fontFileLimit : siteImageByteLimit;
  const data = content instanceof Uint8Array ? content : await bytes(content, limit);
  if (data.byteLength > limit) throw new HttpError(413, 'El archivo supera el tamaño admitido.');
  if (format ? !matchesFontFormat(data, format) : !matchesImage(data, mime))
    throw new HttpError(422, 'El archivo no coincide con el formato indicado.');
  const sha = await digest(data);
  if (expectedSha !== undefined && sha !== expectedSha) throw new HttpError(422, 'La huella del archivo no coincide.');
  const key = 'assets/' + site + '/' + sha;
  await env.FILES.put(key, data, { httpMetadata: { contentType: mime } });
  const [, access, deleted] = await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO site_assets(site_id,sha,mime)
      SELECT site_id,?,? FROM site_access WHERE site_id=? AND user_id=? AND role IN (${roles})`)
      .bind(sha, mime, site, actor.id),
    env.DB.prepare('SELECT role FROM site_access WHERE site_id=? AND user_id=?').bind(site, actor.id),
    env.DB.prepare('SELECT 1 FROM deleted_sites WHERE site_id=?').bind(site),
    ...(format ? [env.DB.prepare(`INSERT OR IGNORE INTO site_font_files(site_id,sha,byte_size)
      SELECT a.site_id,a.sha,?4 FROM site_assets a JOIN site_access s ON s.site_id=a.site_id
      WHERE a.site_id=?1 AND a.sha=?2 AND s.user_id=?3 AND s.role IN (${roles})`)
      .bind(site, sha, actor.id, data.byteLength)] : []),
  ]);
  if (deleted.results.length) {
    // An upload already in flight may finish after the deletion worker swept the bucket.
    await env.FILES.delete(key);
    throw new HttpError(404, 'Sitio no disponible.');
  }
  if (!access.results.length) throw new HttpError(404, 'Sitio no disponible.');
  if (!allowed((access.results[0] as {role: Role}).role)) throw new HttpError(403, 'Tu rol no permite subir este archivo.');
  return { sha, size: data.byteLength };
}

export async function storeFontAsset(env: Env, site: string, actor: Actor, data: Uint8Array<ArrayBuffer>, format: FontFormat): Promise<SiteFontFile> {
  const { sha, size } = await storeAsset(env, site, actor, data, fontMime[format]);
  return { src: '/api/sites/' + site + '/assets/' + sha, size, format };
}

// Called after synchronous validation of the private paths and font metadata.
export async function checkStoredFonts(db: D1Database, site: string, fonts: SiteFontFamily[] | undefined, status = 400) {
  if (!fonts?.length) return;
  const files = fonts.flatMap(family => family.faces.flatMap(face =>
    face.files.map(file => [file.src.slice(-64), fontMime[file.format], file.size])));
  const missing = await db.prepare(`SELECT 1 FROM json_each(?2) file WHERE NOT EXISTS (
    SELECT 1 FROM site_assets a JOIN site_font_files f USING(site_id,sha)
    WHERE a.site_id=?1 AND a.sha=json_extract(file.value,'$[0]') AND a.mime=json_extract(file.value,'$[1]')
      AND f.byte_size=json_extract(file.value,'$[2]')
  ) LIMIT 1`).bind(site, JSON.stringify(files)).first();
  if (missing) throw new HttpError(status, 'Hay archivos de fuente sin subir o con un formato o tamaño distinto en este sitio.');
}

export async function assetRoute(req: Request, env: Env, site: string, sha: string, user?: Actor) {
  if (!/^[\da-f]{64}$/.test(sha)) throw new HttpError(404, 'Recurso no disponible.');
  if (req.method === 'PUT' && user) {
    const mime = (req.headers.get('Content-Type') ?? '').split(';', 1)[0].trim().toLowerCase();
    await storeAsset(env, site, user, req, mime, sha);
    return json({ sha });
  }
  if (user) await roleFor(env.DB, user.id, site);
  else if (
    !(await env.DB.prepare(
      `SELECT 1 FROM live_releases l JOIN release_assets a ON a.release_id=l.release_id
       WHERE l.site_id=? AND l.env='production' AND a.sha=?
       AND NOT EXISTS (SELECT 1 FROM deleted_sites d WHERE d.site_id=l.site_id)`,
    )
      .bind(site, sha)
      .first())
  )
    throw new HttpError(404, 'Recurso no publicado.');
  const key = 'assets/' + site + '/' + sha;
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Método no admitido.');
  if (user && !(await env.DB.prepare('SELECT 1 FROM site_assets WHERE site_id=? AND sha=?').bind(site, sha).first()))
    throw new HttpError(404, 'Recurso no disponible.');
  const cache =
    !user && typeof caches !== 'undefined'
      ? (caches as unknown as { default: Cache }).default
      : undefined;
  const cacheKey = new Request(new URL('/media/published/' + site + '/' + sha, env.APP_ORIGIN));
  if (cache && req.method === 'GET') {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const object = req.method === 'HEAD' ? await env.FILES.head(key) : await env.FILES.get(key);
  if (!object) throw new HttpError(404, 'Recurso no disponible.');
  const headers = new Headers({
    'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
    'Content-Length': String(object.size),
    ETag: object.httpEtag,
    'Cache-Control': user ? 'private, no-store' : 'public, max-age=300, s-maxage=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  if (!user) headers.set('Access-Control-Allow-Origin', '*');
  const result = new Response('body' in object ? (object as R2ObjectBody).body : null, { headers });
  if (cache && req.method === 'GET') await cache.put(cacheKey, result.clone());
  return result;
}
