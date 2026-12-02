import { aiSiteReferenceBytes, type AiPageDesign, type AiRecordDraft, type AiSiteImage, type AiSitePlan, type AiVisualBrief } from '../shared/aiGeneration';
import type { HelpContext, HelpReply, HelpScope, HelpTurn } from '../shared/assistant';
import type { SiteSkillRef } from '../shared/siteSkills';
import type { DesignContext, DesignProposal } from '../shared/aiDesign';
import { api } from './cloudClient';

export async function readAiReference(file?: Blob): Promise<string | undefined> {
  if (!file) return undefined;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('No se pudo leer la imagen.'));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });
}

export async function artworkReference(file: File | undefined, full: string | undefined,
  { referenceCrop, useReference }: Pick<AiVisualBrief, 'referenceCrop' | 'useReference'>) {
  if (!file || useReference === false) return undefined;
  if (!referenceCrop) return full;
  if (typeof createImageBitmap === 'undefined') return full;
  const image = await createImageBitmap(file).catch(() => undefined);
  if (!image) return full;
  try {
    const [left, top, right, bottom] = referenceCrop;
    const width = image.width * (right - left) / 100, height = image.height * (bottom - top) / 100;
    const scale = Math.min(1, 1536 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar el recorte de la referencia.');
    context.drawImage(image, image.width * left / 100, image.height * top / 100, width, height, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', .82));
    if (!blob || blob.size > aiSiteReferenceBytes) return full;
    return readAiReference(blob);
  } finally { image.close(); }
}

type Brief = { prompt: string; image?: string };
type SiteBrief = Brief & { skillRefs: SiteSkillRef[] };

function generate<T>(path: string, data: object, signal: AbortSignal) {
  signal.throwIfAborted();
  return api<T>(path, { method: 'POST', body: JSON.stringify(data), signal });
}

export const generateAiOutline = (workspaceId: string, brief: SiteBrief, signal: AbortSignal) =>
  generate<AiSitePlan>('/workspaces/' + encodeURIComponent(workspaceId) + '/ai/site-plan', brief, signal);

export function generateAiPage(workspaceId: string, brief: SiteBrief, plan: AiSitePlan, path: string, signal: AbortSignal) {
  return generate<AiPageDesign>('/workspaces/' + encodeURIComponent(workspaceId) + '/ai/site-page', { ...brief, plan, path }, signal);
}

export function generateAiRecord(siteId: string, collectionId: string, brief: Brief, signal: AbortSignal) {
  return generate<AiRecordDraft>('/sites/' + encodeURIComponent(siteId) + '/ai/cms-record', { ...brief, collectionId }, signal);
}

export function generateAiSiteImage(workspaceId: string, request: SiteBrief & { imageStyle?: string; aspect?: AiVisualBrief['aspect'] }, signal: AbortSignal) {
  return generate<AiSiteImage>('/workspaces/' + encodeURIComponent(workspaceId) + '/ai/site-image', request, signal);
}

export function askForma(scope: HelpScope, id: string, question: string, context: HelpContext, history: HelpTurn[],
  image: string | undefined, signal: AbortSignal) {
  return generate<HelpReply>('/' + scope + '/' + encodeURIComponent(id) + '/ai/help', { question, context, history, image }, signal);
}

export function proposeDesign(site: string, brief: Brief, context: DesignContext, history: HelpTurn[], signal: AbortSignal) {
  return generate<DesignProposal>('/sites/' + encodeURIComponent(site) + '/ai/design', { ...brief, context, history }, signal);
}

export function generateDesignImage(site: string, brief: Brief & { aspect?: AiVisualBrief['aspect'] }, signal: AbortSignal) {
  return generate<AiSiteImage>('/sites/' + encodeURIComponent(site) + '/ai/design-image', brief, signal);
}
