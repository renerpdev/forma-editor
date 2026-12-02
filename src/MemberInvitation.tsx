import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { canPublish, defaultInviteRole } from '../shared/roles';
import type { WorkspaceRole } from './accountStore';
import { api } from './cloudClient';
import { invalidateMemberDirectoryAfterWrite, memberAccessLost } from './memberDirectory';
import { Modal } from './Dialogs';
import { RoleOptions, WorkspaceRoleSelect } from './WorkspaceRoleSelect';
import './team.css';

interface InvitationProps {
  path?: string;
  defaultRole?: WorkspaceRole;
  disabled?: boolean;
  loading?: boolean;
  onInvited: () => void;
  onPermissionLost: (message: string) => void;
  onPendingChange?: (pending: boolean) => void;
  dialog?: { title: string; onClose: () => void };
}

export function MemberInvitation({ path, defaultRole, disabled = false, loading = false, onInvited, onPermissionLost, onPendingChange, dialog }: InvitationProps) {
  const [email, setEmail] = useState('');
  const [chosenRole, setChosenRole] = useState<WorkspaceRole | undefined>(() => dialog ? defaultRole ?? defaultInviteRole : undefined);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const publishLabel = useId();
  const role = chosenRole ?? defaultRole ?? defaultInviteRole;
  const publishingAllowed = canPublish(role);
  const locked = !path || disabled || loading || sending;
  useEffect(() => () => request.current?.abort(), []);

  function cancel() {
    if (request.current || !dialog) return;
    emailInput.current?.closest('dialog')?.close();
    dialog.onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!path || locked || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSending(true);
    setError('');
    onPendingChange?.(true);
    try {
      await api(path + '/invites', {
        method: 'POST', body: JSON.stringify({ email: email.trim(), role }), signal: controller.signal,
      });
      invalidateMemberDirectoryAfterWrite(path);
    } catch (cause) {
      if (!controller.signal.aborted) {
        const message = cause instanceof TypeError ? 'Comprueba tu conexión y vuelve a intentarlo.'
          : cause instanceof Error ? cause.message : 'No se pudo enviar la invitación.';
        setError(message);
        if (memberAccessLost(cause)) {
          invalidateMemberDirectoryAfterWrite(path, cause);
          onPermissionLost(message);
        }
      }
      return;
    } finally {
      request.current = null;
      if (!controller.signal.aborted) {
        setSending(false);
        onPendingChange?.(false);
      }
    }
    if (controller.signal.aborted) return;
    setEmail('');
    if (defaultRole !== undefined) setChosenRole(undefined);
    if (dialog) emailInput.current?.closest('dialog')?.close();
    onInvited();
  }

  const fields = <>
    <label className="field team-field">
      <span className="field-label">Correo electrónico{dialog && <span aria-hidden="true"> *</span>}</span>
      <input ref={emailInput} required type="email" autoComplete="email" maxLength={254} disabled={locked}
        placeholder={dialog ? 'nombre@example.com' : undefined} value={email} onChange={event => setEmail(event.target.value)} />
    </label>
    {dialog ? <WorkspaceRoleSelect value={role} disabled={locked} onChange={setChosenRole} /> : <label className="field team-field">
      <span className="field-label">Rol</span>
      <select value={loading ? '' : role} disabled={locked} onChange={event => setChosenRole(event.target.value as WorkspaceRole)}>
        {loading ? <option value="">Cargando…</option> : <RoleOptions />}
      </select>
    </label>}
  </>;
  const send = <button type="submit" className="button primary" disabled={locked}>{sending ? 'Enviando…' : 'Invitar'}</button>;
  const feedback = error && <p className="form-error" role="alert">{error}</p>;
  if (!dialog) return <>
    <form className="team-invite-form" aria-label="Invitación de miembro" onSubmit={submit}>{fields}{send}</form>
    {feedback}
  </>;
  return <Modal title={dialog.title} className="workspace-invite-modal" initialFocus={emailInput} onClose={cancel} closeDisabled={sending}>
    <form aria-label="Invitación de miembro" onSubmit={submit}>
      <div className="modal-body form-grid">
        {fields}
        <div className="field team-field">
          <span id={publishLabel} className="field-label">Puede publicar</span>
          <div className="invite-publication">
            <button type="button" className="forma-switch invite-publish-switch" role="switch" aria-checked={publishingAllowed}
              aria-readonly="true" aria-labelledby={publishLabel} aria-describedby={publishLabel + '-hint'} />
            <span aria-hidden="true">{publishingAllowed ? 'Sí' : 'No'}</span>
            <small id={publishLabel + '-hint'}>Según el rol</small>
          </div>
        </div>
        {feedback}
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" disabled={sending} onClick={cancel}>Cancelar</button>
        {send}
      </div>
    </form>
  </Modal>;
}

interface WorkspaceInviteProps extends Pick<InvitationProps, 'onPendingChange'> {
  workspaceId: string;
  workspaceName: string;
  defaultRole?: WorkspaceRole;
  onClose: () => void;
  onInvited: () => void;
  onPermissionLost: (message: string) => void;
}

export function WorkspaceInviteDialog({ workspaceId, workspaceName, onClose, ...props }: WorkspaceInviteProps) {
  return <MemberInvitation key={workspaceId} path={'/workspaces/' + encodeURIComponent(workspaceId)}
    dialog={{ title: 'Invitar miembro a ' + workspaceName, onClose }} {...props} />;
}
