import { createTimeline } from 'animejs/timeline';
import type { Interaction, MotionProperty } from './interactions';
import { breakpoints, breakpointMedia, type Device } from '../shared/breakpoints';
import { createTextReveal } from './textReveal';

// Preserve the coverage of existing device filters. The newer, more specific
// choices can be used independently of the CSS inheritance of an element.
export const motionDeviceQueries: Record<Device, string> = {
  desktop: `(min-width: ${breakpoints.tablet.max + 1}px)`,
  tablet: `(min-width: ${breakpoints.mobile.max + 1}px) and ${breakpointMedia('tablet')}`,
  landscape: `(min-width: ${breakpoints.mobile.max + 1}px) and ${breakpointMedia('landscape')}`,
  mobile: breakpointMedia('mobile')!,
  wide1280: breakpointMedia('wide1280')!, wide1440: breakpointMedia('wide1440')!, wide1920: breakpointMedia('wide1920')!,
};

export function motionSequenceTag(sequences: Interaction[][]) {
  return '<script type="application/json" data-forma-secuencias>' + JSON.stringify(sequences).replace(/</g, '\\u003c') + '</script>';
}

// The same factory is embedded in exported pages. Its only runtime dependency is the supplied Anime.js timeline.
export function motionTimelines(makeTimeline: typeof createTimeline, makeReveal: typeof createTextReveal) {
  const easing = { none: 'linear', 'power2.out': 'outCubic', 'power2.in': 'inCubic', 'power2.inOut': 'inOutCubic', 'back.out(1.4)': 'outBack(1.4)' } as const;
  const axes = { x: ['translateX'], y: ['translateY'], rotation: ['rotate'], scale: ['scaleX', 'scaleY'], opacity: ['opacity'],
    rotationX: ['rotateX'], rotationY: ['rotateY'], typewriter: ['percentage'] } as const;
  const originals = new WeakMap<HTMLElement, { value: string; priority: string; users: number }>();

  function transformAxes(matrix: DOMMatrix) {
    const scaleX = Math.hypot(matrix.m11, matrix.m12, matrix.m13);
    const scaleY = matrix.is2D && scaleX ? (matrix.a * matrix.d - matrix.b * matrix.c) / scaleX : Math.hypot(matrix.m21, matrix.m22, matrix.m23);
    const angle = scaleX ? Math.atan2(matrix.b, matrix.a) : Math.atan2(-matrix.c, matrix.d);
    return { translateX: matrix.m41, translateY: matrix.m42, rotate: angle * 180 / Math.PI, scaleX, scaleY };
  }

  return (element: HTMLElement, interaction: Interaction) => {
    const view = element.ownerDocument.defaultView!;
    const rotor = element.hasAttribute('data-forma-flip-card') && interaction.actions.some(action => action.property === 'rotationY')
      ? element.querySelector<HTMLElement>(':scope > [data-forma-flip-rotor]') : null;
    if (rotor) rotor.setAttribute('data-forma-flip-playing', '');
    const animated = rotor ?? element;
    const computed = view.getComputedStyle(animated);
    const matrix = new DOMMatrix(computed.transform && computed.transform !== 'none' ? computed.transform : undefined);
    const base = { ...transformAxes(matrix), opacity: Number(computed.opacity), rotateX: 0, rotateY: 0, percentage: 100 };
    const transforms = interaction.actions.some(action => action.property !== 'opacity' && action.property !== 'typewriter');
    const reveal = interaction.actions.some(action => action.property === 'typewriter') ? makeReveal(element) : undefined;
    const progress = { percentage: 100 };
    const paint = () => reveal?.show(progress.percentage);
    if (transforms) {
      const existing = originals.get(animated);
      if (existing) existing.users++;
      else {
        originals.set(animated, { value: animated.style.transform, priority: animated.style.getPropertyPriority('transform'), users: 1 });
        // Anime reads inline transform functions. Preserve the stylesheet's other axes, skew and 3D effects.
        const { translateX, translateY, rotate, scaleX, scaleY } = base;
        const basis = new DOMMatrix().translate(translateX, translateY).rotate(rotate).scale(scaleX || 1, scaleY || 1);
        const rest = basis.inverse().multiply(matrix);
        if (!scaleX) rest.m11 = 1;
        if (!scaleY) rest.m22 = 1;
        animated.style.transform = `translateX(${translateX}px) translateY(${translateY}px) rotate(${rotate}deg) scaleX(${scaleX}) scaleY(${scaleY}) rotateX(0deg) rotateY(0deg) matrix3d(${Array.from(rest.toFloat64Array()).join(',')})`;
      }
    }

    const timeline = makeTimeline({ autoplay: false, loop: interaction.repeat, alternate: interaction.alternate, defaults: { composition: 'none' } });
    const lastEnd = new Map<MotionProperty, { time: number; value: number }>();
    for (const action of [...interaction.actions].sort((a, b) => a.start - b.start)) {
      const position = action.start * 1000;
      const duration = action.duration * 1000;
      const ratio = action.property === 'opacity' || action.property === 'scale' ? 100 : 1;
      const previous = lastEnd.get(action.property);
      const holdFrom = previous?.time ?? 0;
      const typing = action.property === 'typewriter';
      const target = typing ? progress : animated;
      const callbacks: Record<string, () => void> = typing ? { onUpdate: paint } : {};
      for (const axis of axes[action.property]) {
        // A gap holds the previous value when the playhead crosses it in either direction.
        if (position > holdFrom) {
          const holdValue = previous?.value ?? base[axis];
          timeline.add(target, { [axis]: [holdValue, holdValue], duration: position - holdFrom, ease: 'linear', ...callbacks }, holdFrom);
        }
        timeline.add(target, { [axis]: [action.from / ratio, action.to / ratio], duration, ease: easing[action.ease], ...callbacks }, position);
      }
      if (!previous || position + duration >= previous.time)
        lastEnd.set(action.property, { time: position + duration, value: action.to / ratio });
    }
    let reverted = false;
    return {
      timeline,
      seek(milliseconds: number) {
        // The ruler and pointer cover one iteration. Its right edge belongs to the ending frame.
        const loopEdge = milliseconds === timeline.iterationDuration && interaction.repeat !== 0 && !interaction.alternate;
        timeline.pause().seek(loopEdge ? milliseconds * (1 - Number.EPSILON) : milliseconds);
        if (reveal) paint();
      },
      revert() {
        if (reverted) return;
        reverted = true;
        timeline.revert();
        reveal?.revert();
        const original = transforms && originals.get(animated);
        if (original && --original.users === 0) {
          animated.style.setProperty('transform', original.value, original.priority);
          rotor?.removeAttribute('data-forma-flip-playing');
          originals.delete(animated);
        }
      },
    };
  };
}

export const createMotionTimeline = /* @__PURE__ */ motionTimelines(createTimeline, createTextReveal);

export function bindMotion(doc: Document, sequences: Interaction[][], build: typeof createMotionTimeline,
  queries: Record<Device, string> = motionDeviceQueries) {
  const view = doc.defaultView;
  if (!view || !sequences.length) return () => {};
  const cleanups: (() => void)[] = [];
  for (const element of doc.querySelectorAll<HTMLElement>('[data-forma-motion]')) {
    const items = sequences[Number(element.getAttribute('data-forma-motion'))];
    if (!items) continue;
    for (const item of items) {
      if (!item.enabled || !item.actions.length) continue;
      const flip = item.trigger === 'hover' && element.hasAttribute('data-forma-flip-card') &&
        item.actions.some(action => action.property === 'rotationY') && !!element.querySelector(':scope > [data-forma-flip-rotor]');
      const width = item.device === 'all' ? '' : ' and ' + queries[item.device];
      const hover = flip ? ' and (hover: hover) and (pointer: fine)' : '';
      const media = view.matchMedia?.(`(prefers-reduced-motion: no-preference)${width}${hover}`);
      let timeline: ReturnType<typeof build> | undefined;
      const getPlayer = () => timeline ??= build(element, item);
      const play = () => {
        if (media && !media.matches) return;
        const track = getPlayer().timeline;
        if (flip) track.play();
        else track.restart();
      };
      const reset = () => { timeline?.revert(); timeline = undefined; };
      const listen = (target: EventTarget, name: string, fn: EventListener, capture = false) => {
        target.addEventListener(name, fn, capture);
        cleanups.push(() => target.removeEventListener(name, fn, capture));
      };
      let onEnable: (() => void) | undefined;
      const syncFlip = () => { if (flip) element.toggleAttribute('data-forma-flip-ready', !media || media.matches); };
      syncFlip();
      if (media) listen(media, 'change', () => { syncFlip(); if (media.matches) onEnable?.(); else reset(); });
      if (flip) cleanups.push(() => element.removeAttribute('data-forma-flip-ready'));
      cleanups.push(reset);

      switch (item.trigger) {
        case 'click': listen(element, 'click', play); break;
        case 'load': onEnable = play; play(); break;
        case 'hover': {
          let over = false;
          let focused = false;
          const leave = () => {
            // Reuse the current playhead so a leave or re-entry can interrupt the turn without a jump.
            if (flip) timeline?.timeline.reverse();
            else reset();
          };
          if (flip) onEnable = () => { if (over || focused) play(); };
          listen(element, 'pointerenter', () => { over = true; if (!focused) play(); });
          listen(element, 'pointerleave', () => { over = false; if (!focused) leave(); });
          listen(element, 'focusin', () => { if (!over && !focused) play(); focused = true; });
          listen(element, 'focusout', (ev) => {
            focused = element.contains((ev as FocusEvent).relatedTarget as Node | null);
            if (!over && !focused) leave();
          });
          break;
        }
        case 'move':
          listen(element, 'pointermove', (ev) => {
            if (media && !media.matches) return;
            const bounds = element.getBoundingClientRect();
            if (bounds.width) {
              const fraction = Math.max(0, Math.min(1, ((ev as PointerEvent).clientX - bounds.left) / bounds.width));
              const player = getPlayer();
              player.seek(fraction * player.timeline.iterationDuration);
            }
          });
          listen(element, 'pointerleave', reset);
          break;
        case 'scroll': {
          if (!view.IntersectionObserver) { onEnable = play; play(); break; }
          let visible = false;
          const observer = new view.IntersectionObserver((entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting && !visible) play();
              visible = entry.isIntersecting;
            }
          });
          observer.observe(element);
          onEnable = () => { if (visible) play(); };
          cleanups.push(() => observer.disconnect());
          break;
        }
        case 'event':
          listen(doc, item.eventName, (ev) => { if (ev.target === doc || element.contains(ev.target as Node)) play(); }, true);
          break;
        case 'popover':
          listen(doc, 'toggle', (ev) => {
            const opened = ev.target as HTMLElement;
            const local = element.closest('[popover]');
            if (!opened.hasAttribute?.('popover') || (local && local !== opened)) return;
            if ((ev as ToggleEvent).newState === 'open') play(); else reset();
          }, true);
          break;
        case 'dialog': {
          const local = element.closest('dialog');
          const observer = new view.MutationObserver((changes) => {
            for (const change of changes) {
              const dialog = change.target as HTMLElement;
              if (dialog.tagName !== 'DIALOG' || (local && local !== dialog)) continue;
              if (dialog.hasAttribute('open')) play(); else reset();
            }
          });
          observer.observe(local ?? doc.body, { attributes: true, attributeFilter: ['open'], subtree: !local });
          if (local?.open || (!local && doc.querySelector('dialog[open]'))) play();
          cleanups.push(() => observer.disconnect());
          break;
        }
      }
    }
  }
  return () => { for (const cleanup of cleanups.reverse()) cleanup(); };
}
