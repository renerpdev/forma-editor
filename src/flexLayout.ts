export const flexDirections = ['row', 'row-reverse', 'column', 'column-reverse'] as const;
export const flexWraps = ['nowrap', 'wrap', 'wrap-reverse'] as const;
export type FlexDirection = typeof flexDirections[number];
export type FlexWrap = typeof flexWraps[number];
export type Axis = 'x' | 'y';
export type Position = 'min' | 'center' | 'max';
export type FlexFlow = { direction: FlexDirection; wrap: FlexWrap };
export interface LayoutAxis {
  axis: Axis;
  property: 'justify-content' | 'align-items' | 'justify-items';
  logicalStartAtMax: boolean;
  startAtMax: boolean;
  startKeyword: 'start' | 'flex-start';
}
export type FlexAxis = LayoutAxis & { property: 'justify-content' | 'align-items' };

// CSS follows the text and flex flow; the inspector's X/Y controls always refer to the physical canvas.
function writingAxis(axis: Axis, writingMode: string, textDirection: string) {
  const vertical = writingMode.startsWith('vertical-') || writingMode.startsWith('sideways-');
  const inline = axis === (vertical ? 'y' : 'x');
  const logicalStartAtMax = inline
    ? (textDirection === 'rtl') !== (writingMode === 'sideways-lr')
    : writingMode.endsWith('-rl');
  return { inline, logicalStartAtMax };
}

export function physicalGridAxis(axis: Axis, writingMode: string, textDirection: string): LayoutAxis {
  const { inline, logicalStartAtMax } = writingAxis(axis, writingMode, textDirection);
  return { axis, property: inline ? 'justify-items' : 'align-items', logicalStartAtMax, startAtMax: logicalStartAtMax, startKeyword: 'start' };
}

export function physicalFlexAxis(axis: Axis, flow: FlexFlow, writingMode: string, textDirection: string): FlexAxis {
  const { inline, logicalStartAtMax } = writingAxis(axis, writingMode, textDirection);
  const main = inline === flow.direction.startsWith('row');
  const reversed = main ? flow.direction.endsWith('-reverse') : flow.wrap === 'wrap-reverse';
  return { axis, property: main ? 'justify-content' : 'align-items', logicalStartAtMax, startAtMax: logicalStartAtMax !== reversed, startKeyword: 'flex-start' };
}

export function alignmentChoice(axis: LayoutAxis, css: string) {
  if (css === 'normal' || css === 'legacy') return axis.property !== 'justify-content' ? 'stretch' : axis.startAtMax ? 'max' : 'min';
  if (css === 'stretch' && axis.property === 'justify-content') return axis.startAtMax ? 'max' : 'min';
  if (css === 'flex-start' || css === 'flow-start') return axis.startAtMax ? 'max' : 'min';
  if (css === 'flex-end' || css === 'flow-end') return axis.startAtMax ? 'min' : 'max';
  if (css === 'start' || css === 'end') return (css === 'start') === axis.logicalStartAtMax ? 'max' : 'min';
  if (axis.axis === 'x' && css === 'left') return 'min';
  if (axis.axis === 'x' && css === 'right') return 'max';
  if (css === 'first baseline') return 'baseline';
  return css;
}

export function alignmentCss(axis: LayoutAxis, choice: string) {
  if (choice === 'min' || choice === 'max') return (choice === 'max') === axis.startAtMax ? axis.startKeyword : axis.startKeyword === 'start' ? 'end' : 'flex-end';
  return choice;
}
