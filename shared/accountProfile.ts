export const ACCOUNT_AVATAR_SIZE = 256;
export const ACCOUNT_AVATAR_BYTES = 256 * 1024;
export const ACCOUNT_NAME_MAX = 160;
export const ACCOUNT_USERNAME_MAX = 32;
export const ACCOUNT_USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/;

export interface AccountProfile {
  firstName: string;
  lastName: string;
  username: string;
  name: string;
  email: string;
  image: string | null;
  createdAt: string;
  workspaceCount: number;
  siteCount: number;
  publishedSiteCount: number;
}
