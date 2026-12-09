-- 003: the costume each hero wears (the costumes themselves live in the inventory).
-- Idempotent. Generated from db/ensure.js; keep them in step
-- (backend/test/migrations.test.js fails when they drift).

CREATE TABLE IF NOT EXISTS runner_hero_costume (
  client_id text NOT NULL,
  hero text NOT NULL,
  costume_id text NOT NULL,
  updated_at timestamp DEFAULT NOW(),
  PRIMARY KEY (client_id, hero)
);
