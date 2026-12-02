import { useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithRef } from 'react';
import { createPortal } from 'react-dom';
import { usePopoverPosition } from './DashboardPopover';
import './controlTooltip.css';

export function TooltipSurface({ children, ...props }: ComponentPropsWithRef<'div'>) {
  return <div {...props} role="tooltip" className="element-tooltip">
    <div className="tooltip-content">{children}</div>
  </div>;
}

export function ControlTooltipLayer() {
  const panel = useRef<HTMLDivElement>(null);
  const active = useRef<{ target: HTMLElement; keyboard: boolean }>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [anchor, setAnchor] = useState<HTMLElement>();
  const [description, setDescription] = useState('');
  const menu = anchor?.hasAttribute('data-menu-tip') ? anchor.closest<HTMLElement>('[role="menu"]') : null;

  useEffect(() => {
    function control(node: EventTarget | null) {
      return node instanceof Element ? node.closest<HTMLElement>('[data-menu-tip], [data-control-tip]') : null;
    }
    function hide() {
      clearTimeout(timer.current);
      active.current = undefined;
      setAnchor(undefined);
    }
    function enter(event: PointerEvent | FocusEvent) {
      if (event instanceof PointerEvent && event.pointerType === 'touch') return;
      if (event.target instanceof Element && event.target.closest('[data-tooltip-trigger]')) {
        hide();
        return;
      }
      const target = control(event.target);
      if (!target || target === control(event.relatedTarget)) return;
      if (document.activeElement?.matches('[data-tooltip-trigger][aria-expanded="true"]')) return;
      const keyboard = event.type === 'focusin';
      const menuItem = target.hasAttribute('data-menu-tip');
      const followingPointer = active.current?.target === target && !active.current.keyboard;
      if (keyboard && (!target.matches(':focus-visible') || (menuItem && followingPointer))) return;
      // Repositioning a menu can uncover a control beneath a stationary pointer.
      if (!keyboard && !menuItem && document.activeElement?.closest('[role="menu"]') && !target.closest('[role="menu"]')) return;
      if (active.current?.target !== target) hide();
      clearTimeout(timer.current);
      active.current = { target, keyboard };
      const delay = menuItem ? 700 : 320;
      timer.current = setTimeout(() => {
        if (target.isConnected && target.getClientRects().length) setAnchor(target);
      }, keyboard ? 0 : delay);
    }
    function leave(event: PointerEvent | FocusEvent) {
      const target = control(event.target);
      if (!target || target !== active.current?.target || target === control(event.relatedTarget)) return;
      if (event.relatedTarget instanceof Node && panel.current?.contains(event.relatedTarget)) return;
      if (event instanceof PointerEvent && active.current.keyboard) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(hide, 110);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') hide();
    }
    document.addEventListener('pointerover', enter, true);
    document.addEventListener('pointerout', leave, true);
    document.addEventListener('focusin', enter, true);
    document.addEventListener('focusout', leave, true);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('blur', hide);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('pointerover', enter, true);
      document.removeEventListener('pointerout', leave, true);
      document.removeEventListener('focusin', enter, true);
      document.removeEventListener('focusout', leave, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  useLayoutEffect(() => {
    if (!anchor || !panel.current) return;
    const tip = panel.current;
    const sync = () => {
      const message = anchor.dataset.menuTip ?? anchor.dataset.controlTip;
      if (!message || !anchor.isConnected || !anchor.getClientRects().length) setAnchor(undefined);
      else setDescription(message);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(anchor, { attributes: true, attributeFilter: ['data-menu-tip', 'data-control-tip', 'disabled', 'hidden'] });
    tip.showPopover();
    return () => { observer.disconnect(); if (tip.matches(':popover-open')) tip.hidePopover(); };
  }, [anchor]);

  usePopoverPosition(!!anchor, anchor, panel, 'center', 238, 150, description, false, menu);
  return anchor && createPortal(<TooltipSurface ref={panel} popover="manual"
    onPointerEnter={() => { if (active.current?.target === anchor) clearTimeout(timer.current); }}
    onPointerLeave={() => {
      if (active.current?.target === anchor && !active.current.keyboard) {
        active.current = undefined;
        setAnchor(undefined);
      }
    }}>
    {description}
  </TooltipSurface>, anchor.closest('dialog') ?? document.body);
}
