import { syncEditByteLimit, syncEditBytes } from './documents';

export type FontFormat = 'woff2' | 'woff' | 'ttf' | 'otf';
export type FontStyle = 'normal' | 'italic';
export type FontDisplay = 'auto' | 'block' | 'swap' | 'fallback' | 'optional';

export interface SiteFontFile {
  src: string;
  format: FontFormat;
  size: number;
  subset?: string;
  unicodeRange?: string;
}
export interface SiteFontFace {
  weight: number;
  style: FontStyle;
  display: FontDisplay;
  files: SiteFontFile[];
}
export interface SiteFontFamily {
  id: string;
  name: string;
  source: 'google' | 'custom';
  fallback: string[];
  faces: SiteFontFace[];
  license?: { name: string; text: string };
}

export const fontMime: Record<FontFormat, string> = {
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
};
export const fontFileLimit = 8 * 1024 * 1024;
const privateAsset = /^\/api\/sites\/([\w-]{1,100})\/assets\/[a-f0-9]{64}$/;
const familyCharacters = /^[\p{L}\p{M}\p{N} ._()+&/'’#™®©–—-]+$/u;
const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const displays: readonly FontDisplay[] = ['auto', 'block', 'swap', 'fallback', 'optional'];
const encoder = new TextEncoder();

function fields(value: unknown, allowed: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key));
}

export function validFontFamilyName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 && value.trim() === value &&
    familyCharacters.test(value) && /[\p{L}\p{N}]/u.test(value);
}

function comparableName(name: string) {
  return name.normalize('NFKC').toLowerCase().replace(/ +/g, ' ');
}

// CSS permits a single code point, an inclusive interval, or trailing wildcard digits.
export function validUnicodeRange(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 16_384) return false;
  return value.split(',').every(part => {
    const range = /^U\+([\da-f]{1,6})(?:-([\da-f]{1,6}))?$/i.exec(part.trim());
    if (range) {
      const start = parseInt(range[1], 16), end = parseInt(range[2] ?? range[1], 16);
      return start <= end && end <= 0x10ffff;
    }
    const wildcard = /^U\+([\da-f]{0,5}\?{1,6})$/i.exec(part.trim());
    return !!wildcard && wildcard[1].length <= 6 && parseInt(wildcard[1].replace(/\?/g, 'F'), 16) <= 0x10ffff;
  });
}

function validSource(src: unknown, format: FontFormat, size: number, siteId: string | undefined, checkedData: Map<string, number>) {
  if (typeof src !== 'string') return false;
  if (src.startsWith('/')) {
    const asset = privateAsset.exec(src);
    return !!asset && (siteId === undefined || asset[1] === siteId);
  }
  if (siteId !== undefined) return false;
  const prefix = 'data:' + fontMime[format] + ';base64,';
  if (!src.startsWith(prefix) || src.length - prefix.length !== 4 * Math.ceil(size / 3)) return false;
  if (checkedData.has(src)) return checkedData.get(src) === size;
  const data = src.slice(prefix.length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  try {
    const decoded = atob(data);
    if (decoded.length !== size) return false;
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i++) bytes[i] = decoded.charCodeAt(i);
    if (!matchesFontFormat(bytes, format)) return false;
    checkedData.set(src, size);
    return true;
  } catch { return false; }
}

function faceError(face: unknown) {
  if (!fields(face, ['weight', 'style', 'display', 'files']) || typeof face.weight !== 'number' ||
      !Number.isInteger(face.weight) || face.weight < 1 || face.weight > 1000 ||
      (face.style !== 'normal' && face.style !== 'italic') || !displays.includes(face.display as FontDisplay) ||
      !Array.isArray(face.files) || !face.files.length || face.files.length > 128)
    return 'Revisa el peso, el estilo, la carga y los archivos de la variante.';
  return '';
}

function fileError(file: unknown, siteId: string | undefined, checkedData: Map<string, number>) {
  if (!fields(file, ['src', 'format', 'size', 'subset', 'unicodeRange']) ||
      typeof file.format !== 'string' || !Object.hasOwn(fontMime, file.format) ||
      typeof file.size !== 'number' || !Number.isInteger(file.size) || file.size < 1 || file.size > fontFileLimit ||
      !validSource(file.src, file.format as FontFormat, file.size, siteId, checkedData))
    return 'El archivo de fuente o su ubicación no son válidos.';
  if (file.subset !== undefined && (typeof file.subset !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,79}$/.test(file.subset)))
    return 'El nombre del subconjunto de la fuente no es válido.';
  if (file.unicodeRange !== undefined && !validUnicodeRange(file.unicodeRange))
    return 'El rango Unicode de la fuente no es válido.';
  return '';
}

export function siteFontsError(value: unknown, siteId?: string): string {
  if (value === undefined) return '';
  if (!Array.isArray(value) || value.length > 32) return 'El sitio admite hasta 32 familias tipográficas.';
  const ids = new Set<string>(), names = new Set<string>();
  const checkedData = new Map<string, number>();
  for (const family of value) {
    if (!fields(family, ['id', 'name', 'source', 'fallback', 'faces', 'license']) ||
        typeof family.id !== 'string' || !/^[\w-]{1,100}$/.test(family.id) || !validFontFamilyName(family.name) ||
        (family.source !== 'google' && family.source !== 'custom')) return 'La familia tipográfica no es válida.';
    const name = comparableName(family.name);
    if (ids.has(family.id) || names.has(name)) return 'Ya hay una familia con ese nombre o identificador.';
    ids.add(family.id);
    names.add(name);
    if (!Array.isArray(family.fallback) || family.fallback.length > 12 || !family.fallback.every(validFontFamilyName) ||
        new Set([name, ...family.fallback.map(comparableName)]).size !== family.fallback.length + 1)
      return 'Revisa los nombres y el orden de las fuentes de respaldo.';
    if (family.license !== undefined) {
      const license = family.license;
      if (!fields(license, ['name', 'text']) || typeof license.name !== 'string' || !license.name.trim() ||
          license.name.length > 200 || /[\u0000-\u001f\u007f]/.test(license.name) || typeof license.text !== 'string' ||
          license.text.length > 65_536 || !license.text.trim() || controlCharacters.test(license.text) || encoder.encode(license.text).length > 65_536)
        return 'La licencia de la fuente no es válida.';
    }
    if (!Array.isArray(family.faces) || !family.faces.length || family.faces.length > 32)
      return 'Cada familia admite entre 1 y 32 variantes.';
    const variants = new Set<string>();
    for (const face of family.faces) {
      const error = faceError(face);
      if (error) return error;
      const variant = face.weight + '/' + face.style;
      if (variants.has(variant)) return 'Esta variante de peso y estilo está repetida.';
      variants.add(variant);
      const subsets = new Set<string>();
      for (const file of face.files) {
        const error = fileError(file, siteId, checkedData);
        if (error) return error;
        const subset = [file.subset?.trim().toLowerCase(), file.unicodeRange?.replace(/\s/g, '').toUpperCase(), file.format].join('/');
        if (subsets.has(subset)) return 'Hay archivos o subconjuntos repetidos en la variante.';
        subsets.add(subset);
      }
    }
  }
  if (siteId !== undefined && syncEditBytes({ key: 'settings', base: 0, value: JSON.stringify({ fonts: value }) }) > syncEditByteLimit)
    return 'Las fuentes seleccionadas superan el espacio disponible para sincronizar los ajustes del sitio.';
  return '';
}

const trueType = 0x00010000, macTrueType = 0x74727565, openType = 0x4f54544f;
const head = 0x68656164, cmap = 0x636d6170, maxp = 0x6d617870;

// WOFF2 uses a variable-length table directory before its compressed data stream.
function woff2Tables(data: Uint8Array, count: number, compressed: number) {
  let offset = 48;
  const tableIds = new Set<number>();
  function nextLength() {
    let length = 0;
    for (let i = 0; i < 5 && offset < data.length; i++) {
      const byte = data[offset++];
      if ((i === 0 && byte === 128) || length > 0x1ffffff) return -1;
      length = length * 128 + (byte & 127);
      if (byte < 128) return length;
    }
    return -1;
  }
  for (let i = 0; i < count; i++) {
    if (offset >= data.length) return false;
    const flags = data[offset++], tag = flags & 63, transform = flags >> 6;
    if (tag === 63) offset += 4;
    else tableIds.add(tag);
    if (nextLength() < 0) return false;
    const transformed = tag === 10 || tag === 11 ? transform !== 3 : transform !== 0;
    if (transformed && nextLength() < 0) return false;
  }
  return tableIds.has(0) && tableIds.has(1) && tableIds.has(4) && compressed > 0 && offset + compressed <= data.length;
}

// Check container and table boundaries before registering bytes under a font MIME.
// Rendering engines also validate/decode the font's glyph and shaping data.
export function matchesFontFormat(data: Uint8Array, format: FontFormat): boolean {
  if (data.byteLength < 12 || data.byteLength > fontFileLimit) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const signature = view.getUint32(0);
  const woff = format === 'woff', woff2 = format === 'woff2';
  if (woff || woff2) {
    const flavor = view.getUint32(4);
    if (data.length < (woff2 ? 48 : 44) || signature !== (woff2 ? 0x774f4632 : 0x774f4646) ||
        (flavor !== trueType && flavor !== openType && flavor !== macTrueType) ||
        view.getUint32(8) !== data.length || view.getUint16(14) !== 0) return false;
  } else if (format === 'ttf' ? (signature !== trueType && signature !== macTrueType) : format !== 'otf' || signature !== openType) {
    return false;
  }
  const count = view.getUint16(woff || woff2 ? 12 : 4);
  if (!count || count > 4095 || ((woff || woff2) && view.getUint32(16) < 12 + count * 16)) return false;
  if (woff2) return woff2Tables(data, count, view.getUint32(20));
  const start = woff ? 44 : 12, stride = woff ? 20 : 16, directoryEnd = start + count * stride;
  if (directoryEnd > data.length) return false;
  const tags = new Set<number>();
  for (let i = start; i < directoryEnd; i += stride) {
    const tag = view.getUint32(i), offset = view.getUint32(i + (woff ? 4 : 8));
    const length = view.getUint32(i + (woff ? 8 : 12));
    if (tags.has(tag) || offset < directoryEnd || offset + length > data.length ||
        (woff && length > view.getUint32(i + 12))) return false;
    if (!woff && tag === head && (length < 54 || view.getUint32(offset + 12) !== 0x5f0f3cf5)) return false;
    tags.add(tag);
  }
  return tags.has(head) && tags.has(cmap) && tags.has(maxp);
}
