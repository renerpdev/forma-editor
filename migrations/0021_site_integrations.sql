-- Settings and encrypted provider secrets belong to the site, outside editable documents and release manifests.
CREATE TABLE site_integrations (
  site_id TEXT NOT NULL PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK(revision > 0),
  apps TEXT NOT NULL CHECK(json_valid(apps) AND json_type(apps) = 'object'),
  secrets TEXT NOT NULL CHECK(json_valid(secrets) AND json_type(secrets) = 'object'),
  forms TEXT NOT NULL CHECK(json_valid(forms) AND json_type(forms) = 'object')
);

-- External hosting cleanup can continue asynchronously after access to the site has been revoked.
CREATE TRIGGER clear_deleted_site_integrations AFTER INSERT ON deleted_sites BEGIN
  DELETE FROM site_integrations WHERE site_id = NEW.site_id;
END;
