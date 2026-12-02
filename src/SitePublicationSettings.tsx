import { useEffect, useId, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { isAutomaticPreview, type Environment } from '../shared/publishTypes';
import { SiteHostingConnection, useSitePublicationDomains } from './SiteHostingConnection';
import { environmentLabel, environments, publicationTargetLabel } from './publishing';
import { invalidatePublications, refreshPublications, usePublicationStatus } from './publishingStore';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import { controlTip } from './controlTip';

interface Props {
  siteId: string; busy: boolean; enabled?: boolean; onBusyChange: (busy: boolean) => void;
  onDirtyChange: (dirty: boolean) => void; onUpdated: () => void;
}

const domainDetails = {
  preview: {
    label: 'Dominio de staging',
    description: 'Elegí cómo compartir las versiones de prueba del sitio.',
    help: 'Dominios verificados asignados al entorno de vista previa.',
    empty: 'Para habilitar Staging, el proyecto necesita un dominio verificado en el entorno Preview.',
  },
  production: {
    label: 'Dominio de producción',
    description: 'Elegí el dominio que usarán los visitantes para abrir tu sitio.',
    help: 'Podés usar un dominio propio o un subdominio de vercel.app elegido por tu equipo.',
    empty: 'Vercel todavía no confirmó un dominio de producción para este proyecto.',
  },
};
const lastPublication = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

export function SitePublicationSettings({ siteId, busy, enabled = true, onDirtyChange, onBusyChange, onUpdated }: Props) {
  const connection = useSitePublicationDomains(siteId, enabled);
  const { settings, loading } = connection;
  const { site: publications, error: publicationError } = usePublicationStatus(siteId, enabled);
  const [changes, setChanges] = useState<Partial<Record<Environment,string>>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const saving = useRef(false);
  const prefix = useId();

  const domainsPending = loading && !settings;
  const publicationsPending = !publications && !publicationError;
  const selected = { preview: settings?.stagingSelected || '', production: settings?.selected || '' };
  const dirty = environments.some(env => changes[env] !== undefined && changes[env] !== selected[env]);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  async function save(environment: Environment) {
    const domain = changes[environment];
    if (!settings || !domain || busy || loading || saving.current) return;
    saving.current = true;
    onBusyChange(true); setError(''); setMessage('');
    try {
      await connection.selectDomain(environment, domain, selected[environment]);
      invalidatePublications(siteId, 'domains');
      setChanges(current => ({ ...current, [environment]: undefined }));
      setMessage(domainDetails[environment].label + ' guardado.');
      onUpdated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el dominio.');
    } finally { saving.current = false; onBusyChange(false); }
  }

  return <>
    <SiteHostingConnection connection={connection} busy={busy} />
    {publicationsPending && <SettingsLoading>Comprobando las últimas publicaciones…</SettingsLoading>}
    {environments.map(environment => {
      const staging = environment === 'preview';
      const hosts = (staging ? settings?.stagingDomains : settings?.domains) ?? [];
      const value = domainsPending ? '' : changes[environment] ?? selected[environment];
      const live = publications?.live[environment];
      const datePending = publicationsPending || (domainsPending && Boolean(live?.host));
      const field = prefix + environment;
      const details = domainDetails[environment];
      let help = details.help;
      if (isAutomaticPreview(environment,value)) help = publications?.previewEnabled === false
        ? 'Publicá primero en Producción. Después, cada publicación de Staging tendrá su propia URL.'
        : 'Cada publicación de Staging tendrá su propia URL para compartir esa versión.';
      if (!staging && value && value === settings?.projectName + '.vercel.app')
        help = 'Vercel asignó este dominio al crear el sitio. Podés elegir otro dominio verificado.';
      if (!loading && !error && settings && !hosts.length) {
        help = settings.hosting === 'ready' ? details.empty : settings.hosting === 'pending'
          ? 'Forma está preparando el alojamiento.' : 'El alojamiento no está disponible en este momento.';
      }
      return <section key={environment} className="site-publish-environment" aria-labelledby={field+'-title'}>
        <div className="site-settings-section-title">
          <div><h2 id={field+'-title'}>{environmentLabel[environment]}</h2><p>{details.description}</p></div>
          <button type="button" className="button secondary" aria-label={'Guardar dominio de '+(staging ? 'staging' : 'producción')}
            disabled={busy || loading || !settings || value === selected[environment] || !hosts.includes(value)}
            onClick={() => void save(environment)}>Guardar</button>
        </div>
        <div className="field account-field">
          <label className="field-label" htmlFor={field}>{details.label}</label>
          <div className="site-domain-controls">
            <select id={field} value={value} aria-describedby={field+'-help'} disabled={busy || loading || !hosts.length}
              onChange={event => { setChanges(current => ({ ...current, [environment]: event.target.value })); setMessage(''); }}>
              <option value="" disabled>{domainsPending ? 'Cargando…' : 'Selecciona un dominio'}</option>
              {value && !hosts.includes(value) && <option disabled value={value}>{value} · No disponible</option>}
              {hosts.map(host => <option key={host} value={host}>{publicationTargetLabel(host)}</option>)}
            </select>
            <button type="button" className="icon-button" aria-label={'Actualizar dominios de '+environmentLabel[environment]}
              {...controlTip("Actualizar dominios")} disabled={busy || loading} onClick={() => { setError(''); connection.refresh(); refreshPublications(siteId); }}>
              <RefreshCw size={15} />
            </button>
          </div>
          <small id={field+'-help'}>{help}</small>
        </div>
        {datePending ? <p className="site-published-date">Última publicación · <SettingsSkeleton width="9rem" height=".85em" /></p>
          : live?.host && (live.host === selected[environment] || isAutomaticPreview(environment,selected[environment])) && <p className="site-published-date">Última publicación · <time
            dateTime={new Date(live.at).toISOString()}>{lastPublication.format(live.at)}</time></p>}
      </section>;
    })}
    {enabled && error && <p className="form-error" role="alert">{error}</p>}
    {enabled && message && <p className="account-success" role="status">{message}</p>}
  </>;
}
