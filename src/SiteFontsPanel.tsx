import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  googleFontFamilyId, googleFontImportBatches, type GoogleFontCatalogEntry, type GoogleFontDetail,
  type GoogleFontSelection, type GoogleFontVariant,
} from '../shared/googleFonts';
import {
  fontFileLimit, fontMime, matchesFontFormat, siteFontsError, type FontDisplay, type FontFormat,
  type FontStyle, type SiteFontFace, type SiteFontFamily,
} from '../shared/siteFonts';
import { api, ApiError } from './cloudClient';
import { positionPopover, usePopoverPosition } from './DashboardPopover';
import { Modal } from './Dialogs';
import { pageSearchKey } from './pageLibrary';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import './siteFonts.css';
import { controlTip } from './controlTip';

interface PanelProps {
  siteId: string;
  value?: SiteFontFamily[];
  busy: boolean;
  loading?: boolean;
  cloud: boolean;
  onSave: (fonts: SiteFontFamily[]) => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
}

type ChangeFonts = (build: (signal: AbortSignal) => SiteFontFamily[] | Promise<SiteFontFamily[]>) => Promise<void>;
type FontAction =
  | { kind: 'upload'; file: File; format: FontFormat }
  | { kind: 'edit'; family: SiteFontFamily; face: SiteFontFace }
  | { kind: 'remove'; family: SiteFontFamily; face: SiteFontFace }
  | { kind: 'fallback'; family: SiteFontFamily };

const emptyFonts: SiteFontFamily[] = [];
const weightNames: Record<number, string> = {
  100: 'Fina', 200: 'Extraligera', 300: 'Ligera', 400: 'Regular', 500: 'Media',
  600: 'Seminegrita', 700: 'Negrita', 800: 'Extranegrita', 900: 'Negra',
};
const displays: FontDisplay[] = ['auto', 'block', 'swap', 'fallback', 'optional'];
const subsetNames: Record<string, string> = {
  arabic: 'Árabe', armenian: 'Armenio', bengali: 'Bengalí', cyrillic: 'Cirílico', devanagari: 'Devanagari',
  greek: 'Griego', gujarati: 'Guyaratí', gurmukhi: 'Gurmují', hebrew: 'Hebreo', japanese: 'Japonés',
  kannada: 'Canarés', khmer: 'Jemer', korean: 'Coreano', latin: 'Latino', malayalam: 'Malabar',
  math: 'Matemático', myanmar: 'Birmano', sinhala: 'Cingalés', symbols: 'Símbolos', tamil: 'Tamil',
  telugu: 'Telugu', thai: 'Tailandés', vietnamese: 'Vietnamita', 'chinese-simplified': 'Chino simplificado',
  'chinese-traditional': 'Chino tradicional',
};
const sizeFormatter = new Intl.NumberFormat('es-UY', { maximumFractionDigits: 1 });
const styleName = (style: FontStyle) => style === 'italic' ? 'Cursiva' : 'Normal';
const weightName = (weight: number) => weightNames[weight] ? weight + ' (' + weightNames[weight] + ')' : String(weight);
const faceKey = (face: GoogleFontVariant) => face.weight + '-' + face.style;
const nameKey = (name: string) => name.trim().normalize('NFKC').toLowerCase().replace(/ +/g, ' ');
const sameName = (a: string, b: string) => nameKey(a) === nameKey(b);

function subsetName(id: string): string {
  if (id.endsWith('-ext')) return subsetName(id.slice(0, -4)) + ' extendido';
  return subsetNames[id] ?? id[0].toUpperCase() + id.slice(1).replaceAll('-', ' ');
}

function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return sizeFormatter.format(bytes / 1024) + ' KiB';
  return sizeFormatter.format(bytes / (1024 * 1024)) + ' MiB';
}

function errorText(cause: unknown) {
  if (cause instanceof TypeError) return 'Revisá tu conexión y volvé a intentarlo.';
  return cause instanceof Error ? cause.message : 'No se pudo completar la operación.';
}

function useFontResource<T>(path?: string) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ path, data });
    }).catch(cause => {
      if (!controller.signal.aborted) setResult({ path, error: errorText(cause) });
    });
    return () => controller.abort();
  }, [path, version]);
  return { ...(result?.path === path ? result : undefined), retry() { setResult(undefined); setVersion(v => v + 1); } };
}

function CatalogPicker({ entries, selected, installed, disabled, loading, onSelect }: {
  entries?: GoogleFontCatalogEntry[]; selected?: GoogleFontCatalogEntry; installed: SiteFontFamily[];
  disabled: boolean; loading: boolean; onSelect: (entry: GoogleFontCatalogEntry) => void;
}) {
  const id = useId(), listId = id + '-list';
  const anchor = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const term = pageSearchKey(query);
  const ordered = useMemo(() => [...(entries ?? [])].sort((a, b) => {
    const numeric = Number(/^\d/.test(a.family)) - Number(/^\d/.test(b.family));
    return numeric || (a.family < b.family ? -1 : a.family > b.family ? 1 : 0);
  }), [entries]);
  const matches = useMemo(() => term ? ordered.filter(entry => pageSearchKey(entry.family).includes(term)) : ordered, [ordered, term]);
  const installedIds = useMemo(() => new Set(installed.map(family => family.id)), [installed]);
  usePopoverPosition(open, anchor, list, false, undefined, 370);
  useLayoutEffect(() => {
    if (open && active >= 0) document.getElementById(listId + '-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  function show() {
    if (disabled || !list.current || list.current.matches(':popover-open')) return;
    setQuery(''); setActive(-1);
    list.current.showPopover();
  }
  function choose(entry: GoogleFontCatalogEntry) {
    list.current?.hidePopover();
    onSelect(entry);
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
    const visible = list.current?.matches(':popover-open');
    if (event.key === 'Escape' && visible) {
      event.preventDefault(); event.stopPropagation(); list.current?.hidePopover(); return;
    }
    if (event.key === 'Enter' && visible) {
      event.preventDefault();
      const entry = matches[active >= 0 ? active : 0];
      if (entry) choose(entry);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); show();
      setActive(index => event.key === 'ArrowDown' ? Math.min(matches.length - 1, index + 1) : Math.max(0, index - 1));
    } else if (visible && active >= 0 && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault(); setActive(event.key === 'Home' ? 0 : matches.length - 1);
    }
  }
  return <div className="field account-field font-catalog-field">
    <label htmlFor={id} className="field-label">Elegí una fuente del catálogo</label>
    <div ref={anchor} className="font-catalog-input" data-open={open}>
      <input id={id} ref={input} type="text" role="combobox" autoComplete="off" spellCheck={false}
        aria-autocomplete="list" aria-expanded={open} aria-controls={listId} disabled={disabled}
        aria-activedescendant={open && matches[active] ? listId + '-' + active : undefined}
        placeholder={loading ? 'Cargando…' : selected?.family ?? 'Seleccionar fuente de Google…'} value={open ? query : selected?.family ?? ''}
        onFocus={event => event.currentTarget.select()} onClick={show}
        onChange={event => { show(); setQuery(event.target.value); setActive(-1); if (list.current) list.current.scrollTop = 0; }}
        onKeyDown={keyDown} onBlur={() => list.current?.hidePopover()} />
      <button type="button" tabIndex={-1} className="forma-select-trigger font-catalog-arrow" aria-label="Mostrar catálogo de fuentes"
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} disabled={disabled}
        onMouseDown={event => event.preventDefault()} onClick={() => {
          input.current?.focus({ preventScroll: true });
          if (list.current?.matches(':popover-open')) list.current.hidePopover(); else show();
        }} />
    </div>
    <div ref={list} id={listId} popover="auto" role="listbox" aria-label="Fuentes de Google" className="dashboard-popover font-catalog-list"
      onBeforeToggle={event => {
        setOpen(event.newState === 'open');
        if (event.newState === 'open' && anchor.current) positionPopover(anchor.current, event.currentTarget, false, undefined, 370);
      }} onToggle={event => { if (event.newState === 'open') event.currentTarget.scrollTop = 0; }}>
      {open && (matches.length ? matches.map((entry, index) => <div key={entry.id} id={listId + '-' + index}
        role="option" aria-selected={selected?.id === entry.id} data-active={index === active}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(entry)}>
        {selected?.id === entry.id && <Check aria-hidden="true" size={14} />}
        <span>{entry.family}</span>{installedIds.has(googleFontFamilyId(entry.id)) && <small>Instalada</small>}
      </div>) : <div role="option" aria-disabled="true" aria-selected="false">Sin resultados</div>)}
    </div>
  </div>;
}

function missingSelections(fontId: string, variants: GoogleFontVariant[], subsets: string[], installed?: SiteFontFamily) {
  const bySubset = new Map<string, GoogleFontSelection>();
  for (const variant of variants) {
    const face = installed?.faces.find(item => faceKey(item) === faceKey(variant));
    const missing = subsets.filter(subset => !face?.files.some(file => file.subset === subset));
    if (!missing.length) continue;
    const key = missing.join(',');
    const group = bySubset.get(key) ?? { fontId, variants: [], subsets: missing };
    group.variants.push({ weight: variant.weight, style: variant.style });
    bySubset.set(key, group);
  }
  return [...bySubset.values()];
}

function mergeGoogleFamily(previous: SiteFontFamily | undefined, incoming: SiteFontFamily): SiteFontFamily {
  if (!previous) return incoming;
  if (previous.source !== 'google' || previous.id !== incoming.id) throw new Error('Ya existe otra familia con este identificador.');
  const faces = [...previous.faces];
  for (const next of incoming.faces) {
    const index = faces.findIndex(face => faceKey(face) === faceKey(next));
    if (index < 0) { faces.push(next); continue; }
    const face = faces[index];
    const newFiles = next.files.filter(file => !face.files.some(old =>
      old.format === file.format && old.subset === file.subset && old.unicodeRange === file.unicodeRange));
    faces[index] = { ...face, files: [...face.files, ...newFiles] };
  }
  let license = previous.license ?? incoming.license;
  if (previous.license && incoming.license && !previous.license.text.includes(incoming.license.text)) {
    license = incoming.license.text.includes(previous.license.text) ? incoming.license : {
      name: [...new Set([previous.license.name, incoming.license.name])].join(' / '),
      text: previous.license.text.trimEnd() + '\n\n' + incoming.license.text,
    };
  }
  return { ...previous, faces, license };
}

function GoogleVariants({ detail, fonts, base, busy, change, onDirtyChange }: {
  detail: GoogleFontDetail; fonts: SiteFontFamily[]; base: string; busy: boolean; change: ChangeFonts;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const defaultVariant = detail.variants.find(item => item.weight === 400 && item.style === 'normal') ?? detail.variants[0];
  const [variants, setVariants] = useState<string[]>(defaultVariant ? [faceKey(defaultVariant)] : []);
  const defaultSubsets = defaultVariant?.subsets ?? detail.subsets;
  const [subsets, setSubsets] = useState<string[]>(() =>
    defaultSubsets.includes(detail.defaultSubset) ? [detail.defaultSubset] : defaultSubsets.slice(0, 1));
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [added, setAdded] = useState(false);
  const installed = fonts.find(family => family.id === googleFontFamilyId(detail.id));
  const selected = detail.variants.filter(variant => variants.includes(faceKey(variant)));
  const available = detail.subsets.filter(subset => selected.every(variant => !variant.subsets || variant.subsets.includes(subset)));
  // Remember checked alphabets so changing the variants back restores the previous selection.
  const selectedSubsets = subsets.filter(subset => available.includes(subset));
  const unavailable = subsets.filter(subset => !available.includes(subset));
  const pending = missingSelections(detail.id, selected, selectedSubsets, installed);
  const dirty = pending.length > 0;
  useDraftGuard(!added && (dirty || selected.length > 0 && !selectedSubsets.length), onDirtyChange);
  function toggle(key: string, list: string[], set: (keys: string[]) => void) {
    set(list.includes(key) ? list.filter(item => item !== key) : [...list, key]);
    setError(''); setAdded(false);
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    if (!dirty || busy) return;
    setError('');
    try {
      await change(async signal => {
        const batches = pending.flatMap(googleFontImportBatches);
        let merged = installed;
        for (let index = 0; index < batches.length;) {
          const selection = batches[index];
          setProgress(batches.length > 1 ? `Agregando… (${index + 1}/${batches.length})` : 'Agregando…');
          try {
            const { family } = await api<{ family: SiteFontFamily }>(base + '/google', {
              method: 'POST', body: JSON.stringify(selection), signal,
            });
            if (family.id !== googleFontFamilyId(detail.id)) throw new Error('El catálogo devolvió otra familia.');
            merged = mergeGoogleFamily(merged, family);
            index++;
          } catch (cause) {
            if (!(cause instanceof ApiError) || cause.status !== 413 || selection.variants.length * selection.subsets.length < 2) throw cause;
            const singles = selection.variants.flatMap(variant => selection.subsets.map(subset => ({
              fontId: selection.fontId, variants: [variant], subsets: [subset],
            })));
            batches.splice(index, 1, ...singles);
          }
        }
        if (!merged) throw new Error('Seleccioná una variante y un alfabeto.');
        return installed ? fonts.map(item => item.id === installed.id ? merged! : item) : [...fonts, merged];
      });
      setAdded(true);
    } catch (cause) { setError(errorText(cause)); }
    finally { setProgress(''); }
  }
  return <form className="font-variants" aria-label={'Opciones de ' + detail.family} onSubmit={add}>
    <div className="font-variant-fields">
      <fieldset disabled={busy}><legend>Variantes</legend><div className="font-checks">
        {detail.variants.map(variant => <label key={faceKey(variant)}><input type="checkbox"
          checked={variants.includes(faceKey(variant))} onChange={() => toggle(faceKey(variant), variants, setVariants)} />
          {weightName(variant.weight)}{variant.style === 'italic' && ' cursiva'}</label>)}
      </div></fieldset>
      <fieldset disabled={busy}><legend>Alfabetos</legend>
        <div className="font-checks">{available.map(subset => <label key={subset}><input type="checkbox" checked={subsets.includes(subset)}
          onChange={() => toggle(subset, subsets, setSubsets)} />{subsetName(subset)}</label>)}</div>
        {!available.length && <p className="font-help" role="status">Las variantes elegidas no comparten alfabetos. Agregalas por separado.</p>}
        {available.length > 0 && unavailable.length > 0 && <p className="font-help" role="status">
          Para incluir {unavailable.map(subsetName).join(', ')}, elegí las variantes que admiten {unavailable.length === 1 ? 'ese alfabeto' : 'esos alfabetos'}.</p>}
      </fieldset>
    </div>
    <div className="font-add-actions"><button type="submit" className="button primary" disabled={busy || !dirty}>
      {progress || 'Agregar fuente'}</button>
      {added ? <span role="status" className="account-success">Fuente agregada.</span>
        : installed && <span className="muted-note">{!dirty && selected.length > 0 && selectedSubsets.length > 0 ? 'La selección ya está instalada.' : 'Familia instalada.'}</span>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}

const fileWeights: Record<string, number> = {
  thin: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, normal: 400, book: 400,
  medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900,
};
function uploadDefaults(filename: string) {
  let stem = filename.replace(/\.[^.]+$/, '');
  const style: FontStyle = /(?:italic|oblique)$/i.test(stem) ? 'italic' : 'normal';
  if (style === 'italic') stem = stem.replace(/[ _-]*(?:italic|oblique)$/i, '');
  const match = /[ _-]+(extra[-_ ]?light|ultra[-_ ]?light|semi[-_ ]?bold|demi[-_ ]?bold|extra[-_ ]?bold|ultra[-_ ]?bold|thin|light|regular|normal|book|medium|bold|black|heavy|[1-9]00)$/i.exec(stem);
  const token = match?.[1].replace(/[ _-]/g, '').toLowerCase();
  return { name: (match ? stem.slice(0, match.index) : stem).replace(/[_-]+/g, ' ').trim(),
    style, weight: token ? fileWeights[token] ?? Number(token) : 400 };
}
function embeddedFont(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de fuente.'));
    reader.readAsDataURL(blob);
  });
}

async function prepareFile(file: File, format: FontFormat, siteId: string, cloud: boolean) {
  const data = await file.arrayBuffer();
  const bytes = new Uint8Array(data);
  if (!matchesFontFormat(bytes, format)) {
    // Both filename extensions are used for OpenType fonts with TrueType outlines.
    if (format === 'otf' && matchesFontFormat(bytes, 'ttf')) format = 'ttf';
    else throw new Error('El contenido del archivo no corresponde al formato ' + format.toUpperCase() + '.');
  }
  const mime = fontMime[format];
  if (!cloud) {
    const src = await embeddedFont(new Blob([data], { type: mime }));
    return { file: { format, size: file.size, src } };
  }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  const sha = Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
  const path = '/sites/' + encodeURIComponent(siteId) + '/assets/' + sha;
  return {
    file: { format, size: file.size, src: '/api' + path },
    upload: (signal: AbortSignal) => api(path, { method: 'PUT', headers: { 'Content-Type': mime }, body: data, signal }),
  };
}

function addCustomFile(fonts: SiteFontFamily[], name: string, face: SiteFontFace) {
  const family = fonts.find(item => sameName(item.name, name));
  if (!family) return [...fonts, { id: 'custom-' + crypto.randomUUID(), source: 'custom' as const, name,
    fallback: sameName(name, 'sans-serif') ? [] : ['sans-serif'], faces: [face] }];
  if (family.source !== 'custom') throw new Error('Ya hay una fuente de Google con este nombre. Elegí otro nombre de familia.');
  const previous = family.faces.find(item => faceKey(item) === faceKey(face));
  if (previous?.files.some(file => file.format === face.files[0].format))
    throw new Error('Esta familia ya tiene un archivo de ese formato para el peso y el estilo elegidos.');
  const faces = previous ? family.faces.map(item => item === previous ? { ...item, files: [...item.files, ...face.files] } : item) : [...family.faces, face];
  return fonts.map(item => item === family ? { ...family, faces } : item);
}

interface DialogProps {
  fonts: SiteFontFamily[]; busy: boolean; change: ChangeFonts; onClose: () => void; onSaved: (message: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}
function useDraftGuard(dirty: boolean, onDirtyChange: (dirty: boolean) => void) {
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false); }, [dirty, onDirtyChange]);
}

function FaceDialog({ action, siteId, cloud, fonts, busy, change, onClose, onSaved, onDirtyChange }: DialogProps & {
  action: Extract<FontAction, { kind: 'upload' | 'edit' }>; siteId: string; cloud: boolean;
}) {
  const id = useId(), nameInput = useRef<HTMLInputElement>(null);
  const initial = action.kind === 'edit' ? { name: action.family.name, weight: action.face.weight, style: action.face.style, display: action.face.display }
    : { ...uploadDefaults(action.file.name), display: 'swap' as const };
  const [name, setName] = useState(initial.name);
  const [weight, setWeight] = useState(String(initial.weight));
  const [style, setStyle] = useState(initial.style);
  const [display, setDisplay] = useState<FontDisplay>(initial.display);
  const [error, setError] = useState('');
  const google = action.kind === 'edit' && action.family.source === 'google';
  const dirty = action.kind === 'upload' || name.trim() !== initial.name || Number(weight) !== initial.weight || style !== initial.style || display !== initial.display;
  const previous = action.kind === 'upload' ? fonts.find(item => item.source === 'custom' && sameName(item.name, name))
    ?.faces.find(face => face.weight === Number(weight) && face.style === style) : undefined;
  useDraftGuard(dirty, onDirtyChange);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setError('');
    try {
      await change(async signal => {
        const familyName = name.trim();
        if (action.kind === 'edit') {
          const faces = action.family.faces.map(face => face === action.face ? { ...face, weight: Number(weight), style, display } : face);
          return fonts.map(family => {
            const edited = family.id === action.family.id ? { ...family, name: familyName, faces } : family;
            if (familyName === action.family.name) return edited;
            const seen = new Set([nameKey(edited.name)]), fallback: string[] = [];
            for (const item of edited.fallback) {
              const name = sameName(item, action.family.name) ? familyName : item;
              if (!seen.has(nameKey(name))) { fallback.push(name); seen.add(nameKey(name)); }
            }
            return { ...edited, fallback };
          });
        }
        const prepared = await prepareFile(action.file, action.format, siteId, cloud);
        const next = addCustomFile(fonts, familyName, { weight: Number(weight), style, display, files: [prepared.file] });
        if (prepared.upload) {
          const issue = siteFontsError(next, siteId);
          if (issue) throw new Error(issue);
          await prepared.upload(signal);
        }
        return next;
      });
      onSaved(action.kind === 'upload' ? 'Fuente personalizada agregada.' : 'Variante guardada.');
    } catch (cause) { setError(errorText(cause)); }
  }
  return <Modal title={action.kind === 'edit' ? 'Editar variante' : 'Agregar fuente personalizada'} className="site-font-dialog"
    initialFocus={nameInput} onClose={onClose} closeDisabled={busy}>
    <form onSubmit={submit}>
      <div className="modal-body form-grid">
        {action.kind === 'upload' && <p className="font-file-info"><strong>{action.file.name}</strong><span>{fileSize(action.file.size)}</span></p>}
        <label className="field"><span id={id + '-name'} className="field-label">Nombre de la familia</span>
          <input ref={nameInput} required maxLength={100} value={name} aria-labelledby={id + '-name'}
            list={action.kind === 'upload' ? id + '-families' : undefined}
            aria-describedby={action.kind === 'edit' && action.family.faces.length > 1 ? id + '-name-help' : undefined}
            disabled={busy} onChange={event => setName(event.target.value)} />
          {action.kind === 'edit' && action.family.faces.length > 1 && <small id={id + '-name-help'}>El nombre se aplica a todas las variantes de la familia.</small>}
        </label>
        {action.kind === 'upload' && <datalist id={id + '-families'}>{fonts.filter(item => item.source === 'custom')
          .map(item => <option key={item.id} value={item.name} />)}</datalist>}
        <div className="font-face-fields">
          <label className="field"><span id={id + '-weight'} className="field-label">Peso</span>
            <input type="number" min={1} max={1000} step={1} required list={id + '-weights'} value={weight} aria-labelledby={id + '-weight'}
              disabled={busy || google} onChange={event => setWeight(event.target.value)} /></label>
          <datalist id={id + '-weights'}>{Object.entries(weightNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</datalist>
          <label className="field"><span id={id + '-style'} className="field-label">Estilo</span>
            <select value={style} disabled={busy || google} aria-labelledby={id + '-style'} onChange={event => setStyle(event.target.value as FontStyle)}>
              <option value="normal">Normal</option><option value="italic">Cursiva</option></select></label>
        </div>
        <label className="field"><span id={id + '-display'} className="field-label">Carga (font-display)</span>
          <select value={previous?.display ?? display} disabled={busy || !!previous} aria-labelledby={id + '-display'} aria-describedby={id + '-display-help'}
            onChange={event => setDisplay(event.target.value as FontDisplay)}>
            {displays.map(item => <option key={item}>{item}</option>)}</select>
          <small id={id + '-display-help'}>{previous ? 'Los formatos de una variante comparten el mismo ajuste de carga.'
            : 'Controla cómo aparece el texto mientras se descarga esta variante.'}</small>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="modal-actions"><button className="button secondary" type="button" disabled={busy} onClick={onClose}>Cancelar</button>
        <button type="submit" className="button primary" disabled={busy || !dirty || !name.trim()}>{busy ? 'Guardando…' : action.kind === 'upload' ? 'Agregar fuente' : 'Guardar cambios'}</button></div>
    </form>
  </Modal>;
}

const systemFamilies = ['Arial', 'Georgia', 'Helvetica', 'Times New Roman', 'Verdana', 'system-ui', 'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy'];
function FallbackDialog({ family, fonts, busy, change, onClose, onSaved, onDirtyChange }: DialogProps & { family: SiteFontFamily }) {
  const id = useId();
  const [rows, setRows] = useState(() => family.fallback.map((name, key) => ({ name, key })));
  const nextKey = useRef(rows.length);
  const [error, setError] = useState('');
  const first = useRef<HTMLInputElement>(null);
  const newest = useRef<number | undefined>(undefined);
  const names = rows.map(row => row.name.trim());
  const dirty = JSON.stringify(names) !== JSON.stringify(family.fallback);
  useDraftGuard(dirty, onDirtyChange);
  useLayoutEffect(() => {
    if (newest.current !== undefined) {
      document.getElementById(id + '-' + newest.current)?.focus();
      newest.current = undefined;
    }
  }, [id, rows]);
  function move(index: number, step: number) {
    const next = [...rows];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    setRows(next);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!dirty || busy) return;
    try {
      await change(() => fonts.map(item => item.id === family.id ? { ...item, fallback: names } : item));
      onSaved('Fuentes de respaldo guardadas.');
    } catch (cause) { setError(errorText(cause)); }
  }
  return <Modal title={'Fuentes de respaldo de ' + family.name} initialFocus={first} className="site-font-dialog" closeDisabled={busy} onClose={onClose}>
    <form onSubmit={submit}><div className="modal-body form-grid">
      <p className="muted-note">El navegador probará estas familias en orden cuando {family.name} no esté disponible.</p>
      <ol className="font-fallback-list">{rows.map((row, index) => <li key={row.key}>
        <span className="font-fallback-order" aria-hidden="true">{index + 1}</span>
        <input ref={index === 0 ? first : undefined} id={id + '-' + row.key} aria-label={'Fuente de respaldo ' + (index + 1)}
          value={row.name} list={id + '-names'} required disabled={busy} maxLength={100}
          placeholder="Nombre de familia" onChange={event => setRows(rows.map(item => item.key === row.key ? { ...item, name: event.target.value } : item))} />
        <button className="icon-button" type="button" {...controlTip("Subir")} aria-label={'Subir respaldo ' + (index + 1)}
          disabled={busy || index === 0} onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
        <button className="icon-button" type="button" {...controlTip("Bajar")} aria-label={'Bajar respaldo ' + (index + 1)}
          disabled={busy || index === rows.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
        <button className="icon-button remove" type="button" {...controlTip("Quitar")} aria-label={'Quitar respaldo ' + (index + 1)} disabled={busy}
          onClick={() => setRows(rows.filter(item => item.key !== row.key))}><X size={15} /></button>
      </li>)}</ol>
      <datalist id={id + '-names'}>{[...new Set([...systemFamilies, ...fonts.filter(f => f.id !== family.id).map(f => f.name)])]
        .map(name => <option key={name} value={name} />)}</datalist>
      <button type="button" className="button secondary font-add-fallback" disabled={busy || rows.length >= 12} onClick={() => {
        const key = nextKey.current++; newest.current = key; setRows([...rows, { key, name: '' }]);
      }}><Plus size={14} aria-hidden="true" />Agregar respaldo</button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div><div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancelar</button>
      <button className="button primary" type="submit" disabled={busy || !dirty || names.some(name => !name)}>{busy ? 'Guardando…' : 'Guardar cambios'}</button></div></form>
  </Modal>;
}

function RemoveDialog({ family, face, fonts, busy, change, onClose, onSaved }: Omit<DialogProps, 'onDirtyChange'> & {
  family: SiteFontFamily; face: SiteFontFace;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  async function remove() {
    if (busy) return;
    try {
      await change(() => family.faces.length === 1 ? fonts.filter(item => item.id !== family.id)
        : fonts.map(item => item.id === family.id ? { ...family, faces: family.faces.filter(item => item !== face) } : item));
      onSaved('Variante quitada.');
    } catch (cause) { setError(errorText(cause)); }
  }
  return <Modal title="Quitar variante" className="site-font-dialog" initialFocus={cancel} closeDisabled={busy} onClose={onClose}>
    <div className="modal-body form-grid"><p>Se quitará <strong>{family.name}, {weightName(face.weight)}, {styleName(face.style)}</strong> del sitio.</p>
      {family.faces.length === 1 && <p className="muted-note">Es la última variante. También se quitará la familia del selector del editor.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}</div>
    <div className="modal-actions"><button ref={cancel} className="button secondary" type="button" disabled={busy} onClick={onClose}>Cancelar</button>
      <button className="button site-delete-confirm" type="button" disabled={busy} onClick={remove}>{busy ? 'Quitando…' : 'Quitar variante'}</button></div>
  </Modal>;
}

function FontInventorySkeleton({ fallback = false }: { fallback?: boolean }) {
  return <ul className="font-list" aria-hidden="true">
    {(fallback ? [0] : [0, 1]).map(row => <li key={row}>
      <div className="font-record"><SettingsSkeleton width="8rem" /><SettingsSkeleton width="14rem" height=".8em" /></div>
      <div className="font-row-actions"><SettingsSkeleton width={fallback ? '6rem' : '9rem'} height="1.8rem" /></div>
    </li>)}
  </ul>;
}

export function SiteFontsPanel({ siteId, value: fonts = emptyFonts, busy, loading = false, cloud, onSave, onBusyChange, onDirtyChange }: PanelProps) {
  const id = useId();
  const base = '/sites/' + encodeURIComponent(siteId) + '/fonts';
  const [selected, setSelected] = useState<GoogleFontCatalogEntry>();
  const catalog = useFontResource<{ families: GoogleFontCatalogEntry[] }>(cloud && !loading ? base + '/catalog' : undefined);
  const detail = useFontResource<GoogleFontDetail>(cloud && !loading && selected ? base + '/catalog/' + encodeURIComponent(selected.id) : undefined);
  const [action, setAction] = useState<FontAction>();
  const [googleDirty, setGoogleDirty] = useState(false);
  const [dialogDirty, setDialogDirty] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [notice, setNotice] = useState<{ text: string; section: 'installed' | 'fallback' }>();
  const uploadInput = useRef<HTMLInputElement>(null);
  const writer = useRef<AbortController | null>(null);
  const locked = busy || loading;
  const catalogPending = cloud && !catalog.data && !catalog.error;
  useDraftGuard(googleDirty || dialogDirty, onDirtyChange);
  useEffect(() => () => {
    if (writer.current) { writer.current.abort(); onBusyChange(false); }
  }, [onBusyChange]);
  async function change(build: Parameters<ChangeFonts>[0]) {
    if (writer.current || locked) throw new Error('Esperá a que termine la operación.');
    const controller = new AbortController();
    writer.current = controller; onBusyChange(true);
    try {
      const next = await build(controller.signal);
      controller.signal.throwIfAborted();
      const issue = siteFontsError(next, cloud ? siteId : undefined);
      if (issue) throw new Error(issue);
      await onSave(next);
    } finally {
      writer.current = null;
      if (!controller.signal.aborted) onBusyChange(false);
    }
  }
  function startAction(next: FontAction) {
    setNotice(undefined); setUploadError(''); setAction(next);
  }
  function selectFile(file?: File) {
    if (!file || locked) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !Object.hasOwn(fontMime, ext)) { setUploadError('Elegí un archivo WOFF2, WOFF, TTF u OTF.'); return; }
    if (!file.size || file.size > fontFileLimit) { setUploadError('Elegí un archivo con contenido de hasta ' + fileSize(fontFileLimit) + '.'); return; }
    startAction({ kind: 'upload', file, format: ext as FontFormat });
  }
  const dialog = { fonts, busy, change, onDirtyChange: setDialogDirty, onClose: () => { if (!writer.current) setAction(undefined); },
    onSaved: (text: string) => { setAction(undefined); setNotice({ text, section: action?.kind === 'fallback' ? 'fallback' : 'installed' }); } };

  return <div className="site-fonts">
    <section className="font-section" aria-labelledby={id + '-google'}>
      <h2 id={id + '-google'}>Google Fonts</h2>
      <div className="font-catalog-row">
        <CatalogPicker entries={catalog.data?.families} selected={loading ? undefined : selected} installed={loading ? emptyFonts : fonts}
          disabled={locked || !catalog.data} loading={catalogPending} onSelect={setSelected} />
        <p className="font-help">{cloud ? <>Podés ver muestras en <a href="https://fonts.google.com/" rel="noopener noreferrer" target="_blank">Google Fonts</a>.
          Forma aloja los archivos de las variantes que agregues.</> : 'Iniciá sesión en Forma para usar el catálogo de Google Fonts.'}</p>
      </div>
      {(catalog.error || detail.error) && <div className="font-retry"><p className="form-error" role="alert">{catalog.error || detail.error}</p>
        <button type="button" className="button secondary" onClick={catalog.error ? catalog.retry : detail.retry}>Reintentar</button></div>}
      {!loading && selected && !detail.data && !detail.error && <form className="font-variants" aria-label={'Opciones de ' + selected.family}>
        <SettingsLoading>Cargando variantes de {selected.family}…</SettingsLoading>
        <div className="font-variant-fields">
          <fieldset disabled><legend>Variantes</legend><SettingsSkeleton width="9rem" /></fieldset>
          <fieldset disabled><legend>Alfabetos</legend><SettingsSkeleton width="7rem" /></fieldset>
        </div>
        <div className="font-add-actions"><button type="submit" className="button primary" disabled>Agregar fuente</button></div>
      </form>}
      {detail.data && <GoogleVariants key={detail.data.id} detail={detail.data} fonts={fonts} busy={busy} base={base}
        change={change} onDirtyChange={setGoogleDirty} />}
    </section>
    <section className="font-section" aria-labelledby={id + '-custom'}>
      <h2 id={id + '-custom'}>Fuentes personalizadas</h2>
      <div className="font-custom-upload">
        <input type="file" ref={uploadInput} hidden aria-label="Archivo de fuente" accept=".woff2,.woff,.ttf,.otf" disabled={locked}
          onChange={event => { selectFile(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
        <button className="button secondary" type="button" disabled={locked} onClick={() => uploadInput.current?.click()}>
          <Upload size={15} aria-hidden="true" />Subir archivo</button>
        <p className="font-help">Subí una fuente en formato WOFF2, WOFF, TTF u OTF.<br />Hasta {fileSize(fontFileLimit)} por archivo.</p>
      </div>
      {!loading && uploadError && <p role="alert" className="form-error">{uploadError}</p>}
    </section>
    <section className="font-section font-installed" aria-labelledby={id + '-installed'}>
      <h2 id={id + '-installed'}>Fuentes instaladas</h2>
      {loading ? <><SettingsLoading>Cargando fuentes instaladas…</SettingsLoading><FontInventorySkeleton /></> :
        fonts.length ? <ul className="font-list" aria-label="Variantes instaladas">{fonts.flatMap(family => family.faces.map(face => {
        const label = family.name + ', ' + face.weight + ', ' + styleName(face.style);
        const formats = [...new Set(face.files.map(file => file.format.toUpperCase()))];
        const sizes = new Map(face.files.map(file => [file.src, file.size]));
        const size = [...sizes.values()].reduce((total, bytes) => total + bytes, 0);
        return <li key={family.id + '/' + faceKey(face)}>
          <div className="font-record"><strong>{family.name}</strong>
            <div className="font-metadata"><span>{weightName(face.weight)}</span><span>{styleName(face.style)}</span>
              <span>{formats.join(', ')}</span><span>{fileSize(size)}</span><span>Carga {face.display}</span></div>
          </div>
          <div className="font-row-actions">
            <button type="button" className="button secondary" aria-label={'Editar ' + label} disabled={busy}
              onClick={() => startAction({ kind: 'edit', family, face })}><Pencil size={13} aria-hidden="true" />Editar</button>
            <button type="button" className="button secondary" aria-label={'Quitar ' + label} disabled={busy}
              onClick={() => startAction({ kind: 'remove', family, face })}><Trash2 size={13} aria-hidden="true" />Quitar</button>
          </div>
        </li>;
      }))}</ul> : <p className="font-empty">Todavía no agregaste fuentes a este sitio.</p>}
      {!loading && notice?.section === 'installed' && <p className="account-success" role="status">{notice.text}</p>}
    </section>
    {(loading || fonts.length > 0) && <section className="font-section" aria-labelledby={id + '-fallback'}>
      <h2 id={id + '-fallback'}>Fuentes de respaldo</h2>
      <p className="font-help">Configurá qué familias probará el navegador si una fuente no está disponible.</p>
      {loading ? <FontInventorySkeleton fallback /> : <ul className="font-list" aria-label="Respaldos por familia">{fonts.map(family => <li key={family.id}>
        <div className="font-record"><strong>{family.name}</strong><span className="font-stack">
          {family.fallback.length ? family.fallback.join(', ') : 'Predeterminado del navegador'}</span></div>
        <button type="button" className="button secondary" aria-label={'Configurar respaldos de ' + family.name} disabled={busy}
          onClick={() => startAction({ kind: 'fallback', family })}><Pencil size={13} aria-hidden="true" />Configurar</button>
      </li>)}</ul>}
      {!loading && notice?.section === 'fallback' && <p className="account-success" role="status">{notice.text}</p>}
    </section>}
    {!loading && (action?.kind === 'upload' || action?.kind === 'edit') && <FaceDialog {...dialog} action={action} siteId={siteId} cloud={cloud} />}
    {!loading && action?.kind === 'fallback' && <FallbackDialog {...dialog} family={action.family} />}
    {!loading && action?.kind === 'remove' && <RemoveDialog {...dialog} family={action.family} face={action.face} />}
  </div>;
}
