export const storefrontStyles = `
[data-shop-panel]::backdrop { background: rgb(15 15 15 / .54); }
[data-shop-panel="menu"]::backdrop, [data-shop-panel="search"]::backdrop { clip-path: inset(var(--shop-panel-top, 0px) 0 0); }
[data-shop-id] button:disabled { opacity: .45; cursor: default; }
[data-shop-id] .hv-card-link:hover .hv-card-title, [data-shop-id] .hv-nav-link:hover { text-decoration: underline; text-underline-offset: .2em; }
[data-shop-filters] label { display: flex; align-items: center; gap: .45rem; cursor: pointer; }
[data-shop-filters] input { accent-color: #232322; width: 1rem; height: 1rem; }
[data-shop-filters] [data-shop-filter-group="color"], [data-shop-filters] [data-shop-filter-group="size"] {
  display: flex; flex-wrap: wrap; gap: 6px;
}
[data-shop-filter-group="color"] label, [data-shop-filter-group="size"] label {
  position: relative; min-height: 34px; justify-content: center; padding: 4px 8px; font-size: .78rem; border: 1px solid #deddd9;
}
[data-shop-filter-group="color"] input, [data-shop-filter-group="size"] input {
  position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; margin: 0; cursor: pointer;
}
[data-shop-filter-group] label:has(input:checked) { font-weight: 700; border-color: currentColor; }
[data-shop-filter-group] label:has(input:focus-visible) { outline: 2px solid currentColor; outline-offset: 2px; }
.hv-swatch { display: inline-block; width: .85rem; height: .85rem; box-shadow: inset 0 0 0 1px #0003; border-radius: 50%; }
[data-shop-colors] button { display: inline-flex; align-items: center; gap: .4rem; }
[data-shop-id] summary { cursor: pointer; }
[data-shop-panel="menu"] .hv-tile-image { aspect-ratio: 1; }
[data-shop-id] .hv-about-overlay .hero-title { max-width: 17ch; font-size: clamp(2.8rem,5.8vw,6.5rem); }
[data-shop-id] .site-footer > .page-width { display: grid; grid-template-columns: minmax(0,2fr) minmax(240px,1fr); gap: clamp(30px,5vw,75px); }
@media (max-width:767px) {
  [data-shop-id] .site-footer > .page-width { grid-template-columns: minmax(0,1fr); }
}
[data-shop-panel="bag"][open] { display: flex; flex-direction: column; }
[data-shop-total-box] { margin-block-start: auto; }
[data-shop-panel="bag"] [data-shop-review], [data-shop-panel="bag"] [data-shop-confirm], [data-shop-detail] [data-shop-add] { width: 100%; }
[data-shop-panel="search"] .hv-search-grid { max-width: 1100px; margin-inline: auto; }
[data-shop-panel="search"] [data-shop-results] { max-width: 1100px; margin-inline: auto; }
@media (prefers-reduced-motion: no-preference) and (hover: hover) {
  [data-shop-id] .hv-card-photo { transition: transform 220ms ease-out; }
  [data-shop-id] .hv-card-link:hover .hv-card-photo { transform: scale(1.025); }
}
`;
