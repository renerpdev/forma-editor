import { useLayoutEffect, useRef } from 'react';
import type { Component, Editor } from 'grapesjs';
import { fromFrame, modelAt, observeCanvasFrame, type CanvasPoint } from './canvasFrame';

export type ContextPoint = CanvasPoint;
export type OpenElementMenu = (node: Component, point: ContextPoint, returnFocus?: HTMLElement) => void;
export const menuKey = (event: { key: string; shiftKey: boolean }) => event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');

export function useCanvasElementMenu(editor: Editor | null, active: boolean, open: OpenElementMenu, onKey?: (event: KeyboardEvent) => void) {
  const actions = useRef({ open, onKey });
  useLayoutEffect(() => { actions.current = { open, onKey }; }, [open, onKey]);
  useLayoutEffect(() => {
    if (!editor || !active) return;
    return observeCanvasFrame(editor, (frame, doc) => {
      const context = (event: MouseEvent) => {
        if ((event.target as Element | null)?.closest?.('[contenteditable]:not([contenteditable="false"])')) return;
        const component = modelAt(editor, event.target) ?? editor.getWrapper();
        if (!component || !doc.body?.contains(event.target as Node)) return;
        event.preventDefault();
        event.stopPropagation();
        actions.current.open(component, fromFrame(frame, event.clientX, event.clientY), frame);
      };
      const keydown = (event: KeyboardEvent) => {
        if (event.defaultPrevented || (event.target as Element | null)?.closest?.('[contenteditable]:not([contenteditable="false"])')) return;
        if (!menuKey(event)) { actions.current.onKey?.(event); return; }
        const component = editor.getSelected() ?? modelAt(editor, event.target) ?? editor.getWrapper();
        if (!component) return;
        event.preventDefault();
        event.stopPropagation();
        const box = component.getEl()?.getBoundingClientRect();
        actions.current.open(component, fromFrame(frame, (box?.left ?? 0) + 10, (box?.top ?? 0) + 10), frame);
      };
      doc.addEventListener('contextmenu', context, true);
      doc.addEventListener('keydown', keydown, true);
      return () => {
        doc.removeEventListener('contextmenu', context, true);
        doc.removeEventListener('keydown', keydown, true);
      };
    });
  }, [editor, active]);
}
