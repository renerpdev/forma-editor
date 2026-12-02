import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

export function launchPublishedBrowser() {
  const executablePath = process.env.FORMA_CHROME_PATH || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome',
  ].find(existsSync);
  return chromium.launch({executablePath,headless:true});
}

// Run the actual scripts produced by the render worker. Every browser request is intercepted locally.
export async function checkPublishedApps(worker) {
  const browser = await launchPublishedBrowser();
  try {
    for (const captcha of ['turnstile','recaptcha']) {
      const response = await worker.fetch('/api/smoke-render?mode=apps-'+captcha);
      assert.equal(response.status,200);
      const zip = await JSZip.loadAsync(await response.arrayBuffer());
      for (const path of ['index.html','archivo/index.html','404.html','noticias/visible/index.html']) {
        const html = await zip.file(path).async('string');
        assert.equal((html.match(/<script src="[^"]*assets\/integraciones\.js"/g) ?? []).length,1,path);
        assert(html.includes('www.googletagmanager.com/ns.html?id=GTM-CONTAINER42'));
        assert.equal(html.includes('www.facebook.com/tr?id='),captcha === 'recaptcha');
        assert(!html.includes('re_private') && !html.includes('captcha-secret'));
      }
      const context = await browser.newContext({serviceWorkers:'block'});
      const requests=[], submissions=[], errors=[];
      const host='https://published.example.test';
      const javascript = body => ({contentType:'text/javascript',body});
      await context.route('**/*',async route => {
        const request=route.request(), url=new URL(request.url());
        requests.push(url);
        if (url.origin === host) {
          const key = url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : '');
          const file = zip.file(key);
          if (!file) return route.fulfill({status:404,body:''});
          const contentType = key.endsWith('.js') ? 'application/javascript' : key.endsWith('.css') ? 'text/css' : 'text/html';
          return route.fulfill({contentType,body:await file.async('nodebuffer')});
        }
        if (url.host==='maps.googleapis.com') return route.fulfill(javascript(
          'window.google={maps:{Map:class {constructor(el,opts){el.dataset.center=JSON.stringify(opts);}}}};window.formaGoogleMapsReady();'));
        if (url.host==='www.googletagmanager.com' || url.host==='connect.facebook.net') return route.fulfill(javascript(''));
        if (url.host==='challenges.cloudflare.com' || url.host==='www.google.com') {
          const api = captcha === 'turnstile' ? 'turnstile' : 'grecaptcha';
          return route.fulfill(javascript('window.'+api+'={render(el,options){el.dataset.sitekey=options.sitekey;el.dataset.action=options.action||"";'+
            'const button=document.createElement("button");button.type="button";button.textContent="Verificar";'+
            'button.onclick=()=>options.callback("test-proof");el.append(button);return 0},reset(){}};window.formaChallengeReady();'));
        }
        if (url.host==='receiver.example.test') {
          const headers={'Access-Control-Allow-Origin':host,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
          if (request.method()==='OPTIONS') return route.fulfill({status:204,headers});
          assert.equal(request.method(),'POST'); assert.equal(url.pathname,'/api/public/forms/smoke');
          submissions.push(request.postDataJSON());
          const retry = submissions.length === 1;
          return route.fulfill({headers,status:retry ? 503 : 200,json:retry ? {message:'Servicio ocupado.'} : {ok:true}});
        }
        if (url.host==='external.example.test') return route.fulfill({contentType:'text/html',body:'Destino configurado'});
        return route.abort();
      });
      const page=await context.newPage();
      page.on('pageerror',cause=>errors.push(cause.message));
      await page.goto(host);
      await page.waitForSelector('[data-widget="google-map"][data-center]');
      const stats = await page.evaluate(()=>({
        queue:window.dataLayer.filter(item=>item[0]==='config').map(item=>item[1]),
        map:JSON.parse(document.querySelector('[data-widget="google-map"]').dataset.center),
      }));
      assert.deepEqual(stats.queue,['G-STUDIO42','AW-1234']);
      assert.deepEqual(stats.map,{center:{lat:-34.9,lng:-56.2},zoom:12});
      assert.equal(requests.filter(url=>url.pathname==='/gtag/js').length,1);
      assert.equal(requests.filter(url=>url.pathname==='/gtm.js').length,1);
      const pixelLoads=()=>requests.filter(url=>url.host==='connect.facebook.net').length;
      if (captcha==='turnstile') {
        assert.equal(pixelLoads(),0);
        await page.getByRole('button',{name:'Rechazar'}).click(); await page.reload();
        await page.getByRole('button',{name:'Preferencias de privacidad'}).click();
        assert.equal(pixelLoads(),0);
        await page.getByRole('button',{name:'Aceptar'}).click();
        await page.waitForFunction(()=>window.fbq?.queue.some(item=>item[0]==='trackSingle' && item[2]==='PageView'));
        await page.evaluate(()=>window.FormaConsent.setMarketing(false));
        assert(await page.evaluate(()=>window.fbq.queue.some(item=>item[0]==='consent' && item[1]==='revoke')));
      } else await page.waitForFunction(()=>!!window.fbq);
      assert.equal(pixelLoads(),1);
      const form = page.locator('form[data-forma-managed]');
      const widget=form.locator('[data-forma-challenge]');
      assert.equal(await widget.getAttribute('data-forma-challenge'),captcha);
      assert.equal(await widget.getAttribute('data-sitekey'),'sitekey-fixture');
      assert.equal(await widget.getAttribute('data-action'),captcha==='turnstile' ? 'forma_submit' : '');
      await form.locator('input[name=email]').fill('visitor@example.test');
      const submit=form.getByRole('button',{name:'Enviar'});
      await submit.click(); await form.getByText('Completá la verificación antes de enviar el formulario.').waitFor();
      assert.equal(submissions.length,0);
      await form.getByRole('button',{name:'Verificar'}).click(); await submit.click();
      await form.getByText('Servicio ocupado.').waitFor();
      await form.getByRole('button',{name:'Verificar'}).click(); await submit.click();
      await form.getByText('Mensaje recibido. Gracias.').waitFor();
      assert.equal(submissions.length,2);
      assert.equal(submissions[0].requestId,submissions[1].requestId);
      assert.deepEqual(submissions[0].fields,{email:'visitor@example.test',tema:['a','b'],reset:'opción'});
      assert.equal(submissions[0].captchaToken,'test-proof'); assert.equal(submissions[0].formName,'Contacto');
      await page.locator('form[action^="https://external."]').getByRole('button',{name:'Enviar'}).click();
      await page.waitForURL('https://external.example.test/list?q=original');
      assert.equal(submissions.length,2);
      assert.deepEqual(errors,[]);
      await context.close();
    }
  } finally { await browser.close(); }
}
