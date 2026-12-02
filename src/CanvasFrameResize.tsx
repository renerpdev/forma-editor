import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { breakpoints, type Device } from '../shared/breakpoints';
import type { FrameGeometry } from './CanvasDiagnostics';
import { CanvasRulerTicks } from './CanvasRulerTicks';
import { breakpointHelp } from './canvasSettings';
import './canvasResize.css';

type Edge = 'left' | 'right';
interface Range { min: number; max: number }
export interface FrameResizeOptions {
  device: Device; range: Range;
  rulerHost?: RefObject<HTMLDivElement | null>;
  onWidth: (width: number) => void;
  onCancel: () => void;
  onDragScale: (percent: number | undefined) => void;
}
interface Gesture {
  pointer: number; target: HTMLElement; side: Edge; x: number; width: number; lastWidth: number; deltaScale: number; moved: boolean;
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export const frameGripWidth = 16;

function ResizeRuler({ geometry, width, range, side }: { geometry: FrameGeometry; width: number; range: Range; side: Edge }) {
  const { frame, scale, viewWidth } = geometry;
  const start = frame.x + range.min * scale, end = frame.x + range.max * scale;
  const edge = side === 'right' ? frame.x + frame.width : frame.x;
  const labelInset = Math.min(35, viewWidth / 2);
  return <div className="resize-ruler" aria-hidden="true">
    <svg width="100%" height="24" className="resize-ruler-scale">
      <CanvasRulerTicks left={frame.x} scale={scale} extent={range.max} viewWidth={viewWidth} top />
      <rect className="resize-ruler-band" x={start} y="20" width={end - start} height="4" />
      {[start, end].map((x, index) => <path key={index} className="resize-ruler-stop" d={`M ${x} 14 l 4 4 -4 4 -4 -4 Z`} />)}
    </svg>
    <span className="resize-range-label">{range.min}–{range.max} px</span>
    <span className="resize-width-label" style={{ left: clamp(edge, labelInset, viewWidth - labelInset) }}>{width} px</span>
  </div>;
}

export function CanvasFrameResize({ geometry, width, device, range, rulerHost, onWidth, onCancel, onDragScale }:
  FrameResizeOptions & { geometry: FrameGeometry; width: number }) {
  const gesture = useRef<Gesture | undefined>(undefined);
  const [dragging, setDragging] = useState<Edge>();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const { frame, viewWidth, viewHeight, scale } = geometry;
  const top = Math.max(0, frame.y);
  const height = Math.max(0, Math.min(frame.y + frame.height, viewHeight) - top);
  const active = !!dragging || hover || focus;
  const ruler = dragging && <ResizeRuler geometry={geometry} width={width} range={range} side={dragging} />;

  useLayoutEffect(() => {
    function sample(drag: Gesture, x: number) {
      const distance = x - drag.x;
      const first = !drag.moved;
      if (first) {
        if (Math.abs(distance) < 1) return;
        drag.moved = true;
        setDragging(drag.side);
      }
      const next = clamp(Math.round(drag.width + distance * drag.deltaScale), range.min, range.max);
      if (first || next !== drag.lastWidth) {
        drag.lastWidth = next; onWidth(next);
      }
    }
    function finish(event?: PointerEvent) {
      const drag = gesture.current;
      if (!drag) return;
      gesture.current = undefined;
      if (drag.target.hasPointerCapture(drag.pointer)) drag.target.releasePointerCapture(drag.pointer);
      setDragging(undefined); onDragScale(undefined);
      setHover(!!event && event.pointerType !== 'touch' && drag.target.contains(document.elementFromPoint(event.clientX, event.clientY)));
    }
    const move = (event: PointerEvent) => {
      const drag = gesture.current;
      if (!drag || event.pointerId !== drag.pointer) return;
      if (event.pointerType === 'mouse' && !(event.buttons & 1)) finish(event);
      else sample(drag,event.clientX);
    };
    const up = (event: PointerEvent) => {
      const drag = gesture.current;
      if (!drag || event.pointerId !== drag.pointer || event.button !== 0) return;
      sample(drag,event.clientX); finish(event);
    };
    const cancelPointer = (event: PointerEvent) => { if (gesture.current?.pointer === event.pointerId) finish(); };
    const blur = () => finish();
    const escape = (event: globalThis.KeyboardEvent) => {
      const drag = gesture.current;
      if (!drag || event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation();
      if (drag.moved) onCancel();
      finish();
    };
    // Continue tracking outside the grip even if the browser releases pointer capture.
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancelPointer, true);
    window.addEventListener('blur', blur);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancelPointer, true);
      window.removeEventListener('blur', blur);
      window.removeEventListener('keydown', escape, true);
      finish();
    };
  }, [onWidth, onCancel, onDragScale, range.min, range.max]);

  function start(event: ReactPointerEvent<HTMLDivElement>, side: Edge) {
    if (event.button !== 0 || !event.isPrimary || gesture.current) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.focus({ preventScroll: true }); target.setPointerCapture(event.pointerId);
    gesture.current = { pointer: event.pointerId, target, side, x: event.clientX, width, lastWidth: width, moved: false,
      deltaScale: (side === 'right' ? 2 : -2) / scale };
    setFocus(false); onDragScale(scale * 100);
  }
  function keydown(event: KeyboardEvent<HTMLDivElement>, side: Edge) {
    if (event.altKey || event.ctrlKey || event.metaKey || gesture.current) return;
    const step = (side === 'right' ? 1 : -1) * (event.shiftKey ? 10 : 1);
    let next: number;
    switch (event.key) {
      case 'Home': next = range.min; break;
      case 'End': next = range.max; break;
      case 'ArrowLeft': next = width - step; break;
      case 'ArrowRight': next = width + step; break;
      default: return;
    }
    event.preventDefault(); event.stopPropagation(); setFocus(true);
    const bounded = clamp(next, range.min, range.max);
    if (bounded !== width) onWidth(bounded);
  }
  return <div className="canvas-frame-resize" data-active={active} data-dragging={!!dragging}>
    {active && <>
      <div aria-hidden="true" className="resize-outline" style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }} />
      {height > 130 && <div aria-hidden="true" className="resize-device-label"
        style={{ left: frame.x - frameGripWidth, top: top + height / 2 }}>
        <strong>{breakpoints[device].label}</strong>{device !== 'desktop' && 'min' in breakpoints[device] ? '' : <span>{breakpointHelp(device).scope}</span>}
      </div>}
    </>}
    {ruler && (rulerHost?.current ? createPortal(ruler, rulerHost.current) : ruler)}
    {(['left', 'right'] as const).map(side => {
      const right = side === 'right';
      const edgeX = right ? frame.x + frame.width : frame.x;
      const visible = edgeX >= -1 && edgeX <= viewWidth + 1;
      return <div key={side} className="frame-resize-handle" data-edge={side} data-only-edge={!right && visible && frame.x + frame.width > viewWidth + 1 || undefined}
        role="separator" tabIndex={visible ? 0 : -1}
        aria-orientation="vertical" aria-label={'Redimensionar el sitio desde la ' + (right ? 'derecha' : 'izquierda')}
        aria-valuemin={range.min} aria-valuemax={range.max} aria-valuenow={width} aria-valuetext={width + ' px'}
        style={{ left: edgeX, top, height }}
        onFocus={event => setFocus(event.currentTarget.matches(':focus-visible'))} onBlur={() => setFocus(false)}
        onPointerEnter={event => { if (event.pointerType !== 'touch') setHover(true); }} onPointerLeave={() => setHover(false)}
        onPointerDown={event => start(event, side)} onKeyDown={event => keydown(event, side)}><span aria-hidden="true" /></div>;
    })}
  </div>;
}
