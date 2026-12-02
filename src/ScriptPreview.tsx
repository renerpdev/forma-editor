import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { siteLanguage } from './siteMetadata';
import { appendBeforeBodyEnd, pageMetaTags, type previewSite } from './render';
import { portableSiteWidgets } from './siteWidgets';
import { storefrontScope, storefrontScript } from './storefront';
import { motionSequenceTag } from './motionPlayback';
import { siteScrollCss, siteScrollScript } from './siteScroll';
import { rewriteSiteMedia } from '../shared/siteMediaReferences';
import { isPreviewMediaType } from './sitePreviewMedia';
import { focusPageFragment } from './inertPageDocument';

type Output = ReturnType<typeof previewSite>;

// Runs inside the sandbox and forwards ruler coordinates and internal routes.
function startPreviewBridge(path: string, routes: string[], fragment: string, focusFragment: typeof focusPageFragment) {
  const base = new URL(path, 'https://preview.forma.invalid');
  const paths = new Set(routes);
  if (fragment) window.addEventListener('load', () => focusFragment(document, fragment), { once: true });
  let watching = false;
  let pending = 0;
  let cursor: number | null = null;
  let textStyle: HTMLStyleElement | undefined;
  const sendPointer = () => {
    pending = 0;
    if (watching) parent.postMessage({ type: 'forma:preview-pointer', x: cursor }, '*');
  };
  const pointer = (event: PointerEvent) => {
    cursor = event.type === 'pointerleave' ? null : event.clientX;
    if (!pending) pending = requestAnimationFrame(sendPointer);
  };
  window.addEventListener('message', event => {
    if (event.source !== parent || event.data?.type !== 'forma:canvas-presentation') return;
    const size = event.data.textSize;
    if (typeof size === 'number' && Number.isFinite(size) && size >= 1 && size <= 128) {
      if (size === 16) { textStyle?.remove(); textStyle = undefined; }
      else {
        if (!textStyle) { textStyle = document.createElement('style'); textStyle.dataset.formaCanvasText = ''; document.head.append(textStyle); }
        textStyle.textContent = ':where(html){font-size:' + size + 'px}';
      }
    }
    const next = event.data.crosshair === true;
    if (watching === next) return;
    watching = next;
    if (watching) {
      document.addEventListener('pointermove', pointer, true);
      document.documentElement.addEventListener('pointerleave', pointer);
    } else {
      document.removeEventListener('pointermove', pointer, true);
      document.documentElement.removeEventListener('pointerleave', pointer);
      cancelAnimationFrame(pending); pending = 0;
    }
  });
  document.addEventListener('click', event => {
    const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!anchor) return;
    const raw = anchor.getAttribute('href') || '';
    // A srcdoc fragment otherwise resolves against the editor URL. Keep native hash and focus behavior.
    if (raw.startsWith('#')) {
      anchor.href = 'about:srcdoc' + raw;
      return;
    }
    if (raw.startsWith('about:srcdoc#')) return;
    const local = URL.canParse(raw, base) ? new URL(raw, base) : null;
    const route = anchor.dataset.route || (local?.origin === base.origin && !local.hash && !local.search ? local.pathname : '');
    if (route && paths.has(route)) {
      event.preventDefault();
      parent.postMessage({ type: 'forma:preview-route', path: route, fragment: anchor.dataset.routeFragment }, '*');
    } else {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
  });
}

type MotionScripts = Pick<typeof import('./portableMotion'), 'engineScript' | 'playerScript'>;

export function scriptPreviewDocument(output: Output, language: string, scripts?: MotionScripts, shopState = '', fragment = '') {
  // Static pages previously ran with scripts disabled. Allow only Forma's trusted players in them.
  const nonce = output.scripted ? '' : crypto.randomUUID().replaceAll('-', '');
  const policy = nonce ? `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-${nonce}'; object-src 'none'">` : '';
  const script = (source: string) => (nonce ? `<script nonce="${nonce}">` : '<script>') +
    source.replace(/<\/(script)/gi, '<\\/$1') + '</script>';
  const motion = output.sequences.length && scripts
    ? motionSequenceTag(output.sequences) + script(scripts.engineScript) + script(scripts.playerScript) : '';
  const store = storefrontScope(output.html) ? storefrontScript(shopState) : '';
  const runtime = script(portableSiteWidgets(true) + store + '(' + startPreviewBridge.toString() +
    ')(' + JSON.stringify(output.path) + ',' + JSON.stringify(output.paths) + ',' + JSON.stringify(fragment) + ',' + focusPageFragment.toString() + ');');
  const body = appendBeforeBodyEnd(output.html, runtime + script(siteScrollScript) + motion + (output.customCode?.body ?? ''));
  return '<!doctype html><html lang="' + (siteLanguage(language) || 'es') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    policy + pageMetaTags(output.metadata) + '<style>' + siteScrollCss + output.css.replace(/<\/(style)/gi, '<\\/$1') +
    '</style>' + (output.customCode?.head ?? '') + '</head>' + body + '</html>';
}

function mapPreviewMedia(output: Output, siteId: string, resolve: (sha: string) => string | undefined): Output {
  const rewrite = (value: string) => rewriteSiteMedia(value, window.location.origin, (site, sha) =>
    site === siteId ? resolve(sha) : undefined);
  return { ...output, html: rewrite(output.html), css: rewrite(output.css), customCode: {
    head: rewrite(output.customCode?.head ?? ''), body: rewrite(output.customCode?.body ?? ''),
  } };
}

async function privateMedia(site: string, sha: string, signal: AbortSignal) {
  const response = await fetch('/api/sites/' + site + '/assets/' + sha, { credentials: 'same-origin', redirect: 'error', signal });
  if (!response.ok || !isPreviewMediaType(response.headers.get('Content-Type'))) return;
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export type PreviewShopSession = { scope?: string; value: string };
export type PreviewNavigation = { path?: string; fragment?: string };
export function ScriptPreview({ output, siteId, language, width, scale, textSize, trackPointer = false, onNavigate, storeSession, navigation }: {
  output: Output; siteId?: string; language: string; width: number; scale: number; textSize?: number; trackPointer?: boolean; onNavigate: (path: string) => void;
  storeSession?: PreviewShopSession; navigation?: PreviewNavigation;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const shopScope = storefrontScope(output.html);
  const localShopSession = useMemo<PreviewShopSession>(() => ({ value: '' }), [siteId]);
  const shopSession = storeSession ?? localShopSession;
  const localNavigation = useMemo<PreviewNavigation>(() => ({}), [siteId]);
  const destination = navigation ?? localNavigation;
  const [scripts, setScripts] = useState<MotionScripts>();
  const [error, setError] = useState(false);
  const [ready, setReady] = useState<{ output: Output; siteId: string; embedded: Output }>();
  const media = useMemo(() => {
    const hashes = new Set<string>();
    if (siteId) mapPreviewMedia(output, siteId, sha => { hashes.add(sha); return undefined; });
    return [...hashes];
  }, [output, siteId]);
  useEffect(() => {
    if (!siteId || !media.length) return;
    const controller = new AbortController();
    const images = new Map<string, string>();
    async function load(id: string) {
      for (let start = 0; start < media.length && !controller.signal.aborted; start += 6) {
        await Promise.all(media.slice(start, start + 6).map(async sha => {
          const data = await privateMedia(id, sha, AbortSignal.any([controller.signal, AbortSignal.timeout(9000)])).catch(() => undefined);
          if (data) images.set(sha, data);
        }));
      }
      if (!controller.signal.aborted) setReady({ output, siteId: id, embedded: mapPreviewMedia(output, id, sha => images.get(sha)) });
    }
    void load(siteId);
    return () => controller.abort();
  }, [output, siteId, media]);
  const animated = output.sequences.length > 0;
  useEffect(() => {
    if (!animated) return;
    let active = true;
    import('./portableMotion').then(module => { if (active) setScripts(module); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [animated]);
  const embedded = !media.length ? output : ready?.output === output && ready.siteId === siteId ? ready.embedded : undefined;
  const fragment = destination.path === output.path ? destination.fragment : undefined;
  const source = useMemo(() => embedded && (!animated || scripts) ? scriptPreviewDocument(embedded, language, scripts, shopSession.scope === shopScope ? shopSession.value : '', fragment) : '',
    [embedded, language, scripts, animated, shopScope, shopSession, fragment]);
  const presentation = useCallback(() => {
    if (textSize !== undefined) frame.current?.contentWindow?.postMessage({ type: 'forma:canvas-presentation', textSize, crosshair: trackPointer }, '*');
  }, [textSize, trackPointer]);
  useEffect(() => { presentation(); }, [presentation, source]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== 'null' || !frame.current || event.source !== frame.current.contentWindow) return;
      const data = event.data;
      if (data?.type === 'forma:shop-session' && shopScope && data.scope === shopScope && typeof data.value === 'string' && data.value.length <= 64000) {
        shopSession.scope = shopScope;
        shopSession.value = data.value;
      }
      if (data?.type === 'forma:preview-route' && typeof data.path === 'string' && output.paths.includes(data.path)) {
        destination.path = data.path;
        destination.fragment = typeof data.fragment === 'string' && /^[\w-]+$/.test(data.fragment) ? data.fragment : undefined;
        onNavigate(data.path);
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onNavigate, shopScope, shopSession, output.paths, destination]);

  return <div className="workspace site-preview"><div className="stage" style={{ width: width * scale }}>
    <div className="frame-shell">
      {source ? <iframe ref={frame} title="Vista previa de la página" sandbox={output.scripted ? 'allow-scripts allow-popups' : 'allow-scripts allow-popups allow-forms'}
        srcDoc={source} onLoad={presentation} style={{ width, height: (100 / scale) + '%', transform: `scale(${scale})` }} /> :
        <p role="status">{error ? 'No se pudo cargar la animación de esta página.' : 'Preparando vista previa…'}</p>}
    </div>
  </div></div>;
}
