import type { ReactNode } from 'react';
import type { CmsFieldTarget, CmsProperty } from '../shared/elementBindings';
import { acceptsRecordSlug } from './cmsValues';
import { BindingDot } from './BindingDot';
import { acceptsField, recordId, recordPage, recordSlug } from './collectionList';
import { DashboardPopover } from './DashboardPopover';
import { SelectField } from './fields';
import type { Collection } from './model';
export function ElementBindingMenu({ property, label, current = '', collection, hasRecordPage, onChange, instance, disabledReason }: {
  property: CmsFieldTarget; label: string; current?: string; collection?: Collection; hasRecordPage?: boolean; disabledReason?: string;
  onChange: (field: string) => void; instance?: { exposed: boolean; onChange: (enabled: boolean) => void };
}) {
  if (!collection && !instance && !current) return null;
  const bound = !!current || !!instance?.exposed;
  if (disabledReason && !bound) return <button type="button" disabled className={'var-link element-binding-trigger bind-' + property}
    data-control-tip={disabledReason} aria-description={disabledReason} aria-label={'Vincular ' + label.toLowerCase()}><BindingDot /></button>;
  const options = collection?.fields.filter(field => acceptsField(property,field)).map(field => ({ value:field.key, label:field.name })) ?? [];
  if (property === 'href' && hasRecordPage) options.unshift({ value:recordPage, label:'Página del registro' });
  if (collection && acceptsRecordSlug(property)) options.push({ value:recordSlug, label:'Slug del registro' });
  if (collection && property === 'attribute-value') options.push({ value:recordId, label:'Identificador del registro' });
  const selected = options.find(option => option.value === current);
  const title = (bound ? 'Editar vínculo de ' : 'Vincular ') + label.toLowerCase();
  return <DashboardPopover trigger={<BindingDot />} triggerLabel={title + (selected ? ' · ' + selected.label : '')}
    triggerClass={'var-link element-binding-trigger bind-' + property + (bound ? ' bound' : '')} panelClass="element-binding-popover"
    panelLabel={title} role="dialog" formControls width={226}>
    {dismiss => <>
      {disabledReason && <p className="muted-note">{disabledReason}</p>}
      {collection && !disabledReason && <SelectField label={'Campo de ' + collection.name} value={current} onChange={value => {
        onChange(value); dismiss();
      }}>
        <option value="">Sin vincular</option>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        {current && !selected && <option value={current} disabled>{current === recordPage ? 'Página del registro' : current} · no disponible</option>}
      </SelectField>}
      {(!collection || disabledReason) && current && <button type="button" className="button secondary" onClick={() => {
        onChange(''); dismiss();
      }}>Quitar vínculo del CMS</button>}
      {instance && <label className="check-line"><input type="checkbox" checked={instance.exposed} disabled={!!disabledReason && !instance.exposed}
        onChange={event => instance.onChange(event.target.checked)} />Editar por instancia</label>}
    </>}
  </DashboardPopover>;
}

export type SettingBinding = (property: CmsProperty, label: string) => ReactNode;
