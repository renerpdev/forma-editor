import { useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { PropertySlider, useStyle } from './StyleInputs';
import { flexGapChanges, gapAxisValue, gapParts, type GapProperty } from './flexGaps';
import './flexGapControls.css';

export function LayoutGapControls({ layout }: { layout: 'flex' | 'grid' }) {
  const style = useStyle();
  const axes = {
    'row-gap': gapAxisValue('row-gap', style.get('row-gap', 'normal'), style.computed),
    'column-gap': gapAxisValue('column-gap', style.get('column-gap', 'normal'), style.computed),
  };
  const equal = axes['row-gap'] === axes['column-gap'];
  const [separate, setSeparate] = useState(!equal);
  const [singleValueError, setSingleValueError] = useState(false);
  const linked = equal && !separate;
  const toggleLabel = linked ? 'Separar filas y columnas' : 'Vincular filas y columnas usando la separación entre filas';
  const LockIcon = linked ? Lock : LockOpen;

  function commit(property: GapProperty, value: string) {
    if (property === 'gap' && gapParts(value).length > 1) {
      setSingleValueError(true);
      return;
    }
    setSingleValueError(false);
    if (property !== 'gap') setSeparate(true);
    style.setMany(flexGapChanges(style.own, property, value, axes));
  }
  function toggle() {
    setSingleValueError(false);
    if (!linked && !equal && !style.setMany(flexGapChanges(style.own, 'gap', axes['row-gap'], axes))) return;
    setSeparate(linked);
  }
  function slider(property: GapProperty, label: string, controlLabel: string, exactLabel: string) {
    const raw = property === 'column-gap' ? axes['column-gap'] : axes['row-gap'];
    const value = raw === 'normal' && !style.authored(property === 'gap' ? 'row-gap' : property) ? '0px' : raw;
    return <PropertySlider key={property} name={property} label={label}
      length={{ value, ariaLabel: controlLabel, exactLabel, commit: text => commit(property, text) }} />;
  }
  return <div className="flex-gap-controls" role="group" aria-label={'Separación ' + layout}>
    {linked ? slider('gap', 'Separación', 'Separación', 'Separación exacta')
      : slider('row-gap', 'Entre filas', 'Separación entre filas', 'Separación entre filas')}
    <button type="button" className="flex-gap-lock" aria-pressed={linked} aria-label={toggleLabel} data-control-tip={toggleLabel} onClick={toggle}>
      <LockIcon size={14} aria-hidden="true" />
    </button>
    {!linked && slider('column-gap', 'Columnas', 'Separación entre columnas', 'Separación entre columnas')}
    {singleValueError && <small className="flex-gap-error" role="status">Separa los ejes para introducir dos valores.</small>}
  </div>;
}
