export function controlTip(description?: string) {
  return { 'data-control-tip': description, 'aria-description': description };
}
