import type { PublishedSiteApps } from '../shared/publishedSiteApps';
import { publicIntegrationConfig } from './siteIntegrations';
import { HttpError, type Env } from './types';

export function publicFormReceiverOrigin(env: Env): string | undefined {
  let url: URL;
  try { url = new URL(env.FORMS_PUBLIC_ORIGIN || env.APP_ORIGIN); }
  catch { return undefined; }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
    ['localhost','127.0.0.1','[::1]'].includes(url.hostname)) return undefined;
  return url.origin;
}

export async function publishedAppsForSite(env: Env, site: string, publishing = false): Promise<PublishedSiteApps> {
  const apps = await publicIntegrationConfig(env, site);
  if (!apps.forms) return { apps };
  const origin = publicFormReceiverOrigin(env);
  if (publishing && !origin)
    throw new HttpError(409,'Para publicar formularios administrados, el backend de Forma necesita un origen HTTPS público. Configura FORMS_PUBLIC_ORIGIN o desactiva la recepción en Formularios.');
  return { apps, formEndpoint: origin && origin + '/api/public/forms/' + encodeURIComponent(site) };
}
