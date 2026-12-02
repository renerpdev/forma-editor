import { useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore, type FormEvent, type Ref } from 'react';
import type { Editor } from 'grapesjs';
import { Component, FilePlus2, Plus } from 'lucide-react';
import { api, syncNow } from './cloudClient';
import { Modal } from './Dialogs';
import { id, lowerSlug, routePath, type Project } from './model';
import { routesFor, type SiteRoute } from './render';
import { DraftPageView } from './DraftPageView';
import { UnsavedDraft, type NavigationGuard } from './accountRoutes';

const connect = (update: () => void) => {
  window.addEventListener('online', update); window.addEventListener('offline', update);
  return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
};

export function MarketingWorkspace({ editor, project, route, siteId, onRefresh, onVisit, complete, navRef, readOnly = false }: {
  editor: Editor; project: Project; route: SiteRoute; siteId: string; onRefresh: () => Promise<void>; onVisit: (page: string) => void; complete: boolean;
  navRef: Ref<NavigationGuard>; readOnly?: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [path, setPath] = useState<string | null>(null);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const paper = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const pageId = useRef('');
  const operation = useRef({ fingerprint: '', id: '' });
  const pending = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const online = useSyncExternalStore(connect, () => navigator.onLine);
  const writable = complete && online && !busy && !readOnly;
  const staticPage = !route.page.collectionId && !route.page.kind;
  const proposedPath = path ?? (name.trim() ? routePath(lowerSlug(name)) : '');
  useImperativeHandle(navRef, () => ({
    async beforeLeave(discard) {
      if (pending.current) throw new Error('Espera a que se guarde la página.');
      if (!discard && creating && (name.trim() || path || symbols.length)) throw new UnsavedDraft();
    },
  }), [creating, name, path, symbols]);

  async function compose(page: string, fields: object) {
    if (pending.current || !writable) return;
    const fingerprint = JSON.stringify([page, fields]);
    if (operation.current.fingerprint !== fingerprint) operation.current = { fingerprint, id: id() };
    pending.current = true; setBusy(true); setError(''); setMessage('');
    try {
      await api('/sites/' + encodeURIComponent(siteId) + '/pages/compose', {
        method: 'POST', body: JSON.stringify({ requestId: operation.current.id, pageId: page, ...fields }),
      });
      if (!alive.current) return;
      await syncNow(siteId);
      await onRefresh();
      if (!alive.current) return;
      operation.current = { fingerprint: '', id: '' };
      setCreating(false); onVisit(page); setMessage('Página guardada.');
    } catch (cause) {
      if (alive.current) setError(cause instanceof TypeError ? 'No se pudo conectar con Forma. Vuelve a intentarlo.' :
        cause instanceof Error ? cause.message : 'No se pudo guardar la página. Vuelve a intentarlo.');
    } finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  function create(event: FormEvent) {
    event.preventDefault();
    const normalized = routePath(proposedPath);
    if (!name.trim() || normalized === '/' || routesFor(project).some(r => r.path === normalized && r.page.id !== pageId.current)) {
      setError('Elige un nombre y una ruta disponible para esta página.'); return;
    }
    void compose(pageId.current, { name: name.trim(), path: normalized, symbolIds: symbols });
  }
  return <main className="restricted-workspace">
    <aside className="restricted-sidebar marketing-sidebar" aria-label="Constructor de páginas">
      <div className="marketing-heading">
        <button type="button" className="button secondary" disabled={!writable} onClick={() => {
          pageId.current = id(); setName(''); setPath(null); setSymbols([]); setError(''); setCreating(true);
        }}><FilePlus2 size={15} />Nueva página</button>
      </div>
      {!online && <p role="status">Conéctate para crear páginas o añadir componentes.</p>}
      <h3>Biblioteca de componentes</h3>
      {!project.components.length && <p>El equipo de diseño todavía no ha añadido componentes a la biblioteca.</p>}
      {!!project.components.length && !staticPage && <p>Elige una página estática para añadir componentes.</p>}
      {project.components.map(symbol => <button type="button" className="marketing-symbol" key={symbol.id}
        aria-label={'Añadir ' + symbol.name + ' a la página'} disabled={!writable || !staticPage}
        onClick={() => void compose(route.page.id, { appendSymbolId: symbol.id })}>
        <Component size={16} aria-hidden="true" /><span>{symbol.name}</span><Plus size={15} aria-hidden="true" />
      </button>)}
      {!creating && error && <p role="alert" className="form-error">{error}</p>}
      {message && <p role="status">{message}</p>}
    </aside>
    <DraftPageView key={route.page.id} editor={editor} project={project} route={route} paperRef={paper} />
    {creating && <Modal title="Crear página" initialFocus={field} onClose={() => { if (!busy) setCreating(false); }}>
      <form onSubmit={create}>
        <div className="modal-body form-grid">
          <label className="field"><span className="field-label">Nombre de la página</span>
            <input ref={field} required maxLength={100} value={name} disabled={busy} onChange={e => setName(e.target.value)} /></label>
          <label className="field"><span className="field-label">Ruta de la página</span>
            <input required maxLength={200} value={proposedPath} disabled={busy} onChange={e => setPath(e.target.value)} /></label>
          {!!project.components.length && <fieldset className="marketing-components"><legend>Componentes de la página</legend>
            {project.components.map(symbol => <label key={symbol.id}><input type="checkbox" checked={symbols.includes(symbol.id)} disabled={busy}
              onChange={e => setSymbols(ids => e.target.checked ? [...ids, symbol.id] : ids.filter(v => v !== symbol.id))} />{symbol.name}</label>)}
          </fieldset>}
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setCreating(false)}>Cancelar</button>
          <button type="submit" className="button primary" disabled={!writable || !name.trim()}>{busy ? 'Guardando…' : 'Crear página'}</button></div>
      </form>
    </Modal>}
  </main>;
}
