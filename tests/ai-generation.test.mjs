import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createRequire } from 'node:module';
import { rawFiles } from './raw-files.mjs';

// Compile Worker text imports with the same esbuild version used by Wrangler.
const { build } = createRequire(import.meta.resolve('wrangler'))('esbuild');

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  stdin: { resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
    export * from './cloud/aiProvider';
    export * from './cloud/aiGeneration';
    export { readGeneratedPlan, readGeneratedPage } from './cloud/aiSiteDraft';
    export * from './shared/aiGeneration';
    export { readDesignContext, readDesignProposal } from './shared/aiDesign';
    export { composedPage } from './src/aiSiteCompositions';
    export { canUseAi } from './shared/roles';
  ` },
  bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', plugins: [rawFiles],
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
});
const bundle = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(bundle, bundle.exports, createRequire(import.meta.url));
const { aiConfig, aiImageBytes, aiSiteReferenceBytes, aiImageConfig, generateAiImage, generateAiJson, readAiPlan, readAiPage, readAiRecord, aiFields,
  readAiImage, canUseAi, readGeneratedPlan, readGeneratedPage, reorderAiSections, composedPage, workspaceAiRoute,
  readDesignContext, readDesignProposal } = bundle.exports;

const motionAction = { property: 'opacity', from: 40, to: 100, start: 0, duration: .45, ease: 'power2.out' };
const designPage = { id: 'home', name: 'Inicio', path: '/' };
const designContext = {
  page: designPage, routes: [designPage], device: 'desktop', devices: ['desktop', 'mobile'], selection: 'title',
  nodes: [{ id: 'title', name: 'Título', tag: 'h1', classes: [] }, { id: 'card', name: 'Tarjeta', tag: 'div', classes: [], interactions: [
    { id: 'card-motion', name: 'Aparecer', trigger: 'scroll', eventName: 'forma:activar', enabled: true, device: 'all', repeat: 0, alternate: false, actions: [motionAction] },
  ] }],
  collections: [{ id: 'base', name: 'Base' }],
  variables: [{ id: 'space', collection: 'base', name: 'Espaciado', group: '', type: 'size', value: '24px' }], components: [], assets: [],
};
const createMotion = { kind: 'create-interaction', target: 'title', interaction: { name: 'Aparecer', trigger: 'scroll', actions: [motionAction] } };
const designProposal = operation => ({ message: 'Preparé la interacción.', operations: [operation] });

test('design proposals create and update native interactions on the captured element', () => {
  const context = readDesignContext(designContext);
  assert(context);
  const create = readDesignProposal(designProposal(createMotion), context, false);
  assert.equal(create?.operations[0].interaction.trigger, 'scroll');
  assert.deepEqual(create.operations[0].interaction.actions, [motionAction]);
  const update = { kind: 'update-interaction', target: 'card', interaction: 'card-motion', changes: { enabled: false } };
  assert.deepEqual(readDesignProposal(designProposal(update), context, false)?.operations, [update]);
  const remove = { kind: 'remove-interaction', target: 'card', interaction: 'card-motion' };
  assert.deepEqual(readDesignProposal(designProposal(remove), context, false)?.operations, [remove]);
});

test('design proposals accept a native text preset, a card reverse and a generated image together', () => {
  const context = { ...designContext, nodes: [...designContext.nodes,
    { id: 'description', parent: 'card', name: 'Descripción', tag: 'p', classes: [] },
    { id: 'photo', parent: 'card', name: 'Foto', tag: 'img', classes: [] },
  ] };
  const flip = { kind: 'make-flip-card', target: 'card', description: { target: 'description' } };
  const visual = { prompt: 'Fotografía editorial de una mesa de madera a contraluz', alt: 'Mesa de madera', aspect: 'square' };
  const image = { kind: 'replace-image', target: 'photo', visual };
  const inserted = { kind: 'insert-image', position: { target: 'description', side: 'after' }, visual };
  const result = readDesignProposal({ message: 'Preparé los cambios.', operations: [
    { kind: 'apply-motion-preset', preset: 'typewriter', target: 'title' }, flip, image, inserted,
  ] }, context, true);
  assert.equal(result?.operations[0].interaction.actions[0].property, 'typewriter');
  assert.equal(result.operations[1].description.target, 'description');
  assert.deepEqual(result.operations[2], image);
  assert.deepEqual(result.operations[3], inserted);
  for (const operation of [
    { ...flip, description: { target: 'title' } },
    { ...flip, script: 'unsupported' },
    { ...image, target: 'title' },
    { ...image, visual: { ...visual, src: 'unsupported' } },
    { kind: 'apply-motion-preset', preset: 'missing', target: 'title' },
    { kind: 'apply-motion-preset', preset: 'typewriter', target: 'photo' },
  ]) assert.equal(readDesignProposal(designProposal(operation), context, true), null, JSON.stringify(operation));
  assert.equal(readDesignProposal(designProposal(image), context, false), null);
});

test('design interactions reject foreign targets, unknown properties and unbounded parameters', () => {
  const context = readDesignContext(designContext);
  const invalidContext = structuredClone(designContext);
  invalidContext.nodes[1].interactions[0].trigger = { toString: null };
  assert.equal(readDesignContext(invalidContext), null);
  const withMotion = patch => ({ ...createMotion, interaction: { ...createMotion.interaction, ...patch } });
  const withAction = patch => withMotion({ actions: [{ ...motionAction, ...patch }] });
  for (const operation of [
    { ...createMotion, target: 'outside-the-page' },
    { ...createMotion, siteId: 'another-site' },
    { kind: 'remove-interaction', target: 'title', interaction: 'card-motion' },
    { kind: 'update-interaction', target: 'title', interaction: 'card-motion', changes: { enabled: false } },
    { kind: 'update-interaction', target: 'card', interaction: 'card-motion', changes: { command: 'unsupported' } },
    withMotion({ trigger: 'unknown' }), withMotion({ trigger: 'event', eventName: 'invalid name' }),
    withMotion({ device: 'wide1920' }), withMotion({ repeat: 100000 }), withMotion({ repeat: -1 }),
    withMotion({ actions: Array(21).fill(motionAction) }), withMotion({ script: 'unsupported' }),
    withAction({ property: 'background' }), withAction({ ease: 'unknown' }), withAction({ duration: Infinity }),
    withAction({ start: -1 }), withAction({ duration: 60 }), withAction({ to: '100%' }), withAction({ to: 200 }),
    withAction({ target: 'another-element' }),
  ]) assert.equal(readDesignProposal(designProposal(operation), context, false), null, JSON.stringify(operation));
});

test('design operations keep structure and variable edits within the active context', () => {
  const context = readDesignContext(designContext);
  const operations = [
    { kind: 'update-variable', variable: 'space', changes: { value: '32px', name: 'Ritmo' } },
    { kind: 'duplicate-element', target: 'card' },
    { kind: 'move-element', target: 'title', position: { target: 'card', side: 'after' } },
    { kind: 'remove-variable', variable: 'space' },
  ];
  assert.deepEqual(readDesignProposal({ message: 'Propuesta', operations }, context, false)?.operations, operations);
  for (const operation of [
    { kind: 'update-variable', variable: 'outside', changes: { value: '24px' } },
    { kind: 'update-variable', variable: 'space', changes: { type: 'color' } },
    { kind: 'duplicate-element', target: 'foreign-element' },
    { kind: 'move-element', target: 'title', position: { target: 'title', side: 'inside' } },
    { kind: 'remove-element', target: 'title', page: 'foreign-page' },
  ]) assert.equal(readDesignProposal(designProposal(operation), context, false), null, JSON.stringify(operation));
});

test('AI uses backend configuration and only the full-access roles', () => {
  assert.equal(aiConfig({}), null);
  assert.equal(aiConfig({ FORMA_AI_API_KEY: 'test-key' }).model, 'gpt-6.2-sol');
  assert.equal(aiConfig({ FORMA_AI_API_KEY: 'test-key' }).effort, 'medium');
  assert.equal(aiConfig({ FORMA_AI_API_KEY: 'test-key', FORMA_AI_MODEL: 'openai:gpt-6.2-astra', FORMA_AI_REASONING_EFFORT: 'high' }).effort, 'high');
  assert.equal(aiConfig({ FORMA_AI_API_KEY: 'test-key', FORMA_AI_MODEL: 'https://elsewhere.test' }), null);
  assert.deepEqual(['admin', 'site-manager', 'designer', 'marketer', 'content-editor', 'reviewer', undefined].map(canUseAi),
    [true, true, true, false, false, false, false]);
});

const imageData = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=';
const tool = { name: 'get_collection_fields', description: 'Read the current collection.', value: { fields: ['title'] } };

test('Responses preserves stateless reasoning and supplies only the scoped tool result', async () => {
  const requests = [];
  const reasoning = { type: 'reasoning', id: 'rs_fixture', encrypted_content: 'encrypted', summary: [] };
  const call = { type: 'function_call', name: tool.name, arguments: '{}', call_id: 'call_fixture' };
  const answer = await generateAiJson(aiConfig({ FORMA_AI_API_KEY: 'test-key' }), {
    instructions: 'Return a JSON object.', input: 'Create the title.', image: readAiImage('data:image/png;base64,' + imageData),
    tool, maxTokens: 5000,
  }, new AbortController().signal, async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(init.headers.Authorization, 'Bearer test-key');
    requests.push(JSON.parse(init.body));
    return Response.json({ status: 'completed', output: requests.length === 1 ? [reasoning, call] :
      [{ type: 'message', content: [{ type: 'output_text', text: '{"title":"Borrador"}' }] }] });
  });
  assert.deepEqual(answer, { title: 'Borrador' });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].store, false);
  assert.equal(requests[0].reasoning.effort, 'medium');
  for (const request of requests) {
    const instruction = request.input.find(item => item.role === 'developer');
    assert.match(JSON.stringify(instruction?.content ?? ''), /\bJSON\b/i, 'JSON mode requires the format in the input messages on every turn.');
  }
  assert.equal(requests[0].input.find(item => item.role === 'user').content[1].type, 'input_image');
  assert.deepEqual(requests[1].input.slice(-3), [reasoning, call,
    { type: 'function_call_output', call_id: 'call_fixture', output: '{"fields":["title"]}' }]);
});

test('invalid provider calls, errors and unsafe image formats stay inside the backend', async () => {
  const config = aiConfig({ FORMA_AI_API_KEY: 'test-key' });
  const task = { instructions: 'JSON only.', input: 'Write a title.', tool, maxTokens: 3000 };
  await assert.rejects(generateAiJson(config, task, new AbortController().signal, async () =>
    Response.json({ status: 'completed', output: [
      { type: 'function_call', name: 'publish_site', arguments: '{}', call_id: 'outside' },
    ] })), { status: 502 });
  await assert.rejects(generateAiJson(config, task, new AbortController().signal, async () =>
    new Response('provider error with private data', { status: 401 })), error =>
      error.status === 503 && !error.message.includes('private data'));
  for (const image of ['https://example.test/image.png', 'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,' + imageData])
    assert.throws(() => readAiImage(image), { status: 400 });
});

test('site references accept the original four MiB and reject the next byte in each supported format', () => {
  assert.equal(aiImageBytes, 2 * 1024 * 1024);
  assert.equal(aiSiteReferenceBytes, 4 * 1024 * 1024);
  const bytes = Buffer.alloc(aiSiteReferenceBytes + 1, 0xab);
  for (const [mime, signature] of [
    ['image/png', '89504e470d0a1a0a'], ['image/jpeg', 'ffd8ff'], ['image/webp', '524946460000000057454250'],
  ]) {
    Buffer.from(signature, 'hex').copy(bytes);
    const prefix = 'data:' + mime + ';base64,';
    const original = bytes.subarray(0, aiSiteReferenceBytes).toString('base64');
    const result = readAiImage(prefix + original, aiSiteReferenceBytes);
    assert.equal(result.mime, mime);
    assert(result.data === original, 'The approved original must be forwarded byte for byte.');
    // Both lengths encode to the same number of Base64 characters.
    assert.throws(() => readAiImage(prefix + bytes.toString('base64'), aiSiteReferenceBytes), /4 MiB/);
    assert.throws(() => readAiImage(prefix + original), /2 MiB/);
    assert(readAiImage(prefix + bytes.subarray(0, aiImageBytes).toString('base64')));
  }
});

test('Claude configuration carries vision and thinking across its Messages tool turn', async () => {
  const config = aiConfig({ FORMA_AI_API_KEY: 'test-key', FORMA_AI_MODEL: 'anthropic:claude-sonnet-4-6' });
  const thinking = { type: 'thinking', thinking: 'fixture', signature: 'fixture-signature' };
  const call = { type: 'tool_use', id: 'toolu_fixture', name: tool.name, input: {} };
  const messages = [];
  const result = await generateAiJson(config, {
    instructions: 'Return a JSON object.', input: 'Draft a title.', image: readAiImage('data:image/png;base64,' + imageData),
    tool, maxTokens: 6400,
  }, new AbortController().signal, async (url, init) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(init.headers['x-api-key'], 'test-key');
    messages.push(JSON.parse(init.body));
    return messages.length === 1 ? Response.json({ stop_reason: 'tool_use', content: [thinking, call] }) :
      Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"title":"Borrador de prueba"}' }] });
  });
  assert.equal(result.title, 'Borrador de prueba');
  assert.equal(messages[0].thinking.type, 'adaptive');
  assert.equal(messages[0].messages[0].content[0].source.media_type, 'image/png');
  assert.deepEqual(messages[1].messages.slice(-2), [
    { role: 'assistant', content: [thinking, call] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_fixture', content: '{"fields":["title"]}' }] },
  ]);
});

test('site artwork uses the selected image model and credential and returns a raster asset', async () => {
  const key = 'test-image-key';
  assert.equal(aiImageConfig({ FORMA_AI_API_KEY: 'test-key' }).model, 'gpt-image-2.6-sunburst');
  assert.equal(aiImageConfig({ FORMA_AI_API_KEY: 'test-key', FORMA_AI_MODEL: 'anthropic:claude-sonnet-4-6' }), null);
  const config = aiImageConfig({ FORMA_AI_IMAGE_API_KEY: key, FORMA_AI_IMAGE_MODEL: 'openai:gpt-image-2.5-sunburst' });
  const image = Buffer.from([255, 216, 255, 217]).toString('base64');
  const result = await generateAiImage(config, 'An original image', new AbortController().signal, async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/images/generations');
    assert.equal(init.headers.Authorization, 'Bearer ' + key);
    const request = JSON.parse(init.body);
    assert.equal(request.model, 'gpt-image-2.5-sunburst');
    assert.equal(request.output_format, 'jpeg');
    return Response.json({ data: [{ b64_json: image }] });
  });
  assert.deepEqual(result, { src: 'data:image/jpeg;base64,' + image, size: 4 });
});

test('reference-guided artwork sends the supplied raster and the aspect for this particular image', async () => {
  const src = 'data:image/png;base64,' + imageData;
  const result = await generateAiImage(aiImageConfig({ FORMA_AI_API_KEY: 'test-key' }), 'A portrait with clear space on the right',
    new AbortController().signal, async (url, init) => {
      assert.equal(url, 'https://api.openai.com/v1/images/edits');
      const payload = JSON.parse(init.body);
      assert.deepEqual(payload.images, [{ image_url: src }]);
      assert.equal(payload.size, '1024x1536');
      return Response.json({ data: [{ b64_json: '/9j/2Q==' }] });
    }, { reference: readAiImage(src), aspect: 'portrait' });
  assert.equal(result.size, 4);
  assert(!result.src.includes(imageData));
});

test('site drafts require a single home and use bounded sections; CMS stays within the collection schema', () => {
  const home = { name: 'Inicio', path: '/', sections: ['hero', 'faq'] };
  const about = { name: 'Nosotros', path: '/nosotros/', sections: ['content'] };
  const plan = { name: 'Estudio Nido', summary: 'Interiorismo.', language: 'es', theme: 'editorial', pages: [home, about] };
  assert.deepEqual(readAiPlan(plan), plan);
  assert.equal(readAiPlan({ ...plan, pages: [home, { ...home, name: 'Duplicada' }] }), null);
  assert.equal(readAiPlan({ ...plan, pages: [home, { ...about, path: 'https://other.test/' }] }), null);
  assert.equal(readAiPlan({ ...plan, pages: [{ ...home, sections: ['script'] }] }), null);
  const section = { heading: 'Interiorismo', body: 'Para casas vividas.', items: [], action: 'Conocé el estudio' };
  assert.deepEqual(readAiPage({ description: 'Diseño', sections: [section] }, 1)?.sections[0], section);
  assert.equal(readAiPage({ description: '', sections: [section] }, 2), null);
  const fields = aiFields({ fields: [
    { key: 'title', name: 'Nombre', type: 'text', required: true },
    { key: 'tier', name: 'Nivel', type: 'option', options: ['Alta', 'Baja'] },
    { key: 'photo', name: 'Foto', type: 'image' },
    { key: 'date', name: 'Fecha', type: 'datetime' },
    { key: 'enabled', name: 'Activo', type: 'switch' },
    { key: '__proto__', name: 'Inválido', type: 'text' },
  ] });
  assert.deepEqual(readAiRecord({ values: {
    title: '  Diseño  ', tier: 'Inventado', photo: 'https://other.test/photo.jpg',
    date: '2026-02-30T14:30', enabled: true, extra: 'No autorizado',
  } }, fields), { title: 'Diseño', enabled: 'true' });
});

test('generated copy removes tags, decodes entities and keeps paragraph breaks in the rendered text', () => {
  const page = readAiPage({ description: '<p>Diseño &amp; color</p>', sections: [
    { heading: '<h1>Un espacio propio</h1>', body: '<p>Espacios <b>a medida</b>.</p><p>Luz &amp; color.<br>Detalles.</p>' +
      '&lt;script&gt;forbidden()&lt;/script&gt;', items: [], action: '<span>Ver más</span>' },
  ] }, 1);
  assert.equal(page.description, 'Diseño & color');
  assert.deepEqual(page.sections[0], {
    heading: 'Un espacio propio', body: 'Espacios a medida.\nLuz & color.\nDetalles.', action: 'Ver más', items: [],
  });
  const fields = aiFields({ fields: [{ key: 'title', name: 'Nombre', type: 'text' }, { key: 'body', name: 'Cuerpo', type: 'richtext' }] });
  assert.deepEqual(readAiRecord({ values: { title: 'Presupuesto < 500', body: '<p>Texto <strong>importante</strong>.</p>' } }, fields),
    { title: 'Presupuesto < 500', body: 'Texto **importante**.' });
});

const architecture = {
  name: 'Taller de cerámica', summary: 'Vajilla de gres hecha en taller.', language: 'es', theme: 'editorial',
  direction: { heroLayout: 'image-right', featureLayout: 'rows', spacing: 'spacious', typography: 'serif', motion: 'none',
    imageStyle: 'Fotografía de gres y manos en el taller, con luz lateral.' },
  pages: [
    { name: 'Taller', purpose: 'Descubrir cómo se hace la vajilla.', path: '/', sections: ['hero', 'gallery', 'process'] },
    { name: 'Piezas', purpose: 'Comparar las formas y los usos de cada pieza.', path: '/piezas/', sections: ['spotlight', 'features'] },
    { name: 'Encargos', purpose: 'Entender cómo proponer un encargo.', path: '/encargos/', sections: ['content', 'contact'] },
  ],
};
const single = architecture.pages.slice(0, 1);

test('a requested landing keeps the author’s section names, purpose, order and duplicates across a plan round trip', () => {
  const brief = 'Crea una landing para una agencia de viajes. Usa la captura como inspiración, pero abre con las salidas del mes.';
  const sections = [
    { name: 'Salidas del mes', purpose: 'Abrir con una lista de fechas.' },
    { name: 'Elegí cómo viajar' }, { name: 'Destinos de invierno', kind: 'gallery' },
    { name: 'De la reserva al embarque', purpose: 'Tres pasos junto a la tarjeta de un viaje.' },
    { name: 'Voces del camino' }, { name: 'Operadores locales' }, { name: 'Destinos de invierno' }, { name: 'Recibir novedades' },
  ];
  const plan = { name: 'Norte Viajes', summary: 'Un recorrido por las salidas y la forma de reservar.', language: 'es-UY', theme: 'studio',
    direction: { spacing: 'spacious', typography: 'sans', motion: 'fade' },
    pages: [{ name: 'Viajes', path: '/', purpose: 'Elegir una salida y conocer cómo reservarla.', sections }],
    designNotes: 'Salidas primero. Una tarjeta acompaña el itinerario.', shell: { header: null, footer: null } };
  const generated = readGeneratedPlan({ ...plan, scope: { kind: 'single-page', evidence: 'Crea una landing para una agencia de viajes.' } }, brief, true, true);
  assert.deepEqual(generated, plan);
  assert.deepEqual(readAiPlan(JSON.parse(JSON.stringify(generated))).pages[0].sections, sections);
  for (const bad of [{ name: '' }, { name: 'x'.repeat(101) }, { name: 'Agenda', kind: 'javascript' },
    { name: '<script>alert(1)</script>' }, { name: 'Agenda', purpose: 'x'.repeat(241) }])
    assert.equal(readAiPlan({ ...plan, pages: [{ ...single[0], sections: [bad] }] }), null);
  assert.equal(readAiPlan({ ...plan, pages: [{ ...single[0], sections: Array(13).fill(sections[0]) }] }), null);
});

test('a multi-page programme can open with a date strip before its first heading and omit a hero, features and footer', () => {
  const brief = 'Programme for a print festival. The home page opens with a date strip, then a programme index.';
  const direction = { typography: 'mono', spacing: 'compact', motion: 'none' };
  const plan = { name: 'Ink Rooms', summary: 'Browse the print festival by date and room.', language: 'en', theme: 'editorial',
    direction, designNotes: 'A printed programme with close-set type.',
    shell: { header: null, footer: null }, pages: [
      { name: 'Programme', path: '/', purpose: 'Find sessions by date.', sections: [{ name: 'Date strip' }, { name: 'Programme index' }, { name: 'Print rooms' }] },
      { name: 'Print rooms', path: '/rooms/', purpose: 'Choose a workshop room.', sections: [{ name: 'Room index' }] },
      { name: 'Access', path: '/access/', purpose: 'Check routes around the venue.', sections: [{ name: 'Arrival map' }, { name: 'Level access' }] },
    ] };
  assert.deepEqual(readGeneratedPlan({ ...plan, scope: { kind: 'multi-page' } }, brief, true, true), plan);
  const home = plan.pages[0];
  const group = (...children) => ({ part: 'group', style: { padding: '10px' }, children });
  const page = { description: 'Browse the programme.', sections: [
    { heading: 'Date strip', body: '', action: '', items: [], layout: group({ part: 'text', text: '22 November' }) },
    { heading: 'Print programme', body: '', action: '', items: [], layout: group({ part: 'heading' }) },
    { heading: 'Inside the rooms', body: '', action: '', items: [], layout: group({ part: 'intro' }) },
  ] };
  assert.deepEqual(readGeneratedPage(page, plan, home, brief), page);
  const [main] = composedPage(plan, home, page).page.nodes[0].children;
  assert.deepEqual(main.children.map(section => section.name), home.sections.map(section => section.name));
  const flat = node => [node, ...node.children.flatMap(flat)];
  assert.deepEqual(flat(main).filter(node => /^h[12]$/.test(node.kind)).map(node => [node.kind, node.text]),
    [['h1', 'Print programme'], ['h2', 'Inside the rooms']]);
  const noHeadings = { ...page, sections: page.sections.map(s => ({ ...s, layout: group({ part: 'text', text: 'In print.' }) })) };
  assert.match(readGeneratedPage(noHeadings, plan, home, brief), /page title/i);
});

test('manual section moves and removals preserve the targets of shared header and footer links on each page', () => {
  const link = (text, to) => ({ part: 'link', text, to });
  const group = (...children) => ({ part: 'group', children });
  const shell = { header: group(group(link('Event details', '#3'), link('Archive', '/archive/'))), footer: group(link('Earlier work', '#2')) };
  const sections = [{ name: 'News' }, { name: 'From the archive' }, { name: 'News' }];
  const [home, archive] = ['/', '/archive/'].map((path, index) => ({ name: index ? 'Archive' : 'Home', path, sections }));
  const base = { ...architecture, pages: [home, archive], shell };
  const shellLinks = (plan, page, at) => {
    const elements = node => [node, ...node.children.flatMap(elements)];
    return elements(composedPage(plan, page).page.nodes[0].children.find(area => area.kind === at))
      .filter(node => node.kind === 'a').map(node => [node.text, node.attrs.href]);
  };
  const moved = reorderAiSections(home, [2, 0, 1], shell);
  const current = readAiPlan({ ...base, pages: [moved, archive] });
  assert.deepEqual(current.pages[0], moved);
  assert.deepEqual(shellLinks(current, moved, 'header'), [['Event details', '#generated-home-section-1'], ['Archive', '/archive/']]);
  assert.deepEqual(shellLinks(current, moved, 'footer'), [['Earlier work', '#generated-home-section-3']]);
  assert.deepEqual(shellLinks(current, archive, 'header'), [['Event details', '#generated-page-archive-section-3'], ['Archive', '/archive/']]);
  assert.deepEqual(reorderAiSections(moved, [1, 2, 0], shell), home);

  const removed = reorderAiSections(moved, [1, 2], shell);
  const replacement = { ...removed, sections: [...removed.sections, { name: 'New feature' }] };
  const updated = readAiPlan({ ...base, pages: [replacement, archive] });
  assert.deepEqual(shellLinks(updated, updated.pages[0], 'header'), [['Archive', '/archive/']]);
  assert.deepEqual(shellLinks(updated, updated.pages[0], 'footer'), [['Earlier work', '#generated-home-section-2']]);
  assert.equal(readAiPlan({ ...base, pages: [{ ...home, shellAnchors: [99] }, archive] }), null);
});

test('a screenshot can specify a whole landing and its editable composition; an art reference alone does not change the site scope', () => {
  const group = (...children) => ({ part: 'group', children });
  const chrome = group({ part: 'brand' }, { part: 'nav' });
  const brief = 'Recrea la página de referencia.';
  const proposal = { ...architecture, pages: [{ ...single[0], sections: ['hero', 'features'] }],
    designNotes: 'Full bleed photograph with copy on the right and four steps below.',
    shell: { header: { ...chrome, style: { background: '#ffc400' } }, footer: chrome }, scope: { kind: 'single-page', evidence: brief } };
  const plan = readGeneratedPlan(proposal, brief, true, true);
  assert.equal(plan.pages.length, 1);
  assert.equal(typeof readGeneratedPlan(proposal, brief, true, false), 'string');
  const withEvidence = evidence => ({ ...proposal, scope: { kind: 'single-page', evidence } });
  const noHero = 'Recrea esta captura sin la portada.';
  assert.equal(readGeneratedPlan(withEvidence(noHero), noHero, true, true).pages.length, 1);
  for (const artOnly of ['Copia la paleta de esta captura.', 'No quiero que se recree la página de referencia.'])
    assert.equal(typeof readGeneratedPlan(withEvidence(artOnly), artOnly, true, true), 'string');
  const layout = { ...group({ part: 'image' }, { part: 'heading' }, { part: 'link', text: 'Steps', to: '#2' }),
    style: { position: 'relative', 'background-color': 'var(--forma-v-surface)' } };
  const draft = { description: 'A custom fit.', sections: [
    { heading: 'A frame that fits', body: '', action: '', items: [], visual: { prompt: 'Glasses against open sky', alt: 'Sunglasses', aspect: 'landscape' }, layout },
    { heading: 'Find your frame', body: '', action: '', items: [{ heading: 'Measure', body: 'Find the right size.' }],
      layout: group({ part: 'heading' }, { part: 'repeat', children: [group({ part: 'heading' }, { part: 'body' })] }) },
  ] };
  const read = value => readGeneratedPage(value, plan, plan.pages[0], brief);
  assert.deepEqual(read(draft), draft);
  const hero = patch => ({ ...draft, sections: [{ ...draft.sections[0], ...patch }, draft.sections[1]] });
  assert.match(read(hero({ layout: undefined })), /layout/);
  assert.match(read(hero({ layout: group({ part: 'intro' }) })), /image/);
  const rings = ['circle at 5% 105%', 'circle at 98% 5%'].map(origin =>
    'repeating-radial-gradient(' + origin + ', transparent 0 17px, rgba(119,89,204,0.11) 18px 19px, transparent 20px 23px)').join(', ');
  const illustrated = hero({ layout: { ...layout, style: { 'background-image': rings, 'background-repeat': 'no-repeat', 'background-size': '28% 80%, 20% 55%' } } });
  assert.equal(read(illustrated).sections[0].layout.style['background-image'], rings);
  const collage = { heading: 'Portraits', body: '', action: '', items: [
    { visual: { prompt: 'A circular side portrait', alt: 'Profile wearing rounded glasses', referenceCrop: [8, 42, 26, 60] } },
  ], layout: group({ part: 'image', item: 1 }, { part: 'group', style: { 'border-top': '1px dotted #ddeeff' }, children: [] }) };
  const photos = read({ ...draft, sections: [draft.sections[0], collage] });
  assert.equal(photos.sections[1].items[0].heading, '');
  assert.deepEqual(photos.sections[1].items[0].visual.referenceCrop, [8, 42, 26, 60]);
  for (const bad of [
    { ...layout, style: { background: 'url(https://untrusted.test/picture)' } },
    { ...layout, style: { 'background-image': rings + ', url(https://untrusted.test/picture)' } },
    { ...layout, style: { color: 'var(--external-variable)' } },
    group({ part: 'link', text: 'Go', to: 'https://elsewhere.test/' }),
    group({ part: 'text', text: 'Photo', html: '<img>' }),
    group({ part: 'image', item: 4 }, { part: 'heading' }),
    group({ part: 'heading' }, { part: 'image' }, { part: 'link', text: 'Missing', to: '#3' }),
  ]) assert.equal(typeof read(hero({ layout: bad })), 'string');
});

test('the page endpoint corrects an incomplete carousel and compiles its authored items to editable controls and cards', async t => {
  const home = { name: 'Inicio', path: '/', sections: [{ name: 'Piezas del taller' }] };
  const plan = { name: 'Arcilla', summary: 'Catálogo del taller.', theme: 'editorial', language: 'es', pages: [home] };
  const labels = { name: 'Piezas de cerámica', previous: 'Pieza anterior', next: 'Pieza siguiente' };
  const card = { part: 'group', tag: 'article', hover: 'lift', children: [{ part: 'heading' }, { part: 'body' }] };
  const slider = { part: 'slider', slider: labels, children: [card] };
  const items = [{ heading: 'Cuenco', body: 'Gres torneado.' }, { heading: 'Florero', body: 'Esmalte mate.' }];
  const draft = (component, entries = items) => ({ description: '', sections: [{ heading: 'Piezas del taller', body: '', action: '', items: entries,
    layout: { part: 'group', style: { padding: '2rem' }, children: [{ part: 'heading' }, component] } }] });
  const replies = [draft(slider, items.slice(0, 1)), draft(slider)], requests = [];
  const env = { FORMA_AI_API_KEY: 'test-key', BETTER_AUTH_SECRET: 'test-secret', DB: {
    prepare: () => ({ bind: () => ({ first: column => column === 'counter' ? 1 : { role: 'admin', archived_at: null } }) }),
  } };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const request = JSON.parse(init.body);
    requests.push(JSON.parse(request.input.find(item => item.role === 'user').content[0].text));
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(replies.shift()) }] }] });
  });
  const request = new Request('http://localhost/site-page', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Un carrusel de piezas de cerámica con fichas interactivas.', plan, path: '/' }) });
  const parsed = await (await workspaceAiRoute(request, env, { id: 'owner' }, 'workshop', 'site-page')).json();
  assert.equal(requests.length, 2);
  assert.match(requests[1].revision.issue, /at least two/);
  assert.deepEqual(parsed, draft(slider));
  const section = composedPage(plan, home, parsed).page.nodes[0].children.find(node => node.kind === 'main').children[0];
  const widget = section.children.find(node => node.attrs['data-widget'] === 'slider');
  assert.equal(widget.attrs['aria-label'], labels.name);
  const track = widget.children.find(node => 'data-slides' in node.attrs);
  assert.deepEqual(track.children.map(slide => slide.children[0].children.map(node => node.text)), [
    ['Cuenco', 'Gres torneado.'], ['Florero', 'Esmalte mate.'],
  ]);
  assert(track.children.every(slide => slide.children[0].attrs.tabindex === '0'));
  const controls = widget.children.find(node => 'data-slide-controls' in node.attrs);
  assert.deepEqual(controls.children.filter(node => node.kind === 'button').map(node => node.text), [labels.previous, labels.next]);
  const images = ['Vista del torno', 'Horno de cerámica'].map(alt => ({ heading: '', body: '', visual: { alt, prompt: alt } }));
  const photos = readGeneratedPage(draft({ ...slider, children: [{ part: 'image' }] },images), plan, home, '');
  assert.equal(typeof photos,'object');
  const waiting = composedPage(plan,home,photos).page.nodes[0].children.find(node => node.kind === 'main').children[0];
  const imageTrack = waiting.children.find(node => node.attrs['data-widget'] === 'slider').children[0];
  assert.deepEqual(imageTrack.children.map(slide => slide.children[0].text),['Vista del torno','Horno de cerámica'],
    'While artwork is unavailable, each authored slide keeps its text alternative and its position.');
  assert.equal(typeof readGeneratedPage(draft(slider,items.slice(0,1)), plan, home, ''),'string');
  for (const invalid of [
    { ...slider, slider: { ...labels, handler: 'changeSlide()' } },
    { ...slider, slider: { ...labels, previous: '' } }, { ...slider, children: [card, card] },
    { ...slider, children: [{ part: 'text', text: 'Static slide' }] }, { ...slider, children: [slider] },
    { ...slider, children: [{ ...card, hover: { transform: 'rotate(3deg)' } }] },
    { part: 'heading', hover: 'lift' }, { ...slider, children: [{ part: 'image' }] },
  ]) assert.equal(typeof readGeneratedPage(draft(invalid), plan, home, ''),'string');
});

test('generated site plans distinguish requested formats while old or manually edited one-page outlines remain valid', () => {
  const multi = { ...architecture, scope: { kind: 'multi-page' } };
  for (const brief of ['Una web para un único producto.', 'No quiero una landing para el taller.',
    'Build a studio site with a landing page for an exhibition.', 'Créer un site pour notre atelier de céramique.'])
    assert.deepEqual(readGeneratedPlan(multi, brief), architecture);
  const asSingle = (evidence, translation) => ({ ...architecture, pages: single, scope: { kind: 'single-page', evidence, translation } });
  const lateRequest = 'Notre atelier fabrique de la vaisselle. Finalement, je souhaite un site en une seule page.';
  assert.equal(readGeneratedPlan(asSingle('Finalement, je souhaite un site en une seule page.', 'Finally, I want a single-page site.'), lateRequest).pages.length, 1);
  const japanese = '陶芸工房のサイトです。最後に、全体を１ページにまとめてください。';
  assert.equal(readGeneratedPlan(asSingle('最後に、全体を１ページにまとめてください。', 'Finally, put the entire site on a single page.'), japanese).pages.length, 1);
  for (const brief of ['Una web para mi taller.', 'No quiero una landing.', 'La web incluye una landing y un archivo.'])
    assert.equal(typeof readGeneratedPlan(asSingle('una landing'), brief), 'string');
  assert.equal(typeof readGeneratedPlan({ ...multi, pages: single }, 'Una web para mi taller.'), 'string');
  const compact = { ...architecture, pages: architecture.pages.slice(0, 2), scope: { kind: 'compact', reason: 'El público solo necesita consultar y retirar las piezas.' } };
  assert.equal(readGeneratedPlan(compact, 'Solo consulta y retiro en el taller.').pages.length, 2);
  assert.equal(typeof readGeneratedPlan({ ...compact, scope: { kind: 'compact' } }, 'Un taller.'), 'string');
  assert.equal(typeof readGeneratedPlan({ ...multi, pages: architecture.pages.map(page => ({ ...page, purpose: 'Saber más.' })) }, 'Un taller.'), 'string');
  assert.ok(readAiPlan({ ...architecture, pages: [{ name: 'Inicio', path: '/', sections: ['hero'] }] }));
});

test('generation checks catch an incorrect model scope, including quotes that are genuine but do not request a landing', () => {
  const many = { ...architecture, scope: { kind: 'multi-page' } };
  const one = (evidence, translation) => ({ ...architecture, pages: single, scope: { kind: 'single-page', evidence, translation } });
  for (const [brief, translation] of [
    ['Quiero un sitio para un taller.', 'I want a website for a workshop.'],
    ['Quiero una página web para mi taller.', 'I want a website for my workshop.'],
    ['No quiero una landing.', 'I do not want a landing.'],
    ['Quiero usar una landing como referencia para el sitio.', 'I want to use a landing page as a reference for the site.'],
    ['Nuestra web incluye una landing para el festival.', 'Our website includes a landing page for the festival.'],
    ['Quiero un sitio de varias páginas con una landing para el evento.'],
    ['The studio site needs to include a landing page for a class.'],
    ['Je ne veux pas de page unique.', 'I do not want a single-page site.'],
  ]) {
    assert.equal(typeof readGeneratedPlan(one(brief, translation), brief), 'string', brief);
    assert.equal(readGeneratedPlan(many, brief).pages.length, 3, brief);
  }
  for (const brief of ['Crea una landing de una sola página.', 'Build a single-page site for this event.',
    'Una hermosa landing para un taller.', 'A bold landing for my print shop.', 'Create a bold editorial landing page for the shop.',
    'Quiero un sitio con una sola página para el evento.', 'Quería varias páginas. Al final quiero una landing.',
    'Evita la landing de referencia y crea una landing para todo el sitio.']) {
    assert.equal(typeof readGeneratedPlan(many, brief), 'string', brief);
    assert.equal(readGeneratedPlan(one(brief), brief).pages.length, 1, brief);
  }
  const revised = 'Quiero una landing. En realidad quiero varias páginas.';
  assert.equal(typeof readGeneratedPlan(one('Quiero una landing.'), revised), 'string');
  assert.equal(readGeneratedPlan(many, revised).pages.length, 3);
});

const glazeCover = { prompt: 'A stoneware setting across a bright workshop table', alt: 'Mesa del taller con vajilla de gres' };
const glazeDetail = { prompt: 'Close side view of a glazed rim catching soft daylight', alt: 'Borde esmaltado de un cuenco con luz lateral' };
const wheelDetail = { prompt: 'Hands lifting a clay bowl from a throwing wheel', alt: 'Unas manos levantan una pieza del torno' };
const paragraph = (heading, extra = {}) => ({ heading, body: 'La vajilla se trabaja en gres.', action: '', items: [], ...extra });
const galleryItems = [paragraph('Esmalte', { visual: glazeDetail }), paragraph('Torno', { visual: wheelDetail })]
  .map(({ heading, body, visual }) => ({ heading, body, visual }));

test('a generated gallery has distinct artwork within the page budget, including under a text-led cover', () => {
  const home = architecture.pages[0], brief = 'Un sitio para un taller de cerámica.';
  const page = { description: 'Gres en el taller.', sections: [
    paragraph('Vajilla', { visual: glazeCover, action: 'Ver las piezas', actionPath: '/piezas/' }),
    paragraph('En el taller', { items: galleryItems }), paragraph('Del torno al horno', { items: [
      { heading: 'Tornear', body: 'Dar forma al gres.' }, { heading: 'Cocer', body: 'Llevar la pieza al horno.' },
    ] }),
  ] };
  const read = (design, plan = architecture, prompt = brief) => readGeneratedPage(design, plan, home, prompt);
  assert.deepEqual(read(page), page);
  const empty = { ...page, sections: [page.sections[0], paragraph('Galería vacía'), page.sections[2]] };
  assert.match(read(empty), /captioned items/);
  const noPhotos = galleryItems.map(({ heading, body }) => ({ heading, body }));
  const textBody = { ...page, sections: [page.sections[0], paragraph('Esmaltes', { items: noPhotos }), page.sections[2]] };
  assert.match(read(textBody), /image briefs/);
  const repeated = { ...page, sections: [page.sections[0], paragraph('Esmaltes', { items: galleryItems.map(item => ({ ...item, visual: wheelDetail })) }), page.sections[2]] };
  assert.match(read(repeated), /distinct subject/);
  const badAction = { ...page, sections: [{ ...page.sections[0], actionPath: '/compra/' }, ...page.sections.slice(1)] };
  assert.match(read(badAction), /approved site path/);
  assert.match(read({ ...page, sections: [...page.sections.slice(0, 2), paragraph('Sin pasos')] }), /concrete steps/);
  const textPlan = { ...architecture, direction: { ...architecture.direction, heroLayout: 'text' } };
  const textCover = { ...page, sections: [paragraph('Vajilla'), ...page.sections.slice(1)] };
  assert.deepEqual(read(textCover, textPlan), textCover);
  const textOnly = { ...textBody, sections: [paragraph('Vajilla'), ...textBody.sections.slice(1)] };
  const noImageRequest = 'Quiero una edición sin imágenes.';
  assert.deepEqual(read({ ...textOnly, imageLimit: { count: 0, evidence: noImageRequest } }, textPlan, noImageRequest), textOnly);
  assert.match(read({ ...textCover, imageLimit: { count: 0, evidence: noImageRequest } }, textPlan, noImageRequest), /restriction/);
  const work = architecture.pages[1];
  const missingSpotlight = { description: 'Piezas.', sections: [paragraph('Cuenco esmaltado'), paragraph('Uso cotidiano')] };
  assert.match(readGeneratedPage(missingSpotlight, architecture, work, brief), /spotlight/);
  const illustratedWork = { ...missingSpotlight, sections: [paragraph('Cuenco esmaltado', { visual: glazeDetail }), missingSpotlight.sections[1]] };
  assert.deepEqual(readGeneratedPage(illustratedWork, architecture, work, brief), illustratedWork);
});

test('the planning endpoint requests at most one charged correction and preserves useful context', async t => {
  const requests = [];
  let budgetWrites = 0;
  const env = { FORMA_AI_API_KEY: 'test-key', BETTER_AUTH_SECRET: 'test-secret', DB: {
    prepare: () => ({ bind: () => ({ first: column => {
      if (column === 'counter') { budgetWrites++; return 1; }
      return { role: 'admin', archived_at: null };
    } }) }),
  } };
  const chrome = { part: 'group', children: [{ part: 'brand' }, { part: 'nav' }] };
  const authored = { ...architecture, designNotes: 'Warm workshop, split photographic spreads.', shell: { header: chrome, footer: chrome } };
  const tooSmall = { ...authored, scope: { kind: 'multi-page' }, pages: single };
  const valid = { ...authored, scope: { kind: 'multi-page' } };
  const replies = [tooSmall, valid, tooSmall, tooSmall];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const request = JSON.parse(init.body);
    requests.push(JSON.parse(request.input.find(item => item.role === 'user').content[0].text));
    const result = replies.shift();
    assert.ok(result, 'Unexpected additional provider request.');
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(result) }] }] });
  });
  const plan = () => workspaceAiRoute(new Request('http://localhost/site-plan', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'Un sitio para nuestro taller de gres.' }) }), env,
    { id: 'owner' }, 'workshop', 'site-plan');
  assert.deepEqual(await (await plan()).json(), authored);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].revision, undefined);
  assert.equal(requests[1].brief, requests[0].brief);
  assert.deepEqual(requests[1].revision.previousDraft.pages, single);
  assert.match(requests[1].revision.issue, /three to five/);
  await assert.rejects(plan(), { status: 502 });
  assert.equal(requests.length, 4);
  assert.equal(budgetWrites, 8, 'Each attempt charges the existing user and workspace text quotas.');
});
