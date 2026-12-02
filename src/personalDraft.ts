import { useEffect, useRef, useState } from 'react';
import { api, cloudSync, cloudUser } from './cloudClient';
import { withRecords } from './records';
import { currentAccountRoute } from './accountRoutes';
export const currentSite = () => {
  const route = currentAccountRoute();
  return 'siteId' in route ? route.siteId : undefined;
};
export async function savePersonal(site: string, key: string, value: unknown) {
  if (!cloudUser()) return;
  const bucket = 'personal-out:' + site;
  await withRecords([bucket], 'readwrite', (r, write) => {
    const rows = (r[bucket] as Record<string, unknown>) ?? {};
    write(bucket, { ...rows, [key]: { id: crypto.randomUUID(), value } });
    write('personal:' + site + ':' + key, value);
  });
  cloudSync(site);
}
export async function readPersonal<T>(site: string, key: string): Promise<T | undefined> {
  if (!cloudUser()) return;
  const local = 'personal:' + site + ':' + key,
    bucket = 'personal-out:' + site;
  const queue = 'queue:' + site;
  const old = await withRecords([local, bucket, queue], 'readonly', (r) => ({
    value: r[local] as T,
    pending: !!(r[bucket] as any)?.[key] || !!(r[queue] as { create?: boolean } | null)?.create,
  }));
  if (old.pending || !navigator.onLine) return old.value;
  try {
    const remote = await api<T>('/sites/' + site + '/preferences/' + key);
    if (remote !== null) {
      await withRecords([bucket], 'readwrite', (r, w) => {
        if (!(r[bucket] as any)?.[key]) w(local, remote);
      });
      return remote;
    }
    return undefined;
  } catch {
    return old.value;
  }
}
export function usePersonalDraft<T>(key: string, base: string, value: T, restore: (data: T) => void, discardOnPageExit = false, enabled = true) {
  const site = enabled ? currentSite() : undefined,
    active = useRef(false),
    skip = useRef(false),
    latest = useRef(value),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [stale, setStale] = useState<T | null>(null),
    [error, setError] = useState('');
  const [source] = useState(() => crypto.randomUUID());
  const restoredSource = useRef<string | undefined>(undefined);
  const marker = discardOnPageExit && site ? JSON.stringify(['forma-cms-discard',cloudUser()?.id,site,key]) : '';
  function rememberDiscard() {
    if (!marker) return;
    try { localStorage.setItem(marker, JSON.stringify([source,restoredSource.current])); } catch { /* Storage may be disabled. */ }
  }
  function wasDiscarded(id: string) {
    if (!marker) return false;
    try { return JSON.parse(localStorage.getItem(marker) || '[]').includes(id); } catch { return false; }
  }
  latest.current = value;
  useEffect(() => {
    if (!site || !cloudUser()) return;
    let mounted = true;
    void readPersonal<{ base: string; value: T; source?: string }>(site, key).then((d) => {
      if (!mounted || !d || active.current || skip.current || wasDiscarded(d.source ?? 'legacy')) return;
      restoredSource.current = d.source ?? 'legacy';
      if (d.base !== base) {
        setStale(d.value);
        return;
      }
      restore(d.value);
    });
    return () => {
      mounted = false;
      clearTimeout(timer.current);
      if (active.current && !skip.current)
        void savePersonal(site, key, { base, value: latest.current, source }).catch(() => {});
    };
  }, [site, key]);
  useEffect(() => {
    if (!site || !active.current || skip.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        void savePersonal(site, key, { base, value: latest.current, source }).catch((e) => setError(e.message)),
      350,
    );
    return () => clearTimeout(timer.current);
  }, [site, key, value, base]);
  useEffect(() => {
    if (!marker) return;
    // pagehide follows an accepted native navigation. A canceled beforeunload never reaches it.
    const leaving = () => {
      if (skip.current || (!active.current && !restoredSource.current)) return;
      rememberDiscard();
      skip.current = true;
      clearTimeout(timer.current);
    };
    window.addEventListener('pagehide', leaving);
    return () => window.removeEventListener('pagehide', leaving);
  }, [marker,source]);
  return {
    touch: () => {
      active.current = true;
      skip.current = false;
    },
    clear: () => {
      if (active.current || restoredSource.current) rememberDiscard();
      active.current = false;
      skip.current = true;
      clearTimeout(timer.current);
      if (site) void savePersonal(site, key, null).catch((e) => setError(e.message));
    },
    stale,
    recover: () => {
      if (stale) {
        restore(stale);
        setStale(null);
        active.current = true;
      }
    },
    error,
  };
}
