import { useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Modal } from './Dialogs';
import { LayoutTile } from './LayoutThumbnail';
import { layoutGroups, matchesLibrarySearch } from './layouts';

export function LayoutPicker({ location, onPick, onClose }: {
  location?: string;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLDivElement>(null);
  const groups = layoutGroups.filter(({ name }) => !category || name === category)
    .map((group) => ({ ...group, options: group.options.filter(({ id, label }) =>
      matchesLibrarySearch(query, group.name, group.keywords, label, id)) }))
    .filter(({ options }) => options.length);

  function showCategory(name: string) {
    setCategory(name);
    if (gallery.current) gallery.current.scrollTop = 0;
  }
  function search(value: string) {
    setQuery(value);
    if (gallery.current) gallery.current.scrollTop = 0;
  }

  return <Modal title="Agregar layout" className="layout-picker" initialFocus={searchInput} onClose={onClose}>
    <div className="layout-picker-controls">
      {location && <p className="layout-location">{location}</p>}
      <div className="search-field">
        <Search size={15} aria-hidden="true" />
        <input ref={searchInput} type="search" aria-label="Buscar layouts" placeholder="Buscar layouts…" value={query}
          onChange={(event) => search(event.target.value)} />
        {query && <button type="button" className="icon-button" aria-label="Limpiar búsqueda" onClick={() => search('')}><X size={14} /></button>}
      </div>
      <div className="layout-filters" role="group" aria-label="Categorías de layouts">
        {['', ...layoutGroups.map(({ name }) => name)].map((name) => <button key={name} type="button"
          aria-pressed={category === name} onClick={() => showCategory(name)}>{name || 'Todas'}</button>)}
      </div>
    </div>
    <div className="layout-picker-gallery" ref={gallery}>
      {groups.map(({ name, options }) => <section key={name}>
        <h3>{name}</h3>
        <div className="layout-grid">
          {options.map((template) => <LayoutTile key={template.id} template={template} onClick={() => onPick(template.id)} />)}
        </div>
      </section>)}
      {!groups.length && <p className="side-empty" role="status">Sin resultados para «{query.trim()}».</p>}
    </div>
  </Modal>;
}
