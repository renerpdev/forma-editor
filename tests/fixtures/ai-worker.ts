import { env } from 'cloudflare:workers';
import worker from '../../cloud/worker';
import { aiSectionKind, type AiPageOutline, type AiSectionKind } from '../../shared/aiGeneration';
import { siteGenerationGuidance, siteImageGuidance } from '../../cloud/skills/siteGenerationSkills';

const answer = (output: object) => Response.json({
  status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(output) }] }],
});
const callId = 'call_forma_smoke';
const label = 'Estudio Nido';
const shellLayout = { part: 'group', style: { display: 'flex', 'justify-content': 'space-between', padding: '24px' },
  mobile: { 'flex-direction': 'column' }, children: [{ part: 'brand' }, { part: 'nav' }] };
const artDirection = 'Fotografía documental cálida, luz lateral sobre arcilla y roble, con encuadres cercanos.';
const livingRoom = { prompt: 'Wide interior of a lived-in home with raking light on a linen bench',
  alt: 'Sala de estar con luz natural' };
const oakJoint = { prompt: 'Close view of an oak joint meeting a chalk white wall', alt: 'Encuentro de roble y cal',
  aspect: 'portrait', referenceCrop: [8, 20, 38, 70] };
const ceramics = { prompt: 'A single ceramic bowl on a low oak table, soft side light', alt: 'Cuenco de arcilla sobre la mesa baja' };
const readingCorner = { prompt: 'Window seat in a quiet reading corner, seen at eye level', alt: 'Rincón de lectura junto a la ventana' };

function pageCopy(page: AiPageOutline, textOnly: boolean) {
  return page.sections.map((section, index) => {
    switch (aiSectionKind(section)) {
      case 'hero': return { heading: 'Diseño para vivir mejor', body: 'Espacios para vivir <b>a medida</b>.',
        action: 'Ver proyectos', ...(page.path === '/' && {actionPath:'/nuestro-trabajo/'}), items: [], ...(!textOnly && { visual: livingRoom }) };
      case 'gallery': return { heading: 'La casa en sus detalles', body: 'Cómo se encuentran la madera, la cal y la arcilla en los espacios que habitamos.',
        action: '', items: [
          { heading: 'Roble y cal', body: 'Una junta a ras deja que se lea la veta.', visual: oakJoint },
          { heading: 'Arcilla torneada', body: 'La curva del cuenco recoge la luz de la ventana.', visual: ceramics },
        ] };
      case 'spotlight': return { heading: index === 0 ? 'Proyectos con carácter' : 'Un rincón para la lectura',
        body: 'Un banco junto a la ventana convierte el paso entre dos ambientes en un lugar para quedarse.',
        action: '', items: [], visual: readingCorner };
      case 'features': return { heading: 'Intervenir una vivienda', body: 'Empezamos por lo que ya funciona en tu casa.', action: '',
        items: [{ heading: 'Reformas', body: 'Damos forma a los espacios que ya habitas.' }] };
      case 'process': return { heading: 'Del plano a la obra', body: '', action: '', items: [
        { heading: 'Recorrer', body: 'Dibujamos cómo entra el sol y por dónde circulas.' },
        { heading: 'Ensayar', body: 'Probamos la distribución con planos y muestras.' },
        { heading: 'Construir', body: 'Llevamos las decisiones de material a los detalles de obra.' },
      ] };
      case 'faq': return { heading:'Antes de empezar', body:'', action:'', items:[
        {heading:'¿Qué llevar a la primera charla?',body:'Un plano o fotografías de las habitaciones que quieres cambiar.'},
      ] };
      case 'contact': return { heading: 'Cuéntanos cómo vives', body: 'Describe los usos y las habitaciones que te gustaría repensar.', action: '', items: [] };
      default: return { heading: typeof section === 'object' && !section.kind ? section.name :
        page.path === '/nuestro-trabajo/' ? 'Proyectos con carácter' : 'Preparar una consulta',
        body: 'Una conversación sobre la casa y la vida que tiene lugar en ella.', action:'', items:[] };
    }
  });
}

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  if (request.headers.get('Authorization') !== 'Bearer forma-smoke-provider-key')
    return new Response('Unexpected provider credential', { status: 502 });
  const payload = await request.json<any>();
  if (request.url === 'https://api.openai.com/v1/images/generations' || request.url === 'https://api.openai.com/v1/images/edits') {
    const sectionEdit = payload.prompt.includes('designSectionImage');
    if (request.url.endsWith('/edits') && !/^data:image\/(png|webp);base64,/.test(payload.images?.[0]?.image_url ?? ''))
      return new Response('The raster reference is missing at the image provider', { status: 400 });
    if (payload.prompt.includes(oakJoint.prompt) && payload.size !== '1024x1536')
      return new Response('The artwork lost its portrait framing', { status: 400 });
    if (payload.model !== 'gpt-image-2.6-sunburst' || payload.output_format !== 'jpeg')
      return new Response('Unexpected image model configuration', { status: 400 });
    if (!payload.prompt.includes(siteImageGuidance) || payload.prompt.includes(siteGenerationGuidance) ||
      (!sectionEdit && !payload.prompt.includes(artDirection)) || payload.prompt.includes('private-skill-'))
      return new Response('Unexpected still-image skill context', { status: 400 });
    const home = payload.prompt.includes('Section: Inicio.');
    if (home) await new Promise(resolve => setTimeout(resolve, 1300));
    const { ASSETS, FIXTURE_IMAGES } = env as { ASSETS: Fetcher; FIXTURE_IMAGES: ImagesBinding };
    const file = payload.prompt.includes(oakJoint.prompt) || payload.prompt.includes('spool of bookbinding thread') ? 'architecture' :
      payload.prompt.includes(ceramics.prompt) ? 'plantillas/alisio-brujula' :
      payload.prompt.includes(readingCorner.prompt) || payload.prompt.includes('bookbinding studio') ? 'plantillas/yunque-sala' : 'interior';
    const image = await ASSETS.fetch(new Request('http://localhost/media/' + file + '.webp'));
    if (!image.ok || !image.body) return new Response('Image fixture unavailable', { status: 502 });
    // The mock provider returns the requested JPEG even though the local source is WebP.
    const jpeg = await FIXTURE_IMAGES.input(image.body).output({ format: 'image/jpeg', quality: 80 });
    return Response.json({ data: [{ b64_json: Buffer.from(await jpeg.response().arrayBuffer()).toString('base64') }] });
  }
  if (request.url !== 'https://api.openai.com/v1/responses') return new Response('Unexpected outbound request', { status: 502 });
  if (payload.model !== 'gpt-6.2-sol' || payload.store !== false || payload.reasoning?.effort !== 'medium')
    return new Response('Unexpected provider configuration', { status: 400 });
  const tool = payload.tools[0].name;
  const designing = tool === 'get_section_catalog' || tool === 'get_site_outline';
  const editing = tool === 'get_design_context';
  if (['# Site design', '# Site motion'].some(heading => payload.instructions.includes(heading) !== (designing || editing)) ||
    payload.instructions.includes('private-skill-') || JSON.stringify(payload).includes('private-skill-unselected'))
    return new Response('Skills outside their expected instruction level or generation scope', {status:400});
  const output = payload.input.find((item: any) => item.type === 'function_call_output');
  const user = payload.input.find((item: any) => item.role === 'user')?.content;
  if (!user || !payload.input.some((item: any) => item.role === 'developer' && typeof item.content === 'string' && /\bJSON\b/i.test(item.content)))
    return Response.json({ error: { type: 'invalid_request_error', param: 'input' } }, { status: 400 });
  if (!output) {
    return Response.json({
      status: 'completed', output: [
        { type: 'reasoning', id: 'rs_forma_smoke', encrypted_content: 'reasoning-fixture' },
        { type: 'function_call', call_id: callId, name: tool, arguments: '{}' },
      ],
    });
  }
  if (output.call_id !== callId || !payload.input.some((item: any) => item.type === 'reasoning' && item.encrypted_content === 'reasoning-fixture'))
    return new Response('Missing reasoning or tool context', { status: 400 });
  const context = JSON.parse(output.output);
  if (editing) {
    const request = JSON.parse(user[0].text);
    const selected = context.nodes.find((node: any) => node.id === context.selection), footer = context.nodes.find((node: any) => node.tag === 'footer');
    if (!footer || context.page.name !== 'Inicio') return new Response('Incomplete active page context', { status: 400 });
    const byHtmlId = (id: string) => context.nodes.find((node: any) => node.htmlId === id)?.id;
    if (request.designRequest.startsWith('Haz las cards de Categorías')) {
      if (!context.motion?.properties?.rotationY || !context.motion?.presets?.typewriter || !byHtmlId('paper-description'))
        return new Response('Missing motion catalog or editable card descriptions', { status: 400 });
      return answer({ message: 'Preparé las dos caras y ajusté el diseño.', operations: [
        { kind: 'set-style', target: byHtmlId('categories'), device: 'desktop', styles: { gap: '8px' } },
        ...['paper', 'wood'].flatMap(key => [
          { kind: 'set-style', target: byHtmlId('category-' + key), device: 'desktop', styles: { 'border-radius': '20px', 'min-height': '180px' } },
          { kind: 'make-flip-card', target: byHtmlId('category-' + key), description: { target: byHtmlId(key + '-description') } },
        ]),
      ] });
    }
    if (request.designRequest.startsWith('Agrega máquina de escribir')) {
      return answer({ message: 'Preparé la animación del título.', operations: [
        { kind: 'apply-motion-preset', target: byHtmlId('category-title'), preset: 'typewriter', trigger: 'click' },
      ] });
    }
    if (request.designRequest.startsWith('Cambia la foto de Papel')) {
      return answer({ message: 'Preparé una imagen nueva.', operations: [
        { kind: 'replace-image', target: byHtmlId('category-photo'), visual: {
          prompt: 'Warm editorial photograph of a bookbinding studio, cut paper and linen on a workbench',
          alt: 'Taller de encuadernación', aspect: 'landscape',
        } },
        { kind: 'insert-image', position: { target: byHtmlId('categories'), side: 'after' }, visual: {
          prompt: 'Close-up of a spool of bookbinding thread on plain linen', alt: 'Hilo de encuadernación', aspect: 'square',
        } },
      ] });
    }
    const motion = { name: 'Entrada de madera', trigger: 'click', actions: [
      { property: 'y', from: 18, to: 0, start: 0, duration: .7, ease: 'power2.out' },
      { property: 'opacity', from: 55, to: 100, start: 0, duration: .7, ease: 'power2.out' },
    ] };
    if (request.designRequest.startsWith('Crea una animación Entrada de madera')) {
      if (selected?.htmlId !== 'site-title') return new Response('Missing selected animation target', { status: 400 });
      return answer({ message: 'Propuse una animación al hacer clic.', operations: [{ kind: 'create-interaction', target: selected.id, interaction: motion }] });
    }
    if (request.designRequest.includes('dure 1.2 segundos') || request.designRequest.startsWith('Elimina la interacción Entrada de madera')) {
      const existing = selected?.interactions?.find((item: any) => item.name === motion.name);
      if (!existing || existing.actions?.[0]?.duration !== (request.designRequest.startsWith('Elimina') ? 1.2 : .7))
        return new Response('Missing authored interaction in design context', { status: 400 });
      const operation = request.designRequest.startsWith('Elimina')
        ? { kind: 'remove-interaction', target: selected.id, interaction: existing.id }
        : { kind: 'update-interaction', target: selected.id, interaction: existing.id,
            changes: { actions: motion.actions.map(action => ({ ...action, duration: 1.2 })) } };
      return answer({ message: 'Preparé el ajuste de la interacción.', operations: [operation] });
    }
    if (request.designRequest.startsWith('Propuesta de validación de una interacción ajena')) {
      return answer({ message: 'Propuesta fuera del diseño activo.', operations: [
        { kind: 'create-interaction', target: 'foreign-element', interaction: motion },
      ] });
    }
    if (request.designRequest.startsWith('Actualiza Espaciado del hero')) {
      const variable = context.variables.find((item: any) => item.name === 'Espaciado del hero');
      if (!variable || selected?.htmlId !== 'site-title') return new Response('Missing structural or variable target', { status: 400 });
      return answer({ message: 'Preparé el ajuste de la variable y la copia del título.', operations: [
        { kind: 'update-variable', variable: variable.id, changes: { name: 'Ritmo', value: '32px' } },
        { kind: 'duplicate-element', target: selected.id },
        { kind: 'move-element', target: selected.id, position: { target: footer.id, side: 'after' } },
        { kind: 'rename-element', target: selected.id, name: 'Título final' },
      ] });
    }
    if (request.designRequest.includes('Poné el título en Grid')) {
      if (selected?.htmlId !== 'site-title') return new Response('The selected title was lost', { status: 400 });
      return answer({ message: 'Cambio de Grid.', operations: [{ kind: 'set-style', target: selected.id, device: 'desktop', styles: { display: 'grid' } }] });
    }
    if (request.designRequest.includes('Cambiá el título a H2')) {
      const title = context.nodes.find((node: any) => node.htmlId === 'site-title');
      if (!title) return new Response('The current draft did not include the heading', { status: 400 });
      return answer({ message: 'Ajusté el nivel y el texto del título en la propuesta.', operations: [
        { kind: 'set-content', target: title.id, field: 'heading', value: 'h2' },
        { kind: 'set-content', target: title.id, field: 'text', value: 'Madera a medida' },
      ] });
    }
    if (request.designRequest.includes('una instancia')) {
      const component = context.components.find((node: any) => node.name === 'El taller');
      if (!component) return new Response('The reusable section is missing from the library', { status: 400 });
      return answer({ message: 'Agregué una propuesta para insertar El taller.', operations: [
        { kind: 'insert-component', component: component.id, position: { target: footer.id, side: 'after' } },
      ] });
    }
    if (selected?.htmlId !== 'site-hero' || !context.collections.some((collection: any) => collection.id === 'base') ||
      !user.some((part: any) => part.type === 'input_image' && part.detail === 'high' && part.image_url.startsWith('data:image/png;base64,')))
      return new Response('The live selected hero, variables or visual reference were lost', { status: 400 });
    return answer({ message: 'Preparé el espaciado del hero en móvil y la sección El taller.', operations: [
      { kind: 'create-variable', ref: 'hero-spacing', collection: 'base', name: 'Espaciado del hero', group: 'Sección', type: 'size', value: '24px' },
      { kind: 'set-style', target: selected.id, device: 'mobile', styles: { 'padding-top': { variable: 'hero-spacing' } } },
      { kind: 'insert-section', position: { target: footer.id, side: 'before' }, name: 'El taller', reusableName: 'El taller', motion: 'rise', section: {
        heading: 'El taller', body: 'Trabajamos la madera a mano en un espacio abierto a las visitas.', action: '', items: [],
        visual: { prompt: 'Warm editorial photograph of the studio oak workbench', alt: 'Banco de trabajo de roble', aspect: 'landscape' },
        layout: { part: 'group', style: { display: 'grid', 'grid-template-columns': '1fr 1.2fr', gap: '28px', padding: '32px', 'background-color': '#e7ded0' },
          mobile: { padding: '18px' }, children: [{ part: 'intro' }, { part: 'image', style: { width: '100%', height: 'auto' } }] },
      } },
    ] });
  }
  let custom = false;
  let textOnly = false;
  let landing = false;
  if (designing) {
    const input = JSON.parse(user[0].text);
    if (!Array.isArray(input.selectedSkills) || typeof input.brief !== 'string')
      return new Response('Missing manual selection', {status:400});
    custom = input.selectedSkills.length > 0;
    textOnly = input.brief.includes('sin imágenes');
    landing = input.brief.includes('landing de una sola página');
    if (custom && (input.selectedSkills.length !== 2 || !input.selectedSkills[0].markdown.includes('private-skill-personal-v1') ||
      !input.selectedSkills[1].markdown.includes('private-skill-brand-v1') || JSON.stringify(input.selectedSkills).includes('private-skill-brand-v2')))
      return new Response('Wrong skills or revisions', {status:400});
    if (tool === 'get_site_outline' && custom !== (input.direction?.heroLayout === 'image-left'))
      return new Response('The page lost the approved art direction', {status:400});
  }
  if (tool === 'read_forma_guide') {
    const input = JSON.parse(user[0].text);
    if (!Array.isArray(context) || !context.some(article => article.title === 'Cuadrícula' && article.text.includes('repeat(3, minmax(0, 1fr))')) ||
      JSON.stringify(input).includes('private-assistant-fixture')) return new Response('Unexpected guide context', { status: 400 });
    if (input.question === '¿Qué pregunté antes?')
      return answer({ answer: 'Tu consulta anterior fue «' + input.history.at(-1)?.question + '».' });
    if (input.question === '¿Cómo ajusto el elemento de esta captura?') {
      if (!user.some((part: any) => part.type === 'input_image')) return new Response('Missing user attachment', { status: 400 });
      return answer({ answer: 'Recibí la captura. Abre Ajustes en el inspector derecho.' });
    }
    return answer({ answer: input.guide[0]?.text || '¿Qué elemento o ajuste de Forma quieres consultar?' });
  }
  if (tool === 'get_section_catalog') {
    if (!context.sections.hero || !context.direction.motion.includes('fade') ||
      (custom && !user.some((item: any) => item.type === 'input_image' && item.detail === 'high' && item.image_url.startsWith('data:image/png;base64,'))))
      return new Response('Missing site reference or catalog', { status: 400 });
    const direction = { heroLayout: textOnly ? 'text' : custom ? 'image-left' : 'stacked', featureLayout: custom ? 'rows' : 'cards',
      spacing: custom ? 'spacious' : 'balanced', typography: custom ? 'book' : 'sans', motion: textOnly ? 'none' : custom ? 'fade' : 'rise',
      palette:{surface:'#faf4e8',text:'#252119',accent:'#704525'}, ...(!textOnly && { imageStyle: artDirection }) };
    const home = { name:'Inicio', path:'/', purpose:'Conocer el trabajo del estudio y decidir si su forma de habitar encaja con la de mi familia.',
      sections: textOnly ? ['hero','features'] : ['hero','gallery','features'] };
    const pages = landing ? [{ ...home, sections:['hero','spotlight','process','contact'] }] : [home,
      { name:'Nuestro trabajo', path:'/nuestro-trabajo/', purpose:'Examinar las decisiones de distribución, materiales y luz de una intervención.',
        sections:[textOnly ? 'content' : 'spotlight','process'] },
      { name:'Consultas', path:'/consultas/', purpose:'Preparar un primer encuentro y saber qué información llevar sobre mi vivienda.', sections:['content','contact'] },
    ];
    const sectionNames: Partial<Record<AiSectionKind, string>> = { hero: 'Apertura', gallery: 'Detalle de los materiales', features: 'Encargos',
      content: 'Notas de trabajo', spotlight: 'Una casa por dentro', process: 'Del dibujo a la obra', contact: 'Primera conversación' };
    const outline = pages.map(page => ({ ...page, sections: page.sections.map(id => {
      const kind = id as AiSectionKind;
      return { name: sectionNames[kind]!, kind };
    }) }));
    return answer({ name:label, summary:'Interiores para la vida diaria, contados desde la luz natural y el detalle material.',
      language:'es', theme:'editorial', direction, pages:outline, designNotes:'Maqueta de un estudio de interiores, con un recorrido por materiales y luz.',
      shell: { header: shellLayout, footer: shellLayout },
      scope: landing ? {kind:'single-page', evidence:JSON.parse(user[0].text).brief} : {kind:'multi-page'},
      ...(textOnly && {imageLimit:{ count:0, evidence:JSON.parse(user[0].text).brief }}) });
  }
  if (tool === 'get_site_outline') {
    const page = (JSON.parse(user[0].text) as { page: AiPageOutline }).page;
    if (page.path !== '/') await new Promise(resolve => setTimeout(resolve, 3400));
    const sections = pageCopy(page, textOnly);
    if (landing && sections[0]) { sections[0].action = 'Conocer el proceso'; delete sections[0].actionPath; }
    return answer({ description:context.summary, sections: sections.map(section => ({ ...section, layout: {
      part: 'group', style: section.visual ? { display: 'grid', 'grid-template-columns': '1fr 1fr', padding: '24px', gap: '24px' } : { padding: '24px' },
      children: [{ part: 'intro' }, ...(section.visual ? [{ part: 'image', style: { order: '-1', 'object-fit': 'cover' }, mobile: { order: '0' } }] : []),
        ...(section.items?.length ? [{ part: 'items' }] : [])],
    } })),
      ...(textOnly && {imageLimit:{ count:0, evidence:JSON.parse(user[0].text).brief }}) });
  }
  if (tool === 'get_collection_fields' && context.fields.some((field: any) => field.key === 'title')) {
    if (Object.hasOwn(context, 'entries') || Object.hasOwn(context, 'apiKey'))
      return new Response('Unexpected private context', { status: 400 });
    return answer({ values: { title: 'Una casa para el otoño', notes: '<p>Materiales <b>cálidos</b> y luz natural.</p>', extra: 'Ignored field' } });
  }
  return new Response('Unknown fixture operation', { status: 400 });
};

export default worker;
