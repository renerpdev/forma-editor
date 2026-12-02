import { nativeSiteSlider, withCardHover } from '../siteInteractiveComponents';
import { nativeSiteForm } from '../siteFormFields';
import { element, type Collection, type Page, type ElementNode } from '../model';
import { anchor, assembleTemplate, box, copy, image, page, rule, section, wrap, type ClassSheet } from './structure';
import type { Photo } from './media';

export function photography<K extends string>(brand: string, subjects: Record<K, string>): Record<K, Photo> {
  const entries = Object.entries<string>(subjects).map(([key, alt]) => [key, {
    src: '/media/plantillas/' + brand + '-' + key + '.webp', name: brand + '-' + key + '.webp', alt,
  }]);
  return Object.fromEntries(entries);
}

export const group = (name: string, classes: string, children: ElementNode[]) => box('div', name, classes, children);
export const title = (label: string, classes = '') => copy('h1', label, 'hero-title ' + classes);
export const heading = (label: string, classes = '') => copy('h2', label, 'section-title ' + classes);
export const body = (label: string, classes = '') => copy('p', label, 'body-text ' + classes);
export const eyebrow = (label: string) => copy('p', label, 'eyebrow');
export const band = (id: string, name: string, children: ElementNode[], layout = 'stack', classes = '') =>
  section(name, 'section-space ' + classes, [wrap(children, layout)], { id });
export const disclosure = (label: string, content: string) => box('details', label, 'disclosure', [
  copy('summary', label, 'summary-label'), body(content, 'disclosure-answer'),
]);
export function inquiry(id: string, name: string, button: string, emailOnly = false) {
  return nativeSiteForm(id, name, [
    ...(!emailOnly ? [{ type: 'text' as const, name: 'nombre', label: 'Nombre', required: true }] : []),
    { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
    ...(!emailOnly ? [{ type: 'textarea' as const, name: 'mensaje', label: 'Mensaje', required: true }] : []),
  ], button);
}
export const metric = (value: string, label: string) => group(label, 'metric', [copy('span', value, 'metric-value'), copy('span', label)]);
export const grid = (name: string, columns: number, children: ElementNode[]) => group(name, 'grid-' + columns, children);
export const buttonLink = (label: string, id: string, classes = 'site-cta') =>
  anchor(label, id, classes);

export function landingStyles(accent: string): ClassSheet {
  const columns = (count: number) => ({
    ...rule({ display: 'grid', 'grid-template-columns': 'repeat(' + count + ', minmax(0, 1fr))', gap: 'clamp(14px, 2vw, 30px)' },
      { 'grid-template-columns': count > 2 ? 'repeat(2, minmax(0, 1fr))' : '1fr' }),
    mobile: { 'grid-template-columns': '1fr' },
  });
  return {
    stack: rule({ display: 'grid', 'align-content': 'start', gap: 'clamp(18px, 2.5vw, 36px)', 'min-width': '0' }),
    compact: rule({ display: 'grid', gap: '10px', 'align-content': 'start', 'min-width': '0' }),
    center: rule({ display: 'grid', 'justify-items': 'center', 'text-align': 'center', gap: '20px' }),
    'grid-2': columns(2), 'grid-3': columns(3), 'grid-4': columns(4),
    eyebrow: rule({ color: accent, 'font-size': '.77rem', 'letter-spacing': '.12em', 'text-transform': 'uppercase', 'font-weight': '700' }),
    photo: rule({ display: 'block', width: '100%', height: 'auto', 'object-fit': 'cover' }),
    metric: rule({ display: 'grid', gap: '5px', 'align-content': 'center' }),
    'metric-value': rule({ 'font-size': 'clamp(1.6rem,3vw,3rem)', 'line-height': '1.1' }),
    disclosure: rule({ 'border-top': '1px solid currentColor', 'padding-block': '10px' }),
    'summary-label': rule({ cursor: 'pointer', 'font-weight': '700', 'padding-block': '5px' }),
    'disclosure-answer': rule({ 'margin-top': '8px' }),
  };
}

export function artworkCard(name: string, photo: Photo, note: string, content: string, action?: ElementNode) {
  return withCardHover(box('article', name, 'art-card', [
    image(photo, 'photo card-image'), group(name, 'compact card-copy', [
      ...(note ? [eyebrow(note)] : []), copy('h3', name, 'card-title'), body(content), ...(action ? [action] : []),
    ]),
  ]));
}
export const slideShow = (label: string, slides: ElementNode[]) =>
  nativeSiteSlider(slides, { name: label, previous: 'Anterior', next: 'Siguiente' });

export function landingPage(options: {
  name: string; description: string; theme: Parameters<typeof assembleTemplate>[1];
  sections: ElementNode[]; collectionPages?: Page[]; collections?: Collection[]; styles: ClassSheet; navigation: [string, string][];
  footer: Parameters<typeof assembleTemplate>[5];
}) {
  const { name, description, theme, sections, styles, navigation, footer } = options;
  return assembleTemplate(name, theme, {
    ...landingStyles(theme.accent),
    'art-card': rule({ display: 'grid', 'align-content': 'start', 'min-width': '0', overflow: 'hidden' }),
    'card-image': rule({ 'aspect-ratio': '4/3' }), 'card-copy': rule({ padding: '18px' }),
    'card-title': rule({ 'font-size': 'clamp(1.15rem,2vw,1.6rem)', 'line-height': '1.16' }),
    ...styles,
  }, [page('home', 'Inicio', '/', description, sections), ...(options.collectionPages ?? [])], navigation, footer, options.collections);
}

export function tabSet(label: string, panels: { label: string; children: ElementNode[] }[]) {
  return box('div', label, 'landing-tabs', panels.map(panel =>
    box('div', panel.label, '', [
      element('button', panel.label, { text: panel.label, classes: ['tab-button'], attrs: { type: 'button', 'data-tab-label': '' } }),
      box('div', panel.label, '', panel.children, { 'data-tab-panel': '' }),
    ], { 'data-tab-item': '' })), { 'data-widget': 'tabs', 'aria-label': label });
}

export function choiceForm(id: string, name: string, label: string, choices: readonly string[], submit: string, collectionId?: string) {
  return nativeSiteForm(id, name, [
    { type: 'select', name: 'opcion', label, choices, required: true, collectionId },
    { type: 'email', name: 'correo', label: 'Correo electrónico', required: true },
  ], submit);
}

export function datedChoiceForm(id: string, name: string, label: string, choices: readonly string[], submit: string,
  dates: readonly [start: string, end: string], collectionId?: string) {
  const form = choiceForm(id, name, label, choices, submit, collectionId);
  form.classes.push('booking-fields');
  const startId = id + '-inicio';
  form.children.splice(1, 0, ...dates.map((dateLabel, index) => {
    const field = index ? 'fin' : 'inicio';
    const inputId = id + '-' + field;
    return group(dateLabel, 'form-field', [
      element('label', dateLabel, { text: dateLabel, attrs: { for: inputId } }),
      element('input', dateLabel, { classes: ['form-input'], attrs: { type: 'date', name: field, id: inputId,
        required: '', ...(index ? { 'data-date-from': startId } : {}) } }),
    ]);
  }));
  return form;
}
