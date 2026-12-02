import type { FontStyle } from './siteFonts';

export interface GoogleFontCatalogEntry {
  id: string;
  family: string;
}

export interface GoogleFontVariant {
  weight: number;
  style: FontStyle;
}

export interface GoogleFontVariantOption extends GoogleFontVariant {
  // Omitted when this variant offers every subset in its family.
  subsets?: string[];
}

export interface GoogleFontDetail extends GoogleFontCatalogEntry {
  variants: GoogleFontVariantOption[];
  subsets: string[];
  defaultSubset: string;
  category: string;
}

export interface GoogleFontSelection {
  fontId: string;
  variants: GoogleFontVariant[];
  subsets: string[];
}

// Each file needs one CDN request, site authorization, a bucket write and registration in D1.
export const maxGoogleFontFilesPerImport = 10;
export const googleFontFamilyId = (fontId: string) => 'google-' + fontId;

export function googleFontImportBatches(selection: GoogleFontSelection): GoogleFontSelection[] {
  const batches: GoogleFontSelection[] = [];
  const variants = selection.variants.map(({ weight, style }) => ({ weight, style }));
  for (let start = 0; start < selection.subsets.length; start += maxGoogleFontFilesPerImport) {
    const subsets = selection.subsets.slice(start, start + maxGoogleFontFilesPerImport);
    const variantsPerBatch = Math.floor(maxGoogleFontFilesPerImport / subsets.length);
    for (let i = 0; i < variants.length; i += variantsPerBatch) {
      batches.push({ fontId: selection.fontId, subsets, variants: variants.slice(i, i + variantsPerBatch) });
    }
  }
  return batches;
}
