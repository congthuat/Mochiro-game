# The Mochiro arcade

Mochiro is a lobby of games, not one game. The lobby (`frontend/src/hub/`) lists them; a tap on a card opens that
game, and each game loads only when it is opened.

- **Routes:** hash routes, so no setting is needed on the web host: `#/` is the lobby, `#/runner` is Mochi Run,
  `#/speed` is Mochi Speed. Back works. An old invite link (`?invite=…`) still goes straight to Mochi Run.
- **Add a game:** one row in `hub/games.ts` (name keys, colours, icon, a lazy `load`), one id in `hub/router.ts`,
  one line in `App.tsx`'s loader map, and the `hub.<id>.name` / `.tag` strings. The lobby never imports a game.
- **Shared:** the account, the Gold balance, the wardrobe and the language. The lobby shows the balance Mochi Run last
  saw. Each game keeps its own scores and boards.
- **Back to the lobby:** Mochi Run has "Về sảnh game" in its More sheet; Mochi Speed has an arrow at top left.

## Mochi Speed (first slice)

Source: `frontend/src/games/speed/`. What is in it now:

- One track (Sakura Loop, about 1.5 km), six cars (you and five rivals), three laps, a countdown with a launch boost,
  places, a results screen, a best-lap record kept on the device.
- Arcade driving (`engine/car.ts`): the car speeds up by itself. Hold Drift while turning to slide; the sparks go
  blue, orange, purple and letting go pays a turbo of that tier. Drifting fills Nitro; Nitro right after a turbo is a
  double boost.
- Rival drivers (`engine/race.ts`): follow the road ahead, drift the sharp corners, use nitro on straights, brake for
  tight corners; a gentle catch-up (at most +6% / -3.5% speed) keeps the pack together.
- Controls: keyboard (arrows or A/D, Space drift, Shift nitro), touch pad, gamepad.
- Look: a camera that lags a drift and widens with speed, speed lines, sparks, engine sound made on the spot.
- The race steps at a fixed 60 per second and uses a seeded random generator, so a recorded set of inputs plays out the
  same way again. That is what the later "check a run on the server" step needs.

Not yet built: items, the Mochiro hero as the driver, ghost and server-checked boards, more tracks and cars, garage,
online races, rewards. See `arc-studio-plans/mochiro-arcade-hub-and-speed.md`.

Dev: `window.__speed` (dev server only) is the running game; `__speed.autopilot = true` lets a rival driver drive your
car, which is how the screenshots and the checks get a car that can drive.
