import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import type { Editor } from 'grapesjs';
import { CloudUpload, FolderPlus, ImagePlus, Link2, PanelLeftClose, Pencil, Search, Trash2, X } from 'lucide-react';
import { addImageAssets, imageName, imageSource, type ImageAsset } from './assets';
import { updateSite } from './core';
import { imageFileTypes } from './imageFile';
import { AssetThumbnail } from './AssetThumbnail';
import { matchesLibrarySearch } from './layouts';
import { id, type AssetFolder, type DragItem } from './model';
import { controlTip } from './controlTip';

type UploadResult = { added: number; duplicates: number; errors: string[] };
type FolderForm = 'new' | 'rename' | 'remove' | 'link';

interface Props {
  editor: Editor | null;
  assets: ImageAsset[];
  folders: AssetFolder[];
  targetName?: string;
  acceptDrop: boolean;
  onUpload: (files: File[], folder?: string) => Promise<UploadResult>;
  onUse: (assetId: string) => void;
  onDrag: (item: DragItem, event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  pin: ReactNode;
  onClose: () => void;
}

function AssetForm({ label, initial = '', placeholder, submit, onSave, onCancel }: {
  label: string; initial?: string; placeholder?: string; submit: string;
  onSave: (value: string) => string | void; onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  return <form className="asset-form" onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onCancel(); }
  }} onSubmit={event => {
    event.preventDefault();
    if (value.trim()) setError(onSave(value.trim()) ?? '');
  }}>
    <label className="field"><span className="field-label">{label}</span>
      <input autoFocus value={value} placeholder={placeholder} onFocus={event => event.currentTarget.select()} required
        onChange={event => { setValue(event.target.value); setError(''); }} />
    </label>
    {error && <p className="asset-error" role="alert">{error}</p>}
    <div className="asset-form-actions">
      <button type="button" className="button secondary" onClick={onCancel}>Cancelar</button>
      <button type="submit" className="button primary" disabled={!value.trim()}>{submit}</button>
    </div>
  </form>;
}

export function AssetsPanel({ editor, assets, folders, targetName, acceptDrop, onUpload, onUse, onDrag, onDragEnd, pin, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [folderForm, setFolderForm] = useState<FolderForm>();
  const [assetForm, setAssetForm] = useState<'rename' | 'remove'>();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const uploadInProgress = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const useButton = useRef<HTMLButtonElement>(null);
  const activeFolder = folders.find(folder => filter === `folder:${folder.id}`);
  const folderId = activeFolder?.id;
  const view = activeFolder ? filter : filter === 'unfiled' ? 'unfiled' : 'all';
  const folderNames = useMemo(() => new Map(folders.map(folder => [folder.id, folder.name])), [folders]);
  const matches = useMemo(() => assets.filter(asset => {
    const name = folderNames.get(asset.folder ?? '');
    return (folderId ? asset.folder === folderId : view !== 'unfiled' || !name) &&
      matchesLibrarySearch(query, asset.name, name ?? '', /^data:/i.test(asset.src) ? '' : imageName(asset.src));
  }), [assets, folderNames, folderId, query, view]);
  const selected = matches.find(asset => asset.id === selectedId);

  const upload = useCallback(async (files: File[]) => {
    if (!files.length || uploadInProgress.current) return;
    uploadInProgress.current = true;
    setUploading(true);
    setNotice(undefined);
    try {
      const { added, duplicates, errors } = await onUpload(files, folderId);
      const messages: string[] = [];
      if (added) {
        messages.push(added === 1 ? '1 imagen añadida.' : `${added} imágenes añadidas.`);
        setQuery('');
      }
      if (duplicates) messages.push(duplicates === 1 ? '1 imagen ya estaba en Recursos.' : `${duplicates} imágenes ya estaban en Recursos.`);
      if (errors.length) messages.push(errors.length === 1 ? errors[0] : `${errors.length} archivos sin cargar. ${errors[0]}`);
      setNotice({ text: messages.join(' '), error: !!errors.length });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'No se pudieron cargar los archivos.', error: true });
    } finally {
      uploadInProgress.current = false;
      setUploading(false);
    }
  }, [folderId, onUpload]);

  useEffect(() => {
    if (!acceptDrop || !editor) return;
    const isFileDrag = (event: globalThis.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const over = (event: globalThis.DragEvent) => {
      if (!isFileDrag(event) || !event.dataTransfer) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = uploadInProgress.current ? 'none' : 'copy';
      setDragging(!uploadInProgress.current);
    };
    const leave = (event: globalThis.DragEvent) => {
      if (isFileDrag(event) && !event.relatedTarget) setDragging(false);
    };
    const drop = (event: globalThis.DragEvent) => {
      if (!isFileDrag(event) || !event.dataTransfer) return;
      event.preventDefault();
      event.stopPropagation();
      setDragging(false);
      void upload(Array.from(event.dataTransfer.files));
    };
    function listen(doc: Document, add: boolean) {
      if (add) {
        doc.addEventListener('dragover', over, true);
        doc.addEventListener('dragleave', leave, true);
        doc.addEventListener('drop', drop, true);
      } else {
        doc.removeEventListener('dragover', over, true);
        doc.removeEventListener('dragleave', leave, true);
        doc.removeEventListener('drop', drop, true);
      }
    }
    let frame: Document | null | undefined;
    const attachFrame = () => {
      const next = editor.Canvas.getDocument();
      if (next === frame) return;
      if (frame) listen(frame, false);
      frame = next;
      if (frame) listen(frame, true);
    };
    listen(document, true);
    attachFrame();
    editor.on('canvas:frame:load:body', attachFrame);
    return () => {
      listen(document, false);
      if (frame) listen(frame, false);
      editor.off('canvas:frame:load:body', attachFrame);
    };
  }, [editor, acceptDrop, upload]);

  function setFolder(name: string, existing?: AssetFolder) {
    if (!editor) return;
    if (folders.some(folder => folder.id !== existing?.id && folder.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'))) {
      return 'Ya hay una carpeta con ese nombre.';
    }
    const key = existing?.id ?? id();
    updateSite(editor, site => {
      site.assetFolders = [...(site.assetFolders ?? []).filter(folder => folder.id !== key), { id: key, name }];
    });
    setFilter(`folder:${key}`);
    setQuery('');
    setFolderForm(undefined);
  }

  function removeFolder() {
    if (!editor || !activeFolder) return;
    for (const asset of editor.AssetManager.getAll().models) {
      if (asset.get('formaFolder') === folderId) asset.set('formaFolder', '');
    }
    updateSite(editor, site => { site.assetFolders = site.assetFolders?.filter(folder => folder.id !== folderId) ?? []; });
    setFilter('unfiled');
    setFolderForm(undefined);
  }
  function addUrl(value: string) {
    if (!editor) return;
    const src = imageSource(value);
    if (!src || /^data:/i.test(src)) return 'Introduce una URL http, https o una ruta de imagen.';
    const { added } = addImageAssets(editor, [{ src, folder: folderId }]);
    setNotice({ text: added ? 'Imagen añadida.' : 'La imagen ya estaba en Recursos.' });
    if (added) setQuery('');
    setFolderForm(undefined);
  }
  function selectAsset(key: string, fromKeyboard: boolean) {
    setSelectedId(current => current === key ? '' : key);
    setAssetForm(undefined);
    if (fromKeyboard && selectedId !== key) requestAnimationFrame(() => useButton.current?.focus());
  }
  const model = selected && editor?.AssetManager.getAll().get(selected.id);
  const action = targetName ? 'Usar en la imagen' : 'Insertar imagen';
  const ready = !!editor && acceptDrop;

  return <>
    <header className="panel-heading">
      <h2>Recursos</h2>
      <button type="button" className="icon-button" disabled={!ready} {...controlTip("Nueva carpeta")} aria-label="Nueva carpeta de recursos" onClick={() => setFolderForm('new')}><FolderPlus size={16} /></button>
      <button type="button" className="icon-button" disabled={!ready} data-control-tip="Añadir imagen por URL" aria-label="Añadir imagen por URL" onClick={() => setFolderForm('link')}><Link2 size={16} /></button>
      <button type="button" className="icon-button" disabled={!ready || uploading} {...controlTip("Subir archivos")} aria-label="Subir recursos" onClick={() => fileInput.current?.click()}><CloudUpload size={17} /></button>
      {pin}
      <button type="button" className="icon-button" {...controlTip("Cerrar panel")} aria-label="Cerrar panel izquierdo" onClick={onClose}><PanelLeftClose size={15} /></button>
    </header>
    <input ref={fileInput} hidden type="file" aria-label="Archivos de recursos" multiple accept={imageFileTypes} onChange={event => {
      const files = Array.from(event.currentTarget.files ?? []);
      event.currentTarget.value = '';
      void upload(files);
    }} />
    <div className="asset-controls" onKeyDown={event => {
      if (event.key === 'Escape' && query && !folderForm) { event.stopPropagation(); event.preventDefault(); setQuery(''); }
    }}>
      <div className="asset-filter">
        <label className="asset-select">
          <select aria-label="Filtrar recursos por carpeta" value={view} onChange={event => { setFilter(event.target.value); setFolderForm(undefined); setAssetForm(undefined); }}>
            <option value="all">Todos los recursos</option>
            <option value="unfiled">Sin carpeta</option>
            {folders.map(folder => <option key={folder.id} value={`folder:${folder.id}`}>{folder.name}</option>)}
          </select>
        </label>
        {activeFolder && <>
          <button type="button" className="icon-button" disabled={!ready} {...controlTip("Renombrar carpeta")} aria-label="Renombrar carpeta de recursos" onClick={() => setFolderForm('rename')}><Pencil size={13} /></button>
          <button type="button" className="icon-button remove" disabled={!ready} {...controlTip("Quitar carpeta")} aria-label="Quitar carpeta de recursos" onClick={() => setFolderForm('remove')}><Trash2 size={13} /></button>
        </>}
      </div>
      <div className="search-field"><Search size={14} aria-hidden="true" />
        <input type="search" aria-label="Buscar recursos" placeholder="Buscar recursos…" value={query} autoFocus
          onChange={event => { setQuery(event.target.value); setAssetForm(undefined); }} />
        {query && <button type="button" className="icon-button" aria-label="Limpiar búsqueda de recursos" onClick={() => setQuery('')}><X size={12} /></button>}
      </div>
      {folderForm === 'new' && <AssetForm key="new" label="Nombre de la carpeta" submit="Crear carpeta" onSave={name => setFolder(name)} onCancel={() => setFolderForm(undefined)} />}
      {folderForm === 'rename' && activeFolder && <AssetForm key="rename" label="Nombre de la carpeta" initial={activeFolder.name} submit="Guardar"
        onSave={name => setFolder(name, activeFolder)} onCancel={() => setFolderForm(undefined)} />}
      {folderForm === 'link' && <AssetForm key="link" label="URL de imagen" placeholder="https://…" submit="Añadir imagen" onSave={addUrl} onCancel={() => setFolderForm(undefined)} />}
      {folderForm === 'remove' && activeFolder && <div className="asset-form">
        <p>¿Quitar «{activeFolder.name}»? Sus recursos pasarán a Sin carpeta.</p>
        <div className="asset-form-actions">
          <button type="button" className="button secondary" onClick={() => setFolderForm(undefined)}>Cancelar</button>
          <button type="button" className="button danger" onClick={removeFolder}>Quitar carpeta</button>
        </div>
      </div>}
    </div>
    <div className="panel-scroll asset-library">
      <button type="button" disabled={!ready || uploading} className={`asset-drop${matches.length ? ' compact' : ''}${dragging && acceptDrop ? ' active' : ''}`}
        onClick={() => fileInput.current?.click()}>
        <span className="asset-drop-icon"><ImagePlus size={matches.length ? 18 : 32} strokeWidth={1.4} /></span>
        <span><strong>{uploading ? 'Cargando imágenes…' : dragging && acceptDrop ? 'Suelta para cargar' : 'Suelta aquí tus imágenes'}</strong>
          {!matches.length && <small>O pulsa para elegir archivos. Hasta 1,5 MB por imagen.</small>}</span>
      </button>
      {notice && <p className={notice.error ? 'asset-status asset-error' : 'asset-status'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
      {query.trim() && !matches.length && <p className="side-empty">Sin recursos para «{query.trim()}».</p>}
      <ul className="asset-grid" aria-label="Imágenes del proyecto">
        {matches.map(asset => <li key={asset.id}>
          <button type="button" className="asset-tile" aria-pressed={selected?.id === asset.id} {...controlTip(asset.name)} onClick={event => selectAsset(asset.id, event.detail === 0)}
            draggable onDragStart={event => onDrag({ type: 'asset', assetId: asset.id }, event)} onDragEnd={onDragEnd}>
            <AssetThumbnail src={asset.src} /><span className="asset-name">{asset.name}</span>
          </button>
        </li>)}
      </ul>
    </div>
    {selected && model && <div className="asset-details" aria-label="Detalles del recurso">
      <div className="asset-details-heading">
        <div><strong data-control-tip={selected.name}>{selected.name}</strong>
          <small>{/^data:/i.test(selected.src) ? 'Imagen incorporada' : 'Imagen enlazada'}{selected.size ? ` · ${Math.max(1, Math.round(selected.size / 1000))} KB` : ''}</small>
        </div>
        <button type="button" className="icon-button" data-control-tip="Renombrar recurso" aria-label="Renombrar recurso" disabled={!ready} onClick={() => setAssetForm('rename')}><Pencil size={13} /></button>
        <button type="button" className="icon-button remove" {...controlTip("Quitar de la biblioteca")} aria-label="Quitar recurso de la biblioteca" disabled={!ready} onClick={() => setAssetForm('remove')}><Trash2 size={14} /></button>
      </div>
      {assetForm === 'rename' && <AssetForm key={selected.id} label="Nombre del recurso" initial={selected.name} submit="Guardar" onCancel={() => setAssetForm(undefined)}
        onSave={name => { model.set('name', name); setAssetForm(undefined); }} />}
      {assetForm === 'remove' && <div className="asset-form">
        <p>¿Quitar «{selected.name}» de la biblioteca?</p>
        <div className="asset-form-actions">
          <button type="button" className="button secondary" onClick={() => setAssetForm(undefined)}>Cancelar</button>
          <button type="button" className="button danger" onClick={() => {
            editor?.AssetManager.remove(model);
            setAssetForm(undefined);
          }}>Quitar recurso</button>
        </div>
      </div>}
      {!assetForm && <>
        <label className="asset-select">
          <select aria-label="Carpeta del recurso" value={folderNames.has(selected.folder ?? '') ? selected.folder : ''} disabled={!ready}
            onChange={event => model.set('formaFolder', event.target.value)}>
            <option value="">Sin carpeta</option>
            {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
          </select>
        </label>
        <button ref={useButton} type="button" className="button primary" {...controlTip(targetName ? `Usar en «${targetName}»` : 'Insertar en el lienzo')} disabled={!ready}
          onClick={() => onUse(selected.id)}><ImagePlus size={15} />{action}</button>
      </>}
    </div>}
  </>;
}
