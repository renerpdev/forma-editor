import type { Device } from './breakpoints';

export const triggers = {
  click: 'Clic', hover: 'Al pasar el puntero', move: 'Movimiento del puntero', load: 'Carga de página',
  scroll: 'Entrada en pantalla', event: 'Evento personalizado', popover: 'Apertura de popover', dialog: 'Apertura de diálogo',
} as const;
export type Trigger = keyof typeof triggers;

export const properties = {
  opacity: { label: 'Opacidad', unit: '%', from: 0, to: 100, min: 0, max: 100 },
  y: { label: 'Movimiento vertical', unit: 'px', from: 24, to: 0 },
  x: { label: 'Movimiento horizontal', unit: 'px', from: -32, to: 0 },
  scale: { label: 'Escala', unit: '%', from: 100, to: 108, min: 0 },
  rotation: { label: 'Rotación', unit: '°', from: 0, to: 12 },
  rotationX: { label: 'Rotación 3D en X', unit: '°', from: 0, to: 25 },
  rotationY: { label: 'Rotación 3D en Y', unit: '°', from: 0, to: 25 },
  typewriter: { label: 'Máquina de escribir', unit: '%', from: 0, to: 100, min: 0, max: 100 },
} satisfies Record<string, { label: string; unit: string; from: number; to: number; min?: number; max?: number }>;
export type MotionProperty = keyof typeof properties;
export const eases = { none: 'Lineal', 'power2.out': 'Desacelerar', 'power2.in': 'Acelerar', 'power2.inOut': 'Suave', 'back.out(1.4)': 'Rebote suave' } as const;
export const eventPattern = /^[a-zA-Z][\w.:-]*$/;
export const defaultInteractionEvent = 'forma:activar';

export const typewriterTag = (tag: string) => /^(?:h[1-6]|p|span|blockquote|figcaption|label)$/i.test(tag);

export interface MotionAction {
  id: string;
  property: MotionProperty;
  from: number;
  to: number;
  start: number;
  duration: number;
  ease: keyof typeof eases;
}

export interface Interaction {
  id: string;
  name: string;
  trigger: Trigger;
  eventName: string;
  enabled: boolean;
  device: Device | 'all';
  repeat: number;
  alternate: boolean;
  actions: MotionAction[];
}
