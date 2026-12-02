import { defineConfig } from 'vite';
export default defineConfig({
  server: { allowedHosts: ['terminal.local'] },
  build: { rollupOptions: { input: { editor: 'index.html', renderer: 'render-shell.html' } } },
  worker: { format: 'es' },
});
