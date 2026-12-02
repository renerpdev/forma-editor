export const navbarStyles = `
:where([data-widget="navbar"]) { background-color: Canvas; }
:where([data-navbar-inner], [data-widget="navbar"]:not(:has(> [data-navbar-inner]))) {
  display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: .75rem 1rem;
}
:where([data-navbar-brand]) { display: flex; align-items: center; gap: .5rem; min-width: 0; }
:where([data-navbar-brand] img) { width: auto; max-width: 100%; max-height: 3rem; object-fit: contain; }
:where([data-widget="navbar"] [data-navigation]) { display: flex; align-items: center; flex-wrap: wrap; gap: 1rem; }
:where([data-navbar-layout]) [data-navbar-inner] { padding: 0; }
@media (min-width: 768px) {
  :where([data-navbar-layout="left"]) [data-navigation] { flex: 1; justify-content: space-between; }
  :where([data-navbar-layout="left"]) [data-layout-part~="navbar-links"] { margin-inline: auto; }
  :where([data-navbar-layout="center"]) [data-navbar-inner] { display: grid; grid-template-columns: 1fr auto 1fr; }
  :where([data-navbar-layout="center"]) [data-navbar-brand] { grid-area: 1 / 2; z-index: 1; }
  :where([data-navbar-layout="center"]) [data-navigation] { grid-area: 1 / 1 / 2 / -1; display: grid; grid-template-columns: subgrid; }
  :where([data-navbar-layout="center"]) [data-layout-part~="navbar-links"]:first-child { grid-column: 1; justify-self: start; }
  :where([data-navbar-layout="center"]) [data-layout-part~="navbar-links"]:last-child { grid-column: 3; justify-self: end; }
}
[data-widget="navbar"] [data-menu] {
  display: none; place-items: center; position: relative; flex: none; width: 44px; height: 44px; padding: 0;
  border: 0; border-radius: .35rem; background: transparent; color: var(--forma-navbar-ink, inherit); font-size: 0; cursor: pointer;
}
[data-widget="navbar"] [data-menu]::before {
  content: ''; width: 20px; height: 2px; border-radius: 2px; background: currentColor; box-shadow: 0 -6px currentColor, 0 6px currentColor;
}
[data-widget="navbar"] [data-menu][aria-expanded="true"]::before { box-shadow: none; rotate: 45deg; }
[data-widget="navbar"] [data-menu][aria-expanded="true"]::after {
  content: ''; position: absolute; width: 20px; height: 2px; border-radius: 2px; background: currentColor; rotate: -45deg;
}
[data-widget="navbar"][data-navbar-docked] {
  position: fixed !important; inset: var(--forma-navbar-offset, 0px) 0 auto !important; z-index: 40;
}
[data-widget="navbar"][data-navbar-compact] {
  padding-block: 0 8px; background-size: 8px 8px; overflow-anchor: none;
}
[data-widget="navbar"][data-navbar-compact][data-navbar-revealed] {
  position: sticky; top: var(--forma-navbar-offset, 0px); z-index: 40;
}
[data-widget="navbar"][data-navbar-compact] > [data-navbar-inner] {
  display: flex; flex-flow: row nowrap; align-items: center; justify-content: space-between;
  min-height: 48px; gap: 16px; padding-block: 2px;
}
[data-widget="navbar"][data-navbar-compact] [data-navbar-brand] img {
  display: block; width: clamp(78px, 8vw, 104px); height: auto; max-height: 32px;
}
[data-widget="navbar"][data-navbar-compact] [data-navigation]:not([data-navbar-popup]) {
  display: flex; align-items: center; align-self: center; width: auto; padding: 0;
}
[data-widget="navbar"][data-navbar-compact] .navbar-intro { display: none; }
[data-widget="navbar"][data-navbar-compact] .navbar-links { gap: clamp(16px, 2.3vw, 36px); padding: 0; border: 0; }
[data-widget="navbar"][data-navbar-compact] [data-navigation]:not([data-navbar-popup]) a {
  display: inline-flex; align-items: center; min-height: 44px; font-size: 1rem;
}
[data-widget="navbar"]:is([data-navbar-docked], [data-navbar-compact]):has([data-navigation][data-open]) { z-index: 41; }
[data-widget="navbar"][data-navbar-behavior="flow"] { position: static !important; }
[data-widget="navbar"][data-navbar-hidden] { translate: 0 calc(-100% - var(--forma-navbar-offset, 0px)); pointer-events: none; }
@media (prefers-reduced-motion: no-preference) {
  :where([data-navbar-masthead][data-navbar-bound]:not([data-navbar-docked], [data-navbar-revealed])) { transition-property: none; }
  :where([data-widget="navbar"]:is([data-navbar-docked], [data-navbar-revealed])) { transition: translate .2s ease-out; }
  :where([data-widget="navbar"]:is([data-navbar-docked], [data-navbar-revealed]):focus-within) { transition-duration: 0s; }
}
@media (max-width: 767px) {
  [data-widget="navbar"] [data-navbar-inner] { display: flex !important; flex-flow: row nowrap !important; align-items: center !important; justify-content: space-between !important; }
  [data-widget="navbar"][data-navbar-bound]:not([data-navbar-empty]) [data-menu],
  [data-navbar-reference] [data-widget="navbar"]:has([data-navigation] > *) [data-menu] { display: inline-grid; }
  [data-navbar-reference] [data-widget="navbar"]:not([data-navbar-bound]) [data-navigation] { display: none !important; }
  [data-navigation][data-navbar-popup] {
    display: none !important; position: fixed !important; box-sizing: border-box;
    inset: var(--forma-menu-top, auto) var(--forma-menu-right, 8px) var(--forma-menu-bottom, auto) auto !important;
    margin: 0 !important; width: max-content; min-width: min(13rem, calc(100% - 16px)) !important; max-width: calc(100% - 16px) !important;
    max-height: var(--forma-menu-height, calc(100dvh - 16px)) !important; overflow: auto !important; overscroll-behavior: contain;
    padding: .5rem; border: 1px solid color-mix(in srgb, currentColor 18%, transparent); border-radius: .65rem;
    background: var(--forma-navbar-surface, var(--forma-menu-background, Canvas)); color: var(--forma-navbar-ink, inherit);
    box-shadow: 0 8px 28px rgb(0 0 0 / .18); z-index: 50;
    flex-flow: column nowrap !important; align-items: stretch !important; justify-content: start !important; gap: .125rem; text-align: start;
  }
  [data-navigation][data-navbar-popup][data-open] { display: flex !important; }
  :where([data-navigation][data-navbar-popup] a) {
    display: flex; align-items: center; min-height: 2.75rem; max-width: 100%; padding: .45rem .8rem; white-space: normal; overflow-wrap: anywhere;
  }
  [data-widget="navbar"] [data-navigation] :is(div, ul, ol):has(a[href]),
  [data-widget="navbar"] [data-layout-part~="navbar-links"] {
    display: flex !important; flex-flow: column nowrap !important; align-items: stretch !important;
    min-width: 0 !important; max-width: 100%; gap: .125rem;
  }
}
`;

// In the design canvas, selecting the toggle or a link exposes the editable panel.
export const navbarCanvasStyles = `
@media (max-width: 767px) {
  [data-widget="navbar"][data-gjs-type] { position: relative !important; }
  [data-widget="navbar"][data-gjs-type] [data-menu] { display: inline-grid; }
  [data-widget="navbar"][data-gjs-type]:has([data-navigation]:empty) [data-menu] { display: none; }
  [data-widget="navbar"][data-gjs-type] [data-navigation] { display: none !important; }
  [data-widget="navbar"][data-gjs-type]:has([data-menu].gjs-selected, [data-navigation].gjs-selected, [data-navigation] .gjs-selected) [data-navigation] {
    display: flex !important; position: absolute; z-index: 40; inset: 100% .5rem auto auto; flex-flow: column nowrap; align-items: stretch;
    max-width: calc(100% - 1rem); padding: .75rem; background: var(--forma-navbar-surface, Canvas); color: var(--forma-navbar-ink, inherit);
    border: 1px solid currentColor; border-radius: .5rem;
  }
}
`;
