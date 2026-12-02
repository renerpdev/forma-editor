import { safeKey } from './documents';
import { canComment, canDesign, canManageContent, canManageSchema, canManageSiteSettings, type Role } from './roles';

// This checks document families. The Worker also enforces ownership, shape
// and site settings boundaries against the currently stored resource.
export function canWriteResource(role: Role, key: string): boolean {
  if (!safeKey(key)) return false;
  const kind = key.split('/', 1)[0];
  switch (kind) {
    case 'settings': return canManageSiteSettings(role);
    case 'collections': case 'schema': return canManageSchema(role);
    case 'entries': case 'entry': return canManageContent(role);
    case 'thread': case 'message': return canComment(role);
    // Limited page builders use the server-side composition command.
    case 'pages': case 'page': case 'design': return canDesign(role);
    default: return false;
  }
}
