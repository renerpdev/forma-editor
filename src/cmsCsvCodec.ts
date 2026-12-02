export const csvImportLimits = { bytes: 8 * 1024 * 1024, rows: 5_000 };
const textEncoder = new TextEncoder();

// Quoting protects CSV boundaries. A leading apostrophe also keeps a spreadsheet
// from evaluating a formula. Escape existing apostrophes to make this reversible.
const spreadsheetPrefix = /^(?:[\t\r\n]|[\s\u0000-\u001f]*[=+@\-＝＋＠－])/u;

function spreadsheetText(value: string) {
  if (value.startsWith("'") || spreadsheetPrefix.test(value)) return "'" + value;
  return value;
}

function originalText(value: string) {
  if (!value.startsWith("'")) return value;
  const rest = value.slice(1);
  return rest.startsWith("'") || spreadsheetPrefix.test(rest) ? rest : value;
}

export function csvLine(values: string[]) {
  return values.map(value => {
    const text = spreadsheetText(value);
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }).join(',');
}

const delimiters = [',', ';', '\t'] as const;
type Delimiter = typeof delimiters[number];
interface CsvRecord { number: number; cells: string[] }

function* readRows(text: string, cursor: number, maxColumns: number, delimiter: Delimiter): Generator<CsvRecord, void> {
  const separator = new RegExp('[' + delimiter + '"\\r\\n]', 'g');
  let rowNumber = 0;
  let recordCount = 0;
  while (cursor < text.length) {
    rowNumber++;
    const cells: string[] = [];
    const rowStart = cursor;
    for (;;) {
      if (cells.length === maxColumns) throw new Error('La fila ' + rowNumber + ' tiene más columnas que la colección.');
      let value: string;
      if (text[cursor] === '"') {
        const start = ++cursor;
        for (;;) {
          cursor = text.indexOf('"', cursor);
          if (cursor < 0) throw new Error('Faltan comillas de cierre en la fila ' + rowNumber + '.');
          if (text[cursor + 1] !== '"') break;
          cursor += 2;
        }
        value = text.slice(start, cursor).replaceAll('""', '"');
        cursor++;
      } else {
        const start = cursor;
        separator.lastIndex = cursor;
        cursor = separator.exec(text)?.index ?? text.length;
        value = text.slice(start, cursor);
      }
      cells.push(originalText(value));
      if (text[cursor] !== delimiter) break;
      cursor++;
    }
    if (cursor < text.length && text[cursor] !== '\r' && text[cursor] !== '\n')
      throw new Error('Revisa las comillas de la fila ' + rowNumber + '.');
    if (cursor > rowStart) {
      if (++recordCount > csvImportLimits.rows + 1) throw new Error('El archivo supera el límite de 5.000 filas de datos.');
      yield { number: rowNumber, cells };
    }
    if (text[cursor] === '\r' && text[cursor + 1] === '\n') cursor++;
    cursor++;
  }
}

export function readCsv(text: string, maxColumns: number, acceptsHeader: (cells: string[]) => boolean) {
  if (text.length > csvImportLimits.bytes || textEncoder.encode(text).byteLength > csvImportLimits.bytes)
    throw new Error('El archivo supera el límite de 8 MiB.');
  if (text.includes('\0')) throw new Error('El archivo debe estar codificado en UTF-8.');

  const start = text.startsWith('\uFEFF') ? 1 : 0;
  let fallback: { header: CsvRecord; rows: Generator<CsvRecord, void> } | undefined;
  let headerError: unknown;
  for (const delimiter of delimiters) {
    const rows = readRows(text, start, maxColumns, delimiter);
    let header: CsvRecord | void;
    try { header = rows.next().value; }
    catch (error) { headerError ??= error; continue; }
    if (!header) return [];
    // Match the collection before committing to a delimiter. Parse data rows only once.
    if (acceptsHeader(header.cells)) return [header, ...rows];
    if (!fallback || header.cells.length > fallback.header.cells.length) fallback = { header, rows };
  }
  if (fallback) return [fallback.header, ...fallback.rows];
  throw headerError;
}
