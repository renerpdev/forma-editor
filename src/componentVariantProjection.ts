import type { Component, Editor } from 'grapesjs';
import { componentDefinition } from './componentEditing';
import { type ComponentVariant, id as newId } from './model';
import { validVariantId as safeId, variantFields } from '../shared/componentVariants';

const {
  catalog: variantsKey,
  anchor: anchorKey,
  selection: selectionKey,
  slotDefault: defaultKey,
  slot: slotKey,
  localChoice: localChoiceKey,
} = variantFields;
export const variantAttribute = 'data-forma-variant-style';
export const variantRuleOwner = 'formaVariantRule';
const local = { noPropagate: true, silent: false };
export interface VariantPreview {
  main: Component;
  id: string;
}
const previews = new WeakMap<Component, VariantPreview>();

export function componentVariants(main: Component): ComponentVariant[] {
  const value: unknown = main.get(variantsKey);
  return Array.isArray(value)
    ? value.filter((v) => v && safeId(v.id) && typeof v.name === 'string' && v.name.trim())
    : [];
}

function requireDefinition(editor: Editor, main: Component) {
  if (!editor.Components.getSymbols().includes(main)) {
    throw new Error('El componente ya no está en la biblioteca.');
  }
}

function variantName(main: Component, name?: string, except?: string) {
  const names = ['Base', ...componentVariants(main).filter(v => v.id !== except).map(v => v.name)];
  const taken = (candidate: string) => names.some(existing => candidate.localeCompare(existing, 'es', { sensitivity: 'base' }) === 0);
  if (name === undefined) {
    let number = 1;
    while (taken(`Variante ${number}`)) number++;
    return `Variante ${number}`;
  }
  const result = name.trim();
  if (!result) throw new Error('Escribe un nombre para la variante.');
  if (taken(result)) {
    throw new Error('Ya existe una variante con ese nombre.');
  }
  return result;
}

function requireVariant(main: Component, id: string) {
  if (!id || !componentVariants(main).some((v) => v.id === id)) {
    throw new Error('La variante ya no está disponible.');
  }
}

function keyOf(component: Component) {
  const key: unknown = component.get(anchorKey);
  return safeId(key) ? key : '';
}

function ensureKey(editor: Editor, main: Component, node: Component) {
  const old = keyOf(node);
  if (old) return old;
  let key = node.getId();
  // Remember the original native ID, independently of later HTML ID edits.
  // IDs reused after a rename must get a different anchor.
  let used = !safeId(key);
  const roots = node === main ? editor.Components.getSymbols() : [main];
  for (const root of roots) {
    root.onAll((other) => {
      if (other !== node && keyOf(other) === key) used = true;
    });
  }
  if (used) key = newId();
  node.set(anchorKey, key, local);
  return key;
}

function location(editor: Editor, node: Component, onlyAnchored = false) {
  if (onlyAnchored && !keyOf(node)) {
    // Most page nodes and CMS repeat items have no variant CSS at all. Do not
    // enumerate all native symbol relatives for every such node in an export.
    const linked = node.get('__symbol');
    if (!linked || (typeof linked.get === 'function' && !keyOf(linked))) return;
  }
  const definitions = editor.Components.getSymbols();
  if (!definitions.length) return;
  const info = editor.Components.getSymbolInfo(node);
  const canonical = info.main ?? node;
  if (onlyAnchored && !keyOf(canonical)) return;
  for (let root: Component | undefined = node; root; root = root.parent()) {
    const linked = root === node ? info : editor.Components.getSymbolInfo(root);
    const main = definitions.includes(root)
      ? root
      : linked.isInstance && linked.main && definitions.includes(linked.main)
      ? linked.main
      : undefined;
    if (!main) continue;
    if (info.main || root === main) return { root, main, canonical };
    return;
  }
}

export function variantTarget(editor: Editor, main: Component, node: Component) {
  const target = location(editor, node);
  return target?.main === main ? target.canonical : undefined;
}

function definitionSlot(editor: Editor, root: Component, main: Component) {
  const parent = root.parent();
  const outer = parent && location(editor, parent);
  if (!outer) return;
  if (outer.root === outer.main) return root;
  const siblings = outer.canonical.components();
  const key = root.get(slotKey);
  if (safeId(key)) {
    const matches = siblings.models.filter((child) =>
      child.get(slotKey) === key && componentDefinition(editor, child) === main
    );
    if (matches.length === 1) return matches[0];
  }
  // Existing projects lack slot keys. The linked *parent* identifies the
  // definition subtree; verify the exact child before assigning a durable key.
  const candidate = siblings.at(root.index());
  if (candidate && componentDefinition(editor, candidate) === main) return candidate;
}

function selectedVariant(editor: Editor, main: Component, root: Component) {
  const slot = definitionSlot(editor, root, main);
  const inherited = slot?.get(defaultKey) ?? slot?.get(selectionKey);
  const selected: unknown = slot === root
    ? inherited
    : (slot && root.get(localChoiceKey) === false ? inherited : root.get(selectionKey) ?? inherited);
  return safeId(selected) && componentVariants(main).some((v) => v.id === selected) ? selected : '';
}

function editingSlot(editor: Editor, instance: Component, main: Component, parentRoot?: Component) {
  if (!parentRoot || instance === parentRoot) return instance;
  const parent = instance.parent();
  const outer = parent && location(editor, parent);
  if (outer && (parentRoot === outer.root || parentRoot === outer.main)) {
    return definitionSlot(editor, instance, main) ?? instance;
  }
  return instance;
}

export function instanceVariant(editor: Editor, instance: Component, editingParentRoot?: Component) {
  const main = componentDefinition(editor, instance);
  return main ? selectedVariant(editor, main, editingSlot(editor, instance, main, editingParentRoot)) : '';
}

function marker(main: Component, node: Component, id: string) {
  const owner = keyOf(main), key = keyOf(node);
  return owner && key ? owner + '/' + id + '/' + key : '';
}

function projectedVariant(
  editor: Editor,
  found: NonNullable<ReturnType<typeof location>>,
  preview?: VariantPreview,
) {
  return preview?.main === found.root
    ? (componentVariants(found.main).some((v) => v.id === preview.id) ? preview.id : '')
    : selectedVariant(editor, found.main, found.root);
}

export function displaysVariant(editor: Editor, node: Component, main: Component, id: string) {
  const found = location(editor, node);
  return found?.main === main && projectedVariant(editor, found, previews.get(found.root)) === id;
}

function projectedMarker(editor: Editor, found: NonNullable<ReturnType<typeof location>>, preview?: VariantPreview) {
  const id = projectedVariant(editor, found, preview);
  return id && marker(found.main, found.canonical, id);
}

export function variantAttributes(
  editor: Editor,
  node: Component,
  preview?: VariantPreview,
): Record<string, string> {
  const found = location(editor, node, true);
  const value = found && projectedMarker(editor, found, preview);
  return value ? { [variantAttribute]: value } : {};
}

export function variantSelector(editor: Editor, main: Component, node: Component, id: string, create = false) {
  const canonical = variantTarget(editor, main, node);
  if (!canonical || !id || !componentVariants(main).some((v) => v.id === id)) return;
  if (create) {
    ensureKey(editor, main, main);
    ensureKey(editor, main, canonical);
  }
  const token = marker(main, canonical, id);
  if (!token) return;
  const attr = '[' + variantAttribute + '="' + token + '"]';
  // The native definition ID and its marked replicas share one rule. :is()
  // retains ID specificity, so a variant can override the inherited native #id rule.
  return {
    selector: ':is(#' + CSS.escape(keyOf(canonical)) + attr + ',' + attr + ')',
    owner: keyOf(main) + '/' + id,
    canonical,
  };
}

function paintNode(editor: Editor, node: Component) {
  if (!node.views?.length) return;
  const found = location(editor, node, true);
  const value = found && projectedMarker(editor, found, previews.get(found.root));
  for (const view of node.views) {
    const el = view.el;
    if (el.nodeType !== 1) continue;
    if (value) {
      if (el.getAttribute(variantAttribute) !== value) el.setAttribute(variantAttribute, value);
    } else if (el.hasAttribute(variantAttribute)) el.removeAttribute(variantAttribute);
  }
}

function paintTree(editor: Editor, root: Component) {
  root.onAll((node) => paintNode(editor, node));
}

export function repaintVariantNode(editor: Editor, node: Component) {
  paintNode(editor, node);
  for (const copy of editor.Components.getSymbolInfo(node).instances) paintNode(editor, copy);
}

export function projectVariant(editor: Editor, main: Component, id: string) {
  if (id) requireVariant(main, id);
  const preview = { main, id };
  previews.set(main, preview);
  paintTree(editor, main);
  return () => {
    if (previews.get(main) !== preview) return;
    previews.delete(main);
    paintTree(editor, main);
  };
}

export function installVariantProjection(editor: Editor) {
  editor.on('component:mount', (node) => paintNode(editor, node));
  editor.on('component:update:attributes', (node) => queueMicrotask(() => paintNode(editor, node)));
  editor.on('component:update:' + selectionKey, (node) => paintTree(editor, node));
  editor.on('undo redo project:load', () => {
    const root = editor.Pages.getSelected()?.getMainComponent();
    if (root) queueMicrotask(() => paintTree(editor, root));
  });
  editor.on('component:clone', (node) => {
    // The definition owns its catalog and node anchors. Clones read them via
    // the native symbol link. A duplicated instance retains its local choice.
    for (const key of [anchorKey, variantsKey]) if (node.has(key)) node.unset(key, { silent: true });
    if (!editor.Components.getSymbolInfo(node).isInstance && node.has(selectionKey)) {
      node.unset(selectionKey, { silent: true });
    }
  });
}

export function addComponentVariant(editor: Editor, main: Component, name?: string): ComponentVariant {
  requireDefinition(editor, main);
  const variant = { id: newId(), name: variantName(main, name) };
  ensureKey(editor, main, main);
  if (!main.has(variantsKey)) main.set(variantsKey, [], { silent: true });
  main.set(variantsKey, [...componentVariants(main), variant], local);
  editor.trigger('forma:component:update');
  return variant;
}

export function renameComponentVariant(editor: Editor, main: Component, id: string, name: string) {
  requireDefinition(editor, main);
  requireVariant(main, id);
  const changed = { id, name: variantName(main, name, id) };
  if (componentVariants(main).find(v => v.id === id)?.name === changed.name) return changed;
  main.set(variantsKey, componentVariants(main).map((v) => v.id === id ? changed : v), local);
  editor.trigger('forma:component:update');
  return changed;
}

export function setInstanceVariant(
  editor: Editor,
  instance: Component,
  id: string,
  editingParentRoot?: Component,
) {
  const main = componentDefinition(editor, instance);
  if (!main) throw new Error('Selecciona una instancia de la biblioteca.');
  if (id) requireVariant(main, id);
  instance = editingSlot(editor, instance, main, editingParentRoot);
  const slot = definitionSlot(editor, instance, main);
  if (slot === instance) {
    const previous = instance.get(defaultKey) ?? instance.get(selectionKey) ?? '';
    if (id === previous) return;
    const copies = editor.Components.getSymbolInfo(main).instances.filter((other) =>
      other !== instance && definitionSlot(editor, other, main) === instance
    );
    const siblings = instance.parent()!.components();
    const current = instance.get(slotKey);
    const key = safeId(current) && siblings.models.every((other) =>
        other === instance || other.get(slotKey) !== current
      )
      ? current
      : newId();
    instance.set(slotKey, key, { silent: true });
    // A node may have been assigned a variant on the page before its parent
    // became a reusable component. That original choice becomes the slot default.
    if (instance.has(selectionKey)) instance.unset(selectionKey, { silent: true });
    if (!instance.has(defaultKey)) instance.set(defaultKey, previous, { silent: true });
    for (const copy of copies) {
      copy.set(slotKey, key, { silent: true });
      if (!copy.get(localChoiceKey) && copy.get(selectionKey) === previous) {
        copy.unset(selectionKey, { silent: true });
      }
    }
    instance.set(defaultKey, id, local);
    for (const copy of [instance, ...copies]) paintTree(editor, copy);
    editor.trigger('forma:component:update');
    return;
  }
  if ((!slot && (instance.get(selectionKey) ?? '') === id) ||
      (slot && instance.get(selectionKey) === id && instance.get(localChoiceKey) === true)) return;
  // Backbone redo replays changed values. Represent Base explicitly when the
  // user resets a prior choice, so redo can restore the empty selection.
  if (slot) {
    if (!instance.has(localChoiceKey)) instance.set(localChoiceKey, false, { silent: true });
    if (!instance.has(selectionKey)) {
      instance.set(selectionKey, selectedVariant(editor, main, instance), { silent: true });
    }
    instance.set({ [selectionKey]: id, [localChoiceKey]: true }, local);
  } else {
    if (!instance.has(selectionKey)) instance.set(selectionKey, '', { silent: true });
    instance.set(selectionKey, id, local);
  }
  paintTree(editor, instance);
  editor.trigger('forma:component:update');
}

export function removeComponentVariant(editor: Editor, main: Component, id: string) {
  requireDefinition(editor, main);
  requireVariant(main, id);
  const owner = keyOf(main) + '/' + id;
  const instances = editor.Components.getSymbolInfo(main).instances;
  for (const instance of instances) {
    if (instance.get(selectionKey) === id) instance.set(selectionKey, '', local);
    if (instance.get(defaultKey) === id) instance.set(defaultKey, '', local);
  }
  for (const rule of [...editor.Css.getAll().models]) {
    if (rule.get(variantRuleOwner) === owner) editor.Css.remove(rule);
  }
  main.set(variantsKey, componentVariants(main).filter((v) => v.id !== id), local);
  if (previews.get(main)?.id === id) previews.delete(main);
  for (const root of [main, ...instances]) paintTree(editor, root);
  editor.trigger('forma:component:update');
}
