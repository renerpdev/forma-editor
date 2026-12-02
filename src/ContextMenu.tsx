import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ContextPoint } from './canvasElementMenu';

export interface MenuAction {
  label: string;
  description?: string;
  icon?: LucideIcon;
  disabled?: boolean;
  danger?: boolean;
  shortcut?: string;
  keys?: string;
  run?: () => void;
  submenu?: MenuAction[][];
  opensDialog?: boolean;
}
type MenuAnchor = ContextPoint | HTMLButtonElement;

function focusFirstItem(menu: HTMLElement | null) {
  const first = menu?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
  (first ?? menu)?.focus({ preventScroll: true });
}

export function ContextMenu({ label, point, groups, frameDocument, opener, id, showHeading, onClose }: {
  label: string;
  point: ContextPoint;
  groups: MenuAction[][];
  frameDocument?: Document | null;
  opener?: HTMLElement | null;
  id?: string;
  showHeading?: boolean;
  onClose: (restoreFocus?: boolean) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (event: Event) => {
      if (!layer.current?.contains(event.target as Node) && !opener?.contains(event.target as Node)) onClose(false);
    };
    const resize = () => onClose();
    document.addEventListener('pointerdown', outside, true);
    frameDocument?.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      frameDocument?.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', resize);
    };
  }, [frameDocument, opener, onClose]);

  return createPortal(<div ref={layer} className="element-menu-layer" onContextMenu={event => event.preventDefault()}>
    <MenuPanel id={id} label={label} groups={groups} anchor={point} showHeading={showHeading} onClose={onClose} />
  </div>, document.body);
}

function MenuPanel({ id, label, groups, anchor, autoFocus = true, showHeading = true, onClose, onBack }: {
  id?: string;
  label: string;
  groups: MenuAction[][];
  anchor: MenuAnchor;
  autoFocus?: boolean;
  showHeading?: boolean;
  onClose: (restoreFocus?: boolean) => void;
  onBack?: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const submenuId = useId();
  const hoverTimer = useRef<number>(undefined);
  const hoveredRow = useRef<HTMLButtonElement | null>(null);
  const wheelPoint = useRef<ContextPoint | null>(null);
  const [active, setActive] = useState('');
  const [submenu, setSubmenu] = useState<{ group: number; item: number; button: HTMLButtonElement; autoFocus: boolean }>();
  const sections = groups.filter(group => group.length);
  const branch = submenu && sections[submenu.group]?.[submenu.item];
  const menuRows = () => Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);

  useLayoutEffect(() => {
    const menu = panel.current;
    if (!menu) return;
    const place = () => {
      const margin = 6;
      const { width, height } = menu.getBoundingClientRect();
      let left: number;
      let top: number;
      if (anchor instanceof HTMLElement) {
        const row = anchor.getBoundingClientRect();
        const parent = anchor.closest<HTMLElement>('[role="menu"]');
        const bounds = parent?.getBoundingClientRect() ?? row;
        const roomRight = window.innerWidth - margin - bounds.right;
        const roomLeft = bounds.left - margin;
        const opensRight = roomRight >= width && roomLeft >= width ? parent?.dataset.side !== 'left' : roomRight >= roomLeft;
        menu.dataset.side = opensRight ? 'right' : 'left';
        left = opensRight ? bounds.right : bounds.left - width;
        top = row.top;
      } else {
        left = anchor.x;
        top = anchor.y;
      }
      menu.style.left = Math.max(margin, Math.min(left, window.innerWidth - margin - width)) + 'px';
      menu.style.top = Math.max(margin, Math.min(top, window.innerHeight - margin - height)) + 'px';
    };
    place();
    if (anchor instanceof HTMLElement) {
      // The panels are siblings so a scroll in any ancestor menu can move this trigger.
      const layer = menu.parentElement;
      layer?.addEventListener('scroll', place, true);
      return () => layer?.removeEventListener('scroll', place, true);
    }
  }, [anchor]);

  useLayoutEffect(() => {
    if (autoFocus) focusFirstItem(panel.current);
  }, [anchor, autoFocus]);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  function dismissSubmenu() {
    cancelHover();
    submenu?.button.focus({ preventScroll: true });
    setSubmenu(undefined);
  }
  function cancelHover() {
    window.clearTimeout(hoverTimer.current);
    hoveredRow.current = null;
  }
  function openBranch(group: number, item: number, button: HTMLButtonElement, enter: boolean) {
    if (submenu?.button === button) {
      if (enter) focusFirstItem(document.getElementById(submenuId));
    } else setSubmenu({ group, item, button, autoFocus: enter });
  }
  // Scrolling can fire pointerenter as rows slide beneath a stationary pointer.
  function hover(event: PointerEvent<HTMLButtonElement>, action: MenuAction, group: number, item: number) {
    const button = event.currentTarget;
    if (event.pointerType === 'touch' || action.disabled || hoveredRow.current === button) return;
    if (wheelPoint.current?.x === event.clientX && wheelPoint.current.y === event.clientY) return;
    wheelPoint.current = null;
    cancelHover();
    hoveredRow.current = button;
    const followPointer = () => {
      button.focus({ preventScroll: true });
      if (action.submenu) openBranch(group, item, button, false);
      else setSubmenu(undefined);
    };
    // Allow a diagonal crossing over a neighboring row on the way into an open submenu.
    if (submenu && submenu.button !== button) hoverTimer.current = window.setTimeout(followPointer, 150);
    else followPointer();
  }
  function activate(action: MenuAction, group: number, item: number, button: HTMLButtonElement) {
    cancelHover();
    if (action.submenu) {
      openBranch(group, item, button, true);
      return;
    }
    onClose();
    action.run?.();
  }
  function keydown(event: KeyboardEvent<HTMLDivElement>) {
    cancelHover();
    const rows = menuRows();
    const current = event.target as HTMLButtonElement;
    const index = rows.indexOf(current);
    const { key } = event;
    if (key === 'Escape' || key === 'ArrowLeft' && onBack || key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      if (onBack && key !== 'Tab') onBack();
      else onClose();
      return;
    }
    if (key === 'ArrowRight' && current.getAttribute('aria-haspopup') === 'menu') {
      event.preventDefault();
      current.click();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key) || !rows.length) return;
    event.preventDefault();
    const next = key === 'Home' ? 0 : key === 'End' ? rows.length - 1
      : (index + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    setSubmenu(undefined);
    rows[next].focus();
  }
  return <>
    <div ref={panel} id={id} role="menu" aria-label={label} tabIndex={-1}
      className={'element-context-menu' + (onBack ? ' element-submenu' : '')}
      onKeyDown={keydown} onWheel={event => {
        cancelHover();
        wheelPoint.current = { x: event.clientX, y: event.clientY };
      }}>
      {showHeading && !onBack && <div className="element-menu-heading" data-control-tip={label}>{label}</div>}
      {sections.map((group, g) => <div key={g} className="element-menu-group" role="group">
        {g > 0 && <div className="element-menu-divider" role="separator" />}
        {group.map((action, index) => {
          const Icon = action.icon;
          const key = g + '-' + index;
          const open = submenu?.group === g && submenu.item === index;
          return <button key={key} type="button" role="menuitem" tabIndex={active === key ? 0 : -1} className={action.danger ? 'danger' : undefined}
            data-menu-tip={action.description} aria-description={action.description} disabled={action.disabled}
            aria-keyshortcuts={action.keys} aria-haspopup={action.submenu ? 'menu' : action.opensDialog ? 'dialog' : undefined} aria-expanded={action.submenu ? open : undefined}
            aria-controls={open ? submenuId : undefined} onFocus={() => setActive(key)}
            onPointerMove={event => hover(event, action, g, index)} onPointerLeave={cancelHover}
            onClick={event => activate(action, g, index, event.currentTarget)}>
            {Icon && <Icon className="element-menu-icon" size={14} strokeWidth={1.7} aria-hidden="true" />}
            <span>{action.label}</span>
            {action.shortcut && <kbd aria-hidden="true">{action.shortcut}</kbd>}
            {action.submenu && <ChevronRight size={13} aria-hidden="true" />}
          </button>;
        })}
      </div>)}
    </div>
    {submenu && branch?.submenu && <MenuPanel key={submenu.group + '-' + submenu.item} id={submenuId}
      label={branch.label} groups={branch.submenu} anchor={submenu.button} autoFocus={submenu.autoFocus} onClose={onClose} onBack={dismissSubmenu} />}
  </>;
}
