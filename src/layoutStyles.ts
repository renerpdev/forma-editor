import { breakpointMedia } from '../shared/breakpoints';
import { gridPreset } from './model';

export const editableGridStyles = `
:where([data-layout-part~="editable-grid"]) { display: grid; grid-template-columns: ${gridPreset.columns}; grid-template-rows: ${gridPreset.rows}; gap: ${gridPreset.gap}; min-height: 56px; }
@media ${breakpointMedia('mobile')} {
  :where([data-layout-part~="editable-grid"]) { grid-template-columns: 1fr; }
}
`;

// The same section styles drive the library previews, GrapesJS and the exported page.
// Low-specificity defaults let authors override them with their own classes.
export const layoutStyles = `
:where([data-layout-part~="section"]) { box-sizing: border-box; padding: 64px 6%; background-color: #f4f6f8; color: #27282b; font: 400 16px/1.5 Arial, sans-serif; }
:where([data-layout-part~="white"]) { background-color: #fff; }
:where([data-layout-part~="dark"]) { background-color: #222428; color: #f6f7f8; }
:where([data-layout-part~="bar"]) { padding-block: 20px; }
:where([data-layout-part~="wrap"]) { width: 100%; max-width: 1080px; min-width: 0; margin-inline: auto; }
:where([data-layout-part~="stack"]) { display: flex; flex-direction: column; align-items: flex-start; gap: 16px; min-width: 0; }
:where([data-layout-part~="center"]) { align-items: center; text-align: center; }
:where([data-layout-part~="row"]) { display: flex; align-items: center; flex-wrap: wrap; gap: 16px 28px; min-width: 0; }
:where([data-layout-part~="between"]) { justify-content: space-between; }
:where([data-layout-part~="middle"]) { justify-content: center; }
:where([data-layout-part~="grid"]) { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 205px), 1fr)); gap: 28px; min-width: 0; }
:where([data-layout-part~="gallery-grid"]) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
:where([data-layout-part~="split"]) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; gap: 48px; }
:where([data-layout-part~="lead"]) { max-width: 710px; margin-inline: auto; margin-bottom: 32px; }
:where([data-layout-part~="stacked-media"]) { max-width: 780px; margin-inline: auto; }
:where([data-layout-part~="list"]) { display: grid; gap: 16px; min-width: 0; }
:where([data-layout-part~="list-row"]) { display: grid; grid-template-columns: minmax(100px, .38fr) minmax(0, 1fr); align-items: center; gap: 24px; }
:where([data-layout-part~="card"]) { background-color: #fff; border: 1px solid #dfe2e6; color: #27282b; padding: 24px; }
:where([data-layout-part~="lined"]) { border-top: 1px solid #bfc4ca; padding-top: 18px; }
:where([data-layout-part~="pad"]) { padding: 32px; }
:where([data-layout-part~="wide-gap"]) { gap: 32px; }
:where([data-layout-part~="tight"]) { gap: 6px; }
:where([data-layout-part~="title"]) { font-size: 40px; line-height: 1.12; letter-spacing: -.035em; font-weight: 700; }
:where([data-layout-part~="heading"]) { font-size: 30px; line-height: 1.2; letter-spacing: -.025em; font-weight: 700; }
:where([data-layout-part~="subhead"]) { font-size: 21px; line-height: 1.3; font-weight: 650; }
:where([data-layout-part~="copy"]) { max-width: 64ch; line-height: 1.55; }
:where([data-layout-part~="small"]) { font-size: 14px; line-height: 1.4; }
:where([data-layout-part~="brand"]) { font-size: 19px; font-weight: 700; letter-spacing: -.035em; }
:where([data-layout-part~="metric"]) { font-size: 38px; line-height: 1.15; letter-spacing: -.045em; font-weight: 700; }
a:where([data-layout-part~="action"]), button:where([data-layout-part~="action"]) { display: inline-block; flex: 0 0 auto; padding: 12px 22px; border: 1px solid #202226; border-radius: 0; background-color: #202226; color: #fff; font: 650 13px/1.3 Arial, sans-serif; letter-spacing: .035em; text-align: center; text-decoration: none; }
a:where([data-layout-part~="nav-link"]) { color: inherit; text-decoration: none; font-size: 14px; }
a:where([data-layout-part~="brand"]) { color: inherit; text-decoration: none; }
a:where([data-layout-part~="text-link"]) { color: inherit; font-weight: 600; text-underline-offset: .18em; }
ul:where([data-layout-part~="bullets"]) { margin: 0; padding-inline-start: 1.2em; display: grid; gap: 6px; }
:where([data-layout-part~="media"]) { display: block; width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; }
:where([data-layout-part~="portrait"]) { aspect-ratio: 4 / 5; }
:where([data-layout-part~="square"]) { aspect-ratio: 1; }
:where([data-layout-part~="avatar"]) { border-radius: 50%; aspect-ratio: 1; }
:where([data-layout-part~="byline-photo"]) { width: 48px; flex: 0 0 48px; }
:where([data-layout-part~="profile-photo"]) { max-width: 220px; }
blockquote:where([data-layout-part~="quote"]) { margin: 0; max-width: 32ch; font-size: 26px; line-height: 1.35; font-weight: 650; letter-spacing: -.02em; }
:where([data-layout-part~="logos"]) { display: flex; align-items: center; justify-content: space-evenly; flex-wrap: wrap; gap: 24px 40px; }
:where([data-layout-part~="form"]) { width: 100%; max-width: 540px; margin-inline: auto; }
:where([data-layout-part~="inline-form"]) { display: flex; width: 100%; max-width: 500px; flex-wrap: wrap; gap: 8px; }
:where([data-layout-part~="field"]) { display: grid; gap: 6px; width: 100%; font-size: 14px; }
input:where([data-layout-part~="control"]), textarea:where([data-layout-part~="control"]) { min-width: 0; width: 100%; padding: 12px 14px; border: 1px solid #b6bec7; border-radius: 0; background-color: #fff; color: #24262a; font: inherit; }
:where([data-layout-part~="inline-form"]) > input { flex: 1 1 190px; }
:where([data-layout-part~="scroll-table"]) { width: 100%; overflow-x: auto; }
table:where([data-layout-part~="table"]) { width: 100%; border-collapse: collapse; background-color: #fff; }
th:where([data-layout-part~="cell"]), td:where([data-layout-part~="cell"]) { padding: 14px 16px; border: 1px solid #d7dbe0; text-align: left; }
th:where([data-layout-part~="cell"]) { background-color: #edf0f3; }
@media (max-width: 640px) {
  :where([data-layout-part~="section"]) { padding: 40px 6%; }
  :where([data-layout-part~="bar"]) { padding-block: 16px; }
  :where([data-layout-part~="split"]), :where([data-layout-part~="list-row"]) { grid-template-columns: 1fr; gap: 22px; }
  :where([data-layout-part~="grid"]) { gap: 20px; }
  :where([data-layout-part~="gallery-grid"]) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  :where([data-layout-part~="title"]) { font-size: 32px; }
  :where([data-layout-part~="heading"]) { font-size: 26px; }
  :where([data-layout-part~="pad"]), :where([data-layout-part~="card"]) { padding: 20px; }
}
`;

export const layoutPlaceholder = '/layouts/geometria.svg';
