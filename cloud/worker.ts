import { sessionStore } from './sessionStore';
import { configureWasm } from '@shtora/argon2w';
import passwordModule from '@shtora/argon2w/wasm';
import { auth } from './auth';
import { assetRoute } from './assets';
import { workspaceRoute } from './workspace';
import { deleteManagedSite, processHostingDue } from './siteHosting';
import { duplicateSite, processSiteDuplications } from './duplicateSite';
import { releaseRoute, processDue, publishedPreview } from './releases';
import { productionDomainsRoute } from './publicationDomains';
import { body, digest, HttpError, json, localMode, roleFor, validId, type Env } from './types';
import { VercelError } from './vercelApi';
import { canDesign, editorSegments, siteEditorMode, type Role } from '../shared/roles';
import { accountProfileRoute, accountImageUrl } from './accountProfile';
import { accountDeletionRoute, processAccountDeletions } from './accountDeletion';
import { deliverAccountDeletionNotices } from './accountDeletionNotices';
import { deliverCommentMentions } from './commentMentions';
import { processDueSiteBackups } from './siteBackups';
import { processCmsWithdrawals } from './cmsWithdrawals';
import { formSettingsRoute, integrationSettingsRoute } from './siteIntegrations';
import { processFormDeliveries, publicSiteFormRoute, siteFormSubmissionsRoute } from './siteForms';
import { publishedAppsForSite } from './publishedSiteApps';
import { googleFontsRoute } from './googleFonts';
import { siteAiRecordRoute, workspaceAiRoute } from './aiGeneration';
import { aiDesignRoute } from './aiDesign';
import { siteSkillsRoute } from './siteSkills';
import { formaAssistantRoute } from './aiAssistant';
import { aiConfig, aiImageConfig } from './aiProvider';

async function liveIdentity(db: D1Database, id: string) {
  // Better Auth also keeps a user snapshot in secondary session storage.
  // The database is authoritative for renamed profiles and closed accounts.
  const row = await db.prepare(`SELECT id,name,email,image FROM user WHERE id=? AND emailVerified=1
    AND NOT EXISTS (SELECT 1 FROM account_deletions d WHERE d.user_id=user.id AND d.state='processing')`)
    .bind(id).first<{ id: string; name: string; email: string; image: string | null }>();
  return row ? { ...row, emailVerified: true, image: accountImageUrl(row.image, row.id) } : null;
}

async function recentRoute(db: D1Database, user: string, route: unknown) {
  if (route === '#/sitios') return route;
  if (typeof route !== 'string') return null;
  const workspace = /^#\/espacios\/([\w-]{1,100})\/sitios$/.exec(route);
  if (workspace) {
    const member = await db.prepare(`SELECT 1 FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
      WHERE m.workspace_id=? AND m.user_id=? AND w.archived_at IS NULL`).bind(workspace[1], user).first();
    return member ? route : null;
  }
  const site = /^#\/sitios\/([\w-]{1,100})\/(diseno|cms|revision)$/.exec(route);
  if (!site) return null;
  const role = await db.prepare(`SELECT a.role FROM site_access a JOIN workspaces w ON w.id=a.workspace_id
    WHERE a.site_id=? AND a.user_id=? AND (a.workspace_role IS NULL OR w.archived_at IS NULL)`).bind(site[1], user).first<Role>('role');
  if (!role) return null;
  const mode = siteEditorMode(role, site[2] === 'cms' ? 'cms' : site[2] === 'revision' ? 'review' : 'design');
  return '#/sitios/' + site[1] + '/' + editorSegments[mode];
}

// Wrangler supplies a precompiled module, so Workers never compile Wasm from a byte string at runtime.
configureWasm(passwordModule);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url),
      path = url.pathname.split('/').filter(Boolean);
    try {
      if (path[0] === 'media' && path[1] === 'published')
        return await assetRoute(request, env, path[2], path[3]);
      if (path[0] !== 'api') return env.ASSETS.fetch(request);
      if (path.length === 4 && path[1] === 'public' && path[2] === 'forms' && validId(path[3]))
        return await publicSiteFormRoute(request, env, path[3], ctx);
      if (url.origin !== new URL(env.APP_ORIGIN).origin)
        throw new HttpError(403, 'Origen no autorizado.');
      const origin = request.headers.get('Origin');
      if (!['GET', 'HEAD'].includes(request.method) && origin !== url.origin)
        throw new HttpError(403, 'La operación requiere el origen de Forma.');
      if (path[1] === 'local' && path[2] === 'mail') {
        if (!localMode(env) || request.method !== 'GET') throw new HttpError(404, 'Ruta no disponible.');
        const { results } = await env.DB.prepare(
          'SELECT url,subject,created FROM local_mail WHERE recipient=? ORDER BY id DESC LIMIT 10',
        )
          .bind(url.searchParams.get('email') ?? '')
          .all();
        return json({ messages: results });
      }
      const identity = auth(env);
      if (path[1] === 'auth') {
        const route = path.slice(2).join('/');
        if (
          !/^(?:sign-in\/(email|social)|sign-up\/email|callback\/(google|github)|verify-email|send-verification-email|sign-out|get-session|request-password-reset|reset-password(?:\/[\w.-]+)?|list-accounts|link-social)$/.test(
            route,
          )
        )
          throw new HttpError(404, 'Ruta no disponible.');
        if (route === 'verify-email' && request.method === 'GET') {
          const token = url.searchParams.get('token') ?? '';
          const used = await env.DB.prepare(
            'DELETE FROM verified_mail_links WHERE fingerprint=? AND expires>? RETURNING fingerprint',
          )
            .bind(await digest(token), Date.now())
            .first();
          if (!used) return Response.redirect(env.APP_ORIGIN + '/login?verification=expired', 303);
        }
        if (
          [
            'sign-in/email',
            'sign-up/email',
            'request-password-reset',
            'send-verification-email',
          ].includes(route) &&
          request.method === 'POST'
        ) {
          const data = await body(request.clone(), 12000);
          const email = String(data?.email ?? '')
              .trim()
              .toLowerCase()
              .slice(0, 254),
            login = route === 'sign-in/email';
          const attempts = await sessionStore(env).increment(
            'identity-attempt:' + route + ':' + email,
            login ? 300 : 3600,
          );
          if (attempts > (login ? 18 : 8))
            throw new HttpError(429, 'Espera unos minutos antes de volver a intentarlo.');
        }
        if (route === 'list-accounts' || route === 'link-social') {
          const session = await identity.api.getSession({ headers: request.headers });
          if (!session || !await liveIdentity(env.DB, session.user.id)) throw new HttpError(401, 'Inicia sesión para continuar.');
        }
        const response = await identity.handler(request);
        const signIn = route === 'sign-in/email' || route === 'sign-in/social';
        // Session cookies carry the credential. Never repeat it in a client-readable JSON field.
        if (
          response.ok &&
          response.headers.get('Content-Type')?.includes('application/json') &&
          (signIn || route === 'sign-up/email' || route === 'get-session')
        ) {
          let data = await response.json<any>();
          if ((signIn || route === 'get-session') && data?.user?.id) {
            const current = await liveIdentity(env.DB, data.user.id);
            if (!current && signIn) throw new HttpError(401, 'La cuenta no está disponible.');
            if (current) data.user = { ...data.user, ...current };
            else data = null;
          }
          if (data) {
            delete data.token;
            if (data.session) delete data.session.token;
          }
          const headers = new Headers(response.headers);
          headers.delete('Content-Length');
          headers.set('Cache-Control', 'private, no-store');
          return new Response(JSON.stringify(data), { status: response.status, headers });
        }
        return response;
      }
      const session = await identity.api.getSession({ headers: request.headers });
      const user = session?.user ? await liveIdentity(env.DB, session.user.id) : null;
      if (path[1] === 'session' && request.method === 'GET') {
        if (session && localMode(env)) ctx.waitUntil(processAccountDeletions(env));
        const savedRoute = user
          ? await env.DB.prepare(
              "SELECT value FROM preferences WHERE user_id=? AND site_id='' AND key='route'",
            )
              .bind(user.id)
              .first<string>('value')
          : null;
        return json({
          user: user
            ? {
                id: user.id,
                name: user.name,
                email: user.email,
                image: user.image,
                emailVerified: true,
                validUntil: session?.session.expiresAt,
                aiAvailable: aiConfig(env) !== null,
                aiImagesAvailable: aiImageConfig(env) !== null,
              }
            : null,
          google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
          github: !!(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
          localSmokeReady: localMode(env) ? !env.VERCEL_TOKEN : undefined,
          lastRoute: user && savedRoute ? await recentRoute(env.DB, user.id, savedRoute) : null,
        });
      }
      if (
        !user ||
        (request.headers.has('X-Forma-User') && request.headers.get('X-Forma-User') !== user.id)
      )
        throw new HttpError(401, 'Inicia sesión para continuar.');
      if (path[1] === 'account') {
        if (path[2] === 'deletion') {
          if (localMode(env) && request.method === 'GET') ctx.waitUntil(processAccountDeletions(env));
          const response = await accountDeletionRoute(request, env, user, path.slice(2));
          if (request.method === 'POST') ctx.waitUntil(deliverAccountDeletionNotices(env, user.id));
          return response;
        }
        return await accountProfileRoute(request, env, user, path.slice(2));
      }
      if (path[1] === 'password' && request.method === 'POST') {
        if (!session || Date.now() - new Date(session.session.createdAt).getTime() > 300000)
          throw new HttpError(403, 'Vuelve a iniciar sesión para añadir una contraseña.');
        const data = await body(request, 2048);
        if (
          typeof data.newPassword !== 'string' ||
          data.newPassword.length < 12 ||
          data.newPassword.length > 128
        )
          throw new HttpError(400, 'Usa entre 12 y 128 caracteres.');
        try {
          await identity.api.setPassword({
            headers: request.headers,
            body: { newPassword: data.newPassword },
          });
        } catch {
          throw new HttpError(409, 'No se pudo añadir la contraseña. Revisa tus métodos de acceso.');
        }
        return json({ ok: true });
      }
      if (path[1] === 'recent' && request.method === 'PUT') {
        const { route, site } = await body(request, 1024);
        if (site !== undefined && (!validId(site) || !Object.values(editorSegments).some(mode => route === '#/sitios/' + site + '/' + mode)))
          throw new HttpError(400, 'Ruta no válida.');
        if (typeof route !== 'string' || await recentRoute(env.DB, user.id, route) !== route) throw new HttpError(404, 'Destino no disponible.');
        await env.DB.prepare(
          "INSERT INTO preferences VALUES(?,'','route',?) ON CONFLICT DO UPDATE SET value=excluded.value",
        )
          .bind(user.id, route)
          .run();
        return json({ ok: true });
      }
      if (path.length === 5 && (path[1] === 'sites' || path[1] === 'workspaces') && validId(path[2]) &&
        path[3] === 'ai' && path[4] === 'help') return await formaAssistantRoute(request, env, user, path[1], path[2]);
      if (path[1] === 'sites' && validId(path[2])) {
        if (path.length === 5 && path[3] === 'ai' && (path[4] === 'design' || path[4] === 'design-image'))
          return await aiDesignRoute(request, env, user, path[2], path[4] === 'design-image');
        if (path.length === 5 && path[3] === 'ai' && path[4] === 'cms-record')
          return await siteAiRecordRoute(request, env, user, path[2]);
        if (path[3] === 'fonts')
          return await googleFontsRoute(request,env,user,path[2],path.slice(4));
        if (path.length === 5 && path[3] === 'integrations' && path[4] === 'public') {
          if (request.method !== 'GET') throw new HttpError(405, 'Método no admitido.');
          await roleFor(env.DB,user.id,path[2],canDesign);
          return json(await publishedAppsForSite(env,path[2]));
        }
        if ((path.length === 4 || path.length === 5) && path[3] === 'integrations')
          return await integrationSettingsRoute(request,env,user,path[2],path[4]);
        if (path.length === 4 && path[3] === 'form-settings') return await formSettingsRoute(request,env,user,path[2]);
        if (path.length === 5 && path[3] === 'forms' && path[4] === 'submissions')
          return await siteFormSubmissionsRoute(request,env,user,path[2]);
      }
      if (path[1] === 'workspaces' && validId(path[2]) && path[3] === 'ai' && path[4] === 'skills' &&
        (path.length === 5 || (path.length === 6 && validId(path[5]))))
        return await siteSkillsRoute(request, env.DB, user.id, path[2], path[5]);
      if (path.length === 5 && path[1] === 'workspaces' && validId(path[2]) && path[3] === 'ai' &&
        (path[4] === 'site-plan' || path[4] === 'site-page' || path[4] === 'site-image'))
        return await workspaceAiRoute(request, env, user, path[2], path[4]);
      if (path[1] === 'sites' && path[3] === 'assets')
        return await assetRoute(request, env, path[2], path[4], user);
      if (path[1] === 'sites' && path.length === 3 && validId(path[2]) && request.method === 'DELETE')
        return await deleteManagedSite(env, path[2], user.id);
      if (path[1] === 'sites' && path.length === 4 && validId(path[2]) && path[3] === 'duplicate' && request.method === 'POST')
        return await duplicateSite(request, env, user, path[2], ctx);
      if (path[1] === 'sites' && path.length === 4 && path[3] === 'published-preview' && request.method === 'GET')
        return await publishedPreview(env, path[2], user.id);
      if (path[1] === 'sites' && path.length === 4 && validId(path[2]) && path[3] === 'publication-domains')
        return await productionDomainsRoute(request, env, user, path[2]);
      if (path[1] === 'sites' && path[3] === 'releases')
        return await releaseRoute(request, env, user, path[2], ctx);
      return await workspaceRoute(request, env, user, path.slice(1), ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ message: e.message }, e.status);
      if (e instanceof VercelError) {
        // A service credential error does not invalidate the user's Forma session.
        const status = e.status === 401 || e.status === 403 ? 503 : e.status || 502;
        return json({ message: e.message }, status);
      }
      console.error('forma_request_failed', {
        route: path[1] ?? 'asset',
        kind: e instanceof Error ? e.name : 'unknown',
      });
      return json({ message: 'Forma no pudo completar la operación.' }, 500);
    }
  },
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (localMode(env) && event.cron === 'local-maintenance') {
      ctx.waitUntil(Promise.all([processAccountDeletions(env),deliverCommentMentions(env),processDueSiteBackups(env),processFormDeliveries(env),processCmsWithdrawals(env)]));
      return;
    }
    if (localMode(env) && event.cron === 'account-deletions') {
      ctx.waitUntil(processAccountDeletions(env));
      return;
    }
    ctx.waitUntil(
      Promise.all([
        processDue(env),
        processCmsWithdrawals(env),
        processHostingDue(env),
        processSiteDuplications(env),
        processDueSiteBackups(env),
        processAccountDeletions(env),
        deliverCommentMentions(env),
        processFormDeliveries(env),
        env.DB.prepare('DELETE FROM verified_mail_links WHERE expires<?').bind(Date.now()).run(),
        env.DB.prepare(
          'DELETE FROM private_auth WHERE fingerprint IN (SELECT fingerprint FROM private_auth WHERE expires<? LIMIT 500)',
        )
          .bind(Date.now())
          .run(),
      ]),
    );
  },
} satisfies ExportedHandler<Env>;
