import type { ElementNode } from './model';
import { htmlElementTag } from '../shared/htmlElementProperties';

export interface ElementStyleCapabilities {
  tag: string;
  rendered: boolean;
  childLayout: boolean;
  gridContainer: boolean;
  typography: 'content' | 'field' | 'none';
  textWrap: boolean;
  objectFit: boolean;
  inlineSizing: boolean;
  reason: string;
}

type StyleNode = Pick<ElementNode, 'kind' | 'customTag' | 'attrs' | 'text' | 'bindings' | 'customAttributes'>;
const nonVisualTags = new Set([
  'area', 'base', 'datalist', 'head', 'link', 'meta', 'noscript', 'param', 'script', 'source', 'style', 'template', 'title', 'track',
]);
const graphicalInputs = new Set(['checkbox', 'radio', 'color', 'range', 'image']);
const nativeFields = new Set(['input', 'select', 'textarea', 'option', 'optgroup']);
const embeddedMedia = new Set(['audio', 'canvas', 'embed', 'fencedframe', 'frame', 'iframe', 'img', 'object', 'video']);
const svgTextContainers = new Set(['svg', 'g', 'a', 'switch', 'text', 'tspan', 'textpath', 'use', 'foreignobject']);
const typographyTags = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'blockquote', 'q', 'pre', 'code', 'figcaption',
  'abbr', 'b', 'bdi', 'bdo', 'cite', 'del', 'dfn', 'em', 'i', 'ins', 'kbd', 'mark', 's', 'samp',
  'data', 'output', 'rp', 'rt', 'small', 'strong', 'sub', 'sup', 'time', 'u', 'var',
]);

function isTextElement(tag: string, node: StyleNode, element?: HTMLElement) {
  if (typographyTags.has(tag)) return true;
  // A link or label can instead be a layout wrapper around media, controls or other boxes.
  const textBlock = tag === 'div' && element?.getAttribute('data-gjs-type') === 'text';
  if (!textBlock && tag !== 'a' && tag !== 'label') return false;
  if (node.text !== undefined) return true;
  return !!element?.querySelectorAll && [...element.querySelectorAll('*')].every(child =>
    typographyTags.has(child.localName) || child.localName === 'br');
}

function elementTag(node: StyleNode, element?: HTMLElement) {
  const canvasTag = element?.localName;
  switch (node.kind) {
    case 'custom-element': return !node.customTag && canvasTag ? canvasTag : htmlElementTag(node);
    case 'instance': {
      if (node.customTag) return node.customTag;
      // GrapesJS wraps native frame and video views in a div for canvas selection.
      const viewType = element?.getAttribute('data-gjs-type');
      if (viewType === 'iframe') return 'iframe';
      if (viewType === 'video' && canvasTag === 'div') return element?.querySelector(':scope > :is(video, iframe)')?.localName || 'video';
      return canvasTag || 'div';
    }
    case 'collection-item':
    case 'collection':
    case 'code-embed':
    case 'youtube': return canvasTag || htmlElementTag(node);
    default: return htmlElementTag(node);
  }
}

function embeddedRaster(type: string | undefined, source: string | null | undefined) {
  const mime = (type?.split(';')[0] || /^data:([^;,]+)/i.exec(source ?? '')?.[1])?.trim().toLowerCase();
  if (mime) return mime.startsWith('image/') && mime !== 'image/svg+xml';
  const pathname = source?.split(/[?#]/, 1)[0] ?? '';
  return /\.(?:avif|bmp|gif|ico|jpe?g|png|webp)$/i.test(pathname);
}

export function isCustomListbox(element: Element | null | undefined): boolean {
  if (element?.localName !== 'select') return false;
  const select = element as HTMLSelectElement;
  return (select.multiple || select.size > 1) && select.ownerDocument.defaultView?.getComputedStyle(select).appearance === 'base-select';
}

function fieldLaysOutChildren(tag: string, element?: HTMLElement) {
  if (tag === 'select') return isCustomListbox(element);
  if ((tag !== 'option' && tag !== 'optgroup') || element?.localName !== tag || !element.closest) return false;
  const select = element.closest('select');
  if (!select) return !element.closest('datalist');
  const listbox = select.multiple || select.size > 1;
  if (tag === 'optgroup' && listbox) return true;
  // Native options draw their label. A customizable select uses their actual child nodes.
  const view = select.ownerDocument.defaultView;
  return !!view && view.getComputedStyle(select).appearance === 'base-select' &&
    (listbox || view.getComputedStyle(select, '::picker(select)').appearance === 'base-select');
}

export function elementStyleCapabilities(node: StyleNode, element?: HTMLElement): ElementStyleCapabilities {
  const tag = elementTag(node, element).toLowerCase();
  const attribute = (name: string) => node.attrs[name] ?? element?.getAttribute(name);
  const htmlElement = element?.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === tag ? element : undefined;
  const projected = (name: 'type' | 'controls') => node.bindings?.[name] || node.customAttributes?.some(row => row.name === name || row.nameField);
  const projectedType = tag === 'input' && projected('type') ? htmlElement?.getAttribute('type') : undefined;
  const type = (projectedType ?? attribute('type'))?.toLowerCase();
  const leaf: ElementStyleCapabilities = {
    tag, rendered: true, childLayout: false, gridContainer: false, typography: 'none', textWrap: false, objectFit: false, inlineSizing: false,
    reason: 'El contenedor determina la distribución de este elemento junto a sus hermanos.',
  };
  if (nonVisualTags.has(tag)) {
    return { ...leaf, rendered: false, reason: `La etiqueta <${tag}> aporta información al documento sin generar una caja visual.` };
  }
  if (tag === 'svg' || element?.namespaceURI === 'http://www.w3.org/2000/svg') {
    return { ...leaf, inlineSizing: ['svg', 'rect', 'image', 'use', 'foreignobject'].includes(tag), typography: svgTextContainers.has(tag) ? 'content' : 'none', textWrap: svgTextContainers.has(tag),
      reason: 'El gráfico posiciona su contenido con coordenadas SVG.' };
  }
  if (tag === 'input' && type === 'hidden') return { ...leaf, rendered: false, reason: 'Este campo oculto guarda un valor para el formulario.' };
  if (tag === 'audio') {
    const controls = htmlElement && projected('controls') ? htmlElement.getAttribute('controls') : attribute('controls');
    if (controls == null) return { ...leaf, rendered: false, reason: 'Activa los controles del audio para mostrar su reproductor.' };
  }
  if (attribute('data-widget') === 'google-map') return { ...leaf, reason: 'Google Maps controla la distribución interna del mapa.' };
  const field = nativeFields.has(tag);
  if (field || tag === 'meter' || tag === 'progress') {
    const fieldText = field && !(tag === 'input' && graphicalInputs.has(type ?? ''));
    const childLayout = fieldLaysOutChildren(tag, element);
    // Button labels can wrap; the value of a single-line text entry widget cannot.
    const textWrap = fieldText && (tag !== 'input' || ['button', 'reset', 'submit'].includes(type ?? ''));
    return { ...leaf, childLayout, gridContainer: childLayout, typography: fieldText ? 'field' : 'none', textWrap, objectFit: tag === 'input' && type === 'image',
      inlineSizing: tag !== 'option' && tag !== 'optgroup', reason: childLayout ? '' : 'El navegador distribuye el contenido de este control.' };
  }
  // An object without a resource renders its HTML fallback in the normal formatting model.
  const source = attribute(tag === 'object' ? 'data' : 'src');
  if (embeddedMedia.has(tag) && (tag !== 'object' || source || type)) {
    const fitted = ['img', 'video', 'canvas'].includes(tag) || (['object', 'embed'].includes(tag) && embeddedRaster(type, source));
    const image = tag === 'img' && element?.localName === 'img' ? element as HTMLImageElement : undefined;
    const fallback = Boolean(image?.complete && !image.naturalWidth && image.alt);
    return { ...leaf, inlineSizing: true, objectFit: fitted, typography: fallback ? 'content' : 'none', textWrap: fallback };
  }
  if (['br', 'wbr', 'hr', 'col'].includes(tag)) return leaf;
  // Text nodes become anonymous flex/grid items. A currently empty box can acquire children later.
  const text = isTextElement(tag, node, element);
  const textContent = tag !== 'picture' && tag !== 'colgroup';
  return { ...leaf, childLayout: true, gridContainer: !text, typography: textContent ? 'content' : 'none', textWrap: textContent,
    inlineSizing: tag === 'button' || tag === 'fieldset', reason: text ? 'Para organizar el texto en una cuadrícula, aplica Grid a su contenedor.' : '' };
}

// Keep useful outer display types on leaves, including the two-keyword spelling of inline-block.
const leafDisplays = new Set([
  'block', 'inline', 'inline-block', 'none', 'flow', 'block flow', 'flow block', 'inline flow', 'flow inline',
  'inline flow-root', 'flow-root inline', 'initial', 'inherit', 'unset', 'revert', 'revert-layer', 'revert-rule',
]);

export function supportsDisplay(profile: ElementStyleCapabilities, value: string): boolean {
  const display = value.replace(/\/\*[\s\S]*?\*\//g, ' ').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!display) return true;
  if (!profile.rendered) return false;
  if (/(?:^|[ -])grid(?:$| )/.test(display)) return profile.gridContainer;
  if (profile.childLayout) return true;
  if (profile.tag === 'col' && display === 'table-column') return true;
  return leafDisplays.has(display) || /^(?:var|env|attr|if)\(/.test(display);
}
