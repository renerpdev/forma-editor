import type { CanvasFrameEventProps, Editor, Frame } from 'grapesjs';

export type CanvasPoint = { x: number; y: number };

export function modelAt(editor: Editor, target: EventTarget | null) {
  if (!target || !('nodeType' in target)) return;
  for (let node = target as Node | null; node; node = node.parentNode) {
    const component = editor.Utils.helpers.getComponentModel(node);
    if (component?.get('selectable') && !component.get('locked') && !component.is('data-variable') && !component.is('textnode')) return component;
  }
}

function frameSpace(frame: HTMLIFrameElement) {
  const rect = frame.getBoundingClientRect();
  return {
    rect,
    scaleX: frame.offsetWidth && rect.width ? rect.width / frame.offsetWidth : 1,
    scaleY: frame.offsetHeight && rect.height ? rect.height / frame.offsetHeight : 1,
  };
}

export function fromFrame(frame: HTMLIFrameElement, x: number, y: number): CanvasPoint {
  const { rect, scaleX, scaleY } = frameSpace(frame);
  return { x: rect.left + (x + frame.clientLeft) * scaleX, y: rect.top + (y + frame.clientTop) * scaleY };
}

export function toFrame(frame: HTMLIFrameElement, x: number, y: number): CanvasPoint {
  const { rect, scaleX, scaleY } = frameSpace(frame);
  return { x: (x - rect.left) / scaleX - frame.clientLeft, y: (y - rect.top) / scaleY - frame.clientTop };
}

export function observeCanvasFrame(editor: Editor, bind: (frame: HTMLIFrameElement, doc: Document) => () => void) {
  let attached: { model?: Frame; cleanup: () => void } | undefined;
  const disconnect = (event?: { frame: Frame }) => {
    if (event && event.frame !== attached?.model) return;
    attached?.cleanup();
    attached = undefined;
  };
  const connect = (event?: CanvasFrameEventProps) => {
    const selected = editor.Pages.getSelected()?.getMainFrame();
    if (event?.model && selected && event.model !== selected) return;
    const el = event?.el ?? editor.Canvas.getFrameEl();
    const doc = el?.contentDocument;
    if (!el || !doc) return;
    // GrapesJS reopens the document during load, clearing even listeners on a reused Document.
    disconnect();
    attached = { model: event?.model ?? selected, cleanup: bind(el, doc) };
  };
  const loads = 'canvas:frame:load canvas:frame:load:body';
  editor.on(loads, connect);
  editor.on('canvas:frame:unload', disconnect);
  connect();
  return () => {
    editor.off(loads, connect);
    editor.off('canvas:frame:unload', disconnect);
    disconnect();
  };
}
