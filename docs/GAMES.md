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
- **How a car is dressed** (`engine/car-model.ts`, `car-kit.ts`): the models share one colour map, so each model is read once: where its
  paint is, where its rims are, and which faces are lamps. A repaint maps the old strip's dark-to-light onto the chosen colour's
  dark-to-light (a gradient map), so a light or a dark paint keeps the model's shading and a lamp is never tinted; a little of the
  paint is lit from inside so a white car is still white on the night track. Lamps glow (more on the night track) and the night
  track also gives an underglow. Each garage car wears a small part that is its own (Mochi's rice-cake ears, Daifuku's dome,
  Ramune's marble, Taiyaki's fin and tail, Dango's skewer) and the open-wheel car has a plain helmet in its seat. The garage
  puts the car on a podium and keeps the chosen car's numbers over the picture.
- **The cars are real models:** Kenney's Car Kit (CC0, see `frontend/public/speed/CREDITS.md`): a sports sedan, a hatchback,
  an open-wheel racer, a closed-canopy racer and a luxury SUV for the player's garage, and police, taxi, sedan and the others for the rivals. Wheels
  spin and the front ones steer. The player's paint and rims are recoloured in the shader from a strip of the model's own
  colour map (`engine/car-model.ts`), so the shading of the model is kept. There is no driver figure in the cars.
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

- **Garage** (`engine/cars.ts`): five cars, each a different way to play and none better than another (Mochi: balanced;
  Daifuku: grip; Ramune: top speed; Taiyaki: launch; Dango: fast nitro fill), with their own models, ten paints and six rim colours, picked in the Garage (the camera walks round your car). Autopilot laps of the
  five cars stay within about 2.5% of each other on both tracks; the test asserts no car is stronger than another at
  everything. The server knows the same numbers, so a run is checked in the car it was driven in.

Not yet built: checked boards for the other modes, more tracks, online races, rewards and the shop/Gold link (paints and
looks for sale). See `arc-studio-plans/mochiro-arcade-hub-and-speed.md`.

Dev: `window.__speed` (dev server only) is the running game. `__speed.autopilot = true` lets a rival driver drive your
car and `__speed.timeScale = 5` runs the race faster than real time: that is how the screenshots and checks get a car
that can drive and a race that finishes.
