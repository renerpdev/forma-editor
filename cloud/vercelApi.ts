import type JSZip from 'jszip';
import { isAutomaticPreview, publicationHost, type Environment, type PublishRun } from '../shared/publishTypes.ts';

export type { Environment } from '../shared/publishTypes';

interface ProjectDeployment {
  id: string; readyState?: string; url?: string; automaticAliases?: string[]; userAliases?: string[];
}
export interface RemoteProject {
  id: string; name: string; accountId: string;
  latestDeployments?: ProjectDeployment[];
  targets?: Record<string, ProjectDeployment | undefined>;
}
export interface VercelLink { accountId: string; teamId: string; projectId: string; projectName: string; domain: string }
export interface Deployment {
  id: string; url?: string; projectId?: string; readyState: string; target?: string | null;
  project?: { id: string }; ownerId?: string; meta?: Record<string, string>;
  customEnvironment?: { id: string } | null; customEnvironmentId?: string | null;
  alias?: string[]; aliasAssigned?: boolean; aliasError?: unknown; createdAt?: number;
}
export interface FileReference { file: string; sha: string; size: number }
interface RemoteDomain {
  name: string; projectId: string; verified: boolean; gitBranch?: string | null;
  customEnvironmentId?: string | null; redirect?: string | null; target?: string | null;
}
export interface ProjectDomains { production: string[]; preview: string[] }
export function defaultProductionDomain(domains: ProjectDomains, name: string, originalName = name) {
  return [name, originalName].map(value => value + '.vercel.app').find(host => domains.production.includes(host)) ?? '';
}

export const vercelHost = (name?: string) =>
  typeof name === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/i.test(name) ? name.toLowerCase() : '';
export const isVercelProjectId = (value: unknown): value is string =>
  typeof value === 'string' && /^prj_[a-zA-Z0-9_-]+$/.test(value);

function deploymentProgress(run: PublishRun, deployment: Deployment, link: VercelLink, env: Environment): PublishRun {
  const next = {
    ...run, id: deployment.id, note: undefined,
    host: undefined,
  };
  if (['ERROR', 'CANCELED', 'BLOCKED'].includes(deployment.readyState)) {
    const notes: Record<string, string> = { CANCELED: 'Se canceló la publicación.', BLOCKED: 'Se bloqueó la publicación.' };
    return { ...next, state: 'failed', note: notes[deployment.readyState] ?? 'La publicación falló.' };
  }
  if (deployment.readyState !== 'READY') return { ...next, state: 'pending' };
  if (env === 'production') {
    const aliases = deployment.alias ?? [];
    const alias = aliases.map(publicationHost).find(host => host && host === link.domain);
    if (alias && deployment.aliasAssigned === true && !deployment.aliasError) return { ...next, state: 'ready', host: alias };
    const readyAt = run.readyAt ?? Date.now();
    if (!deployment.aliasError && Date.now() - readyAt < 90000) {
      return { ...next, state: 'pending', readyAt, note: 'Esperando la asignación del dominio…' };
    }
  }
  return { ...next, state: 'ready', note: 'La versión está preparada. Falta confirmar el dominio.' };
}

export function deploymentResult(run: PublishRun, deployment: Deployment, link: VercelLink, env: Environment): { run: PublishRun } {
  const fail = (note: string): { run: PublishRun } => ({ run: { ...run, state: 'failed', host: undefined, note } });
  if (!deployment?.id && !run.id) {
    return { run: { ...run, state: 'unknown', note: 'Comprobando si se recibió la publicación…' } };
  }
  if (!deployment?.id || (run.id && run.id !== deployment.id) ||
      (deployment.meta?.formaPublishId != null && deployment.meta.formaPublishId !== run.requestId)) {
    return fail('No se pudo confirmar la identidad de esta publicación.');
  }
  if ((deployment.projectId && deployment.projectId !== link.projectId) || (deployment.project?.id && deployment.project.id !== link.projectId) ||
      (deployment.ownerId && deployment.ownerId !== (link.teamId || link.accountId))) {
    return fail('No se pudo confirmar que esta publicación pertenece al sitio.');
  }
  if (deployment.customEnvironment || deployment.customEnvironmentId || ![undefined, null, 'preview', 'production'].includes(deployment.target)) {
    return fail('La publicación se asignó a un entorno distinto.');
  }
  if (env === 'preview' && deployment.target === 'production')
    return fail('Vercel clasificó la versión como Producción. No se asignó el dominio de staging.');
  if (env === 'preview' && deployment.target === undefined && deployment.readyState === 'READY')
    return fail('No se pudo confirmar el entorno de staging en Vercel.');
  if (env === 'production' && (deployment.target === null || deployment.target === 'preview')) {
    return fail('La publicación se registró como Preview. Vuelve a seleccionar Producción.');
  }
  if (env === 'production' && deployment.target === undefined && deployment.readyState === 'READY') {
    const confirmedDomain = link.domain && deployment.aliasAssigned === true && !deployment.aliasError && deployment.alias?.some(alias => publicationHost(alias) === link.domain);
    if (!confirmedDomain) {
      if (!run.id) return { run: { ...run, id: deployment.id, state: 'pending', note: 'Verificando el destino de producción…' } };
      return fail('No se pudo confirmar la publicación en Producción.');
    }
  }
  return { run: deploymentProgress(run, deployment, link, env) };
}

export class VercelError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export class VercelApi {
  #token: string;
  constructor(token: string) {
    if (!/^[\x21-\x7e]+$/.test(token)) throw new VercelError(503, 'El alojamiento no está disponible.');
    this.#token = token;
  }

  private async request<T>(path: string, teamId = '', params: Record<string, string> = {}, init?: RequestInit, expectedStatus?: number): Promise<T> {
    const url = new URL('https://api.vercel.com' + path);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    if (teamId) url.searchParams.set('teamId', teamId);
    const headers = new Headers(init?.headers);
    headers.set('Authorization', 'Bearer ' + this.#token);
    let response: Response;
    try {
      response = await fetch(url, { ...init, headers, credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer',
        cache: 'no-store', signal: AbortSignal.timeout(init?.body ? 120000 : 20000) });
    } catch { throw new VercelError(0, 'No se pudo contactar con el servicio de publicación.'); }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new VercelError(502, 'El servicio de publicación devolvió una redirección inesperada.');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const errors: Record<number, string> = {
        404: 'No se encontró el recurso de publicación.',
        409: 'El alojamiento cambió. Vuelve a intentarlo.',
        413: 'El archivo supera el tamaño admitido para la publicación.',
        429: 'El servicio de publicación está ocupado. Vuelve a intentarlo en unos momentos.',
      };
      throw new VercelError(response.status, errors[response.status] ?? 'El servicio de publicación no pudo completar la operación.');
    }
    if (expectedStatus !== undefined && response.status !== expectedStatus)
      throw new VercelError(502, 'La eliminación del alojamiento sigue pendiente.');
    const text = await response.text();
    if (!text) return undefined as T;
    try { return JSON.parse(text) as T; }
    catch { throw new VercelError(502, 'El servicio de publicación devolvió una respuesta inesperada.'); }
  }

  private async list<T>(path: string, field: string, teamId = '', params: Record<string, string> = {}) {
    const items: T[] = [];
    const cursors = new Set<string>();
    let until = '';
    do {
      const result = await this.request<Record<string, unknown> | T[]>(path, teamId, { limit: '100', ...params, ...(until && { until }) });
      if (Array.isArray(result)) return [...items, ...result];
      const page = result[field];
      if (!Array.isArray(page)) throw new VercelError(502, 'No se pudo consultar la lista de publicación.');
      items.push(...page);
      const next = (result.pagination as { next?: number } | undefined)?.next;
      until = next == null ? '' : String(next);
      if (until && cursors.has(until)) throw new VercelError(502, 'No se pudo completar la consulta de publicación.');
      cursors.add(until);
    } while (until);
    return items;
  }

  async defaultScope() {
    const { user } = await this.request<{ user: { id: string; defaultTeamId?: string | null } }>('/v2/user');
    if (!user?.id) throw new VercelError(503, 'No se pudo verificar la cuenta de alojamiento.');
    return { team: user.defaultTeamId || '', account: user.defaultTeamId || user.id };
  }
  async accountId(teamId: string) {
    if (!teamId) return (await this.defaultScope()).account;
    const team = await this.request<{ id: string }>('/v2/teams/' + encodeURIComponent(teamId), teamId);
    if (team.id !== teamId) throw new VercelError(503, 'No se pudo verificar el alojamiento.');
    return team.id;
  }
  project(idOrName: string, teamId: string) {
    return this.request<RemoteProject>('/v9/projects/' + encodeURIComponent(idOrName), teamId);
  }
  createProject(name: string, teamId: string, ownershipKey: string) {
    return this.request<RemoteProject>('/v11/projects', teamId, {}, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        name, framework: null, outputDirectory: 'public', installCommand: '', buildCommand: '',
        environmentVariables: [{ key: ownershipKey, value: '1', type: 'encrypted', target: ['development'] }],
      }) });
  }
  async hasOwnershipKey(projectId: string, teamId: string, ownershipKey: string) {
    type Variable = { key: string; target?: string | string[] };
    const variables = await this.request<{ envs: Variable[] } | Variable[]>(
      '/v10/projects/' + encodeURIComponent(projectId) + '/env', teamId,
    );
    const rows = Array.isArray(variables) ? variables : variables.envs;
    if (!Array.isArray(rows)) throw new VercelError(502, 'No se pudo verificar el alojamiento.');
    return rows.some(variable => variable.key === ownershipKey &&
      (variable.target === 'development' || variable.target?.includes('development')));
  }
  deleteProject(projectId: string, teamId: string) {
    if (!isVercelProjectId(projectId)) throw new VercelError(409, 'No se pudo verificar el alojamiento.');
    return this.request<void>('/v9/projects/' + encodeURIComponent(projectId), teamId, {}, { method: 'DELETE' }, 204);
  }
  async alias(link: VercelLink, host: string) {
    if (!publicationHost(host)) throw new VercelError(409,'Falta confirmar el dominio de la publicación.');
    try {
      const alias = await this.request<{uid:string;alias:string;projectId:string;deploymentId:string}>(
        '/v4/aliases/'+encodeURIComponent(host),link.teamId);
      if (!alias?.uid || publicationHost(alias.alias)!==host || alias.projectId!==link.projectId)
        throw new VercelError(409,'El dominio ya no pertenece al sitio.');
      return alias;
    } catch (error) {
      if (error instanceof VercelError && error.status===404) return undefined;
      throw error;
    }
  }
  async publicationAlias(link: VercelLink, environment: Environment, deploymentId: string) {
    // Verify the project before treating a missing alias as an already completed withdrawal.
    const project = await this.validate(link,false);
    const alias = await this.alias(link,link.domain);
    if (alias) await this.validateDomain(link,environment,project);
    if (alias && (!deploymentId || alias.deploymentId!==deploymentId))
      throw new VercelError(409,'El dominio apunta a otra publicación. Actualiza su estado.');
    return alias?.uid;
  }
  async assignAlias(link: VercelLink, deploymentId: string) {
    const result = await this.request<{alias:string}>('/v2/deployments/'+encodeURIComponent(deploymentId)+'/aliases',link.teamId,{},{
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({alias:link.domain}),
    });
    if (publicationHost(result?.alias)!==link.domain) throw new VercelError(502,'No se pudo confirmar el dominio asignado.');
  }
  async deploymentAliases(id: string, teamId: string) {
    const {aliases} = await this.request<{aliases:{alias:string}[]}>('/v2/deployments/'+encodeURIComponent(id)+'/aliases',teamId);
    return aliases.map(item=>publicationHost(item.alias)).filter(Boolean);
  }
  async removeAlias(uid: string, teamId: string) {
    try {
      const result = await this.request<{status:string}>('/v2/aliases/'+encodeURIComponent(uid),teamId,{}, {method:'DELETE'},200);
      if (result?.status!=='SUCCESS') throw new VercelError(502,'La retirada del dominio sigue pendiente.');
    } catch (error) {
      if (!(error instanceof VercelError && error.status===404)) throw error;
    }
  }
  async domains(projectId: string, teamId: string, project?: RemoteProject): Promise<ProjectDomains> {
    const rows = await this.list<RemoteDomain>('/v9/projects/' + encodeURIComponent(projectId) + '/domains', 'domains', teamId);
    const production = new Set<string>(), preview = new Set<string>();
    const immutable = new Set<string>(), automatic = new Set<string>(), userAliases = new Set<string>();
    for (const deployment of [...(project?.latestDeployments ?? []), ...Object.values(project?.targets ?? {})]) {
      if (!deployment) continue;
      if (deployment.url) immutable.add(publicationHost(deployment.url));
      for (const alias of deployment.automaticAliases ?? []) automatic.add(publicationHost(alias));
      for (const alias of deployment.userAliases ?? []) userAliases.add(publicationHost(alias));
    }
    for (const row of rows) {
      const host = publicationHost(row.name);
      if (!host || immutable.has(host) || row.projectId !== projectId || row.verified !== true || row.redirect || row.customEnvironmentId) continue;
      if ((row.target == null || row.target === 'preview') && (row.target === 'preview' || row.gitBranch?.trim())) preview.add(host);
      else if ((row.target == null || row.target === 'production') && !row.gitBranch) {
        // Vercel's project/scope aliases can appear in addition to the stable project domain.
        // Ordinary project domains are eligible even when present in a deployment's alias list.
        if (project && vercelHost(host) && host.startsWith(project.name+'-') && automatic.has(host) && !userAliases.has(host)) continue;
        production.add(host);
      }
    }
    return {
      production: [...production].filter(host => !preview.has(host)).sort(),
      preview: [...preview].filter(host => !production.has(host)).sort(),
    };
  }
  async validate(link: VercelLink, production: boolean) {
    const project = await this.project(link.projectId, link.teamId);
    if (project.id !== link.projectId || project.accountId !== (link.teamId || link.accountId)) throw new VercelError(409,'No se pudo verificar el alojamiento del sitio.');
    if (production) await this.validateDomain(link, 'production', project);
    return project;
  }
  async validateDomain(link: VercelLink, environment: Environment, project: RemoteProject) {
    const domains = await this.domains(link.projectId, link.teamId, project);
    if (!domains[environment].includes(link.domain))
      throw new VercelError(409,'El dominio ya no está verificado para este entorno en Vercel.');
  }

  async hasReadyProduction(project: RemoteProject, teamId: string) {
    const current = project.targets?.production;
    if (current?.id && current.readyState === 'READY') return true;
    const { deployments } = await this.request<{ deployments: { uid: string; projectId?: string; target?: string; state?: string; readyState?: string }[] }>(
      '/v7/deployments', teamId, { projectId: project.id, target: 'production', state: 'READY', limit: '1' });
    return deployments.some(d => d.uid && (!d.projectId || d.projectId === project.id) && d.target === 'production' && (d.readyState ?? d.state) === 'READY');
  }

  async upload(zip: JSZip, teamId: string): Promise<FileReference[]> {
    return (await this.uploadBatch(zip, teamId, [], Infinity)).files;
  }

  async uploadBatch(zip: JSZip, teamId: string, uploaded: readonly FileReference[], limit: number) {
    const files = Object.values(zip.files).filter(entry => !entry.dir && entry.name !== 'vercel.json' && entry.name !== 'recursos-externos.txt');
    const paths = new Set(uploaded.map(file => file.file));
    const pending = files.filter(file => !paths.has('public/' + file.name));
    const batch = pending.slice(0, limit);
    const refs = [...uploaded];
    const confirmed = new Set(uploaded.map(file => file.sha));
    const sent = new Map<string, Promise<unknown>>();
    for (let index = 0; index < batch.length; index += 4) {
      const results = await Promise.allSettled(batch.slice(index, index + 4).map(async file => {
        const bytes = await file.async('arraybuffer');
        const hash = await crypto.subtle.digest('SHA-1', bytes);
        const sha = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
        if (!confirmed.has(sha)) {
          if (!sent.has(sha)) sent.set(sha, this.request('/v2/files', teamId, {}, { method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream', 'x-vercel-digest': sha }, body: bytes }));
          await sent.get(sha);
        }
        refs.push({ file: 'public/' + file.name, sha, size: bytes.byteLength });
      }));
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
    }
    return { files: refs.sort((a, b) => a.file.localeCompare(b.file)), remaining: pending.length - batch.length };
  }
  deploy(link: VercelLink, name: string, files: (FileReference | {file:string;data:string})[], environment: Environment, requestId: string, indexStaging = false) {
    if (environment === 'preview' && indexStaging && (publicationHost(link.domain) || isAutomaticPreview(environment,link.domain))) {
      const condition = isAutomaticPreview(environment,link.domain) ? {} : {has:[{type:'host',value:link.domain}]};
      const headers = [{source:'/(.*)',...condition,headers:[{key:'X-Robots-Tag',value:'index, follow'}]}];
      files = [...files, {file:'vercel.json',data:JSON.stringify({headers})}];
    }
    return this.request<Deployment>('/v13/deployments', link.teamId, {}, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, project: link.projectId, files, autoAssignCustomDomains: false, ...(environment === 'production' && { target: 'production' }),
        projectSettings: { framework: null, rootDirectory: null, installCommand: '', buildCommand: '', outputDirectory: 'public' },
        meta: { formaPublishId: requestId } }) });
  }
  deployment(id: string, teamId: string) { return this.request<Deployment>('/v13/deployments/' + encodeURIComponent(id), teamId); }
  async generatedPreviewHost(link: VercelLink, id: string, requestId: string, since: number): Promise<string | null> {
    let deployment: Deployment;
    try { deployment = await this.deployment(id,link.teamId); }
    catch (error) {
      if (error instanceof VercelError && error.status === 404) return null;
      throw error;
    }
    const projectId = deployment.projectId ?? deployment.project?.id;
    if (deployment.id !== id || deployment.readyState !== 'READY' || deployment.meta?.formaPublishId !== requestId ||
        (projectId && projectId !== link.projectId) || (deployment.ownerId && deployment.ownerId !== (link.teamId || link.accountId)) ||
        deployment.customEnvironment || deployment.customEnvironmentId ||
        ![null,undefined,'preview'].includes(deployment.target)) return '';
    if ((!projectId || deployment.target === undefined) && await this.findRequestId(link,requestId,since,'preview') !== id) return '';
    return vercelHost(deployment.url);
  }
  async removeGeneratedPreview(link: VercelLink, id: string, requestId: string, since: number, expectedHost: string) {
    const project = await this.validate(link,false);
    const host = await this.generatedPreviewHost(link,id,requestId,since);
    if (host === null) return;
    if (!host || host !== expectedHost || project.targets?.production?.id === id ||
        (await this.deploymentAliases(id,link.teamId)).some(alias => alias !== host))
      throw new VercelError(409,'La versión de Staging cambió de destino. Actualizá su estado antes de retirarla.');
    try {
      const receipt = await this.request<{uid:string;state:string}>('/v13/deployments/'+encodeURIComponent(id),link.teamId,{}, {method:'DELETE'});
      if (receipt?.uid !== id || receipt.state !== 'DELETED') throw new VercelError(502,'La retirada de Staging sigue pendiente.');
    } catch (error) {
      if (!(error instanceof VercelError && error.status === 404)) throw error;
    }
  }
  async findRequestId(link: VercelLink, requestId: string, since: number, target?: Environment) {
    const rows = await this.list<{ uid: string; projectId?: string; target?: string | null; customEnvironment?: unknown; customEnvironmentId?: string; meta?: Record<string, string> }>('/v7/deployments', 'deployments', link.teamId,
      { projectId: link.projectId, since: String(since - 60000), ...(target && {target}) });
    return rows.find(item => item.uid && (!item.projectId || item.projectId === link.projectId) &&
      (!target || (!item.customEnvironment && !item.customEnvironmentId && (item.target===target || target==='preview' && item.target===null))) &&
      item.meta?.formaPublishId === requestId)?.uid;
  }
}
