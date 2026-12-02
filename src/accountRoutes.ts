import { editorSegments, type EditorMode } from '../shared/roles';
import { commentLink, type CommentLocation } from '../shared/commentMentions';

const settingsSegments = { general: '', members: 'acceso', publication: 'publicacion', seo: 'seo', integrations: 'integraciones',
  forms: 'formularios', fonts: 'fuentes', backups: 'respaldos' } as const;
export type SiteSettingsSection = keyof typeof settingsSegments;
export type SiteFormsView = 'submissions' | 'configuration';

export type AccountRoute =
  | { type: 'sites'; workspaceId?: string; folderId?: string }
  | { type: 'new-ai-site'; workspaceId: string; folderId?: string }
  | { type: 'workspaces' }
  | { type: 'workspace'; workspaceId?: string }
  | { type: 'team'; workspaceId: string; invite?: boolean }
  | { type: 'account' }
  | { type: 'editor'; siteId: string; mode?: EditorMode; comment?: CommentLocation }
  | { type: 'preview'; siteId: string; backupId?: string }
  | { type: 'settings'; siteId: string; section?: SiteSettingsSection; formsView?: SiteFormsView; showZipExport?: boolean };

export interface NavigationGuard {
  beforeLeave(discardDraft: boolean): Promise<void | false>;
}

export class UnsavedDraft extends Error {
  constructor() { super('Hay cambios sin guardar.'); }
}

export function accountPath(route: AccountRoute): string {
  if (route.type === 'new-ai-site') return accountPath({ ...route, type: 'sites' }) + '/nuevo/ia';
  if (route.type === 'sites') {
    if (!route.workspaceId) return '#/sitios';
    return '#/espacios/' + route.workspaceId + '/sitios' + (route.folderId ? '/carpeta/' + route.folderId : '');
  }
  if (route.type === 'workspaces') return '#/espacios';
  if (route.type === 'workspace') return route.workspaceId ? '#/espacios/' + route.workspaceId + '/ajustes' : '#/espacio/ajustes';
  if (route.type === 'team') return '#/espacios/' + route.workspaceId + '/equipo' + (route.invite ? '/invitar' : '');
  if (route.type === 'account') return '#/cuenta/ajustes';
  if (route.type === 'editor') return route.comment && route.mode==='review' ? commentLink(route.siteId,route.comment) :
    '#/sitios/' + route.siteId + '/' + editorSegments[route.mode ?? 'design'];
  if (route.type === 'preview' && route.backupId)
    return '#/sitios/' + encodeURIComponent(route.siteId) + '/respaldos/' + encodeURIComponent(route.backupId) + '/preview';
  if (route.type === 'preview') return '#/sitios/' + route.siteId + '/preview';
  const section = settingsSegments[route.section ?? 'general'];
  const subpage = route.section === 'publication' && route.showZipExport ? '/zip'
    : route.section === 'forms' && route.formsView === 'configuration' ? '/configuracion' : '';
  return '#/sitios/' + route.siteId + '/ajustes' + (section ? '/' + section : '') + subpage;
}

export function currentAccountRoute(hash = window.location.hash): AccountRoute {
  const comment = /^#\/sitios\/([\w-]{1,100})\/revision\/([\w-]{1,399})\/([\w-]{1,399})(?:\/([\w-]{1,399}))?\/?$/.exec(hash);
  if (comment) return {type:'editor',siteId:comment[1],mode:'review',comment:{pageId:comment[2],threadId:comment[3],messageId:comment[4]}};
  if (hash === '#/espacios' || hash === '#/espacios/') return { type: 'workspaces' };
  if (hash === '#/espacio/ajustes') return { type: 'workspace' };
  if (hash === '#/cuenta/ajustes') return { type: 'account' };
  const backup = /^#\/sitios\/([\w-]{1,100})\/respaldos\/([\w-]{1,399})\/preview\/?$/i.exec(hash);
  if (backup) return { type: 'preview', siteId: backup[1], backupId: backup[2] };
  const ai = /^#\/espacios\/([\w-]{1,100})\/sitios(?:\/carpeta\/([\w-]{1,100}))?\/nuevo\/ia\/?$/i.exec(hash);
  if (ai) return { type: 'new-ai-site', workspaceId: ai[1], folderId: ai[2] };
  const folder = /^#\/espacios\/([\w-]{1,100})\/sitios\/carpeta\/([\w-]{1,100})\/?$/i.exec(hash);
  if (folder) return { type: 'sites', workspaceId: folder[1], folderId: folder[2] };
  const invite = /^#\/espacios\/([\w-]{1,100})\/equipo\/invitar\/?$/i.exec(hash);
  if (invite) return { type: 'team', workspaceId: invite[1], invite: true };
  const space = /^#\/espacios\/([\w-]{1,100})\/(sitios|ajustes|equipo)\/?$/i.exec(hash);
  if (space) {
    const section = space[2].toLowerCase();
    return { type: section === 'sitios' ? 'sites' : section === 'equipo' ? 'team' : 'workspace', workspaceId: space[1] };
  }
  const formPage = /^#\/sitios\/([\w-]{1,100})\/ajustes\/formularios\/(envios|configuracion)\/?$/i.exec(hash);
  if (formPage) return {type:'settings',siteId:formPage[1],section:'forms',
    formsView:formPage[2].toLowerCase()==='configuracion' ? 'configuration' : 'submissions'};
  const zip = /^#\/sitios\/([\w-]{1,100})\/ajustes\/(?:publicacion\/zip|exportacion)\/?$/i.exec(hash);
  if (zip) return { type: 'settings', siteId: zip[1], section: 'publication', showZipExport: true };
  const settings = /^#\/sitios\/([\w-]{1,100})\/ajustes(?:\/([a-z]+))?\/?$/i.exec(hash);
  if (settings) {
    const section = (Object.keys(settingsSegments) as SiteSettingsSection[]).find(key => settingsSegments[key] === (settings[2] || '').toLowerCase());
    if (section) return { type: 'settings', siteId: settings[1], ...(section !== 'general' && { section }) };
  }
  const match = /^#\/sitios\/([\w-]{1,100})\/(diseno|cms|revision|preview)\/?$/i.exec(hash);
  if (match) {
    const siteId = match[1], path = match[2].toLowerCase();
    if (path === 'cms') return { type: 'editor', siteId, mode: 'cms' };
    if (path === 'revision') return { type: 'editor', siteId, mode: 'review' };
    return { type: path === 'diseno' ? 'editor' : 'preview', siteId };
  }
  return { type: 'sites' };
}

export function isAccountPath(hash: string) {
  const route = currentAccountRoute(hash);
  return hash === '#/sitios' || route.type !== 'sites' || !!route.workspaceId;
}

const selectionKey = (actor: string) => 'forma-workspace:' + actor;
export function selectedWorkspace(actor: string) {
  try { return sessionStorage.getItem(selectionKey(actor)) || localStorage.getItem(selectionKey(actor)) || actor; }
  catch { return actor; }
}

export function rememberWorkspace(actor: string, space: string) {
  try {
    sessionStorage.setItem(selectionKey(actor), space);
    localStorage.setItem(selectionKey(actor), space);
  } catch { /* Explicit workspace links also preserve the selection. */ }
}
