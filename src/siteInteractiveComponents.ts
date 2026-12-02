import type { SliderLabels } from '../shared/aiLayout';
import { element, type ElementNode } from './model';

function starterContent(index: number) {
  return [
    element('h3', 'Título', { text: 'Diapositiva ' + index }),
    element('p', 'Contenido', { text: 'Añade el contenido de esta diapositiva.' }),
  ];
}

interface SliderNavigation {
  paginationLabel?: string;
  previousIcon?: ElementNode;
  nextIcon?: ElementNode;
}

export function nativeSiteSlider(slides?: ElementNode[],
  labels: SliderLabels = { name: 'Carrusel', previous: 'Anterior', next: 'Siguiente' }, navigation: SliderNavigation = {}): ElementNode {
  const contents = slides?.map(slide => [slide]) ?? [1, 2].map(starterContent);
  const control = (label: string, direction: 'prev' | 'next', icon?: ElementNode) => element('button', label, {
    ...(icon ? { children: [icon] } : { text: label }),
    attrs: { type: 'button', ['data-slide-' + direction]: '', ...(icon && { 'aria-label': label }) },
  });
  return element('div', labels.name, { attrs: { 'data-widget': 'slider', 'aria-label': labels.name }, children: [
    element('div', 'Diapositivas', { attrs: { 'data-slides': '' }, children: contents.map((children, index) =>
      element('div', 'Diapositiva ' + (index + 1), { attrs: { 'data-slide': '' }, children })) }),
    element('div', 'Controles del carrusel', { attrs: { 'data-slide-controls': '' }, children: [
      control(labels.previous, 'prev', navigation.previousIcon),
      ...(navigation.paginationLabel ? [element('div', navigation.paginationLabel, { attrs: {
        'data-slide-pagination': '', role: 'group', 'aria-label': navigation.paginationLabel,
      } })] : []),
      element('span', 'Posición', { ...(navigation.paginationLabel && contents.length > 0 && { text: contents.length + ' diapositivas' }),
        attrs: { 'data-slide-status': '', 'aria-live': 'polite', 'aria-atomic': 'true' } }),
      control(labels.next, 'next', navigation.nextIcon),
    ] }),
  ] });
}

function hasTabStop(node: ElementNode): boolean {
  const { attrs, kind } = node;
  if ('hidden' in attrs || 'disabled' in attrs) return false;
  const native = (kind === 'a' && Boolean(attrs.href || node.pageLink || node.bindings?.href)) ||
    ['button', 'input', 'select', 'textarea', 'summary'].includes(kind);
  return (attrs.tabindex === undefined ? native : Number(attrs.tabindex) >= 0) || node.children.some(hasTabStop);
}

export function withCardHover(card: ElementNode): ElementNode {
  return { ...card, attrs: { ...card.attrs, 'data-card-hover': 'lift', ...(!hasTabStop(card) && { tabindex: '0' }) } };
}

export const cardHoverStyles = `
[data-card-hover="lift"]:focus-within { outline: 2px solid currentColor; outline-offset: 3px; }
@media (hover: hover) and (pointer: fine) {
  [data-card-hover="lift"]:hover { outline: 2px solid currentColor; outline-offset: 3px; }
}
@media (prefers-reduced-motion: no-preference) {
  [data-card-hover="lift"] { transition: translate 160ms ease; }
  [data-card-hover="lift"]:focus-within { translate: 0 -3px; }
}
@media (prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine) {
  [data-card-hover="lift"]:hover { translate: 0 -3px; }
}`;
