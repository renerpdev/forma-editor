import { bindSiteNavbars } from './siteNavbarRuntime';
import { navbarStyles } from './siteNavbarStyles';
import { flipCardStyles } from './flipCardStyles';

// Used by both preview and the standalone ZIP. Keep the serialized functions self-contained.
function bindWidgets(doc: Document, isPreview = false) {
  const cleanups: (() => void)[] = [];
  let nextId = 0;
  function identify(el: HTMLElement) {
    while (!el.id) {
      const candidate = 'forma-control-' + ++nextId;
      if (!doc.getElementById(candidate)) el.id = candidate;
    }
    return el.id;
  }
  function listen(target: EventTarget, type: string, handler: EventListener) {
    target.addEventListener(type, handler);
    cleanups.push(() => target.removeEventListener(type, handler));
  }
  for (const strip of doc.querySelectorAll<HTMLElement>('[data-announcement-strip]')) {
    const list = strip.querySelector<HTMLElement>('[data-announcement-track]');
    const control = strip.querySelector<HTMLButtonElement>('button[data-announcement-pause]');
    const win = doc.defaultView;
    if (!list || !control || !win) continue;
    const motion = win.matchMedia('(prefers-reduced-motion: reduce)');
    const pauseLabel = control.textContent ?? '', resumeLabel = control.dataset.resumeLabel ?? pauseLabel;
    control.setAttribute('aria-controls', identify(list));
    let paused = false, timer = 0, frame = 0;
    const stopAnimation = () => win.cancelAnimationFrame(frame);
    const advance = () => {
      const bounds = list.getBoundingClientRect();
      if (bounds.bottom <= 0 || bounds.top >= win.innerHeight || list.matches(':hover, :focus-within')) return;
      const end = list.scrollWidth - list.clientWidth;
      const origin = bounds.left + list.clientLeft + parseFloat(win.getComputedStyle(list).paddingLeft);
      const next = [...list.children].map(item => item.getBoundingClientRect().left - origin)
        .find(offset => offset > 2);
      const from = list.scrollLeft;
      if (from >= end - 2) { list.scrollTo({ left: 0, behavior: 'instant' }); return; }
      const to = Math.min(end, from + (next ?? end));
      const start = win.performance.now();
      const move = (now: number) => {
        const progress = Math.min(1, Math.max(0, (now - start) / 400));
        list.scrollTo({ left: from + (to - from) * (1 - (1 - progress) ** 3), behavior: 'instant' });
        if (progress < 1) frame = win.requestAnimationFrame(move);
      };
      frame = win.requestAnimationFrame(move);
    };
    const update = () => {
      win.clearInterval(timer);
      stopAnimation();
      control.hidden = motion.matches || list.scrollWidth <= strip.clientWidth + 1;
      control.textContent = paused ? resumeLabel : pauseLabel;
      if (!control.hidden && !paused && !doc.hidden) timer = win.setInterval(advance, 6000);
    };
    listen(control, 'click', () => { paused = !paused; update(); });
    listen(list, 'pointerenter', stopAnimation);
    listen(list, 'pointerdown', stopAnimation);
    listen(list, 'focusin', stopAnimation);
    listen(motion, 'change', update);
    listen(doc, 'visibilitychange', update);
    const resize = new win.ResizeObserver(update);
    resize.observe(strip);
    for (const item of list.children) resize.observe(item);
    update();
    cleanups.push(() => { win.clearInterval(timer); stopAnimation(); resize.disconnect(); control.hidden = true; control.textContent = pauseLabel; });
  }
  for (const input of doc.querySelectorAll<HTMLInputElement>('input[type="date"]:is([data-date-from], [data-date-from-today])')) {
    const startId = input.dataset.dateFrom;
    const reference = startId ? doc.getElementById(startId) as HTMLInputElement | null : null;
    const start = reference?.type === 'date' && input.form && reference.form === input.form ? reference : null;
    const fromToday = input.hasAttribute('data-date-from-today');
    if (!start && !fromToday) continue;
    const original = input.getAttribute('min');
    const synchronize = () => {
      let min = original || '';
      if (start && start.value > min) min = start.value;
      if (fromToday) {
        const now = new Date();
        const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
        if (today > min) min = today;
      }
      input.min = min;
    };
    if (start?.form) {
      listen(start, 'input', synchronize);
      listen(start, 'change', synchronize);
      listen(start.form, 'reset', () => queueMicrotask(synchronize));
    }
    if (fromToday) listen(input, 'focus', synchronize);
    synchronize();
    cleanups.push(() => { if (original === null) input.removeAttribute('min'); else input.min = original; });
  }
  for (const root of doc.querySelectorAll<HTMLElement>('[data-widget="tabs"]')) {
    const tabs = [...root.querySelectorAll<HTMLElement>(':scope > [data-tab-item]')].flatMap(item => {
      const label = item.querySelector<HTMLButtonElement>(':scope > [data-tab-label]');
      const panel = item.querySelector<HTMLElement>(':scope > [data-tab-panel]');
      return label && panel ? [{ item, label, panel }] : [];
    });
    if (!tabs.length) continue;
    const list = doc.createElement('div');
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', root.getAttribute('aria-label') || 'Pestañas');
    root.prepend(list);
    function activate(index: number) {
      tabs.forEach(({ item, label }, at) => {
        item.hidden = at !== index;
        label.tabIndex = at === index ? 0 : -1;
        label.setAttribute('aria-selected', String(at === index));
      });
    }
    tabs.forEach(({ item, label, panel }, index) => {
      list.append(label);
      label.setAttribute('role', 'tab');
      label.setAttribute('aria-controls', identify(panel));
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', identify(label));
      panel.tabIndex = 0;
      listen(label, 'click', () => activate(index));
      listen(label, 'keydown', event => {
        const key = (event as KeyboardEvent).key;
        const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[key];
        if (next === undefined) return;
        event.preventDefault();
        activate(next);
        tabs[next].label.focus();
      });
      cleanups.push(() => { item.hidden = false; item.prepend(label); });
    });
    activate(0);
    cleanups.push(() => list.remove());
  }
  for (const root of doc.querySelectorAll<HTMLElement>('[data-widget="slider"]')) {
    const track = root.querySelector<HTMLElement>(':scope > [data-slides]');
    if (!track) continue;
    const slides = [...track.querySelectorAll<HTMLElement>(':scope > [data-slide]')];
    const controls = root.querySelector<HTMLElement>(':scope > [data-slide-controls]');
    if (!slides.length || !controls) continue;
    const status = controls.querySelector('[data-slide-status]');
    const pagination = controls.querySelector<HTMLElement>(':scope > [data-slide-pagination]');
    let index = 0;
    const dots = pagination && slides.length > 1 ? slides.map((slide, at) => {
      const dot = doc.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', 'Ir a la diapositiva ' + (at + 1));
      dot.setAttribute('aria-controls', identify(slide));
      pagination.append(dot);
      listen(dot, 'click', () => show(at));
      return dot;
    }) : [];
    function show(next: number) {
      index = (next + slides.length) % slides.length;
      slides.forEach((slide, at) => { slide.hidden = index !== at; });
      dots.forEach((dot, at) => {
        dot.tabIndex = at === index ? 0 : -1;
        dot.setAttribute('aria-current', String(at === index));
      });
      if (status) status.textContent = (index + 1) + ' / ' + slides.length;
    }
    root.setAttribute('role', 'region');
    root.setAttribute('aria-roledescription', 'carrusel');
    root.setAttribute('data-slider-ready', '');
    if (!root.hasAttribute('aria-label')) root.setAttribute('aria-label', 'Diapositivas');
    for (const button of controls.querySelectorAll<HTMLButtonElement>('[data-slide-prev], [data-slide-next]')) {
      button.disabled = slides.length < 2;
      listen(button, 'click', () => show(index + (button.hasAttribute('data-slide-prev') ? -1 : 1)));
    }
    if (slides.length > 1) {
      listen(controls, 'keydown', event => {
        const key = event as KeyboardEvent;
        if (key.altKey || key.ctrlKey || key.metaKey || key.shiftKey) return;
        const onDot = dots.includes(key.target as HTMLButtonElement);
        if (key.key === 'ArrowLeft') show(index - 1);
        else if (key.key === 'ArrowRight') show(index + 1);
        else if (onDot && key.key === 'Home') show(0);
        else if (onDot && key.key === 'End') show(slides.length - 1);
        else return;
        key.preventDefault();
        if (onDot) dots[index].focus();
      });
      let start: Touch | undefined;
      listen(track, 'touchstart', event => {
        const target = event.target as Element | null, touches = (event as TouchEvent).touches;
        const ownsGesture = target?.closest('[data-widget="slider"]') === root && !target.closest('input,textarea,select,[contenteditable="true"]');
        start = ownsGesture && touches.length === 1 ? touches[0] : undefined;
      });
      listen(track, 'touchcancel', () => { start = undefined; });
      listen(track, 'touchend', event => {
        const first = start;
        start = undefined;
        if (!first) return;
        const end = Array.from((event as TouchEvent).changedTouches).find(touch => touch.identifier === first.identifier);
        if (!end) return;
        const distance = end.clientX - first.clientX;
        if (Math.abs(distance) < Math.max(44, 1.5 * Math.abs(end.clientY - first.clientY))) return;
        if (event.cancelable) event.preventDefault();
        show(index + (distance < 0 ? 1 : -1));
      });
    }
    show(0);
    cleanups.push(() => {
      root.removeAttribute('data-slider-ready');
      dots.forEach(dot => dot.remove());
      slides.forEach(slide => { slide.hidden = false; });
    });
  }

  for (const group of doc.querySelectorAll('[data-disclosure]')) {
    const owned = (selector: string) => [...group.querySelectorAll<HTMLElement>(selector)].filter(el => el.closest('[data-disclosure]') === group);
    const panel = owned('[data-disclosure-panel]')[0];
    if (!panel) continue;
    const openers = owned('[data-disclosure-open]');
    const dialog = panel.tagName === 'DIALOG' ? panel as HTMLDialogElement : undefined;
    const native = dialog ? typeof dialog.showModal === 'function' : typeof panel.showPopover === 'function';
    let opener = openers[0];
    let expanded = Boolean(dialog?.open);
    function reflect(open: boolean) {
      expanded = open;
      openers.forEach(button => button.setAttribute('aria-expanded', String(open)));
    }
    function toggle(open: boolean) {
      if (dialog && native) {
        if (open && !dialog.open) dialog.showModal();
        if (!open && dialog.open) dialog.close();
      } else if (native) {
        if (open) panel.showPopover();
        else panel.hidePopover();
      } else {
        panel.hidden = !open;
        if (dialog) dialog.toggleAttribute('open', open);
        if (open) panel.querySelector<HTMLElement>('button, input, a[href], [tabindex]')?.focus();
        else opener?.focus();
      }
      reflect(open);
    }
    if (!native) panel.hidden = !expanded;
    if (dialog) listen(panel, 'close', () => reflect(false));
    else listen(panel, 'toggle', event => reflect((event as ToggleEvent).newState === 'open'));
    reflect(expanded);
    for (const button of openers) {
      button.setAttribute('aria-controls', identify(panel));
      if (!dialog) button.setAttribute('popovertarget', panel.id);
      listen(button, 'click', event => {
        event.preventDefault();
        opener = button;
        toggle(dialog ? true : !expanded);
      });
    }
    for (const button of owned('[data-disclosure-close]')) listen(button, 'click', () => toggle(false));
    if (!native) {
      listen(doc, 'keydown', event => { if (expanded && (event as KeyboardEvent).key === 'Escape') toggle(false); });
      if (!dialog) listen(doc, 'pointerdown', event => { if (expanded && !group.contains(event.target as Node)) toggle(false); });
    }
  }

  let closeViewer: (() => void) | undefined;
  function lightbox(trigger: HTMLElement) {
    const group = trigger.closest('[data-widget="lightbox"]');
    if (!group) return;
    const images = [...group.querySelectorAll<HTMLElement>('[data-lightbox-open]')].filter(el => el.closest('[data-widget="lightbox"]') === group)
      .flatMap(button => {
        const img = button.querySelector<HTMLImageElement>('img[src], img[srcset]');
        return img ? [{ button, img }] : [];
      });
    let index = images.findIndex(entry => entry.button === trigger);
    if (index === -1) return;
    closeViewer?.();
    const viewer = doc.createElement('dialog');
    viewer.setAttribute('data-lightbox-viewer', '');
    viewer.setAttribute('aria-label', 'Vista ampliada');
    const picture = doc.createElement('img');
    const caption = doc.createElement('p');
    caption.setAttribute('aria-live', 'polite');
    const controls = doc.createElement('div');
    const control = (label: string, action: () => void) => {
      const el = doc.createElement('button');
      el.type = 'button'; el.textContent = label;
      el.addEventListener('click', action);
      controls.append(el);
      return el;
    };
    const show = (offset: number) => {
      index = (index + offset + images.length) % images.length;
      const image = images[index].img;
      const source = image.currentSrc || image.getAttribute('src');
      if (source) picture.src = source;
      else picture.removeAttribute('src');
      if (image.srcset) picture.srcset = image.srcset;
      else picture.removeAttribute('srcset');
      picture.alt = image.alt;
      caption.textContent = [image.alt, images.length > 1 ? (index + 1) + ' / ' + images.length : ''].filter(Boolean).join(' · ');
    };
    const close = () => {
      if (viewer.open && viewer.close) viewer.close();
      viewer.remove();
      closeViewer = undefined;
      trigger.focus();
    };
    closeViewer = close;
    if (images.length > 1) { control('Anterior', () => show(-1)); control('Siguiente', () => show(1)); }
    const dismiss = control('Cerrar', close);
    viewer.append(picture, caption, controls);
    doc.body.append(viewer);
    viewer.addEventListener('cancel', event => { event.preventDefault(); close(); });
    viewer.addEventListener('click', event => { if (event.target === viewer) close(); });
    viewer.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); show(event.key === 'ArrowRight' ? 1 : -1); }
    });
    show(0);
    if (viewer.showModal) viewer.showModal();
    else viewer.setAttribute('open', '');
    dismiss.focus();
  }
  const click = (event: Event) => {
    const target = event.target as Element | null;
    const anchor = target?.closest<HTMLAnchorElement>('a[href^="#"]');
    const mouse = event as MouseEvent;
    if (anchor?.hash && (!anchor.target || anchor.target === '_self') && !event.defaultPrevented &&
      !mouse.altKey && !mouse.ctrlKey && !mouse.metaKey && !mouse.shiftKey) {
      // Reveal the fragment before the gallery or the smooth-scroll runtime measures its position.
      const linked = doc.getElementById(anchor.hash.slice(1));
      for (let parent = linked?.parentElement; parent; parent = parent.parentElement) {
        if (parent.localName === 'details' && !parent.hasAttribute('open') && !parent.querySelector(':scope > summary')?.contains(linked)) {
          (parent as HTMLDetailsElement).open = true;
        }
      }
    }
    const thumb = target?.closest<HTMLElement>('[data-lightbox-open]');
    if (thumb) { lightbox(thumb); return; }
    const toggle = target?.closest<HTMLElement>('[data-menu]');
    if (!toggle || toggle.closest('[data-widget="navbar"]')) return;
    const nav = toggle.closest('header')?.querySelector('[data-navigation]');
    if (!nav) return;
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    nav.toggleAttribute('data-open', open);
  };
  const submit = (event: Event) => {
    const form = event.target as HTMLFormElement;
    if (event.defaultPrevented || (!isPreview && (form.getAttribute('action')?.trim() || (event as SubmitEvent).submitter?.getAttribute('formaction')?.trim()))) return;
    event.preventDefault();
    let status = form.querySelector('[data-form-status]');
    if (!status) {
      status = doc.createElement('p');
      status.setAttribute('data-form-status', '');
      status.setAttribute('role', 'status');
      form.append(status);
    }
    status.textContent = isPreview ? 'Envío de prueba completado.' : 'Configura un destino para recibir este formulario.';
  };
  listen(doc, 'click', click);
  listen(doc, 'submit', submit);
  return () => {
    closeViewer?.();
    for (const cleanup of cleanups.reverse()) cleanup();
  };
}

export function bindSite(doc: Document, isPreview = false) {
  const stopWidgets = bindWidgets(doc, isPreview);
  const stopNavbars = bindSiteNavbars(doc);
  return () => { stopNavbars(); stopWidgets(); };
}

export function portableSiteWidgets(preview = false) {
  return `(${bindWidgets.toString()})(document,${preview});\n(${bindSiteNavbars.toString()})(document);\n`;
}

export const widgetStyles = navbarStyles + flipCardStyles + `
:where([data-widget="slider"]:not([data-slider-ready]):not([data-gjs-type])) > [data-slide-controls] { display: none; }
:where([data-widget="google-map"]) { width: 100%; height: 16rem; background: #e9edf0; color: #35424b; }
:where([hidden]:not([hidden="until-found"])) { display: none !important; }
:where([data-widget="tabs"] [role="tablist"], [data-slide-controls], [data-widget="lightbox"]) { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
[data-slide-controls] > :where(button) { color: inherit; background: transparent; border: 1px solid currentColor; border-radius: .35rem; padding: .4rem .8rem; cursor: pointer; }
[data-slide-controls]:has(> [data-slide-pagination]) { justify-content: center; gap: 0; }
[data-slide-controls]:has(> [data-slide-pagination]) > button {
  display: inline-grid; place-items: center; width: 44px; min-height: 44px; padding: 0; border: 0;
}
[data-slide-pagination] { display: inline-flex; align-items: center; }
[data-slide-pagination] > button {
  display: grid; place-items: center; width: 24px; min-height: 44px; padding: 0; border: 0; background: transparent; color: inherit; cursor: pointer;
}
[data-slide-pagination] > button::after { content: ''; width: 10px; height: 10px; background: currentColor; opacity: .32; border-radius: 50%; }
[data-slide-pagination] > button:is([aria-current="true"], :hover)::after { opacity: 1; }
[data-slider-ready] > [data-slide-controls]:has(> [data-slide-pagination]) > [data-slide-status] {
  position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%);
}
:where([data-widget="dropdown"] summary) { cursor: pointer; }
:where([data-widget="dropdown"] > div, [data-tab-panel], [data-slide]) { padding: 1rem; }
:where([role="tab"][aria-selected="true"]) { font-weight: bold; text-decoration: underline; text-underline-offset: .3em; }
:where([data-widget="background-video"]) { position: relative; isolation: isolate; display: grid; place-items: center; min-height: 16rem; background: #30343c; color: white; }
:where([data-widget="background-video"] > video) { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: -1; }
:where(video, [data-youtube-player]) { width: min(100%, 48rem); max-width: 100%; aspect-ratio: 16 / 9; background: #22252b; border: 0; }
:where([data-widget="lightbox"] > [data-lightbox-open]) { width: min(12rem, 100%); }
:where([data-lightbox-open] img[src], [data-lightbox-open] img[srcset]) { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; }
:where([data-youtube-player] + a) { display: block; width: fit-content; font-size: .875rem; }
:where([data-lightbox-open]) { padding: 0; border: 0; cursor: zoom-in; background: transparent; }
:where([data-lightbox-viewer]) { max-width: min(92vw, 80rem); max-height: 90vh; padding: 1rem; border: 0; border-radius: .4rem; color: white; background: #232426; text-align: center; }
:where([data-lightbox-viewer])::backdrop { background: rgb(0 0 0 / .78); }
:where([data-lightbox-viewer] img) { margin: auto; max-height: 70vh; max-width: 100%; object-fit: contain; }
:where([data-lightbox-viewer] > div) { display: flex; gap: .5rem; justify-content: center; margin-top: .5rem; }
:where([data-lightbox-viewer] button) { color: #202024; }
`;
