// The same function runs in the picker, the isolated preview and standalone storefronts.
export interface StoreSession {
  value: string;
  change?: (value: string) => void;
}

export function storefrontScope(html: string) {
  return /\sdata-shop-id="([\w-]+)"/.exec(html)?.[1];
}

export function bindStorefront(doc: Document, session?: StoreSession) {
  const shop = doc.querySelector<HTMLElement>('[data-shop-id]');
  const win = doc.defaultView;
  if (!shop || !win || shop.hasAttribute('data-shop-ready')) return;
  shop.setAttribute('data-shop-ready', '');
  const events = new win.AbortController();
  const on = (target: EventTarget, type: string, fn: EventListener) =>
    target.addEventListener(type, fn, { signal: events.signal });
  const all = <T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = shop): T[] =>
    Array.from(root.querySelectorAll<T>(selector));
  const one = <T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = shop) =>
    root.querySelector<T>(selector);
  function make(tag: string, value = '', css = '') {
    const el = doc.createElement(tag);
    if (value) el.textContent = value;
    if (css) el.className = css;
    return el;
  }
  function control(label: string, attr: string, value = '', css = 'hv-choice') {
    const node = doc.createElement('button');
    node.type = 'button';
    node.className = css;
    node.textContent = label;
    node.setAttribute(attr, value);
    return node;
  }
  const text = (selector: string, value: string) => {
    const el = one(selector);
    if (el) el.textContent = value;
  };
  const visible = (selector: string, show: boolean) => {
    const el = one(selector);
    if (el) el.hidden = !show;
  };
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const options = (value = '') => [...new Set(value.split(',').map((s) => s.trim()).filter(Boolean))];
  const swatches: Record<string, string> = {
    oliva: '#6c7150',
    'azul marino': '#29384e',
    índigo: '#344866',
    blanco: '#fafafa',
    grafito: '#4a4a4d',
    crudo: '#e9e3d2',
    celeste: '#a7c4d7',
    camel: '#bb9572',
    chocolate: '#664631',
    granate: '#6f3041',
  };
  function swatch(name: string) {
    const color = swatches[name.toLowerCase()] || (/^#[a-f0-9]{6}$/i.test(name) ? name : '');
    if (!color) return;
    const dot = make('span', '', 'hv-swatch');
    dot.style.backgroundColor = color;
    dot.setAttribute('aria-hidden', 'true');
    return dot;
  }
  function cents(value?: string) {
    const amount = Number(value);
    const result = Math.round(amount * 100);
    return value?.trim() && Number.isFinite(amount) && Number.isSafeInteger(result) && result >= 0 ? result : undefined;
  }
  const price = (value: number) =>
    new Intl.NumberFormat('es-UY', {
      style: 'currency',
      currency: 'UYU',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value / 100);
  const records = all('[data-shop-record]').flatMap((node) => {
    const d = node.dataset, sku = d.shopSku, a = one<HTMLAnchorElement>('a[data-shop-product]', node);
    const img = one<HTMLImageElement>('img', node), title = one('[data-shop-title]', node)?.textContent?.trim();
    if (!sku || !a || !title) return [];
    const stock = Math.floor(Number(d.shopStock));
    return [{
      sku,
      title,
      a,
      img,
      category: d.shopCategory || '',
      price: cents(d.shopPrice),
      previous: cents(d.shopPrevious),
      sizes: options(d.shopSizes),
      colors: options(d.shopColors),
      stock: Number.isSafeInteger(stock) && stock > 0 ? stock : 0,
    }];
  });
  const products = new Map(records.map((p) => [p.sku, p]));
  type Product = typeof records[number];
  type Line = { sku: string; size: string; color: string; qty: number };
  let lines: Line[] = [], step: 'bag' | 'review' | 'done' = 'bag';
  let pending = '';
  const home = one<HTMLAnchorElement>('[data-navbar-brand] a');
  const key = 'forma:cart:v1:' + shop.dataset.shopId + ':' +
    (session ? '' : new URL(home?.href || doc.baseURI, doc.baseURI).pathname);
  function same(a: Line, b: Line) {
    return a.sku === b.sku && a.size === b.size && a.color === b.color;
  }
  function decode(raw: string | null) {
    let state;
    try {
      state = JSON.parse(raw || '{}');
    } catch {
      state = null;
    }
    const clean: Line[] = [], counts = new Map<string, number>();
    const input: unknown[] = Array.isArray(state?.cart) ? state.cart : [];
    for (const row of input) {
      if (!row || typeof row !== 'object' || !('sku' in row && 'qty' in row && 'size' in row && 'color' in row)) continue;
      const p = typeof row.sku === 'string' && products.get(row.sku);
      if (
        !p || p.price === undefined || typeof row.size !== 'string' || !p.sizes.includes(row.size) ||
        typeof row.color !== 'string' || !p.colors.includes(row.color) || typeof row.qty !== 'number' ||
        !Number.isSafeInteger(row.qty)
      ) continue;
      const used = counts.get(p.sku) ?? 0, qty = Math.min(row.qty, p.stock - used);
      if (qty <= 0) continue;
      const candidate = { sku: p.sku, size: row.size, color: row.color, qty };
      const duplicate = clean.find((l) => same(l, candidate));
      if (duplicate) duplicate.qty += qty;
      else clean.push(candidate);
      counts.set(p.sku, used + qty);
    }
    lines = clean;
    pending = session && typeof state?.preset === 'string' ? state.preset.slice(0, 160) : '';
  }
  let storageAvailable = true;
  function refresh() {
    if (session) {
      decode(session.value);
      return;
    }
    if (!storageAvailable) return;
    try {
      decode(win!.localStorage.getItem(key));
    } catch {
      storageAvailable = false;
    }
  }
  function save() {
    const raw = JSON.stringify({ cart: lines, ...(session && pending && { preset: pending }) });
    if (session) {
      session.value = raw;
      session.change?.(raw);
    } else if (storageAvailable) {
      try {
        win!.localStorage.setItem(key, raw);
      } catch {
        storageAvailable = false;
      }
    }
  }
  refresh();
  const current = products.get(one('[data-shop-detail]')?.dataset.shopSku || '');
  let color = current?.colors[0] || '', size = current?.sizes.length === 1 ? current.sizes[0] : '';
  const mainPhoto = one<HTMLImageElement>('[data-shop-main-photo]'), originalPhoto = mainPhoto?.getAttribute('src');
  const originalAlt = mainPhoto?.alt || '';
  const alternate = one<HTMLImageElement>('[data-shop-alternate]');
  function choiceGroup(attr: 'color' | 'size', values: string[], selected: string) {
    const target = one('[data-shop-' + attr + 's]');
    if (!target) return;
    target.replaceChildren(...values.map((v) => {
      const btn = control(v, 'data-shop-' + attr, v);
      const dot = attr === 'color' && swatch(v);
      if (dot) btn.prepend(dot);
      btn.setAttribute('aria-pressed', String(v === selected));
      if (v === selected) btn.classList.add('hv-picked');
      return btn;
    }));
  }
  const used = (sku: string) => lines.reduce((sum, l) => sum + (l.sku === sku ? l.qty : 0), 0);
  function variants() {
    if (!current) return;
    choiceGroup('color', current.colors, color);
    choiceGroup('size', current.sizes, size);
    const secondary = Boolean(alternate && current.colors.indexOf(color) === 1);
    if (mainPhoto && originalPhoto) {
      mainPhoto.setAttribute('src', secondary ? alternate!.getAttribute('src')! : originalPhoto);
      mainPhoto.alt = secondary ? current.title + ' · ' + color : originalAlt;
      for (const view of all<HTMLImageElement>('.hv-gallery img')) {
        if (view !== mainPhoto) view.hidden = view === alternate || secondary;
      }
    }
    const add = one<HTMLButtonElement>('[data-shop-add]');
    if (!add) return;
    add.disabled = current.price === undefined || !current.sizes.length || !current.colors.length ||
      used(current.sku) >= current.stock;
    add.textContent = !current.stock ? 'Agotado' : add.disabled ? 'Sin unidades disponibles' : 'Agregar a la bolsa';
  }
  function linkFor(p: Product) {
    const a = p.a.cloneNode(false) as HTMLAnchorElement;
    a.removeAttribute('id');
    a.removeAttribute('class');
    a.removeAttribute('data-shop-product');
    a.textContent = p.title;
    a.className = 'hv-cart-title';
    return a;
  }
  function thumbnail(p: Product, color?: string) {
    if (!p.img) return make('span');
    const img = doc.createElement('img');
    const variant = color && p.colors.indexOf(color) === 1 ? one<HTMLImageElement>('[data-shop-variant-image]', p.a) : null;
    img.src = (variant || p.img).getAttribute('src') || '';
    img.alt = '';
    img.className = 'hv-cart-photo';
    return img;
  }
  const total = () => lines.reduce((sum, l) => sum + (products.get(l.sku)?.price ?? 0) * l.qty, 0);
  const count = () => lines.reduce((sum, l) => sum + l.qty, 0);
  function amountButton(label: string, attr: string, index: number, caption: string, disabled = false) {
    const btn = control(label, attr, String(index), 'hv-quantity-button');
    btn.setAttribute('aria-label', caption);
    btn.disabled = disabled;
    return btn;
  }
  function renderBag() {
    text('[data-shop-count]', String(count()));
    text('[data-shop-subtotal]', price(total()));
    visible('[data-shop-cart-lines]', step === 'bag');
    visible('[data-shop-total-box]', step === 'bag' && lines.length > 0);
    visible('[data-shop-review-box]', step === 'review');
    visible('[data-shop-suggestion]', step === 'bag' && lines.length > 0);
    const list = one('[data-shop-cart-lines]');
    if (!list) return;
    const focused = doc.activeElement as HTMLElement | null;
    const focusAction = focused && list.contains(focused)
      ? ['remove', 'plus', 'minus'].find((a) => focused.hasAttribute('data-shop-' + a))
      : undefined;
    const focusIndex = focusAction ? Number(focused!.getAttribute('data-shop-' + focusAction)) : -1;
    list.replaceChildren();
    if (step === 'bag') {
      if (!lines.length) {
        list.append(
          make('p', 'Tu bolsa está vacía.', 'hv-empty'),
          control('Seguir explorando', 'data-shop-close', '', 'hv-text-action'),
        );
      }
      lines.forEach((l, i) => {
        const p = products.get(l.sku)!;
        const row = make('div', '', 'hv-cart-row'),
          info = make('div', '', 'hv-cart-info'),
          actions = make('div', '', 'hv-amount');
        const remove = control('Quitar', 'data-shop-remove', String(i), 'hv-cart-remove');
        remove.setAttribute('aria-label', 'Quitar ' + p.title + ' · ' + l.size + ' · ' + l.color);
        actions.append(
          amountButton('−', 'data-shop-minus', i, 'Restar una unidad de ' + p.title, l.qty <= 1),
          make('span', String(l.qty)),
          amountButton('+', 'data-shop-plus', i, 'Sumar una unidad de ' + p.title, used(l.sku) >= p.stock),
        );
        info.append(linkFor(p), make('span', l.size + ' · ' + l.color, 'hv-muted'), make('span', price(p.price!)), actions);
        row.append(thumbnail(p, l.color), info, remove);
        list.append(row);
      });
      if (focusAction) {
        (one<HTMLButtonElement>('[data-shop-' + focusAction + '="' + Math.min(focusIndex, lines.length - 1) + '"]', list) ||
          one<HTMLButtonElement>('button', list))?.focus({ preventScroll: true });
      }
      const suggestion = one('[data-shop-suggestion]');
      if (suggestion) {
        suggestion.replaceChildren();
        const item = records.find((p) =>
          !used(p.sku) && p.stock > 0 && p.price !== undefined && p.sizes.length === 1 && p.colors.length === 1
        );
        suggestion.hidden = !item || !lines.length;
        if (item && lines.length) {
          const row = make('div', '', 'hv-suggestion-row'), info = make('div', '', 'hv-cart-info');
          info.append(
            linkFor(item),
            make('span', item.sizes[0] + ' · ' + item.colors[0], 'hv-muted'),
            make('span', price(item.price!)),
          );
          const add = control('Agregar', 'data-shop-suggest', item.sku, 'hv-choice');
          add.setAttribute('aria-label', 'Agregar ' + item.title + ' a la bolsa');
          row.append(thumbnail(item), info, add);
          suggestion.append(make('h3', 'Completá el conjunto', 'hv-choice-title'), row);
        }
      }
    }
    if (step === 'review') {
      one('[data-shop-order-items]')?.replaceChildren(
        ...lines.map((l) =>
          make(
            'li',
            products.get(l.sku)!.title + ' · ' + l.size + ' · ' + l.color + ' × ' + l.qty + ' · ' +
              price(products.get(l.sku)!.price! * l.qty),
          )
        ),
      );
      text('[data-shop-order-total]', 'Total ' + price(total()));
    }
    variants();
  }
  const listing = one('[data-shop-listing]'), filterPanel = one('[data-shop-filters]');
  const filters: Record<string, Set<string>> = { category: new Set(), color: new Set(), size: new Set() };
  let saleOnly = false;
  if (listing && filterPanel) {
    const hash = win.location.hash.slice(1);
    let preset = pending;
    if (!session && hash.startsWith('coleccion=')) preset = new URLSearchParams(hash).get('coleccion') || '';
    if (preset === '@sale') saleOnly = true;
    else if (preset) filters.category.add(preset);
    if (pending) {
      pending = '';
      save();
    }
    for (
      const [field, label, values] of [
        ['category', 'Categoría', records.map((p) => p.category)],
        ['color', 'Color', records.flatMap((p) => p.colors)],
        ['size', 'Talle', records.flatMap((p) => p.sizes)],
      ] as const
    ) {
      const group = make('fieldset', '', 'hv-filter-group');
      group.dataset.shopFilterGroup = field;
      group.append(make('legend', label));
      for (const val of [...new Set(values)].filter(Boolean)) {
        const choice = doc.createElement('label'), input = doc.createElement('input');
        input.type = 'checkbox';
        input.value = val;
        input.dataset.shopFilter = field;
        input.checked = filters[field].has(val);
        choice.append(input);
        const dot = field === 'color' && swatch(val);
        if (dot) choice.append(dot);
        choice.append(doc.createTextNode(val));
        group.append(choice);
      }
      filterPanel.append(group);
    }
    const choice = doc.createElement('label'), input = doc.createElement('input');
    input.type = 'checkbox';
    input.dataset.shopFilter = 'sale';
    input.checked = saleOnly;
    choice.append(input, doc.createTextNode('En oferta'));
    filterPanel.append(choice);
  }
  const listingRows = listing ? [...listing.children] as HTMLElement[] : [];
  function filterListing() {
    if (!listing) return;
    const order = one<HTMLSelectElement>('[data-shop-sort]')?.value, visibleRows: { node: HTMLElement; p: Product }[] = [];
    for (const node of listingRows) {
      const p = products.get(one('[data-shop-sku]', node)?.dataset.shopSku || '');
      const matches = p && (!filters.category.size || filters.category.has(p.category)) &&
        (!filters.size.size || p.sizes.some((v) => filters.size.has(v))) &&
        (!filters.color.size || p.colors.some((v) => filters.color.has(v))) &&
        (!saleOnly || (p.previous ?? 0) > (p.price ?? Infinity));
      node.hidden = !matches;
      if (matches && p) visibleRows.push({ node, p });
    }
    if (order === 'low' || order === 'high') {
      visibleRows.sort((a, b) => ((a.p.price ?? Infinity) - (b.p.price ?? Infinity)) * (order === 'low' ? 1 : -1));
    } else if (order === 'name') visibleRows.sort((a, b) => a.p.title.localeCompare(b.p.title, 'es'));
    for (const { node } of visibleRows) listing.append(node);
    text('[data-shop-found]', visibleRows.length + (visibleRows.length === 1 ? ' producto' : ' productos'));
    visible('[data-shop-no-results]', !visibleRows.length);
  }
  function applyPreset(preset: string) {
    for (const group of Object.values(filters)) group.clear();
    saleOnly = preset === '@sale';
    if (preset && !saleOnly) filters.category.add(preset);
    for (const input of all<HTMLInputElement>('[data-shop-filter]')) {
      input.checked = input.dataset.shopFilter === 'sale' ? saleOnly : filters[input.dataset.shopFilter!]?.has(input.value);
    }
    filterListing();
  }
  const filterDisclosure = filterPanel?.closest('details');
  if (filterDisclosure) {
    const desktop = win.matchMedia('(min-width:768px)');
    const resizeFilters = () => {
      filterDisclosure.open = desktop.matches;
    };
    resizeFilters();
    on(desktop, 'change', resizeFilters);
  }
  if (listing && !session) {
    on(win, 'hashchange', () => applyPreset(new URLSearchParams(win.location.hash.slice(1)).get('coleccion') || ''));
  }
  const reviewList = one('[data-shop-reviews]');
  if (current && reviewList) {
    const href = current.a.getAttribute('data-route') || current.a.getAttribute('href');
    const reviews = Array.from(reviewList.children).flatMap((node) => {
      const row = node as HTMLElement;
      const ref = one<HTMLAnchorElement>('[data-shop-reviewed-product]', row);
      const score = one('[data-shop-score]', row);
      const rating = Number(score?.textContent);
      if (
        !ref || (ref.dataset.route || ref.getAttribute('href')) !== href || !Number.isInteger(rating) || rating < 1 ||
        rating > 5
      ) {
        row.hidden = true;
        return [];
      }
      if (score) score.textContent = rating + ' / 5';
      return [{ row, rating, date: one('[data-shop-date]', row)?.dataset.shopDate || '' }];
    });
    const n = reviews.length,
      avg = n
        ? (reviews.reduce((sum, r) => sum + r.rating, 0) / n).toLocaleString('es-UY', { maximumFractionDigits: 1 })
        : '';
    text(
      '[data-shop-rating]',
      n ? avg + ' / 5 · ' + n + (n === 1 ? ' reseña' : ' reseñas') : 'Esta prenda todavía no tiene reseñas.',
    );
    text('[data-shop-rating-link]', n ? avg + ' / 5 · Ver reseñas (' + n + ')' : 'Ver reseñas');
    visible('[data-shop-review-tools]', n > 0);
    const rating = one<HTMLSelectElement>('[data-shop-review-score]'),
      sort = one<HTMLSelectElement>('[data-shop-review-sort]');
    const showReviews = () => {
      const score = Number(rating?.value) || 0, order = sort?.value;
      const sorted = reviews.slice().sort((a, b) =>
        order === 'high' ? b.rating - a.rating : order === 'low' ? a.rating - b.rating : b.date.localeCompare(a.date)
      );
      let count = 0;
      for (const item of sorted) {
        item.row.hidden = !!score && item.rating !== score;
        if (!item.row.hidden) count++;
        reviewList.append(item.row);
      }
      text('[data-shop-review-status]', n && !count ? 'No hay opiniones con esa puntuación.' : '');
    };
    if (rating) on(rating, 'change', showReviews);
    if (sort) on(sort, 'change', showReviews);
    showReviews();
  }
  const query = one<HTMLInputElement>('[data-shop-query]');
  function search() {
    const term = normalize(query?.value || '');
    let hits = 0;
    for (const p of records) {
      const row = p.a.parentElement?.parentElement;
      if (!row) continue;
      const match = term ? normalize([p.title, p.category, ...p.colors, ...p.sizes].join(' ')).includes(term) : hits < 4;
      row.hidden = !match;
      if (match) hits++;
    }
    text(
      '[data-shop-results]',
      term
        ? (hits
          ? hits + (hits === 1 ? ' resultado' : ' resultados')
          : 'No encontramos productos. Probá con otro nombre o color.')
        : 'Sugerencias de la colección',
    );
  }
  function close() {
    one<HTMLDialogElement>('dialog[open][data-shop-panel]')?.close();
  }
  function open(panel: string) {
    const dialog = all<HTMLDialogElement>('dialog[data-shop-panel]').find((d) => d.dataset.shopPanel === panel);
    if (!dialog) return;
    close();
    if (panel === 'bag') {
      refresh();
      step = 'bag';
      text('[data-shop-feedback]', '');
      renderBag();
    }
    if (panel === 'search') {
      if (query) query.value = '';
      search();
    }
    if (panel !== 'bag') {
      const top = one('header')?.getBoundingClientRect().bottom ?? 0;
      dialog.style.setProperty('--shop-panel-top', Math.max(0, Math.min(top, win!.innerHeight / 3)) + 'px');
    }
    dialog.showModal();
    if (panel === 'search') query?.focus();
  }
  for (const a of all<HTMLAnchorElement>('a[data-shop-preset]')) {
    if (!session && a.dataset.shopPreset) a.hash = 'coleccion=' + encodeURIComponent(a.dataset.shopPreset);
  }
  for (const el of all('[data-shop-money],[data-shop-was]')) {
    const val = cents(el.textContent || '');
    if (el.hasAttribute('data-shop-was') && (!val || val <= (current?.price ?? 0))) el.hidden = true;
    else el.textContent = val === undefined ? 'Consultar precio' : price(val);
  }
  for (const card of all('[data-shop-sku]')) {
    const p = products.get(card.dataset.shopSku!);
    const badge = one('[data-shop-sale]', card);
    if (badge && p?.price !== undefined && p.previous && p.previous > p.price) {
      badge.hidden = false;
      badge.textContent = '−' + Math.round((1 - p.price / p.previous) * 100) + '%';
    }
  }
  const otherStories = one('[data-shop-other-stories]');
  if (otherStories) {
    const currentStory = one('[data-shop-current-story]')?.dataset.shopCurrentStory;
    let shown = 0;
    for (const row of Array.from(otherStories.children) as HTMLElement[]) {
      row.hidden = one('[data-shop-story]', row)?.dataset.shopStory === currentStory || shown >= 3;
      if (!row.hidden) shown++;
    }
  }
  for (const rail of all('[data-shop-related]')) {
    for (const row of Array.from(rail.children) as HTMLElement[]) {
      row.hidden = one('[data-shop-sku]', row)?.dataset.shopSku === current?.sku;
    }
  }
  function railControls(rail: HTMLElement) {
    const cap = rail.scrollWidth - rail.clientWidth;
    const buttons = all<HTMLButtonElement>('[data-shop-rail-step]', rail.parentElement!);
    for (const btn of buttons) {
      btn.disabled = Number(btn.dataset.shopRailStep) < 0 ? rail.scrollLeft < 2 : rail.scrollLeft >= cap - 2;
    }
  }
  const observer = new win.ResizeObserver((entries) => {
    for (const entry of entries) railControls(entry.target as HTMLElement);
  });
  for (const rail of all('[data-shop-rail]')) {
    observer.observe(rail);
    on(rail, 'scroll', () => railControls(rail));
  }
  on(shop, 'click', (event) => {
    const hit = (event.target as Element | null)?.closest<HTMLElement>('button,a,dialog');
    if (!hit) return;
    const d = hit.dataset;
    if (hit.localName === 'dialog') {
      if (event.target === hit) {
        const rect = hit.getBoundingClientRect(), e = event as MouseEvent;
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) close();
      }
      return;
    }
    if (d.shopOpen) {
      open(d.shopOpen);
      return;
    }
    if ('shopClose' in d) {
      close();
      return;
    }
    if (hit.localName === 'a') {
      if (session && 'shopPreset' in d) {
        pending = d.shopPreset || '';
        save();
      }
      if (hit.closest('dialog')) close();
      if (listing && 'shopPreset' in d && hit.dataset.route === '/tienda/' && session) {
        applyPreset(pending);
        pending = '';
        save();
      }
      return;
    }
    if (d.shopRailStep) {
      const rail = one('[data-shop-rail]', hit.parentElement!);
      if (rail) {
        rail.scrollBy({
          left: Number(d.shopRailStep) * rail.clientWidth * .85,
          behavior: win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        });
      }
      return;
    }
    if ('shopClear' in d) {
      applyPreset('');
      if (!session && win.location.hash.startsWith('#coleccion=')) {
        win.history.replaceState(null, '', win.location.pathname + win.location.search);
      }
      return;
    }
    if (d.shopColor || d.shopSize) {
      if (d.shopColor) color = d.shopColor;
      if (d.shopSize) size = d.shopSize;
      text('[data-shop-selection]', '');
      variants();
      one<HTMLButtonElement>(
        '[aria-pressed="true"]',
        hit.hasAttribute('data-shop-color') ? one('[data-shop-colors]')! : one('[data-shop-sizes]')!,
      )?.focus({ preventScroll: true });
      return;
    }
    const productToAdd = d.shopSuggest ? products.get(d.shopSuggest) : 'shopAdd' in d ? current : undefined;
    if (productToAdd) {
      refresh();
      const pickedSize = d.shopSuggest ? productToAdd.sizes[0] : size;
      const pickedColor = d.shopSuggest ? productToAdd.colors[0] : color;
      if (!pickedSize) {
        text('[data-shop-selection]', 'Elegí un talle para agregar la prenda.');
        one<HTMLButtonElement>('[data-shop-size]')?.focus();
        return;
      }
      if (used(productToAdd.sku) >= productToAdd.stock || productToAdd.price === undefined) {
        text('[data-shop-selection]', 'No quedan más unidades disponibles.');
        variants();
        return;
      }
      const line = { sku: productToAdd.sku, color: pickedColor, size: pickedSize, qty: 1 },
        existing = lines.find((l) => same(l, line));
      if (existing) existing.qty++;
      else lines.push(line);
      save();
      if (d.shopSuggest) renderBag();
      else open('bag');
      return;
    }
    for (const verb of ['plus', 'minus', 'remove'] as const) {
      const index = hit.getAttribute('data-shop-' + verb);
      if (index === null) continue;
      const target = lines[Number(index)];
      if (!target) return;
      refresh();
      const at = lines.findIndex((l) => same(l, target));
      if (at < 0) {
        renderBag();
        return;
      }
      const l = lines[at], p = products.get(l.sku)!;
      if (verb === 'remove') lines.splice(at, 1);
      else if (verb === 'plus' && used(l.sku) < p.stock) l.qty++;
      else if (verb === 'minus' && l.qty > 1) l.qty--;
      save();
      renderBag();
      return;
    }
    if ('shopReview' in d && lines.length) {
      step = 'review';
      renderBag();
      one<HTMLButtonElement>('[data-shop-confirm]')?.focus();
      return;
    }
    if ('shopBack' in d) {
      step = 'bag';
      renderBag();
      one<HTMLButtonElement>('[data-shop-review]')?.focus();
      return;
    }
    if ('shopConfirm' in d && step === 'review') {
      const reviewed = JSON.stringify(lines);
      refresh();
      if (reviewed !== JSON.stringify(lines) || !lines.length) {
        step = 'bag';
        renderBag();
        text('[data-shop-feedback]', 'La bolsa cambió. Revisá las cantidades antes de continuar.');
        return;
      }
      const amount = price(total());
      lines = [];
      save();
      step = 'done';
      renderBag();
      text('[data-shop-feedback]', 'Pedido de prueba completado. Total ' + amount + '.');
      one<HTMLButtonElement>('[data-shop-panel="bag"] [data-shop-close]')?.focus();
    }
  });
  on(shop, 'change', (event) => {
    const input = event.target as HTMLInputElement, field = input.dataset.shopFilter;
    if (field === 'sale') saleOnly = input.checked;
    else if (field && filters[field]) {
      if (input.checked) filters[field].add(input.value);
      else filters[field].delete(input.value);
    }
    if (field || input.hasAttribute('data-shop-sort')) filterListing();
  });
  if (query) on(query, 'input', search);
  if (!session) {
    on(win, 'storage', (event) => {
      if ((event as StorageEvent).key === key || (event as StorageEvent).key === null) {
        refresh();
        if (step === 'review') step = 'bag';
        renderBag();
      }
    });
  }
  filterListing();
  renderBag();
  return () => {
    events.abort();
    observer.disconnect();
    shop.removeAttribute('data-shop-ready');
  };
}

export function storefrontScript(previewState?: string) {
  const session = previewState === undefined ? '' : ',{value:' + JSON.stringify(previewState) +
    ',change:function(value){parent.postMessage({type:"forma:shop-session",scope:document.querySelector("[data-shop-id]").dataset.shopId,value:value},"*")}}';
  return '(' + bindStorefront.toString() + ')(document' + session + ');';
}
