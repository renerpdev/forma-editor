import { withRecords, readBrowserStorage, requireStorageScope } from './records';
export { withRecords } from './records';
import { cloudUser, cloudSync, ensureSite, patchWorkspace, refreshWorkspace, saveEditorRevision } from './cloudClient';
import { cachedSiteWorkspace, cachedWorkspace, deletedSiteKey, indexSite, workspaceKey } from './workspaceCache';
import type { ComponentDefinition } from 'grapesjs';
import type { Role } from '../shared/roles';

import { id, type Page, type Project, type SiteSettings } from './model';
import { initialProject } from './seed';
import { blankHomePage } from './pageLibrary';
import type { Backup } from './workspace';

export interface SiteSummary {
  id: string;
  name: string;
  pages: number;
  role?: Role;
  workspaceId?: string;
  canDelete?: boolean;
  folderId?: string | null;
  archivedAt?: string | null;
  lastPublishedAt?: string | null;
  publishedHost?: string | null;
  pendingCreation?: boolean;
  shared?: boolean;
  seq?: number;
  createdAt: string;
  updatedAt: string;
}

export function siteRole(site: SiteSummary, signedIn: boolean): Role {
  return site.role ?? (!signedIn || site.pendingCreation ? 'admin' : 'reviewer');
}

export interface SiteDocument {
  revision: string;
  current: Backup;
  recovery?: Backup;
  loadError?: string;
}

export type WorkspaceRole = Role;

export interface WorkspaceSummary {
  id: string;
  name: string;
  role: WorkspaceRole;
  createdAt: string;
  // Older browser caches predate the directory statistics and workspace settings.
  archivedAt?: string | null;
  description?: string;
  defaultInviteRole?: WorkspaceRole;
  siteCount?: number;
  memberCount?: number;
}

export interface SiteFolder {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountWorkspace extends WorkspaceSummary {
  sites: SiteSummary[];
  folders?: SiteFolder[];
}

export type WorkspaceSettingsUpdate = Partial<Pick<WorkspaceSummary, 'name' | 'description' | 'defaultInviteRole'>>;

const accountKey = 'account';
const originalSiteId = 'principal';
const originalSiteKey = 'workspace';
const siteKey = (siteId: string) => !cloudUser() && siteId === originalSiteId ? originalSiteKey : 'site:' + siteId;

const localError = 'No se pudo leer el proyecto anterior. Puedes recuperar el sitio desde un respaldo editable.';

const conflict = 'El proyecto cambió en otra pestaña. Descarga un respaldo y recarga Forma.';


export function blankSite(name: string): Project {
  return {
    version: 1, name, domain: '', hosting: 'static',
    pages: [blankHomePage()],
    classes: {}, components: [], collections: [], pageFolders: [], assetFolders: [],
  };
}

function summary(siteId: string, backup: Backup, createdAt = backup.savedAt): SiteSummary {
  type SavedPage = ComponentDefinition & { formaPage?: Pick<Page, 'kind'>; formaSite?: SiteSettings };
  const snapshots = backup.data.pages as { frames: { component: SavedPage }[] }[];
  const pages = snapshots.map(page => page.frames[0].component);
  return {
    id: siteId, name: pages[0].formaSite?.name ?? 'Sitio', createdAt, updatedAt: backup.savedAt,
    pages: pages.filter(page => page.formaPage?.kind !== 'template').length,
  };
}

function initialDocument(existing: unknown, unreadable: boolean, tools: typeof import('./workspace')): SiteDocument {
  const {convertLegacy,readLegacy}=tools;
  const verifyBackup:typeof tools.verifyBackup=tools.verifyBackup;
  try {
    if (unreadable) throw new Error(localError);
    if (existing !== undefined) {
      const stored = existing as SiteDocument;
      verifyBackup(stored.current);
      return { ...stored, revision: stored.revision || id() };
    }
    return { revision: id(), current: convertLegacy(readLegacy() ?? initialProject) };
  } catch {
    const prior = existing as Partial<SiteDocument> | undefined;
    let recovery: Backup | undefined;
    try { verifyBackup(prior?.recovery); recovery = prior?.recovery; }
    catch { /* An editable backup can still be restored from a file. */ }
    return { revision: id(), current: convertLegacy(blankSite('Proyecto por recuperar')), recovery, loadError: localError };
  }
}

export async function readAccount(space?: string): Promise<AccountWorkspace> {
  const actor = cloudUser()?.id;
  if (actor) {
    const workspaceId = !space || space === 'default' ? actor : space;
    const cached = await cachedWorkspace(workspaceId, actor);
    return cached ?? refreshWorkspace(workspaceId);
  }
  const ready = await withRecords([accountKey], 'readonly', records => records[accountKey] as AccountWorkspace | undefined);
  if (ready) return ready;
  const legacyTools=await import('./workspace');
  return withRecords([accountKey, originalSiteKey], 'readwrite', (records, write) => {
    const existing = records[accountKey] as AccountWorkspace | undefined;
    if (existing) return existing;
    const local = readBrowserStorage();
    const localAccount = local[accountKey] as AccountWorkspace | undefined;
    if (localAccount) {
      for (const site of localAccount.sites) write(siteKey(site.id), local[siteKey(site.id)]);
      write(accountKey, localAccount);
      return localAccount;
    }
    const prior = records[originalSiteKey] ?? local[originalSiteKey];
    const project = initialDocument(prior, prior === undefined && Boolean(local.legacyError),legacyTools);
    const workspace: AccountWorkspace = {
      id: 'default', name: 'Mi espacio de trabajo', role: 'admin', createdAt: new Date().toISOString(),
      sites: [summary(originalSiteId, project.current)],
    };
    if (project.loadError) write('legacy:unreadable', prior ?? local.legacyError);
    // The previous IndexedDB key belongs to the migrated site, including its recovery.
    write(originalSiteKey, project);
    write(accountKey, workspace);
    return workspace;
  });
}

export async function readSite(siteId: string) {
  const actor = cloudUser()?.id ?? '';
  const local = actor ? await ensureSite(siteId) : undefined;
  requireStorageScope(actor);
  const record = local ?? await readCachedSite(siteId);
  requireStorageScope(actor);
  return record;
}
export function readCachedSite(siteId:string){
  const key=siteKey(siteId);
  return withRecords([key], 'readonly', records => records[key] as SiteDocument | undefined);
}

export async function createSite(workspaceId: string, name: string, initial?: { current: Backup; fingerprint?: string }, folderId: string | null = null) {
  const actor = cloudUser()?.id ?? '';
  const accountKey = workspaceKey(workspaceId, actor);
  const fingerprint = initial?.fingerprint;
  const siteId = fingerprint ? fingerprint + '-' + id() : id();
  const key = siteKey(siteId);
  const current = initial?.current ?? (await import('./workspace')).convertLegacy(blankSite(name));
  requireStorageScope(actor);
  const site = { ...summary(siteId, current), workspaceId, folderId, ...(actor ? { role: 'admin' as const, pendingCreation: true } : {}) };
  const result = await withRecords([accountKey, key, deletedSiteKey(siteId)], 'readwrite', (records, write) => {
    const account = records[accountKey] as AccountWorkspace;
    if (!account || (actor && account.role !== 'admin')) throw new Error('Solo los administradores pueden crear sitios en este espacio.');
    if (folderId && !account.folders?.some(folder => folder.id === folderId)) throw new Error('Esta carpeta ya no está disponible.');
    if (fingerprint) {
      // Older imports used the fingerprint itself as their permanent site ID.
      const existing = account.sites.find((s) => s.id === fingerprint || s.id.startsWith(fingerprint + '-'));
      if (existing) return { site: existing, workspace: account, created: false };
    }
    if (records[deletedSiteKey(siteId)]) throw new Error('Este identificador pertenece a un sitio eliminado.');
    if (records[key]) throw new Error('Ya existe un sitio con ese identificador.');
    const workspace = { ...account, sites: [...account.sites, site] };
    write(key, { current, revision: id() });
    if (actor) {
      write('queue:'+siteId, {name, create:true, workspaceId, folderId});
      indexSite(siteId, workspaceId, write);
    }
    write(accountKey, workspace);
    return { site, workspace, created: true };
  });
  if(result.created && actor === cloudUser()?.id) cloudSync(siteId);
  return result;
}

export async function saveSite(siteId: string, current: Backup, revision: string | undefined, recovery?: Backup, basis?:Backup) {
  const actor = cloudUser()?.id ?? '';
  const key = siteKey(siteId);
  const space = actor ? (await cachedSiteWorkspace(siteId) ?? actor) : 'default';
  requireStorageScope(actor);
  const accountKey = workspaceKey(space, actor);
  if(actor && basis)return saveEditorRevision(siteId,current,revision,basis,summary(siteId,current),accountKey,recovery);
  const result = await withRecords([accountKey, key,'queue:'+siteId], 'readwrite', (records, write) => {
    const previous = records[key] as SiteDocument | undefined;
    if (!previous || previous.revision !== revision) throw new Error(conflict);
    const account = records[accountKey] as AccountWorkspace;
    const site = account.sites.find(entry => entry.id === siteId);
    if (!site) throw new Error('El sitio no está en este espacio de trabajo.');
    const next: SiteDocument = { current, revision: id(), recovery: recovery ?? previous.recovery };
    write(key, next);
    if(actor) write('queue:'+siteId,records['queue:'+siteId] ?? {name:site.name, workspaceId:space});
    write(accountKey, { ...account, sites: account.sites.map(entry => entry === site ? {...site,...summary(siteId, current, site.createdAt)} : entry) });
    return next;
  });
  if(actor === cloudUser()?.id)cloudSync(siteId);
  return result;
}

export async function saveWorkspaceSettings(space: string, changes: WorkspaceSettingsUpdate) {
  if (cloudUser()) return patchWorkspace(space, changes);
  return withRecords([accountKey], 'readwrite', (records, write) => {
    const next = { ...records[accountKey] as AccountWorkspace, ...changes };
    write(accountKey, next);
    return next;
  });
}
