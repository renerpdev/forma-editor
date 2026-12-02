import {usePersonalDraft} from './personalDraft';
import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type FocusEvent, type FormEvent, type Ref } from 'react';
import { ArrowDown, BookOpen, Check, ChevronDown, CircleHelp, FileSearch, FolderPlus, Link, Pencil, Plus, Type, X } from 'lucide-react';
import { cmsFieldTypes, id, lowerSlug, routePath, type Collection, type Field, type Page, type Project } from './model';
import { basicFields, collectionHelp, fieldCatalog, presets, type CmsHelp } from './cmsFieldCatalog';
import { duplicateRoute, PanelHeading, type CmsDraftHandle } from './CmsForms';
import { fieldSections, RecordFields } from './CmsRecordFields';
import { referenceField } from './cmsValues';
import { controlTip } from './controlTip';

export type CollectionDefinition = Pick<Collection, 'id' | 'name' | 'fields' | 'fieldGroups'>;
type FieldDraft = Omit<Field, 'key' | 'options'> & { key?: string; choices: string; originGroup: string };
type FieldGroup = NonNullable<Collection['fieldGroups']>[number];

const optionValues = (choices: string[]) => [...new Set(choices.map(choice => choice.trim()).filter(Boolean))];

function schemaSignature(name: string, path: string | null, fields: Field[], groups: FieldGroup[]) {
  return JSON.stringify([
    name.trim(), path === null ? null : routePath(path),
    fields.map(field => [field.key, field.name.trim(), field.type, field.groupId || '',
      field.type !== 'switch' && !!field.required, field.type === 'option' ? optionValues(field.options ?? []) : [],
      referenceField(field) ? field.collectionId || '' : '']),
    groups.map(group => [group.id, group.name.trim()]),
  ]);
}

export function CollectionEditor({ draftRef, project, collection, onSave, onCancel, onDirty }: {
  draftRef: Ref<CmsDraftHandle>;
  project: Project; collection?: Collection; onSave: (definition: CollectionDefinition, page?: Page) => void;
  onCancel: () => void; onDirty: (dirty: boolean) => void;
}) {
  const formId = useId(), previewId = useId();
  const [collectionId] = useState(() => collection?.id ?? id());
  const template = collection && project.pages.find(p => p.collectionId === collection.id);
  const [name, setName] = useState(collection?.name ?? '');
  const [fields, setFields] = useState<Field[]>(collection?.fields ?? basicFields);
  const [groups, setGroups] = useState<FieldGroup[]>(collection?.fieldGroups ?? []);
  const [groupDraft, setGroupDraft] = useState<{ id?: string; name: string } | null>(null);
  const [groupError, setGroupError] = useState('');
  const [preset, setPreset] = useState('');
  const [withPage, setWithPage] = useState(Boolean(template) || !collection);
  const [path, setPath] = useState<string | null>(template?.path ?? null);
  const [picker, setPicker] = useState<string | null>(collection ? null : '');
  const [editing, setEditing] = useState<FieldDraft | null>(null);
  const [fieldError, setFieldError] = useState('');
  const localDraft=usePersonalDraft('schema-'+(collection?.id??'new'),JSON.stringify(collection?{name:collection.name,fields:collection.fields}:null),
    {name,fields,groups,preset,withPage,path,editing,groupDraft},d=>{setName(d.name);setFields(d.fields);setGroups(d.groups);setPreset(d.preset);setWithPage(d.withPage);setPath(d.path);setEditing(d.editing);setGroupDraft(d.groupDraft);},true);
  useImperativeHandle(draftRef, () => ({ discard: localDraft.clear }));
  const [error, setError] = useState('');
  const [hoverHelp, setHoverHelp] = useState<CmsHelp | null>(null);
  const [focusHelp, setFocusHelp] = useState<CmsHelp | null>(null);
  const pointerFocus = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const help = hoverHelp ?? focusHelp;
  const shownPath = path ?? lowerSlug(name);
  const pagePath = withPage ? shownPath : null;
  const [baseline] = useState(() => schemaSignature(name, pagePath, fields, groups));
  const pendingField = editing ? buildField(editing, true) : undefined;
  const fieldHasInput = editing && (editing.key || editing.name.trim() || editing.choices.trim() || editing.collectionId || editing.required);
  const groupHasInput = groupDraft && (groupDraft.id || groupDraft.name.trim());
  const effectiveFields = fieldHasInput && pendingField ? withField(pendingField) : fields;
  const effectiveGroups = groupHasInput ? withGroup({ id: groupDraft.id ?? '', name: groupDraft.name }) : groups;
  const dirty = schemaSignature(name, pagePath, effectiveFields, effectiveGroups) !== baseline;
  const canSave = dirty && !!name.trim();
  const wasDirty = useRef(false);
  useLayoutEffect(() => {
    if (dirty === wasDirty.current) return;
    wasDirty.current = dirty;
    onDirty(dirty);
    if (dirty) localDraft.touch();
    else localDraft.clear();
  }, [dirty, localDraft, onDirty]);
  const base = withPage ? routePath(shownPath || 'coleccion') : undefined;
  const primary = fields.find(f => f.type === 'text');
  const lockedType = !!collection?.fields.some(f => f.key === editing?.key);
  const draftGroup = editing?.groupId ?? '';
  const sections = fieldSections(fields, groups);
  const targets = [...project.collections.filter(c => c.id !== collectionId), { id: collectionId, name: (name.trim() || 'Nueva colección') + ' (esta colección)' }];

  function helpEvents(topic: CmsHelp) {
    return {
      'aria-controls': previewId, 'aria-description': topic.description,
      onMouseEnter: () => setHoverHelp(topic),
      onMouseLeave: () => setHoverHelp(current => current === topic ? null : current),
      onPointerDown: () => { pointerFocus.current = true; setFocusHelp(null); },
      onFocus: (e: FocusEvent<HTMLButtonElement>) => {
        if (!pointerFocus.current && e.currentTarget.matches(':focus-visible')) { setHoverHelp(null); setFocusHelp(topic); }
      },
      onPointerUp: () => { pointerFocus.current = false; },
      onBlur: () => setFocusHelp(current => current === topic ? null : current),
    };
  }
  function clearHelp() { setHoverHelp(null); setFocusHelp(null); }
  function helpButton(topic: CmsHelp) {
    return <button type="button" className="cms-help-button" aria-label={'Ayuda sobre ' + topic.title.toLocaleLowerCase('es')}
      {...helpEvents(topic)} onClick={e => e.detail ? setHoverHelp(topic) : setFocusHelp(topic)}><CircleHelp size={14} /></button>;
  }
  function focusAdd(group: string) {
    requestAnimationFrame(() => Array.from(form.current?.querySelectorAll<HTMLButtonElement>('[data-cms-add-field]') ?? [])
      .find(button => button.dataset.cmsAddField === group)?.focus());
  }
  function openPicker(group: string, keyboard: boolean, type: Field['type'] = 'text') {
    setPicker(group); setFieldError(''); clearHelp();
    if (keyboard) requestAnimationFrame(() => form.current?.querySelector<HTMLButtonElement>('[data-cms-type="' + type + '"]')?.focus());
  }
  function closeField(group: string) {
    setEditing(null); setPicker(null); setFieldError(''); clearHelp(); focusAdd(group);
  }
  function cancelPicker(group: string) {
    if (editing) { setPicker(null); clearHelp(); }
    else closeField(group);
  }
  function choosePreset(selected: typeof presets[number]) {
    const previous = presets.find(candidate => candidate.name === preset);
    const priorFields = previous?.fields ?? basicFields;
    const own = fields.filter(f => !priorFields.includes(f));
    // Keep user-edited fields when switching templates, including their stable binding keys.
    setFields([...selected.fields.map(f => own.find(custom => custom.key === f.key) ?? f), ...own.filter(f => !selected.fields.some(s => s.key === f.key))]);
    if (!name.trim() || name === previous?.name) setName(selected.name);
    setPreset(selected.name); if (!editing) setPicker(null); clearHelp(); setError('');
  }
  function buildField(draft: FieldDraft, preview = false): Field {
    const result: Field = { key: draft.key ?? (preview ? '@draft' : lowerSlug(draft.name)), name: draft.name.trim(), type: draft.type };
    if (draft.groupId) result.groupId = draft.groupId;
    if (draft.required && draft.type !== 'switch') result.required = true;
    if (draft.type === 'option') result.options = optionValues(draft.choices.split('\n'));
    if (referenceField(result)) result.collectionId = draft.collectionId;
    return result;
  }
  function withField(field: Field) {
    return fields.some(f => f.key === field.key) ? fields.map(f => f.key === field.key ? field : f) : [...fields, field];
  }
  function applyField() {
    if (!editing) return fields;
    const next = buildField(editing);
    const normalized = lowerSlug(editing.name);
    if (!normalized || !next.key || next.key === 'slug' || next.key === 'prototype' || Object.hasOwn(Object.prototype, next.key) ||
      fields.some(f => f.key !== editing.key && (f.key === next.key || lowerSlug(f.name) === normalized))) {
      setFieldError('Escribe un nombre de campo único.'); return;
    }
    if (next.type === 'option') {
      if (!next.options?.length) { setFieldError('Añade al menos una opción.'); return; }
      if (collection?.entries.some(entry => entry.values[next.key] && !next.options!.includes(entry.values[next.key]))) {
        setFieldError('Conserva las opciones que ya usan los registros.'); return;
      }
    }
    if (referenceField(next) && !targets.some(c => c.id === next.collectionId)) { setFieldError('Elige la colección de destino.'); return; }
    setFieldError(''); return withField(next);
  }
  function finishField() {
    const next = applyField();
    if (!next) return;
    setFields(next); closeField(editing?.originGroup ?? draftGroup);
  }
  function withGroup(group: FieldGroup) {
    return groupDraft?.id ? groups.map(g => g.id === group.id ? group : g) : [...groups, group];
  }
  function applyGroup() {
    if (!groupDraft) return groups;
    const label = groupDraft.name.trim();
    const known = ['Información básica', 'Campos personalizados', ...groups.filter(group => group.id !== groupDraft.id).map(group => group.name)];
    if (!label || known.some(name => name.localeCompare(label, 'es', { sensitivity: 'base' }) === 0)) {
      setGroupError('Escribe un nombre de grupo único.'); return;
    }
    return withGroup({ id: groupDraft.id ?? id(), name: label });
  }
  function finishGroup() {
    const next = applyGroup();
    if (!next) return;
    setGroups(next); setGroupDraft(null); setGroupError('');
  }
  function selectType(type: Field['type'], group: string) {
    const draft = editing ?? { name: '', choices: '', groupId: group || undefined, originGroup: group };
    setEditing({ ...draft, type }); setPicker(null); setFieldError(''); clearHelp();
  }
  function leaveDraft() {
    if (!fieldHasInput) return true;
    const next = applyField();
    if (!next) return false;
    setFields(next);
    return true;
  }
  function save(e: FormEvent) {
    e.preventDefault();
    if (!canSave || !form.current?.reportValidity()) return;
    const finalFields = fieldHasInput ? applyField() : fields;
    const finalGroups = groupHasInput ? applyGroup() : groups;
    if (!finalFields || !finalGroups) return;
    const cleanName = name.trim();
    const definition = { id: collectionId, name: cleanName, fields: finalFields, fieldGroups: finalGroups };
    let page: Page | undefined;
    if (withPage) {
      const route = routePath(shownPath);
      if (route === '/' && template?.path !== '/') { setError('Escribe una ruta para las páginas de los registros.'); return; }
      if (project.pages.some(p => p.collectionId && p.id !== template?.id && p.path === route)) {
        setError('Otra plantilla de colección ya usa esa ruta.'); return;
      }
      if (!template || template.path !== route) {
        page = template ? { ...template, path: route } : { id: id(), name: cleanName, path: route, seoTitle: '', description: '', collectionId, nodes: [] };
        if (duplicateRoute({ ...project, pages: [...project.pages.filter(p => p.id !== page!.id), page] })) {
          setError('La ruta de uno de los registros coincide con otra página del sitio.'); return;
        }
      }
    }
    try { onSave(definition, page); localDraft.clear(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar la colección.'); }
  }
  function fieldBuilder() {
    if (!editing) return null;
    const { Icon, title } = fieldCatalog[editing.type];
    return <div className="cms-field-builder" onKeyDown={e => {
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); finishField(); }
      if (e.key === 'Escape') { e.preventDefault(); closeField(editing.originGroup); }
    }}>
      <div className="cms-builder-type"><Icon size={17} /><strong>{title}</strong>
        {!lockedType && <button type="button" className="cms-text-action" onClick={e => openPicker(editing.originGroup, e.detail === 0, editing.type)}>Cambiar tipo</button>}
        <button type="button" className="icon-button" aria-label="Cancelar campo" {...controlTip('Cierra la edición del campo sin aplicarla.')} onClick={() => closeField(editing.originGroup)}><X size={15} /></button>
      </div>
      <label className="field"><span className="field-label">Nombre del campo</span><input value={editing.name} autoFocus
        onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="Ej. Portada" /></label>
      {groups.length > 0 && <label className="field"><span className="field-label">Grupo</span>
        <select value={draftGroup} onChange={e => setEditing({ ...editing, groupId: e.target.value || undefined })}>
          {sections.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select></label>}
      {editing.type === 'option' && <label className="field"><span className="field-label">Opciones · una por línea</span>
        <textarea rows={3} value={editing.choices} onChange={e => setEditing({ ...editing, choices: e.target.value })} /></label>}
      {(editing.type === 'reference' || editing.type === 'references') && <label className="field"><span className="field-label">Colección de destino</span>
        <select value={editing.collectionId ?? ''} disabled={lockedType} onChange={e => setEditing({ ...editing, collectionId: e.target.value })}>
          <option value="">Selecciona una colección</option>{targets.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>}
      <div className="cms-actions">
        {editing.type !== 'switch' && <label className="check-line"><input type="checkbox" checked={!!editing.required}
          onChange={e => setEditing({ ...editing, required: e.target.checked })} />Obligatorio</label>}
        <button type="button" className="button secondary" {...controlTip('Aplica la definición del campo al borrador de la colección.')} onClick={finishField}><Check size={14} />Aplicar campo</button>
      </div>
      {fieldError && <p className="form-error" role="alert">{fieldError}</p>}
    </div>;
  }
  const candidate = pendingField ? { ...pendingField, name: pendingField.name || 'Nuevo campo' } : picker !== null
    ? { key: '@draft', name: 'Nuevo campo', type: 'text' as const, groupId: picker || undefined } : undefined;
  return <div className="cms-columns cms-schema">
    <div className="cms-document">
      <PanelHeading title={collection ? 'Ajustes de colección' : 'Nueva colección'}>
        <button type="button" className="button secondary" {...controlTip('Vuelve a los registros de la colección.')} onClick={onCancel}>Cancelar</button>
        <button type="submit" form={formId} className="button primary" disabled={!canSave}
          {...controlTip(!name.trim() ? 'Escribe el nombre de la colección para continuar.' : !dirty ? 'No hay cambios para guardar.' : 'Guarda la configuración, los grupos y los campos de la colección.')}>{collection ? 'Guardar cambios' : 'Crear colección'}</button>
      </PanelHeading>
      <form ref={form} id={formId} data-cms-editor className="cms-scroll" onSubmit={save} noValidate onChange={() => setError('')}
        onKeyDownCapture={e => { pointerFocus.current = false; if (e.key === 'Tab') setHoverHelp(null); }} onKeyDown={e => { if (e.key === 'Escape') clearHelp(); }}>
        {!collection && <section className="cms-section"><h3>Plantillas de colección</h3><div className="cms-presets">
          {presets.map(p => <button key={p.name} className="button secondary" type="button" aria-pressed={preset === p.name} onClick={() => choosePreset(p)}>{p.name}</button>)}
        </div></section>}
        <section className="cms-section cms-fields"><h3>Configuración de la colección</h3>
          <div className="field"><div className="cms-label-with-help"><label htmlFor={formId + '-name'} className="field-label">Nombre de la colección <span aria-hidden="true">*</span></label>{helpButton(collectionHelp.name)}</div>
            <input id={formId + '-name'} value={name} onChange={e => setName(e.target.value)} placeholder="Ej. Artículos de blog" required autoFocus={!collection} />
          </div>
          {withPage && <div className="field"><div className="cms-label-with-help"><label htmlFor={formId + '-path'} className="field-label">Ruta de la colección <span aria-hidden="true">*</span></label>{helpButton(collectionHelp.path)}</div>
            <input id={formId + '-path'} value={shownPath} onChange={e => setPath(e.target.value)} placeholder="Ej. articulos" required />
            {base && <span className="cms-path-sample"><Link size={12} />{base}{'{slug}'}/</span>}
          </div>}
          {!template && <label className="check-line"><input type="checkbox" checked={withPage} onChange={e => setWithPage(e.target.checked)} />Crear una página para cada registro</label>}
        </section>
        <section className="cms-section cms-schema-fields"><div className="cms-fields-heading">
          <div className="cms-label-with-help"><h3>Campos de la colección</h3>{helpButton(collectionHelp.fields)}</div>
          <button type="button" className="button secondary" {...controlTip('Crea una sección para organizar los campos del formulario.')} onClick={() => { setGroupDraft({ name: '' }); setGroupError(''); }}><FolderPlus size={14} />Añadir grupo</button>
        </div>
          {groupDraft && <div className="cms-group-editor" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); finishGroup(); } }}>
            <label className="field"><span className="field-label">Nombre del grupo</span><input value={groupDraft.name} autoFocus onChange={e => setGroupDraft({ ...groupDraft, name: e.target.value })} /></label>
            <button type="button" className="button secondary" onClick={finishGroup}>Guardar grupo</button>
            <button type="button" className="icon-button" aria-label="Cancelar grupo" {...controlTip('Cierra la edición del grupo sin aplicarla.')} onClick={() => { setGroupDraft(null); setGroupError(''); }}><X size={14} /></button>
            {groupError && <p role="alert" className="form-error">{groupError}</p>}
          </div>}
          <details className="cms-field-group" open><summary>Información básica<ChevronDown size={14} /></summary>
            {primary && <div className="cms-field-row"><Type size={15} /><span>{primary.name}</span><small>Texto</small></div>}
            <div className="cms-field-row"><Link size={15} /><span>Slug</span><small>Ruta</small></div>
          </details>
          {sections.map(group => <details key={group.id} open className="cms-field-group" onToggle={e => {
            if (!e.currentTarget.open && picker === group.id) clearHelp();
          }}>
            <summary>{group.name}<ChevronDown size={14} /></summary>
            {group.id && <button type="button" className="cms-text-action cms-group-rename" onClick={() => { setGroupDraft({ id: group.id, name: group.name }); setGroupError(''); }}><Pencil size={12} />Renombrar grupo</button>}
            {group.fields.map(f => {
              const { Icon, title } = fieldCatalog[f.type];
              return <div className="cms-field-row" key={f.key}><Icon size={15} /><span>{f.name}{f.required && ' *'}</span><small>{title}</small>
                <button type="button" className="icon-button" aria-label={'Editar campo ' + f.name} {...controlTip('Edita el nombre y las opciones del campo «' + f.name + '».')}
                  onClick={() => {
                    if (editing?.key === f.key && picker === null) { form.current?.querySelector<HTMLInputElement>('.cms-field-builder input')?.focus(); return; }
                    if (!leaveDraft()) return;
                    setEditing({ ...f, originGroup: group.id, choices: f.options?.join('\n') ?? '' }); setPicker(null); setFieldError(''); clearHelp();
                  }}><Pencil size={13} /></button>
              </div>;
            })}
            {picker === group.id ? <div className="cms-type-picker" onKeyDown={e => {
              if (e.key === 'Escape') { e.preventDefault(); cancelPicker(group.id); }
            }}>
              <div className="cms-picker-heading"><span><ArrowDown size={14} />Elige un tipo de campo</span>
                <button type="button" className="cms-text-action" aria-label="Cancelar selección de tipo" onClick={() => cancelPicker(group.id)}><X size={13} />Cancelar</button></div>
              <div className="cms-type-grid" role="group" aria-label="Tipos de campo">
                {cmsFieldTypes.map(type => { const topic = fieldCatalog[type]; return <button type="button" className="cms-type-card" data-cms-type={type} key={type}
                  {...helpEvents(topic)} onClick={() => selectType(type, group.id)}><topic.Icon size={23} strokeWidth={1.4} /><span>{topic.title}</span></button>; })}
              </div>
            </div> : editing && editing.originGroup === group.id ? fieldBuilder() :
              <button type="button" data-cms-add-field={group.id} className="cms-text-action" onClick={e => { if (!leaveDraft()) return; setEditing(null); openPicker(group.id, e.detail === 0); }}><Plus size={14} />Añadir campo</button>}
          </details>)}
          {error && <p className="form-error" role="alert">{error}</p>}
        </section>
      </form>
    </div>
    <aside id={previewId} className="cms-preview" aria-label="Asistente de colección">
      <header className="cms-preview-heading">{help ? <BookOpen size={20} /> : <FileSearch size={20} />}
        <div><h2>{help ? 'Ayuda contextual' : 'Vista previa del formulario'}</h2><p>{help ? 'Configuración de la colección' : 'Así se verá el formulario al crear un registro.'}</p></div>
      </header>
      <div className="cms-scroll" hidden={!!help}>
        <RecordFields fields={candidate ? withField(candidate) : fields} groups={groups} collections={project.collections}
          values={{}} slug="" base={base} activeKey={candidate?.key} />
      </div>
      {help && <div className="cms-scroll"><section className="cms-section cms-help-content"><help.Icon size={27} strokeWidth={1.5} />
          <h3>{help.title}</h3><p>{help.description}</p><div className="cms-help-example"><strong>Ejemplo</strong><p>{help.example}</p></div>
        </section></div>}
    </aside>
  </div>;
}
