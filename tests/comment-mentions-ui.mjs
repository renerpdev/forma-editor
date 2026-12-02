import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Browser, edit, origin, register, requireLocalSmoke, runId } from './cloud-client.mjs';

const site=randomUUID(), endpoint='/api/sites/'+site;
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const heading='Precios del estudio';
const ownerHandle='lucia-'+runId.slice(0,8), reviewerHandle='rocio-'+runId.slice(0,8);
const literal='Texto literal @'+reviewerHandle+', sin mención seleccionada.';
const replyText='Corregido @'+ownerHandle;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(read,message) {
  const deadline=Date.now()+25000;
  while(Date.now()<deadline){const result=await read(); if(result) return result; await pause(120);}
  assert.fail(message);
}
async function account(username,firstName,lastName) {
  const api=new Browser(), email=username+'-'+runId+'@example.test',password=randomBytes(24).toString('base64url');
  await register(api,email,password);
  await api.request('/api/account/profile',{method:'PATCH',data:{username,firstName,lastName}});
  return {api,email,password};
}
async function fixture() {
  const owner=await account(ownerHandle,'Lucía','Díaz'), reviewer=await account(reviewerHandle,'Rocío','Paz');
  const workspace=await owner.api.json('/api/workspaces',{method:'POST',status:201,data:{name:'Estudio de diseño'}});
  await owner.api.request('/api/sites',{method:'POST',status:201,data:{workspaceId:workspace.id,id:site,name:'Sitio del estudio'}});
  await owner.api.request(endpoint+'/invites',{method:'POST',data:{role:'reviewer',email:reviewer.email}});
  const invitation=await reviewer.api.mailbox(reviewer.email,'Invitación');
  await reviewer.api.request('/api/invitations/accept',{method:'POST',data:{token:new URLSearchParams(invitation.hash.slice(1)).get('invitacion')}});
  const page=(id,name,path)=>({id,name,frames:[{id:'frame-'+id,component:{type:'wrapper',
    formaPage:{id,name,path,seoTitle:'',description:''},components:[{type:'text',tagName:'h2',attributes:{id:'heading-'+id},components:[{type:'textnode',content:name}]}]}}]});
  const resources={settings:{name:'Sitio del estudio',domain:'',hosting:'static'},pages:['home','pricing'],'page/home':page('home','Inicio','/'),
    'page/pricing':page('pricing',heading,'/precios/'),'design/site':{},'design/styles':[],'design/assets':[],'design/symbols':[],collections:[],
    'thread/home/general':{id:'general',device:'desktop',resolved:false,anchor:{x:.2,y:20}},
    'message/home/general/first':{id:'first',createdAt:new Date().toISOString(),text:literal}};
  await owner.api.request(endpoint+'/sync',{method:'POST',data:{id:randomUUID(),edits:Object.entries(resources).map(([key,value])=>edit(key,0,value))}});
  return {owner,reviewer};
}
async function mentionsMail(person) {
  const result=await person.api.json('/api/local/mail?email='+encodeURIComponent(person.email));
  return result.messages.filter(message=>message.subject==='Te mencionaron en Forma');
}

async function main() {
  await requireLocalSmoke();
  const {owner,reviewer}=await fixture(),errors=[];
  const shots=process.env.FORMA_SMOKE_SCREENSHOTS==='1'?await mkdtemp(join(tmpdir(),'forma-comment-mentions-')):null;
  const browser=await chromium.launch({executablePath:process.env.FORMA_CHROME_PATH||undefined,headless:true});
  const open=async(person)=>{
    const ctx=await browser.newContext({viewport:{width:1420,height:850},locale:'es-UY'});
    if(person) await ctx.addCookies([...person.api.cookies].filter(([,v])=>v).map(([name,value])=>({name,value,url:origin})));
    const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message.slice(0,160)));return page;
  };
  try {
    const design=await open(owner);
    await design.goto(origin+'/#/sitios/'+site+'/diseno');
    await design.locator('iframe.gjs-frame:visible').first().waitFor();
    await design.locator('.page-switcher-trigger').click();
    await button(design.getByRole('dialog',{name:'Selector de páginas'}),heading).click();
    const title=design.frameLocator('iframe.gjs-frame:visible').locator('#heading-pricing');
    await title.waitFor(); await button(design,'Modo de comentarios').click(); await title.click({position:{x:8,y:8}});
    const newComment=design.getByRole('textbox',{name:'Escribir un comentario'});
    await newComment.fill('Revisá 👋 @roc');
    await design.getByRole('option',{name:/Rocío Paz/}).waitFor();
    if(shots) await design.screenshot({path:join(shots,'selector.png'),animations:'disabled'});
    await newComment.press('Enter'); await until(()=>newComment.inputValue().then(t=>t.endsWith('@'+reviewerHandle+' ')),'Keyboard selection did not insert the mention.');
    await design.keyboard.insertText('y @roc'); await design.getByRole('option',{name:/Rocío Paz/}).click();
    await design.context().setOffline(true); await button(design,'Comentar').click();
    await design.locator('.comment-message mark').first().waitFor();
    await pause(1000); assert.equal((await mentionsMail(reviewer)).length,0);
    await design.context().setOffline(false); await design.evaluate(()=>window.dispatchEvent(new Event('online')));
    const mail=await until(async()=> (await mentionsMail(reviewer))[0],'The reviewer did not get a mention email.');
    const url=new URL(mail.url);assert.equal(url.origin,origin);assert(url.hash.startsWith('#/sitios/'+site+'/revision/pricing/'));
    const thread=url.hash.split('/').at(-2);
    const stored=(await owner.api.json(endpoint+'/sync?since=0')).rows.find(r=>r.key.startsWith('message/pricing/'+thread+'/'));
    assert.deepEqual(JSON.parse(stored.value).mentions.map(m=>m.userId),[reviewer.api.id,reviewer.api.id]);
    assert.equal((await mentionsMail(reviewer)).length,1);

    const review=await open(); await review.goto(url.href);
    await review.getByLabel('Correo electrónico',{exact:true}).fill(reviewer.email);
    await review.getByLabel('Contraseña',{exact:true}).fill(reviewer.password);
    await button(review,'Iniciar sesión').click(); await review.getByRole('heading',{name:'Revisión',exact:true}).waitFor();
    await review.getByRole('textbox',{name:'Escribir una respuesta'}).waitFor();
    assert.equal(await review.getByRole('combobox',{name:'Página del sitio'}).inputValue(),'pricing/');
    assert.equal(await review.locator('.comment-message mark').count(),2);
    assert.equal(await review.locator('.comment-message[data-targeted]').getAttribute('data-message'),url.hash.split('/').at(-1));
    await button(review,'Me mencionan').click();
    const card=review.locator('.comment-card'); await until(()=>card.count().then(n=>n===1),'Mention filter kept unrelated threads.');
    assert(!(await card.innerText()).includes(literal));
    await card.click(); const reply=review.getByRole('textbox',{name:'Escribir una respuesta'});
    await reply.fill('Corregido'); await button(review,'Mencionar a una persona').click();
    await until(()=>reply.inputValue().then(t=>t.endsWith(' @')),'The mention action did not insert @ at the caret.');
    await reply.press('End'); await review.keyboard.insertText('luc'); await review.getByRole('option',{name:/Lucía Díaz/}).click();
    await button(review,'Responder').click();
    const response=await until(async()=>(await mentionsMail(owner))[0],'A mention in a reply did not send email.');
    assert(new URL(response.url).hash.startsWith('#/sitios/'+site+'/revision/pricing/'+thread+'/'));
    assert.notEqual(response.url,mail.url);
    await design.reload(); await design.locator('iframe.gjs-frame:visible').waitFor(); await button(design,'Modo de comentarios').click();
    await button(design,'Me mencionan').click();
    const replyCard=design.locator('.comment-card'); await replyCard.filter({hasText:replyText}).waitFor();
    assert.equal(await replyCard.count(),1);
    if(shots) await design.screenshot({path:join(shots,'me-mencionan.png'),animations:'disabled'});
    await replyCard.click(); await design.locator('.comment-message[data-targeted]').filter({hasText:replyText}).waitFor();
    await button(design,'Resolver comentario').click();
    await replyCard.waitFor({state:'detached'}); await button(design,'Mostrar comentarios resueltos').click(); await replyCard.waitFor();
    await until(async()=> (await owner.api.json(endpoint+'/sync?since=0')).rows.some(r=>r.key==='thread/pricing/'+thread && JSON.parse(r.value).resolved),'Resolution was not saved.');
    await review.reload(); await review.locator('.comment-thread-bar').getByText('Resuelto',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    if(shots) console.log('Mention screenshots: '+shots);
    console.log('Passed keyboard and pointer mentions, replies, filtered threads, email deduplication and exact links after login.');
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
