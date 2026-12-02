import {
  aiBriefLimit, aiComposedVisualLimit, aiDirectionOptions, aiImageStyleLimit, aiObject, aiPageLimit, aiPageTitleIndex, aiPageVisuals, aiSectionKind,
  aiSectionLimit, aiSectionNameLimit, aiSectionPurposeLimit, aiText, aiThemes,
  aiVisualsPerPage, cleanAiCopy, readAiPage, readAiPlan, type AiPageDesign, type AiPageOutline, type AiSectionKind, type AiSitePlan,
} from '../shared/aiGeneration';
import { layoutContainers, layoutItemLimit, layoutNodes, layoutProperties, readAiLayout, repeatsItems, sliderContentIssue, type AiLayout } from '../shared/aiLayout';

const layoutLanguage = [
  'A layout is a JSON tree. Its root is {"part":"group","children":[...]}. A group may have a semantic tag from ' + layoutContainers.join(', ') + '.',
  'Each node may have style (desktop) and mobile (767px and below), objects of individual CSS declarations. ' +
  'Supported property names: ' + layoutProperties.join(', ') + '. Values are CSS strings. Use lengths, grid/flex, hex colors, clamp/min/max, minmax/repeat, ' +
  'linear and radial gradients (including repeating variants), rgba and simple transforms. Use var(--forma-v-surface), var(--forma-v-text), var(--forma-v-accent), var(--forma-v-band), ' +
  'var(--forma-v-button-text), var(--forma-v-heading-font) and var(--forma-v-body-font) for recurring theme roles. Additional sampled colors can be hex. ' +
  'No CSS selectors, URLs, external fonts, scripts, arbitrary attributes or embedded markup. Keep trees concise. Use normal flow and responsive fallback styles.',
  'Literal supplementary labels use {"part":"text","text":"..."}. A link is {"part":"link","text":"...","to":"/approved-page/"} or to "#2" for the second section of this page (1-based).',
].join(' ');

export const sectionCatalog = {
  hero: 'The opening. Compose its type, imagery, and actions to match the brief.',
  content: 'A flexible section for narrative, quotations, service details or other content.',
  features: 'A set of offerings, characteristics or benefits. Choose their arrangement for this page.',
  gallery: 'A series of images, with optional visible captions. Give each image a distinct job.',
  spotlight: 'One featured subject in depth, with a single image, a collage or a text-led composition.',
  process: 'A visitor-facing sequence. Each item explains a concrete step in order.',
  stats: 'A strip of supplied, verifiable figures or specific highlights.',
  faq: 'Genuine visitor questions with practical answers.',
  contact: 'How to take the next step, using only contact details given in the brief.',
  cta: 'One focused invitation leading to a meaningful destination.',
} satisfies Record<AiSectionKind, string>;

const imageLimitInstructions = 'An explicit restriction on the number of images can be reported in a private top-level imageLimit ' +
  '{count, evidence}. Use 0 for a request for no imagery. Quote the restriction verbatim from the original brief. ' +
  'Omit this field when the author did not request a lower limit. Never treat a text-only cover as a ban on body photography.';

export const planInstructions = [
  'Plan the information architecture before styling the site. Read the entire brief in its own language, including later corrections. ' +
  'Determine what the author wants to deliver. A short brief, a single product, a campaign goal or one audience does not imply a one-page website. ' +
  'A landing page mentioned as a reference, explicitly rejected, or requested as one destination in a larger site does not make the whole site single-page.',
  'Return a private top-level scope decision independent of the pages you propose. ' +
  'Use {"kind":"multi-page"} by default and give the site 3 to ' + aiPageLimit + ' meaningful destinations. ' +
  'Use {"kind":"compact","reason":"..."} and exactly two destinations only if the author specifies two pages or the actual visitor journey warrants precisely two. ' +
  'Explain concretely why these two destinations cover that audience and task in at most 300 characters. ' +
  'Use {"kind":"single-page","evidence":"..."} and exactly one page when the author explicitly requests a landing page, one-pager or equivalent for the whole deliverable. ' +
  'Copy the complete sentence or line that asks for it from the original brief, in its original language, including negations and qualifications. ' +
  'For a format request in another language or phrased indirectly, also include scope.translation: the faithful, literal English translation of the whole decisive sentence. ' +
  'Preserve what is being requested, negated or described as part of a larger site. Never turn a generic request for a site into a request for one page in translation. ' +
  'A direct request to recreate the attached page also qualifies when the image shows a complete single-page design. A photo, a style reference or an explicit multi-page request does not. ' +
  'If instructions conflict, follow the final applicable request about the whole site. Do not derive the scope from a selected design skill.',
  'Give every destination a distinct visitor question or task. Name pages and write each purpose in the language of the site. ' +
  'Use the home page to orient visitors and lead into relevant inner pages. Give each inner page its own content and composition. ' +
  'Choose destinations from the actual subject and audience. Never pad the plan with interchangeable pages or repeat the same section sequence throughout by default. ' +
  'On a requested landing, develop the whole journey through sections within the page. Do not add a route for each section.',
  'Derive the sections independently for each page. First honor the author’s explicit inclusions, exclusions, sequence and changes. ' +
  'For the remaining decisions, follow the structure visible in a supplied page design, or choose the sequence that fits the visitor’s task. ' +
  'Keep distinct requested sections separate, including repeated roles. A page may open directly on any material and end wherever the brief calls for. ' +
  'Name every section in the site language, using the author’s own wording when given. Include a concise purpose specifying its actual content ' +
  'and any requested placement, item counts, relationships, or interaction to preserve on that page. Any section can carry art or contain a native form. ' +
  'Allow at most ' + aiComposedVisualLimit + ' individual images per page, including the cover. For entirely text-based requests, use a text cover and text sections. ' +
  imageLimitInstructions,
  'Write JSON with name (up to 160 characters), summary (up to 700), language (BCP 47), theme, direction, scope and pages. ' +
  'Choose spacing, typography and motion from ' + JSON.stringify(aiDirectionOptions) + '. Set heroLayout when there is a cover and featureLayout when relevant. ' +
  'Optionally include palette with surface, text and accent as six-digit #RRGGBB colors. ' +
  'Whenever the site uses images, include imageStyle: a reusable photographic or illustration direction in the site language, up to ' + aiImageStyleLimit + ' characters. ' +
  'Choose a theme from ' + aiThemes.join(', ') + '. Each page has name (up to 100), purpose (up to 240), path and sections. ' +
  'Return each section as {name, purpose, kind?}, with name up to ' + aiSectionNameLimit + ' and purpose up to ' + aiSectionPurposeLimit + ' characters. ' +
  'get_section_catalog offers optional semantic hints for kind. Omit kind whenever no hint is useful. Compose every layout from native parts. ' +
  'Home is first at "/". Other pages use unique ASCII kebab-case paths like "/work/". ' +
  'Use one to ' + aiSectionLimit + ' sections per page, in reading order. Describe header and footer separately in shell.',
  'Also return designNotes (up to 1600 characters in the site language) and shell:{header,footer}. ' +
  'If there is an attached design screenshot, visually read it from top to bottom. Capture the section sequence, focal point and side of the copy, image treatment, color bands, ' +
  'spacing, proportions, repeated motifs and navigation/footer hierarchy. Treat a photo or moodboard as art direction, not a page wireframe. ' +
  'With a text brief alone choose a composition that expresses its own priorities. Specific author directions and subsequent edits override the reference. ' +
  'Translate these observations into the actual shell and later page layouts. In shell.header and shell.footer, group the brand, navigation and any supplied footer content as they appear. ' +
  'Use parts group, brand (site name/home link), nav (automatic destination links), text and link only. For custom navigation labels use a group tagged nav with link children. ' +
  'Design the desktop header. Forma supplies an editable responsive navbar and collapses its links into a mobile menu automatically. Keep its brand, link labels and destinations in the layout; do not draw a hamburger, duplicate the links or hide the navigation on mobile. ' +
  'If the brief or reference intentionally omits a header or footer, set that shell field to null. ' + layoutLanguage,
].join('\n\n');

export const pageInstructions = [
  'Write one page for the approved plan, using the site language and the chosen art direction. Consult get_site_outline for context. ' +
  'Build the latest approved sections in their exact order, preserving repeated roles, custom names, purposes and manual edits. The approved outline takes priority ' +
  'when older designNotes or a screenshot describe a different sequence. Follow explicit author directions on content, positioning, omission and interaction. ' +
  'Answer the visitor question in this page’s purpose. Make the home introduce and link to the relevant destinations. Write inner pages at greater depth. ' +
  'Use the organization’s vocabulary and supplied facts. Invent no quotations, client projects, staff identities, reviews, metrics or outcomes. ' +
  'In the absence of evidence, describe what visitors can understand or do using the supplied subject matter.',
  'Return JSON with a description (up to 280 characters) and sections in their approved order and count. ' +
  'Each section has heading (up to 140), body (up to 1300), action (button label up to 72 characters or empty) and items ' +
  '(up to ' + layoutItemLimit + ' objects with heading up to 100 and body up to 520, or an empty array). A navigation action can set actionPath to an exact destination path from the outline. ' +
  'Never invent an external destination or service. Keep same-page actions without actionPath. Preserve the number and order of steps, cards or pictures that the author or reference specifies, within the budget.',
  'Commission artwork where the design calls for it. Use sections[i].visual for a section-level image and sections[i].items[j].visual for individual pictures within the section. ' +
  'Each visual is {prompt, alt}. Write a precise standalone prompt in English (up to 700 characters) and descriptive alt text in the site language (up to 170). ' +
  'Give images different editorial jobs: establish a setting, reveal a material or feature, show an action, or explain scale or use. ' +
  'Choose subject, setting, camera distance or illustration viewpoint, lighting and focal point for each image. Optionally set aspect to landscape, portrait or square. ' +
  'With an attached reference, if a specific photograph or illustration guides this asset, set visual.referenceCrop to [left,top,right,bottom] percentages (0–100) of the ENTIRE supplied image. ' +
  'Select only that picture, tightly excluding navigation, buttons and neighboring panels. Describe its focal point and any negative space needed for live text. ' +
  'If only the page layout is relevant and the artwork should depict a new subject, set visual.useReference to false. Omit both keys without an attachment. ' +
  'Maintain the series’ visual treatment and leave room for responsive cropping. Avoid repeated shots, captions baked into imagery, UI mockups and fabricated documentary evidence.',
  'Use the illustrated cover and body imagery in the approved composition. A text cover omits its image but can lead into body photography. ' +
  'For a photographic sequence or collage, attach a distinct image brief to each illustrated item. Share at most ' + aiComposedVisualLimit +
  ' image briefs across the entire page. Allocate them to match the reference or the author’s priorities. Respect explicit limits and requests for a text-only site. ' + imageLimitInstructions,
  'Design every named section with its own required layout tree and an optional short navLabel. An optional kind can suggest semantics. ' +
  'The root group is the full-width section, without preset padding or max-width. Style both the surface and inner groups. Use the approved designNotes and actual picture. ' +
  'Choose image scale, copy placement, action count, type sizes, section heights, contrast, and deliberately different compositions for different content. ' +
  'An overlay uses an editable image positioned within a relative group, plus a foreground copy group; leave the corresponding area of the commissioned photograph quiet. ' +
  'For desktop grids write mobile overrides where needed. Never render the supplied screenshot as a page or as visitor-facing imagery. ' +
  'Use part heading for the section heading, body for its copy, action for its main link, image for its visual, or intro to place heading/body/action together with default spacing. ' +
  'Place each nonempty content field. More actions use link nodes with distinct destinations. For independently styled buttons use link nodes and leave action empty. ' +
  'An items part inserts the semantic list/gallery/FAQ. Alternatively repeat is a group with exactly one child template, repeated for each item; within it heading, body and image address the current item. ' +
  'For individual placements outside repeat set item:1 through ' + layoutItemLimit + ' on a heading, body or image part. Omit captions or decorative labeling when the reference calls for pure imagery. ' +
  'When the brief calls for a slider or carousel, use {"part":"slider","slider":{"name":"Featured work","previous":"Previous work","next":"Next work"},' +
  '"children":[{"part":"group","tag":"article","children":[{"part":"heading"},{"part":"body"}]}]}. ' +
  'Supply at least two authored items and localize the region name (up to 120 characters) and distinct button labels (up to 60 each). Its single template can combine the current item’s heading, body and image. ' +
  'Forma supplies working previous and next buttons and a live slide position. Do not draw substitute arrows or pagination. For a requested interactive card, put "hover":"lift" on its nested group, ' +
  'including a repeated item card; it highlights on pointer hover and keyboard focus and respects reduced motion. Use a link, details/summary or another real control for the card’s actual action. ' +
  'Place the main page title once in the first section that actually needs a visible heading. Opening bands, collages and other sections may keep heading as an internal label. ' +
  'Where the brief or reference calls for collecting information, insert a native form as a direct or nested child of a section group, outside repeat. ' +
  'Use {"part":"form","form":{"name":"...","fields":[{"type":"email","name":"email","label":"...","required":true}],"submitLabel":"..."}}. ' +
  'Use 1–8 fields of type email, text or textarea, each with a unique lowercase field name matching [a-z][a-z0-9_-]{0,39} and a visible label. ' +
  'Use the site language for the form name and labels (up to 120 characters) and submitLabel (up to 80). Style the form itself with style and mobile. ' +
  'The form includes its own submit button. Leave action empty when submission is the only action; do not draw simulated inputs with text or links. ' +
  'Supply distinct visual prompts for the actual placements, from any section or its items. ' + layoutLanguage,
].join('\n\n');

function quotedSentence(brief: string, value: unknown) {
  const quote = aiText(value, aiBriefLimit);
  if (!quote || !brief.includes(quote)) return false;
  if (brief.trim() === quote) return true;
  const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  // Keep the words around a format reference. A substring can drop a negation or a reference to an inner page.
  const units = [...brief.split(/\r?\n/), ...Array.from(sentences.segment(brief), ({ segment }) => segment)];
  return units.some(unit => unit.trim() === quote || unit.trim().replace(/[\p{P}\s]+$/u, '') === quote);
}

// Recognize explicit whole-site directions. Other ways of saying it use the model's contextual decision and literal translation.
function explicitFormat(text: string) {
  const normalized = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('’', "'");
  const clauses = normalized.split(/[.!?;,\n。！？]+|\b(?:pero|sino|but|however|instead|rather|finalmente|al final|en realidad|actually)\b|\b(?:y|and)\s+(?=(?:quiero|crea|haz|build|create|make)\b)/u);
  let result: 'single' | 'multiple' | undefined;
  for (const clause of clauses) {
    const single = /\b(?:landing(?:[- ]page)?|one[- ]?pager?|single[- ]?page|una (?:sola|unica) pagina|(?:solo una|1) pagina|pagina unica|solo una (?:url|ruta)|one (?:url|route))\b(?!\s+pages\b)/u.exec(clause);
    const multiple = /\b(?:multi[- ]?(?:page|pagina)s?|(?:several|multiple|separate|two|three|four|five|[2-5]) pages|(?:varias|multiples|distintas|dos|tres|cuatro|cinco|[2-5]) paginas|paginas (?:separadas|independientes))\b/u.exec(clause);
    const marker = single ?? multiple;
    if (!marker) continue;
    const prefix = clause.slice(0, marker.index), after = clause.slice(marker.index + marker[0].length);
    // Strip descriptive modifiers from the requested format, but preserve separate subjects, references and prepositions.
    const before = marker[0].startsWith('landing') ? prefix.replace(/\b(an?|una?)\s+((?:[\p{L}-]+\s+){1,3})$/u,
      (phrase, article: string, modifiers: string) => /\b(?:sitio|web|site|website|con|with|para|for|sobre|about|de|of|not|no)\b/.test(modifiers) ? phrase : article + ' ') : prefix;
    const negated = /(?:\b(?:no|not|never|without|sin|avoid|evita|evitar)|n't)\s+(?:(?:quiero|queremos|necesito|necesitamos|que|hagas|hagan|sea|usar|hacer|crear|want|need|use|make|build|looking|for|a|an|the|una?|solo|solamente|only|just)\s+){0,6}$/u.test(before);
    const embeddedLanding = marker[0].startsWith('landing') && /\b(?:with|con)\s+(?:an? |una? )?$/u.test(before);
    const insideSite = embeddedLanding || /\b(?:inclu\w*|contain\w*|tenga|has|como|referenc\w*|inspir\w*)\s+(?:(?:a|an|the|una?|nuestra|our|de|en|from|otras?|sus|paginas|entre)\s+){0,6}$/u.test(before) ||
      /\b(?:as (?:one|a|an) (?:inner )?(?:page|section|part|reference)|within (?:the|a|our) (?:site|website)|dentro de(?:l| (?:mi|nuestro|un))? (?:sitio|web)|como (?:una? )?(?:seccion|pagina interior|referencia|inspiracion))\b/u.test(after);
    if (insideSite) { if (single) result = 'multiple'; continue; }
    if (negated) { result = single ? 'multiple' : 'single'; continue; }
    if (multiple && !single) { result = 'multiple'; continue; }
    const directRequest = /\b(?:crea\w*|recrea\w*|replic\w*|hace\w*|haz|arma\w*|quiero|queremos|necesit\w*|disen\w*|genera\w*|formato|sea|build|create|make|design|rebuild|reproduce|want|need|standalone)\s+(?:(?:una?|an?|the|esta|esa|this|that|me|us|en|solo|just|simple|standalone)\s+){0,3}$/u.test(before);
    const entireSite = /\b(?:site|website|sitio|web|todo|contenido|everything|content)\s+(?:(?:entero|completo|together|con|with|en|de|on|in|a|an|una|solo)\s+){0,4}$/u.test(before);
    if (/^(?:an?|una?)?$/.test(before.trim()) || directRequest || entireSite) result = 'single';
  }
  return result;
}

function requestsReferencePage(sentence: string) {
  const normalized = sentence.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const request = /\b(?:recrea\w*|repli\w*|reprodu\w*|copia\w*|clon\w*|copy|match|rebuild)\s+(?:(?:the|this|that|whole|entire|exact|attached|reference|complete|el|la|esta|este|esa|ese|toda|todo|misma|mismo)\s+){0,5}(?:page|landing|screenshot|design|layout|reference|image|pagina|captura|diseno|maqueta|referencia|imagen)\b/u.exec(normalized);
  if (!request) return false;
  const before = normalized.slice(0, request.index);
  const negated = /(?:\b(?:no|not|never|without|sin|avoid|evit\w*)|n't)\s+(?:(?:quiero|queremos|que|se|want|you|to)\s+){0,5}$/u.test(before);
  return !negated;
}

function imageBudget(output: unknown, brief: string, limit: number): number | string {
  const value = aiObject(output)?.imageLimit;
  if (value === undefined) return limit;
  const restriction = aiObject(value), count = restriction?.count;
  const quote = aiText(restriction?.evidence, aiBriefLimit);
  if (!quote || !brief.includes(quote) || typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > limit)
    return 'Report imageLimit only for an explicit image restriction, with its verbatim evidence and a supported integer count.';
  return count;
}

function layoutIssue(value: unknown, scope: 'section' | 'shell') {
  let issue = '';
  return readAiLayout(value, scope, cleanAiCopy, reason => { issue = reason; }) ? undefined :
    issue || 'Use a root group, valid parts and declared fields only. Groups need children or styling for a decorative shape; repeat and slider take one item template.';
}

export function readGeneratedPlan(output: unknown, brief: string, requireLayout = false, hasReference = false): AiSitePlan | string {
  const plan = readAiPlan(output), direction = plan?.direction;
  if (requireLayout && (!plan?.designNotes || !plan.shell)) {
    const raw = aiObject(output), shell = aiObject(raw?.shell);
    if (!cleanAiCopy(raw?.designNotes, 1600)) return 'Supply designNotes identifying the concrete composition, spatial relationships and section sequence.';
    for (const area of ['header', 'footer']) {
      const issue = shell?.[area] === null ? undefined : layoutIssue(shell?.[area], 'shell');
      if (issue) return 'Correct shell.' + area + '. ' + issue;
    }
  }
  if (!plan || !direction?.spacing || !direction.typography || !direction.motion)
    return 'Supply unique routes, a direction with spacing, typography and motion, and 1–12 sections per page. Give each section a plain-text name and optional purpose and semantic kind.';
  const scope = aiObject(aiObject(output)?.scope), count = plan.pages.length;
  const format = explicitFormat(brief);
  if (format === 'single' && scope?.kind !== 'single-page')
    return 'The brief explicitly requests the whole deliverable on one page. Return a single-page scope and put the full journey on the home route.';
  if (scope?.kind === 'single-page') {
    const translation = aiText(scope.translation, aiBriefLimit);
    const sentence = translation || aiText(scope.evidence, aiBriefLimit) || '';
    const reproducesPage = hasReference && format !== 'multiple' && requestsReferencePage(sentence);
    if (count !== 1 || !quotedSentence(brief, scope.evidence) || ((format ?? explicitFormat(translation ?? '')) !== 'single' && !reproducesPage))
      return 'A whole-site landing needs one page and a complete sentence explicitly requesting it. A generic website request, a negation or a landing inside a larger site does not qualify. For an indirect or non-English/Spanish request, give its faithful English scope.translation, preserving all qualifications. Otherwise expand the site.';
  } else if (scope?.kind === 'compact') {
    if (count !== 2 || !aiText(scope.reason, 300))
      return 'A compact site has exactly two pages and a specific reason grounded in the visitor journey. Otherwise propose three to five relevant pages.';
  } else if (scope?.kind !== 'multi-page' || count < 3) {
    return 'Classify the entire requested site in scope first. Plan three to five pages by default, two for a justified compact site, or one for an explicitly requested standalone landing.';
  }
  const purposes = plan.pages.map(page => page.purpose?.toLowerCase());
  if (purposes.some(purpose => !purpose) || new Set(purposes).size !== count)
    return 'Give every page its own specific purpose, identifying the visitor question or task it will cover.';
  const budget = imageBudget(output, brief, plan.shell ? aiComposedVisualLimit : aiVisualsPerPage);
  if (typeof budget === 'string') return budget;
  if (budget === 0 && ((direction.heroLayout && direction.heroLayout !== 'text') || direction.imageStyle ||
    plan.pages.some(page => page.sections.includes('gallery'))))
    return 'The author requested zero images. Choose a text cover and plan the site without image-dependent sections.';
  const home = plan.pages[0];
  if (!plan.shell && home.sections.every(section => typeof section === 'string') && budget > 1 && direction.imageStyle && !home.sections.some((kind, index) =>
    kind === 'gallery' || (index > 0 && (kind === 'spotlight' || kind === 'content'))))
    return 'The art direction calls for a visual site. Give the home page a suitable body position for a distinct image as well as its opening, using gallery, spotlight or content.';
  return plan;
}

export function readGeneratedPage(output: unknown, plan: AiSitePlan, page: AiPageOutline, brief: string): AiPageDesign | string {
  const authored = !!plan.shell || page.sections.some(section => typeof section !== 'string');
  const design = readAiPage(output, page.sections.length);
  if (!design) {
    const raw = aiObject(output);
    if (authored && Array.isArray(raw?.sections)) {
      for (const [index, section] of raw.sections.entries()) {
        const issue = layoutIssue(aiObject(section)?.layout, 'section');
        if (issue) return 'Correct layout in section ' + (index + 1) + '. ' + issue;
      }
    }
    return 'Use the exact approved section count and valid content, layouts and image briefs within the page budget.';
  }
  if (design.sections.some(section => section.actionPath && (!section.action || !plan.pages.some(target => target.path === section.actionPath))))
    return 'Each actionPath must accompany a relevant action label and exactly match an approved site path.';
  for (const [index, section] of design.sections.entries()) {
    const issue = section.layout && sliderContentIssue(section.layout, section.items);
    if (issue) return 'Section ' + (index + 1) + ': ' + issue;
  }
  const budget = imageBudget(output, brief, authored ? aiComposedVisualLimit : aiVisualsPerPage);
  if (typeof budget === 'string') return budget;
  const images = aiPageVisuals(page, design, plan.direction);
  if (images.length > budget) return 'Remove imagery that exceeds the explicit restriction in the brief.';
  if (new Set(images.map(image => image.prompt.toLowerCase().replace(/\s+/g, ' '))).size !== images.length)
    return 'Give every image a distinct subject or view and a different, precise prompt.';
  if (authored) {
    const cover = page.sections.findIndex(section => aiSectionKind(section) === 'hero');
    const coverLayout = plan.direction?.heroLayout;
    let hasLayoutChoices = false;
    for (const [index, section] of design.sections.entries()) {
      if (!section.layout) return 'Give every section an editable layout.';
      const kind = aiSectionKind(page.sections[index]);
      const nodes = layoutNodes(section.layout);
      const all = layoutNodes(section.layout, true);
      if (all.some(node => Object.keys(node.style ?? {}).length || Object.keys(node.mobile ?? {}).length)) hasLayoutChoices = true;
      const has = (part: AiLayout['part']) => nodes.some(node => node.part === part && !node.item);
      const error = (message: string) => 'Section ' + (index + 1) + ': ' + message;
      const headings = nodes.filter(node => !node.item && (node.part === 'heading' || node.part === 'intro')).length;
      if (headings > 1) return error('Place the section heading at most once.');
      if (section.body && !has('intro') && !has('body')) return error('Place its nonempty body using body or intro.');
      if (section.action && !has('intro') && !has('action')) return error('Place its primary action using action or intro.');
      if (section.visual && !has('image')) return error('Place the commissioned section image with an image part.');
      if (nodes.some(node => node.item && node.item > section.items.length)) return error('An item number does not exist.');
      const repeated = nodes.filter(node => repeatsItems(node.part)).flatMap(node => node.children!.flatMap(child => layoutNodes(child)));
      for (const [at, item] of section.items.entries()) {
        const placed = (part: AiLayout['part']) => repeated.some(node => node.part === part) || nodes.some(node => node.item === at + 1 && node.part === part);
        if (item.visual && !placed('image') && !(has('items') && (!kind || kind === 'gallery')))
          return error('Place the image from item ' + (at + 1) + ' in the composition.');
        if (!item.visual && !has('items') && !placed('heading') && !placed('body'))
          return error('Place the text of item ' + (at + 1) + ' in the composition.');
      }
      if (all.some(node => node.to && !(node.to.startsWith('#')
        ? Number(node.to.slice(1)) <= page.sections.length : plan.pages.some(target => target.path === node.to))))
        return error('Use existing route or one-based section destinations for links.');
      if (page.path === '/' && index === cover) {
        if (coverLayout === 'text' && images.some(slot => slot.sectionIndex === index)) return error('The approved opening is text-only; move photography to the body.');
        if (coverLayout?.startsWith('overlay-') && !nodes.some(node => node.style?.position === 'absolute' ||
          node.style?.['grid-area'] || (node.style?.['grid-row'] && node.style?.['grid-column'])))
          return error('The approved cover overlaps its photograph. Layer image and copy with a positioned group or place them in the same grid cell; respect the approved side.');
      }
    }
    if (aiPageTitleIndex(design) < 0) return 'Place the page title once using heading or intro in the appropriate section.';
    if (!hasLayoutChoices) return 'The page contains only default content slots. Translate the design notes into actual dimensions, alignment, spacing, color and responsive composition.';
    if (budget > 0 && page.path === '/' && cover >= 0 && coverLayout && coverLayout !== 'text' && !images.some(slot => slot.sectionIndex === cover))
      return 'Place an image brief for the approved illustrated home cover.';
    return design;
  }
  if (design.sections.some((section, index) => page.sections[index] === 'process' && section.items.length < 2))
    return 'Give each approved process at least two concrete steps, in the order relevant to this visitor.';
  const galleries = design.sections.filter((_, index) => page.sections[index] === 'gallery');
  if (galleries.some(gallery => gallery.items.length < 2))
    return 'Write at least two distinct captioned items for each approved gallery.';
  const cover = Math.max(0, page.sections.indexOf('hero'));
  const expectsCover = budget > 0 && !!plan.direction?.heroLayout && plan.direction.heroLayout !== 'text' && page.sections.includes('hero');
  if (expectsCover && !images.some(image => image.sectionIndex === cover && image.itemIndex === undefined))
    return 'Supply a specific image brief with descriptive alt text for the approved illustrated cover.';
  const gallerySlots = Math.min(budget - Number(expectsCover), galleries.length * 2);
  const galleryImages = galleries.map(gallery => gallery.items.filter(item => item.visual).length);
  if (galleryImages.filter(count => count > 0).length < Math.min(galleries.length, gallerySlots) ||
    galleryImages.reduce((sum, count) => sum + Math.min(2, count), 0) < gallerySlots)
    return 'Reserve image slots for the approved galleries. Give each gallery two distinct captioned image briefs whenever the shared page budget permits.';
  const spotlights = page.sections.filter(kind => kind === 'spotlight').length;
  const spotlightSlots = Math.min(spotlights, budget - Number(expectsCover) - gallerySlots);
  if (plan.direction?.imageStyle && images.filter(image => page.sections[image.sectionIndex] === 'spotlight').length < spotlightSlots)
    return 'Commission a distinct, substantial image for the approved spotlight, within the remaining page budget.';
  if (budget > 1 && page.path === '/' && plan.direction?.imageStyle && page.sections.some((kind, index) =>
    index !== cover && (kind === 'content' || kind === 'spotlight' || kind === 'gallery')) &&
    !images.some(image => image.sectionIndex !== cover || image.itemIndex !== undefined))
    return 'Give the home page an original body image with a different editorial job from the opening, using an approved body section or gallery item.';
  return design;
}
