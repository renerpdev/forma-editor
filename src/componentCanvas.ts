import type { Component, Editor } from 'grapesjs';
import type { VariantNaming } from './VariantName';

export type ComponentFrameOrientation = 'vertical' | 'horizontal';

export interface ComponentCanvasProps {
  name: string;
  variants: readonly { id: string; name: string }[];
  active: string;
  onActivate: (id: string) => void;
  onAdd: () => void;
  naming: VariantNaming;
  orientation: ComponentFrameOrientation;
  renderReference: (id: string) => string;
  root: Component;
  resetViewKey?: number;
}

export interface ComponentCanvasToolbarProps {
  editor: Editor | null;
  orientation: ComponentFrameOrientation;
  onOrientation: (orientation: ComponentFrameOrientation) => void;
  onReset: () => void;
}

const zoomLevels = [1, 5, 10, 15, 25, 33, 50, 67, 75, 100, 125, 150, 175, 200, 250, 300, 400];
export function nextComponentZoom(current: number, direction: 1 | -1) {
  return direction > 0 ? zoomLevels.find(level => level > current) ?? 400 :
    zoomLevels.findLast(level => level < current) ?? 1;
}
