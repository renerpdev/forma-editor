import type { ReactNode } from 'react';
import './settingsSkeleton.css';

export function SettingsSkeleton({ width = '12ch', height = '1em', className }: {
  width?: string; height?: string; className?: string;
}) {
  return <span aria-hidden="true" className={className ? 'settings-skeleton ' + className : 'settings-skeleton'} style={{ width, height }} />;
}

export function SettingsLoading({ children }: { children: ReactNode }) {
  return <span role="status" className="settings-loading-status">{children}</span>;
}
