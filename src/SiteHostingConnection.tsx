import { useEffect, useState } from 'react';
import { Cloud } from 'lucide-react';
import type { Environment, ProductionDomains } from '../shared/publishTypes';
import { api } from './cloudClient';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';

export function useSitePublicationDomains(siteId: string, enabled = true) {
  const url = '/sites/' + encodeURIComponent(siteId) + '/publication-domains';
  const [response, setResponse] = useState<{ url: string; revision: number; settings?: ProductionDomains; error?: string }>();
  const [revision, setRevision] = useState(0);
  const current = enabled && response?.url === url ? response : undefined;
  const loading = current?.revision !== revision;
  const refresh = () => setRevision(current => current + 1);

  useEffect(() => {
    if (!enabled) { setResponse(undefined); return; }
    const controller = new AbortController();
    void api<ProductionDomains>(url, { signal: controller.signal }).then(settings => {
      if (!controller.signal.aborted) setResponse({ url, revision, settings });
    }).catch(cause => {
      if (!controller.signal.aborted) setResponse({ url, revision,
        error: cause instanceof Error ? cause.message : 'No se pudo consultar el alojamiento.' });
    });
    return () => controller.abort();
  }, [enabled, url, revision]);

  async function selectDomain(environment: Environment, domain: string, previous: string) {
    if (!enabled) throw new Error('El alojamiento todavía no está disponible.');
    const settings = await api<ProductionDomains>(url, {
      method: 'PATCH', body: JSON.stringify({ environment, domain, previous }),
    });
    setResponse({ url, revision, settings });
    refresh();
  }
  return { settings: current?.settings, loading, error: loading ? '' : current?.error ?? '', refresh, selectDomain };
}

export function SiteHostingConnection({ connection, busy, publicationHref }: {
  connection: ReturnType<typeof useSitePublicationDomains>; busy: boolean; publicationHref?: string;
}) {
  const { settings, loading, error, refresh } = connection;
  const state = settings?.hosting;
  const projectName = settings?.projectName;
  const pending = loading && !settings;
  const connected = !error && state === 'ready' && !!projectName;
  const labels = {
    pending: 'Forma está preparando el proyecto de Vercel.',
    deleting: 'El proyecto de Vercel se está eliminando.',
    unavailable: 'El alojamiento de Vercel no está disponible.',
  };
  let status = 'No se pudo verificar la conexión con Vercel.';
  if (connected) status = 'Vercel conectado';
  else if (!error && state && state !== 'ready') status = labels[state];

  return <section className="site-hosting-connection" aria-label="Alojamiento administrado por Forma">
    <span className="integration-icon" aria-hidden="true"><Cloud size={18} /></span>
    <div className="integration-list-copy">
      <strong>Alojamiento administrado por Forma</strong>
      {pending ? <>
        <SettingsSkeleton width="14rem" height=".85em" />
        <SettingsLoading>Comprobando la conexión con Vercel…</SettingsLoading>
      </> : <span><span role="status">{status}</span>{connected && <> · <code>{projectName}</code></>}</span>}
      {error && <span role="alert">{error}</span>}
    </div>
    <div className="integration-row-actions">
      {!connected && state !== 'deleting' && <button type="button" className="button secondary"
        disabled={busy || loading} onClick={refresh}>Volver a comprobar</button>}
      {publicationHref && <a className="button secondary" href={publicationHref}>Ajustes de publicación</a>}
    </div>
  </section>;
}
