import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Mail, Search, UserRoundPlus, Users, X } from 'lucide-react';
import { api, cloudUser, onCloud, subscribeCloudUser } from './cloudClient';
import { pageSearchKey } from './pageLibrary';
import { MemberInvitation, WorkspaceInviteDialog } from './MemberInvitation';
import { RoleOptions, roleDetails } from './WorkspaceRoleSelect';
import type { Role } from '../shared/roles';
import { AccountAvatar } from './AccountAvatar';
import { cachedMemberDirectory, invalidateMemberDirectoryAfterWrite, memberAccessLost, onMemberDirectoryWrite, readMemberDirectory,
  type MemberDirectory } from './memberDirectory';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';

type Scope = { site: string } | {
  workspace: string | undefined;
  defaultInviteRole?: Role;
  onRefreshWorkspace: () => void;
  teamName?: string;
  openInvitation?: boolean;
};
type StatusFilter = 'all' | 'member' | 'pending';
const dateFormat = new Intl.DateTimeFormat('es', { dateStyle: 'medium' });
const accountId = () => cloudUser()?.id;

export function MembersSettings({ enabled = true, ...scope }: Scope & { enabled?: boolean }) {
  const actor = useSyncExternalStore(subscribeCloudUser, accountId, accountId);
  const scopeId = 'workspace' in scope ? scope.workspace : scope.site;
  const path = scopeId ? ('workspace' in scope ? '/workspaces/' : '/sites/') + encodeURIComponent(scopeId) : undefined;
  return <MembersPanel key={JSON.stringify([actor, path])} path={path} actor={actor} enabled={enabled} scope={scope} />;
}

function MembersPanel({ path, actor, enabled, scope }: { path?: string; actor?: string; enabled: boolean; scope: Scope }) {
  const workspace = 'workspace' in scope ? scope : undefined;
  const teamName = workspace?.teamName;
  const teamPage = teamName !== undefined;
  const [result, setResult] = useState<{ directory?: MemberDirectory; error?: string }>();
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(workspace?.openInvitation ?? false);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | ''>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const mounted = useRef(false);
  const saving = useRef(false);
  const loadVersion = useRef(0);
  const searchInput = useRef<HTMLInputElement>(null);
  const inviteToggle = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const canRead = enabled && Boolean(actor && path);
  const directory = enabled && actor && path ? (result ? result.directory : cachedMemberDirectory(actor, path)) : undefined;
  const loadError = canRead ? result?.error : undefined;
  const loading = !directory && !loadError;

  const load = useCallback(async (force = false) => {
    if (!enabled || !path || !actor || actor !== accountId()) return;
    const cached = cachedMemberDirectory(actor, path);
    const version = ++loadVersion.current;
    try {
      const next = await readMemberDirectory(actor, path, force);
      if (mounted.current && version === loadVersion.current) setResult({ directory: next });
    } catch (cause) {
      if (!mounted.current || version !== loadVersion.current || (cause instanceof DOMException && cause.name === 'AbortError')) return;
      const denied = memberAccessLost(cause);
      if (denied) setOpen(false);
      setResult(current => ({ directory: denied ? undefined : current?.directory ?? cached,
        error: cause instanceof Error ? cause.message : 'No se pudieron cargar los miembros.' }));
    }
  }, [actor, enabled, path]);

  useEffect(() => {
    if (!canRead) {
      setResult(undefined);
      return;
    }
    mounted.current = true;
    void load();
    const refresh = () => { if (!saving.current) void load(true); };
    const recheck = () => { setResult(undefined); void load(true); };
    const identity = subscribeCloudUser(recheck);
    const roleChanged = onCloud('role-changed', recheck);
    const revoked = onCloud('revoked', recheck);
    const changed = onMemberDirectoryWrite((affectedPath, denial) => {
      if (affectedPath && affectedPath !== path) return;
      if (denial) {
        loadVersion.current++;
        setOpen(false);
        setResult({ error: denial.message });
      } else void load(true);
    });
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      mounted.current = false;
      loadVersion.current++;
      identity(); roleChanged(); revoked(); changed();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [canRead, load, path]);

  async function action(run: () => Promise<unknown>, message: string) {
    if (!canRead || !path || actor !== accountId() || saving.current) return;
    saving.current = true;
    loadVersion.current++;
    setBusy(true);
    setNotice(undefined);
    let refreshWorkspace = false;
    try {
      await run();
      invalidateMemberDirectoryAfterWrite(path);
      if (!mounted.current) return;
      refreshWorkspace = true;
      setNotice({ text: message });
      await load(true);
    } catch (error) {
      if (memberAccessLost(error)) {
        invalidateMemberDirectoryAfterWrite(path, error);
        refreshWorkspace = true;
      } else if (mounted.current) {
        setNotice({ text: error instanceof Error ? error.message : 'No se pudo completar la acción.', error: true });
      }
    } finally {
      saving.current = false;
      if (mounted.current) {
        setBusy(false);
        if (refreshWorkspace) workspace?.onRefreshWorkspace();
      }
    }
  }

  function closeInvite() {
    setOpen(false);
    inviteToggle.current?.focus({ preventScroll: true });
  }

  function invited() {
    if (teamPage) closeInvite();
    setNotice({ text: 'Invitación enviada.' });
    void load(true);
  }

  function invitationDenied(message: string) {
    setOpen(false);
    loadVersion.current++;
    setResult({ error: message });
    workspace?.onRefreshWorkspace();
  }

  function invitationPending(pending: boolean) {
    saving.current = pending;
    setBusy(pending);
    if (pending) setNotice(undefined);
  }

  const search = pageSearchKey(query);
  const matches = (identity: string, role: Role) => (!roleFilter || roleFilter === role) && pageSearchKey(identity).includes(search);
  const members = statusFilter === 'pending' ? [] : (directory?.members ?? []).filter(m => matches(m.name + ' ' + m.email, m.role));
  const invites = statusFilter === 'member' ? [] : (directory?.invites ?? []).filter(i => matches(i.email, i.role));
  const filtered = Boolean(search || roleFilter || statusFilter !== 'all');

  function clearFilters() {
    setQuery('');
    setRoleFilter('');
    setStatusFilter('all');
    searchInput.current?.focus();
  }

  const table = <div className="team-table-frame">
    <table className="team-table" aria-label={workspace ? 'Miembros e invitaciones del espacio' : 'Miembros e invitaciones del sitio'} aria-busy={loading || undefined}>
      <thead><tr><th scope="col">Nombre</th><th scope="col" className="team-role-column">Rol</th><th scope="col" className="team-actions">Acciones</th></tr></thead>
      <tbody>
        {loading && [96, 114, 82].map(width => <tr key={width} aria-hidden="true">
          <td className="team-name"><div className="team-identity">
            <SettingsSkeleton width="32px" height="32px" className="team-skeleton-avatar" />
            <div className="team-skeleton-person">
              <SettingsSkeleton width={width + 'px'} height="11px" />
              <SettingsSkeleton width={width + 33 + 'px'} height="9px" />
            </div>
          </div></td>
          <td className="team-role-column"><SettingsSkeleton width="9ch" height="12px" /></td>
          <td className="team-actions"><SettingsSkeleton width="8.5ch" height="12px" /></td>
        </tr>)}
        {members.map(m => {
          const inheritedOnly = !!m.inherited && !m.directRole;
          const editable = !m.owner && !inheritedOnly;
          const name = m.name || m.email;
          return <tr className="member-line" key={m.id}>
            <th scope="row" className="team-name"><div className="team-identity">
              <AccountAvatar className="team-avatar" name={name} image={m.image} />
              <div className="team-person"><span className="team-person-name">{name}{!!m.owner && <small className="team-owner">Titular</small>}</span>
                {m.name && <small>{m.email}</small>}
              </div>
            </div></th>
            <td className="team-role-column">
              {editable ? <label className="field team-field team-row-role">
                <select aria-label={'Rol de ' + name} value={m.directRole ?? m.role} disabled={busy} onChange={event => {
                  const role = event.target.value;
                  void action(() => api(path + '/members/' + encodeURIComponent(m.id), {
                    method: 'PATCH', body: JSON.stringify({ role }),
                  }), 'Rol actualizado.');
                }}><RoleOptions /></select>
              </label> : <span>{roleDetails[m.role].name}</span>}
              {!m.owner && m.inheritedRole && <small className="team-inherited">
                {inheritedOnly ? 'Gestionado en el espacio' : 'Acceso del espacio · ' + roleDetails[m.inheritedRole].name}
              </small>}
            </td>
            <td className="team-actions">
              {editable && <button type="button" className="button secondary team-row-action" disabled={busy}
                onClick={() => void action(() => api(path + '/members/' + encodeURIComponent(m.id), { method: 'DELETE' }),
                  m.inheritedRole ? 'Acceso individual retirado.' : 'Acceso retirado.')}>
                {m.inheritedRole ? 'Retirar acceso individual' : 'Retirar acceso'}
              </button>}
            </td>
          </tr>;
        })}
        {invites.map(i => <tr className="member-line" key={i.id}>
          <th scope="row" className="team-name"><div className="team-identity">
            <span className="team-avatar team-avatar-pending" aria-hidden="true"><Mail size={17} /></span>
            <div className="team-person"><span className="team-person-name">{i.email}</span>
              <small>Vence el <time dateTime={new Date(i.expires).toISOString()}>{dateFormat.format(i.expires)}</time></small>
            </div>
          </div></th>
          <td className="team-role-column"><span className="team-pending-role">Invitación pendiente · {roleDetails[i.role].name}</span></td>
          <td className="team-actions"><button type="button" className="button secondary team-row-action" disabled={busy}
            onClick={() => void action(() => api(path + '/invites/' + encodeURIComponent(i.id), { method: 'DELETE' }), 'Invitación revocada.')}>
            Revocar
          </button></td>
        </tr>)}
      </tbody>
    </table>
    {directory && !members.length && !invites.length && <div className="team-empty" role="status">
      {filtered ? <><span>Ningún miembro o invitación coincide con los filtros.</span>
        <button type="button" className="button secondary" onClick={clearFilters}>Limpiar filtros</button></>
        : 'Todavía no hay miembros ni invitaciones.'}
    </div>}
  </div>;

  return <section className={teamPage ? 'team-page' : 'account-settings-panel members-panel'} aria-labelledby={titleId}>
    {teamPage ? <header className="account-heading team-heading">
      <div><h1 id={titleId}>Mi equipo</h1><p>{teamName || <SettingsSkeleton width="19ch" />}</p></div>
      <button ref={inviteToggle} type="button" className="button primary"
        disabled={!directory || busy} aria-haspopup="dialog" onClick={() => { setNotice(undefined); setOpen(true); }}>
        <UserRoundPlus size={16} aria-hidden="true" />Invitar miembro
      </button>
    </header> : <div className="account-panel-heading"><div className="account-panel-title">
      <Users size={18} aria-hidden="true" /><h2 id={titleId}>{workspace ? 'Miembros del espacio' : 'Acceso al sitio'}</h2>
    </div></div>}
    <div className={teamPage ? 'team-page-body' : 'account-panel-body team-settings-body'}>
      {!teamPage && <div className="team-invite">
        {workspace && <p>El rol que elijas dará acceso a todos los sitios actuales y futuros de este espacio.</p>}
        <MemberInvitation path={path} defaultRole={workspace?.defaultInviteRole} disabled={busy || !directory} loading={loading}
          onPendingChange={invitationPending} onInvited={invited} onPermissionLost={invitationDenied} />
      </div>}
      {teamPage && <div className="team-filters" role="group" aria-label="Filtrar el equipo">
        <div className="site-search team-search"><Search size={16} aria-hidden="true" />
          <input ref={searchInput} aria-label="Buscar miembros" type="search" placeholder="Buscar por nombre o correo"
            value={query} onChange={e => setQuery(e.target.value)} />
          {query && <button type="button" className="icon-button" aria-label="Borrar búsqueda"
            onClick={() => { setQuery(''); searchInput.current?.focus(); }}><X size={14} aria-hidden="true" /></button>}
        </div>
        <div className="field team-field"><select aria-label="Filtrar por rol" value={roleFilter}
          onChange={e => setRoleFilter(e.target.value as Role | '')}>
          <option value="">Todos los roles</option><RoleOptions />
        </select></div>
        <div className="field team-field"><select aria-label="Filtrar por estado" value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as StatusFilter)}>
          <option value="all">Todos los estados</option><option value="member">Miembros</option><option value="pending">Invitaciones pendientes</option>
        </select></div>
      </div>}
      {canRead && notice && <p className={notice.error ? 'form-error' : 'account-success'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      {loadError && <div className="team-load-error"><p className="form-error" role="alert">{loadError}</p>
        <button type="button" className="button secondary" disabled={busy} onClick={() => {
          setResult({ directory });
          void load(true);
        }}>Reintentar</button>
      </div>}
      {loading && <SettingsLoading>Cargando miembros…</SettingsLoading>}
      {table}
    </div>
    {canRead && teamName && workspace?.workspace && open && <WorkspaceInviteDialog workspaceId={workspace.workspace} workspaceName={teamName}
      defaultRole={workspace.defaultInviteRole} onPendingChange={invitationPending}
      onClose={closeInvite} onInvited={invited} onPermissionLost={invitationDenied} />}
  </section>;
}
