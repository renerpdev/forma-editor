CREATE TABLE account_profiles (
  user_id TEXT NOT NULL PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  first_name TEXT,
  last_name TEXT NOT NULL DEFAULT '',
  username TEXT COLLATE NOCASE UNIQUE,
  avatar BLOB,
  avatar_version TEXT,
  CHECK (first_name IS NOT NULL OR last_name=''),
  CHECK (username IS NULL OR length(username) BETWEEN 3 AND 32),
  CHECK ((avatar IS NULL AND avatar_version IS NULL) OR
    (typeof(avatar)='blob' AND length(avatar) BETWEEN 1 AND 262144 AND avatar_version IS NOT NULL AND length(avatar_version)=64))
);
