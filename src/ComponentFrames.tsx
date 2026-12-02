import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Component, Editor } from 'grapesjs';
import { Asterisk, Layers2, Plus } from 'lucide-react';
import { observeCanvasFrame } from './canvasFrame';
import type { ComponentCanvasProps } from './componentCanvas';
import { inertDocument } from './inertPageDocument';
import { textSizeCss } from './canvasPresentation';
import { VariantName, type VariantNaming } from './VariantName';

const initialHeight = 80;
const componentCaptionHeight = 26;
const frameInset = 7;
const addHeight = 54;
const horizontalAddWidth = 84;

function logicalBottom(element: Element) {
  const win = element.ownerDocument.defaultView;
  if (!win) return 0;
  const rect = element.getBoundingClientRect();
  const css = win.getComputedStyle(element);
  const bottom = css.overflowY === 'visible' ? Math.max(rect.bottom, rect.top + element.scrollHeight) : rect.bottom;
  return Math.ceil(bottom + win.scrollY + (parseFloat(css.marginBottom) || 0));
}

function observeHeight(frame: HTMLIFrameElement, root: () => Element | undefined, report: (height: number) => void) {
  const doc = frame.contentDocument;
  if (!doc) return () => {};
  let watched: Element | undefined, raf = 0;
  let last: { viewport: number; height: number; width: number } | undefined;
  const measure = () => {
    raf = 0;
    const element = root();
    if (!element?.isConnected || element.ownerDocument !== doc) return;
    if (element !== watched) {
      if (watched) observer.unobserve(watched);
      watched = element; observer.observe(element); last = undefined;
    }
    const height = Math.max(1, logicalBottom(element));
    const viewport = frame.clientHeight, width = frame.clientWidth;
    if (!width || !viewport) return;
    // A 100vh component with an outer margin can never fit its own viewport. Keep it scrollable instead of growing on every observer tick.
    if (last && last.width === width && viewport > last.viewport && height > last.height &&
        height - viewport >= last.height - last.viewport - 1 && last.height > last.viewport + 1) return;
    last = { viewport, height, width };
    report(height);
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
  const observer = new ResizeObserver(schedule);
  observer.observe(frame);
  if (doc.body) observer.observe(doc.body);
  const changes = new MutationObserver(schedule);
  if (doc.body) changes.observe(doc.body, { subtree: true, childList: true, attributes: true, characterData: true });
  doc.addEventListener('load', schedule, true);
  void doc.fonts?.ready.then(() => { if (watched?.isConnected) schedule(); });
  schedule();
  return () => {
    watched = undefined;
    observer.disconnect(); changes.disconnect(); cancelAnimationFrame(raf); doc.removeEventListener('load', schedule, true);
  };
}

export function useComponentHeights(editor: Editor | null, component: ComponentCanvasProps | undefined, width: number) {
  const root = component?.root, activeId = component?.active;
  const [data, setData] = useState<{ root: Component; width: number; heights: Record<string, number> }>();
  const heights = data && data.root === root && data.width === width ? data.heights : undefined;
  const reportHeight = useCallback((variant: string, height: number) => {
    if (!root) return;
    setData(old => {
      const current = old?.root === root && old.width === width ? old.heights : {};
      return current[variant] === height ? old : { root, width, heights: { ...current, [variant]: height } };
    });
  }, [root, width]);
  useLayoutEffect(() => {
    if (!editor || !root || activeId === undefined) return;
    return observeCanvasFrame(editor, (frame, doc) => observeHeight(frame, () => {
      const el = root.getEl(editor.Canvas.getFrame()) ?? root.getEl();
      return el?.ownerDocument === doc ? el : undefined;
    }, h => reportHeight(activeId, h)));
  }, [editor, root, activeId, reportHeight]);
  return { height: (id: string) => heights?.[id] ?? initialHeight, reportHeight };
}

export function componentRoom(available: number) {
  return available <= 430 ? { padding: 10, gap: 12, compact: true } : { padding: 28, gap: 44, compact: false };
}

export function componentFit(component: ComponentCanvasProps, width: number, available: number, viewportHeight: number, height: (id: string) => number) {
  const { padding, gap, compact } = componentRoom(available);
  const count = Math.max(1, component.variants.length);
  const horizontal = component.orientation === 'horizontal';
  const chrome = componentCaptionHeight + frameInset * 2;
  const heights = component.variants.map(v => height(v.id));
  const rowChrome = count * 2 * frameInset + (count - 1) * gap + (compact ? 0 : gap + horizontalAddWidth);
  const w = available - 2 * padding - (horizontal ? rowChrome : 2 * frameInset);
  const h = viewportHeight - 2 * padding - (horizontal ? chrome + (compact ? gap + addHeight : 0) : count * (chrome + gap) + addHeight);
  const widthScale = w > 0 ? w / (width * (horizontal ? count : 1)) : (available - 2 * padding) / width;
  const heightScale = h > 0 ? h / Math.max(1, horizontal ? Math.max(...heights) : heights.reduce((a,b) => a+b, 0)) : widthScale;
  return Math.max(1, Math.min(100, Math.floor(100 * Math.min(widthScale, heightScale))));
}

export function VariantCaption({ id, name, naming, onActivate }: { id: string; name: string; naming: VariantNaming; onActivate?: () => void }) {
  const Icon = id ? Layers2 : Asterisk;
  return <div className="component-frame-caption"><Icon size={13} aria-hidden="true" />
    <VariantName variant={{ id, name }} surface="canvas" naming={naming} onActivate={id ? onActivate : undefined} />
  </div>;
}

function ReferenceFrame({ id, name, index, width, scale, height, textSize, render, onSelect, reportHeight, naming }: {
  id: string; name: string; index: number; width: number; scale: number; height: number; textSize: number;
  render: (id: string) => string; onSelect: (id: string) => void; reportHeight: (id: string, height: number) => void;
  naming: VariantNaming;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const cleanup = useRef<() => void>(() => {});
  const reference = useMemo(() => render(id), [render, id]);
  const html = useMemo(() => {
    const doc = inertDocument(reference, true);
    const style = doc.createElement('style');
    style.textContent = 'html{overflow:hidden}:where(body){margin:0}' + textSizeCss(textSize);
    doc.head.append(style);
    return '<!doctype html>' + doc.documentElement.outerHTML;
  }, [reference, textSize]);
  const ready = useCallback(() => {
    cleanup.current();
    const el = frame.current, doc = el?.contentDocument;
    if (!el || !doc?.body) return;
    const root = () => doc.querySelector('[data-forma-component-preview-root]') ??
      Array.from(doc.body.children).find(node => !['STYLE', 'LINK', 'SCRIPT'].includes(node.tagName));
    cleanup.current = observeHeight(el, root, h => reportHeight(id, h));
  }, [id, reportHeight]);
  useLayoutEffect(() => { ready(); return () => cleanup.current(); }, [ready]);
  return <div className="canvas-variant-frame canvas-variant-reference" data-variant-id={id} data-active="false"
    style={{ order: index, '--variant-width': Math.ceil(width * scale) + 'px' } as CSSProperties}>
    <VariantCaption id={id} name={name} naming={naming} onActivate={() => onSelect(id)} />
    <div className="canvas-variant-image" aria-hidden="true" inert style={{ height: Math.max(1, Math.ceil(height * scale)) }}>
      <iframe ref={frame} title={'Vista de la variante ' + name} sandbox="allow-same-origin" tabIndex={-1} srcDoc={html} onLoad={ready}
        style={{ width, height, transform: 'scale(' + scale + ')' }} />
    </div>
    <button type="button" className="canvas-variant-activate" aria-label={'Activar variante ' + name} data-control-tip={'Activar variante ' + name} onClick={() => onSelect(id)} />
  </div>;
}

export function ComponentFrames({ component, width, scale, textSize, compact, height, reportHeight, onSelect }: {
  component: ComponentCanvasProps; width: number; scale: number; textSize: number; compact: boolean;
  height: (id: string) => number; reportHeight: (id: string, height: number) => void; onSelect: (id: string) => void;
}) {
  return <>
    {component.variants.map((v, i) => v.id === component.active ? null : <ReferenceFrame key={v.id} id={v.id} name={v.name} index={i}
      width={width} scale={scale} height={height(v.id)} textSize={textSize} render={component.renderReference} onSelect={onSelect}
      reportHeight={reportHeight} naming={component.naming} />)}
    <button type="button" className="canvas-add-variant" aria-label="Añadir variante en el lienzo" onClick={component.onAdd}
      style={{
        order: component.variants.length,
        width: component.orientation === 'horizontal' ? (compact ? '100%' : horizontalAddWidth) : Math.ceil(width * scale),
        height: component.orientation === 'horizontal' && !compact ? Math.max(addHeight, Math.ceil(height(component.active) * scale)) : addHeight,
      }}><Plus size={14} aria-hidden="true" />Variante</button>
  </>;
}

export function useComponentView(board: RefObject<HTMLDivElement | null>, component: ComponentCanvasProps | undefined, percent: number) {
  const root = component?.root, active = component?.active, reset = component?.resetViewKey, orientation = component?.orientation;
  const camera = useRef<{ root?: Component; active?: string; reset?: number; orientation?: string } | undefined>(undefined);
  useLayoutEffect(() => {
    const view = board.current;
    if (!view || !root) { camera.current = undefined; return; }
    const old = camera.current;
    const reposition = old?.root !== root || old.active !== active || old.orientation !== orientation || old.reset !== reset;
    camera.current = { root, active, orientation, reset };
    const animation = requestAnimationFrame(() => {
      const card = view.querySelector<HTMLElement>('.canvas-live-frame');
      if (!card) return;
      const box = card.getBoundingClientRect(), room = view.getBoundingClientRect();
      if (!reposition && box.right > room.left && box.left < room.right && box.bottom > room.top && box.top < room.bottom) return;
      view.scrollLeft += box.left - room.left + (box.width - room.width) / 2;
      view.scrollTop += box.top - room.top + (Math.min(box.height, room.height) - room.height) / 2;
    });
    return () => cancelAnimationFrame(animation);
  }, [board, root, active, reset, orientation, percent]);
}
