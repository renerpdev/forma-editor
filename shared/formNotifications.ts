export interface FormNotificationOptions {
  senderName?: string;
  subject?: string;
  replyTo?: string;
  body?: string;
}

export const defaultFormNotifications: Readonly<Required<FormNotificationOptions>> = {
  senderName: '',
  subject: 'Nuevo envío de {{formName}}',
  replyTo: '',
  body: '{{siteName}} · {{formName}}\n\n{{formData}}\n\n{{formDashboardUrl}}',
};

type NotificationField = 'recipient' | 'notifications' | keyof FormNotificationOptions;
type NotificationValidation =
  | { ok: true; recipient: string; notifications?: FormNotificationOptions }
  | { ok: false; field: NotificationField; message: string };

const headerControls = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const bodyControls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;
const subjectVariables = /\{\{(?:siteName|formName)\}\}/g;
const bodyVariables = /\{\{(?:siteName|formName|formData|formDashboardUrl)\}\}/g;
const replyField = /^\{\{([A-Za-z][A-Za-z0-9_-]{0,119})\}\}$/;
const reservedFields = new Set(['constructor', 'prototype', 'g-recaptcha-response', 'cf-turnstile-response', 'captchatoken']);

export function validFormEmail(value: string): boolean {
  const parts = value.split('@');
  const [local, domain] = parts;
  return !headerControls.test(value) && value.length <= 254 && parts.length === 2 && local.length <= 64
    && /^[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+)*$/i.test(local)
    && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(domain);
}

export function notificationReplyField(value: string): string | undefined {
  const field = replyField.exec(value)?.[1];
  return field && !reservedFields.has(field.toLowerCase()) ? field : undefined;
}

function invalid(field: NotificationField, message: string): NotificationValidation {
  return { ok: false, field, message };
}

export function normalizeFormNotifications(
  recipient: unknown, notifications: unknown, requireRecipient: boolean,
): NotificationValidation {
  if (typeof recipient !== 'string' || headerControls.test(recipient))
    return invalid('recipient', 'Ingresá direcciones de correo separadas por comas.');
  const addresses = recipient.trim() ? recipient.split(',').map(address => address.trim()) : [];
  if (addresses.length > 50) return invalid('recipient', 'Podés agregar hasta 50 destinatarios.');
  if ((requireRecipient && !addresses.length) || addresses.some(address => !validFormEmail(address)))
    return invalid('recipient', 'Ingresá una dirección válida para cada destinatario, separada por comas.');
  const canonical = [...new Set(addresses)].join(', ');
  if (notifications === undefined) return { ok: true, recipient: canonical };
  if (!notifications || typeof notifications !== 'object' || Array.isArray(notifications) ||
      Object.keys(notifications).some(field => !Object.hasOwn(defaultFormNotifications, field)))
    return invalid('notifications', 'Revisá la configuración de las notificaciones.');

  const normalized: FormNotificationOptions = {};
  for (const [key, raw] of Object.entries(notifications)) {
    const field = key as keyof FormNotificationOptions;
    if (typeof raw !== 'string') return invalid(field, 'Ingresá un valor de texto.');
    if ((field === 'body' ? bodyControls : headerControls).test(raw))
      return invalid(field, 'Quitá los caracteres de control de este campo.');
    const value = field === 'body' ? raw.replace(/\r\n?/g, '\n') : raw.trim();
    if (!value.trim()) continue;
    if (field === 'senderName' && (value.length > 120 || /[<>]/.test(value)))
      return invalid(field, 'Ingresá un nombre de hasta 120 caracteres sin signos de ángulo.');
    if (field === 'replyTo' && !validFormEmail(value) && !notificationReplyField(value))
      return invalid(field, 'Ingresá una dirección o un campo del formulario como {{email}}.');
    if (field === 'subject' || field === 'body') {
      const limit = field === 'subject' ? 240 : 8192;
      if (value.length > limit) return invalid(field, 'Este campo admite hasta ' + limit + ' caracteres.');
      const variables = field === 'subject' ? subjectVariables : bodyVariables;
      if (/\{\{|\}\}/.test(value.replace(variables, '')))
        return invalid(field, 'Usá solo las variables disponibles para este campo.');
    }
    if (value !== defaultFormNotifications[field]) normalized[field] = value;
  }
  return { ok: true, recipient: canonical, notifications: normalized };
}
