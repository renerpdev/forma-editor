import type { Editor } from 'grapesjs';
import type { AiColorPalette, AiPageDesign, AiPageImages, AiPageOutline, AiSiteImages, AiSitePlan, AiTheme } from '../shared/aiGeneration';
import { blankSite } from './accountStore';
import { aiFontPairing } from './aiFontPairing';
import { composedPage } from './aiSiteCompositions';
import { addImageAssets } from './assets';
import { createCore, migrateLegacy } from './core';
import { variableReference, type DesignVariable } from './designVariables';
import { inertPageDocument } from './inertPageDocument';
import { makeInteraction } from './interactions';
import type { Project, Rules } from './model';
import { pageRoute, previewSite } from './render';
import { createBackup } from './workspace';

export { aiSectionLabels } from './aiSiteCompositions';

export const aiThemeLabels: Record<AiTheme, string> = {
  editorial: 'Editorial', studio: 'Estudio', nocturne: 'Nocturno', organic: 'Orgánico',
};

export function changeAiTheme(plan: AiSitePlan, theme: AiTheme): AiSitePlan {
  if (theme === plan.theme) return plan;
  const { direction, ...base } = plan;
  const { palette, typography, ...layout } = direction ?? {};
  return { ...base, theme, ...(Object.keys(layout).length > 0 && { direction: layout }) };
}

const serif = 'Georgia, "Times New Roman", serif';
const sans = 'system-ui, sans-serif';
const typefaces = { serif: 'Georgia, serif', sans, mono: 'monospace' };
const spacingScales = {
  compact: { section: 'clamp(32px, 4.5vw, 62px)', hero: 'clamp(40px, 6vw, 78px)', introGap: '14px', cardPadding: '18px' },
  balanced: { section: 'clamp(44px, 6.5vw, 90px)', hero: 'clamp(52px, 8vw, 110px)', introGap: '20px', cardPadding: '26px' },
  spacious: { section: 'clamp(60px, 9vw, 126px)', hero: 'clamp(68px, 10vw, 140px)', introGap: '26px', cardPadding: '34px' },
};
const palettes = {
  editorial: { surface: '#fbf6ef', text: '#262724', muted: '#62554c', band: '#f1e5d5', line: '#d7c9b8',
    accent: '#853c22', button: '#ffffff', heading: serif, maxWidth: '1120px' },
  studio: { surface: '#f5f8fc', text: '#152637', muted: '#425568', band: '#e6eef9', line: '#c5d4e6',
    accent: '#143f88', button: '#ffffff', heading: sans, maxWidth: '1200px' },
  nocturne: { surface: '#111d29', text: '#edf3f6', muted: '#b3c3ce', band: '#1a2d3e', line: '#354d61',
    accent: '#9ae4d0', button: '#102b24', heading: sans, maxWidth: '1200px' },
  organic: { surface: '#f3f6ec', text: '#22352a', muted: '#41584c', band: '#e1ebdb', line: '#bfcebb',
    accent: '#24573f', button: '#ffffff', heading: serif, maxWidth: '1080px' },
};

export function aiThemePalette(theme: AiTheme): AiColorPalette {
  const { surface, text, accent } = palettes[theme];
  return { surface, text, accent };
}

function rgb(color: string) {
  return [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16));
}

function mixColors(from: string, to: string, weight: number) {
  const end = rgb(to);
  return '#' + rgb(from).map((start, i) => Math.round(start + (end[i] - start) * weight).toString(16).padStart(2, '0')).join('');
}

function luminance(color: string) {
  const [r, g, b] = rgb(color).map(value => {
    const channel = value / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

function contrast(a: string, b: string) {
  const first = luminance(a), second = luminance(b);
  return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
}

function contrastingText(background: string) {
  return contrast('#000000', background) > contrast('#ffffff', background) ? '#000000' : '#ffffff';
}

export function aiSiteColors({ surface, text, accent }: AiColorPalette) {
  const ink = contrast(text, surface) >= 4.5 ? text : contrastingText(surface);
  const tint = mixColors(surface, accent, .09);
  const band = contrast(ink, tint) >= 4.5 ? tint : surface;
  const readable = (color: string) => contrast(color, surface) >= 4.5 && contrast(color, band) >= 4.5 ? color : ink;
  return { surface, text: ink, accent, band, muted: readable(mixColors(ink, surface, .22)),
    line: mixColors(surface, ink, .24), accentText: readable(accent), button: contrastingText(accent) };
}

function siteDesign({ theme, direction }: AiSitePlan): Pick<Project, 'classes' | 'variableCollections' | 'fonts'> {
  const base = palettes[theme];
  const colors = { ...base, accentText: base.accent, ...(direction?.palette && aiSiteColors(direction.palette)) };
  const variables: DesignVariable[] = [];
  function variable(role: string, name: string, value: string, type: 'color' | 'font' = 'color') {
    if (!direction) return value;
    const token = { id: 'ai-' + role, name, value, type, group: type === 'font' ? 'Tipografía' : 'Colores', overrides: {} };
    variables.push(token);
    return variableReference(token, false);
  }
  const palette = {
    surface: variable('surface', 'Fondo', colors.surface),
    text: variable('text', 'Texto principal', colors.text),
    muted: variable('muted', 'Texto secundario', colors.muted),
    band: variable('band', 'Fondo de sección', colors.band),
    line: variable('line', 'Bordes', colors.line),
    accent: variable('accent', 'Acento', colors.accent),
    accentText: variable('accent-text', 'Texto destacado', colors.accentText),
    button: variable('button-text', 'Texto sobre acento', colors.button),
  };
  const typography = direction?.typography;
  const pairing = aiFontPairing(typography);
  const typeface = typography && Object.hasOwn(typefaces, typography) ? typefaces[typography as keyof typeof typefaces] : undefined;
  const heading = variable('heading-font', 'Títulos', pairing?.heading ?? typeface ?? base.heading, 'font');
  const body = variable('body-font', 'Cuerpo', pairing?.body ?? typeface ?? sans, 'font');
  const headingWeight = pairing ? '400' : '650';
  const spacing = spacingScales[direction?.spacing ?? 'balanced'];
  const center = theme === 'studio' || theme === 'organic';
  const stacked = direction?.heroLayout === 'stacked';
  const imageFirst = direction?.heroLayout === 'image-left';
  const radius = theme === 'organic' ? '18px' : theme === 'studio' ? '8px' : theme === 'nocturne' ? '4px' : '0px';
  const rule = '1px solid ' + palette.line;
  const contentGap = 'clamp(24px, 4vw, 56px)';
  const column = 'minmax(0, 1fr)';
  const actionStyle = { 'justify-self': 'start', width: 'fit-content', 'max-width': '100%', display: 'inline-flex',
    'align-items': 'center', 'min-height': '46px', padding: '10px 22px', 'margin-top': '4px',
    background: palette.accent, color: palette.button, 'border-radius': theme === 'organic' ? '24px' : radius,
    'font-size': '.95rem', 'font-weight': '650', 'text-decoration': 'none',
    ...(direction?.palette && { border: '1px solid ' + palette.accentText }) };
  const classes: Record<string, Rules> = {
    'ai-site': { desktop: { 'min-height': '100vh', background: palette.surface, color: palette.text,
      'font-family': body, 'font-size': '16px', 'line-height': '1.58', 'overflow-wrap': 'anywhere' } },
    'ai-wrap': { desktop: { width: '100%', 'max-width': base.maxWidth, 'margin-inline': 'auto', 'padding-inline': 'clamp(20px, 4.5vw, 64px)' } },
    'ai-header': { desktop: { 'border-bottom': rule } },
    'ai-navbar': { desktop: { background: palette.surface, color: palette.text, '--forma-navbar-surface': palette.surface, '--forma-navbar-ink': palette.text } },
    'ai-navigation': { desktop: { display: 'flex', 'align-items': 'center', 'justify-content': 'space-between',
      gap: '4px 24px', 'min-height': '70px', 'padding-block': '12px' } },
    'ai-footer-navigation': { desktop: { 'flex-wrap': 'wrap' }, mobile: { 'align-items': 'flex-start', 'flex-direction': 'column', gap: '2px' } },
    'ai-brand': { desktop: { color: palette.text, 'font-family': heading, 'font-size': 'clamp(1.25rem, 2.1vw, 1.6rem)',
      'font-weight': headingWeight, 'text-decoration': 'none', 'letter-spacing': '-0.03em', 'line-height': '1.2', 'max-width': '100%' } },
    'ai-nav-items': { desktop: { display: 'flex', 'flex-wrap': 'wrap', gap: '2px clamp(14px, 2vw, 28px)', 'max-width': '100%',
      color: palette.muted, 'font-size': '.93rem' } },
    'ai-nav-link': { desktop: { display: 'block', 'max-width': '25ch', 'padding-block': '7px', 'white-space': 'nowrap',
      overflow: 'hidden', 'text-overflow': 'ellipsis', 'text-decoration': 'none' } },
    'ai-section': { desktop: { 'padding-block': spacing.section, 'scroll-margin-top': '16px' } },
    'ai-hero': { desktop: { background: palette.band, 'padding-block': spacing.hero,
      'text-align': center ? 'center' : 'start', 'border-bottom': rule } },
    'ai-inner-hero': { desktop: { background: palette.surface, 'padding-block': spacing.section } },
    'ai-accent-section': { desktop: { background: palette.band } },
    'ai-intro': { desktop: { display: 'grid', gap: spacing.introGap, 'max-width': '760px', 'min-width': '0', 'align-content': 'start' } },
    'ai-hero-intro': { desktop: { 'max-width': '960px', 'margin-inline': center ? 'auto' : '0', 'justify-items': center ? 'center' : 'start' } },
    'ai-illustrated': { desktop: { display: 'grid', 'grid-template-columns': stacked ? column :
      imageFirst ? 'minmax(0, 1.08fr) minmax(0, .92fr)' : 'minmax(0, .92fr) minmax(0, 1.08fr)',
      'align-items': 'center', gap: contentGap, 'text-align': 'start' }, landscape: { 'grid-template-columns': column } },
    'ai-photo': { desktop: { display: 'block', width: '100%', height: 'auto', 'min-width': '0', 'object-fit': 'cover', 'border-radius': radius } },
    'ai-illustration': { desktop: { 'aspect-ratio': stacked ? '2.5 / 1' : '6 / 5', ...(imageFirst && { order: '-1' }) },
      landscape: { order: '0', 'aspect-ratio': '3 / 2' } },
    'ai-inner-illustration': { desktop: { 'aspect-ratio': stacked ? '3 / 1' : '4 / 3' }, landscape: { 'aspect-ratio': '3 / 2' } },
    'ai-heading': { desktop: { color: palette.text, 'font-family': heading, 'font-weight': headingWeight,
      'font-size': 'clamp(2.1rem, 4.4vw, 3.9rem)', 'line-height': '1.07', 'letter-spacing': '-0.035em', 'text-wrap': 'balance' } },
    'ai-title': { desktop: { 'font-size': 'clamp(3rem, 8vw, 7rem)', 'max-width': '18ch', 'letter-spacing': '-0.045em' } },
    'ai-illustrated-title': { desktop: { 'font-size': 'clamp(2.55rem, 5.25vw, 5.3rem)' } },
    'ai-inner-title': { desktop: { 'font-size': 'clamp(2.5rem, 5vw, 4.75rem)' } },
    'ai-copy': { desktop: { color: palette.muted, 'font-family': body, 'font-size': '1rem', 'font-weight': '400',
      'line-height': '1.6', 'max-width': '62ch', 'white-space': 'pre-line', 'text-wrap': 'pretty' } },
    'ai-lead': { desktop: { 'font-size': 'clamp(1.04rem, 1.6vw, 1.3rem)', 'max-width': '56ch' } },
    'ai-action': { desktop: actionStyle },
    'contact-form': { desktop: { display: 'grid', 'align-items': 'end', gap: '12px', width: '100%', 'min-width': '0' } },
    'form-field': { desktop: { display: 'grid', gap: '6px', flex: '1 1 auto', width: '100%', 'min-width': '0',
      'font-size': '.9rem', 'font-weight': '600' } },
    'form-input': { desktop: { width: '100%', 'min-width': '0', 'min-height': '46px', 'box-sizing': 'border-box',
      padding: '10px 12px', border: '1px solid ' + palette.muted, 'border-radius': radius,
      background: palette.surface, color: palette.text, 'font-family': body, 'font-size': '1rem' } },
    'site-cta': { desktop: { border: '0', ...actionStyle, 'margin-top': '0', 'justify-content': 'center', 'font-family': body, cursor: 'pointer' } },
    'ai-centered-action': { desktop: { 'justify-self': 'center' } },
    'ai-card-grid': { desktop: { display: 'grid', 'grid-template-columns': 'repeat(2, minmax(0, 1fr))', gap: '16px',
      'margin-top': contentGap }, landscape: { 'grid-template-columns': column } },
    'ai-card-single': { desktop: { 'grid-template-columns': column, 'max-width': '720px' } },
    'ai-card': { desktop: { display: 'grid', 'align-content': 'start', gap: '10px', 'min-width': '0',
      background: palette.band, 'border-radius': radius, padding: spacing.cardPadding } },
    'ai-card-lead': { desktop: { 'grid-column': '1 / -1', 'border-inline-start': '3px solid ' + palette.accent } },
    'ai-list': { desktop: { display: 'grid', 'max-width': '880px', 'margin-top': contentGap } },
    'ai-row': { desktop: { display: 'grid', gap: '8px', 'min-width': '0', padding: '20px 0', 'border-top': rule } },
    'ai-feature-row': { desktop: { 'grid-template-columns': 'minmax(0, .8fr) minmax(0, 1.2fr)', gap: contentGap, 'align-items': 'baseline' },
      landscape: { 'grid-template-columns': column, gap: '8px' } },
    'ai-item-heading': { desktop: { color: palette.text, 'font-family': heading, 'font-weight': headingWeight,
      'font-size': 'clamp(1.2rem, 2vw, 1.65rem)', 'line-height': '1.2', 'letter-spacing': '-0.024em' } },
    'ai-content-photo': { desktop: { 'margin-top': contentGap, 'aspect-ratio': '2.35 / 1' }, landscape: { 'aspect-ratio': '3 / 2' } },
    'ai-gallery': { desktop: { display: 'grid', 'grid-template-columns': 'minmax(0, 1.4fr) minmax(0, 1fr)',
      'align-items': 'start', gap: contentGap, 'margin-top': contentGap }, landscape: { 'grid-template-columns': column } },
    'ai-gallery-index': { desktop: { display: 'grid', 'grid-template-columns': 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))',
      gap: contentGap, 'margin-top': contentGap } },
    'ai-gallery-note': { desktop: { display: 'grid', 'align-content': 'start', 'max-width': '62ch',
      'padding-top': '17px', 'border-top': rule, gap: '8px' } },
    'ai-gallery-figure': { desktop: { margin: '0', 'min-width': '0' } },
    'ai-gallery-inset': { desktop: { width: '88%', 'justify-self': 'end', 'align-self': 'end' },
      landscape: { width: '100%', 'justify-self': 'stretch' } },
    'ai-gallery-panorama': { desktop: { 'grid-column': '1 / -1' } },
    'ai-gallery-photo': { desktop: { 'aspect-ratio': '4 / 3' } },
    'ai-gallery-portrait': { desktop: { 'aspect-ratio': '4 / 5' }, landscape: { 'aspect-ratio': '5 / 4' } },
    'ai-gallery-wide': { desktop: { 'aspect-ratio': '2.3 / 1' }, landscape: { 'aspect-ratio': '3 / 2' } },
    'ai-gallery-caption': { desktop: { display: 'grid', gap: '5px', 'padding-top': '14px' } },
    'ai-spotlight': { desktop: { 'min-width': '0' } },
    'ai-spotlight-text': { desktop: { display: 'flex', 'flex-direction': 'column', gap: contentGap, 'max-width': '900px',
      'border-inline-start': '3px solid ' + palette.accent, 'padding-inline-start': 'clamp(18px, 4vw, 46px)' } },
    'ai-spotlight-spread': { desktop: { display: 'grid', 'grid-template-columns': 'minmax(0, 1.18fr) minmax(0, .82fr)',
      'grid-template-areas': '"photo story"', 'align-items': 'center', gap: contentGap },
      landscape: { 'grid-template-columns': column, 'grid-template-areas': '"story" "photo"' } },
    'ai-spotlight-with-notes': { desktop: { 'grid-template-areas': '"photo story" "photo notes"', 'row-gap': '22px' },
      landscape: { 'grid-template-areas': '"story" "photo" "notes"' } },
    'ai-story-intro': { desktop: { 'grid-area': 'story', 'min-width': '0' } },
    'ai-story-with-notes': { desktop: { 'align-self': 'end' } },
    'ai-story-photo': { desktop: { 'grid-area': 'photo', 'aspect-ratio': '5 / 6' }, landscape: { 'aspect-ratio': '5 / 4' } },
    'ai-story-notes': { desktop: { 'grid-area': 'notes', display: 'grid', gap: '14px', 'align-self': 'start' } },
    'ai-story-note': { desktop: { display: 'grid', gap: '5px', 'border-top': rule, 'padding-top': '14px' } },
    'ai-process': { desktop: { display: 'grid', 'grid-template-columns': 'minmax(0, .8fr) minmax(0, 1.2fr)',
      'align-items': 'start', gap: contentGap }, landscape: { 'grid-template-columns': column } },
    'ai-steps': { desktop: { margin: '0', 'padding-inline-start': '3.3rem', 'list-style-type': 'decimal-leading-zero' } },
    'ai-step': { desktop: { 'border-top': rule, padding: '18px 0 22px .4em', color: palette.accentText,
      'font-family': heading, 'font-size': 'clamp(1.3rem, 2.2vw, 1.75rem)', 'line-height': '1.2', 'font-variant-numeric': 'tabular-nums' } },
    'ai-step-copy': { desktop: { display: 'grid', gap: '9px' } },
    'ai-questions': { desktop: { 'margin-top': contentGap, 'max-width': '860px' } },
    'ai-question': { desktop: { 'border-top': rule, 'padding-block': '20px' } },
    'ai-question-summary': { desktop: { cursor: 'pointer' } },
    'ai-answer': { desktop: { 'margin-top': '12px' } },
    'ai-metrics': { desktop: { display: 'grid', 'grid-template-columns': 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',
      'list-style': 'none', margin: contentGap + ' 0 0', padding: '0', gap: contentGap } },
    'ai-metric': { desktop: { display: 'grid', 'align-content': 'start', gap: '8px', 'border-top': rule, 'padding-top': '18px' } },
    'ai-stat': { desktop: { color: palette.accentText, 'font-size': 'clamp(2rem, 4.8vw, 3.8rem)' } },
    'ai-footer': { desktop: { 'border-top': rule, 'padding-block': '12px', background: palette.band } },
    'ai-authored-text': { desktop: { color: 'inherit' } },
    'ai-authored-photo': { desktop: { 'border-radius': '0' } },
  };
  return { classes, ...(pairing && { fonts: pairing.fonts }),
    ...(direction && { variableCollections: [{ id: 'base', name: 'Diseño del sitio', variables, modes: [] }] }) };
}

type Drafts = Record<string, AiPageDesign>;

function composeSite(plan: AiSitePlan, drafts: Drafts, images: AiSiteImages) {
  const pages = plan.pages.map(page => composedPage(plan, page, drafts[page.path], images[page.path]));
  const project: Project = { ...blankSite(plan.name), ...siteDesign(plan),
    language: plan.language, pages: pages.map(result => result.page) };
  return { project, assets: pages.flatMap(result => result.images) };
}

export function aiSiteProject(plan: AiSitePlan, drafts: Drafts, images: AiSiteImages): Project {
  return composeSite(plan, drafts, images).project;
}

const entryProfiles = {
  fade: { preset: 'fade', offset: 0, opacity: 70, duration: .32 },
  rise: { preset: 'rise', offset: 12, opacity: 70, duration: .42 },
} as const;
type EntryProfile = (typeof entryProfiles)[keyof typeof entryProfiles];
const imageDelay = .06;
// The stored easing and the CSS preview both follow the cubic ease-out curve.
const entryEasing = { editor: 'power2.out', css: 'cubic-bezier(.333333,1,.666667,1)' } as const;

function addEntryInteractions(editor: Editor, profile: EntryProfile) {
  for (const page of editor.Pages.getAll()) {
    const targets = page.getMainComponent().findType(component =>
      component.getClasses().some(name => name === 'ai-cover-intro' || name === 'ai-illustration' || name === 'ai-composed-cover-image'));
    for (const target of targets) {
      const image = target.get('tagName') === 'img';
      const interaction = makeInteraction('load', image ? 'Imagen de portada' : 'Entrada de portada', profile.preset);
      for (const action of interaction.actions) {
        action.from = action.property === 'opacity' ? profile.opacity : profile.offset;
        action.duration = profile.duration;
        action.start = image ? imageDelay : 0;
        action.ease = entryEasing.editor;
      }
      target.set('formaInteractions', [interaction]);
    }
  }
}

function entryPreviewCss(profile?: EntryProfile) {
  if (!profile) return '';
  const move = profile.offset ? 'transform:translateY(' + profile.offset + 'px);' : '';
  return '@keyframes forma-ai-entry{from{opacity:' + profile.opacity / 100 + ';' + move + '}}' +
    '@media (prefers-reduced-motion:no-preference){[data-forma-motion]{animation:forma-ai-entry ' +
    profile.duration + 's ' + entryEasing.css + '}img[data-forma-motion]{animation-delay:' + imageDelay + 's}}';
}

function withGeneratedEditor<T>(plan: AiSitePlan, drafts: Drafts, images: AiSiteImages,
  run: (editor: Editor, site: ReturnType<typeof composeSite>, motion?: EntryProfile) => T) {
  const site = composeSite(plan, drafts, images);
  const editor = createCore();
  try {
    migrateLegacy(editor, site.project);
    const mode = plan.direction?.motion ?? 'rise';
    const motion = mode === 'none' ? undefined : entryProfiles[mode];
    if (motion) addEntryInteractions(editor, motion);
    return run(editor, site, motion);
  } finally { editor.destroy(); }
}

export function generatedSiteBackup(plan: AiSitePlan, drafts: Drafts, images: AiSiteImages) {
  return withGeneratedEditor(plan, drafts, images, (editor, { assets }) => {
    addImageAssets(editor, assets);
    return createBackup(editor);
  });
}

export function aiPagePreview(plan: AiSitePlan, page: AiPageOutline, draft: AiPageDesign, images?: AiPageImages) {
  return withGeneratedEditor(plan, { [page.path]: draft }, images ? { [page.path]: images } : {}, (editor, { project }, motion) => {
    const preview = project.pages.find(item => item.path === page.path)!;
    const output = previewSite(editor, project, pageRoute(project, preview));
    return inertPageDocument(output, plan.language, {
      navigation: output.paths, viewCss: 'html{overflow:auto;scrollbar-width:thin}' + entryPreviewCss(motion),
    });
  });
}
