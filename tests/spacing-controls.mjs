import assert from 'node:assert/strict';
import { join } from 'node:path';

export async function checkSpacingControls(page, frame, readStyles, screenshots) {
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const inspector = page.getByRole('complementary', { name: 'Inspector de propiedades' });
  const control = label => button(inspector, label);
  const main = frame.locator('#swatch-main'), peer = frame.locator('#swatch-peer');
  const sides = ['top','right','bottom','left'];
  const values = (node, kind) => node.evaluate((el, [kind, sides]) => {
    const css = el.ownerDocument.defaultView.getComputedStyle(el);
    return sides.map(side => css.getPropertyValue(kind+'-'+side));
  }, [kind, sides]);
  async function expectSides(node, kind, expected) {
    const end = Date.now()+5000;
    let actual;
    do {
      actual=await values(node,kind);
      if (JSON.stringify(actual)===JSON.stringify(expected)) return;
      await new Promise(resolve=>setTimeout(resolve,30));
    } while(Date.now()<end);
    assert.deepEqual(actual,expected,kind);
  }
  async function point(label) {
    const side=control(label); await side.scrollIntoViewIfNeeded(); await side.hover();
    const box=await side.boundingBox();
    return {x:box.x+box.width/2,y:box.y+box.height/2};
  }
  async function drag(label, dx, dy) {
    const {x,y}=await point(label); await page.mouse.move(x,y); await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:5});
  }
  async function exact(label) {
    await control(label).dblclick();
    const dialog=page.getByRole('dialog',{name:'Ajustar '+label.toLowerCase()});
    await dialog.waitFor(); return dialog;
  }
  async function enter(label,value) {
    const dialog=await exact(label);
    const field=dialog.getByRole('textbox',{name:label,exact:true});
    await field.fill(value); await field.press('Enter'); await dialog.waitFor({state:'hidden'});
  }
  async function capture(name) {
    if (screenshots) await page.screenshot({path:join(screenshots,name),animations:'disabled'});
  }

  await button(page,'Escritorio').click(); await main.click(); await control('Estilos').click();
  await button(inspector.getByRole('group',{name:'Destino de los estilos'}),'Elemento').click();
  assert.equal(await inspector.locator('.spacing-side').count(),8);
  for (const side of sides) {
    const field=inspector.locator('.spacing-padding [data-side="'+side+'"]');
    await field.hover();
    await page.locator('.spacing-feedback[data-kind=padding] .spacing-band[data-side="'+side+'"]').waitFor();
    assert.equal(await page.locator('.spacing-band').count(),1);
  }
  await control('Relleno superior').click();
  assert.equal(await page.getByRole('dialog',{name:'Ajustar relleno superior'}).count(),0);
  const before = await readStyles();
  await drag('Relleno superior',0,-24);
  await expectSides(main,'padding',['24px','0px','0px','0px']);
  await page.keyboard.down('Alt'); await expectSides(main,'padding',['24px','0px','24px','0px']);
  await page.keyboard.down('Shift'); await expectSides(main,'padding',Array(4).fill('24px'));
  await page.keyboard.up('Shift'); await expectSides(main,'padding',['24px','0px','24px','0px']);
  await page.keyboard.down('Shift');
  await page.locator('.spacing-feedback[data-kind=padding] .spacing-measure[data-side=left]').waitFor();
  await expectSides(peer,'padding',Array(4).fill('0px'));
  await page.waitForTimeout(750);
  assert.equal(await readStyles(),before,'The drag preview must not be autosaved before release.');
  await capture('espaciado-arrastre.png');
  await page.mouse.up(); await page.keyboard.up('Shift'); await page.keyboard.up('Alt');
  await button(page,'Deshacer').click(); await expectSides(main,'padding',Array(4).fill('0px'));
  await button(page,'Rehacer').click(); await expectSides(main,'padding',Array(4).fill('24px'));

  await page.keyboard.down('Alt'); await drag('Relleno izquierdo',60,0);
  await expectSides(main,'padding',['24px','0px','24px','0px']);
  await page.keyboard.press('Escape'); await page.mouse.up(); await page.keyboard.up('Alt');
  await expectSides(main,'padding',Array(4).fill('24px'));
  await enter('Margen superior','-8px');
  await expectSides(main,'margin',['-8px','0px','0px','0px']);
  await point('Margen superior'); await page.locator('.spacing-feedback[data-kind=margin] [data-negative=true]').waitFor();
  await capture('espaciado-margen.png');
  await page.keyboard.down('Alt'); await drag('Margen derecho',18,0); await page.mouse.up(); await page.keyboard.up('Alt');
  await expectSides(main,'margin',['-8px','18px','0px','18px']);
  await control('Margen derecho').click({modifiers:['Alt']}); await expectSides(main,'margin',['-8px','0px','0px','18px']);
  const width=inspector.getByRole('textbox',{name:'Ancho',exact:true}); await width.fill('180px'); await width.press('Enter');
  await control('Centrar con márgenes automáticos').click();
  await control('Margen izquierdo').filter({hasText:/^Auto$/}).waitFor();
  await control('Margen derecho').filter({hasText:/^Auto$/}).waitFor();
  assert.equal((await values(main,'margin'))[0],'-8px');
  assert(await main.evaluate(el=>{const box=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect();
    return Math.abs((parent.left+parent.right)-(box.left+box.right))<2;}));
  await point('Margen izquierdo');
  const autoGuide=page.locator('.spacing-feedback[data-kind=margin] .spacing-measure[data-side=left]');
  await autoGuide.filter({hasText:/Auto · [1-9]/}).waitFor();

  let dialog=await exact('Relleno inferior');
  await page.locator('.spacing-feedback[data-kind=padding] .spacing-measure[data-side=bottom]').waitFor();
  await capture('espaciado-precision.png');
  const slider=dialog.getByRole('slider',{name:'Relleno inferior con deslizador'});
  await slider.focus(); await slider.press('ArrowRight'); await expectSides(main,'padding',['24px','24px','25px','24px']);
  await slider.press('Escape'); await expectSides(main,'padding',Array(4).fill('24px'));
  dialog=await exact('Relleno inferior');
  await button(dialog,'40 px').click(); await expectSides(main,'padding',['24px','24px','40px','24px']);
  dialog=await exact('Relleno inferior');
  const field=dialog.getByRole('textbox',{name:'Relleno inferior'});
  await field.fill('-4px'); await field.press('Enter'); assert.equal(await field.getAttribute('aria-invalid'),'true');
  await field.press('Escape'); await expectSides(main,'padding',['24px','24px','40px','24px']);
  await enter('Relleno inferior','1rem'); await drag('Relleno inferior',0,16); await page.mouse.up();
  await control('Relleno inferior').filter({hasText:/^2rem$/}).waitFor();
  dialog=await exact('Relleno inferior'); await button(dialog,'Restablecer').click();
  await expectSides(main,'padding',['24px','24px','0px','24px']);
  await button(page,'Tableta').click(); await peer.click();
  await button(inspector.getByRole('group',{name:'Destino de los estilos'}),'.smoke-swatch').click();
  await drag('Margen inferior',0,12);
  await expectSides(peer,'margin',['0px','0px','12px','0px']); assert.equal((await values(main,'margin'))[2],'12px');
  await page.mouse.up(); await button(page,'Escritorio').click(); assert.equal((await values(peer,'margin'))[2],'0px');
  await button(page,'Tableta').click(); await expectSides(peer,'margin',['0px','0px','12px','0px']);

  const layers=button(page.getByRole('complementary',{name:'Herramientas'}),'Navegador');
  if (await layers.getAttribute('aria-expanded')!=='true') await layers.click();
  await button(page.getByRole('group',{name:'Estructura de la página'}),'Cuerpo').click(); await layers.click();
  await button(page,'Escritorio').click();
  await control('Centrar con márgenes automáticos').click();
  const body=frame.locator('.gjs-selected').first();
  const previousBody=await values(body,'padding');
  await page.keyboard.down('Shift'); await drag('Relleno superior',0,-40);
  await expectSides(body,'padding',Array(4).fill('40px'));
  await page.locator('.spacing-feedback[data-kind=padding] .spacing-measure[data-side=bottom]').waitFor();
  await capture('espaciado-cuerpo.png');
  await page.keyboard.press('Escape'); await page.mouse.up(); await page.keyboard.up('Shift');
  await expectSides(body,'padding',previousBody);
  await button(page,'Tableta').click(); await peer.click();
  await page.setViewportSize({width:320,height:740}); await control('Margen inferior').focus(); await control('Margen inferior').press('Enter');
  dialog=page.getByRole('dialog',{name:'Ajustar margen inferior'}); const bounds=await dialog.boundingBox();
  assert(bounds && bounds.x>=0 && bounds.y>=0 && bounds.x+bounds.width<=321 && bounds.y+bounds.height<=741);
  await dialog.getByRole('textbox').press('Escape');
  const untilSaved=Date.now()+10000;
  let saved;
  do {
    saved=JSON.parse((await readStyles()) || '[]');
    if (saved.some(rule=>rule.style?.['padding-left']==='24px' && rule.style?.['margin-left']==='auto') &&
        saved.some(rule=>rule.style?.['margin-bottom']==='12px')) break;
    await new Promise(resolve=>setTimeout(resolve,80));
  } while(Date.now()<untilSaved);
  assert(saved.some(rule=>rule.style?.['padding-left']==='24px' && rule.style?.['margin-left']==='auto'),
    'The committed element spacing must be synchronized before reopening: '+JSON.stringify(saved.map(rule=>rule.style)));
  assert(saved.some(rule=>rule.style?.['margin-bottom']==='12px'),'The responsive class gesture must reach storage.');
  await page.reload(); await main.waitFor();
  await expectSides(main,'padding',['24px','24px','0px','24px']);
  assert(!/data-forma-style-preview|spacing-band/.test(await readStyles()));
}
