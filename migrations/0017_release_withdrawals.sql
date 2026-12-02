-- A withdrawal shares the publication queue and its per-destination uniqueness constraint.
ALTER TABLE releases ADD COLUMN withdraws TEXT REFERENCES releases(id);

CREATE TRIGGER audit_release_unpublished AFTER UPDATE OF state ON releases
WHEN NEW.state='unpublished' AND OLD.state!=NEW.state AND NEW.actor IS NOT NULL BEGIN
  INSERT INTO audit(actor,site_id,event,target,time)
  VALUES(NEW.actor,NEW.site_id,'release.unpublished',NEW.withdraws,NEW.updated);
END;
