import { useState } from 'react';
import { ArrowLeft, ArrowUpDown, ArrowUpFromLine, Braces, ChevronRight, CircleDot, EyeOff, FileInput, FlipVertical2, Hand, Info, MousePointer2, MousePointerClick, PanelTop, Plus, RotateCw, Search, SquareMousePointer, Trash2, Type, Zap, type LucideIcon } from 'lucide-react';
import { EditField, SelectField } from './fields';
import { eases, endTime, eventPattern, makeAction, presets, properties, seconds, triggers, type Interaction, type InteractionEntry, type MotionAction, type MotionProperty, type Preset, type Trigger } from './interactions';
import { matchesLibrarySearch } from './layouts';
import { breakpoints, type Device } from '../shared/breakpoints';
import { typewriterTag } from '../shared/interactionModel';
import { motionGroups } from '../shared/motionPresets';
import { InspectorEmptyCard } from './InspectorEmptyCard';
import { controlTip } from './controlTip';

const triggerIcons: Record<Trigger, LucideIcon> = {
  click: MousePointerClick, hover: Hand, move: MousePointer2, load: FileInput, scroll: FlipVertical2,
  event: Braces, popover: SquareMousePointer, dialog: PanelTop,
};
const presetIcons: Record<keyof typeof motionGroups, LucideIcon> = {
  entrance: ArrowUpFromLine, exit: ArrowUpDown, feedback: Hand, emphasis: Zap, spatial: RotateCw, text: Type,
};
const triggerHelp: Partial<Record<Trigger, string>> = {
  hover: 'Se reproduce al entrar con el puntero o al enfocar el elemento. Al salir se restablece su estilo.',
  move: 'La posición horizontal del puntero recorre la secuencia de principio a fin.',
  scroll: 'Se reproduce cuando el elemento entra en el área visible de la página.',
  event: 'Emite este evento desde el elemento o desde document para reproducir la secuencia.',
  popover: 'Se reproduce al abrir un popover HTML. Dentro de un popover responde a ese mismo popover.',
  dialog: 'Se reproduce al abrir un diálogo HTML. Dentro de un diálogo responde a ese mismo diálogo.',
};

export type ChangeInteraction = (change: (previous: Interaction) => Interaction) => void;

export function InteractionLibrary({ entries, elementName, elementTag, activeKey, onOpen, onPreset }: {
  entries: InteractionEntry[]; elementName?: string; elementTag?: string; activeKey?: string;
  onOpen: (entry: InteractionEntry) => void; onPreset: (preset: Preset) => void;
}) {
  const [tab, setTab] = useState<'list' | 'presets'>('list');
  const [search, setSearch] = useState('');
  const listed = entries.filter(({ interaction, elementName, pageName }) =>
    matchesLibrarySearch(search, interaction.name, triggers[interaction.trigger], elementName, pageName));
  const pages = new Map<string, InteractionEntry[]>();
  for (const entry of listed) {
    const group = pages.get(entry.pageId);
    if (group) group.push(entry);
    else pages.set(entry.pageId, [entry]);
  }
  const options = (Object.keys(presets) as Preset[]).filter(key => {
    const item = presets[key];
    return matchesLibrarySearch(search, item.label, motionGroups[item.group], triggers[item.trigger]);
  });
  return <div className="motion-library">
    <div className="panel-tabs" role="group" aria-label="Biblioteca de interacciones">
      {([['list', 'Interacciones'], ['presets', 'Preajustes']] as const).map(([key, title]) =>
        <button key={key} type="button" className={tab === key ? 'active' : ''} aria-pressed={tab === key} onClick={() => { setTab(key); setSearch(''); }}>{title}</button>)}
    </div>
    <div className="library-search"><label className="search-field"><Search size={15} />
      <input type="search" aria-label={tab === 'list' ? 'Buscar interacciones' : 'Buscar preajustes'}
        placeholder={tab === 'list' ? 'Buscar interacciones…' : 'Buscar preajustes…'} value={search} onChange={event => setSearch(event.target.value)} /></label></div>
    {tab === 'list' ? <>
      {[...pages].map(([pageId, group]) => {
        return <section key={pageId} className="motion-group"><h3>{group[0].pageName}<small>{group.length}</small></h3>
          {group.map(entry => {
            const { interaction: item } = entry;
            const key = entry.owner.cid + '/' + item.id;
            const Icon = triggerIcons[item.trigger];
            return <button type="button" key={key} className={'motion-entry' + (key === activeKey ? ' current' : '')}
              onClick={() => onOpen(entry)} {...controlTip(item.name)}>
              <Icon size={16} /><span><strong>{item.name}</strong><small>{entry.elementName} · {triggers[item.trigger]}</small></span>
              {item.enabled ? <ChevronRight size={13} /> : <EyeOff size={13} aria-label="Desactivada" />}
            </button>;
          })}
        </section>;
      })}
      {!listed.length && <p className="motion-note"><Info size={15} />{search ? 'Sin resultados para esta búsqueda.' : 'Las interacciones que asignes a elementos de cualquier página aparecerán aquí.'}</p>}
    </> : <>
      <p className="motion-note"><SquareMousePointer size={15} /><span>{elementName ? <>Aplicar a <strong>{elementName}</strong></> : 'Selecciona un elemento para aplicar un preajuste.'}</span></p>
      {Object.entries(motionGroups).map(([group, label]) => {
        const items = options.filter(key => presets[key].group === group);
        if (!items.length) return null;
        const Icon = presetIcons[group as keyof typeof motionGroups];
        return <section className="motion-group" key={group}><h3>{label}</h3>
          {items.map(key => {
            const item = presets[key];
            const requiresText = item.group === 'text' && !typewriterTag(elementTag ?? '');
            return <button type="button" key={key} className="motion-entry motion-preset" disabled={!elementName || requiresText}
              {...controlTip(requiresText && elementName ? 'Selecciona un título o texto.' : undefined)} onClick={() => onPreset(key)}>
              <Icon size={18} /><span><strong>{item.label}</strong><small>{triggers[item.trigger]}</small></span><Plus size={14} />
            </button>;
          })}
        </section>;
      })}
      {!options.length && <p className="side-empty">Sin preajustes que coincidan.</p>}
    </>}
  </div>;
}

function InteractionEntries({ items, onOpen }: { items: Interaction[]; onOpen: (id: string) => void }) {
  return <>{items.map(item => { const Icon = triggerIcons[item.trigger]; return <button type="button" key={item.id} className="motion-entry" onClick={() => onOpen(item.id)}>
    <Icon size={16} /><span><strong>{item.name}</strong><small>{triggers[item.trigger]} · {seconds(endTime(item))}</small></span>
    {item.enabled ? <ChevronRight size={14} /> : <EyeOff size={14} aria-label="Desactivada" />}
  </button>; })}</>;
}

export function UnselectedInteractions({ pageTriggers, onAdd, onOpen }: {
  pageTriggers: Interaction[]; onAdd?: () => void; onOpen: (id: string) => void;
}) {
  return <div className="motion-inspector">
    <section className="inspector-empty-section">
      <div className="inspector-trigger-heading"><h3>Disparador de elemento</h3>
        <button type="button" className="icon-button" aria-label="Añadir disparador de elemento" disabled><Plus size={15} /></button>
      </div>
      <InspectorEmptyCard illustration="element" title="Disparador de elemento">Selecciona un elemento para animarlo al hacer clic o pasar el puntero.</InspectorEmptyCard>
    </section>
    {onAdd && <section className="inspector-empty-section">
      <div className="inspector-trigger-heading"><h3>Disparador de página</h3>
        <button type="button" className="icon-button" aria-label="Añadir disparador de página" data-control-tip="Añadir disparador de página" onClick={onAdd}><Plus size={15} /></button>
      </div>
      {pageTriggers.length ? <InteractionEntries items={pageTriggers} onOpen={onOpen} /> :
        <InspectorEmptyCard illustration="page" title="Disparador de página">Pulsa + para crear una animación que se reproduzca al cargar esta página.</InspectorEmptyCard>}
    </section>}
  </div>;
}

export function ElementInteractions({ items, elementName, onCreate, onOpen }: {
  items: Interaction[]; elementName: string; onCreate: (trigger: Trigger) => void; onOpen: (id: string) => void;
}) {
  return <div className="motion-inspector">
    {items.length > 0 ? <section className="motion-group"><h3>En este elemento<small>{items.length}</small></h3>
      <InteractionEntries items={items} onOpen={onOpen} /></section> :
      <div className="motion-intro"><span className="motion-mark"><Zap size={24} strokeWidth={1.4} /></span>
        <strong>Animar este elemento</strong><p>Elige qué inicia la animación de «{elementName}».</p><small>Motor Anime.js</small></div>}
    <section className="motion-group"><h3>{items.length ? 'Añadir disparador' : 'Disparadores'}</h3>
      {(Object.keys(triggers) as Trigger[]).map(key => { const Icon = triggerIcons[key]; return <button type="button" className="motion-trigger" key={key}
        onClick={() => onCreate(key)}><Icon size={15} />{triggers[key]}<Plus size={13} /></button>; })}
    </section>
  </div>;
}

function NumberField({ label, value, min, max, step = 1, onChange }: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  return <label className="field"><span className="field-label">{label}</span>
    <input type="number" step={step} min={min} max={max} value={draft ?? value} onChange={event => setDraft(event.target.value)} onBlur={() => {
      const number = Number(draft);
      if (draft !== undefined && draft !== '' && Number.isFinite(number)) {
        const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, number));
        if (value !== next) onChange(next);
      }
      setDraft(undefined);
    }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
  </label>;
}

export function InteractionDetails({ item, pageName, devices, action, onAction, onChange, onBack, onDelete }: {
  item: Interaction; pageName: string; devices: readonly Device[]; action?: MotionAction; onAction: (id: string) => void;
  onChange: ChangeInteraction; onBack: () => void; onDelete: () => void;
}) {
  function patch(values: Partial<Interaction>) { onChange(previous => ({ ...previous, ...values })); }
  function editAction(values: Partial<MotionAction>) {
    onChange(previous => ({ ...previous, actions: previous.actions.map(step => step.id === action?.id ? { ...step, ...values } : step) }));
  }
  const prop = action && properties[action.property];
  const add = (key: MotionProperty) => {
    const next = makeAction(key, endTime(item));
    onChange(previous => ({ ...previous, actions: [...previous.actions, next] }));
    onAction(next.id);
  };
  return <div className="motion-details">
    <div className="motion-detail-heading"><button type="button" onClick={onBack} className="icon-button" aria-label="Volver a los disparadores"><ArrowLeft size={15} /></button>
      <strong>Editar interacción</strong><Zap size={15} /></div>
    <section className="inspector-section settings-fields">
      <EditField label="Nombre de la interacción" value={item.name} onChange={name => { if (name.trim()) patch({ name: name.trim() }); }} />
      <SelectField label="Disparador" value={item.trigger} onChange={trigger => patch({ trigger: trigger as Trigger })}>
        {(Object.keys(triggers) as Trigger[]).map(key => <option key={key} value={key}>{triggers[key]}</option>)}
      </SelectField>
      {item.trigger === 'event' && <label className="field"><span className="field-label">Nombre del evento</span>
        <input key={item.eventName} defaultValue={item.eventName} required pattern="[a-zA-Z][a-zA-Z0-9_.:\-]*" onBlur={event => {
          const name = event.target.value.trim();
          if (eventPattern.test(name)) patch({ eventName: name });
          else { event.currentTarget.value = item.eventName; }
        }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></label>}
      {triggerHelp[item.trigger] && <p className="muted-note">{triggerHelp[item.trigger]}</p>}
    </section>
    <section className="inspector-section settings-fields">
      <div className="section-label"><h3><CircleDot size={14} /> Acciones</h3></div>
      <div className="motion-action-list">{item.actions.map((step, i) =>
        <button type="button" className={'motion-action' + (step.id === action?.id ? ' current' : '')} aria-pressed={step.id === action?.id}
          key={step.id} onClick={() => onAction(step.id)}><i /><span>{properties[step.property].label}</span><small>{seconds(step.start)} · {seconds(step.duration)}</small>
          <span className="sr-only">, acción {i + 1}</span></button>)}</div>
      <SelectField label="Añadir acción" value="" onChange={key => { if (Object.hasOwn(properties, key)) add(key as MotionProperty); }}>
        <option value="">Elige una propiedad…</option>{(Object.keys(properties) as MotionProperty[]).map(key => <option key={key} value={key}>{properties[key].label}</option>)}
      </SelectField>
      {action && prop && <div className="motion-action-editor" key={action.id}>
        <div className="motion-action-title"><strong>{prop.label}</strong><button type="button" className="icon-button remove" data-control-tip="Quitar acción" aria-label="Quitar acción"
          onClick={() => onChange(previous => ({ ...previous, actions: previous.actions.filter(step => step.id !== action.id) }))}><Trash2 size={13} /></button></div>
        <div className="motion-pair">
          <NumberField label={`Desde (${prop.unit})`} value={action.from} min={'min' in prop ? prop.min : undefined} max={'max' in prop ? prop.max : undefined} onChange={from => editAction({ from })} />
          <NumberField label={`Hasta (${prop.unit})`} value={action.to} min={'min' in prop ? prop.min : undefined} max={'max' in prop ? prop.max : undefined} onChange={to => editAction({ to })} />
          <NumberField label="Inicio (s)" value={action.start} min={0} step={0.05} onChange={start => editAction({ start })} />
          <NumberField label="Duración (s)" value={action.duration} min={0.01} step={0.05} onChange={duration => editAction({ duration })} />
        </div>
        <SelectField label="Curva" value={action.ease} onChange={ease => editAction({ ease: ease as MotionAction['ease'] })}>
          {Object.entries(eases).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </SelectField>
      </div>}
    </section>
    <section className="inspector-section settings-fields">
      <div className="section-label"><h3><ArrowUpDown size={14} /> Reproducción</h3></div>
      <div className="motion-page"><span>Página</span><strong>{pageName}</strong></div>
      <SelectField label="Dispositivos" value={item.device} onChange={device => patch({ device: device as Interaction['device'] })}>
        <option value="all">Todos los dispositivos</option>
        {[...new Set(item.device === 'all' ? devices : [...devices, item.device])].map(id =>
          <option key={id} value={id}>{breakpoints[id].label}</option>)}
      </SelectField>
      {item.trigger !== 'move' && <>
        {item.repeat !== -1 && <NumberField label="Repeticiones adicionales" min={0} max={Number.MAX_SAFE_INTEGER} step={1} value={item.repeat} onChange={value => patch({ repeat: Math.floor(value) })} />}
        <label className="check-line"><input type="checkbox" checked={item.repeat === -1} onChange={e => patch({ repeat: e.target.checked ? -1 : 0 })} />Repetir en bucle</label>
        {item.repeat !== 0 && <label className="check-line"><input type="checkbox" checked={item.alternate} onChange={e => patch({ alternate: e.target.checked })} />Alternar dirección</label>}
      </>}
      <label className="check-line"><input type="checkbox" checked={item.enabled} onChange={e => patch({ enabled: e.target.checked })} />Interacción activa</label>
    </section>
    <div className="inspector-section"><button className="button secondary motion-delete" type="button" onClick={onDelete}><Trash2 size={14} /> Eliminar interacción</button></div>
  </div>;
}
