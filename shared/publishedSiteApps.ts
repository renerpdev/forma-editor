import type { PublicSiteIntegrations } from './siteIntegrations';

// Only the Worker can add this projection to a release. Editor sync never accepts this resource key.
export const publishedAppsKey = 'publication/apps';
export interface PublishedSiteApps {
  apps: PublicSiteIntegrations;
  formEndpoint?: string;
}
