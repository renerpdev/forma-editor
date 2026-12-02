import { More, PropertyField, PropertySelect } from './StyleInputs';

const selfAlignment = [
  ['auto', 'Automática'], ['start', 'Inicio'], ['center', 'Centro'], ['end', 'Final'],
  ['stretch', 'Estirar'], ['baseline', 'Línea base'],
] as const;
const flexSelfAlignment = selfAlignment.map(([value, label]) =>
  [value === 'start' || value === 'end' ? 'flex-' + value : value, label] as const);

export function LayoutItemControls({ layout }: { layout: 'flex' | 'grid' }) {
  const label = layout === 'flex' ? 'Elemento flex' : 'Elemento de grid';
  return <div role="group" aria-label={label} className="layout-item-controls"><More label={label}>
    <PropertySelect name="align-self" label="Alineación propia" fallback="auto" options={layout === 'flex' ? flexSelfAlignment : selfAlignment} />
    {layout === 'flex' ? <>
      <PropertyField name="flex-grow" label="Crecimiento" fallback="0" />
      <PropertyField name="flex-shrink" label="Contracción" fallback="1" />
      <PropertyField name="flex-basis" label="Base flexible" fallback="auto" pixels />
    </> : <>
      <PropertySelect name="justify-self" label="Justificación propia" fallback="auto" options={selfAlignment} />
      <PropertyField name="grid-column" label="Columna de grid" fallback="auto" />
      <PropertyField name="grid-row" label="Fila de grid" fallback="auto" />
    </>}
    <PropertyField name="order" label="Orden" fallback="0" />
  </More></div>;
}
