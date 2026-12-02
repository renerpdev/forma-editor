import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Invoke only against a local, disposable smoke workspace. No real email is delivered.
const base = new URL(
  process.env.FORMA_SMOKE_ORIGIN || 'http://localhost:' + (process.env.FORMA_PORT || 8787),
);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
  !['http:', 'https:'].includes(base.protocol) ||
  base.username ||
  base.password ||
  base.pathname !== '/'
)
  throw new Error('El smoke solo admite un origen local de loopback.');
export const origin = base.origin;
export const runId = randomUUID();

// Automated fixture sites must not provision projects on an operator's provider account.
export async function requireLocalSmoke(target = origin) {
  const response = await fetch(new URL('/api/session', target), { redirect: 'error' });
  if (!response.ok || (await response.json()).localSmokeReady !== true)
    throw new Error('Ejecuta el smoke en una instancia local de Forma sin VERCEL_TOKEN.');
}

export class Browser {
  cookies = new Map();
  id = '';
  async request(path, { method = 'GET', data, raw, headers = {}, status = 200 } = {}) {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    const requestHeaders = new Headers({ Origin: origin, ...headers });
    if (this.id) requestHeaders.set('X-Forma-User', this.id);
    if (this.cookies.size)
      requestHeaders.set('Cookie', [...this.cookies].map(([k, v]) => k + '=' + v).join('; '));
    if (data !== undefined) requestHeaders.set('Content-Type', 'application/json');
    const response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: raw || (data === undefined ? undefined : JSON.stringify(data)),
      redirect: 'manual',
      signal: AbortSignal.timeout(30000),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const field = cookie.split(';')[0],
        edge = field.indexOf('=');
      this.cookies.set(field.slice(0, edge), field.slice(edge + 1));
    }
    const expected = Array.isArray(status) ? status : [status];
    if (!expected.includes(response.status)) {
      // Avoid dumping verification tokens, cookies and signed invitation URLs on a failed assertion.
      let message = '';
      if (response.headers.get('content-type')?.includes('json')) {
        const error = await response.json().catch(() => ({}));
        message = String(error.message || error.error?.message || '').slice(0, 180);
      }
      throw new Error(
        method +
          ' ' +
          url.pathname.replace(/(reset-password\/).+/, '$1…') +
          ' devolvió ' +
          response.status +
          ' (se esperaba ' +
          expected.join('/') +
          '). ' +
          message,
      );
    }
    return response;
  }
  async json(path, options) {
    return (await this.request(path, options)).json();
  }
  async mailbox(email, subject) {
    const response = await this.json('/api/local/mail?email=' + encodeURIComponent(email));
    const message = (Array.isArray(response) ? response : response.messages).find((m) =>
      m.subject.includes(subject),
    );
    assert(message, 'Falta el correo local de ' + subject);
    const url = new URL(message.url);
    assert.equal(url.origin, origin);
    return url;
  }
}

export async function register(browser, email, password) {
  await requireLocalSmoke();
  await browser.request('/api/auth/sign-up/email', {
    method: 'POST',
    data: { email, password, name: 'Smoke Forma', callbackURL: origin + '/' },
  });
  const verification = await browser.mailbox(email, 'Verificar');
  await browser.request(verification, { status: [200, 302, 303] });
  const session = await browser.json('/api/auth/get-session');
  assert(session?.user?.emailVerified);
  assert.equal(session.session.token, undefined);
  const consumed = await browser.request(verification, { status: 303 });
  assert.equal(new URL(consumed.headers.get('location')).searchParams.get('verification'), 'expired');
  browser.id = session.user.id;
  return session.user.id;
}
export const edit = (key, base, value) => ({
  key,
  base,
  value: value === null ? null : JSON.stringify(value),
});
// Keep every page of an inspection on the same server revision.
export async function readSiteSnapshotRows(actor, site) {
  const rows = [], query = new URLSearchParams({ since: '0' });
  for (;;) {
    const batch = await actor.json('/api/sites/' + site + '/sync?' + query);
    rows.push(...batch.rows);
    if (!batch.after) return rows;
    query.set('until', String(batch.until));
    query.set('after', batch.after);
  }
}
