import { useState } from 'react';
import { CaseSensitive, Droplet, Hash, MoveDiagonal, Percent, Trash2 } from 'lucide-react';
import { Modal, ModalActions } from './Dialogs';
import { id } from './model';
import { autoConditions, normalizedName, validVariableValue, variableTypes, type DesignVariable, type ModeCondition, type VariableCollection, type VariableMode, type VariableType } from './designVariables';

export const variableIcons = { color: Droplet, size: MoveDiagonal, percentage: Percent, number: Hash, font: CaseSensitive };

export function VariableValue({ variable, value = variable.value }: { variable: DesignVariable; value?: string }) {
  return <span className="var-value">{variable.type === 'color' && <i aria-hidden="true" style={{ backgroundColor: value }} />}<span>{value}</span></span>;
}

const valueHints: Record<VariableType, string> = {
  color: 'Usa un color CSS, por ejemplo #0768d7.',
  size: 'Escribe una medida con unidad, por ejemplo 16px o 1.5rem.',
  percentage: 'Escribe un porcentaje, por ejemplo 75%.',
  number: 'Escribe un número, por ejemplo 1.5.',
  font: 'Escribe una familia o una lista de fuentes, por ejemplo Inter, sans-serif.',
};

function ValueInput({ type, value, onChange, label, placeholder, required }: {
  type: VariableType; value: string; label: string; onChange: (value: string) => void; placeholder?: string; required?: boolean;
}) {
  return <div className="field"><label className="field-label" htmlFor="var-value-input">{label}</label>
    <div className="variable-value-input">
      {type === 'color' && <input type="color" aria-label="Elegir color de variable" value={/^#[\da-f]{6}$/i.test(value) ? value : '#000000'} onChange={event => onChange(event.target.value)} />}
      <input id="var-value-input" value={value} placeholder={placeholder ?? variableTypes[type].initial} onChange={event => onChange(event.target.value)} required={required} />
    </div>
  </div>;
}

export function VariableForm({ collections, collection, type, original, onSave, onDelete, onClose }: {
  collections: VariableCollection[]; collection: VariableCollection; type: VariableType; original?: DesignVariable;
  onSave: (variable: DesignVariable, destinationId: string) => void; onDelete: () => void; onClose: () => void;
}) {
  const [name, setName] = useState(original?.name ?? '');
  const [group, setGroup] = useState(original?.group ?? '');
  const [value, setValue] = useState(original?.value ?? variableTypes[type].initial);
  const [error, setError] = useState('');
  const [destinationId, setDestination] = useState(collection.id);
  const destination = collections.find(item => item.id === destinationId) ?? collection;
  const groups = [...new Set(destination.variables.map(item => item.group).filter(Boolean))];
  return <Modal title={original ? 'Editar variable' : 'Nueva variable de ' + variableTypes[type].label.toLowerCase()} onClose={onClose}>
    <form onSubmit={event => {
      event.preventDefault();
      if (!name.trim()) { setError('Dale un nombre a la variable.'); return; }
      if (!validVariableValue(type, value.trim())) { setError(valueHints[type]); return; }
      if (destination.variables.some(item => item.id !== original?.id && normalizedName(item.name) === normalizedName(name) && normalizedName(item.group) === normalizedName(group))) {
        setError('Ya existe una variable con ese nombre en este grupo.'); return;
      }
      const groupName = groups.find(item => normalizedName(item) === normalizedName(group)) ?? group.trim();
      onSave({ id: original?.id ?? id(), type, name: name.trim(), group: groupName, value: value.trim(), overrides: original?.overrides ?? {} }, destination.id);
    }}>
      <div className="modal-body form-grid">
        <label className="field"><span className="field-label">Nombre</span><input value={name} autoFocus required onChange={e => setName(e.target.value)} /></label>
        <ValueInput type={type} value={value} label="Valor base" onChange={setValue} required />
        {collections.length > 1 && <label className="field"><span className="field-label">Colección</span>
          <select value={destination.id} onChange={event => setDestination(event.target.value)}>{collections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        </label>}
        {original && destination.id !== collection.id && collection.modes.length > 0 && <p className="muted-note">Los elementos vinculados usarán los modos de «{destination.name}».</p>}
        <label className="field"><span className="field-label">Grupo</span>
          <input value={group} list="var-groups" placeholder="Sin grupo" onChange={e => setGroup(e.target.value)} />
          <datalist id="var-groups">{groups.map(item => <option key={item} value={item} />)}</datalist>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {original && <button type="button" className="var-delete" onClick={onDelete}><Trash2 size={13} /> Eliminar variable</button>}
      </div>
      <ModalActions onClose={onClose} label={original ? 'Guardar' : 'Crear variable'} />
    </form>
  </Modal>;
}

export function OverrideForm({ variable, mode, onSave, onClose }: {
  variable: DesignVariable; mode: VariableMode; onSave: (value: string) => void; onClose: () => void;
}) {
  const [value, setValue] = useState(variable.overrides[mode.id] ?? '');
  const [error, setError] = useState('');
  return <Modal title={variable.name + ' · ' + mode.name} onClose={onClose}>
    <form onSubmit={e => {
      e.preventDefault();
      if (value.trim() && !validVariableValue(variable.type, value.trim())) { setError(valueHints[variable.type]); return; }
      onSave(value.trim());
    }}>
      <div className="modal-body form-grid"><ValueInput label="Valor del modo" type={variable.type} value={value} onChange={setValue} placeholder={variable.value} />
        <p className="muted-note">{mode.condition === 'manual' ? 'Deja el campo vacío para usar el valor base' : 'Deja el campo vacío para heredar el valor activo'}. El valor base es {variable.value}.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div><ModalActions onClose={onClose} />
    </form>
  </Modal>;
}

export function ModeForm({ collection, original, onSave, onDelete, onClose }: {
  collection: VariableCollection; original?: VariableMode; onSave: (mode: VariableMode) => void; onDelete: () => void; onClose: () => void;
}) {
  const [name, setName] = useState(original?.name ?? '');
  const [condition, setCondition] = useState<ModeCondition>(original?.condition ?? 'manual');
  const [error, setError] = useState('');
  return <Modal title={original ? 'Editar modo' : 'Nuevo modo'} onClose={onClose}>
    <form onSubmit={e => {
      e.preventDefault();
      if (!name.trim()) { setError('Dale un nombre al modo.'); return; }
      if (normalizedName(name) === 'modo base' || collection.modes.some(item => item.id !== original?.id && normalizedName(item.name) === normalizedName(name))) {
        setError('Ya existe un modo con ese nombre en la colección.'); return;
      }
      onSave({ id: original?.id ?? id(), name: name.trim(), condition });
    }}>
      <div className="modal-body form-grid">
        <label className="field"><span className="field-label">Nombre</span><input value={name} autoFocus required onChange={e => setName(e.target.value)} /></label>
        <fieldset className="var-mode-choices"><legend>Tipo</legend>
          <label><input type="radio" name="var-mode-type" checked={condition === 'manual'} onChange={() => setCondition('manual')} /><span><strong>Manual</strong>Se aplica a un elemento desde Estilos.</span></label>
          <label><input type="radio" name="var-mode-type" checked={condition !== 'manual'} onChange={() => setCondition('dark')} /><span><strong>Automático</strong>Se activa en el sitio cuando se cumple una condición.</span></label>
        </fieldset>
        {condition !== 'manual' && <label className="field"><span className="field-label">Condición</span><select value={condition} onChange={e => setCondition(e.target.value as ModeCondition)}>
          {Object.entries(autoConditions).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}</select></label>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {original && <button type="button" className="var-delete" onClick={onDelete}><Trash2 size={13} /> Eliminar modo</button>}
      </div><ModalActions onClose={onClose} label={original ? 'Guardar' : 'Crear modo'} />
    </form>
  </Modal>;
}
