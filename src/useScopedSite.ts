import { useCallback, useEffect, useRef, useState } from 'react';
import { readCachedSite, readSite, saveSite, type SiteDocument } from './accountStore';
import { cloudUser, onCloud, syncNow, syncStatus } from './cloudClient';
import { imageAssets } from './assets';
import { createCore, readProject } from './core';
import { withRecords } from './records';
import { sanitizeDocument, verifyBackup, type Backup } from './workspace';

function draftModel(doc: SiteDocument, complete: boolean) {
  if (doc.loadError) throw new Error(doc.loadError);
  verifyBackup(doc.current);
  const editor = createCore(undefined, sanitizeDocument(doc.current.data));
  try { return { doc, complete, editor, project: readProject(editor), assets: imageAssets(editor) }; }
  catch (error) { editor.destroy(); throw error; }
}

type Model = ReturnType<typeof draftModel>;
export type SaveScopedChange = (edit: (draft: Backup) => void) => Promise<void>;

// This model only renders snapshots. A user action modifies an exact copy of its original resource data.
export function useScopedSite(site: string, editingRecord: () => boolean) {
  const [model, setModel] = useState<Model>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [resolving, setResolving] = useState(false);
  const latest = useRef<Model | undefined>(undefined);
  const active = useRef(false);
  const version = useRef(0);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const resolution = useRef<Promise<void> | null>(null);
  const install = useCallback((doc: SiteDocument, complete: boolean) => {
    if (!active.current || (latest.current?.doc.revision === doc.revision && latest.current.complete === complete)) return;
    const next = draftModel(doc, complete);
    latest.current = next;
    setModel(next);
  }, []);
  useEffect(() => () => { model?.editor.destroy(); }, [model]);

  const read = useCallback(async (pull: boolean, force = false) => {
    const ticket = ++version.current;
    const current = () => active.current && ticket === version.current;
    const cached = async (doc?: SiteDocument) => {
      if (!doc || !current() || (!force && editingRecord())) return;
      const key = 'base:' + site, queue = 'queue:' + site;
      const complete = !cloudUser() || await withRecords([key, queue], 'readonly', r =>
        ((r[key] as { seq?: number } | undefined)?.seq ?? 0) > 0 || !!(r[queue] as { create?: boolean } | undefined)?.create);
      if (current()) install(doc, complete);
    };
    try {
      if (pull) {
        const existing = await readCachedSite(site);
        if (!existing && !navigator.onLine) throw new Error('Conéctate para descargar el borrador por primera vez.');
        await cached(existing ?? await readSite(site));
        if (current() && navigator.onLine && cloudUser()) await syncNow(site);
      }
      if (!current()) return;
      const doc = await readCachedSite(site);
      if (!doc) throw new Error('No se pudo abrir el borrador del sitio.');
      await cached(doc);
      if (current()) setError('');
    } catch (cause) {
      if (current()) setError(cause instanceof Error ? cause.message : 'No se pudo cargar el sitio.');
    }
  }, [install, site, editingRecord]);

  useEffect(() => {
    active.current = true;
    const pull = () => { if (document.visibilityState === 'visible') void read(true); };
    const changed = onCloud('changed', (e) => { if ((e as CustomEvent).detail === site) void read(false); });
    const revoked = onCloud('revoked', (e) => {
      if ((e as CustomEvent).detail !== site) return;
      version.current++; latest.current = undefined; setModel(undefined); setError('Ya no tienes acceso al sitio.');
    });
    const state = onCloud('status', () => setStatus(syncStatus(site)?.label ?? ''));
    const timer = setInterval(pull, 15000);
    window.addEventListener('online', pull); window.addEventListener('focus', pull);
    void read(true);
    return () => {
      active.current = false; version.current++; changed(); revoked(); state(); clearInterval(timer);
      window.removeEventListener('online', pull); window.removeEventListener('focus', pull);
    };
  }, [read, site]);

  const save: SaveScopedChange = useCallback((edit) => {
    if (resolution.current) return Promise.reject(new Error('Espera a que se cargue la versión del equipo.'));
    const base = latest.current;
    if (!base?.complete) return Promise.reject(new Error('Espera a que termine la descarga del sitio.'));
    const next = structuredClone(base.doc.current);
    edit(next);
    next.savedAt = new Date().toISOString();
    const write = writes.current.then(async () => {
      if (!active.current) throw new Error('La pantalla ya se cerró.');
      const doc = await saveSite(site, next, base.doc.revision, undefined, base.doc.current);
      if (!active.current) return;
      if (cloudUser()) {
        const conflict = 'ui-conflict:' + site;
        if (await withRecords([conflict], 'readonly', records => !!records[conflict])) {
          if (active.current) setStatus('Conflicto');
          throw new Error('Otra pestaña modificó el mismo contenido. Tu borrador sigue en el formulario.');
        }
      }
      if (active.current) { version.current++; install(doc, true); }
    });
    writes.current = write.catch(() => {});
    return write;
  }, [site, install]);

  const waitForWrites = useCallback(async () => { await writes.current; await resolution.current; }, []);
  const acceptTeamRevision = useCallback(() => {
    if (resolution.current) return resolution.current;
    setResolving(true);
    resolution.current = (async () => {
      try { await syncNow(site, 'remote'); await read(false, true); }
      catch (cause) { if (active.current) setError(cause instanceof Error ? cause.message : 'No se pudo actualizar el contenido.'); }
      finally { resolution.current = null; if (active.current) setResolving(false); }
    })();
    return resolution.current;
  }, [read, site]);
  return { model, error, status, save, read, resolving, waitForWrites, acceptTeamRevision };
}
