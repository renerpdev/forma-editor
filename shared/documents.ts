import { mergeResource } from './mergeResource';
// The editor's JSON model is extensible. Resource keys define the authorization and conflict boundaries.
export type DocumentMap = Record<string, string>;
export interface Resource {
  key: string;
  rev: number;
  value: string | null;
}
export interface Edit {
  key: string;
  base: number;
  value: string | null;
}
export const syncEditByteLimit = 1_600_000;
const editEncoder = new TextEncoder();
export function syncEditBytes(edit: Edit): number {
  return editEncoder.encode(JSON.stringify(edit)).length;
}
export interface Snapshot {
  format: 'forma-project';
  version: 2;
  savedAt: string;
  data: Record<string, any>;
}
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export const settingNames = ['name', 'domain', 'hosting', 'language', 'favicon', 'seo', 'fonts'];
export function split(snapshot: Snapshot): DocumentMap {
  const map: DocumentMap = Object.create(null);
  const put = (k: string, v: unknown) => {
    map[k] = JSON.stringify(v);
  };
  const { pages, ...parts } = snapshot.data;
  for (const [key, value] of Object.entries(parts)) put('design/' + key, value);
  put(
    'pages',
    pages.map((p: any) => p.id),
  );
  for (const page of pages) {
    const frame = page.frames[0];
    const { formaSite, formaComments, ...root } = frame.component;
    put('page/' + page.id, { ...page, frames: [{ ...frame, component: root }] });
    for (const thread of formaComments ?? []) {
      const { messages, ...meta } = thread;
      put('thread/' + page.id + '/' + thread.id, meta);
      for (const msg of messages) put('message/' + page.id + '/' + thread.id + '/' + msg.id, msg);
    }
    if (!formaSite) continue;
    const { collections, ...site } = formaSite;
    put('settings', Object.fromEntries(Object.entries(site).filter(([k]) => settingNames.includes(k))));
    put(
      'design/site',
      Object.fromEntries(Object.entries(site).filter(([k]) => !settingNames.includes(k))),
    );
    put(
      'collections',
      (collections ?? []).map((c: any) => c.id),
    );
    for (const collection of collections ?? []) {
      const { entries, ...schema } = collection;
      put('schema/' + schema.id, schema);
      put(
        'entries/' + schema.id,
        entries.map((e: any) => e.id),
      );
      for (const entry of entries) put('entry/' + schema.id + '/' + entry.id, entry);
    }
  }
  return map;
}
export function assemble(map: DocumentMap, savedAt = new Date().toISOString()): Snapshot {
  const get = (key: string, fallback?: any) => (own(map, key) ? JSON.parse(map[key]) : fallback);
  const data: Record<string, any> = { styles: [], assets: [], symbols: [] };
  const threads = new Map<string, any>(),
    byPage = new Map<string, any[]>();
  for (const [key, value] of Object.entries(map)) {
    const [kind, part, id] = key.split('/');
    if (kind === 'design' && part !== 'site') data[part] = JSON.parse(value);
    if (kind === 'thread') {
      const thread = { ...JSON.parse(value), messages: [] };
      threads.set(part + '/' + id, thread);
      const page = byPage.get(part) ?? [];
      page.push(thread);
      byPage.set(part, page);
    }
  }
  for (const [key, value] of Object.entries(map))
    if (key.startsWith('message/')) {
      const [, page, thread] = key.split('/');
      threads.get(page + '/' + thread)?.messages.push(JSON.parse(value));
    }
  for (const thread of threads.values())
    thread.messages.sort(
      (a: any, b: any) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
  const collections = get('collections', [])
    .filter((id: string) => own(map, 'schema/' + id))
    .map((id: string) => ({
      ...get('schema/' + id),
      entries: get('entries/' + id, [])
        .filter((entry: string) => own(map, 'entry/' + id + '/' + entry))
        .map((entry: string) => get('entry/' + id + '/' + entry)),
    }));
  data.pages = get('pages', [])
    .filter((id: string) => own(map, 'page/' + id))
    .map((id: string, index: number) => {
      const page = get('page/' + id);
      const root = page.frames[0].component;
      if (index === 0) {
        const design = get('design/site', {});
        delete design.seo;
        delete design.fonts;
        root.formaSite = { ...design, ...get('settings', {}), collections };
      }
      const comments = byPage.get(id)?.filter((t) => t.messages.length);
      if (comments?.length) root.formaComments = comments;
      return page;
    });
  return { format: 'forma-project', version: 2, savedAt, data };
}
export function diffs(base: Record<string, Resource>, local: DocumentMap): Edit[] {
  const edits: Edit[] = [];
  for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
    const value = local[key] ?? null;
    if ((base[key]?.value ?? null) !== value) edits.push({ key, value, base: base[key]?.rev ?? 0 });
  }
  return edits;
}
export function values(rows: Record<string, Resource>): DocumentMap {
  return Object.fromEntries(
    Object.values(rows)
      .filter((r) => r.value !== null)
      .map((r) => [r.key, r.value!]),
  );
}

// Opening a sparse cloud snapshot supplies editor defaults such as empty
// symbols and site metadata. Only materialize a missing resource if it was
// actually edited. A new site still sends its entire initial document.
export function splitForSync(snapshot: Snapshot, base: Record<string, Resource>): DocumentMap {
  const local = split(snapshot);
  if (!base.pages?.value) return local;
  const missing = Object.keys(local).filter(key => base[key]?.value == null);
  if (!missing.length) return local;
  const baseline = split(assemble(values(base)));
  for (const key of missing) if (local[key] === baseline[key]) delete local[key];
  return local;
}

export function safeKey(k: unknown): k is string {
  return (
    typeof k === 'string' &&
    k.length < 400 &&
    /^(?:settings|pages|collections|design\/(?:site|styles|assets|symbols|dataSources|pagesData|custom|selectors)|(?:page|schema|entries)\/[\w-]+|(?:entry|thread)\/[\w-]+\/[\w-]+|message\/[\w-]+\/[\w-]+\/[\w-]+)$/.test(
      k,
    ) &&
    k.split('/').every((p) => !['__proto__', 'prototype', 'constructor'].includes(p))
  );
}
export const isCms = (key: string) => key === 'collections' || /^(schema|entry|entries)\//.test(key);

// An editor tab may still hold the preceding revision when the background worker receives a team edit.
export function mergeEditorChanges(basis: Snapshot, local: Snapshot, latest: Snapshot) {
  const before = split(basis),
    edited = split(local),
    now = split(latest),
    changes: { key: string; value: string | null; conflict: boolean }[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(edited)])) {
    if (before[key] === edited[key] || now[key] === edited[key]) continue;
    changes.push({
      key,
      ...(now[key] === before[key]
        ? { value: edited[key] ?? null, conflict: false }
        : mergeResource(before[key] ?? null, edited[key] ?? null, now[key] ?? null,key)),
    });
  }
  return changes;
}
export function applyEditorChanges(latest: Snapshot, changes: { key: string; value: string | null }[]) {
  const map = split(latest);
  for (const { key, value } of changes) {
    if (value === null) delete map[key];
    else map[key] = value;
  }
  return assemble(map);
}
