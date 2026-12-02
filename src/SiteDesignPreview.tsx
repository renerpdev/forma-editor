import { useEffect, useRef } from 'react';
import { cloudUser, onCloud } from './cloudClient';
import { loadSitePreview, type PreviewState } from './sitePreviewStore';
import { thumbnailMedia } from './sitePreviewMedia';
import type { SiteSummary } from './accountStore';

const desktopWidth = 1200;
const jobs = new Set<Promise<void>>();
async function schedule(signal: AbortSignal, task: () => Promise<void>) {
  while (jobs.size >= 3) await Promise.race(jobs);
  if (signal.aborted) return;
  const job = task();
  jobs.add(job);
  try { await job; } finally { jobs.delete(job); }
}

function hasColor(color: string) {
  return color !== 'transparent' && !(color.startsWith('rgba(') && /,\s*0\)$/.test(color)) && !/\/\s*0%?\)$/.test(color);
}

// Empty containers have dimensions in the editor. Inspect the rendered page to
// distinguish those containers from text, media, or actual painted layout.
function firstPaint(doc: Document) {
  const view = doc.defaultView;
  if (!view || !doc.body) return;
  let first = Infinity;
  for (const el of doc.querySelectorAll('html,body,body *')) {
    if (el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) continue;
    const style = view.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const background = style.backgroundImage !== 'none' ||
      (style.backgroundColor !== 'rgb(255, 255, 255)' && hasColor(style.backgroundColor));
    // The body background paints the viewport even when an empty body is zero pixels tall.
    if ((el === doc.body || el === doc.documentElement) && background) return 0;
    const bounds = el.getBoundingClientRect();
    if (bounds.right <= 0 || bounds.left >= desktopWidth || bounds.bottom <= 0 || !bounds.width || !bounds.height) continue;
    const text = parseFloat(style.fontSize) > 0 && hasColor(style.color) &&
      Array.from(el.childNodes).some(node => node.nodeType === 3 && node.textContent?.trim());
    const native = el.matches('button, input:not([type=hidden]), select, textarea, hr, meter, progress, svg, video[poster], video[controls], audio[controls]');
    const image = el.localName === 'img' && ((el as HTMLImageElement).naturalWidth > 0 || !!(el as HTMLImageElement).alt);
    const border = ['top', 'right', 'bottom', 'left'].some(side =>
      parseFloat(style.getPropertyValue('border-' + side + '-width')) > 0 &&
      hasColor(style.getPropertyValue('border-' + side + '-color')));
    const generated = (pseudo: string) => {
      const content = view.getComputedStyle(el, pseudo).content;
      return content && !['none','normal','""',"''"].includes(content);
    };
    if (!(text || native || image || background || border || style.boxShadow !== 'none' || generated('::before') || generated('::after'))) continue;
    first = Math.min(first, Math.max(0, bounds.top));
    if (first < view.innerHeight) return 0;
  }
  return Number.isFinite(first) ? first : undefined;
}

function displayDocument(host: HTMLSpanElement, source: string, signal: AbortSignal) {
  signal.throwIfAborted();
  host.dataset.state = 'loading';
  const frame = document.createElement('iframe');
  frame.title = 'Miniatura del diseño del sitio';
  frame.tabIndex = -1;
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.referrerPolicy = 'no-referrer';
  frame.width = String(desktopWidth);
  frame.height = String(Math.round(desktopWidth * 2 / 3));
  return new Promise<PreviewState>((resolve, reject) => {
    let scheduled = 0;
    const cleanup = () => {
      cancelAnimationFrame(scheduled); clearTimeout(timeout);
      frame.removeEventListener('load', inspect); signal.removeEventListener('abort', abort);
    };
    const abort = () => { cleanup(); frame.remove(); reject(signal.reason); };
    const finish = (top?: number) => {
      cleanup();
      if (top === undefined) {
        const missingImage = Array.from(frame.contentDocument?.images ?? []).some(img => (img.currentSrc || img.getAttribute('src')) && !img.naturalWidth);
        frame.remove();
        resolve(missingImage ? 'unavailable' : 'empty');
        return;
      }
      if (top) frame.contentWindow?.scrollTo(0, top);
      host.dataset.state = 'ready';
      resolve('ready');
    };
    const inspect = () => {
      const doc = frame.contentDocument;
      if (!doc?.body || !doc.head.querySelector('meta[http-equiv="Content-Security-Policy"]') || doc.readyState === 'loading') {
        cancelAnimationFrame(scheduled); scheduled = requestAnimationFrame(inspect); return;
      }
      const top = firstPaint(doc);
      if (top !== undefined || doc.readyState === 'complete') finish(top);
      // Images without intrinsic dimensions can become the first visible element on load.
    };
    const timeout = window.setTimeout(() => finish(frame.contentDocument ? firstPaint(frame.contentDocument) : undefined), 6000);
    frame.addEventListener('load', inspect);
    signal.addEventListener('abort', abort, { once: true });
    frame.srcdoc = source;
    host.replaceChildren(frame);
    scheduled = requestAnimationFrame(inspect);
  });
}

export function SiteDesignPreview({ site, online }: { site: SiteSummary; online: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const actor = cloudUser()?.id ?? '';
  const { id, seq, updatedAt, pendingCreation } = site;
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    let controller: AbortController | undefined;
    let visible = false;
    const stop = () => {
      controller?.abort(); controller = undefined;
      host.replaceChildren(); delete host.dataset.state;
    };
    const start = () => {
      if (!visible || controller) return;
      controller = new AbortController();
      const { signal } = controller;
      void schedule(signal, async () => {
        let currentMedia: AbortController | undefined;
        try {
          await loadSitePreview({ id, seq, pendingCreation }, actor, online, signal, async html => {
            currentMedia?.abort();
            currentMedia = new AbortController();
            const frameSignal = AbortSignal.any([signal, currentMedia.signal]);
            const source = await thumbnailMedia(html, id, actor, frameSignal);
            const state = await displayDocument(host, source, frameSignal);
            if (state !== 'ready') currentMedia.abort();
            return state;
          });
          if (!signal.aborted && host.dataset.state !== 'ready') host.dataset.state = 'empty';
        } catch {
          currentMedia?.abort();
          if (!signal.aborted) { host.replaceChildren(); host.dataset.state = 'unavailable'; }
        }
      });
    };
    const resize = new ResizeObserver(() => host.style.setProperty('--site-preview-scale', String(host.clientWidth / desktopWidth)));
    resize.observe(host);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start(); else stop();
    }, { rootMargin: '120px' });
    observer.observe(host);
    const revoked = onCloud('revoked', event => { if ((event as CustomEvent).detail === id) stop(); });
    const changed = onCloud('changed', event => { if ((event as CustomEvent).detail === id) { stop(); start(); } });
    return () => { resize.disconnect(); observer.disconnect(); revoked(); changed(); stop(); };
  }, [id, actor, seq, updatedAt, pendingCreation, online]);
  return <span ref={ref} className="site-design-preview" aria-hidden="true" inert />;
}
