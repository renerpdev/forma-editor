import { useEffect, useId, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Modal } from './Dialogs';
import { controlTip } from './controlTip';
import { applyCmsCsv, exportCmsCsv, previewCmsCsv, type CsvPreview } from './cmsCsv';
import { csvImportLimits } from './cmsCsvCodec';
import { entryLabel } from './cmsValues';
import { lowerSlug, type Collection, type Entry, type Project } from './model';
import { downloadFile } from './render';
import './cmsCsv.css';

interface Props {
  project: Project;
  collection: Collection;
  selectedIds?: ReadonlySet<string>;
  readOnly?: boolean;
  onEntries: (collectionId: string, change: (entries: Entry[]) => void) => void | Promise<void>;
}
type Close = { onClose: () => void };

const number = new Intl.NumberFormat('es-UY');
const recordCount = (count: number) => number.format(count) + (count === 1 ? ' registro' : ' registros');
const actionLabels = { create: 'Crear', update: 'Actualizar', unchanged: 'Sin cambios' };

function downloadCsv(collection: Collection, entries: Entry[], suffix = '') {
  const document = new Blob([exportCmsCsv(collection, entries)], { type: 'text/csv;charset=utf-8' });
  downloadFile(document, (lowerSlug(collection.name) || 'coleccion') + suffix + '.csv');
}

export function CmsCsvExportDialog({ collection, selectedIds, selectionOnly = false, onClose }:
  Pick<Props, 'collection' | 'selectedIds'> & Close & { selectionOnly?: boolean }) {
  const selected = collection.entries.filter(entry => selectedIds?.has(entry.id));
  const [scope, setScope] = useState<'selection' | 'all'>(selected.length ? 'selection' : 'all');
  const [error, setError] = useState('');
  const group = useId();
  const selection = selectionOnly || (scope === 'selection' && selected.length > 0);
  return <Modal title="Exportar CSV" className="cms-csv-dialog" onClose={onClose}>
    <div className="modal-body cms-csv-body">
      <fieldset className="cms-csv-scope"><legend>Registros de {collection.name}</legend>
        {!selectionOnly && <label><input type="radio" name={group} checked={!selection} onChange={() => setScope('all')} />
          <span>Colección completa <small>({recordCount(collection.entries.length)})</small></span></label>}
        {selected.length > 0 && <label><input type="radio" name={group} checked={selection} onChange={() => setScope('selection')} />
          <span>Solo seleccionados <small>({recordCount(selected.length)})</small></span></label>}
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
    <div className="modal-actions"><button type="button" className="button secondary" {...controlTip('Cierra la exportación.')} onClick={onClose}>Cancelar</button>
      <button type="button" className="button primary" disabled={selectionOnly && selected.length !== selectedIds?.size}
        {...controlTip('Descarga ' + recordCount(selection ? selected.length : collection.entries.length) + ' con sus campos, IDs y revisiones.')} onClick={() => {
        try { downloadCsv(collection, selection ? selected : collection.entries, selection ? '-seleccion' : ''); onClose(); }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo exportar el CSV.'); }
      }}><Download size={14} />Descargar CSV</button></div>
  </Modal>;
}

function counts(plan: CsvPreview) {
  const tally = { create: 0, update: 0, unchanged: 0 };
  for (const row of plan.rows) tally[row.action]++;
  return tally;
}

function ImportPreview({ plan, collection }: { plan: CsvPreview; collection: Collection }) {
  const tally = counts(plan);
  return <>
    {plan.errorCount > 0 && <div className="cms-csv-errors" role="alert">
      <strong>{plan.errorCount === 1 ? 'Corrige este error en el archivo' : 'Corrige los ' + number.format(plan.errorCount) + ' errores en el archivo'}</strong>
      <ul>{plan.errors.map((message, index) => <li key={index}>{message}</li>)}</ul>
      {plan.errorCount > plan.errors.length && <small>Se muestran los primeros {plan.errors.length} errores.</small>}
    </div>}
    {plan.rows.length > 0 && <section className="cms-csv-preview" aria-label="Vista previa de la importación">
      <h3>Vista previa</h3>
      <p className="cms-csv-counts" role="status">{number.format(tally.create)} para crear · {number.format(tally.update)} para actualizar · {number.format(tally.unchanged)} sin cambios</p>
      <div className="cms-csv-table-scroll"><table><thead><tr>
        <th scope="col">Fila</th><th scope="col">Registro</th><th scope="col">Slug</th><th scope="col">Acción</th>
      </tr></thead><tbody>{plan.rows.slice(0, 8).map(row => <tr key={row.number}>
        <td>{row.number}</td><td>{entryLabel(collection, row.entry)}</td><td>{row.entry.slug}</td><td>{actionLabels[row.action]}</td>
      </tr>)}</tbody></table></div>
      {plan.rows.length > 8 && <small>Se muestran las primeras 8 de {number.format(plan.rows.length)} filas válidas.</small>}
    </section>}
  </>;
}

function ImportDialog({ project, collection, onEntries, onClose }: Omit<Props, 'selectedIds'> & Close) {
  const [plan, setPlan] = useState<CsvPreview>();
  const [filename, setFilename] = useState('');
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false), [saving, setSaving] = useState(false), [completed, setCompleted] = useState(false);
  const uploadNumber = useRef(0), locked = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const live = useRef({ project, collection });
  useEffect(() => { live.current = { project, collection }; }, [project, collection]);
  useEffect(() => () => { uploadNumber.current++; }, []);
  const instructions = useId();

  async function selectFile(file: File) {
    const operation = ++uploadNumber.current;
    setPlan(undefined); setError(''); setReading(true); setFilename(file.name);
    try {
      if (file.size > csvImportLimits.bytes) throw new Error('El archivo supera el límite de 8 MiB.');
      const content = await file.arrayBuffer();
      if (operation !== uploadNumber.current) return;
      let text: string;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(content); }
      catch { throw new Error('Guarda el archivo en formato CSV o TSV con codificación UTF-8.'); }
      setPlan(previewCmsCsv(text, live.current.project, live.current.collection));
    } catch (cause) {
      if (operation === uploadNumber.current) setError(cause instanceof Error ? cause.message : 'No se pudo leer el archivo.');
    } finally { if (operation === uploadNumber.current) setReading(false); }
  }

  const changes = plan?.rows.some(row => row.action !== 'unchanged');
  const confirmHint = reading ? 'Espera a que termine la lectura del archivo.' : !plan ? 'Elige un archivo para revisar sus filas.'
    : plan.errorCount ? 'Corrige los errores y vuelve a elegir el archivo.' : !changes ? 'Las filas ya coinciden con los registros de la colección.'
    : 'Guarda juntas las altas y actualizaciones que aparecen en la vista previa.';
  async function confirm() {
    if (locked.current || !plan || plan.errorCount || !changes) return;
    locked.current = true; setSaving(true); setError('');
    try {
      let applied = false;
      await onEntries(collection.id, current => {
        applyCmsCsv(plan, live.current.project, live.current.collection, current);
        applied = true;
      });
      if (!applied) throw new Error('La colección ya no está disponible.');
      setCompleted(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar la importación.'); }
    finally { locked.current = false; setSaving(false); }
  }

  return <Modal title="Importar CSV o TSV" initialFocus={fileInput} className="cms-csv-dialog" closeDisabled={saving} onClose={onClose}>
    {completed && plan ? <>
      <div className="modal-body cms-csv-body" role="status"><strong>Importación completada</strong>
        <p>Se guardaron los cambios en {collection.name}.</p></div>
      <div className="modal-actions"><button type="button" className="button primary" {...controlTip('Vuelve a la tabla de la colección.')} onClick={onClose}>Cerrar</button></div>
    </> : <>
      <div className="modal-body cms-csv-body" aria-busy={reading || saving}>
        <label className="cms-csv-file"><span>Archivo para {collection.name}</span>
          <span className="cms-csv-file-control"><span><FileSpreadsheet size={15} />Elegir archivo</span>
            <span>{filename || 'Ningún archivo seleccionado'}</span></span>
          <input ref={fileInput} type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" aria-label="Archivo CSV o TSV" aria-describedby={instructions} disabled={saving}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void selectFile(file);
            }} />
        </label>
        <p id={instructions} className="cms-csv-note">CSV con comas o punto y coma, o TSV con tabulaciones. Codificación UTF-8, hasta 8 MiB y 5.000 filas.</p>
        <div className="cms-csv-format">
          <p>Para crear registros, deja <code>id</code> y <code>revision</code> vacíos. Para actualizarlos, conserva ambos valores del archivo exportado.</p>
          <button type="button" className="cms-csv-template" disabled={saving} {...controlTip('Descarga un CSV con los encabezados de esta colección.')} onClick={() => {
            try { downloadCsv(collection, [], '-plantilla'); }
            catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo descargar la plantilla.'); }
          }}><Download size={13} />Descargar plantilla</button>
        </div>
        {reading && <p role="status">Leyendo el archivo…</p>}
        {plan && <ImportPreview plan={plan} collection={collection} />}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="modal-actions"><button type="button" className="button secondary" disabled={saving}
        {...controlTip('Descarta la vista previa y vuelve a la colección.')} onClick={onClose}>Cancelar</button>
        <button type="button" className="button primary" disabled={!changes || !!plan?.errorCount || saving || reading}
          {...controlTip(saving ? 'La importación se está guardando.' : confirmHint)} onClick={() => void confirm()}>
          {saving ? 'Guardando…' : 'Confirmar importación'}</button></div>
    </>}
  </Modal>;
}

export function CmsCsvTools(props: Props) {
  const [mode, setMode] = useState<'import' | 'export'>();
  const close = () => setMode(undefined);
  return <>
    <button type="button" className="button secondary cms-csv-trigger" aria-label="Exportar CSV"
      {...controlTip('Descarga los registros de la colección para editarlos en una hoja de cálculo.')} onClick={() => setMode('export')}>
      <Download size={14} /><span>Exportar</span></button>
    <button type="button" className="button secondary cms-csv-trigger" aria-label="Importar CSV o TSV" disabled={props.readOnly}
      {...controlTip('Selecciona un archivo CSV o TSV y revisa qué registros se crearán o actualizarán.')} onClick={() => setMode('import')}>
      <Upload size={14} /><span>Importar</span></button>
    {mode === 'export' && <CmsCsvExportDialog collection={props.collection} selectedIds={props.selectedIds} onClose={close} />}
    {mode === 'import' && <ImportDialog {...props} onClose={close} />}
  </>;
}
