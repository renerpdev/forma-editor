export const defaultSiteSeo = {
  indexStaging: false,
  allowIndexing: true,
  allowAiTraining: true,
  robotsText: '',
  linkSitemap: true,
  generateSitemap: true,
  sitemapUsesCanonical: false,
  googleVerification: '',
  canonicalBase: '',
  llmsText: '',
};
export type SiteSeoSettings = Partial<typeof defaultSiteSeo>;
export const seoTextLimit = 128 * 1024;
const encoder = new TextEncoder();
const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const trainingAgents = ['GPTBot', 'ClaudeBot', 'Google-Extended'];

export function canonicalBaseUrl(value: string): string {
  const input = value.trim();
  if (!/^https?:\/\/[^/]/i.test(input) || /[\s\\?#]/.test(input)) return '';
  try {
    const url = new URL(input);
    if (!url.hostname || url.username || url.password) return '';
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch { return ''; }
}

export function seoTextError(value: string): string {
  if (controlCharacters.test(value)) return 'El archivo debe contener texto UTF-8.';
  return encoder.encode(value).length > seoTextLimit ? 'El texto supera el límite de 128 KiB.' : '';
}

export function siteSeoError(settings: unknown): string {
  if (settings === undefined) return '';
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return 'Ajustes SEO no válidos.';
  for (const [key, value] of Object.entries(settings)) {
    if (!Object.hasOwn(defaultSiteSeo, key) || typeof value !== typeof defaultSiteSeo[key as keyof SiteSeoSettings])
      return 'Ajustes SEO no válidos.';
    if (typeof value !== 'string') continue;
    if (key === 'googleVerification' && value && !/^[A-Za-z0-9_-]{1,255}={0,2}$/.test(value))
      return 'Pegá el identificador de verificación que figura en el atributo content de Google.';
    if (key === 'canonicalBase' && value && (value.length > 2048 || !canonicalBaseUrl(value)))
      return 'Ingresá una URL absoluta HTTP o HTTPS sin credenciales, parámetros ni fragmentos.';
    if (key === 'robotsText' || key === 'llmsText') {
      const error = seoTextError(value);
      if (error) return error;
    }
  }
  return '';
}

export function siteIndexable(settings: SiteSeoSettings | undefined, staging = false) {
  return settings?.allowIndexing !== false && (!staging || settings?.indexStaging === true);
}

// An explicit group wins over the wildcard. Remove custom rules for the managed
// agents before blocking them, while preserving rules shared with other agents.
function withoutTrainingGroups(text: string) {
  const output: string[] = [];
  let group: string[] = [], hasRules = false;
  const agent = /^\s*user-agent\s*:\s*([^#\s]+)/i;
  const managed = new Set(trainingAgents.map(name => name.toLowerCase()));
  function flush() {
    const lines = group.filter(line => !managed.has(agent.exec(line)?.[1].toLowerCase() ?? ''));
    const retainedAgents = lines.some(line => agent.test(line));
    const keepRules = retainedAgents || !group.some(line => agent.test(line));
    for (const line of lines) if (keepRules || /^\s*(?:#|sitemap\s*:|$)/i.test(line)) output.push(line);
    // Blank lines and Sitemap records don't separate agent groups in the Robots Exclusion Protocol.
    if (retainedAgents && !hasRules) output.push('Allow: /');
    group = []; hasRules = false;
  }
  for (const line of text.split('\n')) {
    if (agent.test(line)) {
      if (hasRules) flush();
    } else if (/^\s*(?:allow|disallow)\s*:/i.test(line)) hasRules = true;
    group.push(line);
  }
  flush();
  return output.join('\n').trim();
}

export function robotsFile(settings: SiteSeoSettings | undefined, indexable: boolean, sitemapUrl: string) {
  if (!indexable) return 'User-agent: *\nDisallow: /\n';
  const custom = (settings?.robotsText ?? '').replace(/\r\n?/g, '\n').trim();
  const blockTraining = settings?.allowAiTraining === false;
  const rules = blockTraining ? withoutTrainingGroups(custom) : custom;
  const sections = [rules || 'User-agent: *\nDisallow:'];
  if (blockTraining) sections.push([...trainingAgents.map(name => 'User-agent: ' + name), 'Disallow: /'].join('\n'));
  const hasSitemap = rules.split('\n').some(line => /^\s*sitemap\s*:/i.test(line) &&
    line.slice(line.indexOf(':') + 1).split('#')[0].trim() === sitemapUrl);
  if (sitemapUrl && settings?.linkSitemap !== false && !hasSitemap) sections.push('Sitemap: ' + sitemapUrl);
  return sections.join('\n\n') + '\n';
}
