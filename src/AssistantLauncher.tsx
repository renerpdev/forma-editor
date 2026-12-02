import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEventHandler, type PointerEvent as ReactPointerEvent,
  type ReactNode, type RefObject } from 'react';
import { ChevronDown, MessageCircleQuestion } from 'lucide-react';
import type { HelpContext } from '../shared/assistant';
import { controlTip } from './controlTip';

interface Position { x: number; y: number }
interface Drag {
  button: HTMLButtonElement;
  pointerId: number;
  start: Position;
  origin: Position;
  offset: Position;
  bounds: DOMRect;
  width: number;
  height: number;
  position?: Position;
}

const dragThreshold = 5;
const isRatio = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;

function readPosition(key: string): Position {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Position> | null;
    if (isRatio(saved?.x) && isRatio(saved.y)) return { x: saved.x, y: saved.y };
  } catch { /* The default position is available without storage. */ }
  return { x: 1, y: 1 };
}

function positionAt(event: PointerEvent, drag: Drag): Position {
  const toRatio = (distance: number, available: number, current: number) =>
    available > 0 ? Math.min(1, Math.max(0, distance / available)) : current;
  return {
    x: toRatio(event.clientX - drag.bounds.left - drag.offset.x, drag.bounds.width - drag.width, drag.origin.x),
    y: toRatio(event.clientY - drag.bounds.top - drag.offset.y, drag.bounds.height - drag.height, drag.origin.y),
  };
}

function traveled(event: PointerEvent, drag: Drag) {
  return Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) >= dragThreshold;
}

export function AssistantLauncher({ actor, surface, launcher, open, expanded, panelId, onToggle, onKeyDown, children }: {
  actor: string;
  surface: HelpContext['surface'];
  launcher: RefObject<HTMLButtonElement | null>;
  open: boolean;
  expanded: boolean;
  panelId: string;
  onToggle: () => void;
  onKeyDown: KeyboardEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  const key = 'forma.assistant.position:' + actor;
  const [position, setPosition] = useState(() => readPosition(key));
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Drag>(undefined);
  const suppressClick = useRef(false);

  useLayoutEffect(() => {
    function release(drag: Drag) {
      if (drag.button.hasPointerCapture(drag.pointerId)) drag.button.releasePointerCapture(drag.pointerId);
    }
    function finish(active: Drag, event?: PointerEvent) {
      drag.current = undefined;
      release(active);
      setDragging(false);
      const next = event && (active.position || traveled(event, active)) ? positionAt(event, active) : active.position;
      if (!next) return;
      suppressClick.current = true;
      setPosition(next);
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the current placement in memory. */ }
    }
    function move(event: PointerEvent) {
      const active = drag.current;
      if (!active || active.pointerId !== event.pointerId) return;
      // A move with the button released can be the first event after an interrupted capture.
      if (!(event.buttons & 1)) { finish(active); return; }
      if (!active.position && !traveled(event, active)) return;
      active.position = positionAt(event, active);
      setPosition(active.position);
    }
    function up(event: PointerEvent) {
      const active = drag.current;
      if (active && active.pointerId === event.pointerId && event.button === 0) finish(active, event);
    }
    function cancel(event: PointerEvent) {
      const active = drag.current;
      if (active && active.pointerId === event.pointerId) finish(active);
    }
    function blur() { if (drag.current) finish(drag.current); }

    // The gesture stays in the outer document when native capture is interrupted over an iframe.
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', blur);
      const active = drag.current;
      drag.current = undefined;
      if (active) release(active);
    };
  }, [key]);

  function start(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    suppressClick.current = false;
    const { currentTarget: button, clientX, clientY, pointerId } = event;
    const bounds = button.parentElement?.getBoundingClientRect();
    if (event.pointerType !== 'mouse' || !bounds) return;
    const { left, top, width, height } = button.getBoundingClientRect();
    drag.current = { button, pointerId, start: { x: clientX, y: clientY }, origin: position, offset: { x: clientX - left, y: clientY - top },
      bounds, width, height };
    button.setPointerCapture(pointerId);
    setDragging(true);
  }

  const label = open ? 'Minimizar asistente de Forma' : 'Abrir asistente de Forma';
  return <div className="forma-assistant" data-surface={surface} data-expanded={open && expanded || undefined}
    data-opens-below={position.y < .5 || undefined} data-dragging={dragging || undefined}
    style={{ '--assistant-x': position.x, '--assistant-y': position.y } as CSSProperties} onKeyDown={onKeyDown}>
    <button ref={launcher} type="button" className="button primary help-launcher" aria-label={label}
      {...controlTip(label + '. Arrastra para mover el botón.')} aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      onPointerDown={start} onDragStart={event => event.preventDefault()}
      onClick={event => {
        if (event.detail && suppressClick.current) {
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        onToggle();
      }}>
      {open ? <ChevronDown size={21} /> : <MessageCircleQuestion size={22} />}
    </button>
    {children}
  </div>;
}
