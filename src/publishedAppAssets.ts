import type { PublishedSiteApps } from '../shared/publishedSiteApps';
import { startPublishedAnalytics, consentStyles } from './publishedAnalytics';
import { startPublishedForms } from './publishedForms';

export function publishedAppAssets(integrations: PublishedSiteApps | undefined, siteId = '') {
  const apps = integrations?.apps;
  const scripts: string[] = [], fallback: string[] = [];
  if (apps?.googleTagIds?.length || apps?.googleMapsKey || apps?.metaPixel) {
    const analytics = { googleTagIds:apps.googleTagIds, googleMapsKey:apps.googleMapsKey, metaPixel:apps.metaPixel };
    scripts.push('(' + startPublishedAnalytics.toString() + ')(' + JSON.stringify(analytics) + ',' + JSON.stringify(siteId) + ');');
    for (const id of apps.googleTagIds ?? []) {
      if (id.startsWith('GTM-')) fallback.push('<noscript><iframe title="Google Tag Manager" height="0" width="0" style="display:none;visibility:hidden" src="https://www.googletagmanager.com/ns.html?id='+encodeURIComponent(id)+'"></iframe></noscript>');
    }
    if (apps.metaPixel && !apps.metaPixel.waitForConsent)
      fallback.push('<noscript><img alt="" width="1" height="1" style="display:none" src="https://www.facebook.com/tr?id='+encodeURIComponent(apps.metaPixel.pixelId)+'&amp;ev=PageView&amp;noscript=1"></noscript>');
  }
  if (apps?.forms)
    scripts.push('(' + startPublishedForms.toString() + ')(' + JSON.stringify(apps.forms) + ',' + JSON.stringify(integrations?.formEndpoint ?? '') + ');');
  return { script:scripts.join('\n'), fallback:fallback.join('\n'), css:apps?.metaPixel?.waitForConsent ? consentStyles : '' };
}
