import animeBundle from '../node_modules/animejs/dist/bundles/anime.umd.min.js?raw';
import animeNotices from '../public/ANIMEJS_NOTICES.txt?raw';
import { bindMotion, motionTimelines, motionDeviceQueries } from './motionPlayback';
import { createTextReveal } from './textReveal';

// The official classic build runs in an opaque iframe and directly from a downloaded ZIP.
export const engineScript = '/*!\n' + animeNotices + '\n*/\n' + animeBundle;
export { animeNotices };
export const playerScript = `(${bindMotion.toString()})(document, JSON.parse(document.querySelector('script[data-forma-secuencias]').textContent), (${motionTimelines.toString()})(window.anime.createTimeline, (${createTextReveal.toString()})), ${JSON.stringify(motionDeviceQueries)});\n`;
