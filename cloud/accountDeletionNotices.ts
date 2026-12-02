import { sendMail } from './auth';
import { localMode, type Env } from './types';

interface Notice {
  id: string;
  recipient: string;
  scheduled_for: number | null;
  expires_at: number;
  attempts: number;
}

// Resend retains idempotency keys for 24 hours. Keep every replay within that window.
export const deletionNoticeRetryWindow = 23 * 60 * 60 * 1000;
const dateFormat = new Intl.DateTimeFormat('es-UY', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' });

async function deliver(env: Env, id: string, now: number) {
  const db = env.DB;
  const lease = crypto.randomUUID();
  now = Math.max(now, Date.now());
  const notice = await db.prepare(`UPDATE account_deletion_notices SET lease=?2,due_at=?3,
    expires_at=min(expires_at,?4),attempts=attempts+1 WHERE id=?1 AND due_at<=?5 AND expires_at>?5
    RETURNING id,recipient,scheduled_for,expires_at,attempts`)
    .bind(id, lease, now + 90_000, now + deletionNoticeRetryWindow, now).first<Notice>();
  if (!notice) return;

  const deliveryKey = 'account-deletion/' + notice.id;
  const discard = () => db.prepare('DELETE FROM account_deletion_notices WHERE id=? AND lease=?').bind(id, lease).run();
  try {
    if (notice.scheduled_for === null) {
      await sendMail(env, notice.recipient, 'Tu cuenta de Forma se eliminó', undefined, {
        description: 'La eliminación de tu cuenta de Forma se completó.', deliveryKey,
      });
    } else {
      const date = dateFormat.format(new Date(notice.scheduled_for)) + ' UTC';
      await sendMail(env, notice.recipient, 'Programamos la eliminación de tu cuenta de Forma',
        new URL('/#/cuenta/ajustes', env.APP_ORIGIN).href, {
          description: `La eliminación de tu cuenta de Forma está programada para el ${date}. Para cancelarla antes de ese momento, inicia sesión y selecciona «Cancelar solicitud» en Ajustes de la cuenta → Eliminar cuenta. Si ya la cancelaste, puedes ignorar este mensaje.`,
          action: 'Abrir ajustes de la cuenta', deliveryKey,
        });
    }
  } catch {
    const next = Math.max(now, Date.now()) + Math.min(3_600_000, 30_000 * 2 ** Math.min(notice.attempts - 1, 7));
    if (next < notice.expires_at) {
      await db.prepare('UPDATE account_deletion_notices SET due_at=?,lease=NULL WHERE id=? AND lease=?')
        .bind(next, id, lease).run();
    } else await discard();
    console.warn('forma_account_deletion_notice_failed', { kind: notice.scheduled_for === null ? 'completed' : 'scheduled', attempt: notice.attempts });
    return;
  }
  await discard();
}

export async function deliverAccountDeletionNotices(env: Env, actor?: string, now = Date.now()) {
  const db = env.DB;
  now = Math.max(now, Date.now());
  if (!actor) {
    await db.prepare('DELETE FROM account_deletion_notices WHERE id IN (SELECT id FROM account_deletion_notices WHERE expires_at<=? LIMIT 100)')
      .bind(now).run();
  }
  if (!localMode(env) && (!env.RESEND_API_KEY || !env.MAIL_FROM)) return;
  const rows = await db.prepare(`SELECT id FROM account_deletion_notices WHERE due_at<=?1 AND expires_at>?1
    ${actor ? 'AND user_id=?2' : ''} ORDER BY due_at,id LIMIT 4`).bind(now, ...(actor ? [actor] : [])).all<{ id: string }>();
  await Promise.all(rows.results.map(({ id }) => deliver(env, id, now)));
}
