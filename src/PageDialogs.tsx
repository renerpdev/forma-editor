import { useRef, useState, type FormEvent } from 'react';
import { Modal, ModalActions } from './Dialogs';
import { lowerSlug, type Page, type PageFolder, type Project } from './model';
import { isHomePage, isStaticPage, pageFolders } from './pageLibrary';
import { FolderSelect, PageGeneralFields, PageSeoFields, pageFormIssue, usePageForm } from './PageFormFields';

export function FolderDialog({ project, onSave, onClose }: {
  project: Project; onSave: (folder: PageFolder) => void; onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [parent, setParent] = useState('/');
  const [error, setError] = useState('');
  const folders = pageFolders(project);
  const slug = lowerSlug(name);
  const path = parent + slug + '/';
  return <Modal title="Nueva carpeta" onClose={onClose}>
    <form onChange={() => setError('')} onSubmit={event => {
      event.preventDefault();
      if (!slug) { setError('Usa al menos una letra o un número en el nombre.'); return; }
      if (folders.some(folder => folder.path === path)) { setError('Ya existe una carpeta con esa ruta.'); return; }
      onSave({ name: name.trim(), path });
    }}>
      <div className="modal-body form-grid">
        <label className="field"><span className="field-label">Nombre de la carpeta</span>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Recursos" autoFocus required /></label>
        {!!folders.length && <FolderSelect folders={folders} value={parent} onChange={setParent} />}
        <p className="muted-note">Ruta de la carpeta <code>{slug ? path : parent}</code></p>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div><ModalActions label="Crear carpeta" onClose={onClose} />
    </form>
  </Modal>;
}

export function DeletePageDialog({ project, page, onDelete, onClose }: {
  project: Project; page: Page; onDelete: (replacementId?: string) => void; onClose: () => void;
}) {
  const home = isHomePage(page);
  const candidates = home ? project.pages.filter(other => other.id !== page.id && isStaticPage(other)) : [];
  const [replacement, setReplacement] = useState(candidates[0]?.id ?? '');
  const [error, setError] = useState('');
  const cancel = useRef<HTMLButtonElement>(null);
  const title = page.kind === 'template' ? 'Eliminar plantilla' : 'Eliminar página';
  return <Modal title={title} initialFocus={cancel} onClose={onClose}>
    <div className="modal-body form-grid">
      <p>¿Quieres eliminar «{page.name}»?</p>
      {home && (candidates.length ? <label className="field"><span className="field-label">Nueva página de inicio</span>
        <select value={replacement} onChange={event => { setReplacement(event.target.value); setError(''); }}>
          {candidates.map(other => <option key={other.id} value={other.id}>{other.name} · {other.path}</option>)}
        </select><small>La página elegida pasará a la ruta /.</small>
      </label> : <p>Se creará una página de inicio vacía en la ruta /.</p>)}
      {page.collectionId && <p>Los registros de la colección seguirán disponibles en el CMS.</p>}
      {page.kind === 'template' && <p>Las páginas creadas con esta plantilla conservarán su diseño.</p>}
      {!home && page.kind !== 'template' && <p className="muted-note">Los enlaces vinculados a esta página quedarán sin destino.</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </div>
    <div className="modal-actions">
      <button type="button" className="button danger" onClick={() => {
        try { onDelete(replacement || undefined); }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo eliminar la página.'); }
      }}>{title}</button>
      <button type="button" className="button secondary" ref={cancel} onClick={onClose}>Cancelar</button>
    </div>
  </Modal>;
}

interface PageDialogProps {
  project: Project; folder?: string; sourceId?: string; template?: boolean;
  onSave: (page: Page, shared: boolean, sourceId?: string) => void; onClose: () => void;
}

export function PageDialog({ project, folder = '/', sourceId, template, onSave, onClose }: PageDialogProps) {
  const form = usePageForm(project, undefined, folder, template);
  const [source, setSource] = useState(sourceId ?? '');
  const [shared, setShared] = useState(true);
  const [error, setError] = useState('');
  const { isTemplate, collectionId } = form;
  const sources = project.pages.filter(p => isTemplate ? isStaticPage(p) : p.kind === 'template');
  const dialogTitle = isTemplate ? 'Nueva plantilla' : 'Nueva página';

  function save(event: FormEvent) {
    event.preventDefault();
    const next = form.build();
    const issue = pageFormIssue(project, next);
    if (issue) { setError(issue.message); return; }
    try { onSave(next, !isTemplate && shared, !collectionId && source ? source : undefined); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar la página.'); }
  }

  return <Modal title={dialogTitle} onClose={onClose}>
    <form onSubmit={save} onChange={() => setError('')}><div className="modal-body form-grid">
      <PageGeneralFields form={form} autoFocus />
      {!collectionId && !!sources.length && <label className="field"><span className="field-label">{isTemplate ? 'Copiar diseño de' : 'Plantilla inicial'}</span>
        <select value={source} onChange={e => setSource(e.target.value)}>
          <option value="">{isTemplate ? 'Empezar en blanco' : 'Sin plantilla'}</option>
          {sources.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>}
      {!isTemplate && <>
        <PageSeoFields form={form} />
        {(!source || collectionId) && <label className="check-line"><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} /> Añadir encabezado y pie del sitio</label>}
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div><ModalActions onClose={onClose} label={isTemplate ? 'Crear plantilla' : 'Crear página'} /></form>
  </Modal>;
}
