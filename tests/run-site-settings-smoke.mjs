import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unstable_dev } from 'wrangler';
import { build, root, wrangler, writeConfig } from '../scripts/cloudflare-cli.mjs';

// Provision disposable D1, R2 and mail regardless of the operator's local Vercel or Resend credentials.
const suites = { integrations:['site-integrations-ui.mjs'], fonts:['site-fonts-ui.mjs','site-font-editor-ui.mjs'],
  forms:['site-form-visitor-ui.mjs'], publication:['publish-menu-ui.mjs'], cms:['cms-workspace-ui.mjs'], inspector:['inspector-bindings-ui.mjs'],
  canvas:['canvas-settings-ui.mjs'], flex:['flex-layout-ui.mjs'], grid:['grid-layout-ui.mjs'], 'style-support':['style-capabilities-ui.mjs'],
  'property-support':['inspector-property-support-ui.mjs'], components:['component-workspace-ui.mjs'],
  'editor-menu':['editor-menu-ui.mjs'], roles:['site-role-surfaces-ui.mjs'], ai:['ai-generation-ui.mjs'],
  assistant:['assistant-ui.mjs','ai-design-ui.mjs'], 'assistant-guide':['assistant-ui.mjs'], templates:['site-templates-ui.mjs'], motion:['motion-ui.mjs'],
  'settings-loading':['settings-loading-ui.mjs'] };
const suite = process.argv[2] ?? 'integrations';
if (!Object.hasOwn(suites,suite)) throw new Error('Unknown site settings smoke suite.');
const folder = await mkdtemp(join(tmpdir(), 'forma-'+suite+'-smoke-'));
let worker;
try {
  await build();
  const listener = createServer();
  listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const origin = 'http://localhost:' + port, persist = join(folder, 'storage');
  const mockAi = suite === 'ai' || suite === 'assistant';
  const main = mockAi ? join(root,'tests/fixtures/ai-worker.ts') : join(root,'cloud/worker.ts');
  const config = await writeConfig(folder, source => {
    source.name = 'forma-'+suite+'-smoke';
    source.main = main;
    source.d1_databases[0].database_name = source.name;
    source.r2_buckets[0].bucket_name = source.name;
    if (mockAi) source.images = { binding: 'FIXTURE_IMAGES', remote: false };
    delete source.placement; delete source.triggers;
    return source;
  });
  await writeFile(join(folder, '.dev.vars'), [
    'APP_ORIGIN='+origin, 'LOCAL_MAIL=1', 'VERCEL_TOKEN=', 'RESEND_API_KEY=', 'FORMS_PUBLIC_ORIGIN=https://forms.forma.test',
    'BETTER_AUTH_SECRET='+randomBytes(32).toString('hex'), 'SITE_INTEGRATIONS_KEY='+randomBytes(32).toString('base64'),
    'FORMA_AI_API_KEY='+(mockAi ? 'forma-smoke-provider-key' : ''), 'FORMA_AI_MODEL=openai:gpt-6.2-sol',
    'FORMA_AI_IMAGE_API_KEY=', 'FORMA_AI_IMAGE_MODEL=openai:gpt-image-2.6-sunburst',
  ].join('\n')+'\n', {mode:0o600});
  await wrangler(['d1','migrations','apply','DB','--local','--config',config,'--persist-to',persist,'--force'], {capture:true});
  worker = await unstable_dev(main, {config,local:true,ip:'127.0.0.1',port,persistTo:persist,
    logLevel:'error',experimental:{disableExperimentalWarning:true,watch:false}});
  process.env.FORMA_SMOKE_ORIGIN = origin;
  const executable = process.env.FORMA_CHROME_PATH || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome',
  ].find(existsSync);
  if (executable) process.env.FORMA_CHROME_PATH = executable;
  for (const file of suites[suite]) {
    const { runSmoke } = await import('./'+file);
    if (runSmoke) await runSmoke({ config, persist });
  }
} finally {
  try { await worker?.stop(); } finally { await rm(folder,{recursive:true,force:true}); }
}
