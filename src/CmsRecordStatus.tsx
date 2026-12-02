import { useEffect } from 'react';
import { Search, X } from 'lucide-react';
import type { CmsRecordRow, CmsRecordStatus } from '../shared/cmsPublishing';
import type { Environment } from '../shared/publishTypes';
import { environmentLabel, environments } from './publishing';
import { controlTip } from './controlTip';

const number = new Intl.NumberFormat('es-UY');
export const countRecords = (count: number) => number.format(count) + (count === 1 ? ' registro' : ' registros');
export const cmsStatusLabels: Record<CmsRecordStatus, string> = {
  published: 'Publicado', draft: 'Borrador', queued: 'En cola', changed: 'Cambios pendientes', removed: 'Pendiente de retirar', archived: 'Archivado',
};
export const recordStatusText = (row: CmsRecordRow) => row.queued && row.removed ? 'Retirada en cola' : cmsStatusLabels[row.status];

export function CmsSearch({ label, placeholder, value, onChange }: {
  label: string; placeholder?: string; value: string; onChange: (value: string) => void;
}) {
  return <div className="search-field"><Search size={13} aria-hidden="true" />
    <input type="search" aria-label={label} placeholder={placeholder ?? label + '…'} value={value}
      onChange={event => onChange(event.target.value)} />
    {value && <button type="button" className="icon-button" {...controlTip('Borra el texto para volver a mostrar los resultados.')} aria-label={'Limpiar búsqueda en ' + label.toLocaleLowerCase('es').replace(/^buscar /, '')}
      onClick={() => onChange('')}><X size={13} aria-hidden="true" /></button>}
  </div>;
}

export function CmsDestination({ domains, environment, onChange, busy }: {
  domains: Record<Environment, string>; environment: Environment; onChange: (next: Environment) => void; busy: boolean;
}) {
  const domain = domains[environment];
  useEffect(() => {
    if (!domain) {
      const available = environments.find(item => domains[item]);
      if (available) onChange(available);
    }
  }, [domain, domains.production, domains.preview, onChange]);
  if (!domains.preview && !domains.production) return null;
  return <select className="cms-record-destination" aria-label="Destino de publicación de los registros"
    {...controlTip('Consulta el estado y la cola de publicación de ' + environmentLabel[environment] + '.')} value={environment} disabled={busy}
    onChange={event => onChange(event.target.value as Environment)}>
    {environments.filter(item => domains[item]).map(item => <option key={item} value={item}>{environmentLabel[item]}</option>)}
  </select>;
}
