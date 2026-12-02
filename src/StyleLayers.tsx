import { useId, useRef, useState } from 'react';
import { list } from 'postcss';
import { ArrowDown, ArrowUp, Check, Image as ImageIcon, Pencil, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { imageFileTypes } from './imageFile';
import { ResourceSelect } from './fields';
import { safeUrl } from './render';
import { hexColor, useStyle } from './StyleInputs';
import { backgroundDefaults, joinLayers, layerTitles, layerTypes, rawType, readLayer, splitLayers, type LayerName, type LayerType } from './layerValues';
import { controlTip } from './controlTip';

type Draft = { index: number; type: LayerType; values: string[]; base: string };
const defaults = (type: LayerType) => type.params.map(p => p.initial);

export function StyleLayers({ name }: { name: LayerName }) {
  const style = useStyle();
  const formId = useId();
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const title = layerTitles[name];
  const reason = style.restriction(name);
  const authored = style.authored(name);
  const source = authored || style.computed?.getPropertyValue(name).trim() || '';
  // Computed transition serializes its initial value as "all 0s".
  const layers = name === 'transition' && !authored && /^all 0s(?: ease)?(?: 0s)?$/.test(source) ? [] : splitLayers(name, source);
  const kinds = [...layerTypes[name], rawType];

  function begin(index: number) {
    const first = kinds[0];
    setError('');
    setDraft({ index, base: source, ...(index < layers.length ? readLayer(name, layers[index]) : { type: first, values: defaults(first) }) });
  }
  function close() { setDraft(undefined); setError(''); }
  function commit(values: string[], order?: number[]) {
    const changes: Record<string, string> = { [name]: joinLayers(name, values) };
    if (name === 'background-image' && order?.length) {
      for (const [property, initial] of Object.entries(backgroundDefaults)) {
        const related = style.get(property);
        const parts = related ? list.comma(related) : [];
        if (parts.length > 1) changes[property] = order.map(index => index < 0 ? initial : parts[index % parts.length]).join(', ');
      }
    }
    if (!style.setMany(changes)) return false;
    close();
    return true;
  }
  const indices = layers.map((_, i) => i);
  function move(index: number, by: number) {
    const order = [...indices];
    [order[index], order[index + by]] = [order[index + by], order[index]];
    commit(order.map(i => layers[i]), order);
  }
  function save() {
    if (!draft) return;
    if (draft.base !== source) { setError('El estilo cambió. Vuelve a abrir esta capa para editarla.'); return; }
    const values = draft.values.map(v => v.trim());
    if (values.some(v => !v)) { setError('Completa los valores de la capa.'); return; }
    if (draft.type.label === 'Imagen' && (!safeUrl(values[0], true) || /^(mailto|tel):/i.test(values[0]))) {
      setError('Selecciona una imagen o introduce una URL válida.'); return;
    }
    const next = [...layers];
    next[draft.index] = draft.type.format(values);
    if (!commit(next, draft.index === layers.length ? [...indices, -1] : undefined)) setError('Revisa la sintaxis y las unidades CSS.');
  }
  function change(index: number, value: string) {
    setDraft(previous => previous && { ...previous, values: previous.values.map((v, i) => i === index ? value : v) });
    setError('');
  }
  return <div className="style-stack" data-unavailable={reason ? true : undefined} data-control-tip={reason}>
    <div className="stack-heading"><span data-control-tip={title}>{title}</span><span>
      {Object.hasOwn(style.own, name) && <button type="button" className="icon-button" aria-label={'Restablecer ' + title} {...controlTip("Restablecer en este dispositivo")} onClick={() => { style.set(name, ''); close(); }}><RotateCcw size={12} /></button>}
      <button type="button" className="icon-button" aria-label={'Añadir a ' + title} disabled={!!reason} aria-description={reason}
        data-control-tip={reason ?? 'Añadir a ' + title} onClick={() => begin(layers.length)}><Plus size={15} /></button>
    </span></div>
    {layers.map((value, i) => {
      const { type } = readLayer(name, value);
      const label = type === rawType ? value : type.label;
      const row = title + ' ' + (i + 1);
      return <div className="stack-item" key={i}>
        <button type="button" className="stack-edit" disabled={!!reason} aria-description={reason} data-control-tip={reason ?? 'Editar ' + row} aria-label={'Editar ' + row} onClick={() => begin(i)}>
          {name === 'background-image' ? <ImageIcon size={12} /> : <Pencil size={11} />}<span data-control-tip={label}>{label}</span>
        </button>
        {layers.length > 1 && <>
          <button type="button" className="icon-button" aria-label={'Subir ' + row} {...controlTip(reason ?? 'Subir')} disabled={!!reason || i === 0} onClick={() => move(i, -1)}><ArrowUp size={12} /></button>
          <button type="button" className="icon-button" aria-label={'Bajar ' + row} {...controlTip(reason ?? 'Bajar')} disabled={!!reason || i === layers.length - 1} onClick={() => move(i, 1)}><ArrowDown size={12} /></button>
        </>}
        <button type="button" className="icon-button" disabled={!!reason} aria-label={'Quitar ' + row} {...controlTip(reason ?? 'Quitar capa')} onClick={() => { const order = indices.filter(k => k !== i); commit(order.map(k => layers[k]), order); }}><Trash2 size={12} /></button>
      </div>;
    })}
    {draft && !reason && <form className="stack-editor" onSubmit={event => { event.preventDefault(); save(); }} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
      <div className="stack-toolbar"><strong>{draft.index === layers.length ? 'Añadir capa' : 'Editar capa'}</strong>
        <button type="button" className="icon-button" aria-label={'Cancelar edición de ' + title} onClick={close}><X size={13} /></button>
      </div>
      <label className="field"><span className="field-label">Tipo</span><select aria-label={'Tipo de ' + title} value={kinds.indexOf(draft.type)} onChange={e => {
        const type = kinds[Number(e.target.value)];
        setDraft({ ...draft, type, values: type === rawType ? [draft.type.format(draft.values)] : defaults(type) }); setError('');
      }}>{kinds.map((type, i) => <option key={type.label} value={i}>{type.label}</option>)}</select></label>
      {draft.type.params.map((p, i) => {
        const isFile = p.label === 'URL' && /^data:image\//i.test(draft.values[i]);
        const fieldId = formId + '-' + i;
        return <div key={p.label} className="field"><label className="field-label" data-control-tip={p.label} htmlFor={fieldId}>{p.label}</label>
          <span className={'layer-input' + (p.color ? ' has-swatch' : '')}>
            {p.color && <input type="color" className="layer-swatch" aria-label={'Elegir ' + p.label.toLowerCase()} value={hexColor(draft.values[i]) || '#000000'} onChange={e => change(i, e.target.value)} />}
            <input id={fieldId} type="text" autoComplete="off" spellCheck={false} aria-label={title + ' · ' + p.label}
              value={isFile ? '' : draft.values[i]} placeholder={isFile ? 'Imagen del proyecto' : p.label === 'URL' ? 'https://…' : p.initial} onChange={e => change(i, e.target.value)} />
          </span>
        </div>;
      })}
      {draft.type.label === 'Imagen' && <>
        {style.assets.length > 0 && <ResourceSelect assets={style.assets} source={draft.values[0]} ariaLabel="Elegir de Recursos" onChange={src => change(0, src)} />}
        <button type="button" className="stack-upload" onClick={() => fileInput.current?.click()}><Upload size={13} /> Subir imagen</button>
        <input ref={fileInput} type="file" hidden aria-label="Subir imagen de fondo" accept={imageFileTypes} onChange={async e => {
          const file = e.target.files?.[0]; e.target.value = '';
          if (!file) return;
          try {
            const data = await style.registerImage(file);
            setDraft(current => current === draft ? { ...current, values: [data] } : current);
          } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo leer la imagen.'); }
        }} />
      </>}
      {error && <small className="style-error" role="alert">{error}</small>}
      <button type="submit" className="stack-save"><Check size={13} /> Aplicar capa</button>
    </form>}
  </div>;
}
