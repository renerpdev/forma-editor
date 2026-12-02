import { ApiError, cloudUser } from './cloudClient';
import { useId, useImperativeHandle, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { ArrowLeft, Globe2, LayoutGrid, PanelsTopLeft, Settings2, Users } from 'lucide-react';
import { saveWorkspaceSettings, type AccountWorkspace, type WorkspaceSummary, type WorkspaceRole, type WorkspaceSettingsUpdate } from './accountStore';
import { UnsavedDraft, type NavigationGuard } from './accountRoutes';
export { Dashboard } from './SitesDashboard';
import { MembersSettings } from './MembersSettings';
import { RoleOptions, roleDetails } from './WorkspaceRoleSelect';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import { defaultInviteRole as initialInviteRole } from '../shared/roles';

const dateFormat = new Intl.DateTimeFormat('es', { dateStyle: 'medium' });
function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : dateFormat.format(date);
}

export function AccountColumns({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  return <div className="account-columns">
    <aside className="account-sidebar">{sidebar}</aside>
    <main id="account-content" className="account-content">{children}</main>
  </div>;
}

export function WorkspaceSidebar({ workspace, workspaces, selected, onSites, onWorkspaces, onSettings, onTeam, onSelect, onCreate }: {
  workspace?: WorkspaceSummary;
  selected?: 'sites' | 'team' | 'workspace';
  workspaces: WorkspaceSummary[];
  onSites: () => void;
  onWorkspaces: () => void;
  onSettings: () => void;
  onTeam: () => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
}) {
  const signedIn = Boolean(cloudUser());
  return <>
    {signedIn ? <WorkspaceSwitcher workspace={workspace} workspaces={workspaces} onSelect={onSelect}
      onManage={onWorkspaces} onCreate={onCreate} /> :
      <div className="workspace-identity"><PanelsTopLeft size={18} aria-hidden="true" /><strong>{workspace?.name}</strong></div>}
    {workspace && <nav className="account-nav workspace-nav" aria-label="Espacio de trabajo">
      <button type="button" aria-current={selected === 'sites' ? 'page' : undefined} onClick={onSites}><LayoutGrid size={16} />Sitios</button>
      {signedIn && workspace.role === 'admin' && <button type="button" aria-current={selected === 'team' ? 'page' : undefined} onClick={onTeam}>
        <Users size={16} />Mi equipo
      </button>}
      <button type="button" aria-current={selected === 'workspace' ? 'page' : undefined} onClick={onSettings}><Settings2 size={16} />Ajustes del espacio</button>
    </nav>}
  </>;
}

export function WorkspaceSettings({ workspace, workspaceId, navRef, onSave, onDirectory, onRefresh }: {
  workspace?: AccountWorkspace;
  workspaceId?: string;
  navRef: Ref<NavigationGuard>;
  onSave: (updated: AccountWorkspace) => void;
  onRefresh: () => void;
  onDirectory?: () => void;
}) {
  const [draft, setDraft] = useState<WorkspaceSettingsUpdate>({});
  const inviteRoleId = useId();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const signedIn = Boolean(cloudUser());
  const loading = !workspace;
  const canManage = !!workspace && (!signedIn || workspace.role === 'admin');
  const name = workspace ? draft.name ?? workspace.name : '';
  const description = workspace ? draft.description ?? workspace.description ?? '' : '';
  const savedRole = workspace?.defaultInviteRole ?? initialInviteRole;
  const defaultInviteRole = draft.defaultInviteRole ?? savedRole;
  const changes: WorkspaceSettingsUpdate = {};
  if (workspace && name.trim() !== workspace.name) changes.name = name.trim();
  if (description.trim() !== (workspace?.description ?? '')) changes.description = description.trim();
  if (defaultInviteRole !== savedRole) changes.defaultInviteRole = defaultInviteRole;
  const dirty = canManage && Object.keys(changes).length > 0;

  useImperativeHandle(navRef, () => ({
    async beforeLeave(discardDraft) {
      if (saving) throw new Error('Espera a que se guarden los ajustes.');
      if (dirty && !discardDraft) throw new UnsavedDraft();
    },
  }), [dirty, saving]);

  function change(patch: WorkspaceSettingsUpdate) {
    setDraft(current => ({ ...current, ...patch }));
    setMessage('');
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || saving || !name.trim() || !dirty) return;
    setSaving(true); setMessage(''); setError('');
    try {
      onSave(await saveWorkspaceSettings(workspace.id, changes));
      setDraft({});
      setMessage('Ajustes guardados.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo actualizar el espacio.');
      if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) onRefresh();
    }
    finally { setSaving(false); }
  }
  return <section className="account-settings" aria-labelledby="workspace-settings-title">
    {onDirectory && <button type="button" className="workspace-directory-back" onClick={onDirectory}>
      <ArrowLeft size={15} aria-hidden="true" />Volver a Espacios
    </button>}
    <header className="account-heading"><div><h1 id="workspace-settings-title">Ajustes del espacio</h1>
      <p>{workspace ? workspace.name : <SettingsSkeleton width="19ch" />}</p></div></header>
    {loading && <SettingsLoading>Cargando los ajustes del espacio…</SettingsLoading>}
    {(loading || canManage) && <form className="account-settings-panel" onSubmit={save}>
      <div className="account-panel-heading"><div className="account-panel-title"><Settings2 size={18} /><h2>General</h2></div>
        <button type="submit" className="button primary" disabled={!dirty || !name.trim() || saving}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
      </div>
      <div className="account-panel-body">
        <label className="field account-field"><span className="field-label">Nombre del espacio de trabajo</span>
          <input value={name} maxLength={160} required disabled={loading || saving} onChange={event => change({ name: event.target.value })} /></label>
        <label className="field account-field"><span className="field-label">Descripción del espacio</span>
          <textarea rows={2} maxLength={300} value={description} disabled={loading || saving}
            onChange={event => change({ description: event.target.value })} /></label>
        {signedIn && <div className="field account-field"><label htmlFor={inviteRoleId} className="field-label">Rol inicial de las invitaciones</label>
          <select id={inviteRoleId} aria-describedby={inviteRoleId + '-help'} value={loading ? '' : defaultInviteRole} disabled={loading || saving}
            onChange={event => change({ defaultInviteRole: event.target.value as WorkspaceRole })}>
            {loading ? <option value="">Cargando…</option> : <RoleOptions />}
          </select>
          <small id={inviteRoleId + '-help'}>Puedes elegir otro rol al invitar a cada persona.</small>
        </div>}
        {!loading && error && <p className="form-error" role="alert">{error}</p>}
        {!loading && message && <p className="account-success" role="status">{message}</p>}
      </div>
    </form>}
    {signedIn && (loading || canManage) && <MembersSettings workspace={workspace?.id ?? workspaceId} enabled={canManage}
      defaultInviteRole={savedRole} onRefreshWorkspace={onRefresh} />}
    <section className="account-settings-panel">
      <div className="account-panel-heading"><div className="account-panel-title"><Globe2 size={18} /><h2>Resumen</h2></div></div>
      <dl className="account-summary" aria-busy={loading || undefined}>
        {!canManage && workspace?.description && <div><dt>Descripción</dt><dd>{workspace.description}</dd></div>}
        <div><dt>Tu rol</dt><dd>{workspace ? roleDetails[workspace.role]?.name ?? roleDetails.admin.name : <SettingsSkeleton width="12ch" />}</dd></div>
        <div><dt>Sitios del espacio</dt><dd>{workspace ? workspace.siteCount ?? workspace.sites.filter(site => !site.shared).length : <SettingsSkeleton width="3ch" />}</dd></div>
        {(loading && signedIn || workspace?.memberCount !== undefined) && <div><dt>Miembros</dt><dd>{workspace ? workspace.memberCount : <SettingsSkeleton width="3ch" />}</dd></div>}
        <div><dt>Fecha de creación</dt><dd>{workspace ? displayDate(workspace.createdAt) : <SettingsSkeleton width="13ch" />}</dd></div>
      </dl>
    </section>
  </section>;
}
