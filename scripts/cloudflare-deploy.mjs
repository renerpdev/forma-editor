import { randomBytes } from 'node:crypto';
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build, root, scriptError, validateIntegrationKey, wrangler, writeConfig, readConfig } from './cloudflare-cli.mjs';

const settings = new Set([
  'BETTER_AUTH_SECRET', 'VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'MAIL_FROM', 'RESEND_API_KEY', 'SITE_INTEGRATIONS_KEY',
  'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
  'FORMA_AI_MODEL', 'FORMA_AI_API_KEY', 'FORMA_AI_REASONING_EFFORT',
  'FORMA_AI_IMAGE_MODEL', 'FORMA_AI_IMAGE_API_KEY',
]);
const stagingDefaults = {
  FORMA_AI_MODEL: 'openai:gpt-6.2-sol', FORMA_AI_REASONING_EFFORT: 'medium',
  FORMA_AI_IMAGE_MODEL: 'openai:gpt-image-2.6-sunburst',
};
const publicSettings = new Set([...Object.keys(stagingDefaults), 'MAIL_FROM', 'VERCEL_TEAM_ID', 'GITHUB_CLIENT_ID', 'GOOGLE_CLIENT_ID']);

async function readPrivateObject(file) {
  const contents = await readFile(file, 'utf8');
  let value;
  try { value = JSON.parse(contents); } catch { throw new Error('El archivo privado contiene JSON no válido.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('El archivo privado debe contener un objeto JSON.');
  return value;
}

async function loadStagingKeys(folder, account, existing, supplied) {
  const missing = ['BETTER_AUTH_SECRET', 'SITE_INTEGRATIONS_KEY'].filter(key => !existing.has(key) && !supplied[key]);
  if (!missing.length) return;
  const file = join(folder, 'bootstrap-' + account + '.secrets.json');
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    await writeFile(file, JSON.stringify(Object.fromEntries(missing.map(key =>
      [key, randomBytes(32).toString(key === 'SITE_INTEGRATIONS_KEY' ? 'base64' : 'base64url')]))), { flag: 'wx', mode: 0o600 });
  } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const stored = await readPrivateObject(file);
  for (const key of missing) {
    if (!stored[key]) throw new Error('Falta ' + key + ' en el respaldo privado de staging. Suministra su valor original para recuperarlo.');
    supplied[key] = stored[key];
  }
}

async function activeBindings(cli, name) {
  const read = async args => JSON.parse((await cli(args, { capture: true })).stdout);
  const deployment = await read(['deployments','status','--name',name,'--json']);
  const active = deployment.versions?.filter(version => version.percentage > 0);
  if (!active?.length) throw new Error('No se pudo comprobar la versión activa de staging.');
  const versions = await Promise.all(active.map(version =>
    read(['versions','view',version.version_id,'--name',name,'--json'])));
  return versions.flatMap(version => {
    if (!Array.isArray(version.resources?.bindings)) throw new Error('No se pudieron comprobar los bindings de staging.');
    return version.resources.bindings.map(({ name, type }) => ({ name, type }));
  });
}

function publicOrigin(value, setting) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Configura ' + setting + ' con el origen HTTPS de Forma.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      ['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw new Error('Revisa ' + setting + '. Debe ser un origen HTTPS público.');
  return url.origin;
}

async function deploy() {
  const flags = process.argv.slice(2);
  const staging = flags.includes('--staging'), bootstrap = flags.includes('--bootstrap');
  if (flags.some(flag => !['--staging','--bootstrap'].includes(flag)) || (bootstrap && !staging)) throw new Error('Opción de despliegue no válida.');
  const folder = join(root, '.wrangler', staging ? 'forma-staging' : 'forma-production');
  const temporary = await mkdtemp(join(tmpdir(), 'forma-release-'));
  try {
    const identity = await wrangler(['whoami', '--json'], { capture: true, allowFailure: true });
    if (identity.code !== 0) throw new Error('Autentica Wrangler con npx wrangler login o con un token en el entorno de despliegue.');
    const who = JSON.parse(identity.stdout);
    const account = process.env.CLOUDFLARE_ACCOUNT_ID || (who.accounts?.length === 1 && who.accounts[0].id);
    if (!account || !/^[0-9a-f]{32}$/i.test(account)) throw new Error('Selecciona la cuenta mediante CLOUDFLARE_ACCOUNT_ID.');
    const source = await readConfig();
    const name = staging ? source.name + '-staging' : process.env.FORMA_WORKER_NAME || source.name;
    const dbName = staging ? source.d1_databases[0].database_name + '-staging' : process.env.FORMA_D1_NAME || source.d1_databases[0].database_name;
    const bucket = staging ? source.r2_buckets[0].bucket_name + '-staging' : process.env.FORMA_R2_NAME || source.r2_buckets[0].bucket_name;
    let previous;
    if (staging) {
      try { previous = JSON.parse(await readFile(join(folder,'wrangler.json'),'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (previous && (previous.account_id !== account || previous.name !== name)) throw new Error('La configuración local de staging pertenece a otra cuenta o Worker.');
    }
    const targetOrigin = staging ? process.env.FORMA_STAGING_ORIGIN || previous?.vars?.APP_ORIGIN : process.env.FORMA_APP_ORIGIN;
    if (staging && !targetOrigin) throw new Error('Indica FORMA_STAGING_ORIGIN para el primer despliegue desde este equipo.');
    const origin = publicOrigin(targetOrigin, staging ? 'FORMA_STAGING_ORIGIN' : 'FORMA_APP_ORIGIN');
    const hostname = new URL(origin).hostname;
    if (staging && hostname.endsWith('.workers.dev') && !hostname.startsWith(name + '.'))
      throw new Error('El origen workers.dev debe corresponder al Worker ' + name + '.');
    const env = { CLOUDFLARE_ACCOUNT_ID: account };
    const cli = (args, options = {}) => wrangler(args, { ...options, env });

    const remote = await cli(['secret','list','--name',name,'--format','json'], { capture: true, allowFailure: true });
    const missingWorker = /\b10007\b|worker.*(?:does not exist|not found)|no such worker/i.test(remote.stdout + remote.stderr);
    if (remote.code !== 0 && !missingWorker) throw new Error('Wrangler no pudo verificar los secretos del Worker. Revisa la cuenta y sus permisos.');
    const existing = new Set((remote.code === 0 ? JSON.parse(remote.stdout) : []).map(s => s.name));
    const bindings = staging && !missingWorker ? await activeBindings(cli, name) : [];
    const suppliedPath = staging ? process.env.FORMA_STAGING_SECRETS_FILE : process.env.FORMA_SECRETS_FILE;
    const supplied = suppliedPath ? await readPrivateObject(resolve(suppliedPath)) : {};
    // Older secret files can continue to supply the other bindings during migration.
    delete supplied.VERCEL_ENCRYPTION_KEY;
    const environmentKeys = staging ? publicSettings : ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'SITE_INTEGRATIONS_KEY', 'FORMA_AI_MODEL', 'FORMA_AI_API_KEY', 'FORMA_AI_REASONING_EFFORT',
      'FORMA_AI_IMAGE_MODEL', 'FORMA_AI_IMAGE_API_KEY'];
    for (const key of environmentKeys) {
      if (process.env[key]) supplied[key] ??= process.env[key];
    }
    if (staging) await loadStagingKeys(folder, account, existing, supplied);
    const additions = {};
    const variables = staging ? { ...stagingDefaults } : {};
    // --keep-vars preserves the operator's dashboard choices on subsequent releases.
    for (const {name: key} of bindings) delete variables[key];
    for (const [key,value] of Object.entries(supplied)) {
      if (!settings.has(key) || typeof value !== 'string' || !value.trim()) throw new Error('El archivo privado contiene un campo o valor no válido.');
      if (existing.has(key)) continue;
      if (staging && publicSettings.has(key)) variables[key] = value;
      else additions[key] = value;
    }
    if (!existing.has('BETTER_AUTH_SECRET') && !additions.BETTER_AUTH_SECRET)
      throw new Error('Falta el secreto del Worker BETTER_AUTH_SECRET.');
    if (additions.BETTER_AUTH_SECRET && additions.BETTER_AUTH_SECRET.length < 32) throw new Error('BETTER_AUTH_SECRET requiere al menos 32 caracteres aleatorios.');
    if (additions.SITE_INTEGRATIONS_KEY) additions.SITE_INTEGRATIONS_KEY = validateIntegrationKey(additions.SITE_INTEGRATIONS_KEY);
    let secretFile;
    if (Object.keys(additions).length) {
      secretFile = join(temporary, 'secrets.json');
      await writeFile(secretFile, JSON.stringify(additions), { mode: 0o600 });
    }
    await build();
    const list = async () => JSON.parse((await cli(['d1','list','--json'], { capture: true })).stdout);
    let db = (await list()).find(item => item.name === dbName);
    if (!db) {
      await cli(['d1','create',dbName,'--location','enam','--update-config=false']);
      db = (await list()).find(item => item.name === dbName);
    }
    if (!db?.uuid) throw new Error('Cloudflare no devolvió el identificador de D1.');
    const info = await cli(['r2','bucket','info',bucket,'--json'], { capture: true, allowFailure: true });
    let filesReady = true;
    if (info.code !== 0) {
      const reason = info.stderr + info.stdout;
      if (/\b10006\b|specified bucket does not exist/i.test(reason)) await cli(['r2','bucket','create',bucket,'--location','enam','--update-config=false']);
      else if (bootstrap && /\b10042\b/.test(reason) &&
        !bindings.some(binding => binding.name === 'FILES' || binding.type === 'r2_bucket')) filesReady = false;
      else throw new Error(/\b10042\b/.test(reason) ? 'Cloudflare requiere activar R2 en el dashboard. Vuelve a ejecutar el despliegue después de activarlo.' :
        'No se pudo verificar R2. Revisa los permisos de lectura y el estado de R2.');
    }
    const config = await writeConfig(folder, next => {
      next.name = name;
      next.account_id = account;
      next.vars = { ...next.vars, ...variables, APP_ORIGIN: origin, LOCAL_MAIL: '0' };
      if (staging) {
        next.workers_dev = true;
        next.preview_urls = false;
        next.vars.FORMS_PUBLIC_ORIGIN = origin;
        next.observability = { ...next.observability, traces: { enabled: true, head_sampling_rate: 0.1 } };
        next.assets.directory = join(folder,'assets');
      } else if (process.env.FORMS_PUBLIC_ORIGIN) next.vars.FORMS_PUBLIC_ORIGIN = publicOrigin(process.env.FORMS_PUBLIC_ORIGIN, 'FORMS_PUBLIC_ORIGIN');
      next.d1_databases[0].database_name = dbName;
      next.d1_databases[0].database_id = db.uuid;
      if (filesReady) next.r2_buckets[0].bucket_name = bucket;
      else {
        delete next.r2_buckets;
        next.main = join(root,'cloud/stagingBootstrap.ts');
        next.triggers = { crons: [] };
      }
      return next;
    });
    if (staging) {
      const assets = join(folder,'assets');
      await rm(assets, { recursive: true, force: true });
      await cp(join(root,'dist'), assets, { recursive: true });
      await appendFile(join(assets,'_headers'), '\n/*\n  X-Robots-Tag: noindex, nofollow\n');
      await cli(['deploy','--config',config,'--dry-run','--outdir',join(temporary,'dry-run')]);
    }
    await cli(['d1','migrations','apply','DB','--remote','--config',config,'--force']);
    await cli(['deploy','--config',config,'--keep-vars',...(secretFile ? ['--secrets-file', secretFile] : [])]);
    console.log('Despliegue enviado a Cloudflare. Abre ' + origin + '/login.');
    if (!filesReady) console.log('Staging inicial con D1. R2 y las tareas programadas se habilitan al repetir npm run deploy:staging tras la activación de R2.');
  } finally { await rm(temporary, { recursive: true, force: true }); }
}
deploy().catch(scriptError);
