import { MembersSettings } from './MembersSettings';
import { cloudUser, onCloud, syncNow, syncStatus } from './cloudClient';
import { useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, Download, HardDrive, Image, RotateCcw, Settings2, Upload } from 'lucide-react';
import { readCachedSite, readSite, saveSite, type SiteDocument } from './accountStore';
import { UnsavedDraft } from './accountRoutes';
import { imageFileTypes, readImageFile } from './imageFile';
import type { SiteSettings as Settings } from './model';
import { siteLanguage, siteOrigin } from './siteMetadata';
import type { Backup } from './workspace';
import type { SettingsProps } from './SiteSettingsLayout';
import { SiteBackups } from './SiteBackups';
import { SiteSettingsToolbar } from './SiteSettingsToolbar';
import { SitePublicationSettings } from './SitePublicationSettings';
import { SiteSeoPanel } from './SiteSeoPanel';
import { SiteFontsPanel } from './SiteFontsPanel';
import { siteFontsError, type SiteFontFamily } from '../shared/siteFonts';
import { syncEditByteLimit, syncEditBytes } from '../shared/documents';
import { SiteIntegrationsPanel } from './SiteIntegrationPanels';
import { SiteFormsPanel } from './SiteFormsPanel';
import { createIntegrationSettingsSource } from './useIntegrationSettings';
import { whenIdle } from './whenIdle';
import { SettingsLoading, SettingsSkeleton } from './SettingsSkeleton';
import type { SiteSeoSettings } from '../shared/siteSeo';

const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

interface DraftTools {
  backup: typeof import('./workspace');
  imageSource: typeof import('./assets').imageSource;
}
interface LoadedDraft { record: SiteDocument; tools: DraftTools }

async function loadDraftTools(): Promise<DraftTools> {
  const [backup, { imageSource }] = await Promise.all([import('./workspace'), import('./assets')]);
  return { backup, imageSource };
}

export function preloadSiteSettings() { void loadDraftTools().catch(() => {}); }

function settingsFor(loaded: LoadedDraft | undefined, fallback: string): Settings {
  if (!loaded || loaded.record.loadError)
    return { name: fallback, domain: '', hosting: 'static', language: loaded ? 'es' : '' };
  const details = loaded.tools.backup.backupSettings(loaded.record.current);
  return { ...details, language: siteLanguage(details.language) || 'es', favicon: loaded.tools.imageSource(details.favicon) || undefined };
}

export function SiteSettings(props: SettingsProps) {
  const { siteId, context } = props;
  const authorized = Boolean(context);
  const [loaded, setLoaded] = useState<LoadedDraft>();
  const [loadingError, setLoadingError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const version = useRef(0);
  const integrationSource = useMemo(() => createIntegrationSettingsSource(siteId), [siteId]);
  const install = useCallback((stored: SiteDocument, tools: DraftTools) => {
    version.current++;
    let next = stored;
    try { tools.backup.verifyBackup(stored.current); }
    catch (cause) { next = { ...stored, loadError: errorMessage(cause, 'No se pudo abrir este sitio.') }; }
    setLoaded({ record: next, tools });
    setLoadingError('');
  }, []);
  useEffect(() => {
    if (!authorized) return;
    let cancelled = false;
    const read = async (pull: boolean) => {
      const ticket = ++version.current;
      try {
        const [stored, tools] = await Promise.all([pull ? readSite(siteId) : readCachedSite(siteId), loadDraftTools()]);
        if (cancelled || version.current !== ticket) return;
        if (!stored) throw new Error('No se encontró el guardado de este sitio.');
        install(stored, tools);
      } catch (cause) {
        if (!cancelled && version.current === ticket) setLoadingError(errorMessage(cause, 'No se pudieron abrir los ajustes.'));
      }
    };
    const refresh = () => { void read(true); };
    refresh();
    const changed = onCloud('changed', event => { if ((event as CustomEvent).detail === siteId) void read(false); });
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      cancelled = true; changed();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [siteId, attempt, install, authorized]);
  useEffect(() => {
    if (!authorized || !cloudUser() || context?.site.pendingCreation) return;
    const cancel = whenIdle(() => { if (navigator.onLine) void integrationSource.read().catch(() => {}); });
    const invalidate = (event: Event) => { if ((event as CustomEvent).detail === siteId) integrationSource.clear(); };
    const revoked = onCloud('revoked', invalidate), changed = onCloud('role-changed', invalidate);
    return () => { cancel(); revoked(); changed(); integrationSource.clear(); };
  }, [siteId, authorized, context?.site.pendingCreation, integrationSource]);

  const sectionKey = props.section + (props.formsView ?? '') + Boolean(props.showZipExport);
  return <SettingsForm key={sectionKey} {...props} initial={authorized ? loaded : undefined} onRecord={install}
    integrationSource={integrationSource} loadingError={loadingError} onRetry={() => {
      setLoadingError(''); setAttempt(current => current + 1);
    }} />;
}

function SettingsForm({ siteId, context, initial, section, formsView, showZipExport, onSection, navRef, onDashboard, onEditor, onUpdated,
  onBusyChange, onDraftUnavailable, onRecord, integrationSource, loadingError, onRetry }: SettingsProps & {
  initial?: LoadedDraft; onRecord: (record: SiteDocument, tools: DraftTools) => void;
  integrationSource: ReturnType<typeof createIntegrationSettingsSource>; loadingError: string; onRetry: () => void;
}) {
  const siteName = context?.site.name ?? '';
  const [loaded, setLoaded] = useState(initial);
  const record = context ? loaded?.record : undefined;
  const tools: DraftTools | undefined = context ? loaded?.tools : undefined;
  const [saved, setSaved] = useState(() => settingsFor(initial, siteName));
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [candidate, setCandidate] = useState<Backup>();
  const [restorePrevious, setRestorePrevious] = useState(false);
  const [sectionDirty, setSectionDirty] = useState(false);
  const [fontSyncIssue, setFontSyncIssue] = useState('');
  const operation = useRef(false);
  const iconInput = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const zipSummary = useRef<HTMLElement>(null);
  const form = useId();
  const dirty = (Object.keys(saved) as (keyof Settings)[]).some(key => saved[key] !== draft[key]);
  const pendingChanges = dirty || sectionDirty || Boolean(candidate);
  const loadError = record?.loadError;
  const draftLoading = !context || (!record && !loadingError);
  const draftLocked = busy || !record;
  const onlineAccount = Boolean(cloudUser());
  const cloudBackups = onlineAccount && section === 'backups';
  const usesDraft = section === 'general' || section === 'seo' || section === 'fonts' || section === 'backups' || section === 'publication';
  useEffect(() => { onDraftUnavailable(Boolean(loadError)); }, [loadError, onDraftUnavailable]);
  useEffect(() => {
    if (busy || pendingChanges || initial?.record.revision === loaded?.record.revision && siteName === saved.name) return;
    const values = settingsFor(initial, siteName);
    setLoaded(initial); setSaved(values); setDraft(values);
  }, [initial, pendingChanges, loaded?.record.revision, siteName, saved.name, busy]);
  useEffect(() => {
    if (showZipExport) zipSummary.current?.focus();
  }, [showZipExport]);
  const operationBusy = useCallback((active: boolean) => {
    operation.current = active;
    setBusy(active);
    onBusyChange(active);
  }, [onBusyChange]);
  useImperativeHandle(navRef, () => ({
    async beforeLeave(discardDraft) {
      if (operation.current) throw new Error('Espera a que termine la operación del sitio.');
      if (pendingChanges && !discardDraft) throw new UnsavedDraft();
    },
  }), [pendingChanges]);

  async function reloadRestored() {
    if (!context) return;
    const [restored, draftTools] = await Promise.all([readSite(siteId), loadDraftTools()]);
    if (!restored) throw new Error('No se pudo volver a cargar el borrador restaurado.');
    accepted(restored, draftTools, '');
  }

  async function saveSeo(seo: SiteSeoSettings) {
    if (operation.current || !record || !tools || loadError) throw new Error('El borrador todavía no está disponible.');
    operationBusy(true);
    try {
      const next = tools.backup.applyBackupSettings(record.current, { ...saved, seo: Object.keys(seo).length ? seo : undefined });
      accepted(await saveSite(siteId, next, record.revision), tools, '');
    } finally { operationBusy(false); }
  }

  async function syncFonts() {
    setFontSyncIssue('');
    if (!navigator.onLine) { setFontSyncIssue('La sincronización requiere conexión.'); return; }
    try {
      await syncNow(siteId);
      const status = syncStatus(siteId);
      if (status?.label !== 'Sincronizado') throw new Error(status?.detail || 'Las fuentes siguen pendientes de sincronizar.');
    } catch (cause) { setFontSyncIssue(errorMessage(cause,'No se pudo sincronizar la configuración de fuentes.')); }
  }

  async function saveFonts(fonts: SiteFontFamily[]) {
    if (!record || !tools) throw new Error('El borrador todavía no está disponible.');
    const error = siteFontsError(fonts, onlineAccount ? siteId : undefined);
    if (error) throw new Error(error);
    // A download can outlast another manager's edit. Compare with the latest synchronized draft before replacing the library.
    if (onlineAccount && navigator.onLine) await syncNow(siteId);
    const latest = await readCachedSite(siteId);
    if (!latest || latest.loadError) throw new Error('El borrador todavía no está disponible.');
    const settings = settingsFor({ record: latest, tools },siteName);
    const storedFonts = JSON.stringify(settings.fonts ?? []);
    if (latest.revision !== record.revision && storedFonts !== JSON.stringify(saved.fonts ?? [])) {
      accepted(latest,tools,'');
      if (storedFonts === JSON.stringify(fonts)) return;
      throw new Error('Las fuentes cambiaron en otra edición. Revisá la lista actualizada antes de guardar.');
    }
    const updated = { ...settings, fonts:fonts.length ? fonts : undefined };
    if (onlineAccount) {
      // The sync worker replaces inline raster favicons with their content-addressed site URL.
      const favicon = updated.favicon?.startsWith('data:image/') ? '/api/sites/'+siteId+'/assets/'+'0'.repeat(64) : updated.favicon;
      if (syncEditBytes({key:'settings',base:0,value:JSON.stringify({...updated,favicon})}) > syncEditByteLimit)
        throw new Error('Los ajustes del sitio superan el tamaño que se puede sincronizar. Seleccioná menos variantes o alfabetos.');
    }
    const current = tools.backup.applyBackupSettings(latest.current, updated);
    accepted(await saveSite(siteId,current,latest.revision),tools,'');
    if (onlineAccount) await syncFonts();
  }

  function change(change: Partial<Settings>) {
    setDraft(current => ({ ...current, ...change }));
    setMessage('');
    setError('');
  }
  async function perform(action: () => Promise<void>, fallback: string) {
    if (operation.current) return;
    operationBusy(true); setError(''); setMessage('');
    try { await action(); }
    catch (cause) { setError(errorMessage(cause, fallback)); }
    finally { operationBusy(false); }
  }
  function accepted(record: SiteDocument, tools: DraftTools, status: string) {
    const next = { record, tools };
    const values = settingsFor(next, siteName);
    setLoaded(next); setSaved(values); setDraft(values);
    onRecord(record, tools);
    setMessage(status); setCandidate(undefined);
    onUpdated();
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = draft.name.trim(), domain = draft.domain.trim(), language = siteLanguage(draft.language);
    if (!dirty || !name || !record || !tools || loadError) return;
    if (!language) { setError('Escribe un código de idioma válido, como es o es-UY.'); return; }
    if (domain && domain !== saved.domain && !siteOrigin(domain)) {
      setError('Escribe un dominio sin ruta, como ejemplo.com.'); return;
    }
    void perform(async () => {
      const settings = { ...draft, name, domain, language };
      const current = tools.backup.applyBackupSettings(record.current, settings);
      accepted(await saveSite(siteId, current, record.revision), tools, 'Ajustes guardados.');
    }, 'No se pudieron guardar los ajustes.');
  }
  function uploadIcon(file?: File) {
    if (file) void perform(async () => { change({ favicon: await readImageFile(file) }); }, 'No se pudo cargar el icono.');
  }
  function openBackup(file?: File) {
    if (file && tools) void perform(async () => {
      const backup = tools.backup.parseBackup(await file.text());
      setCandidate(backup); setRestorePrevious(false);
    }, 'No se pudo abrir el respaldo.');
  }
  function recoverPrevious() {
    if (!record || !tools) return;
    try {
      const verifyBackup: DraftTools['backup']['verifyBackup'] = tools.backup.verifyBackup;
      verifyBackup(record.recovery);
      setCandidate(record.recovery); setRestorePrevious(true); setError(''); setMessage('');
    } catch (cause) { setError(errorMessage(cause, 'No se pudo abrir la versión anterior.')); }
  }
  function restore() {
    if (!candidate || !record || !tools) return;
    void perform(async () => {
      const current = { ...candidate, savedAt: new Date().toISOString() };
      const next = await saveSite(siteId, current, record.revision, loadError ? undefined : record.current);
      accepted(next, tools, 'Sitio restaurado.');
    }, 'No se pudo restaurar el sitio.');
  }
  const notice = <>
    {error && <p className="form-error" role="alert">{error}</p>}
    {message && <p className="account-success" role="status">{message}</p>}
  </>;

  return <section className="account-settings site-settings">
      <SiteSettingsToolbar siteId={siteId} site={context?.site} name={record ? saved.name : siteName}
        workspace={context?.workspace} workspaces={context?.workspaces ?? []}
        busy={busy} pendingChanges={pendingChanges} readable={!!record && !loadError} onBusyChange={operationBusy}
        onDashboard={onDashboard} onEditor={onEditor} onUpdated={onUpdated} />
      {usesDraft && !record && (loadingError ? <div className="integration-feedback">
        <p className="form-error" role="alert">{loadingError}</p>
        <button type="button" className="button secondary" onClick={onRetry}>Reintentar</button>
      </div> : <SettingsLoading>Cargando el borrador del sitio…</SettingsLoading>)}
      {section === 'members' && <MembersSettings site={siteId} enabled={!!context} />}
      {section === 'publication' && <section className="site-publication-settings" aria-label="Publicación">
        {onlineAccount && <SitePublicationSettings siteId={siteId} enabled={!!context} busy={busy} onBusyChange={operationBusy}
          onDirtyChange={setSectionDirty} onUpdated={onUpdated} />}
        {!loadError && <details className="site-zip-settings" open={showZipExport || !onlineAccount}>
          <summary ref={zipSummary}>Exportación ZIP<ChevronDown size={16} aria-hidden="true" /></summary>
          <form aria-label="Exportación ZIP" onSubmit={save}>
            <div className="field account-field">
              <label className="field-label" htmlFor={form + '-zip-domain'}>Dominio para el ZIP (opcional)</label>
              <input id={form + '-zip-domain'} value={record ? draft.domain : ''} placeholder={draftLoading ? 'Cargando…' : 'ejemplo.com'} inputMode="url" spellCheck={false}
                autoCapitalize="none" disabled={draftLocked} aria-describedby={form + '-zip-help'} onChange={event => change({ domain: event.target.value })} />
              <small id={form + '-zip-help'}>Si vas a alojar el ZIP en otro dominio, ingresalo aquí. Si lo dejás vacío, Forma usa el dominio de producción cuando está configurado.</small>
            </div>
            <button type="submit" className="button secondary" aria-label="Guardar dominio para el ZIP" disabled={draftLocked || !dirty}>Guardar</button>
            {notice}
          </form>
        </details>}
      </section>}
      {section === 'seo' && <SiteSeoPanel value={record ? saved.seo : undefined} loading={draftLoading} busy={draftLocked} onSave={saveSeo} onDirtyChange={setSectionDirty} />}
      {section === 'fonts' && <SiteFontsPanel siteId={siteId} value={record ? saved.fonts : undefined} loading={draftLoading} busy={draftLocked} cloud={onlineAccount}
        onSave={saveFonts} onDirtyChange={setSectionDirty} onBusyChange={operationBusy} />}
      {section === 'fonts' && fontSyncIssue && <div className="integration-feedback">
        <p className="form-error" role="alert">Las fuentes están guardadas en este navegador. {fontSyncIssue}</p>
        <button type="button" className="button secondary" disabled={busy}
          onClick={() => void perform(syncFonts,'No se pudo sincronizar la configuración de fuentes.')}>Reintentar sincronización</button>
      </div>}
      {section === 'integrations' && <SiteIntegrationsPanel siteId={siteId} enabled={!!context} source={integrationSource}
        busy={busy} onBusyChange={operationBusy} onDirtyChange={setSectionDirty} />}
      {section === 'forms' && <SiteFormsPanel siteId={siteId} enabled={!!context} source={integrationSource} view={formsView ?? 'submissions'} onView={view => onSection('forms',view)}
        busy={busy} onBusyChange={operationBusy} onDirtyChange={setSectionDirty} />}
      {cloudBackups && <SiteBackups siteId={siteId} enabled={!!context} busy={busy} pendingChanges={pendingChanges}
        onBusyChange={operationBusy} onRestored={reloadRestored} />}
      {(section === 'general' || section === 'backups') && <section className={'account-settings-panel'+(cloudBackups ? ' site-file-backups' : '')} aria-labelledby={form + '-heading'}>
        <div className="account-panel-heading"><div className="account-panel-title">
          {section === 'backups' ? <HardDrive size={18} aria-hidden="true" /> : <Settings2 size={18} aria-hidden="true" />}
          <h2 id={form + '-heading'}>{cloudBackups ? 'Respaldo en archivo' : section === 'backups' ? 'Respaldos' : 'General'}</h2></div>
          {section !== 'backups' && <button type="submit" className="button primary" form={form} disabled={draftLocked || !dirty || !draft.name.trim()}>{busy ? 'Guardando…' : 'Guardar cambios'}</button>}
        </div>
        {section === 'backups' ? <div className="account-panel-body site-backups">
          {loadError && <p className="form-error" role="alert">{loadError}</p>}
          <p className="muted-note">El respaldo editable incluye las páginas, los recursos y los ajustes de este sitio.</p>
          <div className="site-backup-actions">
            <button type="button" className="button secondary" disabled={draftLocked || !!loadError}
              onClick={() => {
                if (record && tools) void perform(async () => {
                  await tools.backup.downloadBackup(record.current, saved.name, siteId);
                  setMessage('Respaldo descargado.');
                }, 'No se pudo descargar el respaldo.');
              }}>
              <Download size={15} />Descargar respaldo editable
            </button>
            <button type="button" className="button secondary" disabled={draftLocked} onClick={() => backupInput.current?.click()}><Upload size={15} />Abrir respaldo</button>
            {record?.recovery && <button type="button" className="button secondary" disabled={busy} onClick={recoverPrevious}>
              <RotateCcw size={15} />Recuperar versión anterior
            </button>}
          </div>
          <input hidden ref={backupInput} type="file" accept=".json,application/json" onChange={event => {
            openBackup(event.currentTarget.files?.[0]); event.currentTarget.value = '';
          }} />
          {candidate && tools && <div className="site-restore-confirm">
            <h3>{restorePrevious ? 'Recuperar la versión anterior' : 'Restaurar el respaldo de ' + tools.backup.backupSettings(candidate).name}</h3>
            <p>El respaldo reemplazará el contenido y los ajustes guardados de este sitio. Podrás recuperar la versión actual aquí.</p>
            <div className="site-backup-actions">
              <button type="button" className="button secondary" disabled={busy} onClick={() => setCandidate(undefined)}>Cancelar</button>
              <button type="button" className="button primary" disabled={busy} onClick={restore}>Restaurar sitio</button>
            </div>
          </div>}
          {notice}
        </div> : <form id={form} className="account-panel-body site-settings-form" aria-busy={draftLoading || undefined} onSubmit={save}>
          <label className="field account-field"><span className="field-label">Nombre del sitio</span>
            <input value={record ? draft.name : siteName} placeholder={draftLoading ? 'Cargando…' : undefined}
              required disabled={draftLocked} onChange={event => change({ name: event.target.value })} />
            <small>Identifica el sitio en el dashboard y en el editor.</small>
          </label>
          <label className="field account-field"><span className="field-label">Idioma del sitio</span>
            <input value={record ? draft.language : ''} placeholder={draftLoading ? 'Cargando…' : 'es'} required
              disabled={draftLocked} onChange={event => change({ language: event.target.value })} />
            <small>Código de idioma del HTML, por ejemplo es-UY o en.</small>
          </label>
          <div className="site-icon-field">
            <div>
              <h3>Icono del sitio</h3>
              <p className="muted-note">Se muestra en la pestaña del navegador al abrir el sitio exportado.</p>
            </div>
            <div className="site-icon-controls">
              <div className="site-icon-sample">{draftLoading ? <SettingsSkeleton width="22px" height="22px" /> :
                record && draft.favicon ? <img src={draft.favicon} alt="Icono del sitio" /> : <Image size={22} strokeWidth={1.5} />}</div>
              <div className="site-backup-actions">
                <button type="button" className="button secondary" disabled={draftLocked} onClick={() => iconInput.current?.click()}><Upload size={15} />Subir icono</button>
                {record && draft.favicon && <button type="button" className="button secondary" disabled={busy} onClick={() => change({ favicon: undefined })}>Quitar</button>}
              </div>
              <input hidden ref={iconInput} type="file" accept={imageFileTypes} onChange={event => {
                uploadIcon(event.currentTarget.files?.[0]); event.currentTarget.value = '';
              }} />
            </div>
          </div>
          {notice}
        </form>}
      </section>}
    </section>;
}
