import { safeKey } from '../shared/documents';
import { clearCopiedVariantData } from '../shared/componentVariants';
import { canBuildPages, type Role } from '../shared/roles';
import { body, digest, HttpError, json, validId, type Actor } from './types';

// Only IDs and static page metadata cross this boundary. Component trees,
// CSS and GrapesJS symbol back-references come from this site's stored library.
type JsonObject = Record<string, any>;
type Metadata = { name: string; path: string; seoTitle: string; description: string };
type Command =
  | { mode: 'create'; pageId: string; requestId: string; symbols: string[]; metadata: Metadata }
  | { mode: 'append'; pageId: string; requestId: string; symbols: string[] };

const object = (value: unknown): value is JsonObject => !!value && typeof value === 'object' && !Array.isArray(value);
const symbolId = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 160;
const stringValue = (value: unknown, max: number) => typeof value === 'string' && value.length <= max;
const documentLimit = 1_800_000;

function parse(input: unknown): Command {
  if (!object(input) || !validId(input.requestId) || !validId(input.pageId) || !safeKey('page/' + input.pageId))
    throw new HttpError(400, 'Solicitud de página no válida.');
  const { pageId, requestId } = input;
  if ('appendSymbolId' in input) {
    if (!symbolId(input.appendSymbolId) || Object.keys(input).some(key => !['pageId','requestId','appendSymbolId'].includes(key)))
      throw new HttpError(400, 'Componente no válido.');
    return { mode: 'append', pageId, requestId, symbols: [input.appendSymbolId] };
  }
  const { name, path, seoTitle = '', description = '', symbolIds = [] } = input;
  if (Object.keys(input).some(key => !['pageId','requestId','name','path','seoTitle','description','symbolIds'].includes(key))
    || !stringValue(name, 160) || !name.trim() || !stringValue(path, 500) || !/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)+$/.test(path)
    || !stringValue(seoTitle, 300) || !stringValue(description, 2000)
    || !Array.isArray(symbolIds) || symbolIds.length > 32 || !symbolIds.every(symbolId))
    throw new HttpError(400, 'Revisa el nombre, la ruta y los componentes de la página.');
  return { mode: 'create', pageId, requestId, symbols: symbolIds, metadata: { name: name.trim(), path, seoTitle, description } };
}

function walk(node: JsonObject, visit: (node: JsonObject) => void) {
  visit(node);
  if (Array.isArray(node.components))
    for (const child of node.components) if (object(child)) walk(child, visit);
}

const nodeId = (node: JsonObject) => node.attributes?.id ?? node.id;
const referenceAttributes = ['for','headers','list','form','aria-labelledby','aria-describedby','aria-controls','aria-owns','aria-activedescendant','popovertarget'];

function createInstance(source: JsonObject, library: Map<string, JsonObject>, rules: JsonObject[]) {
  const copy = structuredClone(source);
  const ids = new Map<string, string>();
  walk(copy, node => {
    const previous = nodeId(node);
    clearCopiedVariantData(node,typeof node.__symbol === 'string');
    delete node.formaCommentAnchor;
    delete node.formaComments;
    delete node.__symbols;
    if (typeof previous !== 'string') return;
    const mainId = typeof node.__symbol === 'string' ? node.__symbol : previous;
    const main = library.get(mainId);
    if (!main) throw new HttpError(409, 'La definición del componente está incompleta.');
    const fresh = 'elemento-' + crypto.randomUUID();
    ids.set(previous, fresh);
    node.attributes = { ...node.attributes, id: fresh };
    if ('id' in node) node.id = fresh;
    node.__symbol = mainId;
    if (!Array.isArray(main.__symbols)) main.__symbols = [];
    main.__symbols.push(fresh);
  });
  walk(copy, node => {
    const attrs = node.attributes;
    if (!object(attrs)) return;
    for (const name of referenceAttributes)
      if (typeof attrs[name] === 'string') attrs[name] = attrs[name].split(/\s+/).map((id: string) => ids.get(id) ?? id).join(' ');
    if (typeof attrs.href === 'string' && attrs.href.startsWith('#') && ids.has(attrs.href.slice(1)))
      attrs.href = '#' + ids.get(attrs.href.slice(1));
  });
  const localRules: JsonObject[] = [];
  for (const rule of rules) {
    if (!object(rule) || rule.selectorsAdd || !Array.isArray(rule.selectors) || rule.selectors.length !== 1) continue;
    const selector = rule.selectors[0];
    const original = typeof selector === 'string' && selector.startsWith('#') ? selector.slice(1)
      : object(selector) && selector.type === 2 ? selector.name : undefined;
    const fresh = ids.get(original);
    if (fresh) localRules.push({ ...rule, selectors: [typeof selector === 'string' ? '#' + fresh : { ...selector, name: fresh }] });
  }
  return { copy, localRules };
}

function pageChanges(command: Command, resources: Map<string, string | null>, pathTaken: boolean) {
  const pageKey = 'page/' + command.pageId;
  const pages: string[] = JSON.parse(resources.get('pages') ?? '[]');
  if (!Array.isArray(pages) || !pages.length) throw new HttpError(409, 'El sitio todavía se está sincronizando.');
  const existing = resources.get(pageKey);
  let page: JsonObject;
  const changed = new Map<string, unknown>();
  if (command.mode === 'create') {
    if (resources.has(pageKey) || pages.includes(command.pageId) || pathTaken)
      throw new HttpError(409, 'Ya existe una página con esa ruta o identificador.');
    const metadata = command.metadata;
    page = { id: command.pageId, name: metadata.name, frames: [{ component: {
      type: 'wrapper', formaPage: { id: command.pageId, ...metadata }, components: [],
    } }] };
    changed.set('pages', [...pages, command.pageId]);
  } else {
    if (!existing || !pages.includes(command.pageId)) throw new HttpError(404, 'Página no disponible.');
    page = JSON.parse(existing);
  }
  const wrapper = page.frames?.[0]?.component;
  if (!object(wrapper) || wrapper.type !== 'wrapper' || !object(wrapper.formaPage)
    || wrapper.formaPage.kind || wrapper.formaPage.collectionId || (wrapper.components !== undefined && !Array.isArray(wrapper.components)))
    throw new HttpError(403, 'Sólo puedes añadir componentes a páginas estáticas.');
  if (command.symbols.length) {
    const symbols: JsonObject[] = JSON.parse(resources.get('design/symbols') ?? '[]');
    const rules: JsonObject[] = JSON.parse(resources.get('design/styles') ?? '[]');
    if (!Array.isArray(symbols) || !Array.isArray(rules)) throw new HttpError(409, 'La biblioteca del sitio no está disponible.');
    const library = new Map<string, JsonObject>();
    const roots = new Map<string, JsonObject>();
    for (const symbol of symbols) if (object(symbol)) {
      roots.set(nodeId(symbol), symbol);
      walk(symbol, node => { if (typeof nodeId(node) === 'string') library.set(nodeId(node), node); });
    }
    const localRules: JsonObject[] = [];
    const children: unknown[] = wrapper.components ??= [];
    let bytes = new TextEncoder().encode(existing ?? '').byteLength;
    for (const id of command.symbols) {
      const symbol = roots.get(id);
      if (!symbol) throw new HttpError(404, 'Componente no disponible en este sitio.');
      bytes += new TextEncoder().encode(JSON.stringify(symbol)).byteLength;
      if (bytes > documentLimit) throw new HttpError(413, 'La página supera el tamaño admitido.');
      const instance = createInstance(symbol, library, rules);
      children.push(instance.copy);
      localRules.push(...instance.localRules);
    }
    changed.set('design/symbols', symbols);
    if (localRules.length) changed.set('design/styles', [...rules, ...localRules]);
  }
  changed.set(pageKey, page);
  return changed;
}

export async function composePage(req: Request, db: D1Database, user: Actor, site: string, role: Role) {
  if (!canBuildPages(role)) throw new HttpError(403, 'Tu rol no permite construir páginas.');
  const command = parse(await body(req, 24000));
  const operation = 'compose-' + await digest(JSON.stringify([user.id,command.requestId]));
  const fingerprint = await digest(JSON.stringify(command));
  const receipt = db.prepare('SELECT actor,digest,revision FROM mutations WHERE site_id=? AND id=?').bind(site,operation);
  type Receipt = {actor: string; digest: string; revision: number};
  const replay = (saved: Receipt | null | undefined) => {
    if (!saved) return;
    if (saved.actor !== user.id || saved.digest !== fingerprint) throw new HttpError(409, 'Esa solicitud ya se usó para otro cambio.');
    return json({pageId:command.pageId,revision:saved.revision});
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const [saved, siteState, documents, matches] = await db.batch([
      receipt,
      db.prepare('SELECT seq FROM sites WHERE id=?').bind(site),
      db.prepare("SELECT key,value FROM resources WHERE site_id=? AND key IN ('pages','design/symbols','design/styles',?)")
        .bind(site,'page/'+command.pageId),
      db.prepare(`WITH routes AS (
        SELECT json_extract(page.value,'$.frames[0].component.formaPage.path') AS path,
          json_extract(page.value,'$.frames[0].component.formaPage.collectionId') AS collection
        FROM json_each((SELECT value FROM resources WHERE site_id=?1 AND key='pages')) ordered
        JOIN resources page ON page.site_id=?1 AND page.key='page/'||ordered.value
      ) SELECT 1 FROM routes WHERE ?2 IS NOT NULL AND (routes.path=?2 OR (
        routes.collection IS NOT NULL AND substr(?2,1,length(routes.path))=routes.path AND EXISTS (
          SELECT 1 FROM resources sequence JOIN json_each(sequence.value) ordered
            JOIN resources entry ON entry.site_id=?1 AND entry.key='entry/'||routes.collection||'/'||ordered.value
          WHERE sequence.site_id=?1 AND sequence.key='entries/'||routes.collection
            AND routes.path || json_extract(entry.value,'$.slug') || '/'=?2
        ))) LIMIT 1`)
        .bind(site,command.mode === 'create' ? command.metadata.path : null),
    ]);
    const prior = replay(saved.results[0] as Receipt | undefined);
    if (prior) return prior;
    if (!siteState.results.length) throw new HttpError(404, 'Sitio no disponible.');
    const resources = new Map((documents.results as {key:string;value:string|null}[]).map(row => [row.key,row.value]));
    const changed = pageChanges(command, resources, !!matches.results.length);
    const revision = Number((siteState.results[0] as {seq:number}).seq) + 1;
    const writes = [db.prepare('INSERT INTO mutations(site_id,id,actor,digest,revision,role) VALUES(?,?,?,?,?,?)')
      .bind(site,operation,user.id,fingerprint,revision,role)];
    for (const [key,value] of changed) {
      const serialized = JSON.stringify(value);
      if (new TextEncoder().encode(serialized).byteLength > documentLimit) throw new HttpError(413, 'El documento supera el tamaño admitido.');
      writes.push(db.prepare(`INSERT INTO resources(site_id,key,value,rev) VALUES(?,?,?,?)
        ON CONFLICT(site_id,key) DO UPDATE SET value=excluded.value,rev=excluded.rev`).bind(site,key,serialized,revision));
    }
    const order = changed.get('pages');
    writes.push(db.prepare('UPDATE sites SET updated=?,pages=coalesce(?,pages) WHERE id=?')
      .bind(Date.now(),Array.isArray(order) ? order.length : null,site));
    try { await db.batch(writes); }
    catch (error) {
      const prior = replay(await receipt.first<Receipt>());
      if (prior) return prior;
      const reason = String(error) + ' ' + String((error as Error)?.cause);
      if (reason.includes('permission_changed')) throw new HttpError(403, 'Tus permisos cambiaron durante el guardado.');
      if (reason.includes('revision_changed')) continue;
      throw error;
    }
    return json({pageId:command.pageId,revision});
  }
  throw new HttpError(409, 'El sitio recibió más cambios. Vuelve a sincronizar.');
}
