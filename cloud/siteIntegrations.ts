import {
  defaultFormSettings, googleTagLimit, integrationIds, isIntegrationId, validCaptchaSiteKey,
  validGoogleMapsKey, validGoogleTagId, validMetaPixelId,
  type CaptchaProvider, type FormSettings, type IntegrationId, type IntegrationSettingsResponse, type PublicSiteIntegrations,
} from '../shared/siteIntegrations';
import { normalizeFormNotifications, validFormEmail } from '../shared/formNotifications';
import { canManageSiteSettings, roleIds } from '../shared/roles';
import { body, HttpError, json, roleFor, sqlRoles, type Actor, type Env } from './types';

type PrivateProvider = CaptchaProvider | 'resend';
type EncryptedProvider = PrivateProvider | 'googleMaps';
type AppMetadata = Omit<IntegrationSettingsResponse['apps'], EncryptedProvider> & {
  turnstile?: { siteKey: string };
  recaptcha?: { siteKey: string };
  resend?: { sender: string };
};
interface SiteState {
  siteName: string;
  revision: number;
  apps: AppMetadata;
  secrets: Partial<Record<EncryptedProvider, string>>;
  legacyMaps?: unknown;
  forms: FormSettings;
}
interface FormIntegrationRuntime {
  revision: number;
  forms: FormSettings;
  captcha?: { provider: CaptchaProvider; siteKey: string; secret: string };
  resend?: { sender: string; secret?: string };
}

const managers = sqlRoles(roleIds.filter(canManageSiteSettings));
const managementGrant = 'SELECT 1 FROM site_access WHERE site_id=?1 AND user_id=?2 AND role IN (' + managers + ')';
const privateProviders: readonly PrivateProvider[] = ['turnstile', 'recaptcha', 'resend'];
const encryptedProviders: readonly EncryptedProvider[] = [...privateProviders, 'googleMaps'];
const unavailable = () => new HttpError(503, 'La configuración privada de las integraciones no está disponible.');
const conflict = () => new HttpError(409, 'Los ajustes cambiaron. Vuelve a cargarlos antes de guardar.');
const notFound = () => new HttpError(404, 'Ruta no disponible.');
const invalid = () => new HttpError(400, 'Los datos de configuración no son válidos.');
const controlCharacters = /[\u0000-\u001f\u007f]/;
const encoder = new TextEncoder();

function isPrivateProvider(provider: IntegrationId): provider is PrivateProvider {
  return privateProviders.some(id => id === provider);
}

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  return input as Record<string, unknown>;
}

function allowFields(input: Record<string, unknown>, fields: readonly string[]) {
  if (Object.keys(input).some(key => !fields.includes(key))) throw invalid();
}

function textField(value: unknown): string {
  if (typeof value !== 'string' || controlCharacters.test(value)) throw invalid();
  return value.trim();
}

function formSettings(value: unknown, options: {
  previousNotifications?: FormSettings['notifications']; acceptWithoutMail?: boolean;
} = {}): FormSettings {
  const input = record(value);
  if (!options.acceptWithoutMail) allowFields(input, ['enabled', 'captcha', 'delivery', 'recipient', 'notifications']);
  const { enabled, captcha, delivery } = input;
  if (typeof enabled !== 'boolean' || (captcha !== 'none' && captcha !== 'turnstile' && captcha !== 'recaptcha')) throw invalid();
  if (delivery !== 'inbox' && delivery !== 'resend') {
    if (options.acceptWithoutMail) return { enabled, captcha, delivery: 'inbox', recipient: '' };
    throw invalid();
  }
  const normalized = normalizeFormNotifications(input.recipient,
    input.notifications === undefined ? options.previousNotifications : input.notifications, delivery === 'resend');
  if (!normalized.ok) {
    if (options.acceptWithoutMail) return { enabled, captcha, delivery, recipient: '' };
    throw new HttpError(400, normalized.message);
  }
  const { recipient, notifications } = normalized;
  return { enabled, captcha, delivery, recipient, ...(notifications && { notifications }) };
}

function setMetadata(apps: AppMetadata, provider: Exclude<IntegrationId, 'googleMaps'>, input: Record<string, unknown>) {
  switch (provider) {
    case 'googleTag': {
      allowFields(input, ['tags']);
      if (!Array.isArray(input.tags) || input.tags.length < 1 || input.tags.length > googleTagLimit)
        throw new HttpError(400, 'Agrega entre 1 y ' + googleTagLimit + ' etiquetas de Google.');
      const ids = new Set<string>();
      const tags = input.tags.map(value => {
        const tag = record(value);
        allowFields(tag, ['id', 'name']);
        const name = tag.name === undefined ? '' : textField(tag.name), id = textField(tag.id).toUpperCase();
        if (name.length > 80) throw new HttpError(400, 'El nombre de cada etiqueta admite hasta 80 caracteres.');
        if (!validGoogleTagId(id)) throw new HttpError(400, 'Ingresa un identificador G-, GT-, AW- o GTM- válido.');
        if (ids.has(id)) throw new HttpError(400, 'Cada etiqueta debe tener un identificador distinto.');
        ids.add(id);
        return { name, id };
      });
      apps.googleTag = { tags };
      break;
    }
    case 'metaPixel': {
      allowFields(input, ['pixelId', 'waitForConsent']);
      const pixelId = textField(input.pixelId);
      if (!validMetaPixelId(pixelId) || typeof input.waitForConsent !== 'boolean')
        throw new HttpError(400, 'Revisa el identificador numérico del píxel y su opción de consentimiento.');
      apps.metaPixel = { pixelId, waitForConsent: input.waitForConsent };
      break;
    }
    case 'turnstile':
    case 'recaptcha': {
      allowFields(input, ['siteKey', 'secret']);
      const siteKey = textField(input.siteKey);
      if (!validCaptchaSiteKey(siteKey)) throw new HttpError(400, 'Ingresa una clave pública de CAPTCHA válida.');
      apps[provider] = { siteKey };
      break;
    }
    case 'resend': {
      allowFields(input, ['sender', 'secret']);
      const sender = textField(input.sender);
      if (!validFormEmail(sender)) throw new HttpError(400, 'Ingresa una dirección de correo válida para el remitente.');
      apps.resend = { sender };
      break;
    }
  }
}

function base64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

function decodeBase64(value: string) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

async function masterKey(env: Env) {
  try {
    const encoded = env.SITE_INTEGRATIONS_KEY?.trim();
    if (!encoded || !/^[A-Za-z0-9+/]{43}=?$/.test(encoded)) throw unavailable();
    const key = decodeBase64(encoded);
    if (key.byteLength !== 32 || base64(key) !== encoded.padEnd(44, '=')) throw unavailable();
    return await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } catch { throw unavailable(); }
}

function algorithm(site: string, provider: EncryptedProvider, iv: Uint8Array<ArrayBuffer>) {
  return { name: 'AES-GCM', iv, tagLength: 128, additionalData: encoder.encode(JSON.stringify(['forma-integrations', 1, site, provider])) };
}

async function encrypt(env: Env, site: string, provider: EncryptedProvider, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(algorithm(site, provider, iv), await masterKey(env), encoder.encode(secret));
  return 'v1.' + base64(iv) + '.' + base64(new Uint8Array(cipher));
}

async function decrypt(env: Env, site: string, provider: EncryptedProvider, sealed: string | undefined) {
  try {
    const parts = sealed?.split('.');
    if (!parts || parts.length !== 3 || parts[0] !== 'v1') throw unavailable();
    const iv = decodeBase64(parts[1]);
    if (iv.byteLength !== 12) throw unavailable();
    const value = await crypto.subtle.decrypt(algorithm(site, provider, iv), await masterKey(env), decodeBase64(parts[2]));
    return new TextDecoder('utf-8', { fatal: true }).decode(value);
  } catch { throw unavailable(); }
}

async function stateFor(db: D1Database, site: string, actor: string | null, acceptWithoutMail = false): Promise<SiteState> {
  const row = await db.prepare('SELECT s.name,i.revision,i.apps,i.secrets,i.forms FROM sites s LEFT JOIN site_integrations i ON i.site_id=s.id' +
    ' WHERE s.id=?1 AND NOT EXISTS(SELECT 1 FROM deleted_sites WHERE site_id=?1)' +
    ' AND (?2 IS NULL OR EXISTS(' + managementGrant + '))').bind(site, actor)
    .first<{ name: string; revision: number | null; apps: string; secrets: string; forms: string }>();
  if (!row) {
    if (actor !== null) await roleFor(db, actor, site, canManageSiteSettings);
    throw new HttpError(404, 'Sitio no disponible.');
  }
  if (row.revision === null) return { siteName: row.name, revision: 0, apps: {}, secrets: {}, forms: { ...defaultFormSettings } };
  try {
    const apps: AppMetadata = {}, metadata = record(JSON.parse(row.apps));
    for (const provider of integrationIds) {
      if (provider === 'googleMaps' || !Object.hasOwn(metadata, provider)) continue;
      try { setMetadata(apps, provider, record(metadata[provider])); }
      catch (error) {
        if (provider !== 'resend' || !acceptWithoutMail) throw error;
      }
    }
    const secrets: SiteState['secrets'] = {}, sealed = record(JSON.parse(row.secrets));
    for (const provider of encryptedProviders) {
      const value = sealed[provider];
      if (typeof value === 'string' && value) secrets[provider] = value;
    }
    return { siteName: row.name, revision: row.revision, apps, secrets, legacyMaps: metadata.googleMaps,
      forms: formSettings(JSON.parse(row.forms), { acceptWithoutMail }) };
  } catch { throw unavailable(); }
}

function hasMaps(state: SiteState) {
  return !!state.secrets.googleMaps || state.legacyMaps !== undefined;
}

async function browserMapsKey(env: Env, site: string, state: SiteState) {
  let sealed = state.secrets.googleMaps, value: unknown;
  if (sealed) value = await decrypt(env, site, 'googleMaps', sealed);
  else if (state.legacyMaps && typeof state.legacyMaps === 'object' && 'apiKey' in state.legacyMaps)
    value = state.legacyMaps.apiKey;
  if (typeof value !== 'string' || !validGoogleMapsKey(value)) throw unavailable();
  if (state.legacyMaps !== undefined) {
    // Upgrade an earlier 0021 row without changing its logical revision. Concurrent settings edits retain their own values.
    sealed ??= await encrypt(env, site, 'googleMaps', value);
    await env.DB.prepare("UPDATE site_integrations SET apps=json_remove(apps,'$.googleMaps')," +
      "secrets=json_set(secrets,'$.googleMaps',?3) WHERE site_id=?1 AND revision=?2 AND json_type(apps,'$.googleMaps') IS NOT NULL")
      .bind(site, state.revision, sealed).run();
  }
  return value;
}

async function managementSettings(env: Env, site: string, state: SiteState): Promise<IntegrationSettingsResponse> {
  const { googleTag, metaPixel, turnstile, recaptcha, resend } = state.apps;
  let googleMaps: { apiKey: string } | undefined;
  if (hasMaps(state)) {
    try { googleMaps = { apiKey: await browserMapsKey(env, site, state) }; }
    catch (error) {
      if (!(error instanceof HttpError && error.status === 503)) throw error;
      // Managers can still edit unencrypted integrations and disconnect Maps if its key is unavailable.
      googleMaps = { apiKey: '' };
    }
  }
  return { revision: state.revision, forms: state.forms, apps: {
    googleTag, googleMaps, metaPixel,
    turnstile: turnstile && { siteKey: turnstile.siteKey, hasSecret: !!state.secrets.turnstile },
    recaptcha: recaptcha && { siteKey: recaptcha.siteKey, hasSecret: !!state.secrets.recaptcha },
    resend: resend && { sender: resend.sender, hasSecret: !!state.secrets.resend },
  } };
}

async function writeState(env: Env, site: string, actor: string, state: SiteState, provider?: IntegrationId) {
  // Patch only this provider so unrelated writes cannot undo a concurrent storage-format upgrade.
  const apps = provider ? { [provider]: provider === 'googleMaps' ? null : state.apps[provider] ?? null } : {};
  const secrets = provider && (provider === 'googleMaps' || isPrivateProvider(provider))
    ? { [provider]: state.secrets[provider] ?? null } : {};
  // The revision and the user's current effective role are checked by the same statement, including first writes.
  const result = await env.DB.prepare('INSERT INTO site_integrations(site_id,revision,apps,secrets,forms)' +
    " SELECT ?1,?3+1,json_patch('{}',?4),json_patch('{}',?5),?6 WHERE EXISTS(" + managementGrant + ')' +
    ' AND coalesce((SELECT revision FROM site_integrations WHERE site_id=?1),0)=?3' +
    ' ON CONFLICT(site_id) DO UPDATE SET revision=excluded.revision,apps=json_patch(apps,?4),secrets=json_patch(secrets,?5),forms=excluded.forms')
    .bind(site, actor, state.revision, JSON.stringify(apps), JSON.stringify(secrets), JSON.stringify(state.forms)).run();
  if (!result.meta.changes) {
    await roleFor(env.DB, actor, site, canManageSiteSettings);
    throw conflict();
  }
  return json(await managementSettings(env, site, { ...state, revision: state.revision + 1 }));
}

async function change(request: Request, state: SiteState) {
  const input = record(await body(request, 32 * 1024));
  if (typeof input.revision !== 'number' || !Number.isSafeInteger(input.revision) || input.revision < 0) throw invalid();
  if (input.revision !== state.revision) throw conflict();
  return input;
}

async function configureSecret(env: Env, site: string, state: SiteState, provider: PrivateProvider, input: unknown) {
  const secret = input === undefined ? '' : textField(input);
  if (!secret) {
    if (!state.secrets[provider]) throw new HttpError(400, 'Ingresa la clave secreta para conectar la aplicación.');
    await decrypt(env, site, provider, state.secrets[provider]);
    return;
  }
  if (secret.length > 2048 || !/^[!-~]+$/.test(secret) || (provider === 'resend' && !/^re_[A-Za-z0-9_-]+$/.test(secret)))
    throw new HttpError(400, 'Revisa la clave secreta de la aplicación.');
  state.secrets[provider] = await encrypt(env, site, provider, secret);
}

export async function integrationSettingsRoute(request: Request, env: Env, user: Actor, site: string, provider?: string) {
  const state = await stateFor(env.DB, site, user.id);
  if (request.method === 'GET' && provider === undefined) return json(await managementSettings(env, site, state));
  if (!isIntegrationId(provider) || (request.method !== 'PUT' && request.method !== 'DELETE')) throw notFound();
  const input = await change(request, state);
  if (request.method === 'DELETE') {
    allowFields(input, ['revision']);
    if (state.forms.captcha === provider || (provider === 'resend' && state.forms.delivery === 'resend'))
      throw new HttpError(409, 'Selecciona otra opción en Formularios antes de desconectar esta aplicación.');
    if (!(provider === 'googleMaps' ? hasMaps(state) : state.apps[provider])) return json(await managementSettings(env, site, state));
    if (provider === 'googleMaps') delete state.legacyMaps;
    else delete state.apps[provider];
    if (provider === 'googleMaps' || isPrivateProvider(provider)) delete state.secrets[provider];
  } else {
    allowFields(input, ['revision', 'config']);
    const config = record(input.config);
    if (provider === 'googleMaps') {
      allowFields(config, ['apiKey']);
      const apiKey = textField(config.apiKey);
      if (!validGoogleMapsKey(apiKey)) throw new HttpError(400, 'Ingresa una clave de navegador válida de Google Maps.');
      state.secrets.googleMaps = await encrypt(env, site, provider, apiKey);
      delete state.legacyMaps;
    } else {
      setMetadata(state.apps, provider, config);
      if (isPrivateProvider(provider)) await configureSecret(env, site, state, provider, config.secret);
    }
  }
  return writeState(env, site, user.id, state, provider);
}

function selectionsAvailable(state: SiteState): boolean {
  const { captcha, delivery } = state.forms;
  return (captcha === 'none' || !!(state.apps[captcha] && state.secrets[captcha]))
    && (delivery === 'inbox' || !!(state.apps.resend && state.secrets.resend));
}

async function formRuntime(env: Env, site: string, state: SiteState, use: 'settings' | 'receive' | 'deliver' = 'settings'): Promise<FormIntegrationRuntime> {
  const { revision, forms } = state;
  const result: FormIntegrationRuntime = { revision, forms };
  if (!forms.enabled) return result;
  if (use !== 'deliver' && forms.captcha !== 'none') {
    const provider = forms.captcha;
    const captcha = state.apps[provider];
    if (!captcha) throw unavailable();
    result.captcha = { provider, siteKey: captcha.siteKey, secret: await decrypt(env, site, provider, state.secrets[provider]) };
  }
  if (forms.delivery === 'resend') {
    const sender = state.apps.resend?.sender, sealed = state.secrets.resend;
    if (sender && sealed) {
      result.resend = use === 'receive' ? { sender } : { sender, secret: await decrypt(env, site, 'resend', sealed) };
    } else if (use === 'settings') throw unavailable();
  }
  return result;
}

export async function formSettingsRoute(request: Request, env: Env, user: Actor, site: string) {
  if (request.method !== 'PUT') throw notFound();
  const state = await stateFor(env.DB, site, user.id), input = await change(request, state);
  allowFields(input, ['revision', 'forms']);
  state.forms = formSettings(input.forms, { previousNotifications: state.forms.notifications });
  if (!selectionsAvailable(state)) throw new HttpError(409, 'Conecta las aplicaciones seleccionadas antes de guardar Formularios.');
  await formRuntime(env, site, state);
  return writeState(env, site, user.id, state);
}

export async function readFormIntegrationRuntime(env: Env, site: string, use: 'settings' | 'deliver' = 'settings'): Promise<FormIntegrationRuntime> {
  return formRuntime(env, site, await stateFor(env.DB, site, null, use === 'deliver'), use);
}

export async function readFormReception(env: Env, site: string) {
  const state = await stateFor(env.DB, site, null, true);
  return { ...await formRuntime(env, site, state, 'receive'), siteName: state.siteName };
}

export async function publicIntegrationConfig(env: Env, site: string): Promise<PublicSiteIntegrations> {
  const state = await stateFor(env.DB, site, null, true);
  const { googleTag, metaPixel } = state.apps;
  const result: PublicSiteIntegrations = {};
  if (googleTag) result.googleTagIds = googleTag.tags.map(tag => tag.id);
  if (hasMaps(state)) result.googleMapsKey = await browserMapsKey(env, site, state);
  if (metaPixel) result.metaPixel = metaPixel;
  if (state.forms.enabled) {
    const { captcha } = await formRuntime(env, site, state, 'receive');
    result.forms = captcha ? { captcha: captcha.provider, siteKey: captcha.siteKey } : { captcha: 'none' };
  }
  return result;
}
