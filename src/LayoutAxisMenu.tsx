import { useState, type ReactNode } from 'react';
import {
  AlignHorizontalDistributeCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart,
  AlignHorizontalSpaceAround, AlignHorizontalSpaceBetween, AlignVerticalDistributeCenter, AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd, AlignVerticalJustifyStart, AlignVerticalSpaceAround, AlignVerticalSpaceBetween,
  Baseline, Check, ChevronDown, RotateCcw, StretchHorizontal, StretchVertical, type LucideIcon,
} from 'lucide-react';
import { DashboardPopover } from './DashboardPopover';
import { useStyle } from './StyleInputs';
import { alignmentChoice, alignmentCss, type LayoutAxis } from './flexLayout';

interface MenuItem {
  label: string;
  accessibleName?: string;
  icon?: LucideIcon;
  checked?: boolean;
  disabled?: boolean;
  help: string;
  select: () => void;
}
export interface MenuGroup { name: string; heading?: boolean; collapsible?: boolean; items: MenuItem[] }

export function LayoutMenu({ label, panelLabel = label, trigger, triggerClass, groups, compact = false }: {
  label: string; panelLabel?: string; trigger: ReactNode; triggerClass: string; groups: MenuGroup[]; compact?: boolean;
}) {
  const { element } = useStyle();
  const [hint, setHint] = useState('');
  const [expanded, setExpanded] = useState('');
  const selected = groups.flatMap(group => group.items).find(item => item.checked);
  return <DashboardPopover role="menu" triggerLabel={label} description={selected?.accessibleName ?? selected?.label}
    panelLabel={panelLabel} triggerClass={triggerClass} panelClass={'flex-layout-menu' + (compact ? ' layout-menu-compact' : '')} trigger={trigger}
    width={compact ? 178 : 214} maxHeight={470} alignEnd focusChecked frameDocument={element?.ownerDocument} onOpen={() => {
      if (compact) setExpanded(groups.find(group => group.collapsible && group.items.some(item => item.checked))?.name ?? '');
      else setHint('');
    }}>
    {dismiss => <>
      <div className="flex-menu-options" onPointerLeave={() => setHint('')}>
        {groups.map(group => <div role="group" aria-label={group.name} className="flex-menu-group" key={group.name}>
          {group.heading && <div className="flex-menu-heading" aria-hidden="true">{group.name}</div>}
          {group.collapsible && <button type="button" role="menuitem" className="layout-menu-disclosure" aria-expanded={expanded === group.name}
            onClick={() => setExpanded(expanded === group.name ? '' : group.name)}><span>{group.name}</span><ChevronDown size={13} aria-hidden="true" /></button>}
          {(!group.collapsible || expanded === group.name) && group.items.map(item => <button type="button" key={item.label}
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked}
            disabled={item.disabled} aria-label={item.accessibleName} aria-description={item.help} data-menu-tip={compact ? item.help : undefined}
            onFocus={compact ? undefined : () => setHint(item.help)} onPointerEnter={compact ? undefined : () => setHint(item.help)}
            onClick={() => { item.select(); dismiss(); }}>
            {item.icon && <item.icon size={15} aria-hidden="true" />}<span>{item.label}</span>
            {item.checked && <Check size={13} className="flex-check" aria-hidden="true" />}
          </button>)}
        </div>)}
      </div>
      {!compact && <div className="flex-menu-help">{hint || selected?.help}</div>}
    </>}
  </DashboardPopover>;
}

const positionNames = {
  x: { min: 'Izquierda', center: 'Centro', max: 'Derecha' },
  y: { min: 'Arriba', center: 'Centro', max: 'Abajo' },
};
const positions = ['min', 'center', 'max'] as const;
const positionIcons = {
  x: [AlignHorizontalJustifyStart, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd],
  y: [AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd],
};
const distribution = [
  { value: 'space-between', label: 'Espacio entre', icons: [AlignHorizontalSpaceBetween, AlignVerticalSpaceBetween],
    help: 'Reparte el espacio libre entre los elementos y coloca los extremos contra los bordes.' },
  { value: 'space-around', label: 'Espacio alrededor', icons: [AlignHorizontalSpaceAround, AlignVerticalSpaceAround],
    help: 'Deja el mismo espacio a cada lado de cada elemento.' },
  { value: 'space-evenly', label: 'Espacio uniforme', icons: [AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter],
    help: 'Deja igual distancia entre elementos y en ambos bordes.' },
];
const crossAlignment = [
  { value: 'stretch', label: 'Estirar', icons: [StretchHorizontal, StretchVertical],
    help: 'Estira los elementos de tamaño automático para llenar el espacio disponible en este eje.' },
  { value: 'baseline', label: 'Línea base', icons: [Baseline, Baseline],
    help: 'Alinea los elementos por la línea base de su contenido.' },
];
export function resetGroup(label: string, select: () => void): MenuGroup {
  return { name: 'Valor del selector', items: [{ label: 'Restablecer', icon: RotateCcw, help: label, select }] };
}

export function AxisMenu({ mapping, css }: { mapping: LayoutAxis; css: string }) {
  const style = useStyle();
  const { axis, property } = mapping;
  const horizontal = axis === 'x';
  const axisName = horizontal ? 'horizontal' : 'vertical';
  const target = mapping.startKeyword === 'start' ? 'de la celda' : 'del contenedor';
  const value = alignmentChoice(mapping, css);
  const choice = (id: string, label: string, icon: LucideIcon, help: string): MenuItem => ({
    label, icon, help, checked: value === id, select: () => style.set(property, alignmentCss(mapping, id)),
  });
  const anchors = positions.map((position, index) => {
    const label = positionNames[axis][position];
    const edge = horizontal ? (position === 'min' ? 'izquierdo' : 'derecho') : (position === 'min' ? 'superior' : 'inferior');
    const help = position === 'center' ? `Centra los elementos en el eje ${axisName}.` : `Alinea los elementos con el borde ${edge} ${target}.`;
    return choice(position, label, positionIcons[axis][index], help);
  });
  const additional = (property === 'justify-content' ? distribution : crossAlignment).map(option =>
    choice(option.value, option.label, option.icons[horizontal ? 0 : 1], option.help));
  const current = [...anchors, ...additional].find(item => item.checked);
  const groups: MenuGroup[] = [{ name: 'Posición', items: anchors }, { name: 'Ajuste', items: additional }];
  if (!current) groups.unshift({ name: 'Valor CSS actual', items: [{ label: css, checked: true, help: property + ': ' + css, select: () => {} }] });
  if (Object.hasOwn(style.own, property)) groups.push(resetGroup('Quita la alineación de este selector en el breakpoint activo.', () => style.set(property, '')));
  return <><span className="flex-axis-label" aria-hidden="true">{axis.toUpperCase()}</span>
    <LayoutMenu label={`Alineación ${axisName} (${axis.toUpperCase()})`} triggerClass="forma-select-trigger flex-axis-trigger"
      trigger={<span>{current?.label ?? css}</span>} groups={groups} /></>;
}
