import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, FilePlus2, LayoutTemplate, PanelTopClose, PanelTopOpen, Plus, Settings } from 'lucide-react';
import type { Page, Project } from './model';
import { isStaticPage } from './pageLibrary';
import { PageAction, PageDirectory, PageIcon, type PagePanelActions } from './PagesPanel';
import { controlTip } from './controlTip';

type SwitcherActions = Pick<PagePanelActions, 'getFrameDocument' | 'onPage' | 'onEditPage' | 'onNewPage' | 'onNewTemplate' | 'onNotFound' | 'settingsPageId'>;

function focusDirectory(panel: HTMLElement | null) {
  const target = panel?.querySelector<HTMLElement>('.page-switcher-directory:not([hidden]) input[type=search], .page-switcher-footer');
  target?.focus({ preventScroll: true });
}

export function PageSwitcher({ project, page, disabled, actions }: { project: Project; page: Page; disabled: boolean; actions: SwitcherActions }) {
  const [view, setView] = useState<'closed' | 'pages' | 'add'>('closed');
  const [showAll, setShowAll] = useState(true);
  const open = view !== 'closed';
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const frameDocument = open ? actions.getFrameDocument() : null;

  useLayoutEffect(() => {
    const button = trigger.current;
    const popup = panel.current;
    if (!open || !button || !popup) return;
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const margin = 6;
      const top = anchor.bottom + 4;
      const left = anchor.left + (anchor.width - popup.offsetWidth) / 2;
      popup.style.top = top + 'px';
      popup.style.left = Math.max(margin, Math.min(left, window.innerWidth - popup.offsetWidth - margin)) + 'px';
      popup.style.setProperty('--switcher-room', Math.max(0, window.innerHeight - top - margin) + 'px');
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(button);
    const header = button.closest('header');
    if (header) observer.observe(header);
    window.addEventListener('resize', place);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); };
  }, [open, project.name, page.name]);

  useLayoutEffect(() => {
    if (open) focusDirectory(panel.current);
  }, [open, showAll]);

  useEffect(() => {
    if (!open) return;
    const dismiss = () => setView('closed');
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) dismiss();
    };
    document.addEventListener('pointerdown', outside, true);
    frameDocument?.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      frameDocument?.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', dismiss);
    };
  }, [open, frameDocument]);

  function close() {
    setView('closed');
    trigger.current?.focus({ preventScroll: true });
  }
  function run(action: () => void) {
    close();
    action();
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' && event.target === trigger.current) {
      event.preventDefault();
      setView('pages');
      if (open) focusDirectory(panel.current);
      return;
    }
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (view === 'add') { setView('pages'); add.current?.focus(); }
      else close();
      return;
    }
    const target = event.target as HTMLElement;
    const search = target instanceof HTMLInputElement;
    if (!search && !target.matches('.pages-target')) return;
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.pages-target:not(:disabled)'))
      .filter(button => !button.closest('[hidden]'));
    if (event.key === 'Enter') {
      if (search && target.value.trim()) {
        event.preventDefault();
        rows.find(button => !button.matches('.folder-target, .pages-add-utility'))?.click();
      }
    } else if (rows.length) {
      event.preventDefault();
      const index = rows.findIndex(button => button === target);
      const next = event.key === 'ArrowDown' ? index + 1 : (index <= 0 ? rows.length : index) - 1;
      rows[next % rows.length].focus();
    }
  }

  const ListIcon = showAll ? PanelTopClose : PanelTopOpen;
  return <div className="page-switcher" ref={root} onKeyDown={navigate} onBlur={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setView('closed');
  }}>
    <button type="button" className="page-switcher-trigger" ref={trigger} disabled={disabled}
      aria-label={'Página actual, ' + page.name} {...controlTip("Cambiar de página")} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
      onClick={() => setView(open ? 'closed' : 'pages')}>
      <PageIcon page={page} /><span>{page.name}</span><ChevronDown size={12} aria-hidden="true" />
    </button>
    {open && <div ref={panel} id={panelId} className="page-switcher-panel" role="dialog" aria-label="Selector de páginas">
      <div className="page-switcher-heading"><strong>Página actual</strong>
        <button type="button" ref={add} className="icon-button" aria-label="Agregar página o plantilla" data-control-tip="Agregar página o plantilla"
          aria-expanded={view === 'add'} aria-controls={view === 'add' ? panelId + '-add' : undefined} onClick={() => setView(view === 'add' ? 'pages' : 'add')}>
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      {view === 'add' && <div id={panelId + '-add'} className="page-switcher-add" role="group" aria-label="Crear">
        <button type="button" onClick={() => run(() => actions.onNewPage())}><FilePlus2 size={14} aria-hidden="true" />Nueva página</button>
        <button type="button" onClick={() => run(actions.onNewTemplate)}><LayoutTemplate size={14} aria-hidden="true" />Nueva plantilla</button>
      </div>}
      <div className="page-switcher-current"><PageIcon page={page} /><span data-control-tip={page.name}>{page.name}</span>
        {page.kind === 'template' && <PageAction icon={Plus} label={'Crear página con ' + page.name} onClick={() => run(() => actions.onNewPage(undefined, page.id))} />}
        {isStaticPage(page) && <PageAction icon={Plus} label={'Crear plantilla con ' + page.name} onClick={() => run(actions.onNewTemplate)} />}
        <PageAction icon={Settings} label={'Ajustes de la página actual, ' + page.name} settingsFor={page.id}
          expanded={actions.settingsPageId === page.id} onClick={() => run(() => actions.onEditPage(page.id))} />
      </div>
      <div id={panelId + '-list'} className="page-switcher-directory" hidden={!showAll}>
        <PageDirectory project={project} pageId={page.id} settingsPageId={actions.settingsPageId} onPage={id => {
          close();
          if (id !== page.id) actions.onPage(id);
        }} onEditPage={id => run(() => actions.onEditPage(id))} onNotFound={() => run(actions.onNotFound)} />
      </div>
      <button type="button" className="page-switcher-footer" aria-expanded={showAll} aria-controls={panelId + '-list'}
        onClick={() => setShowAll(value => !value)}>
        <ListIcon size={14} aria-hidden="true" />{showAll ? 'Ocultar todas las páginas' : 'Mostrar todas las páginas'}
      </button>
    </div>}
  </div>;
}
