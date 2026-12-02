import type { Editor, ProjectData } from 'grapesjs';
import { createCore, migrateLegacy, readProject, snapshot } from './core';
import { commentsKey, validComments } from './comments';
import { clearCopiedVariantData, validVariantData } from '../shared/componentVariants';
import { validLargeBreakpoints } from '../shared/breakpoints';
import type { Snapshot } from '../shared/documents';
import { previewEntryLimit } from '../shared/sitePreview';
import { validVariableCollections } from './designVariables';
import { cmsFieldTypes, headingTags, lowerSlug, routePath, storageKey, type Collection, type Project, type SiteSettings } from './model';
import { downloadFile, pageRoute, previewSite, rewriteCssAssets, routesFor, safeUrl } from './render';
import { inertPageDocument } from './inertPageDocument';
import { encodeList, listValues } from './cmsValues';
import { validInteractions } from './interactions';
import { isHomePage, notFoundPath } from './pageLibrary';
import { codeEmbedType, customElementType, elementCode, validCustomTag } from './customElements';
import { imageSource, seedAssetLibrary } from './assets';
import { validPagePublicationSettings } from '../shared/pageSettings';
import { siteSeoError } from '../shared/siteSeo';
import { fontMime, siteFontsError, type SiteFontFamily } from '../shared/siteFonts';
import { mapSiteFontSources } from './siteFontStyles';
import { rewriteSiteMedia } from '../shared/siteMediaReferences';

export interface Backup {
  format: 'forma-project';
  version: 2;
  savedAt: string;
  data: ProjectData;
}

const plainObject = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const strings = (value: unknown): value is Record<string, string> => plainObject(value) && Object.values(value).every((item) => typeof item === 'string');
const legacyTags = new Set([...headingTags,
  ...'header nav main section div aside footer article p a span img hr form label input textarea button table tbody tr th td collection instance'.split(' '),
]);

function validLegacyNode(value: unknown): boolean {
  return plainObject(value) && typeof value.id === 'string' && typeof value.kind === 'string' && legacyTags.has(value.kind) && typeof value.name === 'string' &&
    strings(value.attrs) && Array.isArray(value.classes) && value.classes.every((key) => typeof key === 'string') &&
    plainObject(value.styles) && Object.values(value.styles).every(strings) &&
    Array.isArray(value.children) && value.children.every(validLegacyNode) &&
    (value.text === undefined || typeof value.text === 'string') &&
    (value.bindings === undefined || strings(value.bindings)) && (value.values === undefined || strings(value.values));
}

function validCollections(value: unknown) {
  return Array.isArray(value) && value.every((collection) => plainObject(collection) && typeof collection.id === 'string' &&
    typeof collection.name === 'string' && validNamedGroups(collection.fieldGroups) && Array.isArray(collection.fields) && collection.fields.every((field) => plainObject(field) &&
      typeof field.key === 'string' && typeof field.name === 'string' && cmsFieldTypes.some(type => type === field.type) &&
      (field.groupId === undefined || typeof field.groupId === 'string') && (field.required === undefined || typeof field.required === 'boolean') &&
      (field.type !== 'option' || (Array.isArray(field.options) && field.options.every(value => typeof value === 'string'))) &&
      (!['reference', 'references'].includes(String(field.type)) || typeof field.collectionId === 'string')) &&
    Array.isArray(collection.entries) && collection.entries.every((entry) => plainObject(entry) && typeof entry.id === 'string' &&
      typeof entry.slug === 'string' && Boolean(entry.slug) && lowerSlug(entry.slug) === entry.slug && strings(entry.values) &&
      (entry.archived === undefined || typeof entry.archived === 'boolean') && (entry.noIndex === undefined || typeof entry.noIndex === 'boolean')));
}

function validFolders(value: unknown) {
  if (value === undefined) return true;
  return Array.isArray(value) && value.every(folder => plainObject(folder) &&
    typeof folder.name === 'string' && !!folder.name.trim() && typeof folder.path === 'string' &&
    folder.path !== '/' && routePath(folder.path) === folder.path) && new Set(value.map(folder => folder.path)).size === value.length;
}
function validSite(value: unknown) {
  return plainObject(value) && typeof value.name === 'string' && typeof value.domain === 'string' &&
    (value.hosting === 'static' || value.hosting === 'vercel') && !siteSeoError(value.seo) && !siteFontsError(value.fonts) &&
    validCollections(value.collections) && validFolders(value.pageFolders) &&
    validNamedGroups(value.assetFolders) && validVariableCollections(value.variableCollections) && validLargeBreakpoints(value.largeBreakpoints) && (value.language === undefined || typeof value.language === 'string') &&
    (value.favicon === undefined || typeof value.favicon === 'string');
}
function validNamedGroups(value: unknown) {
  return value === undefined || (Array.isArray(value) && value.every(folder => plainObject(folder) &&
    typeof folder.id === 'string' && !!folder.id && typeof folder.name === 'string' && !!folder.name.trim()) &&
    new Set(value.map(folder => folder.id)).size === value.length);
}
function validPage(value: unknown): boolean {
  return plainObject(value) && validComments(value.comments) && typeof value.id === 'string' && Boolean(value.id) && typeof value.name === 'string' &&
    typeof value.path === 'string' && (value.kind === 'template' ? value.path === '' && !value.collectionId
      : value.kind === 'not-found' ? value.path === notFoundPath && !value.collectionId
      : value.kind === undefined && routePath(value.path) === value.path) &&
    typeof value.seoTitle === 'string' && typeof value.description === 'string' &&
    (value.collectionId === undefined || typeof value.collectionId === 'string') && validPagePublicationSettings(value);
}
export function verifyBackup(value: unknown): asserts value is Backup {
  if (!plainObject(value) || value.format !== 'forma-project' || value.version !== 2 ||
    typeof value.savedAt !== 'string' || !plainObject(value.data) || !Array.isArray(value.data.pages) || !value.data.pages.length ||
    !Array.isArray(value.data.styles) || !Array.isArray(value.data.assets) || !Array.isArray(value.data.symbols)) {
    throw new Error('El archivo no contiene un respaldo de Forma válido.');
  }
  const pages = value.data.pages;
  if (new Set(pages.map((page) => page?.id)).size !== pages.length) throw new Error('El respaldo contiene páginas duplicadas.');
  for (const [index, page] of pages.entries()) {
    const frame = page?.frames?.[0];
    if (typeof page?.id !== 'string' || !Array.isArray(page.frames) || page.frames.length !== 1 ||
      !frame?.component || frame.component.type !== 'wrapper' || !validComments(frame.component[commentsKey]) || !validPage(frame.component.formaPage) ||
      frame.component.formaPage.id !== page.id || (index === 0 && !validSite(frame.component.formaSite))) {
      throw new Error('Faltan datos de una página o del CMS en el respaldo.');
    }
  }
}

export function readLegacy(): Project | undefined {
  const data = localStorage.getItem(storageKey);
  if (data === null) return;
  return verifyLegacy(JSON.parse(data));
}

function verifyLegacy(value: unknown): Project {
  if (!plainObject(value) || value.version !== 1 || !validSite(value) ||
    !Array.isArray(value.pages) || !value.pages.length || !value.pages.every((page) => validPage(page) &&
      Array.isArray(page.nodes) && page.nodes.every(validLegacyNode)) ||
    !Array.isArray(value.components) || !value.components.every((item) => plainObject(item) && typeof item.id === 'string' &&
      typeof item.name === 'string' && Array.isArray(item.fields) && item.fields.every((field) => plainObject(field) &&
        typeof field.nodeId === 'string' && typeof field.label === 'string' && ['text', 'src', 'alt', 'href'].includes(String(field.prop))) &&
      validLegacyNode(item.root)) || !plainObject(value.classes)) {
    throw new Error('El archivo no contiene un proyecto anterior válido.');
  }
  return value as unknown as Project;
}

export function createBackup(editor: Editor): Backup {
  return { format: 'forma-project', version: 2, savedAt: new Date().toISOString(), data: snapshot(editor) };
}

function previewPriority(page: Project['pages'][number]) {
  if (isHomePage(page)) return 0;
  if (page.kind === 'not-found') return 3;
  return page.collectionId ? 2 : 1;
}

// Share the editor's renderer and offline bundle. The read-only model lives
// only until a representative page is found, even if the card leaves the screen.
export function* sitePreviewDocuments(backup: Snapshot, site: string) {
  verifyBackup(backup);
  const editor = createCore(undefined, sanitizeDocument({ ...backup.data, assets: [] }));
  try {
    const project = readProject(editor, { classRules: false });
    project.collections = project.collections.map(collection => ({ ...collection, entries: collection.entries.slice(0, previewEntryLimit) }));
    const pages = project.pages.filter(page => page.kind !== 'template').sort((a,b) => previewPriority(a) - previewPriority(b));
    for (const page of pages) {
      const output = previewSite(editor, project, pageRoute(project, page));
      const html = inertPageDocument(output, project.language, {
        thumbnail: true, pageStyles: true,
        viewCss: 'html{scrollbar-width:none}*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
      });
      yield rewriteSiteMedia(html, location.origin, (owner, sha, published, suffix) => {
        if (owner === site) return '/api/sites/' + owner + '/assets/' + sha + suffix;
        return published ? undefined : 'data:,';
      });
    }
  } finally { editor.destroy(); }
}

const dangerousTags = new Set(['script', 'iframe', 'object', 'embed', 'applet', 'meta', 'base', 'link', 'svg', 'math', 'style']);
const restrictedTypes = new Set(['script', 'iframe', 'svg', 'svg-in', 'video', 'map']);
const forbiddenKey = /^(?:__proto__|prototype|constructor)$/;
const unsafeAttribute = /^(?:srcdoc|on[a-z]+)$/i;
const urlNames = ['src', 'href', 'action', 'poster', 'formaction'];

function sanitizeMarkup(markup: string) {
  const fragment = document.createElement('template');
  fragment.innerHTML = markup;
  for (const node of fragment.content.querySelectorAll<HTMLElement>('*')) {
    if (dangerousTags.has(node.tagName.toLowerCase()) || node.tagName.toLowerCase() === 'template') { node.remove(); continue; }
    for (const key of node.getAttributeNames()) {
      const url = node.getAttribute(key) ?? '';
      if (unsafeAttribute.test(key) || (urlNames.includes(key) && url && !safeUrl(url, key === 'src' || key === 'poster'))) node.removeAttribute(key);
    }
  }
  return fragment.innerHTML;
}

export function sanitizeDocument(data: ProjectData): ProjectData {
  const sanitized: ProjectData = JSON.parse(JSON.stringify(data), (key, value) => forbiddenKey.test(key) ? undefined : value);
  const component = (value: unknown): unknown => {
    if (typeof value === 'string') return sanitizeMarkup(value);
    if (Array.isArray(value)) return value.map(component);
    if (!plainObject(value)) return value;
    if (typeof value.__symbol === 'string') clearCopiedVariantData(value,true);
    if (!validVariantData(value)) throw new Error('El respaldo contiene una variante de componente no válida.');
    if (value.formaInteractions !== undefined && !validInteractions(value.formaInteractions)) {
      throw new Error('El respaldo contiene una interacción con propiedades o tiempos no válidos.');
    }
    if ((typeof value.tagName === 'string' && dangerousTags.has(value.tagName.toLowerCase())) ||
      (typeof value.type === 'string' && restrictedTypes.has(value.type))) {
      throw new Error('El respaldo contiene un componente activo no admitido.');
    }
    if (value.type === customElementType && value.tagName !== undefined && (typeof value.tagName !== 'string' || !validCustomTag(value.tagName))) {
      throw new Error('El elemento personalizado contiene una etiqueta no válida.');
    }
    if (value.type === codeEmbedType) value.formaCode = elementCode(value.formaCode);
    for (const key of ['script', 'script-export', 'script-props', 'scriptProps', 'formaMoveNode']) delete value[key];
    if (plainObject(value.attributes)) {
      for (const [key, raw] of Object.entries(value.attributes)) {
        if (unsafeAttribute.test(key)) delete value.attributes[key];
        else if (urlNames.includes(key) && typeof raw === 'string') value.attributes[key] = safeUrl(raw, key === 'src' || key === 'poster');
      }
    }
    if (value.type !== 'textnode' && typeof value.content === 'string' && value.content.includes('<')) value.content = sanitizeMarkup(value.content);
    if (value.type === 'data-variable' && plainObject(value.dataResolver)) value.dataResolver.asPlainText = true;
    for (const key of ['components', 'head', 'docEl']) if (key in value) value[key] = component(value[key]);
    return value;
  };
  for (const page of sanitized.pages) for (const frame of page.frames) frame.component = component(frame.component);
  sanitized.symbols = component(sanitized.symbols);
  sanitized.assets = sanitized.assets.flatMap((asset: unknown) => {
    const src = imageSource(typeof asset === 'string' ? asset : plainObject(asset) ? asset.src : undefined);
    return src ? [plainObject(asset) ? { ...asset, src } : src] : [];
  });
  return sanitized;
}

export function convertLegacy(project: Project) {
  const editor = createCore();
  try {
    migrateLegacy(editor, project);
    const backup = createBackup(editor);
    seedAssetLibrary(backup.data);
    return backup;
  } finally { editor.destroy(); }
}

export function parseBackup(text: string) {
  const parsed: unknown = JSON.parse(text);
  if (plainObject(parsed) && parsed.version === 1) return convertLegacy(verifyLegacy(parsed));
  verifyBackup(parsed);
  const data = sanitizeDocument(parsed.data);
  const probe = createCore(undefined, data);
  try {
    const project = readProject(probe);
    if (project.pages.length !== parsed.data.pages.length) throw new Error('El plano del proyecto está incompleto.');
    const paths = routesFor(project).map(({ path }) => path);
    if (new Set(paths).size !== paths.length || !paths.includes('/')) throw new Error('El respaldo contiene rutas duplicadas o carece de una página de inicio.');
    return { ...parsed, data: snapshot(probe) };
  } finally { probe.destroy(); }
}

export function backupSettings(backup: Backup): SiteSettings {
  const { name, domain, hosting, language, favicon, seo, fonts } = backup.data.pages[0].frames[0].component.formaSite;
  return { name, domain, hosting, language, favicon, seo, fonts };
}

export function applyBackupSettings(backup: Backup, settings: SiteSettings): Backup {
  const [page, ...otherPages] = backup.data.pages;
  const [frame] = page.frames;
  const component = { ...frame.component, formaSite: { ...frame.component.formaSite, ...settings } };
  return {
    ...backup, savedAt: new Date().toISOString(),
    data: { ...backup.data, pages: [{ ...page, frames: [{ ...frame, component }] }, ...otherPages] },
  };
}

function fileData(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

type AssetScope = { siteId: string; mode?: 'preview'; signal: AbortSignal } | { siteId: string; mode: 'backup' };

export async function embedBackupAssets(backup: Backup, scope?: AssetScope, cancel?: AbortSignal): Promise<Backup> {
  const preview = scope?.mode === 'backup' ? undefined : scope;
  const signal = preview?.signal ?? cancel;
  signal?.throwIfAborted();
  const local = new Map<string, Promise<string>>();
  function asset(value: string) {
    let url: URL;
    try { url = new URL(value, window.location.href); } catch { return Promise.resolve(value); }
    if (url.origin !== window.location.origin || !/^https?:$/.test(url.protocol)) return Promise.resolve(value);
    if (preview) {
      if (!url.pathname.startsWith('/api/')) return Promise.resolve(value);
      const match = /^\/api\/sites\/([\w-]+)\/assets\/[a-f0-9]{64}$/.exec(url.pathname);
      if (match?.[1] !== preview.siteId) return Promise.resolve('');
    }
    let embedded = local.get(url.href);
    if (!embedded) {
      const timeout = AbortSignal.timeout(9000);
      embedded = fetch(url.href, {
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        redirect: preview ? 'error' : 'follow',
      }).then(async (response) => {
        const blob = await response.blob();
        if (!response.ok || !/^(image\/|font\/|application\/font-woff|video\/(mp4|webm))/.test(blob.type)) throw new Error(`No se pudo incluir ${url.pathname} en el respaldo.`);
        return fileData(blob);
      });
      local.set(url.href, embedded);
    }
    return embedded;
  }
  async function embedCollection(collection: Collection): Promise<Collection> {
    const images = collection.fields.filter(field => field.type === 'image' || field.type === 'images');
    const entries = await Promise.all(collection.entries.map(async entry => {
      const values = { ...entry.values };
      for (const field of images) {
        const value = values[field.key];
        if (value) values[field.key] = field.type === 'image' ? await asset(value) :
          encodeList(await Promise.all(listValues(value).map(asset)));
      }
      return { ...entry, values };
    }));
    return { ...collection, entries };
  }
  async function portableSnippet(text: string, siteId: string) {
    const media = new Map<string, Promise<string>>();
    rewriteSiteMedia(text, window.location.origin, (owner, sha) => {
      if (owner === siteId && !media.has(sha)) media.set(sha, asset('/api/sites/' + siteId + '/assets/' + sha));
      return undefined;
    });
    if (!media.size) return text;
    const data = new Map(await Promise.all([...media].map(async ([sha, image]) => [sha, await image] as const)));
    return rewriteSiteMedia(text, window.location.origin, (owner, sha) => owner === siteId ? data.get(sha) : undefined);
  }
  async function embed(value: unknown, key = ''): Promise<unknown> {
    if (key === commentsKey) return value;
    if (key === 'formaCode') return elementCode(value);
    if (key === 'formaPage' && plainObject(value)) {
      if (scope?.mode !== 'backup' || !plainObject(value.customCode)) return value;
      const code = { ...value.customCode };
      for (const slot of ['head', 'body']) {
        if (typeof code[slot] === 'string') code[slot] = await portableSnippet(code[slot], scope.siteId);
      }
      return { ...value, customCode: code };
    }
    if (key === 'formaSite' && plainObject(value) && Array.isArray(value.collections)) {
      // CMS links and literal text can also start with /media/. Only its image fields contain images.
      const favicon = imageSource(value.favicon);
      const fonts = value.fonts as SiteFontFamily[] | undefined;
      const embedded = fonts && await mapSiteFontSources(fonts, async file => {
        if (scope && file.src.startsWith('/') && !file.src.startsWith('/api/sites/'+scope.siteId+'/assets/'))
          throw new Error('La fuente pertenece a otro sitio.');
        const src = await asset(file.src);
        if (!src.startsWith('data:' + fontMime[file.format] + ';base64,')) throw new Error('No se pudo incluir el archivo de fuente en el respaldo.');
        return src;
      });
      return { ...value, ...(embedded && {fonts:embedded}),
        favicon: favicon ? await asset(favicon) : undefined, collections: await Promise.all(value.collections.map(embedCollection)) };
    }
    if (Array.isArray(value)) return Promise.all(value.map((item) => embed(item)));
    if (plainObject(value)) return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([name, item]) => [name, await embed(item, name)])));
    if (typeof value !== 'string') return value;
    if (value.startsWith('/media/') || (['src', 'poster'].includes(key) && value && !value.startsWith('data:'))) return asset(value);
    if (value.includes('url(')) {
      const pending = new Map<string, Promise<string>>();
      const css = rewriteCssAssets(value, (src) => {
        const marker = `__ASSET_${pending.size}__`;
        pending.set(marker, asset(src));
        return marker;
      });
      let resolved = css;
      for (const [marker, file] of pending) resolved = resolved.replace(marker, await file);
      return resolved;
    }
    return value;
  }
  const { assets, ...projectData } = backup.data;
  const [contents, library] = await Promise.all([
    embed(projectData),
    Promise.all(assets.map((entry: unknown) => embed(entry, 'src').catch(() => entry))),
  ]);
  return { ...backup, data: { ...contents as Record<string, unknown>, assets: library } };
}

export async function downloadBackup(backup: Backup, name: string, siteId?: string) {
  const portable = await embedBackupAssets(backup, siteId ? { siteId, mode: 'backup' } : undefined);
  downloadFile(new Blob([JSON.stringify(portable)], { type: 'application/json' }), `${lowerSlug(name) || 'sitio'}.forma.json`);
}
