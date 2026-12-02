import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, ArrowUpRight, Boxes, LayoutTemplate, Monitor, SlidersHorizontal, Smartphone, Sparkles, Square, Zap } from 'lucide-react';
import { readDesignProposal } from '../shared/aiDesign';
import { aiBriefLimit, aiSiteReferenceBytes } from '../shared/aiGeneration';
import { assistantHistoryLimit, assistantQuestionLimit, type HelpTurn } from '../shared/assistant';
import { breakpoints } from '../shared/breakpoints';
import { AiImageField } from './AiImageField';
import { proposeDesign, readAiReference } from './aiClient';
import { applyPreparedDesign, prepareDesign, type PreparedDesign } from './designAssistantEdits';
import { assertCurrentDesign, captureDesign, type DesignAssistantSource } from './designAssistantContext';
import { Modal } from './Dialogs';
import { bindInertNavigation } from './inertPageDocument';
import { bindMotion, createMotionTimeline } from './motionPlayback';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';

const suggestions = [
  { icon: Zap, text: 'Animá el elemento seleccionado al entrar en pantalla.' },
  { icon: SlidersHorizontal, text: 'Ajustá el espaciado del elemento seleccionado en móvil.' },
  { icon: LayoutTemplate, text: 'Agregá una sección de preguntas frecuentes antes del pie de página.' },
  { icon: Boxes, text: 'Convertí el elemento seleccionado en un componente reutilizable.' },
];
const message = (cause: unknown) => cause instanceof Error ? cause.message : 'No se pudo preparar el cambio.';

export function DesignAssistant({ source, siteId, open }: { source: DesignAssistantSource; siteId: string; open: boolean }) {
  const latest = useRef(source), input = useRef<HTMLTextAreaElement>(null), log = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController>(null);
  const [turns, setTurns] = useState<HelpTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<File>();
  const [pending, setPending] = useState<{ text: string; file?: File; images?: boolean }>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [proposal, setProposal] = useState<PreparedDesign>();
  const [review, setReview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  latest.current = source;

  useEffect(() => () => { request.current?.abort(); }, []);
  useLayoutEffect(() => { if (open) input.current?.focus({ preventScroll: true }); }, [open]);
  useLayoutEffect(() => { if (open && log.current) log.current.scrollTop = log.current.scrollHeight; }, [open, turns, pending, status, error]);

  async function ask(value: string) {
    const text = value.trim();
    if (!text || request.current) return;
    const controller = new AbortController(), signal = controller.signal, attachment = file;
    request.current = controller;
    setDraft(''); setFile(undefined); setError(''); setStatus(''); setProposal(undefined); setPending({ text, file: attachment });
    try {
      const captured = captureDesign(latest.current);
      const image = await readAiReference(attachment);
      const history = turns.slice(-assistantHistoryLimit).map(turn => ({ ...turn, question: turn.question.slice(0, assistantQuestionLimit) }));
      const result = await proposeDesign(siteId, { prompt: text, image }, captured.context, history, signal);
      const answer = readDesignProposal(result, captured.context, true);
      if (!answer) throw new Error('La propuesta contiene cambios que Forma no puede aplicar.');
      const change = answer.operations.length ? await prepareDesign(siteId, captured, answer, attachment, image, signal,
        () => setPending({ text, file: attachment, images: true })) : undefined;
      signal.throwIfAborted();
      if (change) assertCurrentDesign(latest.current, captured);
      setTurns(previous => [...previous.slice(-11), { question: text, answer: answer.message }]);
      if (change?.changes.length) setProposal(change);
      else if (change) setStatus('El diseño ya tiene los valores de la propuesta.');
    } catch (cause) {
      if (!signal.aborted) {
        setError(message(cause)); setDraft(text); setFile(attachment);
        controller.abort();
      }
    } finally {
      if (request.current === controller) { request.current = null; setPending(undefined); }
    }
  }

  async function apply() {
    if (!proposal || request.current) return;
    const controller = new AbortController(), signal = controller.signal;
    request.current = controller;
    setApplying(true); setApplyError('');
    try {
      assertCurrentDesign(latest.current, proposal.capture);
      await latest.current.beforeApply();
      signal.throwIfAborted();
      applyPreparedDesign(latest.current, proposal);
      setReview(false); setProposal(undefined);
      try {
        await latest.current.afterApply();
        if (!signal.aborted) setStatus('Cambios aplicados al borrador. Puedes deshacerlos desde el editor.');
      } catch {
        if (!signal.aborted) setStatus('Cambios aplicados en el lienzo. Revisa el estado del guardado.');
      }
    } catch (cause) {
      if (!signal.aborted) setApplyError(message(cause));
    } finally {
      if (request.current === controller) { request.current = null; if (!signal.aborted) setApplying(false); }
    }
  }

  function stop() {
    request.current?.abort(); request.current = null;
    if (pending) { setDraft(pending.text); setFile(pending.file); }
    setPending(undefined);
    input.current?.focus({ preventScroll: true });
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void ask(draft); }
  const empty = !turns.length && !pending && !error;
  return <>
    <div className="help-body" ref={log}>
      {empty ? <div className="help-welcome">
        <div className="help-welcome-mark" aria-hidden="true"><Sparkles size={22} /></div>
        <h3>¿Qué quieres cambiar?</h3>
        <div className="help-suggestions" role="group" aria-label="Cambios sugeridos">
          {suggestions.map(({ icon: Icon, text }) => <button key={text} type="button" onClick={() => void ask(text)}>
            <Icon size={15} /><span>{text}</span><ArrowUpRight size={13} aria-hidden="true" /></button>)}
        </div>
      </div> : <div className="help-history" role="log" aria-live="polite" aria-label="Cambios de diseño propuestos">
        {turns.map(({ question, answer }, index) => <div key={index} className="help-turn">
          <p className="help-question">{question}</p><p className="help-answer-text">{answer}</p>
        </div>)}
        {pending && <div className="help-turn">
          <p className="help-question">{pending.text}</p>
          <div className="design-assistant-skeleton">
            <SettingsLoading>{pending.images ? 'Preparando imágenes…' : 'Preparando la propuesta…'}</SettingsLoading>
            <SettingsSkeleton width="88%" /><SettingsSkeleton width="64%" />
          </div>
        </div>}
        {error && <p role="alert" className="form-error help-error">{error}</p>}
        {proposal && <div className="design-assistant-card">
          <span>{proposal.changes.length} {proposal.changes.length === 1 ? 'cambio' : 'cambios'} · {proposal.capture.context.page.name}</span>
          <button type="button" className="button secondary" onClick={() => { setApplyError(''); setReview(true); }}>Ver propuesta</button>
        </div>}
        {status && <p className="muted-note" role="status">{status}</p>}
      </div>}
    </div>
    <form className="help-composer" onSubmit={submit}>
      <textarea ref={input} aria-label="Cambios de diseño" placeholder="Describe el cambio en el diseño…" rows={2}
        value={draft} readOnly={!!pending || applying} maxLength={aiBriefLimit}
        onChange={event => { setDraft(event.target.value); setError(''); }} onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault(); event.currentTarget.form?.requestSubmit();
          }
        }} />
      <div className="help-compose-actions">
        <AiImageField file={file} onChange={setFile} compact maxBytes={aiSiteReferenceBytes} disabled={!!pending || applying} />
        {pending ? <button type="button" className="button secondary help-send" aria-label="Detener propuesta" onClick={stop}><Square size={13} /></button> :
          <button type="submit" className="button primary help-send" disabled={!draft.trim() || applying} aria-label="Enviar pedido"><ArrowUp size={16} /></button>}
      </div>
    </form>
    {review && proposal && <DesignPreview proposal={proposal} applying={applying} error={applyError} onApply={() => void apply()}
      onClose={() => setReview(false)} onDiscard={() => { setReview(false); setProposal(undefined); setStatus('Propuesta descartada.'); }} />}
  </>;
}

function DesignPreview({ proposal, applying, error, onApply, onClose, onDiscard }: {
  proposal: PreparedDesign; applying: boolean; error: string; onApply: () => void; onClose: () => void; onDiscard: () => void;
}) {
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const viewport = useRef<HTMLDivElement>(null), [size, setSize] = useState({ width: 0, height: 0 });
  const releaseMotion = useRef<() => void>(undefined);
  useEffect(() => () => { releaseMotion.current?.(); }, []);
  useLayoutEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  const width = breakpoints[device].width, scale = size.width ? Math.min(1, size.width / width) : 1;
  return <Modal title="Propuesta de diseño" className="design-assistant-preview" onClose={onClose} closeDisabled={applying}>
    <div className="design-assistant-review">
      <div className="design-assistant-device" role="group" aria-label="Dispositivo de vista previa">
        <button type="button" className="button secondary" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}><Monitor size={15} /> Escritorio</button>
        <button type="button" className="button secondary" aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}><Smartphone size={15} /> Móvil</button>
      </div>
      <div className="design-assistant-viewport" ref={viewport}>
        <div style={{ width: width * scale, height: size.height }}>
          <iframe title={'Vista previa de ' + proposal.capture.context.page.name} sandbox="allow-same-origin" referrerPolicy="no-referrer"
            srcDoc={proposal.preview} style={{ width, height: size.height / scale, transform: `scale(${scale})` }}
            onLoad={event => {
              releaseMotion.current?.();
              const frame = event.currentTarget;
              bindInertNavigation(frame, [], () => {});
              if (frame.contentDocument) releaseMotion.current = bindMotion(frame.contentDocument, proposal.sequences, createMotionTimeline);
            }} />
        </div>
      </div>
      <ul className="design-assistant-changes">
        {proposal.changes.map(({ label, detail, pages }, index) => <li key={index}>
          <strong>{label}</strong>{detail && <span>{detail}</span>}
          {!!pages?.length && <span>Páginas afectadas · {pages.join(', ')}</span>}
        </li>)}
      </ul>
    </div>
    {error && <p className="form-error design-assistant-apply-error" role="alert">{error}</p>}
    <div className="modal-actions">
      <button type="button" className="button secondary" onClick={onDiscard} disabled={applying}>Descartar</button>
      <button type="button" className="button primary" onClick={onApply} disabled={applying}>{applying ? 'Aplicando…' : 'Aplicar cambios'}</button>
    </div>
  </Modal>;
}
