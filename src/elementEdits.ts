import { anchorKey, commentsKey } from './comments';
import { clearCopiedVariantData } from '../shared/componentVariants';
import type { Component, ComponentDefinition, CssRuleJSON, Editor, Selector } from 'grapesjs';
import { collectionTarget, itemType, listDefinition, listType, templateComponent } from './collectionList';
import { elementSelector, pageDetails } from './core';
import { canNestComponent, componentDefinition, componentSelectionTarget } from './componentEditing';
import { classNamePattern, headingTags, id, type Page } from './model';
import { safeUrl } from './render';

export const containersToWrap = [
  { tag: 'div', label: 'Contenedor' },
  { tag: 'section', label: 'Sección' },
  { tag: 'article', label: 'Artículo' },
] as const;
type WrapTag = typeof containersToWrap[number]['tag'];

export function elementName(node: Component) {
  return node.is('wrapper') ? 'Cuerpo' : node.getName();
}

const isItemRoot = (node: Component) => node.is('wrapper') || node.is(itemType);
export function canEditChildren(editor: Editor, parent: Component, scopeRoot?: Component) {
  const boundary = scopeRoot ?? editor.Pages.getSelected()?.getMainComponent();
  if (!boundary || (parent !== boundary && !parent.parents().includes(boundary))) return false;
  if (parent === scopeRoot) return true;
  return !componentDefinition(editor, parent) && componentSelectionTarget(editor, parent, scopeRoot) === parent;
}
export function canRemoveElement(editor: Editor, node: Component, scopeRoot?: Component) {
  const parent = node.parent();
  return node !== scopeRoot && !isItemRoot(node) && !!parent && !!node.get('removable') && canEditChildren(editor, parent, scopeRoot);
}
export function canCopyElement(node: Component) {
  return !isItemRoot(node) && !!node.get('copyable');
}
export function canCreateComponent(editor: Editor, node: Component, scopeRoot?: Component) {
  const parent = node.parent();
  if (!parent || node === scopeRoot || !canCopyElement(node) || componentDefinition(editor, node)) return false;
  return canEditChildren(editor, parent, scopeRoot);
}

interface Destination { parent: Component; at?: number }
const tagOf = (node: Component) => node.get('tagName') ?? 'div';
function matchesComponent(node: Component, selector: string) {
  if (node.getEl()) return node.getEl()!.matches(selector);
  const element = document.implementation.createHTMLDocument('').createElement(tagOf(node));
  for (const [key, value] of Object.entries(node.getAttributes())) {
    if (typeof value === 'string' && /^[a-z][\w:.-]*$/i.test(key)) element.setAttribute(key, value);
  }
  return element.matches(selector);
}

export function definitionFits(editor: Editor, destination: Destination, definition: ComponentDefinition) {
  const { parent, at } = destination;
  const check = editor.Components.canMove(parent, definition, at);
  if (check.result || !check.source) return check.result;

  // GrapesJS validates a new definition on a shallow, unrendered model. Its
  // selector-based rules need a DOM element to match tags such as input or tr.
  const source = check.source;
  const asSelector = (value: unknown) => typeof value === 'string' ? value : Array.isArray(value) ? value.join(',') : '';
  const from = source.get('draggable');
  const to = parent.get('droppable');
  const draggable = asSelector(from);
  const droppable = asSelector(to);
  if (!(draggable && !parent.getEl()) && !(droppable && !source.getEl())) return false;
  return (from === true || Boolean(draggable && matchesComponent(parent, draggable)))
    && (to === true || Boolean(droppable && matchesComponent(source, droppable)));
}

const wrapForbidden = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'ul', 'ol', 'p', ...headingTags, 'span', 'label']);
const bareTags = new Set(['li', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'option']);
export function canWrapElement(editor: Editor, node: Component, scopeRoot?: Component) {
  const parent = node.parent();
  return !!parent && canRemoveElement(editor, node, scopeRoot) && !!node.get('draggable') &&
    !wrapForbidden.has(tagOf(parent)) && !bareTags.has(tagOf(node));
}
export function wrapElement(editor: Editor, node: Component, tag: WrapTag, scopeRoot?: Component) {
  const parent = node.parent();
  if (!parent || !canWrapElement(editor, node, scopeRoot)) return;
  const definition = { tagName: tag, name: containersToWrap.find(v => v.tag === tag)?.label };
  const at = node.index();
  if (!definitionFits(editor, { parent, at }, definition)) return;
  const [added] = parent.append(definition, { at });
  if (added && editor.Components.canMove(added, node).result) {
    node.move(added);
    return added;
  }
  added?.remove();
}

export function outdentDestination(editor: Editor, node: Component, scopeRoot?: Component): Destination | undefined {
  if (!canRemoveElement(editor, node, scopeRoot)) return;
  const parent = node.parent();
  const outer = parent?.parent();
  if (!parent || !outer || parent === scopeRoot || outer.is(listType) || !canEditChildren(editor, outer, scopeRoot)) return;
  const at = parent.index() + 1;
  if (editor.Components.canMove(outer, node, at).result) return { parent: outer, at };
}

export function removeElement(editor: Editor, node: Component, scopeRoot?: Component) {
  if (!canRemoveElement(editor, node, scopeRoot)) return;
  const parent = node.parent();
  node.remove();
  if (!node.parent()) editor.select(parent);
}

// These are the reference attributes also rewritten for repeated CMS records during export.
const idReferences = ['for', 'headers', 'list', 'form', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant', 'popovertarget'];
export interface ElementCopy {
  definition: ComponentDefinition;
  rules: CssRuleJSON[];
  classRules?: CssRuleJSON[];
  classRefs?: Map<string, Selector>;
}

function copiedTree(definition: ComponentDefinition, visit: (node: ComponentDefinition, inShared: boolean) => boolean, shared = false) {
  if (!definition || typeof definition !== 'object') return;
  const keepSymbol = visit(definition, shared);
  if (Array.isArray(definition.components)) {
    for (const node of definition.components) if (typeof node === 'object') copiedTree(node as ComponentDefinition, visit, keepSymbol);
  }
}

export function captureElement(editor: Editor, node: Component): ElementCopy {
  const definition: ComponentDefinition = JSON.parse(JSON.stringify(node.toJSON()));
  const selectors = new Set<string>();
  const classRefs = new Map<string, Selector>();
  // Only the editable row is in the serialized definition of a CMS list.
  function walk(component: Component) {
    selectors.add('#' + CSS.escape(component.getId()));
    selectors.add(elementSelector(component));
    for (const name of component.getClasses()) {
      if (classRefs.has(name)) continue;
      const selector = editor.Selectors.get('.' + name);
      if (selector) classRefs.set(name, selector);
    }
    const children = component.components();
    if (component.is(listType)) {
      if (children.length) walk(children.at(0));
    } else children.forEach(walk);
  }
  walk(node);
  const rules = editor.Css.getAll().models.flatMap(rule => {
    const selector = rule.selectorsToString({ skipState: true });
    return selectors.has(selector) ? [{ ...JSON.parse(JSON.stringify(rule.toJSON())), selectors: [selector], selectorsAdd: '' } as CssRuleJSON] : [];
  });
  return { definition, rules, classRefs };
}

function duplicateDefinition(editor: Editor, value: ElementCopy) {
  const definition = structuredClone(value.definition);
  const ids = new Map<string, string>();
  const selectorMap = new Map<string, string>();
  const sharedIds = new Set(editor.Components.getSymbols().map(s => s.getId()));
  copiedTree(definition, (node, inShared) => {
    const keepSymbol = typeof node.__symbol === 'string' && (inShared || sharedIds.has(node.__symbol));
    clearCopiedVariantData(node,keepSymbol);
    delete node.__symbols;
    delete node[anchorKey];
    if (!keepSymbol) {
      delete node.__symbol;
      delete node.__symbol_ovrd;
      delete node.formaOverrideProps;
      delete node.formaFieldValues;
    }
    const attrs = node.attributes ??= {};
    const previous = typeof attrs.id === 'string' ? attrs.id : undefined;
    const legacy = typeof attrs['data-forma-id'] === 'string' ? attrs['data-forma-id'] : undefined;
    if (previous || legacy && !keepSymbol) {
      const next = 'elemento-' + id();
      if (previous) {
        ids.set(previous, next);
        selectorMap.set('#' + CSS.escape(previous), '#' + next);
      }
      if (legacy && !keepSymbol) {
        selectorMap.set('[data-forma-id="' + legacy + '"]', '#' + next);
        delete attrs['data-forma-id'];
      }
      attrs.id = next;
    }
    if (value.classRefs && Array.isArray(node.classes)) {
      node.classes = node.classes.map(item => {
        if (typeof item === 'string') return value.classRefs?.get(item)?.getName() ?? item;
        const name = item?.name;
        return name ? { ...item, name: value.classRefs?.get(name)?.getName() ?? name } : item;
      });
    }
    if (node.type === listType) node.dataResolver = listDefinition(String(attrs['data-forma-collection'] ?? '')).dataResolver;
    return keepSymbol;
  });
  copiedTree(definition, node => {
    const attrs = node.attributes;
    if (!attrs) return false;
    for (const name of idReferences) {
      const source = attrs[name];
      if (typeof source === 'string') attrs[name] = source.split(/\s+/).map(key => ids.get(key) ?? key).join(' ');
    }
    if (typeof attrs.href === 'string' && attrs.href.startsWith('#') && ids.has(attrs.href.slice(1))) {
      attrs.href = '#' + ids.get(attrs.href.slice(1));
    }
    return false;
  });
  const rules = value.rules.flatMap(rule => {
    const selector = selectorMap.get(String(rule.selectors[0]));
    return selector ? [{ ...rule, selectors: [selector], selectorsAdd: '' }] : [];
  });
  return { definition, rules };
}

function anchorDestination(editor: Editor, node: Component, inside: boolean, scopeRoot?: Component): Destination | undefined {
  if (inside) {
    const parent = collectionTarget(node);
    if (parent && parent.get('droppable') && canEditChildren(editor, parent, scopeRoot)) return { parent };
  }
  const parent = node.parent();
  if (node !== scopeRoot && parent && !parent.is(listType) && canEditChildren(editor, parent, scopeRoot)) return { parent, at: node.index() + 1 };
}

export function canPasteAt(editor: Editor, target: Component, scopeRoot?: Component) {
  return Boolean(anchorDestination(editor, target, true, scopeRoot));
}

function connectSharedCopies(editor: Editor, root: Component) {
  // A deserialized instance has a forward link. Register the reverse link
  // used by GrapesJS to synchronize each instance and serialize its graph.
  root.onAll(node => {
    const { isInstance, main, instances } = editor.Components.getSymbolInfo(node);
    if (isInstance && main && !instances.includes(node)) main.set('__symbols', [...instances, node]);
  });
}

export function copyPageDesign(editor: Editor, source: Component, page: Page) {
  const { definition, rules } = duplicateDefinition(editor, captureElement(editor, source));
  // The first page owns project settings. Only the design travels with a template.
  delete definition.formaSite;
  delete definition[commentsKey];
  const sourceCode = source.get('formaPage')?.customCode as Page['customCode'];
  definition.formaPage = pageDetails({ ...page, customCode: page.customCode ?? sourceCode });
  const model = editor.Pages.add({ id: page.id, name: page.name, component: definition });
  if (!model) throw new Error('No se pudo copiar el diseño de la página.');
  connectSharedCopies(editor, model.getMainComponent());
  editor.Css.addCollection(rules);
}

export function createSharedComponent(editor: Editor, node: Component, name: string, scopeRoot?: Component) {
  const source = templateComponent(node);
  const parent = source.parent();
  const label = name.trim();
  if (!label || !parent || !canCreateComponent(editor, source, scopeRoot)) return;
  let instance = source;
  let main: Component | undefined;
  const info = editor.Components.getSymbolInfo(source);
  const canonical = info.main ?? source;
  const holder = canonical.parent();
  const library = editor.Components.getSymbols();
  if (!info.isSymbol) {
    main = editor.Components.addSymbol(source);
  } else if (holder && canonical.parents().some(node => library.includes(node))) {
    // This canonical child already has the right styles and backlinks to every
    // rendered copy. Promote it in place so each copy retains its own IDs and
    // text, attribute and nested variant overrides. Only the old main needs a
    // new instance in the slot previously occupied by the promoted child.
    const slot = canonical.clone({ symbol: true });
    const position = { at: canonical.index(), fromInstance: canonical };
    holder.append(slot, position);
    canonical.remove({ temporary: true, fromInstance: canonical });
    if (canonical.parent() === holder) {
      slot.remove({ fromInstance: canonical });
      return;
    }
    main = editor.Components.symbols.add(canonical);
    if (source === canonical) instance = slot;
  } else {
    // CMS repeats have private symbols of their own. Leave the repeat model
    // in place and construct a separate library main from its editable row.
    const { definition, rules } = duplicateDefinition(editor, captureElement(editor, source));
    copiedTree(definition, (part, nested) => {
      const instancePart = nested || typeof part.__symbol === 'string';
      if (!instancePart) part.__symbols = [];
      return instancePart;
    });
    main = editor.Components.symbols.add(definition);
    connectSharedCopies(editor, main);
    editor.Css.addCollection(rules);
    const replacement = editor.Components.addSymbol(main);
    if (!replacement) { main.remove(); return; }
    if (!parent.append(replacement, { at: source.index() }).includes(replacement)) {
      main.remove();
      return;
    }
    source.remove();
    instance = replacement;
  }
  if (!main) return;
  main.setName(label);
  instance.setName(label);
  editor.select(instance);
  return { main, instance };
}

export function pasteElement(editor: Editor, target: Component, value: ElementCopy, inside = true, scopeRoot?: Component) {
  const placed = duplicateDefinition(editor, value);
  const options = [anchorDestination(editor, target, inside, scopeRoot), inside ? anchorDestination(editor, target, false, scopeRoot) : undefined];
  const library = new Map(editor.Components.getSymbols().map(symbol => [symbol.getId(), symbol]));
  const nested = new Set<Component>();
  copiedTree(placed.definition, node => {
    const main = typeof node.__symbol === 'string' ? library.get(node.__symbol) : undefined;
    if (main) nested.add(main);
    return false;
  });
  for (const dest of options) {
    if (!dest || !definitionFits(editor, dest, placed.definition)) continue;
    if ([...nested].some(main => !canNestComponent(editor, dest.parent, main))) continue;
    const [added] = dest.parent.append(placed.definition, { at: dest.at });
    if (added) {
      connectSharedCopies(editor, added);
      editor.Css.addCollection([...placed.rules, ...(value.classRules ?? [])]);
      editor.select(added);
      return added;
    }
  }
}

export function canDuplicateElement(editor: Editor, node: Component, scopeRoot?: Component) {
  return canCopyElement(node) && Boolean(anchorDestination(editor, node, false, scopeRoot));
}

export function duplicateElement(editor: Editor, node: Component, scopeRoot?: Component) {
  const source = templateComponent(node);
  if (canDuplicateElement(editor, source, scopeRoot)) return pasteElement(editor, source, captureElement(editor, source), false, scopeRoot);
}

export function validClass(name: string) {
  return classNamePattern.test(name) && !Object.hasOwn(Object.prototype, name);
}

// Ignore quoted strings and attribute selectors when replacing a class in a compound selector.
function classInSelector(selector: string, from: string, to: string) {
  return selector.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[(?:\\.|[^\]\\])*\]|\\.|\.[\w-]+/g,
    token => token === '.' + from ? '.' + to : token);
}

export function duplicateClass(editor: Editor, node: Component, from: string, to: string) {
  const rules = editor.Css.getAll().models.flatMap(rule => {
    const selectors = rule.getSelectors().map((selector: Selector) => selector.getFullName());
    const extra = rule.get('selectorsAdd') ?? '';
    const renamed = classInSelector(extra, from, to);
    if (!selectors.includes('.' + from) && extra === renamed) return [];
    return [{ ...rule.toJSON(), selectors: selectors.map(sel => sel === '.' + from ? '.' + to : sel), selectorsAdd: renamed } as CssRuleJSON];
  });
  editor.Css.addCollection(rules);
  node.addClass(to);
  node.removeClass(from);
}

export function renameClass(editor: Editor, from: string, to: string) {
  const selector = editor.Selectors.get('.' + from);
  if (!selector) return;
  // A distinct label makes GrapesJS serialize the undo entry as an object.
  selector.set({ name: to, label: '.' + to });
  for (const rule of editor.Css.getAll().models) {
    const old = rule.get('selectorsAdd');
    if (old) {
      const next = classInSelector(old, from, to);
      if (old !== next) rule.set('selectorsAdd', next);
    }
  }
}

export function imageLink(node: Component) {
  if (tagOf(node) !== 'img') return '';
  const element = node.getEl() as HTMLImageElement | undefined;
  const raw = element?.currentSrc || element?.getAttribute('src') || node.get('attributes')?.src;
  if (typeof raw !== 'string' || !safeUrl(raw, true)) return '';
  try { return new URL(raw, element?.ownerDocument.baseURI || window.location.href).href; }
  catch { return ''; }
}
