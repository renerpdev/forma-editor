import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, Link2, Plus, RotateCcw } from 'lucide-react';
import type { SiteBackup, SiteBackupCreated, SiteBackupPage, SiteBackupRestored } from '../shared/siteBackups';
import { accountPath } from './accountRoutes';
import { api, ApiError, syncNow, syncStatus } from './cloudClient';
import { Modal } from './Dialogs';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import './siteBackups.css';

const kinds = {
  automatic: 'Respaldo automático',
  manual: 'Respaldo manual',
  'before-restore': 'Antes de restaurar',
  publication: 'Publicación en producción',
  staging: 'Publicación en staging',
  preview: 'Publicación en vista previa',
};
const exactDate = new Intl.DateTimeFormat('es', { dateStyle: 'long', timeStyle: 'medium' });
const relativeDate = new Intl.RelativeTimeFormat('es', { numeric: 'always' });
const timeUnits: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 525600], ['month', 43200], ['day', 1440], ['hour', 60], ['minute', 1],
];
const number = new Intl.NumberFormat('es');

function timeAgo(at: number, now: number) {
  const delta = Math.trunc((at - now) / 60000);
  const minutes = Math.abs(delta);
  for (const [unit, size] of timeUnits) {
    if (minutes >= size) {
      const label = relativeDate.format(Math.sign(delta) * Math.floor(minutes / size), unit);
      return label.charAt(0).toUpperCase() + label.slice(1);
    }
  }
  return 'Hace un momento';
}

function backupCounts(backup: SiteBackup) {
  const counts: [number | null, string, string][] = [
    [backup.pages, 'página', 'páginas'], [backup.styles, 'estilo', 'estilos'], [backup.elements, 'elemento', 'elementos'],
  ];
  if (counts.every(([count]) => count === null)) return 'Recuento no disponible';
  return counts.map(([count, singular, plural]) =>
    count === null ? plural + ' sin recuento' : number.format(count) + ' ' + (count === 1 ? singular : plural)
  ).join(' · ');
}

function messageFor(cause: unknown, fallback: string) {
  if (cause instanceof TypeError || !navigator.onLine) return 'Comprueba tu conexión y vuelve a intentarlo.';
  return cause instanceof Error ? cause.message : fallback;
}

async function syncDraft(siteId: string) {
  try { await syncNow(siteId); }
  catch (cause) {
    if (syncStatus(siteId)?.label === 'Sin conexión') throw new Error('Comprueba tu conexión para sincronizar el borrador.');
    throw cause;
  }
  if (syncStatus(siteId)?.label !== 'Sincronizado')
    throw new Error('Espera a que termine la sincronización del borrador y vuelve a intentarlo.');
}

interface BackupProps {
  siteId: string;
  busy?: boolean;
  enabled?: boolean;
  pendingChanges?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onRestored: () => void | Promise<void>;
}

export function SiteBackups({ siteId, busy = false, enabled = true, pendingChanges = false, onBusyChange, onRestored }: BackupProps) {
  const heading = useId();
  const endpoint = '/sites/' + encodeURIComponent(siteId) + '/backups';
  const [history, setPage] = useState<SiteBackupPage>();
  const [loadingHistory, setLoading] = useState(true);
  const [listError, setListError] = useState<{ message: string; cursor?: string }>();
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [activity, setActivity] = useState<'create' | 'restore' | 'refresh'>();
  const [selected, setSelected] = useState<{ backup: SiteBackup; revision: number }>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const [now, setNow] = useState(Date.now);
  const listRequest = useRef<AbortController | null>(null);
  const actionRequest = useRef<AbortController | null>(null);
  const createId = useRef<string | null>(null);
  const restoreAttempt = useRef<{ backupId: string; revision: number; id: string } | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  const dialogTrigger = useRef<HTMLButtonElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const page = enabled ? history : undefined;
  const loading = !enabled || loadingHistory;

  const loadHistory = useCallback(async (cursor?: string) => {
    if (!enabled) return;
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setListError(undefined);
    try {
      const result = await api<SiteBackupPage>(endpoint + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { signal: controller.signal });
      if (controller.signal.aborted) return;
      setPage(previous => {
        if (!cursor || !previous) return result;
        const seen = new Set(previous.backups.map(backup => backup.id));
        return { ...result, backups: [...previous.backups, ...result.backups.filter(backup => !seen.has(backup.id))] };
      });
      setNow(Date.now());
      return result;
    } catch (cause) {
      if (!controller.signal.aborted)
        setListError({ message: messageFor(cause, 'No se pudo cargar el historial de respaldos.'), cursor });
    } finally {
      if (!controller.signal.aborted) { setLoading(false); listRequest.current = null; }
    }
  }, [enabled, endpoint]);

  useEffect(() => {
    setPage(undefined);
    if (!enabled) {
      setLoading(true); setListError(undefined); setSelected(undefined); setManualLink('');
      return;
    }
    void loadHistory();
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => {
      window.clearInterval(timer);
      listRequest.current?.abort();
      actionRequest.current?.abort();
    };
  }, [enabled, loadHistory]);

  const locked = !enabled || busy || !!activity;
  const cannotChange = locked || pendingChanges || needsRefresh || loading;
  useLayoutEffect(() => {
    const trigger = dialogTrigger.current;
    if (!trigger || selected || manualLink || locked || loading) return;
    dialogTrigger.current = null;
    (trigger.isConnected && !trigger.disabled ? trigger : title.current)?.focus({ preventScroll: true });
  }, [selected, manualLink, locked, loading]);

  async function perform(kind: 'create' | 'restore' | 'refresh', action: (signal: AbortSignal) => Promise<void>) {
    if (actionRequest.current || locked || (kind !== 'refresh' && cannotChange)) return;
    const controller = new AbortController();
    actionRequest.current = controller;
    setActivity(kind); setActionError(''); setNotice('');
    onBusyChange?.(true);
    try { await action(controller.signal); }
    catch (cause) {
      if (!controller.signal.aborted)
        setActionError(messageFor(cause, 'No se pudo completar la operación del respaldo.'));
    } finally {
      setActivity(undefined);
      actionRequest.current = null;
      onBusyChange?.(false);
    }
  }

  function create() {
    void perform('create', async signal => {
      await syncDraft(siteId);
      signal.throwIfAborted();
      createId.current ??= crypto.randomUUID();
      const { backup } = await api<SiteBackupCreated>(endpoint, {
        method: 'POST', body: JSON.stringify({ requestId: createId.current }), signal,
      });
      if (signal.aborted) return;
      createId.current = null;
      setPage(previous => ({
        backups: [backup, ...(previous?.backups.filter(item => item.id !== backup.id) ?? [])],
        nextCursor: previous?.nextCursor ?? null, revision: Math.max(previous?.revision ?? 0, backup.revision),
      }));
      setNotice('Se creó el respaldo manual.');
      await loadHistory();
    });
  }

  async function refreshDraft(signal: AbortSignal) {
    await syncDraft(siteId);
    signal.throwIfAborted();
    await onRestored();
    if (!signal.aborted) {
      setNeedsRefresh(false);
      setNotice('Respaldo restaurado en el borrador. Selecciona «Publicar» cuando quieras publicar los cambios.');
    }
  }

  function restore() {
    if (!selected) return;
    const { backup, revision } = selected;
    void perform('restore', async signal => {
      await syncDraft(siteId);
      signal.throwIfAborted();
      let attempt = restoreAttempt.current;
      if (attempt?.backupId !== backup.id || attempt.revision !== revision) {
        attempt = { backupId: backup.id, revision, id: crypto.randomUUID() };
        restoreAttempt.current = attempt;
      }
      try {
        await api<SiteBackupRestored>(endpoint + '/' + encodeURIComponent(backup.id) + '/restore', {
          method: 'POST', body: JSON.stringify({ requestId: attempt.id, expectedRevision: revision }), signal,
        });
      } catch (cause) {
        if (!(cause instanceof ApiError && cause.status === 409) || signal.aborted) throw cause;
        setSelected(undefined); restoreAttempt.current = null;
        const updated = await loadHistory();
        if (updated && updated.revision !== revision)
          throw new Error('El borrador cambió. Revisa el historial actualizado antes de volver a restaurar.');
        throw cause;
      }
      if (signal.aborted) return;
      restoreAttempt.current = null;
      setSelected(undefined); setNeedsRefresh(true);
      await loadHistory();
      await refreshDraft(signal);
    });
  }

  async function copyLink(url: string, trigger: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Enlace privado copiado.');
    } catch { dialogTrigger.current = trigger; setManualLink(url); }
  }

  return <section className="backup-history" aria-labelledby={heading}>
    <header className="backup-history-header">
      <h2 id={heading} ref={title} tabIndex={-1}>Respaldos</h2>
      <button type="button" className="button primary" onClick={create} disabled={cannotChange}>
        <Plus size={15} aria-hidden="true" />{activity === 'create' ? 'Creando…' : 'Nuevo respaldo'}
      </button>
    </header>
    <p className="backup-history-intro">Consulta las versiones guardadas de tu sitio y restaura la que necesites en el borrador.
      {' '}Solo las personas con acceso al sitio pueden abrir sus vistas previas.</p>
    {enabled && pendingChanges && <p className="backup-history-note" role="status">Guarda o descarta los cambios pendientes en los ajustes antes de crear o restaurar un respaldo.</p>}
    {!!page?.backups.length && <ol className="backup-history-list" aria-label="Historial de respaldos">
      {page.backups.map(backup => {
        const url = new URL('/' + accountPath({ type: 'preview', siteId, backupId: backup.id }), window.location.origin).href;
        const dateId = heading + '-date-' + backup.id;
        return <li key={backup.id} className="backup-history-row">
          <time id={dateId} dateTime={new Date(backup.createdAt).toISOString()} className="backup-history-date">
            <strong>{timeAgo(backup.createdAt, now)}</strong><span>{exactDate.format(backup.createdAt)}</span>
          </time>
          <div className="backup-history-version"><strong>{kinds[backup.kind]}</strong><span>{backupCounts(backup)}</span></div>
          <div className="backup-history-actions">
            <a className="button secondary" href={url} target="_blank" rel="noopener noreferrer" aria-describedby={dateId} data-control-tip="Abrir vista previa en otra pestaña">
              <Eye size={14} aria-hidden="true" />Vista previa
            </a>
            <button type="button" className="button secondary backup-copy-link" data-control-tip="Copiar enlace privado" aria-label="Copiar enlace privado"
              aria-describedby={dateId} onClick={event => void copyLink(url, event.currentTarget)}><Link2 size={14} aria-hidden="true" /></button>
            <button type="button" className="button secondary" disabled={cannotChange} aria-haspopup="dialog" aria-describedby={dateId} onClick={event => {
              dialogTrigger.current = event.currentTarget;
              setActionError(''); setNotice(''); setSelected({ backup, revision: page.revision });
            }}><RotateCcw size={14} aria-hidden="true" />Restaurar</button>
          </div>
        </li>;
      })}
    </ol>}
    {!page && loading && <>
      <SettingsLoading>Cargando respaldos…</SettingsLoading>
      <ol className="backup-history-list" aria-hidden="true">
        {[0, 1, 2].map(row => <li key={row} className="backup-history-row">
          <div className="backup-history-date"><SettingsSkeleton width="7rem" /><SettingsSkeleton width="9rem" /></div>
          <div className="backup-history-version"><SettingsSkeleton width="8rem" /><SettingsSkeleton width="12rem" /></div>
          <div className="backup-history-actions"><SettingsSkeleton width="11.5rem" height="1.8rem" /></div>
        </li>)}
      </ol>
    </>}
    {page && !page.backups.length && <p className="backup-history-empty">Todavía no hay respaldos. Crea uno para guardar el borrador actual.</p>}
    {enabled && listError ? <div className="backup-history-feedback">
      <p className="form-error" role="alert">{listError.message}</p>
      <button type="button" className="button secondary" onClick={() => void loadHistory(listError.cursor)}>Reintentar</button>
    </div> : page?.nextCursor && <div className="backup-history-more">
      <button type="button" className="button secondary" disabled={locked || loading} onClick={() => void loadHistory(page.nextCursor!)}>
        {loading ? 'Cargando…' : 'Mostrar más'}<ChevronDown size={14} aria-hidden="true" />
      </button>
    </div>}
    {enabled && needsRefresh && !activity && <div className="backup-history-feedback">
      <p role="status">Se restauró el borrador. Queda pendiente actualizarlo en este dispositivo.</p>
      <button type="button" className="button secondary" onClick={() => void perform('refresh', refreshDraft)}>Actualizar borrador</button>
    </div>}
    {enabled && actionError && !selected && <p role="alert" className="form-error">{actionError}</p>}
    <div className="backup-history-status" role="status">{enabled ? notice : ''}</div>
    {enabled && selected && <Modal title="Restaurar respaldo" className="backup-history-modal" initialFocus={cancel}
      closeDisabled={locked} onClose={() => { setSelected(undefined); setActionError(''); }}>
      <div className="modal-body">
        <p>Se reemplazará el borrador por la versión del <strong>{exactDate.format(selected.backup.createdAt)}</strong>.</p>
        <p>Antes de restaurar, Forma guardará una copia del borrador actual. Para llevar los cambios al sitio publicado, selecciona «Publicar» después de restaurar.</p>
        {actionError && <p role="alert" className="form-error">{actionError}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" ref={cancel} disabled={locked} onClick={() => { setSelected(undefined); setActionError(''); }}>Cancelar</button>
        <button type="button" className="button primary" disabled={cannotChange} onClick={restore}>
          {activity === 'restore' ? 'Restaurando…' : 'Restaurar borrador'}
        </button>
      </div>
    </Modal>}
    {enabled && manualLink && <Modal title="Copiar enlace privado" initialFocus={linkField} onClose={() => setManualLink('')}>
      <div className="modal-body"><label className="field"><span className="field-label">Enlace a esta versión</span>
        <input readOnly ref={linkField} value={manualLink} onFocus={event => event.currentTarget.select()} />
        <small>Copia este enlace para compartir la vista previa con personas que tengan acceso al sitio.</small>
      </label></div>
      <div className="modal-actions"><button type="button" className="button primary" onClick={() => setManualLink('')}>Listo</button></div>
    </Modal>}
  </section>;
}
