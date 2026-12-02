import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Database, Ellipsis, File, FilePlus2, FileWarning, Folder, FolderOpen, FolderPlus, House, LayoutTemplate, PanelLeftClose, Plus, Search, Settings, Trash2, X, type LucideIcon } from 'lucide-react';
import { ContextMenu } from './ContextMenu';
import { menuKey, type ContextPoint } from './canvasElementMenu';
import type { Page, Project } from './model';
import { pageSearchKey, pageTree, parentPath, type PageBranch } from './pageLibrary';
import { controlTip } from './controlTip';

export interface PagePanelActions {
  settingsPageId?: string;
  getFrameDocument: () => Document | null | undefined;
  onPage: (id: string) => void;
  onEditPage: (id: string) => void;
  onDeletePage: (id: string) => void;
  onNewPage: (folder?: string, templateId?: string) => void;
  onNewFolder: () => void;
  onRemoveFolder: (path: string) => void;
  onNewTemplate: () => void;
  onNotFound: () => void;
  onCollection: (collectionId?: string) => void;
}

export function PageIcon({ page }: { page: Page }) {
  const Icon = page.kind === 'template' ? LayoutTemplate : page.kind === 'not-found' ? FileWarning : page.collectionId ? Database : page.path === '/' ? House : File;
  return <Icon size={14} aria-hidden="true" />;
}

export function PageAction({ icon: Icon, label, onClick, settingsFor, expanded }: {
  icon: LucideIcon; label: string; onClick: () => void; settingsFor?: string; expanded?: boolean;
}) {
  return <button type="button" className="icon-button page-action" aria-label={label} data-control-tip={label}
    aria-haspopup={settingsFor ? 'dialog' : undefined} aria-expanded={expanded} aria-controls={expanded ? 'page-settings-panel' : undefined}
    data-page-settings-trigger={settingsFor} onClick={onClick}>
    <Icon size={15} aria-hidden="true" />
  </button>;
}

function Group({ title, expanded, searching, toggle, action, children }: {
  title: string; expanded: boolean; searching: boolean; toggle: () => void; action?: ReactNode; children: ReactNode;
}) {
  const id = useId();
  return <section className="pages-group" aria-label={title}>
    <div className="pages-group-head"><h3><button type="button" aria-expanded={expanded} aria-controls={id}
      disabled={searching} onClick={toggle}>{title}<ChevronDown size={13} aria-hidden="true" /></button></h3>{action}</div>
    <div id={id} hidden={!expanded}>{children}</div>
  </section>;
}

function EmptyCard({ icon: Icon, title, hint, action, onClick }: {
  icon: LucideIcon; title: string; hint: string; action: string; onClick: () => void;
}) {
  return <div className="pages-empty-card"><Icon size={29} strokeWidth={1.15} aria-hidden="true" />
    <strong>{title}</strong><p>{hint}</p><button type="button" onClick={onClick}>{action}</button>
  </div>;
}

function reveal(collapsed: Set<string>, group: string, path = '/') {
  const next = new Set(collapsed);
  next.delete(group);
  for (let folder = path; folder !== '/'; folder = parentPath(folder)) next.delete(folder);
  return next.size === collapsed.size ? collapsed : next;
}

type DirectoryProps = Pick<PagePanelActions, 'onPage' | 'onNotFound' | 'settingsPageId'> & { project: Project; pageId: string };
type SidebarActions = Omit<PagePanelActions, 'onPage' | 'onNotFound' | 'settingsPageId'> & { pin: ReactNode; onClose: () => void };

export function PagesPanel({ project, pageId, onPage, onNotFound, settingsPageId, ...sidebar }: DirectoryProps & SidebarActions) {
  return <PageDirectory project={project} pageId={pageId} onPage={onPage} onNotFound={onNotFound} settingsPageId={settingsPageId} sidebar={sidebar} />;
}

export function PageDirectory({ project, pageId, onPage, onNotFound, settingsPageId, sidebar, onEditPage = sidebar?.onEditPage }: DirectoryProps & {
  sidebar?: SidebarActions; onEditPage?: PagePanelActions['onEditPage'];
}) {
  const [filter, setFilter] = useState('');
  const [menu, setMenu] = useState<{ id: string; point: ContextPoint; trigger: HTMLButtonElement }>();
  const menuPage = menu && project.pages.find(page => page.id === menu.id);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const previousFolders = useRef(project.pageFolders);
  const search = pageSearchKey(filter);
  const searching = Boolean(search);
  const tree = pageTree(project, search);
  const cmsName = (page: Page) => project.collections.find(c => c.id === page.collectionId)?.name ?? '';
  const matches = (value: string) => pageSearchKey(value).includes(search);
  const templates = project.pages.filter(p => p.kind === 'template' && matches(p.name));
  const cms = project.pages.filter(p => p.collectionId && matches(p.name + ' ' + cmsName(p) + ' ' + p.path + '{slug}/'));
  const utility = project.pages.find(p => p.kind === 'not-found');
  const showUtility = matches('404 ' + (utility?.name ?? '') + ' página no encontrada /404.html');
  const anyStatic = tree.pages.length > 0 || tree.folders.length > 0;
  const active = project.pages.find(page => page.id === pageId);
  const activeGroup = active?.kind ?? (active?.collectionId ? 'cms' : 'site');
  const activePath = active?.path ?? '/';

  useEffect(() => {
    setCollapsed(previous => reveal(previous, activeGroup, activeGroup === 'site' ? parentPath(activePath) : '/'));
  }, [pageId, activeGroup, activePath]);
  useEffect(() => {
    const latest = project.pageFolders?.at(-1);
    if (latest && !previousFolders.current?.some(folder => folder.path === latest.path)) {
      setCollapsed(previous => reveal(previous, 'site', latest.path));
    }
    previousFolders.current = project.pageFolders;
  }, [project.pageFolders]);

  function toggle(key: string) {
    setCollapsed(previous => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  const groupProps = (key: string) => ({ expanded: searching || !collapsed.has(key), searching, toggle: () => toggle(key) });
  function openMenu(id: string, trigger: HTMLButtonElement, point?: ContextPoint) {
    const box = trigger.getBoundingClientRect();
    setMenu({ id, trigger, point: point ?? { x: box.left, y: box.bottom } });
  }
  function item(page: Page) {
    const detail = page.kind === 'template' ? 'Plantilla estática' : page.path + (page.collectionId ? '{slug}/' : '');
    const expanded = menu?.id === page.id;
    return <div className={'pages-row' + (page.id === pageId ? ' selected' : '')} key={page.id}
      onContextMenu={sidebar && (event => {
        event.preventDefault();
        const trigger = event.currentTarget.querySelector<HTMLButtonElement>('.pages-target')!;
        openMenu(page.id, trigger, { x: event.clientX, y: event.clientY });
      })}>
      <button className="pages-target" type="button" aria-label={page.name} aria-current={page.id === pageId ? 'page' : undefined}
        aria-haspopup={sidebar && 'menu'} aria-expanded={sidebar && expanded} aria-keyshortcuts={sidebar && 'Shift+F10'} onKeyDown={sidebar && (event => {
          if (menuKey(event)) { event.preventDefault(); openMenu(page.id, event.currentTarget); }
        })}
        {...controlTip(page.name + ' · ' + detail)} onClick={() => onPage(page.id)}>
        <PageIcon page={page} /><span>{page.name}</span>
      </button>
      {sidebar && page.kind === 'template' && <PageAction icon={FilePlus2} label={'Crear página con ' + page.name} onClick={() => { setFilter(''); sidebar.onNewPage(undefined, page.id); }} />}
      {onEditPage && <PageAction icon={Settings} label={'Ajustes de ' + page.name} settingsFor={page.id}
        expanded={settingsPageId === page.id} onClick={() => onEditPage(page.id)} />}
      {sidebar && <button className="icon-button page-action" type="button" aria-label={'Más opciones de ' + page.name} {...controlTip("Más opciones")}
          aria-haspopup="menu" aria-expanded={expanded} onClick={event => openMenu(page.id, event.currentTarget)}>
          <Ellipsis size={15} aria-hidden="true" />
        </button>}
    </div>;
  }
  function contents(branch: PageBranch): ReactNode {
    return <>{branch.pages.map(item)}{branch.folders.map(folder => {
      const open = searching || !collapsed.has(folder.path);
      const Icon = open ? FolderOpen : Folder;
      const empty = !folder.pages.length && !folder.folders.length;
      return <div key={folder.path} className="pages-branch">
        <div className="pages-row"><button type="button" className="pages-target folder-target" {...controlTip(folder.path)} aria-expanded={open}
          aria-label={'Carpeta ' + folder.name} onClick={() => toggle(folder.path)} disabled={searching}>
          <Icon size={15} aria-hidden="true" /><span>{folder.name}</span><ChevronDown size={12} aria-hidden="true" />
        </button>
        {sidebar && <PageAction icon={Plus} label={'Nueva página en ' + folder.path} onClick={() => { setFilter(''); sidebar.onNewPage(folder.path); }} />}
        {sidebar && empty && !searching && <PageAction icon={Trash2} label={'Eliminar carpeta vacía ' + folder.path} onClick={() => sidebar.onRemoveFolder(folder.path)} />}</div>
        {open && <div className="pages-children">{empty ? <p>Carpeta vacía</p> : contents(folder)}</div>}
      </div>;
    })}</>;
  }
  const unlinked = sidebar && project.collections.find(c => !project.pages.some(p => p.collectionId === c.id));
  const noResults = searching && !anyStatic && !showUtility && !templates.length && !cms.length;
  const showEmptyGroups = !!sidebar && !searching;
  const utilityGroup = showUtility && <Group title="Páginas de utilidad" {...groupProps('not-found')}>
    {utility ? item(utility) : <div className="pages-row"><button type="button" className="pages-target pages-add-utility"
      onClick={() => { setFilter(''); onNotFound(); }}><FileWarning size={14} /><span>Crear página 404</span><Plus size={13} /></button></div>}
  </Group>;
  return <>
    {sidebar && <div className="panel-heading pages-heading"><h2>Páginas</h2>
      <PageAction label="Nueva carpeta" icon={FolderPlus} onClick={() => { setFilter(''); sidebar.onNewFolder(); }} />
      <PageAction label="Nueva página" icon={Plus} onClick={() => { setFilter(''); sidebar.onNewPage(); }} />
      {sidebar.pin}
      <PageAction label="Cerrar panel izquierdo" icon={PanelLeftClose} onClick={sidebar.onClose} />
    </div>}
    <div className="pages-search"><div className="search-field"><Search size={14} aria-hidden="true" />
      <input type="search" value={filter} aria-label="Buscar páginas y carpetas" placeholder="Buscar páginas y carpetas…"
        onChange={e => setFilter(e.target.value)} onKeyDown={e => {
          if (e.key === 'Escape' && filter) { e.preventDefault(); e.stopPropagation(); setFilter(''); }
        }} />
      {filter && <PageAction icon={X} label="Limpiar búsqueda de páginas" onClick={() => setFilter('')} />}
    </div></div>
    <div className="panel-scroll pages-scroll">
      {(!searching || anyStatic) && <Group title="Páginas del sitio" {...groupProps('site')}>{contents(tree)}</Group>}
      {sidebar && utilityGroup}
      {(showEmptyGroups || !!templates.length) && <Group title="Plantillas estáticas" {...groupProps('template')}
        action={sidebar && !!templates.length && <PageAction icon={Plus} label="Nueva plantilla" onClick={() => { setFilter(''); sidebar.onNewTemplate(); }} />}>
        {templates.length ? templates.map(item) : sidebar && <EmptyCard icon={LayoutTemplate} title="Sin plantillas" hint="Reutiliza un diseño al crear páginas."
          action="Crear plantilla" onClick={sidebar.onNewTemplate} />}
      </Group>}
      {!sidebar && utilityGroup}
      {(showEmptyGroups || !!cms.length) && <Group title="Páginas del CMS" {...groupProps('cms')}
        action={sidebar && !!cms.length && <PageAction icon={Plus} label="Nueva colección" onClick={() => sidebar.onCollection()} />}>
        {cms.length ? cms.map(item) : sidebar && <EmptyCard icon={Database} title="Sin páginas de colección"
          hint="Cada registro puede tener su propia página." action={unlinked ? 'Configurar colección' : 'Crear colección'}
          onClick={() => sidebar.onCollection(unlinked?.id)} />}
      </Group>}
      {noResults && <div className="pages-no-results"><p role="status">Sin resultados para «{filter}».</p>
        <button type="button" onClick={() => setFilter('')}>Limpiar búsqueda</button></div>}
    </div>
    {sidebar && menu && menuPage && <ContextMenu key={menu.id} label={menuPage.name} point={menu.point} frameDocument={sidebar.getFrameDocument()}
      onClose={(restore = true) => { setMenu(undefined); if (restore) menu.trigger.focus({ preventScroll: true }); }}
      groups={[[{ label: 'Abrir página', icon: File, run: () => onPage(menu.id) },
        { label: menuPage.kind === 'template' ? 'Ajustes de plantilla' : 'Ajustes de página', icon: Settings, run: () => sidebar.onEditPage(menu.id) },
        ...(menuPage.kind === 'template' ? [{ label: 'Crear página con esta plantilla', icon: FilePlus2, run: () => {
          setFilter(''); sidebar.onNewPage(undefined, menu.id);
        } }] : [])],
        [{ label: menuPage.kind === 'template' ? 'Eliminar plantilla' : 'Eliminar página', icon: Trash2, danger: true, run: () => sidebar.onDeletePage(menu.id) }]]} />}
  </>;
}
