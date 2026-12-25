# Mochiro live race server

Cloudflare Worker + Durable Objects. Two games share it:

- **Run** ("Đua Trực Tiếp"): the Worker referees the race.
  - `src/logic.js` — the referee (lobby, countdown, eliminations, standings, anti-cheat). No transport.
  - `src/crypto.js` — Ed25519 tickets (from the game backend) and signed results (to it).
- **Mochi Speed**: the Worker is only a snapshot relay (`src/speed.js`, one `SpeedRoom`
  Durable Object per room code). The Neon backend still owns the room — seats, actions,
  countdown, results, anti-cheat verdicts, Gold. Clients send car snapshots over the
  socket at 10 Hz instead of polling Postgres every 150 ms, and keep a slow HTTP sync
  (2 s racing) for presence/results. A socket proves its seat once at hello: the Worker
  asks the backend `POST /api/speedroom/verify` who the seat token belongs to and never
  stores the token. If the socket drops (or this Worker version is not deployed yet —
  clients probe `GET /speed-health` first), clients fall back to the HTTP polling relay
  automatically and retry the socket with backoff.

`src/index.js` — routing and the Durable Object shells (`Room`, `Matchmaker`, `SpeedRoom`).

## Deploy (one command)

```sh
cd realtime && npx wrangler deploy
```

That is the whole Speed rollout: the client already probes
`https://mochiro-race.nguyencongthuat2.workers.dev/speed-health` and switches from
polling to WebSocket by itself once it answers `{ "ok": true, "speed": true }` —
no Vercel env var, no rebuild. (`VITE_SPEED_WS_URL` can override the relay URL,
or be set to `off` to force polling.) The first deploy after the Speed relay was
added also applies the `v2` Durable Object migration (`SpeedRoom`, SQLite-backed,
free-plan friendly).

The Run game's result-signing secret is separate and already set on the deployed
Worker; a fresh account would also need
`npx wrangler secret put RESULT_KEY` (the private key whose public half is in
`backend/routes/race.js`). Speed needs no secret.

## Local check

```sh
cd realtime && npm test          # referee + relay core unit tests
npx wrangler dev                 # local Worker; point the game at it with
                                 # localStorage 'mochiro.speedWs' = 'http://localhost:8787'
```
