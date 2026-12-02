import { cmsProps, contentProps, customAttributesKey, encodeCustomAttributes, readCustomAttributes } from '../shared/elementBindings';
import { supportsContentProperty, supportsDirectHtmlText } from '../shared/htmlElementProperties';
import grapesjs, { type Component as CoreComponent, type ComponentDataVariable, type ComponentDefinition, type Device as CoreDevice, type Editor, type EditorConfig, type Page as CorePage, type ProjectData, type Selector, type SymbolToUpOptions } from 'grapesjs';
import { anchorKey, commentsKey } from './comments';
import { blankHomePage, isHomePage, isStaticPage } from './pageLibrary';
import { breakpoints, classNamePattern, containers, cssKeyPattern, validCssValue, element, id, makeBlock, textKinds, type BlockId, type Collection, type Component, type ContentProp, type Device, type ElementNode, type Page, type Project, type SiteSettings, type Rules, type Styles } from './model';
import { siteCss } from './render';
import { cleanAttributes, safeUrl } from './htmlAttributes';
export { cleanAttributes } from './htmlAttributes';
import { isExtraBlock, makeExtraBlock, selectOption } from './elementBlocks';
import { nativeSiteSlider } from './siteInteractiveComponents';
import { codeEmbedType, customElementType, elementCode, validCustomTag, voidTags, youtubeType } from './customElements';
import { widgetStyles } from './siteWidgets';
import { nativeSiteNavbar } from './siteNavbar';
import { navbarCanvasStyles } from './siteNavbarStyles';
import { acceptsField } from './cmsValues';
import { getLayout } from './layouts';
import { editableGridStyles, layoutPlaceholder, layoutStyles } from './layoutStyles';
import { boundText, changeListSource, itemType, listDefinition, listSource, listType, owningList, prepareCollectionProject, registerCollectionList, scopeOf, syncListSources } from './collectionList';
import { seedAssetLibrary, trackAssets } from './assets';
import { componentDefinition } from './componentEditing';
import { componentVariants, installVariantProjection } from './componentVariantProjection';
import { clearCopiedVariantData } from '../shared/componentVariants';
import { addedLargeDevices, breakpointMedia, deviceForMedia, deviceOrder, type SiteBreakpoints } from '../shared/breakpoints';

const recordSource = 'forma-record';
const sampledValues = new WeakMap<Editor, string>();
const mediaSpellings = new WeakMap<Editor, Map<Device, Set<string>>>();
const defaultSite = { name: 'Mi sitio', domain: '', hosting: 'static', collections: [] } satisfies SiteDetails;
type SiteDetails = SiteSettings & Pick<Project, 'collections' | 'pageFolders' | 'assetFolders' | 'variableCollections'> & {
  largeBreakpoints?: SiteBreakpoints;
};
type PageDetails = Omit<Page, 'nodes' | 'comments'>;
const typedTags: Partial<Record<ElementNode['kind'], string>> = {
  a: 'link', img: 'image', label: 'label', table: 'table', tbody: 'tbody', tr: 'row', th: 'cell', td: 'cell',
  collection: 'forma-collection',
};

const escapeText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const textNode = (value: string): ComponentDefinition => ({ type: 'textnode', content: value });
function registerComponents(editor: Editor) {
  installVariantProjection(editor);
  registerCollectionList(editor);
  editor.on('component:update:components component:update:tagName', restoreInstanceFields);
  editor.on('component:add', (child: CoreComponent) => restoreInstanceFields(child.parent()));
  editor.Components.addType('textnode', { view: {
    // Repaint the native Text node for model edits, including changes from the inspector and undo.
    updateContent() { this.render(); },
  } });
  editor.on('destroy', () => {
    // Release rules in bulk before per-component teardown scans them.
    editor.UndoManager.stop();
    editor.Css.clear({ silent: true });
    // canMove clears its temporary wrapper on a debounce. Detach that reset's
    // edit notification before the page and frame modules are destroyed.
    const temporary = editor.Components.shallow;
    if (temporary) temporary.components().off('reset', temporary.__upSymbComps);
  });
  editor.on('component:clone', (copy: CoreComponent) => {
    // A native clone (including a symbol instance) is a new location on the page.
    if (copy.has(anchorKey)) copy.unset(anchorKey, { silent: true });
    if (copy.has(commentsKey)) copy.unset(commentsKey, { silent: true });
  });
  editor.Components.addType(customElementType, { model: { defaults: { tagName: 'div' } } });
  for (const type of [codeEmbedType, youtubeType]) {
    editor.Components.addType(type, { model: { defaults: { tagName: 'div', droppable: false, editable: false } } });
  }
  trackAssets(editor);
  editor.Components.addType('forma-layout', { model: { defaults: { styles: layoutStyles } } });
  editor.Components.addType('forma-grid', { model: { defaults: { styles: editableGridStyles } } });
  const nativeImageView = editor.Components.getType('image')!.view.prototype;
  editor.Components.addType('image', {
    model: {
      defaults: { src: '' },
      init(this: CoreComponent) {
        // The inspector edits HTML attributes. GrapesJS also reads its src property on render and export.
        this.on('change:attributes:src', () => this.set('src', this.get('attributes')?.src || '', { silent: true }));
        const overrides = this.getSymbolOverride();
        if (Array.isArray(overrides) && overrides.includes('attributes') && !overrides.includes('src')) {
          this.setSymbolOverride([...overrides, 'src']);
        }
      },
    },
    extendFnView: ['initialize'],
    view: {
      initialize() {
        // A CMS field can supply a canvas URL even when the template has no static source.
        this.classEmpty = 'forma-image-unset';
      },
      updateSrc() {
        if (this.model.get('src')) nativeImageView.updateSrc.call(this);
        else if (this.model.get('attributes')?.src !== undefined) this.model.removeAttributes('src');
      },
      onActive(event?: Event) {
        event?.stopPropagation();
        if (this.model.get('editable')) this.em?.trigger('forma:asset:pick', this.model);
      },
    },
  });
  const variable = editor.Components.getType('data-variable')!.model.prototype as ComponentDataVariable;
  editor.Components.addType('data-variable', { model: {
    getInnerHTML(this: ComponentDataVariable) {
      const value = variable.getInnerHTML.call(this);
      return this.getDataResolver()?.asPlainText ? escapeText(String(value ?? '')) : value;
    },
  } });
}

function responsiveCanvas(editor: Editor) {
  const collection = editor.Css.getAll();
  const clearSpellings = () => mediaSpellings.delete(editor);
  collection.on('reset change:mediaText change:atRuleType', clearSpellings);
  collection.on('add remove', rule => {
    const query = rule.get('mediaText');
    const key = query && deviceForMedia(query);
    if (key && query !== breakpointMedia(key)) clearSpellings();
  });
  editor.on('device:select', (selected?: CoreDevice | null) => {
    const point = breakpoints[selected?.get('id') as Device];
    editor.getConfig().mediaCondition = point && 'min' in point ? 'min-width' : 'max-width';
  });
  const positions = new Map<HTMLElement, Device>();
  const ordered = new WeakSet<Element>();
  function placeRules() {
    for (const [style, device] of positions) {
      const container = style.parentElement;
      const root = container?.parentElement;
      if (!container || !root) continue;
      // GrapesJS creates a style container per device priority, but its canvas
      // recognizes only the single global mediaCondition when choosing a container.
      const prefix = container.id.replace(/-\d+$/, '');
      const base = root.children.namedItem(prefix);
      if (!base || !root.classList.contains(prefix)) continue;
      const slot = (key: Device) => {
        const point = breakpoints[key];
        const boundary = 'min' in point ? point.min : 'max' in point ? point.max : 0;
        return boundary ? root.children.namedItem(prefix + '-' + boundary) : base;
      };
      if (!ordered.has(base)) {
        const slots = deviceOrder.map(slot).filter((node): node is Element => node !== null);
        if (slots.some((node, i) => root.children[i] !== node)) root.append(...slots);
        ordered.add(base);
      }
      const target = slot(device);
      if (target && container !== target) target.append(style);
    }
    positions.clear();
  }
  editor.on('css:mount', ({ rule, ruleView }) => {
    if (rule.isNested() || rule.get('atRuleType') !== 'media') return;
    const device = deviceForMedia(rule.get('mediaText') || '');
    if (!device) return;
    // The mount event fires immediately before GrapesJS appends the style node.
    if (!positions.size) queueMicrotask(placeRules);
    positions.set(ruleView.el, device);
  });
}

export function prepareProject(data: ProjectData) {
  const prepared = prepareCollectionProject(data);
  // Older or external JSON clone producers may have copied definition metadata
  // into the instance as well. Preserve the local choice and native symbol link.
  function clean(node: ComponentDefinition) {
    if (!node || typeof node !== 'object') return;
    if (typeof node.__symbol === 'string') clearCopiedVariantData(node,true);
    // Prior snapshots stored the override only on the current text child.
    if (Array.isArray(node.formaOverrideProps) && node.formaOverrideProps.includes('text') && Array.isArray(node.components) && node.components.length === 1) {
      const child = node.components[0];
      const values = node.formaFieldValues && typeof node.formaFieldValues === 'object' ? node.formaFieldValues : {};
      if (!Object.hasOwn(values,'text') && typeof child === 'object' && child.type === 'textnode' && typeof child.content === 'string') {
        node.formaFieldValues = { ...values, text: child.content };
        if (Array.isArray(node.__symbol_ovrd)) node.__symbol_ovrd = [...new Set([...node.__symbol_ovrd, 'formaFieldValues'])];
      }
    }
    if (Array.isArray(node.components)) for (const child of node.components) if (typeof child === 'object') clean(child);
  }
  for (const definition of prepared.symbols ?? []) clean(definition);
  for (const page of prepared.pages ?? []) for (const frame of page.frames ?? []) clean(frame.component);
  seedAssetLibrary(prepared);
  return prepared;
}

export function createCore(container?: HTMLElement, data?: ProjectData) {
  const config: EditorConfig = {
    container,
    headless: !container,
    projectData: data ? prepareProject(data) : undefined,
    plugins: [registerComponents, responsiveCanvas],
    ...(container ? {} : { undoManager: false }),
    storageManager: false,
    noticeOnUnload: false,
    telemetry: false,
    height: '100%',
    width: '100%',
    showOffsets: false,
    forceClass: false,
    avoidInlineStyle: true,
    jsInHtml: false,
    panels: { defaults: [] },
    canvas: {
      allowExternalDrop: false,
      frameStyle: `
        ${widgetStyles}
        ${navbarCanvasStyles}
        [data-gjs-type="forma-code-embed"], [data-gjs-type="forma-youtube"]:empty, [data-gjs-type="forma-custom-element"]:empty:not(:is(img, input, video, hr, br)) {
          display: block; min-height: 48px; outline: 1px dashed #8392a5; outline-offset: -1px;
        }
        [data-gjs-type="forma-custom-element"][hidden] { display: block !important; opacity: .6; }
        [data-gjs-type="forma-code-embed"]::before, [data-gjs-type="forma-youtube"]:empty::before {
          display: block; padding: 12px; color: #485669; background: #eef1f5; font: 13px/1.6 ui-monospace, monospace; pointer-events: none;
        }
        [data-gjs-type="forma-code-embed"]::before { content: "</>  Código embebido"; }
        [data-gjs-type="forma-youtube"]:empty::before { content: "▷  Vídeo de YouTube"; }
        [data-gjs-type="data-variable"] { pointer-events: none; }
        [data-forma-filtered-out] { display: none !important; }
        [data-disclosure-panel]:is(dialog, [popover]) { display: block; position: static; margin: 8px 0; border: 1px dashed #8093aa; }
        [data-widget="slider"]:has(> [data-slide-controls] > [data-slide-pagination]) > [data-slides] {
          display: grid; grid-auto-columns: 100%; grid-auto-flow: column; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: thin;
        }
        [data-widget="slider"]:has(> [data-slide-controls] > [data-slide-pagination]) > [data-slides] > [data-slide] { min-width: 0; scroll-snap-align: start; }
        [data-forma-item]:empty { min-height: 64px; min-width: 48px; outline: 1px dashed #8093aa; outline-offset: -1px; }
        [data-forma-item]:empty::before { content: "Arrastra un elemento al registro"; display: block; padding: 12px; color: #52647b; font: 12px/1.5 system-ui, sans-serif; pointer-events: none; }
        :where(img.forma-image-unset, img[data-forma-bind-src]):is(:not([src]), [src=""]):not(:where([srcset], [data-forma-layout-media], picture:has(> source[srcset]) > img)) {
          display: block; width: 120px; max-width: 100%; height: 80px; object-fit: none;
          outline: 1px dashed #95a0ad; outline-offset: -1px; background: #eef1f4; cursor: pointer;
          content: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='26' height='26' viewBox='0 0 24 24' fill='none' stroke='%23667385' stroke-width='1.5' stroke-linejoin='round'%3E%3Crect x='3' y='3' width='18' height='18' rx='2'/%3E%3Ccircle cx='8' cy='8' r='1.5'/%3E%3Cpath d='m21 16-5-5-8 10'/%3E%3C/svg%3E");
        }
        img[data-forma-layout-media]:is(:not([src]), [src=""]):not(:where([srcset], picture:has(> source[srcset]) > img)) { content: url("${layoutPlaceholder}"); }
      `,
    },
    deviceManager: {
      devices: deviceOrder.map(id => {
        const point = breakpoints[id];
        const widthMedia = 'min' in point ? point.min + 'px' : 'max' in point ? point.max + 'px' : '';
        // Forma sizes the iframe, including custom widths between breakpoints. A native
        // frame resize would suspend component selection during GrapesJS's transition.
        return { id, name: point.label, width: '', widthMedia };
      }),
    },
  };
  return grapesjs.init(config);
}

export function snapshot(editor: Editor): ProjectData {
  // GrapesJS can attach runtime callbacks to its data. Materialize the JSON
  // before handing a revision to IndexedDB or the portable backup.
  const data: ProjectData = JSON.parse(JSON.stringify(editor.getProjectData()));
  if (Array.isArray(data.dataSources)) data.dataSources = data.dataSources.filter((source) => source.id !== recordSource && source.id !== listSource);
  for (const asset of data.assets ?? []) if (asset && typeof asset === 'object') delete asset._undo;
  // Undo can restore a former settings owner. Store only the current owner's copy in the backup.
  for (const page of data.pages.slice(1)) {
    const wrapper = page.frames?.[0]?.component;
    if (wrapper) delete wrapper.formaSite;
  }
  return data;
}

export function sampleRecord(editor: Editor, values: Record<string, string> = {}) {
  const current = editor.DataSources.get(recordSource);
  const signature = JSON.stringify(values);
  if (current && sampledValues.get(editor) === signature) return;
  sampledValues.set(editor, signature);
  if (current) {
    const old = current.getRecord('current');
    const existing = old?.toJSON() ?? {};
    const { id: _, ...previous } = existing;
    // Remove values belonging to a previously selected template or record.
    const fresh = Object.fromEntries(Object.keys(previous).filter((key) => !(key in values)).map((key) => [key, undefined]));
    editor.UndoManager.skip(() => old?.set({ ...fresh, ...values }));
  } else editor.UndoManager.skip(() => editor.DataSources.add({ id: recordSource, records: [{ ...values, id: 'current' }] }));
}

function media(device: Device) {
  const query = breakpointMedia(device);
  return query ? { atRuleType: 'media', atRuleParams: query } : {};
}

function matchingRules(editor: Editor, selector: string, device: Device) {
  const standard = editor.Css.getRule(selector, media(device));
  const matches = standard ? [standard] : [];
  if (device === 'desktop') return matches;
  let spellings = mediaSpellings.get(editor);
  if (!spellings) {
    spellings = new Map();
    for (const rule of editor.Css.getAll().models) {
      const query = rule.get('mediaText');
      if (!query || rule.isNested() || rule.get('atRuleType') !== 'media') continue;
      const key = deviceForMedia(query);
      if (!key || query === breakpointMedia(key)) continue;
      const variants = spellings.get(key) ?? new Set<string>();
      variants.add(query);
      spellings.set(key, variants);
    }
    mediaSpellings.set(editor, spellings);
  }
  for (const query of spellings.get(device) ?? []) {
    const existing = editor.Css.getRule(selector, { atRuleType: 'media', atRuleParams: query });
    if (existing) matches.push(existing);
  }
  if (matches.length > 1) {
    const rules = editor.Css.getAll();
    matches.sort((a, b) => rules.indexOf(a) - rules.indexOf(b));
  }
  return matches;
}

function readRules(editor: Editor, selector: string): Rules {
  return Object.fromEntries(deviceOrder.map(device => {
    const style: Styles = {};
    for (const rule of matchingRules(editor, selector, device)) {
      for (const [key, value] of Object.entries(rule.getStyle())) {
        if (typeof value !== 'string') continue;
        // A later declaration also comes after earlier shorthand properties.
        delete style[key];
        style[key] = value;
      }
    }
    return [device, style];
  }));
}
export { readRules as readStyleRules };

function addRules(editor: Editor, selector: string, rules: Rules) {
  for (const device of deviceOrder) {
    const styles = rules[device];
    if (!styles) continue;
    const safe = Object.fromEntries(Object.entries(styles).filter(([key, value]) => cssKeyPattern.test(key) && typeof value === 'string' && validCssValue(value)));
    if (Object.keys(safe).length) editor.Css.setRule(selector, safe, media(device));
  }
}

export function elementSelector(component: CoreComponent) {
  const key = component.get('attributes')?.['data-forma-id'];
  return key ? `[data-forma-id="${key}"]` : `#${CSS.escape(component.getId())}`;
}

export function styleTargetSelectors(editor: Editor, component: CoreComponent, scope: string) {
  if (scope) return classNamePattern.test(scope) ? ['.' + scope] : [];
  const { relatives } = editor.Components.getSymbolInfo(component);
  return [...new Set([component, ...relatives].map(elementSelector))];
}

export function updateStyles(editor: Editor, component: CoreComponent, scope: string, device: Device, changes: Styles) {
  updateSelectorStyles(editor, styleTargetSelectors(editor,component,scope), device, changes);
}

export function updateSelectorStyles(editor: Editor, selectors: Iterable<string>, device: Device, changes: Styles) {
  const entries = Object.entries(changes).map(([key, raw]) => [key, raw.trim()] as const);
  if (entries.some(([key, value]) => !cssKeyPattern.test(key) || !validCssValue(value))) return;
  const options = media(device);
  for (const selector of selectors) {
    const matches = matchingRules(editor, selector, device);
    const previous = matches.at(-1);
    for (const earlier of matches.slice(0, -1)) {
      for (const [key, value] of entries) if (!value && Object.hasOwn(earlier.getStyle(), key)) earlier.removeStyle(key);
    }
    const old = previous?.getStyle() ?? {};
    const style = { ...old };
    let reordered = false;
    let changed = false;
    for (const [key, value] of entries) {
      for (const part of value ? borderLonghands(key) : []) {
        if (Object.hasOwn(style, part)) {
          delete style[part];
          changed = true;
        }
      }
      if ((style[key] ?? '') === value) {
        if (!value || !overriddenInRule(style, key, value)) continue;
        reordered = true;
      } else changed = true;
      delete style[key];
      if (value) style[key] = value;
    }
    if (!changed && !reordered) continue;
    if (!previous) editor.Css.setRule(selector, style, options);
    else if (changed) previous.setStyle(style);
    else {
      // Backbone compares objects without key order. Reinsert in the same position
      // so an order-only CSS edit repaints the canvas and has a native undo entry.
      const rules = editor.Css.getAll();
      const at = rules.indexOf(previous);
      const next = { ...previous.toJSON(), style };
      editor.Css.remove(previous);
      rules.add(next, { at });
    }
  }
}

function borderLonghands(property: string) {
  if (property === 'border-radius') return ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(corner => 'border-' + corner + '-radius');
  if (['border-width', 'border-style', 'border-color'].includes(property)) {
    return ['top', 'right', 'bottom', 'left'].map(side => 'border-' + side + property.slice(6));
  }
  return [];
}

function overriddenInRule(styles: Record<string, unknown>, key: string, value: string) {
  if (key.startsWith('--') || Object.keys(styles).at(-1) === key) return false;
  const declaration = document.createElement('div').style;
  for (const [property, raw] of Object.entries(styles)) if (typeof raw === 'string') declaration.setProperty(property, raw);
  const before = declaration.cssText;
  declaration.setProperty(key, value);
  return before !== declaration.cssText;
}

export function updateStyle(editor: Editor, component: CoreComponent, scope: string, device: Device, key: string, value: string) {
  updateStyles(editor, component, scope, device, { [key]: value });
}

function legacyNode(editor: Editor, node: ElementNode, template = false, collections?: Collection[], importRules = true): ComponentDefinition {
  if (node.kind === 'instance') return {
    tagName: 'div', name: node.name, formaImport: { id: node.componentId, values: node.values ?? {} },
  };
  const attrs = cleanAttributes(node.attrs);
  if (attrs.id) attrs['data-forma-original-id'] = attrs.id;
  if (node.customAttributes?.length) attrs[customAttributesKey] = encodeCustomAttributes(node.customAttributes);
  if (node.pageLink) attrs['data-forma-page'] = node.pageLink;
  for (const prop of cmsProps) if (node.bindings?.[prop]) attrs[`data-forma-bind-${prop}`] = node.bindings[prop];
  if (node.bindings?.text && node.text) attrs['data-forma-fallback-text'] = node.text;
  if (importRules && !template && Object.keys(node.styles).length && /^[\w-]+$/.test(node.id)) {
    attrs['data-forma-id'] = node.id;
    addRules(editor, `[data-forma-id="${node.id}"]`, node.styles);
  }
  if (node.kind === 'collection') {
    const item = node.children[0];
    if (item?.kind === 'collection-item') {
      const list = listDefinition(node.collectionId);
      const itemTag = item.customTag === 'div' || item.customTag === 'li' || item.customTag === 'details' ? item.customTag : 'article';
      const row = legacyNode(editor, { ...item, kind: itemTag }, template, collections, importRules);
      const listTag = node.customTag === 'ul' || node.customTag === 'ol' ? node.customTag : 'div';
      return { ...list, tagName: listTag, name: node.name, formaKey: node.id, classes: node.classes.filter(name => classNamePattern.test(name)), attributes: { ...attrs, ...list.attributes },
        components: [{ ...row, type: itemType, copyable: false, attributes: { ...row.attributes, 'data-forma-item': '' } }] };
    }
    const list = listDefinition(node.collectionId, { bindings: node.bindings ?? {}, collection: collections?.find((c) => c.id === node.collectionId) });
    return { ...list, name: node.name, formaKey: node.id, classes: [...new Set([...node.classes, 'cms-grid'])],
      attributes: { ...attrs, ...list.attributes } };
  }
  const textBinding = !node.children.length && validCustomTag(node.kind) && supportsDirectHtmlText(node.kind) && !('data-widget' in attrs)
    ? node.bindings?.text : undefined;
  const content = textBinding
    ? [boundText(textBinding, node.text ?? '')]
    : node.text ? [textNode(node.text)] : [];
  return {
    tagName: node.kind,
    type: typedTags[node.kind] ?? (textKinds.includes(node.kind) ? 'text' : undefined),
    name: node.name,
    formaKey: node.id,
    formaFallback: node.bindings?.text ? node.text ?? '' : undefined,
    attributes: attrs,
    classes: node.classes.filter((name) => classNamePattern.test(name)),
    style: template ? node.styles.desktop : undefined,
    editable: textBinding || (node.kind === 'label' && node.children.length) ? false : undefined,
    droppable: node.kind === 'form' ? ':not(form)' : node.kind === 'ul' || node.kind === 'ol' ? 'li' : containers.includes(node.kind) ? undefined : false,
    components: [...content, ...node.children.map((child) => legacyNode(editor, child, template, collections, importRules))],
  };
}

export function fragmentDefinition(editor: Editor, tree: ElementNode) {
  return legacyNode(editor, tree, false, undefined, false);
}

export function applyFragmentStyles(editor: Editor, root: CoreComponent, tree: ElementNode) {
  const rules = new Map<string, Rules>();
  function collect(node: ElementNode) {
    rules.set(node.id, node.styles);
    node.children.forEach(collect);
  }
  collect(tree);
  root.onAll(node => {
    const style = rules.get(node.get('formaKey'));
    if (style) addRules(editor, elementSelector(node), style);
  });
}

export function pageDetails(page: Page): PageDetails {
  return {
    id: page.id, name: page.name, path: page.path, seoTitle: page.seoTitle, description: page.description,
    collectionId: page.collectionId, kind: page.kind, noIndex: page.noIndex, canonicalUrl: page.canonicalUrl,
    ...(page.openGraph && { openGraph: { ...page.openGraph } }),
    ...(page.customCode && { customCode: { ...page.customCode } }),
  };
}

export function migrateLegacy(editor: Editor, project: Project) {
  const { name, domain, hosting, language, favicon, seo, fonts, collections, pageFolders, assetFolders, variableCollections, largeBreakpoints } = project;
  const site: SiteDetails = { name, domain, hosting, language, favicon, seo, fonts, collections, pageFolders, assetFolders, variableCollections, largeBreakpoints };
  editor.UndoManager.skip(() => {
    syncListSources(editor, project.collections);
    editor.Css.addRules(siteCss);
    Object.entries(project.classes).filter(([key]) => classNamePattern.test(key)).forEach(([key, rules]) => addRules(editor, `.${key}`, rules));
    const pages = project.pages.map((page, index) => ({
      id: page.id, name: page.name,
      component: { type: 'wrapper', formaPage: pageDetails(page), ...(page.comments?.length && { [commentsKey]: page.comments }), ...(index === 0 ? { formaSite: site } : {}), components: page.nodes.map((node) => legacyNode(editor, node, false, project.collections)) },
    }));
    const blank = editor.Pages.getAll()[0];
    const added = pages.map((page) => {
      const addedPage = editor.Pages.add(page);
      if (!addedPage) throw new Error(`No se pudo convertir la página «${page.name}».`);
      return addedPage;
    });
    if (blank && added.length && !added.includes(blank)) editor.Pages.remove(blank);
    const home = added[0].getMainComponent();
    const symbols = new Map<string, CoreComponent>();
    const pending = new Set<string>();

    function replaceInstances(root: CoreComponent) {
      for (const child of [...root.components().models]) {
        const ref = child.get('formaImport') as { id: string; values: Record<string, string> } | undefined;
        if (!ref) { replaceInstances(child); continue; }
        const main = getSymbol(ref.id);
        const instance = editor.Components.addSymbol(main);
        if (!instance) throw new Error('No se pudo convertir una instancia del proyecto anterior.');
        instance.setName(child.getName());
        for (const field of fieldsFor(main)) {
          const key = `${field.nodeId}:${field.prop}`;
          if (Object.hasOwn(ref.values, key)) setInstanceValue(instance, main, field, ref.values[key], true);
        }
        const at = root.components().indexOf(child);
        child.remove();
        root.append(instance, { at });
      }
    }
    function getSymbol(key: string): CoreComponent {
      const existing = symbols.get(key);
      if (existing) return existing;
      if (pending.has(key)) throw new Error('El proyecto anterior contiene un ciclo de componentes compartidos.');
      const definition = project.components.find(({ id }) => id === key);
      if (!definition) throw new Error('Falta un componente compartido del proyecto anterior.');
      pending.add(key);
      const root = home.append(legacyNode(editor, definition.root, false, project.collections))[0];
      replaceInstances(root);
      const main = editor.Components.addSymbol(root);
      if (!main) throw new Error(`No se pudo convertir «${definition.name}».`);
      main.set({ name: definition.name, formaFields: definition.fields });
      root.remove();
      symbols.set(key, main);
      pending.delete(key);
      return main;
    }
    project.components.forEach((definition) => getSymbol(definition.id));
    added.forEach((page) => replaceInstances(page.getMainComponent()));
    added.forEach((page) => migrateElementRules(editor, page.getMainComponent()));
    editor.Pages.select(added[0]);
  });
  editor.UndoManager.clear();
  editor.clearDirtyCount();
}

function migrateElementRules(editor: Editor, component: CoreComponent) {
  // Shared symbols retain their common selector. Individual element rules move
  // to the component ID so GrapesJS can clone and edit those rules independently.
  const importedId = component.get('attributes')?.['data-forma-original-id'];
  if (importedId && importedId === component.getId()) component.removeAttributes('data-forma-original-id');
  if (editor.Components.getSymbolInfo(component).isSymbol) return;
  if (component.get('attributes')?.['data-forma-id']) {
    const legacySelector = elementSelector(component);
    addRules(editor, `#${CSS.escape(component.getId())}`, readRules(editor, legacySelector));
    component.removeAttributes('data-forma-id');
    for (const device of deviceOrder)
      for (const rule of matchingRules(editor, legacySelector, device)) editor.Css.remove(rule);
  }
  component.components().forEach((child: CoreComponent) => migrateElementRules(editor, child));
}

export function makeCoreBlock(editor: Editor, block: BlockId, collectionId?: string) {
  if (isExtraBlock(block)) return makeExtraBlock(block);
  if (block === 'collection') return listDefinition(collectionId);
  if (block === 'navbar') return legacyNode(editor, nativeSiteNavbar(), true);
  if (block === 'slider') return legacyNode(editor, nativeSiteSlider(), true);
  const template = legacyNode(editor, makeBlock(block, collectionId), true);
  if (block === 'grid') {
    template.type = 'forma-grid';
    template.attributes = { ...template.attributes, 'data-layout-part': 'editable-grid' };
    template.classes = ['forma-grid'];
    template.style = {};
  }
  return template;
}

export function makeCoreLayout(editor: Editor, id: string): ComponentDefinition | undefined {
  const template = getLayout(id);
  if (template) return { ...legacyNode(editor, template.build(), true), type: 'forma-layout' };
}

function siteRoot(editor: Editor) {
  return editor.Pages.getAll()[0].getMainComponent();
}

export function siteDetails(editor: Editor): SiteDetails {
  return siteRoot(editor).get('formaSite') ?? defaultSite;
}

export function removePage(editor: Editor, pageId: string, replacementId?: string) {
  const pages = editor.Pages;
  const target = pages.get(pageId);
  if (!target) return;
  const siteOwner = siteRoot(editor);
  const others = pages.getAll().filter(page => page !== target);
  const details = (page: CorePage) => page.getMainComponent().get('formaPage') as PageDetails;
  const removingHome = isHomePage(details(target));
  let home = others.find(page => isHomePage(details(page)));
  if (removingHome) {
    const candidates = others.filter(page => isStaticPage(details(page)));
    if (replacementId || candidates.length) {
      home = candidates.find(page => page.getId() === replacementId);
      if (!home) throw new Error('Elige una página disponible para el nuevo inicio.');
      home.getMainComponent().set('formaPage', { ...details(home), path: '/' });
      pages.move(home, { at: 0 });
    } else {
      const blank = blankHomePage();
      home = pages.add({ id: blank.id, name: blank.name, component: { type: 'wrapper', formaPage: pageDetails(blank) } }, { at: 0 });
      if (!home) throw new Error('No se pudo crear la nueva página de inicio.');
    }
  }
  const first = pages.getAll().find(page => page !== target);
  if (!first) throw new Error('El sitio necesita una página de inicio.');

  // Backups store the site's settings, folders and CMS collections on the first wrapper.
  if (first.getMainComponent() !== siteOwner) {
    first.getMainComponent().set('formaSite', siteOwner.get('formaSite'));
  }
  if (pages.getSelected() === target) {
    editor.select();
    pages.select(home ?? first);
  }
  pages.remove(target);
  const roots = [...editor.Components.getSymbols(), ...others.map(page => page.getMainComponent())];
  const localUpdate: SymbolToUpOptions = { noPropagate: true };
  for (const root of roots) root.onAll(node => {
    const attrs = node.get('attributes');
    if (attrs?.['data-forma-page'] !== pageId) return;
    const next = { ...attrs };
    if (removingHome && home) next['data-forma-page'] = home.getId();
    else {
      delete next['data-forma-page'];
      // GrapesJS omits false attributes from HTML but retains them in the redo snapshot.
      if (!next['data-forma-bind-href']) next.href = false;
    }
    node.setAttributes(next, localUpdate);
  });
}

export function updateSite(editor: Editor, change: (site: SiteDetails) => void) {
  const root = siteRoot(editor);
  const next = structuredClone(siteDetails(editor));
  change(next);
  root.set('formaSite', next);
  editor.trigger('forma:site:update');
}

export function savePage(editor: Editor, page: Page, addShared: boolean, options: { select?: boolean; fields?: Collection['fields'] } = {}) {
  const existing = editor.Pages.get(page.id);
  if (existing) {
    existing.getMainComponent().set('formaPage', pageDetails(page));
    existing.set('name', page.name);
    if (options.select !== false) editor.Pages.select(existing);
    return;
  }
  const home = siteRoot(editor);
  const shared = addShared ? home.components().models.filter((component) =>
    editor.Components.getSymbolInfo(component).isInstance && ['header', 'footer'].includes(component.get('tagName') ?? '')) : [];
  const heading = { tagName: 'h1', name: 'Título principal', type: 'text', classes: ['section-title'], components: [textNode(page.name)] };
  const titleField = options.fields?.find((field) => field.type === 'text');
  const components: ComponentDefinition[] = options.fields?.length ? options.fields.map((field) => {
    const title = field === titleField;
    const node = acceptsField('src', field)
      ? element('img', field.name, { bindings: { src: field.key, alt: titleField?.key }, classes: ['story-image'] })
      : field.type !== 'text' && acceptsField('href', field)
      ? element('a', field.name, { bindings: { text: field.key, href: field.key }, classes: ['story-copy'] })
      : element(title ? 'h1' : 'p', field.name, { text: title ? field.name : '', bindings: { text: field.key }, classes: [title ? 'section-title' : 'story-copy'] });
    return legacyNode(editor, node, true);
  }) : [heading];
  if (page.kind === 'not-found') {
    const homeId = editor.Pages.getAll().find(p => p.getMainComponent().get('formaPage')?.path === '/')?.getId();
    heading.components = [textNode('Página no encontrada')];
    components.push({ tagName: 'a', type: 'link', name: 'Volver al inicio',
      attributes: { href: '/', 'data-forma-page': homeId }, components: [textNode('Volver al inicio')] });
  }
  const body = { tagName: 'main', name: 'Contenido principal', classes: ['studio-section'], components };
  const model = editor.Pages.add({ id: page.id, name: page.name, component: {
    type: 'wrapper', formaPage: pageDetails(page), components: page.kind === 'template' ? [] : [body],
  } });
  if (!model) throw new Error('No se pudo crear la página.');
  const wrapper = model.getMainComponent();
  shared.forEach((component) => {
    const instance = editor.Components.addSymbol(component);
    if (instance) wrapper.append(instance, component.get('tagName') === 'header' ? { at: 0 } : {});
  });
  if (options.select !== false) editor.Pages.select(model);
}

function publicChildren(component: CoreComponent) {
  if (component.is(listType)) return component.components().models.slice(0, 1);
  return component.components().models.filter(child => !child.is('textnode') && !child.is('data-variable') && child.get('layerable') !== false);
}
export function getKind(component: CoreComponent, editor: Editor, inspectRoot = false): ElementNode['kind'] {
  if (!inspectRoot && componentDefinition(editor,component)) return 'instance';
  if (component.is(listType)) return 'collection';
  if (component.is(itemType)) return 'collection-item';
  if (component.is(customElementType)) return 'custom-element';
  if (component.is(codeEmbedType)) return 'code-embed';
  if (component.is(youtubeType)) return 'youtube';
  return component.get('tagName') as ElementNode['kind'];
}

function fieldText(component: CoreComponent) {
  if (component.is('textnode')) return String(component.get('content') ?? '');
  const fallback = component.get('formaFallback');
  if (typeof fallback === 'string' && component.get('attributes')?.['data-forma-bind-text']) return fallback;
  const div = document.createElement('div');
  // Read the rendered content without attaching it to the active document.
  div.innerHTML = component.getInnerHTML();
  return div.textContent ?? '';
}

type Field = Component['fields'][number];
function fieldsFor(main: CoreComponent): Field[] {
  return main.get('formaFields') ?? [];
}
function fieldComponent(root: CoreComponent, key: string): CoreComponent | undefined {
  if (root.get('formaKey') === key) return root;
  for (const child of publicChildren(root)) {
    const match = fieldComponent(child, key);
    if (match) return match;
  }
}
function changeText(component: CoreComponent, value: string, bind?: string) {
  if (bind) {
    component.set({ formaFallback: value, editable: false });
    component.components([boundText(bind, value, scopeOf(owningList(component)))]);
  } else {
    const children = component.components();
    if (children.length === 1 && children.at(0).is('textnode')) children.at(0).set('content', value);
    else component.components([textNode(value)]);
  }
}

function supportsComponentField(component: CoreComponent, prop: ContentProp, type?: string) {
  const tag = component.get('tagName')?.toLowerCase() ?? 'div';
  const attrs = component.get('attributes') ?? {};
  const children = component.components().models;
  const editableText = prop === 'text' && validCustomTag(tag) && !('data-widget' in attrs) &&
    ![codeEmbedType, youtubeType, customElementType, listType, itemType].some(type => component.is(type)) &&
    (children.length > 0 || textKinds.some(kind => kind === tag) || component.is('text') || !!attrs['data-forma-bind-text']) &&
    children.every(child => child.is('textnode') || child.is('data-variable'));
  return supportsContentProperty(tag,prop,editableText,type ?? attrs.type);
}

function restoreInstanceFields(component?: CoreComponent) {
  const values = component?.get('formaFieldValues') as Partial<Record<ContentProp,string>> | undefined;
  if (!component || !values) return;
  for (const prop of contentProps) {
    const saved = values[prop];
    if (typeof saved !== 'string' || !component.get('formaOverrideProps')?.includes(prop) || !supportsComponentField(component,prop)) continue;
    const value = prop === 'src' || prop === 'href' ? safeUrl(saved,prop === 'src') : saved;
    if (prop === 'text') {
      const children = component.components();
      if (children.length !== 1 || !children.at(0).is('textnode')) continue;
      const child = children.at(0);
      child.setSymbolOverride(['content']);
      if (child.get('content') !== value) child.set('content',value);
    } else if (component.get('attributes')?.[prop] !== value) component.addAttributes({ [prop]: value });
  }
}

function setInstanceValue(instance: CoreComponent, main: CoreComponent, field: Field, value?: string, importing = false) {
  const destination = fieldComponent(instance, field.nodeId);
  const source = fieldComponent(main, field.nodeId);
  if (!destination || !source) return;
  const supported = supportsComponentField(source,field.prop) && supportsComponentField(destination,field.prop);
  if (!supported && !importing) return;
  const props = new Set<ContentProp>(destination.get('formaOverrideProps') ?? []);
  const values = { ...destination.get('formaFieldValues') } as Partial<Record<ContentProp,string>>;
  const attributeKeys = destination.is('image') ? ['attributes', 'src'] : ['attributes'];
  const overrideKeys = ['formaOverrideProps', 'formaFieldValues'];
  if (value === undefined) {
    props.delete(field.prop);
    delete values[field.prop];
  } else {
    props.add(field.prop);
    values[field.prop] = field.prop === 'src' || field.prop === 'href' ? safeUrl(value,field.prop === 'src') : value;
  }
  destination.setSymbolOverride([...overrideKeys,...attributeKeys]);
  destination.set({ formaOverrideProps:[...props], formaFieldValues:values });
  const inherited = field.prop === 'text' ? fieldText(source) : source.get('attributes')?.[field.prop] ?? '';
  const next = values[field.prop] ?? inherited;
  if (supported && field.prop === 'text') {
    const children = destination.components();
    if (children.length !== 1 || !children.at(0).is('textnode')) children.reset([textNode(fieldText(source))], { silent: true });
    const child = children.at(0);
    // Preserve the link between the text nodes while overriding the text value.
    child.setSymbolOverride(['content']);
    child.set('content', next);
    if (value === undefined) child.setSymbolOverride([]);
  } else if (supported) destination.addAttributes({ [field.prop]: field.prop === 'alt' ? next : safeUrl(next,field.prop === 'src') });
  destination.setSymbolOverride([...overrideKeys, ...([...props].some((prop) => prop !== 'text') ? attributeKeys : [])]);
}

export function readNode(editor: Editor, component: CoreComponent, detail = false, inspectRoot = false): ElementNode {
  const kind = getKind(component, editor, inspectRoot);
  const info = kind === 'instance' ? editor.Components.getSymbolInfo(component) : undefined;
  const raw = component.get('attributes') ?? {};
  const attrs = cleanAttributes(Object.fromEntries(Object.entries(raw).filter(([key]) => !key.startsWith('data-forma-'))));
  const bindings: ElementNode['bindings'] = {};
  for (const prop of cmsProps) if (raw[`data-forma-bind-${prop}`]) bindings[prop] = raw[`data-forma-bind-${prop}`];
  const values: Record<string, string> = {};
  if (detail && info?.main) for (const field of fieldsFor(info.main)) {
    const target = fieldComponent(component, field.nodeId);
    if (target?.get('formaOverrideProps')?.includes(field.prop)) {
      const saved = target.get('formaFieldValues')?.[field.prop];
      values[`${field.nodeId}:${field.prop}`] = typeof saved === 'string' ? saved
        : field.prop === 'text' ? fieldText(target) : target.get('attributes')?.[field.prop] ?? '';
    }
  }
  return {
    id: component.cid,
    kind,
    name: component.is('wrapper') ? 'Cuerpo' : component.getName(),
    text: detail && kind !== 'instance' && supportsComponentField(component,'text') ? fieldText(component) : undefined,
    ...(detail && kind === 'custom-element' && {
      customTag: component.get('tagName'), hasContent: component.components().length > 0,
      customText: component.components().models.filter(child => child.is('textnode')).map(fieldText).join(''),
    }),
    ...(detail && kind === 'code-embed' && { code: elementCode(component.get('formaCode')) }),
    ...(detail && kind === 'select' && { options: component.components().models.filter(child => child.get('tagName') === 'option')
      .map(option => ({ id: option.cid, label: fieldText(option), value: String(option.getAttributes().value ?? '') })) }),
    attrs, classes: component.getClasses(), styles: detail ? readRules(editor, elementSelector(component)) : {},
    children: detail || kind === 'instance' ? [] : publicChildren(component).map((item) => readNode(editor, item)),
    pageLink: raw['data-forma-page'],
    componentId: info?.main?.getId(),
    collectionId: raw['data-forma-collection'],
    bindings, values, customAttributes: readCustomAttributes(raw[customAttributesKey]),
  };
}

function definitionNode(editor: Editor, component: CoreComponent, root = component): ElementNode {
  const node = readNode(editor, component, true, root === component);
  return { ...node, id: component.get('formaKey') ?? component.cid,
    children: node.kind === 'instance' ? [] : publicChildren(component).map((child) => definitionNode(editor,child,root)) };
}

export function siteClassNames(editor: Editor) {
  return editor.Selectors.getAll().filter((selector: Selector) => selector.isClass())
    .map(selector => selector.get('name')).filter((name): name is string => !!name);
}

export function readProject(editor: Editor, { classRules = true } = {}): Project {
  const site = siteDetails(editor);
  return {
    ...defaultSite,
    ...site,
    largeBreakpoints: addedLargeDevices(site.largeBreakpoints),
    version: 2,
    pages: editor.Pages.getAll().filter(page => !page.get('skipFromStorage')).map((page): Page => ({
      id: page.get('id') ?? '', name: page.getName() || 'Página', path: '/', seoTitle: '', description: '',
      ...(page.getMainComponent().get('formaPage') as PageDetails | undefined), comments: page.getMainComponent().get(commentsKey), nodes: [],
    })),
    classes: classRules ? Object.fromEntries(siteClassNames(editor).map(name => [name, readRules(editor, `.${name}`)])) : {},
    components: editor.Components.getSymbols().map((main) => ({
      id: main.getId(), name: main.getName(), root: definitionNode(editor, main), fields: fieldsFor(main), variants:componentVariants(main),
    })),
  };
}

export function changeNode(editor: Editor, component: CoreComponent, previous: ElementNode, change: (node: ElementNode) => void) {
  const next = structuredClone(previous);
  change(next);
  const info = editor.Components.getSymbolInfo(component);
  if (previous.kind === 'instance' && info.main) {
    for (const field of fieldsFor(info.main)) {
      const key = `${field.nodeId}:${field.prop}`;
      if (next.values?.[key] !== previous.values?.[key]) setInstanceValue(component, info.main, field, next.values?.[key]);
    }
    return;
  }
  if (next.name !== previous.name) component.setName(next.name);
  if (next.kind !== previous.kind) component.set('tagName', next.kind);
  if (next.customTag && next.customTag !== previous.customTag && validCustomTag(next.customTag)) {
    const emptyTag = voidTags.has(next.customTag);
    if (!emptyTag || !component.components().length) component.set({ tagName: next.customTag, void: emptyTag, droppable: !emptyTag });
  }
  if (next.customText !== previous.customText && !component.get('void') && supportsDirectHtmlText(next.customTag || 'div')) {
    const children = component.components().models.filter(child => child.is('textnode'));
    if (next.customText) {
      if (children[0]) children.shift()!.set('content', next.customText);
      else component.append(textNode(next.customText), { at: 0 });
    }
    children.forEach(child => child.remove());
  }
  if (next.code && JSON.stringify(next.code) !== JSON.stringify(previous.code)) component.set('formaCode', elementCode(next.code));
  for (const prop of contentProps) {
    if (next.bindings?.[prop] && next.bindings[prop] !== previous.bindings?.[prop] && !supportsComponentField(component,prop,next.attrs.type)) {
      if (previous.bindings?.[prop]) next.bindings[prop] = previous.bindings[prop];
      else delete next.bindings[prop];
    }
  }
  if (next.options && JSON.stringify(next.options) !== JSON.stringify(previous.options)) {
    const options = new Map(component.components().models.filter(child => child.get('tagName') === 'option').map(child => [child.cid, child]));
    for (const { id, label, value } of next.options) {
      const option = id && options.get(id);
      if (!option) { component.append(selectOption(label, value)); continue; }
      options.delete(option.cid);
      if (fieldText(option) !== label) changeText(option, label);
      if (option.getAttributes().value !== value) option.addAttributes({ value });
    }
    options.forEach(option => option.remove());
  }
  const safeAttrs = cleanAttributes(next.attrs);
  const attrs = { ...component.get('attributes'), ...safeAttrs };
  Object.keys(previous.attrs).filter((key) => !(key in safeAttrs)).forEach((key) => delete attrs[key]);
  if (next.pageLink) attrs['data-forma-page'] = next.pageLink;
  else delete attrs['data-forma-page'];
  if (next.kind === 'collection') {
    attrs['data-forma-collection'] = next.collectionId ?? '';
    if (next.collectionId !== previous.collectionId) changeListSource(component, next.collectionId ?? '');
  }
  for (const prop of cmsProps) {
    if (next.bindings?.[prop]) attrs[`data-forma-bind-${prop}`] = next.bindings[prop];
    else delete attrs[`data-forma-bind-${prop}`];
  }
  if (next.customAttributes?.length) attrs[customAttributesKey] = encodeCustomAttributes(next.customAttributes);
  else delete attrs[customAttributesKey];
  if (!next.bindings?.text || next.text === '') delete attrs['data-forma-fallback-text'];
  else if (next.text !== undefined) attrs['data-forma-fallback-text'] = next.text;
  if (JSON.stringify(attrs) !== JSON.stringify(component.get('attributes'))) component.setAttributes(attrs);
  if ((next.text !== previous.text || next.bindings?.text !== previous.bindings?.text) && supportsComponentField(component,'text')) {
    if (previous.bindings?.text && !next.bindings?.text) component.set({ formaFallback: undefined, editable: true });
    changeText(component, next.text ?? '', next.bindings?.text);
  }
}

export function componentById(root: CoreComponent, cid: string): CoreComponent | undefined {
  if (root.cid === cid) return root;
  for (const child of root.components().models) {
    const component = componentById(child, cid);
    if (component) return component;
  }
}

export function closestSymbol(editor: Editor, selected: CoreComponent | undefined) {
  while (selected) {
    const main = componentDefinition(editor,selected);
    if (main) return { instance: selected, main };
    selected = selected.parent();
  }
}

export function exposeField(main: CoreComponent, target: CoreComponent, prop: ContentProp, expose: boolean) {
  if (expose && !supportsComponentField(target,prop)) return;
  let key = target.get('formaKey') as string | undefined;
  if (!key) { key = id(); target.set('formaKey', key); }
  const fields = fieldsFor(main).filter((item) => item.nodeId !== key || item.prop !== prop);
  if (expose) fields.push({ nodeId: key, prop, label: prop === 'text' ? target.getName() : `${target.getName()} · ${prop}` });
  main.set('formaFields', fields);
}
