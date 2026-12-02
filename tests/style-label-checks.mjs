import assert from 'node:assert/strict';
import { join } from 'node:path';
import { button } from './layout-inspector.mjs';

export const longProperty = '--espaciado-entre-los-elementos-del-contenedor';
export const longCollection = 'Colores de marca para páginas de contenido';

async function checkLabels(inspector) {
  const result = await inspector.locator('.inspector-scroll').evaluate(panel => {
    const problems = [], truncated = [];
    const labels = panel.querySelectorAll('.field-label, .control-row > span:first-child, .stack-heading > span:first-child, .scope-heading > span, summary');
    for (const label of labels) {
      if (!label.checkVisibility() || label.closest('.compact-value') || !label.getBoundingClientRect().width) continue;
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      const lines = new Set();
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (!text.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        for (const rect of range.getClientRects()) if (rect.width && rect.height) lines.add(Math.round(rect.y));
      }
      const caption = label.textContent.trim();
      if (lines.size > 1) problems.push('Wrapped: ' + caption);
      if (label.scrollWidth > label.clientWidth + 1) {
        const css = getComputedStyle(label);
        if (css.textOverflow !== 'ellipsis' || !label.closest('[data-control-tip]')) problems.push('Clipped without a full label: ' + caption);
        truncated.push(caption);
      }
      const next = label.nextElementSibling?.getBoundingClientRect(), bounds = label.getBoundingClientRect();
      if (next?.width && Math.min(bounds.bottom, next.bottom) - Math.max(bounds.top, next.top) > 2 && bounds.right > next.left + 1)
        problems.push('Overlaps control: ' + caption);
    }
    if (panel.scrollWidth > panel.clientWidth + 1) problems.push('Horizontal panel overflow');
    return { problems, truncated };
  });
  assert.deepEqual(result.problems, [], 'Style labels must occupy one line without covering a control.');
  return result.truncated;
}

async function controlWidths(inspector) {
  const size = async locator => (await locator.boundingBox()).width;
  const gap = inspector.getByRole('group', { name: 'Separación flex', exact: true });
  const slider = await gap.getByRole('slider').boundingBox(), lock = await gap.locator('.flex-gap-lock').boundingBox();
  return {
    input: await size(inspector.getByLabel('Peso', { exact: true })),
    select: await size(inspector.getByRole('combobox', { name: 'Modelo de caja', exact: true })),
    display: await size(inspector.locator('.layout-display')),
    alignment: await size(inspector.locator('.flex-alignment-controls')),
    gap: lock.x + lock.width - slider.x,
    measure: await size(inspector.getByRole('textbox', { name: 'Ancho mínimo', exact: true })),
    selector: await size(inspector.locator('.class-form')),
    spacing: await size(inspector.locator('.spacing-diagram')),
  };
}

async function checkTypographyAlignment(section, paired) {
  const box = name => section.getByLabel(name, { exact: true }).boundingBox();
  const [font, weight, size, line, color] = await Promise.all(['Fuente', 'Peso', 'Tamaño', 'Interlineado', 'Color'].map(box));
  for (const sibling of [font, weight, color]) {
    assert(Math.abs(size.x - sibling.x) <= 1, `Font size starts at ${size.x}, adjacent controls at ${sibling.x}.`);
  }
  const labels = await section.locator('.typography-measures .field-label').evaluateAll(items => items.map(label => {
    const range = document.createRange();
    range.selectNodeContents(label);
    const text = range.getBoundingClientRect(), control = label.nextElementSibling.getBoundingClientRect();
    return { name: label.textContent, offset: (text.top + text.bottom - control.top - control.bottom) / 2 };
  }));
  for (const { name, offset } of labels) assert(Math.abs(offset) <= 1, `${name} text is ${offset}px from its control's vertical center.`);
  assert(size.width <= 85 && line.width <= 85, 'Both numeric controls retain their width limit.');
  if (paired) {
    assert(Math.abs(size.y - line.y) <= 1 && line.x > size.x + size.width);
    assert(Math.abs(line.x + line.width - (weight.x + weight.width)) <= 1, 'Line height ends at the common control edge.');
  } else {
    assert(line.y >= size.y + size.height && Math.abs(line.x - size.x) <= 1, 'Narrow panels align both rows to the same edge.');
  }
}

export async function checkStyleLabels(page, inspector, select, captures) {
  const divider = inspector.getByRole('separator', { name: 'Cambiar ancho del panel derecho' });
  const typography = inspector.locator('.style-section').filter({ has: page.locator('summary').filter({ hasText: /^Tipografía$/ }) });
  const expand = () => inspector.locator('.inspector-scroll details').evaluateAll(items => {
    for (const item of items) item.open = true;
  });
  await select('box');
  await expand();
  await button(inspector, 'Por esquina').click();
  await button(inspector, 'Añadir a Sombras').click();
  await divider.press('Home');
  assert.equal(await inspector.evaluate(el => el.offsetWidth), 240);
  await checkTypographyAlignment(typography, false);
  const clipped = await checkLabels(inspector);
  assert(clipped.includes(longProperty), 'A long custom CSS property should use an ellipsis.');
  assert(clipped.includes(longCollection), 'A long variable collection should use an ellipsis.');
  assert(await inspector.getByRole('textbox', { name: longProperty, exact: true }).isVisible());
  assert(await inspector.getByRole('combobox', { name: longCollection, exact: true }).isVisible());
  for (const name of ['Ancho mínimo', 'Alto mínimo', 'Ancho máximo', 'Alto máximo']) {
    const value = inspector.getByRole('textbox', { name, exact: true });
    assert(await value.isVisible());
    assert((await value.boundingBox()).width >= 52, name + ' needs room for the value and unit.');
  }
  if (captures) {
    const size = inspector.locator('.style-section').filter({ has: page.locator('summary').filter({ hasText: /^Tamaño$/ }) });
    await size.screenshot({ path: join(captures, 'style-labels-size.png'), animations: 'disabled' });
    await inspector.locator('.variable-modes').screenshot({ path: join(captures, 'style-labels-narrow.png') });
  }
  for (let step = 0; step < 4; step++) await divider.press('ArrowLeft');
  await checkTypographyAlignment(typography, true);
  if (captures) {
    await typography.locator('.extra-controls').evaluate(details => { details.open = false; });
    await typography.screenshot({ path: join(captures, 'typography-alignment.png'), animations: 'disabled' });
    await typography.locator('.extra-controls').evaluate(details => { details.open = true; });
  }
  for (let step = 0; step < 4; step++) await divider.press('ArrowLeft');
  assert.equal(await inspector.evaluate(el => el.offsetWidth), 320);
  await checkTypographyAlignment(typography, true);
  await checkLabels(inspector);
  const medium = await controlWidths(inspector);
  await divider.press('End');
  assert.equal(await inspector.evaluate(el => el.offsetWidth), 480);
  await checkTypographyAlignment(typography, true);
  const wide = await checkLabels(inspector);
  assert(!wide.includes(longCollection), 'The extra width reveals the full collection name.');
  const limits = await controlWidths(inspector);
  for (const name of ['input', 'select', 'display', 'alignment', 'gap']) {
    assert(limits[name] <= 177 && Math.abs(medium[name] - limits[name]) < 1.1, name + ' should stop growing at the control limit: ' + JSON.stringify(limits));
  }
  assert(limits.measure >= 52 && limits.measure <= 85);
  assert(limits.selector <= 273 && limits.spacing <= 273);
  if (captures) await inspector.locator('.variable-modes').screenshot({ path: join(captures, 'style-labels-wide.png') });
  await divider.press('Home');
  assert((await checkLabels(inspector)).includes(longCollection), 'Narrowing the panel restores the ellipsis.');
  await select('photo');
  await expand();
  await checkLabels(inspector);
  await button(page, 'Tableta').click();
  await expand();
  await checkLabels(inspector);
  if (captures) await inspector.getByRole('group', { name: 'Elemento de grid', exact: true }).screenshot({ path: join(captures, 'style-labels-grid-child.png') });
  await select('stage');
  await button(inspector, 'Editar cuadrícula').click();
  const grid = inspector.getByRole('dialog', { name: 'Editar cuadrícula' });
  await grid.getByText('Áreas y pistas automáticas', { exact: true }).click();
  await checkLabels(inspector);
  for (const name of ['Columnas automáticas', 'Filas automáticas']) {
    const control = grid.getByRole('textbox', { name, exact: true });
    assert.equal(await control.evaluate(el => el.labels[0].closest('[data-control-tip]')?.dataset.controlTip), name);
  }
  await grid.press('Escape');
  await button(page, 'Escritorio').click();
  // Remount the original selection with the inspector's normal disclosure state.
  await select('box');
  await select('photo');
}
