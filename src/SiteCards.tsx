import {
  Archive, ArchiveRestore, Copy, Database, Ellipsis, ExternalLink, Folder, FolderInput, MoreHorizontal,
  PanelsTopLeft, PencilLine, Send, Settings, Share2, Trash2,
} from 'lucide-react';
import { siteRole, type SiteFolder, type SiteSummary } from './accountStore';
import { canManageContent, canManageSiteSettings, siteEditorMode } from '../shared/roles';
import { ActionItem, DashboardPopover } from './DashboardPopover';
import { displaySiteDate, siteCount, type SortField } from './siteDirectoryView';
import { publishedSiteUrl, type SiteAction } from './siteOrganizationClient';
import { preloadPublications } from './publishingStore';
import { SiteDesignPreview } from './SiteDesignPreview';
import { controlTip } from './controlTip';

const openSiteLabel = 'Abrir sitio en Forma';

function PagePlaceholder() {
  return <span className="site-wireframe" aria-hidden="true">
    <span className="wireframe-nav"><i /><i /><i /><i /></span><span className="wireframe-hero" />
    <span className="wireframe-columns"><i /><i /><i /></span>
  </span>;
}

interface SiteCardProps {
  site: SiteSummary; sort: SortField; folderName?: string; online: boolean; cloud: boolean; manage: boolean; hasTargets: boolean; hasMoveTarget: boolean;
  onOpen: () => void; onSettings: () => void; onCms: () => void; onShare: () => void; onAction: (action: SiteAction) => void;
  onPreloadEditor: () => void; onPreloadSettings: () => void;
}

export function SiteCard({ site, sort, folderName, online, cloud, manage, hasTargets, hasMoveTarget, onOpen, onSettings, onCms, onShare, onAction,
  onPreloadEditor, onPreloadSettings }: SiteCardProps) {
  const published = publishedSiteUrl(site.publishedHost);
  const role = siteRole(site, cloud);
  const canCms = canManageContent(role);
  const settings = canManageSiteSettings(role);
  const editorDescription = { design: role === 'marketer' ? 'Editor de páginas' : 'Editor de diseño', cms: 'Editor de contenido (CMS)', review: 'Vista de revisión' }[siteEditorMode(role)];
  const registered = cloud && !site.pendingCreation;
  function preloadShare() {
    if (registered && online) preloadPublications(site.id);
  }
  const canOrganize = manage && site.canDelete && !site.shared && registered;
  const dateValue = site.archivedAt ?? (sort === 'published' ? site.lastPublishedAt : sort === 'created' ? site.createdAt : site.updatedAt);
  const dateLabel = site.archivedAt ? 'Archivado el' : sort === 'published' ? 'Publicado el' : sort === 'created' ? 'Creado el' : 'Editado el';
  const date = displaySiteDate(dateValue);
  return <article className="project-tile site-tile" aria-label={site.name}>
    <div className="site-thumbnail">
      <div className="project-cover" aria-hidden="true" inert>
        <PagePlaceholder />
        <SiteDesignPreview site={site} online={online} />
        <span className="project-kind" aria-hidden="true"><PanelsTopLeft size={13} strokeWidth={1.7} /></span>
      </div>
      <button type="button" className="site-cover-open" aria-label={openSiteLabel + ' · ' + site.name}
        aria-description={editorDescription} onPointerEnter={onPreloadEditor} onFocus={onPreloadEditor} onClick={onOpen}>
        <span className="site-cover-action" aria-hidden="true">{openSiteLabel}</span>
      </button>
      {settings && <button type="button" className="site-cover-settings" aria-label={'Ajustes de ' + site.name}
        {...controlTip("Ajustes del sitio")} onPointerEnter={onPreloadSettings} onFocus={onPreloadSettings} onClick={onSettings}><Settings size={14} strokeWidth={1.8} aria-hidden="true" /></button>}
    </div>
    <div className="project-details">
      <div className="project-name-row" onPointerEnter={preloadShare}
        onFocus={event => { if (!event.currentTarget.contains(event.relatedTarget)) preloadShare(); }}>
        <button type="button" className="project-name" data-control-tip={site.name} onPointerEnter={onPreloadEditor} onFocus={onPreloadEditor} onClick={onOpen}>{site.name}</button>
        {(canCms || settings || cloud) && <DashboardPopover role="menu" triggerLabel={'Acciones de ' + site.name} panelLabel={'Acciones de ' + site.name}
          trigger={<Ellipsis size={18} aria-hidden="true" />} triggerClass="icon-button project-more" panelClass="sites-menu" width={215} alignEnd onOpen={preloadShare}>
          {dismiss => {
            const run = (fn: () => void) => () => { dismiss(); fn(); };
            return <>
              {settings && <ActionItem icon={<Settings />} onClick={run(onSettings)}>Ajustes</ActionItem>}
              {canCms && <ActionItem icon={<Database />} onClick={run(onCms)}>Abrir CMS</ActionItem>}
              {canOrganize && <>
                <div role="separator" />
                <ActionItem icon={<FolderInput />} disabled={!online || !hasMoveTarget} onClick={run(() => onAction({ kind: 'move', site }))}>Mover a carpeta</ActionItem>
                <ActionItem icon={<Copy />} disabled={!online} onClick={run(() => onAction({ kind: 'duplicate', site, id: crypto.randomUUID() }))}>Duplicar</ActionItem>
                <ActionItem icon={site.archivedAt ? <ArchiveRestore /> : <Archive />} disabled={!online}
                  onClick={run(() => onAction({ kind: site.archivedAt ? 'restore' : 'archive', site }))}>{site.archivedAt ? 'Restaurar' : 'Archivar'}</ActionItem>
              </>}
              {cloud && <>
                {(settings || canCms || canOrganize) && <div role="separator" />}
                <ActionItem icon={<Share2 />} disabled={!registered || !online} onClick={run(onShare)}>Compartir</ActionItem>
              </>}
              {canOrganize && <>
                <ActionItem icon={<Send />} disabled={!online || !hasTargets} onClick={run(() => onAction({ kind: 'transfer', site }))}>Transferir sitio</ActionItem>
                <div role="separator" />
                <ActionItem icon={<Trash2 />} danger disabled={!online} onClick={run(() => onAction({ kind: 'delete', site }))}>Eliminar</ActionItem>
              </>}
            </>;
          }}
        </DashboardPopover>}
      </div>
      <div className="project-link-line">
        {published ? <a href={published} target="_blank" rel="noopener noreferrer">Ver sitio <ExternalLink size={12} aria-hidden="true" /></a> :
          <span>{site.lastPublishedAt ? 'Publicado' : 'Sin publicar'}</span>}
        {site.shared && <span>Compartido</span>}
      </div>
      <div className="project-meta">
        {folderName && <span><Folder size={12} aria-hidden="true" />{folderName}</span>}
        {site.pendingCreation ? <span>Pendiente de sincronizar</span> : date && <time dateTime={dateValue ?? undefined}>{dateLabel} {date}</time>}
        <span>{site.pages === 1 ? '1 página' : site.pages + ' páginas'}</span>
      </div>
    </div>
  </article>;
}

interface FolderMenuProps { folder: SiteFolder; online: boolean; onAction: (action: SiteAction) => void }
export function FolderMenu({ folder, online, onAction }: FolderMenuProps) {
  return <DashboardPopover role="menu" triggerLabel={'Acciones de carpeta ' + folder.name} panelLabel={'Acciones de carpeta ' + folder.name}
    trigger={<MoreHorizontal size={18} aria-hidden="true" />} triggerClass="icon-button project-more" panelClass="sites-menu" width={205} alignEnd>
    {dismiss => <>
      <ActionItem icon={<PencilLine />} disabled={!online} onClick={() => { dismiss(); onAction({ kind: 'rename-folder', folder }); }}>Renombrar carpeta</ActionItem>
      <ActionItem icon={<Trash2 />} danger disabled={!online} onClick={() => { dismiss(); onAction({ kind: 'delete-folder', folder }); }}>Eliminar carpeta</ActionItem>
    </>}
  </DashboardPopover>;
}

export function FolderCard({ folder, count, canManage, online, onOpen, onAction }: FolderMenuProps & {
  count: number; canManage: boolean; onOpen: () => void;
}) {
  return <article className="project-tile folder-tile" aria-label={'Carpeta ' + folder.name}>
    <button type="button" className="project-cover folder-cover" aria-label={'Abrir carpeta ' + folder.name} onClick={onOpen}>
      <Folder size={66} strokeWidth={1.15} aria-hidden="true" />
    </button>
    <div className="project-details">
      <div className="project-name-row"><button type="button" data-control-tip={folder.name} className="project-name" onClick={onOpen}>{folder.name}</button>
        {canManage && <FolderMenu folder={folder} online={online} onAction={onAction} />}
      </div>
      <div className="project-link-line"><span>{siteCount(count)}</span></div>
    </div>
  </article>;
}
