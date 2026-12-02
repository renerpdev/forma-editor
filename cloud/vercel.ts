import { VercelApi, type VercelLink } from './vercelApi';
import { HttpError, type Env } from './types';

export interface HostingRow {
  site_id: string;
  state: 'pending' | 'ready' | 'deleting';
  project_name: string;
  ownership_key: string;
  project_id: string | null;
  account_id: string | null;
  team_id: string | null;
  domain: string;
  staging_domain: string;
  attempted_at: number | null;
  remote_deleted: number;
}

export function hostingFor(env: Env, site: string) {
  return env.DB.prepare('SELECT * FROM managed_hosting WHERE site_id=?').bind(site).first<HostingRow>();
}

function serviceToken(env: Env, row: HostingRow | null) {
  if (env.VERCEL_TEAM_ID && row?.team_id != null && row.team_id !== env.VERCEL_TEAM_ID) return undefined;
  return env.VERCEL_TOKEN;
}

export function hostingStatus(env: Env, row: HostingRow | null) {
  if (row?.state === 'deleting') return 'deleting';
  if (!serviceToken(env, row)) return 'unavailable';
  return row?.state ?? 'pending';
}

export function serviceApi(env: Env, row: HostingRow) {
  const token = serviceToken(env, row);
  if (!token) throw new HttpError(503, 'El alojamiento no está disponible.');
  return new VercelApi(token);
}

export function managedLink(row: HostingRow | null): VercelLink | undefined {
  if (row?.state !== 'ready' || !row.project_id || !row.account_id || row.team_id === null)
    return undefined;
  return {
    projectId: row.project_id,
    projectName: row.project_name,
    accountId: row.account_id,
    teamId: row.team_id,
    domain: row.domain,
  };
}
