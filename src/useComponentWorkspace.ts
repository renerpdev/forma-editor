import { useCallback, useEffect, useRef, useState } from 'react';
import type { Component, Editor, Page } from 'grapesjs';
import { componentSelectionTarget } from './componentEditing';

export interface ComponentLevel {
  main: Component;
  root: Component;
  source?: Component;
  canvas: boolean;
  variant: string;
}

const presentation = { temporary: true, noCount: true, noUndo: true, avoidStore: true };

export function useComponentWorkspace(editor: Editor | null) {
  const [levels, setLevels] = useState<ComponentLevel[]>([]);
  const trail = useRef<ComponentLevel[]>([]);
  const origin = useRef<{ page: Page; selection?: Component; scroll: number } | undefined>(undefined);
  const scratch = useRef<Page | undefined>(undefined);
  const transitioning = useRef(false);
  const generation = useRef(0);

  const navigate = useCallback((next: ComponentLevel[], selection?: Component) => {
    if (!editor || (!next.length && !trail.current.length)) return;
    const current = editor.Pages.getSelected();
    if (!current) return;
    if (!origin.current) origin.current = { page: current, selection: editor.getSelected(), scroll: editor.Canvas.getWindow()?.scrollY ?? 0 };
    const base = origin.current;
    const level = next.at(-1);
    const previous = scratch.current;
    const ticket = ++generation.current;
    trail.current = next;
    transitioning.current = true;
    try {
      editor.UndoManager.skip(() => {
        editor.select();
        let destination = base.page;
        if (level?.canvas) {
          if (previous?.getMainFrame().refComponent === level.main) destination = previous;
          else {
            // Native reference frames render the actual definition, including definitions
            // without page instances. No staging instance enters the symbol graph.
            destination = editor.Pages.add({
              name: level.main.getName(), skipFromStorage: true,
              frames: [{ refComponent: level.main }],
            }, presentation)!;
          }
        }
        scratch.current = level?.canvas ? destination : undefined;
        if (current !== destination) editor.Pages.select(destination, presentation);
        if (previous && previous !== destination && editor.Pages.get(previous.getId())) {
          // The shell owns an empty wrapper; the referenced definition belongs
          // to the library. Let Grapes dispose the shell and unregister its frame.
          const frame = previous.getMainFrame();
          frame.unset('refComponent', { silent: true });
          editor.UndoManager.remove(previous.getFrames());
          editor.Pages.remove(previous, { ...presentation, temporary: false });
        }
      });
    } finally { transitioning.current = false; }
    if (!level) origin.current = undefined;
    setLevels(next);
    const root = level?.root ?? base.page.getMainComponent();
    const focus = selection ?? level?.root ?? base.selection;
    if (focus && (focus === root || focus.parents().includes(root))) editor.select(focus);
    else if (level) editor.select(level.root);
    if (!level && previous) {
      const restoreScroll = () => {
        if (!editor.getModel().destroyed && generation.current === ticket && editor.Pages.getSelected() === base.page)
          editor.Canvas.getWindow()?.scrollTo(0, base.scroll);
      };
      requestAnimationFrame(restoreScroll);
    }
  }, [editor]);

  const open = useCallback((main: Component, source: Component | undefined, canvas: boolean, variant: string) => {
    const path = trail.current;
    const index = path.findIndex(level => level.main === main);
    const dedicated = canvas || !!path.at(-1)?.canvas || !source;
    const level = { main, source: source ?? path[index]?.source, root: dedicated ? main : source!, canvas: dedicated, variant };
    navigate([...(index < 0 ? path : path.slice(0,index)), level]);
  }, [navigate]);

  const backTo = useCallback((index: number) => {
    const path = trail.current;
    if (index < -1 || index >= path.length - 1) return;
    navigate(path.slice(0,index+1), path[index+1]?.source);
  }, [navigate]);

  const leaveFor = useCallback((node: Component) => {
    if (!editor) return;
    const index = trail.current.findLastIndex(level => node === level.root || node.parents().includes(level.root));
    const next = trail.current.slice(0,index+1);
    navigate(next, componentSelectionTarget(editor,node,next.at(-1)?.root));
  }, [editor,navigate]);

  const setVariant = useCallback((variant: string) => {
    const path = trail.current, level = path.at(-1);
    if (!level || level.variant === variant) return;
    const next = [...path.slice(0,-1), { ...level, variant }];
    trail.current = next;
    setLevels(next);
  }, []);

  useEffect(() => () => {
    generation.current++;
    trail.current = [];
    origin.current = undefined;
    scratch.current = undefined;
  }, [editor]);
  return { levels, current: levels.at(-1), origin, trail, transitioning, open, backTo, leaveFor, setVariant };
}
