import { useState } from 'react';
import { ChevronDown, ChevronUp, Wrench, X } from 'lucide-react';
import { DashboardPopover } from './DashboardPopover';
import { EditField } from './fields';
import { LayoutLabel, More, PropertyField, useStyle, type StyleBinding } from './StyleInputs';
import { gridTrackSize, parseGridTracks, replaceGridTrack, resizeGridTracks, type GridTracks, type TrackProperty } from './gridTracks';

interface TrackAxis {
  name: string; singular: string; property: TrackProperty; defaultSize: string;
  template: string; tracks?: GridTracks; count?: number; protected: boolean;
}

function trackAxis(style: StyleBinding, property: TrackProperty, areaSize: number): TrackAxis {
  const columns = property === 'grid-template-columns';
  const template = style.gridTemplate(property);
  const tracks = template !== undefined ? parseGridTracks(template) : undefined;
  return { name: columns ? 'Columnas' : 'Filas', singular: columns ? 'columna' : 'fila', property, defaultSize: columns ? 'minmax(0, 1fr)' : 'auto',
    template: template ?? '', tracks, count: tracks && Math.max(tracks.count, areaSize), protected: !tracks || areaSize > 0 };
}

function TrackCount({ axis }: { axis: TrackAxis }) {
  const style = useStyle();
  const [draft, setDraft] = useState<string>();
  function commit(value: string) {
    setDraft(undefined);
    if (axis.protected || !axis.tracks || !/^\d+$/.test(value)) return;
    const count = Number(value);
    if (count === axis.count) return;
    const updated = resizeGridTracks(axis.tracks, count, axis.defaultSize);
    if (updated) style.set(axis.property, updated);
  }
  function step(by: number) {
    const current = draft && /^\d+$/.test(draft) ? Number(draft) : axis.count ?? 0;
    commit(String(Math.max(0, current + by)));
  }
  const name = 'Número de ' + axis.name.toLowerCase();
  const hint = axis.protected ? 'Edita esta plantilla desde la llave de la cuadrícula.' : 'Cantidad explícita. Con cero, el navegador crea las pistas necesarias.';
  return <div className="grid-track-count" data-control-tip={hint}>
    <div><input type="number" min="0" step="1" inputMode="numeric" aria-label={name} aria-description={hint}
      disabled={axis.protected} value={draft ?? axis.count ?? ''} placeholder={/auto-(fit|fill)/i.test(axis.template) ? 'Auto' : 'CSS'}
      onChange={event => setDraft(event.target.value)} onBlur={() => { if (draft !== undefined) commit(draft); }}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') setDraft(undefined);
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); step(event.key === 'ArrowUp' ? 1 : -1); }
      }} />
      <span>{([1, -1] as const).map(by => {
        const Icon = by === 1 ? ChevronUp : ChevronDown, label = (by === 1 ? 'Añadir ' : 'Quitar ') + axis.singular;
        return <button type="button" key={by} disabled={axis.protected || (by < 0 && axis.count === 0)} aria-label={label} data-control-tip={label}
          onMouseDown={event => event.preventDefault()} onClick={() => step(by)}><Icon size={10} /></button>;
      })}</span></div>
    <LayoutLabel properties={[axis.property, 'grid-template', 'grid']}>{axis.name}</LayoutLabel>
  </div>;
}

function TrackSizes({ axis }: { axis: TrackAxis }) {
  const style = useStyle();
  const [index, setIndex] = useState(1);
  const [invalid, setInvalid] = useState(false);
  const tracks = axis.tracks;
  const current = Math.min(index, tracks?.count ?? 0);
  const label = axis.singular === 'columna' ? 'Ancho de columna' : 'Alto de fila';
  return <fieldset className="grid-track-sizes"><legend>{axis.name}</legend>
    {tracks && current > 0 && <div className="grid-track-measure">
      <label>Pista<input type="number" min={1} max={tracks.count} aria-label={'Elegir ' + axis.singular}
        value={current} onChange={event => { setIndex(Math.min(tracks.count, Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1))); setInvalid(false); }} /></label>
      <EditField key={current} label={label} value={gridTrackSize(tracks, current - 1)} onChange={size => {
        const next = replaceGridTrack(tracks, current - 1, size.trim());
        setInvalid(!next || !style.set(axis.property, next));
      }} />
    </div>}
    {invalid && <small role="status" className="style-error">Introduce una sola medida válida para esta pista.</small>}
    <PropertyField name={axis.property} label="Plantilla CSS" ariaLabel={'Plantilla de ' + axis.name.toLowerCase()} placeholder={axis.template || 'Plantilla heredada'} />
  </fieldset>;
}

export function GridTrackControls() {
  const style = useStyle();
  const areas = style.computed?.gridTemplateAreas ?? style.get('grid-template-areas', 'none');
  const areaRows = [...areas.matchAll(/["']([^"']+)["']/g)];
  const columns = trackAxis(style, 'grid-template-columns', areaRows[0]?.[1].trim().split(/\s+/).length ?? 0);
  const rows = trackAxis(style, 'grid-template-rows', areaRows.length);
  return <div className="control-row grid-tracks-row"><LayoutLabel properties={['grid-template-rows', 'grid-template-columns', 'grid-template', 'grid']}>Grid</LayoutLabel><div className="grid-track-controls">
    <TrackCount axis={columns} /><TrackCount axis={rows} />
    <DashboardPopover role="dialog" trigger={<Wrench size={14} />} triggerLabel="Editar cuadrícula" triggerClass="icon-button grid-tool"
      panelLabel="Editar cuadrícula" panelClass="grid-track-dialog" width={308} maxHeight={520} alignEnd formControls frameDocument={style.element?.ownerDocument}>
      {dismiss => <><header><strong>Editar cuadrícula</strong><button type="button" className="icon-button" aria-label="Cerrar ajustes de cuadrícula" onClick={dismiss}><X size={14} /></button></header>
        <TrackSizes axis={columns} /><TrackSizes axis={rows} />
        <More label="Áreas y pistas automáticas">
          <PropertyField name="grid-template-areas" label="Áreas" fallback="none" />
          <PropertyField name="grid-auto-columns" label="Columnas automáticas" fallback="auto" />
          <PropertyField name="grid-auto-rows" label="Filas automáticas" fallback="auto" />
        </More></>}
    </DashboardPopover>
  </div></div>;
}
