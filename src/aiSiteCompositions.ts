import { aiPageTitleIndex, aiPageVisuals, aiSectionKind, aiVisualKey, type AiPageDesign, type AiPageImages, type AiPageOutline, type AiSectionCopy,
  type AiSectionKind, type AiSectionOutline, type AiSiteImage, type AiSitePlan } from '../shared/aiGeneration';
import { imageName, imageSource } from './assets';
import { repeatsItems, resolveLayoutStyle, type AiLayout } from '../shared/aiLayout';
import { element, id, lowerSlug, type ElementNode, type Kind, type Page, type Rules, type Styles } from './model';
import type { DesignRoute } from '../shared/aiDesign';
import { nativeSiteForm } from './siteFormFields';
import { nativeSiteSlider, withCardHover } from './siteInteractiveComponents';
import { nativeSiteNavbar } from './siteNavbar';
import { deviceOrder } from '../shared/breakpoints';

export const aiSectionLabels: Record<AiSectionKind, string> = {
  hero: 'Portada', content: 'Contenido', spotlight: 'Historia destacada', gallery: 'Galería', process: 'Proceso',
  features: 'Servicios o características', stats: 'Destacados', faq: 'Preguntas frecuentes',
  contact: 'Contacto', cta: 'Llamada a la acción',
};

export function aiSectionLabel(section: AiSectionOutline) {
  return typeof section === 'string' ? aiSectionLabels[section] : section.name;
}

const pageId = (page: AiPageOutline) => page.path === '/' ? 'generated-home' : 'generated-page-' + page.path.slice(1, -1);
const sectionId = (page: AiPageOutline, index: number) => pageId(page) + '-section-' + (index + 1);
const node = (kind: Kind, name: string, classes: string[], children: ElementNode[], attrs?: Record<string, string>) =>
  element(kind, name, { classes, children, attrs: attrs ?? {} });
const text = (kind: Kind, name: string, classes: string[], value: string) => element(kind, name, { classes, text: value });
const pageLink = (label: string, page: AiPageOutline, classes: string[]) =>
  element('a', label, { text: label, classes, pageLink: pageId(page), attrs: { href: page.path } });
const sectionLink = (label: string, page: AiPageOutline, index: number, classes: string[]) =>
  element('a', label, { text: label, classes, attrs: { href: '#' + sectionId(page, index) } });

type CopyItem = AiSectionCopy['items'][number];
interface PlacedImage extends AiSiteImage {
  name: string;
  alt: string;
  cover: boolean;
}

function placedImages(plan: AiSitePlan, page: AiPageOutline, draft?: AiPageDesign, images?: AiPageImages) {
  const placed = new Map<string, PlacedImage>();
  if (!draft || !images) return placed;
  for (const slot of aiPageVisuals(page, draft, plan.direction)) {
    const image = images[slot.key];
    const src = imageSource(image?.src);
    if (!src) continue;
    const section = draft.sections[slot.sectionIndex];
    const kind = aiSectionKind(page.sections[slot.sectionIndex]);
    const editorial = (kind === 'content' || kind === 'spotlight') && section.visual;
    const cover = slot.itemIndex === undefined && (kind === 'hero' ||
      (slot.sectionIndex === 0 && !page.sections.some(section => aiSectionKind(section) === 'hero') && !editorial));
    const subject = slot.itemIndex === undefined ? section.heading : section.items[slot.itemIndex].heading || slot.alt;
    const label = cover ? 'Portada · ' + page.name : page.name + ' · ' + subject;
    const extension = /\.[a-z\d]{2,5}$/i.exec(imageName(src))?.[0] ?? '';
    placed.set(slot.key, { src, size: image.size, alt: slot.alt, cover, name: label + extension });
  }
  return placed;
}

function photo(image: PlacedImage, classes: string[]) {
  return element('img', image.name, { classes: ['ai-photo', ...classes], attrs: {
    src: image.src, alt: image.alt, decoding: 'async', loading: image.cover ? 'eager' : 'lazy',
    ...(image.cover && { fetchpriority: 'high' }),
  } });
}

function authoredLink(plan: AiSitePlan, page: AiPageOutline, label: string, to: string, classes: string[]) {
  if (to.startsWith('#')) {
    const index = Number(to.slice(1)) - 1;
    return page.sections[index] ? sectionLink(label, page, index, classes) : undefined;
  }
  const destination = plan.pages.find(item => item.path === to);
  return destination ? pageLink(label, destination, classes) : undefined;
}

function renderLayout(root: AiLayout, itemCount: number, slot: (part: AiLayout, item?: number, inSlider?: boolean) => ElementNode | undefined,
  mapStyle: (style: Styles) => Styles = resolveLayoutStyle, item?: number, inSlider = false): ElementNode | undefined {
  let result: ElementNode | undefined;
  if (root.part === 'group' || repeatsItems(root.part)) {
    const children = repeatsItems(root.part)
      ? Array.from({ length: itemCount }, (_, index) => renderLayout(root.children![0], itemCount, slot, mapStyle, index, root.part === 'slider'))
      : root.children!.map(child => renderLayout(child, itemCount, slot, mapStyle, item, inSlider));
    const present = children.filter((child): child is ElementNode => !!child);
    result = root.part === 'slider' ? nativeSiteSlider(present, root.slider) :
      node(root.tag ?? 'div', root.part === 'repeat' ? 'Lista' : 'Grupo', [], present);
  } else if (root.part === 'text') result = text('span', root.text!, [], root.text!);
  else result = slot(root, root.item === undefined ? item : root.item - 1, inSlider);
  if (result) {
    const narrow = {
      ...(root.style?.['grid-template-columns'] && { 'grid-template-columns': 'minmax(0, 1fr)' }),
      ...(root.style?.['grid-column'] && { 'grid-column': 'auto' }),
      ...root.mobile,
    };
    result.styles = { ...(root.style && { desktop: mapStyle(root.style) }),
      ...(Object.keys(narrow).length && { landscape: mapStyle(narrow) }) };
  }
  return result && root.hover === 'lift' ? withCardHover(result) : result;
}

function navbarParts(children: ElementNode[]) {
  const brand: ElementNode[] = [], items: ElementNode[] = [];
  for (const child of children) {
    if (child.classes.includes('ai-brand')) brand.push(child);
    else if (child.kind === 'nav' || child.kind === 'a') items.push(child);
    else if (child.children.length) {
      const nested = navbarParts(child.children);
      if (!nested.brand.length) items.push(child);
      else if (!nested.items.length) brand.push(child);
      else {
        brand.push({ ...child, children: nested.brand });
        items.push(element(child.kind, child.name, { classes: child.classes, styles: child.styles, children: nested.items }));
      }
    } else brand.push(child);
  }
  return { brand, items };
}

function authoredNavbar(layout: ElementNode) {
  let row = layout;
  const wrappers = [row];
  while (row.children.length === 1 && row.children[0].kind === 'div') {
    row = row.children[0];
    wrappers.push(row);
  }
  const rootStyles: Rules = {}, innerStyles: Rules = {};
  for (const device of deviceOrder) {
    for (const wrapper of wrappers) {
      for (const [key, value] of Object.entries(wrapper.styles[device] ?? {})) {
        // The navbar owns viewport positioning; the authored row keeps its desktop composition.
        if (['position', 'inset', 'top', 'left', 'right', 'bottom', 'z-index'].includes(key)) continue;
        const surface = /^(background|border|box-shadow$|color$)/.test(key);
        const style = surface ? (rootStyles[device] ??= {}) : (innerStyles[device] ??= {});
        style[key] = value;
        if (key === 'background' || key === 'background-color') style['--forma-navbar-surface'] = value;
        if (key === 'color') style['--forma-navbar-ink'] = value;
      }
    }
  }
  const { brand, items } = navbarParts(row.children);
  const panel = items.length === 1 && items[0].kind === 'nav' ? items[0] : undefined;
  const position = layout.styles.desktop?.position;
  return nativeSiteNavbar({
    brand, items: panel?.children ?? items.map(item => item.kind === 'nav' ? { ...item, kind: 'div' as const } : item),
    root: { name: 'Encabezado', classes: ['ai-navbar'], styles: rootStyles },
    inner: { styles: innerStyles },
    navigation: panel && { classes: panel.classes, styles: panel.styles, attrs: panel.attrs },
    behavior: position === 'fixed' || position === 'sticky' ? 'fixed' : position === 'static' ? 'flow' : 'auto',
  });
}

function navigation(plan: AiSitePlan, page: AiPageOutline, draft: AiPageDesign | undefined, footer = false) {
  let links: ElementNode[];
  if (plan.pages.length > 1) links = plan.pages.map(destination => pageLink(destination.name, destination, ['ai-nav-link']));
  else {
    const sections = (draft?.sections ?? []).map(({ heading, navLabel }, index) => ({ heading: navLabel || heading, index, kind: aiSectionKind(page.sections[index]) }))
      .filter(({ index, kind }) => kind !== 'hero' && (index > 0 || (typeof page.sections[index] !== 'string' && page.sections.length > 1)))
      .filter(({ heading }, index, all) => all.findIndex(item => item.heading === heading) === index);
    const contact = sections.findLast(item => item.kind === 'contact' || item.kind === 'cta');
    const max = plan.shell ? 6 : 4;
    const entries = sections.filter(item => item !== contact).slice(0, contact ? max - 1 : max);
    if (contact) { entries.push(contact); entries.sort((left, right) => left.index - right.index); }
    links = entries.map(item => sectionLink(item.heading, page, item.index, ['ai-nav-link']));
  }
  const shell = footer ? plan.shell?.footer : plan.shell?.header;
  if (shell === null) return;
  const brand = () => pageLink(plan.name, plan.pages[0], ['ai-brand']);
  const nav = () => links.length ? node('nav', 'Navegación', ['ai-nav-items'], links) : undefined;
  if (shell) {
    const layout = renderLayout(shell, 0, part => {
      if (part.part === 'brand' || part.part === 'nav') {
        const result = part.part === 'brand' ? brand() : nav();
        result?.classes.push('ai-authored-text');
        return result;
      }
      if (part.part === 'link') {
        const to = part.to!;
        const target = to.startsWith('#') ? page.shellAnchors?.[Number(to.slice(1)) - 1] : undefined;
        if (target !== null) return authoredLink(plan, page, part.text!, target === undefined ? to : '#' + target, ['ai-nav-link']);
      }
    });
    if (layout) return footer ? { ...layout, kind: 'footer' as const, name: 'Pie de página' } : authoredNavbar(layout);
  }
  if (!footer) return nativeSiteNavbar({
    brand: [brand()], items: links, root: { name: 'Encabezado', classes: ['ai-navbar', 'ai-header'] },
    inner: { classes: ['ai-wrap', 'ai-navigation'] }, navigation: { classes: ['ai-nav-items'] },
  });
  return node('footer', 'Pie de página', ['ai-footer'], [
    node('div', 'Contenido de navegación', ['ai-wrap', 'ai-navigation', 'ai-footer-navigation'], [
      brand(),
      ...(links.length ? [node('nav', 'Navegación', ['ai-nav-items'], links)] : []),
    ]),
  ]);
}

function sectionAction(plan: AiSitePlan, page: AiPageOutline, draft: AiPageDesign, index: number, centered: boolean) {
  const { action, actionPath } = draft.sections[index];
  if (!action) return;
  const classes = centered ? ['ai-action', 'ai-centered-action'] : ['ai-action'];
  if (actionPath && actionPath !== page.path) {
    const destination = plan.pages.find(item => item.path === actionPath);
    if (destination) return pageLink(action, destination, classes);
    const local = draft.sections.findIndex(({ heading }, at) => at !== index && '/' + lowerSlug(heading) + '/' === actionPath);
    return local >= 0 ? sectionLink(action, page, local, classes) : undefined;
  }
  const contact = page.sections.findIndex((section, at) => aiSectionKind(section) === 'contact' && at !== index && draft.sections[at]);
  if (contact >= 0) return sectionLink(action, page, contact, classes);
  if (draft.sections[index + 1]) return sectionLink(action, page, index + 1, classes);
  if (actionPath === page.path) return index > 0 ? sectionLink(action, page, 0, classes) : undefined;
  const other = plan.pages.find(item => item.path !== page.path && item.sections.some(section => aiSectionKind(section) === 'contact')) ??
    plan.pages.find(item => item.path !== page.path);
  return other ? pageLink(action, other, classes) : undefined;
}

function itemCopy(item: CopyItem, classes: string[] = []) {
  return [...(item.heading ? [text('h3', 'Título', ['ai-item-heading', ...classes], item.heading)] : []),
    ...(item.body ? [text('p', 'Descripción', ['ai-copy'], item.body)] : [])];
}

function gallery(items: CopyItem[], index: number, images: Map<string, PlacedImage>) {
  const illustrated = items.some((_, at) => images.has(aiVisualKey(index, at)));
  return node('div', 'Obras de la galería', [illustrated ? 'ai-gallery' : 'ai-gallery-index'], items.map((item, at) => {
    const image = images.get(aiVisualKey(index, at));
    if (!image) return node('article', item.heading, ['ai-gallery-note'], itemCopy(item));
    const panorama = items.length % 2 === 1 && at === items.length - 1;
    const portrait = at % 2 === 1;
    return node('figure', item.heading, ['ai-gallery-figure', ...(panorama ? ['ai-gallery-panorama'] : portrait ? ['ai-gallery-inset'] : [])], [
      photo(image, ['ai-gallery-photo', ...(panorama ? ['ai-gallery-wide'] : portrait ? ['ai-gallery-portrait'] : [])]),
      ...(item.heading || item.body ? [node('figcaption', 'Pie de foto', ['ai-gallery-caption'], itemCopy(item))] : []),
    ]);
  }));
}

function sectionItems(kind: AiSectionKind | undefined, items: CopyItem[], rows: boolean) {
  if (kind === 'process') return node('ol', 'Pasos del proceso', ['ai-steps'], items.map(item =>
    node('li', item.heading, ['ai-step'], [node('div', 'Contenido del paso', ['ai-step-copy'], itemCopy(item))])));
  if (kind === 'faq') return node('div', 'Preguntas y respuestas', ['ai-questions'], items.map((item, index) =>
    item.body ? node('details', item.heading, ['ai-question'], [
      text('summary', 'Pregunta', ['ai-item-heading', 'ai-question-summary'], item.heading),
      text('p', 'Respuesta', ['ai-copy', 'ai-answer'], item.body),
    ], index === 0 ? { open: 'true' } : undefined)
      : node('article', item.heading, ['ai-question'], itemCopy(item))));
  if (kind === 'stats') return node('ul', 'Cifras destacadas', ['ai-metrics'], items.map(item =>
    node('li', item.heading, ['ai-metric'], itemCopy(item, ['ai-stat']))), { role: 'list' });
  if (kind === 'spotlight') return node('div', 'Notas de la historia', ['ai-story-notes'], items.map(item =>
    node('div', item.heading, ['ai-story-note'], itemCopy(item))));
  const cards = kind === 'features' && !rows;
  const layout = cards ? ['ai-card-grid', ...(items.length === 1 ? ['ai-card-single'] : [])] : ['ai-list'];
  return node('div', 'Contenido de la sección', layout, items.map((item, index) =>
    node('article', item.heading, cards ? ['ai-card', ...(items.length >= 3 && items.length % 2 === 1 && index === 0 ? ['ai-card-lead'] : [])] :
      ['ai-row', ...(rows ? ['ai-feature-row'] : [])], itemCopy(item))));
}

function pageSection(plan: AiSitePlan, page: AiPageOutline, draft: AiPageDesign, index: number, images: Map<string, PlacedImage>, titleIndex: number,
  fragmentId?: string) {
  const outline = page.sections[index], kind = aiSectionKind(outline), copy = draft.sections[index];
  const hero = kind === 'hero', interior = page.path !== '/';
  const coverIntro = index === Math.max(0, page.sections.findIndex(section => aiSectionKind(section) === 'hero'));
  const image = images.get(aiVisualKey(index)), cover = image?.cover;
  const centered = !copy.layout && hero && !cover && (plan.theme === 'studio' || plan.theme === 'organic');
  const heading = ['ai-heading', ...(hero || index === titleIndex ? ['ai-title'] : []),
    ...(!copy.layout && cover && plan.direction?.heroLayout !== 'stacked' ? ['ai-illustrated-title'] : []),
    ...(interior && coverIntro ? ['ai-inner-title'] : [])];
  const introChildren = [text(index === titleIndex ? 'h1' : 'h2', 'Título', heading, copy.heading)];
  if (copy.body) introChildren.push(text('p', 'Descripción', ['ai-copy', 'ai-lead'], copy.body));
  const action = fragmentId && copy.action && copy.actionPath
    ? authoredLink(plan, page, copy.action, copy.actionPath, []) : sectionAction(plan, page, draft, index, centered);
  if (action) introChildren.push(action);
  const intro = node('div', 'Introducción', ['ai-intro', ...(!copy.layout && hero && !cover ? ['ai-hero-intro'] : []),
    ...(coverIntro ? ['ai-cover-intro'] : [])], introChildren);
  const lead = cover ? node('div', 'Portada ilustrada', ['ai-illustrated'], [
    intro, photo(image, ['ai-illustration', ...(interior ? ['ai-inner-illustration'] : [])]),
  ]) : intro;
  const rows = kind === 'features' && (plan.direction?.featureLayout === 'rows' ||
    (!plan.direction?.featureLayout && plan.theme === 'editorial'));
  const useGallery = kind === 'gallery' || (!kind && copy.layout && copy.items.some(item => item.visual));
  const items = !copy.items.length ? undefined : useGallery ? gallery(copy.items, index, images) : sectionItems(kind, copy.items, rows);
  if (copy.layout) {
    let formCount = 0;
    introChildren.filter(child => child.kind !== 'a').forEach(child => child.classes.push('ai-authored-text'));
    const layout = renderLayout(copy.layout, copy.items.length, (part, at, inSlider) => {
      const current = at === undefined ? copy : copy.items[at];
      if (!current) return undefined;
      switch (part.part) {
        case 'intro': return intro;
        case 'heading': return current.heading ? text(at !== undefined ? 'h3' : index === titleIndex ? 'h1' : 'h2', 'Título',
          [at !== undefined ? 'ai-item-heading' : 'ai-heading', 'ai-authored-text', ...(at === undefined && coverIntro ? ['ai-cover-intro'] : [])], current.heading) : undefined;
        case 'body': return current.body ? text('p', 'Descripción', ['ai-copy', 'ai-authored-text'], current.body) : undefined;
        case 'action': return action;
        case 'items': return items;
        case 'image': {
          const asset = images.get(aiVisualKey(index, at));
          if (asset) return photo(asset, ['ai-authored-photo', ...(asset.cover ? ['ai-composed-cover-image'] : [])]);
          if (inSlider && current.visual) return text('span', 'Descripción de la imagen', ['ai-authored-text'], current.visual.alt);
          return undefined;
        }
        case 'form': {
          if (!part.form || at !== undefined) return undefined;
          const { name, fields, submitLabel } = part.form;
          const form = nativeSiteForm((fragmentId ?? sectionId(page, index)) + '-form-' + ++formCount, name, fields, submitLabel);
          form.attrs['aria-label'] = name;
          return form;
        }
        case 'link': {
          const customSurface = part.style?.background || part.style?.['background-color'] || part.style?.['background-image'];
          return authoredLink(plan, page, part.text!, part.to!, customSurface ? [] : ['ai-action']);
        }
      }
    }, fragmentId ? style => style : resolveLayoutStyle);
    if (layout) return { ...layout, kind: 'section' as const, name: typeof outline === 'string' ? copy.heading : outline.name,
      attrs: { ...layout.attrs, id: fragmentId ?? sectionId(page, index) } };
  }
  const children = [lead];
  if (kind === 'spotlight' && !cover) {
    children[0] = node('article', copy.heading, ['ai-spotlight', image ? 'ai-spotlight-spread' : 'ai-spotlight-text',
      ...(image && items ? ['ai-spotlight-with-notes'] : [])], [
      node('div', 'Historia', ['ai-story-intro', ...(image && items ? ['ai-story-with-notes'] : [])], [intro]),
      ...(image ? [photo(image, ['ai-story-photo'])] : []),
      ...(items ? [items] : []),
    ]);
  } else if (kind === 'process' && items && !cover) {
    children[0] = node('div', 'Proceso', ['ai-process'], [intro, items]);
  } else {
    if (image && !cover && kind === 'content') children.push(photo(image, ['ai-content-photo']));
    if (items) children.push(items);
  }
  const highlighted = kind === 'cta' || kind === 'contact' || kind === 'stats';
  return node('section', aiSectionLabel(outline), ['ai-section', ...(hero ? ['ai-hero'] : highlighted ? ['ai-accent-section'] : []),
    ...(hero && interior ? ['ai-inner-hero'] : [])], [node('div', 'Contenido', ['ai-wrap'], children)], { id: sectionId(page, index) });
}

export function composedDesignSection(name: string, section: AiSectionCopy, current: DesignRoute, routes: DesignRoute[], images: AiPageImages) {
  const page: AiPageOutline = { name: current.name, path: current.path, sections: [{ name, kind: 'content' }] };
  const draft: AiPageDesign = { description: '', sections: [section] };
  const plan: AiSitePlan = { name: '', summary: '', theme: 'editorial', language: '', pages: [page, ...routes
    .filter(route => route.path !== current.path).map(route => ({ ...route, sections: [] }))] };
  const placed = placedImages(plan, page, draft, images);
  const fragment = pageSection(plan, page, draft, 0, placed, -1, 'section-' + id());
  const byPath = new Map(routes.map(route => [route.path, route.id]));
  function adopt(node: ElementNode) {
    // The current site's type and palette can be inherited or referenced by the authored layout.
    node.classes = node.classes.filter(className => !className.startsWith('ai-'));
    if (node.pageLink) node.pageLink = byPath.get(node.attrs.href);
    if (node.attrs.href === '#' + sectionId(page, 0)) node.attrs.href = '#' + fragment.attrs.id;
    node.children.forEach(adopt);
  }
  adopt(fragment);
  return { node: fragment, assets: [...placed.values()] };
}

export function composedPage(plan: AiSitePlan, page: AiPageOutline, draft?: AiPageDesign, images?: AiPageImages) {
  const placed = placedImages(plan, page, draft, images);
  const titleIndex = draft ? aiPageTitleIndex(draft) : -1;
  const sections = draft?.sections.map((_, index) => pageSection(plan, page, draft, index, placed, titleIndex)) ?? [];
  const header = navigation(plan, page, draft), footer = navigation(plan, page, draft, true);
  const result: Page = {
    id: pageId(page), name: page.name, path: page.path, seoTitle: page.path === '/' ? plan.name : page.name + ' — ' + plan.name,
    description: draft?.description ?? '',
    nodes: [node('div', 'Sitio', ['ai-site'], [
      ...(header ? [header] : []), node('main', 'Contenido principal', [], sections), ...(footer ? [footer] : []),
    ])],
  };
  return { page: result, images: [...placed.values()] };
}
