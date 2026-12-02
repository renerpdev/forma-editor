import { layoutItemLimit, layoutNodes, readAiLayout, type AiLayout } from './aiLayout';

export const aiBriefLimit = 5000;
const mebibyte = 1024 * 1024;
export const aiImageBytes = 2 * mebibyte;
export const aiSiteReferenceBytes = 4 * mebibyte;
export const aiImageTypes = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const aiImageRequirements = (maxBytes: number) => 'PNG, JPG o WebP de hasta ' + maxBytes / mebibyte + ' MiB';
export const aiPageLimit = 5;
export const aiSectionLimit = 12;
export const aiSectionNameLimit = 100;
export const aiSectionPurposeLimit = 240;
export const aiImageStyleLimit = 400;
export const aiVisualsPerPage = 4;
export const aiComposedVisualLimit = 8;

export const aiSectionKinds = ['hero', 'content', 'spotlight', 'gallery', 'process', 'features', 'stats', 'faq', 'contact', 'cta'] as const;
export const aiThemes = ['editorial', 'studio', 'nocturne', 'organic'] as const;
export const aiDirectionOptions = {
  heroLayout: ['text', 'image-right', 'image-left', 'stacked', 'overlay-left', 'overlay-center', 'overlay-right'],
  featureLayout: ['cards', 'rows'],
  spacing: ['compact', 'balanced', 'spacious'],
  typography: ['serif', 'sans', 'mono', 'book', 'poster'],
  motion: ['none', 'fade', 'rise'],
} as const;
export type AiSectionKind = (typeof aiSectionKinds)[number];
export interface AiNamedSection {
  name: string;
  purpose?: string;
  kind?: AiSectionKind;
}
// Earlier plans stored a section kind directly. Keep those plans editable and round-trippable.
export type AiSectionOutline = AiSectionKind | AiNamedSection;
export type AiTheme = (typeof aiThemes)[number];

export interface AiColorPalette {
  surface: string;
  text: string;
  accent: string;
}

export type AiSiteDirection = {
  [Key in keyof typeof aiDirectionOptions]?: (typeof aiDirectionOptions)[Key][number];
} & { palette?: AiColorPalette; imageStyle?: string };

export interface AiPageOutline {
  name: string;
  path: string;
  purpose?: string;
  sections: AiSectionOutline[];
  // Original 1-based links in the shared shell resolve independently for each edited page.
  shellAnchors?: (number | null)[];
}

export interface AiSitePlan {
  name: string;
  summary: string;
  language: string;
  theme: AiTheme;
  direction?: AiSiteDirection;
  designNotes?: string;
  shell?: { header: AiLayout | null; footer: AiLayout | null };
  pages: AiPageOutline[];
}

export interface AiVisualBrief {
  prompt: string;
  alt: string;
  aspect?: 'landscape' | 'portrait' | 'square';
  referenceCrop?: [number, number, number, number];
  useReference?: boolean;
}

export interface AiSectionCopy {
  heading: string;
  body: string;
  action: string;
  actionPath?: string;
  layout?: AiLayout;
  navLabel?: string;
  visual?: AiVisualBrief;
  items: { heading: string; body: string; visual?: AiVisualBrief }[];
}

export interface AiPageDesign {
  description: string;
  sections: AiSectionCopy[];
  visual?: AiVisualBrief;
}

export interface AiSiteImage {
  src: string;
  size: number;
}

export type AiPageImages = Record<string, AiSiteImage>;
export type AiSiteImages = Record<string, AiPageImages>;

export function aiVisualKey(sectionIndex: number, itemIndex?: number) {
  return itemIndex === undefined ? 'section-' + sectionIndex : 'section-' + sectionIndex + '-item-' + itemIndex;
}

export function aiSectionKind(section: AiSectionOutline) {
  return typeof section === 'string' ? section : section.kind;
}

export function reorderAiSections(page: AiPageOutline, order: number[], shell: AiSitePlan['shell']): AiPageOutline {
  const { shellAnchors, ...outline } = page;
  const next = { ...outline, sections: order.map(index => page.sections[index]) };
  const anchors = [shell?.header, shell?.footer].flatMap(area => area ? layoutNodes(area) : [])
    .filter(node => node.part === 'link' && node.to?.startsWith('#'))
    .map(node => Number(node.to!.slice(1))).filter(target => target <= aiSectionLimit);
  if (!anchors.length) return next;
  const targets = Array.from({ length: Math.max(...anchors) }, (_, index) => {
    const prior = shellAnchors?.[index];
    if (prior === null) return null;
    const position = order.indexOf((prior ?? index + 1) - 1);
    return position < 0 ? null : position + 1;
  });
  return anchors.some(target => targets[target - 1] !== target) ? { ...next, shellAnchors: targets } : next;
}

export function aiPageTitleIndex(design: AiPageDesign) {
  return design.sections.findIndex(section => !section.layout || layoutNodes(section.layout).some(node =>
    !node.item && (node.part === 'intro' || node.part === 'heading')));
}

export function aiPageVisuals(page: AiPageOutline, design: AiPageDesign, direction?: AiSiteDirection) {
  const visuals: (AiVisualBrief & { key: string; sectionIndex: number; itemIndex?: number })[] = [];
  const coverIndex = Math.max(0, page.sections.findIndex(section => aiSectionKind(section) === 'hero'));
  design.sections.forEach((section, index) => {
    const kind = aiSectionKind(page.sections[index]);
    const cover = index === coverIndex && direction?.heroLayout !== 'text';
    const visual = section.layout || kind === 'content' || kind === 'spotlight' || (kind === 'hero' && cover) ? section.visual : undefined;
    const lead = visual ?? (cover ? design.visual : undefined);
    if (lead) visuals.push({ ...lead, key: aiVisualKey(index), sectionIndex: index });
    if (section.layout || kind === 'gallery') section.items.forEach((item, itemIndex) => {
      if (item.visual) visuals.push({ ...item.visual, key: aiVisualKey(index, itemIndex), sectionIndex: index, itemIndex });
    });
  });
  return visuals;
}

export interface AiRecordDraft {
  values: Record<string, string>;
}

export function aiObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function aiText(value: unknown, limit: number): string | null {
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return null;
  return value.trim();
}

const entities = new Map([
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['nbsp', ' '],
  ['mdash', '—'], ['ndash', '–'], ['hellip', '…'], ['rsquo', '’'], ['lsquo', '‘'], ['ldquo', '“'], ['rdquo', '”'],
  ['aacute', 'á'], ['eacute', 'é'], ['iacute', 'í'], ['oacute', 'ó'], ['uacute', 'ú'], ['ntilde', 'ñ'],
  ['Aacute', 'Á'], ['Eacute', 'É'], ['Iacute', 'Í'], ['Oacute', 'Ó'], ['Uacute', 'Ú'], ['Ntilde', 'Ñ'],
]);

export function cleanAiCopy(value: unknown, limit: number, richText = false): string | null {
  const raw = aiText(value, limit * 4);
  if (!raw) return raw;
  const decoded = raw.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (match, entity: string) => {
    if (!entity.startsWith('#')) return entities.get(entity) ?? match;
    const numeric = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return numeric > 0 && numeric <= 0x10ffff ? String.fromCodePoint(numeric) : match;
  });
  const clean = decoded
    .replace(/<!--[\s\S]*?(?:-->|$)|<!doctype[^>]*>/gi, '')
    .replace(/<(script|style|template|iframe|object|svg)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<(\/?)([a-z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi, (_, closing: string, tag: string) => {
      const name = tag.toLowerCase();
      if (richText && ['b', 'strong'].includes(name)) return '**';
      if (richText && ['i', 'em'].includes(name)) return '_';
      return name === 'br' || (closing && /^(p|div|li|h[1-6]|blockquote|article|section|tr)$/.test(name)) ? '\n' : '';
    })
    .replace(/[^\S\r\n]*\r?\n[^\S\r\n]*/g, '\n').replace(/\n{3,}/g, '\n\n');
  return aiText(clean, limit);
}

function isAiPalette(value: unknown): value is AiColorPalette {
  const palette = aiObject(value);
  return !!palette && Object.keys(palette).length === 3 && ['surface', 'text', 'accent'].every(role => {
    const color = palette[role];
    return Object.hasOwn(palette, role) && typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
  });
}

export function readAiDirection(value: unknown): AiSiteDirection | null {
  const proposed = aiObject(value);
  if (!proposed) return null;
  const direction: AiSiteDirection = {};
  for (const [key, option] of Object.entries(proposed)) {
    if (key === 'imageStyle') {
      const style = cleanAiCopy(option, aiImageStyleLimit);
      if (!style) return null;
      direction.imageStyle = style;
    } else if (key === 'palette') {
      if (!isAiPalette(option)) return null;
      direction.palette = option;
    } else {
      if (!Object.hasOwn(aiDirectionOptions, key) ||
        !aiDirectionOptions[key as keyof typeof aiDirectionOptions].some(allowed => allowed === option)) return null;
      Object.assign(direction, { [key]: option });
    }
  }
  return direction;
}

function sitePath(value: unknown) {
  return typeof value === 'string' && value.length <= 100 && (value === '/' || /^\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(value));
}

export function readAiSection(value: unknown): AiSectionOutline | null {
  if (typeof value === 'string') return aiSectionKinds.find(kind => kind === value) ?? null;
  const section = aiObject(value);
  const name = cleanAiCopy(section?.name, aiSectionNameLimit);
  const purpose = section?.purpose === undefined ? undefined : cleanAiCopy(section.purpose, aiSectionPurposeLimit);
  const kind = aiSectionKinds.find(allowed => allowed === section?.kind);
  if (!name || purpose === null || (section?.kind !== undefined && !kind)) return null;
  return { name, ...(purpose && { purpose }), ...(kind && { kind }) };
}

export function readAiPlan(value: unknown): AiSitePlan | null {
  const plan = aiObject(value);
  const name = cleanAiCopy(plan?.name, 160), summary = cleanAiCopy(plan?.summary, 700);
  const language = aiText(plan?.language, 35), theme = aiThemes.find(item => item === plan?.theme);
  if (!name || !summary || !language || !theme || !Array.isArray(plan?.pages) ||
    plan.pages.length < 1 || plan.pages.length > aiPageLimit) return null;
  const direction = plan.direction === undefined ? undefined : readAiDirection(plan.direction);
  if (direction === null) return null;
  const designNotes = plan.designNotes === undefined ? undefined : cleanAiCopy(plan.designNotes, 1600);
  if (designNotes === null) return null;
  let shell: AiSitePlan['shell'];
  if (plan.shell !== undefined) {
    const raw = aiObject(plan.shell);
    const header = readAiLayout(raw?.header, 'shell', cleanAiCopy), footer = readAiLayout(raw?.footer, 'shell', cleanAiCopy);
    if ((!header && raw?.header !== null) || (!footer && raw?.footer !== null)) return null;
    shell = { header, footer };
  }
  try { if (!Intl.getCanonicalLocales(language).length) return null; }
  catch { return null; }
  const pages: AiPageOutline[] = [];
  const paths = new Set<string>();
  for (const item of plan.pages) {
    const page = aiObject(item);
    const pageName = cleanAiCopy(page?.name, 100), path = aiText(page?.path, 100);
    const purpose = page?.purpose == null ? undefined : cleanAiCopy(page.purpose, 300);
    if (!pageName || !path || (path === '/') !== (pages.length === 0) || paths.has(path) ||
      !sitePath(path) || purpose === null ||
      !Array.isArray(page?.sections) || page.sections.length < 1 || page.sections.length > aiSectionLimit) return null;
    const sections = page.sections.map(readAiSection);
    if (!sections.every(section => section !== null)) return null;
    const anchors = page.shellAnchors;
    if (anchors !== undefined && (!Array.isArray(anchors) || anchors.length > aiSectionLimit ||
      !anchors.every(target => target === null || (Number.isInteger(target) && target > 0 && target <= sections.length)))) return null;
    paths.add(path);
    pages.push({ name: pageName, path, ...(purpose && { purpose }), sections, ...(anchors && { shellAnchors: anchors }) });
  }
  return { name, summary, language, theme, ...(direction && { direction }), ...(designNotes && { designNotes }), ...(shell && { shell }), pages };
}

export function readVisual(value: unknown): AiVisualBrief | undefined | null {
  if (value == null) return undefined;
  const visual = aiObject(value);
  const prompt = cleanAiCopy(visual?.prompt, 700), alt = cleanAiCopy(visual?.alt, 170);
  const aspect = visual?.aspect;
  if (aspect != null && aspect !== 'landscape' && aspect !== 'portrait' && aspect !== 'square') return null;
  const crop = visual?.referenceCrop, useReference = visual?.useReference;
  if ((useReference !== undefined && typeof useReference !== 'boolean') || (crop != null &&
    (!Array.isArray(crop) || crop.length !== 4 || !crop.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100) ||
      crop[2] <= crop[0] || crop[3] <= crop[1] || useReference === false))) return null;
  return prompt && alt ? { prompt, alt, ...(aspect && { aspect }), ...(crop && { referenceCrop: crop as AiVisualBrief['referenceCrop'] }),
    ...(useReference !== undefined && { useReference }) } : null;
}

export function readAiPage(value: unknown, sectionCount: number, variables?: ReadonlySet<string>): AiPageDesign | null {
  const page = aiObject(value);
  const description = cleanAiCopy(page?.description, 280);
  if (description === null || !Array.isArray(page?.sections) || page.sections.length !== sectionCount ||
    sectionCount < 1 || sectionCount > aiSectionLimit) return null;
  const sections: AiSectionCopy[] = [];
  const legacyCover = readVisual(page.visual);
  if (legacyCover === null) return null;
  let visualCount = legacyCover ? 1 : 0;
  for (const value of page.sections) {
    const section = aiObject(value);
    const heading = cleanAiCopy(section?.heading, 140), body = cleanAiCopy(section?.body, 1300);
    const action = cleanAiCopy(section?.action ?? '', 72);
    const actionPath = section?.actionPath;
    const navLabel = section?.navLabel === undefined ? undefined : cleanAiCopy(section.navLabel, 45);
    const layout = section?.layout === undefined ? undefined : readAiLayout(section.layout, 'section', cleanAiCopy, undefined, variables);
    const visual = readVisual(section?.visual);
    if (!heading || body === null || action === null || visual === null || navLabel === null || layout === null || (actionPath != null && actionPath !== '' && !sitePath(actionPath)) ||
      !Array.isArray(section?.items) || section.items.length > (layout ? layoutItemLimit : 4)) return null;
    if (visual) visualCount++;
    const items: AiSectionCopy['items'] = [];
    for (const value of section.items) {
      const item = aiObject(value);
      const title = cleanAiCopy(item?.heading ?? (layout ? '' : undefined), 100);
      const detail = cleanAiCopy(item?.body ?? (layout ? '' : undefined), 520);
      const itemVisual = readVisual(item?.visual);
      if (title === null || (!title && !(layout && itemVisual)) || detail === null || itemVisual === null) return null;
      if (itemVisual) visualCount++;
      items.push({ heading: title, body: detail, ...(itemVisual && { visual: itemVisual }) });
    }
    sections.push({ heading, body, action, ...(action && typeof actionPath === 'string' && actionPath && { actionPath }),
      ...(visual && { visual }), ...(navLabel && { navLabel }), ...(layout && { layout }), items });
  }
  if (visualCount > (sections.every(section => section.layout) ? aiComposedVisualLimit : aiVisualsPerPage)) return null;
  return { description, sections, ...(legacyCover && { visual: legacyCover }) };
}
