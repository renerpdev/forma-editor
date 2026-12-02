import { useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, Link2Off, Search, SwatchBook } from 'lucide-react';
import { Modal } from './Dialogs';
import { SelectField } from './fields';
import { assignedMode, compatibleTypes, normalizedName, variableTypes, type DesignVariable, type VariableCollection } from './designVariables';
import { VariableValue, variableIcons } from './VariableForms';

export function VariableModes({ collections, tokens, onMode, onOpen }: {
  collections: VariableCollection[]; tokens: string; onMode: (collection: string, mode: string) => void; onOpen: () => void;
}) {
  const switchable = collections.filter(collection => collection.modes.length);
  const hasVariables = collections.some(collection => collection.variables.length);
  return <details className="inspector-section style-section variable-modes"><summary>Modos de variables<ChevronDown size={13} /></summary>
    <div className="style-fields">
      {switchable.length ? switchable.map(collection => <SelectField key={collection.id} label={collection.name} ariaLabel={collection.name} value={assignedMode(tokens, collection.id)}
        onChange={mode => onMode(collection.id, mode)}><option value="">Heredar</option><option value="base">Modo base</option>
        {collection.modes.filter(mode => mode.condition === 'manual').map(mode => <option key={mode.id} value={mode.id}>{mode.name}</option>)}
      </SelectField>) : <p className="muted-note">{hasVariables ? 'Crea un modo para cambiar los valores de una colección.' : 'Este proyecto todavía no tiene variables.'}</p>}
      <button type="button" className="button secondary" onClick={onOpen}><SwatchBook size={13} /> Ir a Variables</button>
    </div>
  </details>;
}

export function StyleVariablePicker({ property, label, collections, current, onChoose, onUnlink, onOpen, onClose }: {
  property: string; label: string; collections: VariableCollection[]; current?: DesignVariable;
  onChoose: (variable: DesignVariable) => void; onUnlink: () => void; onOpen: () => void; onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const types = compatibleTypes(property);
  const term = normalizedName(search);
  const compatible = collections.map(collection => ({ ...collection, variables: collection.variables.filter(variable =>
    types.includes(variable.type) && CSS.supports(property, variable.value)) })).filter(collection => collection.variables.length);
  const matches = compatible.map(collection => ({ ...collection, variables: collection.variables.filter(item =>
    normalizedName([collection.name, item.group, item.name, item.value].join(' ')).includes(term)) })).filter(collection => collection.variables.length);
  return <Modal title={'Variable para ' + label.toLowerCase()} className="var-picker" onClose={onClose}>
    <div className="modal-body">
      {!!compatible.length && <label className="var-search"><Search size={14} /><input type="search" aria-label="Filtrar variables compatibles" autoFocus
        value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar por nombre o grupo…" /></label>}
      <div className="var-picker-list">
        {matches.map(collection => <section key={collection.id} aria-label={collection.name}><h3>{collection.name}</h3>
          {collection.variables.map(variable => {
            const Icon = variableIcons[variable.type];
            return <button type="button" className="var-picker-option" aria-pressed={current?.id === variable.id} key={variable.id} onClick={() => onChoose(variable)}>
              <Icon size={13} /><span>{variable.group && <small>{variable.group} / </small>}{variable.name}</span>
              <VariableValue variable={variable} />{current?.id === variable.id && <Check size={13} />}
            </button>;
          })}
        </section>)}
        {!matches.length && <p className="var-picker-empty" role="status">{compatible.length ? 'No se encontraron variables con ese nombre.'
          : 'No hay variables compatibles. Puedes crear una de tipo ' + types.map(type => variableTypes[type].label.toLowerCase()).join(' o ') + '.'}</p>}
      </div>
    </div>
    <div className="modal-actions">{current && <button type="button" className="button secondary" onClick={onUnlink}><Link2Off size={13} /> Usar valor base sin vínculo</button>}
      <button type="button" className={'button ' + (compatible.length ? 'secondary' : 'primary')} onClick={onOpen}>Ir a Variables <ArrowUpRight size={13} /></button></div>
  </Modal>;
}
