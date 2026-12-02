import { withRecords } from './records';
import type { SiteDocument, SiteSummary, AccountWorkspace } from './accountStore';
import { mergeEditorChanges, applyEditorChanges, type Snapshot } from '../shared/documents';
export interface LocalEdit {
  site: string;
  current: Snapshot;
  basis: Snapshot;
  revision?: string;
  recovery?: Snapshot;
  summary: SiteSummary;
  workspaceKey: string;
}
export async function saveEditor(data: LocalEdit) {
  const site = data.site,
    key = 'site:' + site,
    cKey = 'ui-conflict:' + site,
    queue = 'queue:' + site;
  let reload = false,
    changed = false;
  const doc = await withRecords([key, queue, cKey, data.workspaceKey], 'readwrite', (r, write) => {
    const previous = r[key] as SiteDocument,
      account = r[data.workspaceKey] as AccountWorkspace;
    const summary = account?.sites.find((s) => s.id === site);
    if (!previous || !summary) throw Error('El sitio ya no está en este espacio.');
    const stale = data.revision !== previous.revision;
    const existing = r[cKey] as { basis: Snapshot; local: Snapshot } | null;
    const basis = existing?.basis ?? data.basis;
    const edits = mergeEditorChanges(basis, data.current, previous.current);
    if (!edits.length && !existing) {
      reload = stale;
      return previous;
    }
    changed = true;
    if (existing || (stale && edits.some((e) => e.conflict))) {
      write(cKey, { basis, changes: edits, local: data.current });
      return previous;
    }
    // Preserve every unchanged resource exactly as last received, including CMS entries still hydrating.
    const current = applyEditorChanges(previous.current, edits);
    const next = {
      current,
      revision: crypto.randomUUID(),
      recovery: data.recovery ?? previous.recovery,
    };
    write(key, next);
    write(queue, r[queue] ?? { name: summary.name, workspaceId: account.id });
    write(data.workspaceKey, {
      ...account,
      sites: account.sites.map((s) =>
        s.id === site ? { ...s, ...data.summary, createdAt: s.createdAt } : s,
      ),
    });
    reload = stale;
    return next;
  });
  return { doc, reload, changed };
}
