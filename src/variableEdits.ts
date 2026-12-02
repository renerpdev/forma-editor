import type { Component, Editor } from 'grapesjs';
import { updateSite } from './core';
import { changeModeToken, collectionsOf, modeAttribute, resolveVariableReferences, type VariableCollection } from './designVariables';

export type ChangeVariables = (change: (collections: VariableCollection[]) => void) => void;

export function applyVariableMode(node: Component, collection: string, mode: string) {
  const current = String(node.getAttributes()[modeAttribute] ?? '');
  const next = changeModeToken(current, collection, mode);
  if (next === current) return;
  if (next) node.addAttributes({ [modeAttribute]: next });
  else node.removeAttributes(modeAttribute);
}

export function editVariableCollections(editor: Editor, change: Parameters<ChangeVariables>[0]) {
  updateSite(editor, site => {
    const previous = collectionsOf(site);
    const next = structuredClone(previous);
    change(next);
    const retained = new Set(next.flatMap(collection => collection.variables.map(variable => variable.id)));
    const removed = new Map(previous.flatMap(collection => collection.variables.filter(variable => !retained.has(variable.id)).map(variable => [variable.id, variable.value] as const)));
    if (removed.size) {
      // Freeze authored bindings at their last base value across selectors, pages and breakpoints.
      for (const rule of editor.Css.getAll().models) {
        const style = rule.getStyle();
        const edits: Record<string, string> = {};
        for (const [key, value] of Object.entries(style)) {
          if (typeof value !== 'string') continue;
          const nextValue = resolveVariableReferences(value, removed);
          if (value !== nextValue) edits[key] = nextValue;
        }
        if (Object.keys(edits).length) rule.addStyle(edits);
      }
    }
    const obsolete = new Set<string>();
    for (const old of previous) {
      const collection = next.find(item => item.id === old.id);
      if (!collection?.modes.length && old.modes.length) obsolete.add(old.id + ':base');
      for (const mode of old.modes) {
        if (mode.condition === 'manual' && !collection?.modes.some(item => item.id === mode.id && item.condition === 'manual')) obsolete.add(old.id + ':' + mode.id);
      }
    }
    if (obsolete.size) {
      const roots = [...editor.Components.getSymbols(), ...editor.Pages.getAll().map(page => page.getMainComponent())];
      for (const root of roots) root.onAll(node => {
        const tokens = String(node.getAttributes()[modeAttribute] ?? '');
        if (!tokens) return;
        const nextTokens = tokens.split(/\s+/).filter(token => !obsolete.has(token)).join(' ');
        if (nextTokens === tokens) return;
        if (nextTokens) node.addAttributes({ [modeAttribute]: nextTokens });
        else node.removeAttributes(modeAttribute);
      });
    }
    site.variableCollections = next;
  });
}
