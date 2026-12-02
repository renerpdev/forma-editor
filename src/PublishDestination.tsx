import { useId, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { isAutomaticPreview, type Environment, type PublishRun } from '../shared/publishTypes';
import { environmentLabel, publicationTargetLabel } from './publishing';
import { destinationBusy, destinationDomain, type PublishingSite } from './publishingStore';
import { publishedSiteUrl } from './siteOrganizationClient';
import { controlTip } from './controlTip';

const relative = new Intl.RelativeTimeFormat('es', { numeric: 'always' });
const exact = new Intl.DateTimeFormat('es', { dateStyle: 'long', timeStyle: 'short' });
const units: [minutes: number, unit: Intl.RelativeTimeFormatUnit][] = [
  [525600,'year'], [43200,'month'], [1440,'day'], [60,'hour'], [1,'minute'],
];
function publishedSince(at: number, now: number) {
  const minutes = Math.floor(Math.max(0, now-at)/60000);
  for (const [size,unit] of units) {
    if (minutes >= size) return 'Publicado '+relative.format(-Math.floor(minutes/size),unit);
  }
  return 'Publicado ahora';
}
const states: Partial<Record<PublishRun['state'],string>> = {
  sending:'Enviando la versión…', pending:'Publicación en curso…', failed:'Publicación fallida.',
  unknown:'Comprobando la publicación…', reassigned:'Esta versión se publicó en Producción.',
  unpublishing:'Retirando la publicación…', unpublished:'Publicación retirada.', 'unpublish-failed':'No se pudo retirar la publicación.',
};

export function PublishDestination({ environment, site, checked, onToggle, busy, onUnpublish, now }: {
  environment: Environment; site: PublishingSite; checked: boolean; onToggle: (value: boolean) => void;
  busy: boolean; onUnpublish: (id: string, host: string) => void; now: number;
}) {
  const checkbox = useId(), action = useRef<HTMLButtonElement>(null);
  const [confirming,setConfirming] = useState<string>();
  const name = environmentLabel[environment], domain = destinationDomain(site, environment);
  const automatic = isAutomaticPreview(environment,domain);
  const firstProduction = automatic && site.previewEnabled === false;
  const publication = site.live[environment], run = site.runs[environment];
  const live = publication?.host && (automatic || !domain || publication.host === domain) ? publication : undefined;
  const url = publishedSiteUrl(live?.host);
  const destinationLabel = live?.host || publicationTargetLabel(domain) || 'Sin dominio configurado';
  const pending = destinationBusy(site, environment);
  const otherDomainBusy = environment === 'preview' ? site.previewBusy : site.productionBusy;
  const status = (otherDomainBusy && 'Hay una publicación en curso en otro dominio.') || run?.note || (run && states[run.state]) ||
    (firstProduction ? 'Publicá primero en Producción para habilitar Staging.' :
      !domain ? 'Elegí un dominio en Ajustes del sitio → Publicación.' : !live && 'Sin publicar');
  return <section className="publish-target" aria-label={name}>
    <h3>{name}</h3>
    <div className="publish-destination-line">
      <input id={checkbox} type="checkbox" aria-label={'Publicar en '+name} checked={checked} disabled={!domain || busy || pending || firstProduction}
        onChange={event=>onToggle(event.target.checked)} />
      {url ? <a className="publish-domain" href={url} target="_blank" rel="noopener noreferrer" aria-label={'Abrir '+destinationLabel+' en otra pestaña'}>
        <span>{destinationLabel}</span><ExternalLink size={12} aria-hidden="true" />
      </a> : <label htmlFor={checkbox}>{destinationLabel}</label>}
    </div>
    <div className="publish-details">
      {live && <div className="publish-meta">
        <time dateTime={new Date(live.at).toISOString()} {...controlTip(exact.format(live.at))}>{publishedSince(live.at,now)}</time>
        {url && <><span aria-hidden="true">·</span>
          <button type="button" className="publish-action" ref={action} aria-label={'Retirar publicación de '+name}
            aria-expanded={confirming===live.id} disabled={busy || pending} onClick={()=>setConfirming(confirming===live.id ? undefined : live.id)}>
            Retirar publicación
          </button></>}
      </div>}
      {live && url && confirming===live.id && !pending && <div className="publish-confirm" role="group" aria-label={'Confirmar retirada de '+name}>
        <span>¿Retirar de {name}?</span>
        <button type="button" className="button secondary" onClick={()=>{setConfirming(undefined); action.current?.focus();}}>Cancelar</button>
          <button type="button" className="button danger" disabled={busy} onClick={()=>{setConfirming(undefined); onUnpublish(live.id, automatic ? domain : live.host);}}>Retirar</button>
      </div>}
      {status && <p className="publish-note" role="status">{status}</p>}
    </div>
  </section>;
}
