import { useState } from 'react';
import { PanelBottom, PanelLeft, PanelRight, PanelTop, Scan, Square } from 'lucide-react';
import { More, Options, PropertyColor, PropertyField, PropertyOptions, PropertySelect, PropertySlider, Section, useStyle } from './StyleInputs';
import { StyleLayers } from './StyleLayers';
import { LineStyleOptions } from './LineStyleOptions';

const choices = (...values: string[]) => values.map(value => [value, value] as const);
const blendModes = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
const boxOptions = [['border-box', 'Borde'], ['padding-box', 'Relleno'], ['content-box', 'Contenido']] as const;

export function Backgrounds() {
  return <Section name="Fondos">
    <StyleLayers name="background-image" />
    <PropertyColor name="background-color" label="Color" fallback="transparent" pickerLabel="Elegir color de fondo" />
    <PropertySelect name="background-clip" label="Recorte" options={[...boxOptions, ['text', 'Texto']]} fallback="border-box" />
    <More label="Más opciones de fondo">
      <PropertyField name="background-size" label="Tamaño" fallback="auto" list="background-sizes" />
      <datalist id="background-sizes"><option>cover</option><option>contain</option><option>auto</option></datalist>
      <PropertyField name="background-position" label="Posición" fallback="0% 0%" list="background-positions" />
      <datalist id="background-positions">{['center', 'top', 'bottom', 'left', 'right'].map(v => <option key={v}>{v}</option>)}</datalist>
      <PropertySelect name="background-repeat" label="Repetir" fallback="repeat" options={choices('repeat', 'no-repeat', 'repeat-x', 'repeat-y', 'space', 'round')} />
      <PropertySelect name="background-origin" label="Origen" fallback="padding-box" options={boxOptions} />
      <PropertySelect name="background-attachment" label="Anclaje" fallback="scroll" options={choices('scroll', 'fixed', 'local')} />
      <PropertySelect name="background-blend-mode" label="Mezcla" fallback="normal" options={choices(...blendModes)} />
      <PropertyField name="background" label="Fondo CSS" />
    </More>
  </Section>;
}

const borderSides = [
  { value: '', label: 'Todos los lados', icon: Square }, { value: 'top', label: 'Borde superior', icon: PanelTop },
  { value: 'right', label: 'Borde derecho', icon: PanelRight }, { value: 'bottom', label: 'Borde inferior', icon: PanelBottom },
  { value: 'left', label: 'Borde izquierdo', icon: PanelLeft },
];
const corners = [['top-left', 'Sup. izq.'], ['top-right', 'Sup. der.'], ['bottom-left', 'Inf. izq.'], ['bottom-right', 'Inf. der.']];
function LineStyle({ name, label, fallback = 'none' }: { name: string; label: string; fallback?: string }) {
  const style = useStyle();
  return <div className="control-row"><span>{label}</span><LineStyleOptions label={'Estilo de ' + label.toLowerCase()}
    value={style.get(name, fallback)} disabledReason={style.restriction(name)} onChange={next => style.set(name, next)} /></div>;
}
export function Borders() {
  const style = useStyle();
  const [side, setSide] = useState('');
  const [separate, setSeparate] = useState(() => corners.some(([corner]) => !!style.own['border-' + corner + '-radius']));
  const prefix = side ? 'border-' + side : 'border';
  return <Section name="Bordes">
    <div className="control-row"><span>Esquinas</span><Options label="Edición de esquinas" disabledReason={style.restriction('border-radius')} value={separate ? 'single' : 'all'} options={[
      { value: 'all', label: 'Radio uniforme', icon: Square }, { value: 'single', label: 'Por esquina', icon: Scan },
    ]} onChange={value => setSeparate(value === 'single')} /></div>
    {separate ? <div className="dimension-grid">{corners.map(([corner, label]) => <PropertyField key={corner} name={'border-' + corner + '-radius'} label={label} ariaLabel={'Radio ' + label} pixels fallback="0px" />)}</div>
      : <PropertySlider name="border-radius" label="Radio" />}
    <div className="control-row"><span>Lados</span><Options label="Lados del borde" disabledReason={style.restriction('border-style')} value={side} options={borderSides} onChange={setSide} /></div>
    <div className="style-fields border-values" key={prefix}>
      <LineStyle name={prefix + '-style'} label="Borde" />
      <PropertyField name={prefix + '-width'} label="Grosor" ariaLabel="Grosor del borde" fallback="0px" pixels />
      <PropertyColor name={prefix + '-color'} label="Color" pickerLabel="Elegir color del borde" />
    </div>
  </Section>;
}

export function Effects({ box, painted, transforms }: { box: boolean; painted: boolean; transforms: boolean }) {
  return <Section name="Efectos">
    {painted && <>
      <PropertySelect name="mix-blend-mode" label="Mezcla" fallback="normal" options={choices(...blendModes)} />
      <PropertySlider name="opacity" label="Opacidad" percent />
    </>}
    {painted && <>
      <LineStyle name="outline-style" label="Contorno" />
      <More label="Opciones del contorno">
        <PropertyField name="outline-width" label="Grosor" fallback="medium" pixels />
        <PropertyColor name="outline-color" label="Color" pickerLabel="Elegir color del contorno" />
        <PropertyField name="outline-offset" label="Distancia" fallback="0px" pixels />
      </More>
    </>}
    {box && <StyleLayers name="box-shadow" />}
    {transforms && <StyleLayers name="transform" />}<StyleLayers name="transition" />
    {painted && <><StyleLayers name="filter" /><StyleLayers name="backdrop-filter" /></>}
    <PropertySelect name="cursor" label="Cursor" fallback="auto" options={choices('auto', 'default', 'pointer', 'text', 'move', 'grab', 'grabbing', 'crosshair', 'wait', 'help', 'not-allowed', 'zoom-in', 'zoom-out', 'col-resize', 'row-resize', 'none')} />
    <PropertyOptions name="pointer-events" label="Eventos" ariaLabel="Eventos de puntero" fallback="auto" options={[{ value: 'auto', label: 'Auto' }, { value: 'none', label: 'Ninguno' }]} />
    {transforms && <More label="Opciones de transformación">
      <PropertyField name="transform-origin" label="Origen" fallback="50% 50%" />
      <PropertyField name="perspective" label="Perspectiva" fallback="none" pixels />
      <PropertyField name="perspective-origin" label="Origen 3D" fallback="50% 50%" />
      <PropertySelect name="transform-style" label="Espacio" fallback="flat" options={[['flat', 'Plano'], ['preserve-3d', 'Conservar 3D']]} />
      <PropertySelect name="backface-visibility" label="Cara trasera" fallback="visible" options={[['visible', 'Visible'], ['hidden', 'Oculta']]} />
    </More>}
  </Section>;
}
