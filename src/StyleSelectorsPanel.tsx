import { useId, useMemo, useRef, useState } from 'react';
import type { Editor } from 'grapesjs';
import { CornerDownRight, ScanSearch, Search, X } from 'lucide-react';
import { elementName } from './elementEdits';
import { matchesLibrarySearch } from './layouts';
import { selectorUses, siteStyleSelectors, type SelectorUse, type SiteSelector } from './styleSelectors';
import { controlTip } from './controlTip';

type Locate = (use: SelectorUse, className?: string) => void;

function SelectorDetails({ id, editor, entry, onLocate }: { id: string; editor: Editor; entry: SiteSelector; onLocate: Locate }) {
  const uses = useMemo(() => entry.simple ? selectorUses(editor, entry.simple) : undefined, [editor, entry]);
  const byPage = new Map<string, SelectorUse[]>();
  for (const use of uses ?? []) {
    const group = byPage.get(use.pageId);
    if (group) group.push(use);
    else byPage.set(use.pageId, [use]);
  }
  const className = entry.simple?.type === 'class' ? entry.simple.name : undefined;
  const blocks = entry.rules.flatMap(({ rule, conditions }) => {
    // Let GrapesJS serialize fallback arrays and !important just as it does for export.
    const lines = Object.entries(rule.getStyle()).map(([prop, value]) => rule.styleToString({
      style: { [prop]: value }, important: rule.get('important'),
    }).replace(prop + ':', prop + ': ')).filter(Boolean);
    return lines.length ? [{ id: rule.cid, conditions, css: lines.join('\n') }] : [];
  });
  return <div id={id} className="selector-detail" role="region" aria-label={'Detalle de ' + entry.css}>
    {uses && (uses.length === 1
      ? <button type="button" className="selector-locate" {...controlTip(uses[0].pageName + ' · ' + elementName(uses[0].node))}
        onClick={() => onLocate(uses[0], className)}><ScanSearch size={14} />Ver en {uses[0].pageName}</button>
      : uses.length ? <label className="selector-locations"><span>{uses.length} elementos editables</span>
        <span><select value="" aria-label={'Localizar ' + entry.css} onChange={e => {
          const use = uses.find(item => item.node.cid === e.target.value);
          if (use) onLocate(use, className);
        }}><option value="">Ir a un elemento…</option>
          {[...byPage].map(([pageId, items]) => <optgroup key={pageId} label={items[0].pageName}>
            {items.map(use => <option key={use.node.cid} value={use.node.cid}>{elementName(use.node)}</option>)}
          </optgroup>)}
        </select></span></label>
      : <p>Sin elementos editables en las páginas.</p>)}
    {blocks.length ? blocks.map(block => <div key={block.id} className="selector-rule">
      <small>{block.conditions.length ? block.conditions.join(' · ') : 'Regla base'}</small><pre><code>{block.css}</code></pre>
    </div>) : <p>Sin propiedades definidas.</p>}
  </div>;
}

export function StyleSelectorsPanel({ editor, revision, onLocate }: { editor: Editor | null; revision: number; onLocate: Locate }) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const detailId = useId();
  const entries = useMemo(() => editor ? siteStyleSelectors(editor) : [], [editor, revision]);
  const visible = entries.filter(entry => matchesLibrarySearch(query, entry.css, entry.label));
  function clear() {
    setQuery('');
    input.current?.focus();
  }
  return <div className="selector-library" onKeyDown={e => {
    if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); clear(); }
  }}>
    <div className="library-search selector-search"><div className="search-field"><Search size={14} aria-hidden="true" />
      <input ref={input} type="search" autoFocus value={query} aria-label="Buscar selectores de estilo" placeholder="Buscar estilos…"
        onChange={e => setQuery(e.target.value)} />
      {query && <button className="icon-button" type="button" aria-label="Limpiar búsqueda de estilos" onClick={clear}><X size={13} /></button>}
    </div></div>
    {visible.length ? <ul className="selector-list" aria-label="Selectores del sitio">{visible.map(entry => {
      const open = entry.key === expanded;
      return <li key={entry.key}><div className="selector-row">
        {entry.parent && <CornerDownRight size={13} aria-hidden="true" />}
        <button className="selector-chip" type="button" aria-expanded={open} aria-controls={open ? detailId : undefined}
          {...controlTip(entry.label === entry.css || entry.css.slice(1) === entry.label ? entry.css : entry.css + ' · ' + entry.label)}
          onClick={() => setExpanded(open ? undefined : entry.key)}><span>{entry.css}</span></button>
      </div>
        {open && editor && <SelectorDetails id={detailId} editor={editor} entry={entry} onLocate={onLocate} />}
      </li>;
    })}</ul> : <p className="side-empty selector-empty" role="status">
      {!editor ? 'Abriendo los estilos…' : query ? 'Sin resultados para «' + query + '».' : 'Aún no hay selectores de estilo en este proyecto.'}
    </p>}
  </div>;
}
