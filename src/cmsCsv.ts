import { syncEditByteLimit, syncEditBytes } from '../shared/documents';
import { duplicateRoute } from './CmsForms';
import { invalidEntryField } from './CmsRecordFields';
import { csvLine, readCsv } from './cmsCsvCodec';
import { cmsEntryRevision } from './cmsEntryRevision';
import { id, lowerSlug, type Collection, type Entry, type Field, type Project } from './model';

const metadata = ['id', 'slug', 'revision'];

function fieldColumns(collection: Collection) {
  const columns = new Map<string, Field>();
  for (const field of collection.fields) {
    const key = field.key;
    if (!key || key === 'prototype' || Object.hasOwn(Object.prototype, key))
      throw new Error('La colección tiene una clave de campo no válida.');
    const heading = metadata.includes(key) || key.startsWith('field.') ? 'field.' + key : key;
    if (columns.has(heading)) throw new Error('Hay dos campos con la misma clave en la colección.');
    columns.set(heading, field);
  }
  return columns;
}

export function exportCmsCsv(collection: Collection, entries: readonly Entry[] = collection.entries) {
  const columns = fieldColumns(collection);
  const lines = [csvLine([...metadata, ...columns.keys()])];
  for (const entry of entries) {
    const values = Array.from(columns.values(), field => Object.hasOwn(entry.values, field.key) ? entry.values[field.key] : '');
    lines.push(csvLine([entry.id, entry.slug, cmsEntryRevision(collection.id, entry), ...values]));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export interface CsvRow {
  number: number;
  entry: Entry;
  revision: string;
  action: 'create' | 'update' | 'unchanged';
}

export interface CsvPreview {
  collectionId: string;
  schema: string;
  rows: CsvRow[];
  errors: string[];
  errorCount: number;
}

const errorText = (error: unknown) => error instanceof Error ? error.message : 'No se pudo leer el archivo.';

function recordError(plan: CsvPreview, message: string) {
  plan.errorCount++;
  if (plan.errors.length < 20) plan.errors.push(message);
}

function referenceTargets(project: Project, collection: Collection) {
  const targets = new Map<string, Set<string>>();
  for (const field of collection.fields) {
    if (!field.collectionId || targets.has(field.collectionId)) continue;
    const destination = field.collectionId === collection.id ? collection : project.collections.find(c => c.id === field.collectionId);
    targets.set(field.collectionId, new Set(destination?.entries.map(entry => entry.id)));
  }
  return targets;
}

function localDate(value: string) {
  const match = /^(\d{4,})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d{1,3})?)?$/.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second = 0] = match.map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return Number.isSafeInteger(year) && year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
    && hour <= 23 && minute <= 59 && (!match[6] || second <= 59);
}

function fieldIssue(field: Field, value: string, targets: Map<string, Set<string>>) {
  if (!value) return;
  switch (field.type) {
    case 'option':
      if (!field.options?.includes(value)) return 'elige una opción del campo';
      break;
    case 'number':
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value)))
        return 'usa un número con punto decimal';
      break;
    case 'datetime':
      if (!localDate(value)) return 'usa una fecha y hora local, por ejemplo 2026-11-23T14:30';
      break;
    case 'switch':
      if (!['true', 'false'].includes(value)) return 'usa true o false';
      break;
    case 'color':
      if (!/^#[a-f\d]{6}$/i.test(value)) return 'usa un color hexadecimal de seis dígitos';
      break;
    case 'email':
      if (!/^[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)*$/i.test(value))
        return 'revisa el correo electrónico';
      break;
    case 'reference':
      if (!targets.get(field.collectionId ?? '')?.has(value)) return 'usa un ID de la colección de destino';
      break;
    case 'images':
    case 'references': {
      let items: unknown;
      try { items = JSON.parse(value); } catch { /* The validation below reports the expected format. */ }
      if (!Array.isArray(items) || items.some(item => typeof item !== 'string' || !item.trim()) || (field.required && !items.length))
        return 'usa una lista JSON de textos';
      if (field.type === 'references' && items.some(item => !targets.get(field.collectionId ?? '')?.has(item)))
        return 'la lista contiene un ID ajeno a la colección de destino';
      break;
    }
  }
}

function validateEntry(entry: Entry, collection: Collection, targets: Map<string, Set<string>>) {
  const { values } = entry;
  const primary = collection.fields.find(field => field.type === 'text');
  if (primary && !values[primary.key]?.trim()) throw new Error('Completa el campo «' + primary.name + '».');
  const invalid = invalidEntryField(collection.fields, values);
  if (invalid) throw new Error('Revisa el campo «' + invalid.name + '».');
  for (const field of collection.fields) {
    const issue = fieldIssue(field, values[field.key] ?? '', targets);
    if (issue) throw new Error('«' + field.name + '» · ' + issue + '.');
  }
  if (syncEditBytes({ key: 'entry/' + collection.id + '/' + entry.id, value: JSON.stringify(entry), base: 0 }) > syncEditByteLimit)
    throw new Error('El registro supera el tamaño admitido para sincronizar.');
}

function checkRoutes(project: Project, collection: Collection, entries: Entry[], rows: CsvRow[]) {
  const changes = new Map(rows.filter(row => row.action === 'update').map(row => [row.entry.id, row.entry]));
  const next = entries.map(entry => changes.get(entry.id) ?? entry);
  for (const row of rows) if (row.action === 'create') next.push(row.entry);
  if (new Set(next.map(entry => entry.slug)).size !== next.length) throw new Error('Dos registros tendrían el mismo slug.');
  if (duplicateRoute({ ...project, collections: project.collections.map(item => item.id === collection.id ? { ...item, entries: next } : item) }))
    throw new Error('Uno de los slugs coincide con otra ruta del sitio.');
}

export function previewCmsCsv(text: string, project: Project, collection: Collection): CsvPreview {
  const plan: CsvPreview = { collectionId: collection.id, schema: JSON.stringify(collection.fields), rows: [], errors: [], errorCount: 0 };
  try {
    const columns = fieldColumns(collection);
    const [first, ...records] = readCsv(text, metadata.length + columns.size, cells => {
      const headers = cells.map(cell => cell.trim());
      return headers.includes('slug') && headers.every(header => metadata.includes(header) || columns.has(header));
    });
    if (!first || !records.length) throw new Error('Incluye un encabezado y al menos una fila de datos.');
    const headers = first.cells.map(cell => cell.trim());
    if (new Set(headers).size !== headers.length) throw new Error('Los nombres de las columnas del archivo deben ser únicos.');
    for (const header of headers) if (!metadata.includes(header) && !columns.has(header))
      throw new Error('La columna «' + header.slice(0, 100) + '» no pertenece a esta colección.');
    const slugIndex = headers.indexOf('slug'), idIndex = headers.indexOf('id'), revisionIndex = headers.indexOf('revision');
    if (slugIndex < 0) throw new Error('Incluye la columna slug en el archivo.');
    const sources = headers.flatMap((heading, index) => {
      const field = columns.get(heading);
      return field ? [{ key: field.key, index }] : [];
    });
    const existing = new Map(collection.entries.map(entry => [entry.id, entry]));
    const slugOwners = new Map(collection.entries.map(entry => [entry.slug, entry.id]));
    const targets = referenceTargets(project, collection);
    const seenIds = new Set<string>(), seenSlugs = new Set<string>();
    for (const { number, cells } of records) {
      try {
        if (cells.length !== headers.length) throw new Error('La cantidad de celdas difiere del encabezado.');
        const entryId = cells[idIndex] ?? '', revision = cells[revisionIndex] ?? '', slug = cells[slugIndex];
        const prior = existing.get(entryId);
        if (entryId && !prior) throw new Error('El ID no pertenece a un registro actual de esta colección.');
        if (entryId && seenIds.has(entryId)) throw new Error('El ID aparece más de una vez en el archivo.');
        if (prior && revision !== cmsEntryRevision(collection.id, prior)) throw new Error('La revisión cambió o falta. Vuelve a exportar el registro.');
        if (!entryId && revision) throw new Error('Deja id y revision vacíos para crear un registro.');
        if (!slug || lowerSlug(slug) !== slug) throw new Error('El slug admite minúsculas, números y guiones entre palabras.');
        if (seenSlugs.has(slug) || (slugOwners.has(slug) && slugOwners.get(slug) !== entryId))
          throw new Error('El slug «' + slug.slice(0, 100) + '» ya está en uso.');
        const values = { ...prior?.values };
        let changed = prior?.slug !== slug;
        for (const { key, index } of sources) {
          const value = cells[index];
          if (value === (values[key] ?? '')) continue;
          values[key] = value;
          changed = true;
        }
        const entry = { ...prior, id: prior?.id ?? id(), slug, values };
        validateEntry(entry, collection, targets);
        plan.rows.push({ number, entry, revision, action: !prior ? 'create' : changed ? 'update' : 'unchanged' });
        seenIds.add(entry.id);
        seenSlugs.add(slug);
      } catch (error) { recordError(plan, 'Fila ' + number + ' · ' + errorText(error)); }
    }
    if (!plan.errorCount) checkRoutes(project, collection, collection.entries, plan.rows);
  } catch (error) { recordError(plan, errorText(error)); }
  return plan;
}

export function applyCmsCsv(plan: CsvPreview, project: Project, collection: Collection, current: Entry[]) {
  if (plan.errorCount) throw new Error(plan.errors[0]);
  if (plan.collectionId !== collection.id || !project.collections.some(item => item.id === collection.id) ||
      plan.schema !== JSON.stringify(collection.fields))
    throw new Error('La colección cambió. Vuelve a seleccionar el archivo para revisarlo.');
  const indices = new Map(current.map((entry, index) => [entry.id, index]));
  const owners = new Map(current.map(entry => [entry.slug, entry.id]));
  const targets = referenceTargets(project, { ...collection, entries: current });
  for (const { entry, revision, action, number } of plan.rows) {
    const index = indices.get(entry.id);
    const stale = action === 'create' ? index !== undefined : index === undefined || cmsEntryRevision(collection.id, current[index]) !== revision;
    if (stale) throw new Error('El registro de la fila ' + number + ' cambió. Vuelve a exportar y revisar el archivo.');
    if (owners.has(entry.slug) && owners.get(entry.slug) !== entry.id)
      throw new Error('El slug de la fila ' + number + ' ya está en uso.');
    validateEntry(entry, collection, targets);
  }
  checkRoutes(project, collection, current, plan.rows);
  // Validate the complete batch before changing the caller's live array.
  for (const row of plan.rows) {
    if (row.action === 'update') current[indices.get(row.entry.id)!] = row.entry;
    if (row.action === 'create') current.push(row.entry);
  }
}
