CREATE TABLE comment_mention_notifications (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  message_key TEXT NOT NULL,
  recipient_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  site_name TEXT NOT NULL,
  page_name TEXT NOT NULL,
  delivery_key TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
  due_at INTEGER,
  lease TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  UNIQUE (site_id, message_key, recipient_id)
);
CREATE INDEX comment_mentions_due ON comment_mention_notifications(due_at, id) WHERE due_at IS NOT NULL;
ALTER TABLE local_mail ADD COLUMN delivery_key TEXT;
CREATE UNIQUE INDEX local_mail_delivery ON local_mail(delivery_key);
