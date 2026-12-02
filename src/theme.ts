import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

export const themeLabels = { system: 'Sistema', light: 'Claro', dark: 'Oscuro' } as const;
export const darkStyleLabels = { brighter: 'Más claro', default: 'Estándar', darker: 'Más oscuro' } as const;
export type Theme = keyof typeof themeLabels;
export type DarkStyle = keyof typeof darkStyleLabels;
interface ThemePreferences { theme: Theme; darkStyle: DarkStyle }

const defaults: ThemePreferences = { theme: 'dark', darkStyle: 'default' };
const browserKey = 'forma.appearance';
const isTheme = (value: unknown): value is Theme => typeof value === 'string' && Object.hasOwn(themeLabels, value);
const systemScheme = () => matchMedia('(prefers-color-scheme: light)');
const readSystemTheme = () => systemScheme().matches ? 'light' : 'dark';

function subscribeSystemTheme(notify: () => void) {
  const media = systemScheme();
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

function readPreferences(key: string): ThemePreferences {
  try {
    const saved = localStorage.getItem(key);
    // The existing account key may still contain a plain scheme from the editor menu.
    if (isTheme(saved)) return { ...defaults, theme: saved };
    if (!saved) return defaults;
    const prefs = JSON.parse(saved);
    return {
      theme: isTheme(prefs?.theme) ? prefs.theme : defaults.theme,
      darkStyle: typeof prefs?.darkStyle === 'string' && Object.hasOwn(darkStyleLabels, prefs.darkStyle) ? prefs.darkStyle : defaults.darkStyle,
    };
  } catch { return defaults; }
}

function remember(key: string, prefs: ThemePreferences) {
  try { localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* Keep the active theme in memory. */ }
}

export function useFormaTheme(actor?: string) {
  const key = actor ? 'forma.editor.theme:' + actor : browserKey;
  const [preferences, setPreferences] = useState(() => readPreferences(key));
  useLayoutEffect(() => {
    const saved = readPreferences(key);
    setPreferences(saved);
    // Loading and sign-in share the last appearance on this browser without needing an account ID.
    if (actor) remember(browserKey, saved);
    function synchronize(event: StorageEvent) {
      if (event.storageArea === localStorage && (event.key === key || event.key === null)) setPreferences(readPreferences(key));
    }
    window.addEventListener('storage', synchronize);
    return () => window.removeEventListener('storage', synchronize);
  }, [key, actor]);

  const { theme, darkStyle } = preferences;
  const systemTheme = useSyncExternalStore(subscribeSystemTheme, readSystemTheme);
  const activeTheme = theme === 'system' ? systemTheme : theme;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.formaTheme = activeTheme;
    root.dataset.formaDarkStyle = darkStyle;
    return () => {
      delete root.dataset.formaTheme;
      delete root.dataset.formaDarkStyle;
    };
  }, [activeTheme, darkStyle]);

  function change(patch: Partial<ThemePreferences>) {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    remember(key, next);
    if (actor) remember(browserKey, next);
  }
  return { preferences, activeTheme, change };
}

export type ThemeControl = ReturnType<typeof useFormaTheme>;
