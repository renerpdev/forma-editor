import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Component, Editor } from 'grapesjs';
import { Clock3, Maximize2, Pause, Play, SkipBack, SkipForward, X, ZoomIn, ZoomOut } from 'lucide-react';
import { createMotionTimeline } from './motionPlayback';
import { endTime, properties, roundTime, seconds, type Interaction } from './interactions';
import type { ChangeInteraction } from './InteractionPanels';
import { controlTip } from './controlTip';

interface Props {
  editor: Editor; owner: Component; item: Interaction; selectedAction?: string;
  onSelect: (key: string) => void; onChange: ChangeInteraction; onClose: () => void;
}
export function MotionTimeline({ editor, owner, item, selectedAction, onSelect, onChange, onClose }: Props) {
  const timeline = useRef<ReturnType<typeof createMotionTimeline> | null>(null);
  const clock = useRef<HTMLOutputElement>(null);
  const ruler = useRef<HTMLInputElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<{ key: string; start: number; x: number; width: number; current: number }>();
  const duration = endTime(item);
  const span = Math.max(1, Math.ceil((duration + Math.min(1, duration / 4)) * 4) / 4);
  const refresh = () => { if (editor.Canvas.getFrameEl()) editor.Canvas.refresh({ spots: true }); };
  // A tween updates these three transport indicators without rebuilding every action row on each frame.
  const displayTime = useCallback((time: number) => {
    if (clock.current) clock.current.value = seconds(time) + ' / ' + seconds(duration);
    if (ruler.current) {
      ruler.current.value = String(time);
      ruler.current.setAttribute('aria-valuetext', seconds(time));
    }
    if (playhead.current) playhead.current.style.left = (100 * time / span) + '%';
  }, [duration, span]);

  useLayoutEffect(() => {
    displayTime(0);
    setPlaying(false);
    return () => {
      if (timeline.current) {
        timeline.current.revert();
        timeline.current = null;
        if (editor.Canvas.getFrameEl()) editor.Canvas.refresh({ spots: true });
      }
    };
  }, [editor, owner, item, displayTime]);

  function player() {
    const element = owner.getEl() ?? (owner.is('wrapper') ? editor.Canvas.getBody() : undefined);
    if (!element || !duration) return;
    if (!timeline.current) {
      timeline.current = createMotionTimeline(element, item);
      const track = timeline.current.timeline;
      track.onUpdate = () => { displayTime(track.iterationCurrentTime / 1000); refresh(); };
      track.onComplete = () => setPlaying(false);
    }
    return timeline.current;
  }
  function seek(to: number) {
    const current = player();
    if (!current) return;
    current.seek(Math.max(0, Math.min(duration, to)) * 1000);
    displayTime(current.timeline.iterationCurrentTime / 1000);
    setPlaying(false);
  }
  function togglePlay() {
    const track = player()?.timeline;
    if (!track) return;
    if (playing) { track.pause(); setPlaying(false); return; }
    track.speed = speed;
    if (track.completed || track.iterationCurrentTime >= track.iterationDuration) track.restart();
    else track.play();
    setPlaying(true);
  }
  function moveAction(key: string, start: number) {
    onChange(previous => ({ ...previous, actions: previous.actions.map(action => action.id === key ? { ...action, start: roundTime(Math.max(0, start)) } : action) }));
  }

  return <section className="motion-timeline" aria-label="Línea de tiempo de la interacción">
    <header className="motion-transport">
      <div className="motion-timeline-name" data-control-tip={item.name}><Clock3 size={14} /><strong>{item.name}</strong></div>
      <div className="transport-buttons" role="group" aria-label="Controles de reproducción">
        <output ref={clock} aria-label="Tiempo actual" aria-live="off" />
        <button type="button" className="icon-button" disabled={!duration} data-control-tip="Ir al inicio" aria-label="Ir al inicio" onClick={() => seek(0)}><SkipBack size={13} /></button>
        <button type="button" className="icon-button motion-play" disabled={!duration} {...controlTip(playing ? 'Pausar' : 'Reproducir')}
          aria-label={playing ? 'Pausar animación' : 'Reproducir animación'} onClick={togglePlay}>{playing ? <Pause size={14} /> : <Play size={14} />}</button>
        <button type="button" className="icon-button" disabled={!duration} data-control-tip="Ir al final" aria-label="Ir al final" onClick={() => seek(duration)}><SkipForward size={13} /></button>
        <select aria-label="Velocidad de reproducción" value={speed} onChange={event => {
          const next = Number(event.target.value);
          setSpeed(next);
          if (timeline.current) timeline.current.timeline.speed = next;
        }}>
          <option value={0.5}>0,5×</option><option value={1}>1×</option><option value={2}>2×</option>
        </select>
      </div>
      <div className="transport-buttons motion-zoom">
        <button type="button" className="icon-button" {...controlTip("Ajustar escala")} aria-label="Ajustar escala de tiempo" onClick={() => setZoom(1)}><Maximize2 size={13} /></button>
        <button type="button" className="icon-button" {...controlTip("Alejar")} aria-label="Alejar línea de tiempo" disabled={zoom <= 1} onClick={() => setZoom(zoom - 1)}><ZoomOut size={14} /></button>
        <button type="button" className="icon-button" {...controlTip("Acercar")} aria-label="Acercar línea de tiempo" disabled={zoom >= 4} onClick={() => setZoom(zoom + 1)}><ZoomIn size={14} /></button>
      </div>
      <button type="button" className="icon-button" data-control-tip="Cerrar línea de tiempo" aria-label="Cerrar línea de tiempo" onClick={onClose}><X size={15} /></button>
    </header>
    <div className="motion-tracks-scroll"><div className="motion-tracks" style={{ width: `${zoom * 100}%` }}>
      <div className="motion-ruler">
        {Array.from({ length: zoom * 4 + 1 }, (_, i) => <small key={i}>{seconds(span * i / (zoom * 4))}</small>)}
        <input ref={ruler} type="range" step="0.01" min={0} max={span} defaultValue={0} disabled={!duration} aria-label="Posición de reproducción"
          onChange={e => seek(Math.min(duration, Number(e.target.value)))} />
      </div>
      <div className="motion-lanes">
        {item.actions.map((action, i) => {
          const current = drag?.key === action.id ? drag.current : action.start;
          const title = properties[action.property].label;
          const draggedStart = (clientX: number) => {
            if (!drag || drag.key !== action.id) return action.start;
            const next = drag.start + (clientX - drag.x) * span / drag.width;
            return roundTime(Math.max(0, Math.min(span - action.duration, next)));
          };
          return <div className="motion-lane" key={action.id}><button type="button" className={'motion-clip' + (action.id === selectedAction ? ' current' : '')}
            {...controlTip(`${title} · ${seconds(current)} – ${seconds(current + action.duration)}`)} aria-label={`Pista ${i + 1}, ${title}`}
            aria-pressed={action.id === selectedAction} style={{ left: `${100 * current / span}%`, width: `${100 * action.duration / span}%` }}
            onClick={() => onSelect(action.id)} onPointerDown={event => {
              if (event.button !== 0) return;
              onSelect(action.id);
              const width = event.currentTarget.parentElement!.getBoundingClientRect().width;
              if (!width) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ key: action.id, start: action.start, current: action.start, x: event.clientX, width });
            }} onPointerMove={event => {
              if (drag?.key !== action.id) return;
              setDrag({ ...drag, current: draggedStart(event.clientX) });
            }} onPointerUp={event => {
              const next = draggedStart(event.clientX);
              if (next !== action.start) moveAction(action.id, next);
              setDrag(undefined);
            }} onPointerCancel={() => setDrag(undefined)} onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              moveAction(action.id, action.start + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 0.25 : 0.05));
            }}><i />{title}</button></div>;
        })}
        {!item.actions.length && <p className="side-empty">Añade una acción en el inspector para empezar la secuencia.</p>}
      </div>
      <div ref={playhead} aria-hidden="true" className="motion-playhead" />
    </div></div>
  </section>;
}
