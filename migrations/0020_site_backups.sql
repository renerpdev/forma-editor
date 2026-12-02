CREATE TABLE site_backups (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('manual','automatic','before-restore')),
  created_at INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  actor TEXT REFERENCES user(id) ON DELETE SET NULL,
  request_id TEXT,
  pages INTEGER NOT NULL,
  styles INTEGER NOT NULL,
  elements INTEGER,
  entries INTEGER NOT NULL,
  PRIMARY KEY(site_id,id),
  UNIQUE(site_id,kind,request_id)
);
CREATE INDEX site_backups_by_date ON site_backups(site_id,created_at DESC,id DESC);

-- Keep the newest dirty revision even when an editor goes offline before the next checkpoint.
CREATE TABLE site_backup_schedule (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  changed_revision INTEGER NOT NULL,
  covered_revision INTEGER NOT NULL DEFAULT -1,
  next_at INTEGER NOT NULL DEFAULT 0,
  fingerprint TEXT
);
CREATE INDEX site_backups_due ON site_backup_schedule(next_at,site_id) WHERE covered_revision<changed_revision;
-- Existing synchronized drafts are eligible even if they have never been published.
INSERT INTO site_backup_schedule(site_id,changed_revision)
  SELECT s.id,s.seq FROM sites s
  JOIN resources p ON p.site_id=s.id AND p.key='pages' AND CASE WHEN json_valid(p.value) THEN json_array_length(p.value)>0 ELSE 0 END
  JOIN resources settings ON settings.site_id=s.id AND settings.key='settings' AND json_valid(settings.value)
  WHERE NOT EXISTS(SELECT 1 FROM deleted_sites d WHERE d.site_id=s.id);
CREATE TRIGGER schedule_first_backup_resource AFTER INSERT ON resources
WHEN NEW.value IS NOT NULL AND NEW.key NOT GLOB 'thread/*' AND NEW.key NOT GLOB 'message/*' BEGIN
  INSERT INTO site_backup_schedule(site_id,changed_revision) VALUES(NEW.site_id,NEW.rev)
    ON CONFLICT(site_id) DO UPDATE SET changed_revision=excluded.changed_revision
    WHERE changed_revision<excluded.changed_revision;
END;
CREATE TRIGGER schedule_changed_backup_resource AFTER UPDATE OF value ON resources
WHEN OLD.value IS NOT NEW.value AND NEW.key NOT GLOB 'thread/*' AND NEW.key NOT GLOB 'message/*' BEGIN
  INSERT INTO site_backup_schedule(site_id,changed_revision) VALUES(NEW.site_id,NEW.rev)
    ON CONFLICT(site_id) DO UPDATE SET changed_revision=excluded.changed_revision
    WHERE changed_revision<excluded.changed_revision;
END;

-- Legacy previews and publications already have immutable R2 manifests. Cache only their derived counts.
CREATE TABLE release_backup_counts (
  release_id TEXT PRIMARY KEY REFERENCES releases(id) ON DELETE CASCADE,
  pages INTEGER NOT NULL,
  styles INTEGER NOT NULL,
  elements INTEGER,
  entries INTEGER NOT NULL
);
CREATE INDEX site_backup_releases_by_date ON releases(site_id,created DESC,id DESC)
  WHERE state='ready' AND withdraws IS NULL AND env IN ('preview','production');
CREATE VIEW site_backup_history AS
  SELECT site_id,id,kind,created_at,revision,pages,styles,elements,entries,NULL AS release_id,
    'releases/'||site_id||'/.backups/'||id||'.json' AS object_key FROM site_backups
  UNION ALL
  SELECT r.site_id,'r-'||r.id,CASE WHEN r.env='production' THEN 'publication'
    WHEN coalesce(r.target_domain,'')!='' THEN 'staging' ELSE 'preview' END,
    r.created,r.revision,c.pages,c.styles,c.elements,c.entries,r.id,
    'releases/'||r.site_id||'/'||coalesce(r.request_key,r.id)||'/manifest.json'
    FROM releases r LEFT JOIN release_backup_counts c ON c.release_id=r.id
    WHERE r.state='ready' AND r.withdraws IS NULL AND r.env IN ('preview','production');
