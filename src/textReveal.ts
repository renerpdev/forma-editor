// Embedded in downloaded sites as well as used by the editor timeline.
export function createTextReveal(element: HTMLElement) {
  const text = element.textContent ?? '';
  if (!text.trim() || text.length > 1024 || element.querySelector('[data-forma-typing-tail]')) return;
  const doc = element.ownerDocument;
  const walker = doc.createTreeWalker(element, 4); // SHOW_TEXT
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined;
  const pieces: { node: Text; value: string; letters: string[]; tail: HTMLSpanElement }[] = [];
  let length = 0;
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    const node = current as Text, value = node.data;
    if (!value || node.parentElement?.closest('script, style, svg, textarea, [aria-hidden="true"]')) continue;
    const letters = segmenter ? Array.from(segmenter.segment(value), part => part.segment) : Array.from(value);
    length += letters.length;
    const tail = doc.createElement('span');
    tail.setAttribute('data-forma-typing-tail', '');
    // Opacity preserves the full accessible name and text flow while revealing the visible prefix.
    tail.style.cssText = 'all:unset;opacity:0;pointer-events:none';
    pieces.push({ node, value, letters, tail });
  }
  if (!pieces.length) return;
  for (const { node, tail } of pieces) node.after(tail);
  let previous = length;
  return {
    show(percent: number) {
      let visible = Math.max(0, Math.min(length, Math.floor(length * percent / 100 + 1e-7)));
      if (visible === previous) return;
      previous = visible;
      for (const { node, letters, tail } of pieces) {
        const count = Math.min(visible, letters.length);
        node.data = letters.slice(0, count).join('');
        tail.textContent = letters.slice(count).join('');
        visible -= count;
      }
    },
    revert() {
      for (const { node, value, tail } of pieces) { node.data = value; tail.remove(); }
    },
  };
}
