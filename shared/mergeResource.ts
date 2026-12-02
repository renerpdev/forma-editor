type Json = null | string | number | boolean | Json[] | { [key: string]: Json };
const conflict = Symbol('conflict');
type Node = Json | undefined;
const record = (v: Node): v is Record<string, Json> => !!v && typeof v === 'object' && !Array.isArray(v);
function equal(a: Node, b: Node): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  return (
    record(a) &&
    record(b) &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  );
}
function ids(items: Json[]) {
  const keys = items.map(v => {
    if (typeof v === 'string') return v;
    if (!record(v)) return undefined;
    // GrapesJS can assign a new frame ID on load. Forma's page ID stays the
    // same in the persisted wrapper and in each collaborator's editor.
    const wrapper = v.component;
    if (record(wrapper) && wrapper.type === 'wrapper' && record(wrapper.formaPage) && typeof wrapper.formaPage.id === 'string')
      return 'page-frame:' + wrapper.formaPage.id;
    return v.formaKey ?? v.id ?? (record(v.attributes) ? v.attributes.id : undefined);
  });
  return keys.every((k) => typeof k === 'string') && new Set(keys).size === keys.length
    ? (keys as string[])
    : undefined;
}
function merge(base: Node, local: Node, remote: Node): Node | typeof conflict {
  if (equal(base, local)) return remote;
  if (equal(base, remote) || equal(local, remote)) return local;
  if (record(base) && record(local) && record(remote)) {
    const out: Record<string, Json> = Object.create(null);
    for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
      const next = merge(base[key], local[key], remote[key]);
      if (next === conflict) return conflict;
      if (next !== undefined) out[key] = next;
    }
    return out;
  }
  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
    const b = ids(base),
      l = ids(local),
      r = ids(remote);
    if (!b || !l || !r || !b.every((id, i) => id === l[i] && id === r[i])) return conflict;
    const out: Json[] = [],
      before = new Map(b.map((id, i) => [id, base[i]])),
      left = new Map(l.map((id, i) => [id, local[i]])),
      right = new Map(r.map((id, i) => [id, remote[i]]));
    for (const id of new Set([...r, ...l])) {
      const next = merge(before.get(id), left.get(id), right.get(id));
      if (next === conflict || next === undefined) return conflict;
      out.push(next);
    }
    return out;
  }
  return conflict;
}
// Resource deletion and JSON null have separate meanings at the storage boundary.
export function mergeResource(
  basis: string | null,
  local: string | null,
  remote: string | null,
  key?: string,
): { value: string | null; conflict: boolean } {
  const parse = (s: string | null) => (s === null ? undefined : (JSON.parse(s) as Json));
  const base=parse(basis), left=parse(local), right=parse(remote);
  if (key?.startsWith('message/') && record(base) && record(left) && record(right)) {
    // Mention offsets belong to their text. Never combine an edit to one with an
    // independent change to the other, which can silently attribute the wrong name.
    const content = (value: Record<string,Json>) => [value.text,value.mentions ?? []];
    const old=content(base), ours=content(left), theirs=content(right);
    if (!equal(old,ours) && !equal(old,theirs) && !equal(ours,theirs)) return {value:local,conflict:true};
  }
  const merged = merge(base,left,right);
  if (merged === conflict) return { value: local, conflict: true };
  return { value: merged === undefined ? null : JSON.stringify(merged), conflict: false };
}
