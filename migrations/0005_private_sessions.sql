CREATE TABLE private_auth (
  fingerprint TEXT PRIMARY KEY,
  ciphertext TEXT,
  iv TEXT,
  counter INTEGER,
  expires INTEGER NOT NULL
);
CREATE INDEX private_auth_expiry ON private_auth(expires);
