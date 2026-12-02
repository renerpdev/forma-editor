import { type DocumentMap } from './documents';
export type Selection = { scope: 'site' | 'entry'; entries: string[] };
export function selectManifest(
  draft: DocumentMap,
  live: DocumentMap | undefined,
  selection: Selection,
): DocumentMap {
  if (!draft.pages || !draft.settings) throw Error('El proyecto todavía se está sincronizando.');
  if (selection.scope === 'entry' && !live) throw Error('Publica primero el diseño en este destino.');
  const next: DocumentMap = Object.create(null),
    selected = new Set(selection.entries);
  for (const [key, value] of Object.entries(selection.scope === 'entry' ? live! : draft)) {
    if (
      key.startsWith('thread/') ||
      key.startsWith('message/') ||
      key.startsWith('entry/') ||
      key.startsWith('entries/')
    )
      continue;
    next[key] = value;
  }
  for (const [key, value] of Object.entries(live ?? {})) {
    if (!key.startsWith('entry/')) continue;
    if (next['schema/' + key.split('/')[1]]) next[key] = value;
    else if (!selected.has(key))
      throw Error('Selecciona las entradas publicadas de la colección eliminada para retirarlas.');
  }
  for (const key of selected) {
    if (!/^entry\/[\w-]+\/[\w-]+$/.test(key)) throw Error('Selección de CMS no válida.');
    const [, cid] = key.split('/');
    if (!draft[key]) {
      delete next[key];
      continue;
    }
    if (!next['schema/' + cid] || next['schema/' + cid] !== draft['schema/' + cid])
      throw Error('Publica primero el esquema de la colección.');
    next[key] = draft[key];
  }
  for (const cid of JSON.parse(next.collections ?? '[]') as string[]) {
    const order: string[] = JSON.parse(draft['entries/' + cid] ?? '[]'),
      old: string[] = JSON.parse(live?.['entries/' + cid] ?? '[]');
    next['entries/' + cid] = JSON.stringify(
      [...new Set(selection.scope === 'entry' ? [...old, ...order] : [...order, ...old])].filter((id) => 'entry/' + cid + '/' + id in next),
    );
    const schema = JSON.parse(next['schema/' + cid] ?? '{}'),
      slugs = new Set<string>();
    for (const id of JSON.parse(next['entries/' + cid])) {
      const key = 'entry/' + cid + '/' + id;
      const entry = JSON.parse(next[key]);
      if (slugs.has(entry.slug)) throw Error('Hay entradas con el mismo slug.');
      slugs.add(entry.slug);
      for (const field of schema.fields ?? []) {
        if (!['reference', 'references'].includes(field.type)) continue;
        const value = entry.values?.[field.key];
        if (!value) continue;
        const refs = field.type === 'reference' ? [value] : JSON.parse(value);
        if (!Array.isArray(refs) || refs.some((ref: string) => {
          const target = 'entry/' + field.collectionId + '/' + ref;
          if (next[target]) return false;
          // Previously published references may outlive an explicitly withdrawn item.
          // The renderer omits that relationship until the target is published again.
          if (selected.has(target) && live?.[target] && !draft[target]) return false;
          const previous = live?.[key] && JSON.parse(live[key]).values?.[field.key];
          if (!previous || live?.[target]) return true;
          return field.type === 'reference' ? previous !== ref : !JSON.parse(previous).includes(ref);
        }))
          throw Error('Incluye la entrada referenciada antes de publicar.');
      }
    }
  }
  // Library inventory can include unused private media. Only references in the selected output may become public.
  next['design/assets'] = '[]';
  return next;
}
