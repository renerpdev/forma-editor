import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Minus, Plus, type LucideIcon } from 'lucide-react';
import { BindingDot } from './BindingDot';
import { EditField, SelectField } from './fields';
import { cssKeyPattern, validCssValue, type Device, type Rules, type Styles } from './model';
import { cascadeDevices } from '../shared/breakpoints';
import { compatibleTypes, type DesignVariable } from './designVariables';
import type { ImageAsset } from './assets';
import type { CaptureStyleUndo, StylePreview } from './stylePreview';
import { numericLength } from './spacing';
import type { SiteFontFamily } from '../shared/siteFonts';
import { installedFontForValue, siteFontValue } from './siteFontStyles';
import type { TrackProperty } from './gridTracks';

export interface StyleBinding {
  own: Styles;
  variables?: {
    bound: (property: string) => DesignVariable | undefined;
    pick: (property: string, label: string) => void;
  };
  authored: (property: string) => string;
  restriction: (property: string, value?: string) => string | undefined;
  gridTemplate: (property: TrackProperty) => string | undefined;
  get: (property: string, fallback?: string) => string;
  currentDeclaration?: () => CSSStyleDeclaration;
  computed?: CSSStyleDeclaration;
  element?: HTMLElement;
  preview: () => StylePreview | undefined;
  set: (property: string, value: string, pixels?: boolean) => boolean;
  setMany: (changes: Styles, captureUndo?: CaptureStyleUndo) => boolean;
  assets: ImageAsset[];
  registerImage: (file: File) => Promise<string>;
}
export const StyleContext = createContext<StyleBinding | null>(null);
export function useStyle() {
  const style = useContext(StyleContext);
  if (!style) throw new Error('Falta el contexto del inspector de estilos.');
  return style;
}

export function LayoutLabel({ children, properties }: { children: string; properties: string[] }) {
  const { own } = useStyle();
  const set = properties.some(property => Object.hasOwn(own, property));
  return <span className="layout-property-label" data-set={set || undefined} data-control-tip={set ? children + ' · Definido en este breakpoint' : children}>{children}</span>;
}

export function cascade(rules: Rules, device: Device) {
  const declaration = document.createElement('div').style;
  for (const breakpoint of cascadeDevices(device)) {
    for (const [key, value] of Object.entries(rules[breakpoint] ?? {})) declaration.setProperty(key, value);
  }
  return declaration;
}

export function cssDeclarationError(name: string, value?: string) {
  if (!cssKeyPattern.test(name) || (value && (!validCssValue(value) || (!name.startsWith('--') && !CSS.supports(name, value)))))
    return 'Revisa la propiedad CSS «' + name + '», el valor y sus unidades.';
}

export function Section({ name, children, open = true, action, className = '' }: { name: string; children: ReactNode; open?: boolean; action?: ReactNode; className?: string }) {
  const section = <details className={'inspector-section style-section ' + className} open={open}><summary>{name}<ChevronDown size={13} /></summary>
    <div className="style-fields">{children}</div></details>;
  return action ? <div className="style-section-with-action">{section}<div className="style-section-action">{action}</div></div> : section;
}
export function More({ label, children }: { label: string; children: ReactNode }) {
  return <details className="extra-controls"><summary><Plus size={12} /><Minus size={12} />{label}</summary><div>{children}</div></details>;
}
export type Option = { value: string; label: string; icon?: LucideIcon; disabled?: boolean; hint?: string };
export function Options({ label, value, options, onChange, disabledReason }: { label: string; value: string; options: Option[]; onChange: (value: string) => void; disabledReason?: string }) {
  return <div className="style-options" role="group" aria-label={label} data-control-tip={disabledReason}>
    {options.map(({ value: key, label: name, icon: Icon, disabled, hint }) => <button type="button" key={key}
      aria-label={name} data-control-tip={disabledReason || hint || name} aria-description={disabledReason || hint} disabled={!!disabledReason || disabled} aria-pressed={!disabledReason && !disabled && value === key} onClick={() => onChange(key)}>
      {Icon ? <Icon size={15} strokeWidth={1.65} /> : name}
    </button>)}
  </div>;
}
export function PropertyOptions({ label, name, options, fallback, ariaLabel, value }: { label: string; name: string; options: Option[]; fallback: string; ariaLabel?: string; value?: string }) {
  const style = useStyle();
  const choices = options.map(option => {
    const reason = style.restriction(name, option.value) ?? cssDeclarationError(name, option.value);
    return reason ? { ...option, disabled: true, hint: reason } : option;
  });
  return <div className="control-row"><span data-control-tip={style.restriction(name) ?? ariaLabel ?? label}>{label}</span><Options label={ariaLabel ?? label} value={value ?? style.get(name, fallback)} options={choices}
    onChange={value => style.set(name, value)} /></div>;
}
export function PropertySelect({ label, name, options, fallback }: { label: string; name: string; options: readonly (readonly [string, string])[]; fallback: string }) {
  const style = useStyle();
  const current = style.get(name, fallback);
  return <SelectField label={label} ariaLabel={label} disabledReason={style.restriction(name)} value={current} onChange={value => style.set(name, value)}>
    {style.own[name] !== undefined && <option value="">Restablecer</option>}
    {options.every(([key]) => key !== current) && <option value={current}>{current}</option>}
    {options.map(([key, title]) => {
      const reason = style.restriction(name, key) ?? cssDeclarationError(name, key);
      return <option key={key} value={key} disabled={!!reason} title={reason}>{title}</option>;
    })}
  </SelectField>;
}
function VariableButton({ property, label, variable }: { property: string; label: string; variable?: DesignVariable }) {
  const style = useStyle();
  const variables = style.variables;
  if (!variables) return null;
  const hint = variable ? label + ' · ' + variable.name + ' (' + variable.value + ')' : 'Vincular variable a ' + label.toLowerCase();
  const reason = style.restriction(property);
  return <button type="button" className={variable ? 'var-chip' : 'var-link style-variable-trigger'} aria-label={hint} data-control-tip={reason ?? hint}
    disabled={!!reason} aria-description={reason} aria-haspopup="dialog" onClick={() => variables.pick(property, label)}>
    <BindingDot />{variable && <span>{variable.name}</span>}
  </button>;
}

export function PropertyField({ label, name, fallback = '', placeholder, pixels = false, list, ariaLabel, bindingLabel, suffix, className = '' }: {
  label: string; name: string; fallback?: string; placeholder?: string; pixels?: boolean; list?: string; ariaLabel?: string; bindingLabel?: string; suffix?: ReactNode; className?: string;
}) {
  const style = useStyle();
  const local = style.own[name] !== undefined;
  const link = style.variables && compatibleTypes(name).length > 0;
  const variable = link ? style.variables?.bound(name) : undefined;
  const reason = style.restriction(name);
  const classes = className + (local ? ' is-set' : '');
  if (variable) return <div className={'field ' + classes} data-control-tip={reason} data-unavailable={reason ? true : undefined}><span className="field-label" data-control-tip={reason ?? ariaLabel ?? label}>{label}</span>
    <VariableButton property={name} label={bindingLabel ?? ariaLabel ?? label} variable={variable} /></div>;
  return <EditField label={label} list={list} ariaLabel={ariaLabel ?? label} className={classes} disabledReason={reason}
    suffix={link ? <>{suffix}<VariableButton property={name} label={bindingLabel ?? ariaLabel ?? label} /></> : suffix}
    value={local ? style.authored(name) : ''} placeholder={placeholder ?? style.get(name, fallback)} onChange={value => style.set(name, value, pixels)} />;
}

const systemFonts = ['system-ui, sans-serif', 'Arial, sans-serif', 'Georgia, serif', 'Inter, sans-serif', 'Verdana, sans-serif', 'monospace'];

export function FontFamilyField({ fonts }: { fonts?: SiteFontFamily[] }) {
  const style = useStyle(), id = useId();
  const [custom, setCustom] = useState(false);
  const name = 'font-family', own = style.own[name] !== undefined, value = style.authored(name);
  const reason = style.restriction(name);
  if (!fonts?.length || style.variables?.bound(name)) return <>
    <PropertyField label="Fuente" name={name} fallback="system-ui" list={id+'-fonts'} />
    <datalist id={id+'-fonts'}>{systemFonts.map(font => <option key={font} value={font} />)}</datalist>
  </>;
  const installed = installedFontForValue(fonts,value);
  const current = installed ? 'site:'+installed.id : systemFonts.includes(value) ? value : 'custom';
  const selected = custom ? 'custom' : own ? current : '';
  function choose(option: string) {
    setCustom(option === 'custom');
    if (option === 'custom') return;
    const family = fonts?.find(item => 'site:'+item.id === option);
    style.set(name, family ? siteFontValue(family) : option);
  }
  return <>
    <div className={'field'+(own ? ' is-set' : '')}>
      <label htmlFor={id} className="field-label">Fuente</label>
      <span className="site-font-choice" data-control-tip={reason}><select id={id} value={selected} disabled={!!reason} aria-description={reason} onChange={event => choose(event.target.value)}>
        <option value="">Heredar</option>
        <optgroup label="Fuentes del sitio">{fonts.map(family => <option key={family.id} value={'site:'+family.id}>{family.name}</option>)}</optgroup>
        <optgroup label="Fuentes del sistema">{systemFonts.map(font => <option key={font} value={font}>{font}</option>)}</optgroup>
        <option value="custom">Personalizada…</option>
      </select><VariableButton property={name} label="Fuente" /></span>
    </div>
    {selected === 'custom' && <EditField label="Familia CSS personalizada" ariaLabel="Familia CSS personalizada" disabledReason={reason} value={own ? value : ''}
      placeholder="Arial, sans-serif" onChange={text => { if (style.set(name,text)) setCustom(false); }} />}
  </>;
}

export function hexColor(value: string) {
  if (/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value)) return value.slice(0, 7);
  if (/^#[\da-f]{3,4}$/i.test(value)) return '#' + [...value.slice(1, 4)].map(c => c + c).join('');
  const rgb = value.match(/^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)/i);
  return rgb ? '#' + rgb.slice(1, 4).map(channel => Math.min(255, Number(channel)).toString(16).padStart(2, '0')).join('') : '';
}
export function PropertyColor({ label, name, fallback = 'currentColor', pickerLabel }: { label: string; name: string; fallback?: string; pickerLabel?: string }) {
  const style = useStyle();
  const hint = pickerLabel ?? 'Elegir ' + label.toLowerCase();
  const reason = style.restriction(name);
  return <PropertyField label={label} name={name} fallback={fallback} bindingLabel={hint.replace(/^Elegir /i, '')} suffix={<input type="color" className="color-swatch" aria-label={hint} data-control-tip={hint}
    disabled={!!reason} aria-description={reason} value={hexColor(style.get(name, fallback)) || hexColor(style.computed?.getPropertyValue(name) ?? '') || '#000000'} onChange={e => style.set(name, e.target.value)} />} />;
}

const numeric = /^-?(?:\d+\.?\d*|\.\d+)$/;
const rangeKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']);
interface LengthSliderBinding {
  value: string;
  ariaLabel: string;
  exactLabel: string;
  commit: (value: string) => void;
}
export function PropertySlider({ name, label, percent = false, length }: { name: string; label: string; percent?: boolean; length?: LengthSliderBinding }) {
  const style = useStyle();
  const id = useId();
  const reason = style.restriction(name);
  const [draft, setDraft] = useState<number>();
  const pending = useRef<number>(undefined);
  const preview = useRef<StylePreview>(undefined);
  const pointer = useRef<'active' | 'cancelled'>(undefined);
  const raw = length?.value ?? style.get(name, percent ? '1' : '0px');
  const measured = length && numericLength(raw);
  const unit = measured?.unit ?? 'px';
  const amount = length ? measured?.amount ?? (raw === 'normal' ? 0 : undefined)
    : percent ? (numeric.test(raw) ? Number(raw) * 100 : /^\d*\.?\d+%$/.test(raw) ? parseFloat(raw) : undefined)
    : /^\d*\.?\d+(px)?$/.test(raw) ? parseFloat(raw) : undefined;
  const asCss = (number: number) => percent ? String(number / 100) : number + unit;
  function clearPreview() {
    preview.current?.clear();
    preview.current = undefined;
    pending.current = undefined;
  }
  useEffect(() => clearPreview, []);
  useEffect(() => { if (reason) discard(); }, [reason]);
  function stage(value: number) {
    if (reason || pointer.current === 'cancelled') return;
    pending.current = value;
    setDraft(value);
    preview.current ??= style.preview();
    preview.current?.set({ [name]: asCss(value) });
  }
  function commit() {
    const value = pending.current;
    if (value === undefined || reason) return;
    clearPreview();
    setDraft(undefined);
    if (length) length.commit(asCss(value));
    else style.set(name, asCss(value));
  }
  function discard() {
    clearPreview();
    setDraft(undefined);
  }
  const displayedAmount = draft ?? amount;
  const shown = length ? (draft === undefined ? raw : asCss(draft)) : displayedAmount === undefined ? raw
    : String(Math.round(displayedAmount * 100) / 100) + (percent ? '%' : unit);
  const controlLabel = length?.ariaLabel ?? label;
  const fractionalUnit = length && unit !== 'px' && unit !== '%';
  const decimals = length ? (String(amount).split('.')[1]?.length ?? 0) : 0;
  const step = Math.min(fractionalUnit ? 0.1 : 1, 10 ** -decimals);
  const variable = style.variables?.bound(name);
  if (variable) return <div className="control-row" data-control-tip={reason}><span data-control-tip={reason ?? controlLabel}>{label}</span><VariableButton property={name} label={controlLabel} variable={variable} /></div>;
  return <div className="property-slider control-row" data-control-tip={reason} data-set={Object.hasOwn(style.own, name) || undefined}><label htmlFor={id} className="field-label" data-control-tip={reason ?? controlLabel}>{label}</label><div>
    <input id={id} type="range" min="0" max={percent ? 100 : Math.max(fractionalUnit ? 10 : 100, amount ?? 0)} step={step} aria-label={controlLabel + ' con deslizador'}
      disabled={!!reason || (!!length && amount === undefined)} aria-description={reason} aria-valuetext={length ? shown : undefined}
      data-control-tip={reason ?? (length && amount === undefined ? 'Introduce una medida numérica para usar el deslizador' : undefined)}
      onPointerDown={e => { if (e.isPrimary && e.button === 0) { pointer.current = 'active'; e.currentTarget.setPointerCapture(e.pointerId); } }}
      value={draft ?? amount ?? 0} onChange={e => stage(Number(e.target.value))}
      onPointerUp={e => { if (e.isPrimary) { pointer.current = undefined; commit(); } }}
      onLostPointerCapture={() => { if (pointer.current) { pointer.current = undefined; discard(); } }}
      onPointerCancel={() => { pointer.current = undefined; discard(); }}
      onKeyUp={e => { if (!pointer.current && rangeKeys.has(e.key)) commit(); }} onBlur={() => { if (!pointer.current) commit(); }}
      onKeyDown={e => { if (e.key === 'Escape') { if (pointer.current) pointer.current = 'cancelled'; discard(); } }} />
    <EditField className="compact-value" label={label} disabledReason={reason} ariaLabel={length?.exactLabel ?? (percent ? label + ' en porcentaje' : label + ' exacto')} value={length || draft !== undefined || style.own[name] !== undefined ? shown : ''}
      placeholder={shown} onChange={value => {
        const input = value.trim();
        const entered = input.replace(/%$/, '');
        if (length) length.commit(numeric.test(input) ? input + unit : input);
        else if (percent && numeric.test(entered)) style.set(name, String(Math.min(100, Math.max(0, Number(entered))) / 100));
        else style.set(name, input, !percent);
      }} />
    <VariableButton property={name} label={controlLabel} />
  </div></div>;
}
