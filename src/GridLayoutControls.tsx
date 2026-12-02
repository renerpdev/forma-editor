import type { CSSProperties } from 'react';
import {
  AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart, AlignHorizontalSpaceAround,
  AlignHorizontalSpaceBetween, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart,
  AlignVerticalSpaceAround, AlignVerticalSpaceBetween, ChevronDown, Grid2X2Plus, StretchHorizontal, StretchVertical, WrapText,
} from 'lucide-react';
import { GridTrackControls } from './GridTrackControls';
import { alignmentPoint, LayoutAlignmentPad } from './LayoutAlignmentPad';
import { AxisMenu } from './LayoutAxisMenu';
import { LayoutGapControls } from './LayoutGapControls';
import { LayoutLabel, Options, useStyle } from './StyleInputs';
import { alignmentChoice, alignmentCss, physicalGridAxis, type LayoutAxis } from './flexLayout';
import { resolvedStyleKeyword } from './styleBoxContext';
import './gridLayout.css';
import { controlTip } from './controlTip';

function TrackAlignment({ name, axis }: { name: 'Columnas' | 'Filas'; axis: LayoutAxis }) {
  const style = useStyle();
  const property = name === 'Columnas' ? 'justify-content' : 'align-content';
  const raw = resolvedStyleKeyword(style.get(property, 'normal'), style.computed?.getPropertyValue(property));
  const value = raw === 'normal' ? 'stretch' : raw.replace(/^flex-/, '');
  const x = axis.axis === 'x';
  const start = x ? AlignHorizontalJustifyStart : AlignVerticalJustifyStart;
  const end = x ? AlignHorizontalJustifyEnd : AlignVerticalJustifyEnd;
  const options = [
    { value: 'start', label: 'Al inicio', icon: axis.startAtMax ? end : start },
    { value: 'center', label: 'Centrar', icon: x ? AlignHorizontalJustifyCenter : AlignVerticalJustifyCenter },
    { value: 'end', label: 'Al final', icon: axis.startAtMax ? start : end },
    { value: 'stretch', label: 'Estirar', icon: x ? StretchHorizontal : StretchVertical },
    { value: 'space-between', label: 'Espacio entre', icon: x ? AlignHorizontalSpaceBetween : AlignVerticalSpaceBetween },
    { value: 'space-around', label: 'Espacio alrededor', icon: x ? AlignHorizontalSpaceAround : AlignVerticalSpaceAround },
  ];
  return <div className="control-row"><LayoutLabel properties={[property, 'place-content']}>{name}</LayoutLabel><Options label={'Distribución de ' + name.toLowerCase()} value={value}
    options={options} onChange={next => style.set(property, next)} /></div>;
}

export function GridLayoutControls() {
  const style = useStyle();
  function read(property: string, fallback: string) {
    return resolvedStyleKeyword(style.get(property, fallback), style.computed?.getPropertyValue(property));
  }
  const writing = read('writing-mode', 'horizontal-tb'), direction = read('direction', 'ltr') === 'rtl' ? 'rtl' : 'ltr';
  const x = physicalGridAxis('x', writing, direction), y = physicalGridAxis('y', writing, direction);
  const inline = x.property === 'justify-items' ? x : y, block = inline === x ? y : x;
  const xValue = read(x.property, 'normal'), yValue = read(y.property, 'normal');
  const flow = read('grid-auto-flow', 'row').split(/\s+/);
  const column = flow.includes('column'), dense = flow.includes('dense');
  function setFlow(byColumn: boolean, packed: boolean) {
    style.set('grid-auto-flow', (byColumn ? 'column' : 'row') + (packed ? ' dense' : ''));
  }
  const sample: CSSProperties = { writingMode: writing as CSSProperties['writingMode'], direction,
    justifyItems: read('justify-items', 'normal'), alignItems: read('align-items', 'normal') };
  return <div className="grid-layout-controls">
    <GridTrackControls />
    <div className="control-row"><LayoutLabel properties={['grid-auto-flow', 'grid']}>Dirección</LayoutLabel><div className="grid-flow-controls">
      <div className="style-options" role="group" aria-label="Dirección de grid">
        {([false, true] as const).map(byColumn => {
          const label = byColumn ? 'Por columnas' : 'Por filas', axis = byColumn ? block : inline;
          const angle = axis.axis === 'x' ? (axis.startAtMax ? 180 : 0) : (axis.startAtMax ? -90 : 90);
          return <button key={label} type="button" aria-label={label} data-control-tip={label} aria-pressed={column === byColumn}
            onClick={() => setFlow(byColumn, dense)}><WrapText size={15} style={{ transform: 'rotate(' + angle + 'deg)' }} /></button>;
        })}
      </div>
      <button type="button" className="icon-button grid-tool" aria-label="Rellenar huecos" {...controlTip("Rellenar huecos con elementos que quepan")}
        aria-pressed={dense} onClick={() => setFlow(column, !dense)}><Grid2X2Plus size={15} /></button>
    </div></div>
    <div className="control-row"><LayoutLabel properties={['align-items', 'justify-items', 'place-items']}>Alinear</LayoutLabel><div className="flex-alignment-controls">
      <LayoutAlignmentPad x={alignmentChoice(x, xValue)} y={alignmentChoice(y, yValue)} write={style.setMany}
        alternateLabel="alternar el estiramiento en las columnas" crossLabel="alternar el estiramiento en las filas" editsAt={index => {
        const point = alignmentPoint(index);
        const current = style.currentDeclaration?.();
        function toggle(axis: LayoutAxis) {
          const css = resolvedStyleKeyword(current?.getPropertyValue(axis.property) || read(axis.property, 'normal'), style.computed?.getPropertyValue(axis.property));
          return alignmentChoice(axis, css) === 'stretch' ? alignmentCss(axis, point[axis.axis]) : 'stretch';
        }
        return { single: { [x.property]: alignmentCss(x, point.x), [y.property]: alignmentCss(y, point.y) },
          alternate: { [inline.property]: toggle(inline) }, cross: { [block.property]: toggle(block) } };
      }}>
        <div className="grid-alignment-sample" style={sample} aria-hidden="true"><i /></div>
      </LayoutAlignmentPad>
      <div className="flex-axis-fields"><AxisMenu mapping={x} css={xValue} /><AxisMenu mapping={y} css={yValue} /></div>
    </div></div>
    <LayoutGapControls layout="grid" />
    <details className="grid-track-alignment"><summary><ChevronDown size={13} />Más opciones de alineación</summary>
      <TrackAlignment name="Columnas" axis={inline} /><TrackAlignment name="Filas" axis={block} />
    </details>
  </div>;
}
