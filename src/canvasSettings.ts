import { breakpoints, canvasWidthLimits, type Device } from '../shared/breakpoints';

export function breakpointHelp(device: Device) {
  const point = breakpoints[device];
  if ('max' in point) {
    const scope = `Hasta ${point.max} px`;
    return { title: point.label + ' · ' + scope, scope,
      description: device === 'mobile' ? `Estos estilos se aplican en pantallas de ${point.max} px o menos.` :
        `Estos estilos se aplican en pantallas de hasta ${point.max} px, salvo que los cambies en un breakpoint menor.` };
  }
  if ('min' in point) return { title: point.label, scope: `Desde ${point.min} px`,
    description: `Estos estilos se aplican a partir de ${point.min} px, salvo que los cambies en un breakpoint mayor.` };
  return { title: 'Escritorio · Breakpoint base', scope: 'Todos los tamaños',
    description: 'Los estilos de escritorio se heredan en todos los tamaños, salvo donde los cambies en otro breakpoint.' };
}

export const visionLabels = {
  none: 'Ninguna',
  protanomaly: 'Sensibilidad reducida al rojo',
  protanopia: 'Ceguera al rojo',
  deuteranomaly: 'Sensibilidad reducida al verde',
  deuteranopia: 'Ceguera al verde',
  tritanomaly: 'Sensibilidad reducida al azul',
  tritanopia: 'Ceguera al azul',
  achromatomaly: 'Percepción reducida del color',
  achromatopsia: 'Monocromática',
  blur: 'Visión borrosa',
} as const;

export const rulerLabels = { none: 'Sin regla', pinned: 'Regla fija', crosshair: 'Regla y cursor' } as const;
export const guideLabels = { none: 'Sin guía', lines: 'Guías de líneas', filled: 'Guías rellenas' } as const;
export const guideColumnFields = [
  ['desktopGuideColumns', 'Escritorio'],
  ['tabletGuideColumns', 'Tableta'],
  ['mobileGuideColumns', 'Móviles'],
] as const;
export const canvasSwitches = [
  ['edges', 'Mostrar bordes de los elementos', 'E'],
  ['empty', 'Mostrar elementos vacíos', 'M'],
  ['xray', 'Modo de rayos X', 'X'],
  ['spacing', 'Mostrar espaciado en el lienzo', 'D'],
] as const;

export interface CanvasSettings {
  zoom: 'fit' | number;
  componentOrientation: 'vertical' | 'horizontal';
  vision: keyof typeof visionLabels;
  textSize: number;
  edges: boolean;
  empty: boolean;
  xray: boolean;
  spacing: boolean;
  ruler: keyof typeof rulerLabels;
  guides: keyof typeof guideLabels;
  guideMaxWidth: number;
  desktopGuideColumns: number;
  tabletGuideColumns: number;
  mobileGuideColumns: number;
  toolbar: 'top' | 'bottom';
}

export interface CanvasSize {
  width: number;
  resize?: { fitWidth: number; surfaceWidth: number };
}

export const defaultCanvasSettings: CanvasSettings = {
  zoom: 'fit', componentOrientation: 'vertical', vision: 'none', textSize: 16, edges: true, empty: true,
  xray: false, spacing: false, ruler: 'none', guides: 'none', guideMaxWidth: 960,
  desktopGuideColumns: 12, tabletGuideColumns: 12, mobileGuideColumns: 2, toolbar: 'top',
};

export const canvasLimits = {
  width: canvasWidthLimits,
  zoom: { min: 1, max: 400 },
  textSize: { min: 1, max: 128 },
  guideColumns: { min: 1, max: 24 },
};

export function inCanvasRange(value: unknown, range: { min: number; max: number }): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max;
}

export function readCanvasSettings(value: unknown): CanvasSettings {
  const result = { ...defaultCanvasSettings };
  if (!value || typeof value !== 'object') return result;
  const saved = value as Partial<CanvasSettings>;
  if (inCanvasRange(saved.zoom, canvasLimits.zoom)) result.zoom = saved.zoom;
  if (saved.componentOrientation === 'horizontal') result.componentOrientation = 'horizontal';
  if (inCanvasRange(saved.textSize, canvasLimits.textSize)) result.textSize = saved.textSize;
  if (typeof saved.vision === 'string' && Object.hasOwn(visionLabels, saved.vision)) result.vision = saved.vision;
  if (typeof saved.ruler === 'string' && Object.hasOwn(rulerLabels, saved.ruler)) result.ruler = saved.ruler;
  if (typeof saved.guides === 'string' && Object.hasOwn(guideLabels, saved.guides)) result.guides = saved.guides;
  if (inCanvasRange(saved.guideMaxWidth, canvasLimits.width)) result.guideMaxWidth = saved.guideMaxWidth;
  for (const [key] of guideColumnFields) {
    const count = saved[key];
    if (inCanvasRange(count, canvasLimits.guideColumns)) result[key] = count;
  }
  if (saved.toolbar === 'bottom') result.toolbar = saved.toolbar;
  for (const key of ['edges', 'empty', 'xray', 'spacing'] as const) {
    if (typeof saved[key] === 'boolean') result[key] = saved[key];
  }
  return result;
}
