import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { CommandEventBeforeData, Component, Editor } from 'grapesjs';
import { Check, MessageCircle, Plus } from 'lucide-react';
import { fromFrame, observeCanvasFrame, toFrame, type CanvasPoint } from './canvasFrame';
import { anchorPoint, clamp, draftAt, revealComment } from './commentGeometry';
import { anchorKey, type CommentDraft, type CommentFocus, type CommentThread } from './comments';
import { CommentConversation } from './CommentsPanel';
import { CommentForm } from './CommentForm';
import type { CommentContent } from '../shared/commentMentions';
import { controlTip } from './controlTip';

export interface CanvasComments {
  threads: CommentThread[];
  focus: CommentFocus | null;
  onSelect: (thread: CommentThread | null) => void;
  onPost: (draft: CommentDraft, value: CommentContent) => void;
  onReply: (thread: CommentThread, value: CommentContent) => void;
  onResolve: (thread: CommentThread) => void;
  onExit: () => void;
}
const cursorSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26"><path d="M4 21.5l1.2-5A8.5 8.5 0 0 1 3 11c0-5 4.3-8.5 10-8.5S23 6 23 11s-4.3 8.5-10 8.5a12 12 0 0 1-4.2-.7z" fill="white" stroke="#172332" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 11h8m-4-4v8" fill="none" stroke="#2365b8" stroke-width="1.6" stroke-linecap="round"/></svg>';
const cursor = 'url("data:image/svg+xml,' + encodeURIComponent(cursorSvg) + '") 4 22, crosshair';
const designCommands = ['component-delete', 'paste', 'copy', 'component-prev', 'component-next', 'component-enter', 'component-exit']
  .map(name => 'command:run:before:core:' + name).join(' ');
interface Positions { width: number; height: number; popupHeight: number; pins: Map<string, CanvasPoint>; draft?: CanvasPoint }

export function CommentCanvas({ editor, siteId, pageId, viewport, comments }: {
  editor: Editor; siteId: string; pageId: string; viewport: RefObject<HTMLDivElement | null>; comments: CanvasComments;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<CommentDraft>();
  const [positions, setPositions] = useState<Positions>();
  const live = useRef({ comments, draft });
  const refresh = useRef<() => void>(undefined);
  // A cloud sync can replace the page model and its iframe while keeping the same page ID.
  const root = editor.Pages.get(pageId)?.getMainComponent();
  const thread = comments.threads.find(item => item.id === comments.focus?.threadId && comments.focus.pageId === pageId);
  useLayoutEffect(() => {
    live.current = { comments, draft };
    refresh.current?.();
  }, [comments, draft]);
  useLayoutEffect(() => { if (comments.focus) setDraft(undefined); }, [comments.focus]);

  useLayoutEffect(() => {
    const overlay = layer.current;
    const area = viewport.current;
    if (!overlay || !area || !root) return;
    area.style.setProperty('--comment-cursor', cursor);
    let frameTick = 0;
    let frame: HTMLIFrameElement | undefined;
    let doc: Document | undefined;
    let visited: CommentFocus | null = null;
    let requested: CommentFocus | null = null;
    let followLayout = false;
    let targets: Map<string, Component> | undefined;
    const measure = () => {
      frameTick = 0;
      if (!frame || !doc?.body || root.getEl()?.ownerDocument !== doc) return;
      const { comments: state, draft } = live.current;
      if (!targets) {
        const found = new Map<string, Component>();
        root.onAll(node => { const key = node.get(anchorKey); if (key) found.set(key, node); });
        targets = found;
      }
      const focus = state.focus;
      if (requested !== focus) { requested = focus; followLayout = !!focus?.scroll; }
      if (followLayout && focus?.pageId === pageId && focus !== visited && frame.clientWidth && frame.clientHeight) {
        const thread = state.threads.find(item => item.id === focus.threadId);
        if (thread) {
          revealComment(frame, doc, area, thread.anchor, targets.get(thread.anchor.target?.key ?? ''));
          visited = focus;
        }
      }
      const box = overlay.getBoundingClientRect();
      const local = (point: CanvasPoint) => {
        const screen = fromFrame(frame!, point.x, point.y);
        return { x: screen.x - box.left, y: screen.y - box.top };
      };
      const pins = new Map<string, CanvasPoint>();
      for (const thread of state.threads) {
        pins.set(thread.id, local(anchorPoint(frame, doc, thread.anchor, targets.get(thread.anchor.target?.key ?? ''))));
      }
      setPositions({ width: overlay.clientWidth, height: overlay.clientHeight, popupHeight: popup.current?.offsetHeight ?? 0, pins,
        draft: draft && local(anchorPoint(frame, doc, draft.anchor, draft.element)) });
    };
    const queue = () => { if (!frameTick) frameTick = requestAnimationFrame(measure); };
    refresh.current = queue;
    const invalidate = () => { targets = undefined; queue(); };
    const geometryChanged = () => { if (followLayout) visited = null; queue(); };
    const stopFollowing = () => { followLayout = false; };
    const place = (point: CanvasPoint, target: EventTarget | null) => {
      if (!frame || !doc || root.getEl()?.ownerDocument !== doc) return;
      live.current.comments.onSelect(null);
      setDraft(draftAt(editor, frame, doc, point, target));
    };
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation();
        if (live.current.draft || live.current.comments.focus) { setDraft(undefined); live.current.comments.onSelect(null); }
        else live.current.comments.onExit();
      } else if (event.key === 'Enter' && frame && doc) {
        event.preventDefault(); event.stopImmediatePropagation();
        const box = area!.getBoundingClientRect();
        const point = toFrame(frame, box.left + box.width / 2, box.top + box.height / 2);
        place(point, doc.elementFromPoint?.(point.x, point.y) ?? doc.body);
      }
    }
    const block = (event: Event) => {
      event.stopImmediatePropagation();
      if (event.type !== 'pointerdown' || (event as PointerEvent).pointerType !== 'touch') event.preventDefault();
    };
    const outsideClick = (event: MouseEvent) => {
      if (event.button !== 0 || !frame || !doc) return;
      block(event);
      const point = toFrame(frame, event.clientX, event.clientY);
      place(point, doc.elementFromPoint?.(point.x, point.y) ?? null);
    };
    const watch = new ResizeObserver(geometryChanged);
    watch.observe(overlay);
    const disconnect = observeCanvasFrame(editor, (el, document) => {
      frame = el; doc = document; visited = null; targets = undefined;
      const win = document.defaultView;
      const sheet = document.createElement('style');
      sheet.dataset.formaCommentMode = '';
      sheet.textContent = 'html,html *{cursor:' + cursor + '!important} iframe,object,embed,:disabled{pointer-events:none!important}';
      document.head?.append(sheet);
      const pointer = (event: MouseEvent) => {
        if (event.button !== 0) return;
        block(event);
        place({ x: event.clientX, y: event.clientY }, event.target);
      };
      // Capture inside the iframe, before links, drag handles and the rich-text editor.
      const guarded = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'contextmenu', 'dragstart'];
      for (const type of guarded) win?.addEventListener(type, block, true);
      win?.addEventListener('click', pointer, true);
      win?.addEventListener('keydown', keydown, true);
      win?.addEventListener('scroll', queue, true);
      win?.addEventListener('wheel', stopFollowing, { capture: true, passive: true });
      win?.addEventListener('touchstart', stopFollowing, { capture: true, passive: true });
      document.addEventListener('load', geometryChanged, true);
      watch.observe(el);
      if (document.body) watch.observe(document.body);
      queue();
      return () => {
        for (const type of guarded) win?.removeEventListener(type, block, true);
        win?.removeEventListener('click', pointer, true);
        win?.removeEventListener('keydown', keydown, true);
        win?.removeEventListener('scroll', queue, true);
        win?.removeEventListener('wheel', stopFollowing, true);
        win?.removeEventListener('touchstart', stopFollowing, true);
        document.removeEventListener('load', geometryChanged, true);
        watch.unobserve(el);
        if (document.body) watch.unobserve(document.body);
        sheet.remove();
        frame = undefined; doc = undefined;
      };
    });
    area.addEventListener('wheel', stopFollowing, { passive: true });
    area.addEventListener('touchstart', stopFollowing, { passive: true });
    area.addEventListener('click', outsideClick, true);
    area.addEventListener('keydown', keydown);
    area.addEventListener('scroll', queue, { passive: true });
    const modelEvents = 'component:mount component:add component:remove component:update:formaCommentAnchor';
    const layoutEvents = 'frame:updated canvas:refresh styleable:change component:update';
    // GrapesJS forwards frame shortcuts to the host, including Delete on a previously selected element.
    const keepDesign = ({ options }: CommandEventBeforeData) => { options.abort = true; };
    editor.on(designCommands, keepDesign);
    editor.on(modelEvents, invalidate);
    editor.on(layoutEvents, queue);
    return () => {
      disconnect(); watch.disconnect(); cancelAnimationFrame(frameTick);
      refresh.current = undefined;
      editor.off(designCommands, keepDesign);
      editor.off(modelEvents, invalidate); editor.off(layoutEvents, queue);
      area.removeEventListener('wheel', stopFollowing);
      area.removeEventListener('touchstart', stopFollowing);
      area.removeEventListener('click', outsideClick, true);
      area.removeEventListener('keydown', keydown);
      area.removeEventListener('scroll', queue);
      area.style.removeProperty('--comment-cursor');
    };
  }, [editor, pageId, root, viewport]);

  const draftPoint = !thread && draft ? positions?.draft : undefined;
  const active = thread ? positions?.pins.get(thread.id) : draftPoint;
  const open = !!active;
  const pinEdges = (point: CanvasPoint) => ({
    'data-right': point.x > (positions?.width ?? 0) - 23 || undefined,
    'data-below': point.y < 23 || undefined,
  });
  useLayoutEffect(() => {
    const element = popup.current;
    if (!element) return;
    const observer = new ResizeObserver(() => refresh.current?.());
    observer.observe(element);
    refresh.current?.();
    return () => observer.disconnect();
  }, [open, thread?.id]);

  function close() {
    setDraft(undefined);
    comments.onSelect(null);
    viewport.current?.focus({ preventScroll: true });
  }
  const width = Math.min(328, Math.max(0, (positions?.width ?? 0) - 12));
  const height = positions?.popupHeight || (thread ? 214 : 92);
  const below = (active?.y ?? 0) + 12;
  const top = below + height <= (positions?.height ?? 0) - 6 ? below : (active?.y ?? 0) - height - 14;
  return <div className="comment-overlay" ref={layer}>
    {comments.threads.map(item => {
      const point = positions?.pins.get(item.id);
      if (!point || !positions || point.x < 0 || point.x > positions.width || point.y < 0 || point.y > positions.height) return null;
      const selected = item.id === thread?.id;
      return <button type="button" key={item.id} className="comment-pin" {...pinEdges(point)} style={{ left: point.x, top: point.y }} aria-expanded={selected}
        aria-label={'Abrir comentario «' + item.messages[0].text + '»'} {...controlTip(item.messages[0].text)}
        onClick={() => { setDraft(undefined); comments.onSelect(item); }}>{item.resolved ? <Check size={14} /> : <MessageCircle size={14} />}</button>;
    })}
    {draftPoint && <span className="comment-pin draft-pin" {...pinEdges(draftPoint)} aria-hidden="true" style={{ left: draftPoint.x, top: draftPoint.y }}><Plus size={14} /></span>}
    {active && positions && <div ref={popup} className="comment-popover" role="dialog" aria-label={thread ? 'Conversación' : 'Nuevo comentario'}
      style={{ width, left: clamp(active.x + 10, 6, positions.width - width - 6), top: clamp(top, 6, positions.height - height - 6) }}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
      {thread ? <CommentConversation siteId={siteId} key={thread.id} thread={thread} focusMessage={comments.focus?.messageId} onReply={value => comments.onReply(thread, value)} onResolve={() => comments.onResolve(thread)} onClose={close} /> :
        draft && <CommentForm siteId={siteId} onClose={close} onPost={value => { comments.onPost(draft, value); setDraft(undefined); }} />}
    </div>}
  </div>;
}
