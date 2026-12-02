import { list } from 'postcss';
import { breakpoints, id, type Project } from './model';
import { breakpointMedia } from '../shared/breakpoints';
import type { SiteFontFamily } from '../shared/siteFonts';
import { installedFontForValue, siteFontValue } from './siteFontStyles';

export const variableTypes = {
  color: { label: 'Color', initial: '#ffffff' },
  size: { label: 'Tamaño', initial: '16px' },
  percentage: { label: 'Porcentaje', initial: '100%' },
  number: { label: 'Número', initial: '1' },
  font: { label: 'Familia tipográfica', initial: 'system-ui, sans-serif' },
} as const;
export type VariableType = keyof typeof variableTypes;

export const autoConditions = {
  dark: { label: 'Tema oscuro del sistema', media: '(prefers-color-scheme: dark)' },
  light: { label: 'Tema claro del sistema', media: '(prefers-color-scheme: light)' },
  tablet: { label: 'Tableta y móvil', media: breakpointMedia('tablet')! },
  landscape: { label: 'Móvil horizontal y vertical', media: breakpointMedia('landscape')! },
  mobile: { label: 'Móvil', media: breakpointMedia('mobile')! },
  wide1280: { label: breakpoints.wide1280.label, media: breakpointMedia('wide1280')! },
  wide1440: { label: breakpoints.wide1440.label, media: breakpointMedia('wide1440')! },
  wide1920: { label: breakpoints.wide1920.label, media: breakpointMedia('wide1920')! },
} as const;
export type ModeCondition = 'manual' | keyof typeof autoConditions;
export interface VariableMode { id: string; name: string; condition: ModeCondition }
export interface DesignVariable {
  id: string;
  name: string;
  group: string;
  type: VariableType;
  value: string;
  overrides: Record<string, string>;
}
export interface VariableCollection { id: string; name: string; variables: DesignVariable[]; modes: VariableMode[] }

export function collectionsOf(project: Pick<Project, 'variableCollections'>): VariableCollection[] {
  return project.variableCollections ?? [{ id: 'base', name: 'Colección base', variables: [], modes: [] }];
}

export function duplicateCollection(source: VariableCollection, name: string): VariableCollection {
  const modes = source.modes.map(mode => ({ ...mode, id: id() }));
  const variables = source.variables.map(variable => {
    const overrides: Record<string, string> = {};
    source.modes.forEach((mode, index) => {
      if (variable.overrides[mode.id] !== undefined) overrides[modes[index].id] = variable.overrides[mode.id];
    });
    return { ...variable, id: id(), overrides };
  });
  return { id: id(), name, modes, variables };
}

export const normalizedName = (name: string) => name.trim().normalize('NFC').toLocaleLowerCase('es');
export function saveVariable(collections: VariableCollection[], sourceId: string, destinationId: string, variable: DesignVariable) {
  const source = collections.find(item => item.id === sourceId);
  const destination = collections.find(item => item.id === destinationId);
  if (!source || !destination) return;
  const index = source.variables.findIndex(item => item.id === variable.id);
  if (index < 0) { destination.variables.push(variable); return; }
  if (source === destination) { source.variables[index] = variable; return; }

  // A moved variable keeps its CSS identity. Carry its overrides into matching destination modes.
  const overrides: Record<string, string> = {};
  for (const mode of source.modes) {
    if (variable.overrides[mode.id] === undefined) continue;
    let name = mode.name;
    const namedMode = (name: string) => destination.modes.find(item => normalizedName(item.name) === normalizedName(name));
    let target = namedMode(name);
    for (let suffix = 2; target && target.condition !== mode.condition; suffix++) {
      name = mode.name + ' (' + suffix + ')';
      target = namedMode(name);
    }
    if (!target) {
      target = { ...mode, id: id(), name };
      destination.modes.push(target);
    }
    overrides[target.id] = variable.overrides[mode.id];
  }
  source.variables.splice(index, 1);
  destination.variables.push({ ...variable, overrides });
}

const decimal = /^[-+]?(?:\d+\.?\d*|\.\d+)$/;
const length = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:px|r?em|r?ch|r?ex|r?cap|r?ic|r?lh|[sld]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max)|cm|mm|q|in|pt|pc)$/i;
const fontName = /^(?:"[^"\\]+"|'[^'\\]+'|[\p{L}\w-]+(?: +[\p{L}\w-]+)*)$/u;

export function validVariableValue(type: VariableType, value: string): boolean {
  if (/^(?:inherit|initial|unset|revert(?:-layer)?)$/i.test(value)) return false;
  if (!value || value !== value.trim() || /[{};<>\\\u0000-\u001f]|\/\*|\*\//.test(value)) return false;
  switch (type) {
    case 'number': return decimal.test(value) && Number.isFinite(Number(value));
    case 'percentage': return value.endsWith('%') && validVariableValue('number', value.slice(0, -1));
    case 'size': return length.test(value) || (decimal.test(value) && Number(value) === 0);
    case 'font': return list.comma(value).every(name => fontName.test(name)) && CSS.supports('font-family', value);
    case 'color': {
      if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) return true;
      return (/^[a-z]+$/i.test(value) || /^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([\w\s.,%/+\-]+\)$/i.test(value))
        && CSS.supports('color', value);
    }
  }
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const safeId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]+$/.test(value) && !Object.hasOwn(Object.prototype, value) && value !== 'prototype';
const named = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

export function validVariableCollections(input: unknown): boolean {
  if (input === undefined) return true;
  if (!Array.isArray(input) || !input.length) return false;
  const collectionIds = new Set<string>();
  const variableIds = new Set<string>();
  for (const collection of input) {
    if (!object(collection) || !safeId(collection.id) || collectionIds.has(collection.id) || !named(collection.name) ||
        !Array.isArray(collection.modes) || !Array.isArray(collection.variables)) return false;
    collectionIds.add(collection.id);
    const modeIds = new Set<string>();
    for (const mode of collection.modes) {
      if (!object(mode) || !safeId(mode.id) || mode.id === 'base' || modeIds.has(mode.id) || !named(mode.name) ||
          typeof mode.condition !== 'string' || (mode.condition !== 'manual' && !Object.hasOwn(autoConditions, mode.condition))) return false;
      modeIds.add(mode.id);
    }
    for (const variable of collection.variables) {
      if (!object(variable) || !safeId(variable.id) || variableIds.has(variable.id) || !named(variable.name) || typeof variable.group !== 'string' ||
          typeof variable.type !== 'string' || !Object.hasOwn(variableTypes, variable.type) || !object(variable.overrides) || typeof variable.value !== 'string') return false;
      const type = variable.type as VariableType;
      if (!validVariableValue(type, variable.value) || !Object.entries(variable.overrides).every(([key, value]) =>
        modeIds.has(key) && typeof value === 'string' && validVariableValue(type, value))) return false;
      variableIds.add(variable.id);
    }
  }
  return collectionIds.has('base');
}

const cssName = (variable: DesignVariable) => '--forma-v-' + variable.id;
export const variableReference = (variable: DesignVariable, includeFallback = true) =>
  'var(' + cssName(variable) + (includeFallback ? ', ' + variable.value : '') + ')';
// CSS strings and comments may contain text that looks like a variable reference.
function referencesIn(value: string) {
  const found: { id: string; start: number; end: number }[] = [];
  if (!value.includes('--forma-v-')) return found;
  const tokens = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\\[\s\S]|(?<![\w-])[vV][aA][rR]\(\s*--forma-v-([\w-]+)\s*(?=[,)])|[()]/g;
  const stack: { id?: string; start: number }[] = [];
  for (const match of value.matchAll(tokens)) {
    if (match[0] === '(' || match[1]) stack.push({ id: match[1], start: match.index! });
    else if (match[0] === ')') {
      const open = stack.pop();
      if (open?.id) found.push({ id: open.id, start: open.start, end: match.index! + 1 });
    }
  }
  return found;
}

export function boundVariableId(value: string) {
  return referencesIn(value).find(ref => ref.start === 0 && ref.end === value.length)?.id;
}

export function resolveVariableReferences(value: string, values: Map<string, string>) {
  let result = '';
  let cursor = 0;
  for (const ref of referencesIn(value).sort((a, b) => a.start - b.start)) {
    const literal = values.get(ref.id);
    if (literal === undefined || ref.start < cursor) continue;
    result += value.slice(cursor, ref.start) + literal;
    cursor = ref.end;
  }
  return result + value.slice(cursor);
}

export const modeAttribute = 'data-forma-mode';
export function assignedMode(tokens: string, collection: string) {
  return tokens.split(/\s+/).find(token => token.startsWith(collection + ':'))?.slice(collection.length + 1) ?? '';
}
export function changeModeToken(tokens: string, collection: string, mode: string) {
  const next = tokens.split(/\s+/).filter(token => token && !token.startsWith(collection + ':'));
  if (mode) next.push(collection + ':' + mode);
  return next.join(' ');
}

export function variableStyles(collections: VariableCollection[] = [], fonts: SiteFontFamily[] = []): string {
  const rules: string[] = [];
  function declaration(variable: DesignVariable, value: string) {
    const family = variable.type === 'font' && installedFontForValue(fonts,value);
    return cssName(variable) + ':' + (family ? siteFontValue(family) : value) + ';';
  }
  for (const collection of collections) {
    if (!collection.variables.length) continue;
    const declarations = (mode?: string) => collection.variables.map(variable =>
      declaration(variable, (mode && variable.overrides[mode] !== undefined) ? variable.overrides[mode] : variable.value)).join('');
    const selector = (mode: string) => '[' + modeAttribute + '~="' + collection.id + ':' + mode + '"]';
    const base = declarations();
    rules.push(':root{' + base + '}');
    // Theme values can coexist with responsive overrides. Narrower breakpoints win on overlap.
    for (const [condition, { media }] of Object.entries(autoConditions)) {
      for (const mode of collection.modes.filter(item => item.condition === condition)) {
        const overrides = collection.variables.filter(item => item.overrides[mode.id] !== undefined)
          .map(item => declaration(item,item.overrides[mode.id])).join('');
        if (overrides) rules.push('@media ' + media + '{:root{' + overrides + '}}');
      }
    }
    if (collection.modes.length) rules.push(selector('base') + '{' + base + '}');
    for (const mode of collection.modes) {
      if (mode.condition === 'manual') rules.push(selector(mode.id) + '{' + declarations(mode.id) + '}');
    }
  }
  return rules.join('\n');
}

export function compatibleTypes(property: string): VariableType[] {
  if (property.startsWith('--')) return Object.keys(variableTypes) as VariableType[];
  if (['color', 'background', 'fill', 'stroke'].includes(property) || property.endsWith('-color')) return ['color'];
  if (property === 'font-family') return ['font'];
  if (property === 'opacity') return ['number', 'percentage'];
  if (['font-weight', 'z-index', 'aspect-ratio', 'flex-grow', 'flex-shrink', 'order'].includes(property)) return ['number'];
  if (property === 'line-height') return ['size', 'percentage', 'number'];
  if (property === 'vertical-align') return ['size', 'percentage'];
  if (/^(?:border(?:-(?:top|right|bottom|left))?-width|outline-(?:width|offset)|letter-spacing|word-spacing|perspective)$/.test(property)) return ['size'];
  if (/^(?:(?:min-|max-)?(?:width|height)|(?:margin|padding)(?:-(?:top|right|bottom|left))?|(?:row-|column-)?gap|top|right|bottom|left|font-size|text-indent|text-decoration-thickness|border(?:-[a-z-]+)?-radius|(?:object|background)-position|background-size|(?:transform|perspective)-origin|grid-template-(?:columns|rows)|flex-basis)$/.test(property)) return ['size', 'percentage'];
  return [];
}
