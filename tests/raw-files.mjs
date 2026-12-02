import { readFile } from 'node:fs/promises';

// Match Vite's raw text imports when building browser or Node fixtures with esbuild.
export const rawFiles = {
  name: 'raw-files',
  setup(plugin) {
    plugin.onLoad({ filter: /.*/ }, async args => args.suffix === '?raw'
      ? { contents: await readFile(args.path, 'utf8'), loader: 'text' } : undefined);
  },
};
