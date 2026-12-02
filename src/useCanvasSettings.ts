import { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor } from 'grapesjs';
import { cloudUser } from './cloudClient';
import { readPersonal, savePersonal } from './personalDraft';
import { withRecords } from './records';
import { observeCanvasFrame } from './canvasFrame';
import type { Device } from '../shared/breakpoints';
import { canvasSwitches, defaultCanvasSettings, readCanvasSettings, type CanvasSettings } from './canvasSettings';

type SettingsPatch = Partial<CanvasSettings>;
export type ChangeCanvasSettings = (patch: SettingsPatch | ((current: CanvasSettings) => SettingsPatch)) => void;

export function useCanvasSettings(site: string) {
  const actor = cloudUser()?.id;
  const [settings, setSettings] = useState(defaultCanvasSettings);
  const [error, setError] = useState('');
  const current = useRef(settings);
  const beforeLoad = useRef<SettingsPatch>({});
  const loaded = useRef(false);
  const writes = useRef(Promise.resolve());
  const alive = useRef(false);
  const readVersion = useRef(0);
  const localKey = 'canvas-settings:' + site;

  const persist = useCallback((next: CanvasSettings) => {
    writes.current = writes.current.then(async () => {
      if (cloudUser()?.id !== actor) return;
      if (actor) await savePersonal(site, 'canvas-settings', next);
      else await withRecords([localKey], 'readwrite', (_, write) => write(localKey, next));
      if (alive.current) setError('');
    }).catch(() => { if (alive.current) setError('No se pudieron guardar las preferencias del lienzo.'); });
  }, [actor, site, localKey]);

  useEffect(() => {
    let active = true;
    const version = ++readVersion.current;
    alive.current = true;
    const read = actor ? readPersonal<CanvasSettings>(site, 'canvas-settings')
      : withRecords([localKey], 'readonly', rows => rows[localKey]);
    void read.catch(() => undefined).then(saved => {
      if (version !== readVersion.current || cloudUser()?.id !== actor) return;
      const edits = beforeLoad.current;
      const next = { ...readCanvasSettings(saved), ...edits };
      current.current = next; loaded.current = true; beforeLoad.current = {};
      if (active) setSettings(next);
      if (Object.keys(edits).length) persist(next);
    });
    return () => { active = false; alive.current = false; };
  }, [actor, site, localKey, persist]);

  const change: ChangeCanvasSettings = useCallback(patch => {
    const delta = typeof patch === 'function' ? patch(current.current) : patch;
    const keys = Object.keys(delta) as (keyof CanvasSettings)[];
    if (!keys.some(key => current.current[key] !== delta[key])) return;
    const next = { ...current.current, ...delta };
    current.current = next; setSettings(next);
    if (loaded.current) persist(next);
    else Object.assign(beforeLoad.current, delta);
  }, [persist]);
  return { settings, change, error };
}

export function useCanvasShortcuts(editor: Editor | null, enabled: boolean, change: ChangeCanvasSettings,
  devices: readonly Device[], selectDevice: (device: Device) => void) {
  const lastRuler = useRef<Exclude<CanvasSettings['ruler'], 'none'>>('pinned');
  const lastGuide = useRef<Exclude<CanvasSettings['guides'], 'none'>>('lines');
  useEffect(() => {
    if (!editor || !enabled) return;
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || document.querySelector('dialog:modal')) return;
      const target = event.target as Element | null;
      if (target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable=false]), [role="textbox"], [role="dialog"], [role="menu"]')) return;
      const key = event.key.toLowerCase();
      if (!event.shiftKey) {
        const device = !event.metaKey && !event.ctrlKey && /^[1-9]$/.test(key) && devices[Number(key) - 1];
        if (!device) return;
        selectDevice(device);
      } else if (event.metaKey || event.ctrlKey) {
        const property = canvasSwitches.find(([, , shortcut]) => shortcut === key.toUpperCase())?.[0];
        if (!property) return;
        change(current => ({ [property]: !current[property] }));
      } else if (key === 'r') change(current => {
        if (current.ruler === 'none') return { ruler: lastRuler.current };
        lastRuler.current = current.ruler;
        return { ruler: 'none' };
      });
      else if (key === 'g') change(current => {
        if (current.guides === 'none') return { guides: lastGuide.current };
        lastGuide.current = current.guides;
        return { guides: 'none' };
      });
      else return;
      event.preventDefault();
      event.stopPropagation();
    }
    const unbindFrame = observeCanvasFrame(editor, (_frame, doc) => {
      doc.addEventListener('keydown', keydown, true);
      return () => doc.removeEventListener('keydown', keydown, true);
    });
    window.addEventListener('keydown', keydown, true);
    return () => {
      unbindFrame();
      window.removeEventListener('keydown', keydown, true);
    };
  }, [editor, enabled, change, devices, selectDevice]);
}
