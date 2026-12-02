import type { SiteSkill, SiteSkillRef, SiteSkillScope, SiteSkillSummary } from '../shared/siteSkills';
import { api } from './cloudClient';

type SkillFields = Pick<SiteSkill, 'name' | 'description' | 'markdown'>;

export function sameSkillSelection(previous: SiteSkillRef[], next: SiteSkillRef[]) {
  return previous.length === next.length && previous.every((skill, index) =>
    skill.id === next[index].id && skill.revision === next[index].revision);
}

function libraryPath(workspaceId: string, skillId?: string) {
  const path = '/workspaces/' + encodeURIComponent(workspaceId) + '/ai/skills';
  return skillId ? path + '/' + encodeURIComponent(skillId) : path;
}

export function listSiteSkills(workspaceId: string, signal: AbortSignal) {
  return api<{ skills: SiteSkillSummary[] }>(libraryPath(workspaceId), { signal });
}

export function getSiteSkill(workspaceId: string, id: string, signal: AbortSignal) {
  return api<{ skill: SiteSkill }>(libraryPath(workspaceId, id), { signal });
}

export function createSiteSkill(workspaceId: string, scope: SiteSkillScope, fields: SkillFields, signal: AbortSignal) {
  return api<{ skill: SiteSkill }>(libraryPath(workspaceId), {
    method: 'POST', body: JSON.stringify({ scope, ...fields }), signal,
  });
}

export function updateSiteSkill(workspaceId: string, skill: SiteSkillSummary, fields: SkillFields, signal: AbortSignal) {
  return api<{ skill: SiteSkill }>(libraryPath(workspaceId, skill.id), {
    method: 'PATCH', body: JSON.stringify({ revision: skill.revision, ...fields }), signal,
  });
}

export function deleteSiteSkill(workspaceId: string, skill: SiteSkillSummary, signal: AbortSignal) {
  return api<{ ok: true }>(libraryPath(workspaceId, skill.id), {
    method: 'DELETE', body: JSON.stringify({ revision: skill.revision }), signal,
  });
}
