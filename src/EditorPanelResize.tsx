import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { clampPanelWidth, panelWidthLimits, type PanelSide } from './editorPanelLayout';

interface Drag {
  pointer: number;
  x: number;
  startWidth: number;
  width: number;
  max: number;
}

function maximumWidth(panel: HTMLElement, side: PanelSide) {
  const host = panel.parentElement;
  if (!host) return panelWidthLimits[side].max;
  const styles = getComputedStyle(host);
  const rail = parseFloat(styles.getPropertyValue('--rail-width')) || 0;
  const canvas = parseFloat(styles.getPropertyValue('--editor-min-canvas-width')) || 0;
  const drawer = side === 'left' ? panel : host.querySelector<HTMLElement>(':scope > .left-panel');
  const other = side === 'left' ? host.querySelector<HTMLElement>(':scope > .inspector') : drawer;
  const docked = drawer && getComputedStyle(drawer).position !== 'absolute';
  const otherWidth = docked ? other?.offsetWidth ?? 0 : 0;
  const minimumReserve = side === 'left' ? parseFloat(styles.getPropertyValue('--left-panel-reserve')) || 0 : canvas;
  const reserve = otherWidth ? Math.max(minimumReserve, canvas + otherWidth) : minimumReserve;
  return clampPanelWidth(host.clientWidth - rail - reserve, side);
}

export function EditorPanelResize({ side, settingsOpen, onResize }: {
  side: PanelSide;
  settingsOpen?: boolean;
  onResize: (width: number, remember?: boolean) => void;
}) {
  const limits = panelWidthLimits[side];
  const direction = side === 'left' ? 1 : -1;
  const label = side === 'left' ? 'Cambiar ancho del panel izquierdo' : 'Cambiar ancho del panel derecho';
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(undefined);
  const [dragging, setDragging] = useState(false);
  const [size, setSize] = useState({ width: limits.min, max: limits.max });
  useLayoutEffect(() => {
    const panel = handle.current?.parentElement;
    if (!panel) return;
    const measure = () => {
      const max = maximumWidth(panel, side);
      const width = clampPanelWidth(panel.offsetWidth, side, max);
      setSize(previous => previous.width === width && previous.max === max ? previous : { width, max });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    const host = panel.parentElement;
    const canvas = host?.querySelector(':scope > .work-area');
    if (host) observer.observe(host);
    if (canvas) observer.observe(canvas);
    return () => observer.disconnect();
  }, [settingsOpen, side]);

  function start(event: PointerEvent<HTMLDivElement>) {
    const panel = event.currentTarget.parentElement;
    if (!panel || event.button !== 0 || !event.isPrimary || drag.current) return;
    event.preventDefault();
    const width = panel.offsetWidth;
    drag.current = { pointer: event.pointerId, x: event.clientX, startWidth: width, width, max: maximumWidth(panel, side) };
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }

  function update(event: PointerEvent<HTMLDivElement>, done: boolean) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    const width = clampPanelWidth(active.startWidth + (event.clientX - active.x) * direction, side, active.max);
    if (done) finish(width);
    else if (active.width !== width) {
      active.width = width;
      onResize(width, false);
    }
  }

  function finish(width = drag.current?.width) {
    const active = drag.current;
    if (!active || width === undefined) return;
    drag.current = undefined;
    setDragging(false);
    if (width !== active.startWidth || active.width !== width) onResize(width);
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer === event.pointerId) finish();
  }

  function resizeWithKey(event: KeyboardEvent<HTMLDivElement>) {
    const panel = event.currentTarget.parentElement;
    if (!panel || drag.current || event.altKey || event.ctrlKey || event.metaKey) return;
    const max = maximumWidth(panel, side);
    const step = (event.shiftKey ? 25 : 10) * direction;
    let next: number;
    switch (event.key) {
      case 'Home': next = limits.min; break;
      case 'End': next = max; break;
      case 'ArrowLeft': next = panel.offsetWidth - step; break;
      case 'ArrowRight': next = panel.offsetWidth + step; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    onResize(clampPanelWidth(next, side, max));
  }

  return <div ref={handle} className="editor-panel-resize" data-side={side} data-dragging={dragging || undefined} role="separator" tabIndex={0}
    aria-label={label} data-control-tip={label} aria-controls={side === 'left' ? 'left-drawer' : 'right-inspector'} aria-orientation="vertical"
    aria-valuemin={limits.min} aria-valuemax={size.max} aria-valuenow={size.width} aria-valuetext={size.width + ' px'}
    onPointerDown={start} onPointerMove={event => update(event, false)} onPointerUp={event => update(event, true)}
    onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={resizeWithKey} />;
}
