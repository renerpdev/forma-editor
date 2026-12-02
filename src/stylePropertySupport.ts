import { supportsDisplay, type ElementStyleCapabilities } from './elementStyleCapabilities';
import type { BoxContext } from './styleBoxContext';
import type { SpacingSide } from './spacing';

export interface StylePropertyContext {
  profile: ElementStyleCapabilities;
  box: BoxContext;
  display: string;
  position: string;
  computed?: CSSStyleDeclaration;
}

// Only declarations managed by the inspector and their related shorthands/longhands
// are classified on renderable elements. Custom properties may be defined anywhere.
const groups = {
  display: 'display',
  flexContainer: 'flex-direction flex-wrap flex-flow',
  gridContainer: 'grid grid-template grid-template-rows grid-template-columns grid-template-areas grid-auto-flow grid-auto-rows grid-auto-columns',
  gap: 'gap row-gap column-gap grid-gap grid-row-gap grid-column-gap',
  distribution: 'align-content justify-content place-content',
  itemAlignment: 'align-items justify-items place-items',
  flexItem: 'flex flex-grow flex-shrink flex-basis',
  placement: 'grid-area grid-row grid-row-start grid-row-end grid-column grid-column-start grid-column-end',
  selfAlignment: 'align-self justify-self place-self',
  order: 'order',
  verticalAlign: 'vertical-align',
  size: 'width height min-width min-height max-width max-height inline-size block-size min-inline-size min-block-size max-inline-size max-block-size',
  boxSizing: 'box-sizing',
  aspectRatio: 'aspect-ratio',
  overflow: 'overflow overflow-x overflow-y overflow-inline overflow-block',
  fit: 'object-fit object-position',
  position: 'position',
  inset: 'inset top right bottom left inset-inline inset-inline-start inset-inline-end inset-block inset-block-start inset-block-end',
  stacking: 'z-index',
  float: 'float',
  clear: 'clear',
  text: 'text-transform letter-spacing word-spacing text-align text-indent',
  wrap: 'white-space overflow-wrap word-wrap',
  decoration: 'text-decoration text-decoration-line text-decoration-style text-decoration-color text-decoration-thickness',
  // Font metrics also size graphical boxes (em, ch, lh); currentColor can paint their borders.
  general: 'font font-family font-weight font-size font-style line-height color cursor pointer-events transition transition-property transition-duration transition-delay transition-timing-function transition-behavior',
  background: 'background background-color background-image background-clip background-size background-position background-position-x background-position-y background-repeat background-origin background-attachment background-blend-mode',
  outline: 'outline outline-style outline-width outline-color outline-offset',
  boxEffect: 'box-shadow',
  paint: 'opacity filter backdrop-filter mix-blend-mode',
  transform: 'transform transform-origin rotate translate scale backface-visibility perspective transform-style',
  perspectiveOrigin: 'perspective-origin',
} as const;

type PropertyGroup = keyof typeof groups | 'margin' | 'padding' | 'border' | 'radius';
const managed = new Map<string, PropertyGroup>();
for (const key of Object.keys(groups) as (keyof typeof groups)[]) {
  for (const name of groups[key].split(' ')) managed.set(name, key);
}
const edges = ['', '-top', '-right', '-bottom', '-left', '-block', '-inline', '-block-start', '-block-end', '-inline-start', '-inline-end'];
for (const edge of edges) {
  for (const kind of ['margin', 'padding'] as const) managed.set(kind + edge, kind);
  for (const part of ['', '-width', '-style', '-color']) managed.set('border' + edge + part, 'border');
}
for (const corner of ['', '-top-left', '-top-right', '-bottom-left', '-bottom-right', '-start-start', '-start-end', '-end-start', '-end-end']) {
  managed.set('border' + corner + '-radius', 'radius');
}

function spacingApplies(allowed: readonly SpacingSide[], edge: string, computed?: CSSStyleDeclaration) {
  if (!edge) return allowed.length > 0;
  if (!edge.startsWith('inline') && !edge.startsWith('block')) return allowed.includes(edge as SpacingSide);
  const mode = computed?.writingMode || 'horizontal-tb';
  const vertical = /^(?:vertical|sideways)-/.test(mode);
  const block: SpacingSide[] = vertical ? (mode.endsWith('-rl') ? ['right', 'left'] : ['left', 'right']) : ['top', 'bottom'];
  const inline: SpacingSide[] = vertical ? ['top', 'bottom'] : ['left', 'right'];
  if ((computed?.direction === 'rtl') !== (mode === 'sideways-lr')) inline.reverse();
  const sides = edge.startsWith('inline') ? inline : block;
  if (edge.endsWith('-start')) return allowed.includes(sides[0]);
  if (edge.endsWith('-end')) return allowed.includes(sides[1]);
  return sides.some(side => allowed.includes(side));
}

/** Undefined value checks the control, an empty value removes a declaration. */
export function stylePropertyRestriction(property: string, value: string | undefined, context: StylePropertyContext): string | undefined {
  if (value?.trim() === '' || property.startsWith('--')) return;
  const key = property.trim().toLowerCase();
  const { profile, box, display, position, computed } = context;
  if (!profile.rendered) return profile.reason;
  const group = managed.get(key);
  if (!group) return;
  const flex = profile.childLayout && /(?:^|[ -])flex(?:$| )/.test(display);
  const grid = profile.gridContainer && /(?:^|[ -])grid(?:$| )/.test(display);
  const blockContainer = profile.childLayout && box.blockContainer;
  const hasColumns = () => blockContainer && [computed?.columnCount, computed?.columnWidth, computed?.getPropertyValue('column-height')]
    .some(setting => setting && setting !== 'auto');
  const positioned = position === 'absolute' || position === 'fixed';
  const text = profile.typography !== 'none' || (display === 'contents' && profile.childLayout);
  const boxReason = 'Esta propiedad necesita que el elemento genere una caja de diseño.';
  const textReason = 'Este elemento no muestra texto editable con esta propiedad.';
  switch (group) {
    case 'display':
      if (value !== undefined && !supportsDisplay(profile, value)) return profile.reason;
      break;
    case 'flexContainer':
      if (!flex) return profile.childLayout ? 'Activa Flex en este elemento para distribuir su contenido.' : profile.reason;
      break;
    case 'gridContainer':
      if (!grid) return profile.gridContainer ? 'Activa Grid en este elemento para configurar sus pistas.' : profile.reason;
      break;
    case 'gap':
      if (!(flex || grid || hasColumns())) return 'La separación se aplica a contenedores Flex, Grid o con varias columnas.';
      break;
    case 'distribution': {
      const justify = flex || grid || hasColumns();
      const align = (flex && computed?.flexWrap !== 'nowrap') || grid || blockContainer || (profile.tag === 'textarea' && box.box);
      if (key === 'align-content' && flex && !align) return 'Activa el salto de línea para distribuir las líneas de Flex.';
      if (!(key === 'align-content' ? align : key === 'justify-content' ? justify : align || justify)) {
        return key === 'justify-content'
          ? 'La distribución en este eje necesita un contenedor Flex, Grid o con varias columnas.'
          : 'Esta propiedad necesita un contenedor de bloque, Flex, Grid o con varias columnas.';
      }
      break;
    }
    case 'itemAlignment': {
      const align = flex || grid;
      // Legacy justification can pass through a box to its descendants.
      const justify = grid || blockContainer || (profile.childLayout && value?.includes('legacy'));
      if (!(key === 'align-items' ? align : key === 'justify-items' ? justify : align || justify)) {
        return key === 'justify-items' ? 'La justificación de los elementos necesita un contenedor Grid o de bloque.'
          : 'La alineación de los elementos necesita un contenedor compatible.';
      }
      break;
    }
    case 'flexItem':
      if (box.item !== 'flex') return 'Esta propiedad dimensiona los elementos en flujo de un contenedor Flex.';
      break;
    case 'placement':
      if (!box.gridPlacement) return 'La posición en la cuadrícula necesita que Grid sea el contenedor de referencia del elemento.';
      break;
    case 'selfAlignment': {
      const align = box.box && (Boolean(box.item) || positioned);
      const justify = box.box && (box.item === 'grid' || positioned || (!box.item && box.blockLevel));
      if (!(key === 'align-self' ? align : key === 'justify-self' ? justify : align || justify)) {
        return key === 'justify-self' ? 'Esta justificación se aplica a bloques, elementos de Grid y cajas absolutas o fijas.'
          : 'Esta alineación necesita un elemento de Flex o Grid, o una caja absoluta o fija.';
      }
      break;
    }
    case 'order':
      if (!box.item) return 'El orden se aplica a los elementos en flujo de un contenedor Flex o Grid.';
      break;
    case 'verticalAlign':
      if (!box.verticalAlign) return 'La alineación vertical se aplica a cajas en línea y celdas de tabla.';
      if (box.verticalAlign === 'cell' && value &&
        /^(?:sub$|super$|text-top$|text-bottom$|[-+.\d]|(?:calc|min|max|clamp)\()/i.test(value.trim())) {
        return 'Las celdas admiten línea base, arriba, centro y abajo.';
      }
      break;
    case 'margin':
    case 'padding':
      if (!spacingApplies(box[group], key.slice(group.length + 1), computed)) return group === 'margin'
        ? 'Este margen no participa en la distribución de la caja actual.' : 'Esta caja no admite relleno en ese lado.';
      break;
    case 'size': {
      const vertical = /^(?:vertical|sideways)-/.test(computed?.writingMode ?? '');
      const width = key.endsWith('width') || key.endsWith(vertical ? 'block-size' : 'inline-size');
      if (!(width ? box.width : box.height) || (!box.box && key !== 'width' && key !== 'height')) {
        return 'Esta dimensión no se aplica al tipo de caja actual.';
      }
      break;
    }
    case 'boxSizing':
      if (!box.box || !(box.width || box.height)) return 'El modelo de caja necesita una dimensión que se pueda ajustar.';
      break;
    case 'aspectRatio':
      if (!box.aspectRatio) return 'Este tipo de caja no admite una proporción de tamaño.';
      break;
    case 'overflow':
      if (!box.overflow) return 'Este tipo de caja no controla el desbordamiento.';
      break;
    case 'fit':
      if (!profile.objectFit || !box.box) return 'El ajuste y el encuadre se aplican al contenido visual de imágenes, vídeos y lienzos.';
      break;
    case 'position':
      if (!box.box) return boxReason;
      if (box.tableColumn && value && /^(relative|sticky)$/i.test(value.trim())) return 'Las columnas de tabla no admiten posiciones relativas ni adherentes.';
      break;
    case 'inset':
      if (box.tableColumn) return 'Las distancias de posición no desplazan una columna de tabla.';
      if (!box.box || position === 'static') return 'Selecciona una posición distinta de estática para ajustar las distancias.';
      break;
    case 'stacking':
      if (box.tableColumn) return 'Las columnas de tabla no tienen una capa de apilamiento propia.';
      if (!box.box || (position === 'static' && !box.item)) return 'La capa necesita una posición distinta de estática o un elemento de Flex o Grid.';
      break;
    case 'float':
      if (!box.floating) return 'Este elemento no admite flotación en su contexto actual.';
      break;
    case 'clear':
      if (!box.clearing) return 'El despeje se aplica a bloques en el flujo normal y a saltos de línea.';
      break;
    case 'text':
      if (!text) return textReason;
      if (box.plainInlineText && (key === 'text-align' || key === 'text-indent')) {
        return 'Aplica esta propiedad al bloque que contiene la línea de texto.';
      }
      break;
    case 'wrap':
      if (!profile.textWrap && !(display === 'contents' && profile.childLayout)) return 'Este elemento no admite el ajuste de líneas del texto.';
      break;
    case 'decoration':
      if (!text) return textReason;
      if (!box.box && !box.svgGraphic) return 'La decoración del texto necesita una caja que la dibuje.';
      break;
    case 'background':
      if (!box.box) return boxReason;
      if (key === 'background-clip' && value && /^\s*text\s*$/i.test(value) && !text) return textReason;
      break;
    case 'border':
      if (!box.box) return boxReason;
      if (!box.border) return 'Los bordes de filas y columnas necesitan una tabla con bordes colapsados.';
      break;
    case 'radius':
      if (!box.box) return boxReason;
      if (!box.borderRadius) return 'En una tabla, las esquinas se redondean en la tabla o sus celdas con bordes separados.';
      break;
    case 'boxEffect':
      if (!box.box) return boxReason;
      break;
    case 'outline':
    case 'paint':
      if (!box.box && !box.svgGraphic) return 'Esta propiedad necesita una caja o un gráfico que se pueda dibujar.';
      break;
    case 'perspectiveOrigin':
      if (!profile.childLayout && !box.svgGraphic) return 'El origen de perspectiva se aplica a las transformaciones de los descendientes.';
      // The perspective origin, like transforms themselves, requires a transformable element.
    case 'transform':
      if (!box.transform) return 'Esta propiedad necesita un elemento que admita transformaciones.';
      break;
    case 'general':
      break;
  }
}
