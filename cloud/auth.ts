import { sessionStore } from './sessionStore';
import { betterAuth } from 'better-auth';
import { passwords } from './passwords';
import { digest, localMode, type Env, HttpError } from './types';

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
export async function sendMail(env: Env, to: string, subject: string, url?: string,
  options: { description?: string; action?: string; deliveryKey?: string } = {}) {
  if (url && new URL(url).origin !== new URL(env.APP_ORIGIN).origin)
    throw new HttpError(400, 'Destino de correo no permitido.');
  if (localMode(env)) {
    const fields = [to,subject,url ?? '',Date.now()];
    const statement = options.deliveryKey
      ? env.DB.prepare('INSERT INTO local_mail(recipient,subject,url,created,delivery_key) VALUES(?,?,?,?,?) ON CONFLICT(delivery_key) DO NOTHING')
        .bind(...fields,options.deliveryKey)
      : env.DB.prepare('INSERT INTO local_mail(recipient,subject,url,created) VALUES(?,?,?,?)').bind(...fields);
    await statement.run();
    return;
  }
  if (!env.RESEND_API_KEY || !env.MAIL_FROM)
    throw new HttpError(503, 'Falta configurar el remitente de Forma.');
  const description = options.description ?? subject;
  const link = url ? '<p><a href="' + escape(url) + '">' + escape(options.action ?? 'Continuar en Forma') + '</a></p>' : '';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json',
      ...(options.deliveryKey && { 'Idempotency-Key': options.deliveryKey }) },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject,
      text: url ? description + '\n\n' + url : description,
      html: '<p>' + escape(description) + '</p>' + link,
    }),
  });
  if (!response.ok) throw new HttpError(503, 'El servicio de correo no está disponible.');
}
function createAuth(env: Env) {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32)
    throw new HttpError(503, 'Falta configurar la identidad del servidor.');
  const origin = new URL(env.APP_ORIGIN).origin;
  return betterAuth({
    appName: 'Forma',
    baseURL: origin,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    secondaryStorage: sessionStore(env),
    trustedOrigins: [origin],
    telemetry: { enabled: false },
    advanced: {
      useSecureCookies: origin.startsWith('https:'),
      cookiePrefix: 'forma',
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 100 },
    session: {
      storeSessionInDatabase: false,
      expiresIn: 60 * 60 * 24 * 14,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    account: {
      encryptOAuthTokens: true,
      storeStateStrategy: 'database',
      accountLinking: { enabled: true, disableImplicitLinking: true, trustedProviders: [] },
    },
    verification: { storeInDatabase: true, storeIdentifier: 'hashed' },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      password: passwords,
      sendResetPassword: async ({ user, url }) => {
        const hasPassword = await env.DB.prepare(
          "SELECT 1 FROM account WHERE userId=? AND providerId='credential' AND password IS NOT NULL",
        )
          .bind(user.id)
          .first();
        if (hasPassword) await sendMail(env, user.email, 'Restablecer tu contraseña de Forma', url);
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 3600,
      sendVerificationEmail: async ({ user, url }) => {
        const token = new URL(url).searchParams.get('token');
        if (!token) throw new HttpError(500, 'Enlace de confirmación no disponible.');
        await env.DB.prepare('INSERT OR IGNORE INTO verified_mail_links VALUES(?,?)')
          .bind(await digest(token), Date.now() + 3600000)
          .run();
        await sendMail(env, user.email, 'Verificar tu correo de Forma', url);
      },
    },
    socialProviders: {
      ...(env.GOOGLE_CLIENT_ID &&
        env.GOOGLE_CLIENT_SECRET && {
          google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
        }),
      ...(env.GITHUB_CLIENT_ID &&
        env.GITHUB_CLIENT_SECRET && {
          github: {
            clientId: env.GITHUB_CLIENT_ID,
            clientSecret: env.GITHUB_CLIENT_SECRET,
            scope: ['read:user', 'user:email'],
          },
        }),
    },
  });
}

const instances = new WeakMap<Env, ReturnType<typeof createAuth>>();
export function auth(env: Env) {
  let instance = instances.get(env);
  if (!instance) {
    instance = createAuth(env);
    instances.set(env, instance);
  }
  return instance;
}
