import { useCallback, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { Database, FileStack, MessageSquare, RotateCcw } from 'lucide-react';
import { canBuildPages, canComment, canManageContent, type EditorMode, type Role } from '../shared/roles';
import type { NavigationGuard } from './accountRoutes';
import { CmsWorkspace, type CmsNavigation } from './CmsWorkspace';
import { EditorMenu } from './EditorMenu';
import { FormaAssistant } from './FormaAssistant';
import { LoadingScreen } from './LoadingScreen';
import { MarketingWorkspace } from './MarketingWorkspace';
import type { Collection } from './model';
import { pageRoute, routesFor } from './render';
import { ReviewWorkspace } from './ReviewWorkspace';
import type { CommentLocation } from '../shared/commentMentions';
import { useScopedSite, type SaveScopedChange } from './useScopedSite';
import './restrictedEditor.css';

const previewWrite: SaveScopedChange = async () => { throw new Error('La vista previa por rol es de solo lectura.'); };

export function RestrictedEditor({ siteId, siteName, role, mode, comment, navRef, accountMenu, onDashboard, onTheme, rolePreview }: {
  siteId: string; siteName: string; role: Role; mode: EditorMode; navRef: Ref<NavigationGuard>; accountMenu: ReactNode; onDashboard: () => void;
  comment?: CommentLocation;
  onTheme: () => void;
  rolePreview?: { label: string; onExit: () => void };
}) {
  const readOnly = !!rolePreview;
  const cms = useRef<CmsNavigation>(null);
  const editingRecord = useCallback(() => !!cms.current?.isEditingRecord(), []);
  const { model, error, status, save, read, resolving, waitForWrites, acceptTeamRevision } = useScopedSite(siteId, editingRecord);
  const write = readOnly ? previewWrite : save;
  const refreshRecords = useCallback(() => { void read(false); }, [read]);
  const marketingNavigation = useRef<NavigationGuard>(null);
  const [wanted, setWanted] = useState({ page: '', entry: '' });
  const reviewing = mode === 'review' && canComment(role);
  const content = mode === 'cms' && canManageContent(role);
  const marketing = mode === 'design' && canBuildPages(role);
  const routes = useMemo(() => {
    if (!model || content) return [];
    const all = routesFor(model.project);
    return model.project.pages.flatMap(page => {
      const matches = all.filter(r => r.page.id === page.id);
      return matches.length ? matches : [pageRoute(model.project, page)];
    });
  }, [model, content]);
  const route = routes.find(r => r.page.id === wanted.page && (r.entry?.id ?? '') === wanted.entry) ??
    routes.find(r => r.page.id === wanted.page) ?? routes[0];
  const routeKey = (page: string, entry?: string) => page + '/' + (entry ?? '');
  useImperativeHandle(navRef, () => ({
    async beforeLeave(discard) {
      if (cms.current?.confirmLeave() === false) return false;
      await marketingNavigation.current?.beforeLeave(discard);
      await waitForWrites();
    },
  }), [waitForWrites]);
  const visit = useCallback((page: string, entry = '') => setWanted({ page, entry }),[]);

  if (!model && !error && !rolePreview) return <LoadingScreen label="Cargando el proyecto" />;
  return <div className={'app-shell restricted-shell' + (rolePreview ? ' is-role-preview' : '')}>
    <header className="toolbar restricted-toolbar">
      <EditorMenu onDashboard={onDashboard} onTheme={onTheme} groups={rolePreview ? [[{ label: 'Volver a mi rol', icon: RotateCcw, run: rolePreview.onExit }]] : undefined} />
      <h1>{content ? <><Database size={16} />CMS</> : reviewing ? <><MessageSquare size={16} />Revisión</> : <><FileStack size={16} />Páginas</>}</h1>
      <span className="restricted-site" data-control-tip={model?.project.name ?? siteName}>{model?.project.name ?? siteName}</span>
      {route && <label className="restricted-route"><span>Página</span><select aria-label="Página del sitio" value={routeKey(route.page.id, route.entry?.id)} onChange={event => {
        const [page, entry] = event.target.value.split('/'); visit(page, entry);
      }}>{routes.map(r => <option key={routeKey(r.page.id, r.entry?.id)} value={routeKey(r.page.id, r.entry?.id)}>
        {r.page.name}{r.entry ? ' · ' + r.entry.slug : ''}
      </option>)}</select></label>}
      <div className="restricted-toolbar-end">
        {model && status && <small className="restricted-status" role="status">{status}</small>}
        {accountMenu}
      </div>
    </header>
    {rolePreview && <div className="editor-role-preview">
      <span className="editor-role-preview-status"><strong>Vista previa como {rolePreview.label}</strong>
        <small>{reviewing ? 'Los comentarios de prueba se descartan al salir.' : 'Solo lectura'}</small></span>
      <button type="button" className="button secondary" onClick={rolePreview.onExit}><RotateCcw size={14} />Volver a mi rol</button>
    </div>}
    {!model && !error ? <LoadingScreen label="Cargando la vista por rol" inline /> : !model ? <main className="account-opening"><p role="alert">{error}</p><button className="button secondary" onClick={() => void read(true)}>Reintentar</button>
      <button className="button secondary" onClick={onDashboard}>Volver a mis sitios</button></main> :
      <div className="restricted-body" inert={resolving || undefined} aria-busy={resolving || undefined}>
        {!!error && <p className="restricted-notice" role="alert">{error} <button className="button secondary" onClick={() => void read(true)}>Reintentar</button></p>}
        {!model.complete && !(readOnly && reviewing) && <p className="restricted-notice" role="status">Se necesita la descarga completa del borrador para guardar cambios.</p>}
        {content && !readOnly && status === 'Conflicto' && <div className="restricted-notice" role="alert">
          Hay versiones diferentes del mismo contenido. Puedes cargar los datos del equipo y revisar tu borrador.
          <button type="button" className="button secondary" onClick={() => void acceptTeamRevision()}>Usar versión del equipo</button>
        </div>}
        {content && model.complete && <CmsWorkspace ref={cms} visible siteId={siteId} canPublish={false} readOnly={readOnly} beforeCmsAction={waitForWrites} project={model.project} assets={model.assets} onRecordsView={refreshRecords}
          onEntries={(collectionId, change) => write(backup => {
            const collections = backup.data.pages[0].frames[0].component.formaSite.collections as Collection[];
            const collection = collections.find(c => c.id === collectionId);
            if (!collection) throw new Error('La colección ya no está disponible.');
            change(collection.entries);
          })} />}
        {reviewing && route && <ReviewWorkspace siteId={siteId} initialComment={comment} editor={model.editor} project={model.project} route={route}
          complete={model.complete} onVisit={visit} save={write} temporaryComments={readOnly} />}
        {marketing && route && <MarketingWorkspace editor={model.editor} project={model.project} route={route} complete={model.complete}
          siteId={siteId} readOnly={readOnly} onVisit={visit} onRefresh={() => read(false)} navRef={marketingNavigation} />}
      </div>}
    {model && reviewing && !rolePreview && <FormaAssistant scope="sites" scopeId={siteId} role={role} context={{ surface: 'review' }} />}
  </div>;
}
