export async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const focus = document.activeElement as HTMLElement | null;
  const input = document.createElement('textarea');
  input.value = value;
  input.style.cssText = 'position:fixed;left:0;top:0;opacity:0;';
  (focus?.closest('dialog[open]') ?? document.body).append(input);
  input.select();
  try {
    if (!document.execCommand('copy')) throw new Error('Portapapeles no disponible.');
  } finally {
    input.remove();
    focus?.focus({ preventScroll: true });
  }
}
