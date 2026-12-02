import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AccountWorkspace, WorkspaceSummary } from './accountStore';
import { Modal } from './Dialogs';
import type { ActionValues, SiteAction } from './siteOrganizationClient';

const titles = {
  'new-site': 'Crear sitio', 'new-folder': 'Crear carpeta', 'rename-folder': 'Renombrar carpeta', 'delete-folder': 'Eliminar carpeta',
  move: 'Mover a carpeta', duplicate: 'Duplicar sitio', archive: 'Archivar sitio', restore: 'Restaurar sitio',
  transfer: 'Transferir sitio', delete: 'Eliminar sitio',
};

export function SiteActionDialog({ action, workspace, targets, folderName, onClose, onConfirm }: {
  action: SiteAction;
  workspace: AccountWorkspace;
  targets: WorkspaceSummary[];
  folderName?: string;
  onClose: () => void;
  onConfirm: (values: ActionValues, signal: AbortSignal) => Promise<void>;
}) {
  const site = 'site' in action ? action.site : undefined;
  const folder = 'folder' in action ? action.folder : undefined;
  const [name, setName] = useState(action.kind === 'duplicate' ? action.site.name.slice(0, 152) + ' (copia)' : action.kind === 'rename-folder' ? action.folder.name : '');
  const [target, setTarget] = useState(action.kind === 'move' ? action.site.folderId ?? '' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const choice = useRef<HTMLSelectElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const transferIds = useRef(new Map<string, string>());
  useEffect(() => () => request.current?.abort(), []);
  const named = ['new-site', 'new-folder', 'rename-folder', 'duplicate'].includes(action.kind);
  const isSelection = action.kind === 'move' || action.kind === 'transfer';
  const destructive = action.kind === 'delete' || action.kind === 'delete-folder';
  const valid = (!named || !!name.trim()) && (action.kind !== 'rename-folder' || name.trim() !== folder!.name) &&
    (action.kind !== 'move' || target !== (site!.folderId ?? '')) && (action.kind !== 'transfer' || !!target);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    let requestId: string | undefined;
    if (action.kind === 'transfer') {
      requestId = transferIds.current.get(target) ?? crypto.randomUUID();
      transferIds.current.set(target, requestId);
    }
    try { await onConfirm({ name: name.trim(), target, requestId }, controller.signal); }
    catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError ? 'Comprueba tu conexión e inténtalo de nuevo.' :
        cause instanceof Error ? cause.message : 'No se pudo completar la acción.');
    } finally {
      if (!controller.signal.aborted) { request.current = null; setBusy(false); }
    }
  }
  const actionLabel = action.kind === 'move' ? 'Mover sitio' : action.kind === 'delete' ? 'Eliminar sitio y publicaciones' : titles[action.kind];
  return <Modal title={titles[action.kind]} className="site-action-modal" initialFocus={named ? input : isSelection ? choice : cancel}
    onClose={() => { if (!busy) onClose(); }}>
    <form onSubmit={submit}>
      <div className="modal-body form-grid">
        {named && <label className="field"><span className="field-label">
          {action.kind === 'new-site' ? 'Nombre del sitio' : action.kind === 'duplicate' ? 'Nombre de la copia' : 'Nombre de la carpeta'}</span>
          <input ref={input} value={name} required maxLength={160} disabled={busy} onChange={e => setName(e.target.value)} />
        </label>}
        {action.kind === 'new-site' && <p className="muted-note">El sitio se guardará en {folderName ? workspace.name + ' / ' + folderName : workspace.name}.</p>}
        {action.kind === 'new-folder' && folderName && <p className="muted-note">La carpeta se guardará en la raíz de {workspace.name}.</p>}
        {action.kind === 'duplicate' && <p className="muted-note">Se creará una copia editable de <strong>{site!.name}</strong> en el mismo espacio y carpeta.</p>}
        {action.kind === 'move' && <label className="field"><span className="field-label">Carpeta de destino para {site!.name}</span>
          <select ref={choice} value={target} disabled={busy} onChange={e => setTarget(e.target.value)}>
            <option value="">Raíz del espacio</option>
            {(workspace.folders ?? []).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>}
        {action.kind === 'transfer' && <>
          <label className="field"><span className="field-label">Espacio de destino</span>
            <select ref={choice} value={target} disabled={busy} required onChange={e => setTarget(e.target.value)}>
              <option value="" disabled>Elige un espacio</option>
              {targets.map(space => <option key={space.id} value={space.id}>{space.name}</option>)}
            </select>
          </label>
          <p><strong>{site!.name}</strong> se moverá a la raíz del espacio de destino con sus publicaciones. El sitio heredará los permisos del nuevo equipo y se retirarán los accesos e invitaciones individuales.</p>
        </>}
        {action.kind === 'archive' && <p><strong>{site!.name}</strong> pasará a Archivados. Podrás restaurarlo desde esa vista.</p>}
        {action.kind === 'restore' && <p><strong>{site!.name}</strong> volverá a aparecer entre los sitios activos.</p>}
        {action.kind === 'delete-folder' && <p>Se eliminará la carpeta <strong>{folder!.name}</strong>. Sus sitios pasarán a la raíz de {workspace.name}.</p>}
        {action.kind === 'delete' && <>
          <p>Se eliminarán <strong>{site!.name}</strong>, su contenido y todas sus publicaciones. Si retirar una publicación lleva más tiempo, Forma continuará la eliminación en segundo plano.</p>
          <p>Esta acción es permanente.</p>
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" ref={cancel} disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" className={'button ' + (destructive ? 'site-delete-confirm' : 'primary')} disabled={busy || !valid}>
          {busy ? 'Procesando…' : actionLabel}
        </button>
      </div>
    </form>
  </Modal>;
}
