// Public application code and authenticated media have separate caches.
const name = 'forma-shell-v2';
const layoutPlaceholder = '/layouts/geometria.svg';
const accounts = new Map();
self.addEventListener('message', (event) => {
  if (event.data?.type === 'cache-loaded-shell' && Array.isArray(event.data.paths)) {
    const paths = event.data.paths.filter(path => typeof path === 'string' && /^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css)$/.test(path));
    event.waitUntil(caches.open(name).then(cache => Promise.all([...new Set(paths)].map(async path => {
      if (await cache.match(path)) return;
      const response = await fetch(path);
      if (response.ok && /javascript|ecmascript|text\/css/i.test(response.headers.get('Content-Type') ?? '')) await cache.put(path, response);
    }))).catch(() => {}));
    return;
  }
  if (event.data?.type !== 'media-account' || !event.source?.id) return;
  const id = event.data.account;
  if (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id)) accounts.set(event.source.id, id);
  else accounts.delete(event.source.id);
});
async function media(request, account) {
  const cache = await caches.open('forma-media-' + account);
  const headers = new Headers(request.headers);
  headers.set('X-Forma-User', account);
  try {
    const response = await fetch(new Request(request, { headers, cache: 'no-store' }));
    if (response.ok && /^(?:image\/|font\/(?:woff2?|ttf|otf)(?:;|$))/i.test(response.headers.get('Content-Type') ?? ''))
      await cache.put(request, response.clone());
    else if ([401, 403, 404].includes(response.status)) await cache.delete(request);
    return response;
  } catch {
    const cached = await cache.match(request);
    return cached ?? Response.error();
  }
}
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name),
        r = await fetch('/', { cache: 'reload' });
      if (!r.ok) return;
      const html = await r.clone().text();
      await cache.put('/index.html', r);
      const paths = [...html.matchAll(/(?:src|href)="(\/assets\/[\w.-]+)"/g)].map((m) => m[1]);
      await cache.addAll([...paths, layoutPlaceholder]);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const q = event.request,
    u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== self.location.origin) return;
  if (/^\/api\/sites\/[\w-]+\/assets\/[a-f0-9]{64}$/.test(u.pathname) && accounts.has(event.clientId)) {
    event.respondWith(media(q, accounts.get(event.clientId)));
    return;
  }
  if (/^\/(api|media\/published)\//.test(u.pathname)) return;
  if (/^\/media\/(?:plantillas\/[\w-]+|interior|architecture)\.(?:webp|jpg)$/.test(u.pathname) || /^\/google-mark\.(?:webp|png)$/.test(u.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(name);
      // Older pages can still request the original image URL. Both paths share the WebP in the cache.
      u.pathname = u.pathname.replace(/\.(?:jpg|png)$/, '.webp');
      try {
        const response = await fetch(q);
        if (response.ok && response.headers.get('Content-Type')?.startsWith('image/webp')) await cache.put(u.href, response.clone());
        return response;
      } catch {
        return await cache.match(u.href) ?? (u.href !== q.url ? await cache.match(q) : undefined) ?? Response.error();
      }
    })());
    return;
  }
  if (q.mode === 'navigate' && /^\/(?:login|registro|recuperar|restablecer)?$/.test(u.pathname)) {
    event.respondWith(
      (async () => {
        try {
          const r = await fetch(q);
          if (r.ok) {
            const cache = await caches.open(name);
            await cache.put('/index.html', r.clone());
          }
          return r;
        } catch {
          const r = await caches.match('/index.html');
          return r ?? Response.error();
        }
      })(),
    );
    return;
  }
  if (!/^\/assets\/[\w.-]+\.(?:js|css|woff2|svg)$/.test(u.pathname) && u.pathname !== '/login-forma.webp' && u.pathname !== layoutPlaceholder)
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(name),
        r = await cache.match(q);
      if (r) return r;
      const fresh = await fetch(q);
      if (fresh.ok) await cache.put(q, fresh.clone());
      return fresh;
    })(),
  );
});
