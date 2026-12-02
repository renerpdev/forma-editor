import { useId, useState } from 'react';
import { Filter, X } from 'lucide-react';
import type { CmsRecordsQuery } from '../shared/cmsPublishing';
import { DashboardPopover } from './DashboardPopover';
import { cmsStatusLabels } from './CmsRecordStatus';
import { controlTip } from './controlTip';

export type RecordFilters = Required<Pick<CmsRecordsQuery, 'status' | 'indexing' | 'publishedWithin' | 'createdWithin' | 'modifiedWithin'>>;
export const defaultFilters: RecordFilters = { status: 'all', indexing: 'all', publishedWithin: 'all', createdWithin: 'all', modifiedWithin: 'all' };
const dates = { publishedWithin: 'Publicación', createdWithin: 'Creación', modifiedWithin: 'Modificación' } as const;
const windows = { all: 'Todas', '24h': '24 h', '7d': '7 d', '30d': '30 d' } as const;

export function CmsRecordsFilter({ filters, localOnly, onApply }: { filters: RecordFilters; localOnly: boolean; onApply: (filters: RecordFilters) => void }) {
  const [draft, setDraft] = useState(filters);
  const id = useId();
  const active = Object.values(filters).filter(value => value !== 'all').length;
  return <DashboardPopover role="dialog" triggerLabel="Filtrar registros" description="Filtra por estado, indexación o fechas del registro."
    triggerClass={'button secondary' + (active ? ' active' : '')}
    trigger={<><Filter size={13} aria-hidden="true" />Filtrar{active ? ' (' + active + ')' : ''}</>}
    panelClass="cms-filter-panel" panelLabel="Filtros de registros" width={258} maxHeight={640} formControls onOpen={() => setDraft(filters)}>
    {dismiss => <form onSubmit={event => { event.preventDefault(); onApply(draft); dismiss(); }}>
      <header><h3>Filtros</h3>
        <button type="button" className="cms-filter-reset" {...controlTip('Restablece las opciones del panel. Pulsa Aplicar filtros para actualizar la tabla.')}
          onClick={() => setDraft({ ...defaultFilters })}>Restablecer</button>
        <button type="button" className="icon-button" aria-label="Cerrar filtros" {...controlTip('Cierra el panel y conserva los filtros aplicados.')} onClick={dismiss}><X size={15} /></button>
      </header>
      <fieldset><legend>Estado</legend>
        {(['all', 'published', 'draft', 'queued', 'changed', 'removed', 'archived'] as const).map(status => <label key={status}>
          <input type="radio" name={id + '-status'} checked={draft.status === status} disabled={localOnly && status !== 'all' && status !== 'archived'}
            onChange={() => setDraft(previous => ({ ...previous, status }))} />{status === 'all' ? 'Todos' : cmsStatusLabels[status]}
        </label>)}
      </fieldset>
      <fieldset><legend {...controlTip('Filtra según si la página del registro permite la indexación en buscadores.')}>Indexación</legend>
        {(['all', 'yes', 'no'] as const).map(indexing => <label key={indexing}>
          <input type="radio" name={id + '-indexing'} checked={draft.indexing === indexing} disabled={localOnly && indexing !== 'all'}
            onChange={() => setDraft(previous => ({ ...previous, indexing }))} />{indexing === 'all' ? 'Todos' : indexing === 'yes' ? 'Sí' : 'No'}
        </label>)}
      </fieldset>
      {(Object.keys(dates) as (keyof typeof dates)[]).map(field => <fieldset key={field} className="cms-filter-period">
        <legend>{dates[field]}</legend><div>
          {(Object.keys(windows) as (keyof typeof windows)[]).map(period => <label key={period}>
            <input type="radio" name={id + '-' + field} checked={draft[field] === period} disabled={localOnly && period !== 'all'}
              onChange={() => setDraft(previous => ({ ...previous, [field]: period }))} />
            <span>{windows[period]}</span>
          </label>)}
        </div>
      </fieldset>)}
      {localOnly && <p className="cms-menu-note">Conéctate para consultar los filtros de publicación.</p>}
      <button type="submit" className="button primary" {...controlTip('Actualiza la tabla con las opciones seleccionadas.')}>Aplicar filtros</button>
    </form>}
  </DashboardPopover>;
}
