import { defaultFormNotifications, notificationReplyField, validFormEmail } from '../shared/formNotifications';
import type { FormSettings, SiteFormSubmission } from '../shared/siteIntegrations';

interface NotificationData {
  siteName: string;
  formName: string;
  fields: SiteFormSubmission['fields'];
  dashboardUrl: string;
}

const bareName = /^[\p{L}\p{M}\p{N} _'-]+$/u;
const quotedName = /^"(?:[^"\\<>]|\\["\\])+"$/;
const headerControls = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const mailKeys = new Set(['from', 'to', 'subject', 'text', 'reply_to']);

function render(template: string, variables: Record<string, string>, limit: number) {
  // Bound repeated formData substitutions before joining them into a D1 outbox payload.
  const pieces: string[] = [];
  let length = 0, start = 0;
  for (const match of template.matchAll(/\{\{([A-Za-z]+)\}\}/g)) {
    const literal = template.slice(start, match.index);
    if (!Object.hasOwn(variables, match[1])) return null;
    const value = variables[match[1]];
    length += literal.length + value.length;
    if (length > limit) return null;
    pieces.push(literal, value);
    start = match.index + match[0].length;
  }
  const last = template.slice(start);
  if (length + last.length > limit) return null;
  pieces.push(last);
  return pieces.join('');
}

export function formNotificationPayload(settings: FormSettings, sender: string | undefined, data: NotificationData): string | null {
  if (settings.delivery !== 'resend' || !sender || !settings.recipient) return null;
  const options = { ...defaultFormNotifications, ...settings.notifications };
  const variables = {
    siteName: data.siteName, formName: data.formName, formDashboardUrl: data.dashboardUrl,
    formData: Object.entries(data.fields).map(([key, value]) => key + ': ' + (Array.isArray(value) ? value.join(', ') : value)).join('\n'),
  };
  const subject = render(options.subject, variables, 4096)?.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();
  const text = render(options.body, variables, 256 * 1024);
  if (!subject || !text) return null;
  const name = bareName.test(options.senderName) ? options.senderName : JSON.stringify(options.senderName);
  const from = options.senderName ? name + ' <' + sender + '>' : sender;
  const field = notificationReplyField(options.replyTo);
  const reply = field ? data.fields[field] : options.replyTo;
  return JSON.stringify({
    from, to: settings.recipient.split(', '), subject, text,
    ...(typeof reply === 'string' && validFormEmail(reply) && { reply_to: reply }),
  });
}

export function authorizedFormNotification(payload: string, sender: string, recipient: string) {
  let message: Record<string, unknown>;
  try { message = JSON.parse(payload); } catch { return false; }
  if (!message || typeof message !== 'object' || Object.keys(message).some(key => !mailKeys.has(key))) return false;
  const { from, to, subject, text, reply_to: reply } = message;
  if (typeof from !== 'string' || headerControls.test(from) || typeof subject !== 'string' ||
      typeof text !== 'string' || (reply !== undefined && (typeof reply !== 'string' || !validFormEmail(reply)))) return false;
  if (from !== sender) {
    const suffix = ' <' + sender + '>';
    if (!from.endsWith(suffix)) return false;
    const name = from.slice(0, -suffix.length);
    if (!bareName.test(name) && !quotedName.test(name)) return false;
  }
  const addresses = recipient.split(', ');
  return !!recipient && Array.isArray(to) && to.length === addresses.length && addresses.every((address, i) => to[i] === address);
}
