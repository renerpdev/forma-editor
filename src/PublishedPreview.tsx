import { useEffect, useMemo, useState } from 'react';
import type { Editor } from 'grapesjs';
import { api } from './cloudClient';
import { createCore, readProject } from './core';
import type { Project } from './model';
import { previewSite, routesFor } from './render';
import { ScriptPreview } from './ScriptPreview';
import { LoadingScreen } from './LoadingScreen';
import { embedBackupAssets, sanitizeDocument, verifyBackup, type Backup } from './workspace';
import './publishing.css';

interface PublishedSite {
  siteId: string;
  backupId?: string;
  editor: Editor;
  project: Project;
}

export function PublishedPreview({ siteId, backupId, onDashboard }: {
  siteId: string; backupId?: string; onDashboard: () => void;
}) {
  const [site, setSite] = useState<PublishedSite>();
  const [error, setError] = useState('');
  const [path, setPath] = useState('/');
  const [width, setWidth] = useState(window.innerWidth);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let editor: Editor | undefined;
    setError('');
    setSite(undefined);
    setPath('/');
    async function load() {
      const endpoint = '/sites/' + encodeURIComponent(siteId) + (backupId
        ? '/backups/' + encodeURIComponent(backupId) + '/preview'
        : '/published-preview');
      const { snapshot } = await api<{ snapshot: Backup }>(endpoint, { signal: controller.signal });
      verifyBackup(snapshot);
      const clean = { ...snapshot, data: sanitizeDocument(snapshot.data) };
      const backup = await embedBackupAssets(clean, { siteId, signal: controller.signal });
      if (controller.signal.aborted) return;
      editor = createCore(undefined, backup.data);
      setSite({ siteId, backupId, editor, project: readProject(editor) });
    }
    void load().catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof TypeError ? 'Comprueba tu conexión para abrir la vista previa.' :
        cause instanceof Error ? cause.message : 'No se pudo abrir la vista previa.');
    });
    return () => { controller.abort(); editor?.destroy(); };
  }, [siteId, backupId, attempt]);

  const current = site?.siteId === siteId && site.backupId === backupId ? site : undefined;
  const page = useMemo(() => {
    if (!current) return;
    const route = routesFor(current.project).find(item => item.path === path);
    if (route) return previewSite(current.editor, current.project, route);
  }, [current, path]);

  return <main className="published-preview">
    <header className="account-topbar">
      <button type="button" className="button secondary" onClick={onDashboard}>Volver a mis sitios</button>
      <span>{current && current.project.name + ' · '}{backupId ? 'Vista previa del respaldo' : 'Vista previa'}</span>
    </header>
    {error ? <p role="alert">{error} <button type="button" className="button secondary" onClick={() => setAttempt(n => n + 1)}>Reintentar</button></p> :
      !current ? <LoadingScreen inline label={backupId ? 'Cargando el respaldo' : 'Cargando la versión publicada'} /> :
      page ? <ScriptPreview siteId={siteId} output={page} language={current.project.language || 'es'} width={width} scale={1} onNavigate={setPath} /> :
        <p role="alert">Página no disponible. <button type="button" onClick={() => setPath('/')}>Ir al inicio del sitio</button></p>}
  </main>;
}
