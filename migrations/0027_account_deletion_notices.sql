-- Completion notices must survive the deletion of both the account and its request.
CREATE TABLE account_deletion_notices (
  id TEXT NOT NULL PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id TEXT,
  request_id TEXT,
  recipient TEXT NOT NULL,
  scheduled_for INTEGER,
  due_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  lease TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  CHECK ((scheduled_for IS NULL AND user_id IS NULL AND request_id IS NULL) OR
    (scheduled_for IS NOT NULL AND user_id IS NOT NULL AND request_id IS NOT NULL))
);
CREATE INDEX account_deletion_notices_due ON account_deletion_notices(due_at,id);
CREATE INDEX account_deletion_notices_expiry ON account_deletion_notices(expires_at);
CREATE INDEX account_deletion_notices_request ON account_deletion_notices(user_id,request_id);

CREATE TRIGGER queue_scheduled_account_deletion_notice AFTER INSERT ON account_deletions
WHEN NEW.state='pending' BEGIN
  INSERT INTO account_deletion_notices(user_id,request_id,recipient,scheduled_for,due_at,expires_at)
    SELECT NEW.user_id,NEW.request_id,email,NEW.scheduled_for,NEW.requested_at,NEW.scheduled_for
    FROM user WHERE id=NEW.user_id;
END;

CREATE TRIGGER discard_scheduled_account_deletion_notice AFTER UPDATE OF state ON account_deletions
WHEN OLD.state='pending' AND NEW.state!='pending' BEGIN
  DELETE FROM account_deletion_notices WHERE user_id=NEW.user_id AND request_id=NEW.request_id;
END;

CREATE TRIGGER discard_removed_account_deletion_notice AFTER DELETE ON account_deletions BEGIN
  DELETE FROM account_deletion_notices WHERE user_id=OLD.user_id AND request_id=OLD.request_id;
END;
