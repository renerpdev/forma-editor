import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { CanvasSpot, Component, Editor } from 'grapesjs';
import { Plus } from 'lucide-react';
import { owningList } from './collectionList';
import { closestSymbol } from './core';
import type { Position } from './model';

const sectionTags = new Set(['section', 'header', 'footer']);
const layoutParents = new Set(['main', 'div', 'section', 'article', 'aside']);
const spotType = 'forma-layout-edge';

function sectionAtHover(editor: Editor) {
  const hovered = editor.Canvas.getSpots({ type: 'hover' })[0]?.component;
  for (let section = hovered; section && !section.is('wrapper'); section = section.parent()) {
    if (!section.is('forma-layout') && !sectionTags.has(section.get('tagName') ?? '')) continue;
    const parent = section.parent();
    if (!parent?.get('droppable') || (!parent.is('wrapper') && !layoutParents.has(parent.get('tagName') ?? ''))) continue;
    // Insert beside a shared instance or collection section without changing its template.
    if (!owningList(parent) && !closestSymbol(editor, parent)) return section;
  }
}

interface Guide {
  canvas: HTMLElement;
  section: Component;
  side: 'before' | 'after';
  left: number;
  top: number;
  width: number;
}

export function SectionLayoutGuide({ editor, viewport, onOpen }: {
  editor: Editor;
  viewport: RefObject<HTMLDivElement | null>;
  onOpen: (position: Position) => void;
}) {
  const [guide, setGuide] = useState<Guide>();
  const button = useRef<HTMLButtonElement>(null);
  const overButton = useRef(false);
  const { Canvas: canvas } = editor;

  useEffect(() => {
    let spot: CanvasSpot | undefined;
    let current: Guide | undefined;
    let frameDocument: Document | null = null;
    let pointerY: number | undefined;
    let frame = 0;
    let dragging = false;

    const show = (next?: Guide) => {
      if (current === next || (current && next && current.section === next.section && current.side === next.side
        && current.canvas === next.canvas && current.left === next.left && current.top === next.top && current.width === next.width)) return;
      current = next;
      setGuide(next);
    };
    const removeSpot = () => {
      if (spot) canvas.removeSpots([spot]);
      spot = undefined;
    };
    const measure = () => {
      frame = 0;
      const keepSide = overButton.current || button.current?.matches(':focus-visible');
      const section = keepSide ? current?.section : pointerY === undefined ? undefined : sectionAtHover(editor);
      const frameElement = canvas.getFrameEl();
      const viewportElement = viewport.current;
      if (dragging || !section || !frameElement || !frameDocument || !viewportElement) {
        removeSpot();
        show();
        return;
      }
      if (!spot || spot.component !== section) {
        removeSpot();
        spot = canvas.addSpot({ type: spotType, component: section });
      }
      const element = spot.el;
      if (!element || !frameDocument.contains(element)) { show(); return; }
      const rect = spot.getBoxRect({ toScreen: true });
      const canvasElement = canvas.getElement();
      const origin = canvasElement.getBoundingClientRect();
      const visible = viewportElement.getBoundingClientRect();
      const frameRect = frameElement.getBoundingClientRect();
      const left = Math.max(rect.x, Math.max(visible.left, frameRect.left) - origin.left);
      const right = Math.min(rect.x + rect.width, Math.min(visible.left + viewportElement.clientWidth, frameRect.right) - origin.left);
      const top = Math.max(visible.top, frameRect.top) - origin.top;
      const bottom = Math.min(visible.top + viewportElement.clientHeight, frameRect.bottom) - origin.top;
      const within = (y: number) => y >= top - .5 && y <= bottom + .5;
      const edges = { before: rect.y, after: rect.y + rect.height };
      const sectionRect = element.getBoundingClientRect();
      const closer = pointerY !== undefined && pointerY < sectionRect.top + sectionRect.height / 2 ? 'before' : 'after';
      const other = closer === 'before' ? 'after' : 'before';
      const side = keepSide && current ? current.side : within(edges[closer]) ? closer : other;
      if (right - left < 24 || !within(edges[side])) { show(); return; }
      show({ canvas: canvasElement, section, side, left, top: edges[side], width: right - left });
    };
    const queue = () => {
      if (!frame && (pointerY !== undefined || current || spot)) frame = requestAnimationFrame(measure);
    };
    const move = (event: MouseEvent) => {
      overButton.current = false;
      pointerY = event.clientY;
      queue();
    };
    const leave = () => {
      pointerY = undefined;
      // Wait for enter on the button in the parent document before removing the spot.
      queue();
    };
    const reset = () => {
      pointerY = undefined;
      overButton.current = false;
      removeSpot();
      show();
    };
    const disconnect = () => {
      frameDocument?.removeEventListener('mouseover', move, true);
      frameDocument?.removeEventListener('mousemove', move);
      frameDocument?.documentElement.removeEventListener('mouseleave', leave);
      frameDocument = null;
      reset();
    };
    const connect = () => {
      const doc = canvas.getDocument();
      if (!doc?.body || doc === frameDocument) return;
      disconnect();
      frameDocument = doc;
      doc.addEventListener('mouseover', move, true);
      doc.addEventListener('mousemove', move);
      doc.documentElement.addEventListener('mouseleave', leave);
    };
    const beginDrag = () => { dragging = true; reset(); };
    const endDrag = () => { dragging = false; reset(); };
    const startEvents = 'canvas:dragenter component:drag:start canvas:move:start';
    const endEvents = 'canvas:dragend component:drag:end canvas:move:end page:select';
    editor.on('canvas:frame:load:body', connect);
    editor.on('canvas:frame:unload', disconnect);
    editor.on('component:hovered component:unhovered canvas:spot', queue);
    editor.on(startEvents, beginDrag);
    editor.on(endEvents, endDrag);
    connect();
    return () => {
      editor.off('canvas:frame:load:body', connect);
      editor.off('canvas:frame:unload', disconnect);
      editor.off('component:hovered component:unhovered canvas:spot', queue);
      editor.off(startEvents, beginDrag);
      editor.off(endEvents, endDrag);
      cancelAnimationFrame(frame);
      disconnect();
    };
  }, [editor, canvas, viewport]);

  if (!guide) return null;
  const { canvas: host, section, side, left, top, width } = guide;
  const label = `Agregar layout ${side === 'before' ? 'antes' : 'después'} de «${section.getName()}»`;
  return createPortal(<div className="section-layout-guide" style={{ left, top, width }}>
    <button type="button" ref={button} aria-haspopup="dialog" aria-label={label} data-control-tip={label}
      onMouseEnter={() => { overButton.current = true; }}
      onMouseLeave={() => { overButton.current = false; canvas.refreshSpots(); }}
      onBlur={() => canvas.refreshSpots()}
      onClick={(event) => {
        event.stopPropagation();
        onOpen({ targetId: section.cid, side });
      }}><Plus size={15} strokeWidth={2.25} aria-hidden="true" /></button>
  </div>, host);
}
