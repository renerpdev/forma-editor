import type { Component, Editor } from 'grapesjs';

// A nested registered instance still points to its own definition even though
// GrapesJS reserves isRoot for the outermost symbol in the current hierarchy.
export function componentDefinition(editor: Editor, node?: Component): Component | undefined {
  if (!node) return;
  const info = editor.Components.getSymbolInfo(node);
  if (info.isInstance && info.main && editor.Components.getSymbols().includes(info.main)) return info.main;
}

export function componentSelectionTarget(editor: Editor, node: Component, scopeRoot?: Component): Component | undefined {
  if (!scopeRoot && !editor.Components.getSymbols().length) return node;
  let target = node;
  for (let current: Component | undefined = node; current; current = current.parent()) {
    if (current === scopeRoot) return target;
    if (componentDefinition(editor, current)) target = current;
  }
  return scopeRoot ? undefined : target;
}

export function canNestComponent(editor: Editor, parent: Component, definition: Component): boolean {
  const definitions = editor.Components.getSymbols();
  const ancestors = new Set<Component>();
  for (let current: Component | undefined = parent; current; current = current.parent()) {
    const main = definitions.includes(current) ? current : componentDefinition(editor, current);
    if (main) ancestors.add(main);
  }
  if (!ancestors.size) return true;
  const visited = new Set<Component>();
  function allowed(main: Component): boolean {
    if (ancestors.has(main)) return false;
    if (visited.has(main)) return true;
    visited.add(main);
    function children(node: Component): boolean {
      return node.components().models.every(child => {
        const nested = componentDefinition(editor, child);
        return nested ? allowed(nested) : children(child);
      });
    }
    return children(main);
  }
  return allowed(definition);
}
