import {parse} from 'jsonc-parser';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const root = fileURLToPath(new URL('..', import.meta.url));
const cli = resolve(root, 'node_modules/wrangler/bin/wrangler.js');

export function validateIntegrationKey(value) {
  const encoded = value.trim();
  if (!/^[A-Za-z0-9+/]{43}=?$/.test(encoded) || Buffer.from(encoded,'base64').toString('base64') !== encoded.padEnd(44,'='))
    throw new Error('SITE_INTEGRATIONS_KEY debe contener 32 bytes aleatorios codificados en base64.');
  return encoded;
}

export async function readConfig() {
  const errors=[];
  const data=parse(await readFile(resolve(root, 'wrangler.jsonc'), 'utf8'),errors,{allowTrailingComma:true});
  if(errors.length||!data)throw Error('Revisa la sintaxis de wrangler.jsonc.');
  return data;
}
export async function writeConfig(directory, customize) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const source = await readConfig();
  delete source.$schema;
  source.main = resolve(root, source.main);
  source.assets.directory = resolve(root, source.assets.directory);
  for (const db of source.d1_databases) db.migrations_dir = resolve(root, db.migrations_dir);
  const config = resolve(directory, 'wrangler.json');
  await writeFile(config, JSON.stringify(customize(source), null, 2), { mode: 0o600 });
  return config;
}

export async function wrangler(args, { capture = false, allowFailure = false, env = {} } = {}) {
  return run(process.execPath, [cli, ...args], { capture, allowFailure, env });
}

export async function build() {
  // npm supplies its CLI path on Windows as well as POSIX systems.
  if (process.env.npm_execpath) return run(process.execPath, [process.env.npm_execpath, 'run', 'build']);
  const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return run(cmd, ['run', 'build']);
}

function run(command, args, { capture = false, allowFailure = false, env = {} } = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['inherit', 'inherit', 'inherit'],
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1', ...env },
    });
    let stdout = '', stderr = '';
    if (capture) {
      child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    }
    const stop = signal => { if (!child.killed) child.kill(signal); };
    const int = () => stop('SIGINT'), term = () => stop('SIGTERM');
    process.on('SIGINT', int).on('SIGTERM', term);
    const cleanup = () => { process.off('SIGINT', int).off('SIGTERM', term); };
    child.once('error', error => { cleanup(); reject(error); });
    child.once('exit', (code, signal) => {
      cleanup();
      if ((code !== 0 || signal) && !allowFailure) {
        if (capture && stderr) process.stderr.write(stderr);
        reject(new Error(`Terminó con ${signal || 'código ' + code} el comando ${args[0] === cli ? 'wrangler ' + args.slice(1, 3).join(' ') : command}.`));
      } else resolveRun({ code, stdout, stderr });
    });
  });
}

export function scriptError(error) {
  console.error(error.message || 'No se pudo completar el comando.');
  process.exitCode = 1;
}
