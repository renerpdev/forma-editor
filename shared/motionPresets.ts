import type { MotionAction, MotionProperty, Trigger } from './interactionModel';

export const motionGroups = {
  entrance: 'Entradas', exit: 'Salidas', feedback: 'Respuesta al puntero', emphasis: 'Énfasis',
  spatial: 'Giros 3D', text: 'Texto',
} as const;

type Track = Omit<MotionAction, 'id'>;
interface MotionPreset { label: string; group: keyof typeof motionGroups; trigger: Trigger; actions: Track[] }
const track = (property: MotionProperty, from: number, to: number, duration = .5, start = 0, ease: Track['ease'] = 'power2.out'): Track =>
  ({ property, from, to, start, duration, ease });
const preset = (label: string, group: MotionPreset['group'], trigger: Trigger, ...actions: Track[]): MotionPreset =>
  ({ label, group, trigger, actions });

export const motionPresets = {
  fade: preset('Aparecer', 'entrance', 'click', track('opacity', 0, 100)),
  rise: preset('Subir y aparecer', 'entrance', 'click', track('opacity', 0, 100), track('y', 24, 0)),
  glide: preset('Deslizar', 'entrance', 'click', track('x', -32, 0)),
  'from-left': preset('Entrar desde la izquierda', 'entrance', 'scroll', track('x', -36, 0, .45), track('opacity', 0, 100, .4)),
  'from-right': preset('Entrar desde la derecha', 'entrance', 'scroll', track('x', 36, 0, .45), track('opacity', 0, 100, .4)),
  'drop-in': preset('Bajar y aparecer', 'entrance', 'scroll', track('y', -24, 0, .42), track('opacity', 0, 100, .38)),
  'zoom-in': preset('Acercar y aparecer', 'entrance', 'scroll', track('scale', 92, 100, .42), track('opacity', 0, 100, .36)),
  'zoom-out-in': preset('Alejar y aparecer', 'entrance', 'scroll', track('scale', 108, 100, .46), track('opacity', 0, 100, .4)),
  'slide-diagonal': preset('Entrar en diagonal', 'entrance', 'scroll', track('x', -24, 0, .46), track('y', 18, 0, .46), track('opacity', 0, 100, .4)),
  'fade-out': preset('Desvanecer', 'exit', 'click', track('opacity', 100, 0, .3, 0, 'power2.inOut')),
  'rise-out': preset('Salir hacia arriba', 'exit', 'click', track('y', 0, -24, .35), track('opacity', 100, 0, .35)),
  'sink-out': preset('Salir hacia abajo', 'exit', 'click', track('y', 0, 24, .35), track('opacity', 100, 0, .35)),
  'left-out': preset('Salir hacia la izquierda', 'exit', 'click', track('x', 0, -32, .35), track('opacity', 100, 0, .3)),
  'right-out': preset('Salir hacia la derecha', 'exit', 'click', track('x', 0, 32, .35), track('opacity', 100, 0, .3)),
  'shrink-out': preset('Alejar y desvanecer', 'exit', 'click', track('scale', 100, 92, .35), track('opacity', 100, 0, .32)),
  grow: preset('Ampliar', 'feedback', 'click', track('scale', 100, 108)),
  'hover-grow': preset('Ampliar al pasar el puntero', 'feedback', 'hover', track('scale', 100, 104, .18)),
  lift: preset('Elevar suavemente', 'feedback', 'hover', track('y', 0, -6, .2)),
  nudge: preset('Desplazar hacia la derecha', 'feedback', 'hover', track('x', 0, 8, .2)),
  'pointer-scrub': preset('Seguir el puntero', 'feedback', 'move', track('x', -12, 12, .5, 0, 'none')),
  press: preset('Hundimiento al hacer clic', 'feedback', 'click', track('scale', 100, 96, .12), track('scale', 96, 100, .15, .12)),
  tilt: preset('Girar', 'emphasis', 'click', track('rotation', 0, 12)),
  pulse: preset('Pulso suave', 'emphasis', 'click', track('scale', 100, 107, .24), track('scale', 107, 100, .3, .24)),
  bounce: preset('Rebote corto', 'emphasis', 'click', track('y', 0, -12, .22), track('y', -12, 0, .26, .22, 'back.out(1.4)')),
  shake: preset('Sacudida horizontal', 'emphasis', 'click', track('x', 0, -6, .10), track('x', -6, 6, .12, .10), track('x', 6, 0, .14, .22)),
  rock: preset('Balanceo', 'emphasis', 'click', track('rotation', 0, -6, .13), track('rotation', -6, 6, .16, .13),
    track('rotation', 6, 0, .20, .29)),
  spin: preset('Vuelta completa', 'emphasis', 'click', track('rotation', 0, 360, .75, 0, 'power2.inOut')),
  flash: preset('Pulso de opacidad', 'emphasis', 'click', track('opacity', 100, 62, .18), track('opacity', 62, 100, .22, .18)),
  'fold-x': preset('Plegar hacia adelante', 'spatial', 'hover', track('rotationX', 0, 25, .32)),
  'fold-y': preset('Girar de lado', 'spatial', 'hover', track('rotationY', 0, 30, .32)),
  'unfold-x': preset('Desplegar en vertical', 'spatial', 'scroll', track('rotationX', -42, 0, .46), track('opacity', 40, 100, .36)),
  'unfold-y': preset('Desplegar en horizontal', 'spatial', 'scroll', track('rotationY', -42, 0, .46), track('opacity', 40, 100, .36)),
  'spin-y': preset('Vuelta 3D lateral', 'spatial', 'click', track('rotationY', 0, 360, .76, 0, 'power2.inOut')),
  'spin-x': preset('Vuelta 3D vertical', 'spatial', 'click', track('rotationX', 0, 360, .76, 0, 'power2.inOut')),
  typewriter: preset('Máquina de escribir', 'text', 'load', track('typewriter', 0, 100, 1.8, 0, 'none')),
  'typewriter-scroll': preset('Escribir al entrar en pantalla', 'text', 'scroll', track('typewriter', 0, 100, 2, 0, 'none')),
  erase: preset('Borrar letra por letra', 'text', 'click', track('typewriter', 100, 0, 1.2, 0, 'none')),
} satisfies Record<string, MotionPreset>;

export type Preset = keyof typeof motionPresets;
