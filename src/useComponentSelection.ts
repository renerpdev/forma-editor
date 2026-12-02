import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Component, Editor } from 'grapesjs';
import { modelAt, observeCanvasFrame } from './canvasFrame';
import { canNestComponent, componentDefinition, componentSelectionTarget } from './componentEditing';
import { canEditChildren } from './elementEdits';
import type { ComponentLevel } from './useComponentWorkspace';

interface Actions {
  onEnter: (instance: Component) => void;
  onOutside: (node: Component) => void;
  draggedDefinition: RefObject<Component | undefined>;
}

export function useComponentSelection(editor: Editor | null, enabled: boolean, level: ComponentLevel | undefined,
  trail: RefObject<ComponentLevel[]>, transitioning: RefObject<boolean>, actions: Actions) {
  const callbacks = useRef(actions);
  callbacks.current = actions;
  useLayoutEffect(() => {
    if (!editor || !enabled) return;
    const manager = editor.Components;
    const nativeCanMove = manager.canMove;
    manager.canMove = function(target, source, index) {
      const scope = trail.current.at(-1)?.root;
      const model = source && typeof source === 'object' && manager.isComponent(source) ? source : undefined;
      const definition = callbacks.current.draggedDefinition.current ?? (model ? componentDefinition(editor,model) : undefined);
      if (!canEditChildren(editor,target,scope) || (model && (scope === model ||
          (model.em === editor.getModel() && model.parent() && componentSelectionTarget(editor,model,scope) !== model))) ||
          (definition && !canNestComponent(editor,target,definition))) return { result: false, reason: 2, target };
      return nativeCanMove.call(this,target,source,index);
    };
    type NativeOptions = { abort?: boolean; useValid?: boolean; event?: MouseEvent | PointerEvent | KeyboardEvent };
    const select = (node: Component, options: NativeOptions) => {
      if (!node || transitioning.current) return;
      const scope = trail.current.at(-1);
      const target = componentSelectionTarget(editor,node,scope?.root);
      if (target === node) return;
      options.abort = true; options.useValid = false;
      if (target) editor.select(target, { event: options.event });
      else if (!scope?.canvas && options.event) callbacks.current.onOutside(node);
    };
    const hover = (node: Component | undefined, options: NativeOptions) => {
      if (!node || transitioning.current) return;
      const target = componentSelectionTarget(editor,node,trail.current.at(-1)?.root);
      if (target === node) return;
      options.abort = true; options.useValid = false;
      editor.getModel().setHovered(target);
    };
    const protectRoot = ({options}: {options: {abort?: boolean; target?: Component | Component[]}}) => {
      const scope = trail.current.at(-1)?.root;
      if (!scope) return;
      const nodes = options.target ? [options.target].flat() : editor.getSelectedAll();
      if (nodes.some(node => node === scope || componentSelectionTarget(editor,node,scope) !== node)) options.abort = true;
    };
    const destructiveCommands = ['tlb-delete','tlb-clone','tlb-move','core:component-delete','core:component-drag']
      .map(id => 'command:run:before:' + id).join(' ');
    const toolbar = () => {
      const scope = trail.current.at(-1)?.root;
      editor.getContainer()?.toggleAttribute('data-forma-component-root-selected', !!scope && editor.getSelected() === scope);
    };
    editor.on(destructiveCommands,protectRoot);
    editor.on('component:selected component:deselected',toolbar);
    editor.on('component:select:before',select);
    editor.on('component:hover:before',hover);
    const model = editor.getModel();
    const unbind = observeCanvasFrame(editor, (frame,doc) => {
      const owner = frame.ownerDocument, frameRoot = doc.documentElement, frameWindow = doc.defaultView;
      const clearHover = () => { if (!model.destroyed && model.getHovered()) model.setHovered(); };
      // Pointer events from the site do not bubble into the editor document.
      // A pointer over an editor surface has left the site, even if its leave event was missed.
      const outerPointer = (event: PointerEvent) => { if (event.target !== frame) clearHover(); };
      const visibility = () => { if (owner.hidden) clearHover(); };
      owner.addEventListener('pointerover',outerPointer,true);
      owner.addEventListener('pointerdown',outerPointer,true);
      owner.addEventListener('visibilitychange',visibility);
      frame.addEventListener('pointerleave',clearHover);
      frameRoot?.addEventListener('pointerleave',clearHover);
      doc.addEventListener('pointercancel',clearHover,true);
      frameWindow?.addEventListener('blur',clearHover);
      const double = (event: MouseEvent) => {
        const node = modelAt(editor,event.target);
        if (!node || event.button !== 0) return;
        const root = trail.current.at(-1)?.root;
        const target = componentSelectionTarget(editor,node,root);
        if (!target || target === root || !componentDefinition(editor,target)) return;
        event.preventDefault(); event.stopImmediatePropagation();
        callbacks.current.onEnter(target);
      };
      const outside = (event: MouseEvent) => {
        const scope = trail.current.at(-1), node = modelAt(editor,event.target);
        if (!scope || !node || event.button !== 0 || scope.root === node || node.parents().includes(scope.root)) return;
        event.preventDefault(); event.stopImmediatePropagation();
        if (scope.canvas) editor.select();
        else callbacks.current.onOutside(node);
      };
      doc.addEventListener('dblclick',double,true);
      doc.addEventListener('click',outside,true);
      return () => {
        doc.removeEventListener('dblclick',double,true);
        doc.removeEventListener('click',outside,true);
        owner.removeEventListener('pointerover',outerPointer,true);
        owner.removeEventListener('pointerdown',outerPointer,true);
        owner.removeEventListener('visibilitychange',visibility);
        frame.removeEventListener('pointerleave',clearHover);
        frameRoot?.removeEventListener('pointerleave',clearHover);
        doc.removeEventListener('pointercancel',clearHover,true);
        frameWindow?.removeEventListener('blur',clearHover);
        clearHover();
      };
    });
    return () => {
      unbind(); manager.canMove = nativeCanMove;
      editor.off(destructiveCommands,protectRoot);
      editor.off('component:selected component:deselected',toolbar);
      editor.getContainer()?.removeAttribute('data-forma-component-root-selected');
      editor.off('component:select:before',select);
      editor.off('component:hover:before',hover);
    };
  }, [editor,enabled,trail,transitioning]);

  useLayoutEffect(() => {
    if (!editor || !enabled) return;
    return observeCanvasFrame(editor, (frame,doc) => {
      const sheet = doc.createElement('style');
      sheet.textContent = '[data-forma-editor-atomic] *{pointer-events:none!important}' +
        '[data-forma-editor-atomic].gjs-selected,[data-forma-editor-focused].gjs-selected{outline-color:#53bd86!important}';
      doc.head?.append(sheet);
      const marked = new Set<HTMLElement>();
      let scheduled = 0;
      let focused: HTMLElement | undefined;
      const paint = () => {
        scheduled = 0;
        const currentFrame = editor.Pages.getSelected()?.getMainFrame();
        const scope = level?.root;
        const opened = new Set(scope ? [scope,...scope.parents()] : []);
        const next = new Set<HTMLElement>();
        for (const main of editor.Components.getSymbols()) for (const instance of editor.Components.getSymbolInfo(main).instances) {
          if (opened.has(instance)) continue;
          const el = instance.getEl(currentFrame);
          if (el?.ownerDocument === doc) { next.add(el); el.setAttribute('data-forma-editor-atomic',''); }
        }
        for (const el of marked) if (!next.has(el)) el.removeAttribute('data-forma-editor-atomic');
        marked.clear(); next.forEach(el => marked.add(el));
        focused?.removeAttribute('data-forma-editor-focused');
        focused = scope?.getEl(currentFrame);
        if (focused?.ownerDocument === frame.contentDocument) focused?.setAttribute('data-forma-editor-focused','');
      };
      const refresh = () => { if (!scheduled) scheduled = requestAnimationFrame(paint); };
      const events = 'component:mount component:add component:remove component:toggled component:update:attributes undo redo';
      editor.on(events,refresh); paint(); refresh();
      return () => {
        cancelAnimationFrame(scheduled); editor.off(events,refresh); sheet.remove();
        for (const el of marked) el.removeAttribute('data-forma-editor-atomic');
        focused?.removeAttribute('data-forma-editor-focused');
      };
    });
  }, [editor,enabled,level?.root]);
}
