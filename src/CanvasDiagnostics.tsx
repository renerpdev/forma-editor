import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';
import type { Editor } from 'grapesjs';
import { breakpoints } from '../shared/breakpoints';
import type { CanvasSettings } from './canvasSettings';
import { observeCanvasFrame } from './canvasFrame';
import { CanvasRulerTicks } from './CanvasRulerTicks';
import { CanvasFrameResize, type FrameResizeOptions } from './CanvasFrameResize';
import { SpacingOverlay } from './SpacingOverlay';
import { spacingFeedbackEvent, type SpacingFeedback, type SpacingFeedbackChange } from './spacing';

type Sides = [number, number, number, number];
export interface Box {
  x: number; y: number; width: number; height: number;
  margin?: Sides; padding?: Sides; border?: Sides;
}
export interface FrameGeometry {
  frame: Box; scale: number; scaleY: number; logicalWidth: number; viewWidth: number; viewHeight: number; scrollX: number;
}
interface Geometry extends FrameGeometry {
  hover?: Box; hoverSelected: boolean; selected?: Box; pointer?: number;
  spacing?: SpacingFeedback;
}

function elementBox(element: Element | undefined, doc: Document, sx: number, sy: number, spaces: boolean): Box | undefined {
  if (!element?.isConnected || element.nodeType !== 1 || element.ownerDocument !== doc) return;
  const bounds = element.getBoundingClientRect();
  if (!element.getClientRects().length) return;
  const box: Box = { x: bounds.left * sx, y: bounds.top * sy, width: bounds.width * sx, height: bounds.height * sy };
  if (spaces) {
    const css = doc.defaultView!.getComputedStyle(element);
    const values = (property: string, suffix = ''): Sides => (['top', 'right', 'bottom', 'left'] as const).map((side, i) =>
      (parseFloat(css.getPropertyValue(property + '-' + side + suffix)) || 0) * (i % 2 ? sx : sy)) as Sides;
    box.margin = values('margin'); box.padding = values('padding'); box.border = values('border', '-width');
  }
  return box;
}

function outlineStyle(box: Box): CSSProperties { return { left: box.x, top: box.y, width: box.width, height: box.height }; }
function widths(sides: Sides) { return sides.map(n => Math.max(0, n) + 'px').join(' '); }
function BoxOverlay({ box, type }: { box: Box; type: 'selection' | 'hover' }) {
  return <div className="canvas-box-overlay" data-box={type} style={outlineStyle(box)}>
    {box.margin && <i className="canvas-box-margin" style={{ inset: box.margin.map(v => -Math.max(v, 0) + 'px').join(' '), borderWidth: widths(box.margin) }} />}
    {box.margin?.some(v => v < 0) && <i className="canvas-box-negative-margin" style={{ borderWidth: box.margin.map(v => Math.max(0, -v) + 'px').join(' ') }} />}
    {box.padding && box.border && <i className="canvas-box-padding" style={{ inset: widths(box.border), borderWidth: widths(box.padding) }} />}
  </div>;
}

function Ruler({ geo, mode }: { geo: Geometry; mode: CanvasSettings['ruler'] }) {
  const { frame, scale, logicalWidth, viewWidth, scrollX } = geo;
  return <div className="canvas-ruler" data-ruler={mode} aria-hidden="true">
    <svg width="100%" height="20"><CanvasRulerTicks left={frame.x} scale={scale} extent={logicalWidth} viewWidth={viewWidth} scroll={scrollX} /></svg>
    {mode === 'crosshair' && geo.pointer !== undefined && <span className="canvas-pointer-value"
      style={{ left: Math.max(1, Math.min(viewWidth - 40, frame.x + geo.pointer * scale + 2)) }}>{Math.round(geo.pointer + scrollX)}</span>}
  </div>;
}

function ColumnGuides({ geo, settings }: { geo: FrameGeometry; settings: CanvasSettings }) {
  const width = Math.min(geo.frame.width, settings.guideMaxWidth * geo.scale);
  const columns = geo.logicalWidth <= breakpoints.landscape.max ? settings.mobileGuideColumns :
    geo.logicalWidth <= breakpoints.tablet.max ? settings.tabletGuideColumns : settings.desktopGuideColumns;
  return <div className="canvas-guides" data-guides={settings.guides}
    style={{ width, paddingInline: width * .02, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
    {Array.from({ length: columns }, (_, index) => <i key={index} />)}
  </div>;
}

interface Props {
  editor: Editor;
  area: RefObject<HTMLDivElement | null>;
  settings: CanvasSettings;
  preview: boolean;
  editable: boolean;
  width: number;
  measureFrame: RefObject<(() => void) | undefined>;
  resize?: FrameResizeOptions;
}

export function CanvasDiagnostics({ editor, area, settings, preview, editable, width, measureFrame, resize }: Props) {
  const [geo, setGeo] = useState<Geometry>();
  const { edges, xray, spacing, guides } = settings;
  const ruler = settings.ruler;
  const trackHover = editable && (edges || xray);
  const trackSelected = editable && spacing;
  const enabled = editable || !!resize || guides !== 'none' || ruler !== 'none';

  useLayoutEffect(() => {
    const host = area.current;
    if (!host || !enabled) return;
    let frame: HTMLIFrameElement | undefined, doc: Document | undefined;
    let pointer: number | undefined, raf = 0;
    let spacing: SpacingFeedback | undefined;
    const model = editor.getModel();
    const measure = () => {
      if (!frame?.isConnected || !frame.offsetWidth) { setGeo(undefined); return; }
      const rect = frame.getBoundingClientRect(), parent = host.getBoundingClientRect();
      if (!rect.width || !rect.height) { setGeo(undefined); return; }
      const sx = rect.width / frame.offsetWidth, sy = rect.height / Math.max(1, frame.offsetHeight);
      const liveFrame = editor.Canvas.getFrame();
      const primary = editor.getSelected(), selected = primary?.getEl(liveFrame);
      const hovered = trackHover ? model.getHovered() : undefined;
      const hoverSelected = !!hovered && editor.getSelectedAll().includes(hovered);
      // X-ray can still paint the spacing of a selected element. Its outline belongs to GrapesJS.
      const showHover = hovered && (!hoverSelected || (xray && (!trackSelected || hovered !== primary)));
      if (spacing && spacing.element !== selected) spacing = undefined;
      setGeo({
        frame: { x: rect.left - parent.left, y: rect.top - parent.top, width: rect.width, height: rect.height },
        scale: sx, scaleY: sy, logicalWidth: frame.clientWidth, viewWidth: host.clientWidth, viewHeight: host.clientHeight, scrollX: doc?.defaultView?.scrollX ?? 0, pointer,
        hover: doc && showHover ? elementBox(hovered.getEl(liveFrame), doc, sx, sy, xray) : undefined,
        hoverSelected,
        selected: doc && (trackSelected || spacing) ? elementBox(selected, doc, sx, sy, true) : undefined,
        spacing,
      });
    };
    measureFrame.current = measure;
    const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; measure(); }); };
    const observer = new ResizeObserver(schedule);
    observer.observe(host);
    function attach(el: HTMLIFrameElement, document?: Document) {
      frame = el; doc = document; pointer = undefined; spacing = undefined;
      const frameRoot = document?.documentElement;
      const indicate = (event: Event) => {
        const hint = (event as CustomEvent<SpacingFeedbackChange>).detail;
        const previous = spacing;
        if (hint.kind) spacing = hint;
        else if (spacing?.element === hint.element) spacing = undefined;
        if (previous?.kind !== spacing?.kind || previous?.sides.join() !== spacing?.sides.join()) measure();
        else schedule();
      };
      if (editable) document?.addEventListener(spacingFeedbackEvent, indicate);
      const move = (event: PointerEvent) => {
        pointer = event.clientX;
        schedule();
      };
      const leave = () => { pointer = undefined; schedule(); };
      if (ruler === 'crosshair') {
        document?.addEventListener('pointermove', move, true);
        frameRoot?.addEventListener('pointerleave', leave);
        el.addEventListener('pointerleave', leave);
      }
      document?.addEventListener('scroll', schedule, true);
      document?.addEventListener('load', schedule, true);
      observer.observe(el);
      if (document?.body) observer.observe(document.body);
      schedule();
      return () => {
        document?.removeEventListener(spacingFeedbackEvent, indicate);
        document?.removeEventListener('pointermove', move, true);
        frameRoot?.removeEventListener('pointerleave', leave);
        el.removeEventListener('pointerleave', leave);
        document?.removeEventListener('scroll', schedule, true);
        document?.removeEventListener('load', schedule, true);
        observer.unobserve(el); if (document?.body) observer.unobserve(document.body);
        if (frame === el) { frame = undefined; doc = undefined; pointer = undefined; }
      };
    }

    let disconnect: () => void;
    if (!preview) disconnect = observeCanvasFrame(editor, attach);
    else {
      let detach: (() => void) | undefined;
      const connect = () => {
        const el = host.querySelector<HTMLIFrameElement>('.site-preview iframe');
        if (el === frame && (el?.contentDocument ?? undefined) === doc) return;
        detach?.();
        detach = el ? attach(el, el.contentDocument ?? undefined) : undefined;
        schedule();
      };
      const changes = new MutationObserver(connect);
      changes.observe(host, { subtree: true, childList: true });
      host.addEventListener('load', connect, true);
      const message = (event: MessageEvent) => {
        if (ruler !== 'crosshair' || !frame || event.source !== frame.contentWindow || event.origin !== 'null' || event.data?.type !== 'forma:preview-pointer') return;
        const x = event.data.x;
        pointer = typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= frame.clientWidth ? x : undefined;
        schedule();
      };
      window.addEventListener('message', message); connect();
      disconnect = () => { detach?.(); changes.disconnect(); host.removeEventListener('load', connect, true); window.removeEventListener('message', message); };
    }
    const events = 'component:hovered component:unhovered component:selected component:deselected styleable:change component:update canvas:refresh canvas:zoom frame:updated';
    editor.on(events, schedule);
    host.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      measureFrame.current = undefined;
      disconnect(); observer.disconnect(); cancelAnimationFrame(raf);
      editor.off(events, schedule); host.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule);
    };
  }, [editor, area, measureFrame, preview, editable, trackHover, trackSelected, xray, ruler, enabled]);

  if (!enabled || !geo) return null;
  return <>
    <div className="canvas-instruments" aria-hidden="true">
      <div className="canvas-instrument-frame" style={outlineStyle(geo.frame)}>
        {guides !== 'none' && <ColumnGuides geo={geo} settings={settings} />}
        {geo.spacing && geo.selected ? <SpacingOverlay box={geo.selected} hint={geo.spacing} geometry={geo} /> :
          <>{trackSelected && geo.selected && <BoxOverlay box={geo.selected} type="selection" />}
            {trackHover && geo.hover && <BoxOverlay box={geo.hover} type={geo.hoverSelected ? 'selection' : 'hover'} />}</>}
        {ruler === 'crosshair' && geo.pointer !== undefined && <div className="canvas-crosshair" style={{ left: geo.pointer * geo.scale }} />}
      </div>
    </div>
    {ruler !== 'none' && <Ruler geo={geo} mode={ruler} />}
    {resize && <CanvasFrameResize key={resize.device} geometry={geo} width={width} {...resize} />}
  </>;
}
