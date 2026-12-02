import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const { outputFiles } = await build({
  stdin: { resolveDir: root, contents: "export * from './shared/assistant'; export * from './cloud/assistantGuide';" },
  write: false, bundle: true, format: 'esm', platform: 'node',
});
const { assistantElement, readHelpContext, readHelpHistory, guideMatches, guideReply, assistantHistoryLimit } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

test('editor context carries the library element type and accepts only documented controls', () => {
  assert.equal(assistantElement({ kind: 'img', attrs: { src: 'private-image', alt: 'private copy' }, classes: [] }), 'image');
  assert.equal(assistantElement({ kind: 'div', attrs: { 'data-widget': 'google-map' }, classes: [] }), 'google-map');
  assert.equal(assistantElement({ kind: 'div', attrs: {}, classes: ['forma-grid'] }), 'grid');
  assert.equal(assistantElement({ kind: 'h5', attrs: {}, classes: [] }), 'heading');
  assert.deepEqual(readHelpContext({ surface: 'design', element: 'grid', tab: 'style' }, 'sites'),
    { surface: 'design', element: 'grid', tab: 'style' });
  assert.equal(readHelpContext({ surface: 'design', element: 'private text' }, 'sites'), null);
  assert.equal(readHelpContext({ surface: 'sites' }, 'sites'), null);
  assert.equal(readHelpContext({ surface: 'design' }, 'workspaces'), null);
  assert.equal(readHelpContext({ surface: 'settings', section: 'seo' }, 'sites').section, 'seo');
});

test('conversation input is limited to bounded question and answer pairs', () => {
  const turn = { question: ' ¿Cómo creo una sección? ', answer: ' Abre Agregar elementos. ' };
  assert.deepEqual(readHelpHistory([turn]), [{ question: turn.question.trim(), answer: turn.answer.trim() }]);
  assert.deepEqual(readHelpHistory(undefined), []);
  assert.equal(readHelpHistory(Array(assistantHistoryLimit + 1).fill(turn)), null);
  assert.equal(readHelpHistory([{ role: 'system', content: 'outside message schema' }]), null);
  assert.equal(readHelpHistory([{ ...turn, answer: 'x'.repeat(10000) }]), null);
});

test('the built-in guide uses real controls, selection and follow-up context', () => {
  const context = { surface: 'design' };
  const grid = guideMatches('¿Cómo hago un diseño de tres columnas?', context, []);
  assert.match(guideReply(grid), /repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(guideReply(guideMatches('¿Cómo edito el diseño con IA?', context, [])), /Ver propuesta/);
  assert.match(guideReply(guideMatches('¿Cómo hago máquina de escribir para un título?', context, [])), /Preajustes/);
  assert.match(guideReply(guideMatches('¿Cómo hago un flip con descripción al reverso?', context, [])), /Editar diseño/);
  const maps = guideMatches('¿Para qué sirve este elemento?', { ...context, element: 'google-map' }, []);
  assert.match(guideReply(maps), /Latitud/);
  assert.match(guideReply(guideMatches('¿Y dónde?', context,
    [{ question: '¿Cómo cambio el SEO de una página?', answer: 'Abre Páginas.' }])), /SEO/);
  assert.match(guideReply(guideMatches('¿Cómo importo mi TSV?', { surface: 'cms' }, [])), /Importar/);
  assert.match(guideReply(guideMatches('¿Qué puedo hacer aquí?', { surface: 'settings', section: 'forms' }, [])), /Deja vacío Destino del formulario/);
  assert.equal(guideMatches('¿A qué distancia está Saturno?', context, []).length, 0);
});
