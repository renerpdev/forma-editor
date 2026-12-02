import type { FormNotificationOptions } from './formNotifications';

export const integrationIds = ['googleTag', 'googleMaps', 'metaPixel', 'turnstile', 'recaptcha', 'resend'] as const;
export type IntegrationId = typeof integrationIds[number];
export type CaptchaProvider = 'turnstile' | 'recaptcha';

export interface FormSettings {
  enabled: boolean;
  captcha: 'none' | CaptchaProvider;
  delivery: 'inbox' | 'resend';
  recipient: string;
  notifications?: FormNotificationOptions;
}

export const defaultFormSettings: Readonly<FormSettings> = {
  enabled: false, captcha: 'none', delivery: 'inbox', recipient: '',
};

export interface IntegrationSettingsResponse {
  revision: number;
  apps: {
    googleTag?: { tags: { name: string; id: string }[] };
    googleMaps?: { apiKey: string };
    metaPixel?: { pixelId: string; waitForConsent: boolean };
    turnstile?: { siteKey: string; hasSecret: boolean };
    recaptcha?: { siteKey: string; hasSecret: boolean };
    resend?: { sender: string; hasSecret: boolean };
  };
  forms: FormSettings;
}

export interface PublicSiteIntegrations {
  googleTagIds?: string[];
  googleMapsKey?: string;
  metaPixel?: { pixelId: string; waitForConsent: boolean };
  forms?: { captcha: FormSettings['captcha']; siteKey?: string };
}

export interface SiteFormSubmission {
  id: string;
  formName: string;
  pagePath: string;
  sourceHost: string;
  createdAt: number;
  fields: Record<string, string | string[]>;
  deliveryStatus: 'stored' | 'pending' | 'sent' | 'failed';
}

export interface SiteFormSubmissionPage {
  submissions: SiteFormSubmission[];
  nextCursor: string | null;
  total: number;
  forms: { name: string; count: number }[];
}

export function isIntegrationId(value: unknown): value is IntegrationId {
  return integrationIds.some(id => id === value);
}

export const googleTagLimit = 25;
export const validGoogleTagId = (value: string) => /^(?:(?:G|GT|GTM)-[A-Z0-9]{1,64}|AW-[0-9]{1,32})$/.test(value);
export const validGoogleMapsKey = (value: string) => /^AIza[A-Za-z0-9_-]{35}$/.test(value);
export const validMetaPixelId = (value: string) => /^[0-9]{1,32}$/.test(value);
export const validCaptchaSiteKey = (value: string) => /^[A-Za-z0-9_-]{1,256}$/.test(value);
