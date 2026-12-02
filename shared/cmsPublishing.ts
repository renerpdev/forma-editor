import { safeKey } from './documents';
import type { Environment } from './publishTypes';

export const cmsRecordStatuses = ['draft', 'queued', 'published', 'changed', 'removed', 'archived'] as const;
export type CmsRecordStatus = (typeof cmsRecordStatuses)[number];
export const cmsRecordSorts = ['name', 'slug', 'status', 'createdAt', 'modifiedAt', 'publishedAt'] as const;
export type CmsRecordSort = (typeof cmsRecordSorts)[number];
export type CmsRecordDirection = 'asc' | 'desc';
export type CmsDateWindow = 'all' | '24h' | '7d' | '30d';
export type CmsIndexingFilter = 'all' | 'yes' | 'no';

export interface CmsRecordsQuery {
  collectionId: string;
  entryId?: string;
  environment: Environment;
  domain: string;
  search?: string;
  status?: CmsRecordStatus | 'all';
  sort?: CmsRecordSort;
  direction?: CmsRecordDirection;
  publishedWithin?: CmsDateWindow;
  createdWithin?: CmsDateWindow;
  modifiedWithin?: CmsDateWindow;
  indexing?: CmsIndexingFilter;
  page?: number;
  pageSize?: number;
}

export interface CmsRecordSelection {
  key: string;
  revision: number;
  queueToken: string | null;
}

export interface CmsRecordRow extends CmsRecordSelection {
  id: string;
  name: string;
  slug: string;
  status: CmsRecordStatus;
  removed: boolean;
  queued: boolean;
  archived: boolean;
  noIndex: boolean;
  requiresPublisher: boolean;
  createdAt: number | null;
  modifiedAt: number | null;
  publishedAt: number | null;
}

export interface CmsRecordsPage {
  items: CmsRecordRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CmsQueueChange {
  environment: Environment;
  domain: string;
  action: 'enqueue' | 'dequeue';
  entries: CmsRecordSelection[];
}

export interface CmsQueueReceipt {
  key: string;
  token: string;
  revision: number;
}

export interface CmsLifecycleChange {
  requestId: string;
  action: 'archive' | 'unarchive' | 'delete';
  entries: Pick<CmsRecordSelection,'key'|'revision'>[];
}

export interface CmsLifecycleResult {
  ok: true;
  revision: number;
  pendingWithdrawals: number;
}

export const cmsSelectionLimit = 500;

export function validCmsSelection(input: unknown): input is CmsRecordSelection[] {
  if (!Array.isArray(input) || !input.length || input.length > cmsSelectionLimit) return false;
  const keys = new Set<string>();
  return input.every(row => {
    if (!row || !safeKey(row.key) || !row.key.startsWith('entry/') || keys.has(row.key) ||
      !Number.isSafeInteger(row.revision) || row.revision < 0 ||
      !(row.queueToken === null || typeof row.queueToken === 'string' && /^[a-f0-9]{32}$/.test(row.queueToken))) return false;
    keys.add(row.key);
    return true;
  });
}
