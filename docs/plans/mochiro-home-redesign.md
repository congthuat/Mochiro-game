## Implementation Plan: Mochiro Home Redesign (Arcade)

### Summary
Redo Mochiro's home screen and character select in a playful, colourful arcade style (Subway Surfers, Crossy Road): one large hero at the centre, one dominant PLAY button, fewer buttons through a bottom tab bar, equally good on phone and desktop. Game logic, backend and the secondary screens (shop, quests, wallet...) stay as they are.

Learned from Subway Surfers and Crossy Road (public Help Center and UI analyses): one primary action at the bottom, a bottom tab bar (Missions, Me, Shop, Events), the character as the star in the middle, compact currency on top, daily rewards as side icons rather than text blocks, everything else tucked into tabs and sheets.

Why the current home is not working: eight tiny heroes in one row, eleven stacked blocks in the right column, eight tool buttons, two banners, stats and quests all at once, so there is no focal point.

### Architecture
- Blockchain: unchanged. Arc Testnet + USDC. No new contract, no backend changes, wallet and USDC deposit untouched.
- Contract: none.
- Frontend (React, CSS, three.js):
  - Layout shared by all sizes:
    - Top bar: avatar and name, Gold balance (opens shop), settings and language.
    - Centre: ONE large hero on a podium; swipe, arrows or arrow keys switch hero. Name under the feet, ability card in large type, and a row of dots (small avatars of the 8 heroes) for quick pick.
    - Two icon rails: left = daily gift and today's quests (progress ring, red dot when a reward is waiting); right = live race, NFT badges, zone book (31/31 ring).
    - Bottom: very large PLAY button (green, thick outline, press effect); above it a 3-way difficulty selector (Easy, Normal, Hard) labelled with Score x and Gold x.
    - Bottom tab bar, 5 tabs: Shop, Quests (quests + achievements), Heroes (opens full picker), Ranks (leaderboard), More (wallet, invite, how to play, settings, install app).
    - Personal stats (best score, total Gold, runs, farthest) move into a Profile sheet opened from the avatar; home keeps a single "Best score" line.
  - Hero picker (bottom sheet): large card grid, full ability text, "In use" label, lock and price when a hero is locked.
  - Visual style: bright sky gradient with drifting clouds and sun rays; chunky "candy" buttons with 2 to 3px navy outlines and a thick bottom shadow; rounded font (Fredoka, bundled through npm, no network dependency); palette of sky blue, sun yellow, green (PLAY), pink, navy text; bounce on press; reduced-motion support.
  - 3D stage: add a "showcase" mode to CharacterStage (one big hero, slide transitions, idle breathing, tap to hop). Keep the 8-hero line-up mode so it can be restored.
  - Reuse RushToday, BankChip, ZoneBookEntry, AccountChip, MochiroLogo and every panel opened through onOpen(...); only add compact variants for the rail icons.
  - Keep logic: hero unlock, player name and name-taken check, invites, guests, PWA install, live race, difficulty, language.
- Wallet: unchanged (existing ConnectKit + SIWE).

### Files to Create/Modify
1. Mochiro-game/frontend/src/components/runner/RushScreens.tsx: rewrite RushMenu (same props) around the new layout.
2. Mochiro-game/frontend/src/components/runner/home/HomeTopBar.tsx (new): top bar.
3. Mochiro-game/frontend/src/components/runner/home/HeroShowcase.tsx (new): single-hero stage, swipe, arrows, quick-pick dots, ability card.
4. Mochiro-game/frontend/src/components/runner/home/HeroSheet.tsx (new): full hero picker.
5. Mochiro-game/frontend/src/components/runner/home/HomeRails.tsx (new): side icon rails (gift, quests, race, NFT, zone book).
6. Mochiro-game/frontend/src/components/runner/home/PlayDock.tsx (new): PLAY button, unlock button for locked heroes, difficulty selector.
7. Mochiro-game/frontend/src/components/runner/home/BottomTabs.tsx (new): 5-tab bar.
8. Mochiro-game/frontend/src/components/runner/home/MoreSheet.tsx and ProfileSheet.tsx (new): "More" and "Profile" (stats) sheets.
9. Mochiro-game/frontend/src/runner/home.css (new): all new styles, classes prefixed ar-home-.
10. Mochiro-game/frontend/src/runner/ui.css: once the new home works, remove the unused .ar-menu* rules.
11. Mochiro-game/frontend/src/runner/stage.ts: showcase mode (one hero, transitions, camera, breathing); keep exported constants that checks rely on.
12. Mochiro-game/frontend/src/components/runner/RushEconomy.tsx: compact variants of RushToday and BankChip for icons and rings.
13. Mochiro-game/frontend/src/components/runner/RushZoneBook.tsx: icon variant with progress ring.
14. Mochiro-game/frontend/src/lib/i18n.ts: new strings (tab names, More, Profile, button labels, empty states), Vietnamese and English.
15. Mochiro-game/frontend/package.json (and bun.lock): add the Fredoka font package.
16. Mochiro-game/frontend/src/main.tsx (or the existing entry): load the font and home.css.
17. Mochiro-game/frontend/src/apps/RushApp.tsx: only if needed (e.g. pass a prop to the tab bar). No game-flow change.

### Build Sequence
1. Design tokens and shell: font, palette, candy buttons, sky and clouds in home.css; try on an empty page.
2. 3D showcase: single-hero mode in stage.ts (switch by swipe, arrows, keys), check performance with 8 models loaded but one shown.
3. Main layout: assemble HomeTopBar, HeroShowcase, HomeRails, PlayDock, BottomTabs inside RushMenu, keeping props and the locked-hero unlock flow (unlock button replaces PLAY).
4. Sheets: HeroSheet (full picker), ProfileSheet (stats), MoreSheet (wallet, invite, how to play, settings, install).
5. Re-home every old button: wire each tab, rail icon and sheet to the existing onOpen(...) so no entry point is lost (shop, quests, achievements, wallet, invite, leaderboard, help, settings, badges, zone book, daily gift, race).
6. Edge cases: guests (name field and sign-in), taken name, invite banner, locked heroes, new players without stats, 8 heroes.
7. Juice: PLAY pulse, tap-to-hop on the hero, press bounce, reduced motion honoured.
8. Verify: screenshots with the headless browser at 360x740, 390x844, 768x1024, 1116x855, 1440x900 in Vietnamese and English; fix layout issues; typecheck and lint; play a few runs from the new menu.
9. Clean up: remove old menu CSS and dead code; update any check scripts.
10. Push to GitHub when approved.

### Done When
- [ ] Home has one dominant PLAY button, a 3-way difficulty selector, 5 bottom tabs and at most 4 side icons.
- [ ] One large hero in the centre, switchable by swipe, arrows, keys and the picker; ability text fully readable, never truncated.
- [ ] Every old feature is still reachable: shop, quests, achievements, wallet, invite, leaderboard, how to play, settings, NFT badges, zone book, daily gift, live race, profile and stats.
- [ ] Sign-in, name field, invite banner, hero unlock, difficulty and language switching behave as before.
- [ ] No horizontal scroll at 360px; touch targets at least 44px; text at least 12px; readable contrast.
- [ ] Home fits one screen at 390x844 and 1116x855 without scrolling.
- [ ] Looks good and consistent on phone and desktop, Vietnamese and English, with reduced-motion support.
- [ ] Typecheck and lint show no new errors; backend untouched.

## Ready to build?
