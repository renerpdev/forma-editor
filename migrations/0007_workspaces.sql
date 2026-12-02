-- Keep site IDs and their complete dependent history while replacing the old
-- one-workspace-per-owner primary key. D1 applies each migration atomically.
PRAGMA defer_foreign_keys = ON;
DROP TRIGGER owner_member;
DROP TRIGGER serialize_mutations;
DROP TRIGGER audit_site_create;
ALTER TABLE workspaces RENAME COLUMN owner TO id;
ALTER TABLE sites RENAME COLUMN owner TO workspace_id;
CREATE TABLE migrating_personal_workspaces AS SELECT id, name, created FROM workspaces;
DROP TABLE workspaces;
CREATE TABLE workspaces (
  id TEXT NOT NULL PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created INTEGER NOT NULL
);
INSERT INTO workspaces(id, owner, name, created)
  SELECT id, id, name, created FROM migrating_personal_workspaces;
DROP TABLE migrating_personal_workspaces;
CREATE INDEX sites_by_workspace ON sites(workspace_id, created, id);

CREATE TABLE workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('admin','design','design-cms')),
  PRIMARY KEY(workspace_id, user_id)
);
CREATE INDEX workspaces_for_user ON workspace_members(user_id, workspace_id);
INSERT INTO workspace_members SELECT id, owner, 'admin' FROM workspaces;
CREATE TRIGGER workspace_owner_member AFTER INSERT ON workspaces BEGIN
  INSERT INTO workspace_members VALUES(NEW.id, NEW.owner, 'admin');
END;
-- The old owner membership was generated automatically. All other site grants
-- remain independent, including invitations that have not yet been accepted.
DELETE FROM members WHERE EXISTS (
  SELECT 1 FROM sites s JOIN workspaces w ON w.id=s.workspace_id
  WHERE s.id=members.site_id AND w.owner=members.user_id
);
CREATE TABLE workspace_invitations (
  id TEXT NOT NULL PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','design','design-cms')),
  digest TEXT NOT NULL UNIQUE,
  expires INTEGER NOT NULL,
  inviter TEXT NOT NULL REFERENCES user(id),
  UNIQUE(workspace_id, email)
);
CREATE TABLE deleted_sites (
  site_id TEXT NOT NULL PRIMARY KEY,
  deleted INTEGER NOT NULL,
  actor TEXT NOT NULL
);
CREATE TRIGGER prevent_deleted_site_insert BEFORE INSERT ON sites
WHEN EXISTS (SELECT 1 FROM deleted_sites WHERE site_id=NEW.id) BEGIN
  SELECT RAISE(ABORT, 'site_deleted');
END;

-- Grants are additive. The second branch includes only users without a
-- separate site grant, so there is precisely one effective role per user/site.
CREATE VIEW site_access AS
SELECT s.id AS site_id, m.user_id, s.workspace_id, m.role AS site_role, w.role AS workspace_role,
  CASE WHEN m.role='admin' OR w.role='admin' THEN 'admin'
       WHEN m.role='design-cms' OR w.role='design-cms' THEN 'design-cms'
       ELSE 'design' END AS role
FROM members m
JOIN sites s ON s.id=m.site_id
LEFT JOIN workspace_members w ON w.workspace_id=s.workspace_id AND w.user_id=m.user_id
WHERE NOT EXISTS (SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id)
UNION ALL
SELECT s.id, w.user_id, s.workspace_id, NULL, w.role, w.role
FROM workspace_members w JOIN sites s ON s.workspace_id=w.workspace_id
WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.site_id=s.id AND m.user_id=w.user_id)
  AND NOT EXISTS (SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id);
CREATE TRIGGER serialize_mutations BEFORE INSERT ON mutations BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM site_access WHERE site_id=NEW.site_id AND user_id=NEW.actor AND role=NEW.role
  ) THEN RAISE(ABORT, 'permission_changed') END;
  SELECT CASE WHEN NEW.revision!=(SELECT seq+1 FROM sites WHERE id=NEW.site_id)
    THEN RAISE(ABORT, 'revision_changed') END;
END;
