export interface PagePublicationSettings {
  customCode?: { head?: string; body?: string };
  noIndex?: boolean;
  canonicalUrl?: string;
  openGraph?: { title?: string; description?: string; image?: string };
}

export function isPageWebUrl(value: string) {
  if (!/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const optionalString = (value: unknown) => value === undefined || typeof value === 'string';
const optionalUrl = (value: unknown) => value === undefined || value === '' || (typeof value === 'string' && isPageWebUrl(value));

// Older page documents have none of these fields.
export function validPagePublicationSettings(value: unknown): boolean {
  if (!record(value)) return false;
  const { customCode, noIndex, canonicalUrl, openGraph } = value;
  return (noIndex === undefined || typeof noIndex === 'boolean') && optionalUrl(canonicalUrl) &&
    (customCode === undefined || (record(customCode) && optionalString(customCode.head) && optionalString(customCode.body))) &&
    (openGraph === undefined || (record(openGraph) && optionalString(openGraph.title) && optionalString(openGraph.description) && optionalUrl(openGraph.image)));
}
