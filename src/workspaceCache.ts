import type { AccountWorkspace, SiteDocument, SiteSummary, WorkspaceSummary } from './accountStore';
import { roleIds, type Role } from '../shared/roles';
import { applyEditorChanges, diffs, splitForSync, type Edit, type Resource, type Snapshot } from '../shared/documents';
import { canWriteResource } from '../shared/resourceAccess';
import { recordKeys, requireStorageScope, withRecords } from './records';

const directoryKey = 'workspace-directory';
const siteSpaceKey = (site: string) => 'site-workspace:' + site;
export const deletedSiteKey = (site: string) => 'deleted-site:' + site;
export const workspaceKey = (space: string, actor: string) =>
  space === actor || space === 'default' ? 'account' : 'workspace:' + space;

function cachedRole(value: unknown): Role | undefined {
  if (value === 'design' || value === 'design-cms') return 'designer';
  return roleIds.find(role => role === value);
}

function cachedMembership(space: WorkspaceSummary): WorkspaceSummary {
  return { ...space, role: cachedRole(space.role) ?? 'reviewer', defaultInviteRole: cachedRole(space.defaultInviteRole) };
}

export function cachedDirectory() {
  return withRecords([directoryKey], 'readonly', (r) => (r[directoryKey] as WorkspaceSummary[] | undefined)?.map(cachedMembership));
}

export function writeDirectory(spaces: WorkspaceSummary[]) {
  return withRecords([directoryKey], 'readwrite', (_, write) => write(directoryKey, spaces));
}

export function cachedSiteWorkspace(site: string) {
  const key = siteSpaceKey(site);
  return withRecords([key], 'readonly', (r) => r[key] as string | undefined);
}

export async function cachedWorkspace(space: string, actor: string) {
  const key = workspaceKey(space, actor);
  const cached = await withRecords([key], 'readonly', (r) => r[key] as AccountWorkspace | undefined);
  if (!cached) return undefined;
  if (cached.id !== 'default') return { ...cached, ...cachedMembership(cached),
    sites: cached.sites.map(site => ({ ...site, role: cachedRole(site.role) })),
  };
  // Pre-workspace accounts stored all owned sites and direct shares in the personal dashboard.
  const queues = cached.sites.map((s) => 'queue:' + s.id);
  requireStorageScope(actor);
  return withRecords([key, ...queues], 'readwrite', (r, write) => {
    const old = r[key] as AccountWorkspace | undefined;
    if (!old || old.id !== 'default') return old;
    const sites = old.sites.map((s) => {
      const queue = r['queue:' + s.id] as { create?: boolean } | undefined;
      if (queue?.create) write('queue:' + s.id, { ...queue, workspaceId: actor });
      write(siteSpaceKey(s.id), actor);
      return { ...s, workspaceId: actor, pendingCreation: !!queue?.create };
    });
    const migrated: AccountWorkspace = { ...old, id: actor, role: 'admin', sites };
    write(key, migrated);
    return migrated;
  });
}

// Keep edits made under a previous role as a local backup. Only changes the
// current member may still make can carry forward into the next sync batch.
export function reconcileSiteRole(site: string, role: Role, actor: string) {
  requireStorageScope(actor);
  const key = 'site:' + site, base = 'base:' + site, queue = 'queue:' + site;
  const flight = 'flight:' + site, conflict = 'ui-conflict:' + site;
  return withRecords([key, base, queue, flight, conflict], 'readwrite', (r, write) => {
    const doc = r[key] as SiteDocument | undefined;
    if (!doc || !(r[queue] || r[flight] || r[conflict])) return false;
    const rows = (r[base] as { rows: Record<string, Resource> } | undefined)?.rows ?? {};
    const blocked = (e: { key: string }) => !canWriteResource(role, e.key);
    const discarded = diffs(rows, splitForSync(doc.current, rows)).filter(blocked);
    const batch = r[flight] as { edits: Edit[] } | undefined;
    const collision = r[conflict] as { basis: Snapshot; local: Snapshot; changes: { key: string; value: string | null; conflict: boolean }[] } | undefined;
    if (!discarded.length && !batch?.edits.some(blocked) && !collision?.changes.some(blocked)) return false;
    const current = applyEditorChanges(doc.current, discarded.map(e => ({ key: e.key, value: rows[e.key]?.value ?? null })));
    write(key, { ...doc, revision: crypto.randomUUID(), current, recovery: collision?.local ?? doc.current });
    if (batch?.edits.some(blocked)) write(flight, null);
    if (collision) {
      const changes = collision.changes.filter(e => !blocked(e));
      write(conflict, changes.length ? { ...collision, basis: current, local: applyEditorChanges(current, changes), changes } : null);
    }
    return true;
  });
}

export async function cacheWorkspace(remote: AccountWorkspace, actor: string, options: {
  updateDirectory?: boolean;
  registeredBeforeRequest?: Set<string>;
} = {}) {
  requireStorageScope(actor);
  const key = workspaceKey(remote.id, actor);
  const { sites: remoteSites, folders, ...summary } = remote;
  const keys = remoteSites.flatMap((s) => ['queue:' + s.id, deletedSiteKey(s.id)]);
  const roleChanges: SiteSummary[] = [];
  const saved = await withRecords([key, ...(options.updateDirectory ? [directoryKey] : []), ...keys], 'readwrite', (r, write) => {
    const old = r[key] as AccountWorkspace | undefined;
    const sites: SiteSummary[] = [];
    for (const site of remoteSites) {
      if (r[deletedSiteKey(site.id)]) continue;
      const pending = r['queue:' + site.id];
      const cached = old?.sites.find((s) => s.id === site.id);
      if (cached && cachedRole(cached.role) !== site.role && site.role) roleChanges.push(site);
      const local = pending ? cached : undefined;
      sites.push({
        ...site,
        ...(local ? { name: local.name, pages: local.pages, updatedAt: local.updatedAt } : {}),
      });
      write(siteSpaceKey(site.id), remote.id);
    }
    const registered = new Set(remoteSites.map((s) => s.id));
    for (const site of old?.sites ?? []) {
      // A registration can finish in another tab after this list request has already started.
      const newDuringRequest = options.registeredBeforeRequest && !options.registeredBeforeRequest.has(site.id);
      if (!registered.has(site.id) && (site.pendingCreation || newDuringRequest)) sites.push(site);
    }
    const result = { ...summary, folders, sites };
    write(key, result);
    if (options.updateDirectory) {
      const directory = (r[directoryKey] as WorkspaceSummary[] | undefined) ?? [];
      write(directoryKey, directory.some((w) => w.id === remote.id)
        ? directory.map((w) => w.id === remote.id ? summary : w) : [...directory, summary]);
    }
    return result;
  });
  await Promise.all(roleChanges.map(site => reconcileSiteRole(site.id, site.role!, actor)));
  return saved;
}

export function indexSite(site: string, space: string, write: (key: string, value: unknown) => void) {
  write(siteSpaceKey(site), space);
}

export async function forgetSite(site: string, space: string, actor: string) {
  const key = workspaceKey(space, actor);
  const extra = await recordKeys(['asset:' + site + ':', 'personal:' + site + ':']);
  requireStorageScope(actor);
  return withRecords([key], 'readwrite', (r, write) => {
    const old = r[key] as AccountWorkspace;
    const result = { ...old, sites: old.sites.filter((s) => s.id !== site) };
    write(key, result);
    write(deletedSiteKey(site), true);
    for (const prefix of ['site:', 'site-preview:', 'base:', 'queue:', 'flight:', 'ui-conflict:', 'personal-out:', 'publishing:site:', 'public-apps:'])
      write(prefix + site, undefined);
    write(siteSpaceKey(site), undefined);
    for (const name of extra) write(name, undefined);
    return result;
  });
}

export async function pendingSiteIds(actor: string) {
  const keys = await recordKeys(['queue:', 'personal-out:']);
  if (!keys.length) return [];
  requireStorageScope(actor);
  return withRecords(keys, 'readonly', (r) => [...new Set(keys.filter((key) =>
    key.startsWith('queue:') ? !!r[key] : Object.keys((r[key] as object) ?? {}).length > 0,
  ).map((key) => key.slice(key.indexOf(':') + 1)))]);
}
