import { useMemo, useState } from 'react';
import { Check, FileText, Layers2, LoaderCircle, Monitor, PanelsTopLeft, Smartphone } from 'lucide-react';
import { aiPageVisuals, type AiPageDesign, type AiSiteImages, type AiSitePlan } from '../shared/aiGeneration';
import { aiSectionLabel } from './aiSiteCompositions';
import { aiPagePreview } from './aiSiteProject';
import { bindInertNavigation } from './inertPageDocument';

export function AiSiteCanvas({ step, plan, drafts, images, activePath, onSelect, working, failed, imageErrors }: {
  step: 'brief' | 'outline' | 'design'; plan?: AiSitePlan; drafts: Record<string, AiPageDesign>;
  images: AiSiteImages; activePath?: string; onSelect: (path: string) => void; working: boolean;
  failed: Record<string, string>; imageErrors: Record<string, Record<string, string>>;
}) {
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const page = plan?.pages.find(item => item.path === activePath);
  const draft = page && drafts[page.path];
  const artwork = page && images[page.path];
  const pageErrors = page && imageErrors[page.path];
  const preview = useMemo(() => {
    if (step !== 'design' || !plan || !page || !draft) return {};
    try { return { source: aiPagePreview(plan, page, draft, artwork) }; }
    catch { return { error: 'No se pudo renderizar la página. Puedes abrirla en el editor al crear el sitio.' }; }
  }, [step, plan, page, draft, artwork]);
  return <section className="ai-site-canvas" aria-label="Vista del sitio">
    <header className="ai-canvas-bar">
      <div><PanelsTopLeft size={17} /><h2>{step === 'outline' ? 'Mapa del sitio' : 'Vista del sitio'}</h2></div>
      {step === 'design' && <div className="ai-device-toggle" role="group" aria-label="Dispositivo de vista previa">
        <button className="icon-button" aria-label="Vista de escritorio" aria-pressed={device === 'desktop'} type="button"
          onClick={() => setDevice('desktop')}><Monitor size={16} /></button>
        <button className="icon-button" aria-label="Vista móvil" aria-pressed={device === 'mobile'} type="button"
          onClick={() => setDevice('mobile')}><Smartphone size={16} /></button>
      </div>}
    </header>
    {step === 'brief' || !plan ? <div className="ai-canvas-empty" role="status">
      <div className="ai-page-placeholder" aria-hidden="true"><div /><div><Layers2 size={38} /></div><div><i /><i /><i /></div></div>
      {working ? <p><LoaderCircle className="ai-progress-icon" size={16} />Preparando la estructura…</p>
        : <p>La estructura de tu sitio aparecerá aquí.</p>}
    </div> : step === 'outline' ? <div className="ai-outline-canvas">
      {plan.pages.map(item => <article key={item.path} className="ai-page-outline" data-current={item.path === activePath || undefined}>
        <button type="button" aria-pressed={item.path === activePath} onClick={() => onSelect(item.path)}>
          <FileText size={15} /><span><strong>{item.name || 'Página sin nombre'}</strong><small>{item.path}</small></span>
        </button>
        <ol>
          {item.sections.map((section, index) => <li key={index}><PanelsTopLeft size={14} />{aiSectionLabel(section)}</li>)}
        </ol>
      </article>)}
    </div> : <div className="ai-live-canvas">
      <div>
        <div className="ai-preview-pages" role="group" aria-label="Páginas de la vista previa">
          {plan.pages.map(item => <button type="button" key={item.path} className="button secondary" aria-pressed={item.path === activePath}
            onClick={() => onSelect(item.path)}>
            {drafts[item.path] ? <Check size={14} /> : <FileText size={14} />}
            {item.name}
          </button>)}
        </div>
        {page && draft && pageErrors && aiPageVisuals(page, draft, plan.direction).map(({ key, sectionIndex, itemIndex, alt }) => {
          if (!pageErrors[key]) return null;
          const section = draft.sections[sectionIndex];
          const subject = itemIndex === undefined ? section.heading : section.items[itemIndex].heading || alt;
          return <p key={key} className="ai-image-error" role="status">Imagen de «{subject}». {pageErrors[key]}</p>;
        })}
      </div>
      {preview.source && page ? <div className={'ai-preview-frame ' + device}>
        <iframe title={'Vista previa de ' + page.name} srcDoc={preview.source} sandbox="allow-same-origin" referrerPolicy="no-referrer"
          onLoad={event => bindInertNavigation(event.currentTarget, plan.pages.map(item => item.path), onSelect)} />
      </div> : <div className="ai-canvas-empty">
        <p role={page && failed[page.path] ? 'alert' : 'status'}>
          {preview.error || (page && failed[page.path]) || (working ? <><LoaderCircle className="ai-progress-icon" size={16} />Generando la página…</> : 'Selecciona una página generada.')}
        </p>
      </div>}
    </div>}
  </section>;
}
