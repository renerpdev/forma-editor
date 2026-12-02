import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { root, scriptError } from './cloudflare-cli.mjs';

// File writes are opt-in and scoped to the site named in the QA fixture.
async function smoke() {
  const flags = process.argv.slice(2);
  if (
    flags.some((flag) => !['--public', '--files'].includes(flag)) ||
    (flags.includes('--files') && flags.includes('--public'))
  ) {
    throw new Error('Elige --public, --files o el smoke autenticado predeterminado.');
  }
  const directory = join(root, '.wrangler', 'forma-staging');
  const config = !process.env.FORMA_STAGING_ORIGIN &&
    JSON.parse(await readFile(join(directory, 'wrangler.json'), 'utf8'));
  if (config && config.name !== 'forma-editor-staging') throw new Error('La configuración no corresponde a staging.');
  const url = new URL(process.env.FORMA_STAGING_ORIGIN || config.vars.APP_ORIGIN);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Se necesita el origen HTTPS de staging.');
  }
  const origin = url.origin;
  const cookies = new Map();
  async function request(path, method = 'GET', data, status = 200) {
    const endpoint = new URL(path, origin);
    assert.equal(endpoint.origin, origin);
    const headers = new Headers({ Origin: origin });
    if (cookies.size) headers.set('Cookie', [...cookies].map(([k, v]) => k + '=' + v).join('; '));
    const image = Buffer.isBuffer(data);
    if (data) headers.set('Content-Type', image ? 'image/webp' : 'application/json');
    const response = await fetch(endpoint, {
      method,
      headers,
      body: image ? data : data ? JSON.stringify(data) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(45000),
    });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0], sep = pair.indexOf('=');
      if (sep > 0) cookies.set(pair.slice(0, sep), pair.slice(sep + 1));
    }
    assert.ok(
      (Array.isArray(status) ? status : [status]).includes(response.status),
      method + ' ' + endpoint.pathname + ' devolvió ' + response.status +
        ' (CF-Ray ' + (response.headers.get('cf-ray') || 'desconocido') + ')',
    );
    return response;
  }
  const login = await request('/login'), html = await login.text();
  assert.match(html, /id="root"/);
  assert.match(login.headers.get('x-robots-tag') || '', /noindex/);
  const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(script, 'No se encontró el bundle de la aplicación.');
  await (await request(script)).body?.cancel();
  const anonymous = await (await request('/api/session')).json();
  assert.equal(anonymous.user, null);
  assert.equal(anonymous.localSmokeReady, undefined);
  await (await request('/api/workspaces', 'GET', undefined, 401)).body?.cancel();
  await (await request('/api/local/mail', 'GET', undefined, 404)).body?.cancel();
  console.log('OK · Interfaz, bundle, sesión anónima, permisos y buzón local cerrado.');
  if (flags.includes('--public')) return;
  const file = process.env.FORMA_STAGING_SMOKE_FILE || join(directory, 'smoke-credentials.json');
  const contents = await readFile(resolve(file), 'utf8');
  let fixture;
  try {
    fixture = JSON.parse(contents);
  } catch {
    throw new Error('El archivo privado de la cuenta de QA contiene JSON no válido.');
  }
  if (!fixture || typeof fixture !== 'object') throw new Error('El archivo de QA debe contener una cuenta.');
  if (fixture.origin !== origin || !fixture.email || !fixture.password) {
    throw new Error('La cuenta de QA no corresponde al origen de staging.');
  }
  if (flags.includes('--files') && !fixture.siteId) throw new Error('Indica el siteId del sitio de QA para probar R2.');
  await (await request('/api/auth/sign-in/email', 'POST', { email: fixture.email, password: fixture.password })).body
    ?.cancel();
  try {
    const { user } = await (await request('/api/session')).json();
    assert.ok(user?.emailVerified && user.email === fixture.email);
    const spaces = await (await request('/api/workspaces')).json();
    assert.ok(spaces.workspaces.some((space) => space.id === user.id));
    console.log('OK · Login, cookie de sesión y espacio personal en D1.');
    if (fixture.siteId) {
      assert.match(fixture.siteId, /^[\w-]{1,100}$/);
      const site = '/api/sites/' + fixture.siteId;
      const snapshot = await (await request(site + '/sync?since=0&stream=1')).text();
      const rows = snapshot.trim().split('\n').map((line) => JSON.parse(line));
      assert.ok(
        rows.some((row) => row.key === 'page/home' && row.value) && rows.at(-1)?.done,
        'Falta el diseño del sitio de QA.',
      );
      if (fixture.cmsKey) {
        assert.ok(rows.some((row) => row.key === fixture.cmsKey && row.value), 'Falta el registro CMS de QA.');
      }
      console.log('OK · Diseño y contenido del sitio de QA sincronizados.');
      let sha = fixture.assetSha;
      if (flags.includes('--files')) {
        const photo = await readFile(join(root, 'public/media/plantillas/vista-bravio.webp'));
        sha = createHash('sha256').update(photo).digest('hex');
        assert.equal((await (await request(site + '/assets/' + sha, 'PUT', photo)).json()).sha, sha);
      }
      if (sha) {
        assert.match(sha, /^[a-f0-9]{64}$/);
        const file = await request(site + '/assets/' + sha);
        assert.equal(
          createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex'),
          sha,
        );
        console.log('OK · Bytes del recurso privado en R2.');
      }
      if (flags.includes('--files')) {
        const revision = rows[0].until;
        assert(Number.isSafeInteger(revision));
        const created =
          await (await request(site + '/backups', 'POST', { requestId: 'staging-smoke-' + revision }, [200, 201]))
            .json();
        const preview = await (await request(site + '/backups/' + encodeURIComponent(created.backup.id) + '/preview'))
          .json();
        assert(preview.snapshot?.data?.pages?.length, 'El respaldo debe contener el diseño de QA.');
        console.log('OK · Respaldo manual recuperado desde R2.');
      }
    }
    console.log(
      'Configuración de IA: texto ' + (user.aiAvailable ? 'configurado' : 'pendiente') +
        ', imágenes ' + (user.aiImagesAvailable ? 'configuradas' : 'pendientes') + '.',
    );
  } finally {
    await (await request('/api/auth/sign-out', 'POST', {})).body?.cancel();
  }
  assert.equal((await (await request('/api/session')).json()).user, null);
  console.log('OK · Cierre de sesión.');
}
smoke().catch(scriptError);
