# The lobby (Mochiro)

`frontend/src/hub/`. The first screen is a place, not a list of links: your hero on a podium, one Play button, the games as
cards with their own art, what is on today, and five places in reach of the thumb. It was designed from how big mobile
games and browser portals build their home screens (Brawl Stars, Clash Royale, Poki, Yandex Games' public tests).

## Rules (keep them)

- **One main action per screen, in yellow.** Green is for buying or receiving, red for notifications, deep blue for ink and
  background. A colour never changes its job.
- **The lower half is for hands.** Name and Gold sit at the top to be read; every button is in the lower half or the bar at
  the bottom (one-handed use). Touch targets are 48 px or more, text 14 px or more.
- **No placeholders and no invented numbers.** A game that is not out is not listed. A figure on the lobby is read from the
  device or the server ("Your best", "Best lap", the board). No fake players online.
- **No blank screen while a game loads.** A game opens on a sheet (cover, what it is, its modes, a bar and a button that
  turns on when the game is ready) or, when you go straight in with the big Play button, on a loader that shows the game's
  own picture (`LaunchLoader`, the Suspense fallback).
- **Depth of one.** Wardrobe and Shop open on the screens Mochi Run already has, with one set of purchases; closing them
  returns to the lobby. Anything opened over the lobby closes on a tap outside it.

## Where things are

| | |
|---|---|
| `HubApp.tsx` | the Play page, and the frame for the Ranking and Me pages |
| `PlayerBar.tsx`, `Stage.tsx` | who you are; the hero on a podium (3D after the first paint, a soft portrait before it) |
| `GameCard.tsx`, `LaunchSheet.tsx`, `LaunchLoader.tsx` | the cards, the sheet a game opens on, the loader |
| `BottomNav.tsx` | Play, Wardrobe, Shop, Ranking, Me (bottom bar; a left rail from 900 px) |
| `pages/RankPage.tsx`, `pages/MePage.tsx` | the boards of both games; the profile |
| `games.ts` | the game list: one row and one lazy bundle per game |
| `router.ts` | `#/`, `#/rank`, `#/me`, `#/runner`, `#/speed`, and `#/runner/shop`, `#/runner/wardrobe` |
| `../player/usePlayer.ts` | the player's name, hero, worn costume and pieces, Gold (device first, the shop when signed in) |
| `public/hub/*.webp` | the games' key art, captured from the games |

## The key art

`scripts/make-covers.mjs` captures frames from the running games (Speed on the Neon track with its own screen furniture
hidden, Run with the hero in the costume of the session), `scripts/make-cover-webp.mjs` crops them square and writes the
`webp` files. They need `playwright-core`, a Chromium with WebGL, the dev server and (for Run) a signed-in session.

## Not built yet (phase 2 and 3 of the plan)

Daily gift, daily quests, streak, events with a countdown, a level shared between games (`/api/profile`), the lobby's own
friends list and sharing, the hover video previews, UI sounds. See `arc-studio-plans/mochiro-hub-redesign.md`.
