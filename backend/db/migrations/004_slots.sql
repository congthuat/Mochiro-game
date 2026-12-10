-- 004: the accessory worn in each slot (head, back, face) of each hero (the accessories themselves live in the inventory).
-- Idempotent. Generated from db/ensure.js; keep them in step
-- (backend/test/migrations.test.js fails when they drift).

CREATE TABLE IF NOT EXISTS runner_hero_slots (
  client_id text NOT NULL,
  hero text NOT NULL,
  slot text NOT NULL,
  item_id text NOT NULL,
  updated_at timestamp DEFAULT NOW(),
  PRIMARY KEY (client_id, hero, slot)
);
