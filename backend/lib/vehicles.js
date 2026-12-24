// Special vehicles for Mochi Speed: formula, endurance, muscle, limousine,
// motorcycles, container semi, fire engine and double-decker bus. Bought once
// with Gold and kept. They trade handling character (grip, steering rate,
// size) against each other inside the same overall power envelope as the free
// cars — no vehicle is faster everywhere, so this is a collection, not a
// pay-to-win ladder. Gold only: a vehicle is earned by playing.
// The definitions live in frontend/src/games/speed/engine/cars.ts.

const VEHICLES = {
  car_senpu: { body: 'senpu', gold: 12000, usdc: null },
  car_ryusei: { body: 'ryusei', gold: 10000, usdc: null },
  car_musashi: { body: 'musashi', gold: 7000, usdc: null },
  car_ogosoka: { body: 'ogosoka', gold: 9000, usdc: null },
  car_kazemoto: { body: 'kazemoto', gold: 8000, usdc: null },
  car_tabibito: { body: 'tabibito', gold: 6500, usdc: null },
  car_daichi: { body: 'daichi', gold: 15000, usdc: null },
  car_mamoru: { body: 'mamoru', gold: 12000, usdc: null },
  car_akari: { body: 'akari', gold: 11000, usdc: null },
  car_fadil: { body: 'fadil', gold: 5000, usdc: null },
  car_luxa: { body: 'luxa', gold: 9000, usdc: null },
  car_luxsa: { body: 'luxsa', gold: 9500, usdc: null },
  car_vf3: { body: 'vf3', gold: 5500, usdc: null },
  car_vf3plus: { body: 'vf3plus', gold: 6500, usdc: null },
  car_vf9: { body: 'vf9', gold: 8500, usdc: null },
  car_vf9cabrio: { body: 'vf9cabrio', gold: 11000, usdc: null },
  car_vinbus: { body: 'vinbus', gold: 10000, usdc: null },
}

module.exports = { VEHICLES, VEHICLE_IDS: Object.keys(VEHICLES) }
