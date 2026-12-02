import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const settings = origin + '/#/cuenta/ajustes';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const textbox = (scope, name) => scope.getByRole('textbox', { name, exact: true });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(check, message) {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (await check()) return; await pause(100); }
  assert.fail(message);
}

async function checkOpeningError(browser, shots) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    let unavailable = true;
    await page.route('**/api/session', route => unavailable
      ? route.fulfill({ status: 503, json: { message: 'Forma no pudo completar la operación.' } })
      : route.continue());
    await page.goto(origin);
    const main = page.getByRole('main');
    const retry = button(main, 'Reintentar');
    await retry.waitFor();
    for (const size of [{ width:1090, height:377 }, { width:320, height:700 }]) {
      await page.setViewportSize(size);
      const bounds = await main.evaluate(main => {
        const boxes = [...main.children].map(child => child.getBoundingClientRect());
        return {
          x: (Math.min(...boxes.map(b => b.left)) + Math.max(...boxes.map(b => b.right))) / 2,
          y: (Math.min(...boxes.map(b => b.top)) + Math.max(...boxes.map(b => b.bottom))) / 2,
        };
      });
      assert(Math.abs(bounds.x - size.width/2) < 2 && Math.abs(bounds.y - size.height/2) < 2,
        'The startup error group was outside the viewport center at ' + size.width);
      if (shots) await page.screenshot({ path:join(shots,'startup-'+size.width+'.png') });
    }
    unavailable = false;
    await retry.click();
    await button(page, 'Iniciar sesión').waitFor();
  } finally { await context.close(); }
}

async function checkEmailConfirmation(browser) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const email = 'confirmation-' + runId + '@example.test';
    await page.goto(origin + '/registro');
    await textbox(page, 'Nombre').fill('Cuenta de prueba');
    await textbox(page, 'Correo electrónico').fill(email);
    await page.getByLabel('Contraseña', { exact:true }).fill(randomBytes(24).toString('base64url'));
    await button(page.locator('form'), 'Crear cuenta').click();
    const confirmed = page.getByRole('heading', { name:'Verifica tu correo', exact:true });
    await confirmed.waitFor();
    assert.equal(await page.locator('form, .login-providers').count(), 0);
    assert(await confirmed.evaluate(heading => heading === document.activeElement));
    await new Browser().mailbox(email, 'Verificar');

    await button(page, 'Volver a iniciar sesión').click();
    await button(page, '¿Olvidaste tu contraseña?').click();
    await textbox(page, 'Correo electrónico').fill('unregistered-' + runId + '@example.test');
    await button(page, 'Enviar enlace').click();
    await page.getByRole('status').filter({ hasText:'Si existe una cuenta con ese correo' }).waitFor();
    assert.equal(await page.locator('form').count(), 0);
    await button(page, 'Volver a iniciar sesión').click();
    await button(page.locator('form'), 'Iniciar sesión').waitFor();
  } finally { await context.close(); }
}

async function invite(owner, guest, email, path, subject) {
  await owner.request(path + '/invites', { method:'POST', data:{ email, role:'reviewer' } });
  const link = await guest.mailbox(email, subject);
  await guest.request('/api/invitations/accept', { method:'POST', data:{ token: new URLSearchParams(link.hash.slice(1)).get('invitacion') } });
}

async function checkAccount(browser, shots) {
  const owner = new Browser(), guest = new Browser();
  const email = 'profile-'+runId+'@example.test', guestEmail = 'successor-'+runId+'@example.test';
  await register(owner, email, randomBytes(24).toString('base64url'));
  await register(guest, guestEmail, randomBytes(24).toString('base64url'));
  await owner.json('/api/workspaces');
  const space = name => owner.json('/api/workspaces', { method:'POST', status:201, data:{ name } });
  const keep = await space('Estudio compartido'), remove = await space('Archivo compartido');
  const makeSite = (id, workspaceId) => owner.request('/api/sites', { method:'POST',status:201,data:{ id,workspaceId,name:'Sitio de prueba' } });
  const sharedSite = randomUUID();
  await makeSite(randomUUID(), keep.id);
  await makeSite(sharedSite, remove.id);
  const home = {id:'home',name:'Inicio',path:'/',seoTitle:'',description:''};
  await owner.request('/api/sites/'+sharedSite+'/sync',{method:'POST',data:{id:randomUUID(),edits:[
    edit('settings',0,{name:'Sitio de prueba',domain:'',hosting:'static'}), edit('pages',0,[home.id]),
    edit('page/'+home.id,0,{id:home.id,name:home.name,frames:[{component:{type:'wrapper',formaPage:home,components:[]}}]}),
  ]}});
  await invite(owner, guest, guestEmail, '/api/workspaces/'+keep.id, keep.name);
  await invite(owner, guest, guestEmail, '/api/sites/'+sharedSite, 'Invitación a un sitio');
  const taken = 'reservado.'+runId.slice(0,8);
  await guest.json('/api/account/profile', { method:'PATCH',data:{firstName:'Nora',lastName:'Sosa',username:taken} });

  const context = await browser.newContext({ viewport:{width:1280,height:940}, locale:'es-UY', timezoneId:'America/Montevideo' });
  await context.addCookies([...owner.cookies].filter(([,v])=>v).map(([name,value]) => ({name,value,url:origin})));
  try {
    const page = await context.newPage(), peer = await context.newPage();
    const errors = [];
    for (const tab of [page, peer]) { tab.setDefaultTimeout(16000); tab.on('pageerror', e => errors.push(e.message)); }
    await peer.goto(origin+'/#/sitios');
    await button(peer,'Menú de cuenta').waitFor();
    await page.goto(origin+'/#/sitios');
    await button(page,'Menú de cuenta').click();
    await page.getByRole('menuitem',{name:'Ajustes de la cuenta',exact:true}).click();
    await page.waitForURL(settings);
    const name = textbox(page,'Nombre'), last = textbox(page,'Apellido'), username = textbox(page,'Nombre de usuario');
    const save = button(page,'Guardar'), file = page.getByLabel('Archivo de avatar',{exact:true});
    await name.and(page.locator('input:enabled')).waitFor();
    assert.equal(await name.inputValue(), 'Smoke Forma');
    assert(await save.isDisabled());
    await page.getByRole('heading',{name:'Métodos de acceso',exact:true}).waitFor();
    const summary = page.locator('.profile-details');
    const counts = await summary.locator('div').evaluateAll(rows => Object.fromEntries(rows.map(row => [row.querySelector('dt').textContent,row.querySelector('dd').textContent])));
    assert.deepEqual([counts['Espacios activos'],counts['Sitios activos'],counts['Sitios publicados'],counts['Sitios sin publicar']],['3','2','0','2']);
    assert.equal(counts['Correo electrónico'],email);
    await username.fill(taken);
    await save.click();
    await page.locator('form').getByRole('alert').waitFor();
    await name.fill('Ana'); await last.fill('Rivera');
    await username.fill('ANA.'+runId.slice(0,8));
    await button(page.getByRole('navigation'),'Sitios').click();
    await button(page.getByRole('dialog',{name:'Hay cambios sin guardar'}),'Seguir editando').click();
    const photo = await page.evaluate(() => {
      const canvas=document.createElement('canvas');canvas.width=540;canvas.height=360;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#384655';ctx.fillRect(0,0,540,360);
      ctx.fillStyle='#e1b36a';ctx.fillRect(150,90,210,160);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await file.setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
    await page.getByText('Avatar actualizado.',{exact:true}).waitFor();
    assert.equal(await name.inputValue(),'Ana');
    assert(await save.isEnabled());
    const picture = page.locator('.profile-avatar img');
    await waitFor(() => picture.evaluate(img => img.complete && img.naturalWidth===256 && img.naturalHeight===256),'Avatar was not resized and decoded.');
    await save.click();
    await page.getByText('Perfil guardado.',{exact:true}).waitFor();
    const persisted=await owner.json('/api/account/profile');
    assert.deepEqual([persisted.name,persisted.username],['Ana Rivera','ana.'+runId.slice(0,8)]);
    await button(peer,'Menú de cuenta').click();
    await peer.getByRole('menu',{name:'Cuenta'}).getByText('Ana Rivera',{exact:true}).waitFor();
    assert.equal(await button(peer,'Menú de cuenta').locator('img').getAttribute('src'),persisted.image);
    await peer.goto(origin+'/#/sitios/'+sharedSite+'/diseno');
    const toolbar=peer.locator('header.toolbar');
    const avatar=button(toolbar,'Menú de cuenta');
    await avatar.locator('img').evaluate(img => img.decode());
    assert.equal(await avatar.locator('img').getAttribute('src'),persisted.image);
    assert.equal((await toolbar.boundingBox()).height,43);
    assert.equal(await button(toolbar,'Recuperación del proyecto').count(),0);
    for (const width of [1280,320]) {
      await peer.setViewportSize({width,height:940});
      const target=await avatar.boundingBox(), photo=await avatar.locator('img').boundingBox();
      assert.deepEqual([target.width,target.height,photo.width,photo.height],[26,26,22,22]);
      assert.ok(target.x>=0 && target.x+target.width<=width);
    }
    await avatar.click();
    await peer.getByRole('menuitem',{name:'Ajustes de la cuenta',exact:true}).click();
    await peer.waitForURL(settings);
    await page.reload(); await name.and(page.locator('input:enabled')).waitFor();
    assert.equal(await last.inputValue(),'Rivera');
    for (const width of [1280,320]) {
      await page.setViewportSize({width,height:940});
      const [firstBox,lastBox] = await Promise.all([name.boundingBox(),last.boundingBox()]);
      assert(width===320 ? lastBox.y>firstBox.y+firstBox.height : Math.abs(lastBox.y-firstBox.y)<=1);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if (shots) await page.screenshot({path:join(shots,'profile-'+width+'.png')});
    }

    const start = button(page,'Solicitar eliminación de cuenta');
    await start.click();
    const plan=page.getByRole('dialog',{name:'Destino de tus espacios',exact:true});
    const next=button(plan,'Continuar');
    assert(await next.isDisabled());
    const keepChoice = plan.getByRole('combobox',{name:'Destino de '+keep.name});
    const deleteChoice = plan.getByRole('combobox',{name:'Destino de '+remove.name});
    await keepChoice.selectOption('user:'+guest.id);
    assert(await next.isDisabled());
    await deleteChoice.selectOption('delete');
    await next.click();
    const review=page.getByRole('dialog',{name:'Confirmar eliminación de cuenta',exact:true});
    const row=label => review.getByRole('listitem').filter({hasText:label});
    assert.match(await row(keep.name).innerText(),/Se transferirá a Nora Sosa/);
    assert.match(await row(remove.name).innerText(),/Se eliminará/);
    if (shots) await page.screenshot({path:join(shots,'deletion-confirm-320.png')});
    await button(review,'Solicitar eliminación').click();
    await button(page,'Cancelar solicitud').waitFor();
    const pending=await owner.json('/api/account/deletion');
    assert.equal(pending.status,'pending');
    assert.equal(Date.parse(pending.scheduledFor)-Date.parse(pending.requestedAt),48*3600_000);
    assert.equal(pending.decisions.find(d=>d.workspaceId===keep.id).successorId,guest.id);
    assert.equal(pending.decisions.find(d=>d.workspaceId===remove.id).successorId,null);
    assert.deepEqual((await owner.json('/api/workspaces/'+keep.id+'/members')).members.filter(m=>m.owner).map(m=>m.id),[owner.id]);
    await guest.json('/api/sites/'+sharedSite);
    await peer.goto(settings);
    await button(peer,'Cancelar solicitud').click();
    await peer.getByText('Solicitud cancelada. Tu cuenta sigue activa.',{exact:true}).waitFor();
    await start.waitFor();
    assert.equal((await owner.json('/api/account/deletion')).status,'none');
    await guest.json('/api/sites/'+sharedSite);
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
}

await requireLocalSmoke();
const shots = process.env.FORMA_SMOKE_SCREENSHOTS==='1' ? await mkdtemp(join(tmpdir(),'forma-account-previews-')) : undefined;
const browser = await chromium.launch({ executablePath:process.env.FORMA_CHROME_PATH || undefined, headless:true, args:['--disable-dev-shm-usage'] });
try {
  await checkOpeningError(browser,shots);
  console.log('Verified the centered startup error and retry on desktop and mobile.');
  await checkEmailConfirmation(browser);
  console.log('Verified registration and password recovery confirmations and the return to sign-in.');
  await checkAccount(browser,shots);
  console.log('Verified profile persistence, avatar, shared and private workspace decisions, confirmation and cancellation across tabs.');
  if (shots) console.log('Account previews: '+shots);
} finally { await browser.close(); }
