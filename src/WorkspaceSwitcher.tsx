import { useState } from 'react';
import { ChevronsUpDown, Component, Search } from 'lucide-react';
import type { WorkspaceSummary } from './accountStore';
import { DashboardPopover } from './DashboardPopover';
import { pageSearchKey as searchKey } from './pageLibrary';
import { controlTip } from './controlTip';

interface Props {
  workspace?: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  onSelect: (id: string) => void;
  onCreate: () => void;
  onManage: () => void;
}

function WorkspaceMark() {
  return <span className="workspace-switcher-mark" aria-hidden="true"><Component size={16} strokeWidth={2.2} /></span>;
}

export function WorkspaceSwitcher({ workspace, workspaces, onSelect, onCreate, onManage }: Props) {
  const [query, setQuery] = useState('');
  const term = searchKey(query);
  const matches = workspaces.filter(space => searchKey(space.name).includes(term));
  return <DashboardPopover role="dialog" triggerLabel={workspace ? 'Cambiar de espacio, ' + workspace.name : 'Seleccionar espacio'}
    panelLabel="Selector de espacios" triggerClass="workspace-switcher-trigger" panelClass="workspace-switcher-panel"
    onOpen={() => setQuery('')} trigger={<>
      <WorkspaceMark /><span className="workspace-switcher-name">{workspace?.name ?? 'Seleccionar espacio'}</span><ChevronsUpDown size={14} aria-hidden="true" />
    </>}>
    {dismiss => <>
      <div className="workspace-switcher-search">
        <Search size={14} aria-hidden="true" />
        <input type="search" aria-label="Buscar espacios" placeholder="Buscar espacios…" value={query}
          onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && term && matches.length) {
              event.preventDefault();
              dismiss();
              onSelect(matches[0].id);
            }
          }} />
      </div>
      <div className="workspace-switcher-list" role="group" aria-label="Espacios disponibles">
        {matches.map(space => <button type="button" className="workspace-switcher-option" key={space.id}
          value={space.id} {...controlTip(space.name)} aria-current={space.id === workspace?.id ? 'true' : undefined}
          onClick={event => { const id = event.currentTarget.value; dismiss(); onSelect(id); }}>
          <WorkspaceMark /><span className="workspace-switcher-name">{space.name}</span>
        </button>)}
        {!matches.length && <p role="status">No se encontraron espacios.</p>}
      </div>
      <div className="workspace-switcher-actions">
        <button type="button" onClick={() => { dismiss(); onCreate(); }}>Crear espacio</button>
        <button type="button" onClick={() => { dismiss(); onManage(); }}>Espacios</button>
      </div>
    </>}
  </DashboardPopover>;
}
