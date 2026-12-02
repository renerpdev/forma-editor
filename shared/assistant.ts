import { aiObject, aiText } from './aiGeneration';
import { elementCatalog, type LibraryElementId } from './elementCatalog';

export const assistantQuestionLimit = 1600;
export const assistantAnswerLimit = 3200;
export const assistantHistoryLimit = 4;
export const formaGuideUrl = 'https://github.com/renerpdev/forma-editor/tree/main#readme';

export const helpSurfaces = {
  design: 'Diseño', cms: 'CMS', review: 'Comentarios', 'page-settings': 'Ajustes de página', settings: 'Ajustes del sitio',
  sites: 'Sitios', workspaces: 'Espacios', workspace: 'Ajustes del espacio', team: 'Mi equipo',
  account: 'Ajustes de cuenta', 'new-ai-site': 'Crear sitio con IA',
} as const;
export const helpSettingsSections = {
  general: 'General', members: 'Acceso al sitio', publication: 'Publicación', seo: 'SEO', integrations: 'Integraciones',
  forms: 'Formularios', fonts: 'Fuentes', backups: 'Respaldos',
} as const;
export const helpInspectorTabs = { style: 'Estilos', settings: 'Ajustes', interactions: 'Interacciones' } as const;
export type HelpScope = 'sites' | 'workspaces';
export type HelpElement = LibraryElementId | 'shared-component' | 'body';
export interface HelpContext {
  surface: keyof typeof helpSurfaces;
  element?: HelpElement;
  tab?: keyof typeof helpInspectorTabs;
  section?: keyof typeof helpSettingsSections;
}
export interface HelpTurn { question: string; answer: string }
export interface HelpReply { answer: string; source: 'ai' | 'guide' }
export const helpElements = elementCatalog.flatMap(group => group.options.map(option => ({ ...option, group: group.name })));
const elementLabels = new Map<HelpElement, string>(helpElements.map(element => [element.id, element.label]));
elementLabels.set('body', 'Cuerpo');
elementLabels.set('shared-component', 'Componente compartido');
export const helpElementLabel = (id: HelpElement) => elementLabels.get(id)!;

function isElement(value: unknown): value is HelpElement {
  return typeof value === 'string' && elementLabels.has(value as HelpElement);
}

const tagElements: Record<string, HelpElement> = {
  a: 'link', img: 'image', p: 'paragraph', span: 'text', blockquote: 'quote', hr: 'divider', pre: 'code-block',
  code: 'code-block', ul: 'list', li: 'list-item', nav: 'navbar', 'collection-item': 'collection',
  instance: 'shared-component', wrapper: 'body',
};

// Pass only the known component type to the assistant. Custom names, URLs, classes and content stay in the editor.
export function assistantElement(node?: { kind: string; attrs: Record<string, string>; classes: string[] }): HelpElement | undefined {
  if (!node) return;
  const { kind, attrs, classes } = node;
  if (kind === 'instance') return 'shared-component';
  const widget = attrs['data-widget'] ?? attrs['data-disclosure'];
  if (isElement(widget)) return widget;
  if (kind === 'div' && classes.includes('forma-grid')) return 'grid';
  if (/^h[1-6]$/.test(kind)) return 'heading';
  if (kind === 'input' && (attrs.type === 'checkbox' || attrs.type === 'radio')) return attrs.type;
  if ((kind === 'input' || kind === 'button') && attrs.type === 'submit') return 'submit';
  if (Object.hasOwn(tagElements, kind)) return tagElements[kind];
  return isElement(kind) ? kind : undefined;
}

function keyOf<T extends object>(source: T, key: unknown): key is Extract<keyof T, string> {
  return typeof key === 'string' && Object.hasOwn(source, key);
}

const siteSurfaces = new Set<HelpContext['surface']>(['design', 'cms', 'review', 'page-settings', 'settings']);
export function readHelpContext(value: unknown, scope: HelpScope): HelpContext | null {
  const context = aiObject(value);
  if (!context || !keyOf(helpSurfaces, context.surface) || siteSurfaces.has(context.surface) !== (scope === 'sites')) return null;
  const { surface, element, tab, section } = context;
  if (element !== undefined && (surface !== 'design' || !isElement(element))) return null;
  if (tab !== undefined && (surface !== 'design' || !keyOf(helpInspectorTabs, tab))) return null;
  if (section !== undefined && (surface !== 'settings' || !keyOf(helpSettingsSections, section))) return null;
  return { surface, ...(element && { element }), ...(tab && { tab }), ...(section && { section }) };
}

export function readHelpHistory(value: unknown): HelpTurn[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > assistantHistoryLimit) return null;
  const turns: HelpTurn[] = [];
  for (const item of value) {
    const turn = aiObject(item);
    const question = aiText(turn?.question, assistantQuestionLimit), answer = aiText(turn?.answer, assistantAnswerLimit);
    if (!question || !answer) return null;
    turns.push({ question, answer });
  }
  return turns;
}
