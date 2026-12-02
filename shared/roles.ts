export const roleGroups = {
  full: ['admin', 'site-manager', 'designer'],
  limited: ['marketer', 'content-editor'],
  free: ['reviewer'],
} as const;

export type RoleGroup = keyof typeof roleGroups;
export type Role = (typeof roleGroups)[RoleGroup][number];
export const roleIds: readonly Role[] = Object.values(roleGroups).flat();
export const publishRoles: readonly Role[] = ['admin', 'site-manager', 'designer'];
export const defaultInviteRole: Role = 'reviewer';

export function canUseAi(role: Role | undefined) {
  return roleGroups.full.some(fullRole => fullRole === role);
}

export function canManageSiteSettings(role: Role | undefined) {
  return role === 'admin' || role === 'site-manager';
}

export function canDesign(role: Role | undefined) {
  return canManageSiteSettings(role) || role === 'designer';
}

export function canBuildPages(role: Role | undefined) {
  return canDesign(role) || role === 'marketer';
}

export function canManageContent(role: Role | undefined) {
  return canDesign(role) || role === 'content-editor';
}

export const canManageSchema = canDesign;

export function canPublish(role: Role | undefined) {
  return role !== undefined && publishRoles.includes(role);
}

export function canComment(role: Role | undefined) {
  return canDesign(role) || role === 'reviewer';
}

export type EditorMode = 'design' | 'cms' | 'review';
export const editorSegments = { design: 'diseno', cms: 'cms', review: 'revision' } as const;

export function siteEditorMode(role: Role, requested: EditorMode = 'design'): EditorMode {
  if (requested === 'review' && canComment(role)) return 'review';
  if (requested === 'cms' && canManageContent(role)) return 'cms';
  if (canBuildPages(role)) return 'design';
  return canManageContent(role) ? 'cms' : 'review';
}
