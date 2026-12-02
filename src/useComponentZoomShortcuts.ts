import { useEffect, useRef } from 'react';
import type { Editor } from 'grapesjs';
import { observeCanvasFrame } from './canvasFrame';

export type ComponentZoomCommand = 'in' | 'out' | '100' | 'reset' | 'fit';

export function useComponentZoomShortcuts(editor: Editor | null, run: (command: ComponentZoomCommand) => void) {
  const latest = useRef(run);
  useEffect(() => { latest.current = run; }, [run]);
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || event.altKey || document.querySelector('dialog:modal')) return;
      const target = event.target as Element | null;
      if (target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=dialog], [role=menu]')) return;
      let cmd: ComponentZoomCommand | undefined;
      if (event.ctrlKey || event.metaKey) {
        if (event.key === '+' || event.key === '=' || event.code === 'NumpadAdd') cmd = 'in';
        else if (event.key === '-' || event.code === 'NumpadSubtract') cmd = 'out';
        else if (!event.shiftKey && (event.key === '0' || event.code === 'Numpad0')) cmd = '100';
      } else if (event.shiftKey) {
        if (event.code === 'Digit2' || event.key === '2' || event.key === '@') cmd = 'reset';
        if (event.code === 'Digit3' || event.key === '3' || event.key === '#') cmd = 'fit';
      }
      if (!cmd) return;
      event.preventDefault(); event.stopPropagation(); latest.current(cmd);
    }
    window.addEventListener('keydown', keydown, true);
    const unbind = editor && observeCanvasFrame(editor, (_frame, doc) => {
      doc.addEventListener('keydown', keydown, true);
      return () => doc.removeEventListener('keydown', keydown, true);
    });
    return () => { unbind?.(); window.removeEventListener('keydown', keydown, true); };
  }, [editor]);
}
