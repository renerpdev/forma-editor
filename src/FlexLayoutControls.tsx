import type { CSSProperties } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, CornerDownLeft, CornerDownRight,
  CornerLeftDown, CornerLeftUp, CornerRightDown, CornerRightUp, CornerUpLeft, CornerUpRight, type LucideIcon,
} from 'lucide-react';
import { FlexAlignmentPad } from './FlexAlignmentPad';
import { AxisMenu, LayoutMenu, resetGroup, type MenuGroup } from './LayoutAxisMenu';
import { useStyle, type StyleBinding } from './StyleInputs';
import { flexDirections, flexWraps, physicalFlexAxis, type Axis, type FlexAxis, type FlexFlow, type FlexWrap } from './flexLayout';
import './flexLayout.css';
import { controlTip } from './controlTip';

const arrows = {
  right: { name: 'De izquierda a derecha', icon: ArrowRight, wrap: 'Salto a la derecha' },
  left: { name: 'De derecha a izquierda', icon: ArrowLeft, wrap: 'Salto a la izquierda' },
  down: { name: 'De arriba abajo', icon: ArrowDown, wrap: 'Salto hacia abajo' },
  up: { name: 'De abajo arriba', icon: ArrowUp, wrap: 'Salto hacia arriba' },
} as const;
function travel(axis: FlexAxis) {
  return axis.axis === 'x' ? (axis.startAtMax ? 'left' : 'right') : (axis.startAtMax ? 'up' : 'down');
}

type Axes = Record<Axis, FlexAxis>;
function flowInfo(axes: Axes, wrap: FlexWrap) {
  const mainX = axes.x.property === 'justify-content';
  const main = travel(mainX ? axes.x : axes.y), cross = travel(mainX ? axes.y : axes.x);
  if (wrap === 'nowrap') return { name: arrows[main].name, label: 'Una línea', icon: arrows[main].icon };
  let icon: LucideIcon;
  if (main === 'right') icon = cross === 'down' ? CornerDownLeft : CornerUpLeft;
  else if (main === 'left') icon = cross === 'down' ? CornerDownRight : CornerUpRight;
  else if (main === 'down') icon = cross === 'right' ? CornerRightUp : CornerLeftUp;
  else icon = cross === 'right' ? CornerRightDown : CornerLeftDown;
  return { name: arrows[main].name, label: arrows[cross].wrap, icon };
}

function flexSettings(style: StyleBinding, declaration?: CSSStyleDeclaration) {
  function read(property: string, fallback: string) {
    const css = declaration ? declaration.getPropertyValue(property).trim() : style.get(property, fallback);
    return css && !/^(?:var\(|(?:inherit|initial|unset|revert(?:-layer|-rule)?)$)/.test(css)
      ? css : style.computed?.getPropertyValue(property).trim() || fallback;
  }
  const direction = read('flex-direction', 'row'), wrap = read('flex-wrap', 'nowrap');
  const flow: FlexFlow = {
    direction: flexDirections.find(value => value === direction) ?? 'row',
    wrap: flexWraps.find(value => value === wrap) ?? 'nowrap',
  };
  const writing = read('writing-mode', 'horizontal-tb'), reading = read('direction', 'ltr') === 'rtl' ? 'rtl' : 'ltr';
  function axesFor(candidate: FlexFlow): Axes {
    return { x: physicalFlexAxis('x', candidate, writing, reading), y: physicalFlexAxis('y', candidate, writing, reading) };
  }
  const axes = axesFor(flow), justify = read('justify-content', 'normal'), align = read('align-items', 'normal');
  return { flow, writing, reading, axes, axesFor, justify, align,
    x: axes.x.property === 'justify-content' ? justify : align,
    y: axes.y.property === 'justify-content' ? justify : align } as const;
}

export function FlexLayoutControls() {
  const style = useStyle();
  const { flow, writing, reading, axes, axesFor, justify, align, x, y } = flexSettings(style);
  // An undo or another inspector edit can precede the next React frame.
  const readCurrent = () => flexSettings(style, style.currentDeclaration?.());
  const isRow = flow.direction.startsWith('row');
  const directions: MenuGroup[] = flexDirections.map(direction => {
    const items = flexWraps.map(wrap => {
      const entry = flowInfo(axesFor({ direction, wrap }), wrap);
      return { label: entry.label, accessibleName: entry.name + ' · ' + entry.label, icon: entry.icon,
        checked: direction === flow.direction && wrap === flow.wrap, help: `flex-direction: ${direction}\nflex-wrap: ${wrap}`,
        select: () => style.setMany({ 'flex-direction': direction, 'flex-wrap': wrap }) };
    });
    return { name: flowInfo(axesFor({ direction, wrap: 'nowrap' }), 'nowrap').name, heading: true, items };
  });
  if (['flex-direction', 'flex-wrap', 'flex-flow'].some(key => Object.hasOwn(style.own, key)))
    directions.push(resetGroup('Quita la dirección y el salto de línea de este selector en el breakpoint activo.',
      () => style.setMany({ 'flex-flow': '', 'flex-direction': '', 'flex-wrap': '' })));
  const wrapped: FlexFlow = { ...flow, wrap: flow.wrap === 'nowrap' ? 'wrap' : flow.wrap };
  const WrapIcon = flowInfo(axesFor(wrapped), wrapped.wrap).icon;
  const sample: CSSProperties = {
    flexDirection: flow.direction, flexWrap: flow.wrap, writingMode: writing as CSSProperties['writingMode'], direction: reading,
    justifyContent: justify,
    alignItems: align,
  };
  return <>
    <div className="control-row flex-direction-row"><span>Dirección</span><div className="display-control flex-direction-strip">
      <div className="style-options" role="group" aria-label="Dirección flex">
        {(['row', 'column'] as const).map(direction => {
          const selected = isRow === (direction === 'row');
          const info = flowInfo(axesFor({ direction: selected ? flow.direction : direction, wrap: 'nowrap' }), 'nowrap');
          return <button key={direction} type="button" aria-label={direction === 'row' ? 'Fila' : 'Columna'} {...controlTip(info.name)}
            aria-pressed={selected} onClick={() => {
              if (readCurrent().flow.direction.startsWith('row') !== (direction === 'row')) style.set('flex-direction', direction);
            }}><info.icon size={15} /></button>;
        })}
        <button type="button" aria-label="Ajustar en varias líneas" data-control-tip="Ajustar en varias líneas" aria-pressed={flow.wrap !== 'nowrap'}
          onClick={() => {
            style.set('flex-wrap', readCurrent().flow.wrap === 'nowrap' ? 'wrap' : 'nowrap');
          }}><WrapIcon size={15} /></button>
      </div>
      <LayoutMenu label="Más opciones de dirección flex" panelLabel="Dirección y salto de línea" triggerClass="flex-direction-more"
        trigger={<ChevronDown size={13} />} groups={directions} />
    </div></div>
    <div className="control-row flex-alignment-row"><span>Alinear</span><div className="flex-alignment-controls">
      <FlexAlignmentPad axes={axes} readCurrent={readCurrent} x={x} y={y} sample={sample} write={style.setMany} />
      <div className="flex-axis-fields"><AxisMenu mapping={axes.x} css={x} /><AxisMenu mapping={axes.y} css={y} /></div>
    </div></div>
  </>;
}
