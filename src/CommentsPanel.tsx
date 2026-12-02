import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AtSign, Check, CheckCheck, ChevronDown, File, Home, MessageCircle, MessageSquareText, PanelLeftClose, RotateCcw, UserRound, X } from 'lucide-react';
import { DeviceIcon } from './DeviceIcon';
import { breakpoints, type Device, type Project } from './model';
import { threadMentionsUser, type CommentFocus, type CommentMessage, type CommentThread } from './comments';
import { mentionsPerson, type CommentContent } from '../shared/commentMentions';
import { cloudUser } from './cloudClient';
import { CommentForm } from './CommentForm';
import { controlTip } from './controlTip';

function CommentText({ message }: { message: CommentMessage }) {
  if (!message.mentions?.length) return <>{message.text}</>;
  const parts: ReactNode[] = [];
  let end = 0;
  for (const mention of message.mentions) {
    parts.push(message.text.slice(end,mention.start),
      <mark className="comment-mention" key={mention.start}>{message.text.slice(mention.start,mention.end)}</mark>);
    end=mention.end;
  }
  return <>{parts}{message.text.slice(end)}</>;
}

const relative = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
function CommentTime({ date }: { date: string }) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60000));
  const label = minutes < 1 ? 'Ahora' : minutes < 60 ? relative.format(-minutes, 'minute') :
    minutes < 1440 ? relative.format(-Math.floor(minutes / 60), 'hour') : relative.format(-Math.floor(minutes / 1440), 'day');
  return <time dateTime={date} {...controlTip(new Date(date).toLocaleString('es'))}>{label}</time>;
}

function Author({ message }: { message: CommentMessage }) {
  return <span className="comment-author"><span className="comment-avatar" aria-hidden="true"><UserRound size={13} /></span><strong>{message.author}</strong></span>;
}

function LocationTime({ device, date }: { device: Device; date: string }) {
  return <span className="comment-location"><span role="img" data-control-tip={breakpoints[device].label} aria-label={breakpoints[device].label}>
    <DeviceIcon device={device} size={13} /></span><CommentTime date={date} /></span>;
}

export function CommentsPanel({ project, focus, showResolved, onShowResolved, onlyMentions, onMentions, onVisit, pin, onClose }: {
  project: Project; focus: CommentFocus | null; showResolved: boolean; onShowResolved: () => void;
  onlyMentions: boolean; onMentions: () => void;
  onVisit: (pageId: string, thread: CommentThread, messageId?: string) => void; pin?: ReactNode; onClose: () => void;
}) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [visible,setVisible]=useState<Record<string,number>>({});
  const actor = cloudUser()?.id;
  const all = project.pages.map(page => ({ page, threads: (page.comments ?? []).filter(thread=>!onlyMentions || threadMentionsUser(thread,actor)) }));
  const groups = all.map(({page,threads})=>({page,threads:threads.filter(thread=>showResolved || !thread.resolved)})).filter(group=>group.threads.length);
  const hasResolved = all.some(group=>group.threads.some(item=>item.resolved));
  return <>
    <div className="panel-heading"><h2>Comentarios</h2>
      {(hasResolved || showResolved) && <button type="button" className="icon-button comment-filter" aria-label="Mostrar comentarios resueltos" data-control-tip="Mostrar comentarios resueltos"
        aria-pressed={showResolved} onClick={onShowResolved}><CheckCheck size={16} /></button>}
      {pin}
      <button type="button" className="icon-button" aria-label="Cerrar comentarios" data-control-tip="Cerrar comentarios" onClick={onClose}><PanelLeftClose size={15} /></button>
    </div>
    {actor && <div className="comment-list-filters"><button type="button" className="button secondary comment-filter" aria-pressed={onlyMentions} onClick={onMentions}>
      <AtSign size={13} />Me mencionan</button></div>}
    <div className="panel-scroll comments-list">
      {!groups.length && <div className="comments-empty"><span><MessageSquareText size={23} strokeWidth={1.5} /></span>
        <h3>{hasResolved ? 'Todos los comentarios están resueltos' : onlyMentions ? 'Todavía no te mencionaron' : 'Todavía no hay comentarios'}</h3>
        {!onlyMentions && <p>Haz clic en un punto del lienzo para dejar un comentario.</p>}
        {hasResolved && <button type="button" className="button secondary" onClick={onShowResolved}>Ver resueltos</button>}
      </div>}
      {groups.map(({ page, threads }) => {
        const closed = collapsed.includes(page.id);
        const PageIcon = page.path === '/' ? Home : File;
        const collection = page.collectionId && project.collections.find(item => item.id === page.collectionId);
        const recent=[...threads].reverse(),limit=Math.max(visible[page.id]??40,focus?.pageId===page.id?recent.findIndex(t=>t.id===focus.threadId)+1:0);
        return <section key={page.id} aria-label={'Comentarios de ' + page.name}>
          <button type="button" className="comments-page" aria-expanded={!closed} onClick={() => setCollapsed(current => closed ? current.filter(key => key !== page.id) : [...current, page.id])}>
            <PageIcon size={14} /><span>{page.name}</span><ChevronDown size={14} /></button>
          {!closed && recent.slice(0,limit).map(thread => {
            const first = thread.messages[0];
            const excerpt = onlyMentions ? thread.messages.findLast(message=>mentionsPerson(message,actor)) ?? first : first;
            const selected = focus?.pageId === page.id && focus.threadId === thread.id;
            const entry = collection && collection.entries.find(item => item.id === thread.entryId);
            return <button type="button" className="comment-card" key={thread.id} aria-pressed={selected} aria-label={'Ir al comentario «' + excerpt.text + '» en ' + page.name}
              onClick={() => onVisit(page.id,thread,onlyMentions ? excerpt.id : undefined)}>
              <span className="comment-byline"><Author message={excerpt} />{thread.resolved && <Check size={14} aria-label="Resuelto" />}</span>
              <span className="comment-excerpt"><CommentText message={excerpt} /></span>
              <span className="comment-meta"><LocationTime device={thread.device} date={excerpt.createdAt} />
                {thread.messages.length > 1 && <span data-control-tip="Respuestas"><MessageCircle size={12} /> {thread.messages.length - 1}</span>}</span>
              {thread.entryId && <small>{entry ? entry.slug : 'Registro eliminado'}</small>}
            </button>;
          })}
          {!closed&&recent.length>limit&&<button className="button secondary" onClick={()=>setVisible(old=>({...old,[page.id]:limit+40}))}>Mostrar más comentarios</button>}
        </section>;
      })}
    </div>
  </>;
}

export function CommentConversation({ siteId, thread, focusMessage, onReply, onResolve, onClose }: {
  siteId: string; thread: CommentThread; focusMessage?: string; onReply: (content: CommentContent) => void | Promise<void>; onResolve?: () => void; onClose: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const targetPresent = !!focusMessage && thread.messages.some(message=>message.id===focusMessage);
  const previousCount = useRef(thread.messages.length);
  useEffect(() => {
    if (list.current && thread.messages.length > previousCount.current) list.current.scrollTop = list.current.scrollHeight;
    previousCount.current = thread.messages.length;
  }, [thread.messages.length]);
  useEffect(() => {
    if (!focusMessage || !targetPresent || !list.current) return;
    const message=list.current.querySelector<HTMLElement>('[data-message="'+CSS.escape(focusMessage)+'"]');
    if (message) list.current.scrollTop += message.getBoundingClientRect().top-list.current.getBoundingClientRect().top;
  },[focusMessage,targetPresent]);
  return <>
    <div className="comment-thread-bar"><span>{thread.resolved ? 'Resuelto' : 'Comentario'}</span>
      {onResolve && <button type="button" className="icon-button" aria-label={thread.resolved ? 'Reabrir comentario' : 'Resolver comentario'} data-control-tip={thread.resolved ? 'Reabrir comentario' : 'Resolver comentario'}
        onClick={onResolve}>{thread.resolved ? <RotateCcw size={15} /> : <Check size={16} />}</button>}
      <button type="button" className="icon-button" aria-label="Cerrar conversación" data-control-tip="Cerrar conversación" onClick={onClose}><X size={15} /></button>
    </div>
    <div className="comment-messages" ref={list}>{thread.messages.map(item => <article key={item.id} data-message={item.id} data-targeted={item.id===focusMessage || undefined} className="comment-message"><Author message={item} />
      <p><CommentText message={item} /></p><LocationTime device={thread.device} date={item.createdAt} />
    </article>)}</div>
    {!thread.resolved && <CommentForm siteId={siteId} reply onPost={onReply} />}
  </>;
}
