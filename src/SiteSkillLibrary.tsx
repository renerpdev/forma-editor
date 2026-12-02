import { useEffect, useId, useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { siteSkillSelectionLimit, type SiteSkill, type SiteSkillScope, type SiteSkillSummary } from '../shared/siteSkills';
import { ApiError } from './cloudClient';
import { Modal } from './Dialogs';
import { SiteSkillEditor } from './SiteSkillEditor';
import { deleteSiteSkill, getSiteSkill, listSiteSkills, sameSkillSelection } from './siteSkillClient';
import './siteSkillLibrary.css';

const libraries: { scope: SiteSkillScope; label: string }[] = [
  { scope: 'personal', label: 'Mis skills' }, { scope: 'workspace', label: 'Skills del espacio' },
];

interface Props {
  workspaceId: string;
  workspaceName: string;
  selection?: {
    skills: SiteSkillSummary[];
    hasPlan: boolean;
    onApply: (skills: SiteSkillSummary[]) => void;
    onDeleted: (id: string) => void;
  };
  onClose: () => void;
}

function summaryOf({ id, revision, scope, name, description }: SiteSkill): SiteSkillSummary {
  return { id, revision, scope, name, description };
}

function errorMessage(cause: unknown) {
  return cause instanceof TypeError ? 'Comprueba tu conexión y vuelve a intentarlo.' :
    cause instanceof Error ? cause.message : 'No se pudo acceder a la biblioteca.';
}

export default function SiteSkillLibrary({ workspaceId, workspaceName, selection, onClose }: Props) {
  const [skills, setSkills] = useState<SiteSkillSummary[]>();
  const [chosenIds, setChosenIds] = useState(() => selection?.skills.map(skill => skill.id) ?? []);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [editor, setEditor] = useState<SiteSkill | 'new'>();
  const [opening, setOpening] = useState<string>();
  const [removing, setRemoving] = useState<SiteSkillSummary>();
  const detailRequest = useRef<AbortController>(null);
  const groupId = useId();

  useEffect(() => {
    const controller = new AbortController();
    setSkills(undefined);
    setLoadError('');
    void listSiteSkills(workspaceId, controller.signal).then(({ skills }) => {
      if (!controller.signal.aborted) setSkills(skills);
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError(errorMessage(cause));
    });
    return () => controller.abort();
  }, [workspaceId, loadAttempt]);
  useEffect(() => () => detailRequest.current?.abort(), []);

  const chosen = chosenIds.flatMap(id => skills?.find(skill => skill.id === id) ?? []);
  const changedSinceSelection = skills && selection?.skills.some(selected =>
    !skills.some(skill => skill.id === selected.id && skill.revision === selected.revision));

  function storeSummary(skill: SiteSkillSummary) {
    setSkills(previous => [...(previous ?? []).filter(item => item.id !== skill.id), skill]);
  }

  async function openEditor(summary: SiteSkillSummary) {
    if (detailRequest.current) return;
    const controller = new AbortController();
    detailRequest.current = controller;
    setOpening(summary.id);
    setNotice(undefined);
    try {
      const { skill } = await getSiteSkill(workspaceId, summary.id, controller.signal);
      if (!controller.signal.aborted) { storeSummary(summaryOf(skill)); setEditor(skill); }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setNotice({ text: errorMessage(cause), error: true });
        if (cause instanceof ApiError && cause.status === 404) setLoadAttempt(value => value + 1);
      }
    } finally {
      detailRequest.current = null;
      if (!controller.signal.aborted) setOpening(undefined);
    }
  }

  function saved(skill: SiteSkill) {
    storeSummary(summaryOf(skill));
    setEditor(undefined);
    setNotice({ text: 'Skill guardada.' });
  }

  function deleted(id: string) {
    setSkills(previous => previous?.filter(skill => skill.id !== id));
    setChosenIds(previous => previous.filter(chosen => chosen !== id));
    selection?.onDeleted(id);
    setRemoving(undefined);
    setNotice({ text: 'Skill eliminada.' });
  }

  return <>
    <Modal title="Biblioteca de skills" className="site-skill-library" onClose={onClose}>
      <div className="modal-body site-skill-list">
        <div className="site-skill-tools">
          <p className="muted-note">{selection ? 'Elige las instrucciones que se aplicarán a este sitio.' : 'Guarda instrucciones para generar sitios con IA.'}</p>
          <button type="button" className="button secondary" disabled={!skills || !!opening} onClick={() => { setNotice(undefined); setEditor('new'); }}>
            <Plus size={15} />Nueva skill
          </button>
        </div>
        {!skills && (loadError ? <div className="site-skill-load-error">
          <p className="form-error" role="alert">{loadError}</p>
          <button type="button" className="button secondary" onClick={() => setLoadAttempt(value => value + 1)}>Reintentar</button>
        </div> : <p role="status" className="muted-note">Cargando las skills…</p>)}
        {skills && libraries.map(({ scope, label }) => {
          const scoped = skills.filter(skill => skill.scope === scope).sort((a, b) => a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id));
          return <section key={scope} role="group" aria-labelledby={groupId + scope} className="site-skill-group">
            <h3 id={groupId + scope}>{label}</h3>
            {scoped.length === 0 ? <p className="muted-note">
              {scope === 'personal' ? 'Todavía no tienes skills personales.' : 'Todavía no hay skills en ' + workspaceName + '.'}
            </p> : <ul>{scoped.map(skill => {
              const checked = chosenIds.includes(skill.id);
              const nameId = groupId + '-name-' + skill.id;
              const descriptionId = groupId + '-description-' + skill.id;
              const title = <span className="site-skill-title"><strong id={nameId}>{skill.name}</strong>
                {skill.description && <small id={descriptionId}>{skill.description}</small>}</span>;
              return <li key={skill.id}>
                {selection ? <label className="site-skill-choice">
                  <input type="checkbox" aria-labelledby={nameId} aria-describedby={skill.description ? descriptionId : undefined}
                    checked={checked} disabled={!checked && chosen.length >= siteSkillSelectionLimit}
                    onChange={event => {
                      if (event.currentTarget.checked) setChosenIds(previous => [...previous, skill.id]);
                      else setChosenIds(previous => previous.filter(id => id !== skill.id));
                    }} />{title}
                </label> : title}
                <button type="button" className="icon-button" aria-label={'Editar ' + skill.name} data-control-tip={'Editar ' + skill.name} disabled={!!opening}
                  onClick={() => void openEditor(skill)}><Pencil size={15} /></button>
                <button type="button" className="icon-button" aria-label={'Eliminar ' + skill.name} data-control-tip={'Eliminar ' + skill.name} disabled={!!opening}
                  onClick={() => { setNotice(undefined); setRemoving(skill); }}><Trash2 size={15} /></button>
              </li>;
            })}</ul>}
          </section>;
        })}
        {changedSinceSelection && <p className="muted-note" role="status">Hay cambios en las skills de tu selección. Al aplicarla, usarás las versiones disponibles.</p>}
        {selection && chosen.length > 1 && <p className="muted-note">Si las instrucciones difieren, tiene prioridad la primera skill que elegiste.</p>}
        {skills && selection?.hasPlan && !sameSkillSelection(selection.skills, chosen) &&
          <p className="muted-note" role="status">Al aplicar esta selección, tendrás que generar otra estructura para el sitio.</p>}
        {opening && <p className="muted-note" role="status">Abriendo la skill…</p>}
        {notice && <p className={notice.error ? 'form-error' : 'muted-note'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      </div>
      <div className="modal-actions">
        {selection && <small className="site-skill-count" role="status">{chosen.length} de {siteSkillSelectionLimit} seleccionadas</small>}
        <button type="button" className="button secondary" onClick={onClose}>{selection ? 'Cancelar' : 'Cerrar'}</button>
        {selection && <button type="button" className="button primary" disabled={!skills || !!opening} onClick={() => selection.onApply(chosen)}>Aplicar selección</button>}
      </div>
    </Modal>
    {editor && <SiteSkillEditor workspaceId={workspaceId} initial={editor === 'new' ? undefined : editor} onSaved={saved} onClose={() => setEditor(undefined)} />}
    {removing && <DeleteSkill workspaceId={workspaceId} skill={removing} selected={!!selection?.skills.some(skill => skill.id === removing.id)}
      onClose={() => setRemoving(undefined)} onDeleted={() => deleted(removing.id)}
      onConflict={message => {
        setRemoving(undefined);
        setNotice({ text: message, error: true });
        setLoadAttempt(value => value + 1);
      }} />}
  </>;
}

function DeleteSkill({ workspaceId, skill, selected, onClose, onDeleted, onConflict }: {
  workspaceId: string; skill: SiteSkillSummary; selected: boolean; onClose: () => void; onDeleted: () => void; onConflict: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function remove() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      await deleteSiteSkill(workspaceId, skill, controller.signal);
      if (!controller.signal.aborted) onDeleted();
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof ApiError && (cause.status === 404 || cause.status === 409)) onConflict(errorMessage(cause));
        else setError(errorMessage(cause));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <Modal title="Eliminar skill" initialFocus={cancel} onClose={onClose} closeDisabled={busy}>
    <div className="modal-body site-skill-delete">
      <p>Se eliminará permanentemente <strong>{skill.name}</strong> de {skill.scope === 'personal' ? 'tu biblioteca personal' : 'la biblioteca del espacio'}.</p>
      {selected && <p>También se quitará de la selección de este sitio.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
    <div className="modal-actions">
      <button type="button" className="button secondary" ref={cancel} disabled={busy} onClick={onClose}>Cancelar</button>
      <button type="button" className="button site-delete-confirm" disabled={busy} onClick={() => void remove()}>{busy ? 'Eliminando…' : 'Eliminar skill'}</button>
    </div>
  </Modal>;
}
