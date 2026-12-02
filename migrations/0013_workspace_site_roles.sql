-- All statements run in the D1 migration transaction. Keep the workspace parent
-- in place so its site, folder, invitation and membership children never cascade.
DROP TRIGGER serialize_mutations;
DROP VIEW site_access;
DROP TRIGGER workspace_owner_member;
DROP TRIGGER reset_transferred_site_access;
DROP TRIGGER audit_invite;

-- Replace the default and its inline CHECK. Moving the following archive column
-- with it preserves the column order for existing positional SQLite clients.
ALTER TABLE workspaces ADD COLUMN next_invite_role TEXT NOT NULL DEFAULT 'reviewer'
  CHECK(next_invite_role IN ('admin','site-manager','designer','marketer','content-editor','reviewer'));
ALTER TABLE workspaces ADD COLUMN retained_archive_time INTEGER;
UPDATE workspaces SET next_invite_role=CASE WHEN default_invite_role IN ('design','design-cms')
  THEN 'designer' ELSE default_invite_role END, retained_archive_time=archived_at;
ALTER TABLE workspaces DROP COLUMN default_invite_role;
ALTER TABLE workspaces DROP COLUMN archived_at;
ALTER TABLE workspaces RENAME COLUMN next_invite_role TO default_invite_role;
ALTER TABLE workspaces RENAME COLUMN retained_archive_time TO archived_at;

CREATE TABLE next_workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('admin','site-manager','designer','marketer','content-editor','reviewer')),
  PRIMARY KEY(workspace_id,user_id)
);
INSERT INTO next_workspace_members(workspace_id,user_id,role)
  SELECT workspace_id,user_id,CASE WHEN role IN ('design','design-cms') THEN 'designer' ELSE role END
  FROM workspace_members;
DROP TABLE workspace_members;
ALTER TABLE next_workspace_members RENAME TO workspace_members;
CREATE INDEX workspaces_for_user ON workspace_members(user_id,workspace_id);

CREATE TABLE next_site_members (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('admin','site-manager','designer','marketer','content-editor','reviewer')),
  PRIMARY KEY(site_id,user_id)
);
INSERT INTO next_site_members(site_id,user_id,role)
  SELECT site_id,user_id,CASE WHEN role IN ('design','design-cms') THEN 'designer' ELSE role END FROM members;
DROP TABLE members;
ALTER TABLE next_site_members RENAME TO members;
CREATE INDEX memberships_by_user ON members(user_id,site_id);

CREATE TABLE next_workspace_invitations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','site-manager','designer','marketer','content-editor','reviewer')),
  digest TEXT NOT NULL UNIQUE,
  expires INTEGER NOT NULL,
  inviter TEXT NOT NULL REFERENCES user(id),
  UNIQUE(workspace_id,email)
);
INSERT INTO next_workspace_invitations(id,workspace_id,email,role,digest,expires,inviter)
  SELECT id,workspace_id,email,CASE WHEN role IN ('design','design-cms') THEN 'designer' ELSE role END,digest,expires,inviter
  FROM workspace_invitations;
DROP TABLE workspace_invitations;
ALTER TABLE next_workspace_invitations RENAME TO workspace_invitations;

CREATE TABLE next_site_invitations (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id),
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','site-manager','designer','marketer','content-editor','reviewer')),
  digest TEXT NOT NULL UNIQUE,
  expires INTEGER NOT NULL,
  inviter TEXT NOT NULL REFERENCES user(id),
  UNIQUE(site_id,email)
);
INSERT INTO next_site_invitations(id,site_id,email,role,digest,expires,inviter)
  SELECT id,site_id,email,CASE WHEN role IN ('design','design-cms') THEN 'designer' ELSE role END,digest,expires,inviter
  FROM invitations;
DROP TABLE invitations;
ALTER TABLE next_site_invitations RENAME TO invitations;

CREATE TRIGGER workspace_owner_member AFTER INSERT ON workspaces BEGIN
  INSERT INTO workspace_members(workspace_id,user_id,role) VALUES(NEW.id,NEW.owner,'admin');
END;
CREATE TRIGGER reset_transferred_site_access AFTER UPDATE OF workspace_id ON sites
WHEN OLD.workspace_id != NEW.workspace_id BEGIN
  DELETE FROM members WHERE site_id=NEW.id;
  DELETE FROM invitations WHERE site_id=NEW.id;
END;
CREATE TRIGGER audit_invite AFTER INSERT ON invitations BEGIN
  INSERT INTO audit(actor,site_id,event,target,time)
    VALUES(NEW.inviter,NEW.site_id,'invite.create',NEW.id,unixepoch()*1000);
END;

-- Only the effective site role combines grants. Workspace authorization reads
-- workspace_members (or workspace_role), which a direct site grant cannot change.
CREATE VIEW site_access AS
SELECT s.id AS site_id,m.user_id,s.workspace_id,m.role AS site_role,w.role AS workspace_role,
  CASE
    WHEN 'admin' IN (m.role,w.role) THEN 'admin'
    WHEN 'site-manager' IN (m.role,w.role) THEN 'site-manager'
    WHEN 'designer' IN (m.role,w.role) THEN 'designer'
    WHEN 'marketer' IN (m.role,w.role) THEN 'marketer'
    WHEN 'content-editor' IN (m.role,w.role) THEN 'content-editor'
    ELSE 'reviewer'
  END AS role
FROM members m JOIN sites s ON s.id=m.site_id
LEFT JOIN workspace_members w ON w.workspace_id=s.workspace_id AND w.user_id=m.user_id
WHERE NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id)
UNION ALL
SELECT s.id,w.user_id,s.workspace_id,NULL,w.role,w.role
FROM workspace_members w JOIN sites s ON s.workspace_id=w.workspace_id
WHERE NOT EXISTS(SELECT 1 FROM members m WHERE m.site_id=s.id AND m.user_id=w.user_id)
  AND NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id);

-- Keep the original role on historical receipts. A new mutation must present
-- the current effective role and the next revision, including after a role change.
CREATE TRIGGER serialize_mutations BEFORE INSERT ON mutations BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM site_access WHERE site_id=NEW.site_id AND user_id=NEW.actor AND role=NEW.role
  ) THEN RAISE(ABORT,'permission_changed') END;
  SELECT CASE WHEN NEW.revision!=(SELECT seq+1 FROM sites WHERE id=NEW.site_id)
    THEN RAISE(ABORT,'revision_changed') END;
END;
