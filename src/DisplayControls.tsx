import { useEffect, useRef, useState } from 'react';
import {
  AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, Baseline, Box, ChevronDown,
  Columns3, EyeOff, Grid2X2, Layers, List, RectangleHorizontal, Ruler, Subscript, Superscript, Table2, Type, type LucideIcon,
} from 'lucide-react';
import { LayoutMenu, resetGroup, type MenuGroup } from './LayoutAxisMenu';
import { LayoutLabel, Options, PropertyField, useStyle, type Option } from './StyleInputs';

const primaryModes = [['block', 'Bloque'], ['flex', 'Flex'], ['grid', 'Grid']] as const;
interface DisplayMode { value: string; label: string; short?: string; icon: LucideIcon }
const inlineModes: DisplayMode[] = [
  { value: 'inline-block', label: 'Inline-block', short: 'In-block', icon: RectangleHorizontal },
  { value: 'inline-flex', label: 'Inline-flex', short: 'In-flex', icon: Columns3 },
  { value: 'inline-grid', label: 'Inline-grid', short: 'In-grid', icon: Grid2X2 },
  { value: 'inline', label: 'Inline', icon: Type },
];
const hiddenMode: DisplayMode = { value: 'none', label: 'Oculto', icon: EyeOff };
const otherModes: DisplayMode[] = [
  { value: 'contents', label: 'contents', icon: Layers }, { value: 'flow-root', label: 'flow-root', icon: Box },
  { value: 'list-item', label: 'list-item', icon: List }, { value: 'table', label: 'table', icon: Table2 },
  { value: 'table-row', label: 'table-row', icon: Table2 }, { value: 'table-cell', label: 'table-cell', icon: Table2 },
];

export function DisplayControl({ value, change }: {
  value: string; change: (display: string) => void;
}) {
  const style = useStyle();
  const primary = primaryModes.some(([key]) => key === value);
  const current = [...inlineModes, hiddenMode, ...otherModes].find(mode => mode.value === value);
  const fourth = current ?? { value, label: value, icon: Box };
  const item = (mode: DisplayMode) => {
    const reason = style.restriction('display', mode.value);
    return { label: mode.label, icon: mode.icon, checked: !reason && mode.value === value, disabled: !!reason,
      help: reason ?? 'display: ' + mode.value, select: () => change(mode.value) };
  };
  const extras = !primary && !current ? [fourth, ...otherModes] : otherModes;
  const groups: MenuGroup[] = [
    { name: 'En línea', items: inlineModes.map(item) },
    { name: 'Visibilidad', items: [item(hiddenMode)] },
    { name: 'Otros valores CSS', collapsible: true, items: extras.map(item) },
  ];
  if (Object.hasOwn(style.own, 'display')) groups.push(resetGroup('Quita el display de este selector en el breakpoint activo.', () => change('')));
  const shortcuts: Option[] = primaryModes.map(([key, label]) => {
    const reason = style.restriction('display', key);
    return { value: key, label, disabled: !!reason, hint: reason };
  });
  if (primary) shortcuts.push({ value: hiddenMode.value, label: hiddenMode.label, disabled: false, hint: 'Ocultar el elemento' });
  return <div className="control-row"><LayoutLabel properties={['display']}>Display</LayoutLabel><div className="display-control layout-display">
    <Options label="Display" value={value} options={shortcuts} onChange={change} />
    <LayoutMenu compact label="Más valores de display" groups={groups}
      triggerClass={'display-menu-trigger' + (primary ? '' : ' has-value') + (!primary && !style.restriction('display', value) ? ' selected' : '')}
      trigger={<>{!primary && <span>{fourth.short ?? fourth.label}</span>}<ChevronDown size={12} aria-hidden="true" /></>} />
  </div></div>;
}

const lineAlignments = [
  { value: 'baseline', label: 'Línea base', icon: Baseline },
  { value: 'top', label: 'Arriba', icon: AlignVerticalJustifyStart },
  { value: 'middle', label: 'Centro', icon: AlignVerticalJustifyCenter },
  { value: 'bottom', label: 'Abajo', icon: AlignVerticalJustifyEnd },
];
const textAlignments = [
  { value: 'text-top', label: 'Arriba del texto', icon: AlignVerticalJustifyStart },
  { value: 'text-bottom', label: 'Abajo del texto', icon: AlignVerticalJustifyEnd },
  { value: 'super', label: 'Superíndice', icon: Superscript }, { value: 'sub', label: 'Subíndice', icon: Subscript },
];

export function InlineAlignment({ cell }: { cell: boolean }) {
  const style = useStyle();
  const property = 'vertical-align';
  const value = style.get(property, 'baseline');
  const [editOffset, setEditOffset] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editOffset) {
      const input = field.current?.querySelector('input');
      input?.focus(); input?.select();
    }
  }, [editOffset]);
  function change(next: string) {
    if (style.set(property, next)) setEditOffset(false);
  }
  const choices = cell ? lineAlignments : [...lineAlignments, ...textAlignments];
  const current = choices.find(option => option.value === value);
  const groups: MenuGroup[] = [{ name: 'Alineación', items: choices.map(option => ({
    ...option, checked: value === option.value, help: 'vertical-align: ' + option.value, select: () => change(option.value),
  })) }];
  if (!cell) groups.push({ name: 'Medida', items: [{ label: current ? 'Desplazamiento…' : value, icon: Ruler,
    checked: !current, help: 'Desplaza el elemento con una longitud o un porcentaje.', select: () => setEditOffset(true) }] });
  else if (!current) groups.unshift({ name: 'Valor actual', items: [{ label: value, checked: true, help: 'vertical-align: ' + value, select: () => {} }] });
  if (Object.hasOwn(style.own, property)) groups.push(resetGroup('Recupera la alineación del estilo anterior.', () => change('')));
  return <>
    <div className="control-row inline-alignment"><LayoutLabel properties={[property]}>Alinear Y</LayoutLabel>
      <LayoutMenu compact label="Alinear Y" triggerClass="forma-select-trigger flex-axis-trigger"
        trigger={<span>{current?.label ?? value}</span>} groups={groups} /></div>
    {!cell && (editOffset || !current) && <div ref={field} className="inline-offset">
      <PropertyField name={property} label="Desfase" ariaLabel="Desplazamiento vertical" placeholder={current ? '0px' : value} pixels />
    </div>}
  </>;
}
