const navigationKeys = new Set(['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
const ignoredKeys = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Dead', 'Process', 'Unidentified']);
let lastInputWasKeyboard = false;

function showKeyboardFocus() {
  document.documentElement.toggleAttribute('data-keyboard-focus', true);
}

function pointerDown() {
  lastInputWasKeyboard = false;
  document.documentElement.removeAttribute('data-keyboard-focus');
}

function keyDown(event: KeyboardEvent) {
  if (event.isComposing || ignoredKeys.has(event.key)) return;
  lastInputWasKeyboard = true;
  if (event.key === 'Tab' || event.key === 'Escape') {
    showKeyboardFocus();
    return;
  }
  if (!navigationKeys.has(event.key)) return;
  const target = event.target as HTMLElement | null;
  const editing = target?.isContentEditable || target?.matches?.('input:read-write, textarea, [role="textbox"], [role="searchbox"]');
  const navigatingList = (event.key === 'ArrowDown' || event.key === 'ArrowUp') && target?.hasAttribute?.('aria-controls');
  if (!editing || navigatingList) showKeyboardFocus();
}

function focusIn() {
  // Shortcuts and typeahead can move focus programmatically, including out of the canvas.
  if (lastInputWasKeyboard) showKeyboardFocus();
}

function tabReleased(event: KeyboardEvent) {
  // Tab can start in the browser toolbar or a preview frame and finish in the app.
  if (event.key === 'Tab') keyDown(event);
}

export function trackKeyboardFocus(source: Window | null) {
  source?.addEventListener('pointerdown', pointerDown, true);
  source?.addEventListener('keydown', keyDown, true);
  source?.addEventListener('keyup', tabReleased, true);
  source?.addEventListener('focusin', focusIn, true);
  return () => {
    source?.removeEventListener('pointerdown', pointerDown, true);
    source?.removeEventListener('keydown', keyDown, true);
    source?.removeEventListener('keyup', tabReleased, true);
    source?.removeEventListener('focusin', focusIn, true);
  };
}
