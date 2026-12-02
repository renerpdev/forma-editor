CREATE TABLE site_folders (
  id TEXT NOT NULL PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  deleted INTEGER
);
CREATE INDEX workspace_site_folders ON site_folders(workspace_id, created, id) WHERE deleted IS NULL;
ALTER TABLE sites ADD COLUMN folder_id TEXT REFERENCES site_folders(id) ON DELETE SET NULL;
ALTER TABLE sites ADD COLUMN archived_at INTEGER;
CREATE INDEX sites_in_folder ON sites(folder_id) WHERE folder_id IS NOT NULL;
CREATE INDEX site_transfer_receipts ON audit(site_id, actor, target) WHERE event='site.transfer';

-- Alias retries update releases.updated after publication. Preserve when the
-- deployment actually reached ready, including older immediate successes.
WITH completed AS (
  SELECT r.id,coalesce(min(a.time),r.updated) AS ready
  FROM live_releases l JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env
  LEFT JOIN audit a ON a.site_id=r.site_id AND a.target=r.id AND a.event='release.ready'
  WHERE l.env='production' AND r.state='ready' AND r.ready_at IS NULL
  GROUP BY r.id
)
UPDATE releases SET ready_at=completed.ready FROM completed WHERE releases.id=completed.id;
CREATE TRIGGER capture_production_ready AFTER UPDATE OF state ON releases
WHEN NEW.env='production' AND NEW.state='ready' AND OLD.state!='ready' AND NEW.ready_at IS NULL BEGIN
  UPDATE releases SET ready_at=NEW.updated WHERE id=NEW.id;
END;
CREATE TRIGGER capture_imported_production_ready AFTER INSERT ON releases
WHEN NEW.env='production' AND NEW.state='ready' AND NEW.ready_at IS NULL BEGIN
  UPDATE releases SET ready_at=NEW.updated WHERE id=NEW.id;
END;

CREATE TRIGGER require_site_folder_on_insert BEFORE INSERT ON sites
WHEN NEW.folder_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM site_folders WHERE id=NEW.folder_id AND workspace_id=NEW.workspace_id AND deleted IS NULL
) BEGIN
  SELECT RAISE(ABORT, 'site_folder_unavailable');
END;
CREATE TRIGGER require_site_folder_on_move BEFORE UPDATE OF folder_id, workspace_id ON sites
WHEN NEW.folder_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM site_folders WHERE id=NEW.folder_id AND workspace_id=NEW.workspace_id AND deleted IS NULL
) BEGIN
  SELECT RAISE(ABORT, 'site_folder_unavailable');
END;
CREATE TRIGGER fixed_folder_workspace BEFORE UPDATE OF workspace_id ON site_folders
WHEN OLD.workspace_id != NEW.workspace_id BEGIN
  SELECT RAISE(ABORT, 'folder_workspace_changed');
END;
-- Keep only a blank tombstone for idempotent retries. Content always moves to root.
CREATE TRIGGER clear_deleted_site_folder AFTER UPDATE OF deleted ON site_folders
WHEN OLD.deleted IS NULL AND NEW.deleted IS NOT NULL BEGIN
  UPDATE sites SET folder_id=NULL WHERE folder_id=NEW.id;
END;
CREATE TRIGGER touch_folder_on_site_insert AFTER INSERT ON sites WHEN NEW.folder_id IS NOT NULL BEGIN
  UPDATE site_folders SET updated=max(updated,NEW.created) WHERE id=NEW.folder_id;
END;
CREATE TRIGGER touch_folder_on_site_change AFTER UPDATE OF folder_id,archived_at ON sites
WHEN OLD.folder_id IS NOT NEW.folder_id OR OLD.archived_at IS NOT NEW.archived_at BEGIN
  UPDATE site_folders SET updated=max(updated,CAST(unixepoch('subsec')*1000 AS INTEGER))
  WHERE id IN (OLD.folder_id,NEW.folder_id) AND deleted IS NULL;
END;
CREATE TRIGGER touch_folder_on_site_removal AFTER INSERT ON deleted_sites BEGIN
  UPDATE site_folders SET updated=max(updated,NEW.deleted)
  WHERE id=(SELECT folder_id FROM sites WHERE id=NEW.site_id) AND deleted IS NULL;
END;
-- Site-specific grants and outstanding links belong to the previous workspace.
-- Applying this at the move itself makes transfer and access revocation atomic.
CREATE TRIGGER reset_transferred_site_access AFTER UPDATE OF workspace_id ON sites
WHEN OLD.workspace_id != NEW.workspace_id BEGIN
  DELETE FROM members WHERE site_id=NEW.id;
  DELETE FROM invitations WHERE site_id=NEW.id;
END;
