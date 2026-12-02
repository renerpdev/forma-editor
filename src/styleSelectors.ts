import type { Component, CssRule, Editor } from 'grapesjs';
import { list } from 'postcss';
import { listType } from './collectionList';

type SimpleSelector = { type: 'class' | 'id' | 'tag'; name: string };
interface RuleContext { selectors: string[]; conditions: string[] }

export interface SiteSelector {
  key: string;
  css: string;
  label: string;
  simple?: SimpleSelector;
  parent?: string;
  rules: { rule: CssRule; conditions: string[] }[];
}

export interface SelectorUse { pageId: string; pageName: string; node: Component }

// Ampersands in attribute values and escaped identifiers are literal characters.
const nestingTokens = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\\[\s\S]|&/g;
function resolveNesting(parent: string, child: string) {
  let hasParent = false;
  const expanded = child.replace(nestingTokens, token => {
    if (token !== '&') return token;
    hasParent = true;
    return parent;
  });
  return hasParent ? expanded : parent + ' ' + child;
}

function ruleContext(rule: CssRule, cache: Map<CssRule, RuleContext>): RuleContext {
  const cached = cache.get(rule);
  if (cached) return cached;
  const key = rule.nestedStyleKey;
  const atRule = rule.getAtRule();
  let context: RuleContext;
  if (rule.get('shallow') || rule.get('singleAtRule') || rule.get('formaVariantRule') || /keyframes$/i.test(rule.get('atRuleType') ?? '')) {
    context = { selectors: [], conditions: [] };
  } else if (rule.parentRule && key) {
    const parent = ruleContext(rule.parentRule, cache);
    if (!parent.selectors.length) return parent;
    if (key.startsWith('@')) context = { selectors: parent.selectors, conditions: [...parent.conditions, key] };
    else {
      const base = parent.selectors.length === 1 ? parent.selectors[0] : ':is(' + parent.selectors.join(', ') + ')';
      context = { selectors: list.comma(key).map(child => resolveNesting(base, child)), conditions: parent.conditions };
    }
  } else {
    context = { selectors: list.comma(rule.selectorsToString()).filter(Boolean), conditions: atRule ? [atRule] : [] };
  }
  cache.set(rule, context);
  return context;
}

function simpleSelector(css: string): SimpleSelector | undefined {
  if (/^[.#][\w-]+$/u.test(css)) return { type: css[0] === '.' ? 'class' : 'id', name: css.slice(1) };
  if (/^[a-z][\w-]*$/i.test(css)) return { type: 'tag', name: css.toLowerCase() };
}

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const rank = (entry: SiteSelector) => entry.css.startsWith('.') ? 0 : entry.css.startsWith('#') ? 1 : 2;

export function siteStyleSelectors(editor: Editor): SiteSelector[] {
  const entries = new Map<string, SiteSelector>();
  function ensure(css: string) {
    let entry = entries.get(css);
    if (!entry) {
      entry = { key: 'css:' + css, css, label: css, simple: simpleSelector(css), rules: [] };
      entries.set(css, entry);
    }
    return entry;
  }
  // A class may already belong to components before its first CSS declaration.
  for (const selector of editor.Selectors.getAll().models) {
    if (selector.get('private') || !(selector.isClass() || selector.isId())) continue;
    const entry = ensure(selector.getFullName({ escape: CSS.escape }));
    entry.key = selector.cid;
    entry.label = selector.getLabel();
    entry.simple = { type: selector.isClass() ? 'class' : 'id', name: selector.getName() };
  }
  const contexts = new Map<CssRule, RuleContext>();
  for (const rule of editor.Css.getAll().models) {
    const { selectors, conditions } = ruleContext(rule, contexts);
    for (const css of new Set(selectors)) ensure(css).rules.push({ rule, conditions });
  }
  for (const entry of entries.values()) {
    const base = entry.css.match(/^([.#][\w-]+)(?=[.#:\[])/)?.[1];
    if (base && entries.has(base)) entry.parent = base;
  }
  return [...entries.values()].sort((a, b) => rank(a) - rank(b)
    || collator.compare(a.parent ?? a.css, b.parent ?? b.css)
    || Number(!!a.parent) - Number(!!b.parent) || collator.compare(a.css, b.css));
}

export function selectorUses(editor: Editor, simple: SimpleSelector): SelectorUse[] {
  const uses: SelectorUse[] = [];
  for (const page of editor.Pages.getAll()) {
    const wrapper = page.getMainComponent();
    const pageId = page.getId();
    const pageName = wrapper.get('formaPage')?.name ?? page.getName() ?? 'Página';
    function visit(node: Component) {
      if (node.is('textnode') || node.is('data-variable')) return;
      const matches = simple.type === 'class' ? node.getClasses().includes(simple.name)
        : simple.type === 'id' ? node.getId() === simple.name : node.get('tagName')?.toLowerCase() === simple.name;
      if (matches && node.get('selectable') !== false) uses.push({ pageId, pageName, node });
      const children = node.components().models;
      for (const child of node.is(listType) ? children.slice(0, 1) : children) visit(child);
    }
    visit(wrapper);
  }
  return uses;
}
