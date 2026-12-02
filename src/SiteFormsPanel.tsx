import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { accountPath, type SiteFormsView } from './accountRoutes';
import { defaultFormNotifications, normalizeFormNotifications, type FormNotificationOptions } from '../shared/formNotifications';
import type { FormSettings } from '../shared/siteIntegrations';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import { SiteFormSubmissions } from './SiteFormSubmissions';
import { IssueMessage, useIntegrationSettings, type IntegrationPanelProps } from './useIntegrationSettings';
import './siteIntegrationPanels.css';
import './siteFormsPanel.css';

type Protection = Pick<FormSettings, 'enabled' | 'captcha'>;
type Mail = Pick<FormSettings, 'delivery' | 'recipient' | 'notifications'>;
const mailFields: (keyof FormNotificationOptions)[] = ['senderName','subject','replyTo','body'];
const views = [{ key: 'submissions', label: 'Envíos' }, { key: 'configuration', label: 'Configuración' }] as const;

export function SiteFormsPanel({ view, onView, ...props }: IntegrationPanelProps & {
  view: SiteFormsView; onView: (view: SiteFormsView) => void;
}) {
  return <section className="site-form-settings" aria-label="Formularios">
    <nav className="forms-navigation" aria-label="Vistas de formularios">
      {views.map(item => <a key={item.key} aria-current={item.key === view ? 'page' : undefined}
        href={accountPath({type:'settings',siteId:props.siteId,section:'forms',formsView:item.key})}
        onClick={event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          if (!props.busy && view !== item.key) onView(item.key);
        }}>{item.label}</a>)}
    </nav>
    {view === 'submissions' ? <SiteFormSubmissions siteId={props.siteId} enabled={props.enabled} onConfigure={() => onView('configuration')} />
      : <FormConfiguration {...props} />}
  </section>;
}

function NotificationField({ name, label, hint, value, onChange, placeholder, invalid, multiline = false, email = false, loading = false }: {
  name: string; label: string; hint: ReactNode; value: string; onChange: (value: string) => void; placeholder?: string;
  invalid: boolean; multiline?: boolean; email?: boolean; loading?: boolean;
}) {
  const id = useId();
  const attributes = { id, name, value, placeholder, 'aria-describedby': id+'-help', 'aria-invalid': invalid || undefined };
  return <div className="forms-setting-row">
    <label className="field account-field" htmlFor={id}><span className="field-label">{label}</span>
      <span className="forms-notification-value">
        {multiline
          ? <textarea {...attributes} rows={5} onChange={event => onChange(event.target.value)} />
          : <input {...attributes} type="text" inputMode={email ? 'email' : 'text'} onChange={event => onChange(event.target.value)} />}
        {loading && <SettingsSkeleton className="forms-notification-skeleton" width="min(9rem, 70%)" height="12px" />}
      </span>
    </label>
    <p id={id+'-help'}>{hint}</p>
  </div>;
}

function FormConfiguration(props: IntegrationPanelProps) {
  const { data, loading, issue, clearIssue, load, write } = useIntegrationSettings(props);
  const [protectionEdits, setProtectionEdits] = useState<Partial<Protection>>({});
  const [mailEdits, setMailEdits] = useState<Partial<Mail>>({});
  const [notice, setNotice] = useState<'protection' | 'mail'>();
  const [invalid, setInvalid] = useState<{ field: string; message: string }>();
  const id = useId(), saved = data?.forms;
  const enabled = protectionEdits.enabled ?? saved?.enabled ?? false;
  const captcha = protectionEdits.captcha ?? saved?.captcha ?? 'none';
  const delivery = mailEdits.delivery ?? saved?.delivery ?? 'inbox';
  const recipient = mailEdits.recipient ?? saved?.recipient ?? '';
  const notes = { ...saved?.notifications, ...mailEdits.notifications };
  const protectionDirty = !!saved && (enabled !== saved.enabled || captcha !== saved.captcha);
  const mailDirty = !!saved && (delivery !== saved.delivery || (delivery === 'resend' && (
    recipient !== saved.recipient || mailFields.some(key => (notes[key] ?? '') !== (saved.notifications?.[key] ?? ''))
  )));
  const dirty = protectionDirty || mailDirty;
  const locked = props.busy || loading || !data;
  const pending = loading && !data;
  useEffect(() => { props.onDirtyChange(dirty); }, [dirty, props.onDirtyChange]);

  function changed() { setNotice(undefined); setInvalid(undefined); clearIssue(); }
  function changeProtection(patch: Partial<Protection>) { changed(); setProtectionEdits(current => ({...current,...patch})); }
  function changeDelivery(patch: Partial<Mail>) { changed(); setMailEdits(current => ({...current,...patch})); }
  function changeField(field: keyof FormNotificationOptions, value: string) {
    changed();
    setMailEdits(current => ({...current,notifications:{...current.notifications,[field]:value}}));
  }
  async function saveProtection(event: FormEvent) {
    event.preventDefault();
    if (locked || !saved || !protectionDirty) return;
    if (await write('/form-settings','PUT',{forms:{...saved,enabled,captcha}})) {
      setProtectionEdits({}); setNotice('protection');
    }
  }
  async function saveMail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !saved || !mailDirty) return;
    const send = delivery === 'resend';
    const result = normalizeFormNotifications(send ? recipient : saved.recipient, send ? notes : saved.notifications, send);
    if (!result.ok) {
      setInvalid(result);
      const field = event.currentTarget.elements.namedItem(result.field);
      if (field instanceof HTMLElement) field.focus();
      return;
    }
    if (await write('/form-settings','PUT',{forms:{...saved,delivery,recipient:result.recipient,notifications:result.notifications}})) {
      setMailEdits({}); setInvalid(undefined); setNotice('mail');
    }
  }
  async function reload() {
    if (await load()) { setProtectionEdits({}); setMailEdits({}); setNotice(undefined); setInvalid(undefined); }
  }
  const integrations = <a href={accountPath({type:'settings',siteId:props.siteId,section:'integrations'})}>Integraciones</a>;
  const unresolvedOption = <option value="">{pending ? 'Cargando…' : 'Sin datos'}</option>;
  return <div className="forms-configuration">
    {pending && <SettingsLoading>Cargando configuración de formularios…</SettingsLoading>}
    <IssueMessage issue={issue} busy={props.busy || loading} onReload={() => void reload()} discard={dirty} />
    <form aria-labelledby={id+'-protection'} onSubmit={saveProtection}>
      <div className="site-settings-section-title integration-panel-title">
        <div><h2 id={id+'-protection'}>Recepción de formularios</h2>
          <p>Forma recibe las respuestas de los formularios sin destino externo. Publicá el diseño del sitio al cambiar la recepción o el CAPTCHA.</p></div>
        <button type="submit" className="button secondary" disabled={locked || !protectionDirty} aria-label="Guardar ajustes de formularios">Guardar</button>
      </div>
      <fieldset className="integration-fields" disabled={locked}>
        <label className="integration-switch">
          <span className="forms-switch-value">
            <input type="checkbox" className="forma-switch" role="switch" checked={!!data && enabled} data-unresolved={!data || undefined}
              onChange={event => changeProtection({enabled:event.target.checked})} />
            {pending && <SettingsSkeleton width="32px" height="18px" />}
          </span>
          Activar recepción de formularios
        </label>
        <div className="forms-setting-row">
          <label className="field account-field" htmlFor={id+'-captcha'}><span className="field-label">Protección CAPTCHA</span>
            <select id={id+'-captcha'} value={data ? captcha : ''} aria-describedby={id+'-captcha-help'}
              onChange={event => changeProtection({captcha:event.target.value as FormSettings['captcha']})}>
              {data ? <>
                <option value="none">Sin CAPTCHA</option>
                {data.apps.turnstile?.hasSecret && <option value="turnstile">Cloudflare Turnstile</option>}
                {data.apps.recaptcha?.hasSecret && <option value="recaptcha">Google reCAPTCHA v2</option>}
              </> : unresolvedOption}
            </select>
          </label>
          <p id={id+'-captcha-help'}>Conectá Turnstile o reCAPTCHA en {integrations} para elegirlo aquí. Con «Sin CAPTCHA», las respuestas van directamente a Envíos.</p>
        </div>
      </fieldset>
      {data && notice === 'protection' && <p className="account-success" role="status">Se guardaron los ajustes de formularios.</p>}
    </form>
    <form aria-labelledby={id+'-mail'} onSubmit={saveMail} noValidate autoComplete="off">
      <div className="site-settings-section-title integration-panel-title">
        <div><h2 id={id+'-mail'}>Notificaciones por correo</h2><p>Los envíos se guardan en la bandeja del sitio. También podés recibir una copia por correo.</p></div>
        <button type="submit" className="button secondary" disabled={locked || !mailDirty} aria-label="Guardar notificaciones por correo">Guardar</button>
      </div>
      <fieldset className="integration-fields" disabled={locked}>
        <div className="forms-setting-row">
          <label className="field account-field" htmlFor={id+'-delivery'}><span className="field-label">Entrega de respuestas</span>
            <select id={id+'-delivery'} value={data ? delivery : ''} aria-describedby={id+'-delivery-help'}
              onChange={event => changeDelivery({delivery:event.target.value as FormSettings['delivery']})}>
              {data ? <>
                <option value="inbox">Solo bandeja de entrada</option>
                {data.apps.resend?.hasSecret && <option value="resend">Bandeja y correo con Resend</option>}
              </> : unresolvedOption}
            </select>
          </label>
          <p id={id+'-delivery-help'}>{data ? (data.apps.resend?.hasSecret
            ? <>Los avisos se envían desde <strong>{data.apps.resend.sender}</strong>. Podés cambiar el remitente en {integrations}.</>
            : <>Para habilitar las notificaciones, conectá Resend en {integrations}.</>)
            : pending && <SettingsSkeleton width="90%" height="10px" />}</p>
        </div>
        {(!data || delivery === 'resend') && <>
          <NotificationField name="senderName" label="Nombre del remitente" placeholder={data?.apps.resend?.sender}
            value={data ? notes.senderName ?? '' : ''} loading={pending}
            hint="Nombre que se muestra junto a la dirección del remitente verificado." invalid={invalid?.field==='senderName'}
            onChange={value => changeField('senderName',value)} />
          <NotificationField name="recipient" label="Enviar notificaciones a" placeholder={data ? 'equipo@example.com' : undefined}
            value={data ? recipient : ''} email loading={pending}
            hint="Separá las direcciones con comas si querés avisar a varias personas." invalid={invalid?.field==='recipient'}
            onChange={value => changeDelivery({recipient:value})} />
          <NotificationField name="subject" label="Asunto" placeholder={data ? defaultFormNotifications.subject : undefined}
            value={data ? notes.subject ?? '' : ''} loading={pending}
            hint={<>Podés usar <code>{'{{siteName}}'}</code> y <code>{'{{formName}}'}</code>.</>} invalid={invalid?.field==='subject'}
            onChange={value => changeField('subject',value)} />
          <NotificationField name="replyTo" label="Dirección de respuesta" placeholder={data ? '{{email}}' : undefined}
            value={data ? notes.replyTo ?? '' : ''} loading={pending}
            hint={<>Usá una dirección fija o un campo del formulario como <code>{'{{email}}'}</code> para responder al visitante.</>}
            invalid={invalid?.field==='replyTo'} onChange={value => changeField('replyTo',value)} />
          <NotificationField name="body" label="Plantilla del correo" placeholder={data ? defaultFormNotifications.body : undefined}
            value={data ? notes.body ?? '' : ''} multiline loading={pending}
            hint={<>El correo admite texto y las variables <code>{'{{siteName}}'}</code>, <code>{'{{formName}}'}</code>,
              {' '}<code>{'{{formData}}'}</code> y <code>{'{{formDashboardUrl}}'}</code>.</>}
            invalid={invalid?.field==='body'} onChange={value => changeField('body',value)} />
        </>}
      </fieldset>
      {data && invalid && <p className="form-error" role="alert">{invalid.message}</p>}
      {data && notice === 'mail' && <p className="account-success" role="status">Se guardaron las notificaciones por correo.</p>}
    </form>
  </div>;
}
