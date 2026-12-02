import type { Component, ComponentDefinition } from 'grapesjs';
import { codeEmbedType, customElementType, youtubeType } from './customElements';

const text = (tagName: string, name: string, value: string, attributes: Record<string, string> = {}): ComponentDefinition => ({
  type: tagName === 'a' ? 'link' : 'text', tagName, name, attributes, droppable: false,
  components: [{ type: 'textnode', content: value }],
});
const box = (tagName: string, name: string, attributes: Record<string, string>, components: ComponentDefinition[]): ComponentDefinition =>
  ({ type: 'default', tagName, name, attributes, components });
const button = (name: string, attributes: Record<string, string>) => text('button', name, name, { type: 'button', ...attributes });
const widget = (name: string, kind: string, components: ComponentDefinition[], tag = 'div') => box(tag, name, { 'data-widget': kind }, components);
const input = (type: string, name: string, attributes: Record<string, string>): ComponentDefinition => ({
  type: 'default', tagName: 'input', name, droppable: false, attributes: { type, 'aria-label': name, ...attributes },
});
const video = (background: boolean): ComponentDefinition => ({
  type: 'default', tagName: 'video', name: background ? 'Vídeo de fondo' : 'Vídeo', droppable: false,
  attributes: { playsinline: '', preload: 'metadata', ...(background ? { muted: '', loop: '', autoplay: '' } : { controls: '' }) },
});
const listItem = (value: string): ComponentDefinition =>
  ({ ...box('li', 'Elemento de lista', {}, [text('span', 'Texto', value)]), draggable: 'ul, ol' });
const tab = (index: number) => box('section', 'Pestaña ' + index, { 'data-tab-item': '' }, [
  button('Pestaña ' + index, { 'data-tab-label': '' }),
  box('div', 'Panel de la pestaña', { 'data-tab-panel': '' }, [text('p', 'Contenido', 'Contenido de la pestaña ' + index + '.')]),
]);
const slide = (index: number) => box('div', 'Diapositiva ' + index, { 'data-slide': '' }, [
  text('h3', 'Título', 'Diapositiva ' + index), text('p', 'Contenido', 'Añade el contenido de esta diapositiva.'),
]);
const thumb = (): ComponentDefinition => box('button', 'Miniatura', { type: 'button', 'data-lightbox-open': '', 'aria-label': 'Ampliar imagen' },
  [{ type: 'image', tagName: 'img', name: 'Imagen de la galería', attributes: { alt: '' }, droppable: false }]);
export function selectOption(label: string, value: string): ComponentDefinition {
  return { type: 'default', tagName: 'option', name: label, selectable: false, draggable: false, droppable: false,
    layerable: false, attributes: { value }, components: [{ type: 'textnode', content: label }] };
}

const extraBlocks = {
  list: () => ({ ...box('ul', 'Lista', {}, [listItem('Primer elemento'), listItem('Segundo elemento')]), droppable: 'li' }),
  'list-item': () => listItem('Nuevo elemento'),
  dropdown: () => widget('Desplegable', 'dropdown', [
    text('summary', 'Título del desplegable', 'Más opciones'),
    box('div', 'Contenido del desplegable', {}, [text('a', 'Enlace', 'Ver más', { href: '#' })]),
  ], 'details'),
  tabs: () => widget('Pestañas', 'tabs', [tab(1), tab(2)]),
  video: () => video(false),
  'background-video': () => widget('Fondo de vídeo', 'background-video', [
    video(true), box('div', 'Contenido sobre el vídeo', {}, [text('h2', 'Título', 'Título de la sección')]),
  ], 'section'),
  youtube: (): ComponentDefinition => ({ type: youtubeType, name: 'YouTube' }),
  'google-map': (): ComponentDefinition => ({
    type:'default',tagName:'div',name:'Mapa de Google',droppable:false,
    attributes:{'data-widget':'google-map','data-map-lat':'0','data-map-lng':'0','data-map-zoom':'2',role:'region','aria-label':'Mapa'},
    components:[{type:'textnode',content:'Mapa de Google'}],
  }),
  lightbox: () => widget('Lightbox', 'lightbox', [thumb()]),
  label: () => text('label', 'Etiqueta', 'Etiqueta'),
  checkbox: () => input('checkbox', 'Casilla', { name: 'casilla', value: 'si' }),
  radio: () => input('radio', 'Opción', { name: 'grupo', value: 'opcion' }),
  select: (): ComponentDefinition => ({ ...box('select', 'Selector', { name: 'opcion', 'aria-label': 'Opciones' }, [
    selectOption('Primera opción', 'primera'), selectOption('Segunda opción', 'segunda'),
  ]), droppable: false }),
  submit: () => text('button', 'Botón de envío', 'Enviar', { type: 'submit' }),
  'code-block': () => box('pre', 'Bloque de código', {}, [text('code', 'Código visible', 'const saludo = "Hola";')]),
  'code-embed': (): ComponentDefinition => ({ type: codeEmbedType, name: 'Código embebido' }),
  'custom-element': (): ComponentDefinition => ({ type: customElementType, name: 'Elemento personalizado' }),
} satisfies Record<string, () => ComponentDefinition>;

export type ExtraBlockId = keyof typeof extraBlocks;
export function isExtraBlock(key: string): key is ExtraBlockId { return Object.hasOwn(extraBlocks, key); }
export const makeExtraBlock = (key: ExtraBlockId): ComponentDefinition => extraBlocks[key]();

export function appendWidgetItem(root: Component) {
  const children = root.components().models;
  const kind = root.getAttributes()['data-widget'];
  if (kind === 'navbar') {
    const row = children.find(child => 'data-navbar-inner' in child.getAttributes()) ?? root;
    const links = row.components().models.find(child => 'data-navigation' in child.getAttributes());
    return links?.append(text('a', 'Enlace', 'Nuevo enlace', { href: '#' }))[0];
  }
  if (kind === 'tabs') return root.append(tab(children.filter(child => 'data-tab-item' in child.getAttributes()).length + 1))[0];
  if (kind === 'lightbox') return root.append(thumb())[0];
  if (kind === 'slider') {
    const track = children.find(child => 'data-slides' in child.getAttributes());
    if (track) return track.append(slide(track.components().length + 1))[0];
  }
}
