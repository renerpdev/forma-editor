import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import JSZip from 'jszip';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const group = (scope, name) => scope.getByRole('group', { name, exact: true });

async function eventually(read, expected, message) {
  const end = Date.now() + 8000;
  let actual;
  do {
    actual = await read();
    if (isDeepStrictEqual(actual, expected)) return;
    await delay(50);
  } while (Date.now() < end);
  assert.deepEqual(actual, expected, message);
}

function styles(node, keys) {
  return node.evaluate((el, keys) => {
    const computed = getComputedStyle(el);
    return Object.fromEntries(keys.map(key => [key, computed[key]]));
  }, keys);
}

async function expectStyles(node, expected) {
  await eventually(() => styles(node, Object.keys(expected)), expected, 'Computed CSS on ' + node);
}

async function setValue(field, value) {
  await field.fill(value);
  await field.press('Enter');
}

async function chooseDisplay(inspector, mode, advanced = false) {
  const name = 'Más valores de display';
  await button(inspector, name).click();
  const menu = inspector.getByRole('menu', { name, exact: true });
  const option = menu.getByRole('menuitemradio', { name: mode, exact: true });
  if (advanced && !await option.isVisible()) await menu.getByRole('menuitem', { name: 'Otros valores CSS' }).click();
  await option.click();
  await menu.waitFor({ state: 'hidden' });
}

async function capture(page, folder, name, layout, extra) {
  if (!folder) return;
  const boxes = [await layout.boundingBox()];
  if (extra) boxes.push(await extra.boundingBox());
  const view = page.viewportSize();
  const x = Math.max(0, Math.floor(Math.min(...boxes.map(box => box.x))) - 4);
  const y = Math.max(0, Math.floor(Math.min(...boxes.map(box => box.y))));
  const right = Math.min(view.width, Math.ceil(Math.max(...boxes.map(box => box.x + box.width))) + 4);
  const bottom = Math.min(view.height, Math.ceil(Math.max(...boxes.map(box => box.y + box.height))) + 4);
  await page.screenshot({ path: join(folder, name + '.png'), animations: 'disabled',
    clip: { x, y, width: right - x, height: bottom - y } });
}

async function withExportedPage(browser, editor, check) {
  await button(editor, 'Menú de Forma').click();
  const downloaded = editor.waitForEvent('download');
  await editor.getByRole('menuitem', { name: 'Exportar ZIP', exact: true }).click();
  const download = await downloaded;
  assert.equal(await download.failure(), null);
  const archive = await JSZip.loadAsync(await readFile(await download.path()));
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://127.0.0.1') return route.abort();
      const file = url.pathname.slice(1) || 'index.html', item = archive.file(file);
      if (!item) return route.fulfill({ status: 404, body: '' });
      const mime = { css: 'text/css', js: 'text/javascript', html: 'text/html' };
      return route.fulfill({ contentType: mime[file.split('.').pop()], body: await item.async('nodebuffer') });
    });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1/');
    await check(page);
  } finally { await context.close(); }
}

export { button, group, eventually, styles, expectStyles, setValue, chooseDisplay, capture, withExportedPage };
