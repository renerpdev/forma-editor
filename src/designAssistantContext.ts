import type { Component, ComponentDefinition, Editor, ProjectData } from 'grapesjs';
import { designTargetLimit, type DesignContext, type DesignTarget } from '../shared/aiDesign';
import { aiInteractionLimits } from '../shared/aiDesignMotion';
import { addedLargeDevices, deviceOrder, largeDevices, type Device, type LargeDevice } from '../shared/breakpoints';
import { imageAssets, type ImageAsset } from './assets';
import { listType } from './collectionList';
import { componentDefinition } from './componentEditing';
import { readNode, siteDetails, snapshot } from './core';
import { collectionsOf } from './designVariables';
import { canEditChildren } from './elementEdits';
import { interactionsOf } from './interactions';
import { classNamePattern } from './model';

export interface DesignAssistantSource {
  editor: Editor;
  pageId: string;
  device: Device;
  beforeApply: () => Promise<void>;
  afterApply: () => Promise<void>;
  onInteractionChange?: (element: Component) => void;
}

export interface DesignCapture {
  context: DesignContext;
  data: ProjectData;
  targets: Map<string, { component: Component; path: number[] }>;
  components: Map<string, string>;
  assets: Map<string, ImageAsset>;
}

const authored = ['id', 'alt', 'title', 'aria-label', 'hidden', 'href'];
const appearance = ['display', 'position', 'color', 'background-color', 'font-family', 'font-size', 'font-weight',
  'padding', 'gap', 'border-radius', 'max-width', 'text-align'];

function nodePath(node: Component, root: Component): number[] | undefined {
  const path: number[] = [];
  let cursor: Component | undefined = node;
  while (cursor && cursor !== root) {
    path.unshift(cursor.index());
    cursor = cursor.parent();
  }
  if (cursor) return path;
}

export function captureDesign(source: DesignAssistantSource): DesignCapture {
  const { editor, pageId, device } = source;
  const active = editor.Pages.get(pageId);
  if (!active || editor.Pages.getSelected() !== active) throw new Error('Vuelve a abrir la página que quieres editar.');
  const root = active.getMainComponent(), details = pageDetailsFromRoot(root, active.getId(), active.getName());
  const routes = [details, ...editor.Pages.getAll().filter(page => page !== active && !page.get('skipFromStorage'))
    .map(page => pageDetailsFromRoot(page.getMainComponent(), page.getId(), page.getName()))
    .filter(route => route.path.endsWith('/'))].slice(0, 100);
  const site = siteDetails(editor);
  const enabled = addedLargeDevices(site.largeBreakpoints);
  const devices = deviceOrder.filter(key => !largeDevices.includes(key as LargeDevice) || enabled.includes(key as LargeDevice));
  const library = editor.Components.getSymbols().slice(0, 80);
  const components = new Map(library.map((main, index) => ['component-' + index, main.getId()]));
  const images: ImageAsset[] = imageAssets(editor);
  const assets = new Map(images.slice(0, 48).map((asset, index) => ['asset-' + index, asset]));
  const collections = collectionsOf(site).slice(0, 40);
  const targets = new Map<string, { component: Component; path: number[] }>();
  const ids = new Map<Component, string>();
  const chosen = editor.getSelected();
  let selected = chosen;
  if (chosen) {
    const ancestors = [...chosen.parents()].reverse();
    selected = ancestors.find(node => node.is(listType) || !!componentDefinition(editor, node)) ?? chosen;
  }

  function add(component: Component, path: number[]) {
    if (ids.has(component)) return;
    const id = 'node-' + ids.size;
    ids.set(component, id);
    targets.set(id, { component, path });
  }
  add(root, []);
  if (selected) {
    const path = nodePath(selected, root);
    if (path && path.length < 24) {
      [...selected.parents()].reverse().slice(1).forEach((node, index) => add(node, path.slice(0, index + 1)));
      add(selected, path);
    }
  }
  const queue: { component: Component; path: number[] }[] = [{ component: root, path: [] }];
  for (let index = 0; index < queue.length && ids.size < designTargetLimit; index++) {
    const { component, path } = queue[index];
    if (component.is('textnode') || component.is('data-variable')) continue;
    add(component, path);
    if (component.is(listType) || componentDefinition(editor, component)) continue;
    component.components().models.forEach((child, index) => {
      if (queue.length < 2 * designTargetLimit) queue.push({ component: child, path: [...path, index] });
    });
  }

  let availableInteractions = 96, availableMotionActions = 144;
  const nodes: DesignTarget[] = [...targets].map(([id, { component, path }]) => {
    const inspected = component === selected ? readNode(editor, component, true) : undefined;
    const attrs = component.get('attributes') ?? {}, htmlId = typeof attrs.id === 'string' ? attrs.id : undefined;
    const attributes = Object.fromEntries(authored.filter(key => key !== 'id' && typeof attrs[key] === 'string' && (key !== 'href' || /^[#/][^?]*$/.test(attrs[key])))
      .map(key => [key, attrs[key].slice(0, 150)]));
    const styles = Object.fromEntries(Object.entries(inspected?.styles ?? {}).map(([device, rules]) => [device, Object.fromEntries(
      Object.entries(rules ?? {}).filter(([, value]) => value.length <= 150 && !/url\(/i.test(value)).slice(0, 32))]));
    const text = inspected?.text ?? component.components().models.filter(child => child.is('textnode')).slice(0, 3)
      .map(child => String(child.get('content') ?? '').slice(0, 200)).join('');
    const element = path.length <= 2 || component === selected ? component.getEl() : undefined;
    const computed = element?.ownerDocument.defaultView?.getComputedStyle(element);
    const shared = componentDefinition(editor, component);
    const parent = component.parent();
    const interactions = interactionsOf(component).filter(({ id }) => /^[\w-]{1,160}$/.test(id) && !Object.hasOwn(Object.prototype, id) && id !== 'prototype')
      .slice(0, Math.min(aiInteractionLimits.existingPerElement, availableInteractions)).map(({ id, name, trigger, eventName, enabled, device, repeat, alternate, actions }) => {
        const steps = actions.slice(0, Math.min(aiInteractionLimits.actions, availableMotionActions))
          .map(({ property, from, to, start, duration, ease }) => ({ property, from, to, start, duration, ease }));
        availableMotionActions -= steps.length;
        return { id, name: name.slice(0, 100), trigger, eventName: eventName.slice(0, 80), enabled, device, repeat, alternate, actions: steps };
      });
    availableInteractions -= interactions.length;
    return { id, parent: parent && ids.get(parent), tag: component.is('wrapper') ? 'body' : component.get('tagName') ?? 'div',
      name: (component.is('wrapper') ? 'Cuerpo' : component.getName()).slice(0, 160),
      classes: component.getClasses().filter(key => classNamePattern.test(key) && key.length <= 120).slice(0, 20),
      text: text ? text.slice(0, 600) : undefined, htmlId: htmlId?.slice(0, 150), attributes,
      ...(Object.keys(styles).length && { styles }), ...(shared && { shared: shared.getName().slice(0, 120) }),
      ...(Object.hasOwn(attrs, 'data-forma-flip-card') && { flipCard: true }),
      ...(computed && { computed: Object.fromEntries(appearance.map(property => [property, computed.getPropertyValue(property).slice(0, 120)])) }),
      ...(interactions.length && { interactions }),
      canContain: !!component.get('droppable') && canEditChildren(editor, component) && !component.is(listType),
    };
  });
  const context: DesignContext = { page: details, routes, device, devices, selection: selected && ids.get(selected), nodes,
    collections: collections.map(({ id, name }) => ({ id, name: name.slice(0, 160) })),
    variables: collections.flatMap(({ id: collection, variables }) => variables.map(({ id, name, group, value, type }) => ({
      id, name: name.slice(0, 160), group: group.slice(0, 100), value: value.slice(0, 180), type, collection,
    }))).slice(0, 120),
    components: library.map((main, index) => ({ id: 'component-' + index, name: main.getName().slice(0, 160), tag: main.get('tagName') ?? 'div' })),
    assets: [...assets].map(([id, asset]) => ({ id, name: asset.name.slice(0, 160) })),
  };
  return { context, data: snapshot(editor), targets, components, assets };
}

function pageDetailsFromRoot(root: Component, id: string, name: string) {
  const details = root.get('formaPage') as { name?: string; path?: string } | undefined;
  return { id, name: (details?.name || name || 'Página').slice(0, 160), path: details?.path ?? '/' };
}

function designVersion(data: ProjectData, pageId: string) {
  type Root = ComponentDefinition & { formaPage?: { path: string }; formaSite?: ReturnType<typeof siteDetails> };
  const pages: { id: string; frames?: { component: Root }[] }[] = data.pages;
  const page = pages.find(page => page.id === pageId), frame = page?.frames?.[0];
  const { formaComments, formaSite, ...root } = frame?.component ?? {};
  const site = pages[0]?.frames?.[0]?.component?.formaSite;
  const routes = pages.map(page => [page.id, page.frames?.[0]?.component?.formaPage?.path]);
  return JSON.stringify([page?.id, root, data.styles, data.symbols, data.assets, routes,
    site?.variableCollections, site?.largeBreakpoints, site?.fonts]);
}

export const staleDesign = () => new Error('El diseño cambió desde que se preparó la propuesta. Vuelve a generarla para revisar la versión actual.');

export function assertCurrentDesign(source: DesignAssistantSource, capture: DesignCapture) {
  if (source.pageId !== capture.context.page.id || source.editor.Pages.getSelected()?.getId() !== source.pageId ||
    designVersion(snapshot(source.editor), source.pageId) !== designVersion(capture.data, source.pageId)) throw staleDesign();
}
