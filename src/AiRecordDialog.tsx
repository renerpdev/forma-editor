import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LoaderCircle, Sparkles } from 'lucide-react';
import { aiBriefLimit } from '../shared/aiGeneration';
import { AiImageField } from './AiImageField';
import { generateAiRecord, readAiReference } from './aiClient';
import { syncNow } from './cloudClient';
import { Modal } from './Dialogs';

export function AiRecordDialog({ siteId, collectionId, collectionName, beforeGenerate, onClose, onDraft }: {
  siteId: string;
  collectionId: string;
  collectionName: string;
  beforeGenerate?: () => Promise<void>;
  onClose: () => void;
  onDraft: (values: Record<string, string>) => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [reference, setReference] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<AbortController>(null);
  const apply = useRef(onDraft);
  apply.current = onDraft;
  useEffect(() => () => pending.current?.abort(), []);

  function close() {
    pending.current?.abort();
    onClose();
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !prompt.trim()) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setError('');
    try {
      const image = await readAiReference(reference);
      await beforeGenerate?.();
      request.signal.throwIfAborted();
      await syncNow(siteId);
      const draft = await generateAiRecord(siteId, collectionId, { prompt: prompt.trim(), image }, request.signal);
      if (!request.signal.aborted) apply.current(draft.values);
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : 'No se pudo generar el registro.');
    } finally {
      if (pending.current === request) pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return <Modal title="Generar registro con IA" className="ai-record-dialog" initialFocus={input} onClose={close}>
    <form onSubmit={generate}>
      <div className="modal-body form-grid">
        <p className="muted-note">La IA prepara contenido para los campos disponibles de «{collectionName}». Puedes revisarlo antes de guardar.</p>
        <label className="field"><span className="field-label">¿Qué quieres escribir?</span>
          <textarea ref={input} rows={5} required maxLength={aiBriefLimit} disabled={busy}
            placeholder="Describe el contenido, el público y los datos que debe incluir." value={prompt} onChange={event => setPrompt(event.target.value)} />
        </label>
        <AiImageField file={reference} onChange={setReference} disabled={busy} />
        {busy && <p role="status" className="muted-note">Preparando el borrador…</p>}
        {error && <p role="alert" className="form-error">{error}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={close}>Cancelar</button>
        <button type="submit" className="button primary" disabled={busy || !prompt.trim()}>
          {busy ? <LoaderCircle className="ai-progress-icon" size={15} /> : <Sparkles size={15} />}Generar borrador
        </button>
      </div>
    </form>
  </Modal>;
}
