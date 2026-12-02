import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type Ref } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, ImageIcon, Layers2, LoaderCircle, Sparkles } from 'lucide-react';
import {
  aiBriefLimit, aiPageVisuals, aiSiteReferenceBytes, aiThemes, readAiPage, readAiPlan, type AiPageDesign, type AiPageOutline, type AiSiteDirection,
  type AiSiteImages, type AiSitePlan, type AiTheme, type AiVisualBrief,
} from '../shared/aiGeneration';
import type { SiteSkillRef, SiteSkillSummary } from '../shared/siteSkills';
import { createSite, type AccountWorkspace } from './accountStore';
import type { NavigationGuard } from './accountRoutes';
import { AiDirectionSummary } from './AiDirectionSummary';
import { AiImageField } from './AiImageField';
import { AiSiteCanvas } from './AiSiteCanvas';
import { AiSiteOutline } from './AiSiteOutline';
import { artworkReference, generateAiOutline, generateAiPage, generateAiSiteImage, readAiReference } from './aiClient';
import { aiThemeLabels, changeAiTheme, generatedSiteBackup } from './aiSiteProject';
import { refreshWorkspace } from './cloudClient';
import SiteSkillLibrary from './SiteSkillLibrary';
import { sameSkillSelection } from './siteSkillClient';
import './aiSiteBuilder.css';

const steps = [
  ['brief', 'Descripción'], ['outline', 'Estructura'], ['design', 'Diseño'],
] as const;
type Step = (typeof steps)[number][0];
type ThemeStyle = Pick<AiSiteDirection, 'palette' | 'typography'>;
type Proposal = { plan: AiSitePlan; skillRefs: SiteSkillRef[]; themeStyles?: Partial<Record<AiTheme, ThemeStyle>> };
function themeStyle(direction?: AiSiteDirection): ThemeStyle {
  return { ...(direction?.palette && { palette: direction.palette }), ...(direction?.typography && { typography: direction.typography }) };
}

function withoutKey<T>(entries: Record<string, T>, key: string) {
  const remaining = { ...entries };
  delete remaining[key];
  return remaining;
}

const examples = [
  ['Estudio creativo', 'Un estudio creativo independiente. Quiero mostrar proyectos, explicar cómo trabajamos y recibir consultas. Busco un estilo editorial.'],
  ['Negocio local', 'Un negocio de barrio. Quiero presentar lo que ofrecemos y facilitar que nos visiten. Prefiero una estética cálida y sencilla.'],
  ['Producto digital', 'Un producto digital para equipos pequeños. Quiero explicar el problema que resuelve, sus funciones y cómo empezar. Busco un estilo claro y moderno.'],
] as const;

export function AiSiteBuilder({ workspace, folderId, imageAvailable, navRef, onCancel, onCreated }: {
  workspace: AccountWorkspace; folderId?: string; imageAvailable: boolean; navRef: Ref<NavigationGuard>;
  onCancel: () => void; onCreated: (id: string, workspace: AccountWorkspace) => void;
}) {
  const [step, setStep] = useState<Step>('brief');
  const [prompt, setPrompt] = useState('');
  const [reference, setReference] = useState<File>();
  const [skills, setSkills] = useState<SiteSkillSummary[]>([]);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [skillNotice, setSkillNotice] = useState('');
  const [proposal, setProposal] = useState<Proposal>();
  const [selectedTheme, setSelectedTheme] = useState<AiTheme>();
  const [outlinePath, setOutlinePath] = useState('/');
  const [previewPath, setPreviewPath] = useState<string>();
  const [excluded, setExcluded] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, AiPageDesign>>({});
  const [images, setImages] = useState<AiSiteImages>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [imageErrors, setImageErrors] = useState<Record<string, Record<string, string>>>({});
  const [error, setError] = useState('');
  const [operation, setOperation] = useState<'plan' | 'pages' | 'save'>();
  const pending = useRef<AbortController>(null);
  const currentExclusions = useRef(excluded);
  const saved = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const plan = proposal?.plan;
  const outlinePage = plan?.pages.find(page => page.path === outlinePath) ?? plan?.pages[0];
  const themed = useMemo(() => {
    if (!proposal) return;
    const active = changeAiTheme(proposal.plan, selectedTheme ?? proposal.plan.theme);
    const style = proposal.themeStyles?.[active.theme];
    return style ? { ...active, direction: { ...active.direction, ...style } } : active;
  }, [proposal, selectedTheme]);
  const included = useMemo(() => themed && ({ ...themed, pages: themed.pages.filter(page => !excluded.includes(page.path)) }), [themed, excluded]);
  const unfinished = included?.pages.filter(page => !drafts[page.path]) ?? [];
  const completed = (included?.pages.length ?? 0) - unfinished.length;
  const imageSlots = useMemo(() => {
    if (!imageAvailable || !included) return [];
    return included.pages.flatMap(page => {
      const draft = drafts[page.path];
      return draft ? aiPageVisuals(page, draft, included.direction).map(({ key }) => ({ path: page.path, key })) : [];
    });
  }, [imageAvailable, included, drafts]);
  const missingImages = imageSlots.filter(({ path, key }) => !images[path]?.[key]);
  const currentPreview = previewPath && included?.pages.some(page => page.path === previewPath) ? previewPath :
    included?.pages.find(page => !!drafts[page.path])?.path ?? '/';
  const folder = workspace.folders?.find(item => item.id === folderId);
  const hasDraft = !!(prompt.trim() || reference || plan || skills.length);

  useEffect(() => () => pending.current?.abort(), []);
  useLayoutEffect(() => { currentExclusions.current = excluded; }, [excluded]);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [step]);
  useEffect(() => {
    if (!hasDraft) return;
    const warn = (event: BeforeUnloadEvent) => { if (!saved.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDraft]);
  useImperativeHandle(navRef, () => ({
    async beforeLeave() {
      if (saved.current) return;
      if (operation === 'save') return false;
      if (hasDraft && !window.confirm('¿Salir y descartar el borrador de este sitio?')) return false;
      pending.current?.abort();
    },
  }), [operation, hasDraft]);

  function start(next: NonNullable<typeof operation>) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setOperation(next);
    setError('');
    return controller;
  }
  function finish(controller: AbortController) {
    if (pending.current !== controller) return;
    pending.current = null;
    setOperation(undefined);
  }
  function stop() {
    if (!pending.current || operation === 'save') return;
    pending.current.abort();
    finish(pending.current);
  }

  function clearOutputs() {
    setPreviewPath(undefined);
    setDrafts({});
    setImages({});
    setFailed({});
    setImageErrors({});
  }

  function clearDesign() {
    clearOutputs();
    setSelectedTheme(undefined);
    setOutlinePath('/');
    setExcluded([]);
  }

  function chooseSkills(next: SiteSkillSummary[]) {
    setSkills(next);
    if (sameSkillSelection(skills, next)) return;
    if (plan) setSkillNotice('Cambiaste las skills. Genera otra estructura para aplicarlas.');
    setProposal(undefined);
    clearDesign();
    setError('');
    setStep('brief');
  }

  async function describe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!prompt.trim() && !reference) return;
    const controller = start('plan');
    if (!controller) return;
    try {
      const skillRefs = skills.map(({ id, revision }) => ({ id, revision }));
      const image = await readAiReference(reference);
      const result = readAiPlan(await generateAiOutline(workspace.id, { prompt: prompt.trim(), image, skillRefs }, controller.signal));
      if (controller.signal.aborted) return;
      if (!result) throw new Error('No se recibió una estructura válida para el sitio.');
      setProposal({ plan: result, skillRefs });
      clearDesign();
      setSkillNotice('');
      setStep('outline');
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'No se pudo generar la estructura.');
    } finally { finish(controller); }
  }

  function changeOutline(next: AiSitePlan) {
    const retained = new Set(next.name === plan?.name ? next.pages.filter(page => plan.pages.some(previous =>
      previous === page || (previous.path === page.path && JSON.stringify(previous) === JSON.stringify(page))))
      .map(page => page.path) : []);
    function keepRetained<T>(byPath: Record<string, T>) {
      return Object.fromEntries(Object.entries(byPath).filter(([path]) => retained.has(path)));
    }
    setProposal(previous => previous && { ...previous, plan: next });
    setExcluded(previous => previous.filter(path => next.pages.some(page => page.path === path)));
    setDrafts(keepRetained);
    setImages(keepRetained);
    setFailed(keepRetained);
    setImageErrors(keepRetained);
    setPreviewPath(undefined);
    setError('');
  }

  function changeDirection(direction: AiSiteDirection) {
    if (!proposal || !themed) return;
    const { plan } = proposal;
    if (themed.theme === plan.theme) {
      setProposal({ ...proposal, plan: { ...plan, direction } });
    } else {
      // Layout and photography apply to every theme. Each theme keeps its own palette and typeface.
      const { palette, typography, ...layout } = direction;
      setProposal({
        ...proposal, plan: { ...plan, direction: { ...layout, ...themeStyle(plan.direction) } },
        themeStyles: { ...proposal.themeStyles, [themed.theme]: themeStyle(direction) },
      });
    }
    clearOutputs();
    setError('');
  }

  async function generatePages() {
    const checked = readAiPlan(included);
    if (!checked || !proposal) { setError('Revisa los nombres del sitio, sus páginas y sus secciones.'); return; }
    const todo = checked.pages.filter(page => !drafts[page.path] || missingImages.some(slot => slot.path === page.path));
    setStep('design');
    setError('');
    if (!todo.length) return;
    const controller = start('pages');
    if (!controller) return;
    const { signal } = controller;
    const approvedPlan = checked;
    const { skillRefs } = proposal;
    try {
      const image = await readAiReference(reference);
      const brief = { prompt: prompt.trim(), image, skillRefs };
      const imageQueue: (AiVisualBrief & { page: AiPageOutline; key: string })[] = [];
      const imageWorkers: Promise<void>[] = [];
      let activeImageWorkers = 0;
      async function generateQueuedImages() {
        activeImageWorkers++;
        try {
          while (imageQueue.length && !signal.aborted) {
            const { page, key, prompt, aspect, referenceCrop, useReference } = imageQueue.shift()!;
            const { path } = page;
            if (currentExclusions.current.includes(path)) continue;
            if (imageErrors[path]?.[key]) setImageErrors(previous => ({ ...previous, [path]: withoutKey(previous[path], key) }));
            try {
              const guide = await artworkReference(reference, image, { referenceCrop, useReference });
              const asset = await generateAiSiteImage(workspace.id, {
                prompt: 'Section: ' + page.name + '. ' + prompt, imageStyle: approvedPlan.direction?.imageStyle, skillRefs, image: guide, aspect,
              }, signal);
              if (!signal.aborted) setImages(previous => ({ ...previous, [path]: { ...previous[path], [key]: asset } }));
            } catch (cause) {
              if (!signal.aborted) setImageErrors(previous => ({
                ...previous, [path]: { ...previous[path], [key]: cause instanceof Error ? cause.message : 'No se pudo generar la imagen.' },
              }));
            }
          }
        } finally { activeImageWorkers--; }
      }
      function queueImages(page: AiPageOutline, design: AiPageDesign) {
        if (!imageAvailable || signal.aborted || currentExclusions.current.includes(page.path)) return;
        for (const slot of aiPageVisuals(page, design, approvedPlan.direction)) {
          if (!images[page.path]?.[slot.key]) imageQueue.push({ page, ...slot });
        }
        while (!signal.aborted && imageQueue.length && activeImageWorkers < 2) imageWorkers.push(generateQueuedImages());
      }
      let cursor = 0;
      async function worker() {
        while (!signal.aborted && cursor < todo.length) {
          const page = todo[cursor++];
          if (currentExclusions.current.includes(page.path)) continue;
          if (failed[page.path]) setFailed(previous => withoutKey(previous, page.path));
          try {
            const existing = drafts[page.path];
            const result = existing ?? readAiPage(await generateAiPage(workspace.id, brief, approvedPlan, page.path, signal), page.sections.length);
            if (!result) throw new Error('No se recibió un diseño válido para esta página.');
            if (!signal.aborted) {
              if (!existing) {
                setDrafts(previous => ({ ...previous, [page.path]: result }));
                setPreviewPath(previous => previous ?? page.path);
              }
              queueImages(page, result);
            }
          } catch (cause) {
            if (!signal.aborted)
              setFailed(previous => ({ ...previous, [page.path]: cause instanceof Error ? cause.message : 'No se pudo generar esta página.' }));
          }
        }
      }
      await Promise.all([worker(), worker()]);
      await Promise.all(imageWorkers);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'No se pudo generar el diseño.');
    } finally { finish(controller); }
  }

  async function save() {
    const checked = readAiPlan(included);
    if (!checked || unfinished.length) return;
    const controller = start('save');
    if (!controller) return;
    try {
      const currentWorkspace = await refreshWorkspace(workspace.id);
      if (currentWorkspace.role !== 'admin' || currentWorkspace.archivedAt) throw new Error('Necesitas administrar este espacio para crear un sitio.');
      const current = generatedSiteBackup(checked, drafts, images);
      const result = await createSite(workspace.id, checked.name, { current }, folderId);
      saved.current = true;
      onCreated(result.site.id, result.workspace);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo crear el sitio.'); }
    finally { finish(controller); }
  }
  const working = operation === 'plan' || operation === 'pages';
  const skillPicker = <section className="ai-skill-field" aria-label="Skills para este sitio">
    <div><h2>Skills para este sitio</h2>
      <button type="button" className="button secondary" disabled={!!operation} aria-haspopup="dialog" onClick={() => setSkillsOpen(true)}>
        <BookOpen size={14} />{step === 'brief' ? 'Elegir skills' : 'Cambiar skills'}
      </button>
    </div>
    <p>{skills.length > 0 ? skills.map(skill => skill.name).join(' · ') : 'Puedes añadir instrucciones de tu biblioteca.'}</p>
    {step === 'brief' && <p>Forma aplica sus skills de diseño y animación en cada sitio generado.</p>}
  </section>;
  return <main className="ai-builder" aria-label="Crear sitio con IA">
    <header className="ai-builder-top">
      <button type="button" className="button secondary" onClick={onCancel} disabled={operation === 'save'}><ArrowLeft size={15} />Volver a sitios</button>
      <span className="ai-builder-brand"><Layers2 size={20} />Crear sitio con IA</span>
      <span className="ai-builder-space" data-control-tip={folder ? workspace.name + ' / ' + folder.name : workspace.name}>
        {workspace.name}{folder && ' / ' + folder.name}
      </span>
    </header>
    <div className="ai-builder-layout">
      <aside className="ai-builder-panel" aria-label="Asistente de sitio">
        <ol className="ai-steps" aria-label="Pasos para crear el sitio">
          {steps.map(([id, label], index) => <li key={id} aria-current={step === id ? 'step' : undefined}><span>{index + 1}</span>{label}</li>)}
        </ol>
        {step === 'brief' ? <form className="ai-builder-form" onSubmit={describe}>
          <div className="ai-step-title"><h1 ref={heading} tabIndex={-1}>Describe tu sitio</h1>
            <p>Cuéntanos qué haces, a quién va dirigido el sitio y qué te gustaría que hicieran las personas que lo visiten.</p></div>
          <label className="field"><span className="field-label">Descripción del sitio</span>
            <textarea required={!reference} rows={8} maxLength={aiBriefLimit} value={prompt} disabled={working}
              placeholder="Quiero un sitio para…" onChange={event => { setPrompt(event.target.value); setError(''); }} />
            <small className="ai-count">{prompt.length} / {aiBriefLimit}</small>
          </label>
          <div className="ai-examples" role="group" aria-label="Ideas para empezar">
            {examples.map(([label, text]) => <button type="button" className="button secondary" key={label} disabled={working || !!prompt.trim()}
              onClick={() => setPrompt(text)}>{label}</button>)}
          </div>
          <AiImageField file={reference} onChange={setReference} disabled={working} maxBytes={aiSiteReferenceBytes} />
          {skillPicker}
          {skillNotice && <p role="status" className="muted-note">{skillNotice}</p>}
          {error && <p role="alert" className="form-error">{error}</p>}
          <div className="ai-builder-actions">
            {working && <button className="button secondary" type="button" onClick={stop}>Detener</button>}
            <button className="button primary" type="submit" disabled={working || (!prompt.trim() && !reference)}>
              {working ? <LoaderCircle className="ai-progress-icon" size={16} /> : <Sparkles size={16} />}Generar estructura
            </button>
          </div>
        </form> : plan && (step === 'outline' && outlinePage ? <div className="ai-builder-form">
          <div className="ai-step-title"><h1 ref={heading} tabIndex={-1}>Organiza las páginas</h1><p>{plan.summary}</p></div>
          <AiDirectionSummary direction={themed?.direction} designNotes={plan.designNotes} theme={themed?.theme ?? plan.theme} hasPages={Object.keys(drafts).length > 0}
            onChange={changeDirection} />
          {skillPicker}
          <AiSiteOutline plan={plan} selected={outlinePage} onSelect={setOutlinePath} onChange={changeOutline} />
          {error && <p role="alert" className="form-error">{error}</p>}
          <div className="ai-builder-actions">
            <button className="button secondary" type="button" onClick={() => { setError(''); setStep('brief'); }}>Editar descripción</button>
            <button className="button primary" type="button" onClick={() => void generatePages()}>Generar diseño<ArrowRight size={15} /></button>
          </div>
        </div> : <div className="ai-builder-form">
          <div className="ai-step-title"><h1 ref={heading} tabIndex={-1}>Revisa el diseño</h1>
            <p>Elige el tema y las páginas que quieras abrir en el editor.</p></div>
          <label className="field"><span className="field-label">Tema</span>
            <select value={selectedTheme ?? plan.theme} disabled={operation === 'save'} onChange={event => setSelectedTheme(event.target.value as AiTheme)}>
              {aiThemes.map(theme => <option key={theme} value={theme}>{aiThemeLabels[theme]}</option>)}
            </select>
          </label>
          <fieldset className="ai-include-pages" disabled={operation === 'save'}>
            <legend>Incluir en el sitio</legend>
            {plan.pages.map(page => <label key={page.path}>
              <input type="checkbox" checked={!excluded.includes(page.path)} disabled={page.path === '/'}
                onChange={event => {
                  const { checked } = event.currentTarget;
                  setExcluded(previous => checked ? previous.filter(path => path !== page.path) : [...previous, page.path]);
                }} />
              <span>{page.name}</span>
            </label>)}
          </fieldset>
          <p className="ai-design-progress" role="status" aria-live="polite">
            {working && <LoaderCircle size={15} className="ai-progress-icon" />}
            {completed} de {included?.pages.length} {included?.pages.length === 1 ? 'página lista' : 'páginas listas'}
          </p>
          {imageSlots.length > 0 && <p className="ai-design-progress" role="status">
            <ImageIcon size={15} />{imageSlots.length - missingImages.length} de {imageSlots.length} {imageSlots.length === 1 ? 'imagen lista' : 'imágenes listas'}
          </p>}
          {error && <p role="alert" className="form-error">{error}</p>}
          <div className="ai-builder-actions">
            {working ? <button className="button secondary" type="button" onClick={stop}>Detener</button> :
              <button className="button secondary" type="button" disabled={operation === 'save'}
                onClick={() => { setError(''); setStep('outline'); }}>Editar estructura</button>}
            {(unfinished.length > 0 || missingImages.length > 0) && !operation && <button className="button secondary" type="button"
              onClick={() => void generatePages()}>Generar pendientes</button>}
            <button className="button primary" type="button" disabled={!!operation || unfinished.length > 0} onClick={() => void save()}>
              {operation === 'save' ? <><LoaderCircle size={15} className="ai-progress-icon" />Creando sitio…</> : <>Crear sitio<ArrowRight size={15} /></>}
            </button>
          </div>
        </div>)}
      </aside>
      <AiSiteCanvas step={step} plan={step === 'design' ? included : plan} drafts={drafts} images={images}
        working={working} failed={failed} imageErrors={imageAvailable ? imageErrors : {}}
        activePath={step === 'design' ? currentPreview : outlinePath} onSelect={step === 'design' ? setPreviewPath : setOutlinePath} />
    </div>
    {skillsOpen && <SiteSkillLibrary workspaceId={workspace.id} workspaceName={workspace.name} onClose={() => setSkillsOpen(false)}
      selection={{ skills, hasPlan: !!plan, onApply: next => { chooseSkills(next); setSkillsOpen(false); }, onDeleted: id => {
        if (skills.some(skill => skill.id === id)) chooseSkills(skills.filter(skill => skill.id !== id));
      } }} />}
  </main>;
}
