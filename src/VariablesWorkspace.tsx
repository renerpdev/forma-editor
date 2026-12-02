import { useRef, useState } from 'react';
import { CheckSquare, Copy, Folder, FolderInput, MoreHorizontal, PanelLeftClose, Pencil, Plus, Search, SwatchBook, Trash2, X } from 'lucide-react';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { Modal, NameDialog } from './Dialogs';
import { id } from './model';
import { autoConditions, duplicateCollection, normalizedName, saveVariable, variableTypes, type DesignVariable, type VariableCollection, type VariableMode, type VariableType } from './designVariables';
import { ModeForm, OverrideForm, VariableForm, VariableValue, variableIcons } from './VariableForms';
import type { ChangeVariables } from './variableEdits';
import { controlTip } from './controlTip';

type Dialog =
  | { kind: 'collection'; operation: 'new' | 'rename' | 'duplicate' }
  | { kind: 'variable'; type: VariableType; variable?: DesignVariable }
  | { kind: 'override'; variable: DesignVariable; mode: VariableMode }
  | { kind: 'mode'; mode?: VariableMode }
  | { kind: 'group' }
  | { kind: 'delete'; target: 'collection' | 'variable' | 'mode'; id: string; name: string };
type Popup = { label: string; point: { x: number; y: number }; actions: MenuAction[] };

export function VariablesWorkspace({ collections, collectionId, onCollection, onChange, onClose }: {
  collections: VariableCollection[]; collectionId: string; onCollection: (id: string) => void; onChange: ChangeVariables; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog>();
  const [popup, setPopup] = useState<Popup>();
  const [selection, setSelection] = useState<string[] | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const active = collections.find(item => item.id === collectionId) ?? collections[0];
  const close = () => setDialog(undefined);
  function edit(change: (collection: VariableCollection) => void) {
    onChange(items => {
      const target = items.find(item => item.id === active.id);
      if (target) change(target);
    });
    close();
  }
  function choose(key: string) {
    onCollection(key);
    setSelection(null);
    setQuery('');
  }
  function showMenu(anchor: HTMLButtonElement, label: string, actions: MenuAction[]) {
    opener.current = anchor;
    const rect = anchor.getBoundingClientRect();
    setPopup({ label, point: { x: rect.left, y: rect.bottom + 3 }, actions });
  }
  function closeMenu(restore = true) {
    setPopup(undefined);
    if (restore) opener.current?.focus({ preventScroll: true });
  }
  function newVariable(anchor: HTMLButtonElement) {
    const types = Object.keys(variableTypes) as VariableType[];
    showMenu(anchor, 'Tipo de variable', types.map(type => ({ label: variableTypes[type].label, icon: variableIcons[type], run: () => setDialog({ kind: 'variable', type }) })));
  }
  function collectionMenu(anchor: HTMLButtonElement, collection: VariableCollection) {
    choose(collection.id);
    showMenu(anchor, collection.name, [
      { label: 'Renombrar', icon: Pencil, run: () => setDialog({ kind: 'collection', operation: 'rename' }) },
      { label: 'Duplicar', icon: Copy, run: () => setDialog({ kind: 'collection', operation: 'duplicate' }) },
      { label: 'Eliminar', icon: Trash2, danger: true, disabled: collection.id === 'base', run: () => setDialog({ kind: 'delete', target: 'collection', id: collection.id, name: collection.name }) },
    ]);
  }
  const term = normalizedName(query);
  const groups = new Map<string, DesignVariable[]>();
  for (const item of active.variables) {
    if (!normalizedName([item.name, item.group, variableTypes[item.type].label, item.value].join(' ')).includes(term)) continue;
    const members = groups.get(item.group) ?? [];
    members.push(item);
    groups.set(item.group, members);
  }
  const selected = new Set(selection);
  const openVariable = (variable: DesignVariable) => setDialog({ kind: 'variable', variable, type: variable.type });
  function groupProblem(group: string) {
    const names = new Set<string>();
    for (const item of active.variables) {
      if (!selected.has(item.id) && normalizedName(item.group) !== normalizedName(group)) continue;
      const name = normalizedName(item.name);
      if (names.has(name)) return 'Hay dos variables con el mismo nombre en el grupo de destino.';
      names.add(name);
    }
  }
  function groupSelected(group: string) {
    edit(collection => {
      const name = collection.variables.find(item => normalizedName(item.group) === normalizedName(group))?.group ?? group;
      for (const item of collection.variables) if (selected.has(item.id)) item.group = name;
    });
    setSelection(null);
  }
  function remove(item: Extract<Dialog, { kind: 'delete' }>) {
    if (item.target === 'collection') {
      onChange(items => {
        const index = items.findIndex(collection => collection.id === item.id && collection.id !== 'base');
        if (index >= 0) items.splice(index, 1);
      });
      choose('base');
      close();
    } else if (item.target === 'variable') {
      edit(collection => { collection.variables = collection.variables.filter(variable => variable.id !== item.id); });
      setSelection(null);
    } else edit(collection => {
      collection.modes = collection.modes.filter(mode => mode.id !== item.id);
      for (const variable of collection.variables) delete variable.overrides[item.id];
    });
  }
  return <div className="variables-workspace" onKeyDown={event => {
    if (event.key !== 'Escape' || dialog || popup) return;
    event.preventDefault();
    if (query && event.target instanceof HTMLInputElement && event.target.type === 'search') setQuery('');
    else onClose();
  }}>
    <aside id="left-drawer" className="variable-collections" aria-label="Colecciones de variables">
      <div className="panel-heading"><h2>Variables</h2>
        <button className="icon-button" type="button" data-control-tip="Nueva colección de variables" aria-label="Nueva colección de variables" onClick={() => setDialog({ kind: 'collection', operation: 'new' })}><Plus size={15} /></button>
        <button className="icon-button" type="button" data-control-tip="Volver al diseño" aria-label="Volver al diseño" onClick={onClose}><PanelLeftClose size={15} /></button>
      </div>
      <div className="var-collection-list">{collections.map(collection => <div key={collection.id} className={'var-collection' + (active.id === collection.id ? ' current' : '')}>
        <button type="button" data-control-tip={collection.name} aria-current={active.id === collection.id ? 'true' : undefined} onClick={() => choose(collection.id)}>{collection.name}</button>
        <button type="button" className="icon-button" aria-haspopup="menu" aria-label={'Opciones de ' + collection.name} onClick={event => collectionMenu(event.currentTarget, collection)}><MoreHorizontal size={14} /></button>
      </div>)}</div>
    </aside>
    <main className="var-main" aria-label="Variables del proyecto">
      <header className="var-toolbar"><h2>{active.name}</h2>
        <label className="var-search"><Search size={13} /><input type="search" aria-label="Buscar variables" placeholder="Buscar variables…" value={query} onChange={event => setQuery(event.target.value)} /></label>
        {selection === null ? <button type="button" className="button secondary" disabled={!active.variables.length} onClick={() => setSelection([])}><CheckSquare size={13} /> Seleccionar</button>
        : <><button type="button" className="button secondary" disabled={!selection.length} onClick={() => setDialog({ kind: 'group' })}><FolderInput size={13} /> Agrupar ({selection.length})</button>
          <button type="button" className="icon-button" aria-label="Cancelar selección de variables" onClick={() => setSelection(null)}><X size={14} /></button></>}
        <button type="button" className="button secondary" onClick={() => setDialog({ kind: 'mode' })}><Plus size={14} /> Nuevo modo</button>
        <button type="button" className="button primary" aria-haspopup="menu" onClick={e => newVariable(e.currentTarget)}><Plus size={14} /> Nueva variable</button>
      </header>
      <div className="var-table-scroll">
        <table className="var-table" aria-label={'Variables de ' + active.name}>
          <thead><tr><th scope="col">Nombre</th><th scope="col">Modo base</th>{active.modes.map(mode => <th scope="col" key={mode.id}>
            <button type="button" {...controlTip(mode.condition === 'manual' ? 'Modo manual' : autoConditions[mode.condition].label)} aria-label={'Editar modo ' + mode.name}
              onClick={() => setDialog({ kind: 'mode', mode })}>{mode.name}<Pencil size={11} /></button></th>)}</tr></thead>
          {[...groups].map(([group, members]) => <tbody key={group}>
            {group && <tr className="var-group"><th scope="rowgroup" colSpan={2 + active.modes.length}><Folder size={13} />{group}</th></tr>}
            {members.map(variable => {
              const Icon = variableIcons[variable.type];
              return <tr key={variable.id}>
                <th scope="row"><div className="var-name">{selection !== null &&
                  <input type="checkbox" aria-label={'Seleccionar ' + variable.name} checked={selected.has(variable.id)} onChange={e => setSelection(e.target.checked ? [...selection, variable.id] : selection.filter(key => key !== variable.id))} />}
                  <button type="button" {...controlTip(variableTypes[variable.type].label + ' · ' + variable.name)} aria-label={'Editar variable ' + variable.name} onClick={() => openVariable(variable)}><Icon size={13} /><span>{variable.name}</span></button></div></th>
                <td><button type="button" aria-label={'Valor base de ' + variable.name} onClick={() => openVariable(variable)}><VariableValue variable={variable} /></button></td>
                {active.modes.map(mode => <td key={mode.id}><button type="button" className={variable.overrides[mode.id] === undefined ? 'var-inherited' : undefined}
                  {...controlTip(variable.overrides[mode.id] === undefined ? (mode.condition === 'manual' ? 'Usa el valor base' : 'Hereda el valor activo') : undefined)} aria-label={variable.name + ' en ' + mode.name}
                  onClick={() => setDialog({ kind: 'override', variable, mode })}><VariableValue variable={variable} value={variable.overrides[mode.id]} /></button></td>)}
              </tr>;
            })}
          </tbody>)}
        </table>
        {!active.variables.length ? <div className="var-empty"><SwatchBook size={30} strokeWidth={1.3} /><h3>Esta colección está vacía</h3>
          <p>Crea una variable para reutilizar su valor en los estilos del sitio.</p>
          <button type="button" className="button secondary" aria-haspopup="menu" onClick={e => newVariable(e.currentTarget)}><Plus size={14} /> Crear variable</button></div>
        : !groups.size ? <p className="var-empty" role="status">No se encontraron variables.</p>
        : <button type="button" className="var-add-row" aria-haspopup="menu" onClick={e => newVariable(e.currentTarget)}><Plus size={14} /> Nueva variable</button>}
      </div>
    </main>
    {popup && <ContextMenu label={popup.label} point={popup.point} groups={[popup.actions]} onClose={closeMenu} />}
    {dialog?.kind === 'collection' && <NameDialog title={{ new: 'Nueva colección de variables', rename: 'Renombrar colección', duplicate: 'Duplicar colección' }[dialog.operation]}
      label="Nombre de la colección" action={dialog.operation === 'rename' ? 'Guardar' : 'Crear colección'}
      initial={dialog.operation === 'new' ? '' : active.name + (dialog.operation === 'duplicate' ? ' (copia)' : '')}
      validate={name => collections.some(item => !(dialog.operation === 'rename' && item.id === active.id) && normalizedName(item.name) === normalizedName(name)) ? 'Ya existe una colección con ese nombre.' : undefined}
      onClose={close} onSave={name => {
        if (dialog.operation === 'rename') { edit(collection => { collection.name = name; }); return; }
        const collection = dialog.operation === 'duplicate' ? duplicateCollection(active, name) : { id: id(), name, variables: [], modes: [] };
        onChange(items => items.push(collection));
        choose(collection.id);
        close();
      }} />}
    {dialog?.kind === 'variable' && <VariableForm collections={collections} collection={active} type={dialog.type} original={dialog.variable} onClose={close}
      onSave={(variable, target) => {
        onChange(items => saveVariable(items, active.id, target, variable));
        if (active.id !== target || !dialog.variable) choose(target);
        close();
      }} onDelete={() => { if (dialog.variable) setDialog({ kind: 'delete', target: 'variable', id: dialog.variable.id, name: dialog.variable.name }); }} />}
    {dialog?.kind === 'mode' && <ModeForm collection={active} original={dialog.mode} onClose={close} onSave={mode => edit(collection => {
      const index = collection.modes.findIndex(item => item.id === mode.id);
      if (index < 0) collection.modes.push(mode);
      else collection.modes[index] = mode;
    })} onDelete={() => { if (dialog.mode) setDialog({ kind: 'delete', target: 'mode', id: dialog.mode.id, name: dialog.mode.name }); }} />}
    {dialog?.kind === 'override' && <OverrideForm variable={dialog.variable} mode={dialog.mode} onClose={close} onSave={value => edit(collection => {
      const variable = collection.variables.find(item => item.id === dialog.variable.id);
      if (!variable) return;
      if (value) variable.overrides[dialog.mode.id] = value;
      else delete variable.overrides[dialog.mode.id];
    })} />}
    {dialog?.kind === 'group' && <NameDialog title="Agrupar variables" label="Nombre del grupo" action="Agrupar" validate={groupProblem} onSave={groupSelected} onClose={close} />}
    {dialog?.kind === 'delete' && <Modal title={'Eliminar «' + dialog.name + '»'} onClose={close}><div className="modal-body">
      <p>{dialog.target === 'mode' ? 'Se eliminarán los valores específicos de este modo.' : dialog.target === 'collection'
        ? 'Se eliminarán las variables y los modos de esta colección. Los estilos vinculados conservarán los valores base actuales.'
        : 'Los estilos vinculados conservarán el valor base actual.'}</p></div>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Cancelar</button>
        <button type="button" className="button danger" onClick={() => remove(dialog)}>Eliminar</button></div></Modal>}
  </div>;
}
