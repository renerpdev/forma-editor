import { useRef, useState } from 'react';
import { Check, ChevronDown, Ellipsis, Eye, Info, Maximize2, Minimize2, Plus, Scaling, SlidersHorizontal, X } from 'lucide-react';
import { breakpoints, largeDevices, type Device, type LargeDevice } from '../shared/breakpoints';
import { canvasLimits, canvasSwitches, guideColumnFields, guideLabels, inCanvasRange, rulerLabels, visionLabels, type CanvasSettings } from './canvasSettings';
import type { ChangeCanvasSettings } from './useCanvasSettings';
import { DashboardPopover } from './DashboardPopover';
import { DeviceIcon } from './DeviceIcon';
import { BreakpointPicker } from './BreakpointPicker';
import { nextComponentZoom, type ComponentCanvasToolbarProps } from './componentCanvas';
import { useComponentZoomShortcuts, type ComponentZoomCommand } from './useComponentZoomShortcuts';
export type { ComponentCanvasToolbarProps } from './componentCanvas';
import './canvasToolbar.css';
import './componentCanvas.css';
import { controlTip } from './controlTip';

interface Props {
  device: Device;
  devices: readonly Device[];
  width: number;
  scalePercent: number;
  settings: CanvasSettings;
  onChange: ChangeCanvasSettings;
  onWidth: (width: number) => void;
  onDevice: (device: Device) => void;
  onLarge: (device: LargeDevice) => void;
  expanded: boolean;
  onExpand: () => void;
  error: string;
  componentCanvas?: ComponentCanvasToolbarProps;
}

function Measurement({ label, unit, value, limits, onChange, onAccept }: {
  label: string; unit?: string; value: number; limits: { min: number; max: number }; onChange: (value: number) => void;
  onAccept?: () => void;
}) {
  const [draft, setDraft] = useState<string>();
  const cancelled = useRef(false);
  const commit = (input: HTMLInputElement) => {
    const number = input.valueAsNumber;
    if (!cancelled.current && draft !== undefined && inCanvasRange(number, limits)) onChange(number);
    cancelled.current = false;
    setDraft(undefined);
  };
  return <span className="canvas-measurement"><input type="number" aria-label={label} min={limits.min} max={limits.max} step={1} required
    value={draft ?? value} onChange={event => setDraft(event.target.value)} onBlur={event => commit(event.currentTarget)}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape') cancelled.current = true;
      if (event.key === 'Enter') {
        event.preventDefault();
        if (inCanvasRange(event.currentTarget.valueAsNumber, limits)) { commit(event.currentTarget); onAccept?.(); }
        else event.currentTarget.reportValidity();
      }
    }} />{unit && <span aria-hidden="true">{unit}</span>}</span>;
}

function SettingHeading({ label, help }: { label: string; help: string }) {
  return <div className="canvas-setting-heading">
    <span>{label}</span>
    <details><summary aria-label={'Ayuda sobre ' + label.toLowerCase()} {...controlTip(help)}><Info size={12} aria-hidden="true" /></summary>
      <p>{help}</p>
    </details>
  </div>;
}

function CanvasSettingsForm({ width, scalePercent, settings, onWidth, onChange, dismiss, error, componentCanvas }: Pick<Props,
  'width' | 'scalePercent' | 'settings' | 'onChange' | 'onWidth' | 'error' | 'componentCanvas'> & { dismiss: () => void }) {
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  return <>
    <div className="canvas-settings-heading"><h2>Ajustes del lienzo</h2>
      <button type="button" className="icon-button" aria-label="Cerrar ajustes del lienzo" onClick={dismiss}><X size={15} /></button>
    </div>
    {componentCanvas ? <div className="canvas-settings-section canvas-component-orientation">
      <span>Orientación de los marcos</span>
      <div role="group" aria-label="Orientación de los marcos">
        <button type="button" aria-pressed={componentCanvas.orientation === 'vertical'} onClick={() => componentCanvas.onOrientation('vertical')}>Vertical</button>
        <button type="button" aria-pressed={componentCanvas.orientation === 'horizontal'} onClick={() => componentCanvas.onOrientation('horizontal')}>Horizontal</button>
      </div>
    </div> : <div className="canvas-settings-section canvas-size-row">
      <label>Ancho <Measurement label="Ancho del lienzo" unit="px" value={width} limits={canvasLimits.width} onChange={onWidth} /></label>
      <label>Escala <Measurement label="Escala del lienzo" unit="%" value={scalePercent} limits={canvasLimits.zoom} onChange={zoom => onChange({zoom})} /></label>
      <button type="button" className="icon-button canvas-fit" aria-label="Ajustar al espacio disponible" data-control-tip="Ajustar al espacio disponible"
        aria-pressed={settings.zoom === 'fit'} onClick={() => onChange({zoom:'fit'})}><Scaling size={15} /></button>
    </div>}
    <div className="canvas-settings-section">
      <SettingHeading label="Simulación de visión" help="Previsualiza cómo cambian los colores o el enfoque del sitio." />
      <select className="canvas-vision-select" aria-label="Simulación de visión" value={settings.vision} onChange={event => onChange({vision:event.target.value as CanvasSettings['vision']})}>
        {Object.entries(visionLabels).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
      </select>
    </div>
    <div className="canvas-settings-section">
      <SettingHeading label="Zoom de texto" help="Cambia el tamaño de letra base del navegador para probar textos y medidas relativos, como rem." />
      <div className="canvas-text-sizes">
        <Measurement label="Tamaño base del texto" unit="px" value={settings.textSize} limits={canvasLimits.textSize} onChange={textSize => onChange({textSize})} />
        {[9,24,32].map(size => <button type="button" className="canvas-option" key={size}
          onClick={() => onChange({textSize:size})}>{size} px</button>)}
        <button type="button" className="canvas-option" aria-label="Restablecer texto" onClick={() => onChange({textSize:16})}>Restablecer</button>
      </div>
    </div>
    <div className="canvas-settings-section canvas-checks">{canvasSwitches.map(([key, name, shortcut]) =>
      <label key={key}><input type="checkbox" checked={settings[key]} aria-keyshortcuts={'Meta+Shift+'+shortcut+' Control+Shift+'+shortcut}
        onChange={event => onChange({[key]:event.target.checked})} /><span>{name}</span><kbd aria-hidden="true">{modifier}⇧{shortcut}</kbd></label>)}</div>
    {!componentCanvas && <><div className="canvas-settings-section canvas-overlay-selects">
      <div><select aria-label="Regla del lienzo" value={settings.ruler} onChange={e => onChange({ruler:e.target.value as CanvasSettings['ruler']})}>
        {Object.entries(rulerLabels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select><kbd aria-hidden="true">⇧R</kbd></div>
      <div><select aria-label="Guía del lienzo" value={settings.guides} onChange={e => onChange({guides:e.target.value as CanvasSettings['guides']})}>
        {Object.entries(guideLabels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select><kbd aria-hidden="true">⇧G</kbd></div>
      {settings.guides !== 'none' && <>
        <label className="canvas-guide-width">Ancho máximo de las guías
          <Measurement label="Ancho máximo de las guías" unit="px" value={settings.guideMaxWidth} limits={canvasLimits.width}
            onChange={guideMaxWidth => onChange({guideMaxWidth})} />
        </label>
        <fieldset className="canvas-guide-columns">
          <legend>Columnas por dispositivo</legend>
          <div className="canvas-guide-counts">{guideColumnFields.map(([key, label]) => <label key={key}>{label}
            <Measurement label={'Columnas de guía en ' + label.toLowerCase()} value={settings[key]} limits={canvasLimits.guideColumns}
              onChange={count => onChange({[key]:count})} />
          </label>)}</div>
        </fieldset>
      </>}
    </div>
    <div className="canvas-settings-section canvas-toolbar-position">
      <span>Barra del lienzo</span><div role="group" aria-label="Posición de la barra del lienzo">
        <button type="button" aria-pressed={settings.toolbar === 'top'} onClick={() => onChange({toolbar:'top'})}>Arriba</button>
        <button type="button" aria-pressed={settings.toolbar === 'bottom'} onClick={() => onChange({toolbar:'bottom'})}>Abajo</button>
      </div>
    </div></>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </>;
}

function ComponentZoom({ controls, percent, onChange }: {
  controls: ComponentCanvasToolbarProps; percent: number; onChange: ChangeCanvasSettings;
}) {
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  function run(command: ComponentZoomCommand) {
    if (command === 'in' || command === 'out') { onChange({ zoom: nextComponentZoom(percent, command === 'in' ? 1 : -1) }); return; }
    onChange({ zoom: command === 'fit' ? 'fit' : 100 });
    if (command !== '100') controls.onReset();
  }
  useComponentZoomShortcuts(controls.editor, run);
  return <DashboardPopover role="dialog" triggerLabel={'Zoom del componente, ' + percent + '%'} panelLabel="Zoom del componente"
    width={170} alignEnd formControls triggerClass="canvas-width-trigger component-zoom-trigger" panelClass="canvas-settings-popover component-zoom-popover"
    trigger={<><span>{percent}%</span><ChevronDown size={12} aria-hidden="true" /></>}>
    {dismiss => {
      const action = (label: string, shortcut: string, apply: () => void, disabled = false) =>
        <button type="button" key={label} disabled={disabled} className="component-zoom-action" aria-label={label}
          onClick={() => { dismiss(); apply(); }}><span>{label}</span>{shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}</button>;
      return <>
        <div className="component-zoom-input"><Measurement label="Porcentaje de zoom" unit="%" value={percent} limits={canvasLimits.zoom}
          onChange={zoom => onChange({ zoom })} onAccept={dismiss} /></div>
        {action('Acercar', modifier + '+', () => run('in'), percent >= canvasLimits.zoom.max)}
        {action('Alejar', modifier + '−', () => run('out'), percent <= canvasLimits.zoom.min)}
        <div role="separator" />
        {[50,100,200].map(zoom => action('Zoom al ' + zoom + '%', zoom === 100 ? modifier + '0' : '', () => onChange({ zoom })))}
        <div role="separator" />
        {action('Restablecer vista', '⇧2', () => run('reset'))}
        {action('Ajustar a la vista', '⇧3', () => run('fit'))}
      </>;
    }}
  </DashboardPopover>;
}

export function CanvasToolbar(props: Props) {
  const { device, devices, width, settings, expanded, componentCanvas } = props;
  return <div className="viewport-tools canvas-viewport-tools">
    {componentCanvas && <ComponentZoom controls={componentCanvas} percent={props.scalePercent} onChange={props.onChange} />}
    <DashboardPopover role="dialog" triggerLabel={componentCanvas ? 'Ajustes del lienzo del componente' : 'Ajustes del lienzo, ' + width + ' px'} panelLabel="Ajustes del lienzo"
      width={294} maxHeight={640} positionKey={settings.toolbar} alignEnd formControls triggerClass="canvas-width-trigger" panelClass="canvas-settings-popover"
      trigger={<>{settings.vision !== 'none' && <Eye className="canvas-vision-indicator" size={12} aria-hidden="true" />}
        {componentCanvas ? <SlidersHorizontal size={14} aria-hidden="true" /> : <span>{width} px</span>}<ChevronDown size={12} aria-hidden="true" /></>}>
      {dismiss => <CanvasSettingsForm {...props} dismiss={dismiss} />}
    </DashboardPopover>
    <BreakpointPicker device={device} devices={devices} placement={settings.toolbar} onSelect={props.onDevice} />
    <DashboardPopover role="menu" triggerLabel="Más breakpoints" panelLabel="Breakpoints grandes" width={205} alignEnd
      triggerClass="icon-button canvas-more" panelClass="canvas-breakpoint-list" trigger={<Ellipsis size={16} aria-hidden="true" />}>
      {dismiss => <><div className="canvas-breakpoint-heading">Breakpoints grandes</div>{largeDevices.map(id => {
        const available = devices.includes(id);
        return <button type="button" key={id} role="menuitem" aria-label={(available ? '' : 'Agregar ') + breakpoints[id].label}
          aria-description={available ? 'Agregado al sitio. Seleccionar este tamaño.' : undefined}
          onClick={() => { dismiss(); props.onLarge(id); }}><DeviceIcon device={id} /><span className="canvas-breakpoint-label">{breakpoints[id].label}</span>
          {available ? <Check size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}</button>;
      })}</>}
    </DashboardPopover>
    {!componentCanvas && <button type="button" className="icon-button canvas-expand" aria-label={expanded ? 'Enfocar lienzo' : 'Expandir lienzo'}
      data-control-tip={expanded ? 'Enfocar lienzo' : 'Expandir lienzo'} aria-pressed={expanded} onClick={props.onExpand}>
      {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
    </button>}
  </div>;
}
