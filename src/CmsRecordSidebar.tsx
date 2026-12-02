import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Collection } from './model';
import { entryLabel } from './cmsValues';
import { CmsSearch } from './CmsRecordStatus';
import { controlTip } from './controlTip';
import { CmsNewRecord } from './CmsNewRecord';

const pageSize = 50;
const folded = (value: string) => value.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function CmsRecordSidebar({ collection, currentId, readOnly, onRecord, onNewWithAi, aiAvailable }: {
  collection: Collection; currentId?: string; readOnly?: boolean; onRecord: (id?: string) => boolean;
  onNewWithAi?: () => boolean; aiAvailable?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const names = useMemo(() => collection.entries.map(entry => ({ id: entry.id, name: entryLabel(collection, entry), slug: entry.slug })), [collection.entries, collection.fields]);
  const needle = folded(search.trim());
  const entries = useMemo(() => needle ? names.filter(entry => folded(entry.name + ' ' + entry.slug).includes(needle)) : names, [names, needle]);
  const lastPage = Math.max(0, Math.ceil(entries.length / pageSize) - 1);
  const activePage = Math.min(lastPage, page);
  useEffect(() => {
    const position = names.findIndex(entry => entry.id === currentId);
    setSearch('');
    setPage(Math.max(0, Math.floor(position / pageSize)));
  }, [currentId, collection.id]);
  function visit(id?: string) { if (onRecord(id)) setExpanded(false); }
  return <aside className={'cms-entry-index' + (expanded ? ' expanded' : '')} aria-label="Índice de registros">
    <header><h2 data-control-tip={collection.name}>{collection.name}</h2>
      <button type="button" className="icon-button cms-index-toggle" aria-label="Mostrar lista de registros" aria-expanded={expanded}
        {...controlTip(expanded ? 'Oculta el índice para ampliar el formulario.' : 'Abre el índice para cambiar de registro.')}
        onClick={() => setExpanded(!expanded)}><ChevronDown size={15} /></button>
      <CmsNewRecord collection={collection.name} compact disabled={readOnly} onManual={() => visit()} aiAvailable={aiAvailable}
        onAi={onNewWithAi && (() => { if (onNewWithAi()) setExpanded(false); })} />
    </header>
    <div className="cms-index-body">
      <div className="cms-index-search"><CmsSearch label="Buscar en la lista de registros" placeholder="Buscar registro…"
        value={search} onChange={next => { setSearch(next); setPage(0); }} /></div>
      <nav className="cms-index-items" aria-label="Lista resumida de registros">
        {!currentId && !needle && <span className="cms-index-current" aria-current="page">Nuevo registro</span>}
        {entries.slice(activePage * pageSize, (activePage + 1) * pageSize).map(entry =>
          <button type="button" key={entry.id} {...controlTip(entry.name)} aria-current={entry.id === currentId ? 'page' : undefined}
            onClick={() => visit(entry.id)}><span>{entry.name}</span><ChevronRight size={12} aria-hidden="true" /></button>)}
        {!entries.length && <p>{needle ? 'Sin resultados.' : 'Aún no hay registros.'}</p>}
      </nav>
      {lastPage > 0 && <nav className="cms-index-pager" aria-label="Paginación de la lista resumida">
        <button type="button" className="icon-button" aria-label="Página anterior de la lista" disabled={!activePage}
          {...controlTip(!activePage ? 'Ya estás en la primera página del índice.' : 'Muestra los registros anteriores de esta colección.')}
          onClick={() => setPage(activePage - 1)}><ChevronLeft size={14} /></button>
        <span>{activePage + 1} de {lastPage + 1}</span>
        <button type="button" className="icon-button" aria-label="Página siguiente de la lista" disabled={activePage >= lastPage}
          {...controlTip(activePage >= lastPage ? 'Ya estás en la última página del índice.' : 'Muestra más registros de esta colección.')}
          onClick={() => setPage(activePage + 1)}><ChevronRight size={14} /></button>
      </nav>}
    </div>
  </aside>;
}
