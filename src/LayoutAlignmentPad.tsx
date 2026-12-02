import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { Position } from './flexLayout';
import type { Styles } from './model';
import type { StyleBinding } from './StyleInputs';
import { controlTip } from './controlTip';

const positions: readonly Position[] = ['min', 'center', 'max'];
const pointNames = [
  'Arriba a la izquierda', 'Arriba al centro', 'Arriba a la derecha',
  'Centro a la izquierda', 'Centro', 'Centro a la derecha',
  'Abajo a la izquierda', 'Abajo al centro', 'Abajo a la derecha',
];

export function alignmentPoint(index: number) {
  return { x: positions[index % 3], y: positions[Math.floor(index / 3)] };
}

interface PointEdits { single: Styles; alternate: Styles; cross?: Styles }

export function LayoutAlignmentPad({ x, y, children, alternateLabel, crossLabel, editsAt, write }: {
  x: string; y: string; children: ReactNode; alternateLabel: string; crossLabel?: string;
  editsAt: (index: number) => PointEdits; write: StyleBinding['setMany'];
}) {
  const group = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<number>();
  const firstClick = useRef<{ point: number; edits: PointEdits; undoSingle?: () => boolean }>(undefined);
  const col = positions.findIndex(position => position === x), row = positions.findIndex(position => position === y);
  const selected = col < 0 || row < 0 ? -1 : row * 3 + col;
  function click(index: number, event: MouseEvent<HTMLButtonElement>) {
    if (event.detail === 2) return;
    const edits = editsAt(index);
    if (event.metaKey || event.ctrlKey || (event.altKey && edits.cross)) {
      firstClick.current = undefined;
      write(event.altKey && edits.cross ? edits.cross : edits.alternate);
    } else if (event.detail === 0) { firstClick.current = undefined; write(edits.single); }
    else {
      const first: NonNullable<typeof firstClick.current> = { point: index, edits };
      firstClick.current = first;
      write(edits.single, undo => { first.undoSingle = undo; });
    }
  }
  function alternate(index: number, fromPointer: boolean) {
    const first = fromPointer && firstClick.current?.point === index ? firstClick.current : undefined;
    firstClick.current = undefined;
    first?.undoSingle?.();
    write((first?.edits ?? editsAt(index)).alternate);
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'Enter' && (event.shiftKey || (event.altKey && crossLabel))) {
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) {
        if (event.altKey && crossLabel) { const edits = editsAt(index); if (edits.cross) write(edits.cross); }
        else alternate(index, false);
      }
      return;
    }
    const col = index % 3;
    const targets: Record<string, number> = {
      ArrowLeft: col > 0 ? index - 1 : index, ArrowRight: col < 2 ? index + 1 : index,
      ArrowUp: index >= 3 ? index - 3 : index, ArrowDown: index < 6 ? index + 3 : index, Home: 0, End: 8,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault(); event.stopPropagation();
    group.current?.querySelectorAll('button')[targets[event.key]]?.focus();
  }
  return <div className="flex-alignment-pad" ref={group} role="group" aria-label="Alineación visual"
    aria-description={'Doble clic o Mayús + Intro para ' + alternateLabel + '.' + (crossLabel ? ' Alt + clic para ' + crossLabel + '.' : '')}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) { setFocused(undefined); firstClick.current = undefined; }
    }}>
    {children}
    {pointNames.map((label, index) => <button key={label} type="button" {...controlTip(label + ' · Doble clic para ' + alternateLabel)}
      aria-label={label} aria-pressed={selected === index} aria-keyshortcuts={crossLabel ? 'Shift+Enter Alt+Enter' : 'Shift+Enter'}
      tabIndex={index === (focused ?? (selected < 0 ? 4 : selected)) ? 0 : -1}
      onFocus={() => setFocused(index)} onKeyDown={event => navigate(event, index)}
      onClick={event => click(index, event)} onDoubleClick={event => {
        if (!event.altKey && !event.ctrlKey && !event.metaKey) alternate(index, true);
      }} />)}
  </div>;
}
