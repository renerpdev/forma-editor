CREATE TABLE verified_mail_links (fingerprint TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE INDEX verified_link_expiry ON verified_mail_links(expires);
