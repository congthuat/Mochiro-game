-- 013: payment orders. Validating a USDC pack snapshots it (item, price,
-- season) for 48 hours, so a payment signed at the end of a season or a
-- limited costume's window still delivers after the catalog moves on.
-- Idempotent. Generated from db/ensure.js; keep them in step
-- (backend/test/migrations.test.js fails when they drift).

CREATE TABLE IF NOT EXISTS payment_orders (
     order_id text PRIMARY KEY,
     client_id text NOT NULL,
     pack text NOT NULL,
     item text,
     gift text,
     usdc text NOT NULL,
     arc integer NOT NULL DEFAULT 0,
     season_key text NOT NULL,
     status text NOT NULL DEFAULT 'created',
     tx_hash text UNIQUE,
     expires_at timestamptz NOT NULL,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     delivered_at timestamptz
   );

CREATE INDEX IF NOT EXISTS payment_orders_client_idx ON payment_orders (client_id, created_at DESC);
