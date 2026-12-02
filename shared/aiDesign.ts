import { aiObject, aiPageVisuals, aiText, cleanAiCopy, readAiPage, readVisual, type AiSectionCopy, type AiVisualBrief } from './aiGeneration';
import { layoutNodes, safeAiStyleValue, sliderContentIssue } from './aiLayout';
import { deviceOrder, type Device } from './breakpoints';
import { elementCatalog, type LibraryElementId } from './elementCatalog';
import { aiInteractionLimits, readDesignInteractionChanges, readNewDesignInteraction, type DesignInteraction,
  type DesignInteractionChanges, type DesignInteractionContext } from './aiDesignMotion';
import { triggers, typewriterTag } from './interactionModel';
import { motionPresets, type Preset } from './motionPresets';

export const designContextBytes = 112_000;
export const designTargetLimit = 96;
export const designImageLimit = 4;
export const designVariableTypes = ['color', 'size', 'percentage', 'number', 'font'] as const;
export const designContentFields = ['text', 'heading', 'visibility', 'id', 'href', 'alt', 'title', 'aria-label'] as const;
export const flipCardTag = (tag: string) => /^(?:div|article|aside|section|li|figure|a)$/i.test(tag);
export const designBlocks = elementCatalog.flatMap(group => group.options.map(({ id, label }) => ({ id, label })))
  .filter(item => !['collection', 'code-embed', 'custom-element'].includes(item.id));

type Named = { id: string; name: string };
export type DesignRoute = Named & { path: string };
type VariableType = (typeof designVariableTypes)[number];
type ContentField = (typeof designContentFields)[number];

export interface DesignTarget extends Named {
  tag: string;
  parent?: string;
  classes: string[];
  text?: string;
  htmlId?: string;
  attributes?: Record<string, string>;
  styles?: Partial<Record<Device, Record<string, string>>>;
  computed?: Record<string, string>;
  shared?: string;
  canContain?: boolean;
  flipCard?: boolean;
  interactions?: DesignInteractionContext[];
}

export interface DesignContext {
  page: DesignRoute;
  routes: DesignRoute[];
  device: Device;
  devices: Device[];
  selection?: string;
  nodes: DesignTarget[];
  collections: Named[];
  variables: (Named & { collection: string; type: VariableType; group: string; value: string })[];
  components: (Named & { tag: string })[];
  assets: Named[];
}

export type DesignPosition = { target: string; side: 'before' | 'after' | 'inside' };
export type DesignStyle = string | { variable: string };
export type DesignOperation =
  | { kind: 'create-variable'; ref: string; collection: string; name: string; group: string; type: VariableType; value: string }
  | { kind: 'update-variable'; variable: string; changes: { name?: string; group?: string; value?: string; collection?: string } }
  | { kind: 'remove-variable'; variable: string }
  | { kind: 'set-style'; target: string; device: Device; className?: string; styles: Record<string, DesignStyle> }
  | { kind: 'set-content'; target: string; field: ContentField; value: string }
  | { kind: 'insert-component'; component: string; position: DesignPosition }
  | { kind: 'insert-block'; block: LibraryElementId; position: DesignPosition }
  | { kind: 'make-component'; target: string; name: string }
  | { kind: 'rename-element'; target: string; name: string }
  | { kind: 'duplicate-element'; target: string }
  | { kind: 'remove-element'; target: string }
  | { kind: 'move-element'; target: string; position: DesignPosition }
  | { kind: 'create-interaction'; target: string; interaction: DesignInteraction }
  | { kind: 'update-interaction'; target: string; interaction: string; changes: DesignInteractionChanges }
  | { kind: 'remove-interaction'; target: string; interaction: string }
  | { kind: 'make-flip-card'; target: string; description: { target: string } | { text: string }; duration: number }
  | { kind: 'replace-image'; target: string; visual: AiVisualBrief }
  | { kind: 'replace-image'; target: string; asset: string; alt?: string }
  | { kind: 'insert-image'; position: DesignPosition; visual: AiVisualBrief }
  | { kind: 'insert-section'; position: DesignPosition; name: string; section: AiSectionCopy; reusableName?: string;
      motion?: 'fade' | 'rise'; assets: Record<string, string> };

export interface DesignProposal { message: string; operations: DesignOperation[] }
export type DesignSectionOperation = Extract<DesignOperation, { kind: 'insert-section' }>;

const ref = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,160}$/.test(value) &&
  !Object.hasOwn(Object.prototype, value) && value !== 'prototype';
const htmlId = (value: string) => /^[\w-]{1,150}$/.test(value);
const className = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z_][\w-]{0,119}$/.test(value);
const exact = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));
const path = (value: unknown): value is string => typeof value === 'string' && value.length <= 500 &&
  /^(?:\/(?:(?:[a-z0-9]+(?:-[a-z0-9]+)*)\/)*)$/.test(value);
const pagePath = (value: unknown): value is string => value === '' || value === '/404.html' || path(value);
const noRawVariables: ReadonlySet<string> = new Set();
function designVisual(input: unknown) {
  const fields = aiObject(input);
  return fields && exact(fields, ['prompt', 'alt', 'aspect', 'useReference', 'referenceCrop']) ? readVisual(fields) : null;
}

function named(value: unknown): value is Named {
  const row = aiObject(value);
  return !!row && ref(row.id) && typeof row.name === 'string' && row.name.length <= 160;
}

function namedRows(value: unknown, limit: number): value is Named[] {
  return Array.isArray(value) && value.length <= limit && value.every(named) && new Set(value.map(row => row.id)).size === value.length;
}

function designTarget(node: Named): node is DesignTarget {
  const { tag, classes, interactions } = node as DesignTarget;
  return typeof tag === 'string' && Array.isArray(classes) && classes.every(className) &&
    (interactions === undefined || (namedRows(interactions, aiInteractionLimits.existingPerElement) &&
      interactions.every(item => typeof item.trigger === 'string' && Object.hasOwn(triggers, item.trigger))));
}

export function readDesignContext(value: unknown): DesignContext | null {
  const context = aiObject(value);
  if (!context || !exact(context, ['page', 'routes', 'device', 'devices', 'selection', 'nodes', 'collections', 'variables', 'components', 'assets'])) return null;
  const { nodes, page, routes, devices, device, selection, collections, variables, components, assets } = context;
  if (!named(page) || !pagePath((page as DesignRoute).path) || !namedRows(routes, 100) ||
    !routes.every(route => pagePath((route as DesignRoute).path)) || !routes.some(route => route.id === page.id) ||
    !Array.isArray(devices) || !devices.includes(device) || devices.length > deviceOrder.length ||
    !devices.every(id => deviceOrder.some(item => item === id)) || !namedRows(nodes, designTargetLimit) || !nodes.length ||
    !nodes.every(designTarget) ||
    (selection !== undefined && !nodes.some(node => node.id === selection)) ||
    !namedRows(collections, 40) || !namedRows(variables, 120) || !namedRows(components, 80) || !namedRows(assets, 48)) return null;
  return context as unknown as DesignContext;
}

export function sectionVisuals(section: AiSectionCopy) {
  return aiPageVisuals({ name: '', path: '/', sections: ['content'] }, { description: '', sections: [section] });
}

function readSection(value: unknown, context: DesignContext): AiSectionCopy | null {
  const section = readAiPage({ description: '', sections: [value] }, 1, new Set(context.variables.map(variable => variable.id)))?.sections[0];
  if (!section?.layout || sliderContentIssue(section.layout, section.items)) return null;
  const nodes = layoutNodes(section.layout), all = layoutNodes(section.layout, true);
  const routes = new Set(context.routes.map(route => route.path));
  const mainPart = (part: string) => nodes.some(node => node.part === part && !node.item);
  if (all.some(node => node.to && node.to !== '#1' && !routes.has(node.to)) ||
    (section.action && (!section.actionPath || !routes.has(section.actionPath) || (!mainPart('intro') && !mainPart('action')))) ||
    (section.body && !mainPart('intro') && !mainPart('body')) ||
    nodes.some(node => node.item && node.item > section.items.length) ||
    (section.visual && !mainPart('image'))) return null;
  const repeats = nodes.filter(node => node.part === 'repeat' || node.part === 'slider')
    .flatMap(node => layoutNodes(node.children![0]));
  if (section.items.some((item, index) => {
    const rendered = (part: string) => repeats.some(node => node.part === part) || nodes.some(node => node.item === index + 1 && node.part === part);
    return item.visual ? !rendered('image') : !mainPart('items') && !rendered('heading') && !rendered('body');
  })) return null;
  return section;
}

export function readDesignProposal(value: unknown, context: DesignContext, canGenerateImages: boolean): DesignProposal | null {
  const input = aiObject(value), message = cleanAiCopy(input?.message, 1100);
  if (!input || !exact(input, ['message', 'operations']) || !message || !Array.isArray(input.operations) || input.operations.length > 18) return null;
  const nodes = new Map(context.nodes.map(node => [node.id, node]));
  const variableRefs = new Set(context.variables.map(item => item.id));
  const operations: DesignOperation[] = [];
  let imageCount = 0;
  for (const value of input.operations) {
    const operation = aiObject(value);
    if (!operation) return null;
    const target = ref(operation.target) ? nodes.get(operation.target) : undefined;
    switch (operation.kind) {
      case 'create-variable': {
        const { ref: key, collection, type } = operation;
        const name = cleanAiCopy(operation.name, 100), group = cleanAiCopy(operation.group ?? '', 100), value = aiText(operation.value, 180);
        if (!exact(operation, ['kind', 'ref', 'collection', 'name', 'group', 'type', 'value']) ||
          !ref(key) || variableRefs.has(key) || !ref(collection) || !context.collections.some(item => item.id === collection) ||
          !designVariableTypes.some(item => item === type) || !name || group === null || !value) return null;
        variableRefs.add(key);
        operations.push({ kind: 'create-variable', ref: key, collection, type: type as VariableType, name, group, value });
        break;
      }
      case 'update-variable': case 'remove-variable': {
        const { variable } = operation;
        if (!ref(variable) || !variableRefs.has(variable)) return null;
        if (operation.kind === 'remove-variable') {
          if (!exact(operation, ['kind', 'variable'])) return null;
          variableRefs.delete(variable);
          operations.push({ kind: 'remove-variable', variable });
          break;
        }
        const edit = aiObject(operation.changes);
        if (!exact(operation, ['kind', 'variable', 'changes']) || !edit || !Object.keys(edit).length ||
          !exact(edit, ['name', 'group', 'value', 'collection'])) return null;
        const name = edit.name === undefined ? undefined : cleanAiCopy(edit.name, 100);
        const group = edit.group === undefined ? undefined : cleanAiCopy(edit.group, 100);
        const value = edit.value === undefined ? undefined : aiText(edit.value, 180);
        const { collection } = edit;
        if ((name !== undefined && !name) || group === null || (value !== undefined && !value) ||
          (collection !== undefined && (!ref(collection) || !context.collections.some(item => item.id === collection)))) return null;
        operations.push({ kind: 'update-variable', variable, changes: { ...(name && { name }), ...(group !== undefined && { group }),
          ...(value && { value }), ...(collection !== undefined && { collection }) } });
        break;
      }
      case 'set-style': {
        const { device, className: scope } = operation;
        const changes = aiObject(operation.styles);
        if (!exact(operation, ['kind', 'target', 'device', 'className', 'styles']) || !target ||
          !context.devices.some(item => item === device) || (scope !== undefined && (!className(scope) || !target.classes.includes(scope))) || !changes) return null;
        const entries = Object.entries(changes), styles: Record<string, DesignStyle> = {};
        if (!entries.length || entries.length > 16) return null;
        for (const [property, value] of entries) {
          if (!/^[a-z][a-z0-9-]{0,65}$/.test(property) || !ref(property)) return null;
          const variable = aiObject(value);
          if (variable && exact(variable, ['variable']) && ref(variable.variable) && variableRefs.has(variable.variable)) {
            styles[property] = { variable: variable.variable };
          } else if (typeof value === 'string' && value.length <= 512 && safeAiStyleValue(value, property, noRawVariables)) {
            styles[property] = value.trim();
          } else return null;
        }
        operations.push({ kind: 'set-style', target: target.id, device: device as Device, ...(scope ? { className: scope } : {}), styles });
        break;
      }
      case 'set-content': {
        const field = designContentFields.find(item => item === operation.field), value = cleanAiCopy(operation.value, 1600);
        if (!exact(operation, ['kind', 'target', 'field', 'value']) || !target || !field || value === null ||
          (field === 'heading' && !/^h[1-6]$/.test(value)) || (field === 'visibility' && !['visible', 'hidden'].includes(value)) ||
          (field === 'id' && !!value && !htmlId(value)) || (field === 'href' && !!value && !context.routes.some(route => route.path === value) &&
            !context.nodes.some(node => node.htmlId && '#' + node.htmlId === value))) return null;
        operations.push({ kind: 'set-content', target: target.id, field, value });
        break;
      }
      case 'make-component': case 'rename-element': {
        const name = cleanAiCopy(operation.name, 100);
        if (!exact(operation, ['kind', 'target', 'name']) || !target || !name) return null;
        operations.push({ kind: operation.kind, target: target.id, name });
        break;
      }
      case 'duplicate-element': case 'remove-element': {
        if (!exact(operation, ['kind', 'target']) || !target || target.tag === 'body') return null;
        operations.push({ kind: operation.kind, target: target.id });
        break;
      }
      case 'create-interaction': {
        const interaction = readNewDesignInteraction(operation.interaction, context.devices);
        if (!exact(operation, ['kind', 'target', 'interaction']) || !target || !interaction ||
          (interaction.actions.some(item => item.property === 'typewriter') && !typewriterTag(target.tag))) return null;
        operations.push({ kind: 'create-interaction', target: target.id, interaction });
        break;
      }
      case 'apply-motion-preset': {
        const { preset, trigger, device, name } = operation;
        if (!exact(operation, ['kind', 'target', 'preset', 'trigger', 'device', 'name']) || !target ||
          typeof preset !== 'string' || !Object.hasOwn(motionPresets, preset)) return null;
        const entry = motionPresets[preset as Preset];
        const interaction = readNewDesignInteraction({ name: name ?? entry.label, trigger: trigger ?? entry.trigger, device, actions: entry.actions }, context.devices);
        if (!interaction || (interaction.actions.some(item => item.property === 'typewriter') && !typewriterTag(target.tag))) return null;
        operations.push({ kind: 'create-interaction', target: target.id, interaction });
        break;
      }
      case 'make-flip-card': {
        const back = aiObject(operation.description), duration = operation.duration ?? .45;
        if (!exact(operation, ['kind', 'target', 'description', 'duration']) || !target || target.flipCard || !flipCardTag(target.tag) || !back ||
          typeof duration !== 'number' || !(duration >= .15 && duration <= 3)) return null;
        if (exact(back, ['target']) && ref(back.target)) {
          const child = nodes.get(back.target);
          let parent = child?.parent, remaining = nodes.size;
          while (parent && parent !== target.id && remaining-- > 0) parent = nodes.get(parent)?.parent;
          if (!child || child.id === target.id || parent !== target.id) return null;
          operations.push({ kind: 'make-flip-card', target: target.id, description: { target: child.id }, duration });
        } else if (exact(back, ['text'])) {
          const text = cleanAiCopy(back.text, 700);
          if (!text) return null;
          operations.push({ kind: 'make-flip-card', target: target.id, description: { text }, duration });
        } else return null;
        break;
      }
      case 'replace-image': {
        if (target?.tag !== 'img') return null;
        if (exact(operation, ['kind', 'target', 'asset', 'alt']) && ref(operation.asset) && context.assets.some(item => item.id === operation.asset)) {
          const alt = operation.alt === undefined ? undefined : cleanAiCopy(operation.alt, 170);
          if (alt === null) return null;
          operations.push({ kind: 'replace-image', target: target.id, asset: operation.asset, ...(alt !== undefined && { alt }) });
        } else {
          const brief = designVisual(operation.visual);
          if (!canGenerateImages || !exact(operation, ['kind', 'target', 'visual']) || !brief || ++imageCount > designImageLimit) return null;
          operations.push({ kind: 'replace-image', target: target.id, visual: brief });
        }
        break;
      }
      case 'update-interaction': case 'remove-interaction': {
        if (!target || !ref(operation.interaction)) return null;
        const current = target.interactions?.find(item => item.id === operation.interaction);
        if (!current) return null;
        if (operation.kind === 'remove-interaction') {
          if (!exact(operation, ['kind', 'target', 'interaction'])) return null;
          operations.push({ kind: 'remove-interaction', target: target.id, interaction: current.id });
        } else {
          const changes = readDesignInteractionChanges(operation.changes, context.devices);
          if (!exact(operation, ['kind', 'target', 'interaction', 'changes']) || !changes ||
            (changes.actions?.some(item => item.property === 'typewriter') && !typewriterTag(target.tag)) ||
            (changes.eventName && (changes.trigger ?? current.trigger) !== 'event') ||
            (changes.trigger === 'event' && current.trigger !== 'event' && !changes.eventName)) return null;
          operations.push({ kind: 'update-interaction', target: target.id, interaction: current.id, changes });
        }
        break;
      }
      case 'insert-component':
      case 'insert-block':
      case 'insert-image':
      case 'move-element':
      case 'insert-section': {
        const spot = aiObject(operation.position);
        if (!spot || !exact(spot, ['target', 'side']) || !ref(spot.target) || !nodes.has(spot.target) ||
          (spot.side !== 'before' && spot.side !== 'after' && spot.side !== 'inside')) return null;
        const position: DesignPosition = { target: spot.target, side: spot.side };
        if (operation.kind === 'insert-image') {
          const visual = designVisual(operation.visual);
          if (!canGenerateImages || !exact(operation, ['kind', 'position', 'visual']) || !visual || ++imageCount > designImageLimit) return null;
          operations.push({ kind: 'insert-image', position, visual });
          break;
        }
        if (operation.kind === 'move-element') {
          if (!exact(operation, ['kind', 'target', 'position']) || !target || target.id === position.target || target.tag === 'body') return null;
          operations.push({ kind: 'move-element', target: target.id, position });
          break;
        }
        if (operation.kind === 'insert-block') {
          const block = designBlocks.find(item => item.id === operation.block);
          if (!exact(operation, ['kind', 'position', 'block']) || !block) return null;
          operations.push({ kind: 'insert-block', position, block: block.id });
          break;
        }
        if (operation.kind === 'insert-component') {
          if (!exact(operation, ['kind', 'position', 'component']) || !ref(operation.component) ||
            !context.components.some(item => item.id === operation.component)) return null;
          operations.push({ kind: 'insert-component', position, component: operation.component });
          break;
        }
        const name = cleanAiCopy(operation.name, 100), section = readSection(operation.section, context);
        const reusableName = operation.reusableName === undefined ? undefined : cleanAiCopy(operation.reusableName, 100);
        if (!exact(operation, ['kind', 'position', 'name', 'section', 'reusableName', 'motion', 'assets']) || !name || !section ||
          reusableName === null || (operation.motion !== undefined && operation.motion !== 'fade' && operation.motion !== 'rise')) return null;
        const assets = operation.assets === undefined ? {} : aiObject(operation.assets);
        const visuals = sectionVisuals(section), localAssets: Record<string, string> = {};
        if (!assets || (imageCount += visuals.length) > designImageLimit) return null;
        for (const [slot, asset] of Object.entries(assets)) {
          if (!ref(asset) || !visuals.some(item => item.key === slot) || !context.assets.some(item => item.id === asset)) return null;
          localAssets[slot] = asset;
        }
        if (!canGenerateImages && visuals.some(item => !localAssets[item.key])) return null;
        operations.push({ kind: 'insert-section', position, name, section, assets: localAssets,
          ...(reusableName && { reusableName }), ...(operation.motion && { motion: operation.motion }) });
        break;
      }
      default: return null;
    }
  }
  return { message, operations };
}
