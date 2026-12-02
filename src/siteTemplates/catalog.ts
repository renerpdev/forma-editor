import { addImageAssets } from '../assets';
import { createCore, migrateLegacy } from '../core';
import { inertPageDocument } from '../inertPageDocument';
import { makeInteraction } from '../interactions';
import { previewSite, routesFor } from '../render';
import type { Project } from '../model';
import { createBackup, embedBackupAssets, type Backup } from '../workspace';
import { alisio } from './alisio';
import { yunque } from './yunque';
import { veta } from './veta';
import { prisma } from './prisma';
import { brasa } from './brasa';
import { chispa } from './chispa';
import { atolon } from './atolon';
import { grada } from './grada';
import { nexo } from './nexo';
import { faro } from './faro';
import { trufa } from './trufa';
import { oficio } from './oficio';
import { albor } from './albor';
import { cumbre } from './cumbre';
import { solana } from './solana';
import { dintel } from './dintel';
import { pulso } from './pulso';
import { arceSolis } from './arceSolis';
import { vaiven } from './vaiven';
import { bravio } from './bravio';
import { hilvan } from './hilvan';
import type { SiteTemplate } from './structure';

export const siteTemplates = [alisio, yunque, veta, prisma, brasa, chispa, atolon, grada, nexo, faro, trufa, oficio, albor, cumbre, solana, dintel, pulso, arceSolis, vaiven, bravio, hilvan];

function templateEditor(project: Project) {
  const editor = createCore();
  try {
    migrateLegacy(editor, project);
    const home = editor.Pages.getAll()[0].getMainComponent();
    const title = home.findType(component => component.getClasses().includes('hero-title'), { max: 1 })[0];
    if (title) title.set('formaInteractions', [makeInteraction('load', 'Título de portada', 'fade')]);
    return editor;
  } catch (cause) { editor.destroy(); throw cause; }
}

export function openSiteTemplate(template: SiteTemplate) {
  const project = template.build(template.name);
  const routes = routesFor(project);
  const paths = routes.map(route => route.path);
  const documents = new Map<string, string>();
  return {
    template, routes, pageCount: project.pages.filter(page => !page.collectionId).length,
    collections: project.collections.map(collection => collection.name),
    detailCollections: project.collections.filter(collection => project.pages.some(page => page.collectionId === collection.id)).map(collection => collection.name),
    document(path: string) {
      const route = routes.find(item => item.path === path) ?? routes[0];
      const rendered = documents.get(route.path);
      if (rendered) return rendered;
      // Other routes stay available for links and CMS bindings, but only this page needs canvas models.
      const editor = templateEditor({ ...project, pages: [route.page] });
      try {
        const output = previewSite(editor, project, route);
        const html = inertPageDocument(output, project.language, { navigation: paths, viewCss: 'html{overflow:auto;scrollbar-width:thin}' });
        if (documents.size >= 4) documents.delete(documents.keys().next().value!);
        documents.set(route.path, html);
        return html;
      } finally { editor.destroy(); }
    },
  };
}

export async function copySiteTemplate(template: SiteTemplate, name: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const editor = templateEditor(template.build(name));
  let snapshot: Backup;
  try {
    addImageAssets(editor, template.photos);
    snapshot = createBackup(editor);
  } finally { editor.destroy(); }
  // Copy all library photos before the site transaction, including any not placed on a page.
  const portable = await embedBackupAssets(snapshot, undefined, signal);
  signal.throwIfAborted();
  if (portable.data.assets.some((asset: { src?: string }) => !asset.src?.startsWith('data:image/')))
    throw new Error('No se pudieron copiar todas las imágenes de la plantilla. Vuelve a intentarlo.');
  return portable;
}
