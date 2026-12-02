import { contentProps, listFilterAttributes, selectCollectionAttribute, type CmsFieldTarget } from '../shared/elementBindings';
import { supportsContentProperty } from '../shared/htmlElementProperties';
import { bindingSelector, cmsIdSelector, projectCanvasIdStyles, startSettingsProjection } from './cmsElementSettings';
import { safeUrl } from './htmlAttributes';
export { safeUrl } from './htmlAttributes';
import type { Component as CoreComponent, Editor } from 'grapesjs';
import { modeAttribute, variableStyles } from './designVariables';
import { parse } from 'postcss';
import { headingTags, id, lowerSlug, type Collection, type Entry, type Page, type Project } from './model';
import { recordId, recordPage, recordSlug } from './collectionList';
import { acceptsField, acceptsRecordSlug, entryLabel, fieldValue, listValues, richTextParts } from './cmsValues';
import { interactionsOf, type Interaction } from './interactions';
import { motionSequenceTag } from './motionPlayback';
import formaLicense from '../LICENSE?raw';
import lucideLicense from '../node_modules/lucide-react/LICENSE?raw';
import { lenisLicense, siteScrollCss, siteScrollScript } from './siteScroll';
import { notFoundPath } from './pageLibrary';
import { codeEmbedType, customElementType, elementCode, validCustomTag, youtubeType, youtubeId, type ElementCode } from './customElements';
import { portableSiteWidgets, widgetStyles } from './siteWidgets';
import { storefrontScript } from './storefront';
import { storefrontStyles } from './storefrontStyles';
import { cardHoverStyles } from './siteInteractiveComponents';
export { bindSite } from './siteWidgets';
import { siteLanguage, siteOrigin } from './siteMetadata';
import { siteFontStyles } from './siteFontStyles';
import { fontMime, matchesFontFormat, type SiteFontFile } from '../shared/siteFonts';
import { publishedAppAssets } from './publishedAppAssets';
import type { PublishedSiteApps } from '../shared/publishedSiteApps';
import { isPageWebUrl } from '../shared/pageSettings';
import { canonicalBaseUrl, robotsFile, siteIndexable } from '../shared/siteSeo';
import { rewriteSiteMedia } from '../shared/siteMediaReferences';
import { variantAttribute, variantAttributes, type VariantPreview } from './componentVariantProjection';
import { inertPageDocument } from './inertPageDocument';
import { breakpointMedia, deviceForMedia, deviceOrder } from '../shared/breakpoints';

export interface SiteRoute { page: Page; entry?: Entry; path: string }

export function routesFor(project: Project): SiteRoute[] {
  return project.pages.flatMap((page) => {
    if (page.kind === 'template') return [];
    if (!page.collectionId) return [{ page, path: page.path }];
    const entries = project.collections.find(({ id }) => id === page.collectionId)?.entries ?? [];
    return entries.map((entry) => ({ page, entry, path: `${page.path}${entry.slug}/` }));
  });
}

export function pageRoute(project: Project, page: Page, slug?: string): SiteRoute {
  const candidates = routesFor(project).filter((route) => route.page.id === page.id);
  return candidates.find((route) => route.entry?.slug === slug) ?? candidates[0] ?? { page, path: page.path };
}

const escape = (value: string) => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
const rootUrl = (path: string) => path.replace(/^\//, '');
const relativeFile = (from: string, target: string) => from === notFoundPath
  ? rootUrl(target) : `${'../'.repeat(from.split('/').filter(Boolean).length)}${rootUrl(target)}`;
const pageFile = (path: string) => path === notFoundPath ? '404.html' : `${rootUrl(path)}index.html`;

export const siteCss = `
${cardHoverStyles}
* { box-sizing: border-box; }
body { margin: 0; color: #222923; background: #fff; font: 16px/1.5 system-ui, sans-serif; }
${headingTags.join(', ')}, p { margin: 0; }
a { color: inherit; text-underline-offset: .2em; }
nav a { text-decoration: none; }
nav a[aria-current="page"] { text-decoration: underline; }
img { display: block; max-width: 100%; }
button, input, textarea { font: inherit; }
button { cursor: pointer; }
input, textarea { border: 1px solid #b5bcb6; border-radius: 4px; padding: 10px 12px; color: inherit; }
button { border: 1px solid #b5bcb6; border-radius: 4px; padding: 8px 14px; background: #fff; color: inherit; }
button:where([type="submit"]) { color: #fff; background: #283c30; }
table { border-collapse: collapse; }
td, th { border: 1px solid #b5bcb6; padding: 8px; text-align: start; }
img[src=""] { display: none; }
.cms-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.cms-card { display: grid; gap: 8px; border: 1px solid #e4e4de; padding: 16px; }
.cms-card img { width: 100%; aspect-ratio: 16 / 8; object-fit: cover; }
.cms-card h3 { font-size: 23px; line-height: 1.2; }
.cms-card p { color: #515950; }
.cms-card a { justify-self: start; font-weight: 600; }
.forma-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; min-height: 56px; }
@media ${breakpointMedia('mobile')} {
  .cms-grid { grid-template-columns: 1fr; }
  .forma-grid { grid-template-columns: 1fr; }
  header:not([data-widget="navbar"]) [data-navigation]:not([data-open]) { display: none; }
}
`;

export function pageMetadata(project: Project, { page, entry, path }: SiteRoute, staging = false) {
  const collection = project.collections.find(({ id }) => id === page.collectionId);
  const titleField = collection?.fields.find(({ type }) => type === 'text');
  const heading = titleField && entry?.values[titleField.key];
  const title = heading ? `${heading} — ${project.name}` : page.seoTitle || `${page.name} — ${project.name}`;
  const description = entry?.values.summary || page.description;
  const canonicalBase = canonicalBaseUrl(project.seo?.canonicalBase ?? '') || siteOrigin(project.domain);
  return {
    title, description,
    noIndex: page.kind === 'not-found' || page.noIndex === true || entry?.noIndex === true || !siteIndexable(project.seo, staging),
    canonicalUrl: page.canonicalUrl && isPageWebUrl(page.canonicalUrl) ? page.canonicalUrl : canonicalBase ? canonicalBase + path : '',
    openGraph: {
      title: page.openGraph?.title?.trim() || title,
      description: page.openGraph?.description?.trim() || description,
      image: page.openGraph?.image && isPageWebUrl(page.openGraph.image) ? page.openGraph.image : '',
    },
  };
}

export function pageMetaTags(meta: ReturnType<typeof pageMetadata>, googleVerification?: string) {
  const og = meta.openGraph;
  return [
    `<title>${escape(meta.title)}</title>`,
    `<meta name="description" content="${escape(meta.description)}">`,
    meta.noIndex && '<meta name="robots" content="noindex">',
    googleVerification && `<meta name="google-site-verification" content="${escape(googleVerification)}">`,
    meta.canonicalUrl && `<link rel="canonical" href="${escape(meta.canonicalUrl)}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:title" content="${escape(og.title)}">`,
    `<meta property="og:description" content="${escape(og.description)}">`,
    meta.canonicalUrl && `<meta property="og:url" content="${escape(meta.canonicalUrl)}">`,
    og.image && `<meta property="og:image" content="${escape(og.image)}">`,
  ].filter(Boolean).join('\n  ');
}

export function appendBeforeBodyEnd(body: string, fragment: string) {
  const end = body.lastIndexOf('</body>');
  return fragment && end >= 0 ? body.slice(0, end) + fragment + body.slice(end) : body;
}

function linkFor(path: string, from: string, exported: boolean) {
  return exported ? relativeFile(from, pageFile(path)) : path;
}

type RenderMode = 'editor' | 'preview' | 'export';
type RecordContext = { collection?: Collection; entry?: Entry; detail?: Page };

function recordValue(context: RecordContext, prop: CmsFieldTarget, key: string, project: Project, fragmentPrefix: string | null) {
  const { collection, entry, detail } = context;
  if (!entry) return;
  if (key === recordId && prop === 'attribute-value') return entry.id;
  if (key === recordSlug && (prop === 'id' || prop === 'href') && fragmentPrefix && /^[a-z][\w-]*$/i.test(fragmentPrefix))
    return (prop === 'href' ? '#' : '') + fragmentPrefix + entry.slug;
  if (key === recordSlug && acceptsRecordSlug(prop)) return entry.slug;
  if (key === recordPage && prop === 'href') return detail && `${detail.path}${entry.slug}/`;
  const field = collection?.fields.find((f) => f.key === key);
  if (!field || !acceptsField(prop, field)) return;
  const value = entry.values[key];
  return value === undefined && field.type !== 'switch' ? undefined : fieldValue(field, value ?? '', project, prop);
}

function listEntries(list: HTMLElement, collection: Collection | undefined, context: RecordContext) {
  if (!collection) return [];
  const key = list.getAttribute(listFilterAttributes.field);
  if (key === null) return collection.entries;
  const field = collection.fields.find(field => field.key === key);
  if (!field) return [];
  if (list.hasAttribute(listFilterAttributes.record)) {
    const record = context.entry;
    if (!record || field.collectionId !== context.collection?.id) return [];
    if (field.type === 'reference') return collection.entries.filter(entry => entry.values[field.key] === record.id);
    if (field.type === 'references') return collection.entries.filter(entry => listValues(entry.values[field.key]).includes(record.id));
    return [];
  }
  const expected = list.getAttribute(listFilterAttributes.value);
  return collection.entries.filter(entry => {
    const value = entry.values[field.key] ?? '';
    if (expected === null) return value.trim() !== '';
    return (field.type === 'switch' ? String(value === 'true') : value) === expected;
  });
}

function resolveSelectOptions(root: HTMLElement, collections: Collection[], context: RecordContext) {
  for (const select of root.querySelectorAll<HTMLSelectElement>(`select[${selectCollectionAttribute}]`)) {
    const collection = collections.find(item => item.id === select.getAttribute(selectCollectionAttribute));
    const currentId = collection && collection.id === context.collection?.id ? context.entry?.id : undefined;
    const options = collection?.entries.filter(entry => !entry.archived).map(entry => ({
      label: entryLabel(collection, entry), selected: entry.id === currentId,
    })) ?? [];
    const generated = [...select.querySelectorAll<HTMLOptionElement>('option[data-forma-generated-option]')];
    if (generated.length === options.length && generated.every((option, index) =>
      option.textContent === options[index].label && option.defaultSelected === options[index].selected)) continue;
    const selected = select.value;
    for (const option of generated) option.remove();
    for (const choice of options) {
      const option = root.ownerDocument.createElement('option');
      option.setAttribute('data-forma-generated-option', '');
      option.value = option.textContent = choice.label;
      option.defaultSelected = choice.selected;
      select.append(option);
    }
    if (!currentId && [...select.options].some(option => option.value === selected)) select.value = selected;
  }
}

// GrapesJS owns the editable DOM. Only resolve the data value inside its text view.
function paintText(node: HTMLElement, value: string, editing: boolean) {
  if (!editing) { node.textContent = value; return; }
  const leaf = node.firstElementChild ?? node;
  if (leaf.childElementCount || leaf.textContent === value) return;
  if (leaf.firstChild?.nodeType === Node.TEXT_NODE) leaf.firstChild.nodeValue = value;
  else leaf.textContent = value;
}

const renderedFormaAttributes = new Set([modeAttribute, variantAttribute, 'data-forma-id', 'data-forma-motion', 'data-forma-embed', 'data-forma-youtube',
  'data-forma-flip-card', 'data-forma-flip-rotor', 'data-forma-flip-face']);

export function resolveRouteContent(root: HTMLElement, project: Project, route: SiteRoute, mode: RenderMode, repeatedIds = new Set<string>(), editor?: Editor) {
  const exported = mode === 'export';
  const pageCollection = project.collections.find((c) => c.id === route.page.collectionId);
  const pageContext = { collection: pageCollection, entry: route.entry, detail: route.page };
  const records = new Map<Element, RecordContext>();
  function collectRows(list: HTMLElement, parent: RecordContext) {
    const collection = project.collections.find((c) => c.id === list.getAttribute('data-forma-collection'));
    const detail = collection && project.pages.find((p) => p.collectionId === collection.id);
    const items = [...list.children].filter((el) => el.hasAttribute('data-forma-item'));
    const template = items[0];
    if (!template) return;
    const entries = listEntries(list, collection, parent);
    // Expand real HTML from the authored item in the detached output document.
    // GrapesJS keeps ownership of every node in the interactive canvas.
    const output = mode === 'editor' ? undefined : root.ownerDocument.createDocumentFragment();
    const count = output ? entries.length : items.length;
    for (let index = 0; index < count; index++) {
      const entry = entries[index];
      const item = output ? template.cloneNode(true) as Element : items[index];
      if (!output) item.toggleAttribute('data-forma-filtered-out', index > 0 && !entry && list.hasAttribute(listFilterAttributes.field));
      const context = { collection, entry, detail };
      records.set(item, context);
      for (const nested of item.querySelectorAll<HTMLElement>('[data-forma-collection]')) {
        if (nested.closest('[data-forma-item]') === item) collectRows(nested, context);
      }
      output?.append(item);
    }
    if (output) list.replaceChildren(output);
  }
  const lists = [...root.querySelectorAll<HTMLElement>('[data-forma-collection]')];
  for (const list of lists) if (!list.parentElement?.closest('[data-forma-collection]')) collectRows(list, pageContext);
  const projection = startSettingsProjection(root,editor);
  const routes = new Set(routesFor(project).map((r) => r.path));
  const bound = new Set(root.querySelectorAll<HTMLElement>(bindingSelector));
  if (root.matches(bindingSelector)) bound.add(root);
  for (const element of projection.previousNodes) if (root.contains(element)) bound.add(element);
  for (let node of bound) {
    const row = node.closest('[data-forma-item]');
    const context = (row && records.get(row)) || pageContext;
    const fragmentPrefix = node.getAttribute('data-forma-fragment-prefix');
    node = projection.apply(node,(prop,key) => recordValue(context,prop,key,project,fragmentPrefix),repeatedIds);
    for (const prop of contentProps) {
      const key = node.getAttribute(`data-forma-bind-${prop}`);
      if (!key) continue;
      const editableText = prop === 'text' && validCustomTag(node.localName) &&
        !node.matches('[data-widget],[data-forma-embed],[data-forma-youtube],[data-forma-collection],[data-forma-item],[data-gjs-type="forma-code-embed"],[data-gjs-type="forma-youtube"]') &&
        [...node.children].every(child => child.getAttribute('data-gjs-type') === 'data-variable' || child.hasAttribute('data-forma-text-value'));
      if (!supportsContentProperty(node.localName,prop,editableText,node.getAttribute('type'))) continue;
      const value = recordValue(context, prop, key, project, fragmentPrefix);
      if (prop === 'text') {
        const rich = mode !== 'editor' && context.entry && context.collection?.fields.some(f => f.key === key && f.type === 'richtext');
        if (rich && value !== undefined) {
          const doc = node.ownerDocument;
          node.replaceChildren(...richTextParts(context.entry!.values[key] ?? '').map(({ mark, text }) => {
            if (!mark) return doc.createTextNode(text);
            const el = doc.createElement(mark);
            if (mark !== 'br') el.textContent = text;
            return el;
          }));
        } else paintText(node, value ?? node.getAttribute('data-forma-fallback-text') ?? '', mode === 'editor');
      } else if (prop === 'alt') {
        if (node.getAttribute(prop) !== (value ?? '')) node.setAttribute(prop, value ?? '');
      } else {
        const url = safeUrl(value ?? '', prop === 'src');
        if (prop === 'href' && routes.has(url)) {
          node.setAttribute('href', linkFor(url, route.path, exported));
          if (mode === 'preview') node.dataset.route = url;
        } else if (url) {
          if (node.getAttribute(prop) !== url) node.setAttribute(prop, url);
        } else {
          node.removeAttribute(prop);
          if (mode !== 'editor' && ((prop === 'src' && node.localName === 'img') || (key === recordPage && node.hasAttribute('data-forma-auto-link')))) node.remove();
        }
      }
    }
  }
  resolveSelectOptions(root, project.collections, pageContext);
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>('a[data-forma-page]')) {
    if (anchor.hasAttribute('data-forma-bind-href')) continue;
    const linked = project.pages.find(page => page.kind !== 'template' && page.id === anchor.getAttribute('data-forma-page'));
    if (!linked) {
      if (exported) throw new Error(`«${route.page.name}» contiene un enlace a una página que ya no existe.`);
      continue;
    }
    const destination = pageRoute(project, linked).path;
    anchor.setAttribute('href', linkFor(destination, route.path, exported));
    if (mode === 'preview') anchor.dataset.route = destination;
    if (destination === route.path) anchor.setAttribute('aria-current', 'page');
    else anchor.removeAttribute('aria-current');
  }
  if (mode === 'preview') {
    // An author can also enter the site's relative URL directly in the link field.
    const pageUrl = new URL(route.path, 'https://preview.forma.invalid');
    for (const anchor of root.querySelectorAll<HTMLAnchorElement>('a[href]:not([data-route])')) {
      const href = anchor.getAttribute('href');
      if (!href || !URL.canParse(href, pageUrl)) continue;
      const url = new URL(href, pageUrl);
      if (url.origin === pageUrl.origin && !url.search && !url.hash && routes.has(url.pathname))
        anchor.dataset.route = url.pathname;
    }
  }
  if (mode === 'editor') {
    projectCanvasIdStyles(root.ownerDocument,repeatedIds);
    for (const details of root.querySelectorAll<HTMLDetailsElement>('details[data-widget="dropdown"]:not([open])')) details.open = true;
    return;
  }
  for (const img of root.querySelectorAll<HTMLImageElement>('img:not([src]), img[src=""]')) {
    if (img.srcset || img.closest('picture')?.querySelector('source[srcset]')) img.removeAttribute('src');
    else img.remove();
  }
  for (const thumb of root.querySelectorAll('[data-widget="lightbox"] [data-lightbox-open]')) {
    if (!thumb.querySelector('img[src], img[srcset]')) thumb.remove();
  }
  uniqueItemIds(root, repeatedIds);
  for (const anchor of root.querySelectorAll<HTMLAnchorElement>('a[data-forma-section-page][href^="#"]')) {
    const fragment = anchor.getAttribute('href')?.slice(1) ?? '';
    if (!/^[\w-]+$/.test(fragment) || root.querySelector('#' + CSS.escape(fragment))) continue;
    const page = project.pages.find(page => page.id === anchor.dataset.formaSectionPage && !page.collectionId && page.kind !== 'template');
    if (!page || page.id === route.page.id) continue;
    anchor.setAttribute('href', linkFor(page.path, route.path, exported) + '#' + fragment);
    if (mode === 'preview') {
      anchor.dataset.route = page.path;
      anchor.dataset.routeFragment = fragment;
    }
  }
  for (const node of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    for (const name of node.getAttributeNames()) {
      if (name.startsWith('data-forma-') && !renderedFormaAttributes.has(name)) node.removeAttribute(name);
    }
  }
}

// Native repeat instances share CSS IDs. Give repeated HTML IDs unique targets and
// keep labels, ARIA references, fragment links and responsive element styles in scope.
function uniqueItemIds(root: HTMLElement, repeated: Set<string>) {
  const groups = [...root.querySelectorAll<HTMLElement>('[data-forma-item]')];
  const aliasSelector = '[data-cms-bound-id],[data-forma-original-id]';
  const targets = [...root.querySelectorAll<HTMLElement>(aliasSelector)];
  if (root.matches(aliasSelector)) targets.unshift(root);
  if (!groups.length && !targets.length) return;
  const all = [...root.querySelectorAll<HTMLElement>('[id]')];
  const reserved = new Set([root.id, ...all.map((el) => el.id)]);
  const pageAliases = new Map<string,string>();
  for (const el of targets) {
    if (!el.id || el.closest('[data-forma-item]')) continue;
    const bound = el.getAttribute('data-cms-bound-id');
    if (bound) pageAliases.set(bound, el.id);
    // GrapesJS reserves IDs project-wide. HTML labels and links resolve within a single page.
    const imported = el.getAttribute('data-forma-original-id');
    if (imported && !reserved.has(imported) && !pageAliases.has(imported)) pageAliases.set(imported, el.id);
  }
  const seen = new Set([root.id, ...all.filter((el) => !el.closest('[data-forma-item]')).map((el) => el.id)]);
  const maps = new Map<Element, Map<string, string>>();
  groups.forEach((group, index) => {
    const aliases = new Map<string, string>();
    maps.set(group, aliases);
    for (const el of [group, ...group.querySelectorAll<HTMLElement>('[id]')]) {
      const key = el.id;
      if (!key || el.closest('[data-forma-item]') !== group) continue;
      if (seen.has(key)) {
        let suffix = index + 1;
        while (reserved.has(`${key}--cms-${suffix}`)) suffix++;
        el.id = `${key}--cms-${suffix}`;
        el.setAttribute('data-cms-id', key);
        reserved.add(el.id);
        repeated.add(key);
      }
      seen.add(key);
      aliases.set(key, el.id);
      const original = el.getAttribute('data-cms-bound-id');
      if (original) aliases.set(original,el.id);
      const imported = el.getAttribute('data-forma-original-id');
      if (imported && !aliases.has(imported)) aliases.set(imported, el.id);
    }
  });
  const refNames = ['for', 'headers', 'list', 'form', 'data-date-from', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant'];
  for (const el of root.querySelectorAll<HTMLElement>([...refNames.map((key) => `[${key}]`), 'a[href^="#"]'].join(','))) {
    const local = (key: string) => {
      for (let row = el.closest('[data-forma-item]'); row; row = row.parentElement?.closest('[data-forma-item]') ?? null) {
        const name = maps.get(row)?.get(key);
        if (name) return name;
      }
      return pageAliases.get(key) ?? key;
    };
    for (const name of refNames) if (el.hasAttribute(name)) el.setAttribute(name, el.getAttribute(name)!.split(/\s+/).map(local).join(' '));
    const href = el.getAttribute('href');
    if (href?.startsWith('#')) el.setAttribute('href', '#' + local(href.slice(1)));
  }
}

function orderedMedia(css: string) {
  if (!/min-width/i.test(css)) return css;
  const sheet = parse(css);
  const groups = sheet.nodes.flatMap((node, index) => {
    const device = node.type === 'atrule' && node.name === 'media' ? deviceForMedia(node.params) : undefined;
    return device ? [{node,index,rank:deviceOrder.indexOf(device)}] : [];
  });
  if (groups.every((item, i) => !i || groups[i-1].rank <= item.rank)) return css;
  // The generator compares mixed min/max widths pairwise. With a custom
  // overlapping query this can invert two Forma media blocks. Keep other slots intact.
  const ordered = [...groups].sort((a,b) => a.rank-b.rank);
  groups.forEach(({index},i) => { sheet.nodes[index] = ordered[i].node; });
  return sheet.toString();
}

function siteStyles(editor: Editor, project: Project, repeated: Set<string>, storefront: boolean) {
  const store = storefront ? storefrontStyles : '';
  const css = siteFontStyles(project.fonts) + variableStyles(project.variableCollections,project.fonts) + widgetStyles +
    store + orderedMedia(editor.getCss({ keepUnusedStyles: true, avoidProtected: true }) ?? '');
  if (!repeated.size) return css;
  const escaped = new Set([...repeated].map((key) => CSS.escape(key)));
  const sheet = parse(css);
  sheet.walkRules(rule => { if (rule.selector.includes('#')) rule.selector = cmsIdSelector(rule.selector,escaped); });
  return sheet.toString();
}

function htmlFor(editor: Editor, project: Project, route: SiteRoute, mode: 'preview' | 'export', repeatedIds: Set<string>, componentRoot?: CoreComponent, variant?: VariantPreview) {
  const page = componentRoot ?? editor.Pages.get(route.page.id)?.getMainComponent();
  if (!page) throw new Error(`Falta el lienzo de «${route.page.name}».`);
  const sequences: Interaction[][] = [];
  const embeds: ElementCode[] = [];
  const keys = new Map<string, number>();
  const html = editor.getHtml({ component: page, attributes(component, attrs) {
    // Only these model types can introduce active content into the detached output.
    delete attrs['data-forma-embed'];
    delete attrs['data-forma-youtube'];
    delete attrs['data-forma-custom-element'];
    delete attrs['data-forma-text-value'];
    delete attrs[variantAttribute];
    Object.assign(attrs,variantAttributes(editor,component,variant));
    if (component.is(codeEmbedType)) {
      attrs['data-forma-embed'] = String(embeds.length);
      embeds.push(elementCode(component.get('formaCode')));
    }
    if (component.is(youtubeType)) attrs['data-forma-youtube'] = '';
    if (component.is(customElementType)) attrs['data-forma-custom-element'] = '';
    if (component.is('data-variable')) attrs['data-forma-text-value'] = '';
    const items = interactionsOf(component).filter((item) => item.enabled && item.actions.length);
    delete attrs['data-forma-motion'];
    if (!items.length) return attrs;
    const signature = JSON.stringify(items);
    let key = keys.get(signature);
    if (key === undefined) {
      key = sequences.length;
      sequences.push(items);
      keys.set(signature, key);
    }
    return { ...attrs, 'data-forma-motion': key };
  } });
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  resolveRouteContent(parsed.body, project, route, mode, repeatedIds);
  let scripted = false;
  for (const node of parsed.querySelectorAll<HTMLElement>('[data-forma-youtube]')) {
    node.removeAttribute('data-forma-youtube');
    const key = youtubeId(node.dataset.youtubeUrl || '');
    node.removeAttribute('data-youtube-url');
    if (!key) continue;
    const player = parsed.createElement('iframe');
    player.src = 'https://www.youtube-nocookie.com/embed/' + key;
    player.title = node.getAttribute('aria-label') || 'Vídeo de YouTube';
    player.loading = 'lazy';
    player.allowFullscreen = true;
    player.referrerPolicy = 'strict-origin-when-cross-origin';
    player.setAttribute('data-youtube-player', '');
    const link = parsed.createElement('a');
    link.href = 'https://www.youtube.com/watch?v=' + key;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Ver en YouTube';
    node.append(player, link);
    scripted = true;
  }
  for (const node of parsed.querySelectorAll<HTMLElement>('[data-forma-embed]')) {
    const code = embeds[Number(node.dataset.formaEmbed)];
    node.removeAttribute('data-forma-embed');
    if (!code || !(code.html || code.css || code.js)) continue;
    // This document never mounts in Design. Preview runs it in an opaque-origin frame.
    node.innerHTML = code.html;
    if (code.css) {
      const style = parsed.createElement('style');
      style.textContent = code.css.replace(/<\/(style)/gi, '<\\/$1');
      node.prepend(style);
    }
    if (code.js) {
      const script = parsed.createElement('script');
      const source = code.js.replace(/<\/(script)/gi, '<\\/$1');
      script.textContent = `(function(element){
function run(){
${source}
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run,{once:true});else run();
})(document.currentScript.parentElement);`;
      node.append(script);
    }
    scripted = true;
  }
  const liveTargets = sequences.length && parsed.querySelector('[data-forma-motion]');
  return { body: parsed.body, scripted, sequences: liveTargets ? sequences : [] };
}

export function previewSite(editor: Editor, project: Project, route: SiteRoute) {
  const ids = new Set<string>();
  const { body, scripted, sequences } = htmlFor(editor, project, route, 'preview', ids);
  const customCode = route.page.customCode;
  return {
    html: body.outerHTML, css: siteStyles(editor, project, ids, !!body.querySelector('[data-shop-id]')), sequences, customCode,
    scripted: scripted || !!(customCode?.head || customCode?.body),
    metadata: pageMetadata(project, route), path: route.path, paths: routesFor(project).map(r => r.path),
  };
}

export function componentPreviewDocument(editor: Editor, project: Project, route: SiteRoute, main: CoreComponent, variantId: string) {
  const ids = new Set<string>();
  const {body} = htmlFor(editor,project,route,'preview',ids,main,{main,id:variantId});
  return inertPageDocument({
    html:body.outerHTML,css:siteStyles(editor,project,ids,!!body.querySelector('[data-shop-id]')),sequences:[],scripted:false,customCode:undefined,
    metadata:pageMetadata(project,route),path:route.path,paths:[],
  },project.language,{thumbnail:true});
}

const mimeExtensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif',
  'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico',
  'font/woff': 'woff', 'font/woff2': 'woff2', 'font/ttf': 'ttf', 'font/otf': 'otf',
  'application/font-woff': 'woff', 'application/font-woff2': 'woff2', 'video/mp4': 'mp4', 'video/webm': 'webm',
};

export function rewriteCssAssets(css: string, asset: (src: string) => string, preserveLiteral = false) {
  return css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (original, double: string, single: string, plain: string) => {
    const source = (double ?? single ?? plain ?? '').trim();
    if (!source || source.startsWith('#')) return original;
    const value = safeUrl(source, true);
    if (!value) return preserveLiteral ? original : 'none';
    return `url("${asset(value).replace(/["\\]/g, '\\$&')}")`;
  });
}

export function downloadFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function buildSiteArchive(editor: Editor, project: Project, keepCdn?: (source: string) => boolean, siteId?: string, staging = false, integrations?: PublishedSiteApps) {
  project = { ...project, collections: project.collections.map(collection => ({
    ...collection, entries: collection.entries.filter(entry => !entry.archived),
  })) };
  const routes = routesFor(project);
  if (new Set(routes.map(({ path }) => path)).size !== routes.length) throw new Error('Hay rutas duplicadas. Revísalas en Páginas y CMS.');
  if (!routes.some(({ path }) => path === '/')) throw new Error('El sitio necesita una página de inicio en la ruta /.');

  // Compile a consistent snapshot before awaiting resource downloads.
  const assets = new Map<string, { placeholder: string; file?: string; content?: ArrayBuffer }>();
  const fontFiles = new Map<string, SiteFontFile>();
  for (const family of project.fonts ?? []) for (const face of family.faces) for (const file of face.files)
    fontFiles.set(new URL(file.src, window.location.href).href, file);
  const prefix = `FORMA-${id()}-`;
  const queue = (source: string) => {
    const url = new URL(source, window.location.href).href;
    if (!fontFiles.has(url) && keepCdn?.(url)) return url;
    if (!assets.has(url)) assets.set(url, { placeholder: `${prefix}${assets.size}--` });
    return assets.get(url)!.placeholder;
  };
  const ids = new Set<string>();
  const appAssets = publishedAppAssets(integrations,siteId);
  const snippet = (text = '') => !siteId ? text : rewriteSiteMedia(text, window.location.origin, (site, sha, _published, suffix) =>
    site === siteId ? queue('/api/sites/' + site + '/assets/' + sha) + suffix : undefined);
  const documents = routes.map((route) => {
    const { body, sequences } = htmlFor(editor, project, route, 'export', ids);
    for (const map of body.querySelectorAll<HTMLElement>('[data-widget="google-map"]')) {
      const lat = Number(map.dataset.mapLat), lng = Number(map.dataset.mapLng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180) continue;
      const link = body.ownerDocument.createElement('a');
      link.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(lat+','+lng);
      link.textContent = 'Ver ubicación en Google Maps'; map.replaceChildren(link);
    }
    if (integrations?.apps.forms) {
      for (const form of body.querySelectorAll('form')) {
        if (form.getAttribute('action')?.trim() || form.getAttribute('method')?.toLowerCase() === 'dialog') continue;
        form.setAttribute('data-forma-managed','');
        if (integrations.formEndpoint) form.setAttribute('action',integrations.formEndpoint);
        form.setAttribute('method','post');
      }
    }
    for (const node of body.querySelectorAll<HTMLElement>('img[src], source[src], video[src], [poster], audio[src]')) {
      for (const name of ['src', 'poster']) {
        const source = safeUrl(node.getAttribute(name) ?? '', true);
        if (source) node.setAttribute(name, queue(source));
      }
    }
    for (const style of body.querySelectorAll('style')) {
      style.textContent = rewriteCssAssets(style.textContent ?? '', queue, true);
    }
    return { route, body, sequences, metadata: pageMetadata(project, route, staging),
      headCode: snippet(route.page.customCode?.head), bodyCode: snippet(route.page.customCode?.body),
      script: editor.getJs({ component: editor.Pages.get(route.page.id)?.getMainComponent() }) };
  });

  const icon = safeUrl(project.favicon ?? '', true);
  const favicon = icon ? queue(icon) : '';
  const storefront = documents.some(({ body }) => body.querySelector('[data-shop-id]'));
  const css = rewriteCssAssets(siteStyles(editor, project, ids, storefront), queue);
  const missingLocal: string[] = [];
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file('assets/forma-LICENSE.txt', formaLicense);
  zip.file('assets/lenis-LICENSE.txt', lenisLicense);
  const downloads = [...assets.entries()];
  for (let start = 0; start < downloads.length; start += 6) await Promise.all(downloads.slice(start, start + 6).map(async ([source, entry], index) => {
    try {
      const response = await fetch(source, { signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error('Recurso inaccesible');
      const content = await response.blob();
      const kind = mimeExtensions[content.type.split(';')[0]];
      if (!kind || content.size === 0) throw new Error('Formato de recurso incompatible');
      const data = await content.arrayBuffer(), font = fontFiles.get(source);
      if (font) {
        if (content.type.split(';')[0] !== fontMime[font.format] || data.byteLength !== font.size ||
            !matchesFontFormat(new Uint8Array(data),font.format)) throw new Error('Archivo de fuente no válido.');
        const hash = /\/assets\/([a-f0-9]{64})$/.exec(source)?.[1];
        entry.file = 'assets/fonts/' + (hash ?? 'fuente-' + (start + index + 1)) + '.' + font.format;
      } else entry.file = `assets/archivo-${start + index + 1}.${kind}`;
      entry.content = data;
    } catch {
      if (fontFiles.has(source) || /^(data:|blob:)/.test(source) || new URL(source).origin === window.location.origin) {
        missingLocal.push(/^https?:/.test(source) ? new URL(source).pathname : 'Archivo subido');
      }
    }
  }));
  if (missingLocal.length) throw new Error(`No se pudieron incluir estos recursos: ${[...new Set(missingLocal)].join(', ')}.`);

  // A canvas element and a CMS field may reference a synchronized site asset by different URLs.
  // Prefer its managed file when the downloaded bytes match. Independent remote assets keep their identities.
  const managedMedia = new Map<number, { file: string; bytes: Uint8Array }[]>();
  for (const [source, { content, file }] of assets) {
    if (!content || !file?.startsWith('assets/archivo-')) continue;
    rewriteSiteMedia(source, window.location.origin, () => {
      const item = { file, bytes: new Uint8Array(content) };
      const peers = managedMedia.get(content.byteLength);
      if (peers) peers.push(item);
      else managedMedia.set(content.byteLength, [item]);
      return undefined;
    });
  }
  if (managedMedia.size) for (const entry of assets.values()) {
    if (!entry.content || !entry.file?.startsWith('assets/archivo-')) continue;
    const peers = managedMedia.get(entry.content.byteLength);
    if (!peers) continue;
    const bytes = new Uint8Array(entry.content), extension = entry.file.slice(entry.file.lastIndexOf('.'));
    const same = peers.find(peer => peer.file.endsWith(extension) && (peer.file === entry.file || bytes.every((byte, index) => byte === peer.bytes[index])));
    if (same && same.file !== entry.file) {
      entry.file = same.file;
      delete entry.content;
    }
  }

  function replaceAssets(markup: string, from: string, context: 'html' | 'stylesheet' | 'inline-style') {
    for (const [source, { file, placeholder }] of assets) {
      const url = !file ? source : context === 'stylesheet' ? file.slice('assets/'.length) : relativeFile(from, file);
      markup = markup.replaceAll(placeholder, context === 'html' ? escape(url) : url.replace(/["\\]/g, '\\$&'));
    }
    return markup;
  }
  for (const { file, content } of assets.values()) if (file && content) zip.file(file, content);
  for (const family of project.fonts ?? []) if (family.license)
    zip.file('assets/fonts/' + family.id + '-LICENSE.txt', family.license.text);
  zip.file('assets/estilos.css', siteScrollCss + replaceAssets(css, '/', 'stylesheet') + (appAssets.css ? '\n'+appAssets.css : ''));
  if (appAssets.script) zip.file('assets/integraciones.js',appAssets.script);
  const store = storefront ? storefrontScript() : '';
  if (store) zip.file('assets/lucide-LICENSE.txt', lucideLicense);
  zip.file('assets/interacciones.js', siteScrollScript + portableSiteWidgets() + store);
  if (documents.some(({ sequences }) => sequences.length)) {
    const { animeNotices, engineScript, playerScript } = await import('./portableMotion');
    zip.file('assets/anime.min.js', engineScript);
    zip.file('assets/anime-LICENSE.txt', animeNotices);
    zip.file('assets/animaciones.js', playerScript);
  }

  const urlOrigin = siteOrigin(project.domain);
  const language = siteLanguage(project.language) || 'es';
  for (const [index, { route, body, script, sequences, metadata, headCode, bodyCode }] of documents.entries()) {
    for (const style of body.querySelectorAll('style')) {
      style.textContent = replaceAssets(style.textContent ?? '', route.path, 'inline-style');
    }
    const scriptFile = `assets/pagina-${index + 1}.js`;
    if (script) zip.file(scriptFile, script);
    // A host may serve this file at any missing URL. A locally opened ZIP resolves
    // the same relative assets and links against the directory containing 404.html.
    const base = route.page.kind === 'not-found'
      ? '<base href="/">\n  <script>if (location.protocol === "file:") document.querySelector("base").href = location.href;</script>'
      : '';
    // Add noscript fallbacks after serialization so vendor URLs are never requested by the render worker.
    if (appAssets.fallback) body.prepend(body.ownerDocument.createComment('forma-app-fallback'));
    const markup = appAssets.fallback ? body.outerHTML.replace('<!--forma-app-fallback-->', () => appAssets.fallback) : body.outerHTML;
    zip.file(pageFile(route.path), `<!doctype html>
<html lang="${escape(language)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${base}
  ${appAssets.script ? `<script src="${relativeFile(route.path, 'assets/integraciones.js')}"></script>` : ''}
  ${pageMetaTags(metadata, !staging && route.path === '/' ? project.seo?.googleVerification : undefined)}
  ${favicon ? replaceAssets(`<link rel="icon" href="${favicon}">`, route.path, 'html') : ''}
  <link rel="stylesheet" href="${relativeFile(route.path, 'assets/estilos.css')}">
  <script src="${relativeFile(route.path, 'assets/interacciones.js')}" defer></script>
  ${sequences.length ? `${motionSequenceTag(sequences)}
  <script src="${relativeFile(route.path, 'assets/anime.min.js')}" defer></script>
  <script src="${relativeFile(route.path, 'assets/animaciones.js')}" defer></script>` : ''}
  ${script ? `<script src="${relativeFile(route.path, scriptFile)}" defer></script>` : ''}
${replaceAssets(headCode, route.path, 'html')}
</head>
${replaceAssets(appendBeforeBodyEnd(markup, bodyCode), route.path, 'html')}
</html>`);
  }
  const seo = project.seo;
  const canonicalBase = canonicalBaseUrl(seo?.canonicalBase ?? '');
  const sitemapBase = (seo?.sitemapUsesCanonical && canonicalBase) || urlOrigin || canonicalBase;
  const indexable = siteIndexable(seo, staging);
  let sitemapUrl = '';
  if (indexable && seo?.generateSitemap !== false && sitemapBase) {
    const urls = documents.filter(({ metadata }) => !metadata.noIndex)
      .map(({ route }) => '<url><loc>' + escape(sitemapBase + route.path) + '</loc></url>');
    if (urls.length) {
      zip.file('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.join('') + '</urlset>');
      sitemapUrl = (urlOrigin || sitemapBase) + '/sitemap.xml';
    }
  }
  zip.file('robots.txt', robotsFile(seo, indexable, sitemapUrl));
  if (seo?.llmsText) zip.file('llms.txt', seo.llmsText);
  if (project.hosting === 'vercel') zip.file('vercel.json', JSON.stringify({ framework: null }, null, 2));
  const external = [...assets.entries()].filter(([, entry]) => !entry.file).map(([source]) => source);
  if (external.length) zip.file('recursos-externos.txt', external.join('\n') + '\n');
  return { zip, pages: routes.length, external: external.length };
}

export async function exportSite(editor: Editor, project: Project, siteId?: string, integrations?: PublishedSiteApps) {
  const result = await buildSiteArchive(editor, project, undefined, siteId, false, integrations);
  downloadFile(await result.zip.generateAsync({ type: 'blob' }), `${lowerSlug(project.name) || 'sitio'}.zip`);
  return result;
}
