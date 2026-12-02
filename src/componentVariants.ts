import type { Component, Editor } from 'grapesjs';
import { cssKeyPattern, type Device, type Rules, type Styles, validCssValue } from './model';
import { elementSelector, readStyleRules, updateSelectorStyles, updateStyles } from './core';
import {
  repaintVariantNode,
  variantRuleOwner,
  variantSelector,
  variantTarget,
} from './componentVariantProjection';
import { breakpointMedia } from '../shared/breakpoints';

export {
  addComponentVariant,
  componentVariants,
  instanceVariant,
  projectVariant,
  removeComponentVariant,
  renameComponentVariant,
  setInstanceVariant,
  variantAttributes,
  variantTarget,
} from './componentVariantProjection';

export function variantRules(editor: Editor, main: Component, node: Component, id: string): Rules {
  if (!id) {
    const canonical = variantTarget(editor, main, node);
    return canonical ? readStyleRules(editor, elementSelector(canonical)) : {};
  }
  const target = variantSelector(editor, main, node, id);
  return target ? readStyleRules(editor, target.selector) : {};
}

export function updateVariantStyles(
  editor: Editor,
  main: Component,
  node: Component,
  id: string,
  device: Device,
  changes: Styles,
) {
  if (!id) {
    const canonical = variantTarget(editor, main, node);
    if (canonical) updateStyles(editor, canonical, '', device, changes);
    return;
  }
  const entries = Object.entries(changes);
  if (
    !entries.length || entries.some(([key, value]) => !cssKeyPattern.test(key) || !validCssValue(value.trim()))
  ) return;
  const target = variantSelector(editor, main, node, id, entries.some(([, value]) => !!value.trim()));
  if (!target) return;
  updateSelectorStyles(editor, [target.selector], device, changes);
  const query = breakpointMedia(device);
  const rule = editor.Css.getRule(target.selector, query ? { atRuleType: 'media', atRuleParams: query } : {});
  if (rule) {
    if (Object.keys(rule.getStyle()).length) rule.set(variantRuleOwner, target.owner, { silent: true });
    else editor.Css.remove(rule);
  }
  repaintVariantNode(editor, target.canonical);
  editor.trigger('forma:component:update');
}
