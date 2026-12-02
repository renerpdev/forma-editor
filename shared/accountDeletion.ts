export interface DeletionDecision {
  workspaceId: string;
  successorId: string | null;
}

export interface DeletionWorkspace {
  id: string;
  name: string;
  personal: boolean;
  shared: boolean;
  siteCount: number;
  successors: { id: string; name: string; email: string }[];
}

export interface AccountDeletionState {
  scopeVersion: string;
  status: 'none' | 'pending' | 'needs-review' | 'processing';
  requestId: string | null;
  requestedAt: string | null;
  scheduledFor: string | null;
  canCancel: boolean;
  workspaces: DeletionWorkspace[];
  decisions: DeletionDecision[];
}
