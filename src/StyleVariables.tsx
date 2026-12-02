import { useState } from 'react';
import { list } from 'postcss';
import { Check, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { PropertySelect, Section, useStyle } from './StyleInputs';
import { controlTip } from './controlTip';

export function Variables({ names }: { names: string[] }) {
  const style = useStyle();
  const [draft, setDraft] = useState<{ name: string; value: string; dark: string; adaptive: boolean; existing: boolean }>();
  const [error, setError] = useState('');
  function open(name = '') {
    const value = name ? style.authored(name) : '';
    const args = value.match(/^light-dark\((.*)\)$/i);
    const colors = args && list.comma(args[1]);
    const adaptive = colors?.length === 2;
    setDraft({ name, value: adaptive ? colors[0] : value, dark: adaptive ? colors[1] : '#111827', adaptive, existing: !!name });
    setError('');
  }
  function save() {
    if (!draft) return;
    const name = '--' + draft.name.trim().replace(/^--/, '');
    if (!/^--[\w-]+$/.test(name) || !draft.value.trim()) { setError('Indica un nombre y un valor para la variable.'); return; }
    if (draft.adaptive && ![draft.value, draft.dark].every(value => CSS.supports('color', value))) {
      setError('Indica un color CSS válido para cada modo.'); return;
    }
    if (!draft.existing && names.includes(name)) { setError('Ya existe una variable con este nombre en el selector.'); return; }
    const changes: Record<string, string> = { [name]: draft.adaptive ? 'light-dark(' + draft.value.trim() + ', ' + draft.dark.trim() + ')' : draft.value.trim() };
    if (draft.adaptive && style.get('color-scheme', 'normal') === 'normal') changes['color-scheme'] = 'light dark';
    if (style.setMany(changes)) setDraft(undefined);
  }
  return <Section name="Variables CSS" open={false}>
    <PropertySelect name="color-scheme" label="Esquema" fallback="normal" options={[['normal', 'Normal'], ['light dark', 'Del sistema'], ['light', 'Claro'], ['dark', 'Oscuro']]} />
    {names.map(name => <div className="stack-item" key={name}>
      <button type="button" className="stack-edit" {...controlTip(style.authored(name))} aria-label={'Editar variable ' + name} onClick={() => open(name)}><Pencil size={12} /><span data-control-tip={name}>{name}</span></button>
      {Object.hasOwn(style.own, name) && <button type="button" className="icon-button" aria-label={'Restablecer variable ' + name} {...controlTip("Restablecer variable")} onClick={() => { if (style.set(name, '') && draft?.name === name) setDraft(undefined); }}><RotateCcw size={12} /></button>}
    </div>)}
    {draft ? <form className="stack-editor" onSubmit={event => { event.preventDefault(); save(); }}>
      <div className="stack-toolbar"><strong>{draft.existing ? 'Editar variable' : 'Nueva variable'}</strong><button type="button" className="icon-button" aria-label="Cancelar variable" onClick={() => setDraft(undefined)}><X size={13} /></button></div>
      <label className="field"><span className="field-label">Nombre</span><input aria-label="Nombre de variable" disabled={draft.existing} value={draft.name} placeholder="--acento" onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
      <label className="field"><span className="field-label">Modo</span><select aria-label="Modo de la variable" value={draft.adaptive ? 'adaptive' : 'single'} onChange={e => setDraft({ ...draft, adaptive: e.target.value === 'adaptive' })}>
        <option value="single">Valor único</option><option value="adaptive">Color claro y oscuro</option></select></label>
      <label className="field"><span className="field-label">{draft.adaptive ? 'Claro' : 'Valor'}</span><input aria-label="Valor de variable" value={draft.value} placeholder={draft.adaptive ? '#ffffff' : '16px'} onChange={e => setDraft({ ...draft, value: e.target.value })} /></label>
      {draft.adaptive && <label className="field"><span className="field-label">Oscuro</span><input aria-label="Valor en modo oscuro" value={draft.dark} onChange={e => setDraft({ ...draft, dark: e.target.value })} /></label>}
      {draft.adaptive && style.get('color-scheme', 'normal') === 'normal' && <small className="scope-usage">Se usará el esquema de color del sistema.</small>}
      {error && <small className="style-error" role="alert">{error}</small>}
      <button type="submit" className="stack-save"><Check size={13} /> Guardar variable</button>
    </form> : <button type="button" className="style-add" onClick={() => open()}><Plus size={14} /> Añadir variable</button>}
  </Section>;
}
