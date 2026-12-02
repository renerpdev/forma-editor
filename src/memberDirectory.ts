import { api, ApiError, cloudUser, onCloud, subscribeCloudUser } from './cloudClient';
import type { Role } from '../shared/roles';

export interface MemberDirectory {
  members: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
    role: Role;
    owner: number;
    inherited?: boolean;
    directRole?: Role | null;
    inheritedRole?: Role | null;
  }[];
  invites: { id: string; email: string; role: Role; expires: number }[];
}

interface CacheEntry {
  path: string;
  value?: { directory: MemberDirectory; expiresAt: number; timer: ReturnType<typeof setTimeout> };
  pending?: { controller: AbortController; result: Promise<MemberDirectory> };
}

const cache = new Map<string, CacheEntry>();
const writeListeners = new Set<(path: string | undefined, denial?: ApiError) => void>();
const freshFor = 30_000;
const cacheKey = (actor: string, path: string) => JSON.stringify([actor, path]);

export function memberAccessLost(error: unknown): error is ApiError {
  return error instanceof ApiError && [401, 403, 404, 410].includes(error.status);
}

export function invalidateMemberDirectory(path?: string) {
  for (const [key, entry] of cache) {
    if (path && path !== entry.path) continue;
    cache.delete(key);
    clearTimeout(entry.value?.timer);
    entry.pending?.controller.abort();
  }
}

export function onMemberDirectoryWrite(listener: (path: string | undefined, denial?: ApiError) => void) {
  writeListeners.add(listener);
  return () => { writeListeners.delete(listener); };
}

export function invalidateMemberDirectoryAfterWrite(path: string, denial?: ApiError) {
  // Changing workspace membership can also change the inherited roles in its sites.
  const affectedPath = !denial && path.startsWith('/workspaces/') ? undefined : path;
  invalidateMemberDirectory(affectedPath);
  for (const listener of writeListeners) listener(affectedPath, denial);
}

subscribeCloudUser(() => invalidateMemberDirectory());
onCloud('role-changed', () => invalidateMemberDirectory());
onCloud('revoked', () => invalidateMemberDirectory());

export function cachedMemberDirectory(actor: string, path: string) {
  if (actor !== cloudUser()?.id) return;
  const value = cache.get(cacheKey(actor, path))?.value;
  if (value && value.expiresAt > Date.now()) return value.directory;
}

export function readMemberDirectory(actor: string, path: string, force = false): Promise<MemberDirectory> {
  if (actor !== cloudUser()?.id) return Promise.reject(new ApiError(401, 'Cambió la cuenta.'));
  const key = cacheKey(actor, path);
  const entry: CacheEntry = cache.get(key) ?? { path };
  if (entry.pending) return entry.pending.result;
  const cached = !force && cachedMemberDirectory(actor, path);
  if (cached) return Promise.resolve(cached);

  const controller = new AbortController();
  const result = api<MemberDirectory>(path + '/members', { signal: controller.signal }).then(directory => {
    controller.signal.throwIfAborted();
    clearTimeout(entry.value?.timer);
    entry.value = { directory, expiresAt: Date.now() + freshFor, timer: setTimeout(() => {
      entry.value = undefined;
      if (cache.get(key) === entry && !entry.pending) cache.delete(key);
    }, freshFor) };
    return directory;
  }).catch(error => {
    clearTimeout(entry.value?.timer);
    entry.value = undefined;
    throw error;
  }).finally(() => {
    entry.pending = undefined;
    if (cache.get(key) === entry && !entry.value) cache.delete(key);
  });
  entry.pending = { controller, result };
  cache.set(key, entry);
  return result;
}
