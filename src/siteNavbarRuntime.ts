// Serialized into standalone sites and sandboxed previews. Use the frame's own DOM APIs.
export function bindSiteNavbars(doc: Document): () => void {
  const selector = '[data-widget="navbar"]';
  const roots = [...doc.querySelectorAll<HTMLElement>(selector + ':not([data-navbar-bound])')];
  if (!roots.length || !doc.defaultView) return () => {};
  const view = doc.defaultView;
  const events = new view.AbortController();
  const listeners = { signal: events.signal };
  const mobile = view.matchMedia('(max-width: 767px)');
  const cleanup: (() => void)[] = [];
  type Masthead = { expandedHeight: number; compactHeight: number; width: number };
  const docks: { root: HTMLElement; spacer: HTMLElement; auto: boolean; masthead?: Masthead }[] = [];
  type Menu = { root: HTMLElement; button: HTMLElement; panel: HTMLElement; close: (focus: boolean) => void; position: () => void };
  let active: Menu | undefined;
  let frame = 0;
  let previousY = Math.max(0, view.scrollY);
  let nextId = 0;

  function readingNavbar(root: HTMLElement) {
    const focus = doc.activeElement;
    return active?.root === root || !!(focus && root.contains(focus) && focus.matches(':focus-visible'));
  }
  function setHidden(root: HTMLElement, hide: boolean) {
    const hidden = hide && !readingNavbar(root);
    if (root.hasAttribute('data-navbar-hidden') === hidden) return false;
    root.toggleAttribute('data-navbar-hidden', hidden);
    return true;
  }
  function layoutMasthead(root: HTMLElement, spacer: HTMLElement, state: Masthead, offset: number, direction: number) {
    const wasCompact = root.hasAttribute('data-navbar-compact'), width = root.offsetWidth;
    if (width !== state.width) {
      // Measure both layouts at the current breakpoint, using the same editable logo and links.
      spacer.style.height = '0px';
      root.removeAttribute('data-navbar-compact');
      state.expandedHeight = root.getBoundingClientRect().height;
      root.setAttribute('data-navbar-compact', '');
      state.compactHeight = root.getBoundingClientRect().height;
      state.width = width;
    } else if (wasCompact) state.compactHeight = root.getBoundingClientRect().height;
    else state.expandedHeight = root.getBoundingClientRect().height;

    const top = spacer.getBoundingClientRect().top;
    const remaining = top + state.expandedHeight - offset;
    const small = state.expandedHeight > state.compactHeight && remaining <= state.compactHeight;
    root.toggleAttribute('data-navbar-compact', small);
    // The spacer and the current row always add up to the original header. The hero
    // stays in place while the outgoing compact row scrolls off with the document.
    spacer.style.height = (small ? state.expandedHeight - state.compactHeight : 0) + 'px';
    if (!small) {
      root.removeAttribute('data-navbar-revealed');
      setHidden(root, false);
      return top <= offset ? Math.min(state.expandedHeight, Math.max(0, remaining)) : 0;
    }
    if (direction < 0 || readingNavbar(root)) root.setAttribute('data-navbar-revealed', '');
    else if (direction > 0 && remaining > 0) root.removeAttribute('data-navbar-revealed');
    const revealed = root.hasAttribute('data-navbar-revealed');
    if (!revealed || remaining > 0 || direction) setHidden(root, remaining <= 0 && (!revealed || direction > 0));
    if (root.hasAttribute('data-navbar-hidden')) return 0;
    return revealed ? state.compactHeight : Math.max(0, remaining);
  }
  function arrange(direction = 0) {
    let offset = 0;
    for (const { root, spacer, masthead } of docks) {
      root.style.setProperty('--forma-navbar-offset', offset + 'px');
      if (masthead) offset += layoutMasthead(root, spacer, masthead, offset, direction);
      else {
        const height = root.offsetHeight;
        spacer.style.height = height + 'px';
        if (!root.hasAttribute('data-navbar-hidden')) offset += height;
      }
    }
    active?.position();
  }
  function scroll() {
    frame = 0;
    const maxY = Math.max(0, (doc.scrollingElement?.scrollHeight ?? 0) - view.innerHeight);
    const y = Math.max(0, Math.min(view.scrollY, maxY));
    const change = y - previousY;
    if (y === 0 || Math.abs(change) >= 5) {
      previousY = y;
      let layout = false;
      for (const { root, auto, masthead } of docks) {
        if (masthead) layout = true;
        else if (auto && setHidden(root, change > 0 && y > root.offsetHeight)) layout = true;
      }
      if (layout) { arrange(change > 0 ? 1 : -1); return; }
    }
    active?.position();
  }
  const observer = new view.ResizeObserver(() => arrange());

  for (const root of roots) {
    root.setAttribute('data-navbar-bound', '');
    const mode = root.getAttribute('data-navbar-behavior');
    if (mode !== 'flow') {
      const spacer = doc.createElement('div');
      spacer.setAttribute('data-navbar-spacer', '');
      spacer.setAttribute('aria-hidden', 'true');
      root.before(spacer);
      // Existing Bravío copies have the two-row header and hero, but predate the explicit marker.
      const legacyMasthead = mode !== 'fixed' && !root.hasAttribute('data-navbar-masthead') &&
        root.nextElementSibling?.firstElementChild?.classList.contains('br-hero') &&
        root.querySelector(':scope > [data-navbar-inner] > [data-navigation] > .navbar-intro');
      if (legacyMasthead) root.setAttribute('data-navbar-masthead', '');
      const masthead = mode !== 'fixed' && root.hasAttribute('data-navbar-masthead');
      if (!masthead) root.setAttribute('data-navbar-docked', '');
      docks.push({ root, spacer, auto: mode !== 'fixed', ...(masthead && { masthead: { expandedHeight: 0, compactHeight: 0, width: -1 } }) });
      observer.observe(root);
      cleanup.push(() => {
        spacer.remove();
        root.removeAttribute('data-navbar-docked');
        root.removeAttribute('data-navbar-revealed');
        root.removeAttribute('data-navbar-compact');
        root.removeAttribute('data-navbar-hidden');
        if (legacyMasthead) root.removeAttribute('data-navbar-masthead');
        root.style.removeProperty('--forma-navbar-offset');
      });
    }
    const owned = (attr: string) => [...root.querySelectorAll<HTMLElement>(attr)].find(el => el.closest(selector) === root);
    const button = owned('[data-menu]');
    const panel = owned('[data-navigation]');
    if (!button || !panel) continue;
    const originals = [
      [panel, 'id'], [panel, 'popover'], [panel, 'tabindex'], [button, 'aria-controls'], [button, 'aria-expanded'], [button, 'popovertarget'],
    ] as const;
    const attributes = originals.map(([el, key]) => [el, key, el.getAttribute(key)] as const);
    if (!panel.id || doc.querySelectorAll('#' + view.CSS.escape(panel.id)).length !== 1) {
      let candidate: string;
      do { candidate = 'forma-navbar-menu-' + ++nextId; } while (doc.getElementById(candidate));
      panel.id = candidate;
    }
    const native = typeof panel.showPopover === 'function';
    const empty = !panel.childElementCount && !panel.textContent?.trim();
    root.toggleAttribute('data-navbar-empty', empty);
    button.setAttribute('aria-controls', panel.id);
    const reflect = (open: boolean) => {
      button.setAttribute('aria-expanded', String(open));
      panel.toggleAttribute('data-open', open);
      if (open) active = menu;
      else if (active === menu) active = undefined;
    };
    const menu: Menu = {
      root, button, panel,
      close(focus) {
        if (native && panel.matches(':popover-open')) panel.hidePopover();
        reflect(false);
        if (focus) button.focus({ preventScroll: true });
      },
      position() {
        const rect = button.getBoundingClientRect();
        const gap = 8, height = view.innerHeight, width = doc.documentElement.clientWidth;
        if (rect.bottom <= 0 || rect.top >= height) { menu.close(false); return; }
        const above = Math.max(0, rect.top - gap * 2), below = Math.max(0, height - rect.bottom - gap * 2);
        const flip = below < Math.min(above, panel.scrollHeight);
        panel.style.setProperty('--forma-menu-top', flip ? 'auto' : rect.bottom + gap + 'px');
        panel.style.setProperty('--forma-menu-bottom', flip ? height - rect.top + gap + 'px' : 'auto');
        panel.style.setProperty('--forma-menu-right', Math.max(gap, Math.min(width - rect.right, width - panel.offsetWidth - gap)) + 'px');
        panel.style.setProperty('--forma-menu-height', (flip ? above : below) + 'px');
      },
    };
    const responsive = () => {
      const focus = doc.activeElement as HTMLElement | null;
      const compact = mobile.matches && !empty;
      if (active === menu) menu.close(false);
      reflect(false);
      panel.toggleAttribute('data-navbar-popup', mobile.matches);
      if (compact && native) {
        panel.setAttribute('popover', 'auto');
        button.setAttribute('popovertarget', panel.id);
      } else {
        panel.removeAttribute('popover');
        button.removeAttribute('popovertarget');
      }
      if (focus && panel.contains(focus)) (compact ? button : focus).focus({ preventScroll: true });
      if (!compact && focus === button) panel.querySelector<HTMLElement>('a[href], button')?.focus({ preventScroll: true });
    };
    panel.addEventListener('beforetoggle', event => reflect((event as ToggleEvent).newState === 'open'), listeners);
    button.addEventListener('click', event => {
      if (!mobile.matches || empty) return;
      event.preventDefault();
      if (active === menu) { menu.close(true); return; }
      active?.close(false);
      root.removeAttribute('data-navbar-hidden');
      const background = view.getComputedStyle(root).backgroundColor;
      if (!['transparent', 'rgba(0, 0, 0, 0)'].includes(background)) panel.style.setProperty('--forma-menu-background', background);
      if (native) panel.showPopover();
      reflect(true);
      arrange();
      const first = panel.querySelector<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex="0"]');
      if (!first) panel.tabIndex = -1;
      (first ?? panel).focus({ preventScroll: true });
    }, listeners);
    panel.addEventListener('click', event => {
      if (active === menu && (event.target as Element | null)?.closest('a[href]')) menu.close(false);
    }, listeners);
    mobile.addEventListener('change', responsive, listeners);
    responsive();
    cleanup.push(() => {
      if (active === menu) menu.close(false);
      panel.removeAttribute('data-navbar-popup');
      panel.removeAttribute('data-open');
      root.removeAttribute('data-navbar-empty');
      for (const key of ['top', 'bottom', 'right', 'height', 'background']) panel.style.removeProperty('--forma-menu-' + key);
      for (const [el, key, value] of attributes) {
        if (value === null) el.removeAttribute(key);
        else el.setAttribute(key, value);
      }
    });
  }
  const outside = (event: Event) => {
    const target = event.target as Node | null;
    if (active && target && !active.button.contains(target) && !active.panel.contains(target)) active.close(false);
  };
  doc.addEventListener('pointerdown', outside, listeners);
  doc.addEventListener('focusin', event => {
    outside(event);
    const root = (event.target as Element | null)?.closest(selector);
    if (root?.hasAttribute('data-navbar-hidden')) {
      if (root.hasAttribute('data-navbar-compact')) root.setAttribute('data-navbar-revealed', '');
      root.removeAttribute('data-navbar-hidden');
      arrange();
    }
  }, listeners);
  doc.addEventListener('keydown', event => {
    if (!event.defaultPrevented && event.key === 'Escape' && active) { event.preventDefault(); active.close(true); }
  }, listeners);
  view.addEventListener('scroll', () => { if (!frame) frame = view.requestAnimationFrame(scroll); }, { ...listeners, passive: true });
  view.addEventListener('resize', () => arrange(), listeners);
  arrange();
  return () => {
    events.abort();
    observer.disconnect();
    view.cancelAnimationFrame(frame);
    for (const restore of cleanup.reverse()) restore();
    for (const root of roots) root.removeAttribute('data-navbar-bound');
  };
}
