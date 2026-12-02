export const breakpoints = {
  desktop: { label: 'Escritorio', width: 1200 },
  wide1280: { label: '1280 px y más', width: 1280, min: 1280 },
  wide1440: { label: '1440 px y más', width: 1440, min: 1440 },
  wide1920: { label: '1920 px y más', width: 1920, min: 1920 },
  tablet: { label: 'Tableta', width: 820, max: 991 },
  landscape: { label: 'Móvil horizontal', width: 720, max: 767 },
  mobile: { label: 'Móvil', width: 390, max: 640 },
} as const;

export type Device = keyof typeof breakpoints;
export const largeDevices = ['wide1280', 'wide1440', 'wide1920'] as const;
export type LargeDevice = (typeof largeDevices)[number];
export type SiteBreakpoints = { added: LargeDevice[] } | LargeDevice[];
export const defaultLargeDevices: readonly LargeDevice[] = [];
export const canvasWidthLimits = { min: 1, max: 16384 } as const;
const narrowDevices = ['tablet', 'landscape', 'mobile'] as const;
export const deviceOrder: readonly Device[] = Object.keys(breakpoints) as Device[];

export function validLargeBreakpoints(value: unknown): value is SiteBreakpoints | undefined {
  if (value === undefined) return true;
  const added = value && typeof value === 'object' && 'added' in value ? value.added : value;
  return Array.isArray(added) && added.length <= largeDevices.length &&
    [...added].every(id => largeDevices.some(device => device === id)) && new Set(added).size === added.length;
}

export function addedLargeDevices(saved?: SiteBreakpoints): LargeDevice[] {
  if (!saved) return [];
  if (!Array.isArray(saved)) return saved.added;
  // The previous picker saved both default sizes alongside its only optional size.
  return saved.length === largeDevices.length ? ['wide1920'] : saved;
}

export function breakpointMedia(device: Device): string | undefined {
  const point = breakpoints[device];
  if ('max' in point) return `(max-width: ${point.max}px)`;
  if ('min' in point) return `(min-width: ${point.min}px)`;
}

const mediaDevices = new Map(deviceOrder.flatMap((device) => {
  const query = breakpointMedia(device);
  return query ? [[query.replace(/\s+/g, ''), device] as const] : [];
}));

export function deviceForMedia(query: string) {
  const match = /^\s*\(\s*(min|max)-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)\s*$/i.exec(query);
  return match ? mediaDevices.get('(' + match[1].toLowerCase() + '-width:' + Number(match[2]) + 'px)') : undefined;
}

export function cascadeDevices(device: Device): Device[] {
  if (device === 'desktop') return ['desktop'];
  const branch: readonly Device[] = 'min' in breakpoints[device] ? largeDevices : narrowDevices;
  return ['desktop', ...branch.slice(0, branch.indexOf(device) + 1)];
}

export function deviceForWidth(width: number, enabledLarge: readonly LargeDevice[] = defaultLargeDevices): Device {
  return narrowDevices.findLast((device) => width <= breakpoints[device].max) ??
    largeDevices.findLast((device) => enabledLarge.includes(device) && width >= breakpoints[device].min) ??
    'desktop';
}

export function breakpointWidthRange(device: Device, devices: readonly Device[]) {
  const width = breakpoints[device].width;
  let min: number = canvasWidthLimits.min, max: number = canvasWidthLimits.max;
  for (const id of devices) {
    const point = breakpoints[id];
    const start = 'min' in point ? point.min : 'max' in point ? point.max + 1 : undefined;
    if (start === undefined) continue;
    if (start <= width) min = Math.max(min, start);
    else max = Math.min(max, start - 1);
  }
  return { min, max };
}
