# CI workflows

The live copies are in `.github/workflows/`; these are kept in sync as the readable record.
Pushing changes under `.github/workflows` needs a token with the **Workflows: Read and write**
permission.

| File | What it does |
|---|---|
| `ci.yml` | on every push and pull request: backend tests against a fresh Postgres, live-race referee tests, lint, type check, speed engine checks, i18n check, production build |
| `uptime.yml` | every 15 minutes: pings the site, `/api/status` (database included) and the leaderboard; a failure emails the repository's watchers |
| `audit.yml` | every Monday: lists known vulnerabilities in the backend and frontend dependencies |

After `ci.yml` is on, turn on branch protection for `main` and require the `Backend tests` and
`Frontend types and build` checks.
