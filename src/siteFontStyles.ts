import type { FontFormat, SiteFontFamily, SiteFontFile } from '../shared/siteFonts';

const formats: Record<FontFormat, string> = { woff2:'woff2', woff:'woff', ttf:'truetype', otf:'opentype' };
const formatOrder: Record<FontFormat, number> = { woff2:0, woff:1, ttf:2, otf:2 };
const generic = new Set(['serif','sans-serif','monospace','cursive','fantasy','system-ui','ui-serif','ui-sans-serif','ui-monospace','ui-rounded','emoji','math','fangsong']);

function cssString(text: string) {
  return '"' + text.replace(/["\\()<>\u0000-\u001f\u007f]/g, char => '\\' + char.charCodeAt(0).toString(16) + ' ') + '"';
}

function stack(family: SiteFontFamily) {
  return [cssString(family.name), ...family.fallback.map(name => generic.has(name.toLowerCase()) ? name.toLowerCase() : cssString(name))].join(', ');
}

export function siteFontValue(family: SiteFontFamily) {
  return 'var(--forma-font-' + family.id + ', ' + stack(family) + ')';
}

export function installedFontForValue(fonts: readonly SiteFontFamily[], value: string) {
  const match = /^var\(--forma-font-([\w-]+)\s*(?:,[^()]*)?\)$/.exec(value.trim());
  if (match) return fonts.find(family => family.id === match[1]);
  const name = value.trim().replace(/^(["'])(.*)\1$/, '$2').toLowerCase();
  return fonts.find(family => family.name.toLowerCase() === name);
}

export function siteFontStyles(fonts?: readonly SiteFontFamily[]) {
  if (!fonts?.length) return '';
  const rules: string[] = [], variables: string[] = [];
  for (const family of fonts) {
    variables.push('--forma-font-' + family.id + ':' + stack(family));
    for (const face of family.faces) {
      const ranges = new Map<string, SiteFontFile[]>();
      for (const file of face.files) {
        const range = file.unicodeRange ?? '';
        const group = ranges.get(range) ?? [];
        group.push(file); ranges.set(range,group);
      }
      // Later, narrower unicode ranges take precedence over a catch-all face.
      const groups = [...ranges].sort(([a],[b]) => Number(!!a) - Number(!!b));
      for (const [range, files] of groups) {
        const sources = files.sort((a,b) => formatOrder[a.format] - formatOrder[b.format])
          .map(file => 'url(' + cssString(file.src) + ') format("' + formats[file.format] + '")');
        const src = [...new Set(sources)].join(',');
        rules.push('@font-face{font-family:' + cssString(family.name) + ';font-style:' + face.style + ';font-weight:' + face.weight +
          ';font-display:' + face.display + ';src:' + src + ';' + (range ? 'unicode-range:' + range + ';' : '') + '}');
      }
    }
  }
  return rules.join('\n') + '\n:root{' + variables.join(';') + ';}\n';
}

// A file may back several weights. Resolve it once, with bounded parallel reads for portable backups and imports.
export async function mapSiteFontSources(fonts: SiteFontFamily[], resolve: (file: SiteFontFile) => Promise<string>) {
  const files = new Map<string, SiteFontFile>();
  for (const family of fonts) for (const face of family.faces) for (const file of face.files) files.set(file.src,file);
  const unique = [...files.values()], sources = new Map<string, string>();
  for (let i=0; i<unique.length; i+=4) {
    await Promise.all(unique.slice(i,i+4).map(async file => { sources.set(file.src,await resolve(file)); }));
  }
  return fonts.map(family => ({ ...family, faces:family.faces.map(face => ({
    ...face, files:face.files.map(file => ({ ...file, src:sources.get(file.src)! })),
  })) }));
}
