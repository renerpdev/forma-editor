import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { VercelApi, deploymentResult, vercelHost } from '../cloud/vercelApi.ts';

const link = { accountId: 'team-a', teamId: 'team-a', projectId: 'project-a', projectName: 'estudio', domain: 'estudio.vercel.app' };
const json = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

test('rejects a provider redirect without forwarding the service token', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.origin, 'https://api.vercel.com');
    assert.equal(init.redirect, 'manual');
    return Response.redirect('https://redirect.example.test/', 307);
  });
  await assert.rejects(new VercelApi('test-only').project(link.projectId, link.teamId),
    error => error.status === 502);
  assert.equal(fetch.mock.callCount(), 1);
});

test('limita los dominios al proyecto y pagina los resultados de Vercel', async t => {
  const api = new VercelApi('test-only');
  const pages = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.origin, 'https://api.vercel.com');
    assert.equal(url.pathname, '/v9/projects/project-a/domains');
    assert.equal(url.searchParams.get('teamId'), link.teamId);
    assert.equal(url.searchParams.has('target'), false);
    assert.equal(url.searchParams.has('production'), false);
    assert.equal(init.headers.get('Authorization'), 'Bearer test-only');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'manual');
    const cursor = url.searchParams.get('until');
    pages.push(cursor);
    const valid = { name: link.domain, projectId: link.projectId, verified: true };
    return cursor ? json({ domains: [{ ...valid, name: 'otro.vercel.app' }], pagination: { next: null } }) :
      json({ domains: [valid, { ...valid, projectId: 'otro', name: 'ajeno.vercel.app' }, { ...valid, verified: false, name: 'sin-verificar.vercel.app' },
        { ...valid, gitBranch: 'dev', name: 'rama.vercel.app' }, { ...valid, redirect: 'example.org', name: 'redireccion.vercel.app' },
        { ...valid, name: 'dominio-propio.org' }, { ...valid, target: 'preview', name:'review.example.org' },
        { ...valid, customEnvironmentId:'env_custom',gitBranch:'staging',name:'custom.example.org' },
        { ...valid, target:'production',gitBranch:'staging',name:'inconsistent.example.org' },
        { ...valid, target:'development',name:'dev.example.org' }], pagination: { next: 10 } });
  });
  assert.deepEqual(await api.domains(link.projectId, link.teamId), {
    production:['dominio-propio.org',link.domain,'otro.vercel.app'],
    preview:['rama.vercel.app','review.example.org'],
  });
  assert.deepEqual(pages, [null, '10']);
  assert.equal(vercelHost('mi.vercel.app.example.org'), '');
  assert(!JSON.stringify(api).includes('test-only'));
  assert.throws(() => new VercelApi('test-only\nsegundo'), error => !error.message.includes('test-only'));
});

test('filters immutable URLs and provider-generated scope aliases while preserving explicitly configured preview branches',async t=>{
  const api=new VercelApi('test-only');
  const generated='estudio-scope.vercel.app', immutable='estudio-random-scope.vercel.app',
    manual='estudio-manual.vercel.app', branch='estudio-review.vercel.app';
  const project={id:link.projectId,name:'estudio',accountId:link.teamId,latestDeployments:[
    {id:'dpl_previous',url:immutable,automaticAliases:[generated,manual,branch],userAliases:[manual]},
  ]};
  t.mock.method(globalThis,'fetch',async()=>json({domains:[generated,immutable,manual,branch].map(name=>({
    name,verified:true,projectId:link.projectId,gitBranch:name===branch?'review':null,
  }))}));
  assert.deepEqual(await api.domains(link.projectId,link.teamId,project),{production:[manual],preview:[branch]});
});

test('publica los archivos estáticos en el proyecto explícito y reserva production para esa elección', async t => {
  const api = new VercelApi('test-only');
  const zip = new JSZip();
  const bytes = Uint8Array.from([0, 1, 2, 254, 255]);
  zip.file('index.html', '<h1>Portada</h1>');
  zip.file('assets/foto.png', bytes);
  zip.file('assets/copia.png', bytes);
  zip.file('vercel.json', '{"framework":null}');
  const sent = new Map();
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.origin, 'https://api.vercel.com');
    assert.equal(url.searchParams.get('teamId'), link.teamId);
    assert.equal(init.method, 'POST');
    if (url.pathname === '/v2/files') {
      const content = Buffer.from(init.body);
      const sha = createHash('sha1').update(content).digest('hex');
      assert.equal(init.headers.get('x-vercel-digest'), sha);
      assert(!sent.has(sha));
      sent.set(sha, content);
      return new Response(null, { status: 200 });
    }
    assert.equal(url.pathname, '/v13/deployments');
    requests.push(JSON.parse(init.body));
    return json({ id: 'dpl-test', readyState: 'QUEUED' });
  });
  const files = await api.upload(zip, link.teamId);
  assert.equal(sent.size, 2);
  assert.deepEqual(files.map(f => f.file), ['public/assets/copia.png', 'public/assets/foto.png', 'public/index.html']);
  assert.deepEqual(sent.get(files[0].sha), Buffer.from(bytes));
  await api.deploy(link, link.projectName, files, 'preview', 'primera');
  await api.deploy(link, link.projectName, files, 'production', 'segunda');
  assert.equal(Object.hasOwn(requests[0], 'target'), false);
  assert.equal(requests[1].target, 'production');
  for (const body of requests) {
    assert.equal(body.autoAssignCustomDomains,false);
    assert.equal(Object.hasOwn(body,'gitSource'),false);
    assert.equal(body.project, link.projectId);
    assert.equal(body.projectSettings.outputDirectory, 'public');
    assert.deepEqual(body.files, files);
  }
  const stage = { ...link, domain:'stage.studio.example' };
  await api.deploy(stage, link.projectName, files, 'preview', 'indexable-staging', true);
  const config = requests[2].files.find(file => file.file === 'vercel.json');
  assert.deepEqual(JSON.parse(config.data).headers, [{ source:'/(.*)', has:[{type:'host',value:stage.domain}],
    headers:[{key:'X-Robots-Tag',value:'index, follow'}] }]);
  await api.deploy(link, link.projectName, files, 'production', 'production', true);
  assert.deepEqual(requests[3].files, files);
});

test('rechaza una producción si el dominio guardado dejó de pertenecer al proyecto', async t => {
  const api = new VercelApi('test-only');
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.method, undefined);
    return url.pathname.endsWith('/domains') ? json({ domains: [], pagination: { next: null } }) :
      json({ id: link.projectId, name: 'estudio', accountId: link.teamId });
  });
  await assert.rejects(api.validate(link, true), /dominio/);
  assert.equal((await api.validate(link, false)).id, link.projectId);
});

const savedPreview = { requestId: 'primer-intento', startedAt: 1700000000000, state: 'unknown' };
const firstDeployment = { id: 'dpl_primero', projectId: link.projectId, ownerId: link.teamId, target: 'production',
  readyState: 'READY', meta: { formaPublishId: savedPreview.requestId }, url: 'estudio-version.vercel.app',
  alias: [link.domain], aliasAssigned: true };

test('recovers a received request by identity and rejects an unexpected production target', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.method ?? 'GET', 'GET');
    assert.equal(url.searchParams.get('teamId'), link.teamId);
    calls.push(url.pathname);
    if (url.pathname === '/v7/deployments') {
      assert.equal(url.searchParams.get('projectId'), link.projectId);
      return json({ deployments: [
        { uid: 'dpl_ajeno', projectId: 'otro', meta: firstDeployment.meta },
        { uid: 'dpl_otro_intento', projectId: link.projectId, meta: { formaPublishId: 'otro' } },
        { uid: firstDeployment.id, meta: firstDeployment.meta, projectId: link.projectId },
      ] });
    }
    return json(firstDeployment);
  });
  const api = new VercelApi('test-only');
  const id = await api.findRequestId(link, savedPreview.requestId, savedPreview.startedAt);
  const result = deploymentResult({ ...savedPreview, id }, await api.deployment(id, link.teamId), link, 'preview');
  assert.deepEqual(calls, ['/v7/deployments', '/v13/deployments/dpl_primero']);
  assert.equal(result.run.state, 'failed');
  assert.equal(result.run.host, undefined);
  assert.equal(result.assignedProduction, undefined);
  const building = deploymentResult(savedPreview, { ...firstDeployment, readyState: 'BUILDING' }, link, 'preview');
  assert.equal(building.run.state, 'failed');
});

test('acepta las respuestas de Preview y rechaza otros proyectos, cuentas, entornos e intentos', () => {
  for (const target of [null, 'preview']) {
    const result = deploymentResult(savedPreview, { ...firstDeployment, target }, link, 'preview');
    assert.equal(result.run.state, 'ready');
    assert.equal(result.run.host, undefined);
    assert.equal(result.assignedProduction, undefined);
  }
  for (const invalid of [
    { target: undefined },
    { id: 'dpl_otro' }, { projectId: 'ajeno' }, { project: { id: 'ajeno' } }, { ownerId: 'ajeno' },
    { meta: { formaPublishId: 'otro-intento' } }, { customEnvironment: { id: 'env_pruebas' } }, { target: 'staging' },
  ]) {
    const result = deploymentResult({ ...savedPreview, id: firstDeployment.id }, { ...firstDeployment, ...invalid }, link, 'preview');
    assert.equal(result.run.state, 'failed');
    assert.equal(result.run.host, undefined);
    assert.equal(result.assignedProduction, undefined);
  }
  assert.equal(deploymentResult(savedPreview, { ...firstDeployment, target: null }, link, 'production').run.state, 'failed');
  assert.equal(deploymentResult(savedPreview, { ...firstDeployment, readyState: 'BLOCKED' }, link, 'production').run.state, 'failed');
  assert.equal(deploymentResult(savedPreview, {}, link, 'preview').run.state, 'unknown');
  const partial = deploymentResult(savedPreview, { id: firstDeployment.id, target: 'production', readyState: 'BUILDING' }, link, 'preview');
  assert.equal(partial.run.state, 'failed');
  assert.equal(partial.assignedProduction, undefined);
  const unverified = { ...firstDeployment, target: undefined, alias: [], aliasAssigned: false };
  assert.equal(deploymentResult({ ...savedPreview, id: firstDeployment.id }, unverified, link, 'production').run.state, 'failed');
});

test('distingue un proyecto vacío de una producción confirmada en Vercel, aunque se publicara fuera de Forma', async t => {
  const project = { id: link.projectId };
  let deployments = [];
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.method ?? 'GET', 'GET');
    assert.equal(url.pathname, '/v7/deployments');
    for (const [name, value] of Object.entries({ target: 'production', state: 'READY', limit: '1', teamId: link.teamId, projectId: project.id })) {
      assert.equal(url.searchParams.get(name), value);
    }
    requests++;
    return json({ deployments });
  });
  const api = new VercelApi('test-only');
  assert.equal(await api.hasReadyProduction({ ...project, targets: { production: firstDeployment } }, link.teamId), true);
  assert.equal(requests, 0);
  assert.equal(await api.hasReadyProduction(project, link.teamId), false);
  deployments = [{ uid: 'dpl_preview', projectId: project.id, target: null, state: 'READY' }];
  assert.equal(await api.hasReadyProduction(project, link.teamId), false);
  deployments = [{ uid: firstDeployment.id, projectId: project.id, target: 'production', state: 'READY' }];
  assert.equal(await api.hasReadyProduction(project, link.teamId), true);
});
