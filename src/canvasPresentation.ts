import { useLayoutEffect } from 'react';
import type { Editor } from 'grapesjs';
import { observeCanvasFrame } from './canvasFrame';
import type { CanvasSettings } from './canvasSettings';

export function textSizeCss(size: number) {
  return size === 16 || !Number.isFinite(size) ? '' : ':where(html){font-size:' + Math.max(1, Math.min(512, size)) + 'px}';
}

// Replaced content and native controls have a visual body even when they have no children.
const emptyContainer = ':where([data-gjs-type]:not(body,img,svg,path,br,hr,video,audio,iframe,embed,object,canvas,input,textarea,select,button,progress,meter,source,track,picture,link,meta,style,script,[data-gjs-type="forma-code-embed"],[data-gjs-type="forma-youtube"],[data-widget="google-map"])):empty';

const mapCanvasStyles = `
:where([data-widget="google-map"]) { position: relative; overflow: hidden; background-color: #e4e9ee; color: transparent; }
[data-widget="google-map"]::before {
  content: ''; position: absolute; inset-block-start: 44%; inset-inline-start: 50%; transform: translate(-50%, -50%);
  inline-size: 48px; block-size: 48px; background: #667888; pointer-events: none;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill-rule='evenodd' d='M12 2a8 8 0 0 0-8 8c0 5 8 12 8 12s8-7 8-12a8 8 0 0 0-8-8zm0 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'/%3E%3C/svg%3E") center / contain no-repeat;
}
[data-widget="google-map"]::after {
  content: 'Mapa de Google'; position: absolute; inset-inline: 8px; inset-block-end: 10px; inline-size: fit-content;
  max-inline-size: calc(100% - 16px); margin-inline: auto; padding: 6px 9px; border-radius: 4px;
  color: #354653; background: #f6f8fa; font: 500 12px/1.4 system-ui, sans-serif; text-align: center;
  overflow-wrap: anywhere; pointer-events: none;
}
html[data-forma-map-state="missing"] [data-widget="google-map"]::after {
  content: 'Conectá Google Maps en Ajustes del sitio → Integraciones.';
}
`;

export function useCanvasPresentation(editor: Editor | null, settings: CanvasSettings, mapsConfigured?: boolean) {
  const { edges, empty, textSize } = settings;
  useLayoutEffect(() => {
    if (!editor) return;
    return observeCanvasFrame(editor, (_frame, doc) => {
      if (!doc.head || !doc.documentElement) return () => {};
      const root = doc.documentElement;
      const sheet = doc.createElement('style');
      sheet.dataset.formaCanvasView = '';
      root.dataset.formaCanvasEdges = String(edges);
      root.dataset.formaCanvasEmpty = String(empty);
      root.dataset.formaMapState = mapsConfigured === undefined ? 'unknown' : mapsConfigured ? 'configured' : 'missing';
      sheet.textContent = textSizeCss(textSize) + '\n' + (empty
        ? emptyContainer + '{min-inline-size:8px;min-block-size:8px;outline:1px dashed #959eaa;outline-offset:-1px}'
        : emptyContainer + '{visibility:hidden!important;pointer-events:none!important}') + mapCanvasStyles;
      doc.head.append(sheet);
      return () => {
        sheet.remove();
        delete root.dataset.formaCanvasEdges;
        delete root.dataset.formaCanvasEmpty;
        delete root.dataset.formaMapState;
      };
    });
  }, [editor, edges, empty, textSize, mapsConfigured]);
}
