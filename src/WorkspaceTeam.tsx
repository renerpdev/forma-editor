import type { AccountWorkspace } from './accountStore';
import { MembersSettings } from './MembersSettings';

export function WorkspaceTeam({ workspace, workspaceId, onRefresh, invite = false }: {
  workspace?: AccountWorkspace;
  workspaceId?: string;
  onRefresh: () => void;
  invite?: boolean;
}) {
  return <MembersSettings workspace={workspace?.id ?? workspaceId} teamName={workspace?.name ?? ''} openInvitation={invite}
    enabled={workspace?.role === 'admin'} defaultInviteRole={workspace?.defaultInviteRole} onRefreshWorkspace={onRefresh} />;
}
