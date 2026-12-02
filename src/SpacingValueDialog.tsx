import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownToLine, RotateCcw } from 'lucide-react';
import { BindingDot } from './BindingDot';
import { usePopoverPosition } from './DashboardPopover';
import { validCssValue } from './model';
import { numericLength, singleSide, spacingLabel, spacingProperty, type Modifiers, type SpacingControl } from './spacing';
import { controlTip } from './controlTip';

const presets = [0, 10, 20, 40, 60, 100, 140, 220];
const units = ['px', '%', 'em', 'rem', 'vw', 'vh'];

export function SpacingValueDialog({ control, button, initial, frameDocument, onPreview, onCommit, onClose, onVariable }: {
  control: SpacingControl; button: HTMLButtonElement; initial: string; frameDocument?: Document;
  onPreview: (value: string | undefined, modifiers: Modifiers) => void;
  onCommit: (value: string, modifiers: Modifiers) => boolean;
  onClose: (restoreFocus: boolean) => void; onVariable?: () => void;
}) {
  const parsed = numericLength(initial), label = spacingLabel(control);
  const [text, setText] = useState(parsed ? String(parsed.amount) : initial);
  const [unit, setUnit] = useState(parsed?.unit ?? 'px');
  const [invalid, setInvalid] = useState(false);
  const draft = useRef<{ value: string; modifiers: Modifiers }>(undefined);
  const closed = useRef(false);
  const panel = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null);
  const anchor = useRef(button.closest<HTMLElement>('.spacing-diagram') ?? button);
  usePopoverPosition(true, anchor, panel, true, Math.min(256, anchor.current.offsetWidth), 240);
  useLayoutEffect(() => { field.current?.focus({ preventScroll: true }); field.current?.select(); }, []);

  function read(input: string, suffix: string) {
    const value = input.trim();
    return /^-?(?:\d+\.?\d*|\.\d+)$/.test(value) ? value + suffix : value;
  }
  function valid(value: string) {
    return !value || (validCssValue(value) && CSS.supports(spacingProperty(control), value));
  }
  function change(input: string, suffix: string, modifiers: Modifiers = singleSide) {
    setText(input); setUnit(suffix); setInvalid(false);
    const value = read(input, suffix);
    draft.current = { value, modifiers };
    onPreview(value && valid(value) ? value : undefined, modifiers);
  }
  function finish(restore: boolean, save: boolean, value = draft.current?.value, modifiers = draft.current?.modifiers ?? singleSide) {
    if (closed.current) return;
    if (save && value !== undefined) {
      if (!valid(value)) {
        if (restore) { setInvalid(true); field.current?.focus(); return; }
      } else if (!onCommit(value, modifiers)) return;
    }
    closed.current = true; onClose(restore);
  }
  const outside = useRef(() => finish(false,true));
  outside.current = () => finish(false,true);
  useEffect(() => {
    const leave = (event: Event) => {
      if (!panel.current?.contains(event.target as Node) && !button.contains(event.target as Node)) outside.current();
    };
    document.addEventListener('pointerdown',leave,true);
    document.addEventListener('focusin',leave,true);
    frameDocument?.addEventListener('pointerdown',leave,true);
    return () => {
      document.removeEventListener('pointerdown',leave,true);
      document.removeEventListener('focusin',leave,true);
      frameDocument?.removeEventListener('pointerdown',leave,true);
    };
  }, [button,frameDocument]);
  const amount = numericLength(text)?.amount ?? 0;
  const extent = Math.max(['em','rem'].includes(unit) ? 12 : 220, Math.ceil(Math.abs(amount)));
  return createPortal(<div ref={panel} role="dialog" aria-label={'Ajustar ' + label.toLowerCase()} className="spacing-value-dialog"
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(true,false); }
      if (event.key === 'Enter' && event.target === field.current) {
        event.preventDefault(); finish(true,true,draft.current?.value,event);
      }
    }}>
    <div className="spacing-dialog-values">
      <ArrowDownToLine className={'spacing-direction direction-' + control.side} size={14} aria-hidden="true" />
      <input type="range" aria-label={label + ' con deslizador'} min={control.kind === 'padding' ? 0 : -extent} max={extent}
        step={['em','rem'].includes(unit) ? .1 : 1} value={amount} onChange={event => change(event.target.value,unit)} />
      <div className="spacing-exact">
        {onVariable && <button type="button" className="var-link style-variable-trigger" aria-label={'Vincular variable a ' + label.toLowerCase()}
          {...controlTip("Vincular variable")} aria-haspopup="dialog" onClick={onVariable}><BindingDot /></button>}
        <input type="text" ref={field} aria-label={label} aria-invalid={invalid || undefined} value={text}
          onChange={event => {
            const raw = event.target.value, length = numericLength(raw);
            if (length && /[a-z%]$/i.test(raw) && valid(raw)) change(String(length.amount),length.unit);
            else change(raw,unit);
          }} autoComplete="off" spellCheck={false} />
        <select aria-label={'Unidad de ' + label.toLowerCase()} value={unit} onChange={event => change(String(amount),event.target.value)}>
          {(units.includes(unit) ? units : [...units,unit]).map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </div>
    </div>
    {invalid && <p role="alert" className="spacing-error">Introduce un valor válido para {label.toLowerCase()}.</p>}
    <div className="spacing-presets" role="group" aria-label="Valores predefinidos">
      {presets.map(value => <button key={value} type="button" aria-label={value + ' ' + unit}
        onClick={event => finish(true,true,value + unit,event)}>{value}</button>)}
    </div>
    <div className="spacing-dialog-footer">
      <button type="button" onClick={() => finish(true,true,'')}><RotateCcw size={13} />Restablecer</button>
      <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌥' : 'Alt'} + clic</kbd>
    </div>
  </div>, button.closest('#root') ?? document.body);
}
