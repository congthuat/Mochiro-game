# Mochiro live operations

How to keep the game fresh without a code release for every change, and where each dial lives.

## Dials (all in code, one place each)

| What | Where | Notes |
| --- | --- | --- |
| Season length, first season date, pass price, XP per level | `backend/lib/seasons.js` | Seasons roll over on their own: season N+1 starts when N ends. |
| Season track rewards (free and pass) | `seasonReward` in `backend/lib/seasons.js` | Looks in the pass track must exist in `backend/lib/catalog.js`. |
| Hero mastery rewards | `HERO_GOLD`, `heroReward` | Level 10 also pays 5 revive tokens. |
| Collections | `COLLECTIONS` | Add a look to the catalog, then to a set. |
| Weekly community goal and reward | `COMMUNITY` | Resets every Monday 00:00 UTC. Tune the goal to the active player count. |
| Weekly team goal and reward | `TEAM_GOAL`, `TEAM_REWARD` in `backend/routes/teams.js` | |
| Shop prices (Gold and USDC) | `backend/lib/catalog.js` | USDC prices are 1 to 5; 1 USDC = 2,000 Gold in the top-up packs. |
| Gifts per day | `DAILY_LIMIT` in `backend/lib/gifts.js` | |
| Weekly leaderboard prizes | `seasonReward(rank)` in `backend/routes/economy.js` | Only runs without a shop boost count. |

Season names are shown from `season.name.1` to `season.name.4` in `frontend/src/lib/i18n.ts` and repeat every four seasons.

## Calendar (proposal)

| Season | Dates (UTC) | Theme | Ideas |
| --- | --- | --- | --- |
| 1 · Arc Genesis | 1 Dec 2026 to 12 Jan 2027 | Launch | Neon Circuit trail as the pass exclusive. |
| 2 · Stable Streak | 12 Jan to 23 Feb 2027 | Tết (6 Feb) | A red-and-gold trail and pet as the pass exclusives, a Tết hero outfit, a double-Gold weekend. |
| 3 · Chain Sprint | 23 Feb to 6 Apr 2027 | Speed | A time-attack weekend, a new zone, ghost tournament week. |
| 4 · Gold Rush | 6 Apr to 18 May 2027 | Collection | A new collection set, a bigger community goal. |

Every week: one community goal, one team goal, one pure-skill prize board. Every month: one limited look in the shop.

## Reading the numbers

Set `ANALYTICS_ADMIN_KEY` in the backend's environment, then open `/api/events/summary?key=<the key>`:
event counts for 1, 7 and 30 days, the session funnel (open, run, shop, purchase) and the top browser errors of the week.
Without the key the endpoint does not exist. Events are anonymous (a random id per browser session) and are deleted after 60 days.

## Release checklist

1. `bunx tsc --noEmit -p frontend` and a production build pass.
2. Play one run signed in: XP appears on the game-over screen, a reward claims once, the shop buys with Gold.
3. Buy one cheap item with test USDC on Arc Testnet and see it arrive.
4. Check the leaderboard in both modes ("Pure skill" and "All").
5. After deploy, open `/api/events/summary` and watch for a spike in `client_error`.
