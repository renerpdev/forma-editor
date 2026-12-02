import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { Entry } from './model';

const encoder = new TextEncoder();

// The same logical record has the same revision across browser sessions and JSON key orders.
export function cmsEntryRevision(collectionId: string, entry: Entry) {
  const attributes = Object.entries(entry).filter(([key]) => key !== 'values').sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const values = Object.keys(entry.values).sort().map(key => [key, entry.values[key]]);
  return bytesToHex(sha256(encoder.encode(JSON.stringify([collectionId, attributes, values]))));
}
