import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { MessageCircle, Plus } from 'lucide-react';
import type { Editor } from 'grapesjs';
import { previewSite, type SiteRoute } from './render';
import type { Project } from './model';
import type { CommentAnchor, CommentThread } from './comments';
import { inertPageDocument } from './inertPageDocument';

interface Props {
  editor: Editor;
  project: Project;
  route: SiteRoute;
  threads?: CommentThread[];
  draft?: CommentAnchor;
  onPlace?: (anchor: CommentAnchor) => void;
  onSelect?: (thread: CommentThread) => void;
  focused?: string;
  paperRef: RefObject<HTMLDivElement | null>;
}

export function DraftPageView({ editor, project, route, threads = [], draft, focused, onPlace, onSelect, paperRef }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const cleanup = useRef<() => void>(() => {});
  const place = useRef(onPlace);
  place.current = onPlace;
  const source = useMemo(() => inertPageDocument(previewSite(editor, project, route), project.language, { pageStyles: true }), [editor, project, route]);
  const [height, setHeight] = useState(560);
  const ready = useCallback(() => {
    cleanup.current();
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    const size = () => setHeight(Math.max(560, doc.body.scrollHeight, Math.ceil(doc.body.getBoundingClientRect().height)));
    const observer = new ResizeObserver(size);
    observer.observe(doc.body); size();
    const click = (event: MouseEvent) => {
      event.preventDefault(); event.stopImmediatePropagation();
      const width = Math.max(1, doc.documentElement.clientWidth);
      place.current?.({ x: Math.max(0, Math.min(1, event.clientX / width)), y: Math.max(0, event.clientY + doc.documentElement.scrollTop) });
    };
    doc.addEventListener('click', click, true);
    cleanup.current = () => { observer.disconnect(); doc.removeEventListener('click', click, true); };
  }, []);
  useEffect(() => () => cleanup.current(), []);
  return <div className="restricted-scroll"><div className="restricted-paper" ref={paperRef}>
    <iframe ref={frame} className="restricted-frame" title="Borrador del sitio" sandbox="allow-same-origin"
      tabIndex={-1} srcDoc={source} onLoad={ready} style={{ height }} />
    {threads.map(thread => <button key={thread.id} type="button" className="comment-pin restricted-pin"
      aria-label={'Abrir comentario «' + thread.messages[0].text + '»'} aria-pressed={thread.id === focused}
      style={{ left: (Math.max(0, Math.min(1, thread.anchor.x)) * 100) + '%', top: Math.max(18, Math.min(height, thread.anchor.y)) }}
      onClick={() => onSelect?.(thread)}><MessageCircle size={14} /></button>)}
    {draft && <span aria-hidden="true" className="comment-pin draft-pin restricted-pin"
      style={{ left: draft.x * 100 + '%', top: Math.max(18, Math.min(height, draft.y)) }}><Plus size={14} /></span>}
  </div></div>;
}
