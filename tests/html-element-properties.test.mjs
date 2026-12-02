import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { supportsContentProperty, supportsDirectHtmlText, supportsHtmlAttribute } from '../shared/htmlElementProperties.ts';
import { launchPublishedBrowser } from './published-app-checks.mjs';
import { rawFiles } from './raw-files.mjs';

test('input attributes follow HTML states, including imported and invalid type keywords', () => {
  const types = 'hidden text search tel url email password date month week time datetime-local number range color checkbox radio file submit image reset button'.split(' ');
  const allowed = {
    placeholder: 'text search tel url email password number',
    required: 'text search tel url email password date month week time datetime-local number checkbox radio file',
    checked: 'checkbox radio',
    value: types.filter(type => !['file', 'image'].includes(type)).join(' '),
    readonly: 'text search tel url email password date month week time datetime-local number',
    multiple: 'email file', accept: 'file', pattern: 'text search tel url email password',
    src: 'image', formaction: 'submit image', min: 'date month week time datetime-local number range',
  };
  for (const [name, states] of Object.entries(allowed)) for (const type of types)
    assert.equal(supportsHtmlAttribute('input',name,{type}),states.split(' ').includes(type),type + ' / ' + name);
  assert.ok(supportsHtmlAttribute('INPUT','CHECKED',{type:'CHECKBOX'}));
  assert.equal(supportsHtmlAttribute('input','value',{type:'hidden',fieldName:'_CHARSET_'}),false);
  assert.ok(supportsHtmlAttribute('input','value',{type:'hidden',fieldName:'other'}));
  for (const fallback of [undefined, '', 'unrecognized', ' date ']) {
    assert.ok(supportsHtmlAttribute('input','placeholder',{type:fallback}));
    assert.equal(supportsHtmlAttribute('input','checked',{type:fallback}),false);
  }
});

test('known native names are scoped, extensions and autonomous custom elements keep their attributes', () => {
  for (const [name, types] of Object.entries({
    disabled: 'button fieldset input optgroup option select textarea link',
    href: 'a area base link', poster: 'video', cols: 'textarea', size: 'input select',
    for: 'label output template', span: 'col colgroup', colspan: 'th td', start: 'ol', kind: 'track',
    width: 'canvas embed iframe img object source video', value: 'button data input li meter option progress',
    controls: 'audio video', datetime: 'time del ins',
  })) {
    assert.equal(supportsHtmlAttribute('div',name),false,name);
    for (const tag of types.split(' ')) assert.ok(supportsHtmlAttribute(tag,name),tag + ' / ' + name);
    assert.ok(supportsHtmlAttribute('sample-control',name),name);
  }
  for (const attribute of ['aria-label', 'data-state', 'title', 'tabindex', 'hx-get'])
    assert.ok(supportsHtmlAttribute('div',attribute),attribute);
  assert.equal(supportsHtmlAttribute('button','formtarget',{type:'button'}),false);
  assert.ok(supportsHtmlAttribute('button','formtarget',{type:'submit'}));
  for (const tag of ['img', 'input', 'ul', 'table', 'tr', 'select', 'picture']) assert.equal(supportsDirectHtmlText(tag),false,tag);
  for (const tag of ['div', 'label', 'textarea', 'datalist', 'summary', 'td', 'sample-card']) assert.ok(supportsDirectHtmlText(tag),tag);
  assert.equal(supportsContentProperty('button','text',false),false);
  assert.ok(supportsContentProperty('input','alt',false,'image'));
});

test('source, list item and column group attributes follow the known HTML structure', () => {
  for (const name of ['src','srcset','sizes','width','height','type','media']) {
    assert.ok(supportsHtmlAttribute('source',name),name);
    assert.equal(supportsHtmlAttribute('source',name,{parentTag:'picture'}),name !== 'src',name);
    for (const parentTag of ['audio','video'])
      assert.equal(supportsHtmlAttribute('source',name,{parentTag}),['src','type','media'].includes(name),name);
  }
  for (const parentTag of [undefined,'ol','div','ul','menu'])
    assert.equal(supportsHtmlAttribute('li','value',{parentTag}),parentTag !== 'ul' && parentTag !== 'menu',parentTag);
  assert.ok(supportsHtmlAttribute('colgroup','span'));
  assert.equal(supportsHtmlAttribute('colgroup','span',{containsColumns:true}),false);
  assert.ok(supportsHtmlAttribute('col','span',{parentTag:'colgroup'}));
});

test('the catalog, per-record bindings and legacy component fields use their real HTML targets', async t => {
  const root = fileURLToPath(new URL('..',import.meta.url));
  const { outputFiles } = await build({
    stdin: { resolveDir:root, contents: `
      export { createCore, readNode, makeCoreBlock, changeNode, exposeField, prepareProject } from './src/core';
      export { resolveRouteContent } from './src/render';
      export { startSettingsProjection } from './src/cmsElementSettings';
      export { htmlElementTag } from './shared/htmlElementProperties';
      export { encodeCustomAttributes, customAttributesKey } from './shared/elementBindings';
      export { elementCatalog } from './shared/elementCatalog';
    ` },
    bundle:true, write:false, format:'iife', globalName:'HtmlFixture', platform:'browser',
    define: { 'import.meta.url':'"http://forma.test/editor.js"' }, loader:{ '.css':'empty', '.svg':'text' }, plugins:[rawFiles],
  });
  const browser = await launchPublishedBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.request().url() === 'http://forma.test/'
    ? route.fulfill({ contentType:'text/html',body:'<!doctype html><div id="editor"></div>' }) : route.abort());
  await page.goto('http://forma.test');
  await page.addScriptTag({ content:outputFiles[0].text });
  await t.test('CMS settings and custom attribute rows observe their current DOM container', async () => {
    const attributes = await page.evaluate(() => {
      const api = window.HtmlFixture, doc = document.implementation.createHTMLDocument();
      const projection = api.startSettingsProjection(doc.body);
      function projected(tag,parentTag,values,childTag) {
        const el = doc.createElement(tag);
        if (parentTag) doc.createElement(parentTag).append(el);
        if (childTag) el.append(doc.createElement(childTag));
        if (tag === 'li') el.setAttribute('data-forma-bind-value','rank');
        else el.setAttribute(api.customAttributesKey,api.encodeCustomAttributes(
          Object.keys(values).map(name => ({name,value:'',valueField:name}))));
        projection.apply(el,(_property,key) => key === 'rank' ? '4' : values[key],new Set());
        return Object.keys(values).filter(name => el.hasAttribute(name));
      }
      const media = { src:'clip.mp4',sizes:'100vw',width:'640',height:'360' };
      return {
        sources:[undefined,'picture','video','audio'].map(parent => projected('source',parent,media)),
        items:[undefined,'ol','ul','menu'].map(parent => projected('li',parent,{value:'4'})),
        groups:[undefined,'col'].map(child => projected('colgroup','table',{span:'2'},child)),
      };
    });
    assert.deepEqual(attributes.sources,[['src','sizes','width','height'],['sizes','width','height'],['src'],['src']]);
    assert.deepEqual(attributes.items,[['value'],['value'],[],[]]);
    assert.deepEqual(attributes.groups,[['span'],[]]);
  });
  const result = await page.evaluate(async () => {
    const api = window.HtmlFixture;
    const editor = api.createCore(document.getElementById('editor'));
    await new Promise(resolve => editor.onReady(resolve));
    try {
      const root = editor.getWrapper();
      const blocks = [];
      for (const { options } of api.elementCatalog) for (const { id } of options) {
        const [component] = root.append(api.makeCoreBlock(editor,id));
        blocks.push([id,api.htmlElementTag(api.readNode(editor,component,true)),component.getEl().localName]);
      }
      const [field] = root.append({ type:'default', tagName:'input', attributes:{
        type:'text', 'data-forma-bind-type':'kind', 'data-forma-bind-placeholder':'hint', 'data-forma-bind-checked':'enabled',
        'data-forma-bind-required':'enabled', 'data-forma-bind-value':'value',
        [api.customAttributesKey]:api.encodeCustomAttributes([{name:'',nameField:'attr',value:'',valueField:'pattern'}]),
      } });
      const el = field.getEl();
      const canvas = editor.Canvas.getBody();
      const records = ['number', 'DATE', 'checkbox', 'hidden', 'file', 'search', 'invalid'].map(kind => {
        const values = { kind, hint:'A hint', enabled:'true', value:'13', attr:'pattern', pattern:'[a-z]+' };
        api.startSettingsProjection(canvas,editor).apply(el,(_prop,key) => values[key],new Set());
        return [el.type,el.hasAttribute('placeholder'),el.hasAttribute('required'),el.hasAttribute('checked'),
          el.hasAttribute('value'),el.hasAttribute('pattern')];
      });
      const stored = field.getAttributes();

      const entry = { slug:'one', values:{ name:'kind', kind:'date', hint:'CMS label', active:'true' } };
      const collection = { id:'items', entries:[entry], fields:['name','kind','hint'].map(key => ({key,type:'text'})).concat({key:'active',type:'switch'}) };
      const cmsPage = { id:'details', path:'/items/', collectionId:'items' };
      const doc = document.implementation.createHTMLDocument();
      doc.body.innerHTML = '<button data-forma-bind-text="hint"><span>First</span><img src="keep.png"></button>' +
        '<div id="widget" data-forma-bind-src="unavailable" data-forma-bind-href="hint" data-forma-bind-checked="active"><p>Keep me</p></div>' +
        '<p data-forma-bind-text="hint">Fallback</p><input id="custom" data-forma-custom-element>' +
        '<div id="simple" data-forma-bind-text="hint">Fallback</div><div id="map" data-widget="google-map" data-forma-bind-text="hint">Map</div><svg></svg>';
      const rows = [{ name:'placeholder', value:'',valueField:'hint' },{ name:'',nameField:'name',valueField:'kind',value:'' }];
      entry.values.name = 'type';
      doc.querySelector('#custom').setAttribute(api.customAttributesKey,api.encodeCustomAttributes(rows));
      doc.querySelector('svg').setAttribute(api.customAttributesKey,api.encodeCustomAttributes([{name:'aria-label',value:'',valueField:'hint'}]));
      api.resolveRouteContent(doc.body,{ pages:[cmsPage],collections:[collection] },{page:cmsPage,entry,path:'/items/one/'},'export');
      const widget = doc.getElementById('widget');
      const custom = doc.getElementById('custom');

      const [instance] = root.append({ type:'default', tagName:'section', components:[
        { type:'text', tagName:'button', formaKey:'action', components:[{type:'textnode',content:'Initial'}] },
      ] });
      const main = editor.Components.addSymbol(instance);
      const action = main.components().at(0);
      api.exposeField(main,action,'text',true);
      api.changeNode(editor,instance,api.readNode(editor,instance,true),item => { item.values['action:text'] = 'Earlier override'; });
      action.components([{ type:'default',tagName:'span',components:'Nested' }]);
      api.exposeField(main,action,'src',true);
      api.changeNode(editor,instance,api.readNode(editor,instance,true),item => { item.values['action:text'] = 'Replace all'; });
      const structure = instance.components().at(0).getInnerHTML();
      const override = api.readNode(editor,instance,true).values['action:text'];
      action.components([{ type:'textnode',content:'New main text' }]);
      const restored = instance.components().at(0).getInnerHTML();
      const simple = root.append({ type:'text',tagName:'div',components:'Editable div' })[0];
      const map = root.find('[data-widget="google-map"]')[0];
      const [structured] = root.append({ tagName:'div',attributes:{'data-forma-bind-text':'hint','data-forma-fallback-text':'Saved fallback'},
        components:[{tagName:'span',components:'Child'}] });
      api.changeNode(editor,structured,api.readNode(editor,structured,true),item => { item.name = 'Renamed'; });
      const old = { formaOverrideProps:['text'],__symbol_ovrd:['formaOverrideProps'],components:[{type:'textnode',content:'Legacy value'}] };
      const migrated = api.prepareProject({pages:[],symbols:[old]}).symbols[0];
      return { blocks, records, stored, structure, override, restored, divText:api.readNode(editor,simple,true).text, mapText:api.readNode(editor,map,true).text,
        savedFallback:structured.getAttributes()['data-forma-fallback-text'],migrated:migrated.formaFieldValues.text,
        exposed:main.get('formaFields').map(field => field.prop),
        published:[doc.querySelector('button').children.length,widget?.textContent,widget?.hasAttribute('href'),widget?.hasAttribute('checked'),
          doc.querySelector('body > p').textContent,custom.type,custom.hasAttribute('placeholder'),doc.getElementById('simple').textContent,
          doc.getElementById('map').textContent,doc.querySelector('svg').getAttribute('aria-label')] };
    } finally { editor.destroy(); }
  });
  assert.equal(result.blocks.length,37);
  for (const [id,tag,rendered] of result.blocks) assert.equal(tag,rendered,id);
  assert.deepEqual(result.records,[
    ['number',true,true,false,true,false], ['date',false,true,false,true,false], ['checkbox',false,true,true,true,false],
    ['hidden',false,false,false,true,false], ['file',false,true,false,false,false], ['search',true,true,false,true,true],
    ['text',true,true,false,true,true],
  ]);
  assert.equal(result.stored.type,'text');
  assert.equal(result.stored['data-forma-bind-checked'],'enabled');
  assert.equal(result.stored.pattern,undefined);
  assert.deepEqual(result.published,[2,'Keep me',false,false,'CMS label','date',false,'CMS label','Map','CMS label']);
  assert.match(result.structure,/<span[^>]*>Nested<\/span>/);
  assert.equal(result.override,'Earlier override');
  assert.equal(result.restored,'Earlier override');
  assert.equal(result.divText,'Editable div');
  assert.equal(result.mapText,undefined);
  assert.equal(result.savedFallback,'Saved fallback');
  assert.equal(result.migrated,'Legacy value');
  assert.deepEqual(result.exposed,['text']);
});
