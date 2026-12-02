import type { Styles } from './model';

export const spacingSides = ['top', 'right', 'bottom', 'left'] as const;
export type SpacingSide = typeof spacingSides[number];
export type SpacingKind = 'margin' | 'padding';
export interface SpacingControl { kind: SpacingKind; side: SpacingSide }
export type Modifiers = { altKey: boolean; shiftKey: boolean };
export const singleSide: Modifiers = { altKey: false, shiftKey: false };
export const kindLabels = { margin: 'Margen', padding: 'Relleno' };
const sideLabels = { top: 'superior', right: 'derecho', bottom: 'inferior', left: 'izquierdo' };
const opposite = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' } as const;
export const spacingLabel = ({ kind, side }: SpacingControl) => kindLabels[kind] + ' ' + sideLabels[side];
export const spacingProperty = ({ kind, side }: SpacingControl) => kind + '-' + side;
export function affectedSides(side: SpacingSide, modifiers: Modifiers, available: readonly SpacingSide[] = spacingSides): readonly SpacingSide[] {
  if (!available.includes(side)) return [];
  const sides = modifiers.shiftKey ? spacingSides : modifiers.altKey ? [side, opposite[side]] : [side];
  return sides.filter(edge => available.includes(edge));
}
export function spacingChanges({ kind, side }: SpacingControl, value: string, modifiers: Modifiers, available?: readonly SpacingSide[]): Styles {
  return Object.fromEntries(affectedSides(side, modifiers, available).map(edge => [kind + '-' + edge, value]));
}
export function sideDelta(side: SpacingSide, dx: number, dy: number) {
  switch (side) { case 'top': return -dy; case 'bottom': return dy; case 'left': return -dx; case 'right': return dx; }
}
export function numericLength(raw: string) {
  const match = /^(-?(?:\d+\.?\d*|\.\d+))([a-z]+|%)?$/i.exec(raw.trim());
  return match ? { amount: Number(match[1]), unit: match[2]?.toLowerCase() || 'px' } : undefined;
}
export const rounded = (value: number) => Number(value.toFixed(3));
export const scrubValue = (value: number, unit: string, kind: SpacingKind) => {
  const amount = kind === 'padding' ? Math.max(0,value) : value;
  return (unit === 'px' ? Math.round(amount) : rounded(amount)) + unit;
};

export function layoutParentBox(element: HTMLElement | undefined) {
  const view = element?.ownerDocument.defaultView;
  if (!view) return;
  for (let child = element; child?.parentElement; child = child.parentElement) {
    const parent = child.parentElement;
    const style = view.getComputedStyle(parent);
    if (parent.localName === 'details' && child !== parent.querySelector(':scope > summary')) {
      const content = view.getComputedStyle(parent, '::details-content');
      if (content.display && content.display !== 'contents') return { element: parent, style: content };
    }
    if (style.display !== 'contents') return { element: parent, style };
  }
}

// Measure in the selected element's own layout context without modifying its DOM or model.
function measureWithRule<T>(element: HTMLElement, measure: (style: CSSStyleDeclaration) => T) {
  const doc = element.ownerDocument;
  const path = [':root'];
  const parts: number[] = [];
  for (let node: Element = element; node.parentElement; node = node.parentElement) {
    parts.push(Array.prototype.indexOf.call(node.parentElement.children,node) + 1);
  }
  for (const index of parts.reverse()) path.push(':nth-child(' + index + ')');
  const sheet = new doc.defaultView!.CSSStyleSheet();
  const rule = sheet.cssRules[sheet.insertRule(path.join(' > ') + '{}')] as CSSStyleRule;
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets,sheet];
  try { return measure(rule.style); }
  finally { doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(item => item !== sheet); }
}

// Grid reports zero for used auto margins. Measuring the two alignments in the
// actual grid area also handles implicit tracks, spans, gaps and RTL.
function gridAutoMargins(element: HTMLElement, sides: readonly SpacingSide[]): Partial<Record<SpacingSide, number>> {
  const view = element.ownerDocument.defaultView;
  if (!view || !sides.length) return {};
  const grid = layoutParentBox(element)?.style;
  if (!grid || !['grid','inline-grid'].includes(grid.display)) return {};
  const box = element.getBoundingClientRect(), css = view.getComputedStyle(element);
  const pending = sides.filter(side => !parseFloat(css.getPropertyValue('margin-' + side)));
  if (!pending.length) return {};
  const horizontalWriting = grid.writingMode.startsWith('horizontal');
  const dimensions = { width: css.width, height: css.height };
  return measureWithRule(element, rule => {
    const alignments: string[] = [];
    for (const [start,end,size,align] of [
      ['left','right','width',horizontalWriting ? 'justify-self' : 'align-self'],
      ['top','bottom','height',horizontalWriting ? 'align-self' : 'justify-self'],
    ] as const) {
      if (!pending.includes(start) && !pending.includes(end)) continue;
      alignments.push(align);
      rule.setProperty(size,dimensions[size],'important');
      rule.setProperty('margin-' + start,'0px','important');
      rule.setProperty('margin-' + end,'0px','important');
      rule.setProperty(align,'start','important');
    }
    const first = element.getBoundingClientRect();
    for (const align of alignments) rule.setProperty(align,'end','important');
    const last = element.getBoundingClientRect();
    const used = { left: box.left - Math.min(first.left,last.left), right: Math.max(first.right,last.right) - box.right,
      top: box.top - Math.min(first.top,last.top), bottom: Math.max(first.bottom,last.bottom) - box.bottom };
    return Object.fromEntries(pending.map(side => [side, Math.max(0,used[side])]));
  });
}

export function dragLength(raw: string, element: HTMLElement, key: string) {
  const read = () => numericLength(element.ownerDocument.defaultView!.getComputedStyle(element).getPropertyValue(key));
  const used = read(), authored = numericLength(raw);
  if (raw === 'auto' && key.startsWith('margin-') && !used?.amount) {
    const side = key.slice(7) as SpacingSide;
    return { amount: gridAutoMargins(element,[side])[side] ?? 0, unit: 'px', factor: 1 };
  }
  if (authored) {
    if (authored.unit === 'px') return { ...authored, factor: 1 };
    const factor = measureWithRule(element, rule => {
      rule.setProperty(key,'100' + authored.unit,'important');
      const sample = read();
      return sample?.unit === 'px' ? sample.amount / 100 : 0;
    });
    if (factor > 0) return { ...authored, factor };
  }
  return { amount: used?.amount ?? authored?.amount ?? 0, unit: 'px', factor: 1 };
}

export interface SpacingFeedback {
  element: HTMLElement; kind: SpacingKind; sides: readonly SpacingSide[]; values?: Styles; autoMargins?: Partial<Record<SpacingSide, number>>;
}
export type SpacingFeedbackChange = SpacingFeedback | { element: HTMLElement; kind?: undefined };
export const spacingFeedbackEvent = 'forma:spacing-feedback';
export function indicateSpacing(element?: HTMLElement, kind?: SpacingKind, sides: readonly SpacingSide[] = [], values?: Styles) {
  if (!element) return;
  const autoMargins = kind === 'margin' ? gridAutoMargins(element,sides.filter(side => values?.['margin-' + side] === 'auto')) : undefined;
  const detail = kind ? { element, kind, sides, values, autoMargins } : { element };
  element.ownerDocument.dispatchEvent(new CustomEvent<SpacingFeedbackChange>(spacingFeedbackEvent, { detail }));
}
