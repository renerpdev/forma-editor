export type Environment = 'preview' | 'production';
// A stable queue and release destination. The public URL belongs to each individual deployment.
export const automaticPreviewTarget = '@vercel-preview';
export function isAutomaticPreview(environment: unknown, target: unknown) {
  return environment === 'preview' && target === automaticPreviewTarget;
}

export interface ProductionDomains {
  hosting: 'pending' | 'ready' | 'deleting' | 'unavailable';
  projectName?: string;
  selected: string;
  domains: string[];
  stagingSelected: string;
  stagingDomains: string[];
}

const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export function publicationHost(value: unknown): string {
  if (typeof value !== 'string' || value.length > 253) return '';
  const host = value.toLowerCase(), labels = host.split('.');
  if (labels.length < 2 || !/^[a-z]/.test(labels[labels.length-1]) || !labels.every(label => dnsLabel.test(label))) return '';
  return host;
}

export interface PublishRun {
  requestId: string;
  startedAt: number;
  state: 'sending' | 'pending' | 'ready' | 'failed' | 'unknown' | 'reassigned' | 'unpublishing' | 'unpublished' | 'unpublish-failed';
  id?: string;
  host?: string;
  readyAt?: number;
  note?: string;
}
