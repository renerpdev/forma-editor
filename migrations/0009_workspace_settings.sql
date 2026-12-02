ALTER TABLE workspaces ADD COLUMN description TEXT NOT NULL DEFAULT ''
  CHECK (length(description) <= 300);
ALTER TABLE workspaces ADD COLUMN default_invite_role TEXT NOT NULL DEFAULT 'design'
  CHECK (default_invite_role IN ('admin', 'design', 'design-cms'));
