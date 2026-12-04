# CI workflows, ready to switch on

These three GitHub Actions files could not be pushed from the build environment: its access
token has no `workflow` permission, which GitHub requires for anything under `.github/workflows`.

To turn them on, either:

1. copy them yourself: `mkdir -p .github/workflows && cp docs/ci-workflows/*.yml .github/workflows/`
   then commit and push from a machine that is signed in as you; or
2. give the token the **Workflows: Read and write** permission and ask for them to be moved.

| File | What it does |
|---|---|
| `ci.yml` | on every push and pull request: backend tests against a fresh Postgres, live-race referee tests, type check, production build |
| `uptime.yml` | every 15 minutes: pings the site, `/api/status` (database included) and the leaderboard; a failure emails the repository's watchers |
| `audit.yml` | every Monday: lists known vulnerabilities in the backend and frontend dependencies |

After `ci.yml` is on, turn on branch protection for `main` and require the `Backend tests` and
`Frontend types and build` checks.
