import { useId, useRef, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { CustomAttribute } from '../shared/elementBindings';
import { htmlElementTag, supportsHtmlAttribute, type HtmlAttributeContext } from '../shared/htmlElementProperties';
import { recordId, recordSlug } from './collectionList';
import { customAttributeName, editableCustomAttribute } from './customElements';
import { ElementBindingMenu } from './ElementBindingMenu';
import { cleanAttributes } from './htmlAttributes';
import type { Collection, ElementNode } from './model';
import { Section } from './StyleInputs';
import { controlTip } from './controlTip';

type Row = { key: string; attribute: CustomAttribute; index?: number };
type Draft = CustomAttribute & { source?: Row };

export function CustomAttributes({ node, element, context, collection, onNode }: {
  node: ElementNode; element?: HTMLElement; context: HtmlAttributeContext; collection?: Collection; onNode: (change: (item: ElementNode) => void) => void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const add = useRef<HTMLButtonElement>(null);
  const inputId = useId();
  const fieldLabel = (key: string | undefined, literal: string) => key
    ? (key === recordSlug ? 'Slug del registro' : key === recordId ? 'Identificador del registro' : collection?.fields.find(field => field.key === key)?.name ?? key) : literal;
  const tag = htmlElementTag(node);
  function attributeRestriction(name: string) {
    if (!name || (element && element.namespaceURI !== 'http://www.w3.org/1999/xhtml') || supportsHtmlAttribute(tag, name, context)) return;
    const target = (tag === 'input' || tag === 'button') && context.type ? `<${tag} type="${context.type}">` : `<${tag}>`;
    if (tag === 'source' && supportsHtmlAttribute(tag,name)) return name === 'src'
      ? 'Usá «src» en un <source> de audio o vídeo.' : `Usá «${name}» en un <source> dentro de <picture>.`;
    if (tag === 'li' && name === 'value') return 'El atributo «value» fija el número del elemento en una lista ordenada (<ol>).';
    if (tag === 'colgroup' && name === 'span' && context.containsColumns)
      return 'El atributo «span» se usa en grupos de columnas sin elementos <col>.';
    return `El atributo «${name}» no se aplica a ${target}.`;
  }
  // A saved native attribute can still be removed after a type change disables its dedicated control.
  const rows: Row[] = [
    ...Object.entries(node.attrs).filter(([name]) => editableCustomAttribute(name,node.kind) ||
      (customAttributeName(name) && attributeRestriction(name)))
      .map(([name,value]) => ({key:'attr-'+name, attribute:{name,value}})),
    ...(node.customAttributes ?? []).map((attribute,index) => ({key:'bound-'+index,attribute,index})),
  ];
  const name = draft?.name.trim().toLowerCase() ?? '';
  const literal = name && draft ? cleanAttributes({[name]:draft.value})[name] : draft?.value;
  function draftError() {
    if (!draft) return;
    const restriction = attributeRestriction(name);
    if (restriction) return restriction;
    if (name && !editableCustomAttribute(name,node.kind)) return 'Usá un nombre de atributo editable, como data-tipo.';
    if (rows.some(row => row.key !== draft.source?.key && ((name && row.attribute.name === name) ||
      (draft.nameField && row.attribute.nameField === draft.nameField)))) return 'Ese atributo ya existe.';
    if (name && literal === undefined) return 'Revisá el valor del atributo.';
  }
  const error = draftError();
  const errorId = error ? inputId + '-reason' : undefined;
  function edit(source?: Row) {
    setDraft(source ? {...source.attribute,source} : {name:'',value:''});
  }
  function close() { setDraft(undefined); add.current?.focus(); }
  function remove(item: ElementNode, row: Row) {
    if (row.index === undefined) delete item.attrs[row.attribute.name];
    else item.customAttributes?.splice(row.index,1);
  }
  function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || error || (!name && !draft.nameField)) return;
    onNode(item => {
      const row: CustomAttribute = {name,value:draft.value, ...(draft.nameField && {nameField:draft.nameField}), ...(draft.valueField && {valueField:draft.valueField})};
      if (draft.source?.index !== undefined && (row.nameField || row.valueField)) {
        if (item.customAttributes) item.customAttributes[draft.source.index] = row;
      } else {
        if (draft.source) remove(item,draft.source);
        if (row.nameField || row.valueField) (item.customAttributes ??= []).push(row);
        else if (literal !== undefined) item.attrs[name] = literal;
      }
    });
    close();
  }
  function field(which: 'name' | 'value') {
    if (!draft) return;
    const name = which === 'name', label = name ? 'Nombre del atributo' : 'Valor del atributo';
    const key = name ? 'nameField' : 'valueField';
    return <div className="field custom-attribute-field">
      <label htmlFor={inputId+which} className="field-label">{name ? 'Nombre' : 'Valor'}</label>
      <span className="field-input">
        <input id={inputId+which} aria-label={label} aria-describedby={errorId} autoFocus={name}
          autoComplete="off" spellCheck={false} value={draft[which]} placeholder={name ? 'data-tipo' : undefined}
          onChange={event => setDraft({...draft,[which]:event.target.value})} />
        <ElementBindingMenu property={name ? 'attribute-name' : 'attribute-value'} label={label} current={draft[key]} collection={collection}
          onChange={value => setDraft({...draft,[key]:value || undefined})} />
      </span>
    </div>;
  }
  function rowContent(attribute: CustomAttribute) {
    return <span className="custom-attribute-pair"><span>{fieldLabel(attribute.nameField,attribute.name)}</span>
      <span className="custom-attribute-equals"> = </span>{fieldLabel(attribute.valueField,attribute.value)}</span>;
  }
  return <Section name="Atributos personalizados">
    <div className="element-settings-heading"><span>Atributos</span>
      <button ref={add} type="button" className="icon-button" aria-label="Añadir atributo" data-control-tip="Añadir atributo"
        onClick={() => edit()}><Plus size={15} /></button>
    </div>
    {(rows.length > 0 || draft) && <ul className="custom-attribute-list" aria-label="Atributos del elemento">
      {rows.map(row => {
        const inactive = row.attribute.nameField ? undefined : attributeRestriction(row.attribute.name);
        return <li key={row.key} data-control-tip={inactive} className={draft?.source?.key === row.key ? 'editing' : ''}>
          {rowContent(draft?.source?.key === row.key ? draft : row.attribute)}
          {inactive && <small className="custom-attribute-inactive">Inactivo</small>}
          <div className="custom-attribute-actions">
            <button type="button" className="icon-button" data-control-tip={inactive ?? 'Editar atributo'} aria-description={inactive} aria-label={'Editar atributo ' + fieldLabel(row.attribute.nameField,row.attribute.name)}
              onClick={() => edit(row)}><Pencil size={13} /></button>
            <button type="button" className="icon-button" {...controlTip("Quitar atributo")} aria-label={'Quitar atributo ' + fieldLabel(row.attribute.nameField,row.attribute.name)}
              onClick={() => { onNode(item => remove(item,row)); close(); }}><Trash2 size={13} /></button>
          </div>
        </li>;
      })}
      {draft && !draft.source && <li className="editing">{rowContent(draft)}</li>}
    </ul>}
    {draft && <form key={draft.source?.key ?? 'new'} className="custom-attribute-editor" aria-label="Editar atributo personalizado" onSubmit={save}
      onKeyDown={event => { if (event.key === 'Escape') {event.preventDefault(); close();} }}>
      {field('name')}{field('value')}
      {error && <p id={errorId} className="element-field-error" role="status">{error}</p>}
      <div className="custom-attribute-footer">
        <button type="button" className="button secondary" onClick={close}>Cancelar</button>
        <button type="submit" className="button primary" disabled={!!error || (!name && !draft.nameField)} aria-describedby={errorId}>Guardar atributo</button>
      </div>
    </form>}
  </Section>;
}
