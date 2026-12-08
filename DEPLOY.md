# Deploying Mochiro to mochiro.xyz

The application is a Vite frontend plus an Express backend. The frontend reaches the API
through `import.meta.env.BASE_URL`, so it works at a domain root, under a subpath, or
behind a proxy without a single code change. Nothing in the source names a host — the only
absolute URLs are Arc Testnet's, which are meant to be absolute.

## What has to be true before DNS matters

| Piece | Where it runs | What it needs |
|---|---|---|
| Frontend | static files | `BASE_PATH` (empty string for a root domain) |
| Backend | Node 20+ | `BACKEND_PORT`; `SURF_API_KEY` only for the Arc logo lookup |
| Database | Neon Postgres (Vercel Storage) | `DATABASE_URL`, added by the Neon integration |

Set `BASE_PATH` to `/` (or leave it unset) for `mochiro.xyz`. The preview deployment uses a
long subpath; a custom domain at the root must not inherit it.

## DNS

Point the domain at whatever hosts the deployment, then wait for the provider to issue a
certificate. The records below are the two shapes that cover every host:

**Root domain (`mochiro.xyz`)**

| Type | Name | Value | TTL |
|---|---|---|---|
| `A` | `@` | the host's IPv4 address | 3600 |
| `AAAA` | `@` | the host's IPv6 address, if it publishes one | 3600 |

**`www` subdomain**

| Type | Name | Value | TTL |
|---|---|---|---|
| `CNAME` | `www` | the host's hostname, e.g. `app.example.com` | 3600 |

A CNAME cannot sit on a root domain — that is what the `A` records are for. If the host
publishes an "ALIAS" or "ANAME" record, use it on `@` instead and skip the `A` records.

## After the certificate is issued

1. **Sign-in origins.** Google sign-in only works from an origin the Google Cloud project
   lists. Add `https://mochiro.xyz` under *Authorised JavaScript origins*.
2. **Wallet sign-in.** Nothing to do — the nonce is issued by the backend and verified
   against the address, and it does not care which host served the page.
3. **Check the leaderboard.** `GET https://mochiro.xyz/api/runner/leaderboard` must return
   JSON. If it returns the HTML of the app, the proxy is sending `/api` to the static files
   instead of the backend.

## Path A — Vercel (LIVE)

**mochiro.xyz and www.mochiro.xyz are serving this application, with the backend behind them.**

| | |
|---|---|
| Project | `mochiro`, linked to `congthuat/Mochiro-game`, branch `main` |
| Frontend | `frontend/dist/client`, built on every push to `main` |
| Backend | `api/index.js` as a serverless function, reached at `/api/*` |
| Database | Neon Postgres (Vercel Storage), through `DATABASE_URL`. Apply `backend/db/migrations` first (see Operations below) |
| DNS | `A @ 76.76.21.21` · `CNAME www cname.vercel-dns.com`, both at Spaceship |

### The build needed two things the platform supplies on its own

`frontend/package.json` runs `scripts/check-env.cjs` before building, and that script
requires `BACKEND_PORT` and a defined `BASE_PATH`. Locally the platform injects both; on
Vercel they have to be set as project environment variables. Without them the build stops
at `Missing required env vars: BACKEND_PORT`.

The build emits `dist/client` (the browser bundle) and `dist/server` (an SSR bundle). Only
the first is served here — the platform's own server consumes the second.

### Verified live

```
https://mochiro.xyz/                       200
https://www.mochiro.xyz/                   200
https://mochiro.xyz/api/health             200  {"status":"ok"}
https://mochiro.xyz/api/runner/leaderboard 200  6 entries, best 92906
```

## Path A (original notes) — Vercel

Vercel runs the backend as a serverless function, so the leaderboard and sign-in survive.
The wiring is three files at the repository root:

| File | Why |
|---|---|
| `api/index.js` | hands the Express app to Vercel |
| `vercel.json` | builds `frontend/`, publishes `frontend/dist`, sends `/api/*` to the function |
| `package.json` | Vercel installs from the root, so the SDK has to be declared there |

### Why `api/index.js` looks the way it does

`createServer()` returns `{ app, port, start }`. Two of those details decide the file:

- It **throws without a port**. Nothing ever listens on the one passed in — Vercel calls the
  app directly — but the call does not return without it.
- It **registers routes at call time**, not at `start()` time, and defaults the directory to
  `process.cwd()/routes`. A serverless function does not run from the repository root, so
  `routesDir` is passed explicitly.

`start()` is deliberately not called. That is what runs the schema sync, and a serverless
invocation is the wrong place for it — the tables already exist in the database the SDK
talks to.

### Verified

`api/index.js` was loaded and served on a real port. All five route groups registered
(`/api/arc`, `/api/auth`, `/api/leaderboard`, `/api/profile`, `/api/runner`) and three
endpoints answered `200` with live data:

```
/api/health                  200  {"status":"ok"}
/api/runner/leaderboard      200  {"entries":[{"best_combo":212,"coins":212,…
/api/arc/project             200  {"id":"05519650-14e2-46d0-bef8-8ec09c9e7709",…
```

`vercel.json` was checked key by key against `https://openapi.vercel.sh/vercel.json`; all
five are recognised.

### Setting it up

1. Import the repository at vercel.com — **root directory stays the repository root**.
2. Add the environment variables in the table under **Operations** below. `DATABASE_URL`
   (added by the Neon integration) is the one the game cannot start without; `SURF_API_KEY`
   only serves the Arc logo lookup.
3. Deploy, then add `mochiro.xyz` under **Settings → Domains**.
4. Copy the record values **from Vercel's own panel** — they are per-project and change.

### What it costs you

The data lives in your own Neon database (`DATABASE_URL`). Without it the backend would fall
back to the Surf SDK database the Studio sandbox uses, which is not a production database.
Vercel hosting is free on the hobby tier; Neon has a free tier too, but check its backup
(point-in-time restore) window before you rely on it.

## Google sign-in

Google sign-in needs one value: a **Client ID** that ends in `.apps.googleusercontent.com`. Without
it the gate falls back to a screen that asks the player to paste an id of their own, which is a
developer's escape hatch and not something to show a player.

### Getting the id

1. Open <https://console.cloud.google.com/> and create a project (name it anything, `Mochiro` is fine).
2. **APIs & Services → OAuth consent screen**, user type **External**:
   - App name `Mochiro`, your support email, your developer contact.
   - Scopes: none are needed — the app asks for an id token, not API access.
   - Then **Publish app**. While the app sits in *Testing*, only accounts you add by hand can sign
     in, and everyone else is refused with no useful message.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - **Authorised JavaScript origins** — this is the field that matters:
     - `https://mochiro.xyz`
     - `https://www.mochiro.xyz`
   - **Authorised redirect URIs**: leave empty. The button uses Google Identity Services, which
     returns a token to the page instead of redirecting.
4. Copy the Client ID.

### Where it goes

```bash
vercel env add GOOGLE_CLIENT_ID production
```

The backend reads it and serves it from `GET /api/auth/config`; the gate reads it from there, so
one value configures every visitor. `VITE_GOOGLE_CLIENT_ID` is also honoured at build time for a
local run, and a value pasted into the app is kept in that browser only.

**No client secret is needed.** The id token is verified against Google's `tokeninfo` endpoint, and
the `aud` claim is checked against this id — which is also why the id must be the same one the
browser was given. A mismatch is refused with *"This Google client id is not the one this build is
configured for."*

### If it fails

| Symptom | Cause |
|---|---|
| `origin_mismatch` | `https://mochiro.xyz` is not in Authorised JavaScript origins |
| Everyone sees "paste your own id" | `GOOGLE_CLIENT_ID` is unset, or the deployment predates it |
| "not the one this build is configured for" | The browser holds a different id than the server |
| Sign-in works for you, not for others | The consent screen is still in *Testing* |

## Path B — GitHub Pages (no server needed)

The `gh-pages` branch holds a build of the frontend with `BASE_PATH=/`, a `CNAME` file
naming `mochiro.xyz`, and `.nojekyll`. GitHub serves it; nothing else has to run.

**What works:** the whole game. **What does not:** the leaderboard and sign-in — both need
the Express backend. Every API call in the app already degrades: the profile tiles read
`—`, the board stays quiet, and a finished run shows *connecting* rather than an error.

### The records — verified against GitHub's live DNS, not remembered

| Type | Host | Value |
|---|---|---|
| `A` | `@` | `185.199.108.153` |
| `A` | `@` | `185.199.109.153` |
| `A` | `@` | `185.199.110.153` |
| `A` | `@` | `185.199.111.153` |
| `CNAME` | `www` | `congthuat.github.io` |

`dig +short congthuat.github.io` returns exactly those four addresses, so the table cannot
drift from what GitHub actually serves. All four answer on port 443.

### Order matters

1. Add the records at Spaceship **first**.
2. Wait for them to resolve: `dig +short mochiro.xyz A`.
3. Then turn Pages on — **Settings → Pages → Source: `gh-pages`, folder `/`**.
4. Type `mochiro.xyz` into the custom-domain field and save.

Doing step 3 before step 1 makes GitHub verify a domain that does not point anywhere yet,
and it drops the custom domain again.

## Path C — a host that runs the backend as a process

Keeps the leaderboard and sign-in. Point the same domain at whatever runs both halves,
using the `A` / `CNAME` values that host gives you instead of the table above.

## Spaceship — adding the domain

Spaceship is the registrar for `mochiro.xyz`. Its DNS editor is at
**Domains → Launchpad → mochiro.xyz → Advanced DNS**. Everything below happens there.

### Root domain

| Type | Host | Value | TTL |
|---|---|---|---|
| `A` | `@` | the IPv4 address your host gives you | 3600 |
| `AAAA` | `@` | the IPv6 address, if the host publishes one | 3600 |

Spaceship accepts `@` for the root. A CNAME is **not** allowed on `@` — that is why the
root needs `A` records and only `www` gets a CNAME.

### `www`

| Type | Host | Value | TTL |
|---|---|---|---|
| `CNAME` | `www` | the hostname your host gives you | 3600 |

### Verifying it landed

DNS propagates in minutes, not seconds. Check the record before blaming the host:

```bash
dig +short mochiro.xyz A
dig +short www.mochiro.xyz CNAME
```

Then check the certificate and the API:

```bash
curl -sI https://mochiro.xyz | head -1
curl -s https://mochiro.xyz/api/runner/leaderboard | head -c 120
```

If the second one returns HTML instead of JSON, the proxy is serving `/api` from the static
files. If the first one fails, the certificate has not been issued yet — give it longer.

### What was verified here

A build with `BASE_PATH=/` was run and inspected: `index.html` references `/assets/…`,
the API is called at `/api/…`, and no preview path survives in the bundle. The frontend is
ready to sit at a domain root; the only thing missing is the DNS.

## Running the checks

Every check is browser-free, so they run anywhere Node and Bun do:

```bash
cd frontend
bun install
bunx tsc --noEmit
for s in feature-check biome-check sweep-check obstacle-fit kit-check perk-check \
         slide-pose carry-geometry billboard-check i18n-check legibility-check; do
  bun run "scripts/$s.ts"
done
```

## Building

```bash
cd frontend && bun install && bun run build     # → frontend/dist
cd backend  && bun install                      # → node backend/server.js
```

## Database

Production reads and writes its own Neon Postgres through `DATABASE_URL` (see
`backend/db/client.js`). Without `DATABASE_URL` the backend falls back to the Surf SDK
database, which is what the Studio sandbox uses. The SDK does not sync `schema.js` into
Neon: when a column or table is added, run the matching `ALTER TABLE ... ADD COLUMN IF NOT
EXISTS` / `CREATE TABLE IF NOT EXISTS` against Neon before deploying the code that uses it.
`GET /api/status` reports which database answered (`backend: "neon"`) and whether it is up.

## Operations

### Environment variables

| Variable | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | yes | Neon Postgres connection string. Its presence also turns on the production rules (sign-in only from `mochiro.xyz`) |
| `MOCHIRO_TREASURY` | yes for real use | The address that receives USDC for Gold packs and items. A testnet default is built in and logged as a warning when used; set your own before anything else |
| `ANALYTICS_ADMIN_KEY` | optional | Unlocks `/api/events/summary?key=…` and `/api/reports?key=…`. Unset, both routes do not exist |
| `GOOGLE_CLIENT_ID` | optional | Google sign-in (see below) |
| `WALLETCONNECT_PROJECT_ID` | optional | Mobile wallet pairing |
| `SURF_API_KEY` | optional | No longer needed for the Arc logo: the coin and billboards use `frontend/public/brand/arc-logo.png` (the official icon from arc.network). Replace that file with the Circle Brand Kit icon (light mark on a dark plate) to change it |
| `MOCHIRO_BADGE_CONTRACT`, `MOCHIRO_BADGE_KEY` | optional | NFT badge minting |

### Database migrations

`backend/db/migrations/*.sql` is the schema, in order. The runner applies each file once and
records it in `schema_migrations`:

```bash
cd backend
DATABASE_URL="postgres://…" node scripts/migrate.js
```

Run it **before** you deploy code that needs a new table or column. The backend also creates
the shop, social and safety tables the first time they are used, as a safety net; do not rely
on that for a database with many rows. New tables go in a new numbered file, and
`backend/db/ensure.js` gets the same statement (a test fails if the two drift apart).

### Releases and checks

Every push and pull request runs `docs/ci-workflows/ci.yml (copy into .github/workflows to enable)`: backend tests against a fresh
Postgres, the live-race referee tests, a type check and a production build. Turn on branch
protection for `main` (require the CI checks) in GitHub settings so a red build cannot ship.
`.github/workflows/uptime.yml` pings the site, `/api/status` and the leaderboard every 15
minutes; a failure emails the repository's watchers. `.github/workflows/audit.yml` lists
known vulnerabilities in dependencies every Monday.

To roll back, redeploy the previous deployment from the Vercel dashboard. Migrations only add
tables and columns, so the older code keeps working.

### Security headers

`vercel.json` enforces a small policy (`frame-ancestors 'none'`, no plugins, same-origin base
and forms) and sends the full Content-Security-Policy as **report-only**. The page reports
every violation a real visitor hits as a `client_error` event (`csp <directive> <host>`; see
`/api/events/summary`). After a week of traffic with no unexpected entries, copy the
report-only policy into `Content-Security-Policy` to enforce it.

### Runs held for review

A run that passes every check but scores more than **three times the best verified score** (and at
least 150,000) is saved and its Gold banked, but kept off the public board. The player sees a
"checked by hand" notice on the game-over screen and on the board. You decide, with the same
`ANALYTICS_ADMIN_KEY`:

```bash
curl -H "Authorization: Bearer $KEY" https://mochiro.xyz/api/review                 # the held runs, with the current top
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
     -d '{"id": 123, "action": "approve"}' https://mochiro.xyz/api/review           # or "reject"
```

Approve puts the run on the board; reject keeps it off for good. The factor lives in `REVIEW.overTop`
in `backend/routes/runner.js`: lower it towards 1.3 once the board has enough honest runs to
make the top a trustworthy yardstick.

### Known and accepted

- Scores are reported by the player's browser; the server checks they are plausible, caps
  daily Gold and XP, and the top runs can be checked against their ghost. It cannot replay a
  run. Treat the leaderboard as honest-effort, not as proof.
- `bun audit` still lists `minimatch` (lint tooling), `esbuild` (dev server) and `zod`
  (inside the wallet libraries); none ships to players through a code path we use.
