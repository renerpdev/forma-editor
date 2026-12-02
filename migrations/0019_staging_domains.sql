ALTER TABLE managed_hosting ADD COLUMN staging_domain TEXT NOT NULL DEFAULT '';
ALTER TABLE releases ADD COLUMN bootstrap_at INTEGER;
-- Empty string records an explicitly unassigned alias. NULL identifies older jobs.
ALTER TABLE releases ADD COLUMN previous_deployment_id TEXT;

-- Earlier previews were private snapshots. Keep completed versions and withdrawable
-- links, but never send an unaddressed draft under the new publication contract.
UPDATE releases SET state='failed',note='Elige el dominio de publicación y vuelve a intentarlo.',
  lease=NULL,lease_until=0
WHERE withdraws IS NULL AND state IN ('queued','building','sending','pending','unknown')
  AND ((env='preview' AND target_domain IS NULL)
    OR (env='production' AND (target_domain='' OR target_domain=(SELECT h.project_name || '.vercel.app'
            FROM managed_hosting h WHERE h.site_id=releases.site_id AND h.project_id=releases.link))
      AND remote_id IS NULL AND state IN ('queued','building')));

ALTER TABLE releases ADD COLUMN cms_queue_receipts TEXT;
ALTER TABLE releases ADD COLUMN cms_request_hash TEXT;
ALTER TABLE releases ADD COLUMN cms_withdrawal_id TEXT;
ALTER TABLE releases ADD COLUMN cms_index_selection TEXT;

CREATE TABLE cms_publication_queue (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  env TEXT NOT NULL CHECK(env IN ('preview','production')),
  domain TEXT NOT NULL CHECK(length(domain)>0),
  key TEXT NOT NULL,
  token TEXT NOT NULL,
  PRIMARY KEY(site_id,env,domain,key)
) WITHOUT ROWID;
CREATE INDEX cms_queue_by_resource ON cms_publication_queue(site_id,key);

-- Only index the active manifest for each address. Withdrawing the address
-- deletes its index, even when another domain still serves the same release.
CREATE TABLE cms_live_indexes (
  site_id TEXT NOT NULL, env TEXT NOT NULL, domain TEXT NOT NULL,
  release_id TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  PRIMARY KEY(site_id,env,domain),
  FOREIGN KEY(site_id,env,domain) REFERENCES live_releases(site_id,env,domain) ON UPDATE CASCADE ON DELETE CASCADE
) WITHOUT ROWID;
CREATE VIEW cms_index_assertions AS
  SELECT site_id,env,domain,release_id AS expected FROM cms_live_indexes;
CREATE TRIGGER cms_assert_index_baseline INSTEAD OF INSERT ON cms_index_assertions BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM cms_live_indexes i WHERE i.site_id=NEW.site_id
    AND i.env=NEW.env AND i.domain=NEW.domain AND i.release_id=NEW.expected) THEN RAISE(ABORT,'cms_index_changed') END;
END;
CREATE TABLE cms_live_entries (
  site_id TEXT NOT NULL, env TEXT NOT NULL, domain TEXT NOT NULL,
  key TEXT NOT NULL, value TEXT NOT NULL, title_key TEXT, published_at INTEGER NOT NULL,
  matches_draft INTEGER NOT NULL CHECK(matches_draft IN (0,1)),
  PRIMARY KEY(site_id,env,domain,key),
  FOREIGN KEY(site_id,env,domain) REFERENCES live_releases(site_id,env,domain) ON UPDATE CASCADE ON DELETE CASCADE
) WITHOUT ROWID;
CREATE INDEX cms_live_entry_by_resource ON cms_live_entries(site_id,key);
CREATE VIEW cms_current_live_entries AS
SELECT e.*,r.id AS release_id,r.link AS project_id FROM cms_live_entries e
JOIN cms_live_indexes i USING(site_id,env,domain)
JOIN live_releases l ON l.site_id=i.site_id AND l.env=i.env AND l.domain=i.domain AND l.release_id=i.release_id
JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.env=l.env AND r.state='ready'
JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link AND h.state='ready';

CREATE TABLE cms_entry_metadata (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  key TEXT NOT NULL, revision INTEGER NOT NULL, present INTEGER NOT NULL,
  slug TEXT NOT NULL, title TEXT, archived INTEGER NOT NULL, no_index INTEGER NOT NULL,
  created_at INTEGER, modified_at INTEGER,
  PRIMARY KEY(site_id,key)
) WITHOUT ROWID;

-- Name follows the same first text field as the editor. Keep small sortable
-- projections so listing a collection need not deserialize its draft entries.
CREATE VIEW cms_entry_labels AS
SELECT r.site_id,r.key,coalesce(json_extract(r.value,'$.slug'),'') AS slug,
  coalesce(json_type(r.value,'$.archived')='true',0) AS archived,
  coalesce(json_type(r.value,'$.noIndex')='true',0) AS no_index,
  nullif(json_extract(r.value,(
    SELECT '$.values.'||json_quote(json_extract(f.value,'$.key'))
    FROM json_each(CASE WHEN json_valid(s.value) THEN s.value END,'$.fields') f
    WHERE (CASE WHEN f.type='object' THEN json_extract(f.value,'$.type') END)='text'
    LIMIT 1
  )),'') AS title
FROM resources r LEFT JOIN resources s ON s.site_id=r.site_id
  AND s.key='schema/'||substr(r.key,7,instr(substr(r.key,7),'/')-1)
WHERE r.key GLOB 'entry/*/*' AND json_valid(r.value);

-- Old resources contain only a revision. The date of a site edit cannot date
-- each record; leave unknown dates empty. A clone has an audited initial copy.
INSERT INTO cms_entry_metadata(site_id,key,revision,present,slug,title,archived,no_index,created_at,modified_at)
SELECT r.site_id,r.key,r.rev,r.value IS NOT NULL,coalesce(n.slug,''),n.title,coalesce(n.archived,0),coalesce(n.no_index,0),d.created,d.created
FROM resources r LEFT JOIN cms_entry_labels n ON n.site_id=r.site_id AND n.key=r.key
LEFT JOIN site_duplications d ON d.site_id=r.site_id AND d.state='complete' AND r.rev=1 AND r.value IS NOT NULL
WHERE r.key GLOB 'entry/*/*';

CREATE TRIGGER cms_record_insert AFTER INSERT ON resources
WHEN NEW.key GLOB 'entry/*/*' AND NEW.value IS NOT NULL BEGIN
  INSERT INTO cms_entry_metadata(site_id,key,revision,present,slug,title,archived,no_index,created_at,modified_at)
  SELECT NEW.site_id,NEW.key,NEW.rev,1,slug,title,archived,no_index,CAST(unixepoch('subsec')*1000 AS INTEGER),
    CAST(unixepoch('subsec')*1000 AS INTEGER) FROM cms_entry_labels WHERE site_id=NEW.site_id AND key=NEW.key
  ON CONFLICT(site_id,key) DO UPDATE SET revision=excluded.revision,present=1,slug=excluded.slug,
    title=excluded.title,archived=excluded.archived,no_index=excluded.no_index,modified_at=excluded.modified_at;
END;
CREATE TRIGGER cms_record_edit AFTER UPDATE OF value ON resources
WHEN NEW.key GLOB 'entry/*/*' AND NEW.value IS NOT NULL AND NEW.value IS NOT OLD.value BEGIN
  INSERT INTO cms_entry_metadata(site_id,key,revision,present,slug,title,archived,no_index,created_at,modified_at)
  SELECT NEW.site_id,NEW.key,NEW.rev,1,slug,title,archived,no_index,CAST(unixepoch('subsec')*1000 AS INTEGER),
    CAST(unixepoch('subsec')*1000 AS INTEGER) FROM cms_entry_labels WHERE site_id=NEW.site_id AND key=NEW.key
  ON CONFLICT(site_id,key) DO UPDATE SET revision=excluded.revision,present=1,slug=excluded.slug,
    title=excluded.title,archived=excluded.archived,no_index=excluded.no_index,modified_at=excluded.modified_at;
END;
CREATE TRIGGER cms_record_revision AFTER UPDATE OF rev ON resources
WHEN NEW.key GLOB 'entry/*/*' AND NEW.rev!=OLD.rev AND NEW.value IS OLD.value BEGIN
  UPDATE cms_entry_metadata SET revision=NEW.rev WHERE site_id=NEW.site_id AND key=NEW.key;
END;
CREATE TRIGGER cms_record_remove AFTER UPDATE OF value ON resources
WHEN NEW.key GLOB 'entry/*/*' AND NEW.value IS NULL AND OLD.value IS NOT NULL BEGIN
  UPDATE cms_entry_metadata SET present=0,revision=NEW.rev,modified_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
  WHERE site_id=NEW.site_id AND key=NEW.key;
END;
CREATE TRIGGER cms_record_delete AFTER DELETE ON resources WHEN OLD.key GLOB 'entry/*/*' BEGIN
  UPDATE cms_entry_metadata SET present=0,revision=0,
    modified_at=CASE WHEN present=1 THEN CAST(unixepoch('subsec')*1000 AS INTEGER) ELSE modified_at END
  WHERE site_id=OLD.site_id AND key=OLD.key;
END;
CREATE TRIGGER cms_record_compare_insert AFTER INSERT ON cms_entry_metadata BEGIN
  UPDATE cms_live_entries SET matches_draft=(value IS (SELECT r.value FROM resources r WHERE r.site_id=NEW.site_id AND r.key=NEW.key))
  WHERE site_id=NEW.site_id AND key=NEW.key;
END;
CREATE TRIGGER cms_record_compare_edit AFTER UPDATE OF modified_at ON cms_entry_metadata BEGIN
  UPDATE cms_live_entries SET matches_draft=(value IS (SELECT r.value FROM resources r WHERE r.site_id=NEW.site_id AND r.key=NEW.key))
  WHERE site_id=NEW.site_id AND key=NEW.key;
END;
CREATE TRIGGER cms_record_schema_insert AFTER INSERT ON resources WHEN NEW.key GLOB 'schema/*' BEGIN
  UPDATE cms_entry_metadata SET title=n.title FROM cms_entry_labels n
  WHERE n.site_id=NEW.site_id AND n.key>='entry/'||substr(NEW.key,8)||'/' AND n.key<'entry/'||substr(NEW.key,8)||'0'
    AND cms_entry_metadata.site_id=n.site_id AND cms_entry_metadata.key=n.key AND cms_entry_metadata.title IS NOT n.title;
END;
CREATE TRIGGER cms_record_schema_edit AFTER UPDATE OF value ON resources
WHEN NEW.key GLOB 'schema/*' AND OLD.value IS NOT NEW.value BEGIN
  UPDATE cms_entry_metadata SET title=n.title FROM cms_entry_labels n
  WHERE n.site_id=NEW.site_id AND n.key>='entry/'||substr(NEW.key,8)||'/' AND n.key<'entry/'||substr(NEW.key,8)||'0'
    AND cms_entry_metadata.site_id=n.site_id AND cms_entry_metadata.key=n.key AND cms_entry_metadata.title IS NOT n.title;
END;

-- Keep past publication distinct from the active address map. Old ready
-- manifests can be indexed once without assigning an invented record date.
CREATE TABLE cms_published_records (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE, key TEXT NOT NULL,
  PRIMARY KEY(site_id,key)
) WITHOUT ROWID;
CREATE TABLE cms_scanned_releases (
  release_id TEXT PRIMARY KEY REFERENCES releases(id) ON DELETE CASCADE
);
CREATE VIEW cms_unscanned_publications AS
  SELECT r.id,r.site_id,r.request_key,r.created FROM releases r WHERE r.state='ready' AND r.withdraws IS NULL
    AND (r.env='production' OR length(coalesce(r.target_domain,''))>0)
    AND NOT EXISTS(SELECT 1 FROM cms_scanned_releases scanned WHERE scanned.release_id=r.id);
CREATE VIEW cms_inflight_records AS
  SELECT r.site_id,CASE WHEN i.type='object' THEN i.value->>'$.key' ELSE i.value END AS key
  FROM releases r,json_each(CASE WHEN json_type(r.cms_index_selection,'$.keys')='array'
    THEN json_extract(r.cms_index_selection,'$.keys') ELSE r.cms_queue_receipts END) i
  WHERE r.state IN ('queued','building','sending','pending','unknown') AND r.withdraws IS NULL AND r.cms_withdrawal_id IS NULL;
CREATE TRIGGER cms_remember_publication AFTER INSERT ON cms_live_entries BEGIN
  INSERT OR IGNORE INTO cms_published_records(site_id,key) VALUES(NEW.site_id,NEW.key);
END;
CREATE TABLE cms_lifecycle_requests (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE, id TEXT NOT NULL, actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('archive','unarchive','delete')), entries TEXT NOT NULL,
  digest TEXT NOT NULL, revision INTEGER NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY(site_id,id)
) WITHOUT ROWID;
CREATE TABLE cms_archived_records (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,key TEXT NOT NULL,operation_id TEXT NOT NULL,
  PRIMARY KEY(site_id,key)
) WITHOUT ROWID;
CREATE TABLE cms_deleted_records (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,key TEXT NOT NULL,operation_id TEXT NOT NULL,deleted_at INTEGER NOT NULL,
  PRIMARY KEY(site_id,key)
) WITHOUT ROWID;
CREATE VIEW cms_record_restrictions AS
  SELECT site_id,key,operation_id FROM cms_archived_records
  UNION ALL SELECT site_id,key,operation_id FROM cms_deleted_records;
CREATE TABLE cms_archived_destinations (
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,key TEXT NOT NULL,env TEXT NOT NULL,domain TEXT NOT NULL,project_id TEXT NOT NULL,
  PRIMARY KEY(site_id,key,env,domain)
) WITHOUT ROWID;
CREATE TABLE cms_record_withdrawals (
  id TEXT PRIMARY KEY,site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,env TEXT NOT NULL,domain TEXT NOT NULL,
  project_id TEXT NOT NULL,actor TEXT,reason TEXT NOT NULL CHECK(reason IN ('archive','delete')),keys TEXT NOT NULL,
  operation_id TEXT NOT NULL,source_release_id TEXT NOT NULL,created_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','submitted','complete','failed')),
  release_id TEXT,next_attempt INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,lease TEXT,lease_until INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,UNIQUE(site_id,env,domain,source_release_id,operation_id)
);
CREATE INDEX cms_withdrawals_due ON cms_record_withdrawals(state,next_attempt,lease_until);
CREATE INDEX cms_withdrawals_at_destination ON cms_record_withdrawals(site_id,env,domain,state);
CREATE INDEX cms_mutation_revision ON mutations(site_id,revision);

CREATE TRIGGER cms_deleted_id_insert BEFORE INSERT ON resources
WHEN NEW.key GLOB 'entry/*/*' AND NEW.value IS NOT NULL AND EXISTS(
  SELECT 1 FROM cms_deleted_records WHERE site_id=NEW.site_id AND key=NEW.key
) BEGIN SELECT RAISE(ABORT,'cms_record_deleted'); END;
CREATE TRIGGER cms_deleted_id_update BEFORE UPDATE OF value ON resources
WHEN NEW.key GLOB 'entry/*/*' AND NEW.value IS NOT NULL AND EXISTS(
  SELECT 1 FROM cms_deleted_records WHERE site_id=NEW.site_id AND key=NEW.key
) BEGIN SELECT RAISE(ABORT,'cms_record_deleted'); END;

-- User mutation IDs cannot contain a colon. Backup restores and site copies
-- have dedicated write paths; ordinary sync must use the lifecycle command.
CREATE VIEW cms_user_sync_revisions AS SELECT site_id,revision FROM mutations WHERE instr(id,':')=0;
CREATE TRIGGER cms_archive_via_command BEFORE INSERT ON resources
WHEN NEW.key GLOB 'entry/*/*' AND json_type(NEW.value,'$.archived')='true'
  AND EXISTS(SELECT 1 FROM cms_user_sync_revisions WHERE site_id=NEW.site_id AND revision=NEW.rev)
  AND NOT EXISTS(SELECT 1 FROM cms_entry_metadata WHERE site_id=NEW.site_id AND key=NEW.key AND present=1 AND archived=1)
BEGIN SELECT RAISE(ABORT,'cms_lifecycle_required'); END;
CREATE TRIGGER cms_edit_via_command BEFORE UPDATE OF value ON resources
WHEN NEW.key GLOB 'entry/*/*' AND OLD.value IS NOT NULL AND (NEW.value IS NULL OR
  coalesce(json_type(OLD.value,'$.archived')='true',0)!=coalesce(json_type(NEW.value,'$.archived')='true',0))
  AND EXISTS(SELECT 1 FROM cms_user_sync_revisions WHERE site_id=NEW.site_id AND revision=NEW.rev)
BEGIN SELECT RAISE(ABORT,'cms_lifecycle_required'); END;
CREATE TRIGGER cms_order_via_command BEFORE UPDATE OF value ON resources
WHEN NEW.key GLOB 'entries/*' AND OLD.value IS NOT NULL AND NEW.value IS NOT OLD.value
  AND EXISTS(SELECT 1 FROM cms_user_sync_revisions WHERE site_id=NEW.site_id AND revision=NEW.rev)
  AND EXISTS(SELECT 1 FROM json_each(OLD.value) old_id WHERE old_id.value NOT IN (SELECT value FROM json_each(NEW.value))
    AND EXISTS(SELECT 1 FROM cms_entry_metadata WHERE site_id=NEW.site_id AND present=1
      AND key='entry/'||substr(NEW.key,9)||'/'||old_id.value))
BEGIN SELECT RAISE(ABORT,'cms_lifecycle_required'); END;

CREATE TRIGGER cms_validate_lifecycle BEFORE INSERT ON cms_lifecycle_requests BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM site_access WHERE site_id=NEW.site_id AND user_id=NEW.actor
    AND role IN ('admin','site-manager','designer','content-editor')) THEN RAISE(ABORT,'cms_lifecycle_forbidden') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM live_releases l JOIN releases r ON r.id=l.release_id AND r.site_id=l.site_id AND r.state='ready'
    JOIN managed_hosting h ON h.site_id=l.site_id AND h.project_id=r.link AND h.state='ready'
    LEFT JOIN cms_live_indexes i ON i.site_id=l.site_id AND i.env=l.env AND i.domain=l.domain
    WHERE l.site_id=NEW.site_id AND l.domain!='' AND i.release_id IS NOT r.id) THEN RAISE(ABORT,'cms_lifecycle_index_changed') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM json_each(NEW.entries) item
    LEFT JOIN resources r ON r.site_id=NEW.site_id AND r.key=item.value->>'$.key'
    LEFT JOIN cms_entry_metadata m ON m.site_id=NEW.site_id AND m.key=item.value->>'$.key'
    WHERE coalesce(r.rev,0) IS NOT (item.value->>'$.revision')
      OR EXISTS(SELECT 1 FROM cms_deleted_records d WHERE d.site_id=NEW.site_id AND d.key=item.value->>'$.key')
      OR (NEW.action='archive' AND (coalesce(m.present,0)=0 OR m.archived=1))
      OR (NEW.action='unarchive' AND (coalesce(m.present,0)=0 OR m.archived=0))
      OR (NEW.action='delete' AND r.value IS NULL AND NOT EXISTS(SELECT 1 FROM cms_current_live_entries e
        WHERE e.site_id=NEW.site_id AND e.key=item.value->>'$.key') AND NOT EXISTS(SELECT 1 FROM cms_publication_queue q
        WHERE q.site_id=NEW.site_id AND q.key=item.value->>'$.key'))) THEN RAISE(ABORT,'cms_lifecycle_stale') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM site_access WHERE site_id=NEW.site_id AND user_id=NEW.actor AND role='content-editor')
    AND EXISTS(SELECT 1 FROM json_each(NEW.entries) item LEFT JOIN cms_entry_metadata m
      ON m.site_id=NEW.site_id AND m.key=item.value->>'$.key' JOIN cms_unscanned_publications r
      ON r.site_id=NEW.site_id AND (m.created_at IS NULL OR r.created>=m.created_at)) THEN RAISE(ABORT,'cms_lifecycle_index_changed') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM site_access WHERE site_id=NEW.site_id AND user_id=NEW.actor AND role='content-editor')
    AND EXISTS(SELECT 1 FROM json_each(NEW.entries) item WHERE
      EXISTS(SELECT 1 FROM cms_published_records p WHERE p.site_id=NEW.site_id AND p.key=item.value->>'$.key')
      OR EXISTS(SELECT 1 FROM cms_publication_queue q WHERE q.site_id=NEW.site_id AND q.key=item.value->>'$.key')
      OR (item.value->>'$.key') IN (SELECT key FROM cms_inflight_records WHERE site_id=NEW.site_id)
      OR EXISTS(SELECT 1 FROM cms_archived_destinations d WHERE d.site_id=NEW.site_id AND d.key=item.value->>'$.key'))
    THEN RAISE(ABORT,'cms_lifecycle_forbidden') END;
END;

CREATE TRIGGER cms_apply_lifecycle AFTER INSERT ON cms_lifecycle_requests BEGIN
  INSERT INTO mutations(site_id,id,actor,digest,revision,role)
    SELECT NEW.site_id,'cms-life:'||NEW.id,NEW.actor,NEW.digest,NEW.revision,role FROM site_access WHERE site_id=NEW.site_id AND user_id=NEW.actor;
  INSERT INTO cms_archived_destinations(site_id,key,env,domain,project_id)
    SELECT e.site_id,e.key,e.env,e.domain,e.project_id FROM json_each(NEW.entries) item JOIN cms_current_live_entries e
      ON e.site_id=NEW.site_id AND e.key=item.value->>'$.key' WHERE NEW.action='archive' AND e.domain!=''
    ON CONFLICT(site_id,key,env,domain) DO UPDATE SET project_id=excluded.project_id;
  INSERT INTO cms_record_withdrawals(id,site_id,env,domain,project_id,actor,reason,keys,operation_id,source_release_id,created_at)
    SELECT lower(hex(randomblob(16))),NEW.site_id,e.env,e.domain,e.project_id,NEW.actor,NEW.action,json_group_array(e.key),NEW.id,e.release_id,NEW.created_at
    FROM json_each(NEW.entries) item JOIN cms_current_live_entries e ON e.site_id=NEW.site_id AND e.key=item.value->>'$.key'
    WHERE NEW.action IN ('archive','delete') AND e.domain!='' GROUP BY e.env,e.domain,e.project_id,e.release_id;
  DELETE FROM cms_publication_queue WHERE site_id=NEW.site_id AND NEW.action IN ('archive','delete')
    AND key IN (SELECT value->>'$.key' FROM json_each(NEW.entries));
  INSERT INTO cms_publication_queue(site_id,env,domain,key,token)
    SELECT d.site_id,d.env,d.domain,d.key,lower(hex(randomblob(16))) FROM cms_archived_destinations d
    JOIN managed_hosting h ON h.site_id=d.site_id AND h.project_id=d.project_id
    WHERE d.site_id=NEW.site_id AND NEW.action='unarchive' AND d.key IN (SELECT value->>'$.key' FROM json_each(NEW.entries))
    ON CONFLICT(site_id,env,domain,key) DO UPDATE SET token=excluded.token;
  DELETE FROM cms_archived_destinations WHERE site_id=NEW.site_id AND NEW.action IN ('unarchive','delete')
    AND key IN (SELECT value->>'$.key' FROM json_each(NEW.entries));
  DELETE FROM cms_archived_records WHERE site_id=NEW.site_id AND NEW.action IN ('unarchive','delete')
    AND key IN (SELECT value->>'$.key' FROM json_each(NEW.entries));
  INSERT INTO cms_archived_records(site_id,key,operation_id)
    SELECT NEW.site_id,value->>'$.key',NEW.id FROM json_each(NEW.entries) WHERE NEW.action='archive';
  INSERT INTO cms_deleted_records(site_id,key,operation_id,deleted_at)
    SELECT NEW.site_id,value->>'$.key',NEW.id,NEW.created_at FROM json_each(NEW.entries) WHERE NEW.action='delete';
  UPDATE resources SET value=CASE WHEN NEW.action='archive' THEN json_set(value,'$.archived',json('true'))
    ELSE json_remove(value,'$.archived') END,rev=NEW.revision
    WHERE site_id=NEW.site_id AND NEW.action IN ('archive','unarchive') AND key IN (SELECT value->>'$.key' FROM json_each(NEW.entries));
  INSERT INTO resources(site_id,key,value,rev)
    SELECT NEW.site_id,value->>'$.key',NULL,NEW.revision FROM json_each(NEW.entries) WHERE NEW.action='delete'
    ON CONFLICT(site_id,key) DO UPDATE SET value=NULL,rev=excluded.rev;
  UPDATE cms_entry_metadata SET slug='',title=NULL,archived=0,no_index=0 WHERE site_id=NEW.site_id AND NEW.action='delete'
    AND key IN (SELECT value->>'$.key' FROM json_each(NEW.entries));
  UPDATE resources SET value=(SELECT json_group_array(kept.value) FROM (SELECT ord.value FROM json_each(resources.value) ord
    WHERE 'entry/'||substr(resources.key,9)||'/'||ord.value NOT IN (SELECT value->>'$.key' FROM json_each(NEW.entries)) ORDER BY ord.key) kept),
    rev=NEW.revision WHERE site_id=NEW.site_id AND NEW.action='delete' AND value IS NOT NULL AND key IN (
      SELECT 'entries/'||substr(item.value->>'$.key',7,instr(substr(item.value->>'$.key',7),'/')-1) FROM json_each(NEW.entries) item);
  UPDATE sites SET updated=NEW.created_at WHERE id=NEW.site_id;
  INSERT INTO audit(actor,site_id,event,target,time) VALUES(NEW.actor,NEW.site_id,'cms.'||NEW.action,NEW.id,NEW.created_at);
END;
