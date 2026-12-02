-- A receipt outlives both sites. Only its short committing transaction may claim the destination ID.
CREATE TABLE site_duplications (
  site_id TEXT PRIMARY KEY, source_id TEXT NOT NULL, workspace_id TEXT NOT NULL,
  actor TEXT NOT NULL, name TEXT NOT NULL, source_revision INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'copying' CHECK(state IN ('copying','committing','complete','cleanup','failed')),
  created INTEGER NOT NULL, next_attempt INTEGER NOT NULL DEFAULT 0,
  lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
  failure_status INTEGER, failure_message TEXT,
  CHECK(site_id != source_id)
);
CREATE INDEX site_duplications_due ON site_duplications(state,next_attempt,lease_until);
CREATE TABLE site_duplication_resources (
  site_id TEXT NOT NULL REFERENCES site_duplications(site_id), key TEXT NOT NULL, value TEXT NOT NULL,
  prepared INTEGER NOT NULL, PRIMARY KEY(site_id,key)
);
CREATE INDEX site_duplication_resources_pending ON site_duplication_resources(site_id,prepared,key);
CREATE TABLE site_duplication_assets (
  site_id TEXT NOT NULL REFERENCES site_duplications(site_id), sha TEXT NOT NULL, mime TEXT NOT NULL,
  copied INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(site_id,sha)
);
CREATE INDEX site_duplication_assets_pending ON site_duplication_assets(site_id,copied,sha);

CREATE TRIGGER reserve_duplicate_site_id BEFORE INSERT ON sites
WHEN EXISTS(SELECT 1 FROM site_duplications WHERE site_id=NEW.id AND state!='committing') BEGIN
  SELECT RAISE(IGNORE);
END;

-- Capture one consistent revision before any R2 I/O. Comments live in separate thread/message resources.
CREATE TRIGGER snapshot_site_duplication AFTER INSERT ON site_duplications BEGIN
  INSERT INTO site_duplication_resources(site_id,key,value,prepared)
  SELECT NEW.site_id,key,value,
    instr(value,'/api/sites/')=0 AND instr(value,'/media/published/')=0
      AND instr(value,char(92))=0 AND instr(value,'formaComments')=0
  FROM (
    SELECT key,CASE WHEN key='settings' THEN
      json_patch(json_object('name',NEW.name,'domain','','hosting','static'),
        json_object('language',json_extract(value,'$.language'),'favicon',json_extract(value,'$.favicon')))
      WHEN key GLOB 'page/*' THEN json_remove(value,'$.frames[0].component.formaSite','$.frames[0].component.formaComments')
      ELSE value END AS value
    FROM resources WHERE site_id=NEW.source_id AND rev<=NEW.source_revision AND value IS NOT NULL AND (
      key IN ('settings','pages','collections') OR key GLOB 'design/*' OR key GLOB 'page/*' OR
      key GLOB 'schema/*' OR key GLOB 'entry/*' OR key GLOB 'entries/*'
    )
  );
END;

-- Make the clone, its eligible media and its first sync revision visible together.
CREATE TRIGGER commit_site_duplication AFTER UPDATE OF state ON site_duplications
WHEN NEW.state='committing' AND OLD.state='copying' BEGIN
  INSERT INTO sites(id,workspace_id,folder_id,name,pages,seq,created,updated)
    SELECT NEW.site_id,s.workspace_id,s.folder_id,NEW.name,json_array_length(r.value),1,NEW.created,NEW.created
    FROM sites s JOIN site_duplication_resources r ON r.site_id=NEW.site_id AND r.key='pages'
    WHERE s.id=NEW.source_id;
  INSERT INTO resources(site_id,key,value,rev)
    SELECT NEW.site_id,key,value,1 FROM site_duplication_resources WHERE site_id=NEW.site_id;
  INSERT INTO site_assets(site_id,sha,mime)
    SELECT NEW.site_id,sha,mime FROM site_duplication_assets WHERE site_id=NEW.site_id;
  INSERT INTO audit(actor,site_id,event,target,time)
    VALUES(NEW.actor,NEW.site_id,'site.duplicate',NEW.source_id,NEW.created);
  UPDATE site_duplications SET state='complete',lease=NULL,lease_until=0 WHERE site_id=NEW.site_id;
END;

CREATE TRIGGER clear_site_duplication_snapshot AFTER UPDATE OF state ON site_duplications
WHEN NEW.state IN ('complete','failed') BEGIN
  DELETE FROM site_duplication_resources WHERE site_id=NEW.site_id;
  DELETE FROM site_duplication_assets WHERE site_id=NEW.site_id;
END;
