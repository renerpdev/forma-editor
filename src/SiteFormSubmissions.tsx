import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronRight, CircleAlert, Clock3, Inbox, MailCheck, RefreshCw } from 'lucide-react';
import type { SiteFormSubmission, SiteFormSubmissionPage } from '../shared/siteIntegrations';
import { api, ApiError, cloudUser, onCloud, subscribeCloudUser } from './cloudClient';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import './siteFormSubmissions.css';

const delivery = {
  stored: { label: 'En bandeja', Icon: Inbox },
  pending: { label: 'Correo pendiente', Icon: Clock3 },
  sent: { label: 'Correo enviado', Icon: MailCheck },
  failed: { label: 'Error de correo', Icon: CircleAlert },
};
const receivedAt = new Intl.DateTimeFormat('es-UY', { dateStyle: 'medium', timeStyle: 'short' });
const number = new Intl.NumberFormat('es-UY');
interface History { rows: SiteFormSubmission[]; moreAfter: Map<string, string> }
const emptyHistory = (): History => ({ rows: [], moreAfter: new Map() });
type Summary = Pick<SiteFormSubmissionPage, 'total' | 'forms'>;
type InboxProps = { siteId: string; onConfigure: () => void; enabled?: boolean };

function mergePage(previous: History, page: SiteFormSubmissionPage, cursor: string | null, count: number): History {
  const rows = new Map(previous.rows.map(row => [row.id, row]));
  const moreAfter = new Map(previous.moreAfter);
  if (cursor) {
    for (const [id, boundary] of moreAfter) if (boundary === cursor) moreAfter.delete(id);
  }
  // Each cursor belongs to the row before a missing stretch of history. A burst
  // can replace a whole first page while someone is reading older, expanded rows.
  const last = page.submissions.at(-1);
  for (const row of page.submissions) {
    if (row === last && page.nextCursor) {
      if (!rows.has(row.id) || moreAfter.has(row.id)) moreAfter.set(row.id, page.nextCursor);
    } else {
      moreAfter.delete(row.id);
    }
    rows.set(row.id, row);
  }
  if (rows.size >= count) moreAfter.clear();
  const ordered = [...rows.values()].sort((a, b) =>
    b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  return { rows: ordered, moreAfter };
}

function Submission({ row }: { row: SiteFormSubmission }) {
  const { label, Icon } = delivery[row.deliveryStatus];
  return <details className="form-inbox-submission">
    <summary>
      <ChevronRight size={15} aria-hidden="true" className="form-inbox-chevron" />
      <span className="form-inbox-name"><strong>{row.formName}</strong>
        <span className="form-inbox-origin"><span>{row.sourceHost}</span><span>{row.pagePath}</span></span>
      </span>
      <span className="form-inbox-metadata">
        <time dateTime={new Date(row.createdAt).toISOString()}>{receivedAt.format(row.createdAt)}</time>
        <span className={'form-inbox-status is-' + row.deliveryStatus}><Icon size={14} aria-hidden="true" />{label}</span>
      </span>
    </summary>
    <dl className="form-inbox-fields">{Object.entries(row.fields).map(([name, value]) => <div key={name}>
      <dt>{name}</dt><dd>{(Array.isArray(value) ? value.join('\n') : value) || '—'}</dd>
    </div>)}</dl>
  </details>;
}

function SubmissionRowsLoading() {
  return <>
    <SettingsLoading>Cargando envíos…</SettingsLoading>
    <ul className="form-inbox-list" aria-hidden="true">
      {[0, 1, 2].map(row => <li key={row} className="form-inbox-skeleton-row">
        <SettingsSkeleton className="form-inbox-chevron" width="12px" height="12px" />
        <span className="form-inbox-name">
          <SettingsSkeleton width="min(8rem, 100%)" height="12px" />
          <SettingsSkeleton width="min(11rem, 100%)" height="9px" />
        </span>
        <span className="form-inbox-metadata">
          <SettingsSkeleton width="90px" height="10px" />
          <SettingsSkeleton width="72px" height="10px" />
        </span>
      </li>)}
    </ul>
  </>;
}

const currentActor = () => cloudUser()?.id;

export function SiteFormSubmissions(props: InboxProps) {
  const actor = useSyncExternalStore(subscribeCloudUser, currentActor);
  return <SubmissionInbox key={JSON.stringify([props.siteId, actor, props.enabled ?? true])} {...props} />;
}

function SubmissionInbox({ siteId, onConfigure, enabled = true }: InboxProps) {
  const id = useId();
  const endpoint = '/sites/' + encodeURIComponent(siteId) + '/forms/submissions';
  const [filter, setFilter] = useState('');
  const [summary, setSummary] = useState<Summary>();
  const [history, setHistory] = useState<History>();
  const [busy, setBusy] = useState(true);
  const [issue, setIssue] = useState<{ message: string; cursor: string | null }>();
  const request = useRef<AbortController | null>(null);
  const denied = useRef(false);
  const pendingPages = useRef(new Set<string>());

  const clearAccess = useCallback((message: string) => {
    request.current?.abort();
    request.current = null;
    pendingPages.current.clear();
    denied.current = true;
    setFilter(''); setSummary(undefined); setHistory(undefined); setBusy(false);
    setIssue({ message, cursor: null });
  }, []);

  const load = useCallback(async (cursor: string | null = null) => {
    if (!enabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    let activeCursor = cursor;
    try {
      // Previously loaded pages only need another read while mail is pending.
      const cursors = cursor ? [cursor] : [null, ...pendingPages.current];
      for (activeCursor of cursors) {
        const params = new URLSearchParams();
        if (filter) params.set('form', filter);
        if (activeCursor) params.set('cursor', activeCursor);
        const page = await api<SiteFormSubmissionPage>(endpoint + (params.size ? '?' + params : ''), { signal: controller.signal });
        if (controller.signal.aborted) return;
        denied.current = false;
        setSummary({ total: page.total, forms: page.forms });
        const pageCursor = activeCursor;
        setIssue(previous => previous?.cursor === pageCursor ? undefined : previous);
        const count = filter ? page.forms.find(form => form.name === filter)?.count ?? 0 : page.total;
        if (!count) {
          pendingPages.current.clear();
          setHistory(emptyHistory());
          break;
        }
        if (pageCursor) {
          if (page.submissions.some(row => row.deliveryStatus === 'pending')) pendingPages.current.add(pageCursor);
          else pendingPages.current.delete(pageCursor);
        }
        setHistory(previous => mergePage(previous ?? emptyHistory(), page, pageCursor, count));
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && [401, 403, 404, 410].includes(cause.status)) {
        clearAccess(cause.message);
      } else {
        const message = cause instanceof TypeError || !navigator.onLine ? 'Revisá tu conexión y volvé a intentarlo.'
          : cause instanceof Error ? cause.message : 'No se pudieron cargar los envíos.';
        setIssue({ message, cursor: activeCursor });
      }
    } finally {
      if (!controller.signal.aborted) { request.current = null; setBusy(false); }
    }
  }, [endpoint, filter, clearAccess, enabled]);

  useEffect(() => {
    if (!enabled) return;
    if (!denied.current) void load();
    const refreshVisible = () => { if (document.visibilityState === 'visible') void load(); };
    const timer = window.setInterval(refreshVisible, 30_000);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('focus', refreshVisible);
    window.addEventListener('online', refreshVisible);
    const revoked = onCloud('revoked', event => {
      if ((event as CustomEvent).detail === siteId) clearAccess('Ya no tenés acceso a los envíos de este sitio.');
    });
    const roleChanged = onCloud('role-changed', () => {
      request.current?.abort(); request.current = null;
      void load();
    });
    return () => {
      request.current?.abort(); request.current = null;
      window.clearInterval(timer); revoked(); roleChanged();
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('focus', refreshVisible);
      window.removeEventListener('online', refreshVisible);
    };
  }, [siteId, load, clearAccess, enabled]);

  function selectForm(name: string) {
    request.current?.abort(); request.current = null;
    pendingPages.current.clear();
    setHistory(undefined); setIssue(undefined); setBusy(true); setFilter(name);
  }

  const loadingRows = busy && !history;
  return <section className="form-inbox" aria-labelledby={id + '-title'}>
    <header className="form-inbox-header">
      <div><h2 id={id + '-title'}>Envíos recibidos</h2>
        {summary ? <p className="form-inbox-total">{number.format(summary.total)} {summary.total === 1 ? 'envío' : 'envíos'} en total</p>
          : busy && <p className="form-inbox-total" aria-hidden="true"><SettingsSkeleton width="104px" height="12px" /></p>}
      </div>
      <button type="button" className="button secondary" disabled={busy} onClick={() => void load()}>
        <RefreshCw size={14} aria-hidden="true" />Actualizar
      </button>
    </header>
    <div className="form-inbox-filter field account-field">
      <label htmlFor={id + '-filter'} className="field-label">Filtrar por formulario</label>
      <select id={id + '-filter'} value={filter} disabled={!summary || (!summary.forms.length && !filter)}
        onChange={event => selectForm(event.target.value)}>
        <option value="">{summary ? 'Todos los formularios' : busy ? 'Cargando…' : 'Sin datos'}</option>
        {filter && summary && !summary.forms.some(form => form.name === filter) && <option value={filter}>{filter} (0)</option>}
        {summary?.forms.map(({name, count}) => <option key={name} value={name}>{name} ({number.format(count)})</option>)}
      </select>
    </div>
    {(loadingRows || !!history?.rows.length) && <div className="form-inbox-columns" aria-hidden="true">
      <span>Formulario y origen</span><span>Fecha de recepción</span><span>Entrega</span>
    </div>}
    {loadingRows && <SubmissionRowsLoading />}
    {history && (history.rows.length ?
      <ul className="form-inbox-list" aria-label="Envíos de formularios">{history.rows.map((row, index) => {
        const cursor = history.moreAfter.get(row.id);
        return <li key={row.id}><Submission row={row} />
          {cursor && issue?.cursor !== cursor && <div className="form-inbox-more"><button type="button" className="button secondary"
            disabled={busy} onClick={() => void load(cursor)}>
            {index === history.rows.length - 1 ? 'Mostrar más envíos' : 'Mostrar envíos intermedios'}
          </button></div>}
        </li>;
      })}</ul>
    : <div className="form-inbox-empty">
      <Inbox size={26} strokeWidth={1.5} aria-hidden="true" />
      <p>{summary?.total ? 'No hay envíos para este formulario.' : 'Todavía no se recibieron envíos.'}</p>
      <div>
        {!!summary?.total && filter && <button className="button secondary" type="button" onClick={() => selectForm('')}>Ver todos los envíos</button>}
        <button type="button" className="button secondary" onClick={onConfigure}>Configurar formularios</button>
      </div>
    </div>)}
    {issue && <div className="form-inbox-issue"><p className="form-error" role="alert">{issue.message}</p>
      <button type="button" className="button secondary" disabled={busy} onClick={() => void load(issue.cursor)}>Reintentar</button>
    </div>}
  </section>;
}
