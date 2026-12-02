import { useId, useRef, useState, type FormEvent } from 'react';
import { Archive, ArchiveRestore, Check, Ellipsis, Plus, Settings } from 'lucide-react';
import type { WorkspaceSummary } from './accountStore';
import { ActionItem, DashboardPopover } from './DashboardPopover';
import { Modal } from './Dialogs';
import { roleDetails } from './WorkspaceRoleSelect';

type CreateWorkspace = (name: string, requestId: string) => Promise<void>;

export function CreateWorkspaceDialog({ onCreate, onClose }: { onCreate: CreateWorkspace; onClose: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const input = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await onCreate(name.trim(), requestId);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear el espacio.');
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="Crear espacio de trabajo" className="workspace-create-modal" initialFocus={input} onClose={() => { if (!busy) onClose(); }}>
    <form onSubmit={submit}>
      <div className="modal-body form-grid">
        <label className="field"><span className="field-label">Nombre del espacio</span>
          <input ref={input} required maxLength={160} value={name} disabled={busy} onChange={event => setName(event.target.value)} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancelar</button>
        <button className="button primary" disabled={busy || !name.trim()}>{busy ? 'Creando…' : 'Crear espacio'}</button>
      </div>
    </form>
  </Modal>;
}

interface Props {
  activeId?: string;
  workspaces: WorkspaceSummary[];
  onOpen: (id: string) => void;
  onSettings: (id: string) => void;
  onCreate?: () => void;
  onArchiveChange?: (id: string, archived: boolean) => Promise<void>;
}

export function WorkspaceDirectory({ activeId, workspaces, onOpen, onSettings, onCreate, onArchiveChange }: Props) {
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [confirming, setConfirming] = useState<WorkspaceSummary>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const archivedCount = workspaces.filter(space => space.archivedAt).length;
  const archivedView = archivedCount > 0 && (showArchived || archivedCount === workspaces.length);
  const rows = workspaces.filter(space => Boolean(space.archivedAt) === archivedView);

  function cancelArchive() {
    setConfirming(undefined);
    setError('');
    requestAnimationFrame(() => (trigger.current?.isConnected ? trigger.current : heading.current)?.focus({ preventScroll: true }));
  }

  async function changeArchive(space: WorkspaceSummary, archived: boolean) {
    if (!onArchiveChange || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await onArchiveChange(space.id, archived);
      setConfirming(undefined);
      setNotice('Se ' + (archived ? 'archivó' : 'restauró') + ' «' + space.name + '».');
      requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message :
        'No se pudo actualizar el espacio. Revisa tu conexión e inténtalo de nuevo.');
    } finally { setBusy(false); }
  }

  return <section className="workspace-directory" aria-labelledby={title}>
    <header className="account-heading">
      <div><h1 id={title} ref={heading} tabIndex={-1}>Espacios</h1></div>
      <div className="workspace-directory-actions">
        {archivedCount > 0 && <select aria-label="Estado de los espacios" value={archivedView ? 'archived' : 'active'}
          onChange={event => { setShowArchived(event.target.value === 'archived'); setNotice(''); setError(''); }}>
          <option value="active" disabled={archivedCount === workspaces.length}>Activos</option>
          <option value="archived">Archivados ({archivedCount})</option>
        </select>}
        {onCreate && <button type="button" className="button primary" onClick={onCreate}>
          <Plus size={16} aria-hidden="true" />Crear espacio
        </button>}
      </div>
    </header>
    {notice && <p className="workspace-directory-notice" role="status">{notice}</p>}
    {error && !confirming && <p className="workspace-directory-notice form-error" role="alert">{error}</p>}
    <div className="workspace-table-frame">
      <table className="workspace-table" aria-labelledby={title}>
        <thead><tr>
          <th scope="col">Nombre</th>
          <th scope="col" className="workspace-count">Sitios</th>
          <th scope="col" className="workspace-count">Miembros</th>
          <th scope="col" className="workspace-role">Tu rol</th>
          <th scope="col" className="workspace-action">Acciones</th>
        </tr></thead>
        <tbody>{rows.map(space => {
          const active = space.id === activeId;
          const action = 'Acciones de ' + space.name;
          return <tr key={space.id}>
            <th scope="row">
              <div className="workspace-name-line">
                {archivedView ? <span className="workspace-name">{space.name}</span> :
                  <button type="button" className="workspace-name" aria-label={'Abrir sitios de ' + space.name}
                    onClick={() => onOpen(space.id)}>{space.name}</button>}
                {active && !archivedView && <span className="workspace-current"><Check size={13} aria-hidden="true" />En uso</span>}
              </div>
              {space.description && <span className="workspace-description">{space.description}</span>}
              <span className="workspace-compact-role">{roleDetails[space.role]?.name}</span>
              {space.siteCount !== undefined && space.memberCount !== undefined && <span className="workspace-compact-counts">
                {space.siteCount} {space.siteCount === 1 ? 'sitio' : 'sitios'} · {space.memberCount} {space.memberCount === 1 ? 'miembro' : 'miembros'}
              </span>}
            </th>
            <td className="workspace-count">{space.siteCount ?? '—'}</td>
            <td className="workspace-count">{space.memberCount ?? '—'}</td>
            <td className="workspace-role">{roleDetails[space.role]?.name}</td>
            <td className="workspace-action">
              <DashboardPopover role="menu" triggerLabel={action} panelLabel={action} width={184} alignEnd
                triggerClass="icon-button workspace-row-actions" panelClass="sites-menu" trigger={<Ellipsis size={18} aria-hidden="true" />}>
                {dismiss => <>
                  <ActionItem icon={<Settings aria-hidden="true" />} onClick={() => { dismiss(); onSettings(space.id); }}>Ver ajustes</ActionItem>
                  <ActionItem icon={archivedView ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
                    danger={!archivedView} disabled={space.role !== 'admin' || !onArchiveChange || busy} onClick={() => {
                      dismiss();
                      if (archivedView) void changeArchive(space, false);
                      else {
                        trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                        setError(''); setNotice(''); setConfirming(space);
                      }
                    }}>{archivedView ? 'Restaurar espacio' : 'Archivar espacio'}</ActionItem>
                </>}
              </DashboardPopover>
            </td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {confirming && <Modal title="Archivar espacio" className="workspace-archive-modal" initialFocus={cancel} closeDisabled={busy}
      onClose={cancelArchive}>
      <div className="modal-body">
        <p>«{confirming.name}» se ocultará del selector para todo el equipo. Sus sitios seguirán disponibles y podrás restaurar el espacio desde Archivados.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="modal-actions">
        <button ref={cancel} type="button" className="button secondary" disabled={busy} onClick={cancelArchive}>Cancelar</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => void changeArchive(confirming, true)}>
          <Archive size={15} aria-hidden="true" />{busy ? 'Archivando…' : 'Archivar espacio'}
        </button>
      </div>
    </Modal>}
  </section>;
}
