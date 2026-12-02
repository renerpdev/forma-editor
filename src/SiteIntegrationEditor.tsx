import { useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { ArrowLeft, Check, Cloud, Infinity as InfinityIcon, MapPin, Plus, Send, ShieldCheck, Tags, X, type LucideIcon } from 'lucide-react';
import {
  googleTagLimit, validCaptchaSiteKey, validGoogleMapsKey, validGoogleTagId, validMetaPixelId,
  type IntegrationId, type IntegrationSettingsResponse,
} from '../shared/siteIntegrations';
import { Modal } from './Dialogs';
import { controlTip } from './controlTip';

export const integrationCatalog = {
  googleTag: { name: 'Google Tag', Icon: Tags, description: 'Medí visitas y conversiones con etiquetas de Analytics, Ads y Tag Manager.' },
  googleMaps: { name: 'Google Maps', Icon: MapPin, description: 'Agregá mapas interactivos con el elemento Mapa de Google o con código de página.' },
  metaPixel: { name: 'Meta Pixel', Icon: InfinityIcon, description: 'Registrá visitas a tus páginas para tus campañas de Meta.' },
  turnstile: { name: 'Cloudflare Turnstile', Icon: Cloud, description: 'Protegé los formularios del sitio con la verificación de Cloudflare.' },
  recaptcha: { name: 'Google reCAPTCHA v2', Icon: ShieldCheck, description: 'Verificá los envíos de formularios con la casilla de reCAPTCHA.' },
  resend: { name: 'Resend', Icon: Send, description: 'Enviá por correo una copia de las respuestas de tus formularios.' },
} satisfies Record<IntegrationId, { name: string; Icon: LucideIcon; description: string }>;

type Apps = IntegrationSettingsResponse['apps'];

export function IntegrationIcon({ provider }: { provider: IntegrationId }) {
  const { Icon } = integrationCatalog[provider];
  return <span className={'integration-icon mark-' + provider} aria-hidden="true"><Icon size={21} strokeWidth={1.8} /></span>;
}

export function connectionDetail(provider: IntegrationId, apps: Apps) {
  switch (provider) {
    case 'googleTag': return apps.googleTag?.tags.map(tag => tag.name ? tag.name + ' · ' + tag.id : tag.id).join(' / ');
    case 'googleMaps': return 'Clave de navegador configurada';
    case 'metaPixel': return [apps.metaPixel?.pixelId, apps.metaPixel?.waitForConsent && 'Espera el consentimiento'].filter(Boolean).join(' · ');
    case 'resend': return apps.resend?.sender;
    case 'turnstile':
    case 'recaptcha': return 'Clave guardada';
  }
}

type EditorDraft =
  | { provider: 'googleTag'; tags: { key: number; name: string; id: string }[] }
  | { provider: 'googleMaps'; apiKey: string }
  | { provider: 'metaPixel'; pixelId: string; waitForConsent: boolean }
  | { provider: 'turnstile' | 'recaptcha'; siteKey: string; secret: string }
  | { provider: 'resend'; sender: string; secret: string };

function appDraft(provider: IntegrationId, apps: Apps): EditorDraft {
  switch (provider) {
    case 'googleTag': return { provider, tags: (apps.googleTag?.tags ?? [{ name: '', id: '' }]).map((tag, key) => ({ ...tag, key })) };
    case 'googleMaps': return { provider, apiKey: apps.googleMaps?.apiKey ?? '' };
    case 'metaPixel': return { provider, pixelId: apps.metaPixel?.pixelId ?? '', waitForConsent: apps.metaPixel?.waitForConsent ?? true };
    case 'turnstile':
    case 'recaptcha': return { provider, siteKey: apps[provider]?.siteKey ?? '', secret: '' };
    case 'resend': return { provider, sender: apps.resend?.sender ?? '', secret: '' };
  }
}

function configFrom(draft: EditorDraft) {
  switch (draft.provider) {
    case 'googleTag': return { tags: draft.tags.map(tag => ({ name: tag.name.trim(), id: tag.id.trim().toUpperCase() })) };
    case 'googleMaps': return { apiKey: draft.apiKey.trim() };
    case 'metaPixel': return { pixelId: draft.pixelId.trim(), waitForConsent: draft.waitForConsent };
    case 'turnstile':
    case 'recaptcha': return { siteKey: draft.siteKey.trim(), ...(draft.secret && { secret: draft.secret }) };
    case 'resend': return { sender: draft.sender.trim(), ...(draft.secret && { secret: draft.secret }) };
  }
}

function draftError(draft: EditorDraft) {
  switch (draft.provider) {
    case 'googleTag': {
      const ids = draft.tags.map(tag => tag.id.trim().toUpperCase());
      if (ids.some(id => !validGoogleTagId(id))) return 'Revisá el identificador de cada etiqueta de Google.';
      if (new Set(ids).size !== ids.length) return 'Cada etiqueta debe tener un identificador distinto.';
      break;
    }
    case 'googleMaps': if (!validGoogleMapsKey(draft.apiKey.trim())) return 'Ingresá una clave de navegador válida de Google Maps.'; break;
    case 'metaPixel': if (!validMetaPixelId(draft.pixelId.trim())) return 'El ID del píxel debe tener entre 1 y 32 dígitos.'; break;
    case 'turnstile':
    case 'recaptcha': if (!validCaptchaSiteKey(draft.siteKey.trim())) return 'Revisá la clave pública del sitio.'; break;
  }
}

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'value' | 'onChange'> & {
  label: string; hint?: string; value: string; onChange: (next: string) => void;
};

export function IntegrationField({ label, hint, value, onChange, ...input }: TextFieldProps) {
  const id = useId();
  return <div className="field account-field">
    <label className="field-label" htmlFor={id}>{label}</label>
    <input id={id} value={value} autoComplete="off" autoCapitalize="none" spellCheck={false} required {...input}
      aria-describedby={hint ? id + '-help' : undefined} onChange={event => onChange(event.target.value)} />
    {hint && <small id={id + '-help'}>{hint}</small>}
  </div>;
}

function SecretField({ stored, label, value, onChange, pattern }: {
  stored: boolean; label: string; value: string; onChange: (next: string) => void; pattern?: string;
}) {
  const [replacing, setReplacing] = useState(false);
  const changeButton = useRef<HTMLButtonElement>(null);
  const replacement = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    (replacing ? replacement.current?.querySelector('input') : changeButton.current)?.focus();
    moveFocus.current = false;
  }, [replacing]);
  if (stored && !replacing) return <div className="field account-field">
    <span className="field-label">{label}</span>
    <div className="integration-secret">
      <span><Check size={14} aria-hidden="true" />Clave guardada</span>
      <button ref={changeButton} type="button" className="button secondary" onClick={() => {
        moveFocus.current = true; setReplacing(true);
      }}>Cambiar clave</button>
    </div>
  </div>;
  return <div ref={replacement} className="integration-secret-edit">
    <IntegrationField label={label} value={value} onChange={onChange} type="password" maxLength={2048} pattern={pattern ?? '\\S+'}
      hint={stored ? 'Ingresá la nueva clave para reemplazar la guardada.' : 'Forma guarda esta credencial de forma privada.'} />
    {stored && <button type="button" className="button secondary" onClick={() => {
      moveFocus.current = true; onChange(''); setReplacing(false);
    }}>Conservar clave guardada</button>}
  </div>;
}

interface EditorProps {
  provider: IntegrationId; apps: Apps; busy: boolean; feedback: ReactNode;
  onDirtyChange: (dirty: boolean) => void; onClose: () => void; onSave: (config: object) => void;
}

export function SiteIntegrationEditor({ provider, apps, busy, feedback, onDirtyChange, onClose, onSave }: EditorProps) {
  const [initial] = useState(() => appDraft(provider, apps));
  const [draft, setDraft] = useState(initial);
  const [discard, setDiscard] = useState(false);
  const [validation, setValidation] = useState('');
  const heading = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const nextTag = useRef(initial.provider === 'googleTag' ? initial.tags.length : 0);
  const focusTag = useRef<number | null>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const dirty = JSON.stringify(configFrom(initial)) !== JSON.stringify(configFrom(draft));
  const { name, description } = integrationCatalog[provider];
  const connected = !!apps[provider];
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useLayoutEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    if (focusTag.current === null) return;
    form.current?.querySelector<HTMLInputElement>('[data-tag-row="' + focusTag.current + '"] input')?.focus();
    focusTag.current = null;
  }, [draft]);
  useLayoutEffect(() => {
    if (discard || !origin.current) return;
    origin.current.focus(); origin.current = null;
  }, [discard]);

  function update(next: EditorDraft) {
    setDraft(next); setValidation('');
  }
  function leave(trigger: HTMLButtonElement) {
    if (busy) return;
    if (dirty) { origin.current = trigger; setDiscard(true); } else onClose();
  }

  return <section className="site-integration-editor" aria-labelledby={heading}>
    <button type="button" className="workspace-directory-back" disabled={busy} onClick={event => leave(event.currentTarget)}>
      <ArrowLeft size={15} aria-hidden="true" />Apps conectadas
    </button>
    <div className="integration-app-title"><IntegrationIcon provider={provider} />
      <div><h2 id={heading} ref={title} tabIndex={-1}>{connected ? 'Editar ' : 'Configurar '}{name}</h2><p>{description}</p></div>
    </div>
    <form ref={form} autoComplete="off" aria-labelledby={heading} onSubmit={event => {
      event.preventDefault();
      if (!dirty || busy) return;
      const error = draftError(draft);
      if (error) { setValidation(error); return; }
      onSave(configFrom(draft));
    }}>
      <fieldset disabled={busy} className="integration-fields">
        {draft.provider === 'googleTag' && <>
          <p className="integration-hint">Usá un identificador que empiece por G-, GT-, AW- o GTM-. El nombre visible te ayuda a reconocer cada etiqueta.</p>
          {draft.tags.map((tag, index) => <fieldset key={tag.key} data-tag-row={tag.key} className="integration-tag">
            <legend>Etiqueta {index + 1}</legend>
            <div className="integration-tag-fields">
              <IntegrationField label="Nombre visible" placeholder="Opcional" required={false} maxLength={80} value={tag.name} onChange={name =>
                update({ ...draft, tags: draft.tags.map(row => row.key === tag.key ? { ...row, name } : row) })} />
              <IntegrationField label="ID de etiqueta" placeholder="G-XXXXXXXXXX" maxLength={68}
                value={tag.id} onChange={id =>
                  update({ ...draft, tags: draft.tags.map(row => row.key === tag.key ? { ...row, id } : row) })} />
              {draft.tags.length > 1 && <button type="button" className="icon-button remove" aria-label={'Quitar etiqueta ' + (index + 1)}
                {...controlTip("Quitar etiqueta")} onClick={() => {
                  const tags = draft.tags.filter(row => row.key !== tag.key);
                  focusTag.current = tags[Math.min(index, tags.length - 1)].key;
                  update({ ...draft, tags });
                }}><X size={15} /></button>}
            </div>
          </fieldset>)}
          <button type="button" className="button secondary" disabled={draft.tags.length >= googleTagLimit} onClick={() => {
            const key = nextTag.current++;
            focusTag.current = key;
            update({ ...draft, tags: [...draft.tags, { key, name: '', id: '' }] });
          }}><Plus size={14} aria-hidden="true" />Agregar etiqueta</button>
        </>}
        {draft.provider === 'googleMaps' && <IntegrationField label="Clave de navegador" placeholder="AIza…"
          hint="Usá una clave de Maps JavaScript API restringida a los dominios donde publicás el sitio."
          value={draft.apiKey} onChange={apiKey => update({ ...draft, apiKey })} />}
        {draft.provider === 'metaPixel' && <>
          <IntegrationField label="ID del píxel" inputMode="numeric" maxLength={32}
            value={draft.pixelId} onChange={pixelId => update({ ...draft, pixelId })} />
          <div className="integration-control"><label className="integration-switch">
            <input className="forma-switch" type="checkbox" role="switch" checked={draft.waitForConsent}
              onChange={event => update({ ...draft, waitForConsent: event.target.checked })} />
            Esperar el consentimiento de marketing
          </label><p className="integration-hint">El píxel se carga cuando el visitante acepta el marketing en el sitio publicado.</p></div>
        </>}
        {(draft.provider === 'turnstile' || draft.provider === 'recaptcha') && <>
          <IntegrationField label="Clave del sitio" maxLength={256} value={draft.siteKey} onChange={siteKey => update({ ...draft, siteKey })}
            hint={provider === 'recaptcha' ? 'Usá las credenciales de reCAPTCHA v2 para la casilla de verificación.' : 'Copiá la clave pública del widget de Turnstile.'} />
          <SecretField label="Clave secreta" stored={!!apps[draft.provider]?.hasSecret} value={draft.secret} onChange={secret => update({ ...draft, secret })} />
          <p className="integration-hint">Después de conectar la app, elegila como protección en Formularios.</p>
        </>}
        {draft.provider === 'resend' && <>
          <IntegrationField label="Correo del remitente" type="email" maxLength={254} placeholder="hola@example.com"
            value={draft.sender} onChange={sender => update({ ...draft, sender })} hint="Usá una dirección de un dominio verificado en Resend." />
          <SecretField label="Clave API de Resend" stored={!!apps.resend?.hasSecret} value={draft.secret} onChange={secret => update({ ...draft, secret })} />
          <p className="integration-hint">Elegí el destinatario del correo en Formularios.</p>
        </>}
      </fieldset>
      {validation && <p className="form-error" role="alert">{validation}</p>}
      {feedback}
      <div className="integration-form-actions">
        <button type="submit" className="button primary" disabled={busy || !dirty}>{busy ? 'Guardando…' : connected ? 'Guardar cambios' : 'Conectar app'}</button>
        <button type="button" className="button secondary" disabled={busy} onClick={event => leave(event.currentTarget)}>Cancelar</button>
      </div>
    </form>
    {discard && <Modal title="Descartar cambios" initialFocus={stay} onClose={() => setDiscard(false)}>
      <div className="modal-body"><p>Se descartarán los cambios que hiciste en {name}.</p></div>
      <div className="modal-actions">
        <button ref={stay} type="button" className="button secondary" onClick={() => setDiscard(false)}>Seguir editando</button>
        <button type="button" className="button primary" onClick={onClose}>Descartar cambios</button>
      </div>
    </Modal>}
  </section>;
}
