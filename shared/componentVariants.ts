export interface ComponentVariant {
  id: string;
  name: string;
}

export const variantFields = {
  catalog: 'formaVariants',
  anchor: 'formaVariantKey',
  selection: 'formaVariantId',
  slot: 'formaVariantSlot',
  slotDefault: 'formaSlotVariant',
  localChoice: 'formaVariantOverride',
} as const;
export const validVariantId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,128}$/.test(value);

export function clearCopiedVariantData(node: Record<string, unknown>, linked: boolean) {
  // A replica reads the catalog and style key from its native symbol definition.
  delete node[variantFields.catalog];
  delete node[variantFields.anchor];
  if (!linked) {
    delete node[variantFields.selection];
    delete node[variantFields.slot];
    delete node[variantFields.slotDefault];
    delete node[variantFields.localChoice];
  }
}

export function validVariantData(node: Record<string, unknown>) {
  const entries = node[variantFields.catalog];
  if (
    entries !== undefined && (!Array.isArray(entries) || entries.some((v) =>
      !v || !validVariantId(v.id) ||
      typeof v.name !== 'string' || !v.name.trim()
    ) || new Set(entries.map((v) => v.id)).size !== entries.length)
  ) return false;
  for (const key of [variantFields.anchor, variantFields.slot]) {
    if (node[key] !== undefined && !validVariantId(node[key])) return false;
  }
  for (const key of [variantFields.selection, variantFields.slotDefault]) {
    if (node[key] !== undefined && node[key] !== '' && !validVariantId(node[key])) return false;
  }
  return node[variantFields.localChoice] === undefined || typeof node[variantFields.localChoice] === 'boolean';
}
