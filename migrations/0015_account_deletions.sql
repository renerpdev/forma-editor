-- The author of a surviving publication or invitation can leave Forma.
-- Preserve the original resource without attributing it to a different person.
DROP TRIGGER audit_publish_queue;
DROP TRIGGER audit_publish_result;
ALTER TABLE releases ADD COLUMN retained_actor TEXT REFERENCES user(id) ON DELETE SET NULL;
UPDATE releases SET retained_actor=actor;
ALTER TABLE releases DROP COLUMN actor;
ALTER TABLE releases RENAME COLUMN retained_actor TO actor;
CREATE TRIGGER audit_publish_queue AFTER INSERT ON releases WHEN NEW.actor IS NOT NULL BEGIN
  INSERT INTO audit(actor,site_id,event,target,time) VALUES(NEW.actor,NEW.site_id,'release.queue',NEW.env,NEW.created);
END;
CREATE TRIGGER audit_publish_result AFTER UPDATE OF state ON releases
WHEN NEW.actor IS NOT NULL AND NEW.state!=OLD.state AND NEW.state IN ('failed','ready','reassigned') BEGIN
  INSERT INTO audit(actor,site_id,event,target,time) VALUES(NEW.actor,NEW.site_id,'release.'||NEW.state,NEW.id,NEW.updated);
END;
DROP TRIGGER audit_invite;
ALTER TABLE invitations ADD COLUMN retained_inviter TEXT REFERENCES user(id) ON DELETE SET NULL;
UPDATE invitations SET retained_inviter=inviter;
ALTER TABLE invitations DROP COLUMN inviter;
ALTER TABLE invitations RENAME COLUMN retained_inviter TO inviter;
ALTER TABLE workspace_invitations ADD COLUMN retained_inviter TEXT REFERENCES user(id) ON DELETE SET NULL;
UPDATE workspace_invitations SET retained_inviter=inviter;
ALTER TABLE workspace_invitations DROP COLUMN inviter;
ALTER TABLE workspace_invitations RENAME COLUMN retained_inviter TO inviter;
CREATE TRIGGER audit_invite AFTER INSERT ON invitations BEGIN
  INSERT INTO audit(actor,site_id,event,target,time) VALUES(NEW.inviter,NEW.site_id,'invite.create',NEW.id,unixepoch()*1000);
END;

CREATE TABLE account_deletions(
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','needs-review','processing','cancelled')),
  requested_at INTEGER NOT NULL,
  scheduled_for INTEGER NOT NULL CHECK(scheduled_for=requested_at+172800000),
  snapshot TEXT NOT NULL,
  decisions TEXT NOT NULL,
  started_at INTEGER,
  lease TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  next_attempt INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id,request_id)
);
CREATE UNIQUE INDEX one_account_deletion ON account_deletions(user_id) WHERE state!='cancelled';
CREATE INDEX account_deletions_due ON account_deletions(state,scheduled_for,next_attempt,lease_until);
CREATE INDEX workspaces_by_owner ON workspaces(owner,id);

CREATE VIEW account_deletion_collaborators AS
  SELECT m.workspace_id,m.user_id FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
  WHERE m.user_id!=w.owner
  UNION
  SELECT s.workspace_id,m.user_id FROM members m JOIN sites s ON s.id=m.site_id JOIN workspaces w ON w.id=s.workspace_id
  WHERE m.user_id!=w.owner AND NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id);

-- The ordered snapshot captures precisely which sites and people the owner saw.
-- Display names and email changes do not alter the destructive scope.
CREATE VIEW account_deletion_scopes AS
SELECT u.id AS user_id,(
  SELECT json_group_array(json_object('id',owned.id,'sites',json(owned.sites),'members',json(owned.members))) FROM (
    SELECT w.id,
      (SELECT json_group_array(id) FROM (
        SELECT s.id FROM sites s WHERE s.workspace_id=w.id
        AND NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id) ORDER BY s.id
      )) AS sites,
      (SELECT json_group_array(user_id) FROM (
        SELECT c.user_id FROM account_deletion_collaborators c WHERE c.workspace_id=w.id ORDER BY c.user_id
      )) AS members
    FROM workspaces w WHERE w.owner=u.id ORDER BY w.id
  ) owned
) AS snapshot FROM user u;

CREATE VIEW valid_account_deletions AS
SELECT a.user_id,a.request_id FROM account_deletions a JOIN account_deletion_scopes s
  ON s.user_id=a.user_id AND s.snapshot=a.snapshot
WHERE NOT EXISTS (
  SELECT 1 FROM json_each(a.decisions) d
  WHERE json_extract(d.value,'$.successorId') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM account_deletion_collaborators c JOIN user u ON u.id=c.user_id AND u.emailVerified=1
    WHERE c.workspace_id=json_extract(d.value,'$.workspaceId') AND c.user_id=json_extract(d.value,'$.successorId')
    AND NOT EXISTS(SELECT 1 FROM account_deletions other WHERE other.user_id=u.id AND other.state IN ('pending','processing'))
  )
);
CREATE TRIGGER validate_account_deletion_plan AFTER INSERT ON account_deletions
WHEN NEW.state='pending' AND NOT EXISTS (
  SELECT 1 FROM valid_account_deletions WHERE user_id=NEW.user_id AND request_id=NEW.request_id
) BEGIN
  SELECT RAISE(ABORT,'account_deletion_plan_changed');
END;

-- These changes accompany the successful, validated deadline claim in one transaction.
CREATE TRIGGER begin_account_deletion AFTER UPDATE OF state ON account_deletions
WHEN OLD.state='pending' AND NEW.state='processing' BEGIN
  UPDATE workspaces SET owner=json_extract(d.value,'$.successorId') FROM json_each(NEW.decisions) d
    WHERE workspaces.owner=NEW.user_id AND workspaces.id=json_extract(d.value,'$.workspaceId')
    AND json_extract(d.value,'$.successorId') IS NOT NULL;
  INSERT INTO workspace_members(workspace_id,user_id,role)
    SELECT json_extract(d.value,'$.workspaceId'),json_extract(d.value,'$.successorId'),'admin'
    FROM json_each(NEW.decisions) d WHERE json_extract(d.value,'$.successorId') IS NOT NULL
    ON CONFLICT(workspace_id,user_id) DO UPDATE SET role='admin';
  INSERT OR IGNORE INTO deleted_sites(site_id,actor,deleted)
    SELECT s.id,NEW.user_id,NEW.started_at FROM sites s JOIN workspaces w ON w.id=s.workspace_id WHERE w.owner=NEW.user_id;
  UPDATE releases SET state='failed',updated=NEW.started_at,note='La cuenta que solicitó esta publicación fue eliminada.'
    WHERE actor=NEW.user_id AND state IN ('queued','building','sending','pending','unknown');
  UPDATE site_duplications SET state='cleanup',failure_status=410,failure_message='La cuenta que solicitó la copia fue eliminada.',next_attempt=0
    WHERE actor=NEW.user_id AND state='copying';
  DELETE FROM members WHERE user_id=NEW.user_id;
  DELETE FROM workspace_members WHERE user_id=NEW.user_id OR workspace_id IN (SELECT id FROM workspaces WHERE owner=NEW.user_id);
  DELETE FROM workspace_invitations WHERE workspace_id IN (SELECT id FROM workspaces WHERE owner=NEW.user_id)
    OR email=(SELECT email FROM user WHERE id=NEW.user_id) COLLATE NOCASE;
  DELETE FROM invitations WHERE email=(SELECT email FROM user WHERE id=NEW.user_id) COLLATE NOCASE;
  DELETE FROM preferences WHERE user_id=NEW.user_id;
  DELETE FROM account WHERE userId=NEW.user_id;
  DELETE FROM session WHERE userId=NEW.user_id;
END;

-- Requests already in flight must not create new ownership or grants after the atomic claim.
CREATE TRIGGER forbid_closing_workspace_owner BEFORE INSERT ON workspaces
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id=NEW.owner AND state='processing') BEGIN
  SELECT RAISE(ABORT,'account_deleting');
END;
CREATE TRIGGER forbid_closing_workspace_transfer BEFORE UPDATE OF owner ON workspaces
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE user_id=NEW.owner AND state='processing') BEGIN
  SELECT RAISE(ABORT,'account_deleting');
END;
CREATE TRIGGER forbid_site_in_closing_workspace BEFORE INSERT ON sites
WHEN EXISTS(SELECT 1 FROM workspaces w JOIN account_deletions a ON a.user_id=w.owner WHERE w.id=NEW.workspace_id AND a.state='processing') BEGIN
  SELECT RAISE(ABORT,'account_deleting');
END;
CREATE TRIGGER forbid_site_transfer_to_closing_workspace BEFORE UPDATE OF workspace_id ON sites
WHEN EXISTS(SELECT 1 FROM workspaces w JOIN account_deletions a ON a.user_id=w.owner WHERE w.id=NEW.workspace_id AND a.state='processing') BEGIN
  SELECT RAISE(ABORT,'account_deleting');
END;
CREATE TRIGGER forbid_closing_workspace_membership BEFORE INSERT ON workspace_members
WHEN EXISTS(SELECT 1 FROM account_deletions a WHERE a.state='processing' AND
  (a.user_id=NEW.user_id OR a.user_id=(SELECT owner FROM workspaces WHERE id=NEW.workspace_id))) BEGIN
  SELECT RAISE(ABORT,'account_deleting');
END;
CREATE TRIGGER forbid_closing_site_membership BEFORE INSERT ON members
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE state='processing' AND user_id=NEW.user_id) BEGIN
  SELECT RAISE(ABORT,'account_deleting');
END;
CREATE TRIGGER forbid_closing_credential BEFORE INSERT ON account
WHEN EXISTS(SELECT 1 FROM account_deletions WHERE state='processing' AND user_id=NEW.userId) BEGIN
  SELECT RAISE(ABORT,'account_deleting');
END;
