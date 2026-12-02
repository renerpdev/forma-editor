import type { Editor } from 'grapesjs';
import { cmsProps, customAttributesKey, readCustomAttributes, type CmsFieldTarget, type CmsProperty } from '../shared/elementBindings';
import { htmlAttributeContext, inputTypeKeyword, supportsHtmlAttribute, type HtmlAttributeContext } from '../shared/htmlElementProperties';
import { customAttributeName, customElementType, editableCustomAttribute, validCustomTag, youtubeId, youtubeType } from './customElements';
import { cleanAttributes, safeUrl } from './htmlAttributes';

type ReadValue = (property: CmsFieldTarget, key: string) => string | undefined;
interface Projection { attributes: Map<string, string | null>; heading: boolean }
const canvasProjections = new WeakMap<HTMLElement, Map<HTMLElement, Projection>>();
const settings = cmsProps.filter(key => !['text','src','alt','href'].includes(key));
export const bindingSelector = [...cmsProps.map(key => '[data-forma-bind-'+key+']'),'['+customAttributesKey+']'].join(',');
const headingLevel = /^(?:h)?([1-6])$/i;

function attributeValue(tag: string, property: CmsProperty, value: string, context: HtmlAttributeContext): [string, string | null] | undefined {
  if (!supportsHtmlAttribute(tag,property,context)) return;
  switch (property) {
    case 'id': return ['id',value.trim().replace(/\s+/g,'-') || null];
    case 'visibility': return ['hidden',value === 'true' ? null : ''];
    case 'checked': case 'required': case 'controls': case 'muted': case 'loop': case 'autoplay':
      return [property,value === 'true' ? '' : null];
    case 'target': return tag === 'a' && ['_blank','_self'].includes(value) ? ['target',value] : undefined;
    case 'type': {
      const keyword = value.toLowerCase();
      const allowed = tag === 'input' ? inputTypeKeyword(keyword) : tag === 'button' && ['submit','reset','button'].includes(keyword);
      return allowed ? ['type',keyword] : undefined;
    }
    case 'method': return tag === 'form' && ['get','post','dialog'].includes(value.toLowerCase()) ? ['method',value.toLowerCase()] : undefined;
    case 'data-youtube-url': return youtubeId(value) ? [property,value] : undefined;
    case 'data-map-lat': case 'data-map-lng': case 'data-map-zoom': {
      const number = Number(value.trim().replace(',','.'));
      const valid = value.trim() && Number.isFinite(number) && (property === 'data-map-zoom'
        ? Number.isInteger(number) && number >= 0 && number <= 22 : Math.abs(number) <= (property === 'data-map-lat' ? 90 : 180));
      return valid ? [property,String(number)] : undefined;
    }
    case 'action': return tag === 'form' ? [property,safeUrl(value) || null] : undefined;
    case 'poster': case 'video-src': return tag === 'video'
      ? [property === 'video-src' ? 'src' : property,safeUrl(value,true) || null] : undefined;
    default: return [property,value];
  }
}

function setAttribute(node: HTMLElement, name: string, value: string | null) {
  if (node.getAttribute(name) === value) return;
  if (value === null) node.removeAttribute(name);
  else node.setAttribute(name,value);
}

function setHeading(node: HTMLElement, tag: string, editor?: Editor) {
  if (node.localName === tag) return node;
  const view = editor?.Utils.helpers.getComponentView(node);
  if (editor && !view) return node;
  const next = node.ownerDocument.createElement(tag);
  for (const attr of node.attributes) next.setAttribute(attr.name,attr.value);
  next.append(...node.childNodes);
  node.replaceWith(next);
  if (view) {
    // Keep GrapesJS selection, events and child models attached to the rendered heading.
    view.setElement(next);
    view._setData();
  }
  return next;
}

export function startSettingsProjection(root: HTMLElement, editor?: Editor) {
  const previous = editor ? canvasProjections.get(root) : undefined;
  const current = new Map<HTMLElement, Projection>();
  if (editor) canvasProjections.set(root,current);
  return {
    previousNodes: previous?.keys() ?? [],
    apply(node: HTMLElement, read: ReadValue, cssIds: Set<string>) {
      const old = previous?.get(node);
      const encoded = node.getAttribute(customAttributesKey);
      if (!old && !encoded && !settings.some(key => node.hasAttribute('data-forma-bind-'+key))) return node;
      const model = editor?.Utils.helpers.getComponentModel(node);
      const modelAttributes = model?.getAttributes();
      const literal = (key: string): string | null => {
        if (old?.attributes.has(key)) {
          if (!modelAttributes) return old.attributes.get(key) ?? null;
          const value = modelAttributes[key] ?? (key === 'id' ? model?.getId() ?? null : null);
          return value === null || value === false ? null : String(value);
        }
        return node.getAttribute(key);
      };
      const applied = new Map<string, string | null>();
      const authoredTag = model?.get('tagName')?.toLowerCase() || node.localName;
      const html = node.namespaceURI === 'http://www.w3.org/1999/xhtml';
      const youtube = node.hasAttribute('data-forma-youtube') || model?.is(youtubeType);
      const custom = node.hasAttribute('data-forma-custom-element') || model?.is(customElementType);
      const kind = custom ? 'custom-element' : youtube ? 'youtube' : authoredTag;
      let tag = authoredTag;
      const context = htmlAttributeContext(node,literal('type'),literal('name'));
      function applySetting(property: CmsProperty) {
        const key = node.getAttribute('data-forma-bind-'+property);
        if (!key || (property === 'data-form-name' && authoredTag !== 'form') ||
            (property === 'data-youtube-url' && !youtube) ||
            (property.startsWith('data-map-') && node.getAttribute('data-widget') !== 'google-map')) return;
        const value = read(property,key);
        if (value === undefined) return;
        if (property === 'heading') {
          const level = headingLevel.exec(value.trim());
          if (level && /^h[1-6]$/.test(authoredTag)) tag = 'h'+level[1];
        } else {
          const attr = attributeValue(authoredTag,property,value,context);
          if (attr) applied.set(...attr);
        }
      }
      const customRows = readCustomAttributes(encoded).flatMap(row => {
        const name = ((row.nameField && read('attribute-name',row.nameField)) ?? row.name).trim().toLowerCase();
        const allowed = row.nameField ? editableCustomAttribute(name,kind) : customAttributeName(name);
        const metadata = name.startsWith('data-') || name.startsWith('aria-');
        if (!allowed || (!metadata && authoredTag !== 'body' && !validCustomTag(authoredTag)) || literal(name) !== null) return [];
        const value = (row.valueField && read('attribute-value',row.valueField)) ?? row.value;
        return [{ name, value }];
      });
      function applyCustom({ name, value }: { name: string; value: string }) {
        if (applied.has(name) || (html && !supportsHtmlAttribute(authoredTag,name,context))) return;
        const cleaned = cleanAttributes({ [name]: value });
        if (Object.hasOwn(cleaned,name)) applied.set(name,cleaned[name]);
      }
      // A record can choose the input state through either binding interface.
      // Resolve that state before validating dependent settings or custom rows.
      const isFieldIdentity = (name: string) => name === 'type' || name === 'name';
      applySetting('type');
      applySetting('name');
      for (const row of customRows) if (isFieldIdentity(row.name)) applyCustom(row);
      context.type = applied.get('type') ?? context.type;
      context.fieldName = applied.get('name') ?? context.fieldName;
      for (const property of settings) if (!isFieldIdentity(property)) applySetting(property);
      for (const row of customRows) if (!isFieldIdentity(row.name)) applyCustom(row);
      const originalId = literal('id');
      if (originalId && applied.has('id') && applied.get('id') !== originalId) {
        cssIds.add(originalId);
        applied.set('data-cms-bound-id',originalId);
      }
      if (tag !== node.localName && (old?.heading || /^h[1-6]$/.test(tag))) node = setHeading(node,tag,editor);
      if (editor && (applied.size || tag !== authoredTag)) {
        const attributes = new Map([...applied.keys()].map(key => [key,literal(key)]));
        current.set(node,{attributes,heading:tag !== authoredTag});
      }
      for (const key of old?.attributes.keys() ?? []) if (!applied.has(key)) setAttribute(node,key,literal(key));
      for (const [key,value] of applied) setAttribute(node,key,value);
      return node;
    },
  };
}

// Preserve authored ID rules when a record supplies a different HTML ID.
const selectorToken = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[(?:\\.|[^\]\\])*\]|#((?:\\(?:[0-9a-f]{1,6}\s?|.)|[\w\u0080-\uffff-])+)/gi;
export function cmsIdSelector(selector: string, escapedIds: Set<string>) {
  return selector.replace(selectorToken,(part,key: string | undefined) => key && escapedIds.has(key)
    ? `:is(${part},[data-cms-id="${key}"],[data-cms-bound-id="${key}"])` : part);
}

const canvasSelectors = new WeakMap<CSSStyleRule, { original: string; applied: string }>();
const styledDocuments = new WeakSet<Document>();
export function projectCanvasIdStyles(doc: Document, ids: Set<string>) {
  if (ids.size) styledDocuments.add(doc);
  else if (!styledDocuments.delete(doc)) return;
  const escaped = new Set([...ids].map(id => CSS.escape(id)));
  function visit(rules: CSSRuleList) {
    for (const rule of rules) {
      if ('selectorText' in rule && typeof rule.selectorText === 'string') {
        const style = rule as CSSStyleRule, last = canvasSelectors.get(style);
        const original = last?.applied === style.selectorText ? last.original : style.selectorText;
        const applied = cmsIdSelector(original,escaped);
        if (style.selectorText !== applied) {
          style.selectorText = applied;
          canvasSelectors.set(style,{original,applied:style.selectorText});
        }
      }
      if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules);
    }
  }
  for (const sheet of doc.styleSheets) {
    if (!sheet.href) visit(sheet.cssRules);
  }
}
