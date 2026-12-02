import { memo, useLayoutEffect, useRef, type DragEventHandler } from 'react';
import type { SectionTemplate } from './layouts';
import { layoutPlaceholder, layoutStyles } from './layoutStyles';
import { navbarStyles } from './siteNavbarStyles';
import type { ElementNode } from './model';
import { controlTip } from './controlTip';

const pageWidth = 960;
const miniatureCss = `
  :host { display: block; width: 100%; position: relative; overflow: hidden; }
  .page { width: ${pageWidth}px; position: absolute; left: 0; top: 0; transform-origin: 0 0; color-scheme: light; pointer-events: none; }
  *, *::before, *::after { box-sizing: border-box; }
  h1, h2, h3, p, blockquote, ul { margin: 0; }
  a { color: inherit; }
  img { display: block; max-width: 100%; }
  ${navbarStyles}
  ${layoutStyles}
`;

// Render the actual starter hierarchy in an inert, isolated miniature. No editor is created for a tile.
function previewNode(node: ElementNode): HTMLElement {
  const tag = node.kind === 'collection' ? 'div' : node.kind === 'collection-item' ? 'article' : node.kind;
  const el = document.createElement(tag);
  for (const key of ['data-layout-part', 'data-widget', 'data-navbar-layout', 'data-navbar-inner', 'data-navbar-brand', 'data-menu', 'data-navigation', 'type', 'placeholder', 'rows', 'scope']) {
    if (key in node.attrs) el.setAttribute(key, node.attrs[key]);
  }
  if (node.kind === 'img') {
    el.setAttribute('src', layoutPlaceholder);
    el.setAttribute('alt', '');
  }
  if (node.text) el.textContent = node.text;
  for (const child of node.children) {
    const childEl = previewNode(child);
    el.append(childEl);
    if (node.kind === 'collection') el.append(childEl.cloneNode(true), childEl.cloneNode(true));
  }
  return el;
}

export const LayoutThumbnail = memo(function LayoutThumbnail({ template }: { template: SectionTemplate }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = miniatureCss;
    const page = document.createElement('div');
    page.className = 'page';
    page.append(previewNode(template.build()));
    shadow.replaceChildren(style, page);

    function fit() {
      if (!host?.clientWidth || !page.offsetHeight) return;
      const scale = host.clientWidth / pageWidth;
      page.style.transform = 'scale(' + scale + ')';
      host.style.height = Math.ceil(page.offsetHeight * scale) + 'px';
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    observer.observe(page);
    return () => observer.disconnect();
  }, [template]);
  return <span className="layout-thumbnail" ref={ref} aria-hidden="true" inert />;
});

export function LayoutTile({ template, onClick, onDragStart, onDragEnd }: {
  template: SectionTemplate;
  onClick: () => void;
  onDragStart?: DragEventHandler<HTMLButtonElement>;
  onDragEnd?: DragEventHandler<HTMLButtonElement>;
}) {
  return <button type="button" className="block-tile" draggable={Boolean(onDragStart)}
    {...controlTip(onDragStart ? `Arrastra o inserta ${template.label}` : `Insertar ${template.label}`)}
    onClick={onClick} onDragStart={onDragStart} onDragEnd={onDragEnd}>
    <span className="layout-face"><LayoutThumbnail template={template} /></span>
    <span className="tile-name">{template.label}</span>
  </button>;
}
