-- 007: friends. A friendship is two rows, one each way, so a list is one indexed read. Idempotent. Generated from
-- db/ensure.js; keep them in step (backend/test/migrations.test.js fails when they drift).

CREATE TABLE IF NOT EXISTS friends (
  client_id text NOT NULL,
  friend_id text NOT NULL,
  created_at timestamp DEFAULT NOW(),
  PRIMARY KEY (client_id, friend_id)
);
