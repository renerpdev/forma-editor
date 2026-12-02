import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AlignHorizontalSpaceAround } from 'lucide-react';
import { BindingDot } from './BindingDot';
import type { Styles } from './model';
import { Section, useStyle } from './StyleInputs';
import type { StylePreview } from './stylePreview';
import { SpacingValueDialog } from './SpacingValueDialog';
import { affectedSides, dragLength, indicateSpacing, kindLabels, layoutParentBox, numericLength, scrubValue, sideDelta, spacingChanges,
  spacingLabel, spacingProperty, spacingSides, type Modifiers, type SpacingControl, type SpacingKind, type SpacingSide } from './spacing';
import './spacing.css';

interface Drag {
  control: SpacingControl; button: HTMLButtonElement; pointer: number; x: number; y: number;
  delta: number; traveled: boolean; base?: ReturnType<typeof dragLength>; changes?: Styles;
}
export function SpacingSection({ marginSides = spacingSides, paddingSides = spacingSides, autoMargins = true }: {
  marginSides?: readonly SpacingSide[]; paddingSides?: readonly SpacingSide[]; autoMargins?: boolean;
}) {
  const style = useStyle();
  const available = { margin: marginSides, padding: paddingSides };
  const gesture = useRef<Drag>(undefined);
  const preview = useRef<StylePreview>(undefined);
  const [draft, setDraft] = useState<Styles>();
  const [active, setActive] = useState<{ kind: SpacingKind; sides: readonly SpacingSide[] }>();
  const [dialog, setDialog] = useState<{ control: SpacingControl; button: HTMLButtonElement; initial: string }>();
  const dragged = useRef(false);

  function sidesFor(control: SpacingControl, mods: Modifiers) {
    return affectedSides(control.side, mods, available[control.kind]);
  }
  function highlight(kind?: SpacingKind, sides: readonly SpacingSide[] = [], changes?: Styles) {
    if (!sides.length) kind = undefined;
    setActive(kind ? { kind, sides } : undefined);
    const values = kind === 'margin' ? Object.fromEntries(sides.map(side => {
      const key = 'margin-' + side;
      return [key, changes?.[key] ?? style.get(key)];
    })) : undefined;
    indicateSpacing(style.element, kind, sides, values);
  }
  function discard() {
    preview.current?.clear(); preview.current = undefined;
    setDraft(undefined);
  }
  function stage(control: SpacingControl, value: string | undefined, mods: Modifiers) {
    const changes = value === undefined ? {} : spacingChanges(control, value, mods, available[control.kind]);
    preview.current ??= style.preview();
    preview.current?.set(changes);
    setDraft(changes);
    highlight(control.kind, sidesFor(control, mods), changes);
    return changes;
  }
  function scrub(drag: Drag, mods: Modifiers) {
    const { control, delta } = drag, key = spacingProperty(control);
    if (!drag.base) {
      if (Math.abs(delta) < 3 || !style.element) return;
      preview.current ??= style.preview();
      if (!preview.current) return;
      drag.base = dragLength(style.get(key, '0px'), style.element, key);
      dragged.current = true;
    }
    const { amount, factor, unit } = drag.base;
    const next = amount + delta / factor;
    const value = scrubValue(next,unit,control.kind);
    drag.changes = stage(control, delta === 0 && !mods.altKey && !mods.shiftKey ? undefined : value, mods);
  }
  function endDrag(commit: boolean) {
    const drag = gesture.current;
    if (!drag) return;
    gesture.current = undefined;
    if (drag.button.hasPointerCapture(drag.pointer)) drag.button.releasePointerCapture(drag.pointer);
    if (commit && drag.changes && Object.keys(drag.changes).length) style.setMany(drag.changes);
    discard(); highlight();
  }
  const actions = useRef({ scrub, endDrag });
  actions.current = { scrub, endDrag };
  const sideScope = marginSides.join(' ') + '/' + paddingSides.join(' ');
  useEffect(() => {
    setDraft(undefined); setDialog(undefined); setActive(undefined);
    const keys = (event: globalThis.KeyboardEvent) => {
      const drag = gesture.current;
      if (!drag) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); actions.current.endDrag(false); }
      else if (event.key === 'Alt' || event.key === 'Shift') {
        event.preventDefault(); actions.current.scrub(drag, event);
      }
    };
    const blur = () => actions.current.endDrag(false);
    window.addEventListener('keydown', keys, true); window.addEventListener('keyup', keys, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', keys, true); window.removeEventListener('keyup', keys, true);
      window.removeEventListener('blur', blur);
      const drag = gesture.current; gesture.current = undefined;
      if (drag?.button.hasPointerCapture(drag.pointer)) drag.button.releasePointerCapture(drag.pointer);
      preview.current?.clear(); preview.current = undefined; indicateSpacing(style.element);
    };
  }, [style.element, sideScope]);

  function start(event: PointerEvent<HTMLButtonElement>, control: SpacingControl) {
    if (!event.isPrimary || event.button !== 0 || gesture.current || !available[control.kind].includes(control.side)) return;
    event.preventDefault();
    const button = event.currentTarget;
    button.focus({ preventScroll: true }); button.setPointerCapture(event.pointerId);
    dragged.current = false;
    gesture.current = { control, button, pointer: event.pointerId, x: event.clientX, y: event.clientY, delta: 0, traveled: false };
    highlight(control.kind, sidesFor(control, event));
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 3) drag.traveled = true;
    drag.delta = Math.round(sideDelta(drag.control.side, dx, dy));
    scrub(drag, event);
  }
  function release(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    move(event);
    if (!drag.traveled && event.altKey && !event.shiftKey && available[drag.control.kind].includes(drag.control.side))
      style.setMany({ [spacingProperty(drag.control)]: '' });
    endDrag(true);
    if (event.pointerType !== 'touch' && drag.button.matches(':hover')) highlight(drag.control.kind, sidesFor(drag.control, event));
  }
  function open(control: SpacingControl, button: HTMLButtonElement) {
    if (!available[control.kind].includes(control.side)) return;
    setDialog({ control, button, initial: style.get(spacingProperty(control), '0px') });
    highlight(control.kind, [control.side]);
  }
  function close(restoreFocus: boolean) {
    discard(); setDialog(undefined);
    if (restoreFocus) dialog?.button.focus({ preventScroll: true });
    if (dialog?.button.matches(':hover, :focus-visible')) highlight(dialog.control.kind,[dialog.control.side]);
    else highlight();
  }
  function keydown(event: KeyboardEvent<HTMLButtonElement>, control: SpacingControl) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || gesture.current || !available[control.kind].includes(control.side)) return;
    if (event.key === 'F2') { event.preventDefault(); open(control, event.currentTarget); return; }
    const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
    const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
    const step = sideDelta(control.side, dx, dy);
    if (!step || !style.element) return;
    event.preventDefault(); event.stopPropagation();
    const key = spacingProperty(control);
    const { amount, unit, factor } = dragLength(style.get(key), style.element, key);
    const value = amount + step / factor;
    const changes = spacingChanges(control, scrubValue(value,unit,control.kind), event, available[control.kind]);
    style.setMany(changes); highlight(control.kind, sidesFor(control, event), changes);
  }
  function layer(kind: SpacingKind) {
    return <div className={'spacing-layer spacing-' + kind} role="group" aria-label={kindLabels[kind]}>
      <span className="spacing-caption" aria-hidden="true">{kindLabels[kind]}</span>
      {spacingSides.map(side => {
        const control = { kind, side }, key = spacingProperty(control), label = spacingLabel(control);
        if (!available[kind].includes(side)) {
          const reason = 'La distribución actual ignora este lado.';
          return <button key={side} type="button" className="spacing-side" data-side={side} disabled
            aria-label={label} aria-description={reason} data-control-tip={reason} style={{ cursor: 'default' }}>
            <span className="spacing-value">—</span>
          </button>;
        }
        const variable = !draft?.[key] && style.variables?.bound(key);
        const raw = draft?.[key] ?? style.get(key, '0px');
        const length = numericLength(raw);
        const text = variable ? variable.name : raw === 'auto' ? 'Auto' : length?.unit === 'px'
          ? String(style.authored(key) || draft?.[key] ? length.amount : Number(length.amount.toFixed(1))) : raw;
        return <button key={side} type="button" className="spacing-side" data-side={side}
          data-highlight={active?.kind === kind && active.sides.includes(side)} data-set={draft?.[key] !== undefined || style.own[key] !== undefined || style.own[kind] !== undefined}
          aria-label={label} aria-description={raw + '. Arrastra para ajustar. Alt ajusta los lados opuestos y Shift todos los disponibles. Doble clic o Intro para editar el valor.'}
          aria-haspopup="dialog" aria-expanded={dialog?.control.kind === kind && dialog.control.side === side}
          onPointerEnter={e => { if (!gesture.current && !dialog && e.pointerType !== 'touch') highlight(kind, sidesFor(control,e)); }}
          onPointerLeave={() => { if (!gesture.current && !dialog) highlight(); }}
          onFocus={e => { if (!dialog && e.currentTarget.matches(':focus-visible')) highlight(kind,[side]); }}
          onBlur={() => { if (!gesture.current && !dialog) highlight(); }}
          onPointerDown={e => start(e,control)} onPointerMove={e => {
            if (gesture.current) move(e);
            else if (!dialog && !active && e.pointerType !== 'touch') highlight(kind,sidesFor(control,e));
          }} onPointerUp={release}
          onPointerCancel={e => { if (gesture.current?.pointer === e.pointerId) endDrag(false); }}
          onLostPointerCapture={e => { if (gesture.current?.button === e.currentTarget && gesture.current.pointer === e.pointerId) endDrag(false); }}
          onDoubleClick={e => { if (!dragged.current) open(control,e.currentTarget); }}
          onClick={e => { if (e.detail === 0) open(control,e.currentTarget); }} onKeyDown={e => keydown(e,control)}>
          <span className="spacing-value">{variable && <BindingDot />}{text}</span>
        </button>;
      })}
      {kind === 'padding' && <span className="spacing-content" aria-hidden="true" />}
    </div>;
  }
  const auto = { 'margin-left': 'auto', 'margin-right': 'auto' };
  const canCenter = autoMargins && marginSides.includes('left') && marginSides.includes('right');
  const centered = canCenter && style.get('margin-left') === 'auto' && style.get('margin-right') === 'auto';
  const parent = centered && layoutParentBox(style.element);
  const fillsParent = parent && style.element!.offsetWidth >= parent.element.clientWidth -
    parseFloat(parent.style.paddingLeft) - parseFloat(parent.style.paddingRight) - 1;
  return <Section name="Espaciado" action={canCenter && <button type="button" className="icon-button spacing-center" data-active={centered}
    aria-label="Centrar con márgenes automáticos" data-control-tip="Centrar con márgenes automáticos"
    onPointerEnter={() => { if (!dialog && !gesture.current) highlight('margin',['left','right']); }}
    onPointerLeave={() => { if (!dialog && !gesture.current) highlight(); }}
    onFocus={() => highlight('margin',['left','right'])} onBlur={() => highlight()}
    onClick={() => { style.setMany(auto); highlight('margin',['left','right'],auto); }}><AlignHorizontalSpaceAround size={15} /></button>}>
    <div className="spacing-diagram">{layer('margin')}{layer('padding')}</div>
    {fillsParent &&
      <p className="spacing-center-hint">El centrado se aprecia cuando el elemento es más estrecho que su contenedor.</p>}
    {dialog && available[dialog.control.kind].includes(dialog.control.side) && <SpacingValueDialog key={spacingProperty(dialog.control)} {...dialog} frameDocument={style.element?.ownerDocument}
      onPreview={(value, mods) => stage(dialog.control, value, mods)}
      onCommit={(value, mods) => style.setMany(spacingChanges(dialog.control, value, mods, available[dialog.control.kind]))}
      onVariable={style.variables ? () => {
        close(false); style.variables?.pick(spacingProperty(dialog.control),spacingLabel(dialog.control));
      } : undefined} onClose={close} />}
  </Section>;
}
