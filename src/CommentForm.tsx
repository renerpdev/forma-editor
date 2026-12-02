import { useEffect, useId, useRef, useState } from 'react';
import { AtSign, Smile, X } from 'lucide-react';
import { api, cloudUser } from './cloudClient';
import { editCommentText, insertMention, mentionQuery, replaceCommentText, trimComment, type CommentContent, type MentionPerson } from '../shared/commentMentions';

const emojis = [
  ['👍', 'Pulgar arriba'], ['❤️', 'Corazón'], ['👀', 'Ojos'], ['🎉', 'Celebración'], ['💡', 'Idea'],
  ['✅', 'Verificado'], ['🙌', 'Manos arriba'], ['🙂', 'Sonrisa'], ['✨', 'Destellos'], ['🤔', 'Pensando'],
];
const maxLength = 16000;

export function CommentForm({ siteId, reply, onPost, onClose }: {
  siteId: string; reply?: boolean; onPost: (content: CommentContent) => void | Promise<void>; onClose?: () => void;
}) {
  const [draft,setDraft] = useState<CommentContent>({text:''});
  const [caret,setCaret] = useState<number>();
  const [focused,setFocused] = useState(false);
  const [dismissed,setDismissed] = useState(false);
  const [picking,setPicking] = useState(false);
  const [sending,setSending] = useState(false);
  const [error,setError] = useState('');
  const [index,setIndex] = useState(0);
  const [result,setResult] = useState<{key:string; people:MentionPerson[]; failed?:boolean}>();
  const posting = useRef(false), field = useRef<HTMLTextAreaElement>(null), emojiButton = useRef<HTMLButtonElement>(null);
  const listId = useId(), actor = cloudUser()?.id;
  const label = reply ? 'Escribir una respuesta' : 'Escribir un comentario';
  const range = actor && focused && !dismissed && !picking && caret !== undefined ? mentionQuery(draft,caret) : undefined;
  const query = range?.query;
  const searchKey = JSON.stringify([siteId,actor,query]);
  const matches = result?.key === searchKey ? result : undefined;
  const selected = matches?.people[index];
  useEffect(() => { if (!reply) field.current?.focus({preventScroll:true}); }, [reply]);
  useEffect(() => {
    if (query === undefined) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const {people} = await api<{people:MentionPerson[]}>('/sites/'+siteId+'/mention-candidates?q='+encodeURIComponent(query),{signal:controller.signal});
        if (!controller.signal.aborted) { setResult({key:searchKey,people}); setIndex(0); }
      } catch {
        if (!controller.signal.aborted) setResult({key:searchKey,people:[],failed:true});
      }
    },100);
    return () => { clearTimeout(timer); controller.abort(); };
  },[query,searchKey,siteId]);

  function place(content: CommentContent, nextCaret: number) {
    if (content.text.length > maxLength) { setError('El comentario admite hasta 16 000 caracteres.'); return; }
    setDraft(content); setCaret(nextCaret); setError(''); setPicking(false); setDismissed(false);
    requestAnimationFrame(() => {
      field.current?.focus({preventScroll:true}); field.current?.setSelectionRange(nextCaret,nextCaret);
    });
  }
  function insert(token: string) {
    const start = field.current?.selectionStart ?? draft.text.length, end = field.current?.selectionEnd ?? start;
    const text = token === '@' && /[\p{L}\p{N}_@.-]$/u.test(draft.text.slice(0,start)) ? ' @' : token;
    place(replaceCommentText(draft,start,end,text),start+text.length);
  }
  function choose(person: MentionPerson) {
    if (!range) return;
    const next = insertMention(draft,range,person);
    place(next.content,next.caret);
  }
  return <form className="comment-form" onSubmit={async event => {
    event.preventDefault();
    if (posting.current || !draft.text.trim()) return;
    posting.current=true; setSending(true); setError('');
    try { await onPost(trimComment(draft)); setDraft({text:''}); setPicking(false); setDismissed(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar el comentario.'); }
    finally { posting.current=false; setSending(false); }
  }} onKeyDown={event => {
    if (event.key==='Escape' && (range || picking)) {
      event.stopPropagation(); event.preventDefault(); setDismissed(true);
      if (picking) { setPicking(false); emojiButton.current?.focus(); }
    }
  }}>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="comment-entry"><textarea ref={field} rows={2} maxLength={maxLength} disabled={sending} aria-label={label}
      aria-autocomplete="list" aria-controls={range ? listId : undefined} aria-activedescendant={selected ? listId+'-'+index : undefined}
      placeholder={reply ? 'Añadir una respuesta…' : 'Añadir un comentario…'} value={draft.text}
      onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
      onSelect={event=>setCaret(event.currentTarget.selectionStart===event.currentTarget.selectionEnd ? event.currentTarget.selectionEnd : undefined)}
      onChange={event=>{const el=event.currentTarget; setDraft(editCommentText(draft,el.value,el.selectionEnd)); setCaret(el.selectionEnd); setDismissed(false); setPicking(false);}}
      onKeyDown={event=>{
        if (event.nativeEvent.isComposing) return;
        if (event.key==='Enter' && (event.ctrlKey || event.metaKey)) {event.preventDefault(); event.currentTarget.form?.requestSubmit(); return;}
        if (!range || !matches?.people.length) return;
        if (event.key==='ArrowDown' || event.key==='ArrowUp') {
          event.preventDefault(); event.stopPropagation();
          const next=(index+matches.people.length+(event.key==='ArrowDown'?1:-1))%matches.people.length;
          setIndex(next); document.getElementById(listId+'-'+next)?.scrollIntoView({block:'nearest'});
        } else if (event.key==='Enter' && !event.shiftKey && selected) {
          event.preventDefault(); event.stopPropagation(); choose(selected);
        }
      }} />
      {onClose && <button type="button" className="icon-button" data-control-tip="Cancelar comentario" aria-label="Cancelar comentario" onClick={onClose}><X size={14} /></button>}
    </div>
    {range && <div className="mention-suggestions">
      <div role="listbox" id={listId} aria-label="Personas del sitio">{matches?.people.map((person,i)=>
        <button key={person.id} id={listId+'-'+i} type="button" role="option" tabIndex={-1} aria-selected={i===index}
          onPointerDown={e=>e.preventDefault()} onMouseEnter={()=>setIndex(i)} onClick={()=>choose(person)}>
          <strong>{person.name}</strong>{person.username ? <small>@{person.username}</small> :
            matches.people.some(p=>p.id!==person.id && p.name===person.name) && <small>ID · {person.id.slice(-6)}</small>}
        </button>)}</div>
      {!matches?.people.length && <p role="status">{!matches ? 'Buscando personas…' : matches.failed ? 'No se pudieron cargar las personas.' : 'Sin coincidencias'}</p>}
    </div>}
    {picking && <div className="comment-emojis" role="group" aria-label="Emojis">{emojis.map(([glyph,name])=>
      <button type="button" key={name} aria-label={name} data-control-tip={name} onClick={()=>insert(glyph)}>{glyph}</button>)}</div>}
    <div className="comment-form-actions"><div>
      {actor && <button type="button" className="icon-button" aria-label="Mencionar a una persona" data-control-tip="Mencionar a una persona" onClick={()=>insert('@')}><AtSign size={16} /></button>}
      <button type="button" ref={emojiButton} className="icon-button" aria-label="Añadir emoji" data-control-tip="Añadir emoji" aria-expanded={picking} onClick={()=>setPicking(!picking)}><Smile size={16} /></button>
    </div><button type="submit" className="button primary" disabled={sending || !draft.text.trim()}>{reply ? 'Responder' : 'Comentar'}</button></div>
  </form>;
}
