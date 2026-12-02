import type Lenis from 'lenis';
import lenisBundle from '../node_modules/lenis/dist/lenis.min.js?raw';
import lenisCss from '../node_modules/lenis/dist/lenis.css?raw';
import lenisLicense from '../node_modules/lenis/LICENSE?raw';

// This function runs in the site's own window, including opaque previews and file:// exports.
function startSiteScroll(Engine: typeof Lenis) {
  const key = Symbol.for('forma.siteScroll');
  const page = document as Document & { [key: symbol]: boolean };
  if (page[key]) return;
  page[key] = true;

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const navigationKeys = new Set(['Tab', ' ', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  let instance: Lenis | undefined;
  function stop() {
    instance?.destroy();
    instance = undefined;
  }
  function update() {
    if (motion.matches) stop();
    else instance ??= new Engine({
      autoRaf: true,
      anchors: true,
      allowNestedScroll: true,
      prevent: node => node.isContentEditable || node.matches('input, select, textarea, dialog, [popover]'),
    });
  }
  function start() {
    motion.addEventListener('change', update);
    update();
  }
  window.addEventListener('keydown', event => {
    if (!event.defaultPrevented && navigationKeys.has(event.key) && instance?.isScrolling === 'smooth') {
      // Release the wheel animation before the browser moves focus or scrolls for this key.
      instance.scrollTo(instance.actualScroll, { immediate: true });
    }
  });
  window.addEventListener('pagehide', () => {
    motion.removeEventListener('change', update);
    stop();
  });
  window.addEventListener('pageshow', start);
  start();
}

export { lenisLicense };
export const siteScrollCss = lenisCss + '\n@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto !important; } }\n';
export const siteScrollScript = '/*! Lenis\n' + lenisLicense + '\n*/\n' +
  lenisBundle.replace(/\/\/# sourceMappingURL=[^\n]*\s*$/, '') +
  '\n(' + startSiteScroll.toString() + ')(window.Lenis);\n';
