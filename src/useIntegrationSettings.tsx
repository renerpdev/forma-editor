import { useCallback, useEffect, useRef, useState } from 'react';
import type { IntegrationSettingsResponse } from '../shared/siteIntegrations';
import { api, ApiError } from './cloudClient';

export interface IntegrationPanelProps {
  siteId: string; busy: boolean; onBusyChange: (busy: boolean) => void; onDirtyChange: (dirty: boolean) => void;
  source: ReturnType<typeof createIntegrationSettingsSource>;
  enabled?: boolean;
}
interface Issue { text: string; retry?: 'read' | 'conflict' }

function messageFor(cause: unknown, fallback: string) {
  if (cause instanceof TypeError || !navigator.onLine) return 'Revisá tu conexión y volvé a intentarlo.';
  return cause instanceof Error ? cause.message : fallback;
}

function accessLost(cause: unknown) {
  return cause instanceof ApiError && [401, 403, 404].includes(cause.status);
}

export function createIntegrationSettingsSource(siteId: string) {
  const path = '/sites/' + encodeURIComponent(siteId) + '/integrations';
  let saved: { data: IntegrationSettingsResponse; expires: number } | undefined;
  let pending: { controller: AbortController; result: Promise<IntegrationSettingsResponse> } | undefined;
  const current = () => saved && saved.expires > Date.now() ? saved.data : undefined;
  const store = (data: IntegrationSettingsResponse) => { saved = { data, expires: Date.now() + 30_000 }; };
  function clear() {
    pending?.controller.abort();
    pending = undefined;
    saved = undefined;
  }
  function read(force = false) {
    if (pending) return pending.result;
    const cached = !force && current();
    if (cached) return Promise.resolve(cached);
    const controller = new AbortController();
    const result = api<IntegrationSettingsResponse>(path, { signal: controller.signal }).then(data => {
      controller.signal.throwIfAborted();
      store(data);
      return data;
    }).catch(cause => {
      if (!controller.signal.aborted && accessLost(cause)) saved = undefined;
      throw cause;
    }).finally(() => { if (pending?.controller === controller) pending = undefined; });
    pending = { controller, result };
    return result;
  }
  return { current, read, store, clear };
}

export function useIntegrationSettings({ siteId, busy, onBusyChange, source, enabled = true }: IntegrationPanelProps) {
  const base = '/sites/' + encodeURIComponent(siteId);
  const [data, setData] = useState(() => enabled ? source.current() : undefined);
  const [loading, setLoading] = useState(() => !enabled || !source.current());
  const [issue, setIssue] = useState<Issue>();
  const reader = useRef<AbortController | null>(null);
  const writer = useRef<AbortController | null>(null);

  const load = useCallback(async (force = true) => {
    if (!enabled) return;
    reader.current?.abort();
    const controller = new AbortController();
    reader.current = controller;
    setLoading(force || !source.current()); setIssue(undefined);
    try {
      const next = await source.read(force);
      if (!controller.signal.aborted) { setData(next); return next; }
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (accessLost(cause)) setData(undefined);
        setIssue({ text: messageFor(cause, 'No se pudo cargar la configuración del sitio.'), retry: 'read' });
      }
    } finally {
      if (!controller.signal.aborted) { setLoading(false); reader.current = null; }
    }
  }, [enabled, source]);

  useEffect(() => {
    if (!enabled) {
      setData(undefined);
      setIssue(undefined);
      setLoading(true);
      return;
    }
    void load(false);
    return () => { reader.current?.abort(); reader.current = null; writer.current?.abort(); };
  }, [enabled, load]);

  async function write(path: string, method: 'PUT' | 'DELETE', values: object = {}) {
    if (!enabled || !data || busy || reader.current || writer.current) return;
    const controller = new AbortController();
    writer.current = controller;
    onBusyChange(true); setIssue(undefined);
    try {
      const next = await api<IntegrationSettingsResponse>(base + path, {
        method, signal: controller.signal, body: JSON.stringify({ revision: data.revision, ...values }),
      });
      if (!controller.signal.aborted) { source.clear(); source.store(next); setData(next); return next; }
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (accessLost(cause)) { source.clear(); setData(undefined); }
        else if (cause instanceof ApiError && cause.status === 409) source.clear();
        setIssue({
          text: messageFor(cause, 'No se pudieron guardar los cambios.'),
          retry: accessLost(cause) ? 'read' : cause instanceof ApiError && cause.status === 409 ? 'conflict' : undefined,
        });
      }
    } finally {
      if (writer.current === controller) { writer.current = null; onBusyChange(false); }
    }
  }
  return { data: enabled ? data : undefined, loading: !enabled || loading, issue: enabled ? issue : undefined,
    clearIssue: () => setIssue(undefined), load, write };
}

export function IssueMessage({ issue, busy, onReload, discard = false }: {
  issue?: Issue; busy: boolean; onReload: () => void; discard?: boolean;
}) {
  if (!issue) return null;
  return <div className="integration-feedback">
    <p className="form-error" role="alert">{issue.text}</p>
    {issue.retry && <button type="button" className="button secondary" disabled={busy} onClick={onReload}>
      {discard ? 'Descartar edición y actualizar' : issue.retry === 'read' ? 'Reintentar' : 'Actualizar ajustes'}
    </button>}
  </div>;
}
