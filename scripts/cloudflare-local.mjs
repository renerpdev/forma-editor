import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { build, root, scriptError, validateIntegrationKey, wrangler, writeConfig } from './cloudflare-cli.mjs';

const folder = join(root, '.wrangler', 'forma-local');
const localKeyFile = join(folder, 'keys.json');
const integrationKeyFile = join(folder, 'integrations.key');
const persist = join(folder, 'storage');
const port = Number(process.env.FORMA_PORT || 8787);
const origin = 'http://localhost:' + port;

async function local() {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Revisa FORMA_PORT.');
  const prepare = process.argv.slice(2).includes('--prepare');
  await mkdir(folder, { recursive: true, mode: 0o700 });
  // Keep existing sessions valid across local restarts.
  try {
    await writeFile(localKeyFile, JSON.stringify({
      BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
    }), { flag: 'wx', mode: 0o600 });
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const stored = await readFile(localKeyFile, 'utf8');
  let keys;
  try { keys = JSON.parse(stored); }
  catch { throw new Error('El archivo privado de claves locales está dañado. Restaura su copia guardada.'); }
  let configured = {};
  try { configured = parseEnv(await readFile(join(root, '.dev.vars.local'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const bindings = { BETTER_AUTH_SECRET: keys.BETTER_AUTH_SECRET };
  for (const key of ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'VERCEL_TOKEN', 'VERCEL_TEAM_ID',
    'SITE_INTEGRATIONS_KEY', 'FORMS_PUBLIC_ORIGIN', 'FORMA_AI_MODEL', 'FORMA_AI_API_KEY', 'FORMA_AI_REASONING_EFFORT',
    'FORMA_AI_IMAGE_MODEL', 'FORMA_AI_IMAGE_API_KEY']) {
    const value = configured[key] ?? process.env[key];
    if (value) bindings[key] = value;
  }
  if (!bindings.SITE_INTEGRATIONS_KEY) {
    try {
      await writeFile(integrationKeyFile, randomBytes(32).toString('base64'), {flag:'wx',mode:0o600});
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
    bindings.SITE_INTEGRATIONS_KEY = (await readFile(integrationKeyFile, 'utf8')).trim();
  }
  bindings.SITE_INTEGRATIONS_KEY = validateIntegrationKey(bindings.SITE_INTEGRATIONS_KEY);
  await writeFile(join(folder, '.dev.vars'), Object.entries({ ...bindings, APP_ORIGIN: origin, LOCAL_MAIL: '1' })
    .map(([key, value]) => key + '=' + JSON.stringify(value)).join('\n') + '\n', { mode: 0o600 });
  const config = await writeConfig(folder, source => {
    delete source.placement; // local workerd runs on this computer
    return source;
  });
  await build();
  await wrangler(['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', persist, '--config', config, '--force']);
  if (!prepare) {
    console.log('Abrir ' + origin + '/login. El buzón de desarrollo funciona en este mismo origen.');
    // Wrangler dev does not dispatch cron events on its own.
    const timer = setInterval(() => {
      void fetch(origin + '/cdn-cgi/local/scheduled?cron=local-maintenance', { signal: AbortSignal.timeout(110_000) })
        .then(async response => {
          await response.body?.cancel();
          if (!response.ok) throw new Error();
        }).catch(() => console.warn('No se pudo completar el mantenimiento local. Se reintentará en el siguiente ciclo.'));
    }, 120_000);
    timer.unref();
    try {
      await wrangler(['dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', persist, '--config', config, '--log-level', 'warn']);
    } finally { clearInterval(timer); }
  }
}
local().catch(scriptError);
