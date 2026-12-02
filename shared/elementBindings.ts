export const contentProps = ['text', 'src', 'alt', 'href'] as const;
export const cmsProps = [...contentProps, 'id', 'visibility', 'heading', 'for', 'target', 'type', 'name', 'value',
  'placeholder', 'aria-label', 'required', 'checked', 'action', 'method', 'data-form-name', 'video-src', 'poster',
  'controls', 'muted', 'loop', 'autoplay', 'data-youtube-url', 'data-map-lat', 'data-map-lng', 'data-map-zoom'] as const;
export type ContentProperty = (typeof contentProps)[number];
export type CmsProperty = (typeof cmsProps)[number];
export type CmsFieldTarget = CmsProperty | 'attribute-name' | 'attribute-value';
export const booleanCmsProps = new Set<CmsFieldTarget>(['visibility','required','checked','controls','muted','loop','autoplay']);

export const listFilterAttributes = {
  field: 'data-forma-filter-field',
  value: 'data-forma-filter-value',
  record: 'data-forma-filter-record',
} as const;
export const selectCollectionAttribute = 'data-forma-options-collection';

export interface CustomAttribute {
  name: string;
  value: string;
  nameField?: string;
  valueField?: string;
}

export const customAttributesKey = 'data-forma-custom-attributes';
export function encodeCustomAttributes(rows: CustomAttribute[]) {
  return encodeURIComponent(JSON.stringify(rows)).replaceAll("'",'%27');
}

export function readCustomAttributes(encoded: unknown): CustomAttribute[] {
  if (typeof encoded !== 'string' || !encoded) return [];
  try {
    const rows: unknown = JSON.parse(decodeURIComponent(encoded));
    if (!Array.isArray(rows)) return [];
    return rows.flatMap(row => row && typeof row.name === 'string' && typeof row.value === 'string' ? [{
      name: row.name, value: row.value,
      ...(typeof row.nameField === 'string' && row.nameField && {nameField:row.nameField}),
      ...(typeof row.valueField === 'string' && row.valueField && {valueField:row.valueField}),
    }] : []);
  } catch { return []; }
}
