import { mergeResource } from '../shared/mergeResource';
import { useStorageScope, withRecords } from './records';
import { saveEditor } from './editorCache';
import { reconcileSiteRole, workspaceKey } from './workspaceCache';
import type { Role } from '../shared/roles';
import type { AccountWorkspace } from './accountStore';
import { fontMime, matchesFontFormat, type SiteFontFile } from '../shared/siteFonts';
import { mapSiteFontSources } from './siteFontStyles';
import {
  applyEditorChanges,
  assemble,
  split,
  splitForSync,
  syncEditBytes,
  syncEditByteLimit,
  diffs,
  values,
  type Edit,
  type Resource,
  type Snapshot,
  type DocumentMap,
} from '../shared/documents';
type Base = { seq: number; rows: Record<string, Resource> };
type Local = { revision: string; current: Snapshot; recovery?: Snapshot };
type Batch = { id: string; edits: Edit[] };
let actor = '';
const chains = new Map<string, Promise<void>>();
const say = (site: string, label: string, detail?: string) =>
  postMessage({ type: 'status', site, label, detail });
class Failure extends Error {
  constructor(
    public status: number,
    msg: string,
  ) {
    super(msg);
  }
}
async function request(path: string, method = 'GET', data?: unknown, mime?: string) {
  const headers: Record<string, string> = { 'X-Forma-User': actor };
  if (data !== undefined) headers['Content-Type'] = mime ?? 'application/json';
  const r = await fetch('/api' + path, {
    method,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    body: data === undefined ? undefined : mime ? (data as ArrayBuffer) : JSON.stringify(data),
  });
  const result = await r.json();
  if (!r.ok) {
    if (r.status === 401) postMessage({ type: 'expired' });
    throw new Failure(r.status, result.message ?? 'Error de sincronización.');
  }
  return result;
}
async function externalize(site: string, current: Snapshot, base: Base) {
  const assets = new Map<string, string>();
  const document = splitForSync(current, base.rows);
  async function upload(src: string, font?: SiteFontFile) {
    const blob = await (await fetch(src)).blob(), bytes = await blob.arrayBuffer();
    if (font && (blob.type !== fontMime[font.format] || bytes.byteLength !== font.size || !matchesFontFormat(new Uint8Array(bytes), font.format)))
      throw new Error('El respaldo contiene un archivo de fuente no válido.');
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2,'0')).join('');
    const key = 'asset:' + site + ':' + sha;
    if (!(await withRecords([key], 'readonly', r => r[key]))) {
      await request('/sites/' + site + '/assets/' + sha, 'PUT', bytes, blob.type);
      await withRecords([key], 'readwrite', (_,write) => write(key,true));
    }
    return '/api/sites/' + site + '/assets/' + sha;
  }
  if (document.settings !== base.rows.settings?.value && document.settings?.includes('"data:font/')) {
    const settings = JSON.parse(document.settings);
    if (Array.isArray(settings.fonts)) {
      settings.fonts = await mapSiteFontSources(settings.fonts, async file => file.src.startsWith('data:') ? upload(file.src,file) : file.src);
      document.settings = JSON.stringify(settings);
    }
  }
  const modified = Object.fromEntries(Object.entries(document).filter(([key, value]) =>
    base.rows[key]?.value !== value && /data:image\//i.test(value) && !key.startsWith('message/') && !key.startsWith('thread/')));
  // Preserve literal code, even when the same data URL is uploaded as a regular page image.
  const snippets = new Map<string, unknown>();
  const settings = modified.settings && JSON.parse(modified.settings);
  const seo = settings?.seo;
  const fonts = settings?.fonts;
  if (seo || fonts) {
    delete settings.seo;
    delete settings.fonts;
    modified.settings = JSON.stringify(settings);
  }
  for (const [key, value] of Object.entries(modified)) {
    if (!key.startsWith('page/') || !value.includes('"customCode"')) continue;
    const page = JSON.parse(value);
    const metadata = page.frames?.[0]?.component?.formaPage;
    if (metadata?.customCode) {
      snippets.set(key, metadata.customCode);
      metadata.customCode = null;
      modified[key] = JSON.stringify(page);
    }
  }
  let serialized = JSON.stringify(modified);
  const embedded = /data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/=]+/gi;
  const dataImages = new Set(serialized.match(embedded) ?? []);
  // Retain already synchronized inline images when a content editor changes
  // another field. Editing a record does not require permission to upload assets.
  if (dataImages.size) for (const row of Object.values(base.rows)) {
    for (const image of row.value?.match(embedded) ?? []) dataImages.delete(image);
    if (!dataImages.size) break;
  }
  for (const image of dataImages) {
    assets.set(image, await upload(image));
  }
  for (const [data, url] of assets) serialized = serialized.replaceAll(data, url);
  if (!assets.size) return document;
  const updated = JSON.parse(serialized) as DocumentMap;
  if (seo || fonts) updated.settings = JSON.stringify({ ...JSON.parse(updated.settings), seo, fonts });
  for (const [key, code] of snippets) {
    const page = JSON.parse(updated[key]);
    page.frames[0].component.formaPage.customCode = code;
    updated[key] = JSON.stringify(page);
  }
  return Object.assign(document, updated);
}
async function changes(
  site: string,
  base: Base,
  onDesign?: (rows: Base['rows']) => Promise<void>,
): Promise<Base> {
  const response = await fetch(
    '/api/sites/' + site + '/sync?stream=1&since=' + base.seq + (onDesign ? '&first=design' : ''),
    {
      headers: { 'X-Forma-User': actor },
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
    },
  );
  if (!response.ok || !response.body) {
    if (response.status === 404) {
      await withRecords(
        [
          'site:' + site,
          'site-preview:' + site,
          'public-apps:' + site,
          'base:' + site,
          'queue:' + site,
          'flight:' + site,
          'ui-conflict:' + site,
          'personal-out:' + site,
        ],
        'readwrite',
        (r, w) => {
          if (!(r['queue:' + site] as { create?: boolean })?.create)
            for (const key of Object.keys(r)) w(key, undefined);
        },
      );
      postMessage({ type: 'revoked', site });
    }
    if (response.status === 401) postMessage({ type: 'expired' });
    throw new Failure(response.status, 'No se pudo leer el proyecto.');
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder(),
    rows = { ...base.rows };
  let buffer = '',
    until: number | undefined,
    complete = false;
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let index: number;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const record = JSON.parse(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
      if ('until' in record) until = record.until;
      else if (record.designReady) {
        if (onDesign) await onDesign({ ...rows });
      } else if (record.done) complete = true;
      else rows[record.key] = record;
    }
    if (done) break;
  }
  if (until === undefined || !complete)
    throw new Error('Se interrumpió la descarga. Se reintentará desde la última revisión.');
  return { seq: until, rows };
}
async function run(site: string, choice?: string) {
  const key = 'site:' + site,
    queue = 'queue:' + site,
    baseKey = 'base:' + site,
    flight = 'flight:' + site;
  const conflictKey = 'ui-conflict:' + site;
  const collision = await withRecords(
    [conflictKey],
    'readonly',
    (rows) =>
      rows[conflictKey] as {
        local: Snapshot;
        changes: { key: string; value: string | null; conflict: boolean }[];
      } | null,
  );
  if (collision) {
    if (!choice) throw new Failure(409, 'Dos personas editaron el mismo recurso.');
    await withRecords([key, queue, conflictKey], 'readwrite', (rows, write) => {
      const pending = rows[conflictKey] as typeof collision;
      if (!pending) return;
      const previous = rows[key] as Local;
      const edits = pending.changes.filter((e) => choice === 'local' || !e.conflict);
      const current = applyEditorChanges(previous.current, edits);
      write(key, { revision: crypto.randomUUID(), current, recovery: pending.local });
      if (edits.length) write(queue, rows[queue] ?? { name: 'Sitio' });
      write(conflictKey, null);
    });
    postMessage({ type: 'changed', site });
  }
  const get = () =>
    withRecords([key, queue, baseKey, flight], 'readonly', (r) => ({
      doc: r[key] as Local | undefined,
      pending: r[queue] as { create?: boolean; name: string; workspaceId?: string; folderId?: string | null } | null,
      base: (r[baseKey] as Base) ?? { seq: 0, rows: {} },
      batch: r[flight] as Batch | null,
    }));
  say(site, 'Sincronizando…');
  let { doc, pending, base, batch } = await get();
  if (pending?.create) {
    // Pending creations from the single-workspace client belong to the personal workspace.
    const workspaceId = pending.workspaceId ?? actor;
    let folderId = pending.folderId ?? null;
    const registration = { id: site, name: pending.name, workspaceId };
    try {
      await request('/sites', 'POST', { ...registration, folderId });
    } catch (error) {
      if (!folderId || !(error instanceof Failure) || error.status !== 404) throw error;
      const workspace: AccountWorkspace = await request('/workspaces/' + encodeURIComponent(workspaceId));
      if (workspace.role !== 'admin' || !workspace.folders || workspace.folders.some(folder => folder.id === folderId)) throw error;
      // A draft created offline survives deletion of its folder, in the same workspace.
      folderId = null;
      await request('/sites', 'POST', { ...registration, folderId });
    }
    const accountKey = workspaceKey(workspaceId, actor);
    await withRecords([queue, accountKey], 'readwrite', (r, write) => {
      if (r[queue]) write(queue, { ...(r[queue] as object), create: false, workspaceId, folderId });
      const workspace = r[accountKey] as AccountWorkspace | undefined;
      if (workspace) write(accountKey, {
        ...workspace, sites: workspace.sites.map((s) => s.id === site ? { ...s, folderId, pendingCreation: false } : s),
      });
    });
    postMessage({ type: 'registered', site });
  }
  const prefKey = 'personal-out:' + site;
  const prefs = await withRecords(
    [prefKey],
    'readonly',
    (r) => (r[prefKey] as Record<string, { id: string; value: unknown }>) ?? {},
  );
  for (const [key, change] of Object.entries(prefs)) {
    await request('/sites/' + site + '/preferences/' + key, 'PUT', change.value);
    await withRecords([prefKey], 'readwrite', (r, w) => {
      const items = { ...(r[prefKey] as typeof prefs) };
      if (items[key]?.id === change.id) delete items[key];
      w(prefKey, items);
    });
  }
  async function send(b: Batch) {
    const { revision } = await request('/sites/' + site + '/sync', 'POST', b);
    // Do not advance the pull cursor here: other devices may have written independent resources first.
    for (const e of b.edits) base.rows[e.key] = { key: e.key, value: e.value, rev: revision };
    await withRecords([baseKey, flight], 'readwrite', (_, write) => {
      write(baseKey, base);
      write(flight, null);
    });
    postMessage({ type: 'resources-synced', site });
  }
  if (batch) {
    try {
      await send(batch);
    } catch (e) {
      if (!(e instanceof Failure && e.status === 409)) throw e;
      await withRecords([flight], 'readwrite', (_, w) => w(flight, null));
    }
  }
  const incoming = await changes(
    site,
    base,
    !doc && !pending
      ? async (rows) => {
          if (!rows.pages?.value || !rows.settings?.value) return;
          const current = assemble(values(rows)),
            partial = { revision: crypto.randomUUID(), current };
          // Empty entry orders are placeholders until the content portion of this stream arrives.
          for (const [k, v] of Object.entries(split(current))) rows[k] ??= { key: k, value: v, rev: 0 };
          const accepted = await withRecords([key, baseKey], 'readwrite', (state, write) => {
            if (state[key]) return false;
            write(key, partial);
            write(baseKey, { seq: 0, rows });
            return true;
          });
          if (accepted) {
            doc = partial;
            base = { seq: 0, rows };
            postMessage({ type: 'design-ready', site });
          }
        }
      : undefined,
  );
  if (!pending && doc && base.seq > 0 && base.seq === incoming.seq) {
    say(site, 'Sincronizado');
    return;
  }
  const local = doc && pending ? await externalize(site, doc.current, base) : values(base.rows);
  const edits = pending ? diffs(base.rows, local) : [];
  const conflicts: Edit[] = [];
  for (const edit of edits) {
    const remote = incoming.rows[edit.key];
    if ((remote?.rev ?? 0) === edit.base || remote?.value === edit.value) continue;
    const merged = mergeResource(base.rows[edit.key]?.value ?? null, edit.value, remote?.value ?? null,edit.key);
    if (merged.conflict) conflicts.push(edit);
    else edit.value = merged.value;
  }
  if (conflicts.length && !choice) {
    say(site, 'Conflicto', conflicts.map((x) => x.key).join(', '));
    throw new Failure(409, 'Hay cambios simultáneos en ' + conflicts.map((x) => x.key).join(', '));
  }
  const merged = values(incoming.rows);
  const writes: Edit[] = [];
  for (const e of edits) {
    const remote = incoming.rows[e.key];
    if (choice === 'remote' && conflicts.some((c) => c.key === e.key)) continue;
    if (e.value === null) delete merged[e.key];
    else merged[e.key] = e.value;
    if ((remote?.value ?? null) !== e.value) writes.push({ ...e, base: remote?.rev ?? 0 });
  }
  // The design-ready snapshot supplies empty defaults at revision zero.
  // Finishing a sparse stream can remove those placeholders from the base
  // without changing the rendered document or requiring a new editing frame.
  const importedFonts = pending && doc?.current.data.pages?.[0]?.frames?.[0]?.component?.formaSite?.fonts;
  const normalizedFonts = Array.isArray(importedFonts) && importedFonts.some(family =>
    family.faces.some((face: {files: SiteFontFile[]}) => face.files.some(file => file.src.startsWith('data:'))));
  const remoteChanged = normalizedFonts || Object.keys(merged).some(key => merged[key] !== local[key]) ||
    Object.keys(local).some(key => !Object.hasOwn(merged, key) && (!!pending || base.rows[key]?.rev !== 0));
  // Keep the recovered document and the snapshot its next diff is based on consistent, even across a crash.
  const accepted = await withRecords([key, queue, baseKey], 'readwrite', (r, write) => {
    const latest = r[key] as Local | undefined;
    if (latest?.revision !== doc?.revision) return false;
    if ((remoteChanged || !doc) && merged.pages) {
      doc = { revision: crypto.randomUUID(), current: assemble(merged), recovery: latest?.current };
      write(key, doc);
    }
    write(baseKey, incoming);
    return true;
  });
  if (!accepted) {
    say(site, 'Guardado en este dispositivo');
    postMessage({ type: 'reschedule', site });
    return;
  }
  if (remoteChanged) postMessage({ type: 'changed', site });
  base = incoming;
  for (let first = 0; first < writes.length;) {
    const items: Edit[] = [];
    let size = 0;
    while (first < writes.length && items.length < 48) {
      const e = writes[first],
        length = syncEditBytes(e);
      if (items.length && size + length > 1500000) break;
      if (length > syncEditByteLimit) throw new Error('Este recurso supera el tamaño admitido por D1.');
      size += length;
      items.push(e);
      first++;
    }
    const next = { id: crypto.randomUUID(), edits: items };
    await withRecords([flight], 'readwrite', (_, w) => w(flight, next));
    await send(next);
  }
  const clean = await withRecords([key, queue], 'readwrite', (r, w) => {
    if ((r[key] as Local | undefined)?.revision !== doc?.revision) return false;
    w(queue, null);
    return true;
  });
  say(site, clean ? 'Sincronizado' : 'Guardado en este dispositivo');
}
self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    actor = data.user;
    useStorageScope(actor);
    postMessage({ type: 'ready' });
    return;
  }
  const site = data.site;
  if (!site || !actor) return;
  if (data.type === 'save-editor') {
    void saveEditor(data).then(
      ({ doc, reload, changed }) => {
        postMessage({ type: 'saved', id: data.id, doc });
        if (reload) postMessage({ type: 'changed', site });
        if (changed) postMessage({ type: 'reschedule', site });
      },
      (e) =>
        postMessage({
          type: 'saved',
          id: data.id,
          error: e instanceof Error ? e.message : 'No se pudo guardar.',
        }),
    );
    return;
  }
  const work = async () => {
    try {
      const sync = async () => {
        try { await run(site, data.choice); }
        catch (error) {
          if (!(error instanceof Failure) || error.status !== 403) throw error;
          const { role } = await request('/sites/' + encodeURIComponent(site)) as { role: Role };
          const recovered = await reconcileSiteRole(site, role, actor);
          postMessage({ type: 'role-changed', site });
          if (!recovered) throw error;
          postMessage({ type: 'changed', site });
          await run(site);
        }
      };
      if (navigator.locks)
        await navigator.locks.request('forma-sync:' + actor + ':' + site, sync);
      else await sync();
      postMessage({ reply: data.id });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'No se pudo sincronizar.';
      say(
        site,
        e instanceof Failure && e.status === 409
          ? 'Conflicto'
          : e instanceof Failure
            ? 'Error de sincronización'
            : 'Sin conexión',
        message,
      );
      postMessage({ reply: data.id, error: message });
    }
  };
  const task = (chains.get(site) ?? Promise.resolve()).then(work);
  chains.set(site, task);
  void task.finally(() => {
    if (chains.get(site) === task) chains.delete(site);
  });
};
