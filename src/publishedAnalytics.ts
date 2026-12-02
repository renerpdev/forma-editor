import type { PublicSiteIntegrations } from '../shared/siteIntegrations';

// Serialized into the published site's own JavaScript. Keep all runtime dependencies inside the function.
export function startPublishedAnalytics(config: PublicSiteIntegrations, siteId: string) {
  type Pixel = ((...args: unknown[]) => void) & {
    callMethod?: (...args: unknown[]) => void; queue: IArguments[]; push: Pixel; loaded: boolean; version: string;
  };
  type MapOptions = { center: {lat: number; lng: number}; zoom: number };
  const win = window as Window & {
    dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void; fbq?: Pixel; _fbq?: Pixel;
    google?: {maps?: {Map?: new (node: HTMLElement, options: MapOptions) => unknown}};
    formaGoogleMapsReady?: () => void;
    FormaConsent?: {setMarketing(value: boolean): void; open(): void};
  };
  function script(src: string) {
    const element = document.createElement('script');
    element.async = true; element.src = src; document.head.append(element);
  }
  function domReady(action: () => void) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', action, {once:true});
    else action();
  }
  const tags = config.googleTagIds ?? [];
  if (tags.length) {
    const layer = win.dataLayer ??= [];
    const direct = tags.filter(id => !id.startsWith('GTM-'));
    const containers = tags.filter(id => id.startsWith('GTM-'));
    if (direct.length) {
      win.gtag ??= function () { layer.push(arguments); };
      win.gtag('js', new Date());
      for (const id of direct) win.gtag('config', id);
      script('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(direct[0]));
    }
    if (containers.length) {
      layer.push({'gtm.start':Date.now(),event:'gtm.js'});
      for (const id of containers) script('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(id));
    }
  }
  if (config.googleMapsKey) {
    win.formaGoogleMapsReady = () => {
      domReady(() => {
        const GoogleMap = win.google?.maps?.Map;
        if (!GoogleMap) return;
        for (const node of document.querySelectorAll<HTMLElement>('[data-widget="google-map"]')) {
          const lat = Number(node.dataset.mapLat), lng = Number(node.dataset.mapLng);
          const zoom = Number(node.dataset.mapZoom ?? 2);
          if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180) continue;
          new GoogleMap(node, {center:{lat,lng},zoom:Number.isFinite(zoom) ? Math.max(0, Math.min(22, zoom)) : 2});
        }
        win.dispatchEvent(new Event('forma:maps-ready'));
      });
    };
    script('https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({
      key:config.googleMapsKey, loading:'async', callback:'formaGoogleMapsReady',
    }));
  }
  const pixel = config.metaPixel;
  if (!pixel) return;
  let initialized = false;
  function loadPixel() {
    if (!win.fbq) {
      const queue = function () {
        if (queue.callMethod) queue.callMethod.apply(queue, Array.from(arguments));
        else queue.queue.push(arguments);
      } as Pixel;
      queue.queue = []; queue.push = queue; queue.loaded = true; queue.version = '2.0';
      win.fbq = queue; win._fbq ??= queue;
      script('https://connect.facebook.net/en_US/fbevents.js');
    }
    if (pixel!.waitForConsent) win.fbq('consent','grant');
    if (!initialized) {
      initialized = true;
      win.fbq('init',pixel!.pixelId);
      win.fbq('trackSingle',pixel!.pixelId,'PageView');
    }
  }
  if (!pixel.waitForConsent) { loadPixel(); return; }
  const key = 'forma:marketing:' + siteId + ':' + pixel.pixelId;
  let saved: string | null = null;
  try { saved = localStorage.getItem(key); } catch { /* Consent can be given for the current visit. */ }
  let prompt: HTMLElement | undefined, preferences: HTMLButtonElement | undefined;
  function display(open: boolean) {
    if (prompt && preferences) { prompt.hidden = !open; preferences.hidden = open; }
  }
  function setMarketing(value: boolean) {
    if (typeof value !== 'boolean') return;
    saved = value ? 'granted' : 'denied';
    try { localStorage.setItem(key,saved); } catch { /* Keep the in-memory choice. */ }
    if (value) loadPixel();
    else if (initialized) win.fbq?.('consent','revoke');
    display(false);
  }
  win.FormaConsent = {setMarketing,open:() => { display(true); prompt?.querySelector('button')?.focus(); }};
  win.addEventListener('forma:consent', event => setMarketing((event as CustomEvent).detail?.marketing));
  if (saved === 'granted') loadPixel();
  domReady(() => {
    prompt = document.createElement('aside');
    prompt.className = 'forma-consent-prompt'; prompt.setAttribute('aria-label','Preferencias de privacidad');
    const message = document.createElement('p'); message.textContent = '¿Permitís que este sitio use Meta Pixel para medir tus visitas?';
    prompt.append(message);
    for (const allow of [false,true]) {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = allow ? 'Aceptar' : 'Rechazar';
      button.addEventListener('click', () => { setMarketing(allow); preferences?.focus(); });
      prompt.append(button);
    }
    preferences = document.createElement('button'); preferences.type = 'button';
    preferences.className = 'forma-consent-settings'; preferences.textContent = 'Preferencias de privacidad';
    preferences.addEventListener('click',() => win.FormaConsent!.open());
    document.body.append(prompt,preferences);
    display(saved !== 'granted' && saved !== 'denied');
  });
}

export const consentStyles = [
  '.forma-consent-prompt:not([hidden]){position:fixed;inset:auto auto 1rem 1rem;z-index:2147483000;max-width:min(25rem,calc(100vw - 2rem));padding:1rem;background:#fff;color:#202124;border:1px solid #bbb;border-radius:6px;font:14px/1.45 system-ui,sans-serif;box-sizing:border-box}',
  '.forma-consent-prompt p{margin:0 0 .7rem;color:inherit}',
  '.forma-consent-prompt button,.forma-consent-settings{min-height:32px;padding:.3rem .7rem;cursor:pointer;border:1px solid #aaa;border-radius:4px;background:#fff;color:#222;font:14px/1.4 system-ui,sans-serif}',
  '.forma-consent-prompt button+button{margin-left:.5rem}.forma-consent-settings{margin:.6rem}',
  '.forma-consent-prompt[hidden],.forma-consent-settings[hidden]{display:none!important}',
].join('\n');
