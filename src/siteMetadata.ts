export function siteLanguage(value = '') {
  try { return Intl.getCanonicalLocales(value.trim())[0] ?? ''; }
  catch { return ''; }
}

export function siteOrigin(value: string) {
  const domain = value.trim().replace(/\/$/, '');
  if (!/^(https?:\/\/)?[a-z\d.-]+(?::\d+)?$/i.test(domain)) return '';
  try { return new URL(/^https?:\/\//i.test(domain) ? domain : 'https://' + domain).origin; }
  catch { return ''; }
}
