import type { SiteFormField } from '../shared/aiLayout';
import { selectCollectionAttribute } from '../shared/elementBindings';
import { element, type ElementNode } from './model';

type NativeFormField = SiteFormField | (Omit<SiteFormField, 'type'> & (
  { type: 'select'; choices: readonly string[]; collectionId?: string } | { type: 'date'; fromToday?: boolean }
));

export function nativeSiteForm(id: string, formName: string, fields: readonly NativeFormField[], submitLabel: string): ElementNode {
  const children = fields.map(field => {
    const { type, name, label, required } = field;
    const fieldId = id + '-' + name;
    const attrs = { id: fieldId, name, ...(required && { required: '' }) };
    const autocomplete = type === 'email' ? 'email' : type === 'text' && (name === 'name' || name === 'nombre') ? 'name' : undefined;
    const control = field.type === 'select'
      ? element('select', label, { classes: ['form-input'], attrs: {
        ...attrs, ...(field.collectionId && { [selectCollectionAttribute]: field.collectionId }),
      }, children: field.choices.map(choice =>
        element('option', choice, { text: choice, attrs: { value: choice } })) })
      : element(type === 'textarea' ? 'textarea' : 'input', label, { classes: ['form-input'], attrs: {
        ...attrs, ...(type === 'textarea' ? { rows: '4' } : { type }), ...(autocomplete && { autocomplete }),
        ...(field.type === 'date' && field.fromToday && { 'data-date-from-today': '' }),
      } });
    return element('div', label, { classes: ['form-field'], children: [
      element('label', label, { text: label, attrs: { for: fieldId } }),
      control,
    ] });
  });
  children.push(element('button', submitLabel, { text: submitLabel, classes: ['site-cta'], attrs: { type: 'submit' } }));
  return element('form', formName, { classes: ['contact-form'], children, attrs: { method: 'post', 'data-form-name': formName } });
}
