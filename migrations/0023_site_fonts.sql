-- Capture the font library in the same revision as its pages. The duplication
-- worker then registers and copies the referenced binaries to the new site.
DROP TRIGGER snapshot_site_duplication;
CREATE TRIGGER snapshot_site_duplication AFTER INSERT ON site_duplications BEGIN
  INSERT INTO site_duplication_resources(site_id,key,value,prepared)
  SELECT NEW.site_id,key,value,
    (key!='settings' OR json_type(value,'$.fonts') IS NULL)
      AND instr(value,'/api/sites/')=0 AND instr(value,'/media/published/')=0
      AND instr(value,char(92))=0 AND instr(value,'formaComments')=0
  FROM (
    SELECT key,CASE WHEN key='settings' THEN
      json_patch(json_object('name',NEW.name,'domain','','hosting','static'),
        json_object('language',json_extract(value,'$.language'),'favicon',json_extract(value,'$.favicon'),
          'fonts',json_extract(value,'$.fonts')))
      WHEN key='design/site' THEN json_remove(value,'$.fonts')
      WHEN key GLOB 'page/*' THEN json_remove(value,'$.frames[0].component.formaSite','$.frames[0].component.formaComments')
      ELSE value END AS value
    FROM resources WHERE site_id=NEW.source_id AND rev<=NEW.source_revision AND value IS NOT NULL AND (
      key IN ('settings','pages','collections') OR key GLOB 'design/*' OR key GLOB 'page/*' OR
      key GLOB 'schema/*' OR key GLOB 'entry/*' OR key GLOB 'entries/*'
    )
  );
END;

-- The general asset registry also contains legacy images. Only font uploads
-- need a verified byte count in editorial settings and portable exports.
CREATE TABLE site_font_files (
  site_id TEXT NOT NULL,
  sha TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK(byte_size>0),
  PRIMARY KEY(site_id,sha),
  FOREIGN KEY(site_id,sha) REFERENCES site_assets(site_id,sha) ON DELETE CASCADE
);

-- Destination asset rows already exist when the committing trigger completes.
CREATE TRIGGER copy_site_font_sizes AFTER UPDATE OF state ON site_duplications
WHEN NEW.state='complete' AND OLD.state='committing' BEGIN
  INSERT INTO site_font_files(site_id,sha,byte_size)
    SELECT a.site_id,a.sha,f.byte_size FROM site_assets a
    JOIN site_font_files f ON f.site_id=NEW.source_id AND f.sha=a.sha
    WHERE a.site_id=NEW.site_id;
END;
