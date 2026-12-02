import type { AccountWorkspace, SiteFolder, SiteSummary } from './accountStore';

export const sortLabels = {
  created: 'Fecha de creación', name: 'Alfabético', type: 'Tipo', updated: 'Última modificación', published: 'Última publicación',
} as const;
export type SortField = keyof typeof sortLabels;
export type SitesScope = 'active' | 'own' | 'shared' | 'archived';
export type SiteEntry = { type: 'folder'; item: SiteFolder } | { type: 'site'; item: SiteSummary };
export interface SiteViewPreference { sort: SortField; ascending: boolean; layout: 'grid' | 'list' }
const initialView: SiteViewPreference = { sort: 'created', ascending: false, layout: 'grid' };

export function readSiteView(key: string): SiteViewPreference {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const data = JSON.parse(raw);
      return {
        sort: Object.hasOwn(sortLabels, data?.sort) ? data.sort : initialView.sort,
        ascending: data?.ascending === true, layout: data?.layout === 'list' ? 'list' : 'grid',
      };
    }
  } catch { /* Private browsing can disable local storage. */ }
  return initialView;
}
const compareNames = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
const dateFormat = new Intl.DateTimeFormat('es', { dateStyle: 'medium' });
const searchKey = (s: string) => s.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const siteCount = (n: number) => n === 1 ? '1 sitio' : n + ' sitios';
export function displaySiteDate(value?: string | null) {
  if (!value) return '';
  const time = Date.parse(value);
  return Number.isFinite(time) ? dateFormat.format(time) : '';
}

function entryDate(entry: SiteEntry, sort: 'created' | 'updated' | 'published') {
  const date = sort === 'created' ? entry.item.createdAt : sort === 'updated' ? entry.item.updatedAt :
    entry.type === 'site' ? entry.item.lastPublishedAt : undefined;
  return date ? Date.parse(date) : NaN;
}

export function siteEntries(workspace: AccountWorkspace, folderId: string | undefined, scope: SitesScope, query: string, sort: SortField, ascending: boolean) {
  const search = searchKey(query);
  const folders = workspace.folders ?? [];
  const entries: SiteEntry[] = [];
  if (scope !== 'archived' && scope !== 'shared' && (!folderId || search)) {
    for (const folder of folders) if (!search || searchKey(folder.name).includes(search))
      entries.push({ type: 'folder', item: folder });
  }
  for (const site of workspace.sites) {
    if (!!site.archivedAt !== (scope === 'archived')) continue;
    if ((scope === 'shared' && !site.shared) || (scope === 'own' && site.shared)) continue;
    if (search) {
      if (!searchKey(site.name).includes(search)) continue;
    } else if (scope !== 'archived' && (site.folderId ?? undefined) !== folderId) continue;
    entries.push({ type: 'site', item: site });
  }
  const direction = ascending ? 1 : -1;
  return entries.sort((a, b) => {
    if (sort === 'type' && a.type !== b.type) return (a.type === 'folder' ? -1 : 1) * direction;
    if (sort !== 'name' && sort !== 'type') {
      const left = entryDate(a, sort), right = entryDate(b, sort);
      if (Number.isFinite(left) !== Number.isFinite(right)) return Number.isFinite(left) ? -1 : 1;
      if (Number.isFinite(left) && left !== right) return (left - right) * direction;
    }
    const name = compareNames.compare(a.item.name, b.item.name);
    return (sort === 'name' ? direction * name : name) || a.item.id.localeCompare(b.item.id);
  });
}
