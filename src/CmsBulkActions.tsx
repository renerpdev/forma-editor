import { useRef, useState } from 'react';
import { Archive, ArchiveRestore, ChevronDown, Download, FilePenLine, Globe, GlobeLock, ListPlus, Send, Trash2, Undo2 } from 'lucide-react';
import type { CmsRecordRow } from '../shared/cmsPublishing';
import { CmsCsvExportDialog } from './CmsCsvTools';
import { controlTip } from './controlTip';
import { ActionItem, DashboardPopover } from './DashboardPopover';
import { prepareIndexingChange } from './cmsBulkEdits';
import type { Collection, Entry, Project } from './model';
import './cmsBulkActions.css';

type Action = 'queue' | 'dequeue' | 'publish' | 'unpublish' | 'archive' | 'unarchive' | 'delete';
interface Props {
  rows: CmsRecordRow[];
  project: Project;
  collection: Collection;
  onEntries: (collectionId: string, change: (entries: Entry[]) => void) => void | Promise<void>;
  canPublish: boolean;
  canManageRecords: boolean;
  ready: boolean;
  busy: boolean;
  destination: string;
  onAction: (action: Action, rows: CmsRecordRow[]) => void;
  onCancel: () => void;
  onChanged: (message: string) => void;
}

export function CmsBulkActions({ rows, collection, project, onEntries, canPublish, canManageRecords, ready, busy,
  destination, onAction, onChanged, onCancel }: Props) {
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  const ids = new Set(rows.map(row => row.id));
  const local = collection.entries.filter(entry => ids.has(entry.id));
  const editable = ids.size > 0 && local.length === ids.size && rows.every(row => !row.removed);
  const pending = busy || saving;
  const publishable = rows.filter(row => !row.archived);
  const queued = rows.filter(row => row.queued), unqueued = publishable.filter(row => !row.queued);
  const published = rows.filter(row => row.publishedAt !== null);
  const present = rows.filter(row => !row.removed);
  const active = present.filter(row => !row.archived), archived = present.filter(row => row.archived);
  const noIndex = local.filter(entry => entry.noIndex).length, indexable = local.length - noIndex;
  const waiting = pending ? 'Espera a que termine la operación en curso.' : '';
  const destinationHint = waiting || (!destination ? 'Configura un dominio de publicación en Ajustes del sitio.'
    : !ready ? 'Conéctate y espera a que se carguen los registros del destino.' : '');
  const draftHint = editable ? '' : 'Selecciona registros que estén en el borrador de la colección.';
  function managementHint(targets: CmsRecordRow[]) {
    if (waiting) return waiting;
    if (!canManageRecords) return 'Conéctate y espera a que se actualice la lista.';
    if (!targets.length || targets.some(row => row.removed)) return 'Selecciona registros que estén en el borrador de la colección.';
    if (!canPublish && targets.some(row => row.requiresPublisher || row.queued || row.publishedAt !== null))
      return 'Necesitas permisos de publicación para cambiar registros con actividad de publicación.';
    return '';
  }
  const deletionBlocked = managementHint(rows), archiveBlocked = managementHint(active), restoreBlocked = managementHint(archived);

  async function setIndexing(disable: boolean) {
    if (pending || lock.current || !editable) return;
    lock.current = true; setSaving(true); setError('');
    try {
      const current = project.collections.find(item => item.id === collection.id);
      if (!current) throw new Error('La colección ya no está disponible.');
      const update = prepareIndexingChange(current, ids, disable);
      let applied = false;
      await onEntries(current.id, entries => { update(entries); applied = true; });
      if (!applied) throw new Error('La colección ya no está disponible.');
      onChanged(disable ? 'Se desactivó la indexación para la selección.' : 'Se activó la indexación para la selección.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo actualizar la selección.'); }
    finally { lock.current = false; setSaving(false); }
  }

  const cancel = <button type="button" className="button secondary" aria-label="Cancelar selección" disabled={pending}
    {...controlTip(waiting || 'Limpia la selección y vuelve a las herramientas de la colección.')} onClick={onCancel}>Cancelar</button>;
  if (!rows.length) return <div className="cms-bulk-actions" role="group" aria-label="Acciones de selección">{cancel}</div>;

  return <div className="cms-bulk-actions" role="group" aria-label="Acciones de selección">
    <strong aria-live="polite">{rows.length.toLocaleString('es-UY')} {rows.length === 1 ? 'seleccionado' : 'seleccionados'}</strong>
    <button type="button" className="button secondary" aria-label="Exportar CSV" disabled={pending || !editable}
      {...controlTip(waiting || draftHint || 'Descarga los campos de los registros seleccionados en un CSV.')} onClick={() => setExporting(true)}>
      <Download size={14} />Exportar</button>
    <button type="button" className="button secondary" aria-label="Eliminar registros" disabled={!!deletionBlocked}
      {...controlTip(deletionBlocked || 'Elimina definitivamente los registros seleccionados y retíralos de todos sus dominios activos.')}
      onClick={() => onAction('delete', rows)}><Trash2 size={14} />Eliminar</button>
    <DashboardPopover role="menu" triggerLabel="Actualizar registros" trigger={<><span>Actualizar registros</span><ChevronDown size={13} /></>}
      description="Elige una acción de estado, publicación o indexación para los registros seleccionados."
      panelLabel="Actualizar registros" triggerClass="button primary" panelClass="sites-menu cms-bulk-menu" alignEnd width={224}>
      {dismiss => {
        const perform = (action: Action, selected: CmsRecordRow[]) => { dismiss(); onAction(action, selected); };
        const indexing = (disable: boolean) => { dismiss(); void setIndexing(disable); };
        return <>
          {canPublish && <>
            <ActionItem icon={<ListPlus />} disabled={pending || !ready || !unqueued.length} description={destinationHint || (!unqueued.length ?
              'Selecciona registros activos que todavía no estén en la cola.' : 'Incluye los registros activos en la próxima publicación de ' + destination + '.')}
              onClick={() => perform('queue', unqueued)}>Agregar a la cola</ActionItem>
            <ActionItem icon={<Send />} disabled={pending || !ready || !publishable.length} description={destinationHint || (!publishable.length ?
              'Desarchiva los registros antes de publicarlos.' : 'Publica ahora los registros seleccionados en ' + destination + '.')}
              onClick={() => perform('publish', publishable)}>Publicar ahora</ActionItem>
            <ActionItem icon={<FilePenLine />} disabled={pending || !ready || !queued.length} description={destinationHint || (!queued.length ?
              'Selecciona registros en cola para volver a borrador.' : 'Quita los registros de la próxima publicación de ' + destination + ' y conserva su versión visible.')}
              onClick={() => perform('dequeue', queued)}>Guardar como borrador</ActionItem>
            <div role="separator" />
            <ActionItem icon={<Undo2 />} disabled={pending || !ready || !published.length} description={destinationHint || (!published.length ?
              'Selecciona registros publicados en este destino.' : 'Retira los registros de ' + destination + ' y conserva sus borradores en el CMS.')}
              onClick={() => perform('unpublish', published)}>Retirar publicación</ActionItem>
          </>}
          {(active.length > 0 || !archived.length) && <ActionItem icon={<Archive />} disabled={!!archiveBlocked}
            description={archiveBlocked || 'Archiva los registros y retíralos de todos los dominios activos donde estén publicados.'}
            onClick={() => perform('archive', active)}>Archivar</ActionItem>}
          {archived.length > 0 && <ActionItem icon={<ArchiveRestore />} disabled={!!restoreBlocked}
            description={restoreBlocked || 'Restaura los registros y agrégalos a la cola de los dominios donde estaban publicados al archivarlos.'}
            onClick={() => perform('unarchive', archived)}>Desarchivar</ActionItem>}
          <div role="separator" />
          <ActionItem icon={<Globe />} disabled={pending || !editable || !noIndex} description={waiting || draftHint || (!noIndex ?
            'La selección ya permite la indexación.' : 'Permite que los buscadores indexen estas páginas en su próxima publicación.')} onClick={() => indexing(false)}>
            Activar la indexación <small>({noIndex})</small></ActionItem>
          <ActionItem icon={<GlobeLock />} disabled={pending || !editable || !indexable} description={waiting || draftHint || (!indexable ?
            'La selección ya tiene la indexación desactivada.' : 'Pide a los buscadores que omitan estas páginas en su próxima publicación.')} onClick={() => indexing(true)}>
            Desactivar la indexación <small>({indexable})</small></ActionItem>
          {canPublish && !destination && <p className="cms-menu-note">Configura un dominio en Ajustes del sitio para publicar.</p>}
        </>;
      }}
    </DashboardPopover>
    {cancel}
    {!editable && <span className="cms-bulk-note">Para exportar o editar, selecciona registros que estén en el borrador.</span>}
    {error && <span className="cms-bulk-note form-error" role="alert">{error}</span>}
    {exporting && <CmsCsvExportDialog collection={collection} selectedIds={ids} selectionOnly onClose={() => setExporting(false)} />}
  </div>;
}
