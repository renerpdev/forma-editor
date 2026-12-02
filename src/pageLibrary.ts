import { id, type Page, type PageFolder, type Project } from './model';

export const notFoundPath = '/404.html';
export const isStaticPage = (page: Pick<Page, 'kind' | 'collectionId'>) => !page.kind && !page.collectionId;
export const isHomePage = (page: Pick<Page, 'kind' | 'collectionId' | 'path'>) => isStaticPage(page) && page.path === '/';

export function blankHomePage(): Page {
  return { id: id(), name: 'Inicio', path: '/', seoTitle: '', description: '', nodes: [] };
}

export function parentPath(path: string) {
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.length ? '/' + parts.join('/') + '/' : '/';
}

export function pageFolders(project: Project): PageFolder[] {
  const folders = new Map((project.pageFolders ?? []).map(folder => [folder.path, folder]));
  const roots = [...folders.keys(), ...project.pages.filter(isStaticPage).map(page => parentPath(page.path))];
  for (let path of roots) {
    while (path !== '/') {
      if (!folders.has(path)) folders.set(path, { path, name: path.split('/').filter(Boolean).at(-1)! });
      path = parentPath(path);
    }
  }
  return [...folders.values()].sort((a, b) => a.path.localeCompare(b.path, 'es'));
}

export const pageSearchKey = (value: string) => value.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export interface PageBranch extends PageFolder {
  pages: Page[];
  folders: PageBranch[];
}

export function pageTree(project: Project, query: string): PageBranch {
  const root: PageBranch = { name: '', path: '/', pages: [], folders: [] };
  const branches = new Map([['/', root]]);
  for (const folder of pageFolders(project)) {
    const branch: PageBranch = { ...folder, pages: [], folders: [] };
    branches.set(folder.path, branch);
  }
  for (const branch of branches.values()) {
    if (branch !== root) branches.get(parentPath(branch.path))!.folders.push(branch);
  }
  for (const page of project.pages.filter(isStaticPage)) {
    const parent = branches.get(parentPath(page.path))!;
    if (page.path === '/') parent.pages.unshift(page);
    else parent.pages.push(page);
  }
  if (!query) return root;
  function filter(branch: PageBranch): PageBranch | undefined {
    if (branch !== root && pageSearchKey(branch.name + ' ' + branch.path).includes(query)) return branch;
    const pages = branch.pages.filter(page => pageSearchKey(page.name + ' ' + page.path).includes(query));
    const folders = branch.folders.map(filter).filter((child): child is PageBranch => !!child);
    if (pages.length || folders.length) return { ...branch, pages, folders };
  }
  return filter(root) ?? { ...root, pages: [], folders: [] };
}
