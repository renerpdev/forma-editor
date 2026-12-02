import { useId, useMemo, useState } from 'react';
import { id, lowerSlug, routePath, type Page, type PageFolder, type Project } from './model';
import { isHomePage, pageFolders, pageSearchKey, parentPath } from './pageLibrary';
import { routesFor } from './render';

interface Fields {
  name: string;
  path: string | null;
  parent: string;
  collectionId: string;
  seoTitle: string;
  description: string;
}

export function usePageForm(project: Project, page?: Page, folder = '/', template = false) {
  const [draft, setDraft] = useState<Partial<Fields>>({});
  const isTemplate = template || page?.kind === 'template';
  const utility = page?.kind === 'not-found';
  const home = !!page && isHomePage(page);
  const name = draft.name ?? page?.name ?? '';
  const path = draft.path !== undefined ? draft.path : page?.path ?? null;
  const parent = draft.parent ?? folder;
  const shownPath = path ?? (lowerSlug(name) ? parent + lowerSlug(name) + '/' : '');
  const parentFolder = path === null ? parent : parentPath(routePath(path));
  const collectionId = draft.collectionId ?? page?.collectionId ?? '';
  const seoTitle = draft.seoTitle ?? page?.seoTitle ?? '';
  const description = draft.description ?? page?.description ?? '';
  const folders = useMemo(() => pageFolders(project), [project.pages, project.pageFolders]);

  function change(field: keyof Fields, value: string) {
    const baseline: Fields = { name: page?.name ?? '', path: page?.path ?? null, parent: folder,
      collectionId: page?.collectionId ?? '', seoTitle: page?.seoTitle ?? '', description: page?.description ?? '' };
    setDraft(old => {
      const next = { ...old, [field]: value };
      if (value === baseline[field]) delete next[field];
      return next;
    });
  }
  function move(next: string) {
    const slug = path === null ? '' : routePath(path).split('/').filter(Boolean).at(-1) ?? lowerSlug(name);
    setDraft(old => ({ ...old, parent: next, path: slug ? next + slug + '/' : null }));
  }
  function build(): Page {
    return {
      ...page, id: page?.id ?? id(), name: name.trim(),
      path: utility ? page!.path : isTemplate ? '' : home ? '/' : routePath(shownPath),
      seoTitle: seoTitle.trim(), description: description.trim(), collectionId: collectionId || undefined,
      kind: isTemplate ? 'template' : page?.kind, nodes: page?.nodes ?? [],
    };
  }
  const dirty = !!page && (name !== page.name || (!isTemplate && shownPath !== page.path) || collectionId !== (page.collectionId ?? '') ||
    seoTitle !== (page.seoTitle ?? '') || description !== (page.description ?? ''));
  return { project, name, parent, parentFolder, shownPath, collectionId, seoTitle, description, folders,
    isTemplate, home, utility, change, move, build, dirty };
}

export function pageFormIssue(project: Project, next: Page) {
  if (!next.name) return { field: 'name', message: 'Escribe un nombre.' };
  const others = project.pages.filter(p => p.id !== next.id);
  if (next.kind === 'template') {
    if (others.some(p => p.kind === 'template' && pageSearchKey(p.name) === pageSearchKey(next.name)))
      return { field: 'name', message: 'Ya existe una plantilla con ese nombre.' };
    return;
  }
  if (others.some(p => p.kind !== 'template' && p.path === next.path && Boolean(p.collectionId) === Boolean(next.collectionId)))
    return { field: 'path', message: 'Ya existe una página con esa ruta.' };
  const routes = routesFor({ ...project, pages: [...others, next] }).map(route => route.path);
  if (new Set(routes).size !== routes.length)
    return { field: 'path', message: 'Esta ruta coincide con otra página o entrada del CMS.' };
}

export function FolderSelect({ folders, value, onChange }: {
  folders: PageFolder[]; value: string; onChange: (path: string) => void;
}) {
  const label = useId();
  return <label className="field"><span id={label} className="field-label">Carpeta</span>
    <select aria-labelledby={label} value={value} onChange={event => onChange(event.target.value)}>
      <option value="/">Raíz del sitio</option>
      {folders.map(folder => <option key={folder.path} value={folder.path}>{folder.path}</option>)}
      {value !== '/' && !folders.some(folder => folder.path === value) && <option value={value}>{value}</option>}
    </select>
  </label>;
}

export function PageGeneralFields({ form, autoFocus = false, invalid, errorId }: {
  form: ReturnType<typeof usePageForm>; autoFocus?: boolean; invalid?: string; errorId?: string;
}) {
  const labels = useId();
  return <>
    <label className="field"><span className="field-label">Nombre</span>
      <input name="name" value={form.name} onChange={e => form.change('name', e.target.value)}
        aria-invalid={invalid === 'name' || undefined} aria-describedby={invalid === 'name' ? errorId : undefined}
        placeholder={form.isTemplate ? 'Ficha de proyecto' : 'Sobre el estudio'} required autoFocus={autoFocus} /></label>
    {!form.isTemplate && <>
      {!form.utility && !form.home && !form.collectionId && !!form.folders.length &&
        <FolderSelect folders={form.folders} value={form.parentFolder} onChange={form.move} />}
      <label className="field"><span className="field-label"><span id={labels + '-path'}>Ruta</span> {form.collectionId && <small id={labels + '-slug'}>+ slug del registro</small>}</span>
        <input name="path" aria-labelledby={labels + '-path'} value={form.shownPath} onChange={e => form.change('path', e.target.value)} readOnly={form.home || form.utility}
          aria-invalid={invalid === 'path' || undefined} aria-describedby={invalid === 'path' ? errorId : form.collectionId ? labels + '-slug' : undefined} placeholder={form.parent + 'sobre-el-estudio/'} /></label>
      {!form.home && !form.utility && <label className="field"><span id={labels + '-source'} className="field-label">Fuente de la página</span>
        <select aria-labelledby={labels + '-source'} value={form.collectionId} onChange={e => form.change('collectionId', e.target.value)}>
          <option value="">Página estática</option>{form.project.collections.map(item => <option key={item.id} value={item.id}>CMS · {item.name}</option>)}
        </select></label>}
    </>}
  </>;
}

export function PageSeoFields({ form }: { form: ReturnType<typeof usePageForm> }) {
  const descriptionLabel = useId();
  return <>
    <label className="field"><span className="field-label">Título SEO</span>
      <input value={form.seoTitle} onChange={e => form.change('seoTitle', e.target.value)} placeholder={form.name || 'Título de la página'} /></label>
    <label className="field"><span id={descriptionLabel} className="field-label">Descripción SEO</span>
      <textarea aria-labelledby={descriptionLabel} value={form.description} onChange={e => form.change('description', e.target.value)} placeholder="Describe la página en una frase." rows={3} /></label>
  </>;
}
