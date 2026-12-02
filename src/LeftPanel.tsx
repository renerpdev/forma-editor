import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { Editor } from 'grapesjs';
import { ChevronsDownUp, ChevronsUpDown, Droplets, Ellipsis, EyeOff, Images, MessageSquareText, Pin, PinOff, SwatchBook, Trash2, Zap } from 'lucide-react';
import { AlignLeft, AppWindow, Box, ChevronDown, ChevronRight, Component as ComponentIcon, Database, File, FormInput, GripVertical, Heading1, Image, Layers3, LayoutGrid, Library, Link, List, ListTree, Menu, Minus, PanelBottom, PanelLeftClose, PanelTop, Pencil, Plus, Quote, RectangleHorizontal, Search, Square, Table2, TextCursorInput, Type, X, type LucideIcon } from 'lucide-react';
import { containers, dragType, headingTags, readDrag, type ComponentVariant, type DragItem, type ElementNode, type Kind, type Position, type Project } from './model';
import { blocks, ElementTile } from './ElementLibrary';
import { layoutGroups, matchesLibrarySearch } from './layouts';
import { LayoutTile } from './LayoutThumbnail';
import { PagesPanel, type PagePanelActions } from './PagesPanel';
import { menuKey, type ContextPoint } from './canvasElementMenu';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { VariantName, type VariantNaming } from './VariantName';
import { observeCanvasFrame } from './canvasFrame';
import { EditorPanelResize } from './EditorPanelResize';
import './componentNavigator.css';
import { controlTip } from './controlTip';

export type LeftView = 'blocks' | 'layers' | 'pages' | 'components' | 'selectors' | 'interactions' | 'assets' | 'variables' | 'comments';

export const panelTabs: { key: LeftView; label: string; icon: LucideIcon }[] = [
  { key: 'blocks', label: 'Agregar elementos', icon: Plus },
  { key: 'pages', label: 'Páginas', icon: File },
  { key: 'layers', label: 'Navegador', icon: ListTree },
  { key: 'components', label: 'Componentes', icon: ComponentIcon },
  { key: 'variables', label: 'Variables', icon: SwatchBook },
  { key: 'selectors', label: 'Selectores de estilo', icon: Droplets },
  { key: 'interactions', label: 'Interacciones del sitio', icon: Zap },
  { key: 'assets', label: 'Recursos', icon: Images },
  { key: 'comments', label: 'Comentarios', icon: MessageSquareText },
];

const kinds: Partial<Record<Kind, LucideIcon>> = {
  body: AppWindow, header: PanelTop, nav: Menu, footer: PanelBottom, main: AppWindow, section: RectangleHorizontal, div: Box,
  p: AlignLeft, blockquote: Quote, a: Link, img: Image, span: Type, label: Type, form: FormInput,
  input: TextCursorInput, textarea: TextCursorInput, table: Table2, ul: List, li: AlignLeft, hr: Minus, collection: Database, 'collection-item': LayoutGrid, instance: ComponentIcon,
};

export function ElementIcon({ kind, size = 15 }: { kind: Kind; size?: number }) {
  const Icon = kinds[kind] ?? (headingTags.some(tag => tag === kind) ? Heading1 : Square);
  return <Icon size={size} />;
}

interface Props {
  comments: (onClose: () => void, pin: ReactNode) => ReactNode;
  interactions: ReactNode;
  selectors: ReactNode;
  assets: (onClose: () => void, pin: ReactNode) => ReactNode;
  onNewInteraction: () => void;
  view: LeftView | null;
  editor: Editor | null;
  pinned: boolean;
  onTogglePin: () => void;
  onResize: (width: number, remember?: boolean) => void;
  onDismiss: () => void;
  project: Project;
  nodes: ElementNode[];
  pageId: string;
  selected?: string;
  bodySelected: boolean;
  onView: (view: LeftView | null) => void;
  onSelect: (id: string | null) => void;
  onElementMenu: (id: string | null, point: ContextPoint, focus?: HTMLElement) => void;
  onElementKey: (event: KeyboardEvent['nativeEvent'], id: string | null) => void;
  onDrag: (item: DragItem, event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onInsert: (item: DragItem, position?: Position) => void;
  pageActions: PagePanelActions;
  onEditComponent: (id: string) => void;
  onEnterComponent?: (cid: string) => void;
  componentEdit?: {
    root: ElementNode;
    variants?: readonly ComponentVariant[];
    activeVariant?: string;
    onVariant?: (id: string) => void;
    onAddVariant?: () => void;
    naming?: VariantNaming;
    onDeleteVariant?: (id: string) => void;
  };
  utilities: readonly (MenuAction & { icon: LucideIcon; run: () => void })[];
}

export function LeftPanel(props: Props) {
  const { view, editor, pinned, project, nodes, selected, pageId, onSelect, onView, onInsert, onEditComponent, onDrag, onDragEnd } = props;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [library, setLibrary] = useState<'elements' | 'layouts'>('elements');
  const [category, setCategory] = useState('');
  const [drop, setDrop] = useState<Position | null>(null);
  const [variantMenu, setVariantMenu] = useState<{ id: string; root: string; point: ContextPoint; trigger: HTMLButtonElement }>();
  const componentEdit = props.componentEdit;
  const menuVariant = componentEdit && variantMenu?.trigger.isConnected && componentEdit.root.id === variantMenu.root
    ? componentEdit.variants?.find(variant => variant.id === variantMenu.id && variant.id !== '') : undefined;
  const rail = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const dismiss = useRef(props.onDismiss);
  dismiss.current = props.onDismiss;
  const settingsOpen = Boolean(props.pageActions.settingsPageId);
  useEffect(() => {
    if (!view || view === 'variables' || pinned) return;
    function outside(event: globalThis.MouseEvent) {
      if (event.button !== 0) return;
      const path = event.composedPath();
      if (path.some(target => target === rail.current || target === drawer.current)) return;
      const target = event.target as Element | null;
      if (target?.closest?.('#page-settings-panel, .element-menu-layer, .forma-assistant, dialog[open]')) return;
      dismiss.current();
    }
    // Let page settings handle unsaved changes before dismissing the drawer.
    const capture = !settingsOpen;
    document.addEventListener('click', outside, capture);
    const unbindFrame = editor && view !== 'comments' ? observeCanvasFrame(editor, (_frame, doc) => {
      doc.addEventListener('click', outside, true);
      return () => doc.removeEventListener('click', outside, true);
    }) : undefined;
    return () => {
      document.removeEventListener('click', outside, capture);
      unbindFrame?.();
    };
  }, [editor, pinned, settingsOpen, view]);

  const root = componentEdit?.root ?? null;
  const rootKey = root?.id ?? 'page:' + pageId;
  const branches = useMemo(() => {
    if (view !== 'layers' || !nodes.length) return [];
    const keys = [rootKey];
    function visit(children: readonly ElementNode[]) {
      for (const child of children) {
        if (child.kind === 'instance' || !child.children.length) continue;
        keys.push(child.id);
        visit(child.children);
      }
    }
    visit(nodes);
    return keys;
  }, [nodes, rootKey, view]);
  const collapseAll = branches.some(key => !collapsed.has(key));
  const treeAction = collapseAll ? 'Contraer todo el árbol' : 'Expandir todo el árbol';
  const pinButton = <button type="button" className="icon-button left-panel-pin" aria-label="Fijar panel izquierdo"
    aria-pressed={pinned} {...controlTip(pinned ? 'Desfijar panel izquierdo' : 'Fijar panel izquierdo')} onClick={props.onTogglePin}>
    {pinned ? <Pin size={15} aria-hidden="true" /> : <PinOff size={15} aria-hidden="true" />}
  </button>;
  const query = filter.trim();
  const categories = library === 'elements' ? blocks : layoutGroups.filter((group) => !category || group.name === category);
  const groups = categories.map((group) => ({
    ...group, options: group.options.filter((item) =>
      matchesLibrarySearch(query, group.name, 'keywords' in group ? group.keywords : '', item.label, item.id, 'keywords' in item ? item.keywords : '')),
  })).filter((group) => group.options.length);

  function closeDrawer() {
    rail.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus();
    onView(null);
  }
  function toggle(key: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  function toggleTree() {
    setCollapsed(previous => {
      const next = new Set(previous);
      for (const key of branches) {
        if (collapseAll) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }
  function rowContext(key: string | null, event: MouseEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const focus = event.currentTarget.querySelector<HTMLButtonElement>('.tree-select') ?? event.currentTarget;
    props.onElementMenu(key, { x: event.clientX, y: event.clientY }, focus);
  }
  function rowKey(key: string | null, event: KeyboardEvent<HTMLButtonElement>, enter?: () => void) {
    if (enter && event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) enter();
      return;
    }
    if (!menuKey(event)) { props.onElementKey(event.nativeEvent, key); return; }
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    props.onElementMenu(key, { x: box.left + 15, y: box.bottom }, event.currentTarget);
  }
  function row(node: ElementNode | null, level: number, root = false): ReactNode {
    const cid = node?.id ?? null;
    const key = cid ?? 'page:' + pageId;
    const name = node?.name ?? 'Cuerpo';
    const enterComponent = props.onEnterComponent;
    const instance = !root && node?.kind === 'instance';
    const children = root ? nodes : instance ? [] : node?.children ?? [];
    const isSelected = node ? selected === cid : props.bodySelected;
    const open = !collapsed.has(key);
    const enter = instance && enterComponent ? () => enterComponent(node.id) : undefined;
    const hidden = node !== null && Object.hasOwn(node.attrs, 'hidden');
    const description = [hidden && 'Elemento oculto.', enter && 'Instancia de componente. Pulsa Intro para editarla.']
      .filter(Boolean).join(' ');
    const componentIcon = instance || (root && !!node);
    const draggable = !root && !!node && node.kind !== 'collection-item';
    const acceptsChildren = !node || node.kind === 'collection-item' || containers.includes(node.kind);
    function destination(event: DragEvent<HTMLElement>): Position | undefined {
      if (!event.dataTransfer.types.includes(dragType)) return;
      if (root || node?.kind === 'collection-item') return acceptsChildren ? { targetId: cid, side: 'inside' } : undefined;
      const rect = event.currentTarget.getBoundingClientRect();
      const place = (event.clientY - rect.top) / rect.height;
      return { targetId: cid, side: place < .24 ? 'before' : place > .76 || !acceptsChildren ? 'after' : 'inside' };
    }
    return <div key={key} className="tree-branch" style={{ '--tree-indent': (8 + level * 11) + 'px' } as CSSProperties}>
      <div className={`tree-row${isSelected ? ' current' : ''}${drop && drop.targetId === cid ? ` drop-${drop.side}` : ''}`}
        data-component-instance={instance || undefined} data-tree-root={root || undefined}
        onContextMenu={event => rowContext(cid, event)} draggable={draggable}
        onDragStart={event => { if (node && draggable) { event.stopPropagation(); onDrag({ type: 'node', nodeId: node.id }, event); } }}
        onDragEnd={() => { setDrop(null); onDragEnd(); }}
        onDragOver={(event) => {
          const next = destination(event);
          if (!next) return;
          event.preventDefault();
          setDrop(next);
        }}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDrop(null);
        }}
        onDrop={(event) => {
          const next = destination(event);
          const item = readDrag(event.dataTransfer);
          event.preventDefault();
          if (item && next) onInsert(item, next);
          setDrop(null);
        }}>
        {children.length ? <button className="tree-toggle" type="button" onClick={() => toggle(key)}
          aria-expanded={open} aria-label={`${open ? 'Contraer' : 'Expandir'} ${name}`}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button> : <i className="tree-toggle-space" aria-hidden="true" />}
        <button type="button" className={root ? 'tree-select tree-root' : 'tree-select'} onClick={() => onSelect(cid)} aria-current={isSelected || undefined}
          onDoubleClick={enter} data-control-tip={enter ? 'Doble clic o Intro para editar el componente' : undefined}
          aria-description={description || undefined}
          aria-haspopup="menu" aria-keyshortcuts={enter ? 'Enter Shift+F10' : 'Shift+F10'} onKeyDown={event => rowKey(cid, event, enter)}>
          <span className={componentIcon ? 'component-color' : 'element-icon'}>
            {componentIcon ? <ComponentIcon size={15} aria-hidden="true" /> : node ? <ElementIcon kind={node.kind} /> : <Layers3 size={15} aria-hidden="true" />}
          </span>
          <span>{name}</span>
          {hidden && <span className="tree-visibility" data-control-tip="Elemento oculto" aria-hidden="true"><EyeOff size={13} /></span>}
          {draggable && <GripVertical className="row-grip" size={13} aria-hidden="true" />}
        </button>
      </div>
      {open && children.length > 0 && <div className="tree-children">{children.map(child => row(child, level + 1))}</div>}
    </div>;
  }

  return <>
    <aside className="rail" aria-label="Herramientas" ref={rail}>
      <div className="rail-main">
        {panelTabs.map(({ key, label, icon: Icon }) => <button key={key} className={`rail-button${view === key ? ' active' : ''}`}
          type="button" aria-label={label} data-control-tip={label} aria-expanded={view === key} aria-controls={view === key ? 'left-drawer' : undefined}
          onClick={() => onView(view === key ? null : key)}><Icon size={20} strokeWidth={1.55} /></button>)}
      </div>
      <div className="rail-utilities" role="group" aria-label="Accesos del editor">
        {props.utilities.map(({ label, icon: Icon, run, shortcut, keys, disabled, opensDialog }) => (
          <button key={label} type="button" className="rail-button" aria-label={label}
            {...controlTip(shortcut ? label + ' (' + shortcut + ')' : label)} aria-keyshortcuts={keys}
            aria-haspopup={opensDialog ? 'dialog' : undefined} disabled={disabled} onClick={run}>
            <Icon size={20} strokeWidth={1.55} aria-hidden="true" />
          </button>
        ))}
      </div>
    </aside>
    {view && view !== 'variables' && <aside ref={drawer} id="left-drawer" className="left-panel" aria-label={panelTabs.find(({ key }) => key === view)?.label}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        if (view === 'blocks' && filter) setFilter('');
        else closeDrawer();
      }}>
      {view === 'pages' ? <PagesPanel {...props.pageActions} project={project} pageId={pageId} pin={pinButton} onClose={closeDrawer} /> :
        view === 'comments' ? props.comments(closeDrawer, pinButton) : view === 'assets' ? props.assets(closeDrawer, pinButton) : <>
      <div className="panel-heading">
        <h2>{view === 'blocks' ? 'Agregar' : panelTabs.find(({ key }) => key === view)?.label}</h2>
        {view === 'layers' && <button type="button" className="icon-button" onClick={() => onView('blocks')} aria-label="Insertar bloque" data-control-tip="Insertar bloque"><Plus size={17} /></button>}
        {view === 'interactions' && <button type="button" className="icon-button" onClick={props.onNewInteraction} aria-label="Nueva interacción" {...controlTip("Nueva interacción en el elemento seleccionado")}><Plus size={17} /></button>}
        {view === 'layers' && <button type="button" className="icon-button" onClick={toggleTree} disabled={!branches.length}
          aria-label={treeAction} data-control-tip={treeAction} aria-controls="navigator-tree">
          {collapseAll ? <ChevronsDownUp size={15} aria-hidden="true" /> : <ChevronsUpDown size={15} aria-hidden="true" />}
        </button>}
        {pinButton}
        <button type="button" className="icon-button" aria-label="Cerrar panel izquierdo" {...controlTip("Cerrar panel")} onClick={closeDrawer}><PanelLeftClose size={15} /></button>
      </div>
      {view === 'blocks' && <div className="library-tools">
        <div className="panel-tabs" role="group" aria-label="Biblioteca de bloques">
          {([['elements', 'Elementos'], ['layouts', 'Layouts']] as const).map(([key, label]) =>
            <button type="button" key={key} className={key === library ? 'active' : ''} aria-pressed={key === library}
              onClick={() => { setLibrary(key); setFilter(''); setCategory(''); }}>{label}</button>)}
        </div>
        <div className="library-search"><div className="search-field"><Search size={15} />
          <input type="search" aria-label={library === 'elements' ? 'Buscar bloques' : 'Buscar layouts'} value={filter} placeholder={library === 'elements' ? 'Buscar elementos…' : 'Buscar layouts…'} onChange={(event) => setFilter(event.target.value)} />
          {filter && <button type="button" className="icon-button" aria-label="Limpiar búsqueda" onClick={() => setFilter('')}><X size={13} /></button>}
        </div></div>
        {library === 'layouts' && <label className="layout-category"><Library size={14} aria-hidden="true" />
          <select aria-label="Categoría de layouts" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Todas las secciones</option>
            {layoutGroups.map(({ name }) => <option key={name}>{name}</option>)}
          </select>
        </label>}
      </div>}
      <div className="panel-scroll" key={view === 'blocks' ? library : view}>
        {view === 'selectors' && props.selectors}
        {view === 'interactions' && props.interactions}
        {view === 'layers' && <>
          {componentEdit?.variants && <section className="navigator-variants" aria-label="Variantes">
            <header><h3>Variantes</h3>
              {componentEdit.onAddVariant && <button type="button" className="icon-button" aria-label="Añadir variante" data-control-tip="Añadir variante"
                onClick={componentEdit.onAddVariant}><Plus size={15} aria-hidden="true" /></button>}
            </header>
            {[{ id: '', name: 'Base' }, ...componentEdit.variants.filter(variant => variant.id)].map(variant =>
              <div className="navigator-variant-row" key={variant.id}>
                <VariantName className="navigator-variant" variant={variant} surface="navigator" naming={componentEdit.naming}
                  active={(componentEdit.activeVariant ?? '') === variant.id} icon={<ComponentIcon size={14} aria-hidden="true" />}
                  onActivate={componentEdit.onVariant && (() => componentEdit.onVariant?.(variant.id))} />
                {!!variant.id && (componentEdit.naming || componentEdit.onDeleteVariant) &&
                  <button type="button" className="icon-button variant-more" aria-label={'Opciones de la variante ' + variant.name}
                    data-control-tip={'Opciones de la variante ' + variant.name} aria-haspopup="menu" aria-expanded={menuVariant?.id === variant.id}
                    onClick={event => {
                      const trigger = event.currentTarget, rect = trigger.getBoundingClientRect();
                      setVariantMenu({ id: variant.id, root: componentEdit.root.id, trigger, point: { x: rect.left, y: rect.bottom } });
                    }}><Ellipsis size={14} aria-hidden="true" /></button>}
              </div>)}
          </section>}
          {componentEdit?.variants && <h3 className="navigator-structure-heading">Estructura</h3>}
          <div id="navigator-tree" className="tree navigator-tree" aria-label={componentEdit ? 'Estructura del componente' : 'Estructura de la página'} role="group">
            {row(root, 0, true)}
            {!nodes.length && !props.componentEdit && <p className="side-empty">Añade un bloque para empezar esta página.</p>}
          </div>
        </>}
        {view === 'blocks' && <div className="block-library">
          {groups.map((group) => {
            const groupKey = `${library}-${group.name}`;
            const open = Boolean(query) || !collapsed.has(groupKey);
            return <section key={groupKey} className="block-group">
              <h3><button type="button" className="group-heading" aria-expanded={open} disabled={Boolean(query)} onClick={() => toggle(groupKey)}>
                {group.name}<ChevronDown size={13} /></button></h3>
              {open && <div className={library === 'layouts' ? 'layout-grid' : 'block-grid'}>
                {group.options.map((option) => {
                  if (!('icon' in option)) {
                    const item = { type: 'layout', layoutId: option.id } as const;
                    return <LayoutTile key={option.id} template={option} onClick={() => onInsert(item)}
                      onDragStart={(event) => onDrag(item, event)} onDragEnd={onDragEnd} />;
                  }
                  const item = { type: 'block', block: option.id } as const;
                  return <ElementTile key={option.id} option={option} onInsert={() => onInsert(item)}
                    onDragStart={(event) => onDrag(item, event)} onDragEnd={onDragEnd} />;
                })}
              </div>}
            </section>;
          })}
          {!groups.length && <p className="side-empty">Sin resultados para «{filter}».</p>}
        </div>}
        {view === 'components' && <div className="side-list">
          {project.components.map((definition) => <div className="page-row" key={definition.id}>
            <button type="button" className="list-main" {...controlTip("Arrastra o inserta una instancia")} draggable
              onDragStart={(event) => onDrag({ type: 'component', componentId: definition.id }, event)} onDragEnd={onDragEnd}
              onClick={() => onInsert({ type: 'component', componentId: definition.id })}>
              <ComponentIcon className="component-color" size={17} /><span><strong>{definition.name}</strong></span>
            </button>
            <button type="button" className="icon-button" onClick={() => onEditComponent(definition.id)}
              aria-label={`Editar ${definition.name}`} {...controlTip("Editar componente principal")}><Pencil size={14} /></button>
          </div>)}
          <p className="side-empty">Selecciona un contenedor y usa «Crear componente» en el inspector para añadirlo a la biblioteca.</p>
        </div>}
      </div>
      </>}
      {pinned && <EditorPanelResize side="left" settingsOpen={settingsOpen} onResize={props.onResize} />}
    </aside>}
    {view === 'layers' && componentEdit && menuVariant && variantMenu && <ContextMenu label={'Opciones de la variante ' + menuVariant.name}
      point={variantMenu.point} frameDocument={props.pageActions.getFrameDocument()} onClose={restore => {
        if (restore !== false && variantMenu.trigger.isConnected) variantMenu.trigger.focus({ preventScroll: true });
        setVariantMenu(undefined);
      }} groups={[[
        ...(componentEdit.naming ? [{ label: 'Renombrar variante', icon: Pencil, run: () => componentEdit.naming?.start(menuVariant.id,'navigator') }] : []),
        ...(componentEdit.onDeleteVariant ? [{ label: 'Eliminar variante', icon: Trash2, danger: true, run: () => componentEdit.onDeleteVariant?.(menuVariant.id) }] : []),
      ]]} />}
  </>;
}
