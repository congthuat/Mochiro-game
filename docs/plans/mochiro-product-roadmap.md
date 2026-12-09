## Implementation Plan: Mochiro Product Roadmap (Shop, Seasons, Social, LiveOps)

### Summary
Turn Mochiro into a complete game in 4 phases: (1) a shop of functional items payable in Gold or USDC plus economy balancing, (2) seasons, hero levels and collections, (3) ghost races, gifting and weekly tournaments, (4) polish and live operations. Theme: Arc, Circle and crypto. Boost items can be bought with Gold or USDC but are disabled in live races, and the leaderboard is split. USDC prices run 1 to 5 USDC.

### Architecture
- Blockchain: Arc Testnet, testnet USDC. Gas is paid in USDC, finality is near-instant and payments are not reversible, which suits small purchases. No mainnet; going to mainnet needs separate legal and compliance review.
- Contract: none for phases 1 to 3. Reuse the existing top-up flow: the player sends USDC to the game's wallet, the server verifies the transaction and only then grants the item (the pattern of Circle's Arc Commerce sample). Phase 4, optional: an ERC-1155 contract for rare outfits that can be traded, next to the existing NFT badges.
- Backend (Express + Postgres): catalog in code; inventory and purchase-receipt tables with an idempotency key and a unique transaction hash; every purchase, consumption and reward is confirmed by the server, never trusted from the client; extend the anti-cheat in runner.js for in-run boosts and the split leaderboard.
- Frontend (React, three.js): rewrite the shop in the arcade style (tabs Featured, Boosts, Looks, Bundles, Gold); a pre-run loadout bar on the home screen (max 2 slots); 3D try-on on the podium; season sheet, gift sheet, ghost picker; in-run effects (trails, coin bursts, pets, obstacle warning signs).
- Wallet: unchanged (ConnectKit + SIWE, existing wallet panel). Add an "buy item with USDC" path that shares the verification step with the Gold top-up.
- Fairness and economy: boosts max 2 per run, off in live races; each run carries a boosted flag; leaderboard has "Pure skill" and "With boosts". Existing rate 1 USDC = 2,000 Gold; Jeremy's x2 Gold stays but the server caps Gold per run. Starting price proposal (tune after testing): Head Start 400 Gold, Score Doubler 600, Magnet Pack 500, Spare Shield 500, Revive Token 800, Double Gold for one run 700; outfits 6,000 to 10,000 Gold or 3 to 5 USDC; starter bundle 3 USDC; season pass 4 USDC or 8,000 Gold.

### Files to Create/Modify
Paths are relative to Mochiro-game/.

Backend
1. backend/lib/catalog.js (new): item catalog, Gold and USDC prices, kinds (boost, look, bundle, season pass).
2. backend/routes/shop.js (new): shop list, buy with Gold, buy with USDC (verify tx), inventory, equip.
3. backend/db/schema.js and backend/db/migrations/ (new): tables runner_inventory, runner_purchases, season_progress, hero_xp, community_goals, gifts, ghosts, tournaments, teams.
4. backend/server.js: mount the new routes.
5. backend/routes/economy.js: new price tables, Gold inflation guard, season rewards.
6. backend/routes/runner.js: accept boosts used in a run, check and consume inventory, boosted flag, two-scope leaderboard, store ghosts.
7. backend/routes/wallet.js: verification step for buying items with USDC (shared with top-up).
8. backend/routes/race.js: reject boosts in live races, ladder ranking.

Frontend
9. frontend/src/lib/runnerApi.ts and frontend/src/runner/types.ts: types and calls for shop, inventory, seasons, ghosts, gifts.
10. frontend/src/runner/config.ts: catalog mirror for display, item art.
11. frontend/src/runner/Runner.ts: apply boosts, trails, coin effects, pets, obstacle warning signs, ghost.
12. frontend/src/runner/stage.ts and frontend/src/runner/persona.ts: outfit try-on, data-driven outfit variants.
13. frontend/src/components/runner/RushEconomy.tsx: rewrite RushShop.
14. frontend/src/components/runner/home/LoadoutBar.tsx (new), PlayDock.tsx, HeroSheet.tsx: pre-run boost slots, Looks tab.
15. frontend/src/components/runner/home/SeasonSheet.tsx, GiftSheet.tsx, GhostPicker.tsx, CommunityBanner.tsx (new).
16. frontend/src/components/runner/RushScreens.tsx: two-scope leaderboard, results screen with season and hero XP.
17. frontend/src/components/runner/RushWallet.tsx: receipts with tx hash, network label, refund policy.
18. frontend/src/lib/i18n.ts, frontend/src/runner/home.css, frontend/src/runner/panels.css: strings (Vàng/Gold) and styling.
19. frontend/public/terms.html, frontend/public/privacy.html: purchase and refund terms.
20. frontend/scripts/: new checks for shop, economy and the two leaderboards.

### Build Sequence
Phase 1: Shop and economy
1. Design catalog, prices and tables (inventory, receipts); test on local Postgres.
2. Shop API: buy with Gold (debit and grant in one transaction, duplicate-safe).
3. Buy with USDC on Arc Testnet: verify the transaction, grant the item, receipt with tx hash.
4. Loadout bar on the home screen; server consumes boosts at run start; Runner.ts applies them.
5. Boosted flag, two-scope leaderboard, boosts off in live races.
6. Rewrite shop UI: Featured, Boosts, Looks, Bundles, Gold; 3D try-on; purchase sheet to choose Gold or USDC.
7. First outfits and effects with the Arc, Circle, crypto theme: Arc Builder, Circle Blue, USDC Green, Validator, Block Miner; block-chain trail; pets Mini Coin and Mochi Node.
8. Rebalance Gold sources and sinks; per-run Gold cap.

Phase 2: Retention
9. Season of 4 to 6 weeks: free and premium tracks, season missions, XP from runs.
10. Per-hero levels (own XP) unlocking secondary perks and outfits.
11. Collections with set rewards.
12. Community goal (all players fill a shared Gold target to unlock rewards), weekly challenges.

Phase 3: Social and competitive
13. Record good runs as ghosts; race against friends' or top-board ghosts.
14. Gifting by Gold or USDC with a note; inbox.
15. Weekly tournament with Gold, badge or NFT prizes (no cash); teams with a shared goal; ladder for live races.

Phase 4: Polish and live ops
16. Game feel: obstacle warning signs, near-miss effects, rising coin pitch, contextual haptics.
17. Accessibility: left-hand mode, colour-blind safe palette, haptics toggle.
18. Analytics (funnel to first run), A/B flags, crash reporting, performance budget for low-end phones.
19. Installable packaging (PWA), updated terms and refund policy, monthly content calendar.
20. Full verification: screenshots at all sizes and languages, test purchases with Gold and testnet USDC.

### Done When
- [ ] Boosts and looks can be bought with Gold and with testnet USDC; receipts show the tx hash; duplicate purchases are blocked.
- [ ] Boosts are capped at 2 per run, disabled in live races; the two leaderboards work.
- [ ] The server is the source of truth for inventory, Gold balance and the per-run Gold cap; Gold and items cannot be granted from the client.
- [ ] The shop shows clear Gold and USDC prices (1 to 5 USDC), the Arc Testnet label and the refund policy.
- [ ] Seasons, hero levels, collections and the community goal work and pay out.
- [ ] Ghost races, gifting and weekly tournaments work (prizes are not cash).
- [ ] The UI is consistent on phone and desktop, Vietnamese and English; no new typecheck or lint errors.
- [ ] Basic analytics exist and performance on low-end devices is checked.

## Ready to build?
