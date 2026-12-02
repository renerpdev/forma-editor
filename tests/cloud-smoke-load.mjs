import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { Browser, register, edit, runId } from './cloud-client.mjs';

const host = new Browser(),
  peers = [new Browser(), new Browser()];
const users = [host, ...peers],
  pwd = randomBytes(22).toString('base64url'),
  site = randomUUID(),
  path = '/api/sites/' + site;
const mail = users.map((_, i) => 'load-' + i + '-' + runId + '@example.test');
for (const [i, u] of users.entries()) await register(u, mail[i], pwd);
await host.request('/api/sites', {
  method: 'POST',
  data: { id: site, name: 'Carga controlada' },
  status: 201,
});
for (const [i, u] of peers.entries()) {
  await host.request(path + '/invites', {
    method: 'POST',
    data: { email: mail[i + 1], role: 'designer' },
  });
  const invite = await u.mailbox(mail[i + 1], 'Invitación');
  await u.json('/api/invitations/accept', {
    method: 'POST',
    data: { token: new URLSearchParams(invite.hash.substring(1)).get('invitacion') },
  });
}
const pages = Array.from({ length: 50 }, (_, i) => 'page-' + i),
  entries = Array.from({ length: 5000 }, (_, i) => 'entry-' + i);
const operations = [
  edit('pages', 0, pages),
  edit('settings', 0, { name: 'Carga controlada', domain: '', hosting: 'static' }),
  edit('collections', 0, ['posts']),
  edit('schema/posts', 0, { id: 'posts', name: 'Posts', fields: [] }),
  edit('entries/posts', 0, entries),
];
pages.forEach((id, i) =>
  operations.push(
    edit('page/' + id, 0, {
      id,
      frames: [
        {
          component: {
            type: 'wrapper',
            formaPage: { id, name: id, path: i ? '/' + id + '/' : '/', seoTitle: '', description: '' },
            components: [],
          },
        },
      ],
    }),
  ),
);
entries.forEach((id, i) =>
  operations.push(
    edit('entry/posts/' + id, 0, { id, slug: id, values: { title: 'Texto de prueba ' + i } }),
  ),
);
for (let i = 0; i < operations.length; i += 60)
  await host.json(path + '/sync', {
    method: 'POST',
    data: { id: randomUUID(), edits: operations.slice(i, i + 60) },
  });
const began = performance.now(),
  response = await host.request(path + '/sync?since=0&stream=1&first=design');
let buf = '',
  designTime,
  count = 0,
  numEntries = 0,
  designCount = 0,
  complete = false;
for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
  buf += chunk;
  let next;
  while ((next = buf.indexOf('\n')) >= 0) {
    const v = JSON.parse(buf.slice(0, next));
    buf = buf.slice(next + 1);
    if (v.designReady) {
      assert.equal(numEntries, 0);
      designCount = count;
      designTime = performance.now() - began;
    } else if (v.key) {
      count++;
      if (v.key.startsWith('entry/')) numEntries++;
    } else if (v.done) complete = true;
  }
}
assert.equal(numEntries, 5000);
assert(complete);
assert(designCount >= 50);
console.log(
  '50 páginas y 5000 entradas. Diseño recibido ' +
    Math.round(designTime) +
    ' ms. Descarga completa ' +
    Math.round(performance.now() - began) +
    ' ms. ' +
    count +
    ' recursos.',
);
const timings = [];
for (let round = 0; round < 8; round++)
  await Promise.all(
    users.map(async (u, i) => {
      const toEdit = edit('entry/posts/new-' + round + '-' + i, 0, {
        id: 'new-' + round + '-' + i,
        slug: 'prueba-' + round + '-' + i,
        values: {},
      });
      const start = performance.now();
      await u.json(path + '/sync', { method: 'POST', data: { id: randomUUID(), edits: [toEdit] } });
      timings.push(performance.now() - start);
    }),
  );
timings.sort((a, b) => a - b);
console.log(
  'Tres colaboradores. ' +
    timings.length +
    ' guardados disjuntos confirmados. p95 API local ' +
    Math.round(timings[Math.ceil(0.95 * timings.length) - 1]) +
    ' ms.',
);
