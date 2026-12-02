import type { Collection, Entry, Field, Project } from './model';
import { booleanCmsProps, type CmsFieldTarget } from '../shared/elementBindings';

export function listValues(value = ''): string[] {
  if (!value) return [];
  try {
    const list: unknown = JSON.parse(value);
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string' && !!item) : [];
  } catch { return []; }
}

export function encodeList(values: string[]) {
  return values.length ? JSON.stringify(values) : '';
}

export function entryLabel(collection: Collection, entry: Entry) {
  const key = collection.fields.find(f => f.type === 'text')?.key;
  return (key && entry.values[key]) || entry.slug;
}

export function referenceField(field: Field) {
  return field.type === 'reference' || field.type === 'references';
}

export const acceptsRecordSlug = (property: CmsFieldTarget) =>
  ['text','alt','id','for','name','value','placeholder','aria-label','attribute-name','attribute-value'].includes(property);

export function acceptsField(prop: CmsFieldTarget, field: Field) {
  if (booleanCmsProps.has(prop)) return field.type === 'switch';
  if (prop === 'heading' || prop === 'id' || prop.startsWith('data-map-')) return ['text','number','option'].includes(field.type);
  if (['attribute-name','method','type','target'].includes(prop)) return field.type === 'text' || field.type === 'option';
  if (prop === 'src' || prop === 'poster') return field.type === 'image' || field.type === 'images';
  if (['video-src','data-youtube-url','action'].includes(prop)) return ['text','link','video','file'].includes(field.type);
  if (prop === 'href') return ['text', 'link', 'video', 'file', 'email', 'phone', 'reference'].includes(field.type);
  return field.type !== 'image' && field.type !== 'images';
}

// The rich-text field stores a small, portable set of inline marks. Consumers
// construct text nodes from these parts, including for literal HTML in a record.
export function richTextParts(value: string) {
  const parts: { mark?: 'strong' | 'em' | 'br'; text: string }[] = [];
  const matches = /\*\*([^\n]+?)\*\*|_([^_\n]+?)_|\n/g;
  let offset = 0;
  for (const match of value.matchAll(matches)) {
    if (match.index > offset) parts.push({ text: value.slice(offset, match.index) });
    if (match[0] === '\n') parts.push({ mark: 'br', text: '\n' });
    else parts.push({ mark: match[1] ? 'strong' : 'em', text: match[1] || match[2] });
    offset = match.index + match[0].length;
  }
  if (offset < value.length) parts.push({ text: value.slice(offset) });
  return parts;
}

export function fieldValue(field: Field, value: string, project: Pick<Project, 'collections' | 'pages'>, prop: CmsFieldTarget = 'text') {
  if (booleanCmsProps.has(prop) || (prop === 'attribute-value' && field.type === 'switch')) return value === 'true' ? 'true' : 'false';
  if (referenceField(field)) {
    const collection = project.collections.find(c => c.id === field.collectionId);
    if (!collection) return '';
    const keys = field.type === 'references' ? listValues(value) : [value];
    const rows = new Map(collection.entries.map(entry => [entry.id, entry]));
    const entries = keys.flatMap(key => rows.get(key) ?? []);
    if (prop === 'href') {
      const page = project.pages.find(page => page.collectionId === collection.id);
      return page && entries[0] ? page.path + entries[0].slug + '/' : '';
    }
    return entries.map(entry => entryLabel(collection, entry)).join(', ');
  }
  if (field.type === 'switch') return value === 'true' ? 'Sí' : 'No';
  if (!value) return '';
  if (field.type === 'images') return listValues(value)[0] ?? '';
  if (field.type === 'richtext') return richTextParts(value).map(part => part.text).join('');
  if (prop === 'href' && field.type === 'email') return 'mailto:' + value.trim();
  if (prop === 'href' && field.type === 'phone') return 'tel:' + value.replace(/[^\d+*#,;]/g, '');
  if (field.type === 'datetime') return value.replace('T', ' ');
  return value;
}
