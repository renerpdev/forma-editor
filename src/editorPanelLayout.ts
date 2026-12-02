import { useRef, useState } from 'react';

interface EditorPanelLayout {
  pinned: boolean;
  width?: number;
  inspectorWidth?: number;
}

export const panelWidthLimits = {
  left: { min: 200, max: 420 },
  right: { min: 240, max: 480 },
};
export type PanelSide = keyof typeof panelWidthLimits;

export function clampPanelWidth(width: number, side: PanelSide, max = panelWidthLimits[side].max) {
  return Math.max(panelWidthLimits[side].min, Math.min(max, Math.round(width)));
}

function savedWidth(width: unknown, side: PanelSide) {
  return typeof width === 'number' && Number.isFinite(width) ? clampPanelWidth(width, side) : undefined;
}

function readLayout(key: string): EditorPanelLayout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<EditorPanelLayout> | null;
    return {
      pinned: saved?.pinned !== false,
      width: savedWidth(saved?.width, 'left'),
      inspectorWidth: savedWidth(saved?.inspectorWidth, 'right'),
    };
  } catch { return { pinned: true }; }
}

export function useEditorPanelLayout(actor = 'local') {
  // Reuse the storage key that already contains the drawer preferences.
  const key = 'forma.editor.left-panel:' + actor;
  const [layout, setLayout] = useState(() => readLayout(key));
  const current = useRef(layout);
  function change(patch: Partial<EditorPanelLayout>, remember = true) {
    const next = { ...current.current, ...patch };
    current.current = next;
    setLayout(next);
    if (!remember) return;
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the active layout in memory. */ }
  }
  return { layout, change };
}
