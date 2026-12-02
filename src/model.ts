import type { CmsProperty, ContentProperty, CustomAttribute } from '../shared/elementBindings';
import type { CommentThread } from './comments';
import type { VariableCollection } from './designVariables';
import type { ExtraBlockId } from './elementBlocks';
import type { ElementCode } from './customElements';
import type { PagePublicationSettings } from '../shared/pageSettings';
import type { SiteSeoSettings } from '../shared/siteSeo';
import type { SiteFontFamily } from '../shared/siteFonts';
import type { ComponentVariant } from '../shared/componentVariants';
export type { ComponentVariant } from '../shared/componentVariants';
import { cascadeDevices, type Device, type LargeDevice } from '../shared/breakpoints';
export { breakpoints, type Device } from '../shared/breakpoints';

export type Styles = Record<string, string>;
export const gridPreset = { columns: 'repeat(2, minmax(0, 1fr))', rows: 'repeat(2, auto)', gap: '16px' } as const;
export type Rules = Partial<Record<Device, Styles>>;
export const headingTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
export type Kind =
  | 'body' | 'header' | 'nav' | 'main' | 'section' | 'div' | 'aside' | 'footer' | 'article' | 'dialog' | 'figure' | 'figcaption'
  | (typeof headingTags)[number] | 'p' | 'blockquote' | 'a' | 'span' | 'img' | 'hr'
  | 'form' | 'label' | 'input' | 'textarea' | 'button'
  | 'video' | 'youtube' | 'select' | 'option' | 'details' | 'summary' | 'pre' | 'code' | 'custom-element' | 'code-embed'
  | 'table' | 'tbody' | 'tr' | 'th' | 'td' | 'ul' | 'ol' | 'li' | 'collection' | 'collection-item' | 'instance';

export type ContentProp = ContentProperty;

export interface ElementNode {
  id: string;
  kind: Kind;
  name: string;
  text?: string;
  attrs: Record<string, string>;
  classes: string[];
  styles: Rules;
  children: ElementNode[];
  customTag?: string;
  customText?: string;
  hasContent?: boolean;
  code?: ElementCode;
  options?: { id?: string; label: string; value: string }[];
  pageLink?: string;
  componentId?: string;
  values?: Record<string, string>;
  collectionId?: string;
  bindings?: Partial<Record<CmsProperty | 'description' | 'image' | 'title', string>>;
  customAttributes?: CustomAttribute[];
}

export interface Component {
  id: string;
  name: string;
  root: ElementNode;
  fields: { nodeId: string; prop: ContentProp; label: string }[];
  variants?: ComponentVariant[];
}


export interface Page extends PagePublicationSettings {
  id: string;
  name: string;
  path: string;
  seoTitle: string;
  description: string;
  collectionId?: string;
  kind?: 'template' | 'not-found';
  comments?: CommentThread[];
  nodes: ElementNode[];
}

export interface PageFolder {
  path: string;
  name: string;
}

export interface AssetFolder {
  id: string;
  name: string;
}

export const cmsFieldTypes = ['text', 'richtext', 'image', 'images', 'video', 'link', 'email', 'phone', 'number',
  'datetime', 'switch', 'color', 'option', 'file', 'reference', 'references', 'longtext'] as const;
export type CmsFieldType = typeof cmsFieldTypes[number];

export interface Field {
  key: string;
  name: string;
  type: CmsFieldType;
  groupId?: string;
  required?: boolean;
  options?: string[];
  collectionId?: string;
}

export interface Entry {
  id: string;
  slug: string;
  values: Record<string, string>;
  archived?: boolean;
  noIndex?: boolean;
}

export interface Collection {
  id: string;
  name: string;
  fields: Field[];
  fieldGroups?: { id: string; name: string }[];
  entries: Entry[];
}

export interface Project {
  version: 1 | 2;
  name: string;
  domain: string;
  hosting: 'static' | 'vercel';
  language?: string;
  favicon?: string;
  seo?: SiteSeoSettings;
  fonts?: SiteFontFamily[];
  pages: Page[];
  pageFolders?: PageFolder[];
  assetFolders?: AssetFolder[];
  variableCollections?: VariableCollection[];
  largeBreakpoints?: LargeDevice[];
  components: Component[];
  classes: Record<string, Rules>;
  collections: Collection[];
}

export type SiteSettings = Pick<Project, 'name' | 'domain' | 'hosting' | 'language' | 'favicon' | 'seo' | 'fonts'>;

export const id = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16)).join('-');
export const lowerSlug = (value: string) =>
  value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export function routePath(value: string) {
  const parts = value.split('/').map(lowerSlug).filter(Boolean);
  return parts.length ? `/${parts.join('/')}/` : '/';
}

export function element(kind: Kind, name: string, props: Partial<ElementNode> = {}): ElementNode {
  return { id: id(), kind, name, attrs: {}, children: [], classes: [], styles: {}, ...props };
}

export const textKinds: Kind[] = [...headingTags, 'p', 'blockquote', 'a', 'span', 'label', 'button', 'td', 'th', 'code', 'summary'];
export const containers: Kind[] = ['header', 'nav', 'main', 'section', 'div', 'aside', 'footer', 'article', 'figure', 'figcaption', 'dialog', 'details', 'pre', 'custom-element', 'form', 'table', 'tbody', 'tr', 'ul', 'ol', 'li', 'collection', 'collection-item'];
export const classNamePattern = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
export const cssKeyPattern = /^(--[a-zA-Z0-9_-]+|[a-z][a-z0-9-]*)$/;
const cssValuePattern = /^[^{};<>\u0000-\u001f]*$/;

// Embedded raster images contain one semicolon in their MIME header.
export function validCssValue(value: string) {
  if (cssValuePattern.test(value)) return true;
  const withoutImages = value.replace(/url\(\s*(["']?)data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z\d+/=]+\1\s*\)/gi, 'url("")');
  return cssValuePattern.test(withoutImages);
}

export interface Position {
  targetId: string | null;
  side: 'inside' | 'before' | 'after';
}

export function resolveValue(rules: Rules, device: Device, key: string) {
  for (const ancestor of cascadeDevices(device).reverse()) {
    const value = rules[ancestor]?.[key];
    if (value !== undefined) return value;
  }
  return '';
}

export function propertyOf(node: ElementNode, prop: ContentProp) {
  return prop === 'text' ? node.text ?? '' : node.attrs[prop] ?? '';
}

export const storageKey = 'forma-editor.project.v1';

type BasicBlockId = 'section' | 'div' | 'grid' | 'header' | 'footer' | 'heading' | 'text' | 'paragraph' | 'quote' | 'image' | 'link' | 'divider' | 'form' | 'input' | 'textarea' | 'button' | 'table' | 'collection' | 'split' | 'popover' | 'dialog';

export type BlockId = BasicBlockId | ExtraBlockId | 'navbar' | 'slider';

export function makeBlock(name: BasicBlockId, collectionId?: string): ElementNode {
  switch (name) {
    case 'popover':
    case 'dialog': {
      const title = name === 'dialog' ? 'Diálogo' : 'Popover';
      return element('div', title, { attrs: { 'data-disclosure': name }, children: [
        element('button', 'Botón de apertura', { text: 'Abrir ' + title.toLowerCase(), attrs: { type: 'button', 'data-disclosure-open': 'true', 'aria-haspopup': 'dialog' } }),
        element(name === 'dialog' ? 'dialog' : 'div', 'Panel de ' + title.toLowerCase(), {
          attrs: { 'data-disclosure-panel': 'true', 'aria-label': title, ...(name === 'popover' ? { popover: 'auto', role: 'dialog' } : {}) },
          styles: { desktop: { padding: '20px', 'max-width': 'min(420px, 90vw)' } },
          children: [element('p', 'Contenido', { text: 'Escribe el contenido aquí.' }),
            element('button', 'Botón de cierre', { text: 'Cerrar', attrs: { type: 'button', 'data-disclosure-close': 'true' } })],
        }),
      ] });
    }
    case 'section': return element('section', 'Sección', { styles: { desktop: { 'min-height': '72px', padding: '24px' } } });
    case 'div': return element('div', 'Contenedor', { styles: { desktop: { 'min-height': '56px' } } });
    case 'grid': return element('div', 'Cuadrícula', { styles: {
      desktop: { display: 'grid', 'grid-template-columns': gridPreset.columns, 'grid-template-rows': gridPreset.rows, gap: gridPreset.gap, 'min-height': '56px' },
      mobile: { 'grid-template-columns': '1fr' },
    } });
    case 'split': return element('section', 'Texto e imagen', {
      classes: ['forma-grid'],
      children: [
        element('div', 'Contenido', { children: [makeBlock('heading'), makeBlock('paragraph'), makeBlock('link')] }),
        makeBlock('image'),
      ],
    });
    case 'header': return element('header', 'Encabezado', { children: [element('p', 'Marca', { text: 'Mi sitio' })] });
    case 'footer': return element('footer', 'Pie de página', { children: [element('p', 'Copyright', { text: '© Mi sitio' })] });
    case 'heading': return element('h2', 'Título', { text: 'Nuevo título' });
    case 'text': return element('span', 'Texto en línea', { text: 'Texto en línea' });
    case 'paragraph': return element('p', 'Texto', { text: 'Escribe tu texto aquí.' });
    case 'quote': return element('blockquote', 'Cita', { text: 'Escribe tu cita aquí.' });
    case 'image': return element('img', 'Imagen', { attrs: { alt: '' } });
    case 'link': return element('a', 'Enlace', { text: 'Nuevo enlace', attrs: { href: '#' } });
    case 'divider': return element('hr', 'Separador');
    case 'input': return element('input', 'Campo de texto', { attrs: { type: 'text', name: 'campo', placeholder: 'Tu respuesta', 'aria-label': 'Tu respuesta' } });
    case 'textarea': return element('textarea', 'Área de texto', { attrs: { name: 'mensaje', placeholder: 'Tu mensaje', 'aria-label': 'Tu mensaje' } });
    case 'button': return element('button', 'Botón', { text: 'Continuar', attrs: { type: 'button' } });
    case 'form': return element('form', 'Formulario', {
      attrs: { method: 'post' },
      styles: { desktop: { display: 'grid', gap: '12px', 'max-width': '540px' } },
      children: [
        element('input', 'Correo electrónico', { attrs: { name: 'email', type: 'email', required: 'true', placeholder: 'Tu correo electrónico', 'aria-label': 'Correo electrónico' } }),
        element('textarea', 'Mensaje', { attrs: { name: 'mensaje', placeholder: 'Tu mensaje', 'aria-label': 'Mensaje' } }),
        element('button', 'Enviar', { text: 'Enviar', attrs: { type: 'submit' } }),
      ],
    });
    case 'table': return element('table', 'Tabla', {
      children: [element('tbody', 'Cuerpo de tabla', { children: [
        element('tr', 'Encabezado de tabla', { children: [element('th', 'Columna 1', { text: 'Columna 1' }), element('th', 'Columna 2', { text: 'Columna 2' })] }),
        element('tr', 'Fila', { children: [element('td', 'Celda', { text: 'Dato 1' }), element('td', 'Celda', { text: 'Dato 2' })] }),
      ] })],
    });
    case 'collection': return element('collection', 'Lista CMS', { collectionId });
  }
}

export type DragItem = { type: 'block'; block: BlockId } | { type: 'layout'; layoutId: string }
  | { type: 'node'; nodeId: string } | { type: 'component'; componentId: string } | { type: 'asset'; assetId: string };
export const dragType = 'application/x-forma-editor';

export function startDrag(event: DataTransfer, item: DragItem) {
  event.effectAllowed = item.type === 'node' ? 'move' : 'copy';
  event.setData(dragType, JSON.stringify(item));
  event.setData('text/plain', 'Elemento de Forma');
}

export function readDrag(data: DataTransfer | null): DragItem | null {
  try {
    const value = data?.getData(dragType);
    if (value) return JSON.parse(value) as DragItem;
  } catch {
    return null;
  }
  return null;
}
