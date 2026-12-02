import type { Component, Editor } from 'grapesjs';
import { anchorKey, type CommentAnchor, type CommentDraft } from './comments';
import { fromFrame, modelAt, type CanvasPoint } from './canvasFrame';
import { listType } from './collectionList';
import { id } from './model';

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

function pageSpace(frame: HTMLIFrameElement, doc: Document) {
  const scroller = doc.scrollingElement ?? doc.documentElement;
  const width = Math.max(1, frame.clientWidth, doc.documentElement.clientWidth, scroller.scrollWidth);
  return { scroller, width };
}

export function draftAt(editor: Editor, frame: HTMLIFrameElement, doc: Document, point: CanvasPoint, target: EventTarget | null): CommentDraft {
  const { scroller, width } = pageSpace(frame, doc);
  const anchor: CommentAnchor = { x: (point.x + scroller.scrollLeft) / width, y: point.y + scroller.scrollTop };
  let element = modelAt(editor, target);
  // Rows of a CMS list can be regenerated. Its outer list has a persistent model.
  for (const parent of element?.parents() ?? []) if (parent.is(listType)) element = parent;
  const box = element?.getEl()?.getBoundingClientRect();
  if (element && !element.is('wrapper') && box?.width && box.height) {
    anchor.target = { key: element.get(anchorKey) || id(),
      x: clamp((point.x - box.left) / box.width, 0, 1), y: clamp((point.y - box.top) / box.height, 0, 1) };
    return { anchor, element };
  }
  return { anchor };
}

export function anchorPoint(frame: HTMLIFrameElement, doc: Document, anchor: CommentAnchor, element?: Component): CanvasPoint {
  const el = element?.getEl();
  const box = el?.ownerDocument === doc && el.isConnected ? el.getBoundingClientRect() : undefined;
  if (anchor.target && box?.width && box.height) {
    return { x: box.left + anchor.target.x * box.width, y: box.top + anchor.target.y * box.height };
  }
  const { scroller, width } = pageSpace(frame, doc);
  const height = Math.max(frame.clientHeight, scroller.scrollHeight, doc.body?.scrollHeight ?? 0);
  const y = height > 0 ? clamp(anchor.y, 0, height - 1) : anchor.y;
  return { x: anchor.x * width - scroller.scrollLeft, y: y - scroller.scrollTop };
}

function centerScroll(el: Element, dx: number, dy: number, width = el.clientWidth, height = el.clientHeight) {
  if (el.scrollWidth > width) el.scrollLeft = clamp(el.scrollLeft + dx, 0, el.scrollWidth - width);
  if (el.scrollHeight > height) el.scrollTop = clamp(el.scrollTop + dy, 0, el.scrollHeight - height);
}

export function revealComment(frame: HTMLIFrameElement, doc: Document, viewport: HTMLElement, anchor: CommentAnchor, target?: Component) {
  const { scroller } = pageSpace(frame, doc);
  const point = () => anchorPoint(frame, doc, anchor, target);
  for (let el = target?.getEl()?.parentElement; el && el !== doc.body && el !== scroller; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) continue;
    const current = point();
    const box = el.getBoundingClientRect();
    centerScroll(el, current.x - box.left - el.clientWidth / 2, current.y - box.top - el.clientHeight / 2);
  }
  const current = point();
  centerScroll(scroller, current.x - frame.clientWidth / 2, current.y - frame.clientHeight * .4, frame.clientWidth, frame.clientHeight);
  const after = point();
  const screen = fromFrame(frame, after.x, after.y);
  const box = viewport.getBoundingClientRect();
  centerScroll(viewport, screen.x - box.left - viewport.clientWidth / 2, screen.y - box.top - viewport.clientHeight * .4);
}
