import { Layers2, LogOut, Moon, Settings } from 'lucide-react';
import type { CloudUser } from './cloudClient';
import { DashboardPopover } from './DashboardPopover';
import { AccountAvatar } from './AccountAvatar';

interface Props {
  user: CloudUser;
  onSettings: () => void;
  onWorkspaces: () => void;
  onTheme: () => void;
  onLogout: () => void;
}

export function AccountMenu({ user, onSettings, onWorkspaces, onTheme, onLogout }: Props) {
  const name = user.name?.trim() || user.email;
  const avatar = <AccountAvatar name={name} image={user.image} />;
  return <DashboardPopover role="menu" triggerLabel="Menú de cuenta" panelLabel="Cuenta"
    triggerClass="account-menu-trigger" panelClass="account-menu-panel" width={238} alignEnd trigger={avatar}>
    {dismiss => <>
      <div className="account-menu-identity" role="presentation">{avatar}
        <div><strong>{name}</strong><span>{user.email}</span></div>
      </div>
      <button type="button" role="menuitem" onClick={() => { dismiss(); onSettings(); }}><Settings size={15} />Ajustes de la cuenta</button>
      <button type="button" role="menuitem" onClick={() => { dismiss(); onWorkspaces(); }}><Layers2 size={15} />Espacios</button>
      <button type="button" role="menuitem" aria-haspopup="dialog" onClick={() => { dismiss(); onTheme(); }}><Moon size={15} />Tema</button>
      <div role="separator" className="account-menu-divider" />
      <button type="button" role="menuitem" onClick={() => { dismiss(); onLogout(); }}><LogOut size={15} />Cerrar sesión</button>
    </>}
  </DashboardPopover>;
}
