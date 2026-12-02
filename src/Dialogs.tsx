import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';

export function Modal({ title, className, initialFocus, closeDisabled = false, onClose, children }: {
  title: string;
  className?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  closeDisabled?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    initialFocus?.current?.focus();
    return () => element?.close();
  }, [initialFocus]);
  return <dialog ref={dialog} className={className ? `modal ${className}` : 'modal'} aria-label={title}
    onCancel={(event) => { event.preventDefault(); if (!closeDisabled) onClose(); }}>
    <div className="modal-heading"><h2>{title}</h2><button type="button" className="icon-button" aria-label="Cerrar diálogo" disabled={closeDisabled} onClick={onClose}><X size={20} /></button></div>
    {children}
  </dialog>;
}

export function ModalActions({ onClose, label = 'Guardar' }: { onClose: () => void; label?: string }) {
  return <div className="modal-actions">
    <button type="button" className="button secondary" onClick={onClose}>Cancelar</button>
    <button type="submit" className="button primary">{label}</button>
  </div>;
}

export function NameDialog({ title, label, action, initial = '', description, validate, onSave, onClose }: {
  title: string;
  label: string;
  action: string;
  initial?: string;
  description?: string;
  validate?: (name: string) => string | undefined;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState('');
  return <Modal title={title} onClose={onClose}>
    <form onSubmit={event => {
      event.preventDefault();
      const value = name.trim();
      if (!value) return;
      const complaint = validate?.(value);
      if (complaint) setError(complaint);
      else {
        try { onSave(value); }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar el nombre.'); }
      }
    }}>
      <div className="modal-body form-grid">
        {description && <p className="muted-note">{description}</p>}
        <label className="field"><span className="field-label">{label}</span>
          <input autoFocus value={name} onFocus={event => event.currentTarget.select()} onChange={event => { setName(event.target.value); setError(''); }} required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <ModalActions onClose={onClose} label={action} />
    </form>
  </Modal>;
}
