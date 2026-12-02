import { useRef, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { isAutomaticPreview, type Environment } from '../shared/publishTypes';
import { Modal } from './Dialogs';
import { accountPath } from './accountRoutes';
import { environmentLabel } from './publishing';
import { destinationBusy, destinationDomain, refreshPublications, unfinished, usePublicationStatus, type PublishingSite } from './publishingStore';
import { publishedSiteUrl } from './siteOrganizationClient';
import './publishing.css';

function ShareLink({ label, accessibleName, url, note }: { label: string; accessibleName: string; url: string; note?: string }) {
  const [status, setStatus] = useState('');
  const field = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
      else {
        field.current?.select();
        if (!document.execCommand('copy')) throw new Error();
      }
      setStatus('Enlace copiado.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setStatus('Copia el enlace seleccionado.');
    }
  }
  const openLabel = 'Abrir ' + label + ' en otra pestaña';
  return <div className="share-destination" role="group" aria-label={label}>
    <a className="icon-button" href={url} target="_blank" rel="noopener noreferrer" aria-label={openLabel} data-control-tip={openLabel}>
      <ExternalLink size={16} aria-hidden="true" />
    </a>
    <div><label><strong>{label}</strong><input ref={field} readOnly value={url} aria-label={accessibleName}
      onFocus={event => event.target.select()} /></label>
      {note && <small className="muted-note">{note}</small>}
      {status && <small role="status">{status}</small>}
    </div>
    <button type="button" className="button secondary" onClick={copy}><Copy size={13} />Copiar enlace</button>
  </div>;
}

function productionNotice(site: PublishingSite | undefined) {
  if (!site) return 'Cargando el dominio de Producción…';
  if (site.hosting === 'pending') return 'Forma está preparando el alojamiento.';
  if (site.hosting !== 'ready') return 'El alojamiento de Producción no está disponible.';
  const run = site.runs.production;
  if (run?.state === 'unpublishing') return 'Retirando la publicación de este dominio.';
  if (run?.state === 'unpublished') return 'Publicación retirada. El dominio sigue configurado.';
  if (!site.domain) return 'Elegí el dominio de Producción en Ajustes del sitio → Publicación.';
  if (unfinished(run)) return 'Publicación de Producción en curso.';
  if (site.live.production) return 'Dominio configurado. Forma todavía no pudo verificar la publicación.';
  if (run?.state === 'failed') return 'Falló la última publicación de Producción.';
  return 'Dominio configurado. Todavía no hay una publicación de Forma en este dominio.';
}

function stagingNotice(site: PublishingSite | undefined) {
  if (!site) return 'Cargando enlaces de publicación…';
  if (site.hosting === 'pending') return 'Forma está preparando el alojamiento.';
  if (site.hosting !== 'ready') return 'El alojamiento de Staging no está disponible.';
  const run = site.runs.preview;
  if (run?.state === 'unpublishing') return 'La retirada de Staging está en curso.';
  if (unfinished(run)) return 'Publicación de Staging en curso. El enlace aparecerá cuando esté listo.';
  if (site.live.preview) return 'Forma todavía no pudo confirmar el enlace de Staging.';
  if (isAutomaticPreview('preview', site.stagingDomain) && site.previewEnabled === false)
    return 'Publicá primero en Producción para habilitar Staging.';
  if (!site.stagingDomain) return 'Elegí un destino de Staging en Ajustes del sitio → Publicación.';
  if (run?.state === 'failed') return 'Falló la publicación de Staging. Podés volver a intentarlo desde Publicar.';
  return 'El enlace estará disponible cuando se publique una versión en Staging.';
}

export function SiteShareDialog({ siteId, name, onClose, onPublish }: {
  siteId: string; name: string; onClose: () => void; onPublish?: (environment: Environment) => void;
}) {
  const { site, error } = usePublicationStatus(siteId);
  const editorUrl = new URL('/' + accountPath({ type: 'editor', siteId }), window.location.origin).href;
  const withdrawing = site?.runs.preview?.state === 'unpublishing';
  const stagingUrl = withdrawing ? undefined : publishedSiteUrl(site?.live.preview?.host);
  const liveProductionUrl = publishedSiteUrl(site?.live.production?.host);
  const productionUrl = liveProductionUrl ?? publishedSiteUrl(site?.domain);
  const productionNote = error ? 'El estado de Producción está sin verificar.' : productionNotice(site);
  const target = site?.stagingDomain && site.previewEnabled !== false ? 'preview' : 'production';
  const canOpenPublish = site?.hosting === 'ready' && !error && !!destinationDomain(site, target) &&
    !destinationBusy(site, target) && (target === 'preview' || !liveProductionUrl);
  return <Modal title={'Compartir ' + name} className="share-modal" onClose={onClose}>
    <div className="modal-body">
      <ShareLink label="Editor de Forma" accessibleName="Enlace al editor" url={editorUrl} />
      <p className="muted-note">Para abrir el editor se necesita acceso al sitio en Forma.</p>
      {productionUrl ? <ShareLink key={'production-'+productionUrl} label={environmentLabel.production}
        accessibleName="Enlace de Producción" url={productionUrl}
        note={!liveProductionUrl || site?.runs.production?.state === 'unpublishing' || error ? productionNote : undefined} /> :
        <div className="share-empty" role="group" aria-label={environmentLabel.production}>
          <div><h3>{environmentLabel.production}</h3><p role="status">{productionNote}</p></div>
        </div>}
      {stagingUrl ? <ShareLink key={stagingUrl} label={environmentLabel.preview} accessibleName="Enlace de Staging" url={stagingUrl} /> :
        <div className="share-empty" role="group" aria-label={environmentLabel.preview}>
          <div><h3>{environmentLabel.preview}</h3><p role="status">{error ? 'Enlace de Staging sin verificar.' : stagingNotice(site)}</p></div>
          {onPublish && canOpenPublish && <button type="button" className="button secondary" onClick={() => onPublish(target)}>
            {target === 'preview' ? 'Abrir publicación de Staging' : 'Abrir Publicar'}
          </button>}
        </div>}
      {error && <p className="form-error" role="alert">{error} <button type="button" className="button secondary"
        onClick={() => refreshPublications(siteId)}>Reintentar</button></p>}
    </div>
  </Modal>;
}
