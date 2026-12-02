import { blankSite } from '../accountStore';
import { deviceOrder } from '../../shared/breakpoints';
import { element, type Collection, type ElementNode, type Kind, type Page, type Project, type Rules, type Styles } from '../model';
import { nativeSiteNavbar, type NavbarBehavior, type NavbarBrandPosition } from '../siteNavbar';
import type { Photo } from './media';
import { fontStack, templateFonts, type DisplayFont } from './typefaces';

export interface SiteTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  cover: Photo;
  photos: Photo[];
  build: (name: string) => Project;
}
type TemplateLink = [destination: string, label: string, extraClass?: string];
interface TemplateFooter {
  tagline: string;
  description: string;
  groups: { title: string; links?: TemplateLink[]; lines?: string[]; list?: ElementNode }[];
  id?: string;
  closing?: ElementNode;
}
export type ClassSheet = Record<string, Rules>;
const classList = (classes: string) => classes.split(' ').filter(Boolean);
export const rule = (desktop: Styles, landscape?: Styles): Rules => ({ desktop, ...(landscape && { landscape }) });
export const box = (kind: Kind, name: string, classes: string, children: ElementNode[], attrs: Record<string, string> = {}) =>
  element(kind, name, { classes: [...classList(classes), ...(attrs.id ? ['anchor-target'] : [])], children, attrs });
export const copy = (kind: Kind, value: string, classes = '') =>
  element(kind, kind === 'p' ? 'Párrafo' : kind === 'span' ? 'Texto' : value, { text: value, classes: classList(classes) });
export const link = (label: string, pageId: string, classes = '') =>
  element('a', label, { text: label, pageLink: pageId, classes: classList(classes) });
export const anchor = (label: string, fragment: string, classes: string) =>
  element('a', label, { text: label, attrs: { href: '#' + fragment }, classes: classList(classes) });
const templateLink = ([destination, label, extraClass]: TemplateLink, classes: string, sectionPage?: string) => {
  const linkClasses = extraClass ? classes + ' ' + extraClass : classes;
  if (!destination.startsWith('#')) return link(label, destination, linkClasses);
  const sectionLink = anchor(label, destination.slice(1), linkClasses);
  if (sectionPage) sectionLink.attrs['data-forma-section-page'] = sectionPage;
  return sectionLink;
};
export const image = (photo: Photo, classes: string, eager = false) =>
  element('img', photo.name.replace(/\.[^.]+$/, ''), {
    attrs: { src: photo.src, alt: photo.alt, loading: eager ? 'eager' : 'lazy', decoding: 'async' }, classes: classList(classes),
  });
export const section = (name: string, classes: string, children: ElementNode[], attrs: Record<string, string> = {}) =>
  box('section', name, classes, children, attrs);
export const wrap = (children: ElementNode[], classes = '') => box('div', 'Contenido', 'page-width ' + classes, children);
export const page = (id: string, name: string, path: string, description: string, nodes: ElementNode[], collectionId?: string): Page =>
  ({ id, name, path, seoTitle: '', description, nodes, ...(collectionId && { collectionId }) });

interface Theme {
  paper: string; ink: string; muted: string; line: string; accent: string; onAccent: string; display: DisplayFont;
  navbarBehavior?: NavbarBehavior;
  navbarBrandPosition?: NavbarBrandPosition;
  brandMark?: Photo;
  headerLogoOnly?: boolean;
  footerLogoOnly?: boolean;
  navbarIntro?: string;
  compactMasthead?: boolean;
}
function baseClasses(theme: Theme): ClassSheet {
  return {
    'site-shell': rule({ 'min-height': '100vh', color: theme.ink, background: theme.paper, 'font-family': fontStack('sans'),
      'font-size': '16px', 'line-height': '1.55', 'overflow-wrap': 'anywhere' }),
    'page-width': rule({ width: '100%', 'max-width': '1360px', 'margin-inline': 'auto', 'padding-inline': 'clamp(20px, 5vw, 76px)' }),
    'site-header': rule({ background: theme.paper, color: theme.ink, 'border-bottom': '1px solid ' + theme.line }),
    'anchor-target': rule({ 'scroll-margin-top': '7.5rem' }, { 'scroll-margin-top': '8rem' }),
    'header-inner': rule({ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center',
      gap: '10px 28px', 'padding-block': '18px' }, { 'padding-block': '12px' }),
    'brand-name': rule({ 'font-family': fontStack(theme.display), 'font-size': 'clamp(26px, 2.9vw, 40px)', 'font-weight': '400',
      'line-height': '1', 'letter-spacing': '-0.04em', 'text-decoration': 'none', color: 'inherit',
      'max-width': '100%', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }),
    'site-nav': rule({ display: 'flex', gap: '8px clamp(12px, 2.2vw, 34px)', 'align-items': 'center', 'font-size': '.9rem' }),
    'nav-link': rule({ color: 'inherit', 'text-decoration': 'none', 'font-weight': '700' }),
    'hero-title': rule({ 'font-family': fontStack(theme.display), 'font-weight': '400', 'font-size': 'clamp(3.3rem, 7.7vw, 7.4rem)',
      'letter-spacing': '-.045em', 'line-height': '.98', 'text-wrap': 'balance' }),
    'section-title': rule({ 'font-family': fontStack(theme.display), 'font-weight': '400', 'font-size': 'clamp(2.3rem, 4.5vw, 4.25rem)',
      'letter-spacing': '-.04em', 'line-height': '1.06', 'text-wrap': 'balance' }),
    'body-text': rule({ 'max-width': '65ch', 'line-height': '1.7', color: theme.muted, 'white-space': 'pre-line' }),
    'section-space': rule({ 'padding-block': 'clamp(46px, 7vw, 105px)' }),
    'content-stack': rule({ display: 'grid', 'align-content': 'center', 'justify-items': 'start', gap: '20px', 'min-width': '0' }),
    'site-cta': rule({ display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center', 'justify-self': 'start',
      'width': 'fit-content', 'min-height': '44px', padding: '10px 21px', background: theme.accent, color: theme.onAccent, border: '0',
      'border-radius': '4px', 'text-decoration': 'none', 'font-size': '.94rem', 'font-weight': '700' }),
    'two-columns': rule({ display: 'grid', 'grid-template-columns': 'repeat(2, minmax(0, 1fr))', 'align-items': 'center', gap: 'clamp(22px, 5vw, 82px)' },
      { 'grid-template-columns': 'minmax(0, 1fr)' }),
    'contact-form': rule({ display: 'grid', width: '100%', 'max-width': '620px', gap: '16px' }),
    'form-field': rule({ display: 'grid', gap: '6px', 'font-size': '.9rem', 'font-weight': '700' }),
    'form-input': rule({ width: '100%', 'min-width': '0', padding: '11px 12px', 'border-radius': '3px',
      border: '1px solid ' + theme.muted, background: theme.paper, color: theme.ink, 'font-family': fontStack('sans') }),
    'site-footer': rule({ 'border-top': '1px solid ' + theme.line, color: theme.ink, background: theme.paper,
      'padding-block': 'clamp(48px, 7vw, 94px) 24px' }),
    'footer-inner': rule({ display: 'grid', 'grid-template-columns': 'minmax(0, 1.1fr) minmax(0, 1.9fr)',
      'align-items': 'start', gap: 'clamp(32px, 6vw, 96px)' }, { 'grid-template-columns': '1fr', gap: '32px' }),
    'footer-identity': rule({ display: 'grid', 'justify-items': 'start', gap: '16px' }),
    'footer-brand': rule({ color: 'inherit', 'text-decoration': 'none', 'font-family': fontStack(theme.display), 'font-size': 'clamp(2.5rem, 4.9vw, 5rem)',
      'letter-spacing': '-.055em', 'line-height': '1', 'max-width': '100%' }),
    'footer-description': rule({ 'max-width': '36ch', 'font-size': '1rem', 'line-height': '1.55' }),
    'footer-groups': rule({ display: 'grid', 'grid-template-columns': 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))', gap: '24px' }),
    'footer-group': rule({ 'min-width': '0', display: 'grid', 'align-content': 'start', gap: '12px' }),
    'footer-title': rule({ 'font-family': fontStack('sans'), 'font-size': '1rem', 'font-weight': '700', 'line-height': '1.3' }),
    'footer-list': rule({ display: 'grid', gap: '7px', margin: '0', padding: '0', 'list-style': 'none', 'font-size': '.94rem' }),
    'footer-link': rule({ color: 'inherit', 'text-decoration': 'underline', 'text-underline-offset': '.22em' }),
    'footer-base': rule({ display: 'flex', 'flex-wrap': 'wrap', 'justify-content': 'space-between', 'align-items': 'baseline', gap: '8px 24px',
      'border-top': '1px solid ' + theme.line, 'margin-top': 'clamp(30px, 5vw, 72px)', 'padding-top': '18px', 'font-size': '.84rem' }),
  };
}

export function assembleTemplate(name: string, theme: Theme, styles: ClassSheet, pages: Page[],
  navigation: TemplateLink[], footer: TemplateFooter, collections: Collection[] = []): Project {
  const home = pages[0].id;
  const sectionPage = pages.some(page => page.collectionId) ? home : undefined;
  function brandLink(location: 'header' | 'footer') {
    const inHeader = location === 'header';
    const label = link(name, home, inHeader ? 'brand-name' : 'footer-brand');
    if (!theme.brandMark) return label;
    const mark = image(theme.brandMark, location + '-brand-mark', inHeader);
    mark.attrs.alt = '';
    mark.attrs['aria-hidden'] = 'true';
    if (inHeader ? theme.headerLogoOnly : theme.footerLogoOnly) return { ...label, text: undefined, attrs: { ...label.attrs, 'aria-label': name }, children: [mark] };
    return { ...label, text: undefined, children: [mark, copy('span', name)] };
  }
  const links = navigation.map(item => templateLink(item, 'nav-link', sectionPage));
  const header = nativeSiteNavbar({
    brand: [brandLink('header')],
    items: theme.navbarIntro ? [copy('p', theme.navbarIntro, 'navbar-intro'), box('div', 'Enlaces', 'navbar-links', links)] : links,
    root: { classes: ['site-header'], ...(theme.compactMasthead && { attrs: { 'data-navbar-masthead': '' } }) },
    inner: { classes: ['page-width', 'header-inner'] },
    navigation: { classes: ['site-nav'] },
    behavior: theme.navbarBehavior,
    brandPosition: theme.navbarBrandPosition,
  });
  const foot = box('footer', 'Pie de página', 'site-footer', [wrap([
    box('div', 'Información y enlaces', 'footer-inner', [
      box('div', 'Identidad', 'footer-identity', [brandLink('footer'),
        ...(footer.description ? [copy('p', footer.description, 'footer-description')] : [])]),
      box('div', 'Información del sitio', 'footer-groups', footer.groups.map(group =>
        box('div', group.title, 'footer-group', [
          copy('h2', group.title, 'footer-title'),
          group.list ?? box('ul', group.title, 'footer-list', [
            ...(group.links ?? []).map(item => box('li', item[1], '', [templateLink(item, 'footer-link', sectionPage)])),
            ...(group.lines ?? []).map(line => copy('li', line)),
          ]),
        ]))),
    ]),
    footer.closing ?? box('div', 'Cierre', 'footer-base', [copy('p', footer.tagline), link('Volver al inicio', home, 'footer-link')]),
  ])], footer.id ? { id: footer.id } : {});
  const instance = (id: string, label: string) => element('instance', label, { componentId: id });
  const classes = baseClasses(theme);
  for (const [selector, rules] of Object.entries(styles)) {
    const combined = classes[selector] ?? {};
    for (const device of deviceOrder) if (rules[device]) combined[device] = { ...combined[device], ...rules[device] };
    classes[selector] = combined;
  }
  for (const style of Object.values(classes['site-header'])) {
    if (style.background) style['--forma-navbar-surface'] = style.background;
    if (style.color) style['--forma-navbar-ink'] = style.color;
  }
  return {
    ...blankSite(name), language: 'es-UY', classes, collections,
    fonts: theme.display === 'sans' ? [templateFonts.sans] : [templateFonts.sans, templateFonts[theme.display]],
    components: [{ id: 'site-header', name: 'Cabecera', root: header, fields: [] }, { id: 'site-footer', name: 'Pie de página', root: foot, fields: [] }],
    pages: pages.map(entry => ({
      ...entry, seoTitle: entry.path === '/' ? name + ' — ' + footer.tagline : entry.name + ' — ' + name,
      nodes: [box('div', 'Sitio', 'site-shell', [
        instance('site-header', 'Cabecera'), box('main', 'Contenido principal', '', entry.nodes), instance('site-footer', 'Pie de página'),
      ])],
    })),
  };
}
