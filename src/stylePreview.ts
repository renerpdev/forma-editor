import type { Component, Editor } from 'grapesjs';
import { breakpointMedia, type Device } from '../shared/breakpoints';
import { displaysVariant, variantSelector } from './componentVariantProjection';
import { styleTargetSelectors } from './core';
import { id, type Styles } from './model';

export interface StylePreview { set: (changes: Styles) => void; clear: () => void }
export type StartStylePreview = (scope: string) => StylePreview | undefined;
export type CaptureStyleUndo = (revert: () => boolean) => void;
export type ChangeStyleRules = (scope: string, changes: Styles, captureUndo?: CaptureStyleUndo) => void;

// A native double click can supersede the preceding click at any OS click speed.
// Revert only the entries made by that specific edit, while they are still the latest.
export function writeStyleRules(editor: Editor, write: () => void, captureUndo?: CaptureStyleUndo) {
  if (!captureUndo) { write(); return; }
  const history = editor.UndoManager, stack = history.getStack();
  const start = history.getPointer();
  const previous = start >= 0 ? stack.at(start) : undefined;
  write();
  const end = history.getPointer(), last = end >= 0 ? stack.at(end) : undefined;
  const boundary = previous ? stack.indexOf(previous) : -1;
  if (!last || last === previous || (previous && boundary < 0) || end <= boundary) return;
  captureUndo(() => {
    if (history.getPointer() !== end || stack.at(end) !== last) return false;
    for (let step = end; step > boundary; step--) history.undo(false);
    return history.getPointer() === boundary;
  });
}

// Only the live iframe gets the draft. History, sync and exports use the final rule.
export function startStylePreview(editor: Editor, node: Component, scope: string, device: Device, variant?: { main: Component; id: string }): StylePreview | undefined {
  const frame = editor.Canvas.getFrame(), element = node.getEl(frame);
  if (!element?.isConnected) return;
  const doc = element.ownerDocument;
  if (!doc.defaultView) return;
  const selector = variant && variantSelector(editor, variant.main, node, variant.id)?.selector;
  const selectors = variant ? (selector ? [selector] : []) : styleTargetSelectors(editor, node, scope);
  const marked: HTMLElement[] = [];
  const marker = 'data-forma-style-preview-' + id();
  if (!scope && !selectors.some(target => element.matches(target))) {
    for (const model of new Set([node, ...editor.Components.getSymbolInfo(node).relatives])) {
      const el = model.getEl(frame);
      if (el?.isConnected && el.ownerDocument === doc && (!variant || model === node || displaysVariant(editor, model, variant.main, variant.id))) {
        marked.push(el);
      }
    }
    selectors.push(`:is(#forma-style-preview,[${marker}])` + (variant ? `[${marker}]` : ''));
  }
  if (!selectors.length) return;
  // Grapes mounts its authored sheets in the body. Adopted sheets come after them
  // without raising selector specificity or overriding a more specific site rule.
  const sheet = new doc.defaultView.CSSStyleSheet();
  const query = breakpointMedia(device);
  const container = query ? sheet.cssRules[sheet.insertRule('@media ' + query + '{}')] as CSSMediaRule : sheet;
  const rule = container.cssRules[container.insertRule(selectors.join(',') + '{}')] as CSSStyleRule;
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  for (const el of marked) el.setAttribute(marker, '');
  return {
    set(changes) {
      rule.style.cssText = '';
      for (const [key, value] of Object.entries(changes)) rule.style.setProperty(key, value);
    },
    clear() {
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(existing => existing !== sheet);
      for (const el of marked) el.removeAttribute(marker);
    },
  };
}
