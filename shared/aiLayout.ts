// A composition arranges editable content slots. Provider output never supplies markup, selectors, assets or executable code.
export const layoutParts = ['group', 'intro', 'heading', 'body', 'action', 'image', 'items', 'repeat', 'slider', 'text', 'link', 'form', 'brand', 'nav'] as const;
export type LayoutPart = typeof layoutParts[number];
export const layoutContainers = ['div', 'nav', 'article', 'aside', 'figure', 'figcaption', 'blockquote', 'ol', 'ul', 'li', 'details', 'summary'] as const;
export type LayoutContainer = typeof layoutContainers[number];
export const layoutItemLimit = 8;
export interface SiteFormField {
  type: 'text' | 'email' | 'textarea';
  name: string;
  label: string;
  required?: boolean;
}
interface LayoutForm {
  name: string;
  fields: SiteFormField[];
  submitLabel: string;
}
export interface SliderLabels {
  name: string;
  previous: string;
  next: string;
}
export interface AiLayout {
  part: LayoutPart;
  tag?: LayoutContainer;
  text?: string;
  to?: string;
  item?: number;
  form?: LayoutForm;
  slider?: SliderLabels;
  hover?: 'lift';
  style?: Record<string, string>;
  mobile?: Record<string, string>;
  children?: AiLayout[];
}

export const layoutProperties = (
  'display position inset top right bottom left z-index isolation overflow overflow-x overflow-y box-sizing ' +
  'width min-width max-width height min-height max-height aspect-ratio object-fit object-position box-decoration-break ' +
  'margin margin-inline margin-block margin-top margin-right margin-bottom margin-left ' +
  'padding padding-inline padding-block padding-top padding-right padding-bottom padding-left ' +
  'gap row-gap column-gap flex flex-direction flex-wrap flex-grow flex-shrink flex-basis order ' +
  'grid-template-columns grid-template-rows grid-column grid-row grid-area grid-auto-flow grid-auto-rows ' +
  'align-items align-self align-content justify-content justify-items justify-self place-items place-self ' +
  'background background-color background-image background-size background-position background-repeat color border border-inline border-block border-top border-right border-bottom border-left ' +
  'border-radius border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius ' +
  'border-color border-width border-style box-shadow opacity transform transform-origin perspective transform-style backface-visibility ' +
  'font-family font-size font-weight font-style letter-spacing line-height text-align text-transform text-decoration text-decoration-color text-decoration-thickness text-underline-offset text-wrap text-shadow ' +
  'list-style list-style-type vertical-align'
).split(' ');
const properties = new Set(layoutProperties);
const functions = new Set(('calc clamp min max minmax repeat fit-content rgb rgba hsl hsla linear-gradient radial-gradient ' +
  'repeating-linear-gradient repeating-radial-gradient translate translateX translateY translateZ translate3d ' +
  'rotate rotateX rotateY rotateZ rotate3d scale scaleX scaleY scaleZ scale3d perspective var').split(' '));
const tokens = new Set('surface text muted band line accent accent-text button-text heading-font body-font'.split(' '));
const themeReference = /var\(\s*--forma-v-(?:ai-)?([a-z-]+)\s*\)/g;
const siteVariableReference = /var\(\s*--forma-v-([\w-]+)\s*\)/g;

export function resolveLayoutStyle(style: Record<string, string>) {
  return Object.fromEntries(Object.entries(style).map(([property, value]) =>
    [property, value.replace(themeReference, (_, role: string) => 'var(--forma-v-ai-' + role + ')')]));
}
const sectionParts = new Set<LayoutPart>(['group', 'intro', 'heading', 'body', 'action', 'image', 'items', 'repeat', 'slider', 'text', 'link', 'form']);
const itemParts = new Set<LayoutPart>(['group', 'heading', 'body', 'image', 'text', 'link']);
const shellParts = new Set<LayoutPart>(['group', 'brand', 'nav', 'text', 'link']);
const fields = new Set(['part', 'tag', 'text', 'to', 'item', 'form', 'slider', 'hover', 'style', 'mobile', 'children']);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
type CleanText = (text: unknown, limit: number) => string | null;
// Named controls must leave the form's DOM methods and the receiver's reserved fields available.
const reservedFieldNames = new Set(('action method enctype encoding target submit reset elements length append id attributes children style dataset ' +
  'constructor prototype captchatoken cf-turnstile-response g-recaptcha-response').split(' '));

function readForm(input: unknown, clean: CleanText): LayoutForm | null {
  if (!record(input) || Object.keys(input).some(key => !['name', 'fields', 'submitLabel'].includes(key)) ||
    !Array.isArray(input.fields) || !input.fields.length || input.fields.length > 8) return null;
  const name = clean(input.name, 120), submitLabel = clean(input.submitLabel, 80);
  if (!name || /[\r\n\t]/.test(name) || !submitLabel) return null;
  const fields: SiteFormField[] = [], names = new Set<string>();
  for (const field of input.fields) {
    if (!record(field) || Object.keys(field).some(key => !['type', 'name', 'label', 'required'].includes(key))) return null;
    const { type, name, required } = field, label = clean(field.label, 120);
    if ((type !== 'text' && type !== 'email' && type !== 'textarea') || !label ||
      typeof name !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(name) || reservedFieldNames.has(name) || names.has(name) ||
      (required !== undefined && typeof required !== 'boolean')) return null;
    names.add(name);
    fields.push({ type, name, label, ...(required !== undefined && { required }) });
  }
  return { name, fields, submitLabel };
}

function readSliderLabels(input: unknown, clean: CleanText): SliderLabels | null {
  if (!record(input) || Object.keys(input).some(key => !['name', 'previous', 'next'].includes(key))) return null;
  const name = clean(input.name, 120), previous = clean(input.previous, 60), next = clean(input.next, 60);
  return name && previous && next && previous !== next ? { name, previous, next } : null;
}

export const repeatsItems = (part: LayoutPart) => part === 'repeat' || part === 'slider';

export function safeAiStyleValue(value: string, property: string, variables?: ReadonlySet<string>) {
  const reference = variables ? siteVariableReference : themeReference;
  const style = property === 'font-family' ? value.replace(/(["'])[-\p{L}\w ]+\1/gu, 'font') : value;
  const withoutReferences = style.replace(reference, (match, id: string) => (variables ?? tokens).has(id) ? '' : match);
  return /^[a-zA-Z\d#%., ()+*/-]*$/.test(style) && !style.includes('/*') && !withoutReferences.includes('--') &&
    Array.from(withoutReferences.matchAll(/([\w-]+)\s*\(/g), match => match[1]).every(name => name !== 'var' && functions.has(name)) &&
    Array.from(style.matchAll(/\brepeat\(\s*(\d+)/gi), match => Number(match[1])).every(count => count <= 32);
}

function readStyle(input: unknown, issue: (problem: string) => void, variables?: ReadonlySet<string>): AiLayout['style'] | null {
  if (input === undefined) return undefined;
  if (!record(input) || Object.keys(input).length > 32) return null;
  const style: Record<string, string> = {};
  for (const [key, raw] of Object.entries(input)) {
    const property = key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
    const value = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw;
    const maxLength = property === 'background' || property === 'background-image' ? 512 : 180;
    if (!properties.has(property) || typeof value !== 'string' || !value.trim() || value.length > maxLength ||
      !safeAiStyleValue(value, property, variables) ||
      (property === 'position' && !['relative', 'absolute', 'static', 'sticky'].includes(value))) {
      issue('Unsupported property or value for ' + property.slice(0, 50) + '. Use the provided CSS property, function and token list.');
      return null;
    }
    style[property] = value.trim();
  }
  return style;
}

export function readAiLayout(input: unknown, scope: 'section' | 'shell', clean: CleanText,
  issue: (problem: string) => void = () => {}, variables?: ReadonlySet<string>): AiLayout | null {
  let count = 0;
  function visit(input: unknown, allowed: Set<LayoutPart>, depth: number): AiLayout | null {
    if (!record(input) || ++count > 64 || depth > 7 || !allowed.has(input.part as LayoutPart) ||
      Object.keys(input).some(key => !fields.has(key))) return null;
    const part = input.part as LayoutPart;
    if (input.hover !== undefined && (input.hover !== 'lift' || scope !== 'section' || depth === 0 || part !== 'group')) return null;
    if (input.slider !== undefined && part !== 'slider') return null;
    const slider = part === 'slider' ? readSliderLabels(input.slider, clean) : undefined;
    if (slider === null) {
      issue('Use slider with a name and distinct previous and next button labels in the site language.');
      return null;
    }
    if (input.form !== undefined && part !== 'form') return null;
    const form = part === 'form' ? readForm(input.form, clean) : undefined;
    if (form === null) {
      issue('Use a named form with a submitLabel and one to eight labeled text, email or textarea fields with unique lowercase field names.');
      return null;
    }
    if (input.item !== undefined && (allowed !== sectionParts || !['image', 'heading', 'body'].includes(part) ||
      typeof input.item !== 'number' || !Number.isInteger(input.item) || input.item < 1 || input.item > layoutItemLimit)) return null;
    const container = part === 'group' || part === 'repeat';
    if ((input.tag !== undefined && (!container || !layoutContainers.includes(input.tag as LayoutContainer))) ||
      (input.text !== undefined && part !== 'text' && part !== 'link') || (input.to !== undefined && part !== 'link')) return null;
    const text = part === 'text' || part === 'link' ? clean(input.text, part === 'link' ? 80 : 450) : undefined;
    if ((part === 'text' || part === 'link') && !text) return null;
    if (part === 'link' && (typeof input.to !== 'string' || input.to.length > 100 ||
      !/^(?:#[1-9]\d?|\/|\/[a-z0-9]+(?:-[a-z0-9]+)*\/)$/.test(input.to))) return null;
    const style = readStyle(input.style, issue, variables), mobile = readStyle(input.mobile, issue, variables);
    if (style === null || mobile === null) return null;
    const layout: AiLayout = { part, ...(typeof input.tag === 'string' && { tag: input.tag as LayoutContainer }), ...(text && { text }),
      ...(part === 'link' && { to: input.to as string }), ...(input.item !== undefined && { item: input.item as number }),
      ...(form && { form }), ...(slider && { slider }), ...(input.hover === 'lift' && { hover: 'lift' }),
      ...(style && { style }), ...(mobile && { mobile }) };
    if (container || part === 'slider') {
      const children = input.children ?? [];
      if (!Array.isArray(children) || children.length > 24 || (repeatsItems(part) && children.length !== 1) ||
        (!children.length && (part !== 'group' || !style || !Object.keys(style).length))) return null;
      layout.children = [];
      for (const raw of children) {
        const child = visit(raw, repeatsItems(part) ? itemParts : allowed, depth + 1);
        if (!child) return null;
        layout.children.push(child);
      }
    } else if (input.children !== undefined) return null;
    return layout;
  }
  const root = visit(input, scope === 'section' ? sectionParts : shellParts, 0);
  return root?.part === 'group' ? root : null;
}

export function layoutNodes(root: AiLayout, insideRepeat = false): AiLayout[] {
  return [root, ...((insideRepeat || !repeatsItems(root.part)) && root.children ? root.children.flatMap(child => layoutNodes(child, insideRepeat)) : [])];
}

export function sliderContentIssue(layout: AiLayout, items: readonly { heading: string; body: string; visual?: unknown }[]) {
  for (const slider of layoutNodes(layout).filter(node => node.part === 'slider')) {
    if (items.length < 2) return 'Give a carousel at least two different content items.';
    const parts = new Set(layoutNodes(slider.children![0]).map(node => node.part));
    if (items.some(item => !(parts.has('heading') && item.heading) && !(parts.has('body') && item.body) && !(parts.has('image') && item.visual)))
      return 'The carousel template must display authored heading, body or image content from every item.';
  }
}
