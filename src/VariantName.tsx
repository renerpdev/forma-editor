import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { ComponentVariant } from './model';
import { controlTip } from './controlTip';

export type VariantNameSurface = 'canvas' | 'navigator' | 'toolbar';
export interface VariantNameTarget { id: string; surface: VariantNameSurface }
export interface VariantNaming {
  target?: VariantNameTarget;
  start: (id: string, surface: VariantNameSurface) => void;
  save: (id: string, value: string) => boolean;
  close: () => void;
}

export function VariantName({ variant, surface, naming, className = '', icon, active, onActivate }: {
  variant: ComponentVariant; surface: VariantNameSurface; naming?: VariantNaming; className?: string;
  icon?: ReactNode; active?: boolean; onActivate?: () => void;
}) {
  const { id, name } = variant;
  const editable = !!id && !!naming;
  const editing = editable && naming.target?.id === id && naming.target.surface === surface;
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const original = useRef(name);
  const finished = useRef(false);
  const restoreFocus = useRef(false);
  const activation = useRef<ReturnType<typeof setTimeout>>(undefined);

  useLayoutEffect(() => {
    if (editing && input.current) {
      original.current = input.current.value;
      finished.current = false;
      input.current.focus();
      input.current.select();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      button.current?.focus({ preventScroll: true });
    }
    return () => clearTimeout(activation.current);
  }, [id, editing]);

  function finish(field: HTMLInputElement, reason: 'enter' | 'escape' | 'blur') {
    if (!naming || finished.current) return;
    const value = field.value.trim();
    if (reason !== 'escape' && value && value !== original.current) {
      const saved = naming.save(id, value);
      if (!saved && reason === 'enter') {
        field.setAttribute('aria-invalid', 'true');
        field.select();
        return;
      }
    }
    finished.current = true;
    restoreFocus.current = reason !== 'blur';
    naming.close();
  }
  function start() {
    clearTimeout(activation.current);
    if (editable) naming.start(id, surface);
  }
  const classes = 'variant-name ' + className;
  if (editing) return <span className={classes + ' variant-name-editing'}>{icon}
    <input key={id} ref={input} type="text" aria-label="Nombre de la variante" defaultValue={name} autoComplete="off"
      onInput={event => event.currentTarget.removeAttribute('aria-invalid')}
      onBlur={event => finish(event.currentTarget, 'blur')} onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
        event.preventDefault();
        finish(event.currentTarget, event.key === 'Enter' ? 'enter' : 'escape');
      }} />
  </span>;
  if (!editable && !onActivate) return <span className={classes}>{icon}<span>{name}</span></span>;
  return <button ref={button} type="button" className={classes} aria-pressed={active}
    aria-keyshortcuts={editable ? 'F2' : undefined} {...controlTip(editable ? 'Doble clic o F2 para cambiar el nombre' : name)}
    onClick={event => {
      if (!onActivate) { if (event.detail === 0) start(); return; }
      if (surface === 'canvas' && editable && event.detail > 0) {
        // Activating a preview replaces its caption with the live frame's caption.
        // Keep this label mounted long enough to receive its native double click.
        clearTimeout(activation.current);
        if (event.detail === 1) activation.current = setTimeout(onActivate, 500);
      } else onActivate();
    }}
    onDoubleClick={editable ? start : undefined} onKeyDown={event => {
      if (editable && event.key === 'F2') { event.preventDefault(); event.stopPropagation(); start(); }
    }}>{icon}<span>{name}</span></button>;
}
