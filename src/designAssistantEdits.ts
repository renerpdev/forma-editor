import type { Component, Editor } from 'grapesjs';
import { designBlocks, flipCardTag, sectionVisuals, type DesignOperation, type DesignPosition, type DesignProposal } from '../shared/aiDesign';
import type { AiPageImages, AiVisualBrief } from '../shared/aiGeneration';
import { breakpoints, cascadeDevices } from '../shared/breakpoints';
import { htmlAttributeContext, supportsHtmlAttribute } from '../shared/htmlElementProperties';
import { artworkReference, generateDesignImage } from './aiClient';
import { composedDesignSection } from './aiSiteCompositions';
import { addImageAssets, imageName, imageSource } from './assets';
import { listType } from './collectionList';
import { canNestComponent, componentDefinition } from './componentEditing';
import { applyFragmentStyles, changeNode, createCore, elementSelector, fragmentDefinition, makeCoreBlock, readNode,
  readProject, readStyleRules, siteDetails, updateStyles } from './core';
import { assertCurrentDesign, staleDesign, type DesignAssistantSource, type DesignCapture } from './designAssistantContext';
import { changeDesignInteraction } from './designAssistantMotion';
import { codeEmbedType } from './customElements';
import { collectionsOf, compatibleTypes, normalizedName, saveVariable, validVariableValue, variableReference } from './designVariables';
import { canEditChildren, canRemoveElement, createSharedComponent, definitionFits, duplicateElement, elementName, removeElement } from './elementEdits';
import { elementStyleCapabilities } from './elementStyleCapabilities';
import { inertPageDocument } from './inertPageDocument';
import { interactionsOf, makeAction, makeInteraction, type Interaction } from './interactions';
import { headingTags, id, type Kind, type Styles } from './model';
import { pageRoute, previewSite } from './render';
import { cascade, cssDeclarationError } from './StyleInputs';
import { resolvedStyleKeyword, styleBoxContext } from './styleBoxContext';
import { stylePropertyRestriction } from './stylePropertySupport';
import { editVariableCollections } from './variableEdits';

type Fragment = ReturnType<typeof composedDesignSection>;
type Replacement = { src: string; name: string; size?: number; alt?: string; generated?: boolean };
type Change = { label: string; detail?: string; pages?: string[] };
type StyleEdit = Extract<DesignOperation, { kind: 'set-style' }>;
type ContentEdit = Extract<DesignOperation, { kind: 'set-content' }>;

export interface PreparedDesign {
  capture: DesignCapture;
  proposal: DesignProposal;
  fragments: Map<number, Fragment>;
  replacements: Map<number, Replacement>;
  changes: Change[];
  preview: string;
  sequences: Interaction[][];
}

export async function prepareDesign(site: string, capture: DesignCapture, proposal: DesignProposal, file: File | undefined,
  reference: string | undefined, signal: AbortSignal, onImages: () => void): Promise<PreparedDesign> {
  const fragments = new Map<number, Fragment>(), imageJobs: (() => Promise<void>)[] = [];
  const replacements = new Map<number, Replacement>();
  async function imageFor(visual: AiVisualBrief) {
    signal.throwIfAborted();
    const image = await artworkReference(file, reference, visual);
    return generateDesignImage(site, { prompt: visual.prompt, aspect: visual.aspect, image }, signal);
  }
  const sections = proposal.operations.flatMap((operation, index) => {
    if (operation.kind === 'replace-image' || operation.kind === 'insert-image') {
      if ('asset' in operation) {
        const existing = capture.assets.get(operation.asset);
        if (!existing) throw staleDesign();
        replacements.set(index, { ...existing, alt: operation.alt });
      } else imageJobs.push(async () => {
        const { visual } = operation;
        const generated = await imageFor(visual);
        replacements.set(index, { ...generated, alt: visual.alt, name: imageName(generated.src, visual.alt), generated: true });
      });
      return [];
    }
    if (operation.kind !== 'insert-section') return [];
    const images: AiPageImages = {};
    for (const visual of sectionVisuals(operation.section)) {
      const existing = capture.assets.get(operation.assets[visual.key]);
      if (existing) images[visual.key] = { src: existing.src, size: existing.size ?? 0 };
      else imageJobs.push(async () => { images[visual.key] = await imageFor(visual); });
    }
    return [{ index, operation, images }];
  });
  if (imageJobs.length) {
    onImages();
    for (let i = 0; i < imageJobs.length; i += 2) await Promise.all(imageJobs.slice(i, i + 2).map(job => job()));
  }
  signal.throwIfAborted();
  for (const { index, operation, images } of sections) {
    const fragment = composedDesignSection(operation.name, operation.section, capture.context.page, capture.context.routes, images);
    validateFragment(fragment.node);
    fragments.set(index, fragment);
  }
  const isolated = createCore(undefined, structuredClone(capture.data));
  try {
    const { changes } = runDesign(isolated, capture, proposal, fragments, replacements, true);
    const project = readProject(isolated, { classRules: false }), page = project.pages.find(page => page.id === capture.context.page.id)!;
    const output = previewSite(isolated, project, pageRoute(project, page));
    const preview = inertPageDocument(output, project.language, { navigation: output.paths, pageStyles: true, motionControls: true,
      viewCss: 'html{overflow:auto;scrollbar-width:thin}' });
    return { capture, proposal, fragments, replacements, changes, preview, sequences: output.sequences };
  } finally { isolated.destroy(); }
}

function validateFragment(node: Fragment['node']) {
  const profile = elementStyleCapabilities(node);
  for (const styles of Object.values(node.styles)) for (const [property, value] of Object.entries(styles ?? {})) {
    const reason = cssDeclarationError(property, value);
    const layout = property === 'display' && stylePropertyRestriction(property, value, {
      profile, box: styleBoxContext(profile, undefined, value, 'static'),
      display: value, position: 'static',
    });
    if (reason || layout) throw new Error(reason || layout || 'Revisa los estilos de la sección.');
  }
  node.children.forEach(validateFragment);
}

export function applyPreparedDesign(source: DesignAssistantSource, { capture, proposal, fragments, replacements }: PreparedDesign) {
  assertCurrentDesign(source, capture);
  const history = source.editor.UndoManager, before = history.getPointer();
  let interactionOwner: Component | undefined;
  try {
    // GrapesJS groups the model changes that happen in this synchronous turn.
    ({ interactionOwner } = runDesign(source.editor, capture, proposal, fragments, replacements, false));
  } catch (cause) {
    for (let index = history.getPointer(); index > before; index--) history.undo(false);
    throw cause;
  }
  if (interactionOwner) source.onInteractionChange?.(interactionOwner);
}

function styleChange(editor: Editor, component: Component, element: HTMLElement | undefined, operation: StyleEdit, changes: Styles) {
  const node = readNode(editor, component, true);
  const computed = element?.ownerDocument.defaultView?.getComputedStyle(element);
  const css = cascade(Object.fromEntries(cascadeDevices(operation.device).map(device => [device, Object.assign({} as Styles,
    ...node.classes.map(name => readStyleRules(editor, '.' + CSS.escape(name))[device]), node.styles[device])])), operation.device);
  const display = resolvedStyleKeyword(changes.display || css.display || computed?.display || 'block', computed?.display);
  const position = resolvedStyleKeyword(changes.position || css.position || computed?.position || 'static', computed?.position);
  const profile = elementStyleCapabilities(node, element);
  const context = { profile, box: styleBoxContext(profile, element, display, position), display, position, computed };
  for (const [property, value] of Object.entries(changes)) {
    const reason = stylePropertyRestriction(property, value, context) ?? cssDeclarationError(property, value);
    if (reason) throw new Error('«' + node.name + '» · ' + reason);
  }
  const scope = operation.className ?? '';
  if (scope && !node.classes.includes(scope)) throw staleDesign();
  const previous = readStyleRules(editor, scope ? '.' + CSS.escape(scope) : elementSelector(component))[operation.device] ?? {};
  if (Object.entries(changes).every(([key, value]) => (previous[key] ?? '') === value)) return false;
  updateStyles(editor, component, scope, operation.device, changes);
  return true;
}

function contentChange(editor: Editor, component: Component, { field, value }: ContentEdit) {
  const node = readNode(editor, component, true);
  if (component.is('wrapper') || node.kind === 'instance') throw new Error('Elige un elemento de contenido editable de esta página.');
  if (Object.hasOwn(node.bindings ?? {}, field)) throw new Error('«' + node.name + '» obtiene ese valor del CMS.');
  if (field === 'text') {
    if (node.text === undefined) throw new Error('«' + node.name + '» no admite editar el texto directamente.');
    if (node.text === value) return false;
    changeNode(editor, component, node, next => { next.text = value; });
  } else if (field === 'heading') {
    if (!headingTags.some(tag => tag === node.kind)) throw new Error('Selecciona un título para cambiar su nivel.');
    if (node.kind === value) return false;
    changeNode(editor, component, node, next => { next.kind = value as Kind; });
  } else {
    const attr = field === 'visibility' ? 'hidden' : field;
    const nextValue = field === 'visibility' ? (value === 'hidden' ? 'true' : '') : value;
    if (!supportsHtmlAttribute(component.get('tagName') ?? 'div', attr, htmlAttributeContext(component.getEl(), node.attrs.type, node.attrs.name)))
      throw new Error('«' + node.name + '» no admite el atributo ' + attr + '.');
    const duplicate = attr === 'id' && nextValue && editor.Components.getById(nextValue);
    if (duplicate && duplicate !== component) throw new Error('El identificador «' + nextValue + '» ya está en uso.');
    const link = field === 'href' && value ? editor.Pages.getAll().find(page =>
      page.getMainComponent().get('formaPage')?.path === value)?.getId() : undefined;
    if ((node.attrs[attr] ?? '') === nextValue && (field !== 'href' || node.pageLink === link)) return false;
    changeNode(editor, component, node, next => {
      if (nextValue) next.attrs[attr] = nextValue;
      else delete next.attrs[attr];
      if (field === 'href') next.pageLink = link;
    });
  }
  return true;
}

function affectedPages(editor: Editor, selector: (node: Component) => boolean) {
  return editor.Pages.getAll().flatMap(page => {
    const root = page.getMainComponent();
    if (page.get('skipFromStorage') || (!selector(root) && !root.findType(selector).length)) return [];
    return [root.get('formaPage')?.name || page.getName()];
  });
}

const hasExecutableContent = (node: Component) => node.is(codeEmbedType) || node.get('tagName')?.toLowerCase() === 'script' ||
  Boolean(node.get('script') || node.get('script-export'));
const containsExecutableContent = (node: Component) => hasExecutableContent(node) || node.findType(hasExecutableContent).length > 0;

function makeFlipCard(editor: Editor, card: Component, description: Component | string, duration: number) {
  const children = [...card.components().models];
  if (!flipCardTag(card.get('tagName') ?? '') || !children.length || !canEditChildren(editor, card) || containsExecutableContent(card) ||
    card.getAttributes()['data-forma-flip-card'] !== undefined || card.findType(node => 'data-forma-flip-card' in node.getAttributes()).length)
    throw new Error('Selecciona una tarjeta editable con contenido para crear el reverso.');
  if (typeof description !== 'string' && (!description.parents().includes(card) || !canRemoveElement(editor, description)))
    throw new Error('La descripción debe pertenecer a la tarjeta.');

  const [rotor] = card.append({ tagName: 'div', name: 'Giro de tarjeta', attributes: { 'data-forma-flip-rotor': '' }, components: [
    { tagName: 'div', name: 'Frente', attributes: { 'data-forma-flip-face': 'front' } },
    { tagName: 'div', name: 'Reverso', attributes: { 'data-forma-flip-face': 'back' } },
  ] });
  const front = rotor?.getChildAt(0), back = rotor?.getChildAt(1);
  if (!front || !back) throw new Error('No se pudo crear la estructura de la tarjeta.');
  if (typeof description === 'string') back.append({ type: 'text', tagName: 'p', name: 'Descripción',
    components: [{ type: 'textnode', content: description }] });
  else description.move(back);
  for (const child of children) if (child !== description) child.move(front);
  const attributes = card.getAttributes();
  card.addAttributes({ 'data-forma-flip-card': '', ...(attributes.tabindex === undefined && !(card.get('tagName') === 'a' && attributes.href) && { tabindex: '0' }) });
  const flip = makeInteraction('hover', elementName(card));
  flip.name = 'Giro de tarjeta · ' + elementName(card);
  flip.actions = [{ ...makeAction('rotationY'), to: 180, duration, ease: 'power2.inOut' }];
  card.set('formaInteractions', [...interactionsOf(card), flip]);
}

function replaceImage(editor: Editor, node: Component, image: Replacement) {
  const previous = readNode(editor, node, true), src = imageSource(image.src);
  if (previous.kind !== 'img' || !src || previous.bindings?.src) throw new Error('Selecciona una imagen editable sin vínculo de origen al CMS.');
  changeNode(editor, node, previous, next => {
    next.attrs.src = src;
    if (image.alt !== undefined && !previous.bindings?.alt) next.attrs.alt = image.alt;
    delete next.attrs.srcset;
    delete next.attrs.sizes;
  });
  if (image.generated) addImageAssets(editor, [image]);
}

function runDesign(editor: Editor, capture: DesignCapture, proposal: DesignProposal, fragments: Map<number, Fragment>,
  replacements: Map<number, Replacement>, preview: boolean) {
  const page = editor.Pages.get(capture.context.page.id);
  if (!page) throw staleDesign();
  if (preview) editor.Pages.select(page);
  const root = page.getMainComponent(), targets = new Map([...capture.targets].map(([id, { path }]) =>
    [id, path.reduce<Component | undefined>((node, index) => node?.getChildAt(index), root)]));
  const variables = new Map(collectionsOf(siteDetails(editor)).flatMap(collection => collection.variables.map(variable => [variable.id, variable])));
  const changes: Change[] = [];
  let interactionOwner: Component | undefined;
  const target = (id: string) => {
    const node = targets.get(id);
    if (!node || (node !== root && !node.parents().includes(root))) throw staleDesign();
    return node;
  };
  function destination(position: DesignPosition) {
    const anchor = target(position.target), inside = position.side === 'inside';
    const parent = inside ? anchor : anchor.parent();
    if (!parent || parent.is(listType) || !canEditChildren(editor, parent))
      throw new Error('Elige un contenedor editable para insertar el elemento.');
    return { parent, at: inside ? undefined : anchor.index() + Number(position.side === 'after') };
  }
  function makeComponent(node: Component, name: string) {
    if (componentDefinition(editor, node) || editor.Components.getSymbols().some(main => normalizedName(main.getName()) === normalizedName(name)))
      throw new Error('Ya existe un componente con ese nombre o el elemento ya es una instancia.');
    if (containsExecutableContent(node)) throw new Error('El componente contiene código que debe gestionarse desde el editor.');
    if (!createSharedComponent(editor, node, name)) throw new Error('No se pudo convertir el elemento en un componente.');
    changes.push({ label: 'Crear componente «' + name + '»' });
  }

  for (const [index, operation] of proposal.operations.entries()) {
    switch (operation.kind) {
      case 'create-variable': {
        const { type, value, ref, group, name, collection } = operation;
        const current = collectionsOf(siteDetails(editor)).find(item => item.id === collection);
        if (!current || !validVariableValue(type, value)) throw new Error('Revisa el valor de la variable «' + name + '».');
        if (current.variables.some(item => normalizedName(item.name) === normalizedName(name) && normalizedName(item.group) === normalizedName(group)))
          throw new Error('La colección ya tiene una variable llamada «' + name + '» en ese grupo.');
        const variable = { id: id(), type, value, group, name, overrides: {} };
        editVariableCollections(editor, next => saveVariable(next, collection, collection, variable));
        variables.set(ref, variable);
        changes.push({ label: 'Crear variable «' + (group ? group + ' / ' : '') + name + '»', detail: value + ' · ' + current.name });
        break;
      }
      case 'update-variable': case 'remove-variable': {
        const key = variables.get(operation.variable)?.id, collections = collectionsOf(siteDetails(editor));
        const source = collections.find(collection => collection.variables.some(item => item.id === key));
        const current = source?.variables.find(item => item.id === key);
        if (!current || !source) throw staleDesign();
        if (operation.kind === 'remove-variable') {
          editVariableCollections(editor, next => {
            const collection = next.find(item => item.id === source.id)!;
            collection.variables = collection.variables.filter(item => item.id !== current.id);
          });
          variables.delete(operation.variable);
          changes.push({ label: 'Eliminar variable «' + current.name + '»', detail: 'Sus usos conservarán ' + current.value });
        } else {
          const { collection = source.id, ...values } = operation.changes;
          const destination = collections.find(item => item.id === collection);
          const variable = { ...current, ...values };
          if (!destination || !validVariableValue(variable.type, variable.value)) throw new Error('Revisa el valor de la variable «' + variable.name + '».');
          if (destination.variables.some(item => item.id !== current.id && normalizedName(item.name) === normalizedName(variable.name) &&
            normalizedName(item.group) === normalizedName(variable.group))) throw new Error('Ya hay una variable con ese nombre en el grupo elegido.');
          if (source === destination && variable.name === current.name && variable.group === current.group && variable.value === current.value) break;
          editVariableCollections(editor, next => saveVariable(next, source.id, collection, variable));
          variables.set(operation.variable, variable);
          changes.push({ label: 'Editar variable «' + current.name + '»', detail: [variable.group, variable.name, variable.value, destination.name].filter(Boolean).join(' · ') });
        }
        break;
      }
      case 'set-style': {
        const node = target(operation.target), descriptions: string[] = [];
        const styles = Object.fromEntries(Object.entries(operation.styles).map(([property, value]) => {
          if (typeof value === 'string') {
            descriptions.push(value ? property + ' ' + value : 'Quitar ' + property);
            return [property, value];
          }
          const variable = variables.get(value.variable);
          if (!variable || !compatibleTypes(property).includes(variable.type) || cssDeclarationError(property, variable.value))
            throw new Error('La variable no es compatible con «' + property + '».');
          descriptions.push(property + ' → ' + variable.name);
          return [property, variableReference(variable)];
        }));
        const original = capture.targets.get(operation.target)?.component;
        if (!styleChange(editor, node, original?.getEl(), operation, styles)) break;
        const { className, device } = operation, symbol = componentDefinition(editor, node);
        const pages = preview && (className || symbol) ? affectedPages(editor, item => className
          ? item.getClasses().includes(className) : componentDefinition(editor, item) === symbol) : undefined;
        changes.push({ label: 'Ajustar ' + (className ? 'la clase .' + className : '«' + elementName(node) + '»') + ' · ' + breakpoints[device].label,
          detail: descriptions.join(' · '), pages });
        break;
      }
      case 'set-content': {
        const node = target(operation.target);
        if (contentChange(editor, node, operation)) changes.push({ label: 'Editar «' + elementName(node) + '»',
          detail: ({ text: 'Texto', heading: 'Nivel de encabezado', visibility: 'Visibilidad', id: 'ID HTML', href: 'Enlace', alt: 'Texto alternativo', title: 'Título', 'aria-label': 'Etiqueta accesible' })[operation.field] +
            (operation.value ? ' · ' + operation.value.slice(0, 100) : '') });
        break;
      }
      case 'make-component': makeComponent(target(operation.target), operation.name); break;
      case 'rename-element': case 'duplicate-element': case 'remove-element': {
        const node = target(operation.target), name = elementName(node);
        if (operation.kind === 'duplicate-element') {
          if (containsExecutableContent(node) || !duplicateElement(editor, node))
            throw new Error('El elemento no se puede duplicar mediante una propuesta de diseño.');
          changes.push({ label: 'Duplicar «' + name + '»' });
        } else if (operation.kind === 'remove-element') {
          if (!canRemoveElement(editor, node)) throw new Error('Ese elemento no se puede eliminar de la página.');
          removeElement(editor, node);
          changes.push({ label: 'Eliminar «' + name + '»' });
        } else if (name !== operation.name) {
          if (node === root || !canEditChildren(editor, node.parent()!)) throw new Error('Ese elemento no se puede renombrar.');
          const symbol = componentDefinition(editor, node);
          const pages = preview && symbol ? affectedPages(editor, item => componentDefinition(editor, item) === symbol) : undefined;
          node.setName(operation.name);
          changes.push({ label: 'Renombrar «' + name + '»', detail: operation.name, pages });
        }
        break;
      }
      case 'move-element': {
        const node = target(operation.target), anchor = target(operation.position.target), { parent, at } = destination(operation.position);
        if (!canRemoveElement(editor, node) || node === parent || parent.parents().includes(node) ||
          !editor.Components.canMove(parent, node, at).result) throw new Error('El elemento no puede ir en ese contenedor.');
        const before = node.index(), sameParent = node.parent() === parent;
        const offset = at === undefined ? undefined : at - Number(sameParent && before < at);
        if (sameParent && (offset ?? parent.components().length - 1) === before) break;
        node.move(parent, { at: offset });
        const location = { before: 'Antes de', after: 'Después de', inside: 'Dentro de' }[operation.position.side];
        changes.push({ label: 'Mover «' + elementName(node) + '»', detail: location + ' «' + elementName(anchor) + '»' });
        break;
      }
      case 'create-interaction': case 'update-interaction': case 'remove-interaction': {
        const node = target(operation.target), change = changeDesignInteraction(editor, node, operation);
        if (change) { changes.push(change); interactionOwner ??= node; }
        break;
      }
      case 'make-flip-card': {
        const card = target(operation.target);
        const description = 'target' in operation.description ? target(operation.description.target) : operation.description.text;
        makeFlipCard(editor, card, description, operation.duration);
        changes.push({ label: 'Giro de tarjeta «' + elementName(card) + '»', detail: 'Descripción en el reverso · Al pasar el puntero' });
        interactionOwner ??= card;
        break;
      }
      case 'replace-image': {
        const node = target(operation.target), image = replacements.get(index);
        if (!image) throw staleDesign();
        replaceImage(editor, node, image);
        changes.push({ label: 'Reemplazar imagen «' + elementName(node) + '»', detail: image.alt || image.name });
        break;
      }
      case 'insert-image': {
        const { parent, at } = destination(operation.position), image = replacements.get(index);
        const src = imageSource(image?.src);
        if (!src || !image) throw staleDesign();
        const definition = { type: 'image', tagName: 'img', name: image.alt || image.name,
          attributes: { src, alt: image.alt ?? '', loading: 'lazy' }, style: { 'max-width': '100%', height: 'auto' } };
        if (!definitionFits(editor, { parent, at }, definition) || !parent.append(definition, { at }).length)
          throw new Error('Elige un contenedor compatible para añadir la imagen.');
        addImageAssets(editor, [image]);
        changes.push({ label: 'Añadir imagen', detail: image.alt || image.name });
        break;
      }
      case 'insert-component': case 'insert-block': case 'insert-section': {
        const { parent, at } = destination(operation.position), anchor = target(operation.position.target);
        const place = (operation.position.side === 'inside' ? 'Dentro de ' : operation.position.side === 'before' ? 'Antes de ' : 'Después de ') + '«' + elementName(anchor) + '»';
        if (operation.kind === 'insert-component') {
          const main = editor.Components.getSymbols().find(main => main.getId() === capture.components.get(operation.component));
          if (!main || !canNestComponent(editor, parent, main) || !editor.Components.canMove(parent, main, at).result)
            throw new Error('Ese componente no se puede insertar en el lugar elegido.');
          if (containsExecutableContent(main)) throw new Error('El componente contiene código que debe gestionarse desde el editor.');
          const instance = editor.Components.addSymbol(main);
          if (!instance || !parent.append(instance, { at }).includes(instance)) throw new Error('No se pudo insertar el componente.');
          changes.push({ label: 'Insertar componente «' + main.getName() + '»', detail: place });
          break;
        }
        const fragment = fragments.get(index);
        const definition = operation.kind === 'insert-block' ? makeCoreBlock(editor, operation.block) : fragment && fragmentDefinition(editor, fragment.node);
        if (!definition || !definitionFits(editor, { parent, at }, definition)) throw new Error('Elige un contenedor compatible con este elemento.');
        const added = parent.append(definition, { at })[0];
        if (!added) throw new Error('No se pudo insertar el elemento.');
        if (operation.kind === 'insert-block') {
          changes.push({ label: 'Insertar «' + (designBlocks.find(block => block.id === operation.block)?.label ?? added.getName()) + '»', detail: place });
        } else if (fragment) {
          applyFragmentStyles(editor, added, fragment.node);
          addImageAssets(editor, fragment.assets);
          if (operation.motion) {
            const motion = makeInteraction('scroll', operation.name, operation.motion);
            for (const action of motion.actions) {
              action.from = action.property === 'opacity' ? 70 : 12;
              action.duration = .4;
            }
            added.set('formaInteractions', [motion]);
          }
          changes.push({ label: 'Agregar sección «' + operation.name + '»', detail: place });
          if (operation.reusableName) makeComponent(added, operation.reusableName);
        }
        break;
      }
    }
  }
  return { changes, interactionOwner: interactionOwner === root || interactionOwner?.parents().includes(root) ? interactionOwner : undefined };
}
