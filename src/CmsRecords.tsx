import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Ellipsis, FileText,
  ListMinus, ListPlus, PanelsTopLeft, RefreshCw, Send, Settings, SquareCheck, Undo2, X,
} from 'lucide-react';
import {
  cmsSelectionLimit, type CmsRecordDirection, type CmsRecordRow, type CmsRecordSort, type CmsRecordsQuery,
} from '../shared/cmsPublishing';
import type { Environment } from '../shared/publishTypes';
import { CmsCsvTools } from './CmsCsvTools';
import { CmsBulkActions } from './CmsBulkActions';
import { useCmsPublication } from './cmsPublicationClient';
import { ActionItem, DashboardPopover } from './DashboardPopover';
import { Modal } from './Dialogs';
import type { Collection, Entry, Page, Project } from './model';
import { CmsDestination, CmsSearch, countRecords, recordStatusText } from './CmsRecordStatus';
import { CmsRecordsFilter, defaultFilters, type RecordFilters } from './CmsRecordsFilter';
import { controlTip } from './controlTip';
import { CmsNewRecord } from './CmsNewRecord';
import { environmentLabel, publicationTargetLabel } from './publishing';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import './cmsRecords.css';

type RecordAction = 'queue' | 'dequeue' | 'publish' | 'unpublish' | 'archive' | 'unarchive' | 'delete';
type ConfirmedAction = Exclude<RecordAction, 'queue' | 'dequeue'>;
const actionCopy: Record<ConfirmedAction, { title: string; confirm: string; prompt: string }> = {
  publish: { title: 'Publicar ahora', confirm: 'Confirmar publicación', prompt: '¿Publicar ' },
  unpublish: { title: 'Retirar publicación', confirm: 'Confirmar retirada', prompt: '¿Retirar ' },
  archive: { title: 'Archivar registros', confirm: 'Confirmar archivo', prompt: '¿Archivar ' },
  unarchive: { title: 'Desarchivar registros', confirm: 'Confirmar desarchivo', prompt: '¿Desarchivar ' },
  delete: { title: 'Eliminar registros', confirm: 'Confirmar eliminación', prompt: '¿Eliminar definitivamente ' },
};
const isGlobalAction = (action: RecordAction) => action === 'delete' || action === 'archive' || action === 'unarchive';
type Query = Required<Pick<CmsRecordsQuery, 'search' | 'sort' | 'direction' | 'page' | 'pageSize'>> & RecordFilters;
interface Props {
  project: Project;
  collection: Collection;
  siteId: string;
  visible: boolean;
  template?: Page;
  canPublish: boolean;
  readOnly?: boolean;
  environment: Environment;
  onEnvironment: (next: Environment) => void;
  beforeCmsAction?: () => Promise<void>;
  onSettings?: () => void;
  onRecord: (id?: string) => void;
  onNewWithAi?: () => void;
  aiAvailable?: boolean;
  onDesignPage?: (pageId: string, slug: string) => void;
  onEntries: (collectionId: string, change: (entries: Entry[]) => void) => void | Promise<void>;
}

export const initialCmsRecordsQuery: Query = {
  ...defaultFilters, search: '', sort: 'createdAt', direction: 'desc', page: 1, pageSize: 50,
};
const columns: { key: CmsRecordSort; label: string; className: string }[] = [
  { key: 'name', label: 'Nombre', className: 'name' },
  { key: 'publishedAt', label: 'Publicado', className: 'date' },
  { key: 'status', label: 'Estado', className: 'status' },
  { key: 'createdAt', label: 'Creado', className: 'date' },
  { key: 'modifiedAt', label: 'Modificado', className: 'date' },
];
const dateFormat = new Intl.DateTimeFormat('es-UY', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fullDate = new Intl.DateTimeFormat('es-UY', { dateStyle: 'full', timeStyle: 'long' });
const numberFormat = new Intl.NumberFormat('es-UY');

function RecordTableSkeleton({ selecting }: { selecting: boolean }) {
  return <tbody className="cms-table-skeleton" aria-hidden="true">
    {['22ch', '16ch', '24ch', '19ch', '21ch', '14ch'].map(nameWidth => <tr key={nameWidth}>
      {selecting && <td className="cms-check-cell"><SettingsSkeleton width="14px" height="14px" /></td>}
      {columns.map(column => <td key={column.key}>
        <SettingsSkeleton width={column.key === 'name' ? nameWidth : column.key === 'status' ? '8ch' : '13ch'} height="10px" />
      </td>)}
    </tr>)}
  </tbody>;
}

function RecordDate({ at, published = false }: { at: number | null; published?: boolean }) {
  if (at === null || !Number.isFinite(new Date(at).getTime()))
    return <span className="cms-no-date"><span aria-hidden="true">—</span><span className="sr-only">Sin fecha disponible</span></span>;
  return <span className="cms-record-date">
    {published && <span className="cms-live-dot" aria-hidden="true" />}
    <time dateTime={new Date(at).toISOString()} {...controlTip(fullDate.format(at))}>{dateFormat.format(at)}</time>
  </span>;
}

function RowMenu({ row, canPublish, ready, unavailable, onAction, onDesign }: {
  row: CmsRecordRow; canPublish: boolean; ready: boolean; unavailable: string;
  onAction: (action: RecordAction) => void; onDesign?: () => void;
}) {
  if (!canPublish && !onDesign) return null;
  return <DashboardPopover role="menu" trigger={<Ellipsis size={15} />} triggerLabel={'Acciones de ' + row.name}
    description={'Ver las acciones disponibles para «' + row.name + '».'}
    triggerClass="icon-button cms-row-more" panelClass="sites-menu cms-record-menu" panelLabel={'Acciones de ' + row.name} alignEnd width={219}>
    {dismiss => <>
      {onDesign && <ActionItem icon={<PanelsTopLeft />} description="Abre la página de este registro en el editor de diseño."
        onClick={() => { dismiss(); onDesign(); }}>Abrir en Diseño</ActionItem>}
      {canPublish && <>
        {onDesign && <div role="separator" />}
        <ActionItem icon={<Send />} disabled={!ready || row.archived}
          description={unavailable || (row.archived ? 'Desarchiva el registro para publicarlo.' : 'Publica únicamente este registro en el destino seleccionado.')}
          onClick={() => { dismiss(); onAction('publish'); }}>Publicar ahora</ActionItem>
        {row.queued
          ? <ActionItem icon={<ListMinus />} disabled={!ready} description={unavailable || 'Excluye el registro de la próxima publicación en este destino.'}
            onClick={() => { dismiss(); onAction('dequeue'); }}>Quitar de la cola</ActionItem>
          : <ActionItem icon={<ListPlus />} disabled={!ready || row.archived}
            description={unavailable || (row.archived ? 'Desarchiva el registro para agregarlo a la cola.' : 'Incluye su última versión guardada en la próxima publicación de este destino.')}
            onClick={() => { dismiss(); onAction('queue'); }}>Agregar a la cola</ActionItem>}
        {row.publishedAt !== null && <ActionItem icon={<Undo2 />} disabled={!ready} description={unavailable || 'Retira el registro de este dominio y conserva su borrador en el CMS.'}
          onClick={() => { dismiss(); onAction('unpublish'); }}>Retirar publicación</ActionItem>}
        {unavailable && <p className="cms-menu-note">{unavailable}</p>}
      </>}
    </>}
  </DashboardPopover>;
}

export function CmsRecords({ siteId, visible, project, collection, template, canPublish, readOnly = false, beforeCmsAction, environment, onEnvironment,
  onRecord, onNewWithAi, aiAvailable, onSettings, onDesignPage, onEntries }: Props) {
  const [query, setQuery] = useState<Query>(initialCmsRecordsQuery);
  const { page, domains, busy, loading, error, localOnly, refresh, act } = useCmsPublication(siteId, collection, { ...query, environment }, beforeCmsAction, visible);
  const domain = domains[environment];
  const destinationLabel = publicationTargetLabel(domain);
  const { status, indexing, publishedWithin, createdWithin, modifiedWithin } = query;
  const filters = { status, indexing, publishedWithin, createdWithin, modifiedWithin };
  const scope = JSON.stringify([siteId, collection.id, environment, domain, query.search, filters]);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Map<string, CmsRecordRow>>(() => new Map());
  const [feedback, setFeedback] = useState<{ scope: string; error?: boolean; message: string }>();
  const [confirmation, setConfirmation] = useState<{ scope: string; action: ConfirmedAction; rows: CmsRecordRow[] }>();
  const actionLock = useRef(false);
  const cancelPublish = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState(false);
  const localIds = useMemo(() => new Set(collection.entries.map(entry => entry.id)), [collection.entries]);
  const rows = page?.items ?? [];
  const loadingRows = loading && !page;
  const pageCount = Math.max(1, Math.ceil((page?.total ?? 0) / query.pageSize));
  const selected = [...picked.values()];
  const onPage = rows.filter(row => picked.has(row.id)).length;
  const isBusy = busy || sending;
  const unavailable = localOnly ? 'Conéctate para publicar o modificar la cola.'
    : !domain ? 'Configura un dominio en Ajustes del sitio → Publicación.' : '';
  const canManageRecords = !readOnly && visible && !!page && !localOnly && !isBusy && !loading && !error;
  const ready = canManageRecords && canPublish && !!domain;
  const canAct = (action: RecordAction) => isGlobalAction(action) ? canManageRecords : ready;
  const modal = visible && confirmation?.scope === scope ? confirmation : undefined;

  useEffect(() => {
    setPicked(new Map());
    setConfirmation(undefined);
    setFeedback(undefined);
  }, [scope, visible]);

  useEffect(() => {
    if (page && !loading && query.page > pageCount) setQuery(previous => ({ ...previous, page: pageCount }));
  }, [page, loading, query.page, pageCount]);
  useEffect(() => {
    if (error && !localOnly && !page) { setPicked(new Map()); setConfirmation(undefined); setSelecting(false); }
  }, [error, localOnly, page]);

  function updateView(next: Partial<Query>) {
    setQuery(previous => ({ ...previous, page: 1, ...next }));
  }
  function sortBy(key: CmsRecordSort) {
    const direction: CmsRecordDirection = query.sort === key && query.direction === 'asc' ? 'desc' : 'asc';
    updateView({ sort: key, direction });
  }
  function toggleRows(changes: CmsRecordRow[], checked: boolean) {
    const next = new Map(picked);
    for (const row of changes) {
      if (checked) next.set(row.id, row);
      else next.delete(row.id);
    }
    if (next.size > cmsSelectionLimit) {
      setFeedback({ scope, error: true, message: 'Puedes seleccionar hasta ' + numberFormat.format(cmsSelectionLimit) + ' registros por vez.' });
      return;
    }
    setFeedback(undefined);
    setPicked(next);
  }
  async function perform(action: RecordAction, records: CmsRecordRow[]) {
    if (!canAct(action) || actionLock.current || !records.length) return;
    actionLock.current = true;
    setSending(true);
    setFeedback(undefined);
    try {
      await act(action, records);
      const count = countRecords(records.length);
      const messages: Record<RecordAction, string> = {
        archive: 'Se archivó la selección.', unarchive: 'Se desarchivó la selección.', delete: 'Se eliminó la selección.',
        publish: 'Publicación solicitada para ' + count + ' en ' + destinationLabel + '.',
        unpublish: 'Retirada solicitada para ' + count + ' en ' + destinationLabel + '.',
        queue: (records.length === 1 ? 'Se agregó ' : 'Se agregaron ') + count + ' a la cola de ' + destinationLabel + '.',
        dequeue: (records.length === 1 ? 'Se quitó ' : 'Se quitaron ') + count + ' de la cola de ' + destinationLabel + '.',
      };
      setFeedback({ scope, message: messages[action] });
      if (isGlobalAction(action)) {
        setPicked(new Map());
        return;
      }
      setPicked(previous => {
        const next = new Map(previous);
        for (const row of records) next.delete(row.id);
        return next;
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo completar la acción.';
      setFeedback({ scope, error: true, message });
      if (cause && typeof cause === 'object' && 'status' in cause && cause.status === 409) setPicked(new Map());
    } finally {
      setConfirmation(undefined);
      actionLock.current = false;
      setSending(false);
    }
  }
  function requestAction(action: RecordAction, records: CmsRecordRow[]) {
    if (!canAct(action) || !records.length) return;
    if (action === 'queue' || action === 'dequeue') void perform(action, records);
    else setConfirmation({ scope, action, rows: records });
  }
  const hasFilter = !!query.search || Object.values(filters).some(value => value !== 'all');
  return <section className="cms-document cms-records" aria-label={'Registros de ' + collection.name} hidden={!visible}>
    <header className="cms-records-toolbar">
      <div className="cms-records-title">
        <h2 data-control-tip={collection.name}>{collection.name}</h2>
        {visible && <CmsDestination domains={domains} environment={environment} busy={isBusy}
          onChange={next => { onEnvironment(next); updateView({}); }} />}
      </div>
      {selecting ? <CmsBulkActions rows={selected} project={project} collection={collection} onEntries={onEntries}
        canPublish={canPublish} ready={ready} canManageRecords={canManageRecords} busy={isBusy}
        destination={domain ? environmentLabel[environment] : ''} onAction={requestAction}
        onCancel={() => { setSelecting(false); setPicked(new Map()); }}
        onChanged={message => { setPicked(new Map()); setFeedback({ scope, message }); refresh(); }} />
        : <div className="cms-record-controls">
        <CmsSearch label="Buscar registros" placeholder="Buscar registros…" value={query.search} onChange={search => updateView({ search })} />
        <CmsRecordsFilter filters={filters} localOnly={localOnly} onApply={updateView} />
        <button type="button" className="button secondary" aria-label="Seleccionar registros"
          {...controlTip('Muestra casillas para exportar o actualizar varios registros.')}
          disabled={isBusy || readOnly} onClick={() => setSelecting(true)}><SquareCheck size={13} />Seleccionar</button>
        <CmsCsvTools project={project} collection={collection} onEntries={onEntries} readOnly={readOnly} />
        {onSettings && <button type="button" className="button secondary" aria-label="Ajustes de colección"
          {...controlTip('Edita los campos, los grupos y la ruta de esta colección.')} onClick={onSettings}><Settings size={13} />Ajustes</button>}
        <CmsNewRecord collection={collection.name} disabled={readOnly} onManual={() => onRecord()} onAi={onNewWithAi} aiAvailable={aiAvailable} />
      </div>}
    </header>

    {error && <div className="cms-record-notice error" role="alert"><span>{error}</span>
      <button type="button" className="button secondary" disabled={loading} {...controlTip('Vuelve a consultar el estado y los registros del sitio.')} onClick={refresh}><RefreshCw size={13} />Reintentar</button></div>}
    {localOnly && !error && <p className="cms-record-notice" role="status">Vista local. Conéctate para consultar el estado de publicación.</p>}
    {feedback?.scope === scope && <div className={'cms-record-notice' + (feedback.error ? ' error' : '')} role={feedback.error ? 'alert' : 'status'}>
      <span>{feedback.message}</span><button type="button" className="icon-button" aria-label="Cerrar aviso de registros" {...controlTip('Oculta el resultado de la operación.')}
        onClick={() => setFeedback(undefined)}><X size={14} /></button></div>}

    {loadingRows && <SettingsLoading>Cargando registros…</SettingsLoading>}
    <div className="cms-scroll cms-table-scroll" role="region" aria-label={'Tabla de registros de ' + collection.name} tabIndex={0} aria-busy={loading}>
      <table className="cms-table" aria-label={collection.name}>
        <colgroup>{selecting && <col className="cms-col-checkbox" />}{columns.map(column => <col key={column.key} className={'cms-col-' + column.className} />)}</colgroup>
        <thead><tr>
          {selecting && <th scope="col" className="cms-check-cell"><input type="checkbox" aria-label="Seleccionar todos los registros de esta página"
            {...controlTip(onPage === rows.length && rows.length ? 'Quita esta página de la selección.' : 'Selecciona los registros visibles de esta página.')}
            checked={rows.length > 0 && onPage === rows.length} disabled={!rows.length || isBusy || loading}
            ref={element => { if (element) element.indeterminate = onPage > 0 && onPage < rows.length; }}
            onChange={event => toggleRows(rows, event.target.checked)} /></th>}
          {columns.map(column => <th key={column.key} scope="col" aria-sort={query.sort === column.key ? query.direction === 'asc' ? 'ascending' : 'descending' : undefined}>
            <button type="button" className="cms-sort" onClick={() => sortBy(column.key)}
              {...controlTip('Ordena los registros por ' + column.label.toLocaleLowerCase('es') + '. Vuelve a pulsar para invertir el orden.')}
              aria-label={'Ordenar por ' + column.label.toLocaleLowerCase('es') + ', ' + (query.sort === column.key && query.direction === 'asc' ? 'descendente' : 'ascendente')}>
              {column.label}{query.sort === column.key && (query.direction === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
            </button>
          </th>)}
        </tr></thead>
        {loadingRows ? <RecordTableSkeleton selecting={selecting} /> : <tbody>{rows.map(row => {
          const editable = !row.removed && localIds.has(row.id);
          return <tr key={row.key} className={picked.has(row.id) ? 'is-selected' : undefined}>
            {selecting && <td className="cms-check-cell"><input type="checkbox" checked={picked.has(row.id)} disabled={isBusy || loading}
              {...controlTip(picked.has(row.id) ? 'Quita este registro de la selección.' : 'Incluye este registro en las acciones por lote.')}
              aria-label={'Seleccionar ' + row.name} onChange={event => toggleRows([row], event.target.checked)} /></td>}
            <td><div className="cms-record-name">
              {editable ? <button className="cms-record-link" type="button" {...controlTip(row.name + ' · ' + row.slug)}
                onClick={() => onRecord(row.id)}>{row.name}</button> : <span data-control-tip={row.name + ' · ' + row.slug}>{row.name}</span>}
              <RowMenu row={row} canPublish={canPublish} ready={ready} unavailable={unavailable}
                onDesign={editable && template && onDesignPage ? () => onDesignPage(template.id, row.slug) : undefined}
                onAction={action => requestAction(action, [row])} />
            </div></td>
            <td><RecordDate at={localOnly ? null : row.publishedAt} published /></td>
            <td><span className={'cms-record-status is-' + (localOnly ? 'unknown' : row.status)}>
              {localOnly && !row.archived ? 'Sin consultar' : recordStatusText(row)}</span></td>
            <td><RecordDate at={localOnly ? null : row.createdAt} /></td>
            <td><RecordDate at={localOnly ? null : row.modifiedAt} /></td>
          </tr>;
        })}</tbody>}
      </table>
      {page && !rows.length && <div className="cms-records-empty"><FileText aria-hidden="true" size={24} strokeWidth={1.3} />
          <p>{hasFilter ? 'No se encontraron registros.' : 'Esta colección aún no tiene registros.'}</p>
          <button type="button" className="button secondary" onClick={() => hasFilter ? updateView({ ...defaultFilters, search: '' }) : onRecord()}>
            {hasFilter ? 'Limpiar búsqueda y filtros' : 'Crear el primer registro'}</button>
        </div>}
    </div>
    {page && page.total > 0 && <footer className="cms-records-footer">
      <span>{pageCount > 1 ? numberFormat.format((page.page - 1) * query.pageSize + 1) + '–' + numberFormat.format(Math.min(page.page * query.pageSize, page.total)) + ' de ' : ''}{countRecords(page.total)}</span>
      {pageCount > 1 && <nav aria-label="Paginación de registros">
        <button type="button" className="icon-button" aria-label="Página anterior" disabled={loading || page.page <= 1}
          {...controlTip(page.page <= 1 ? 'Ya estás en la primera página.' : 'Muestra la página anterior de registros.')}
          onClick={() => updateView({ page: page.page - 1 })}><ChevronLeft size={15} /></button>
        <span>Página {page.page} de {pageCount}</span>
        <button type="button" className="icon-button" aria-label="Página siguiente" disabled={loading || page.page >= pageCount}
          {...controlTip(page.page >= pageCount ? 'Ya estás en la última página.' : 'Muestra la página siguiente de registros.')}
          onClick={() => updateView({ page: page.page + 1 })}><ChevronRight size={15} /></button>
      </nav>}
    </footer>}

    {modal && <Modal title={actionCopy[modal.action].title} initialFocus={cancelPublish}
      closeDisabled={isBusy} onClose={() => setConfirmation(undefined)}>
      <div className="modal-body form-grid">
        <p>{actionCopy[modal.action].prompt}{modal.rows.length === 1 ? <strong>{modal.rows[0].name}</strong> : <strong>{countRecords(modal.rows.length)}</strong>}
          {!isGlobalAction(modal.action) && <>{modal.action === 'publish' ? ' en ' : ' de '}<strong>{destinationLabel}</strong></>}?</p>
        {modal.action === 'delete' && <p className="muted-note">Se eliminarán del CMS y de todos los dominios donde estén publicados.</p>}
        {modal.action === 'archive' && <p className="muted-note">Se retirarán de todos los dominios donde estén publicados. Podrás desarchivarlos desde el CMS.</p>}
        {modal.action === 'unarchive' && <p className="muted-note">Volverán a la cola de los dominios donde estaban publicados al archivarlos.</p>}
        {modal.action === 'unpublish' && <p className="muted-note">Los registros seguirán en el CMS.</p>}
        {modal.action === 'publish' && modal.rows.some(row => row.removed) && <p className="muted-note">La publicación retirará de este dominio los registros eliminados del borrador.</p>}
      </div>
      <div className="modal-actions">
        <button type="button" ref={cancelPublish} className="button secondary" disabled={isBusy} onClick={() => setConfirmation(undefined)}>Cancelar</button>
        <button type="button" className={'button ' + (modal.action === 'unpublish' || modal.action === 'delete' ? 'danger' : 'primary')}
          disabled={!canAct(modal.action)} onClick={() => void perform(modal.action, modal.rows)}>
          {isBusy ? 'Enviando…' : actionCopy[modal.action].confirm}
        </button>
      </div>
    </Modal>}
  </section>;
}
