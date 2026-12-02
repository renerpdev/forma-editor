import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from 'grapesjs';
import { MessageSquarePlus } from 'lucide-react';
import { CommentsPanel, CommentConversation } from './CommentsPanel';
import { CommentForm } from './CommentForm';
import { newCommentMessage, newCommentThread, threadMentionsUser, type CommentAnchor, type CommentThread } from './comments';
import type { CommentContent, CommentLocation } from '../shared/commentMentions';
import { cloudUser } from './cloudClient';
import { DraftPageView } from './DraftPageView';
import type { Project } from './model';
import type { SiteRoute } from './render';
import { deviceForWidth } from '../shared/breakpoints';
import type { SaveScopedChange } from './useScopedSite';

export function ReviewWorkspace({ siteId, initialComment, editor, project, route, onVisit, save, complete, temporaryComments = false }: {
  siteId: string; initialComment?: CommentLocation;
  editor: Editor; project: Project; route: SiteRoute; onVisit: (pageId: string, entryId?: string) => void; save: SaveScopedChange; complete: boolean;
  temporaryComments?: boolean;
}) {
  const [selection, setSelection] = useState<{ page: string; thread: string; message?: string }>();
  const [draft, setDraft] = useState<{ page: string; entry?: string; anchor: CommentAnchor }>();
  const [showResolved, setShowResolved] = useState(false);
  const [onlyMentions,setOnlyMentions] = useState(false);
  const [missing,setMissing] = useState(false);
  const opened = useRef<string>(undefined);
  const [showList, setShowList] = useState(true);
  const paper = useRef<HTMLDivElement>(null);
  const [temporaryThreads, setTemporaryThreads] = useState(() => new Map<string, CommentThread[]>());
  const latestThreads = useRef(temporaryThreads);
  const page = route.page;
  const writable = complete || temporaryComments;
  const pageThreads = temporaryThreads.get(page.id) ?? page.comments ?? [];
  const commentProject = useMemo(() => !temporaryThreads.size ? project : {
    ...project, pages: project.pages.map(item => {
      const comments = temporaryThreads.get(item.id);
      return comments ? { ...item, comments } : item;
    }),
  }, [project, temporaryThreads]);
  const entry = route.entry?.id;
  const entries = project.collections.find(c=>c.id===page.collectionId)?.entries;
  // The first cached snapshot can still show an open thread that the team has since resolved.
  const selectedThread = selection?.page === page.id ? pageThreads.find(t=>t.id===selection.thread) : undefined;
  const includeResolved = showResolved || !!selectedThread?.resolved;
  const threads = pageThreads.filter(t => (!t.resolved || includeResolved) && (!onlyMentions || threadMentionsUser(t,cloudUser()?.id)) && (!t.entryId || t.entryId === entry ||
    !entries?.some(e=>e.id===t.entryId)));
  const focused = selection?.page === page.id ? threads.find(t => t.id === selection.thread) : undefined;
  const activeDraft = draft?.page === page.id && draft.entry === entry ? draft.anchor : undefined;
  const linkKey = initialComment && [initialComment.pageId,initialComment.threadId,initialComment.messageId].join('/');

  const choose = useCallback((pageId: string, thread: CommentThread, message?: string) => {
    opened.current=linkKey;
    setMissing(false);
    onVisit(pageId, thread.entryId);
    setDraft(undefined); setSelection({ page: pageId, thread: thread.id, message }); setShowList(true);
    if (thread.resolved) setShowResolved(true);
    requestAnimationFrame(() => {
      const pin = paper.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      pin?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  },[linkKey,onVisit]);
  useEffect(() => {
    if (!initialComment) { opened.current=undefined; setMissing(false); return; }
    if (opened.current===linkKey) return;
    const thread=project.pages.find(p=>p.id===initialComment.pageId)?.comments?.find(t=>t.id===initialComment.threadId);
    if (!thread && !complete) return;
    if (thread) { setOnlyMentions(false); choose(initialComment.pageId,thread,initialComment.messageId); }
    else setMissing(true);
  },[initialComment,linkKey,project,complete,choose]);
  function place(anchor: CommentAnchor) {
    if (!writable) return;
    setSelection(undefined); setDraft({ page: page.id, entry, anchor }); setShowList(true);
  }
  async function updateThreads(change: (threads: CommentThread[]) => CommentThread[]) {
    if (temporaryComments) {
      const next = new Map(latestThreads.current);
      next.set(page.id, change(next.get(page.id) ?? page.comments ?? []));
      latestThreads.current = next;
      setTemporaryThreads(next);
      return;
    }
    await save(backup => {
      const wrapper = backup.data.pages.find((p: { id: string }) => p.id === page.id)?.frames[0].component;
      if (!wrapper) throw new Error('La página ya no está disponible.');
      wrapper.formaComments = change(wrapper.formaComments ?? []);
    });
  }
  async function post(text: CommentContent) {
    if (!activeDraft) return;
    const width = paper.current?.clientWidth ?? 1200;
    const thread = newCommentThread(activeDraft, text, deviceForWidth(width, project.largeBreakpoints), entry);
    await updateThreads(threads => [...threads, thread]);
    if (!threadMentionsUser(thread,cloudUser()?.id)) setOnlyMentions(false);
    setDraft(undefined); setSelection({ page: page.id, thread: thread.id });
  }
  async function reply(text: CommentContent) {
    if (!focused) return;
    const message = newCommentMessage(text);
    await updateThreads(threads => {
      const thread = threads.find(t => t.id === focused.id);
      if (!thread || thread.resolved) throw new Error('Esta conversación ya no admite respuestas.');
      return threads.map(item => item === thread ? { ...item, messages: [...item.messages, message] } : item);
    });
  }
  return <main className={'restricted-workspace review-workspace' + (showList ? '' : ' review-list-closed')}>
    <aside className="restricted-sidebar review-sidebar" aria-label="Comentarios del sitio">
      <div className="review-actions"><button type="button" className="button secondary" disabled={!writable}
        onClick={() => {
          const area = paper.current?.parentElement;
          place({ x: 0.5, y: (area?.scrollTop ?? 0) + Math.min(paper.current?.clientHeight ?? 480, area?.clientHeight ?? 480) / 2 });
        }}><MessageSquarePlus size={15} />Nuevo comentario</button>
        {!showList && <button type="button" className="button secondary" onClick={() => setShowList(true)}>Ver comentarios</button>}
      </div>
      {missing && <p role="status" className="restricted-notice">La conversación de ese enlace ya no está disponible.</p>}
      {activeDraft && <div className="review-conversation"><CommentForm siteId={siteId} onPost={post} onClose={() => setDraft(undefined)} /></div>}
      {focused && <div className="review-conversation"><CommentConversation siteId={siteId} key={focused.id} thread={focused} focusMessage={selection?.message}
        onReply={reply} onClose={() => setSelection(undefined)} /></div>}
      {showList && <CommentsPanel project={commentProject} focus={focused ? { pageId: page.id, threadId: focused.id, scroll: false } : null}
        showResolved={includeResolved} onShowResolved={() => {
          if (selectedThread?.resolved) setSelection(undefined);
          setShowResolved(!includeResolved);
        }} onVisit={choose}
        onlyMentions={onlyMentions} onMentions={()=>{setOnlyMentions(value=>!value); setSelection(undefined);}}
        onClose={() => { setSelection(undefined); setDraft(undefined); setShowList(false); }} />}
    </aside>
    <DraftPageView editor={editor} project={project} route={route} threads={threads} focused={focused?.id} draft={activeDraft}
      paperRef={paper} onPlace={place} onSelect={thread => choose(page.id, thread)} />
  </main>;
}
