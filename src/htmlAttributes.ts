export function safeUrl(value: string, image = false) {
  const url = value.trim();
  const compact = url.replace(/[\u0000-\u0020\u007f]/g, '');
  if (image && /^data:(?:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)|font\/(?:woff2?|ttf|otf)|application\/font-woff|video\/(?:mp4|webm));base64,[a-z0-9+/=]+$/i.test(compact)) return compact;
  if (/^[a-z][a-z\d+.-]*:/i.test(compact) && !/^(https?:|mailto:|tel:)/i.test(compact)) return '';
  return url;
}

const booleanAttributes = new Set(['required', 'disabled', 'checked', 'multiple', 'selected', 'muted', 'loop', 'autoplay', 'controls', 'playsinline', 'hidden', 'open']);
export function cleanAttributes(attrs: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (booleanAttributes.has(key)) {
      if (value === '' || value === true || value === 'true' || value === key) result[key] = 'true';
      continue;
    }
    if (typeof value !== 'string' || /^on/i.test(key) || ['class', 'style', 'srcdoc', 'is', 'constructor', 'prototype'].includes(key)) continue;
    if (['src', 'poster', 'href', 'action', 'formaction'].includes(key)) {
      const safe = safeUrl(value, key === 'src' || key === 'poster');
      if (safe || value === '') result[key] = safe;
    } else if (/^[a-zA-Z][a-zA-Z0-9_.:-]*$/.test(key)) result[key] = value;
  }
  return result;
}

