import type { Component, Editor } from 'grapesjs';
import { listType } from './collectionList';
import { id } from './model';
import { breakpoints } from '../shared/breakpoints';
import { defaultInteractionEvent, eases, eventPattern, properties, triggers, type Interaction, type MotionAction,
  type MotionProperty, type Trigger } from '../shared/interactionModel';
import { motionPresets, type Preset } from '../shared/motionPresets';
export { eases, eventPattern, properties, triggers, type Interaction, type MotionAction, type MotionProperty, type Trigger } from '../shared/interactionModel';
export { motionPresets as presets, type Preset } from '../shared/motionPresets';

export const endTime = (interaction: Interaction) => interaction.actions.reduce((max, action) => Math.max(max, action.start + action.duration), 0);
export const roundTime = (n: number) => Math.round(n * 100) / 100;
const timeFormat = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });
export const seconds = (n: number) => timeFormat.format(n) + ' s';

export function makeAction(property: MotionProperty, start = 0): MotionAction {
  const { from, to } = properties[property];
  const typing = property === 'typewriter';
  return { id: id(), property, from, to, start: roundTime(start), duration: typing ? 1.8 : .5, ease: typing ? 'none' : 'power2.out' };
}

export function makeInteraction(trigger: Trigger, name: string, preset?: Preset): Interaction {
  const effect = preset ?? (trigger === 'hover' || trigger === 'click' ? 'grow' : trigger === 'move' ? 'glide' : 'fade');
  return { id: id(), name: `${triggers[trigger]} · ${name}`, trigger, eventName: defaultInteractionEvent, enabled: true,
    device: 'all', repeat: 0, alternate: false, actions: motionPresets[effect].actions.map(action => ({ ...action, id: id() })) };
}

// Only declarative, known tween properties are admitted from portable projects.
export function validInteractions(value: unknown): value is Interaction[] {
  const validAction = (a: MotionAction) => a && typeof a.id === 'string' && Object.hasOwn(properties, a.property) && Object.hasOwn(eases, a.ease) &&
    [a.from, a.to, a.start, a.duration].every(Number.isFinite) && a.start >= 0 && a.duration >= 0.01;
  return Array.isArray(value) && value.every((item: Interaction) => item && typeof item.id === 'string' && typeof item.name === 'string' &&
    Object.hasOwn(triggers, item.trigger) && typeof item.eventName === 'string' && eventPattern.test(item.eventName) &&
    typeof item.enabled === 'boolean' && (item.device === 'all' || Object.hasOwn(breakpoints, item.device)) &&
    Number.isSafeInteger(item.repeat) && item.repeat >= -1 && typeof item.alternate === 'boolean' &&
    Array.isArray(item.actions) && item.actions.every(validAction) && new Set(item.actions.map(a => a.id)).size === item.actions.length) &&
    new Set(value.map(item => item.id)).size === value.length;
}

const empty: Interaction[] = [];
export function interactionsOf(node?: Component): Interaction[] {
  const value: unknown = node?.get('formaInteractions');
  return validInteractions(value) ? value : empty;
}

export interface InteractionEntry {
  interaction: Interaction;
  owner: Component;
  elementName: string;
  pageId: string;
  pageName: string;
}

export function siteInteractions(editor: Editor): InteractionEntry[] {
  const entries: InteractionEntry[] = [];
  for (const page of editor.Pages.getAll()) {
    const wrapper = page.getMainComponent();
    const pageId = page.getId();
    const pageName = wrapper.get('formaPage')?.name ?? page.getName();
    function visit(owner: Component) {
      if (owner.is('textnode') || owner.is('data-variable')) return;
      const elementName = owner.is('wrapper') ? 'Cuerpo' : owner.getName();
      for (const interaction of interactionsOf(owner)) entries.push({ interaction, owner, elementName, pageId, pageName });
      const children = owner.components().models;
      // A CMS row is authored once, even when the canvas displays many records.
      for (const child of owner.is(listType) ? children.slice(0, 1) : children) visit(child);
    }
    visit(wrapper);
  }
  return entries;
}
