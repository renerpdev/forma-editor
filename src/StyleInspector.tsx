import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight,
  ChevronsUpDown, Component as ComponentIcon, Crop, Eye, EyeOff, Hash, Minus, Plus, Tag, X, AlignStartVertical, AlignEndVertical, Columns2, Strikethrough, Underline, ArrowUpToLine,
} from 'lucide-react';
import { breakpoints, classNamePattern, resolveValue, type Device, type ElementNode, type Project, type Rules, type Styles } from './model';
import { cascadeDevices } from '../shared/breakpoints';

import { Backgrounds, Borders, Effects } from './StyleAppearance';
import { cascade, cssDeclarationError, FontFamilyField, More, PropertyColor, PropertyField, PropertyOptions, PropertySelect, Section, StyleContext, type Option } from './StyleInputs';
import { installedFontForValue, siteFontValue } from './siteFontStyles';
import { boundVariableId, collectionsOf, variableReference } from './designVariables';
import { StyleVariablePicker, VariableModes } from './StyleVariablePicker';
import { Variables } from './StyleVariables';
import { SpacingSection } from './SpacingSection';
import { StyleLayout } from './StyleLayout';
import type { TrackProperty } from './gridTracks';
import { authoredFlexGaps } from './flexGaps';
import { elementStyleCapabilities } from './elementStyleCapabilities';
import { resolvedStyleKeyword, styleBoxContext } from './styleBoxContext';
import { stylePropertyRestriction } from './stylePropertySupport';
import { CustomStyleProperties } from './CustomStyleProperties';
import type { CaptureStyleUndo, ChangeStyleRules, StartStylePreview } from './stylePreview';
import type { ImageAsset } from './assets';
import { controlTip } from './controlTip';

interface Props {
  node: ElementNode;
  project: Project;
  device: Device;
  element?: HTMLElement;
  shared: boolean;
  modeTokens: string;
  onMode: (collectionId: string, modeId: string) => void;
  onOpenVariables: (resume?: () => void) => void;
  styleChoice: string | null;
  variantStyleName?: string;
  onChooseStyle: (name: string) => void;
  onRules: ChangeStyleRules;
  readRules: (scope: string) => Rules | undefined;
  classNames: readonly string[];
  onStylePreview: StartStylePreview;
  onClass: (name: string, remove?: boolean) => void;
  onNotify: (message: string) => void;
  assets: ImageAsset[];
  registerImage: (file: File) => Promise<string>;
}

const overflowOptions: Option[] = [
  { value: 'visible', label: 'Visible', icon: Eye }, { value: 'hidden', label: 'Ocultar', icon: EyeOff },
  { value: 'clip', label: 'Recortar', icon: Crop }, { value: 'scroll', label: 'Desplazar', icon: ChevronsUpDown },
  { value: 'auto', label: 'Auto' },
];
const textAlignment: Option[] = [
  { value: 'left', label: 'Alinear a la izquierda', icon: AlignLeft }, { value: 'center', label: 'Centrar texto', icon: AlignCenter },
  { value: 'right', label: 'Alinear a la derecha', icon: AlignRight }, { value: 'justify', label: 'Justificar texto', icon: AlignJustify },
];
export function StyleInspector({ node, project, device, element, shared, modeTokens, onMode, onOpenVariables, styleChoice: choice, variantStyleName, onChooseStyle, onRules, readRules,
  classNames, onStylePreview, onClass, onNotify, assets, registerImage }: Props) {
  const [, refreshContext] = useState(0);
  useEffect(() => {
    if (!element) return;
    const refresh = () => refreshContext(value => value + 1);
    const size = new ResizeObserver(refresh);
    size.observe(element);
    const attributes = new MutationObserver(refresh);
    attributes.observe(element, { attributes: true, attributeFilter: ['type', 'controls', 'multiple', 'size', 'src', 'alt'] });
    element.addEventListener('load', refresh);
    element.addEventListener('error', refresh);
    return () => {
      size.disconnect(); attributes.disconnect();
      element.removeEventListener('load', refresh); element.removeEventListener('error', refresh);
    };
  }, [element]);
  const [classInput, setClassInput] = useState('');
  const scope = variantStyleName !== undefined || choice === '' ? '' : choice && node.classes.includes(choice) ? choice : node.classes.at(-1) ?? '';
  const targetKey = device + ':' + scope;
  const [pick, setPick] = useState<{ property: string; label: string; target: string }>();
  const { variableCollections } = project;
  const collections = useMemo(() => collectionsOf({ variableCollections }), [variableCollections]);
  const byId = useMemo(() => new Map(collections.flatMap(collection => collection.variables.map(variable => [variable.id, variable] as const))), [collections]);
  const rules = scope ? readRules(scope) ?? {} : node.styles;
  const own = rules[device] ?? {};
  const computed = element?.ownerDocument.defaultView?.getComputedStyle(element);
  const profile = elementStyleCapabilities(node, element);
  const declaration = useMemo(() => cascade(rules, device), [rules, device]);
  const gaps = useMemo(() => authoredFlexGaps(rules, device), [rules, device]);
  const probe = useMemo(() => document.createElement('div').style, []);
  function authored(key: string) {
    if (key === 'gap' || key === 'row-gap' || key === 'column-gap') return gaps[key];
    const raw = resolveValue(rules, device, key);
    const expanded = declaration.getPropertyValue(key).trim();
    if (!raw || !expanded || raw === expanded) return expanded || raw;
    // Keep CSS as entered when normalization (e.g. hex to rgb) is the only change.
    probe.cssText = '';
    probe.setProperty(key, raw);
    return probe.getPropertyValue(key).trim() === expanded ? raw : expanded;
  }
  function bound(property: string) {
    if (!byId.size) return;
    const key = boundVariableId(authored(property));
    return key ? byId.get(key) : undefined;
  }
  function gridTemplate(property: TrackProperty): string | undefined {
    const local = authored(property);
    if (local) return local;
    // Preserve source tokens when an element override starts from a shared class.
    // Resolved CSSOM grids include implicit tracks and can turn fr/em/variables into pixels.
    const elementValue = scope && cascade(node.styles, device).getPropertyValue(property);
    if (elementValue) return elementValue;
    const candidates = new Set<string>();
    for (const name of node.classes) {
      if (name === scope || !classNames.includes(name)) continue;
      const value = cascade(readRules(name) ?? {}, device).getPropertyValue(property);
      if (value) candidates.add(value);
    }
    if (candidates.size === 1) return [...candidates][0];
    if (candidates.size > 1 || /\bvar\(/i.test(authored('grid-template') || authored('grid'))) return;
    return element?.computedStyleMap?.().get(property)?.toString()
      ?? (computed?.getPropertyValue(property) === 'none' ? 'none' : undefined);
  }
  const effective = (key: string, fallback = '') => authored(key) || computed?.getPropertyValue(key).trim() || fallback;
  const display = effective('display', ['span', 'a'].includes(node.kind) ? 'inline' : 'block');
  // CSSOM normalizes outer/inner spellings such as "inline flex" without changing the saved rule.
  const layoutDisplay = resolvedStyleKeyword(declaration.display || display, computed?.display);
  const position = resolvedStyleKeyword(effective('position', 'static'), computed?.position);
  function supportContext(display: string, position: string) {
    return { profile, box: styleBoxContext(profile, element, display, position), display, position, computed };
  }
  const context = supportContext(layoutDisplay, position);
  const { box } = context;
  function restriction(key: string, value?: string, target = context): string | undefined {
    return stylePropertyRestriction(key, value, target);
  }
  function setMany(changes: Styles, captureUndo?: CaptureStyleUndo) {
    // A Grid preset changes the formatting context and its tracks in one undoable edit.
    const target = changes.display || changes.position
      ? supportContext(resolvedStyleKeyword(changes.display || layoutDisplay, computed?.display), resolvedStyleKeyword(changes.position || position, computed?.position))
      : context;
    for (const [key, value] of Object.entries(changes)) {
      const reason = restriction(key, value, target) ?? cssDeclarationError(key, value);
      if (reason) { onNotify(reason); return false; }
    }
    onRules(scope, changes, captureUndo);
    return true;
  }
  const variableNames = [...new Set(cascadeDevices(device)
    .flatMap(bp => Object.keys(rules[bp] ?? {}).filter(name => name.startsWith('--'))))];
  const uses = scope && element ? element.ownerDocument.getElementsByClassName(scope).length : undefined;

  function addClass() {
    const name = classInput.trim().replace(/^\./, '');
    if (!classNamePattern.test(name) || Object.hasOwn(Object.prototype, name)) {
      onNotify('Usa un nombre de clase válido, por ejemplo tarjeta-principal.');
      return;
    }
    onClass(name);
    onChooseStyle(name);
    setClassInput('');
  }
  function setCss(key: string, raw: string, pixels = false) {
    const trimmed = raw.trim();
    const font = key === 'font-family' && !/^var\(/i.test(trimmed) && installedFontForValue(project.fonts ?? [],trimmed);
    const value = font ? siteFontValue(font) : pixels && /^-?(?:\d+\.?\d*|\.\d+)$/.test(trimmed) ? `${trimmed}px` : trimmed;
    return setMany({ [key]: value });
  }
  function field(label: string, key: string, fallback: string, pixels = false, options: { list?: string; ariaLabel?: string; suffix?: ReactNode } = {}) {
    return <PropertyField key={targetKey + key} {...options} label={label} name={key} fallback={fallback} pixels={pixels} />;
  }
  const fitted = box.box && profile.objectFit;
  const sizes = box.box || box.width || box.height;
  const textAlign = effective('text-align', 'start');
  const direction = effective('direction', 'ltr');
  const family = installedFontForValue(project.fonts ?? [], authored('font-family'));
  const weights = [...new Set([100,200,300,400,500,600,700,800,900,...(family?.faces.map(face => face.weight) ?? [])])].sort((a,b) => a-b);
  return <StyleContext.Provider value={{ own, authored, gridTemplate, restriction, variables: { bound, pick: (property, label) => {
    if (!restriction(property)) setPick({ property, label, target: targetKey });
  } },
    get: effective, currentDeclaration: () => cascade(readRules(scope) ?? rules, device), computed, element,
    preview: () => onStylePreview(scope), set: setCss, setMany, assets, registerImage }}>
    <section className="inspector-section class-section">
      <div className="scope-heading"><span>{variantStyleName ? 'Estilos de la variante' : 'Selector de estilo'}</span><span data-control-tip={`Estilos de ${breakpoints[device].label.toLowerCase()}`}>{breakpoints[device].label}</span></div>
      {variantStyleName ? <div className="variant-style-target"><ComponentIcon size={14} aria-hidden="true" /><strong data-control-tip={variantStyleName}>{variantStyleName}</strong></div> : <>
      <form className="class-form" onSubmit={(event) => { event.preventDefault(); addClass(); }}>
        <span className="selector-mark" aria-hidden="true"><Tag size={14} /></span>
        <input aria-label="Añadir clase CSS" list="forma-classes" value={classInput} placeholder="Seleccionar o crear clase…" onChange={(event) => setClassInput(event.target.value)} />
        <datalist id="forma-classes">{classNames.filter(name => !node.classes.includes(name)).map(name => <option value={name} key={name} />)}</datalist>
        <button type="submit" className="icon-button" aria-label="Aplicar clase" data-control-tip="Aplicar clase" disabled={!classInput.trim()}><Plus size={14} /></button>
      </form>
      <div className="class-controls" role="group" aria-label="Destino de los estilos">
        <button type="button" className={`scope-local${!scope ? ' active' : ''}`} aria-pressed={!scope} onClick={() => onChooseStyle('')} {...controlTip(shared ? 'Editar este elemento en todas las instancias' : 'Aplicar estilos solo a este elemento')}>
          <Hash size={11} />Elemento
        </button>
        {node.classes.map((name) => <span key={name} className={`class-chip${scope === name ? ' active' : ''}`}>
          <button type="button" aria-pressed={scope === name} onClick={() => onChooseStyle(name)} {...controlTip(`Editar .${name} en todo el sitio`)}>.{name}</button>
          <button type="button" aria-label={`Quitar clase ${name}`} onClick={() => onClass(name, true)}><X size={10} /></button>
        </span>)}
      </div>
      {uses !== undefined && <small className="scope-usage">{uses} {uses === 1 ? 'elemento con esta clase' : 'elementos con esta clase'} en la página</small>}
      </>}
    </section>
    {!variantStyleName && <VariableModes collections={collections} tokens={modeTokens} onMode={onMode} onOpen={() => onOpenVariables()} />}
    {pick && pick.target === targetKey && !restriction(pick.property) && <StyleVariablePicker property={pick.property} label={pick.label} collections={collections} current={bound(pick.property)}
      onChoose={variable => { if (setCss(pick.property, variableReference(variable))) setPick(undefined); }}
      onUnlink={() => { const current = bound(pick.property); if (current && setCss(pick.property, current.value)) setPick(undefined); }}
      onOpen={() => { setPick(undefined); onOpenVariables(() => setPick(pick)); }} onClose={() => setPick(undefined)} />}
    <Variables key={'vars' + targetKey} names={variableNames} />
    <StyleLayout display={display} layoutDisplay={layoutDisplay} profile={profile} item={box.item ?? (box.gridPlacement ? 'grid' : undefined)}
      verticalAlign={box.verticalAlign} targetKey={targetKey} />
    {(box.margin.length > 0 || box.padding.length > 0) && <SpacingSection key={targetKey}
      marginSides={box.margin} paddingSides={box.padding} autoMargins={box.autoMargins} />}
    {(sizes || box.overflow) && <Section name="Tamaño">
      {sizes && <div className="dimension-grid size-dimensions">
        {field('Ancho', 'width', 'auto', true)}{field('Alto', 'height', 'auto', true)}
        {box.box && field('Mín. ancho', 'min-width', 'auto', true, { ariaLabel: 'Ancho mínimo' })}
        {box.box && field('Mín. alto', 'min-height', 'auto', true, { ariaLabel: 'Alto mínimo' })}
        {box.box && field('Máx. ancho', 'max-width', 'none', true, { ariaLabel: 'Ancho máximo' })}
        {box.box && field('Máx. alto', 'max-height', 'none', true, { ariaLabel: 'Alto máximo' })}
      </div>}
      {(box.box || box.overflow) && <PropertyOptions name="overflow" label="Overflow" ariaLabel="Desbordamiento" fallback="visible" options={overflowOptions} />}
      {(box.box || box.overflow) && <details className="extra-controls"><summary><Plus size={12} /><Minus size={12} /> Más opciones de tamaño</summary>
        <div>{box.box && field('Proporción', 'aspect-ratio', 'auto')}
          {box.box && <PropertySelect name="box-sizing" label="Modelo de caja" fallback="content-box" options={[['border-box', 'Border box'], ['content-box', 'Content box']]} />}
          {(['x', 'y'] as const).map(axis => <PropertySelect key={axis} name={'overflow-' + axis} label={'Overflow ' + axis.toUpperCase()} fallback="visible" options={overflowOptions.map(o => [o.value, o.label])} />)}
          {fitted && <><PropertySelect name="object-fit" label="Ajuste" fallback="fill" options={['fill', 'contain', 'cover', 'none', 'scale-down'].map(v => [v, v])} />
            {field('Encuadre', 'object-position', '50% 50%')}</>}
        </div>
      </details>}
    </Section>}
    {box.box && <Section name="Posición">
      <PropertySelect name="position" label="Posición" fallback="static"
        options={[['static', 'Estática'], ['relative', 'Relativa'], ['absolute', 'Absoluta'], ['sticky', 'Adherente'], ['fixed', 'Fija']]} />
      {position !== 'static' && <div className="dimension-grid">{field('Arriba', 'top', 'auto', true)}{field('Derecha', 'right', 'auto', true)}{field('Abajo', 'bottom', 'auto', true)}{field('Izquierda', 'left', 'auto', true)}</div>}
      {field('Capa', 'z-index', 'auto')}
      <More label="Flotación y despeje">
        <PropertyOptions name="float" label="Flotar" fallback="none" options={[{ value: 'none', label: 'Sin flotación', icon: X }, { value: 'left', label: 'Flotar a la izquierda', icon: AlignStartVertical }, { value: 'right', label: 'Flotar a la derecha', icon: AlignEndVertical }]} />
        <PropertyOptions name="clear" label="Despejar" fallback="none" options={[{ value: 'none', label: 'Sin despeje', icon: X }, { value: 'left', label: 'Despejar izquierda', icon: AlignStartVertical }, { value: 'right', label: 'Despejar derecha', icon: AlignEndVertical }, { value: 'both', label: 'Despejar ambos lados', icon: Columns2 }]} />
      </More>
    </Section>}
    {profile.typography !== 'none' && profile.rendered && <Section name="Tipografía" className="typography-section">
      <FontFamilyField key={targetKey+'font-family'} fonts={project.fonts} />
      {field('Peso', 'font-weight', '400', false, { list: 'forma-font-weights' })}
      <datalist id="forma-font-weights">{weights.map(weight => <option key={weight} value={weight} />)}</datalist>
      <div className="style-fields typography-measures">
        {field('Tamaño', 'font-size', '16px', true)}
        {field('Línea', 'line-height', 'normal', false, { ariaLabel: 'Interlineado' })}
      </div>
      <PropertyColor label="Color" name="color" fallback="#222923" pickerLabel="Elegir color de texto" />
      <PropertyOptions name="text-align" label="Alinear" ariaLabel="Alineación del texto" fallback="start" options={textAlignment}
        value={textAlign === 'start' ? (direction === 'rtl' ? 'right' : 'left') : textAlign === 'end' ? (direction === 'rtl' ? 'left' : 'right') : textAlign} />
      <PropertyOptions label="Decoración" name="text-decoration-line" fallback="none" options={[
        { value: 'none', label: 'Sin decoración', icon: X }, { value: 'line-through', label: 'Tachado', icon: Strikethrough },
        { value: 'underline', label: 'Subrayado', icon: Underline }, { value: 'overline', label: 'Línea superior', icon: ArrowUpToLine }]} />
      <More label="Más opciones de texto">
        <PropertySelect name="font-style" label="Estilo" fallback="normal" options={[['normal', 'Normal'], ['italic', 'Cursiva'], ['oblique', 'Oblicua']]} />
        <PropertySelect name="text-transform" label="Caja" fallback="none" options={[['none', 'Original'], ['uppercase', 'Mayúsculas'], ['lowercase', 'Minúsculas'], ['capitalize', 'Inicial mayúscula']]} />
        {field('Letras', 'letter-spacing', 'normal', true)}{field('Palabras', 'word-spacing', 'normal', true)}{field('Sangría', 'text-indent', '0px', true)}
        <PropertySelect name="white-space" label="Espacios" fallback="normal" options={['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line', 'break-spaces'].map(v => [v, v])} />
        <PropertySelect name="overflow-wrap" label="Corte" fallback="normal" options={['normal', 'break-word', 'anywhere'].map(v => [v, v])} />
        <PropertySelect name="text-decoration-style" label="Trazo" fallback="solid" options={['solid', 'double', 'dotted', 'dashed', 'wavy'].map(v => [v, v])} />
        <PropertyColor name="text-decoration-color" label="Color de línea" pickerLabel="Elegir color de decoración" />
        {field('Grosor', 'text-decoration-thickness', 'auto', true)}
      </More>
    </Section>}
    {box.box && <><Backgrounds key={'bg' + targetKey} /><Borders key={'border' + targetKey} /></>}
    {profile.rendered && <Effects key={'effects' + targetKey} box={box.box} painted={box.box || box.svgGraphic} transforms={box.transform} />}
    <CustomStyleProperties key={'properties:' + targetKey} />
  </StyleContext.Provider>;
}
