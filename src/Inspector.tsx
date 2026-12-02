import { contentProps, type CmsProperty } from '../shared/elementBindings';
import { htmlAttributeContext, htmlElementTag, inputTypeKeyword, supportsContentProperty, supportsHtmlAttribute } from '../shared/htmlElementProperties';
import { CustomAttributes } from './CustomAttributes';
import { CodeSettings, CustomElementSettings, GoogleMapSettings, ImageElementSettings, MediaSettings, SelectOptions, SettingCheck } from './ElementSettingsFields';
import { useCallback, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Component as ComponentIcon, Copy, Database, ImagePlus, Settings2, Square, Trash2 } from 'lucide-react';
import { containers, headingTags, propertyOf, type Component, type ComponentVariant, type ContentProp, type Device, type ElementNode, type Kind, type Page, type Project, type Rules } from './model';
import { StyleInspector } from './StyleInspector';
import type { ChangeStyleRules, StartStylePreview } from './stylePreview';
import { InspectorEmptyCard } from './InspectorEmptyCard';
import { ElementIcon } from './LeftPanel';
import { EditorPanelResize } from './EditorPanelResize';
import { EditField, SelectField } from './fields';
import type { ImageAsset } from './assets';
import { BindingDot } from './BindingDot';
import { ElementBindingMenu } from './ElementBindingMenu';
import { Options, Section } from './StyleInputs';
import './elementInspector.css';

export type InspectorTab = 'style' | 'settings' | 'interactions';

interface Props {
  onResize: (width: number, remember?: boolean) => void;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  interactions: ReactNode;
  editingInteractionId?: string;
  node?: ElementNode;
  project: Project;
  page: Page;
  device: Device;
  element?: HTMLElement;
  modeTokens: string;
  onMode: (collectionId: string, modeId: string) => void;
  onOpenVariables: (resume?: () => void) => void;
  styleChoice: string | null;
  variantStyleName?: string;
  onChooseStyle: (name: string) => void;
  definition?: Component;
  componentRootId?: string;
  componentCanvas?: boolean;
  exposedFieldKey?: string;
  componentVariants?: readonly ComponentVariant[];
  instanceVariant?: string;
  onInstanceVariant?: (id: string) => void;
  insideInstance: boolean;
  listCollectionId?: string;
  nestedList: boolean;
  onEditItem: () => void;
  onAddWidgetItem: () => void;
  onNode: (change: (node: ElementNode) => void) => void;
  onRules: ChangeStyleRules;
  readRules: (scope: string) => Rules | undefined;
  classNames: readonly string[];
  onStylePreview: StartStylePreview;
  onClass: (name: string, remove?: boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMakeComponent: () => void;
  onEditComponent: (id: string, nodeId?: string) => void;
  onExpose: (prop: ContentProp, expose: boolean) => void;
  onPageSettings: () => void;
  onNotify: (message: string) => void;
  assets: ImageAsset[];
  onLibrary: () => void;
  onUploadImage: (file: File) => Promise<void>;
  registerImage: (file: File) => Promise<string>;
}

export function Inspector(props: Props) {
  const { node, project, page, definition, insideInstance, device, onDuplicate, onDelete, onMakeComponent, onEditComponent, onPageSettings } = props;
  const { tab, onTab, interactions } = props;
  const scroll = useRef<HTMLDivElement>(null);
  const component = node?.kind === 'instance' ? project.components.find(({ id }) => id === node.componentId) : undefined;
  const isMain = !!node && (props.componentRootId === node.id || definition?.root.id === node.id);
  const editableStructure = !!props.componentRootId || !insideInstance;
  return <aside id="right-inspector" className="inspector" data-inspector-tab={tab} aria-label="Inspector de propiedades">
    <EditorPanelResize side="right" onResize={props.onResize} />
    <div className="element-heading">
      <span className="element-mark">{node ? <ElementIcon kind={node.kind} size={16} /> : <Square size={13} aria-hidden="true" />}</span>
      <strong data-control-tip={node?.name}>{node?.name ?? 'Sin selección'}</strong>
      {node && node.kind !== 'body' && node.kind !== 'collection-item' && !isMain && editableStructure && <div className="element-actions">
        <button type="button" className="icon-button" onClick={onDuplicate} aria-label="Duplicar elemento" data-control-tip="Duplicar elemento"><Copy size={14} /></button>
        <button type="button" className="icon-button remove" onClick={onDelete} aria-label="Eliminar elemento" data-control-tip="Eliminar elemento"><Trash2 size={14} /></button>
      </div>}
      {node?.kind === 'body' && <button type="button" className="icon-button" onClick={onPageSettings} aria-label="Ajustes de página" data-control-tip="Ajustes de página"><Settings2 size={15} /></button>}
    </div>
    <div className="inspector-tabs panel-tabs" role="group" aria-label="Panel del inspector">
      {([['style', 'Estilos'], ['settings', 'Ajustes'], ['interactions', 'Interacciones']] as const).map(([key, label]) =>
        <button key={key} type="button" className={tab === key ? 'active' : ''} aria-pressed={tab === key} onClick={() => onTab(key)}>{label}</button>)}
    </div>
    <div className="inspector-scroll" ref={scroll} key={tab === 'interactions' ? tab + (props.editingInteractionId ?? '') : tab}>
      {!node && tab !== 'interactions' && <>
        {tab === 'style' && <label className="inspector-section inspector-empty-selector">
          <span>Selector de estilo</span><input disabled value="Ninguno" readOnly />
        </label>}
        <div className="inspector-empty-section">
          <InspectorEmptyCard title="Selecciona un elemento">Elígelo en el lienzo o en el navegador de elementos.</InspectorEmptyCard>
        </div>
      </>}
      {node && <>
        {tab === 'style' && node.kind === 'img' && !node.attrs.src && !node.attrs.srcset && !node.bindings?.src &&
          <button type="button" className="field-binding-action" onClick={() => onTab('settings')}><ImagePlus size={14} /> Elegir imagen</button>}
        {tab === 'style' && (node.text !== undefined || node.kind === 'img' || node.kind === 'a') &&
          project.collections.some(collection => collection.id === (props.listCollectionId ?? page.collectionId)) &&
          <button type="button" className="field-binding-action" onClick={() => {
            onTab('settings');
            requestAnimationFrame(() => {
              const prop = node.kind === 'img' ? 'src' : node.kind === 'a' ? 'href' : 'text';
              const field = scroll.current?.querySelector<HTMLButtonElement>('.element-binding-trigger.bind-' + prop);
              field?.focus(); field?.click();
            });
          }}><BindingDot />
            {Object.keys(node.bindings ?? {}).length ? 'Editar vínculo CMS' : 'Vincular campo CMS'}
          </button>}
        {!component && insideInstance && definition && <div className="inspector-section shared-element">
          <p><ComponentIcon size={15} /> <strong>{definition.name}</strong></p>
          <p className="muted-note">{props.variantStyleName && tab === 'style'
            ? 'Los estilos se aplican a las instancias que usan esta variante.' : 'Los cambios se aplican a todas sus instancias.'}</p>
          {!props.componentCanvas && <button type="button" className="button secondary" onClick={() => onEditComponent(definition.id, node.id)}>Editar componente principal</button>}
        </div>}
        {component && <div className="inspector-section shared-element">
          <p><ComponentIcon size={15} /><strong>{component.name}</strong></p>
          {tab === 'interactions' ? <p className="muted-note">Las interacciones se editan en el componente principal.</p>
            : props.componentVariants && props.onInstanceVariant && <SelectField label="Variante de la instancia"
              value={props.instanceVariant ?? ''} onChange={props.onInstanceVariant}>
              <option value="">Base</option>
              {props.componentVariants.filter(variant => variant.id).map(variant => <option key={variant.id} value={variant.id}>{variant.name}</option>)}
            </SelectField>}
          <button type="button" className="button secondary" onClick={() => onEditComponent(component.id, node.id)}>Editar componente principal</button>
        </div>}
        {!!component?.fields.length && tab === 'settings' && <InstanceSettings key={node.id} node={node} component={component} onNode={props.onNode} />}
        {!component && tab === 'style' && <StyleInspector key={node.id + '/' + (props.variantStyleName ?? '')} {...props}
          node={node} device={device} shared={insideInstance} />}
        {!component && tab === 'settings' && <ElementSettings key={node.id} {...props} node={node} />}
        {!component && tab === 'settings' && <DataInspector {...props} node={node} />}
        {tab !== 'interactions' && !isMain && !component && (!definition || !!props.componentRootId) &&
          node.kind !== 'collection-item' && node.kind !== 'collection' && (containers.includes(node.kind) || node.kind === 'code-embed') && (
          <div className="inspector-action"><button type="button" className="button secondary" onClick={onMakeComponent}>
            <ComponentIcon size={16} /> Crear componente
          </button></div>
        )}
      </>}
      {tab === 'interactions' && !component && interactions}
    </div>
  </aside>;
}

function InstanceSettings({ node, component, onNode }: {
  node: ElementNode; component: Component; onNode: Props['onNode'];
}) {
  const find = (root: ElementNode, id: string): ElementNode | undefined => {
    if (root.id === id) return root;
    for (const child of root.children) {
      const found = find(child, id);
      if (found) return found;
    }
  };
  return <div className="inspector-section instance-fields">
    {component.fields.map(({ nodeId, prop, label }) => {
      const key = `${nodeId}:${prop}`;
      const original = find(component.root, nodeId);
      if (!original) return null;
      const initial = propertyOf(original, prop);
      const supported = supportsContentProperty(htmlElementTag(original), prop, original.text !== undefined, original.attrs.type);
      return <EditField key={key} label={label} value={node.values?.[key] ?? initial}
        disabledReason={supported ? undefined : 'Este campo estará disponible cuando el elemento principal admita la propiedad.'}
        onChange={(value) => onNode((item) => {
        item.values ??= {};
        if (value === initial) delete item.values[key];
        else item.values[key] = value;
      })} />;
    })}
  </div>;
}

const textTags: Kind[] = [...headingTags,'p','span'];
const elementLabels: Partial<Record<Kind,string>> = { img:'imagen', div:'contenedor', p:'párrafo', span:'texto', a:'enlace', button:'botón',
  form:'formulario', input:'campo', select:'selector', textarea:'área de texto', label:'etiqueta' };
const fieldTypeOptions = ['text', 'email', 'tel', 'number', 'date', 'url', 'checkbox', 'radio'];

// The canvas resolves each record after React renders the inspector.
function useProjectedAttribute(node: ElementNode, attribute: 'type' | 'name', element?: HTMLElement) {
  const dynamic = (node.bindings?.[attribute] || node.customAttributes?.some(row => row.name === attribute || row.nameField)) &&
    (element?.localName === 'input' || element?.localName === 'button') ? element : undefined;
  const subscribe = useCallback((notify: () => void) => {
    if (!dynamic) return () => {};
    const observer = new MutationObserver(notify);
    observer.observe(dynamic, { attributes: true, attributeFilter: [attribute] });
    return () => observer.disconnect();
  }, [dynamic, attribute]);
  return useSyncExternalStore(subscribe, () => dynamic?.getAttribute(attribute) ?? node.attrs[attribute], () => node.attrs[attribute]);
}

function ElementSettings({ node, element, project, page, listCollectionId, definition, exposedFieldKey, assets, onNode, onExpose, onLibrary, onUploadImage, onAddWidgetItem, onPageSettings }: Props & { node: ElementNode }) {
  const type = useProjectedAttribute(node, 'type', element);
  const fieldName = useProjectedAttribute(node, 'name', element);
  const attributeContext = htmlAttributeContext(element,type,fieldName);
  const inputType = inputTypeKeyword(type) ?? 'text';
  function reason(attribute: string) {
    if (supportsHtmlAttribute(htmlElementTag(node), attribute, attributeContext)) return;
    if (attribute === 'value' && inputType === 'hidden') return 'El navegador completa el valor de _charset_ al enviar el formulario.';
    return `Disponible en otros tipos de campo. El tipo actual es «${inputType}».`;
  }
  const setAttr = (key: string, value: string) => onNode((item) => {
    if (!supportsHtmlAttribute(htmlElementTag(item), key, attributeContext)) return;
    if (value) item.attrs[key] = value;
    else delete item.attrs[key];
  });
  const collection = project.collections.find(item => item.id === (listCollectionId ?? page.collectionId));
  function binding(property: CmsProperty, label: string, disabledReason?: string) {
    const prop = contentProps.find(value => value === property);
    const instance = prop && definition && !(prop === 'href' && node.pageLink) ? {
      exposed: !!exposedFieldKey && definition.fields.some(field => field.nodeId === exposedFieldKey && field.prop === prop),
      onChange: (enabled: boolean) => onExpose(prop,enabled),
    } : undefined;
    if (!collection && !instance && !node.bindings?.[property]) return;
    return <ElementBindingMenu property={property} label={label} current={node.bindings?.[property]} collection={collection} disabledReason={disabledReason}
      hasRecordPage={!!collection && project.pages.some(page => page.collectionId === collection.id)} instance={instance}
      onChange={key => onNode(item => {
        if (key) {
          if (disabledReason) return;
          (item.bindings ??= {})[property] = key;
          if (property === 'href') delete item.pageLink;
        } else if (item.bindings) delete item.bindings[property];
      })} />;
  }
  const heading = headingTags.some(tag => tag === node.kind);
  const navbar = node.attrs['data-widget'] === 'navbar';
  const typeLabel = navbar ? 'Navbar' : heading ? 'encabezado' : elementLabels[node.kind] ?? 'elemento';
  const changeTag = (tag: string) => onNode(item => { item.kind = tag as Kind; });
  const addItem = { navbar: 'Añadir enlace', tabs: 'Añadir pestaña', slider: 'Añadir diapositiva', lightbox: 'Añadir imagen a la galería' }[node.attrs['data-widget']];
  const authoredType = node.attrs.type || 'text';
  const valueLabel = ['radio', 'checkbox', 'hidden'].includes(inputType) ? 'Valor enviado'
    : ['submit', 'reset', 'button'].includes(inputType) ? 'Texto del botón' : 'Valor inicial';
  const nameField = <EditField label="Nombre en el navegador" value={node.name} onChange={name => onNode(item => {
    if (name.trim()) item.name = name.trim();
  })} />;
  const hasSpecificFields = node.text !== undefined || heading || !!addItem || node.attrs['data-widget'] === 'google-map' ||
    ['img','a','form','label','input','select','textarea','button','video','youtube','code-embed','custom-element'].includes(node.kind);
  return <div className="element-settings">
    {node.kind === 'body' && <div className="inspector-section settings-fields"><strong>{page.name}</strong><span className="muted-note">{page.path}</span>
      <button type="button" className="button secondary" onClick={onPageSettings}><Settings2 size={14} /> Ajustes de página y SEO</button>
    </div>}
    <div className="inspector-section element-common">
      <EditField label="ID HTML" suffix={binding('id','ID HTML')} value={node.attrs.id ?? ''} placeholder="Para enlaces de sección" onChange={(value) => setAttr('id', value.trim().replace(/\s+/g, '-'))} />
      <div className="control-row"><span>Visibilidad</span><div className="field-input element-choice"><Options label="Visibilidad del elemento" value={'hidden' in node.attrs ? 'hidden' : 'visible'}
        options={[{value:'visible',label:'Visible'},{value:'hidden',label:'Oculto'}]} onChange={value => setAttr('hidden',value === 'hidden' ? 'true' : '')} />{binding('visibility','Visibilidad')}</div></div>
    </div>
    {node.kind !== 'body' && <Section name={'Ajustes de '+typeLabel}>
      {!hasSpecificFields && nameField}
      {node.kind === 'custom-element' && <CustomElementSettings node={node} onNode={onNode} />}
      {node.kind === 'code-embed' && <CodeSettings node={node} onNode={onNode} />}
      {['video', 'youtube'].includes(node.kind) && <MediaSettings node={node} setAttr={setAttr} binding={binding} />}
      {node.attrs['data-widget'] === 'google-map' && <GoogleMapSettings node={node} setAttr={setAttr} binding={binding} />}
      {navbar && <SelectField label="Al desplazarse" value={node.attrs['data-navbar-behavior'] || 'auto'}
        onChange={value => setAttr('data-navbar-behavior', value)}>
        <option value="auto">Ocultar al bajar y mostrar al subir</option>
        <option value="fixed">Siempre fija al viewport</option>
        <option value="flow">En el flujo de la página</option>
      </SelectField>}
      {addItem && <button type="button" className="button secondary" onClick={onAddWidgetItem}>{addItem}</button>}
      {node.kind === 'label' && <EditField label="ID del campo asociado" suffix={binding('for','ID del campo asociado')} value={node.attrs.for ?? ''} onChange={value => setAttr('for', value.trim())} />}
      {heading && <div className="control-row"><span>Nivel</span><div className="field-input element-choice"><Options label="Nivel de encabezado" value={node.kind}
        options={headingTags.map(tag => ({value:tag,label:tag.slice(1)}))} onChange={changeTag} />{binding('heading','Nivel de encabezado')}</div></div>}
      {node.text !== undefined && <EditField label="Texto" multiline={!heading} value={node.text}
        suffix={binding('text','Texto')} onChange={(value) => onNode((item) => { item.text = value; })} />}
      {node.kind === 'img' && <ImageElementSettings node={node} assets={assets} setAttr={setAttr} onLibrary={onLibrary}
        onUpload={onUploadImage} sourceBinding={binding('src','Imagen')} altBinding={binding('alt','Texto alternativo')} />}
      {node.kind === 'a' && <>
        <SelectField label="Enlazar a" value={node.pageLink ?? ''} indicator={binding('href','Destino del enlace')} onChange={(value) => onNode((item) => {
          item.pageLink = value || undefined;
          if (value && item.bindings) delete item.bindings.href;
        })}>
          <option value="">URL o sección</option>
          {project.pages.filter((page) => !page.collectionId && page.kind !== 'template').map((page) => <option key={page.id} value={page.id}>{page.name} · {page.path}</option>)}
        </SelectField>
        {!node.pageLink && <>
          <EditField label="URL o ancla" placeholder="#contacto" value={node.attrs.href ?? ''} onChange={(value) => setAttr('href', value)} />
        </>}
        <div className="control-row"><span>Abrir en</span><div className="field-input element-choice"><Options label="Abrir el enlace en" value={node.attrs.target === '_blank' ? '_blank' : '_self'}
          options={[{value:'_self',label:'Esta pestaña'},{value:'_blank',label:'Nueva pestaña'}]}
          onChange={value => setAttr('target',value === '_blank' ? value : '')} />{binding('target','Abrir en')}</div></div>
      </>}
      {node.kind === 'form' && <>
        <EditField label="Nombre del formulario" suffix={binding('data-form-name','Nombre del formulario')} value={node.attrs['data-form-name'] ?? ''} onChange={value => setAttr('data-form-name', value)} />
        <EditField label="Destino del formulario" suffix={binding('action','Destino del formulario')} placeholder="https://…" value={node.attrs.action ?? ''} onChange={(value) => setAttr('action', value)} />
        <p className="muted-note">Dejá el destino vacío para recibir respuestas en Ajustes del sitio → Formularios.</p>
        <SelectField label="Método" indicator={binding('method','Método')} value={node.attrs.method ?? 'post'} onChange={(value) => setAttr('method', value)}><option value="post">POST</option><option value="get">GET</option></SelectField>
      </>}
      {['input', 'textarea', 'select'].includes(node.kind) && <>
        {node.kind === 'input' && <>
          <SelectField label="Tipo de campo" indicator={binding('type','Tipo de campo')} value={authoredType} onChange={(value) => setAttr('type', value)}>
            {fieldTypeOptions.map(option => <option key={option} value={option}>{option}</option>)}
            {!fieldTypeOptions.includes(authoredType) && <option value={authoredType}>{authoredType}{!inputTypeKeyword(authoredType) && ' (text)'}</option>}
          </SelectField>
          {node.bindings?.type && inputType !== (inputTypeKeyword(authoredType) ?? 'text') && <p className="muted-note">El CMS usa el tipo «{inputType}» en este registro.</p>}
        </>}
        <EditField label="Nombre del campo" suffix={binding('name','Nombre del campo')} value={node.attrs.name ?? ''} onChange={(value) => setAttr('name', value)} />
        <EditField label="Etiqueta accesible" suffix={binding('aria-label','Etiqueta accesible')} value={node.attrs['aria-label'] ?? ''} onChange={(value) => setAttr('aria-label', value)} />
        {node.kind !== 'select' && <EditField label="Marcador de posición" disabledReason={reason('placeholder')}
          suffix={binding('placeholder','Marcador de posición',reason('placeholder'))} value={node.attrs.placeholder ?? ''} onChange={value => setAttr('placeholder', value)} />}
        {node.kind === 'input' && <>
          <EditField label={valueLabel} disabledReason={reason('value')} suffix={binding('value',valueLabel,reason('value'))}
            value={node.attrs.value ?? ''} onChange={value => setAttr('value', value)} />
          <SettingCheck label="Marcado inicialmente" disabledReason={reason('checked')} checked={'checked' in node.attrs} binding={binding('checked','Marcado inicialmente',reason('checked'))}
            onChange={checked => setAttr('checked',checked ? 'true' : '')} />
        </>}
        {node.kind === 'select' && <SelectOptions node={node} onNode={onNode} />}
        <SettingCheck label="Campo obligatorio" disabledReason={reason('required')} checked={'required' in node.attrs} binding={binding('required','Campo obligatorio',reason('required'))}
          onChange={checked => setAttr('required',checked ? 'true' : '')} />
      </>}
      {node.kind === 'button' && <SelectField label="Tipo de botón" indicator={binding('type','Tipo de botón')} value={node.attrs.type ?? 'submit'} onChange={(value) => setAttr('type', value)}>
        <option value="button">Botón</option><option value="submit">Enviar formulario</option><option value="reset">Restablecer formulario</option>
      </SelectField>}
    </Section>}
    <CustomAttributes node={node} element={element} context={attributeContext} collection={collection} onNode={onNode} />
    {hasSpecificFields && <Section name="Avanzado" open={false}>
      {nameField}
      {textTags.includes(node.kind) && <SelectField label="Etiqueta HTML" value={node.kind} onChange={changeTag}>
        {textTags.map(tag => <option key={tag} value={tag}>{tag}</option>)}
      </SelectField>}
    </Section>}
  </div>;
}

function DataInspector({ node, project, listCollectionId, nestedList, onEditItem, onNode }: Props & { node: ElementNode }) {
  if (node.kind !== 'collection' && listCollectionId === undefined) return null;
  return <section className="inspector-section settings-fields">
    <div className="section-label"><h3><Database size={15} /> Fuente de datos</h3></div>
    {node.kind === 'collection' ? <>
      <SelectField label="Colección" value={node.collectionId ?? ''} onChange={(value) => onNode((item) => { item.collectionId = value || undefined; })}>
        <option value="">Selecciona una colección</option>
        {project.collections.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SelectField>
      <button type="button" className="button secondary" onClick={onEditItem}>Editar plantilla del registro</button>
      <p className="muted-note">Arrastra elementos a un registro. Su estructura y sus estilos se repiten en toda la lista.</p>
      {nestedList && <p className="muted-note">Diseño muestra un registro de esta lista anidada. Vista previa y el ZIP incluyen todos.</p>}
    </> : <p className="muted-note">{project.collections.find(item => item.id === listCollectionId)?.name ??
      'Selecciona la Lista CMS y elige su colección en Ajustes.'}</p>}
  </section>;
}
