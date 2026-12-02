import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Editor } from 'grapesjs';
import { ChevronDown, Info } from 'lucide-react';
import { SiteShareDialog } from './SiteShareDialog';
import { PublishDestination } from './PublishDestination';
import { observeCanvasFrame } from './canvasFrame';
import { environments, publishSite, unpublishSite } from './publishing';
import { destinationBusy, destinationDomain, publishingSite, refreshPublications, usePublicationStatus } from './publishingStore';
import type { Environment } from '../shared/publishTypes';

const errorText = (e: unknown) => e instanceof Error ? e.message : 'No se pudo comprobar la publicación.';

export function PublishControls({ canPublish=true, shareOnly=false, editor, disabled=false, siteId, siteName, beforePublish, onBusy, children }: {
  canPublish?:boolean; shareOnly?:boolean; editor?: Editor | null; disabled?: boolean; siteId: string; siteName: string;
  beforePublish: () => Promise<void>; onBusy: (busy: boolean) => void; children?: ReactNode;
}) {
  const [panel, setPanel] = useState<'publish' | 'share' | null>(null);
  const publishOpen = panel === 'publish' && canPublish && !shareOnly;
  const { site, error: statusError } = usePublicationStatus(siteId, publishOpen);
  const [choices, setChoices] = useState<Environment[]>();
  const [error, setError] = useState('');
  const feedback = error || statusError;
  const [progress, setProgress] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [now,setNow] = useState(Date.now);
  const working = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const ready = site?.hosting === 'ready';
  const available = editor !== null && !disabled;
  const preferred: Environment = site?.stagingDomain && site.previewEnabled !== false ? 'preview' : 'production';
  const selected = (choices ?? [preferred]).filter(environment =>
    destinationDomain(site, environment) && (environment !== 'preview' || site?.previewEnabled !== false));
  const busy = !!progress || withdrawing;
  const pending = (env: Environment) => destinationBusy(site, env);
  const targets = selected.filter(env => !pending(env));
  function open(next: 'publish' | 'share') {
    if (next === 'publish' && !canPublish) return;
    setError(''); setNow(Date.now()); setPanel(next);
  }
  function close() {
    setPanel(null);
    if (panel === 'publish') trigger.current?.focus();
  }
  function refresh() { setError(''); refreshPublications(siteId); }
  useEffect(() => {
    if (!publishOpen) return;
    const clock = setInterval(()=>setNow(Date.now()),60000);
    popover.current?.focus({ preventScroll: true });
    const outside = (e: Event) => { if (!actions.current?.contains(e.target as Node)) setPanel(null); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPanel(null); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    const closeFromFrame = () => setPanel(null);
    const unbind = editor && observeCanvasFrame(editor, (_frame, doc) => {
      doc.addEventListener('pointerdown', closeFromFrame, true);
      return () => doc.removeEventListener('pointerdown', closeFromFrame, true);
    });
    const blur = () => { requestAnimationFrame(() => { if (document.activeElement?.tagName === 'IFRAME') closeFromFrame(); }); };
    window.addEventListener('blur', blur);
    return () => { clearInterval(clock); unbind?.(); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true); window.removeEventListener('blur', blur); };
  }, [publishOpen, editor]);
  async function publish() {
    if (!canPublish || !available || !ready || statusError || !targets.length || working.current) return;
    working.current = true; onBusy(true); setError(''); setProgress('Preparando el sitio…');
    try {
      await beforePublish();
      await publishSite(siteId, targets, setProgress, {
        preview: destinationDomain(site,'preview'), production: destinationDomain(site,'production'),
      });
      const local = await publishingSite(siteId);
      const retry = targets.filter(env => local.runs[env]?.state === 'failed');
      if (retry.length) setChoices(retry);
    } catch (e) { setError(errorText(e)); }
    finally { working.current = false; onBusy(false); setProgress(''); }
  }
  async function withdraw(environment: Environment, releaseId: string, host: string) {
    if (!canPublish || !ready || statusError || working.current || pending(environment) || site?.live[environment]?.id !== releaseId) return;
    working.current=true; setWithdrawing(true); onBusy(true); setError('');
    try {
      await unpublishSite(siteId,environment,releaseId,host);
      await publishingSite(siteId);
    } catch (cause) { setError(errorText(cause)); }
    finally { working.current=false; setWithdrawing(false); onBusy(false); }
  }
  return <div className="publish-controls" ref={actions}>
    <button type="button" className="button secondary share-button" disabled={!available} onClick={() => open('share')}>Compartir</button>
    {children}
    {!shareOnly && <button type="button" className="button publish-trigger" ref={trigger} disabled={!available||!canPublish} aria-haspopup="dialog" aria-expanded={publishOpen}
      aria-busy={busy} aria-controls={publishOpen ? menuId : undefined} onClick={() => publishOpen ? close() : open('publish')}>Publicar <ChevronDown size={12} /></button>}
    {publishOpen && <div className="publish-menu" id={menuId} role="dialog" aria-label="Destinos de publicación" tabIndex={-1} ref={popover}>
      <header><h2>Publicar sitio</h2></header>
      {!site && !statusError ? <p className="publish-setup" role="status">Cargando destinos…</p> : !ready ? (
        site && <p className="publish-setup" role="status">{site.hosting === 'unavailable'
          ? 'La publicación no está disponible en este momento. Puedes seguir editando el sitio.'
          : site.hosting === 'deleting' ? 'La eliminación del sitio está en curso.'
          : 'Forma está preparando la publicación. Puedes seguir editando el sitio.'}</p>
      ) :
        environments.map(env => <PublishDestination key={env} environment={env} site={site} now={now}
          checked={selected.includes(env)} busy={busy || !!statusError}
          onToggle={checked => setChoices(checked ? [...selected,env] : selected.filter(item=>item!==env))}
          onUnpublish={(id,host)=>void withdraw(env,id,host)} />)}
      {ready && <p className="publish-setup publish-queue-note">
        <Info size={13} aria-hidden="true" />
        <span>Se incluirán el diseño y los registros encolados para cada dominio seleccionado.</span>
      </p>}
      {(progress || feedback) && <div className="publish-feedback">
        {progress && <p role="status">{progress}</p>}
        {feedback && <p className="form-error" role="alert">{feedback} <button type="button" onClick={refresh}>Actualizar estado</button></p>}
      </div>}
      <footer><button type="button" className="button secondary" onClick={close}>Cerrar</button>
        <button type="button" className="button primary" disabled={!canPublish || !ready || !!statusError || !targets.length || busy} onClick={publish}>
          {progress ? 'Publicando…' : 'Publicar en destinos seleccionados'}</button></footer>
    </div>}
    {panel === 'share' && <SiteShareDialog siteId={siteId} name={siteName} onClose={close}
      onPublish={canPublish && !shareOnly ? environment => { setChoices([environment]); open('publish'); } : undefined} />}
  </div>;
}
