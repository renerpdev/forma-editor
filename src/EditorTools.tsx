import { useId, useRef, useState } from 'react';
import { Copy, ExternalLink, Search, type LucideIcon } from 'lucide-react';
import { copyText } from './clipboard';
import { Modal } from './Dialogs';
import { canvasSwitches } from './canvasSettings';
import { formaGuideUrl } from '../shared/assistant';

export function editorShortcut(key: string, shift = false) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  return (mac ? (shift ? '⌘⇧' : '⌘') : (shift ? 'Ctrl+Shift+' : 'Ctrl+')) + key;
}

export interface EditorFindItem {
  id: string;
  name: string;
  detail: string;
  icon: LucideIcon;
  open: () => void;
}

function searchable(text: string) {
  return text.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function EditorFindDialog({ items, onClose }: { items: EditorFindItem[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const words = searchable(query).trim().split(/\s+/).filter(Boolean);
  const results = items.filter(item => {
    const key = searchable(item.name + ' ' + item.detail);
    return words.every(word => key.includes(word));
  }).slice(0, 60);
  function visit(item: EditorFindItem) { onClose(); item.open(); }
  return <Modal title="Búsqueda rápida" className="editor-tool-dialog" initialFocus={input} onClose={onClose}>
    <div className="modal-body editor-find-body">
      <div className="search-field"><Search size={16} aria-hidden="true" />
        <input ref={input} type="search" aria-label="Buscar en el sitio" aria-controls={listId}
          placeholder="Páginas, elementos o componentes…" value={query} onChange={event => { setQuery(event.target.value); setActive(0); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || !results.length) return;
            if (event.key === 'Enter') { event.preventDefault(); visit(results[active] ?? results[0]); return; }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            const next = (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
            setActive(next);
            list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
          }} />
      </div>
      <div className="editor-find-results" id={listId} ref={list}>
        {results.map((item, index) => {
          const Icon = item.icon;
          return <button key={item.id} type="button" className="editor-find-result"
            data-active={index === active || undefined} onPointerEnter={() => setActive(index)} onClick={() => visit(item)}>
            <Icon size={15} aria-hidden="true" /><span><strong>{item.name}</strong><small>{item.detail}</small></span>
          </button>;
        })}
        {!results.length && <p role="status" className="muted-note">Sin resultados.</p>}
      </div>
    </div>
  </Modal>;
}

function CopyControl({ value, label }: { value: string; label: string }) {
  const [message, setMessage] = useState('');
  return <><span className="muted-note" role="status">{message}</span>
    <button type="button" className="button secondary" onClick={() => void copyText(value).then(
      () => setMessage('Copiado al portapapeles.'), () => setMessage('No se pudo copiar.'))}>
      <Copy size={15} aria-hidden="true" />{label}</button></>;
}

export function CssPreviewDialog({ css, onClose }: { css: string; onClose: () => void }) {
  return <Modal title="Vista previa de CSS" className="editor-css-dialog" onClose={onClose}>
    <div className="modal-body"><textarea aria-label="CSS generado" readOnly spellCheck={false} value={css} /></div>
    <div className="modal-actions"><CopyControl label="Copiar CSS" value={css} /></div>
  </Modal>;
}

export function EditorShortcutsDialog({ component, onClose }: { component: boolean; onClose: () => void }) {
  const editing = [
    ['Búsqueda rápida', editorShortcut('K')], ['Guardar proyecto', editorShortcut('S')],
    ['Deshacer', editorShortcut('Z')], ['Rehacer', editorShortcut('Z', true)],
    ['Duplicar elemento', editorShortcut('D')], ['Eliminar elemento', 'Supr / Retroceso'],
  ];
  const canvas = [
    ['Cambiar de breakpoint', '1–9'], ...canvasSwitches.map(([,name,key]) => [name, editorShortcut(key, true)]),
    ...(component ? [] : [['Mostrar u ocultar la regla', 'Mayús + R'], ['Mostrar u ocultar las guías', 'Mayús + G']]),
  ];
  return <Modal title="Atajos de teclado" className="editor-tool-dialog" onClose={onClose}>
    <div className="modal-body editor-shortcuts">{[{ title: 'Edición', rows: editing }, { title: 'Lienzo', rows: canvas }].map(({ title, rows }) =>
      <section key={title}><h3>{title}</h3><dl>{rows.map(([name, shortcut]) =>
        <div key={name}><dt>{name}</dt><dd><kbd>{shortcut}</kbd></dd></div>)}</dl></section>)}</div>
  </Modal>;
}

export function EditorHelpDialog({ siteId, onClose }: { siteId: string; onClose: () => void }) {
  return <Modal title="Ayuda y comentarios" className="editor-tool-dialog" onClose={onClose}>
    <div className="modal-body editor-help">
      <section><h3>Documentación de Forma</h3><p>Consultá la guía del editor, del CMS y de publicación.</p>
        <a href={formaGuideUrl} target="_blank" rel="noopener noreferrer">
          Abrir la guía <ExternalLink size={13} aria-hidden="true" /></a></section>
      <section><h3>Reportar un problema</h3><p>Incluí el ID del sitio y los pasos para reproducirlo en tu reporte.</p>
        <div className="editor-help-actions"><CopyControl label="Copiar ID del sitio" value={siteId} /></div></section>
    </div>
  </Modal>;
}
