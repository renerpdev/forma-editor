import { layoutParentBox, spacingSides, type SpacingSide } from './spacing';
import { isCustomListbox } from './elementStyleCapabilities';

type LayoutItem = 'flex' | 'grid';
export type VerticalAlignmentContext = 'line' | 'cell';
export interface BoxContext {
  box: boolean;
  svgGraphic: boolean;
  blockContainer: boolean;
  blockLevel: boolean;
  plainInlineText: boolean;
  width: boolean;
  height: boolean;
  overflow: boolean;
  aspectRatio: boolean;
  transform: boolean;
  border: boolean;
  borderRadius: boolean;
  tableColumn: boolean;
  item: LayoutItem | undefined;
  gridPlacement: boolean;
  verticalAlign?: VerticalAlignmentContext;
  floating: boolean;
  clearing: boolean;
  autoMargins: boolean;
  margin: readonly SpacingSide[];
  padding: readonly SpacingSide[];
}

const noSides: readonly SpacingSide[] = [];
const horizontalSides = ['left', 'right'] as const;
const verticalSides = ['top', 'bottom'] as const;
const noBox: BoxContext = {
  box: false, svgGraphic: false, blockContainer: false, blockLevel: false, plainInlineText: false,
  width: false, height: false, overflow: false, aspectRatio: false, transform: false, border: false, borderRadius: false, tableColumn: false,
  item: undefined, gridPlacement: false, floating: false, clearing: false, autoMargins: false, margin: noSides, padding: noSides,
};
const svgNamespace = 'http://www.w3.org/2000/svg';
const svgGraphics = new Set(['a', 'circle', 'ellipse', 'foreignobject', 'g', 'image', 'line', 'path', 'polygon',
  'polyline', 'rect', 'svg', 'switch', 'text', 'textpath', 'tspan', 'use']);

function svgBoxContext(tag: string, element: Element): BoxContext {
  const graphic = svgGraphics.has(tag);
  const size = ['svg', 'rect', 'image', 'use', 'foreignobject'].includes(tag);
  const transformable = graphic || ['clippath', 'lineargradient', 'radialgradient', 'pattern'].includes(tag);
  return {
    ...noBox, svgGraphic: graphic, width: size, height: size,
    overflow: ['svg', 'text', 'marker', 'pattern', 'symbol', 'image', 'foreignobject'].includes(tag),
    transform: transformable && !element.parentElement?.closest('text, textPath, tspan'),
  };
}

function establishesContainingBlock(css: CSSStyleDeclaration, position: string) {
  if (position === 'absolute' && (css.position !== 'static' || css.willChange.split(/,\s*/).includes('position'))) return true;
  return [css.transform, css.translate, css.rotate, css.scale, css.perspective, css.filter, css.backdropFilter]
    .some(value => value && value !== 'none') || /\b(layout|paint|strict|content)\b/.test(css.contain) ||
    css.contentVisibility === 'auto' || /\b(transform|translate|rotate|scale|perspective|filter|contain)\b/.test(css.willChange);
}

function positionedInGrid(element: HTMLElement | undefined, position: string, currentPosition?: string) {
  const view = element?.ownerDocument.defaultView;
  if (!element || !view) return false;
  // CSSOM knows the actual containing block, including transforms and containment.
  if (currentPosition === position && 'offsetParent' in element) {
    const parent = element.offsetParent;
    if (!parent) return false;
    const css = view.getComputedStyle(parent);
    // The body is also CSSOM's fallback when the viewport is the containing block.
    return /(?:^|[ -])grid$/.test(css.display) && (parent !== element.ownerDocument.body || establishesContainingBlock(css, position));
  }
  // A position and its placement can also arrive together, before the canvas updates.
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const css = view.getComputedStyle(parent);
    if (css.display !== 'contents' && establishesContainingBlock(css, position)) return /(?:^|[ -])grid$/.test(css.display);
  }
  return false;
}

function hasOnlyInlineText(element: HTMLElement) {
  if (element.childElementCount || element.shadowRoot || element.localName.includes('-')) return false;
  // A generated block can inherit text alignment even from a plain inline parent.
  const view = element.ownerDocument.defaultView;
  return !!view && ['::before', '::after'].every(pseudo => {
    const style = view.getComputedStyle(element, pseudo);
    return ['none', 'normal'].includes(style.content) || ['none', 'inline'].includes(style.display);
  });
}

function tableUsesCollapsedBorders(element: HTMLElement | undefined, fallback?: string) {
  const view = element?.ownerDocument.defaultView;
  for (let parent = element?.parentElement; parent && view; parent = parent.parentElement) {
    const css = view.getComputedStyle(parent);
    if (css.display === 'table' || css.display === 'inline-table') return css.borderCollapse === 'collapse';
    if (!css.display.startsWith('table-') && css.display !== 'contents') break;
  }
  return fallback === 'collapse';
}

function isRenderedLegend(element: HTMLElement | undefined, fieldset: HTMLElement | undefined) {
  if (element?.localName !== 'legend' || fieldset?.localName !== 'fieldset') return false;
  const view = fieldset.ownerDocument.defaultView!;
  // A fieldset lays out its first in-flow legend in its border, outside its content box.
  return Array.from(fieldset.querySelectorAll('legend')).find(legend => {
    const style = view.getComputedStyle(legend);
    return !['none', 'contents'].includes(style.display) && style.cssFloat === 'none' &&
      !['absolute', 'fixed'].includes(style.position) && layoutParentBox(legend)?.element === fieldset;
  }) === element;
}

export function resolvedStyleKeyword(value: string, computed?: string): string {
  const keyword = value.replace(/\/\*[\s\S]*?\*\//g, ' ').trim().toLowerCase().replace(/\s+/g, ' ');
  if (/\b(?:var|env|attr|if)\(|^(?:inherit|initial|unset|revert(?:-layer|-rule)?)$/.test(keyword)) return computed?.trim() || value;
  return keyword;
}

export function styleBoxContext(
  profile: { rendered: boolean; inlineSizing: boolean; tag: string },
  element: HTMLElement | undefined, display: string, position: string,
): BoxContext {
  if (!profile.rendered) return noBox;
  const root = profile.tag === 'html';
  const style = element?.ownerDocument.defaultView?.getComputedStyle(element);
  display = resolvedStyleKeyword(display, style?.display);
  position = resolvedStyleKeyword(position, style?.position);
  if (display === 'contents' && !root) return noBox;
  // Only an SVG embedded in a CSS layout participates as an ordinary replaced box.
  if (element?.namespaceURI === svgNamespace && (profile.tag !== 'svg' ||
    (element.parentElement?.namespaceURI === svgNamespace && element.parentElement.localName !== 'foreignObject')))
    return svgBoxContext(profile.tag, element);

  const parent = layoutParentBox(element);
  const legend = isRenderedLegend(element, parent?.element);
  const nativeSelect = parent?.element.localName === 'select' && !isCustomListbox(parent.element);
  const parentLayout = legend || nativeSelect ? undefined : parent?.style.display.match(/(?:^|[ -])(flex|grid)$/)?.[1] as LayoutItem | undefined;
  const outOfFlow = position === 'absolute' || position === 'fixed';
  const item = !outOfFlow && display !== 'none' && parentLayout ? parentLayout : undefined;
  const floated = Boolean(style?.cssFloat && style.cssFloat !== 'none');
  const blockified = Boolean(item || outOfFlow || floated || root || legend);
  const vertical = /^(?:vertical|sideways)-/.test(style?.writingMode ?? '');
  const words = display.split(/\s+/);
  const inlineFlow = words.includes('inline') && words.every(word => ['inline', 'flow', 'list-item'].includes(word));
  const ruby = display === 'ruby' || display === 'inline ruby' || display.startsWith('ruby-');
  const rubyContainer = !blockified && (display === 'ruby-base-container' || display === 'ruby-text-container');
  // An orthogonal in-flow inline generates an atomic inline-level box.
  const inline = !blockified && !profile.inlineSizing && (inlineFlow || ruby) && (!style || !parent || style.writingMode === parent.style.writingMode);

  const tableInternal = !blockified && !profile.inlineSizing && display.startsWith('table-') && display !== 'table-caption';
  const column = tableInternal && (display === 'table-column' || display === 'table-column-group');
  const cell = tableInternal && display === 'table-cell';
  const row = tableInternal && !column && !cell;
  const table = !profile.inlineSizing && (words.includes('table') || display === 'inline-table');
  const collapsedTable = table && style?.borderCollapse === 'collapse';
  const collapsedInternal = tableInternal && tableUsesCollapsedBorders(element, style?.borderCollapse);
  const margin: readonly SpacingSide[] = tableInternal || rubyContainer ? noSides : inline ? (vertical ? verticalSides : horizontalSides) : spacingSides;
  const inlineLevel = !blockified && (words.includes('inline') || display.startsWith('inline-') || ruby);
  const blockLevel = !inlineLevel && !tableInternal && !rubyContainer;
  const blockContainer = cell || display === 'table-caption' || (!inline && !table && !tableInternal &&
    words.every(word => ['block', 'inline', 'flow', 'flow-root', 'inline-block', 'list-item'].includes(word)));
  const floating = !outOfFlow && !parentLayout && !root;
  const verticalParent = /^(?:vertical|sideways)-/.test(parent?.style.writingMode ?? style?.writingMode ?? '');
  // CSSOM resolves auto insets to used pixels; Typed OM preserves the computed keyword.
  const insets = outOfFlow ? element?.computedStyleMap?.() : undefined;
  const canCenter = outOfFlow ? ['left', 'right'].every(side => insets?.get(side)?.toString() !== 'auto')
    : Boolean(item) || (!floated && !inlineLevel && !verticalParent);
  // A renderable element hidden with display:none can still be styled for when it is shown.
  return {
    box: true, svgGraphic: false, blockContainer, blockLevel: blockLevel && !floated,
    plainInlineText: Boolean(inline && element && hasOnlyInlineText(element)),
    width: !inline && !(vertical ? column : row),
    height: !inline && !(vertical ? row : column),
    overflow: !inline && !row && !column,
    aspectRatio: !inline && !tableInternal,
    transform: !inline && !column,
    border: !(row || column) || collapsedInternal,
    borderRadius: !(row || column || collapsedTable || collapsedInternal),
    tableColumn: column,
    item, gridPlacement: item === 'grid' || (outOfFlow && positionedInGrid(element, position, style?.position)),
    verticalAlign: cell ? 'cell' : inlineLevel && !nativeSelect && !parentLayout && !display.startsWith('ruby-') ? 'line' : undefined,
    floating, clearing: floating && (blockLevel || profile.tag === 'br'),
    autoMargins: canCenter && margin.includes('left') && margin.includes('right'),
    margin,
    padding: row || column || rubyContainer || collapsedTable ? noSides : spacingSides,
  };
}
