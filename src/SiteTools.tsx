import {
  ArrowDownWideNarrow, ArrowUpAZ, ArrowUpWideNarrow, CalendarDays, Check, ChevronDown, Clock3, FolderPlus,
  BookOpen, Globe2, Grid2X2, LayoutTemplate, List, Plus, Search, Shapes, Sparkles, Upload, UserRoundPlus, X,
} from 'lucide-react';
import { ActionItem, DashboardPopover } from './DashboardPopover';
import { sortLabels, type SitesScope, type SortField } from './siteDirectoryView';
import { controlTip } from './controlTip';

const sortIcons = { created: CalendarDays, name: ArrowUpAZ, type: Shapes, updated: Clock3, published: Globe2 };
const compactSortLabels = { created: 'Creación', name: 'Alfabético', type: 'Tipo', updated: 'Edición', published: 'Publicación' };
const scopeLabels = { active: 'Sitios activos', own: 'Del espacio', shared: 'Compartidos conmigo', archived: 'Archivados' };

export function ScopeMenu({ scope, personal, onChange }: { scope: SitesScope; personal: boolean; onChange: (scope: SitesScope) => void }) {
  const scopes: SitesScope[] = personal ? ['active', 'own', 'shared', 'archived'] : ['active', 'archived'];
  return <DashboardPopover role="menu" triggerLabel="Mostrar sitios" panelLabel="Mostrar sitios" trigger={<ChevronDown size={15} />}
    triggerClass="sites-scope-trigger icon-button" panelClass="sites-menu" width={195}>
    {dismiss => scopes.map(value => <button type="button" role="menuitemradio" key={value} aria-checked={scope === value}
      className="site-menu-item" onClick={() => { dismiss(); onChange(value); }}>
      {scopeLabels[value]}{scope === value && <Check className="sites-check" />}
    </button>)}
  </DashboardPopover>;
}

interface ToolsProps {
  sort: SortField; ascending: boolean; layout: 'grid' | 'list'; query: string;
  onSort: (sort: SortField) => void; onDirection: (ascending: boolean) => void; onLayout: (layout: 'grid' | 'list') => void;
  onSearch: (query: string) => void; canCreate: boolean; cloud: boolean; online: boolean; aiAvailable: boolean;
  onNewSite: () => void; onNewFolder: () => void; onInvite: () => void; onFile: () => void;
  onNewWithAi: () => void;
  onOpenSkills?: () => void;
  onTemplate: () => void;
  onPreloadTemplates: () => void;
}

export function SiteTools(props: ToolsProps) {
  const { sort, ascending, layout, query, onSort, onDirection, onLayout, onSearch } = props;
  const SortIcon = sortIcons[sort];
  return <div className="project-toolbar" role="group" aria-label="Herramientas de sitios">
    <div className="site-search project-search">
      <Search size={16} aria-hidden="true" />
      <input type="search" value={query} aria-label="Buscar sitios" placeholder="Buscar sitios y carpetas…"
        onChange={e => onSearch(e.target.value)} />
      {query && <button className="icon-button" type="button" aria-label="Limpiar búsqueda" onClick={() => onSearch('')}><X size={14} /></button>}
    </div>
    <DashboardPopover role="menu" triggerLabel={'Ordenar sitios, ' + sortLabels[sort]} panelLabel="Ordenar sitios"
      trigger={<><SortIcon size={15} aria-hidden="true" /><span className="project-sort-long">{sortLabels[sort]}</span>
        <span className="project-sort-short">{compactSortLabels[sort]}</span></>}
      triggerClass="button secondary project-sort forma-select-trigger" panelClass="sites-menu" width={215}>
      {dismiss => <>
        <div role="group" aria-label="Ordenar por">
          <p className="site-menu-label">Ordenar por</p>
          {(Object.keys(sortLabels) as SortField[]).map(field => {
            const Icon = sortIcons[field];
            return <button key={field} type="button" role="menuitemradio" aria-checked={field === sort} className="site-menu-item"
              onClick={() => { dismiss(); onSort(field); }}><Icon />{sortLabels[field]}{field === sort && <Check className="sites-check" />}</button>;
          })}
        </div>
        <div role="separator" />
        <div role="group" aria-label="Orden"><p className="site-menu-label">Orden</p>
          {[false, true].map(asc => {
            const Icon = asc ? ArrowUpWideNarrow : ArrowDownWideNarrow;
            const directionLabel = sort === 'name' ? (asc ? 'A–Z' : 'Z–A') : sort === 'type' ?
              (asc ? 'Ascendente' : 'Descendente') : (asc ? 'Más antiguos primero' : 'Más recientes primero');
            return <button key={String(asc)} type="button" role="menuitemradio" aria-checked={asc === ascending} className="site-menu-item"
              onClick={() => { dismiss(); onDirection(asc); }}><Icon />{directionLabel}{asc === ascending && <Check className="sites-check" />}</button>;
          })}
        </div>
      </>}
    </DashboardPopover>
    <div className="project-layout" role="group" aria-label="Vista de sitios">
      <button type="button" className="icon-button" aria-label="Ver tarjetas" data-control-tip="Ver tarjetas" aria-pressed={layout === 'grid'} onClick={() => onLayout('grid')}><Grid2X2 size={16} /></button>
      <button type="button" className="icon-button" aria-label="Ver lista" data-control-tip="Ver lista" aria-pressed={layout === 'list'} onClick={() => onLayout('list')}><List size={17} /></button>
    </div>
    {props.canCreate && <>
      {props.cloud && <>
        <button type="button" className="button secondary project-create-folder" aria-label="Crear carpeta" data-control-tip="Crear carpeta"
          onClick={props.onNewFolder} disabled={!props.online}><FolderPlus size={17} /></button>
        <button type="button" className="button secondary project-invite" aria-label="Invitar" aria-haspopup="dialog" {...controlTip("Invitar al espacio")}
          onClick={props.onInvite} disabled={!props.online}><UserRoundPlus size={15} /><span>Invitar</span></button>
      </>}
      <div className="project-new">
        <button type="button" className="button primary project-new-main" onClick={props.onNewSite}><Plus size={15} />Nuevo sitio</button>
        <DashboardPopover role="menu" triggerLabel="Más opciones de nuevo sitio" panelLabel="Opciones de nuevo sitio"
          trigger={<ChevronDown size={14} />} triggerClass="button primary project-new-more" panelClass="sites-menu" width={235} alignEnd onOpen={props.onPreloadTemplates}>
          {dismiss => <>
            <ActionItem icon={<Plus />} onClick={() => { dismiss(); props.onNewSite(); }}>Empezar de cero</ActionItem>
            <ActionItem icon={<LayoutTemplate />} onClick={() => { dismiss(); props.onTemplate(); }}>Usar una plantilla</ActionItem>
            {props.cloud && <>
              <ActionItem icon={<Sparkles />} disabled={!props.online || !props.aiAvailable}
                description={!props.online ? 'Conéctate para generar un sitio.' : !props.aiAvailable ? 'La IA aún no está disponible en Forma.' : undefined}
                onClick={() => { dismiss(); props.onNewWithAi(); }}>Generar con IA</ActionItem>
              {props.onOpenSkills && <ActionItem icon={<BookOpen />} disabled={!props.online}
                onClick={() => { dismiss(); props.onOpenSkills?.(); }}>Biblioteca de skills</ActionItem>}
              <div role="separator" />
              <ActionItem icon={<Upload />} onClick={() => { dismiss(); props.onFile(); }}>Importar respaldo de Forma</ActionItem>
            </>}
          </>}
        </DashboardPopover>
      </div>
    </>}
  </div>;
}
