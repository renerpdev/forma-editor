import assert from 'node:assert/strict';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {Browser,register,edit,origin,runId} from './cloud-client.mjs';

async function smoke(){
  const a=new Browser(),otherDevice=new Browser(),b=new Browser(),anonymous=new Browser();
  const owner='owner-'+runId+'@example.test',guest='guest-'+runId+'@example.test';
  const password=randomBytes(24).toString('base64url');
  await anonymous.request('/api/workspace',{status:401});
  await register(a,owner,password);
  await otherDevice.request('/api/auth/sign-in/email',{method:'POST',data:{email:owner,password}});
  otherDevice.id=(await otherDevice.json('/api/auth/get-session')).user.id;
  assert.equal(otherDevice.id,a.id);
  await register(b,guest,password);
  assert.notEqual(a.id,b.id);
  const site=randomUUID(),prefix='/api/sites/'+site;
  await a.request('/api/sites',{method:'POST',data:{id:site,name:'Smoke Forma'},status:201});
  const found=(await otherDevice.json('/api/workspace')).sites.find(s=>s.id===site);
  assert.equal(found.role,'admin');
  assert(!(await b.json('/api/workspace')).sites.some(s=>s.id===site));
  await b.request(prefix+'/sync',{status:[403,404]});
  await a.request('/api/sites',{method:'POST',data:{id:randomUUID(),name:'Smoke'},headers:{Origin:'https://example.test'},status:403});
  console.log('✓ Dos cuentas verificadas, reingreso desde otro cliente y aislamiento de sitios.');

  const sync=(browser,edits,id=randomUUID(),status=200)=>browser.json(prefix+'/sync',{method:'POST',data:{id,edits},status});
  const initial=[edit('settings',0,{name:'Smoke Forma',domain:'',hosting:'static'}),edit('pages',0,['home']),
    edit('page/home',0,{id:'home',frames:[{component:{type:'wrapper',formaPage:{id:'home',name:'Portada',path:'/',seoTitle:'',description:''},components:[]}}]}),
    edit('collections',0,[]),edit('design/styles',0,[])];
  const op=randomUUID(),first=await sync(a,initial,op);
  assert.equal((await sync(a,initial,op)).revision,first.revision);
  await sync(a,[edit('settings',0,{name:'Otro'})],op,409);
  const pulled=await otherDevice.json(prefix+'/sync?since=0');
  assert.equal(pulled.until,first.revision);
  const rev=pulled.rows.find(x=>x.key==='settings').rev;
  await sync(a,[edit('settings',rev,{name:'Smoke actualizado',domain:'',hosting:'static'})]);
  await sync(otherDevice,[edit('settings',rev,{name:'Copia atrasada'})],randomUUID(),409);
  assert.equal((await b.json('/api/workspace')).sites.length,0);
  console.log('✓ Escritura en D1, lectura por otro cliente, reintento idéntico y conflicto de revisión.');

  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1HsAAAAASUVORK5CYII=','base64');
  const sha=createHash('sha256').update(png).digest('hex'),asset=prefix+'/assets/'+sha;
  await a.request(asset,{method:'PUT',raw:png,headers:{'Content-Type':'image/png'},status:[200,201]});
  const saved=await otherDevice.request(asset);
  assert.deepEqual(Buffer.from(await saved.arrayBuffer()),png);
  await anonymous.request(asset,{status:[401,403,404]});
  await b.request(asset,{status:[403,404]});
  await anonymous.request('/media/published/'+site+'/'+sha,{status:404});
  console.log('✓ Escritura y lectura de la imagen en R2. El borrador exige acceso al proyecto.');

  await a.request(prefix+'/invites',{method:'POST',data:{email:guest,role:'designer'},status:[200,201]});
  const invitation=await b.mailbox(guest,'Invitación');
  const token=new URLSearchParams(invitation.hash.slice(1)).get('invitacion');
  assert(token,'Falta el identificador de la invitación');
  assert.equal((await b.json('/api/invitations/accept',{method:'POST',data:{token}})).siteId,site);
  await b.request('/api/invitations/accept',{method:'POST',data:{token},status:[404,410]});
  assert.equal((await b.json('/api/workspace')).sites.find(s=>s.id===site)?.role,'designer');
  await a.request(prefix+'/preferences/cms-draft',{method:'PUT',data:{text:'Borrador privado'}});
  assert.deepEqual(await otherDevice.json(prefix+'/preferences/cms-draft'),{text:'Borrador privado'});
  assert.equal(await b.json(prefix+'/preferences/cms-draft'),null);
  await sync(b,[edit('design/styles',first.revision,[{selectors:['smoke'],style:{color:'#123456'}}])]);
  await a.request(prefix+'/members/'+b.id,{method:'PATCH',data:{role:'reviewer'}});
  await sync(b,[edit('entry/blog/post',0,{id:'post',slug:'post',values:{titulo:'Borrador'}})],randomUUID(),403);
  await sync(b,[edit('settings',0,{name:'Cambio ajeno'})],randomUUID(),403);
  await a.request(prefix+'/members/'+b.id,{method:'PATCH',data:{role:'designer'}});
  await sync(b,[edit('entry/blog/post',0,{id:'post',slug:'post',values:{titulo:'Borrador'}})]);
  await a.request(prefix+'/members/'+b.id,{method:'DELETE'});
  await b.request(prefix+'/sync',{status:[403,404]});
  await b.request(asset,{status:[403,404]});
  console.log('✓ Invitación de un solo uso, permisos de diseño/CMS y revocación en una sesión abierta.');

  await otherDevice.request('/api/auth/sign-out',{method:'POST',data:{}});
  await otherDevice.request('/api/workspace',{status:401});
  console.log('✓ Cierre de sesión en el dispositivo.');

  await anonymous.request('/api/auth/request-password-reset',{method:'POST',data:{email:owner,redirectTo:origin+'/restablecer'}});
  const reset=await anonymous.mailbox(owner,'Restablecer');
  const redirect=await anonymous.request(reset,{status:[302,303]});
  const target=new URL(redirect.headers.get('location'),origin);
  assert.equal(target.origin,origin);
  const resetToken=target.searchParams.get('token');
  assert(resetToken,'El enlace de recuperación debe contener un token.');
  const replacement=randomBytes(24).toString('base64url');
  const data={token:resetToken,newPassword:replacement};
  await anonymous.request('/api/auth/reset-password',{method:'POST',data});
  await anonymous.request('/api/auth/reset-password',{method:'POST',data,status:[400,401,403]});
  await a.request('/api/workspace',{status:401});
  await anonymous.request('/api/auth/sign-in/email',{method:'POST',data:{email:owner,password:replacement}});
  assert.equal((await anonymous.json('/api/auth/get-session')).user.id,a.id);
  console.log('✓ Recuperación de contraseña de un solo uso y revocación de sesiones previas. Smoke local completado.');
}

smoke().catch(error=>{console.error(error.message);process.exitCode=1;});
