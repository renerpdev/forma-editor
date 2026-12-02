-- A project name is public. The independent ownership key stays between D1 and the provider.
CREATE TABLE managed_hosting (
  site_id TEXT PRIMARY KEY REFERENCES sites(id) ON DELETE CASCADE,
  project_name TEXT NOT NULL UNIQUE DEFAULT ('forma-' || lower(hex(randomblob(12)))),
  ownership_key TEXT NOT NULL UNIQUE DEFAULT ('FORMA_MANAGED_' || hex(randomblob(24))),
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','ready','deleting')),
  team_id TEXT,
  account_id TEXT,
  project_id TEXT UNIQUE,
  domain TEXT NOT NULL DEFAULT '',
  attempted_at INTEGER,
  remote_deleted INTEGER NOT NULL DEFAULT 0,
  next_attempt INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX managed_hosting_due ON managed_hosting(state,next_attempt,lease_until);

-- Provision an empty project for existing sites. Previous destinations are never adopted or published.
INSERT INTO managed_hosting(site_id,state)
SELECT s.id,CASE WHEN d.site_id IS NULL THEN 'pending' ELSE 'deleting' END
FROM sites s LEFT JOIN deleted_sites d ON d.site_id=s.id;
CREATE TRIGGER provision_site_hosting AFTER INSERT ON sites BEGIN
  INSERT INTO managed_hosting(site_id) VALUES(NEW.id);
END;
UPDATE releases SET state='failed',note='Esta publicación usaba una conexión anterior.',lease=NULL,lease_until=0
WHERE state IN ('queued','building','sending','pending','unknown');
DROP TABLE destinations;
DROP TABLE personal_vercel;

CREATE TRIGGER begin_site_deletion AFTER INSERT ON deleted_sites BEGIN
  UPDATE managed_hosting SET state='deleting',next_attempt=0 WHERE site_id=NEW.site_id;
  UPDATE releases SET state='failed',note='Se solicitó eliminar el sitio.',updated=NEW.deleted
    WHERE site_id=NEW.site_id AND state IN ('queued','building','sending','pending','unknown');
END;
