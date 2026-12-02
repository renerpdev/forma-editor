import { cmsEntryRevision } from './cmsEntryRevision';
import type { Collection, Entry } from './model';

export function prepareIndexingChange(collection: Collection, selected: ReadonlySet<string>, noIndex: boolean) {
  const expected = new Map<string, string>();
  for (const entry of collection.entries) {
    if (selected.has(entry.id)) expected.set(entry.id, cmsEntryRevision(collection.id, entry));
  }
  if (!selected.size || selected.size !== expected.size)
    throw new Error('La selección contiene registros que ya no están en la colección.');

  return (current: Entry[]) => {
    const targets: number[] = [];
    for (const [index, entry] of current.entries()) {
      const revision = expected.get(entry.id);
      if (revision === undefined) continue;
      if (cmsEntryRevision(collection.id, entry) !== revision)
        throw new Error('Cambió un registro de la selección. Revisa los registros antes de continuar.');
      targets.push(index);
    }
    if (targets.length !== expected.size) throw new Error('Un registro de la selección ya no está disponible.');
    for (const index of targets) {
      if (Boolean(current[index].noIndex) === noIndex) continue;
      const entry = { ...current[index] };
      if (noIndex) entry.noIndex = true;
      else delete entry.noIndex;
      current[index] = entry;
    }
  };
}
