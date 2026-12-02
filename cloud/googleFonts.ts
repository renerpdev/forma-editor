import {
  googleFontFamilyId, maxGoogleFontFilesPerImport, type GoogleFontCatalogEntry, type GoogleFontDetail,
  type GoogleFontSelection, type GoogleFontVariant,
} from '../shared/googleFonts';
import { canManageSiteSettings } from '../shared/roles';
import {
  fontFileLimit, fontMime, matchesFontFormat, validFontFamilyName, validUnicodeRange,
  type SiteFontFace, type SiteFontFamily,
} from '../shared/siteFonts';
import { storeFontAsset } from './assets';
import snapshot from './googleFontCatalog.json';
import { body, bytes, HttpError, json, roleFor, type Actor, type Env } from './types';

const api = 'https://api.fontsource.org/v1/fonts';
const cdn = 'https://cdn.jsdelivr.net';
const metadataLimit = 2 * 1024 * 1024;
const batchBytesLimit = 20 * 1024 * 1024;
const slug = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const validWeight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 1000;
const invalidProvider = () => new HttpError(502, 'El proveedor de fuentes devolvió un recurso no válido.');
const unavailable = () => new HttpError(503, 'El proveedor de fuentes no está disponible. Vuelve a intentarlo.');
const invalidSelection = () => new HttpError(400, 'Selecciona variantes y subconjuntos válidos para la fuente.');
const missingFile = () => new HttpError(422, 'La fuente no ofrece todos los pesos, estilos y subconjuntos seleccionados.');
const variantKey = (v: GoogleFontVariant) => v.weight + '/' + v.style;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

type Resource = 'json' | 'license' | 'woff2';
const allowedTypes: Record<Resource, string[]> = {
  json: ['application/json'],
  license: ['text/plain'],
  woff2: [fontMime.woff2, 'application/font-woff2', 'application/octet-stream'],
};

async function download(url: string, kind: Resource, limit: number, lookup = false) {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { Accept: allowedTypes[kind].join(', ') },
    });
  } catch {
    throw unavailable();
  }
  const mime = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (response.status !== 200 || !mime || !allowedTypes[kind].includes(mime)) {
    await response.body?.cancel();
    if (lookup && response.status === 404) throw new HttpError(404, 'La familia no está en el catálogo de Google Fonts.');
    if (response.status === 429 || response.status >= 500) throw unavailable();
    throw invalidProvider();
  }
  try {
    if (Number(response.headers.get('Content-Length')) > limit) await response.body?.cancel();
    return await bytes(response, limit);
  } catch (error) {
    if (error instanceof HttpError && error.status === 413) {
      if (kind === 'woff2') throw new HttpError(413, 'Los archivos superan el tamaño permitido. Selecciona menos variantes o subconjuntos.');
      throw invalidProvider();
    }
    throw unavailable();
  }
}

async function providerJson(url: string, lookup = false): Promise<unknown> {
  const data = await download(url, 'json', metadataLimit, lookup);
  try {
    return JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw invalidProvider();
  }
}

async function catalog(): Promise<GoogleFontCatalogEntry[]> {
  try {
    const list = await providerJson(api + '?type=google');
    if (!Array.isArray(list)) throw invalidProvider();
    const families = new Map<string, GoogleFontCatalogEntry>();
    for (const item of list) {
      const { id, family, type } = record(item);
      if (type === 'google' && slug(id) && validFontFamilyName(family)) families.set(id, { id, family });
    }
    if (!families.size) throw invalidProvider();
    return [...families.values()].sort((a, b) => a.family.localeCompare(b.family, 'en'));
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    // Each ID matched the lowercased, hyphenated family name when the snapshot was taken.
    return snapshot.families.map(family => ({ id: family.toLowerCase().replaceAll(' ', '-'), family }));
  }
}

interface ProviderFile {
  url: string;
  subset: string;
  unicodeRange?: string;
}
interface ProviderFont {
  detail: GoogleFontDetail;
  version: string;
  licenseName: string;
  files: Map<string, Map<string, ProviderFile>>;
}

async function providerFont(id: string): Promise<ProviderFont> {
  const info = record(await providerJson(api + '/' + id, true));
  if (info.id !== id || info.type !== 'google') throw new HttpError(404, 'La familia no está en el catálogo de Google Fonts.');
  const { family, category, license, npmVersion, subsets } = info;
  if (!validFontFamilyName(family) || !slug(category) || typeof license !== 'string' ||
      !/^[a-z0-9][a-z0-9.-]{0,79}$/i.test(license) || typeof npmVersion !== 'string' ||
      !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(npmVersion) || !Array.isArray(subsets)) throw invalidProvider();

  const declaredSubsets = [...new Set(subsets.filter(slug))];
  const ranges = record(info.unicodeRange);
  const files: ProviderFont['files'] = new Map();
  const variants: GoogleFontDetail['variants'] = [];
  const offeredSubsets = new Set<string>();
  for (const [key, byStyle] of Object.entries(record(info.variants))) {
    const weight = Number(key);
    if (!validWeight(weight) || key !== String(weight)) continue;
    for (const style of ['normal', 'italic'] as const) {
      const bySubset = record(record(byStyle)[style]);
      const available = new Map<string, ProviderFile>();
      for (const subset of declaredSubsets) {
        // Match the versioned provider path exactly. Never fetch arbitrary URLs from a catalog response.
        const url = cdn + '/fontsource/fonts/' + id + '@' + npmVersion + '/' + subset + '-' + weight + '-' + style + '.woff2';
        if (record(record(bySubset[subset]).url).woff2 !== url) continue;
        const range = ranges[subset];
        if (range !== undefined && !validUnicodeRange(range)) throw invalidProvider();
        available.set(subset, { url, subset, ...(range === undefined ? {} : { unicodeRange: range }) });
        offeredSubsets.add(subset);
      }
      if (available.size) {
        variants.push({ weight, style });
        files.set(variantKey({ weight, style }), available);
      }
    }
  }
  if (!variants.length) throw invalidProvider();
  const offered = declaredSubsets.filter(subset => offeredSubsets.has(subset));
  for (const variant of variants) {
    const available = files.get(variantKey(variant));
    if (available && available.size < offered.length) variant.subsets = [...available.keys()];
  }
  const defaultSubset = typeof info.defSubset === 'string' && offeredSubsets.has(info.defSubset) ? info.defSubset : offered[0];
  return {
    version: npmVersion, licenseName: license, files,
    detail: { id, family, category, variants, subsets: offered, defaultSubset },
  };
}

function readSelection(input: unknown): GoogleFontSelection {
  const { fontId, variants, subsets } = record(input);
  if (!slug(fontId) || !Array.isArray(variants) || !variants.length || !Array.isArray(subsets) || !subsets.length)
    throw invalidSelection();
  if (variants.length * subsets.length > maxGoogleFontFilesPerImport)
    throw new HttpError(413, 'Cada importación admite hasta ' + maxGoogleFontFilesPerImport + ' archivos de fuentes.');
  if (!subsets.every(slug) || new Set(subsets).size !== subsets.length) throw invalidSelection();
  const selected = variants.map((value): GoogleFontVariant => {
    const { weight, style } = record(value);
    if (!validWeight(weight) || (style !== 'normal' && style !== 'italic')) throw invalidSelection();
    return { weight, style };
  });
  if (new Set(selected.map(variantKey)).size !== selected.length) throw invalidSelection();
  return { fontId, variants: selected, subsets };
}

function fallbackFor(category: string) {
  if (category === 'monospace' || category === 'serif') return [category];
  return [category === 'handwriting' ? 'cursive' : 'sans-serif'];
}

async function importFont(env: Env, site: string, actor: Actor, selection: GoogleFontSelection): Promise<SiteFontFamily> {
  const { fontId, variants, subsets } = selection;
  const { detail, version, licenseName, files } = await providerFont(fontId);
  const faces: SiteFontFace[] = variants.map(variant => ({ ...variant, display: 'swap', files: [] }));
  const selected = variants.flatMap((variant, index) => subsets.map(subset => {
    const file = files.get(variantKey(variant))?.get(subset);
    if (!file) throw missingFile();
    return { face: faces[index], file };
  }));
  const licenseBytes = await download(cdn + '/npm/@fontsource/' + fontId + '@' + version + '/LICENSE', 'license', 65536);
  let licenseText: string;
  try {
    licenseText = new TextDecoder('utf-8', { fatal: true }).decode(licenseBytes);
  } catch {
    throw invalidProvider();
  }
  if (!licenseText.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(licenseText)) throw invalidProvider();

  // Finish validating the bounded batch before registering any file. Storage writes are content-addressed on retry.
  const downloads = [];
  let remaining = batchBytesLimit;
  for (const { file, face } of selected) {
    const data = await download(file.url, 'woff2', Math.min(remaining, fontFileLimit));
    if (!matchesFontFormat(data, 'woff2')) throw invalidProvider();
    remaining -= data.byteLength;
    downloads.push({ file, face, data });
  }
  for (const { file, face, data } of downloads) {
    const asset = await storeFontAsset(env, site, actor, data, 'woff2');
    face.files.push({ ...asset, subset: file.subset, ...(file.unicodeRange ? { unicodeRange: file.unicodeRange } : {}) });
  }
  return {
    id: googleFontFamilyId(fontId), name: detail.family, source: 'google', fallback: fallbackFor(detail.category), faces,
    license: { name: licenseName, text: licenseText },
  };
}

export async function googleFontsRoute(req: Request, env: Env, actor: Actor, site: string, path: string[]) {
  await roleFor(env.DB, actor.id, site, canManageSiteSettings);
  if (path[0] === 'catalog' && (path.length === 1 || (path.length === 2 && slug(path[1])))) {
    if (req.method !== 'GET') throw new HttpError(405, 'Método no admitido.');
    return path.length === 1 ? json({ families: await catalog() }) : json((await providerFont(path[1])).detail);
  }
  if (path.length === 1 && path[0] === 'google') {
    if (req.method !== 'POST') throw new HttpError(405, 'Método no admitido.');
    return json({ family: await importFont(env, site, actor, readSelection(await body(req, 8192))) });
  }
  throw new HttpError(404, 'Ruta no disponible.');
}
