import { rewriteSiteMedia } from '../shared/siteMediaReferences';
import { requireStorageScope } from './records';
import { fontMime } from '../shared/siteFonts';

export function isPreviewMediaType(header: string | null) {
  const type = header?.split(';')[0].trim().toLowerCase() ?? '';
  return /^image\/(?:png|jpeg|gif|webp|avif)$/.test(type) || Object.values(fontMime).includes(type);
}

// A sandboxed subframe has its own service-worker client ID. Read referenced
// private media through the authenticated parent and its account's offline cache.
export async function thumbnailMedia(html: string, site: string, actor: string, signal: AbortSignal) {
  const images = new Map<string, string>();
  const rewrite = (replace: (sha: string) => string | undefined) => rewriteSiteMedia(html, location.origin,
    (owner, sha, published) => owner === site && !published ? replace(sha) : undefined);
  rewrite(sha => { images.set(sha, ''); return undefined; });
  if (!images.size) return html;
  const cache = actor && 'caches' in window ? await caches.open('forma-media-' + actor).catch(() => undefined) : undefined;
  const release = () => { for (const src of images.values()) if (src) URL.revokeObjectURL(src); };
  signal.addEventListener('abort', release, { once: true });
  const hashes = [...images.keys()];
  for (let i = 0; i < hashes.length; i += 4) {
    await Promise.all(hashes.slice(i, i + 4).map(async sha => {
      const url = '/api/sites/' + site + '/assets/' + sha;
      const cached = await cache?.match(url);
      const response = cached ?? await fetch(url, {
        credentials: 'same-origin', redirect: 'error', headers: actor ? { 'X-Forma-User': actor } : undefined,
        signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
      }).catch(() => undefined);
      if (!response?.ok || !isPreviewMediaType(response.headers.get('Content-Type'))) return;
      signal.throwIfAborted(); requireStorageScope(actor);
      if (!cached && cache) await cache.put(url, response.clone()).catch(() => {});
      const blob = await response.blob();
      signal.throwIfAborted(); requireStorageScope(actor);
      images.set(sha, URL.createObjectURL(blob));
    }));
  }
  return rewrite(sha => images.get(sha) || 'data:,');
}
