import type { Snapshot } from './documents';

// A card shows one desktop viewport. Sample CMS rows in their authored order.
export const previewEntryLimit = 12;
export interface SitePreviewBatch {
  seq: number;
  snapshot: Snapshot | null;
  next: number | null;
}
export type SitePreviewResponse = SitePreviewBatch | { seq: number; unchanged: true };
