import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { api, ApiError } from './cloudClient';
import { Modal } from './Dialogs';
import type { AccountDeletionState, DeletionDecision, DeletionWorkspace } from '../shared/accountDeletion';
import './accountDeletion.css';

const endpoint = '/account/deletion';
const dateFormat = new Intl.DateTimeFormat('es-UY', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});
const siteCount = (count: number) => count + (count === 1 ? ' sitio' : ' sitios');
const failure = (cause: unknown) => cause instanceof Error && !(cause instanceof TypeError)
  ? cause.message : 'No se pudo conectar con Forma. Inténtalo de nuevo.';

function DeletionSummary({ spaces, decisions }: { spaces: DeletionWorkspace[]; decisions: DeletionDecision[] }) {
  if (!spaces.length) return <p>No tienes espacios propios.</p>;
  const choices = new Map(decisions.map(d => [d.workspaceId, d.successorId]));
  return <ul className="deletion-summary" aria-label="Destino de tus espacios">
    {spaces.map(space => {
      const successorId = choices.get(space.id);
      const next = space.successors.find(person => person.id === successorId);
      return <li key={space.id}>
        <span><strong>{space.name}</strong><small>{siteCount(space.siteCount)}</small></span>
        <span>{!choices.has(space.id) ? 'Pendiente de revisión' :
          successorId ? 'Se transferirá a ' + (next?.name || next?.email || 'la persona elegida') :
            space.siteCount ? 'Se eliminará con sus sitios y publicaciones' : 'Se eliminará'}</span>
      </li>;
    })}
  </ul>;
}

function DeletionDialog({ state, onClose, onSubmit }: {
  state: AccountDeletionState; onClose: () => void;
  onSubmit: (decisions: DeletionDecision[], requestId: string) => Promise<void>;
}) {
  const [choices, setChoices] = useState<Record<string, string | null>>({});
  const shared = state.workspaces.filter(space => space.shared);
  const [review, setReview] = useState(shared.length === 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLParagraphElement>(null);
  const requestId = useRef(crypto.randomUUID());
  const submitting = useRef(false);
  const ready = shared.every(space => Object.hasOwn(choices, space.id));
  const decisions = state.workspaces.map(space => ({ workspaceId: space.id, successorId: choices[space.id] ?? null }));

  async function submit() {
    if (!ready || submitting.current) return;
    submitting.current = true;
    setBusy(true); setError('');
    try { await onSubmit(decisions, requestId.current); }
    catch (cause) { setError(failure(cause)); }
    finally { submitting.current = false; setBusy(false); }
  }

  function changeStep(next: boolean) {
    setError(''); setReview(next);
    requestAnimationFrame(() => heading.current?.focus());
  }

  return <Modal title={review ? 'Confirmar eliminación de cuenta' : 'Destino de tus espacios'}
    className="account-deletion-modal" initialFocus={cancel} closeDisabled={busy} onClose={onClose}>
    <div className="modal-body">
      {review ? <>
        <p ref={heading} tabIndex={-1}>Tienes 48 horas para cancelar. Después se eliminará tu cuenta y se aplicarán estas decisiones.</p>
        <DeletionSummary spaces={state.workspaces} decisions={decisions} />
        <p className="muted-note">También perderás tu acceso a los espacios de otras personas.</p>
      </> : <>
        <p ref={heading} tabIndex={-1}>Elige quién será titular de cada espacio compartido. Si eliges eliminarlo, también se eliminarán sus sitios y publicaciones.</p>
        {shared.map(space => <label key={space.id} className="field deletion-workspace">
          <span className="field-label"><strong>{space.name}</strong><small>{siteCount(space.siteCount)}</small></span>
          <select aria-label={'Destino de ' + space.name}
            value={choices[space.id] === null ? 'delete' : choices[space.id] ? 'user:' + choices[space.id] : ''}
            onChange={event => {
              const value = event.target.value;
              requestId.current = crypto.randomUUID();
              setChoices(previous => ({ ...previous, [space.id]: value === 'delete' ? null : value.slice(5) }));
            }}>
            <option value="" disabled>Elige una opción</option>
            {space.successors.length > 0 && <optgroup label="Transferir titularidad">
              {space.successors.map(person => <option key={person.id} value={'user:' + person.id}>{person.name} ({person.email})</option>)}
            </optgroup>}
            <option value="delete">Eliminar este espacio y sus sitios</option>
          </select>
        </label>)}
        {state.workspaces.some(space => !space.shared) && <p className="muted-note">Los espacios que usas en solitario se eliminarán. Podrás verlos en el resumen.</p>}
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
    <div className="modal-actions">
      <button ref={cancel} type="button" className="button secondary" disabled={busy}
        onClick={review && shared.length > 0 ? () => changeStep(false) : onClose}>{review && shared.length > 0 ? 'Volver' : 'Cancelar'}</button>
      {review ? <button type="button" className="button account-delete-button" disabled={busy || !ready} onClick={() => void submit()}>
        {busy ? 'Solicitando…' : 'Solicitar eliminación'}
      </button> : <button type="button" className="button primary" disabled={!ready} onClick={() => changeStep(true)}>Continuar</button>}
    </div>
  </Modal>;
}

export function AccountDeletion({ actor }: { actor: string }) {
  const title = useId();
  const [state, setState] = useState<AccountDeletionState>();
  const [plan, setPlan] = useState<AccountDeletionState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const version = useRef(0);
  const active = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const refresh = useCallback(async () => {
    const ticket = ++version.current;
    const next = await api<AccountDeletionState>(endpoint);
    if (!active.current || version.current !== ticket) return undefined;
    setState(next); setError('');
    if (next.status === 'pending' || next.status === 'processing') setPlan(undefined);
    return next;
  }, []);
  const reload = useCallback(() => {
    void refresh().catch(cause => { if (active.current) setError(failure(cause)); });
  }, [refresh]);

  useEffect(() => {
    active.current = true;
    reload();
    const changes = new BroadcastChannel('forma-account-deletion');
    changes.onmessage = event => { if (event.data?.actor === actor) reload(); };
    channel.current = changes;
    window.addEventListener('focus', reload); window.addEventListener('online', reload);
    return () => {
      active.current = false; version.current++; changes.close(); channel.current = null;
      window.removeEventListener('focus', reload); window.removeEventListener('online', reload);
    };
  }, [actor, reload]);
  useEffect(() => {
    if (state?.status !== 'pending' || !state.scheduledFor) return;
    const remaining = Date.parse(state.scheduledFor) - Date.now();
    const timer = window.setTimeout(reload, remaining > 0 ? remaining + 50 : 15000);
    return () => window.clearTimeout(timer);
  }, [state, reload]);

  async function begin() {
    setBusy(true); setError(''); setNotice('');
    try {
      const next = await refresh();
      if (next && (next.status === 'none' || next.status === 'needs-review')) setPlan(next);
    } catch (cause) { if (active.current) setError(failure(cause)); }
    finally { if (active.current) setBusy(false); }
  }
  async function change(method: 'POST' | 'DELETE', payload: object) {
    try {
      const next = await api<AccountDeletionState>(endpoint, { method, body: JSON.stringify(payload) });
      if (!active.current) return;
      version.current++; setState(next); setPlan(undefined); setError('');
      const cancelled = next.status === 'none' ? 'Solicitud cancelada. Tu cuenta sigue activa.' : 'La solicitud cambió. Revisa sus detalles.';
      setNotice(method === 'DELETE' ? cancelled : next.status === 'none' ? 'Esta solicitud ya fue cancelada.' : '');
      channel.current?.postMessage({ actor });
      requestAnimationFrame(() => status.current?.focus({ preventScroll: true }));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        if (active.current) { setPlan(undefined); setError(failure(cause)); }
        void refresh().then(() => { if (active.current) setError(failure(cause)); }).catch(() => {});
      }
      throw cause;
    }
  }
  async function cancel() {
    if (!state?.requestId || busy) return;
    setBusy(true);
    try { await change('DELETE', { requestId: state.requestId }); }
    catch (cause) { if (active.current) setError(failure(cause)); }
    finally { if (active.current) setBusy(false); }
  }

  return <section className="profile-section account-deletion" aria-labelledby={title}>
    <div className="profile-section-heading"><h2 id={title}>Eliminar cuenta</h2></div>
    {!state && !error && <p role="status">Cargando…</p>}
    {state?.status === 'pending' && state.scheduledFor ? <>
      <p ref={status} tabIndex={-1} role="status">Eliminación programada para el <time dateTime={state.scheduledFor}>{dateFormat.format(new Date(state.scheduledFor))}</time>.</p>
      <details className="deletion-details"><summary>Ver destino de los espacios</summary><DeletionSummary spaces={state.workspaces} decisions={state.decisions} /></details>
      {state.canCancel && <button type="button" className="button secondary" disabled={busy} onClick={() => void cancel()}>Cancelar solicitud</button>}
    </> : state?.status === 'processing' ? <p role="status">La eliminación de la cuenta está en curso.</p> : state && <>
      {state.status === 'needs-review' && <p role="alert">Cambió uno de los espacios o la disponibilidad de su sucesor. Revisa los destinos para iniciar un nuevo plazo de 48 horas.</p>}
      <p>Al solicitar la eliminación, tendrás 48 horas para cancelarla. Puedes transferir tus espacios compartidos o eliminarlos junto con sus sitios.</p>
      <button ref={opener} type="button" className="button account-delete-button" disabled={busy} onClick={() => void begin()}>
        {state.status === 'needs-review' ? 'Revisar solicitud' : 'Solicitar eliminación de cuenta'}
      </button>
    </>}
    {notice && <p ref={status} role="status" tabIndex={-1}>{notice}</p>}
    {error && <p className="form-error" role="alert">{error} {!state && <button type="button" className="button secondary" onClick={reload}>Reintentar</button>}</p>}
    {plan && <DeletionDialog state={plan} onClose={() => {
      setPlan(undefined);
      requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
    }} onSubmit={(decisions, requestId) => change('POST', { requestId, scopeVersion: plan.scopeVersion, decisions })} />}
  </section>;
}
