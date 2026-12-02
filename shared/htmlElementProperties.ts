import type { ContentProperty } from './elementBindings';

export function htmlElementTag(node: { kind: string; customTag?: string }) {
  switch (node.kind) {
    case 'custom-element': return (node.customTag || 'div').toLowerCase();
    case 'collection-item': return 'article';
    case 'collection': case 'code-embed': case 'youtube': return 'div';
    default: return node.kind.toLowerCase();
  }
}

const textTypes = ['text', 'search', 'url', 'tel', 'email', 'password'];
const dateTypes = ['date', 'month', 'week', 'time', 'datetime-local'];
const numericTypes = [...dateTypes, 'number', 'range'];
const choiceTypes = ['checkbox', 'radio'];
const submitTypes = ['submit', 'image'];
const inputTypes = new Set([...textTypes, ...numericTypes, ...choiceTypes, ...submitTypes, 'hidden', 'color', 'file', 'reset', 'button']);

export function inputTypeKeyword(value?: string | null) {
  const keyword = typeof value === 'string' ? value.toLowerCase() : undefined;
  return keyword && inputTypes.has(keyword) ? keyword : undefined;
}

// Type-dependent content attributes from HTML's table of input states.
// https://html.spec.whatwg.org/multipage/input.html#the-input-element
const inputAttributeTypes: Record<string, readonly string[]> = {
  accept: ['file'], capture: ['file'], alpha: ['color'], colorspace: ['color'], switch: ['checkbox'],
  alt: ['image'], src: ['image'], width: ['image'], height: ['image'],
  autocomplete: ['hidden', ...textTypes, ...numericTypes, 'color'],
  checked: choiceTypes, dirname: ['hidden', ...textTypes, 'submit'],
  formaction: submitTypes, formenctype: submitTypes, formmethod: submitTypes, formnovalidate: submitTypes, formtarget: submitTypes,
  list: ['text', 'search', 'url', 'tel', 'email', ...numericTypes, 'color'],
  max: numericTypes, min: numericTypes, step: numericTypes,
  maxlength: textTypes, minlength: textTypes, pattern: textTypes, size: textTypes,
  multiple: ['email', 'file'], placeholder: [...textTypes, 'number'],
  popovertarget: [...submitTypes, 'reset', 'button'], popovertargetaction: [...submitTypes, 'reset', 'button'],
  readonly: [...textTypes, ...dateTypes, 'number'], required: [...textTypes, ...dateTypes, 'number', ...choiceTypes, 'file'],
};

// Global attributes and extension names have no tag restriction. Only known
// element-specific names enter this index. An autonomous custom element owns its API.
// https://html.spec.whatwg.org/multipage/indices.html#attributes-3
const attributesByTag: Record<string, string> = {
  a: 'href target download ping rel hreflang type referrerpolicy',
  area: 'alt coords shape href target download ping rel referrerpolicy',
  audio: 'src crossorigin preload autoplay loading loop muted controls controlslist disableremoteplayback',
  base: 'href target', blockquote: 'cite',
  button: 'command commandfor disabled form formaction formenctype formmethod formnovalidate formtarget name popovertarget popovertargetaction type value',
  canvas: 'width height', col: 'span', colgroup: 'span', data: 'value', del: 'cite datetime',
  details: 'name open', dialog: 'open closedby', embed: 'src type width height', fieldset: 'disabled form name',
  form: 'accept-charset action autocomplete enctype method name novalidate rel target',
  iframe: 'src srcdoc name sandbox allow allowfullscreen width height referrerpolicy loading',
  img: 'alt src srcset sizes crossorigin usemap ismap controls width height referrerpolicy decoding loading fetchpriority',
  input: 'disabled form name type value ' + Object.keys(inputAttributeTypes).join(' '),
  ins: 'cite datetime', label: 'for', li: 'value',
  link: 'href crossorigin rel as media hreflang type sizes imagesrcset imagesizes referrerpolicy integrity blocking color disabled fetchpriority',
  map: 'name', meta: 'name http-equiv content charset media', meter: 'value min max low high optimum',
  object: 'data type name form width height', ol: 'reversed start type', optgroup: 'disabled label',
  option: 'disabled label selected value', output: 'for form name', progress: 'value max', q: 'cite',
  script: 'src type nomodule async defer crossorigin integrity referrerpolicy blocking fetchpriority',
  select: 'autocomplete disabled form multiple name required size', slot: 'name',
  source: 'type media src srcset sizes width height', style: 'media blocking', td: 'colspan rowspan headers',
  template: 'for shadowrootmode shadowrootdelegatesfocus shadowrootserializable shadowrootslotassignment shadowrootclonable shadowrootcustomelementregistry',
  textarea: 'autocomplete cols dirname disabled form maxlength minlength name placeholder readonly required rows wrap',
  th: 'colspan rowspan headers scope abbr', time: 'datetime', track: 'default kind label src srclang',
  video: 'src crossorigin poster preload autoplay playsinline loading loop muted controls width height controlslist disablepictureinpicture disableremoteplayback',
};

const tagsByAttribute = new Map<string, Set<string>>();
for (const [tag, names] of Object.entries(attributesByTag)) {
  for (const name of names.split(' ')) {
    let tags = tagsByAttribute.get(name);
    if (!tags) tagsByAttribute.set(name, tags = new Set());
    tags.add(tag);
  }
}

export interface HtmlAttributeContext {
  type?: string | null;
  fieldName?: string | null;
  parentTag?: string;
  containsColumns?: boolean;
}

export function htmlAttributeContext(element?: Element, type?: string | null, fieldName?: string | null): HtmlAttributeContext {
  const htmlNamespace = 'http://www.w3.org/1999/xhtml';
  const parent = element?.parentElement;
  return {
    type, fieldName,
    parentTag: parent?.namespaceURI === htmlNamespace ? parent.localName : undefined,
    containsColumns: element?.localName === 'colgroup' && element.getElementsByTagNameNS(htmlNamespace,'col').length > 0,
  };
}

export function supportsHtmlAttribute(tag: string, name: string, context: HtmlAttributeContext = {}): boolean {
  tag = tag.toLowerCase();
  name = name.toLowerCase();
  if (tag.includes('-') || tag === 'embed') return true;
  const tags = tagsByAttribute.get(name);
  if (!tags) return true;
  if (!tags.has(tag)) return false;
  const { type, fieldName, parentTag } = context;
  if (tag === 'source') {
    if (parentTag === 'picture' && name === 'src') return false;
    if ((parentTag === 'audio' || parentTag === 'video') && ['srcset','sizes','width','height'].includes(name)) return false;
  }
  if (tag === 'li' && name === 'value' && (parentTag === 'ul' || parentTag === 'menu')) return false;
  if (tag === 'colgroup' && name === 'span' && context.containsColumns) return false;
  if (tag === 'input') {
    const state = inputTypeKeyword(type) ?? 'text';
    if (name === 'value') return state !== 'file' && state !== 'image' && !(state === 'hidden' && fieldName?.toLowerCase() === '_charset_');
    return !Object.hasOwn(inputAttributeTypes, name) || inputAttributeTypes[name].includes(state);
  }
  if (tag === 'button' && ['formaction', 'formenctype', 'formmethod', 'formnovalidate', 'formtarget'].includes(name))
    return !['button', 'reset'].includes(type?.toLowerCase() ?? '');
  return true;
}

// These content models admit only specific child elements or no content at all.
const noDirectText = new Set(('area base br col embed hr img input link meta source track wbr ' +
  'colgroup dl hgroup menu ol optgroup picture select table tbody tfoot thead tr ul').split(' '));
export function supportsDirectHtmlText(tag: string) {
  return !noDirectText.has(tag.toLowerCase());
}

export function supportsContentProperty(tag: string, property: ContentProperty, editableText: boolean, type?: string | null) {
  if (property === 'text') return editableText && supportsDirectHtmlText(tag);
  if (property === 'href') return tag === 'a' || tag === 'area';
  // Forma's src and alt content fields represent an image, including an image submit button.
  return tag === 'img' || (tag === 'input' && inputTypeKeyword(type) === 'image');
}
