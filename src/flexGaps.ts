import { list } from 'postcss';
import { cascadeDevices, type Device } from '../shared/breakpoints';
import type { Rules, Styles } from './model';

export type GapAxis = 'row-gap' | 'column-gap';
export type GapProperty = GapAxis | 'gap';
const cascadeKeyword = /^(?:inherit|initial|unset|revert(?:-layer|-rule)?)$/i;
const variableCall = /^var\(\s*(--[^\s,)]+)\s*(?:,([\s\S]*))?\)$/i;

export function gapParts(value: string) {
  return list.space(value).filter(part => part.replace(/\/\*[\s\S]*?\*\//g, '').trim());
}

// CSSOM leaves the longhands of a shorthand containing var() empty. Keep the
// authored tokens so a later axis override never turns its sibling into pixels.
export function authoredFlexGaps(rules: Rules, device: Device): Record<GapProperty, string> {
  let row = '', column = '';
  for (const breakpoint of cascadeDevices(device)) {
    for (const [property, raw] of Object.entries(rules[breakpoint] ?? {})) {
      if (!raw) continue;
      if (property === 'gap' || property === 'grid-gap') {
        const [first, second = first] = gapParts(raw);
        row = first ?? '';
        column = second ?? '';
      } else if (property === 'row-gap' || property === 'grid-row-gap') row = raw.trim();
      else if (property === 'column-gap' || property === 'grid-column-gap') column = raw.trim();
    }
  }
  const gap = row === column ? row : row && column && !cascadeKeyword.test(row) && !cascadeKeyword.test(column) ? row + ' ' + column : '';
  return { gap, 'row-gap': row, 'column-gap': column };
}

export function gapAxisValue(axis: GapAxis, raw: string, computed?: CSSStyleDeclaration) {
  const reference = variableCall.exec(raw);
  if (!reference || !computed) return raw;
  // A custom property used as the entire gap shorthand can supply both axes.
  // Single-value references stay editable as references, including design variables.
  const values = gapParts(computed.getPropertyValue(reference[1]).trim() || reference[2]?.trim() || '');
  if (values.length !== 2) return raw;
  const value = axis === 'row-gap' ? values[0] : values[1];
  return computed.getPropertyValue(axis) !== 'normal' || value === 'normal' ? value : raw;
}

export function flexGapChanges(own: Styles, property: GapProperty, value: string, axes: Record<GapAxis, string>): Styles {
  let changes: Styles = { [property]: value };
  if (property === 'gap') changes = { 'row-gap': '', 'column-gap': '', gap: value };
  // Keep a shared shorthand (including CSS variables) live underneath explicit
  // axes. Clearing its contribution to just one axis preserves the other one.
  else if (!value && (own.gap || own['grid-gap'])) {
    const sibling = property === 'row-gap' ? 'column-gap' : 'row-gap';
    changes = { gap: '', [property]: '', [sibling]: axes[sibling] };
  }
  for (const [key, next] of Object.entries(changes)) {
    if (!next && own['grid-' + key]) changes['grid-' + key] = '';
  }
  return changes;
}
