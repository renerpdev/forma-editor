export const siteSkillNameLimit = 80;
export const siteSkillDescriptionLimit = 300;
export const siteSkillMarkdownByteLimit = 16 * 1024;
export const siteSkillSelectionLimit = 5;
export const siteSkillSelectionByteLimit = 32 * 1024;

export type SiteSkillScope = 'personal' | 'workspace';

export interface SiteSkillRef {
  id: string;
  revision: number;
}

export interface SiteSkillSummary extends SiteSkillRef {
  scope: SiteSkillScope;
  name: string;
  description: string;
}

export interface SiteSkill extends SiteSkillSummary {
  markdown: string;
}
