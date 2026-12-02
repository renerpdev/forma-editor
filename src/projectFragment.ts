import { customAttributesKey } from '../shared/elementBindings';
import type { Component, ComponentDefinition, CssRuleJSON, Editor } from 'grapesjs';
import { listType } from './collectionList';
import { customElementType, codeEmbedType, youtubeType, elementCode, validCustomTag } from './customElements';
import { collectionsOf, modeAttribute, resolveVariableReferences } from './designVariables';
import { cleanAttributes, siteDetails } from './core';
import { captureElement, validClass, type ElementCopy } from './elementEdits';
import { validInteractions } from './interactions';
import { cssKeyPattern, validCssValue, type Styles } from './model';
import { rewriteCssAssets } from './render';

const format = 'forma-elemento';
const tags = new Set('a article aside b blockquote br button caption code dd details div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr i img input label legend li main nav ol p picture pre section small source span strong sub summary sup table tbody td textarea tfoot th thead tr u ul dialog select option video'.split(' '));
const types = new Set([customElementType, codeEmbedType, youtubeType, 'default', 'forma-layout', 'text', 'textnode', 'link', 'image', 'label', 'table', 'tbody', 'row', 'cell', 'input', 'textarea', 'button', 'heading']);
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const binding = (attrs: Record<string, unknown>) => Object.keys(attrs).some(key => key.startsWith('data-forma-bind-') || key === customAttributesKey);

export function canCopyToProject(source: Component) {
  return !source.is(listType) && !source.is('data-variable') && !binding(source.get('attributes') ?? {})
    && !source.components().some((child: Component) => !canCopyToProject(child));
}

function validStyles(input: unknown): Styles {
  if (!record(input)) return {};
  return Object.fromEntries(Object.entries(input).flatMap(([key, value]) => {
    if (!cssKeyPattern.test(key) || typeof value !== 'string' || !validCssValue(value)) return [];
    return [[key, rewriteCssAssets(value, source => source)]];
  }));
}

function cleanTree(input: unknown, visit: (node: ComponentDefinition) => void, depth = 0): ComponentDefinition {
  if (!record(input) || depth > 100) throw new Error('El fragmento contiene una estructura inválida.');
  const { tagName, type, name, content, components, attributes, formaInteractions } = input;
  if ((tagName !== undefined && (typeof tagName !== 'string' || !(tags.has(tagName) || (type === customElementType && validCustomTag(tagName))))) ||
      (type !== undefined && (typeof type !== 'string' || !types.has(type))) ||
      (record(attributes) && binding(attributes))) {
    throw new Error('El fragmento contiene un elemento que requiere su proyecto de origen.');
  }
  const attrs = cleanAttributes(record(attributes) ? attributes : {});
  delete attrs['data-forma-page'];
  delete attrs[modeAttribute];
  const node: ComponentDefinition = { attributes: attrs };
  if (type === codeEmbedType) node.formaCode = elementCode(input.formaCode);
  if (typeof tagName === 'string') node.tagName = tagName;
  if (typeof type === 'string') node.type = type;
  if (typeof name === 'string') node.name = name;
  if (typeof input['custom-name'] === 'string') node['custom-name'] = input['custom-name'];
  if (typeof content === 'string') node.content = type === 'textnode' ? content : content.replaceAll('<', '&lt;');
  if (Array.isArray(input.classes)) node.classes = input.classes.flatMap(value => {
    const name = typeof value === 'string' ? value : record(value) ? value.name : undefined;
    return typeof name === 'string' && validClass(name) ? [name] : [];
  });
  for (const key of ['editable', 'removable', 'copyable', 'draggable', 'droppable'] as const) {
    if (typeof input[key] === 'boolean') node[key] = input[key];
    else if ((key === 'draggable' || key === 'droppable') && typeof input[key] === 'string') {
      const selector = input[key];
      if (/^(?::not\([a-z]+\)|[a-z]+(?:,\s*[a-z]+)*)$/.test(selector)) node[key] = selector;
    }
  }
  if (record(input.style)) node.style = validStyles(input.style);
  if (validInteractions(formaInteractions)) node.formaInteractions = formaInteractions;
  visit(node);
  if (Array.isArray(components)) node.components = components.map(child => cleanTree(child, visit, depth + 1));
  return node;
}

function collectSelectors(node: ComponentDefinition, selectors: Set<string>) {
  const attrs = node.attributes ?? {};
  if (typeof attrs.id === 'string') selectors.add('#' + CSS.escape(attrs.id));
  if (typeof attrs['data-forma-id'] === 'string' && /^[\w-]+$/.test(attrs['data-forma-id'])) selectors.add('[data-forma-id="' + attrs['data-forma-id'] + '"]');
  for (const name of node.classes as string[] ?? []) selectors.add('.' + name);
}

function clipRule(input: unknown, selectable: Set<string>): CssRuleJSON | undefined {
  if (!record(input) || !Array.isArray(input.selectors) || input.selectors.length !== 1) return;
  const selector = input.selectors[0];
  if (typeof selector !== 'string' || !selectable.has(selector)) return;
  const style = validStyles(input.style);
  if (!Object.keys(style).length) return;
  const state = typeof input.state === 'string' && /^[a-z][\w-]*$/i.test(input.state) ? input.state : '';
  const atRule = input.atRuleType || input.atRule;
  if (atRule && atRule !== 'media') return;
  const mediaText = typeof input.mediaText === 'string' && validCssValue(input.mediaText) ? input.mediaText : '';
  if (atRule === 'media' && !mediaText) return;
  const important = input.important === true ? true : Array.isArray(input.important)
    ? input.important.filter((key): key is string => typeof key === 'string' && Object.hasOwn(style, key)) : undefined;
  return { selectors: [selector], style, state, mediaText, atRuleType: mediaText ? 'media' : '', important };
}

export function makeProjectFragment(editor: Editor, source: Component) {
  const { definition, rules } = captureElement(editor, source);
  const selectors = new Set<string>();
  function resolvePageLinks(node: ComponentDefinition) {
    const key = node.attributes?.['data-forma-page'];
    if (typeof key === 'string' && node.attributes) {
      const page = editor.Pages.get(key)?.getMainComponent().get('formaPage');
      if (page?.path) node.attributes.href = page.path;
    }
    if (Array.isArray(node.components)) node.components.forEach(child => {
      if (typeof child === 'object') resolvePageLinks(child as ComponentDefinition);
    });
  }
  resolvePageLinks(definition);
  // A different project can render the fragment using the current base values.
  const values = new Map(collectionsOf(siteDetails(editor)).flatMap(collection => collection.variables.map(variable => [variable.id, variable.value] as const)));
  function resolveStyle(style: Record<string, unknown>) {
    if (!values.size) return;
    for (const [name, raw] of Object.entries(style)) {
      if (typeof raw === 'string') style[name] = resolveVariableReferences(raw, values);
    }
  }
  const clean = cleanTree(definition, node => {
    if (record(node.style)) resolveStyle(node.style);
    collectSelectors(node, selectors);
  });
  const classRules = editor.Css.getAll().models.flatMap(rule => {
    const name = rule.selectorsToString({ skipState: true });
    if (!name.startsWith('.') || !selectors.has(name)) return [];
    return [{ ...rule.toJSON(), selectors: [name], selectorsAdd: '' }];
  });
  const portableRules = [...rules, ...classRules].flatMap(rule => clipRule(rule, selectors) ?? []);
  for (const rule of portableRules) if (record(rule.style)) resolveStyle(rule.style);
  return JSON.stringify({ format, version: 1, element: clean, rules: portableRules });
}

export function readProjectFragment(editor: Editor, value: string): ElementCopy {
  const problem = 'Pega un fragmento copiado desde otro proyecto de Forma.';
  let text: unknown;
  try { text = JSON.parse(value); }
  catch { throw new Error(problem); }
  if (!record(text) || text.format !== format || text.version !== 1 || !Array.isArray(text.rules)) throw new Error(problem);
  const selectors = new Set<string>();
  const nodes: ComponentDefinition[] = [];
  const definition = cleanTree(text.element, node => {
    nodes.push(node);
    collectSelectors(node, selectors);
  });
  const rules: CssRuleJSON[] = [];
  const classRules: CssRuleJSON[] = [];
  for (const value of text.rules) {
    const rule = clipRule(value, selectors);
    if (!rule) continue;
    (String(rule.selectors[0]).startsWith('.') ? classRules : rules).push(rule);
  }
  const names = new Map<string, string>();
  const occupied = new Set(nodes.flatMap(node => (node.classes ?? []) as string[]));
  // Distinct classes in the destination keep their rules.
  for (const name of occupied) {
    if (!editor.Selectors.get('.' + name)) continue;
    let next = name + '-copia';
    for (let suffix = 2; editor.Selectors.get('.' + next) || occupied.has(next); suffix++) next = name + '-copia-' + suffix;
    names.set(name, next);
  }
  for (const node of nodes) node.classes = (node.classes as string[] ?? []).map(name => names.get(name) ?? name);
  for (const rule of classRules) {
    const name = String(rule.selectors[0]).slice(1);
    rule.selectors = ['.' + (names.get(name) ?? name)];
  }
  return { definition, rules, classRules };
}
