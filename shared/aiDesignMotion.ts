import { aiObject, cleanAiCopy } from './aiGeneration';
import type { Device } from './breakpoints';
import { defaultInteractionEvent, eases, eventPattern, properties, triggers, type Interaction, type MotionAction } from './interactionModel';

type Action = Omit<MotionAction, 'id'>;
export type DesignInteraction = Omit<Interaction, 'id' | 'actions'> & { actions: Action[] };
export type DesignInteractionChanges = Partial<DesignInteraction>;
export type DesignInteractionContext = DesignInteraction & { id: string };

export const aiInteractionLimits = { actions: 12, seconds: 30, repeats: 12, existingPerElement: 12 } as const;
const actionFields = ['property', 'from', 'to', 'start', 'duration', 'ease'];
const interactionFields = ['name', 'trigger', 'eventName', 'enabled', 'device', 'repeat', 'alternate', 'actions'];
const bounds = { opacity: [0, 100], x: [-2400, 2400], y: [-2400, 2400], scale: [0, 400], rotation: [-1080, 1080],
  rotationX: [-1080, 1080], rotationY: [-1080, 1080], typewriter: [0, 100] } as const;
const between = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const keyOf = <T extends object>(source: T, key: unknown): key is Extract<keyof T, string> => typeof key === 'string' && Object.hasOwn(source, key);

function readAction(value: unknown): Action | null {
  const action = aiObject(value);
  if (!action || Object.keys(action).some(field => !actionFields.includes(field))) return null;
  const { property, from, to, start, duration, ease } = action;
  if (!keyOf(properties, property) || !keyOf(eases, ease) || !between(start, 0, aiInteractionLimits.seconds) ||
    !between(duration, .01, aiInteractionLimits.seconds) || start + duration > aiInteractionLimits.seconds) return null;
  const [min, max] = bounds[property];
  return between(from, min, max) && between(to, min, max) ? { property, from, to, start, duration, ease } : null;
}

export function readDesignInteractionChanges(value: unknown, devices: readonly Device[]): DesignInteractionChanges | null {
  const data = aiObject(value);
  if (!data || !Object.keys(data).length || Object.keys(data).some(key => !interactionFields.includes(key))) return null;
  const { trigger, eventName, enabled, device, repeat, alternate } = data;
  const name = data.name === undefined ? undefined : cleanAiCopy(data.name, 100);
  if ((name !== undefined && !name) || (trigger !== undefined && !keyOf(triggers, trigger)) ||
    (eventName !== undefined && (typeof eventName !== 'string' || eventName.length > 80 || !eventPattern.test(eventName))) ||
    (device !== undefined && device !== 'all' && !devices.some(available => device === available)) ||
    (enabled !== undefined && typeof enabled !== 'boolean') || (alternate !== undefined && typeof alternate !== 'boolean') ||
    (repeat !== undefined && (!between(repeat, 0, aiInteractionLimits.repeats) || !Number.isInteger(repeat)))) return null;

  let actions: Action[] | undefined;
  if (data.actions !== undefined) {
    if (!Array.isArray(data.actions) || data.actions.length > aiInteractionLimits.actions) return null;
    actions = [];
    for (const raw of data.actions) {
      const action = readAction(raw);
      if (!action) return null;
      actions.push(action);
    }
  }
  return { ...(name && { name }), ...(trigger && { trigger }), ...(eventName && { eventName }),
    ...(device !== undefined && { device: device as DesignInteraction['device'] }), ...(enabled !== undefined && { enabled }),
    ...(repeat !== undefined && { repeat }), ...(alternate !== undefined && { alternate }), ...(actions && { actions }) };
}

export function readNewDesignInteraction(value: unknown, devices: readonly Device[]): DesignInteraction | null {
  const data = readDesignInteractionChanges(value, devices);
  if (!data?.name || !data.trigger || !data.actions?.length ||
    (data.trigger === 'event' ? !data.eventName : !!data.eventName && data.eventName !== defaultInteractionEvent)) return null;
  return { ...data, name: data.name, trigger: data.trigger, actions: data.actions,
    eventName: data.eventName ?? defaultInteractionEvent, enabled: data.enabled ?? true, device: data.device ?? 'all',
    repeat: data.repeat ?? 0, alternate: data.alternate ?? false };
}
