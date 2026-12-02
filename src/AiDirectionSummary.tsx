import { useRef, useState, type FormEvent } from 'react';
import { Pencil } from 'lucide-react';
import { aiDirectionOptions, aiImageStyleLimit, readAiDirection, type AiSiteDirection, type AiTheme } from '../shared/aiGeneration';
import { aiSiteColors, aiThemeLabels, aiThemePalette } from './aiSiteProject';
import { Modal } from './Dialogs';

const fields = [
  ['heroLayout', 'Portada'], ['featureLayout', 'Presentación de servicios'], ['spacing', 'Espaciado'],
  ['typography', 'Tipografía'], ['motion', 'Animación de entrada'],
] as const;
const labels = {
  text: 'Portada de texto', 'image-left': 'Imagen a la izquierda', 'image-right': 'Imagen a la derecha', stacked: 'Portada en columna',
  'overlay-left': 'Texto sobre imagen a la izquierda', 'overlay-center': 'Texto centrado sobre imagen', 'overlay-right': 'Texto sobre imagen a la derecha',
  cards: 'Servicios en tarjetas', rows: 'Servicios en filas', compact: 'Espaciado compacto', balanced: 'Espaciado equilibrado',
  spacious: 'Espaciado amplio', serif: 'Tipografía con serifas', sans: 'Tipografía sin serifas', mono: 'Tipografía monoespaciada',
  book: 'Editorial · DM Serif Text y DM Sans', poster: 'Cartel · Archivo Black y DM Sans',
  none: 'Sin animación', fade: 'Entrada por fundido', rise: 'Entrada ascendente',
};
const swatches = [['surface', 'Fondo'], ['text', 'Texto'], ['accent', 'Acento']] as const;

interface Props {
  direction?: AiSiteDirection;
  designNotes?: string;
  theme: AiTheme;
  hasPages: boolean;
  onChange: (direction: AiSiteDirection) => void;
}

export function AiDirectionSummary({ direction, designNotes, theme, hasPages, onChange }: Props) {
  const [editing, setEditing] = useState(false);
  const details = fields.flatMap(([key]) => {
    const value = direction?.[key];
    return value ? [labels[value]] : [];
  }).join(' · ');
  const palette = direction?.palette && aiSiteColors(direction.palette);
  return <><section className="ai-plan-direction" aria-label="Dirección visual">
    <div className="ai-direction-heading"><h2>Dirección visual</h2>
      <button type="button" className="button secondary" aria-label="Editar dirección visual" aria-haspopup="dialog" onClick={() => setEditing(true)}>
        <Pencil size={14} />Editar
      </button>
    </div>
    {designNotes && <p>{designNotes}</p>}
    <p>{details || 'Tema ' + aiThemeLabels[theme]}</p>
    {palette && <ul aria-label="Paleta de colores">{swatches.map(([key, label]) => <li key={key} data-control-tip={label + ' ' + palette[key]}>
      <span role="img" aria-label={palette[key]} style={{ backgroundColor: palette[key] }} />{label}
    </li>)}</ul>}
    {direction?.imageStyle && <p>{direction.imageStyle}</p>}
  </section>
    {editing && <DirectionEditor direction={direction} theme={theme} hasPages={hasPages} onClose={() => setEditing(false)}
      onChange={next => { onChange(next); setEditing(false); }} />}
  </>;
}

function DirectionEditor({ direction, theme, hasPages, onChange, onClose }: Props & { onClose: () => void }) {
  const { palette: initialPalette, ...initialOptions } = direction ?? {};
  const [draft, setDraft] = useState<AiSiteDirection>(initialOptions);
  const [palette, setPalette] = useState(() => initialPalette ?? aiThemePalette(theme));
  const [customPalette, setCustomPalette] = useState(!!initialPalette);
  const first = useRef<HTMLSelectElement>(null);
  const candidate = { ...draft, ...(customPalette && { palette }) };
  if (draft.imageStyle?.trim()) candidate.imageStyle = draft.imageStyle.trim();
  else delete candidate.imageStyle;
  const valid = readAiDirection(candidate);
  const dirty = valid && (fields.some(([key]) => valid[key] !== direction?.[key]) || valid.imageStyle !== direction?.imageStyle ||
    swatches.some(([key]) => valid.palette?.[key] !== direction?.palette?.[key]));

  function changeOption(key: keyof typeof aiDirectionOptions, value: string) {
    setDraft(previous => {
      const next = { ...previous };
      if (value) Object.assign(next, { [key]: value });
      else delete next[key];
      return next;
    });
  }
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid && dirty) onChange(valid);
  }

  return <Modal title="Editar dirección visual" className="ai-direction-editor" initialFocus={first} onClose={onClose}>
    <form onSubmit={apply}>
      <div className="modal-body form-grid">
        <div className="ai-direction-controls">{fields.map(([key, label], index) =>
          <label key={key} className="field"><span className="field-label">{label}</span>
            <select ref={index === 0 ? first : undefined} value={draft[key] ?? ''} onChange={event => changeOption(key, event.currentTarget.value)}>
              <option value="">Usar valor del tema</option>
              {aiDirectionOptions[key].map(value => <option key={value} value={value}>{labels[value]}</option>)}
            </select>
          </label>)}
        </div>
        <fieldset className="ai-direction-palette">
          <legend>Paleta de colores</legend>
          <label><input type="checkbox" checked={customPalette} onChange={event => setCustomPalette(event.currentTarget.checked)} />Personalizar paleta</label>
          {customPalette && <div>{swatches.map(([key, label]) => <label key={key} className="field">
            <span className="field-label">{label}</span>
            <input type="color" value={palette[key]} onChange={event => {
              const color = event.currentTarget.value;
              setPalette(previous => ({ ...previous, [key]: color }));
            }} />
          </label>)}</div>}
        </fieldset>
        <label className="field">
          <span className="field-label">Estilo de las imágenes</span>
          <textarea rows={3} maxLength={aiImageStyleLimit} value={draft.imageStyle ?? ''} placeholder="Por ejemplo, fotografía documental con luz natural."
            onChange={event => { const imageStyle = event.currentTarget.value; setDraft(previous => ({ ...previous, imageStyle })); }} />
        </label>
        {!valid && <p className="form-error" role="alert">Revisa el estilo de las imágenes. Escribe la indicación como texto.</p>}
        {dirty && hasPages && <p className="muted-note" role="status">Al aplicar esta dirección, tendrás que volver a generar el diseño de las páginas.</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Cancelar</button>
        <button type="submit" className="button primary" disabled={!dirty || !valid}>Aplicar dirección</button>
      </div>
    </form>
  </Modal>;
}
