import { list } from 'postcss';

export type LayerName = 'background-image' | 'box-shadow' | 'transform' | 'transition' | 'filter' | 'backdrop-filter';
export interface Parameter { label: string; initial: string; color?: boolean }
export interface LayerType {
  label: string;
  params: Parameter[];
  format: (values: string[]) => string;
  parse: (css: string) => string[] | undefined;
}
const param = (label: string, initial: string): Parameter => ({ label, initial });
const color = (label: string, initial: string): Parameter => ({ label, initial, color: true });
const argumentsOf = (css: string, fn: string) => css.startsWith(fn + '(') && css.endsWith(')') ? list.comma(css.slice(fn.length + 1, -1)) : undefined;
const functionType = (label: string, fn: string, ...params: Parameter[]): LayerType => ({
  label, params, format: values => fn + '(' + values.join(', ') + ')',
  parse(css) {
    const args = argumentsOf(css, fn);
    return args?.length === params.length ? args : undefined;
  },
});
const shadow = (inset: boolean): LayerType => ({
  label: inset ? 'Sombra interior' : 'Sombra exterior',
  params: [param('X', '0px'), param('Y', '4px'), param('Desenfoque', '12px'), param('Extensión', '0px'), color('Color', '#00000040')],
  format: values => (inset ? 'inset ' : '') + values.join(' '),
  parse(css) {
    const parts = list.space(css);
    if (parts.includes('inset') !== inset) return;
    const values = parts.filter(p => p !== 'inset');
    return values.length === 5 && CSS.supports('color', values[4]) ? values : undefined;
  },
});
const urlType: LayerType = {
  label: 'Imagen', params: [param('URL', '')],
  format: ([url]) => 'url("' + url.replace(/["\\]/g, '\\$&') + '")',
  parse: css => {
    const m = css.match(/^url\(\s*(?:"([^"\\]*)"|'([^'\\]*)'|([^()"']+))\s*\)$/i);
    return m ? [(m[1] ?? m[2] ?? m[3]).trim()] : undefined;
  },
};
const gradients = [
  functionType('Degradado lineal', 'linear-gradient', param('Ángulo', '135deg'), color('Inicio', '#6366f1'), color('Fin', '#111827')),
  functionType('Degradado radial', 'radial-gradient', param('Forma', 'circle'), color('Inicio', '#94a3b8'), color('Fin', '#111827')),
];
const transitions: LayerType = {
  label: 'Transición', params: [param('Propiedad', 'opacity'), param('Duración', '300ms'), param('Curva', 'ease'), param('Demora', '0s')],
  format: values => values.join(' '),
  parse(css) {
    const values = list.space(css);
    const time = /^-?(?:\d*\.?\d+)(?:ms|s)$/;
    return values.length === 4 && time.test(values[1]) && time.test(values[3]) ? values : undefined;
  },
};
const filters = [
  functionType('Desenfoque', 'blur', param('Radio', '4px')),
  functionType('Brillo', 'brightness', param('Brillo', '110%')),
  functionType('Contraste', 'contrast', param('Contraste', '110%')),
  functionType('Saturación', 'saturate', param('Saturación', '120%')),
  functionType('Escala de grises', 'grayscale', param('Intensidad', '100%')),
  functionType('Rotar tono', 'hue-rotate', param('Ángulo', '90deg')),
  functionType('Invertir', 'invert', param('Intensidad', '100%')),
  functionType('Opacidad', 'opacity', param('Intensidad', '80%')),
  functionType('Sepia', 'sepia', param('Intensidad', '100%')),
  functionType('Sombra de silueta', 'drop-shadow', param('Sombra', '0px 2px 4px #00000055')),
];
const transforms = [
  functionType('Mover en X', 'translateX', param('Distancia', '12px')),
  functionType('Mover en Y', 'translateY', param('Distancia', '12px')),
  functionType('Mover en Z', 'translateZ', param('Distancia', '12px')),
  functionType('Mover en 3D', 'translate3d', param('X', '0px'), param('Y', '0px'), param('Z', '12px')),
  functionType('Escalar', 'scale', param('Factor', '1.1')),
  functionType('Escalar en 3D', 'scale3d', param('X', '1'), param('Y', '1'), param('Z', '1.1')),
  functionType('Rotar', 'rotate', param('Ángulo', '15deg')),
  ...['X', 'Y', 'Z'].map(axis => functionType('Rotar en ' + axis, 'rotate' + axis, param('Ángulo', '15deg'))),
  functionType('Inclinar', 'skew', param('X', '10deg'), param('Y', '0deg')),
  functionType('Perspectiva', 'perspective', param('Distancia', '800px')),
];
export const layerTypes: Record<LayerName, LayerType[]> = {
  'background-image': [urlType, ...gradients], 'box-shadow': [shadow(false), shadow(true)],
  transform: transforms, transition: [transitions], filter: filters, 'backdrop-filter': filters,
};
export const rawType: LayerType = {
  label: 'Valor CSS', params: [param('Valor CSS', '')], format: ([value]) => value, parse: value => [value],
};
export const layerTitles: Record<LayerName, string> = {
  'background-image': 'Imagen y degradado', 'box-shadow': 'Sombras', transform: 'Transformaciones 2D y 3D',
  transition: 'Transiciones', filter: 'Filtros', 'backdrop-filter': 'Filtros de fondo',
};
export function splitLayers(name: LayerName, value: string) {
  if (!value || value === 'none') return [];
  return ['transform', 'filter', 'backdrop-filter'].includes(name) ? list.space(value) : list.comma(value);
}
export function joinLayers(name: LayerName, values: string[]) {
  const space = ['transform', 'filter', 'backdrop-filter'].includes(name);
  return values.join(space ? ' ' : ', ') || 'none';
}
export function readLayer(name: LayerName, css: string) {
  for (const type of layerTypes[name]) {
    const values = type.parse(css);
    if (values) return { type, values };
  }
  return { type: rawType, values: [css] };
}

// CSS repeats a shorter list of layer settings to cover the remaining images.
export const backgroundDefaults: Record<string, string> = {
  'background-size': 'auto', 'background-position': '0% 0%', 'background-repeat': 'repeat',
  'background-origin': 'padding-box', 'background-clip': 'border-box', 'background-attachment': 'scroll',
  'background-blend-mode': 'normal',
};
