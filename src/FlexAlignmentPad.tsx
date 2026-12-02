import type { CSSProperties } from 'react';
import type { StyleBinding } from './StyleInputs';
import { alignmentChoice, alignmentCss, type Axis, type FlexAxis } from './flexLayout';
import { alignmentPoint, LayoutAlignmentPad } from './LayoutAlignmentPad';

type Axes = Record<Axis, FlexAxis>;

export function FlexAlignmentPad({ axes, readCurrent, x, y, sample, write }: {
  axes: Axes; readCurrent: () => { axes: Axes; justify: string }; x: string; y: string; sample: CSSProperties;
  write: StyleBinding['setMany'];
}) {
  function editsAt(point: number) {
    const { axes: current, justify } = readCurrent();
    const position = alignmentPoint(point);
    const single = { [current.x.property]: alignmentCss(current.x, position.x), [current.y.property]: alignmentCss(current.y, position.y) };
    return { single, alternate: {
      'justify-content': justify === 'space-between' ? single['justify-content'] : 'space-between',
    } };
  }
  return <LayoutAlignmentPad x={alignmentChoice(axes.x, x)} y={alignmentChoice(axes.y, y)} editsAt={editsAt} write={write}
    alternateLabel="alternar Espacio entre">
    <div className="flex-alignment-sample" data-main={axes.x.property === 'justify-content' ? 'x' : 'y'} aria-hidden="true" style={sample}>
      <i /><i /><i />
    </div>
  </LayoutAlignmentPad>;
}
