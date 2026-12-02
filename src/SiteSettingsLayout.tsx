import { useState, type ReactNode, type Ref } from 'react';
import { ArrowLeft, CaseSensitive, FormInput, HardDrive, Plug, Search, Send, Settings2, Users } from 'lucide-react';
import type { AccountWorkspace, SiteSummary, WorkspaceSummary } from './accountStore';
import type { NavigationGuard, SiteFormsView, SiteSettingsSection } from './accountRoutes';
import { cloudUser } from './cloudClient';
import { AccountColumns } from './Dashboard';
import { SiteSettings } from './SiteSettings';
export { preloadSiteSettings } from './SiteSettings';

export const settingsSections = [
  { key: 'general', name: 'General', Icon: Settings2 },
  { key: 'publication', name: 'Publicación', Icon: Send },
  { key: 'members', name: 'Acceso al sitio', Icon: Users, cloud: true },
  { key: 'seo', name: 'SEO', Icon: Search },
  { key: 'forms', name: 'Formularios', Icon: FormInput, cloud: true },
  { key: 'fonts', name: 'Fuentes', Icon: CaseSensitive },
  { key: 'integrations', name: 'Integraciones', Icon: Plug, cloud: true },
  { key: 'backups', name: 'Respaldos', Icon: HardDrive },
] as const;

type SettingsContext = { site: SiteSummary; workspace: AccountWorkspace; workspaces: WorkspaceSummary[] };
interface SettingsNavigation {
  siteId: string;
  section: SiteSettingsSection;
  formsView?: SiteFormsView;
  showZipExport?: boolean;
  navRef: Ref<NavigationGuard>;
  onSection: (section: SiteSettingsSection, formsView?: SiteFormsView) => void;
  onDashboard: () => void;
  onEditor: () => void;
  onUpdated: () => void;
}

export type SettingsProps = SettingsNavigation & {
  context?: SettingsContext;
  onBusyChange: (busy: boolean) => void;
  onDraftUnavailable: (unavailable: boolean) => void;
};

export function SiteSettingsLayout({ context, fallback, ...navigation }: SettingsNavigation & {
  context?: SettingsContext;
  fallback?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const onlineAccount = Boolean(cloudUser());
  const sections = settingsSections.filter(item => onlineAccount || !('cloud' in item));
  const needsDraft = (key: SiteSettingsSection) => key === 'general' || key === 'seo' || key === 'fonts' ||
    (key === 'publication' && !onlineAccount);
  const requested = sections.some(item => item.key === navigation.section) ? navigation.section : 'general';
  const section = unreadable && needsDraft(requested) ? 'backups' : requested;
  return <AccountColumns sidebar={<>
    <button type="button" className="account-back" onClick={navigation.onDashboard}><ArrowLeft size={16} />Todos los sitios</button>
    <nav className="account-nav site-settings-nav" aria-label="Ajustes del sitio">
      {sections.map(({ key, name, Icon }) => <button key={key} type="button" aria-current={section === key ? 'page' : undefined}
        disabled={Boolean(fallback) || busy || (unreadable && needsDraft(key))} onClick={() => navigation.onSection(key)}>
        <Icon size={16} />{name}
      </button>)}
    </nav>
  </>}>
    {fallback ?? <SiteSettings {...navigation} context={context} section={section}
      onBusyChange={setBusy} onDraftUnavailable={setUnreadable} />}
  </AccountColumns>;
}
