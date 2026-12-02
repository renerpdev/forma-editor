import { useState } from 'react';
import { ArrowDown, ArrowUp, FilePlus2, Pencil, Plus, Trash2 } from 'lucide-react';
import { aiPageLimit, aiSectionKind, aiSectionKinds, aiSectionLimit, aiSectionNameLimit, aiSectionPurposeLimit, readAiSection, reorderAiSections,
  type AiNamedSection, type AiPageOutline, type AiSectionKind, type AiSectionOutline, type AiSitePlan } from '../shared/aiGeneration';
import { aiSectionLabel, aiSectionLabels } from './aiSiteCompositions';
import { Modal, ModalActions } from './Dialogs';
import { lowerSlug } from './model';

export function AiSiteOutline({ plan, selected, onSelect, onChange }: {
  plan: AiSitePlan; selected: AiPageOutline;
  onSelect: (path: string) => void; onChange: (plan: AiSitePlan) => void;
}) {
  const [newName, setNewName] = useState('');
  const [newSection, setNewSection] = useState<AiSectionKind | 'custom'>('custom');
  const [editingSection, setEditingSection] = useState<number | 'new'>();
  const home = selected.path === '/';

  function changePage(change: Partial<AiPageOutline>) {
    onChange({ ...plan, pages: plan.pages.map(page => page.path === selected.path ? { ...page, ...change } : page) });
  }
  function addPage() {
    const name = newName.trim();
    if (!name || plan.pages.length >= aiPageLimit) return;
    const base = lowerSlug(name).slice(0, 80).replace(/-$/, '') || 'pagina';
    let path = '/' + base + '/';
    for (let suffix = 2; plan.pages.some(page => page.path === path); suffix++) path = '/' + base + '-' + suffix + '/';
    onChange({ ...plan, pages: [...plan.pages, { name, path, sections: [{ name }] }] });
    onSelect(path);
    setNewName('');
  }
  function moveSection(index: number, offset: number) {
    const order = selected.sections.map((_, at) => at);
    const next = index + offset;
    [order[index], order[next]] = [order[next], order[index]];
    replaceSectionOrder(order);
  }
  function replaceSectionOrder(order: number[]) {
    const updated = reorderAiSections(selected, order, plan.shell);
    onChange({ ...plan, pages: plan.pages.map(page => page.path === selected.path ? updated : page) });
  }
  return <div className="ai-outline-fields">
    <label className="field"><span className="field-label">Nombre del sitio</span>
      <input maxLength={160} value={plan.name} onChange={event => onChange({ ...plan, name: event.target.value })} />
    </label>
    <div className="ai-divider" />
    <label className="field"><span className="field-label">Página</span>
      <select value={selected.path} onChange={event => onSelect(event.target.value)}>
        {plan.pages.map(page => <option key={page.path} value={page.path}>{page.name || page.path}</option>)}
      </select>
    </label>
    <div className="ai-inline-control">
      <label className="field"><span className="field-label">Nombre de la página</span>
        <input maxLength={100} value={selected.name} onChange={event => changePage({ name: event.target.value })} />
      </label>
      {!home && <button type="button" className="icon-button" aria-label="Quitar página" data-control-tip="Quitar página"
        onClick={() => {
          onChange({ ...plan, pages: plan.pages.filter(page => page.path !== selected.path) });
          onSelect('/');
        }}><Trash2 size={16} /></button>}
    </div>
    {selected.purpose && <p className="muted-note">{selected.purpose}</p>}
    <section className="ai-outline-sections" aria-label="Secciones de la página">
      <h2>Secciones</h2>
      <ol>
        {selected.sections.map((section, index) => <li key={index}>
          <span>{aiSectionLabel(section)}</span>
          <div>
            <button type="button" className="icon-button" aria-label={'Editar ' + aiSectionLabel(section)} aria-haspopup="dialog"
              onClick={() => setEditingSection(index)}><Pencil size={13} /></button>
            <button type="button" className="icon-button" aria-label={'Subir ' + aiSectionLabel(section)} disabled={index === 0}
              onClick={() => moveSection(index, -1)}><ArrowUp size={13} /></button>
            <button type="button" className="icon-button" aria-label={'Bajar ' + aiSectionLabel(section)} disabled={index === selected.sections.length - 1}
              onClick={() => moveSection(index, 1)}><ArrowDown size={13} /></button>
            <button type="button" className="icon-button" aria-label={'Quitar ' + aiSectionLabel(section)} disabled={selected.sections.length === 1}
              onClick={() => replaceSectionOrder(selected.sections.map((_, at) => at).filter(at => at !== index))}><Trash2 size={13} /></button>
          </div>
        </li>)}
      </ol>
      <div className="ai-inline-control">
        <select aria-label="Sección para agregar" disabled={selected.sections.length >= aiSectionLimit} value={newSection}
          onChange={event => setNewSection(event.target.value as typeof newSection)}>
          <option value="custom">Personalizada</option>
          {aiSectionKinds.map(kind => <option key={kind} value={kind}>{aiSectionLabels[kind]}</option>)}
        </select>
        <button type="button" className="button secondary" disabled={selected.sections.length >= aiSectionLimit}
          onClick={() => newSection === 'custom' ? setEditingSection('new') :
            changePage({ sections: [...selected.sections, { name: aiSectionLabels[newSection], kind: newSection }] })}><Plus size={14} />Agregar</button>
      </div>
    </section>
    <div className="ai-inline-control">
      <label className="field"><span className="field-label">Agregar página</span>
        <input value={newName} maxLength={100} disabled={plan.pages.length >= aiPageLimit} placeholder="Nombre de la página"
          onChange={event => setNewName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') addPage(); }} />
      </label>
      <button type="button" className="button secondary" aria-label="Agregar página" data-control-tip="Agregar página"
        disabled={!newName.trim() || plan.pages.length >= aiPageLimit} onClick={addPage}><FilePlus2 size={15} /></button>
    </div>
    {editingSection !== undefined && <SectionEditor initial={editingSection === 'new' ? undefined : selected.sections[editingSection]}
      onClose={() => setEditingSection(undefined)} onSave={section => {
        changePage({ sections: editingSection === 'new' ? [...selected.sections, section] :
          selected.sections.map((previous, index) => index === editingSection ? section : previous) });
        setEditingSection(undefined);
      }} />}
  </div>;
}

function SectionEditor({ initial, onClose, onSave }: {
  initial?: AiSectionOutline; onClose: () => void; onSave: (section: AiNamedSection) => void;
}) {
  const [error, setError] = useState('');
  const title = initial ? 'Editar sección' : 'Agregar sección';
  return <Modal title={title} onClose={onClose}>
    <form onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const kind = fields.get('kind');
      const section = readAiSection({ name: fields.get('name'), purpose: fields.get('purpose'), ...(kind && { kind }) });
      if (section && typeof section !== 'string') onSave(section);
      else setError('Escribe un nombre y revisa el propósito de la sección.');
    }}>
      <div className="modal-body form-grid">
        <label className="field"><span className="field-label">Nombre de la sección</span>
          <input name="name" autoFocus required maxLength={aiSectionNameLimit} defaultValue={initial && aiSectionLabel(initial)} />
        </label>
        <label className="field"><span className="field-label">Propósito de la sección</span>
          <textarea name="purpose" rows={3} maxLength={aiSectionPurposeLimit} defaultValue={typeof initial === 'object' ? initial.purpose : ''} />
        </label>
        <label className="field"><span className="field-label">Tipo sugerido</span>
          <select name="kind" defaultValue={initial && aiSectionKind(initial) || ''}>
            <option value="">Ninguno</option>
            {aiSectionKinds.map(kind => <option key={kind} value={kind}>{aiSectionLabels[kind]}</option>)}
          </select>
        </label>
        {error && <p role="alert" className="form-error">{error}</p>}
      </div>
      <ModalActions onClose={onClose} label={initial ? 'Guardar cambios' : 'Agregar sección'} />
    </form>
  </Modal>;
}
