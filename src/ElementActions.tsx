import { useCallback, useEffect, useRef, useState } from 'react';
import type { Component, Editor, Frame, Selector } from 'grapesjs';
import {
  ArrowUpLeft, Box, ClipboardPaste, Component as ComponentIcon, Copy, CornerLeftUp, ExternalLink, Link, Pencil, Plus, Scissors, Settings2, Tags, Trash2,
} from 'lucide-react';
import { ContextMenu, type MenuAction } from './ContextMenu';
import { Modal, NameDialog } from './Dialogs';
import type { ContextPoint, OpenElementMenu } from './canvasElementMenu';
import { templateComponent } from './collectionList';
import { componentDefinition, componentSelectionTarget } from './componentEditing';
import { canCopyToProject, makeProjectFragment, readProjectFragment } from './projectFragment';
import { copyText } from './clipboard';
import {
  canCopyElement, canCreateComponent, canDuplicateElement, canPasteAt, canRemoveElement, canWrapElement, captureElement,
  containersToWrap, duplicateClass, duplicateElement, elementName, imageLink, outdentDestination,
  pasteElement, removeElement, renameClass, validClass, wrapElement, type ElementCopy,
} from './elementEdits';

type MenuRequest = { node: Component; point: ContextPoint; returnFocus?: HTMLElement };
type NameRequest = { node: Component; className?: string; kind: 'element' | 'add' | 'rename' | 'duplicate' };
type Shortcut = 'cut' | 'copy' | 'paste' | 'duplicate' | 'delete' | 'rename';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl+';
const modKey = isMac ? 'Meta+' : 'Control+';
const localClass = (value: string) => value.trim().replace(/^\./, '');

function namePrompt(request: NameRequest) {
  if (request.kind === 'element') return { title: 'Renombrar elemento', label: 'Nombre en el Navegador', initial: elementName(request.node), action: 'Guardar nombre' };
  if (request.kind === 'add') return { title: 'Añadir clase', label: 'Nombre de la clase', action: 'Aplicar clase' };
  if (request.kind === 'rename') return { title: 'Renombrar clase', label: 'Nuevo nombre', initial: request.className, action: 'Guardar nombre', description: 'El nombre cambia en todos los elementos que usan esta clase.' };
  return { title: 'Duplicar clase', label: 'Nombre de la copia', initial: request.className + '-copia', action: 'Duplicar clase',
    description: 'Copia los estilos y aplica la nueva clase al elemento seleccionado.' };
}

export function useElementActions({ editor, enabled, pageId, scopeRoot, normalizeTarget, variantStyleName, onSelect, onSettings, onCreateComponent, onEditComponent, notify }: {
  editor: Editor | null;
  enabled: boolean;
  pageId: string;
  scopeRoot?: Component;
  normalizeTarget?: (node: Component) => Component | undefined;
  variantStyleName?: string;
  onSelect: (node: Component) => void;
  onSettings: (node: Component) => void;
  onCreateComponent: (node: Component) => void;
  onEditComponent?: (node: Component) => void;
  notify: (text: string) => void;
}) {
  const [menu, setMenu] = useState<MenuRequest>();
  const [name, setName] = useState<NameRequest>();
  const [importAt, setImportAt] = useState<Component>();
  const elementClipboard = useRef<ElementCopy | undefined>(undefined);
  const classClipboard = useRef<Selector[]>([]);
  const boundary = scopeRoot ?? editor?.Pages.get(pageId)?.getMainComponent();
  const present = useCallback((node: Component) =>
    !!boundary && (node === boundary || node.parents().includes(boundary)), [boundary]);
  const targetFor = useCallback((node: Component) => {
    if (!editor) return;
    const target = normalizeTarget ? normalizeTarget(node) : componentSelectionTarget(editor, node, scopeRoot);
    return target && present(target) ? target : undefined;
  }, [editor, scopeRoot, normalizeTarget, present]);

  useEffect(() => {
    if (!menu || !editor) return;
    const dismiss = () => setMenu(undefined);
    const owner = editor.Pages.get(pageId)?.getMainFrame();
    const unload = (event?: { frame: Frame }) => { if (!event || event.frame === owner) dismiss(); };
    editor.on('page:select', dismiss);
    editor.on('canvas:frame:unload', unload);
    return () => { editor.off('page:select', dismiss); editor.off('canvas:frame:unload', unload); };
  }, [editor, menu, pageId]);

  const open = useCallback<OpenElementMenu>((node, point, returnFocus) => {
    if (!editor || !enabled || name || importAt) return;
    const target = targetFor(node);
    if (!target) return;
    onSelect(target);
    setMenu({ node: target, point, returnFocus });
  }, [editor, enabled, name, importAt, onSelect, targetFor]);

  const close = useCallback((restore = true) => {
    setMenu(undefined);
    if (restore) menu?.returnFocus?.focus({ preventScroll: true });
  }, [menu]);

  const edit = useCallback((action: Shortcut, original: Component) => {
    if (!editor) return;
    const node = targetFor(templateComponent(original));
    if (!node) return;
    if (action === 'copy' || action === 'cut') {
      if (!canCopyElement(node) || action === 'cut' && !canRemoveElement(editor, node, scopeRoot)) return;
      elementClipboard.current = captureElement(editor, node);
      if (action === 'cut') removeElement(editor, node, scopeRoot);
      notify(action === 'cut' ? 'Elemento cortado.' : 'Elemento copiado.');
    }
    if (action === 'paste' && elementClipboard.current) {
      if (!pasteElement(editor, node, elementClipboard.current, true, scopeRoot)) notify('Elige un contenedor compatible para pegar el elemento.');
    }
    if (action === 'duplicate' && canCopyElement(node)) {
      if (!duplicateElement(editor, node, scopeRoot)) notify('Este elemento no se puede duplicar en su ubicación actual.');
    }
    if (action === 'delete') removeElement(editor, node, scopeRoot);
    if (action === 'rename' && !node.is('wrapper') && (node === scopeRoot || !componentDefinition(editor, node)))
      setName({ node, kind: 'element' });
  }, [editor, notify, scopeRoot, targetFor]);

  const keydown = useCallback((event: KeyboardEvent, node?: Component) => {
    if (!editor || !enabled || menu || name || importAt || event.defaultPrevented || event.isComposing) return;
    const target = event.target as Element | null;
    if (target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const key = event.key.toLowerCase();
    const modified = event.metaKey || event.ctrlKey;
    const clipboardKeys: Record<string, Shortcut> = { x: 'cut', c: 'copy', v: 'paste', d: 'duplicate' };
    const plainKeys: Record<string, Shortcut> = { delete: 'delete', backspace: 'delete', f2: 'rename' };
    const action = !event.altKey && !event.shiftKey ? (modified ? clipboardKeys[key] : plainKeys[key]) : undefined;
    if (!action) return;
    const owner = target?.ownerDocument;
    if ((action === 'copy' || action === 'cut') && owner?.getSelection()?.toString()) return;
    const candidate = node ?? editor.getSelected() ?? (action === 'paste' ? scopeRoot ?? editor.getWrapper() : undefined);
    const selected = candidate && targetFor(candidate);
    if (!selected) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (node) onSelect(selected);
    edit(action, selected);
  }, [editor, enabled, menu, name, importAt, edit, onSelect, scopeRoot, targetFor]);

  useEffect(() => {
    setMenu(undefined);
    setName(undefined);
    setImportAt(undefined);
  }, [pageId, scopeRoot, variantStyleName]);
  let content;
  if (editor && enabled && menu && targetFor(menu.node) === menu.node) {
    const target = templateComponent(menu.node);
    const removable = canRemoveElement(editor, target, scopeRoot);
    const copyable = canCopyElement(target);
    const duplicate = canDuplicateElement(editor, target, scopeRoot);
    const transferable = copyable && canCopyToProject(target);
    const pasteable = canPasteAt(editor, target, scopeRoot);
    const outdent = outdentDestination(editor, target, scopeRoot);
    const wrap = canWrapElement(editor, target, scopeRoot);
    const src = imageLink(menu.node);
    const classes = target.getClasses();
    const copiedClasses = classClipboard.current.map(selector => selector.getName()).filter(className => !classes.includes(className));
    const nameClass = (kind: NameRequest['kind'], className?: string) => setName({ kind, node: target, className });
    const parents = target.parents().filter(node => present(node) && (node.get('selectable') || node.is('wrapper')));
    const definition = componentDefinition(editor, menu.node);
    const closedInstance = !!definition && menu.node !== scopeRoot;
    const editComponent = definition && onEditComponent ? () => onEditComponent(menu.node) : undefined;
    const byClass = (action: (className: string) => void) => [classes.map((className): MenuAction => ({
      label: '.' + className, icon: Tags, run: () => action(className),
    }))];
    const classAction = (label: string, kind: 'rename' | 'duplicate' | 'remove', icon: MenuAction['icon']): MenuAction => {
      const run = (className: string) => kind === 'remove' ? target.removeClass(className) : nameClass(kind, className);
      if (classes.length > 1) return { label, icon, submenu: byClass(run) };
      return { label, icon, disabled: classes.length === 0, run: () => { if (classes[0]) run(classes[0]); } };
    };
    const groups: MenuAction[][] = [
      [
        ...(editComponent ? [{ label: 'Editar componente', icon: ComponentIcon, run: editComponent }] : []),
        { label: 'Crear componente', icon: ComponentIcon, disabled: !canCreateComponent(editor, target, scopeRoot), run: () => onCreateComponent(target) },
        { label: 'Envolver en', icon: Box, disabled: !wrap, submenu: [containersToWrap.map(({ tag, label }) => ({ label, icon: Box, run: () => {
          const added = wrapElement(editor, target, tag, scopeRoot);
          if (added) onSelect(added);
          else notify('Este elemento necesita otro tipo de contenedor.');
        } }))] },
        { label: 'Mover al padre', icon: CornerLeftUp, disabled: !outdent, run: () => {
          const destination = outdentDestination(editor, target, scopeRoot);
          if (destination) { target.move(destination.parent, { at: destination.at }); onSelect(target); }
        } },
      ],
      [
        { label: 'Cortar', icon: Scissors, shortcut: mod + 'X', keys: modKey + 'X', disabled: !copyable || !removable, run: () => edit('cut', target) },
        { label: 'Copiar', icon: Copy, shortcut: mod + 'C', keys: modKey + 'C', disabled: !copyable, run: () => edit('copy', target) },
        { label: 'Pegar', icon: ClipboardPaste, shortcut: mod + 'V', keys: modKey + 'V', disabled: !elementClipboard.current || !pasteable, run: () => edit('paste', target) },
        { label: 'Copiar para otro proyecto', icon: ExternalLink, disabled: !transferable,
          description: copyable && !transferable ? 'Los elementos vinculados al CMS se copian entre páginas del mismo proyecto.' : undefined, run: () => {
          try {
            const fragment = makeProjectFragment(editor, target);
            void copyText(fragment).then(() => notify('Fragmento copiado. En el otro proyecto, usa «Pegar de otro proyecto».'), () => notify('El navegador no pudo copiar el fragmento.'));
          } catch (error) {
            notify(error instanceof Error ? error.message : 'No se pudo copiar el fragmento.');
          }
        } },
        { label: 'Pegar de otro proyecto', icon: ClipboardPaste, disabled: !pasteable, run: () => setImportAt(target) },
        { label: 'Duplicar', icon: Copy, shortcut: mod + 'D', keys: modKey + 'D', disabled: !duplicate, run: () => edit('duplicate', target) },
        { label: 'Eliminar', icon: Trash2, shortcut: 'Supr', keys: 'Delete', danger: true, disabled: !removable, run: () => edit('delete', target) },
      ],
      [
        { label: 'Abrir ajustes', icon: Settings2, run: () => onSettings(menu.node) },
        ...(target.get('tagName') === 'img' ? [{
          label: 'Copiar enlace de imagen', icon: Link, disabled: !src, run: () => {
            void copyText(src).then(() => notify('Enlace de imagen copiado.'), () => notify('El navegador no pudo copiar el enlace.'));
          },
        }] : []),
      ],
      [
        ...(!variantStyleName && !closedInstance ? [{ label: 'Clases', icon: Tags, submenu: [
          [
            { label: 'Añadir clase', icon: Plus, run: () => nameClass('add') },
            { label: 'Copiar clases', icon: Copy, disabled: !classes.length, run: () => { classClipboard.current = classes.flatMap(className => editor.Selectors.get('.' + className) ?? []); notify('Clases copiadas.'); } },
            { label: 'Pegar clases', icon: ClipboardPaste, disabled: !copiedClasses.length, run: () => target.addClass(copiedClasses) },
          ],
          [classAction('Renombrar clase', 'rename', Pencil), classAction('Duplicar clase', 'duplicate', Copy), classAction('Quitar clase', 'remove', Trash2)],
        ] }] : []),
      ],
      [
        { label: 'Seleccionar padre', icon: ArrowUpLeft, disabled: !parents.length, submenu: [parents.map(node => ({
          label: elementName(node), icon: Box, run: () => onSelect(node),
        }))] },
        { label: 'Renombrar elemento', icon: Pencil, shortcut: 'F2', keys: 'F2', disabled: target.is('wrapper') || closedInstance,
          run: () => edit('rename', target) },
      ],
    ];
    content = <ContextMenu key={pageId + '/' + menu.node.cid} label={elementName(menu.node)} point={menu.point} groups={groups}
      frameDocument={menu.returnFocus instanceof window.HTMLIFrameElement ? menu.returnFocus.contentDocument : editor.Canvas.getDocument()} onClose={close} />;
  }

  const nameDialog = editor && enabled && name && targetFor(name.node) === name.node && <NameDialog key={name.kind + '/' + name.node.cid}
    {...namePrompt(name)} onClose={() => setName(undefined)} validate={value => {
      if (name.kind === 'element') return;
      const next = localClass(value);
      if (!validClass(next)) return 'Escribe un nombre de clase válido, como tarjeta-principal.';
      if ((name.kind === 'rename' || name.kind === 'duplicate') && next !== name.className && editor.Selectors.get('.' + next)) return 'Ya existe una clase con ese nombre.';
      if (name.kind === 'duplicate' && next === name.className) return 'Elige un nombre distinto para la copia.';
    }} onSave={value => {
      const next = localClass(value);
      if (name.kind === 'element') name.node.setName(value);
      else if (name.kind === 'add') name.node.addClass(next);
      else if (name.className) {
        if (name.kind === 'rename' && next !== name.className) {
          renameClass(editor, name.className, next);
        } else if (name.kind === 'duplicate') duplicateClass(editor, name.node, name.className, next);
      }
      setName(undefined);
    }} />;
  const importDialog = editor && enabled && importAt && targetFor(importAt) === importAt && <FragmentDialog onClose={() => setImportAt(undefined)} onPaste={text => {
    const value = readProjectFragment(editor, text);
    if (!pasteElement(editor, importAt, value, true, scopeRoot)) throw new Error('Elige un contenedor compatible para este elemento.');
    setImportAt(undefined);
    notify('Fragmento pegado.');
  }} />;
  function reset() {
    setMenu(undefined);
    setName(undefined);
    setImportAt(undefined);
    elementClipboard.current = undefined;
    classClipboard.current = [];
  }
  return { open, keydown, close, reset, overlay: <>{content}{nameDialog}{importDialog}</> };
}

function FragmentDialog({ onClose, onPaste }: { onClose: () => void; onPaste: (text: string) => void }) {
  const [fragment, setFragment] = useState('');
  const [error, setError] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  return <Modal title="Pegar de otro proyecto" onClose={onClose} initialFocus={area}>
    <form onSubmit={event => {
      event.preventDefault();
      try { onPaste(fragment); }
      catch (error) { setError(error instanceof Error ? error.message : 'No se pudo pegar el fragmento.'); }
    }}>
      <div className="modal-body form-grid">
        <label className="field"><span className="field-label">Fragmento de Forma</span>
          <textarea ref={area} value={fragment} rows={4} onChange={event => { setFragment(event.target.value); setError(''); }} required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="modal-actions">
        <button type="button" className="button secondary" onClick={onClose}>Cancelar</button>
        <button type="submit" className="button primary" disabled={!fragment.trim()}>Pegar elemento</button>
      </div>
    </form>
  </Modal>;
}
