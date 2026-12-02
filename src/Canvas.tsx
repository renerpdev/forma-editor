import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import type { Editor } from 'grapesjs';
import { Plus } from 'lucide-react';
import { variableStyles } from './designVariables';
import { siteFontStyles } from './siteFontStyles';
import { sampleRecord } from './core';
import { ScriptPreview, type PreviewNavigation, type PreviewShopSession } from './ScriptPreview';
import { siteLanguage } from './siteMetadata';
import { recordSlug } from './collectionList';
import { breakpoints, type Device, type Position, type Project } from './model';
import { previewSite, resolveRouteContent, type SiteRoute } from './render';
import { CommentCanvas, type CanvasComments } from './CommentCanvas';
import { SectionLayoutGuide } from './SectionLayoutGuide';
import { useCanvasElementMenu, type OpenElementMenu } from './canvasElementMenu';
import type { CanvasSettings, CanvasSize } from './canvasSettings';
import { breakpointWidthRange } from '../shared/breakpoints';
import { CanvasVision, visionFilter } from './CanvasVision';
import { CanvasDiagnostics } from './CanvasDiagnostics';
import { frameGripWidth } from './CanvasFrameResize';
import { BreakpointCaption, BreakpointComparison } from './BreakpointComparison';
import { useCanvasPresentation } from './canvasPresentation';
import { ComponentFrames, componentFit, componentRoom, useComponentHeights, useComponentView, VariantCaption } from './ComponentFrames';
import type { ComponentCanvasProps } from './componentCanvas';
export type { ComponentCanvasProps } from './componentCanvas';
import './canvasPresentation.css';
import './componentCanvas.css';

interface Props {
  componentCanvas?: ComponentCanvasProps;
  siteId: string;
  editor: Editor | null;
  mount: (element: HTMLDivElement | null) => void;
  project: Project;
  route: SiteRoute;
  device: Device;
  size: CanvasSize;
  onSizeChange: (size: CanvasSize) => void;
  rulerHost: RefObject<HTMLDivElement | null>;
  settings: CanvasSettings;
  mapsConfigured?: boolean;
  onScaleChange: (percent: number) => void;
  expanded: boolean;
  devices: readonly Device[];
  onSelectDevice: (device: Device) => void;
  onDeselect: () => void;
  preview: boolean;
  visible: boolean;
  drawerOpen: boolean;
  empty: boolean;
  comments?: CanvasComments;
  onAdd: () => void;
  onAddLayout: (position: Position) => void;
  onNavigate: (path: string) => void;
  onElementMenu: OpenElementMenu;
  onElementKey: (event: KeyboardEvent) => void;
}

export function Canvas({ editor, siteId, mount, project, route, device, size, onSizeChange, rulerHost, settings, mapsConfigured, expanded, devices, onScaleChange, onSelectDevice, onDeselect, preview, visible, drawerOpen, empty, comments, onAdd, onAddLayout, onNavigate, onElementMenu, onElementKey, componentCanvas }: Props) {
  const { width, resize } = size;
  const storeSession = useMemo<PreviewShopSession>(() => ({ value: '' }), [siteId, editor]);
  const previewNavigation = useMemo<PreviewNavigation>(() => ({}), [siteId, editor]);
  const stage = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const liveArea = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const measureFrame = useRef<() => void>(undefined);
  const currentSize = useRef(size);
  currentSize.current = size;
  const scrollAnchor = useRef<{ port: HTMLElement; device: Device; size: CanvasSize; left: number; overflow: number }>(undefined);
  const activateFocus = useRef<Device | null>(null);
  const activateVariant = useRef<string | null>(null);
  const [available, setAvailable] = useState(0);
  const [availableHeight, setAvailableHeight] = useState(0);
  const [dragScale, setDragScale] = useState<number>();
  const component = visible && !preview && !comments ? componentCanvas : undefined;
  const comparing = !component && expanded && visible && !preview && !comments;
  const { height: variantHeight, reportHeight } = useComponentHeights(editor, component, width);
  const filterId = 'forma-vision-' + useId().replace(/[^a-z\d_-]/gi, '');
  const resizable = visible && !componentCanvas && !comments;
  const gutter = resizable ? frameGripWidth : 0;
  const activeFitWidth = resizable && resize ? resize.fitWidth : width;
  const surfaceWidth = resizable && resize ? Math.max(width, resize.surfaceWidth) : width;
  const otherWidths = comparing ? devices.reduce((sum, d) => sum + (d === device ? 0 : breakpoints[d].width), 0) : 0;
  const frameRoom = available - 2 * gutter - (comparing ? 24 + Math.max(0, devices.length - 1) * 14 : 0);
  const fit = component ? componentFit(component, width, available, availableHeight, variantHeight) :
    Math.max(1, Math.min(100, Math.floor(100 * frameRoom / (activeFitWidth + otherWidths))));
  const preferredZoom = settings.zoom === 'fit' ? (dragScale ?? fit) : settings.zoom;
  // Keep pointer deltas in the starting scale, but fit the entire wide frame at its new CSS width.
  const fitWideFrame = resizable && resize && 'min' in breakpoints[device] && available > 0;
  const percent = fitWideFrame ? Math.min(preferredZoom, 100 * Math.max(1, frameRoom) / (surfaceWidth + otherWidths)) : preferredZoom;
  const displayedPercent = percent < 1 ? Number(percent.toFixed(1)) : Math.round(percent);
  const scale = percent / 100;
  const surfacePixels = Math.ceil(surfaceWidth * scale) + 2 * gutter;
  const scrollPort = useCallback(() => comparing ? board.current : preview
    ? liveArea.current?.querySelector<HTMLElement>('.site-preview') : viewport.current, [comparing, preview]);
  const captureScroll = useCallback(() => {
    const port = scrollPort();
    if (port) scrollAnchor.current = { port, device, size: currentSize.current, left: port.scrollLeft, overflow: port.scrollWidth - port.clientWidth };
  }, [device, scrollPort]);
  const resizeWidth = useCallback((next: number) => {
    if (!scrollAnchor.current) captureScroll();
    const start = scrollAnchor.current?.size ?? currentSize.current;
    onSizeChange({ width: next, resize: {
      fitWidth: start.resize?.fitWidth ?? start.width,
      surfaceWidth: Math.max(start.resize?.surfaceWidth ?? start.width, start.width),
    } });
  }, [captureScroll, onSizeChange]);
  const cancelResize = useCallback(() => {
    if (scrollAnchor.current?.device === device) onSizeChange(scrollAnchor.current.size);
  }, [device, onSizeChange]);
  const dragZoom = useCallback((value: number | undefined) => {
    if (value !== undefined) captureScroll();
    setDragScale(value);
  }, [captureScroll]);
  useComponentView(board, component, percent);
  const diagnostics = component ? { ...settings, ruler: 'none' as const, guides: 'none' as const } : settings;
  const ruler = diagnostics.ruler !== 'none';
  const metrics = componentRoom(available);
  const activeVariant = component?.variants.find(variant => variant.id === component.active);
  useLayoutEffect(() => { if (visible && available) onScaleChange(displayedPercent); }, [visible, available, displayedPercent, onScaleChange]);
  useCanvasElementMenu(editor, visible && !preview && !comments, onElementMenu, onElementKey);
  useCanvasPresentation(editor, settings, mapsConfigured);
  useLayoutEffect(() => {
    if (!comparing) { activateFocus.current = null; return; }
    if (activateFocus.current !== device || !editor) return;
    activateFocus.current = null;
    editor.Canvas.getFrameEl()?.focus({ preventScroll: true });
  }, [comparing, device, editor]);
  const variantId = component?.active;
  useLayoutEffect(() => {
    if (variantId === undefined) { activateVariant.current = null; return; }
    if (activateVariant.current === variantId) {
      activateVariant.current = null;
      editor?.Canvas.getFrameEl()?.focus({ preventScroll: true });
    }
  }, [variantId, editor]);

  const variablesCss = useMemo(() => siteFontStyles(project.fonts) + variableStyles(project.variableCollections,project.fonts),
    [project.fonts, project.variableCollections]);
  useLayoutEffect(() => {
    if (!editor) return;
    function paint(event?: { el?: HTMLIFrameElement }) {
      const doc = event?.el?.contentDocument ?? editor?.Canvas.getDocument();
      if (!doc?.head) return;
      let sheet = doc.head.querySelector<HTMLStyleElement>('style[data-forma-variables]');
      if (!variablesCss) { sheet?.remove(); return; }
      if (!sheet) {
        sheet = doc.createElement('style');
        sheet.dataset.formaVariables = '';
        doc.head.append(sheet);
      }
      if (sheet.textContent !== variablesCss) sheet.textContent = variablesCss;
    }
    paint();
    editor.on('canvas:frame:load canvas:frame:load:body', paint);
    return () => { editor.off('canvas:frame:load canvas:frame:load:body', paint); };
  }, [editor, variablesCss]);

  useLayoutEffect(() => {
    const area = stage.current;
    const scrollArea = viewport.current;
    if (!visible || !area || !scrollArea) return;
    // Component variants are sized from the board. Measuring the scaled variant
    // itself would feed its shrinking width back into the next fit calculation.
    const port = resizable ? scrollPort() : undefined;
    let frame = 0;
    const queueRefresh = () => {
      if (frame || preview) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (area.clientWidth && editor?.Canvas.getFrameEl()) editor.Canvas.refresh({ spots: true });
      });
    };
    const measure = () => {
      const room = port?.clientWidth || area.clientWidth;
      if (room) setAvailable(Math.max(1, room - 2));
      if (area.clientHeight) setAvailableHeight(area.clientHeight);
      // The drawer can move the canvas without changing the current zoom.
      queueRefresh();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(scrollArea);
    if (port && port !== scrollArea) observer.observe(port);
    scrollArea.addEventListener('scroll', queueRefresh, { passive: true });
    editor?.on('canvas:frame:load:body frame:updated', queueRefresh);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      scrollArea.removeEventListener('scroll', queueRefresh);
      editor?.off('canvas:frame:load:body frame:updated', queueRefresh);
    };
  }, [editor, visible, drawerOpen, preview, resizable, scrollPort, route.path]);

  useLayoutEffect(() => {
    if (resizable && !comparing && !size.resize) {
      const port = scrollPort();
      if (port) port.scrollLeft = 0;
    }
  }, [size, device, resizable, comparing, scrollPort]);

  useLayoutEffect(() => {
    if (!editor || !visible) return;
    if (!preview) {
      editor.Devices.select(device);
      editor.Canvas.setZoom(percent);
    }
    const port = scrollPort(), origin = scrollAnchor.current;
    if (port && origin?.port === port && origin.device === device) {
      // Once a centered frame overflows, half of the extra scroll range belongs on each side.
      port.scrollLeft = origin.left + (port.scrollWidth - port.clientWidth - origin.overflow) / 2;
    }
    if (dragScale === undefined) scrollAnchor.current = undefined;
    if (!preview && editor.Canvas.getFrameEl()) editor.Canvas.refresh({ spots: true });
    measureFrame.current?.();
  }, [editor, device, size, percent, visible, preview, ruler, dragScale, scrollPort]);

  useEffect(() => {
    if (!editor) return;
    let pending = 0;
    const paint = () => {
      const canvas = editor.Canvas.getBody();
      if (canvas) resolveRouteContent(canvas, project, route, 'editor',undefined,editor);
    };
    const requestPaint = () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(paint);
    };
    sampleRecord(editor, route.entry ? { ...route.entry.values, [recordSlug]: route.entry.slug } : {});
    requestPaint();
    editor.on('canvas:frame:load:body component:update component:add', requestPaint);
    return () => {
      cancelAnimationFrame(pending);
      editor.off('canvas:frame:load:body component:update component:add', requestPaint);
    };
  }, [editor, project, route]);

  function onCanvasClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (!editor || !visible || preview || comments || event.defaultPrevented || event.button !== 0) return;
    const frame = editor.Canvas.getFrameEl();
    // The gray surface is an ancestor of the live iframe. Canvas controls and
    // the buttons that activate other breakpoints are separate descendants.
    if (!frame || !(event.target instanceof Element) || !event.target.contains(frame)) return;
    const bounds = frame.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX >= bounds.right || event.clientY < bounds.top || event.clientY >= bounds.bottom) {
      onDeselect();
    }
  }

  return <div className={'canvas-region' + (comments ? ' commenting' : '')} ref={stage} onClick={onCanvasClick}
    data-vision={settings.vision} data-xray={settings.xray} data-edges={settings.edges} data-empty={settings.empty} data-resizing={dragScale !== undefined}
    data-site-resizable={resizable} style={{ '--forma-content-filter': visionFilter(filterId, settings.vision, settings.xray),
      '--frame-grip-width': gutter + 'px', '--frame-preview-space': (gutter + (surfaceWidth - width) * scale / 2) + 'px' } as CSSProperties}>
    <CanvasVision id={filterId} vision={settings.vision} />
    <div ref={board} className="canvas-board" data-expanded={comparing} data-component-canvas={!!component}
      data-orientation={component?.orientation} data-compact-component={component && metrics.compact} aria-label={component ? 'Lienzo del componente ' + component.name : undefined}
      role={component ? 'region' : undefined} style={component ? {
        '--component-board-padding': metrics.padding + 'px', '--component-frame-gap': metrics.gap + 'px',
        '--component-frame-count': component.variants.length,
      } as CSSProperties : undefined}>
      <div className="canvas-board-track">
      <div className={'canvas-breakpoint-frame canvas-live-frame' + (component ? ' canvas-variant-frame' : '')}
        data-breakpoint={device} data-variant-id={component?.active} data-active="true" style={{
        order: component ? component.variants.findIndex(v => v.id === component.active) : comparing ? devices.indexOf(device) : undefined,
        '--tile-width': surfacePixels + 'px', '--variant-width': Math.ceil(width * scale) + 'px',
      } as CSSProperties}>
        {comparing && <BreakpointCaption device={device} width={width} scale={scale} />}
        {component && <VariantCaption id={component.active} name={activeVariant?.name ?? 'Base'} naming={component.naming} />}
        <div className={'canvas-live-area' + (ruler ? ' has-ruler' : '')} ref={liveArea}
          style={component ? { height: Math.max(1, Math.ceil(variantHeight(component.active) * scale)) } : undefined}>
          <div className="design-viewport" ref={viewport} hidden={preview} tabIndex={comments ? 0 : undefined}
            role={comments ? 'region' : undefined} aria-label={comments ? 'Lienzo de comentarios. Pulsa Intro para comentar en el centro.' : undefined}>
            <div ref={mount} className="grapes-mount" aria-label="Lienzo de la página"
              style={{ minWidth: surfacePixels, '--forma-frame-width': width + 'px', '--frame-height': `${100 / scale}%` } as CSSProperties} />
            {!component && editor && visible && !preview && !comments && <SectionLayoutGuide editor={editor} viewport={viewport} onOpen={onAddLayout} />}
            {!component && empty && settings.empty && editor && !comments && <div className="empty-canvas"><div role="group" aria-label="Añadir al lienzo">
              <button type="button" aria-haspopup="dialog" onClick={() => onAddLayout({ targetId: null, side: 'inside' })}><Plus size={15} /> Agregar layout</button>
              <button type="button" onClick={onAdd}>Agregar un elemento</button>
            </div></div>}
          </div>
          {comments && editor && visible && !preview && <CommentCanvas key={JSON.stringify([route.page.id, route.entry?.id])}
            editor={editor} siteId={siteId} pageId={route.page.id} viewport={viewport} comments={comments} />}
          {preview && editor && <Preview key={route.path} siteId={siteId} storeSession={storeSession} navigation={previewNavigation} editor={editor} project={project} route={route}
            width={width} scale={scale} textSize={settings.textSize} trackPointer={settings.ruler === 'crosshair'} onNavigate={onNavigate} />}
          {editor && visible && <CanvasDiagnostics editor={editor} area={liveArea} measureFrame={measureFrame} settings={diagnostics} preview={preview}
            editable={!preview && !comments} width={width}
            resize={resizable ? { device, range: breakpointWidthRange(device, devices),
              rulerHost: !comparing && settings.toolbar === 'top' ? rulerHost : undefined,
              onWidth: resizeWidth, onCancel: cancelResize, onDragScale: dragZoom } : undefined} />}
        </div>
      </div>
      {comparing && editor && <BreakpointComparison editor={editor} project={project} route={route} devices={devices}
        active={device} scale={scale} textSize={settings.textSize} onSelect={value => { activateFocus.current = value; onSelectDevice(value); }} />}
      {component && <ComponentFrames component={component} width={width} scale={scale} textSize={settings.textSize} compact={metrics.compact}
        height={variantHeight} reportHeight={reportHeight} onSelect={id => { activateVariant.current = id; component.onActivate(id); }} />}
      </div>
    </div>
  </div>;
}

function Preview({ editor, siteId, project, route, width, scale, textSize, trackPointer, onNavigate, storeSession, navigation }: {
  storeSession: PreviewShopSession; navigation: PreviewNavigation;
  editor: Editor; siteId: string; project: Project; route: SiteRoute; width: number; scale: number; textSize: number; trackPointer: boolean; onNavigate: (path: string) => void;
}) {
  const output = useMemo(() => previewSite(editor, project, route), [editor, project, route]);
  const language = siteLanguage(project.language) || 'es';
  return <ScriptPreview siteId={siteId} storeSession={storeSession} navigation={navigation} output={output} language={language} width={width} scale={scale}
    textSize={textSize} trackPointer={trackPointer} onNavigate={onNavigate} />;
}
