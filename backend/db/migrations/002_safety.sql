-- 002: shared rate limits (and the daily Gold and XP allowance), and player reports.
-- Idempotent. Mirrors the statements added to db/ensure.js after 001.

CREATE TABLE IF NOT EXISTS runner_rate (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT NOW(),
  n integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS runner_reports (
  id serial PRIMARY KEY,
  reporter text NOT NULL,
  kind text NOT NULL,
  target text NOT NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamp DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS runner_reports_created_idx ON runner_reports (created_at DESC);
