# The lobby (Mochiro)

`frontend/src/hub/`. Hub 2.0 (2026-12-28) is a dark arcade: a big hero for the game you are about to play (its own key
art, your best, one yellow Play button that opens the launch sheet), both games as tabs under it, and "today" (gift,
quests, deal, your next rival from the real board, top runners) in its own column. Five places stay in reach of the
thumb (floating dock; a left rail on desktop).

## Rules (keep them)

- **One main action per screen, in yellow.** Yellow is Play and Gold only; green is for buying or receiving, red for
  notifications, pink/cyan mark Run/Speed. A colour never changes its job.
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
| `Avatar.tsx` | who you are (initials in a coloured badge) |
| `premium/premium-hub.css` | the Hub 2.0 dark skin, including the hb- components re-skinned dark |
| `LaunchSheet.tsx`, `LaunchLoader.tsx` | the sheet a game opens on (mode picker), the loader |
| `BottomNav.tsx` | Play, Wardrobe, Shop, Ranking, Me (floating dock; a left rail from 1051 px) |
| `pages/RankPage.tsx`, `pages/MePage.tsx` | the boards of both games; the profile |
| `games.ts` | the game list: one row and one lazy bundle per game |
| `router.ts` | `#/`, `#/rank`, `#/me`, `#/runner`, `#/speed`, and `#/runner/shop`, `#/runner/wardrobe` |
| `../player/usePlayer.ts` | the player's name and Gold, from the device |
| `public/hub/*.webp` | the games' key art, captured from the games |

## The key art

`scripts/make-covers.mjs` captures frames from the running games (Speed on the Neon track with its own screen furniture
hidden, Run with the hero in the costume of the session), `scripts/make-cover-webp.mjs` crops them square and writes the
`webp` files. They need `playwright-core`, a Chromium with WebGL, the dev server and (for Run) a signed-in session.

## Phase 2: what is on today (built)

`player/useToday.ts` and `hub/Today.tsx`. It is the same economy and season that Mochi Run's own screens use, read and claimed
from the lobby; nothing here is a second copy.

- **Daily gift and its streak:** seven days, the day you are on highlighted. A green chip on the podium claims it in one tap;
  a red dot on the Play tab says something is waiting (a gift, a finished quest, last week's prize).
- **Three quests a day**, the same for everybody, now drawn from Mochi Run and Mochi Speed together ("Finish 3 races in
  Mochi Speed", "Win a race in Mochi Speed"). Progress bars, a claim button when one is done, the time until they change.
- **Level:** the season level and its bar sit under your name. Races add to it (15 XP, 30 for a win), and share the daily
  XP allowance of runs, so neither game is a faster way up.
- **On for a limited time:** only real timers: the weekly board's end (and last week's prize when there is one) and any
  limited costume that is on sale (Tet, Mid-Autumn).
- **Mochi Speed reporting:** `POST /api/speed/finish` (signed in) records a finished race for the quests and the XP. A race
  against the machine proves little, so 20 a day count. Table `speed_races` (migration 006).

The plan's `/api/profile` was not needed: the lobby reads the economy and progress the games already serve.

## Phase 3: friends, sharing, previews, sounds

- **Friends** (Rank, "Friends" tab). The code you share is your invite code, the one that already pays Gold when someone joins.
  Typing it, or opening your link (`https://mochiro.xyz/?ref=CODE#/friend/CODE`), makes you friends both ways. A link asks
  "Add <name> as a friend?" before it adds anyone. The list shows each friend's best Mochi Run score and their Mochi Speed
  times, ranked by the score. Only accounts that signed in can have friends (100 at most). `backend/routes/friends.js`,
  table `friends` (migration 007), `backend/lib/inviteCode.js` (the code and its decoding, shared with the economy route).
- **Sharing.** The friends tab sends your link through the phone's share sheet, or copies it. A finished Mochi Speed race
  has a Share button: a 1080x1350 card (the game's cover, your place or time, best lap, car, "Race me at mochiro.xyz") with
  Share picture / Save / Copy link. `games/speed/ui/shareCard.ts`, `ui/ShareSheet.tsx`.
- **Next rival.** The lowest real board score still above this device's best, with the gap; hidden when there is no best
  or nothing above it. Never invented.
- **Sounds.** Short notes made with Web Audio when they play (no files, no licence): tap, choose, open, claim, play, no. Off
  in Me, and off by default when the device asks for reduced motion. `hub/sfx.ts`.

## Not built yet

Online races, Mochi Speed rewards and paints for sale, a video preview for Mochi Run. See `arc-studio-plans/mochiro-hub-redesign.md`.
