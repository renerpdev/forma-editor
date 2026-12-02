import type { Asset, ComponentDefinition, Editor, ProjectData } from 'grapesjs';
import type { AssetFolder, Collection } from './model';
import { rewriteCssAssets, safeUrl } from './render';
import { listValues } from './cmsValues';
import { readImageFile } from './imageFile';

export const assetEvents = 'asset:add asset:remove asset:update';

export function trackAssets(editor: Editor) {
  const assets = editor.AssetManager.getAll();
  const track = (asset: Asset) => {
    const src = asset.getSrc();
    if (asset.getType() !== 'image' || typeof src !== 'string') return;
    // GrapesJS tracks additions through the collection and opts into each model's changes.
    asset.set({
      _undo: ['name', 'formaFolder'],
      name: asset.get('name') || imageName(src),
      formaFolder: asset.get('formaFolder') || '',
    }, { silent: true });
  };
  assets.on('add', track);
  assets.on('reset', () => assets.each(track));
  assets.each(track);
  editor.UndoManager.add(assets);
}

interface ImageInput {
  src: string;
  name?: string;
  folder?: string;
  size?: number;
}

export interface ImageAsset extends ImageInput {
  id: string;
  name: string;
}

export function imageSource(value: unknown) {
  if (typeof value !== 'string') return '';
  const src = safeUrl(value, true);
  if (!src || /^[#?]/.test(src) || /[\u0000-\u001f\u007f]/.test(src)) return '';
  if (/^data:/i.test(src)) return /^data:image\//i.test(src) ? src : '';
  try {
    const url = new URL(src, 'https://forma.invalid');
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? src : '';
  } catch {
    return '';
  }
}

export function imageName(src: string, fallback = 'Imagen cargada') {
  if (/^data:/i.test(src)) {
    const extension = src.slice(11, src.indexOf(';')).replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    return extension ? `${fallback}.${extension}` : fallback;
  }
  const file = src.split(/[?#]/)[0].split('/').filter(Boolean).at(-1);
  try { return file ? decodeURIComponent(file) : 'Imagen enlazada'; }
  catch { return file ?? 'Imagen enlazada'; }
}

export function readImageAsset(asset?: Asset) {
  const src = asset?.getType() === 'image' ? imageSource(asset.getSrc()) : '';
  if (!asset || !src) return;
  const { name, formaFolder, formaSize } = asset.attributes;
  return {
    id: asset.cid, src,
    name: typeof name === 'string' && name.trim() ? name : imageName(src),
    folder: typeof formaFolder === 'string' && formaFolder ? formaFolder : undefined,
    size: typeof formaSize === 'number' && formaSize > 0 ? formaSize : undefined,
  } satisfies ImageAsset;
}

export function imageAssets(editor: Editor) {
  return editor.AssetManager.getAll().models.flatMap((asset: Asset) => {
    const image = readImageAsset(asset);
    return image ? [image] : [];
  });
}

export function addImageAssets(editor: Editor, images: ImageInput[]) {
  const manager = editor.AssetManager;
  const known = new Set(manager.getAll().map((asset: Asset) => asset.getSrc()));
  const sources = new Set<string>();
  let duplicates = 0;
  const entries = images.flatMap(({ src: raw, name, folder, size }) => {
    const src = imageSource(raw);
    if (!src) return [];
    sources.add(src);
    if (known.has(src)) { duplicates += 1; return []; }
    known.add(src);
    return [{ type: 'image', src, name: name?.trim() || imageName(src), formaFolder: folder, formaSize: size }];
  });
  if (entries.length) manager.add(entries);
  return { sources: [...sources], added: entries.length, duplicates };
}

export async function readImageFiles(files: File[], folder?: string) {
  const images: ImageInput[] = [];
  const errors: string[] = [];
  for (const file of files) {
    try {
      images.push({ src: await readImageFile(file), name: file.name, size: file.size, folder });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo leer la imagen.';
      errors.push(`${file.name || 'Imagen'} · ${message}`);
    }
  }
  return { images, errors };
}

export function seedAssetLibrary(data: ProjectData) {
  const site = data.pages?.[0]?.frames?.[0]?.component?.formaSite as
    { collections?: Collection[]; assetFolders?: AssetFolder[] } | undefined;
  // Older snapshots have no library metadata. Scan them once so somebody
  // can remove an entry without re-importing it from the canvas on reload.
  if (!site || site.assetFolders !== undefined) return;
  site.assetFolders = [];
  const assets = data.assets ??= [];
  const known = new Set(assets.map((asset: string | ImageInput) => imageSource(typeof asset === 'string' ? asset : asset?.src)));
  let embedded = 0;
  function include(value: unknown) {
    const src = imageSource(value);
    if (!src || known.has(src)) return;
    known.add(src);
    const name = /^data:/i.test(src) ? imageName(src, `Imagen cargada ${++embedded}`) : imageName(src);
    assets.push({ type: 'image', src, name });
  }
  function backgrounds(style: unknown) {
    if (!style || typeof style !== 'object') return;
    const rules = style as Record<string, unknown>;
    for (const value of [rules.background, rules['background-image']]) {
      if (typeof value === 'string') rewriteCssAssets(value, src => { include(src); return src; });
    }
  }
  function walk(node: ComponentDefinition | string) {
    if (!node || typeof node !== 'object') return;
    if (node.tagName === 'img' || node.type === 'image') include(node.attributes?.src ?? node.src);
    backgrounds(node.style);
    if (Array.isArray(node.components)) node.components.forEach(walk);
  }
  for (const page of data.pages) for (const frame of page.frames ?? []) walk(frame.component);
  for (const symbol of data.symbols ?? []) walk(symbol);
  for (const rule of data.styles ?? []) backgrounds(rule?.style);
  for (const collection of site.collections ?? []) for (const field of collection.fields) {
    if (field.type === 'image') collection.entries.forEach(entry => include(entry.values[field.key]));
    if (field.type === 'images') collection.entries.forEach(entry => listValues(entry.values[field.key]).forEach(include));
  }
}
