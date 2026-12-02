import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Upload } from 'lucide-react';
import {
  siteSkillDescriptionLimit, siteSkillMarkdownByteLimit, siteSkillNameLimit, type SiteSkill, type SiteSkillScope,
} from '../shared/siteSkills';
import { ApiError } from './cloudClient';
import { Modal } from './Dialogs';
import { createSiteSkill, getSiteSkill, updateSiteSkill } from './siteSkillClient';
import { skillMetadata } from './siteSkillMarkdown';

interface Props {
  workspaceId: string;
  initial?: SiteSkill;
  onClose: () => void;
  onSaved: (skill: SiteSkill) => void;
}

export function SiteSkillEditor({ workspaceId, initial, onClose, onSaved }: Props) {
  const [version, setVersion] = useState(initial);
  const [scope, setScope] = useState<SiteSkillScope>(initial?.scope ?? 'personal');
  const [enteredName, setEnteredName] = useState(initial?.name);
  const [enteredDescription, setEnteredDescription] = useState(initial?.description);
  const [markdown, setMarkdown] = useState(initial?.markdown ?? '');
  const [busy, setBusy] = useState<'file' | 'save' | 'reload'>();
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const request = useRef<AbortController>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const markdownHelp = useId();
  const hints = useMemo(() => skillMetadata(markdown.slice(0, siteSkillMarkdownByteLimit)), [markdown]);
  const tooLong = useMemo(() => markdown.length > siteSkillMarkdownByteLimit ||
    new TextEncoder().encode(markdown).length > siteSkillMarkdownByteLimit, [markdown]);
  const name = enteredName ?? hints.name;
  const description = enteredDescription ?? hints.description;
  const valid = !!name.trim() && !!markdown.trim() && !tooLong;
  const dirty = name !== (version?.name ?? '') || description !== (version?.description ?? '')
    || markdown !== (version?.markdown ?? '') || scope !== (version?.scope ?? 'personal');

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function run(operation: NonNullable<typeof busy>, action: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(operation);
    setError('');
    try { await action(controller.signal); }
    catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof TypeError ? 'Comprueba tu conexión y vuelve a intentarlo.' :
          cause instanceof Error ? cause.message : 'No se pudo completar la operación.');
        if (version && cause instanceof ApiError && cause.status === 409) setConflict(true);
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(undefined);
    }
  }

  function importMarkdown(file: File) {
    void run('file', async signal => {
      if (!file.name.toLowerCase().endsWith('.md')) throw new Error('Elige un archivo con extensión .md.');
      if (file.size > siteSkillMarkdownByteLimit) throw new Error('El archivo supera el límite de ' + siteSkillMarkdownByteLimit / 1024 + ' KiB.');
      const buffer = await file.arrayBuffer();
      signal.throwIfAborted();
      let content: string;
      try { content = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
      catch { throw new Error('El archivo debe contener texto Markdown en UTF-8.'); }
      if (!content.trim()) throw new Error('El archivo está vacío. Elige un Markdown con instrucciones.');
      setMarkdown(content);
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !dirty || conflict) return;
    void run('save', async signal => {
      const fields = { name: name.trim(), description: description.trim(), markdown };
      const { skill } = version
        ? await updateSiteSkill(workspaceId, version, fields, signal)
        : await createSiteSkill(workspaceId, scope, fields, signal);
      if (!signal.aborted) onSaved(skill);
    });
  }

  function reload() {
    if (!version || (dirty && !window.confirm('¿Descartar tu edición y cargar la versión actual de esta skill?'))) return;
    void run('reload', async signal => {
      const { skill } = await getSiteSkill(workspaceId, version.id, signal);
      if (signal.aborted) return;
      setVersion(skill);
      setEnteredName(skill.name);
      setEnteredDescription(skill.description);
      setMarkdown(skill.markdown);
      setConflict(false);
    });
  }

  return <Modal title={version ? 'Editar skill' : 'Nueva skill'} className="site-skill-editor" initialFocus={nameInput} closeDisabled={!!busy}
    onClose={() => { if (!dirty || window.confirm('¿Descartar los cambios de esta skill?')) onClose(); }}>
    <form onSubmit={save}>
      <div className="modal-body form-grid">
        <div className="field"><label className="field-label" htmlFor={markdownHelp + '-scope'}>Biblioteca</label>
          <select id={markdownHelp + '-scope'} aria-describedby={markdownHelp + '-visibility'} value={scope} disabled={!!version || !!busy}
            onChange={event => setScope(event.currentTarget.value as SiteSkillScope)}>
            <option value="personal">Mis skills</option><option value="workspace">Skills del espacio</option>
          </select>
          <small id={markdownHelp + '-visibility'} className="muted-note">{scope === 'personal' ? 'Solo tú puedes acceder a esta skill.' :
            'Los administradores del espacio pueden usar y editar esta skill.'}</small>
        </div>
        <label className="field"><span className="field-label">Nombre</span>
          <input ref={nameInput} required value={name} maxLength={siteSkillNameLimit} disabled={!!busy}
            onChange={event => setEnteredName(event.currentTarget.value)} />
        </label>
        <label className="field"><span className="field-label">Descripción</span>
          <input value={description} maxLength={siteSkillDescriptionLimit} disabled={!!busy}
            onChange={event => setEnteredDescription(event.currentTarget.value)} />
        </label>
        <div className="site-skill-source">
          <label className="field" htmlFor={markdownHelp + '-input'}><span className="field-label">Instrucciones en Markdown</span></label>
          <input type="file" hidden ref={fileInput} aria-label="Archivo Markdown" accept=".md,text/markdown" disabled={!!busy}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) importMarkdown(file);
            }} />
          <button type="button" className="button secondary" disabled={!!busy} onClick={() => fileInput.current?.click()}>
            <Upload size={14} />{busy === 'file' ? 'Leyendo archivo…' : 'Cargar .md'}
          </button>
        </div>
        <div className="field site-skill-markdown">
          <textarea id={markdownHelp + '-input'} rows={8} required value={markdown} disabled={!!busy} aria-describedby={markdownHelp}
            aria-invalid={tooLong || undefined} placeholder="Escribe o pega las instrucciones de la skill."
            onChange={event => setMarkdown(event.currentTarget.value)} />
          <small id={markdownHelp} className={tooLong ? 'form-error' : 'muted-note'}>
            {tooLong ? 'El contenido supera el límite de ' : 'Admite hasta '}{siteSkillMarkdownByteLimit / 1024} KiB.
          </small>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {conflict && <button type="button" className="button secondary site-skill-reload" disabled={!!busy} onClick={reload}>Cargar versión actual</button>}
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" disabled={!!busy} onClick={onClose}>Cancelar</button>
        <button type="submit" className="button primary" disabled={!!busy || !valid || !dirty || conflict}>
          {busy === 'save' ? 'Guardando…' : 'Guardar skill'}
        </button>
      </div>
    </form>
  </Modal>;
}
