import { useCallback, useId, useRef, useState } from 'react';
import { Layers2, LayoutGrid, Menu, Moon, Settings2 } from 'lucide-react';
import { ContextMenu, type MenuAction } from './ContextMenu';
import type { ContextPoint } from './canvasElementMenu';

export function EditorMenu({ onDashboard, onSettings, onTheme, groups = [], helpActions = [], frameDocument }: {
  onDashboard: () => void;
  onSettings?: () => void;
  onTheme: () => void;
  helpActions?: MenuAction[];
  groups?: MenuAction[][];
  frameDocument?: Document | null;
}) {
  const [point, setPoint] = useState<ContextPoint>();
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback((restoreFocus = true) => {
    setPoint(undefined);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }, []);
  function open() {
    const box = trigger.current?.getBoundingClientRect();
    if (box) setPoint({ x: box.left, y: box.bottom + 3 });
  }

  const navigation: MenuAction[] = [{ label: 'Dashboard', icon: LayoutGrid, run: onDashboard }];
  if (onSettings) navigation.push({ label: 'Ajustes del sitio', icon: Settings2, run: onSettings });
  return <div className="editor-menu">
    <button className={'icon-button editor-menu-trigger' + (point ? ' active' : '')} type="button" ref={trigger}
      aria-label="Menú de Forma" aria-haspopup="menu" aria-expanded={!!point} aria-controls={point ? menuId : undefined}
      onClick={() => { if (point) close(); else open(); }} onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); open(); }
      }}>
      <Layers2 className="editor-menu-logo" size={20} strokeWidth={2.2} aria-hidden="true" />
      <Menu className="editor-menu-burger" size={20} aria-hidden="true" />
    </button>
    {point && <ContextMenu id={menuId} label="Menú del sitio" point={point} groups={[navigation, ...groups, [{ label: 'Tema', icon: Moon, opensDialog: true, run: onTheme }, ...helpActions]]}
      opener={trigger.current} frameDocument={frameDocument} showHeading={false} onClose={close} />}
  </div>;
}
