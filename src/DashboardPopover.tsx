import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

export function ActionItem({ children, icon, onClick, disabled, danger, description }: {
  children: ReactNode; icon?: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean; description?: string;
}) {
  return <button type="button" role="menuitem" className={'site-menu-item' + (danger ? ' danger' : '')}
    disabled={disabled} data-menu-tip={description} aria-description={description} onClick={onClick}>{icon}{children}</button>;
}

interface Props {
  trigger: ReactNode;
  triggerLabel: string;
  description?: string;
  triggerClass: string;
  panelClass: string;
  panelLabel: string;
  role: 'dialog' | 'menu';
  alignEnd?: boolean;
  width?: number;
  maxHeight?: number;
  formControls?: boolean;
  focusChecked?: boolean;
  frameDocument?: Document;
  positionKey?: string;
  onOpen?: () => void;
  children: (dismiss: () => void) => ReactNode;
}

export function positionPopover(anchor: HTMLElement, panel: HTMLElement, alignEnd: boolean | 'center' = false, width?: number,
  maxHeight = 400, preferAbove = false, besideMenu?: HTMLElement | null) {
  const rect = anchor.getBoundingClientRect();
  const viewport = window.visualViewport;
  const edge = 6;
  const gap = 3;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const viewWidth = viewport?.width ?? window.innerWidth;
  const viewHeight = viewport?.height ?? window.innerHeight;
  if (alignEnd === 'center') {
    const bounds = new DOMRect(left, top, viewWidth, viewHeight);
    if (besideMenu) positionBesideMenu(panel, rect, besideMenu.getBoundingClientRect(), bounds);
    else positionVerticalTooltip(panel, rect, bounds, width ?? 238, maxHeight, preferAbove);
    return;
  }
  const panelWidth = Math.min(width ?? rect.width, viewWidth - 2 * edge);
  const x = alignEnd ? rect.right - panelWidth : rect.left;
  const below = Math.max(0, top + viewHeight - rect.bottom - gap - edge);
  const above = Math.max(0, rect.top - top - gap - edge);
  const needed = Math.min(maxHeight, panel.scrollHeight || 180);
  const opensUp = (preferAbove && above >= needed) || (below < needed && above > below);

  panel.style.width = panelWidth + 'px';
  const panelLeft = Math.max(left + edge, Math.min(x, left + viewWidth - panelWidth - edge));
  panel.style.left = panelLeft + 'px';
  panel.style.maxHeight = Math.min(maxHeight, opensUp ? above : below) + 'px';
  panel.style.top = opensUp ? 'auto' : rect.bottom + gap + 'px';
  panel.style.bottom = opensUp ? window.innerHeight - rect.top + gap + 'px' : 'auto';
}

function positionVerticalTooltip(panel: HTMLElement, item: DOMRect, viewport: DOMRect, maxWidth: number, maxHeight: number, preferAbove: boolean) {
  const margin = 6;
  const gap = 8;
  const left = Math.max(viewport.left, item.left);
  const right = Math.min(viewport.right, item.right);
  const above = item.top - viewport.top - margin - gap;
  const below = viewport.bottom - item.bottom - margin - gap;
  if (right <= left || item.bottom <= viewport.top || item.top >= viewport.bottom || Math.max(above, below) < 24) {
    delete panel.dataset.side;
    return;
  }

  panel.style.setProperty('--tooltip-width', Math.min(maxWidth, viewport.width - 2 * margin) + 'px');
  const needed = Math.min(maxHeight, (panel.firstElementChild?.scrollHeight ?? panel.scrollHeight) + 2);
  const opensUp = (preferAbove && above >= needed) || (below < needed && above > below);
  const availableHeight = Math.min(maxHeight, opensUp ? above : below);
  panel.style.setProperty('--tooltip-content-height', availableHeight - 2 + 'px');
  const { width, height } = panel.getBoundingClientRect();
  const center = (left + right) / 2;
  const panelLeft = Math.max(viewport.left + margin, Math.min(center - width / 2, viewport.right - margin - width));
  panel.style.left = panelLeft + 'px';
  panel.style.top = (opensUp ? item.top - gap - height : item.bottom + gap) + 'px';
  panel.style.setProperty('--tooltip-arrow', Math.max(9, Math.min(width - 9, center - panelLeft)) + 'px');
  panel.dataset.side = opensUp ? 'above' : 'below';
}

function positionBesideMenu(panel: HTMLElement, item: DOMRect, menu: DOMRect, viewport: DOMRect) {
  const margin = 6;
  const gap = 9;
  const maxWidth = 238;
  const before = menu.left - viewport.left - margin - gap;
  const after = viewport.right - menu.right - margin - gap;
  const opensLeft = before >= maxWidth || before >= after;
  const availableWidth = opensLeft ? before : after;
  const itemTop = Math.max(viewport.top, menu.top, item.top);
  const itemBottom = Math.min(viewport.bottom, menu.bottom, item.bottom);
  if (availableWidth < 120 || itemBottom <= itemTop) {
    delete panel.dataset.side;
    return;
  }

  panel.style.removeProperty('--tooltip-content-height');
  panel.style.setProperty('--tooltip-width', Math.min(maxWidth, availableWidth) + 'px');
  const { width, height } = panel.getBoundingClientRect();
  if (height > viewport.height - 2 * margin) {
    delete panel.dataset.side;
    return;
  }
  const center = (itemTop + itemBottom) / 2;
  const panelTop = Math.max(viewport.top + margin, Math.min(center - height / 2, viewport.bottom - margin - height));
  panel.style.left = (opensLeft ? menu.left - gap - width : menu.right + gap) + 'px';
  panel.style.top = panelTop + 'px';
  panel.style.setProperty('--tooltip-arrow', Math.max(9, Math.min(height - 9, center - panelTop)) + 'px');
  panel.dataset.side = opensLeft ? 'left' : 'right';
}

export function usePopoverPosition(open: boolean, target: RefObject<HTMLElement | null> | HTMLElement | undefined,
  panel: RefObject<HTMLDivElement | null>, alignEnd: boolean | 'center' = false, width?: number, maxHeight = 400,
  positionKey?: string, preferAbove = false, besideMenu?: HTMLElement | null) {
  useLayoutEffect(() => {
    const anchor = target && ('current' in target ? target.current : target);
    const popup = panel.current;
    if (!open || !anchor || !popup) return;
    const position = () => positionPopover(anchor, popup, alignEnd, width, maxHeight, preferAbove, besideMenu);
    position();
    const observer = new ResizeObserver(position);
    observer.observe(anchor);
    observer.observe(popup);
    if (besideMenu) observer.observe(besideMenu);
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
    };
  }, [open, target, panel, alignEnd, width, maxHeight, positionKey, preferAbove, besideMenu]);
}

export function DashboardPopover({ trigger, triggerLabel, description, triggerClass, panelClass, panelLabel, role, alignEnd = false, width, maxHeight, formControls, focusChecked, frameDocument, positionKey, onOpen, children }: Props) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  usePopoverPosition(open, button, panel, alignEnd, width, maxHeight, positionKey);
  useLayoutEffect(() => {
    if (!open) return;
    const checked = focusChecked && panel.current?.querySelector<HTMLElement>('button[aria-checked="true"]:not(:disabled)');
    const first = checked || panel.current?.querySelector<HTMLElement>(formControls ? 'input:not(:disabled), select:not(:disabled), textarea:not(:disabled)' : 'input, button:not(:disabled)');
    first?.focus({ preventScroll: !checked });
    if (formControls && first instanceof HTMLInputElement) first.select();
  }, [open, formControls, focusChecked]);
  useLayoutEffect(() => {
    if (!open || !frameDocument || frameDocument === panel.current?.ownerDocument) return;
    const dismissFromFrame = () => panel.current?.hidePopover();
    frameDocument.addEventListener('pointerdown', dismissFromFrame, true);
    return () => frameDocument.removeEventListener('pointerdown', dismissFromFrame, true);
  }, [open, frameDocument]);

  function dismiss() {
    panel.current?.hidePopover();
    button.current?.focus({ preventScroll: true });
  }

  function handleKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    if (formControls) return;
    const typing = event.target instanceof HTMLInputElement;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || (typing && ['Home', 'End'].includes(event.key))) return;
    event.preventDefault();
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const index = items.indexOf(event.target as HTMLButtonElement);
    const last = items.length - 1;
    if (event.key === 'Home') items[0]?.focus();
    else if (event.key === 'End') items[last]?.focus();
    else if (event.key === 'ArrowDown') items[index < last ? index + 1 : 0]?.focus();
    else items[index <= 0 ? last : index - 1]?.focus();
  }

  return <>
    <button type="button" ref={button} className={triggerClass} popoverTarget={id} aria-label={triggerLabel}
      data-control-tip={description ?? triggerLabel} aria-description={description}
      aria-haspopup={role} aria-controls={id} aria-expanded={open} onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); panel.current?.showPopover(); }
      }}>{trigger}</button>
    <div id={id} ref={panel} popover="auto" role={role} aria-label={panelLabel} className={'dashboard-popover ' + panelClass}
      onBeforeToggle={event => {
        if (event.newState === 'open' && button.current) {
          onOpen?.();
          positionPopover(button.current, event.currentTarget, alignEnd, width, maxHeight);
        }
      }}
      onToggle={event => setOpen(event.newState === 'open')}
      onBlur={event => {
        const next = event.relatedTarget;
        if (next instanceof Node && next !== button.current && !event.currentTarget.contains(next))
          event.currentTarget.hidePopover();
      }}
      onKeyDown={handleKeys}>{children(dismiss)}</div>
  </>;
}
