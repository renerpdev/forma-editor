import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Plug, Search } from 'lucide-react';
import { integrationIds, type FormSettings, type IntegrationId, type IntegrationSettingsResponse } from '../shared/siteIntegrations';
import { accountPath } from './accountRoutes';
import { Modal } from './Dialogs';
import { SiteHostingConnection, useSitePublicationDomains } from './SiteHostingConnection';
import { connectionDetail, integrationCatalog, IntegrationIcon, SiteIntegrationEditor } from './SiteIntegrationEditor';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import { IssueMessage, useIntegrationSettings, type IntegrationPanelProps } from './useIntegrationSettings';
import './siteIntegrationPanels.css';

function AppCatalog({ apps, onChoose, onClose }: {
  apps: IntegrationSettingsResponse['apps']; onChoose: (provider: IntegrationId) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const terms = query.trim().toLocaleLowerCase('es');
  const matches = integrationIds.filter(id => integrationCatalog[id].name.toLocaleLowerCase('es').includes(terms));
  return <Modal title="Catálogo de apps" className="integration-catalog" initialFocus={search} onClose={onClose}>
    <div className="integration-catalog-search">
      <label className="site-search"><Search size={16} aria-hidden="true" />
        <input ref={search} type="search" aria-label="Buscar en el catálogo" placeholder="Buscar por nombre"
          autoComplete="off" value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }} /></label>
    </div>
    <div className="integration-catalog-results">
      {matches.length ? <ul className="integration-list" aria-label="Apps disponibles">{matches.map(id => {
        const { name, description } = integrationCatalog[id];
        return <li key={id}><button className="integration-catalog-app" type="button"
          aria-label={(apps[id] ? 'Editar ' : 'Configurar ') + name} onClick={() => onChoose(id)}>
          <IntegrationIcon provider={id} />
          <span className="integration-list-copy"><strong>{name}</strong><span>{description}</span></span>
          {apps[id] ? <span className="integration-connected"><Check size={14} aria-hidden="true" />Conectada</span> : <ChevronRight size={17} aria-hidden="true" />}
        </button></li>;
      })}</ul> : <p className="integration-empty-search" role="status">No se encontraron apps con ese nombre.</p>}
    </div>
  </Modal>;
}

function removalDependency(provider: IntegrationId, forms: FormSettings) {
  if (provider === forms.captcha) return 'Esta app protege los formularios del sitio. Elegí otra opción de CAPTCHA en Formularios antes de quitarla.';
  if (provider === 'resend' && forms.delivery === 'resend') return 'Esta app envía las respuestas por correo. Elegí «Solo bandeja de entrada» en Formularios antes de quitarla.';
}

function ConnectedAppsSkeleton() {
  return <>
    <SettingsLoading>Cargando apps conectadas…</SettingsLoading>
    <ul className="integration-list integration-connections" aria-hidden="true">
      {[0, 1].map(row => <li key={row} className="integration-connection">
        <SettingsSkeleton width="36px" height="36px" />
        <div className="integration-list-copy">
          <SettingsSkeleton width="min(9rem, 100%)" height="12px" />
          <SettingsSkeleton width="min(13rem, 100%)" height="9px" />
        </div>
        <div className="integration-row-actions">
          <SettingsSkeleton width="48px" height="29px" />
          <SettingsSkeleton width="48px" height="29px" />
        </div>
      </li>)}
    </ul>
  </>;
}

export function SiteIntegrationsPanel(props: IntegrationPanelProps) {
  const hosting = useSitePublicationDomains(props.siteId, props.enabled);
  const { data, loading, issue, clearIssue, load, write } = useIntegrationSettings(props);
  const [catalog, setCatalog] = useState(false);
  const [editing, setEditing] = useState<IntegrationId>();
  const [removing, setRemoving] = useState<IntegrationId>();
  const [notice, setNotice] = useState('');
  const heading = useId();
  const browse = useRef<HTMLButtonElement>(null);
  const cancelRemove = useRef<HTMLButtonElement>(null);
  const editButtons = useRef<Partial<Record<IntegrationId, HTMLButtonElement | null>>>({});
  const restoreFocus = useRef<HTMLButtonElement | IntegrationId | null>(null);
  const locked = loading || props.busy;
  const connected = data ? integrationIds.filter(id => data.apps[id]) : [];
  const dependency = removing && data && removalDependency(removing, data.forms);

  useLayoutEffect(() => {
    if (catalog || editing || removing || locked || !restoreFocus.current) return;
    const previous = restoreFocus.current;
    const target = typeof previous === 'string' ? editButtons.current[previous] : previous;
    (target?.isConnected ? target : browse.current)?.focus({ preventScroll: true });
    restoreFocus.current = null;
  }, [catalog, editing, removing, locked]);

  function openEditor(id: IntegrationId) {
    clearIssue(); setNotice(''); setCatalog(false); setEditing(id);
    restoreFocus.current = id;
  }
  function closeEditor() {
    clearIssue(); setEditing(undefined); props.onDirtyChange(false);
  }
  async function save(config: object) {
    if (!editing || !data) return;
    const wasConnected = !!data.apps[editing];
    const next = await write('/integrations/' + editing, 'PUT', { config });
    if (next) {
      setNotice(integrationCatalog[editing].name + (wasConnected ? ' se actualizó.' : ' se conectó.'));
      closeEditor();
    }
  }
  async function remove() {
    if (!removing || !data || dependency) return;
    const next = await write('/integrations/' + removing, 'DELETE');
    if (next) { setNotice('Se quitó ' + integrationCatalog[removing].name + '.'); setRemoving(undefined); }
  }
  async function reload() {
    const next = await load();
    if (!next) return;
    if (editing) { closeEditor(); setNotice('Se cargó la configuración guardada.'); }
    if (removing && !next.apps[removing]) setRemoving(undefined);
  }
  const feedback = <IssueMessage issue={issue} busy={locked} onReload={() => void reload()} discard={!!editing} />;

  if (editing && data) return <SiteIntegrationEditor key={editing} provider={editing} apps={data.apps}
    busy={locked} feedback={feedback} onDirtyChange={props.onDirtyChange} onSave={config => void save(config)} onClose={closeEditor} />;

  return <section className="site-integrations" aria-labelledby={heading}>
    <div className="site-settings-section-title integration-panel-title">
      <div><h2 id={heading}>Apps conectadas</h2><p>Publicá el diseño del sitio para actualizar sus etiquetas, mapas y protección de formularios.</p></div>
      <button ref={browse} type="button" className="button primary" aria-haspopup="dialog" disabled={!data || locked} onClick={() => {
        restoreFocus.current = browse.current; setNotice(''); clearIssue(); setCatalog(true);
      }}><Search size={15} aria-hidden="true" />Buscar apps</button>
    </div>
    <SiteHostingConnection connection={hosting} busy={props.busy}
      publicationHref={accountPath({ type: 'settings', siteId: props.siteId, section: 'publication' })} />
    {loading && !data && <ConnectedAppsSkeleton />}
    {data && (connected.length ? <ul className="integration-list integration-connections" aria-label="Apps conectadas al sitio">
      {connected.map(id => <li key={id} className="integration-connection">
        <IntegrationIcon provider={id} /><div className="integration-list-copy"><strong>{integrationCatalog[id].name}</strong>
          <span>{connectionDetail(id, data.apps)}</span></div>
        <div className="integration-row-actions">
          <button type="button" className="button secondary" aria-label={'Editar ' + integrationCatalog[id].name} disabled={locked}
            ref={element => { editButtons.current[id] = element; }} onClick={() => openEditor(id)}>Editar</button>
          <button type="button" className="button secondary" aria-label={'Quitar ' + integrationCatalog[id].name} aria-haspopup="dialog" disabled={locked}
            onClick={event => { restoreFocus.current = event.currentTarget; clearIssue(); setNotice(''); setRemoving(id); }}>Quitar</button>
        </div>
      </li>)}
    </ul> : <div className="integration-empty"><Plug size={24} aria-hidden="true" /><p>Todavía no agregaste apps a este sitio.</p></div>)}
    {!removing && feedback}
    {props.enabled !== false && notice && <p className="account-success integration-notice" role="status">{notice}</p>}
    {catalog && data && <AppCatalog apps={data.apps} onChoose={openEditor} onClose={() => setCatalog(false)} />}
    {props.enabled !== false && removing && <Modal title={'Quitar ' + integrationCatalog[removing].name} className="integration-dialog"
      initialFocus={cancelRemove} closeDisabled={locked} onClose={() => { clearIssue(); setRemoving(undefined); }}>
      <div className="modal-body"><p>{dependency || 'Se eliminará la configuración de ' + integrationCatalog[removing].name + ' de este sitio.'}</p>{feedback}</div>
      <div className="modal-actions"><button ref={cancelRemove} type="button" className="button secondary" disabled={locked}
        onClick={() => { clearIssue(); setRemoving(undefined); }}>Cancelar</button>
        {dependency ? <a className="button primary" href={accountPath({ type: 'settings', siteId: props.siteId, section: 'forms', formsView: 'configuration' })}>Abrir Formularios</a>
          : <button type="button" className="button danger" disabled={!data || locked} onClick={() => void remove()}>{props.busy ? 'Quitando…' : 'Quitar app'}</button>}
      </div>
    </Modal>}
  </section>;
}
