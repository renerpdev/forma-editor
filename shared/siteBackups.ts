import { cmsProps, customAttributesKey, listFilterAttributes, readCustomAttributes, selectCollectionAttribute } from './elementBindings';
import { assemble, type DocumentMap, type Snapshot } from './documents';

export type SiteBackupKind = 'manual' | 'automatic' | 'before-restore' | 'publication' | 'staging' | 'preview';

export interface SiteBackup {
  id: string;
  kind: SiteBackupKind;
  createdAt: number;
  revision: number;
  pages: number | null;
  styles: number | null;
  elements: number | null;
  entries: number | null;
}

export interface SiteBackupPage {
  backups: SiteBackup[];
  nextCursor: string | null;
  revision: number;
}

export interface SiteBackupPreview { snapshot: Snapshot }
export interface SiteBackupCreated { backup: SiteBackup }
export interface SiteBackupRestored { revision: number; previousBackupId: string }

// The API returns a renderable version, while the complete editable archive stays in R2.
export function previewSiteBackup(map: DocumentMap, savedAt: number): Snapshot {
  const snapshot = assemble({
    ...map, 'design/assets': '[]',
    settings: JSON.stringify({ domain: '', hosting: 'static', ...JSON.parse(map.settings) }),
  }, new Date(savedAt).toISOString());
  const data = snapshot.data;
  const site = data.pages[0].frames[0].component.formaSite;
  if (site.seo) site.seo = { canonicalBase: site.seo.canonicalBase, allowIndexing: site.seo.allowIndexing };
  const pages = data.pages.filter((page: PageDocument) => page.frames[0].component.formaPage?.kind !== 'template');
  if (pages.length) data.pages = pages;
  data.pages[0].frames[0].component.formaSite = site;
  delete site.assetFolders;
  const collections = site.collections as CollectionDocument[];
  const fields = new Map<string, Set<string>>();
  const mark = (id: string, key?: string) => {
    if (!id) return;
    let selected = fields.get(id);
    if (!selected) { selected = new Set(); fields.set(id, selected); }
    if (key) selected.add(key);
  };
  const symbols = new Map<string, ComponentDocument>();
  for (const symbol of data.symbols) {
    const nodes = [symbol];
    while (nodes.length) {
      const node = nodes.pop();
      if (!node || typeof node !== 'object') continue;
      const id = node.attributes?.id ?? node.id;
      if (typeof id === 'string') symbols.set(id, symbol);
      if (Array.isArray(node.components)) for (const child of node.components) nodes.push(child);
    }
  }
  const bindingNames = new Set<string>(cmsProps);
  function markCustom(scope: string, encoded: unknown) {
    for (const row of readCustomAttributes(encoded)) { mark(scope,row.nameField); mark(scope,row.valueField); }
  }
  const reachable = new Map<ComponentDocument, Set<string>>();
  const pending: { node: ComponentDocument | string; context: string }[] = [];
  for (const page of data.pages as PageDocument[]) {
    const root = page.frames[0].component, context = root.formaPage?.collectionId ?? '';
    mark(context, 'summary');
    pending.push({ node: root, context });
  }
  while (pending.length) {
    const { node, context } = pending.pop()!;
    if (typeof node === 'string') {
      // Some older component trees contain raw repeater HTML.
      const scopes = new Set([context]);
      for (const [tag] of node.matchAll(/<[a-z][\w-]*\b(?:"[^"]*"|'[^']*'|[^'"<>])*>/gi)) {
        const source = /\bdata-forma-collection\s*=\s*["']?([\w-]+)/i.exec(tag)?.[1];
        if (source) {
          scopes.add(source);
          mark(source, /\bdata-forma-filter-field\s*=\s*["']?([\w-]+)/i.exec(tag)?.[1]);
        }
        const options = /\bdata-forma-options-collection\s*=\s*["']?([\w-]+)/i.exec(tag)?.[1];
        if (options) mark(options);
      }
      for (const scope of scopes) {
        mark(scope);
        for (const match of node.matchAll(/\bdata-forma-bind-([\w-]+)\s*=\s*["']?([\w-]+)/gi))
          if (bindingNames.has(match[1].toLowerCase())) mark(scope,match[2]);
        for (const match of node.matchAll(/\bdata-forma-custom-attributes\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi))
          markCustom(scope,match[1] ?? match[2] ?? match[3]);
      }
      continue;
    }
    if (!node || typeof node !== 'object') continue;
    const attrs = node.attributes ?? {};
    const source = attrs['data-forma-collection'] ?? context;
    mark(source);
    mark(source, attrs[listFilterAttributes.field]);
    if (attrs[selectCollectionAttribute]) mark(attrs[selectCollectionAttribute]);
    // A list's own element uses the enclosing record. Its children repeat records from its source.
    for (const prop of cmsProps) mark(context,attrs['data-forma-bind-'+prop]);
    markCustom(context,attrs[customAttributesKey]);
    for (const key of ['title','description','image'])
      mark(source, attrs['data-forma-' + key]);
    const path = node.dataResolver?.path;
    if (typeof path === 'string') mark(source, /^(?:values\.|forma-record\.current\.)(.+)$/.exec(path)?.[1]);
    const main = node.__symbol && symbols.get(node.__symbol);
    if (main && !reachable.get(main)?.has(source)) {
      const scopes = reachable.get(main) ?? new Set<string>();
      scopes.add(source); reachable.set(main,scopes); pending.push({node:main,context:source});
    }
    const children = Array.isArray(node.components) ? node.components : [node.components];
    for (const child of children) if (child) pending.push({ node:child, context:source });
    if (typeof node.content === 'string' && node.content.includes('data-forma-')) pending.push({node:node.content,context:source});
  }
  data.symbols = data.symbols.filter((symbol: ComponentDocument) => reachable.has(symbol));
  // Forma rebuilds both derived record sources from the projected CMS when opening this preview.
  if (Array.isArray(data.dataSources))
    data.dataSources = data.dataSources.filter((source: { id: string }) => source.id !== 'forma-record' && source.id !== 'forma-lists');
  const references = new Map<string, Set<string>>();
  for (const collection of collections) {
    const selected = fields.get(collection.id);
    if (!selected) continue;
    for (const field of collection.fields) {
      if (!field.collectionId || !selected.has(field.key) || !['reference','references'].includes(field.type)) continue;
      for (const entry of collection.entries) {
        const raw = entry.values[field.key];
        if (!raw) continue;
        let ids: unknown = [raw];
        if (field.type === 'references') {
          try { ids = JSON.parse(raw); } catch { continue; }
        }
        if (!Array.isArray(ids)) continue;
        const allowed = references.get(field.collectionId) ?? new Set<string>();
        for (const id of ids) if (typeof id === 'string') allowed.add(id);
        references.set(field.collectionId,allowed);
      }
    }
  }
  site.collections = collections.flatMap(collection => {
    const bound = fields.get(collection.id), ids = references.get(collection.id);
    if (!bound && !ids?.size) return [];
    const keys = new Set(bound), label = collection.fields.find(field => field.type === 'text');
    if (label) keys.add(label.key); // Page titles, legacy repeaters and reference labels use the first text field.
    return [{ ...collection, fields: collection.fields.filter(field => keys.has(field.key)),
      entries: collection.entries.filter(entry => bound || ids?.has(entry.id)).map(entry => ({
        ...entry, values: Object.fromEntries(Object.entries(entry.values).filter(([key]) => keys.has(key))),
      })) }];
  });
  return snapshot;
}

interface ComponentDocument {
  id?: string;
  attributes?: Record<string, string>;
  __symbol?: string;
  formaPage?: { kind?: string; collectionId?: string };
  dataResolver?: { path?: string };
  components?: string | (ComponentDocument | string)[];
  content?: string;
}
interface PageDocument { frames: { component: ComponentDocument }[] }
interface CollectionDocument {
  id: string;
  fields: { key: string; type: string; collectionId?: string }[];
  entries: { id: string; values: Record<string, string> }[];
}
