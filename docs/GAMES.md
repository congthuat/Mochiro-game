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

The lobby (first screen, bottom bar, game sheet) is described in `docs/HUB.md`.

## Mochi Speed

Source: `frontend/src/games/speed/`. What is in it now:

- **Two tracks:** Sakura Loop (day, cherry trees, about 1.5 km) and Arc City Neon (night, lit towers, neon kerbs, about
  1.5 km). Three laps, a countdown with a launch boost, places, a results screen, a best lap per track kept on the device.
- **Three modes:** Speed race (no items, skill only), Item race (gold boxes, one item in hand, six rivals) and Time trial
  (you alone; your best run is kept and shown next time as a see-through ghost car).
- **Arcade driving** (`engine/car.ts`): the car speeds up by itself. Hold Drift while turning to slide; the sparks go
  blue, orange, purple and letting go pays a turbo of that tier. Drifting fills Nitro; Nitro right after a turbo is a
  double boost. Boosts add to the top speed (they do not multiply).
- **Items** (`engine/items.ts`): Mochi Bomb, Soy Slick, Bubble Shield, Gas Surge, Banh Mi Rocket. The roll depends on
  your place (the pack behind gets the sharp tools, the leader gets the light ones). A rocket flies at the nearest car
  ahead, bends only a little and is announced on screen; a shield blocks one hit. Nothing homes in on the leader.
- **Rival drivers** (`engine/race.ts`): follow the road ahead, drift the sharp corners, use nitro on straights, use
  items when they would help; a gentle catch-up (at most +6% / -3.5% speed) keeps the pack together.
- **The cars are twenty-one** (vinish.dev, CC BY 4.0: the credit is in `frontend/public/speed/CREDITS.md` and at the foot of
  the Mochi Speed menu). Each has two sizes made by `frontend/scripts/supercars/make-supercars.mjs` from the full model (about
  130,000 triangles, 4 MB): a race size of about 21,000 triangles with the inside taken out (the wheels and the body are simplified by different
  amounts, so the wheels stay round), and a garage size of about 48,000 with the inside kept. Only the cars a race needs are loaded
  (yours and five different rivals each race), and a garage car's full size only when you stand beside it. Original designs, no
  maker's name or badge; the game names them in three classes: supercars (Hayate, Raijin, Kaminari, Kiriko, Mizuchi, Tsubame,
  Kurokage, Oni, Shirogane, Taifu, Honoo), sports (Akatsuki, Aomi, Gekko, Haruka, Ginga, Raiden), classic and hot hatch (Ronin,
  Kaen, Yamabiko, Tanuki).
- **How a car is dressed** (`engine/car-model.ts`): the models' materials have names (`Paint_Silver`, `Alloy`, `Glass`, `LED`), so
  dressing is finding them by name: the paint gets a clear coat and takes the colour you chose, the rims take the rim colour,
  glass becomes glass, the lamps glow (more on the night track, which also gives an underglow), and the paint, the alloy and the
  glass reflect a studio made once in code (`RoomEnvironment`, nothing to download; less of it on the night track; none on the
  "low" quality). Wheels spin at the speed of the car and the front ones steer. The garage is a studio (`engine/studio.ts`): the road and
  everything on it are put away, the car stands on a dark mirror floor under long soft-box lights (the paint reflects them) with a
  pool of light and a soft shadow, and nothing moves by itself. You move the camera: drag to walk round the car (it carries on a
  moment after you let go), wheel or pinch to come closer, double-tap to go back to the first view; a tall narrow screen gets a wider
  lens so the car fills it. The chosen car's numbers sit over the picture in dark glass, the choices in a dark sheet below.
- **Trackside props** (`engine/props.ts`): Kenney's Racing Kit (CC0): red and white jersey barriers along both edges, a
  gantry with the chequered banner over the start line, flags on both sides of the start straight, canopies, cones on the
  inside of the sharp corners and, on the Sakura track, tall cypresses among the cherry trees. They load in the
  background; until they are here (or if they fail) the track keeps its plain walls and arch.
- **Controls:** keyboard (arrows or A/D, Space drift, Shift nitro, E item), touch pad, gamepad.
- **Look:** a camera that lags a drift and widens with speed, speed lines, sparks, engine sound made on the spot.
- The race steps at a fixed 60 per second and uses a seeded random generator, so a recorded set of inputs plays out the
  same way again. That is what the later "check a run on the server" step needs.

- **Checked time trials and a board** (`engine/replay.ts`, `backend/lib/speedRuns.js`, `backend/routes/speed.js`): a time
  trial records its inputs (steering in hundredths plus four flags, run-length coded, a few KB). When you finish while
  signed in, the browser sends them with the time it got. The server plays the inputs again with the same engine and
  trusts only its own time; a claim that differs by more than 0.75 s (or 1.2%) is refused, a run that stops before the
  line is refused, and the same inputs on another track are not the same run. Your best checked run per track goes on the
  board (`speed_bests`); the menu shows the top ten and a stopwatch button on each row plays that driver's inputs
  locally and races you against it as the ghost.
  Chrome (the browser) and Bun (the server) are different JavaScript engines and agreed on a whole three-lap run, but
  `sin` and `exp` can differ in the last digit between engines, hence the tolerance rather than an exact match.
  The server uses a bundle of the engine: after changing anything in `frontend/src/games/speed/engine`, run
  `cd frontend && bun run build:speed-engine` and commit `backend/lib/speed-engine.js`. `backend/test/speed.test.js`
  fails when the bundle and the browser's engine stop agreeing.

- **Garage** (`engine/cars.ts`): twenty-one cars in three classes, each a different way to play and none better than another: the
  four numbers are chosen so that no car is at least as good as another at all four (a test checks it), and the autopilot's laps
  stay within about 3% of each other on the Sakura track and 1.5% on Neon. Ten paints and six rim colours. The server knows the
  same numbers, so a run is checked in the car it was driven in. The first five garage cars (Mochi, Daifuku, Ramune, Taiyaki, Dango)
  are gone from the garage but kept on the server, so the runs already on the board stay valid.

Not yet built: checked boards for the other modes, more tracks, online races, rewards and the shop/Gold link (paints and
looks for sale). See `arc-studio-plans/mochiro-arcade-hub-and-speed.md`.

Dev: `window.__speed` (dev server only) is the running game. `__speed.autopilot = true` lets a rival driver drive your
car and `__speed.timeScale = 5` runs the race faster than real time: that is how the screenshots and checks get a car
that can drive and a race that finishes.

## The barrier and the light under a car

- **The barrier is solid.** The car's body, not its middle, meets the barrier's face (a car turned across the road reaches farther
  sideways, so it meets the barrier sooner). It stops there and bounces: the speed into the wall comes back reversed, harder hits
  give back more, the scrape costs some of the rest, and the nose is knocked away from the wall. A hard hit forfeits the drift
  boost. The server runs the same code, so a run that touches the wall is checked the same way. (Runs saved before this change that
  touched a wall replay a little differently as a ghost.)
- **The light under a car** is a soft round pool, not a disc: a flat disc shows its corners as a polygon (it did, as a grey octagon
  on the Neon track).

## Car size, livery, finishes and Gold

- **Car size** (`SIZES` in `engine/cars.ts`): a car has a body width for the wall and a circle for other cars. Compact (Tanuki, Yamabiko),
  normal, and wide (Mizuchi, Taifu, Oni, Shirogane, Ginga, Kaen, Ronin). It is not a stat: a bigger car is not better, it only meets the
  barrier and its rivals a little sooner. The server bundle has the same numbers.
- **Livery** (`engine/livery.ts`): none, twin stripes or a centre stripe down the hood, roof and boot, in one of six colours, and a number
  from 1 to 99 in a roundel on each door. They are decals: a copy of the paint's own triangles inside a box, drawn a hair in front of the
  paint, so they follow the body. The choice is saved on the device with the garage (a livery is a look only: the server never sees it).
- **Finishes** (`backend/lib/paints.js`, `PREMIUM_PAINTS` in `engine/cars.ts`): eight special paints sold once and kept, for the ones
  that shine their own way: pearl white and midnight blue (uncommon, 4,000 Gold), candy red, matte black and matte sage (rare, 9,000 Gold or
  2 USDC), liquid chrome and gold leaf (epic, 4 USDC), sunset flip (legendary, 6 USDC, a colour that shifts with the light). They are bought
  in the garage (Gold) or the shop (USDC) with the same flow as costumes. The picked paint is a choice on the device.
- **Gold for a race** (`POST /api/speed/finish`): 150, 100, 70, 40, 20, 10 Gold for first to sixth, 20 for a time trial, at most 1,000 Gold a day
  (and the 20 races a day the XP already counts). Small on purpose: the races against the AI are the player's own word.
