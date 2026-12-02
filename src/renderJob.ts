import { createCore, readProject } from './core';
import { buildSiteArchive } from './render';
import { sanitizeDocument, verifyBackup, type Backup } from './workspace';
import type { PublishedSiteApps } from '../shared/publishedSiteApps';
declare global {
  interface Window {
    formaRender: (data: Backup, domain: string, cdn: string, siteId?: string, staging?: boolean, integrations?: PublishedSiteApps | null) => Promise<string>;
  }
}
window.formaRender = async (backup, domain, cdn, siteId, staging = false, integrations) => {
  verifyBackup(backup);
  const editor = createCore(undefined, sanitizeDocument(backup.data));
  try {
    const project = { ...readProject(editor), hosting: 'vercel' as const, domain };
    const { zip } = await buildSiteArchive(editor, project, (src) => !!cdn && src.startsWith(cdn), siteId, staging, integrations ?? undefined);
    return await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
  } finally {
    editor.destroy();
  }
};
