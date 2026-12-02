export const customElementType = 'forma-custom-element';
export const codeEmbedType = 'forma-code-embed';
export const youtubeType = 'forma-youtube';

export interface ElementCode { html: string; css: string; js: string }

export function elementCode(input: unknown): ElementCode {
  const source = input && typeof input === 'object' ? input as Partial<ElementCode> : {};
  return {
    html: typeof source.html === 'string' ? source.html : '',
    css: typeof source.css === 'string' ? source.css : '',
    js: typeof source.js === 'string' ? source.js : '',
  };
}

const htmlTags = new Set(('a abbr address article aside audio b bdi bdo blockquote br button caption cite code col colgroup data ' +
  'datalist dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr i img ' +
  'input ins kbd label legend li main mark menu meter nav ol optgroup option output p picture pre progress q rp rt ruby s samp ' +
  'search section select small source span strong sub summary sup table tbody td textarea tfoot th thead time tr track u ul var video wbr').split(' '));
export const voidTags = new Set('br col hr img input source track wbr'.split(' '));
const reservedNames = new Set('annotation-xml color-profile font-face font-face-src font-face-uri font-face-format font-face-name missing-glyph'.split(' '));
export function validCustomTag(tag: string) {
  return htmlTags.has(tag) || (/^[a-z][a-z\d]*(?:-[a-z\d]+)+$/.test(tag) && !reservedNames.has(tag));
}
export function customAttributeName(key: string) {
  return /^[a-z][a-z\d_.-]*$/.test(key) && !/^(?:on|data-(?:forma|gjs|cms)-)/.test(key) &&
    !['id','hidden','class','style','srcdoc','srcset','imagesrcset','is','xmlns','constructor','prototype',
      'http-equiv','nonce','contenteditable','draggable','data-widget','data-route','data-form-status','data-slide','data-slides',
      'data-youtube-player','data-youtube-url'].includes(key) && !/^data-(?:map-|tab-|slide-|lightbox-|dropdown-|dialog-|navbar-)/.test(key);
}

const controlledAttributes: Record<string, readonly string[]> = {
  img: ['src','alt'], a: ['href','target'], button: ['type'], label: ['for'], form: ['action','method','data-form-name'],
  input: ['type','name','value','checked','required','placeholder','aria-label'],
  select: ['name','required','aria-label'], textarea: ['name','required','placeholder','aria-label'],
  video: ['src','poster','aria-label','controls','autoplay','loop','muted'], youtube: ['data-youtube-url','aria-label'],
};
export function editableCustomAttribute(name: string, kind: string) {
  return customAttributeName(name) && !(Object.hasOwn(controlledAttributes,kind) && controlledAttributes[kind].includes(name));
}

export function youtubeId(value: string) {
  const valid = (key: string | null | undefined) => key && /^[a-zA-Z0-9_-]{11}$/.test(key) ? key : '';
  if (valid(value)) return value;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    const parts = url.pathname.split('/');
    if (url.hostname === 'youtu.be') return valid(parts[1]);
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)) return '';
    if (url.pathname === '/watch') return valid(url.searchParams.get('v'));
    if (['embed', 'shorts', 'live'].includes(parts[1])) return valid(parts[2]);
  } catch { /* An incomplete URL is editable in the inspector. */ }
  return '';
}
