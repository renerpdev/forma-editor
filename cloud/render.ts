import JSZip from 'jszip';
import puppeteer from '@cloudflare/puppeteer';
import { assemble, type DocumentMap } from '../shared/documents';
import { rewriteSiteMedia } from '../shared/siteMediaReferences';
import { publishedAppsKey, type PublishedSiteApps } from '../shared/publishedSiteApps';
import type { SiteFontFamily } from '../shared/siteFonts';
import type { Env } from './types';
// No session, cookies, OAuth secrets or user-supplied network destination enter the rendering browser.
export async function render(
  env: Env,
  site: string,
  map: DocumentMap,
  domain: string,
  production: boolean,
) {
  const host = new URL(env.APP_ORIGIN).hostname;
  const useCdn = production && !['localhost', '127.0.0.1', '[::1]'].includes(host);
  const origin = 'https://renderer.forma.invalid',
    prefix = '/api/sites/' + site + '/assets/',
    cdn = env.APP_ORIGIN + '/media/published/' + site + '/';
  const snapshot = assemble(map);
  const integrations: PublishedSiteApps | null = map[publishedAppsKey] ? JSON.parse(map[publishedAppsKey]) : null;
  const settings = snapshot.data.pages[0]?.frames[0].component.formaSite;
  const fonts = (settings?.fonts ?? []) as SiteFontFamily[];
  const fontFiles = new Set<object>(fonts.flatMap(family => family.faces.flatMap(face => face.files)));
  const licenses = new Set<object>(fonts.flatMap(family => family.license ? [family.license] : []));
  const pages = new Set<object>(snapshot.data.pages.map((p: any) => p.frames[0].component.formaPage).filter(Boolean));
  const social = new Set<object>(snapshot.data.pages.map((p: any) => p.frames[0].component.formaPage?.openGraph).filter(Boolean));
  const assets = new Set<string>();
  const applicationOrigin = new URL(env.APP_ORIGIN).origin;
  const data = JSON.parse(JSON.stringify(snapshot, function (field, value) {
    if (typeof value !== 'string' || this === settings?.seo || licenses.has(this) || (pages.has(this) && field === 'canonicalUrl') ||
        (social.has(this) && (field !== 'image' || !useCdn))) return value;
    return rewriteSiteMedia(value, applicationOrigin, (key, sha, published, suffix) => {
      if (published && key !== site) return;
      if (key !== site) throw new Error('El recurso pertenece a otro sitio.');
      assets.add(sha);
      return (useCdn && !fontFiles.has(this) ? cdn : prefix) + sha + suffix;
    });
  }));
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', async (req) => {
      try {
        const u = new URL(req.url());
        if (['data:', 'blob:', 'about:'].includes(u.protocol)) {
          await req.continue();
          return;
        }
        if (u.origin !== origin || req.method() !== 'GET') {
          await req.abort();
          return;
        }
        let response: Response;
        if (u.pathname.startsWith(prefix) && assets.has(u.pathname.slice(prefix.length))) {
          const obj = await env.FILES.get('assets/' + site + '/' + u.pathname.slice(prefix.length));
          if (!obj) throw Error();
          response = new Response(obj.body, {
            headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream' },
          });
        } else if (
          u.pathname === '/render-shell.html' ||
          /^\/(assets|media|layouts)\/[\w./-]+$/.test(u.pathname)
        )
          response = await env.ASSETS.fetch(new Request(env.APP_ORIGIN + u.pathname));
        else {
          await req.abort();
          return;
        }
        await req.respond({
          status: response.status,
          contentType: response.headers.get('Content-Type') ?? 'application/octet-stream',
          body: Buffer.from(await response.arrayBuffer()),
        });
      } catch {
        await req.abort().catch(() => {});
      }
    });
    await page.goto(origin + '/render-shell.html', { waitUntil: 'networkidle0', timeout: 45000 });
    const base64 = await page.evaluate(
      async (b, d, c, id, staging, apps) => (window as any).formaRender(b, d, c, id, staging, apps),
      data,
      domain,
      useCdn ? cdn : '',
      site,
      !production,
      integrations,
    );
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
      publishedAssets = new Set<string>();
    if (useCdn && assets.size) {
      const exported = await JSZip.loadAsync(bytes);
      for (const file of Object.values(exported.files)) {
        if (file.dir || !/[.](?:html?|css|js|json|xml|txt|svg)$/i.test(file.name)) continue;
        const contents = await file.async('string');
        for (const match of contents.matchAll(/[/]media[/]published[/]([\w-]+)[/]([a-f0-9]{64})/g)) {
          if (match[1] === site && assets.has(match[2])) publishedAssets.add(match[2]);
        }
      }
    }
    return { bytes, assets: publishedAssets };
  } finally {
    await browser.close();
  }
}
