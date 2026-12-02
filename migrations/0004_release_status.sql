ALTER TABLE releases ADD COLUMN ready_at INTEGER;
ALTER TABLE releases ADD COLUMN request_key TEXT;
CREATE TRIGGER audit_site_create AFTER INSERT ON sites BEGIN
  INSERT INTO audit(actor,site_id,event,target,time) VALUES(NEW.owner,NEW.id,'site.create',NEW.id,NEW.created);
END;
CREATE TRIGGER audit_publish_queue AFTER INSERT ON releases BEGIN
  INSERT INTO audit(actor,site_id,event,target,time) VALUES(NEW.actor,NEW.site_id,'release.queue',NEW.env,NEW.created);
END;
CREATE TRIGGER audit_publish_result AFTER UPDATE OF state ON releases
WHEN NEW.state != OLD.state AND NEW.state IN ('failed','ready','reassigned') BEGIN
  INSERT INTO audit(actor,site_id,event,target,time) VALUES(NEW.actor,NEW.site_id,'release.'||NEW.state,NEW.id,NEW.updated);
END;
CREATE TRIGGER audit_invite AFTER INSERT ON invitations BEGIN
  INSERT INTO audit(actor,site_id,event,target,time) VALUES(NEW.inviter,NEW.site_id,'invite.create',NEW.id,unixepoch()*1000);
END;
