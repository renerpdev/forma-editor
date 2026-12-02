import type { Component, ComponentDataCollection, ComponentDefinition, DataCollectionProps, Editor, ProjectData } from 'grapesjs';
import { id, type Collection } from './model';

export { acceptsField } from './cmsValues';

export const listType = 'forma-collection';
export const itemType = 'data-collection-item';
export const listSource = 'forma-lists';
export const recordPage = '@entry';
export const recordSlug = '@slug';
export const recordId = '@id';

const sourceKey = (collectionId: string) => `c-${encodeURIComponent(collectionId).replaceAll('.', '%2E')}`;
const sourcePath = (collectionId: string) => `${listSource}.${sourceKey(collectionId)}.items`;
const rowsFor = (collection: Collection) => collection.entries.map(({ slug, values }) => ({ slug, values }));
const sourceRecord = (collection: Collection) => ({ id: sourceKey(collection.id), items: rowsFor(collection) });

export function syncListSources(editor: Editor, collections: Collection[]) {
  editor.UndoManager.skip(() => {
    const source = editor.DataSources.get(listSource);
    if (!source) {
      editor.DataSources.add({ id: listSource, records: collections.map(sourceRecord) });
      return;
    }
    const active = new Set<string>();
    for (const collection of collections) {
      const record = sourceRecord(collection);
      active.add(record.id);
      const current = source.getRecord(record.id);
      if (!current) source.addRecord(record);
      else if (JSON.stringify(current.get('items')) !== JSON.stringify(record.items)) current.set('items', record.items);
    }
    for (const record of [...source.getRecords()]) {
      if (!active.has(String(record.id))) {
        record.set('items', []);
        source.removeRecord(String(record.id));
      }
    }
  });
}

export function registerCollectionList(editor: Editor) {
  const native = editor.Components.getType('data-collection')!.model.prototype as ComponentDataCollection;
  editor.Components.addType(listType, {
    extend: 'data-collection',
    model: {
      defaults: { name: 'Lista CMS' },
      // Keep one editable item even when no records exist. Only real records are published.
      getDataSourceItems(this: ComponentDataCollection) {
        const items = native.getDataSourceItems.call(this);
        return Object.keys(items).length ? items : [{ values: {}, slug: '' }];
      },
      // A nested native repeater shares its parent row's symbol graph. Edit its
      // first item there and expand its saved template for preview and export.
      getConfigEndIndex(this: ComponentDataCollection) {
        return owningList(this.parent()) ? 0 : native.getConfigEndIndex.call(this);
      },
      init(this: ComponentDataCollection) {
        this.listenTo(this.components(), 'reset', () => {
          this.components().forEach((item: Component) => {
            if (item.get('locked')) item.set('locked', false, { avoidStore: true });
          });
        });
      },
    },
  });
  editor.on('forma:site:update undo redo', () => {
    const site = editor.Pages.getAll()[0]?.getMainComponent().get('formaSite');
    if (site) syncListSources(editor, site.collections);
  });
  editor.on('component:add', (node: Component, options?: { temporary?: boolean }) => {
    if (options?.temporary || node.is('textnode') || node.is('data-variable')) return;
    if (!node.parents().some((parent) => parent.is('wrapper') && parent.get('formaPage'))) return;
    const scope = scopeOf(owningList(node));
    function rebind(child: Component) {
      if (child.is(listType)) {
        const list = child as ComponentDataCollection;
        if (list.components().length !== list.getItemsCount()) list.trigger('change:dataResolver');
        return;
      }
      const key = child.get('attributes')?.['data-forma-bind-text'];
      if (key) {
        const variable = child.components().at(0);
        if (variable?.is('data-variable') && variable.get('dataResolver')?.collectionId !== scope) {
          variable.set('dataResolver', boundText(key, child.get('formaFallback') ?? '', scope).dataResolver, { avoidStore: true });
        }
      } else child.components().forEach(rebind);
    }
    rebind(node);
  });
}

export function owningList(component?: Component): Component | undefined {
  for (let node = component; node; node = node.parent()) if (node.is(listType)) return node;
}

// Resolve a clicked copy back to the one editable template shown in the navigator.
export function templateComponent(component: Component): Component {
  const path: number[] = [];
  let template = component;
  for (let child = component, parent = child.parent(); parent; child = parent, parent = parent.parent()) {
    const index = child.index();
    if (parent.is(listType) && index > 0) {
      let master = parent.components().at(0);
      for (let i = path.length - 1; master && i >= 0; i--) master = master.components().at(path[i]);
      if (master) template = master;
    }
    path.push(parent.is(listType) ? 0 : index);
  }
  return template;
}

export function collectionTarget(component: Component) {
  return component.is(listType) ? component.components().at(0) : component;
}

export function changeListSource(component: Component, collectionId: string) {
  const list = component as ComponentDataCollection;
  list.setDataSource({ path: sourcePath(collectionId) });
}

export function boundText(key: string, fallback: string, listId?: string): ComponentDefinition {
  const field = key === recordSlug ? 'slug' : `values.${key}`;
  return {
    type: 'data-variable', tagName: 'span', selectable: false, hoverable: false, draggable: false, layerable: false,
    dataResolver: { ...(listId ? { collectionId: listId, variableType: 'currentItem', path: field } : { path: `forma-record.current.${key}` }),
      defaultValue: fallback, asPlainText: true },
  };
}

type LegacyFields = { title?: string; description?: string; image?: string };
function legacyChildren(bindings: LegacyFields, collection: Collection | undefined, scope: string): ComponentDefinition[] {
  const title = bindings.title || collection?.fields.find((f) => f.type === 'text')?.key || recordSlug;
  function text(tagName: string, name: string, key: string): ComponentDefinition {
    return { type: 'text', tagName, name, droppable: false, editable: false, formaFallback: '',
      attributes: { 'data-forma-bind-text': key }, components: [boundText(key, '', scope)] };
  }
  const children: ComponentDefinition[] = [];
  if (bindings.image) children.push({ type: 'image', name: 'Imagen del registro', attributes: {
    'data-forma-bind-src': bindings.image, 'data-forma-bind-alt': title, loading: 'lazy',
  } });
  children.push(text('h3', 'Título del registro', title));
  if (bindings.description) children.push(text('p', 'Descripción del registro', bindings.description));
  children.push({ type: 'link', name: 'Enlace al registro', droppable: false,
    attributes: { 'data-forma-bind-href': recordPage, 'data-forma-auto-link': '' }, components: [{ type: 'textnode', content: 'Leer artículo' }] });
  return children;
}

export function listDefinition(collectionId = '', legacy?: { bindings: LegacyFields; collection?: Collection }): ComponentDefinition {
  const scope = `item-${id()}`;
  return {
    type: listType, name: 'Lista CMS', attributes: { 'data-forma-collection': collectionId },
    dataResolver: { collectionId: scope, dataSource: { path: sourcePath(collectionId) } },
    components: [{
      type: itemType, tagName: 'article', name: 'Plantilla de registro', copyable: false,
      attributes: { 'data-forma-item': '' }, classes: legacy ? ['cms-card'] : [],
      components: legacy ? legacyChildren(legacy.bindings, legacy.collection, scope) : [],
    }],
  };
}

// Upgrade old fixed cards before GrapesJS constructs its models, including shared components.
export function prepareCollectionProject(input: ProjectData): ProjectData {
  const data = structuredClone(input);
  const collections: Collection[] = data.pages?.[0]?.frames?.[0]?.component?.formaSite?.collections ?? [];
  const walk = (node: ComponentDefinition) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'data-variable' && (node.dataResolver as { asPlainText?: boolean })?.asPlainText) {
      Object.assign(node, { tagName: 'span', selectable: false, hoverable: false, draggable: false, layerable: false });
    }
    if (node.attributes?.['data-forma-bind-text'] && typeof node.formaFallback === 'string' && node.formaFallback) {
      node.attributes['data-forma-fallback-text'] = node.formaFallback;
    }
    if (node.type === listType && !(node.dataResolver as DataCollectionProps | undefined)?.collectionId) {
      const attrs = node.attributes ??= {};
      const key = String(attrs['data-forma-collection'] ?? '');
      attrs['data-forma-collection'] = key;
      const upgraded = listDefinition(key, { collection: collections.find((c) => c.id === key),
        bindings: { title: attrs['data-forma-title'], description: attrs['data-forma-description'], image: attrs['data-forma-image'] } });
      node.dataResolver = upgraded.dataResolver;
      node.components = upgraded.components;
      delete node.droppable;
      for (const prop of ['title', 'description', 'image']) delete attrs[`data-forma-${prop}`];
    }
    if (Array.isArray(node.components)) node.components.forEach((child) => { if (typeof child === 'object') walk(child); });
  };
  for (const page of data.pages ?? []) for (const frame of page.frames ?? []) walk(frame.component);
  for (const symbol of data.symbols ?? []) walk(symbol);
  data.dataSources = [...(data.dataSources ?? []).filter((source: { id: string }) => source.id !== listSource),
    { id: listSource, records: collections.map(sourceRecord) }];
  return data;
}

export function scopeOf(list?: Component) {
  return (list?.get('dataResolver') as DataCollectionProps | undefined)?.collectionId;
}
