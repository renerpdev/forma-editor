import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { roleGroups, roleIds, type Role, type RoleGroup } from '../shared/roles';
import { positionPopover, usePopoverPosition } from './DashboardPopover';

export const roleDetails: Record<Role, { name: string; description: string }> = {
  admin: {
    name: 'Administrador',
    description: 'Administra el espacio, su equipo y todos los ajustes de sus sitios.',
  },
  'site-manager': {
    name: 'Gestor de sitios',
    description: 'Gestiona los ajustes y los colaboradores del sitio, su diseño y su CMS.',
  },
  designer: {
    name: 'Diseñador',
    description: 'Diseña páginas y componentes, edita el CMS y publica el sitio.',
  },
  marketer: {
    name: 'Especialista en marketing',
    description: 'Crea páginas y las arma con los componentes disponibles en el sitio.',
  },
  'content-editor': {
    name: 'Editor de contenido',
    description: 'Edita los registros de las colecciones del CMS.',
  },
  reviewer: {
    name: 'Revisor',
    description: 'Recorre el sitio en modo de lectura y deja comentarios.',
  },
};

const groupNames: Record<RoleGroup, string> = { full: 'Acceso completo', limited: 'Acceso limitado', free: 'Acceso gratuito' };
const groups = Object.keys(roleGroups) as RoleGroup[];

export function RoleOptions() {
  return groups.map(group => <optgroup key={group} label={groupNames[group]}>
    {roleGroups[group].map(role => <option key={role} value={role}>{roleDetails[role].name}</option>)}
  </optgroup>);
}

export function WorkspaceRoleSelect({ value, disabled, onChange }: { value: Role; disabled: boolean; onChange: (role: Role) => void }) {
  const id = useId();
  const listId = id + '-list';
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(value);
  const search = useRef({ text: '', time: 0 });
  usePopoverPosition(open, button, panel);
  useLayoutEffect(() => {
    if (open && panel.current) panel.current.scrollTop = 0;
  }, [open]);
  useLayoutEffect(() => {
    if (open) document.getElementById(listId + '-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  function choose(role: Role) {
    onChange(role);
    panel.current?.hidePopover();
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const list = panel.current;
    if (!list || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const visible = list.matches(':popover-open');
    const key = event.key;
    if (key === 'Tab') {
      if (visible) choose(active);
      return;
    }
    if (key === 'Escape' || key === 'Enter' || key === ' ') {
      if (!visible) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === 'Escape') list.hidePopover();
      else choose(active);
      return;
    }
    const index = roleIds.indexOf(visible ? active : value);
    const last = roleIds.length - 1;
    let next: Role | undefined;
    if (key === 'Home') next = roleIds[0];
    else if (key === 'End') next = roleIds[last];
    else if (key === 'ArrowDown') next = visible ? roleIds[Math.min(last, index + 1)] : value;
    else if (key === 'ArrowUp') next = visible ? roleIds[Math.max(0, index - 1)] : value;
    else if (key.length === 1) {
      const now = performance.now();
      const char = key.toLocaleLowerCase('es');
      const prefix = now - search.current.time < 600 && search.current.text !== char ? search.current.text + char : char;
      search.current = { text: prefix, time: now };
      const start = prefix.length === 1 ? index + 1 : index;
      const ordered = [...roleIds.slice(start), ...roleIds.slice(0, start)];
      next = ordered.find(role => roleDetails[role].name.toLocaleLowerCase('es').startsWith(prefix));
    }
    if (!next) return;
    event.preventDefault();
    if (!visible) list.showPopover();
    setActive(next);
  }

  return <div className="field team-field">
    <label id={id + '-label'} className="field-label" htmlFor={id}>Rol</label>
    <button id={id} ref={button} type="button" role="combobox" className="forma-select-trigger invite-role-trigger"
      aria-labelledby={id + '-label'} aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
      aria-activedescendant={open ? listId + '-' + active : undefined} popoverTarget={listId} disabled={disabled}
      onKeyDown={handleKey} onBlur={() => panel.current?.hidePopover()}>{roleDetails[value].name}</button>
    <div ref={panel} id={listId} role="listbox" aria-labelledby={id + '-label'} popover="auto" className="dashboard-popover invite-role-list"
      onBeforeToggle={event => {
        if (event.newState === 'open' && button.current) {
          setActive(value);
          button.current.focus({ preventScroll: true });
          positionPopover(button.current, event.currentTarget);
        } else search.current.text = '';
      }} onToggle={event => setOpen(event.newState === 'open')}>
      {groups.map(group => <div key={group} role="group" aria-labelledby={listId + '-group-' + group}>
        <div id={listId + '-group-' + group} className="invite-role-group">{groupNames[group]}</div>
        {roleGroups[group].map(role => {
          const optionId = listId + '-' + role;
          const { name, description } = roleDetails[role];
          return <div key={role} id={optionId} role="option" aria-selected={role === value} data-active={role === active}
            aria-labelledby={optionId + '-name'} aria-describedby={optionId + '-description'}
            onMouseDown={event => event.preventDefault()} onPointerMove={event => { if (event.pointerType === 'mouse') setActive(role); }}
            onClick={() => choose(role)}>
            {role === value && <Check size={15} aria-hidden="true" />}
            <span id={optionId + '-name'} className="invite-role-name">{name}</span>
            <span id={optionId + '-description'} className="invite-role-description">{description}</span>
          </div>;
        })}
      </div>)}
    </div>
  </div>;
}
