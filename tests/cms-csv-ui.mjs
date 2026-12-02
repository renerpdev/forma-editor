import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { rawFiles } from './raw-files.mjs';
import { chromium } from 'playwright-core';

test('editors download a selected record, review invalid uploads, and confirm all CSV changes in one save', async t => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { outputFiles } = await build({
    stdin: { resolveDir: root, loader: 'tsx', contents: `
      import { useState } from 'react';
      import { createRoot } from 'react-dom/client';
      import { CmsCsvTools } from './src/CmsCsvTools';
      const records = [
        { id: 'a', slug: 'uno', values: { title: 'Primero' } },
        { id: 'b', slug: 'dos', values: { title: 'Segundo' } },
      ];
      function App() {
        const [entries, setEntries] = useState(records);
        const [saves, setSaves] = useState(0);
        const collection = { id: 'posts', name: 'Artículos', fields: [{ key: 'title', name: 'Título', type: 'text' }], entries };
        return <><CmsCsvTools collection={collection} project={{ pages: [], collections: [collection] }} selectedIds={new Set(['b'])}
          onEntries={async (id, change) => {
            if (id !== 'posts') throw new Error('Unexpected collection');
            const next = structuredClone(entries);
            change(next);
            setSaves(saves + 1);
            setEntries(next);
          }} /><output>{JSON.stringify({ entries, saves })}</output></>;
      }
      createRoot(document.getElementById('app')).render(<App />);
    ` }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic',
    outfile: 'cms-test.js', loader: { '.css': 'empty' }, plugins: [rawFiles],
    define: { 'import.meta.url': '"http://forma.example.test/editor.js"', 'process.env.NODE_ENV': '"production"' },
  });
  const launch = { executablePath: process.env.FORMA_CHROME_PATH || undefined, headless: true, args: ['--disable-dev-shm-usage'] };
  let browser;
  try { browser = await chromium.launch(launch); }
  catch (error) {
    if (launch.executablePath || !String(error).includes("Executable doesn't exist")) throw error;
    browser = await chromium.launch({ ...launch, channel: 'chrome' });
  }
  t.after(() => browser.close());
  const page = await browser.newPage({ acceptDownloads: true });
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<main id="app"></main>' }));
  await page.goto('http://forma.example.test');
  await page.addScriptTag({ content: outputFiles[0].text });
  const model = async () => JSON.parse(await page.locator('output').textContent());

  await page.getByRole('button', { name: 'Exportar CSV', exact: true }).click();
  const exporting = page.getByRole('dialog', { name: 'Exportar CSV' });
  await exporting.getByRole('radio', { name: /seleccionad/i }).check();
  const pendingDownload = page.waitForEvent('download');
  await exporting.getByRole('button', { name: 'Descargar CSV' }).click();
  const download = await pendingDownload;
  assert.match(download.suggestedFilename(), /articulos.*\.csv$/);
  const csv = await readFile(await download.path(), 'utf8');
  assert.match(csv, /Segundo/);
  assert.doesNotMatch(csv, /Primero/);

  await page.getByRole('button', { name: 'Importar CSV o TSV', exact: true }).click();
  const importing = page.getByRole('dialog', { name: 'Importar CSV o TSV', exact: true });
  const file = importing.getByLabel('Archivo CSV o TSV', { exact: true });
  assert.match(await file.getAttribute('accept'), /\.tsv/);
  const upload = async (text, name = 'cambios.csv', mimeType = 'text/csv') => file.setInputFiles({
    name, mimeType, buffer: Buffer.from(text),
  });
  await upload('slug,title\ndos,Otro');
  await importing.getByRole('alert').filter({ hasText: 'slug' }).waitFor();
  assert.ok(await importing.getByRole('button', { name: /Confirmar importación/ }).isDisabled());
  assert.equal((await model()).saves, 0);

  await upload('slug;title\r\ntres;Prueba, regional');
  await importing.getByRole('cell', { name: 'Prueba, regional' }).waitFor();

  await upload(csv.replace('Segundo', 'Revisado').replaceAll(',', '\t') + '\ttres\t\tTercero\r\n', 'cambios.tsv', 'text/tab-separated-values');
  await importing.getByRole('cell', { name: 'Revisado' }).waitFor();
  await importing.getByRole('cell', { name: 'Tercero' }).waitFor();
  assert.equal((await model()).saves, 0);
  await importing.getByRole('button', { name: 'Confirmar importación' }).click();
  await importing.getByRole('status').filter({ hasText: 'Importación completada' }).waitFor();
  const saved = await model();
  assert.equal(saved.saves, 1);
  assert.deepEqual(saved.entries.map(entry => entry.values.title), ['Primero', 'Revisado', 'Tercero']);
});
