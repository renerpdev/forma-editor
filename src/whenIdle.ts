export function whenIdle(task: () => void) {
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(task, { timeout: 350 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(task, 32);
  return () => clearTimeout(id);
}
