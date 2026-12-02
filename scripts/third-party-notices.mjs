import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'public/THIRD_PARTY_NOTICES.txt');
const read = file => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n').trim();
const packages = JSON.parse(read('package-lock.json')).packages;
const sections = new Map();

// When upstreams use the same terms, retain every package name and print the text once.
function add(title, terms) {
  const titles = sections.get(terms) ?? [];
  titles.push(title);
  sections.set(terms, titles);
}

function excerpt(text, start, end) {
  const first = text.indexOf(start);
  const last = text.indexOf(end, first + start.length);
  if (first < 0 || last < 0) throw new Error('Review upstream notice starting with ' + start);
  return text.slice(first, last).trim();
}

const formaLicense = read('LICENSE');
const mitTerms = formaLicense.slice(formaLicense.indexOf('Permission is hereby granted'));
const apacheTerms = 'The full Apache License, Version 2.0, is reproduced in the rxjs entry.';
const licenseFilename = /^(?:licen[cs]e|copying|notice|copyrightnotice)(?:[.\-_].*)?$/i;

function upstreamFiles(dir) {
  const files = readdirSync(join(root, dir), { withFileTypes: true })
    .filter(file => file.isFile() && licenseFilename.test(file.name))
    .map(file => file.name).sort();
  if (!files.length) throw new Error('Missing license text for ' + dir);
  return files.map(name => read(join(dir, name))).join('\n\n');
}

const portableAnime = read('public/ANIMEJS_NOTICES.txt');
const animeDir = 'node_modules/animejs';
if (!portableAnime.includes('Anime.js ' + packages[animeDir].version) ||
    !portableAnime.includes(read(animeDir + '/LICENSE.md'))) {
  throw new Error('Review public/ANIMEJS_NOTICES.txt against this Anime.js release and its bundled works.');
}

function packageTerms(dir, name) {
  switch (name) {
    case 'animejs':
      return portableAnime;
    case 'jszip':
      // Upstream offers a choice. Preserve the MIT copyright, permission and warranty clauses.
      return 'Forma uses the MIT option.\n\n' +
        excerpt(read(dir + '/LICENSE.markdown'), 'The MIT License\n', 'GPL version 3');
    case 'pako':
      return upstreamFiles(dir) + '\n\n' + read(dir + '/lib/zlib/README');
    case 'isarray':
      return read(dir + '/README.md').split('## License\n')[1].trim()
        .replaceAll('&lt;', '<').replaceAll('&gt;', '>');
    case 'codemirror-formatting':
      return 'CodeMirror 2 formatting addon, packaged with a module loader.\n' +
        'https://github.com/artf/codemirror-formatting\n' +
        'https://github.com/codemirror/codemirror5/blob/v2.38/LICENSE\n\n' +
        'Copyright (C) 2012 by Marijn Haverbeke <marijnh@gmail.com>\n\n' + mitTerms;
    case 'undici-types':
      return 'https://github.com/nodejs/undici/blob/v' + packages[dir].version + '/LICENSE\n\n' +
        'Copyright (c) Matteo Collina and Undici contributors\n\n' + mitTerms;
    case '@cloudflare/puppeteer': {
      // The npm archive ships the per-file notices. Its repository supplies the Apache license.
      const lib = join(root, dir, 'lib');
      const holders = new Set();
      for (const file of readdirSync(lib, { recursive: true }).filter(f => f.endsWith('.js'))) {
        const source = readFileSync(join(lib, file), 'utf8');
        for (const match of source.matchAll(/^ \* (Copyright [^\n]+)\n \* SPDX-License-Identifier: Apache-2.0/gm)) {
          holders.add(match[1]);
        }
      }
      if (!holders.size) throw new Error('Review the copyright headers of ' + dir);
      return 'Cloudflare port of Puppeteer and puppeteer-core.\n' +
        'https://github.com/cloudflare/browser-run/blob/main/LICENSE\n\n' +
        [...holders].sort().join('\n') + '\n\n' + apacheTerms +
        '\nThe vendored mitt, parsel-js, rxjs and urlpattern-polyfill have their own entries.';
    }
    case 'source-map-js': {
      const vlq = read(dir + '/lib/base64-vlq.js');
      const header = excerpt(vlq, ' * Copyright 2011 Mozilla', ' */').replace(/^ ?\* ?/gm, '');
      return upstreamFiles(dir) + '\n\nBase64 VLQ and Closure Compiler\n\n' + header;
    }
    case 'codemirror':
      return upstreamFiles(dir) + '\n\n' + read(dir + '/AUTHORS') + '\n\n' +
        excerpt(read(dir + '/theme/hopscotch.css'), '/*', '*/').slice(2).trim() +
        '\nHopscotch is dedicated to the public domain under CC0 1.0 Universal.\n' +
        'https://github.com/idleberg/Hopscotch#license\nhttps://creativecommons.org/publicdomain/zero/1.0/legalcode';
    case 'core-util-is':
    case 'readable-stream':
    case 'string_decoder':
      return 'Individual source files also carry the following notice.\n' +
        'Copyright Joyent, Inc. and other Node contributors.\n\n' + upstreamFiles(dir);
    case '@noble/ciphers':
      return 'The distributed utilities also carry "(c) 2023 Paul Miller (paulmillr.com)".\n\n' + upstreamFiles(dir);
    case 'underscore':
      return 'The distributed JavaScript also carries the following notice.\n' +
        '(c) 2009-2026 Jeremy Ashkenas, Julian Gonggrijp, and DocumentCloud and Investigative Reporters & Editors\n\n' +
        upstreamFiles(dir);
    default:
      return upstreamFiles(dir);
  }
}

for (const [dir, locked] of Object.entries(packages)) {
  if (!dir || locked.dev) continue;
  const installed = JSON.parse(read(join(dir, 'package.json')));
  if (installed.version !== locked.version) throw new Error('Run npm ci before collecting ' + dir);
  const license = installed.name === 'jszip' ? 'MIT option' : locked.license;
  const title = installed.name + '@' + installed.version + (license ? ' (' + license + ')' : '');
  add(title, packageTerms(dir, installed.name));
}

// These works are embedded in upstream bundles or supplied as runtime helpers by build tools.
add('Argon2 reference implementation in @shtora/argon2w (Apache-2.0 option)',
  'Copyright 2015 Daniel Dinu, Dmitry Khovratovich, Jean-Philippe Aumasson, and Samuel Neves\n' +
  'https://github.com/P-H-C/phc-winner-argon2/blob/master/LICENSE\n\n' + apacheTerms);
const embeddedMit = [
  ['Feather icons in lucide-react', 'Copyright (c) 2013-2022 Cole Bemis', 'https://github.com/lucide-icons/lucide/blob/0.468.0/LICENSE'],
  ['Cash in GrapesJS', 'Copyright (c) 2014-2020 Ken Wheeler, 2020-present Fabio Spampinato', 'https://github.com/fabiospampinato/cash/blob/master/license'],
  ['Keymaster in GrapesJS', 'Copyright (c) 2011-2013 Thomas Fuchs', 'https://github.com/madrobby/keymaster/blob/master/MIT-LICENSE'],
  ['Backbone.Undo.js 0.2.6 in GrapesJS', 'Copyright (c) 2013 Oliver Sartun', 'https://github.com/osartun/Backbone.Undo.js'],
  ['pell in the GrapesJS rich text editor', 'Copyright (c) Jared Reich', 'https://github.com/jaredreich/pell/blob/master/LICENSE.md'],
  ['Spectrum 1.8.0 (JavaScript) and 1.8.1 (CSS) in GrapesJS', 'Author: Brian Grinstead', 'https://github.com/bgrins/spectrum/blob/1.8.0/LICENSE'],
  ['TinyColor 1.1.2 in Spectrum', 'Copyright (c) 2012, Brian Grinstead, http://briangrinstead.com', 'https://github.com/bgrins/TinyColor/blob/1.1.2/LICENSE'],
  ['Base16 in the CodeMirror Hopscotch theme', 'Copyright (C) 2012 Chris Kempson', 'https://github.com/chriskempson/base16/blob/main/LICENSE.md'],
  ['webpack runtime in the GrapesJS distribution', 'Copyright JS Foundation and other contributors', 'https://github.com/webpack/webpack/blob/main/LICENSE'],
  ['Browserify browser-pack prelude in JSZip', 'https://github.com/browserify/browser-pack/blob/master/LICENSE'],
  ['Valibot Luhn checksum in Zod', 'Copyright (c) Fabian Hiller', 'https://github.com/fabian-hiller/valibot/blob/main/LICENSE.md'],
  ['es-module-shims modulepreload polyfill in Vite', 'Copyright (C) 2018-2021 Guy Bedford', 'https://github.com/vitejs/vite/blob/v' + packages['node_modules/vite'].version + '/packages/vite/src/node/plugins/modulePreloadPolyfill.ts'],
  ['Rollup CommonJS interop helpers', 'Copyright (c) 2019 RollupJS Plugin Contributors (https://github.com/rollup/plugins/graphs/contributors)', 'https://github.com/rollup/plugins/tree/master/packages/commonjs'],
];
add('Additional MIT-licensed components', embeddedMit.map(fields => fields.join('\n')).join('\n\n') +
  '\n\nThe MIT permission notice and disclaimer for the components above follow.\n\n' + mitTerms);
add('Jaen’s mapOnSchema traversal pattern adapted by Zod',
  'Copyright 2024, Jaen - https://github.com/jaens\n' +
  'https://gist.github.com/jaens/7e15ae1984bb338c86eb5e452dee3010\n\n' + apacheTerms);
add('Regular-expression references credited by Zod',
  'The Zod ISO datetime implementation adapts a pattern from Brock Adams (2010).\n' +
  'https://stackoverflow.com/a/3143231\nhttps://creativecommons.org/licenses/by-sa/2.5/\n\n' +
  'Its hostname expression cites the discussion by DonGar, smink, Sakari A. Maaranen and others.\n' +
  'https://stackoverflow.com/questions/106179/regular-expression-to-match-dns-hostname-or-ip-address\n' +
  'https://stackoverflow.com/help/licensing');

for (const name of ['vite', 'rollup']) {
  const dir = 'node_modules/' + name;
  add(name + '@' + packages[dir].version + ' runtime helpers',
    read(dir + '/LICENSE.md').split('\n# Licenses of bundled dependencies\n')[0].trim());
}
const esbuild = 'node_modules/esbuild';
add('esbuild@' + packages[esbuild].version + ' runtime helpers', upstreamFiles(esbuild));

const fonts = 'src/siteTemplates/fonts';
for (const file of readdirSync(join(root, fonts)).filter(f => f.endsWith('-LICENSE.txt')).sort()) {
  add('Template font — ' + file.replace('-LICENSE.txt', ''), read(join(fonts, file)));
}

const introduction = `Forma third-party notices

These notices accompany the editor and its Cloudflare Worker. They include the
production dependency tree in package-lock.json (including type declarations),
third-party code embedded in distributions, build-generated runtime helpers and
the fonts supplied with the templates. Identical license files are shared by
the packages listed together.

Additional assets

GrapesJS can request Font Awesome 4.7.0 from cdnjs. Font Awesome by Dave Gandy
licenses its CSS under MIT and its icon font under the SIL Open Font License 1.1.
https://github.com/FortAwesome/Font-Awesome/blob/v4.7.0/README.md#license

The Google sign-in mark (public/google-mark.webp) is a Google brand asset.
https://developers.google.com/identity/branding-guidelines

The six WebP interface icons in the Hilvan template (lupa, bolsa, envio,
cuidado, local and flecha) are rasterized Lucide icons. The Lucide license
is listed below and is included in the shop export. Its fashion photographs
are original AI-generated assets produced for the template.

For other assets, the repository records no source or redistribution grant for the photographs
and raster artwork in public/media/ and public/login-forma.webp.
Verify the rights to these assets before reusing them, including when they
appear in a screenshot or a template.
User-supplied assets and fonts retain their own terms.`;
const divider = '\n\n' + '='.repeat(72) + '\n\n';
const contents = [introduction, 'Forma — original application code\n\n' + formaLicense,
  ...Array.from(sections, ([terms, titles]) =>
  titles.join('\n') + '\n\n' + terms)].join(divider) + '\n';

if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== contents) throw new Error('Regenerate public/THIRD_PARTY_NOTICES.txt.');
} else {
  writeFileSync(output, contents);
}
