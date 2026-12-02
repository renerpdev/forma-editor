ALTER TABLE mutations ADD COLUMN role TEXT NOT NULL DEFAULT 'admin';
CREATE TRIGGER serialize_mutations BEFORE INSERT ON mutations BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM members WHERE site_id=NEW.site_id AND user_id=NEW.actor AND role=NEW.role) THEN RAISE(ABORT,'permission_changed') END;
  SELECT CASE WHEN NEW.revision!=(SELECT seq+1 FROM sites WHERE id=NEW.site_id) THEN RAISE(ABORT,'revision_changed') END;
END;
CREATE TRIGGER advance_revision AFTER INSERT ON mutations BEGIN UPDATE sites SET seq=NEW.revision WHERE id=NEW.site_id; END;
