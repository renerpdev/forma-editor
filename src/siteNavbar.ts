import { element, type ElementNode } from './model';

export type NavbarBehavior = 'auto' | 'fixed' | 'flow';
export type NavbarBrandPosition = 'start' | 'end';
export type NavbarPart = Partial<Pick<ElementNode, 'id' | 'name' | 'classes' | 'styles' | 'attrs'>>;

interface NavbarOptions {
  brand?: ElementNode[];
  items?: ElementNode[];
  root?: NavbarPart;
  inner?: NavbarPart;
  navigation?: NavbarPart;
  behavior?: NavbarBehavior;
  brandPosition?: NavbarBrandPosition;
}

const defaultLink = (label: string) => element('a', label, { text: label, attrs: { href: '#' } });

export function nativeSiteNavbar({
  brand = [defaultLink('Mi sitio')], items = ['Inicio', 'Servicios', 'Contacto'].map(defaultLink),
  root, inner, navigation, behavior = 'auto', brandPosition = 'start',
}: NavbarOptions = {}): ElementNode {
  const logo = element('div', 'Marca o logotipo', { attrs: { 'data-navbar-brand': '' }, children: brand });
  const toggle = element('button', 'Botón de menú', {
    attrs: { type: 'button', 'data-menu': '', 'aria-label': 'Menú de navegación', 'aria-expanded': 'false' },
  });
  const links = element('nav', 'Enlaces de navegación', {
    ...navigation, attrs: { 'aria-label': 'Navegación principal', ...navigation?.attrs, 'data-navigation': '' }, children: items,
  });
  const row = element('div', 'Contenido de la barra', {
    ...inner, attrs: { ...inner?.attrs, 'data-navbar-inner': '' },
    children: brandPosition === 'end' ? [toggle, links, logo] : [logo, toggle, links],
  });
  return element('header', 'Navbar', {
    ...root, attrs: { ...root?.attrs, 'data-widget': 'navbar', 'data-navbar-behavior': behavior }, children: [row],
  });
}
