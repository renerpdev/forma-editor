import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

test('creating a component within an open symbol preserves nested instances, styles and boundaries', async t => {
  const root = fileURLToPath(new URL('..',import.meta.url));
  const require = createRequire(import.meta.url);
  const {outputFiles} = await build({
    stdin: {resolveDir:root,contents:`
      export {createCore,readStyleRules,snapshot,updateStyles} from './src/core';
      export {componentDefinition} from './src/componentEditing';
      export {listDefinition,syncListSources} from './src/collectionList';
      export {addComponentVariant,instanceVariant,setInstanceVariant} from './src/componentVariants';
      export * as edits from './src/elementEdits';
    `},
    bundle:true,write:false,format:'iife',globalName:'ComponentStructure',platform:'browser',target:'es2022',jsx:'automatic',
    define:{'import.meta.url':'"http://component-structure.example.test/editor.js"'},
    loader:{'.css':'empty','.svg':'text'},
    plugins:[{name:'raw-assets',setup(plugin) {
      plugin.onResolve({filter:/\?raw$/},args=>({path:require.resolve(args.path.slice(0,-4)),namespace:'raw'}));
      plugin.onLoad({filter:/.*/,namespace:'raw'},async args=>({contents:await readFile(args.path,'utf8'),loader:'text'}));
    }}],
  });
  const options={executablePath:process.env.FORMA_CHROME_PATH || undefined,headless:true,args:['--disable-dev-shm-usage']};
  let browser;
  try { browser=await chromium.launch(options); }
  catch(error) {
    if(options.executablePath || !String(error).includes("Executable doesn't exist")) throw error;
    browser=await chromium.launch({...options,channel:'chrome'});
  }
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.route('http://component-structure.example.test/**',route=>route.fulfill({
    contentType:'text/html',body:'<!doctype html><div id="editor" style="width:900px;height:580px"></div>',
  }));
  await page.goto('http://component-structure.example.test');
  await page.addScriptTag({content:outputFiles[0].text});
  for (const entry of ['context','canvas']) {
    const result=await page.evaluate(async entry=>{
      const {createCore,readStyleRules,updateStyles,snapshot,componentDefinition,addComponentVariant,instanceVariant,setInstanceVariant,edits}=window.ComponentStructure;
      const editor=createCore(document.getElementById('editor'));
      await new Promise(resolve=>editor.onReady(resolve));
      const wrapper=editor.getWrapper();
      const first=wrapper.append({tagName:'strong',name:'Insignia',components:[{type:'textnode',content:'Disponible'}]})[0];
      const initial=edits.createSharedComponent(editor,first,'Insignia');
      if (initial?.instance!==first) throw new Error('Converting an ordinary page element replaced the original instance.');
      const badge=initial.main;
      first.remove();
      const outer=wrapper.append({tagName:'section',name:'Tarjeta',components:[
        {tagName:'div',name:'Contenido',components:[{tagName:'h2',name:'Título',classes:['editorial'],content:'Portada'}]},
        {tagName:'aside',name:'Hermano'},
      ]})[0];
      const source=outer.components().at(0);
      const compact=addComponentVariant(editor,badge,'Compacta');
      const nested=editor.Components.addSymbol(badge);
      source.append(nested);
      setInstanceVariant(editor,nested,compact.id);
      editor.Css.setRule('.editorial',{color:'teal'});
      updateStyles(editor,source,'','desktop',{padding:'13px'});
      updateStyles(editor,source.components().at(0),'','tablet',{'font-size':'19px'});
      updateStyles(editor,nested,'','desktop',{'letter-spacing':'3px'});
      const card=editor.Components.addSymbol(outer);card.setName('Tarjeta');
      const peer=editor.Components.addSymbol(card);wrapper.append(peer);
      const alternate=addComponentVariant(editor,badge,'Amplia');
      setInstanceVariant(editor,peer.components().at(0).components().at(1),alternate.id);
      const scope=entry==='context'?outer:card;
      const candidate=scope.components().at(0);
      const before=editor.Components.getSymbols().length;
      const protectedOutside=!edits.canCreateComponent(editor,candidate);
      const allowedInside=edits.canCreateComponent(editor,candidate,scope);
      const original=outer.components().at(0), other=peer.components().at(0);
      const made=edits.createSharedComponent(editor,candidate,'Contenido compartido',scope);
      if (!made) throw new Error('The editable child was not converted.');
      const keptInstances=original===outer.components().at(0) && other===peer.components().at(0);
      badge.addAttributes({'data-badge-check':'actualizado'});
      function describe(live,main,hosts,libraryBadge) {
        const rules=(node,bp,prop)=>readStyleRules(live,'#'+CSS.escape(node.getId()))[bp]?.[prop] ?? null;
        return [main,...hosts.map(host=>host.components().at(0))].map((node,index)=>({
          name:node.getName(), shared:index===0 || componentDefinition(live,node)===main,
          oldNested:componentDefinition(live,node.components().at(1))===libraryBadge,
          oldVariant:instanceVariant(live,node.components().at(1))===(index===3?alternate.id:compact.id),
          linked:node.components().at(1).getAttributes()['data-badge-check']==='actualizado',
          classKept:node.components().at(0).getClasses().includes('editorial'),
          count:node.components().length,padding:rules(node,'desktop','padding'),
          font:rules(node.components().at(0),'tablet','font-size'),nestedSpacing:rules(node.components().at(1),'desktop','letter-spacing'),
        }));
      }
      const hosts=[outer,card,peer];
      const boundaries=[!edits.canCreateComponent(editor,scope,scope),!edits.canCreateComponent(editor,made.instance,scope),
        !edits.canRemoveElement(editor,scope,scope),!edits.canEditChildren(editor,made.instance,scope),
        !edits.outdentDestination(editor,made.instance,scope),!edits.canEditChildren(editor,wrapper,scope)];
      const state=describe(editor,made.main,hosts,badge);
      const saved=snapshot(editor);
      const reopened=createCore(undefined,saved);
      const symbol=name=>reopened.Components.getSymbols().find(m=>m.getName()===name);
      const pages=reopened.getWrapper().components().models;
      const loaded=describe(reopened,symbol('Contenido compartido'),[pages[0],symbol('Tarjeta'),pages[1]],symbol('Insignia'));
      const selected=editor.getSelected()===made.instance;
      const preservedSiblings=hosts.every(host=>host.components().length===2 && host.components().at(1).get('tagName')==='aside');
      const additional=editor.Components.getSymbols().length-before;
      reopened.destroy();editor.destroy();
      return {protectedOutside,allowedInside,selected,keptInstances,preservedSiblings,additional,boundaries,state,loaded};
    },entry);
    assert.equal(result.protectedOutside,true);
    assert.equal(result.allowedInside,true);
    assert.ok(result.selected && result.keptInstances && result.preservedSiblings);
    assert.equal(result.additional,1);
    assert.deepEqual(result.boundaries,Array(6).fill(true));
    const structure=Array.from({length:4},()=>({name:'Contenido compartido',shared:true,oldNested:true,oldVariant:true,linked:true,classKept:true,count:2,
      padding:'13px',font:'19px',nestedSpacing:'3px'}));
    assert.deepEqual(result.state,structure);
    assert.deepEqual(result.loaded,structure);
  }
  const repeated=await page.evaluate(async()=>{
    const {createCore,componentDefinition,edits,listDefinition,syncListSources}=window.ComponentStructure;
    const editor=createCore(document.getElementById('editor'));
    await new Promise(resolve=>editor.onReady(resolve));
    const collection={id:'products',entries:[{slug:'one',values:{}},{slug:'two',values:{}}]};
    syncListSources(editor,[collection]);
    const template=listDefinition(collection.id);
    template.components[0].components=[{tagName:'div',name:'Item',components:[{tagName:'em',content:'Nuevo'}]}];
    const [list]=editor.getWrapper().append(template);
    const row=list.components().at(0), repeatedRow=list.components().at(1);
    const copy=repeatedRow.components().at(0);
    const {isSymbol}=editor.Components.getSymbolInfo(row.components().at(0));
    const made=edits.createSharedComponent(editor,copy,'Detalle del producto');
    if (!made) throw new Error('The editable template of the CMS list was not converted.');
    made.main.addAttributes({'data-availability':'new'});
    const rows=list.components().map(entry=>{
      const child=entry.components().at(0);
      return {count:entry.components().length,shared:componentDefinition(editor,child)===made.main,
        value:child.getAttributes()['data-availability'],tag:child.components().at(0).get('tagName')};
    });
    editor.destroy();
    return {isSymbol,rows};
  });
  assert.equal(repeated.isSymbol,true);
  assert.deepEqual(repeated.rows,Array(2).fill({count:1,shared:true,value:'new',tag:'em'}));
});
