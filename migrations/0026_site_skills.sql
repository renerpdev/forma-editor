CREATE TABLE site_skills (
  id TEXT NOT NULL PRIMARY KEY,
  user_id TEXT REFERENCES user(id) ON DELETE CASCADE,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE,
  CHECK ((user_id IS NULL) != (workspace_id IS NULL))
);
CREATE INDEX site_skills_by_user ON site_skills(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX site_skills_by_workspace ON site_skills(workspace_id) WHERE workspace_id IS NOT NULL;

CREATE TABLE site_skill_revisions (
  skill_id TEXT NOT NULL REFERENCES site_skills(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  description TEXT NOT NULL CHECK (length(description) <= 300),
  markdown TEXT NOT NULL CHECK (length(CAST(markdown AS BLOB)) BETWEEN 1 AND 16384),
  PRIMARY KEY (skill_id, revision)
);

-- A pinned revision has the same content and owner for the lifetime of its skill.
CREATE TRIGGER site_skill_owner_immutable BEFORE UPDATE ON site_skills BEGIN
  SELECT RAISE(ABORT, 'immutable_skill_owner');
END;
CREATE TRIGGER site_skill_revision_immutable BEFORE UPDATE ON site_skill_revisions BEGIN
  SELECT RAISE(ABORT, 'immutable_skill_revision');
END;
CREATE TRIGGER site_skill_revision_retained BEFORE DELETE ON site_skill_revisions
WHEN EXISTS (SELECT 1 FROM site_skills WHERE id=OLD.skill_id) BEGIN
  SELECT RAISE(ABORT, 'immutable_skill_revision');
END;
