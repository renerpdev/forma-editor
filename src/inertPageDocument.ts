import type { previewSite } from './render';
import { siteLanguage } from './siteMetadata';
import { bindSite } from './siteWidgets';
import { bindStorefront, type StoreSession } from './storefront';

const reviewControls = [
  '[data-widget="navbar"] [data-menu]',
  '[data-announcement-strip] [data-announcement-pause]',
  '[data-widget="slider"] [data-slide-prev]', '[data-widget="slider"] [data-slide-next]',
  '[data-widget="tabs"] [data-tab-label]', '[data-widget="lightbox"] [data-lightbox-open]',
  '[data-disclosure] [data-disclosure-open]', '[data-disclosure] [data-disclosure-close]',
].join(',');

export function focusPageFragment(doc: Document, fragment: string) {
  const target = /^[\w-]+$/.test(fragment) ? doc.getElementById(fragment) : null;
  if (!target) return;
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start' });
}

export function bindInertNavigation(frame: HTMLIFrameElement, paths: readonly string[], onPage: (path: string, fragment?: string) => void, shopSession?: StoreSession) {
  const doc = frame.contentDocument;
  if (!doc) return;
  const releaseWidgets = bindSite(doc, true);
  const releaseShop = shopSession && bindStorefront(doc, shopSession);
  if (releaseShop) doc.defaultView?.addEventListener('pagehide', releaseShop, { once: true });
  doc.defaultView?.addEventListener('pagehide', releaseWidgets, { once: true });
  doc.addEventListener('click', event => {
    const anchor = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]');
    if (!anchor) return;
    event.preventDefault();
    const destination = anchor.dataset.route;
    if (destination) {
      if (paths.includes(destination)) {
        doc.defaultView?.scrollTo(0, 0);
        onPage(destination, anchor.dataset.routeFragment);
      }
      return;
    }
    const href = anchor.getAttribute('href') ?? '';
    if (href.startsWith('#')) focusPageFragment(doc, href.slice(1));
  });
}

export function inertDocument(html: string, thumbnail = false, navigation?: readonly string[], motionControls = false) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,base,meta,link').forEach(el => el.remove());
  doc.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
  if (!thumbnail) doc.querySelectorAll<HTMLInputElement>('input,button,textarea,select').forEach(el => {
    const isReviewControl = navigation && el.matches('button[type="button"]') && el.matches(reviewControls);
    const storeControl = navigation && el.closest('[data-shop-id]') && el.matches(
      '[data-shop-open],[data-shop-close],[data-shop-rail-step],[data-shop-add],[data-shop-query],[data-shop-sort],[data-shop-clear],[data-shop-review],[data-shop-confirm],[data-shop-back],[data-shop-review-sort],[data-shop-review-score]');
    const motionButton = motionControls && el.matches('button[type="button"][data-forma-motion]:not([command], [popovertarget])');
    if (!isReviewControl && !storeControl && !motionButton) el.disabled = true;
  });
  doc.querySelectorAll('a').forEach(el => {
    if (el.dataset.route && navigation?.includes(el.dataset.route)) {
      el.setAttribute('href', '#');
      el.removeAttribute('target');
    } else if (navigation && /^#[\w-]+$/.test(el.getAttribute('href') ?? '')) {
      el.removeAttribute('target');
    } else { el.tabIndex = -1; el.removeAttribute('href'); }
  });
  if (thumbnail) {
    const referrer = doc.createElement('meta');
    referrer.name = 'referrer'; referrer.content = 'no-referrer';
    doc.head.prepend(referrer);
    doc.querySelectorAll('[referrerpolicy]').forEach(el => el.setAttribute('referrerpolicy', 'no-referrer'));
    doc.querySelector('img')?.setAttribute('loading', 'eager');
    for (const media of doc.querySelectorAll('audio,video')) {
      media.removeAttribute('autoplay');
      media.setAttribute('preload', 'none');
    }
  }
  const policy = doc.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data: blob: http: https:; font-src data: blob: http: https:; media-src blob: http: https:; frame-src 'none'; form-action 'none'; base-uri 'none'";
  doc.head.prepend(policy);
  return doc;
}

export function inertPageDocument(output: ReturnType<typeof previewSite>, language: string | undefined, options: {
  pageStyles?: boolean; viewCss?: string; thumbnail?: boolean; navigation?: readonly string[]; motionControls?: boolean;
} = {}) {
  const doc = inertDocument(output.html, options.thumbnail, options.navigation, options.motionControls);
  doc.documentElement.lang = siteLanguage(language) || 'es';
  if (!options.navigation) doc.documentElement.setAttribute('data-navbar-reference', '');
  const style = doc.createElement('style');
  style.textContent = output.css + '\nhtml,body{min-height:100%;}html{overflow:hidden;}:where(body){margin:0;}';
  doc.head.append(style);
  // The review frame admits inline CSS only. Parse author fragments in inert template contents.
  const styleFragments = options.pageStyles ? [[output.customCode?.head, doc.head], [output.customCode?.body, doc.body]] as const : [];
  for (const [code, target] of styleFragments) {
    if (!code) continue;
    const template = document.createElement('template');
    template.innerHTML = code;
    for (const source of template.content.querySelectorAll('style')) {
      if (source.type && source.type.toLowerCase() !== 'text/css') continue;
      const sheet = doc.createElement('style');
      if (source.media) sheet.media = source.media;
      sheet.textContent = source.textContent;
      target.append(sheet);
    }
  }
  if (options.viewCss) {
    const view = doc.createElement('style');
    view.textContent = options.viewCss;
    doc.head.append(view);
  }
  return '<!doctype html>' + doc.documentElement.outerHTML;
}
