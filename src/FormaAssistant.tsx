import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import {
  ArrowUp, ArrowUpRight, BookOpen, Boxes, CheckSquare, Columns3, Database, FileText,
  Globe2, Image as ImageIcon, Layers2, LayoutTemplate, ListPlus, Maximize2, MessageCircleQuestion,
  MessageSquarePlus, Minimize2, MousePointer2, Search, Settings2, Sparkles, Square, Users, X, type LucideIcon,
} from 'lucide-react';
import {
  assistantHistoryLimit, assistantQuestionLimit, formaGuideUrl, helpElementLabel, helpSettingsSections, helpSurfaces,
  type HelpContext, type HelpReply, type HelpScope, type HelpTurn,
} from '../shared/assistant';
import { canUseAi, type Role } from '../shared/roles';
import { AiImageField } from './AiImageField';
import { AssistantLauncher } from './AssistantLauncher';
import { askForma, readAiReference } from './aiClient';
import { ApiError, cloudUser, subscribeCloudUser } from './cloudClient';
import './formaAssistant.css';
import type { DesignAssistantSource } from './designAssistantContext';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';

const DesignAssistant = lazy(() => import('./DesignAssistant').then(module => ({ default: module.DesignAssistant })));

interface Props { scope: HelpScope; scopeId: string; role?: Role; context: HelpContext; design?: DesignAssistantSource }
interface Exchange extends HelpTurn { id: string; source: HelpReply['source']; imageName?: string }
interface Question { text: string; file?: File }
interface Suggestion { icon: LucideIcon; text: string }
const topics = {
  selection: { icon: MousePointer2, text: '¿Cómo uso este elemento?' },
  section: { icon: LayoutTemplate, text: '¿Cómo agrego una sección?' },
  text: { icon: FileText, text: '¿Cómo edito el texto de un párrafo?' },
  grid: { icon: Columns3, text: '¿Cómo hago un diseño de tres columnas?' },
  binding: { icon: Database, text: '¿Cómo vinculo un campo a una Lista CMS?' },
  pageSeo: { icon: Search, text: '¿Dónde cambio el SEO de una página?' },
  siteSeo: { icon: Search, text: '¿Dónde ajusto el SEO global del sitio?' },
  collection: { icon: Boxes, text: '¿Cómo creo una colección?' },
  records: { icon: FileText, text: '¿Cómo agrego un registro al CMS?' },
  import: { icon: ListPlus, text: '¿Cómo importo registros desde un CSV?' },
  queue: { icon: CheckSquare, text: '¿Cómo encolo un registro para publicar?' },
  assets: { icon: ImageIcon, text: '¿Dónde administro las imágenes?' },
  domains: { icon: Globe2, text: '¿Cómo publico el sitio en un dominio?' },
  backups: { icon: Layers2, text: '¿Cómo restauro un respaldo?' },
  team: { icon: Users, text: '¿Cómo invito personas a mi espacio?' },
  sites: { icon: LayoutTemplate, text: '¿Cómo organizo mis sitios en carpetas?' },
  comments: { icon: MessageCircleQuestion, text: '¿Cómo menciono a alguien en un comentario?' },
  generate: { icon: Sparkles, text: '¿Cómo creo un sitio con IA?' },
  account: { icon: Settings2, text: '¿Dónde edito mi perfil de cuenta?' },
} satisfies Record<string, Suggestion>;

function suggestedQuestions(context: HelpContext): Suggestion[] {
  switch (context.surface) {
    case 'design': return [topics.section, context.element ? topics.selection : topics.text, topics.grid, topics.binding, topics.pageSeo];
    case 'page-settings': return [topics.pageSeo, topics.siteSeo, topics.domains, topics.backups];
    case 'cms': return [topics.records, topics.collection, topics.import, topics.queue];
    case 'settings': return [topics.siteSeo, topics.domains, topics.backups, topics.assets];
    case 'review': return [topics.comments, topics.team, topics.backups];
    case 'team': case 'workspace': case 'workspaces': return [topics.team, topics.sites, topics.generate];
    case 'account': return [topics.account, topics.team, topics.sites];
    case 'new-ai-site': return [topics.generate, topics.section, topics.assets];
    default: return [topics.sites, topics.generate, topics.team, topics.domains];
  }
}

function Answer({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g);
  return <p className="help-answer-text">{parts.map((part, index) => part.startsWith('**') && part.endsWith('**') ?
    <strong key={index}>{part.slice(2, -2)}</strong> : /^\x60[^\x60]+\x60$/.test(part) ? <code key={index}>{part.slice(1, -1)}</code> : part)}</p>;
}

export function FormaAssistant({ role, scope, scopeId, context, design }: Props) {
  const user = useSyncExternalStore(subscribeCloudUser, cloudUser);
  if (!user || !canUseAi(role)) return null;
  return <AssistantChat key={[user.id, scope, scopeId, role].join('/')} actor={user.id} scope={scope} scopeId={scopeId}
    context={context} design={user.aiAvailable && context.surface === 'design' ? design : undefined} aiAvailable={!!user.aiAvailable} />;
}

function AssistantChat({ actor, scope, scopeId, context, design, aiAvailable }: Omit<Props, 'role'> & { actor: string; aiAvailable: boolean }) {
  const panelId = useId();
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController>(null);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [turns, setTurns] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState('');
  const [image, setImage] = useState<File>();
  const [pending, setPending] = useState<Question>();
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'help' | 'design'>('help');
  const [designConversation, setDesignConversation] = useState(0);
  const editing = mode === 'design' && !!design;
  const currentElement = context.element && helpElementLabel(context.element);
  const location = [helpSurfaces[context.surface], currentElement || (context.section && helpSettingsSections[context.section])].filter(Boolean).join(' · ');
  const empty = !turns.length && !pending && !error;

  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);
  useLayoutEffect(() => { if (open && !editing) input.current?.focus({ preventScroll: true }); }, [open, editing]);
  useLayoutEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, turns, pending, error]);

  function close() {
    setOpen(false);
    launcher.current?.focus({ preventScroll: true });
  }
  function stop() {
    request.current?.abort();
    request.current = null;
    if (pending) { setDraft(pending.text); setImage(pending.file); }
    setPending(undefined);
    input.current?.focus({ preventScroll: true });
  }
  function reset() {
    stop();
    setTurns([]); setDraft(''); setImage(undefined); setError('');
  }
  async function ask(value: string, file?: File) {
    const text = value.trim();
    if (!text || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending({ text, file }); setDraft(''); setImage(undefined); setError('');
    try {
      const attachment = await readAiReference(file);
      const history = turns.slice(-assistantHistoryLimit).map(({ question, answer }) => ({ question, answer }));
      const reply = await askForma(scope, scopeId, text, context, history, attachment, controller.signal);
      if (controller.signal.aborted) return;
      const turn = { id: crypto.randomUUID(), question: text, answer: reply.answer, source: reply.source, imageName: file?.name };
      setTurns(previous => [...previous, turn]);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) setTurns([]);
      setError(cause instanceof TypeError ? 'No se pudo conectar con Forma. Comprueba la conexión y vuelve a enviar tu pregunta.' :
        cause instanceof Error ? cause.message : 'No se pudo obtener la respuesta.');
      setDraft(text); setImage(file);
    } finally {
      if (request.current === controller) { request.current = null; setPending(undefined); }
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void ask(draft, image); }
  const suggestions = !pending && !error && <div role="group" aria-label="Preguntas sugeridas"
    className={empty ? 'help-suggestions' : 'help-suggestions help-followups'}>
    {suggestedQuestions(context).map(({ icon: Icon, text }) => <button type="button" key={text}
      onClick={() => void ask(text, image)}><Icon size={15} /><span>{text}</span><ArrowUpRight size={13} aria-hidden="true" /></button>)}
  </div>;

  return <AssistantLauncher actor={actor} surface={context.surface} launcher={launcher} open={open} expanded={expanded} panelId={panelId}
    onToggle={() => { if (open) close(); else setOpen(true); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (open && event.key === 'Escape' && !event.nativeEvent.isComposing && !(event.target as HTMLElement).closest?.('dialog[open]')) {
        event.preventDefault(); close();
      }
    }}>
    {(open || editing) && <section id={panelId} className="help-panel" role="dialog" aria-labelledby={panelId + '-title'} aria-modal="false" hidden={!open}>
      <div><header className="help-header">
        <div className="help-brand" aria-hidden="true"><Layers2 size={18} /></div>
        <div className="help-heading"><h2 id={panelId + '-title'}>Asistente de Forma</h2><small data-control-tip={location}>{location}</small></div>
        <div className="help-header-actions">
          <a className="icon-button" href={formaGuideUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir guía de Forma" data-control-tip="Abrir guía de Forma"><BookOpen size={15} /></a>
          <button type="button" className="icon-button" onClick={editing ? () => setDesignConversation(count => count + 1) : reset}
            disabled={!editing && !turns.length && !pending && !draft && !image && !error}
            aria-label="Nueva conversación" data-control-tip="Nueva conversación"><MessageSquarePlus size={15} /></button>
          <button type="button" className="icon-button help-expand" onClick={() => setExpanded(value => !value)} aria-pressed={expanded}
            aria-label={expanded ? 'Reducir panel' : 'Ampliar panel'} data-control-tip={expanded ? 'Reducir panel' : 'Ampliar panel'}>
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button type="button" className="icon-button" aria-label="Cerrar asistente" data-control-tip="Cerrar asistente" onClick={close}><X size={16} /></button>
        </div>
      </header>
      {design && <div className="help-modes" role="group" aria-label="Modo del asistente">
        <button type="button" aria-pressed={!editing} onClick={() => setMode('help')}>Consultar</button>
        <button type="button" aria-pressed={editing} onClick={() => setMode('design')}><Sparkles size={13} /> Editar diseño</button>
      </div>}</div>
      {editing ? <Suspense fallback={<div className="help-history"><SettingsLoading>Abriendo la edición de diseño…</SettingsLoading>
        <SettingsSkeleton width="85%" /><SettingsSkeleton width="65%" /></div>}>
        <DesignAssistant key={designConversation} source={design} siteId={scopeId} open={open} />
      </Suspense> : <>
      <div className="help-body" ref={log}>
        {empty ? <div className="help-welcome">
          <div className="help-welcome-mark" aria-hidden="true"><Sparkles size={23} strokeWidth={1.6} /></div>
          <h3>¿En qué te ayudo?</h3>
          {suggestions}
        </div> : <div className="help-history" role="log" aria-live="polite" aria-label="Conversación con Forma">
          {turns.map(turn => <div className="help-turn" key={turn.id}>
            <p className="help-question"><span className="sr-only">Tu pregunta. </span>{turn.question}
              {turn.imageName && <small><ImageIcon size={13} />{turn.imageName}</small>}</p>
            <div className="help-reply"><span className="help-byline"><Layers2 size={13} />{turn.source === 'guide' ? 'Guía de Forma' : 'Asistente de Forma'}</span>
              <Answer text={turn.answer} /></div>
          </div>)}
          {pending && <div className="help-turn">
            <p className="help-question">{pending.text}{pending.file && <small><ImageIcon size={13} />{pending.file.name}</small>}</p>
            <p className="help-thinking" role="status"><Layers2 size={14} />Consultando la guía…</p>
          </div>}
          {error && <p className="form-error help-error" role="alert">{error}</p>}
        </div>}
        {!empty && suggestions}
      </div>
      <form className="help-composer" onSubmit={submit}>
        <textarea ref={input} aria-label="Tu pregunta sobre Forma" placeholder="Pregunta sobre Forma…" rows={2}
          value={draft} readOnly={!!pending} maxLength={assistantQuestionLimit}
          onChange={event => { setDraft(event.target.value); setError(''); }} onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit();
            }
          }} />
        <div className="help-compose-actions">
          {aiAvailable ? <AiImageField file={image} onChange={setImage} compact disabled={!!pending} /> :
            <span className="help-guide-mode"><BookOpen size={13} />Guía integrada</span>}
          {pending ? <button key="stop" className="button secondary help-send" type="button"
            onClick={event => { event.preventDefault(); stop(); }} data-control-tip="Detener respuesta" aria-label="Detener respuesta">
            <Square size={13} /></button> :
            <button key="send" className="button primary help-send" type="submit" disabled={!draft.trim()} data-control-tip={error ? 'Reintentar consulta' : 'Enviar consulta'}
              aria-label={error ? 'Reintentar consulta' : 'Enviar consulta'}><ArrowUp size={16} /></button>}
        </div>
      </form>
      </>}
    </section>}
  </AssistantLauncher>;
}
