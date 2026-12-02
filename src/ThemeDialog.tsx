import { useId, useRef, type RefObject } from 'react';
import { Modal } from './Dialogs';
import { darkStyleLabels, themeLabels, type DarkStyle, type Theme, type ThemeControl } from './theme';
import { LineStyleOptions } from './LineStyleOptions';
import './themeDialog.css';

type Palette = 'light' | DarkStyle;

function ThemeSample({ palette }: { palette: Palette }) {
  return <div className="theme-sample" data-theme-sample={palette}>
    <span>Ancho</span>
    <div className="theme-sample-width"><input readOnly tabIndex={-1} value="0" aria-label="Ancho de muestra" /><small>PX</small></div>
    <span>Borde</span><LineStyleOptions label="Borde de muestra" value="none" />
  </div>;
}

function ThemeChoice({ group, label, checked, palette, split, compact, focus, onSelect }: {
  group: string; label: string; checked: boolean; palette: Palette; split?: boolean; compact?: boolean;
  focus?: RefObject<HTMLInputElement | null>; onSelect: () => void;
}) {
  const id = useId();
  return <div className={'theme-choice' + (compact ? ' theme-choice-compact' : '')}>
    <input id={id} type="radio" name={group} ref={focus} checked={checked} onChange={onSelect} />
    <div className="theme-choice-preview" aria-hidden="true" inert>
      <ThemeSample palette={palette} />
      {split && <ThemeSample palette="light" />}
    </div>
    <label htmlFor={id}>{compact && <span className="theme-choice-indicator" aria-hidden="true" />}{label}</label>
  </div>;
}

export function ThemeDialog({ control: { preferences, activeTheme, change }, onClose }: { control: ThemeControl; onClose: () => void }) {
  const group = useId(), focus = useRef<HTMLInputElement>(null);
  const { theme, darkStyle } = preferences;
  return <Modal title="Personalizar tema" className="theme-dialog" initialFocus={focus} onClose={onClose}>
    <div className="theme-dialog-body">
      <fieldset className="theme-section" aria-describedby={group+'-general-note'}>
        <legend>Tema general</legend>
        <p id={group+'-general-note'}>Apariencia de toda la aplicación.</p>
        <div className="theme-choices">
          {(Object.keys(themeLabels) as Theme[]).map(value =>
            <ThemeChoice key={value} group={group+'-theme'} label={themeLabels[value]} checked={value === theme}
              palette={value === 'light' ? 'light' : darkStyle} split={value === 'system'} focus={value === theme ? focus : undefined}
              onSelect={() => change({ theme: value })} />)}
        </div>
      </fieldset>
      {activeTheme === 'dark' && <fieldset className="theme-section" aria-describedby={group+'-dark-note'}>
        <legend>Estilo del tema oscuro</legend>
        <p id={group+'-dark-note'}>Elegí el tono que se usa cuando el tema oscuro está activo.</p>
        <div className="theme-choices theme-dark-choices">
          {(Object.keys(darkStyleLabels) as DarkStyle[]).map(value =>
            <ThemeChoice key={value} group={group+'-dark'} label={darkStyleLabels[value]} checked={value === darkStyle}
              palette={value} compact onSelect={() => change({ darkStyle: value })} />)}
        </div>
      </fieldset>}
    </div>
  </Modal>;
}
