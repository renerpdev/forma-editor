import { useId, useState } from 'react';
import { Plus, RotateCcw } from 'lucide-react';
import { EditField } from './fields';
import { cssDeclarationError, PropertyField, Section, useStyle } from './StyleInputs';
import { controlTip } from './controlTip';

export function CustomStyleProperties() {
  const style = useStyle();
  const [property, setProperty] = useState('');
  const [value, setValue] = useState('');
  const id = useId();
  const key = property.trim(), next = value.trim();
  const reason = key ? style.restriction(key, next || undefined) ?? cssDeclarationError(key, next || undefined) : undefined;
  const description = reason ? id : undefined;
  const canAdd = !!key && !!next && !reason;

  return <Section name="Propiedades personalizadas" className="custom-properties-section" open={false}>
    {Object.entries(style.own).map(([name, stored]) => {
      const unavailable = style.restriction(name, stored);
      if (!unavailable) return <PropertyField key={name} label={name} name={name} />;
      return <EditField key={name} label={name} ariaLabel={name} value={stored} disabledReason={unavailable}
        className="inactive-style-rule" onChange={() => {}} suffix={
          <button type="button" className="icon-button" {...controlTip('Quitar ' + name + ' de este selector')} aria-label={'Restablecer ' + name}
            onClick={() => style.set(name, '')}><RotateCcw size={13} /></button>
        } />;
    })}
    <form className="custom-rule" onSubmit={event => {
      event.preventDefault();
      if (canAdd && style.set(key, next)) { setProperty(''); setValue(''); }
    }}>
      <input aria-label="Propiedad CSS" aria-describedby={description} placeholder="Propiedad CSS" value={property}
        onChange={event => setProperty(event.target.value)} required />
      <input aria-label="Valor CSS" aria-describedby={description} placeholder="Valor" value={value}
        onChange={event => setValue(event.target.value)} required />
      {reason && <small className="style-error" id={id} role="status">{reason}</small>}
      <button className="button secondary" type="submit" disabled={!canAdd} aria-describedby={description}><Plus size={14} /> Añadir propiedad</button>
    </form>
  </Section>;
}
