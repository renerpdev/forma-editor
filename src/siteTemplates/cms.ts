import { listFilterAttributes } from '../../shared/elementBindings';
import { recordPage } from '../collectionList';
import { element, type Collection, type ElementNode, type Kind } from '../model';
import type { Photo } from './media';
import { copy } from './structure';

type ListFilter = { field: string; value?: string } | { field: string; currentRecord: true };

export function cmsList(collection: Collection, item: ElementNode, { classes = '', tag, filter }: {
  classes?: string;
  tag?: 'div' | 'ul' | 'ol';
  filter?: ListFilter;
} = {}): ElementNode {
  const attrs: Record<string, string> = {};
  if (filter) {
    attrs[listFilterAttributes.field] = filter.field;
    if ('currentRecord' in filter) attrs[listFilterAttributes.record] = '';
    else if (filter.value !== undefined) attrs[listFilterAttributes.value] = filter.value;
  }
  return element('collection', collection.name, {
    collectionId: collection.id, customTag: tag, classes: classes.split(' ').filter(Boolean), attrs,
    children: [{ ...item, kind: 'collection-item', customTag: item.kind }],
  });
}

export const cmsText = (kind: Kind, label: string, key: string, classes = ''): ElementNode =>
  element(kind, label, { classes: classes.split(' ').filter(Boolean), bindings: { text: key } });

export function cmsPhoto(label: string, classes = '', { src = 'image', alt = 'alt', eager = false }: {
  src?: string; alt?: string; eager?: boolean;
} = {}): ElementNode {
  return element('img', label, {
    classes: classes.split(' ').filter(Boolean), bindings: { src, alt },
    attrs: { loading: eager ? 'eager' : 'lazy', decoding: 'async' },
  });
}

export const photoValues = (photo: Photo) => ({ image: photo.src, alt: photo.alt });

export function recordLink(label: string, classes = ''): ElementNode {
  return { ...copy('a', label, classes), bindings: { href: recordPage }, attrs: { 'data-forma-auto-link': '' } };
}
