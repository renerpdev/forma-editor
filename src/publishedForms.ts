import type { PublicSiteIntegrations } from '../shared/siteIntegrations';

// Runs only in exported or published pages. The editor and backup previews keep their simulated submit.
export function startPublishedForms(config: NonNullable<PublicSiteIntegrations['forms']>, endpoint?: string) {
  type Widget = {
    render(node: HTMLElement, options: Record<string, unknown>): number | string;
    reset(id: number | string): void;
  };
  const win = window as Window & { turnstile?: Widget; grecaptcha?: Widget; formaChallengeReady?: () => void };
  function initialize() {
    const forms = [...document.forms].filter(form => {
      const action = form.getAttribute('action')?.trim();
      return form.getAttribute('method')?.toLowerCase() !== 'dialog' && (!action || (form.hasAttribute('data-forma-managed') && action === endpoint));
    });
    if (!forms.length) return;
    const widgets: (() => void)[] = [];
    const widgetApi = () => config.captcha === 'turnstile' ? win.turnstile : win.grecaptcha;
    for (const [index,form] of forms.entries()) {
      let status = form.querySelector<HTMLElement>('[data-form-status]');
      if (!status) { status = document.createElement('p'); status.setAttribute('data-form-status',''); form.append(status); }
      const message = status;
      message.setAttribute('role','status'); message.setAttribute('aria-live','polite');
      let token = '', sending = false, requestId = '', previous = '';
      let widgetId: string | number | undefined;
      if (config.captcha !== 'none' && endpoint) {
        const container = document.createElement('div');
        container.setAttribute('data-forma-challenge',config.captcha);
        const submit = form.querySelector('button:not([type]),button[type="submit"],input[type="submit"]');
        if (submit) submit.before(container); else message.before(container);
        widgets.push(() => {
          if (widgetId !== undefined || !config.siteKey) return;
          widgetId = widgetApi()?.render(container, {
            sitekey:config.siteKey,
            ...(config.captcha === 'turnstile' && {action:'forma_submit'}),
            callback:(value: string) => { token=value; message.textContent=''; },
            'expired-callback':() => { token=''; message.textContent='La verificación venció. Volvé a completarla.'; },
            'error-callback':() => { token=''; message.textContent='No se pudo completar la verificación.'; },
          });
        });
      }

      form.addEventListener('submit', async event => {
        if (event.defaultPrevented || event.submitter?.getAttribute('formaction')?.trim() || form.getAttribute('method')?.toLowerCase() === 'dialog') return;
        event.preventDefault();
        if (sending) return;
        if (!endpoint || !/^https?:$/.test(location.protocol)) {
          message.textContent='Abrí este formulario en un dominio publicado del sitio para enviarlo.'; return;
        }
        if (config.captcha !== 'none' && !token) {
          message.textContent='Completá la verificación antes de enviar el formulario.'; return;
        }
        const fields: Record<string, string | string[]> = Object.create(null);
        const data = new FormData(form, event.submitter);
        if ([...form.elements].some(field => field instanceof HTMLInputElement && field.type === 'password' && field.name && data.has(field.name))) {
          message.textContent='Este formulario no admite contraseñas.'; return;
        }
        for (const [key,value] of data) {
          if (key === 'cf-turnstile-response' || key === 'g-recaptcha-response') continue;
          if (typeof value !== 'string') {
            if (value.name || value.size) { message.textContent='Este formulario no admite archivos adjuntos.'; return; }
            continue;
          }
          const last = fields[key];
          if (last === undefined) fields[key] = value;
          else if (Array.isArray(last)) last.push(value);
          else fields[key] = [last,value];
        }
        const formName = form.getAttribute('data-form-name') || form.getAttribute('name') || form.getAttribute('aria-label') || 'Formulario '+(index+1);
        const pagePath = location.pathname;
        const signature = JSON.stringify([formName,pagePath,fields]);
        if (previous !== signature || !requestId) { previous=signature; requestId=crypto.randomUUID(); }
        const buttons = [...form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button:not([type]):enabled,button[type="submit"]:enabled,input[type="submit"]:enabled')];
        buttons.forEach(button => { button.disabled=true; });
        sending=true; form.setAttribute('aria-busy','true'); message.textContent='Enviando…';
        try {
          const response = await fetch(endpoint, {
            method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
            body:JSON.stringify({requestId,formName,pagePath,fields,...(token && {captchaToken:token})}),
            signal:AbortSignal.timeout(20000),
          });
          const result = await response.json();
          if (!response.ok || result?.ok !== true) throw new Error(typeof result?.message === 'string' ? result.message : 'No se pudo enviar el formulario.');
          HTMLFormElement.prototype.reset.call(form); requestId=''; previous=''; message.textContent='Mensaje recibido. Gracias.';
        } catch (cause) {
          message.textContent = cause instanceof Error && cause.name === 'Error' ? cause.message : 'No se pudo confirmar el envío. Volvé a intentarlo.';
        } finally {
          sending=false; form.removeAttribute('aria-busy'); buttons.forEach(button => { button.disabled=false; });
          if (widgetId !== undefined) { token=''; widgetApi()?.reset(widgetId); }
        }
      });
    }
    if (!widgets.length) return;
    win.formaChallengeReady = () => { for (const render of widgets) render(); };
    if (widgetApi()?.render) { win.formaChallengeReady(); return; }
    const tag = document.createElement('script');
    tag.async=true; tag.defer=true;
    const origin = config.captcha === 'turnstile' ? 'https://challenges.cloudflare.com/turnstile/v0/api.js' : 'https://www.google.com/recaptcha/api.js';
    tag.src=origin+'?onload=formaChallengeReady&render=explicit';
    tag.onerror=() => {
      for (const form of forms) {
        const status = form.querySelector('[data-form-status]');
        if (status) status.textContent='La verificación no se pudo cargar. Recargá la página para reintentar.';
      }
    };
    document.head.append(tag);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, {once:true});
  else initialize();
}
