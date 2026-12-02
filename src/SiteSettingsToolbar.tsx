import { useState } from 'react';
import { Archive, ArchiveRestore, ArrowUpRight, Copy, FolderInput, Send } from 'lucide-react';
import { canPublish } from '../shared/roles';
import { siteRole, type AccountWorkspace, type SiteSummary, type WorkspaceSummary } from './accountStore';
import { cloudUser, refreshWorkspace } from './cloudClient';
import { PublishControls } from './PublishControls';
import { SiteActionDialog } from './SiteActionDialog';
import { organizeSite, publishedSiteUrl, waitForSiteCopy, type ActionValues, type SiteAction } from './siteOrganizationClient';
import { SettingsSkeleton } from './SettingsSkeleton';

interface Props {
  siteId: string; site?: SiteSummary; name: string; workspace?: AccountWorkspace; workspaces: WorkspaceSummary[];
  busy: boolean; pendingChanges: boolean; readable: boolean; onBusyChange: (busy: boolean) => void;
  onDashboard: () => void; onEditor: () => void; onUpdated: () => void;
}

export function SiteSettingsToolbar({ siteId, site, name, workspace, workspaces, busy, pendingChanges, readable,
  onBusyChange, onDashboard, onEditor, onUpdated }: Props) {
  const [action, setAction] = useState<Exclude<SiteAction, { kind: 'new-site' }>>();
  const [notice, setNotice] = useState('');
  const cloud = Boolean(cloudUser());
  const ready = Boolean(site && workspace);
  const manage = cloud && workspace?.role === 'admin' && site?.canDelete && !site.shared && !site.pendingCreation;
  const targets = workspaces.filter(space => space.role === 'admin' && space.id !== workspace?.id && !space.archivedAt);
  const publicUrl = publishedSiteUrl(site?.publishedHost);
  function begin(next: typeof action) {
    setNotice('');
    if (pendingChanges) { setNotice('Guarda o descarta los cambios de ajustes para continuar.'); return; }
    setAction(next);
  }
  async function confirm(values: ActionValues, signal: AbortSignal) {
    if (!action || !manage || !site || !workspace) return;
    onBusyChange(true);
    try {
      const result = await organizeSite(workspace.id, action, values, signal);
      if (action.kind === 'duplicate' && result.pending) {
        await waitForSiteCopy({ siteId: site.id, id: action.id, name: values.name, workspaceId: workspace.id }, signal);
      }
      await refreshWorkspace(workspace.id);
      if (action.kind === 'transfer') await refreshWorkspace(values.target);
      if (signal.aborted) return;
      setAction(undefined);
      if (action.kind === 'duplicate') setNotice('Copia creada.');
      if (action.kind === 'move') setNotice('Sitio movido.');
      onUpdated();
    } finally { onBusyChange(false); }
    if (action.kind === 'transfer' || action.kind === 'archive' || action.kind === 'restore') onDashboard();
  }
  const editorButton = <button type="button" className="button site-open-editor" disabled={busy || !ready} onClick={onEditor}>Abrir diseño <ArrowUpRight size={14} /></button>;
  return <>
    <header className="site-settings-toolbar">
      <h1 aria-label={name ? undefined : 'Ajustes del sitio'}>{publicUrl ? <a href={publicUrl} target="_blank" rel="noopener noreferrer" aria-label={name+' · Abrir sitio publicado'}>
        {name}<ArrowUpRight size={14} />
      </a> : name || <SettingsSkeleton width="16ch" />}</h1>
      <div className="site-settings-tools" role="group" aria-label="Herramientas del sitio">
        {cloud && (manage || !ready) && <div className="site-settings-icons">
          <button type="button" className="icon-button" aria-label="Transferir sitio" data-control-tip="Transferir sitio"
            disabled={!manage || busy || !targets.length} onClick={() => site && begin({ kind:'transfer', site })}><Send size={15} /></button>
          <button type="button" className="icon-button" aria-label={site?.archivedAt ? 'Restaurar sitio archivado' : 'Archivar sitio'}
            data-control-tip={site?.archivedAt ? 'Restaurar sitio archivado' : 'Archivar sitio'} disabled={!manage || busy}
            onClick={() => site && begin({kind: site.archivedAt ? 'restore' : 'archive', site})}>
            {site?.archivedAt ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          </button>
          <button type="button" className="icon-button" aria-label="Duplicar sitio" data-control-tip="Duplicar sitio" disabled={!manage || busy}
            onClick={() => site && begin({kind:'duplicate', site, id:crypto.randomUUID()})}><Copy size={15} /></button>
          <button type="button" className="icon-button" aria-label="Mover a carpeta" data-control-tip="Mover a carpeta"
            disabled={!manage || busy || (!workspace?.folders?.length && !site?.folderId)}
            onClick={() => site && begin({kind:'move', site})}><FolderInput size={15} /></button>
        </div>}
        {cloud ? <PublishControls siteId={siteId} siteName={name}
          disabled={busy || !ready} canPublish={!!site && readable && canPublish(siteRole(site, cloud))} onBusy={onBusyChange}
          beforePublish={async () => { if (pendingChanges) throw new Error('Guarda los cambios de ajustes antes de publicar.'); }}>
          {editorButton}
        </PublishControls> : editorButton}
      </div>
    </header>
    {notice && <p role="status" className="site-toolbar-notice">{notice}</p>}
    {action && manage && workspace && <SiteActionDialog action={action} workspace={workspace} targets={targets}
      onClose={() => setAction(undefined)} onConfirm={confirm} />}
  </>;
}
