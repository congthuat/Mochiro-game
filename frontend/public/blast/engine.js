// Mochi Blast — simulation thuần (không DOM), test được bằng Node.
// Arena Moon City: 5 wave, 3 loại robot + boss, 6 nâng cấp roguelite.
export const WORLD = { w: 1680, h: 1050 };
export const ENEMY = {
  seeker: { hp: 3, r: 21, speed: 118, score: 100, dmg: 1 },
  sentry: { hp: 6, r: 24, speed: 62, score: 180, dmg: 1 },
  rusher: { hp: 5, r: 22, speed: 96, score: 200, dmg: 1 },
  boss: { hp: 200, r: 58, speed: 54, score: 3000, dmg: 1 },
};
export const WAVES = [
  { seeker: 12 },
  { seeker: 9, sentry: 5 },
  { seeker: 9, rusher: 8 },
  { seeker: 10, sentry: 5, rusher: 5 },
  { boss: 1, seeker: 6, sentry: 3 },
];
export const UPGRADES = [
  { id: 'spread', icon: '✷', name: 'Đạn chùm', desc: 'Bắn thêm hai tia đạn chéo.', max: 3 },
  { id: 'rapid', icon: '»', name: 'Liên thanh', desc: 'Giảm 22% khoảng cách giữa loạt bắn.', max: 4 },
  { id: 'plasma', icon: '◆', name: 'Lõi Plasma', desc: 'Tăng 0,6 sát thương mỗi viên đạn.', max: 5 },
  { id: 'heart', icon: '♥', name: 'Trái tim thép', desc: 'Thêm một tim tối đa, hồi đầy máu.', max: 3 },
  { id: 'dash', icon: '➤', name: 'Động cơ phản lực', desc: 'Giảm 35% thời gian hồi lướt.', max: 3 },
  { id: 'pierce', icon: '➶', name: 'Đạn xuyên', desc: 'Đạn xuyên thêm một robot.', max: 3 },
];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
let uid = 1;

export function createGame(rng = Math.random) {
  const g = {
    phase: 'menu', time: 0, wave: 0, score: 0, kills: 0, stars: 0,
    player: null, enemies: [], bullets: [], ebullets: [], particles: [], floaters: [], pickups: [],
    events: [], spawnQueue: [], spawnT: 0, shake: 0, choices: [], taken: {},
    rng,
  };
  resetPlayer(g);
  return g;
}
function resetPlayer(g) {
  g.player = {
    x: WORLD.w / 2, y: WORLD.h / 2, vx: 0, vy: 0, r: 24, hp: 5, maxHp: 5,
    aim: -Math.PI / 2, moving: 0, walkPhase: 0, fireT: 0, fireRate: 0.165,
    dmg: 1, spread: 0, pierce: 0, dashCd: 0, dashCool: 2.4, dashT: 0,
    dashDx: 1, dashDy: 0, immune: 0, hurtT: 0, dead: false,
  };
}
export function startRun(g) {
  g.score = 0; g.kills = 0; g.stars = 0; g.taken = {}; g.time = 0;
  g.enemies = []; g.bullets = []; g.ebullets = []; g.particles = []; g.floaters = []; g.pickups = [];
  resetPlayer(g);
  startWave(g, 1);
}
export function startWave(g, n) {
  g.wave = n; g.phase = 'run'; g.ebullets = [];
  const comp = WAVES[n - 1];
  g.spawnQueue = [];
  for (const [type, count] of Object.entries(comp))
    for (let i = 0; i < count; i++) g.spawnQueue.push(type);
  // boss ra sau cùng, lính ra trước
  g.spawnQueue.sort((a, b) => (a === 'boss') - (b === 'boss'));
  g.spawnT = 0.4;
  g.events.push({ type: 'wave', wave: n });
}
function spawnEnemy(g, type) {
  const p = g.player, info = ENEMY[type];
  let x, y, tries = 0;
  do {
    const side = Math.floor(g.rng() * 4);
    if (side === 0) { x = 80 + g.rng() * (WORLD.w - 160); y = 70; }
    else if (side === 1) { x = 80 + g.rng() * (WORLD.w - 160); y = WORLD.h - 70; }
    else if (side === 2) { x = 70; y = 80 + g.rng() * (WORLD.h - 160); }
    else { x = WORLD.w - 70; y = 80 + g.rng() * (WORLD.h - 160); }
    tries++;
  } while (Math.hypot(x - p.x, y - p.y) < 340 && tries < 12);
  if (type === 'boss') { x = WORLD.w / 2; y = 150; }
  const e = {
    id: uid++, type, x, y, vx: 0, vy: 0, r: info.r, hp: info.hp, maxHp: info.hp,
    speed: info.speed * (0.92 + g.rng() * 0.16), score: info.score,
    spawn: 0.65, flash: 0, t: g.rng() * 10, fireT: 1.4 + g.rng(), state: 'chase', stateT: 0,
    lockDx: 0, lockDy: 0, phase2: false, orbitDir: g.rng() < 0.5 ? -1 : 1,
  };
  g.enemies.push(e);
  burst(g, x, y, type === 'boss' ? '#ff5470' : '#7dd7ff', type === 'boss' ? 46 : 16, 190);
  g.events.push({ type: 'spawn', enemy: e });
  return e;
}
export function burst(g, x, y, color, n, speed, life = 0.55, size = 4) {
  for (let i = 0; i < n; i++) {
    const a = g.rng() * Math.PI * 2, s = speed * (0.25 + g.rng() * 0.85);
    g.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life * (0.5 + g.rng()), maxLife: life, color, size: size * (0.5 + g.rng()) });
  }
}
function floater(g, x, y, text, color = '#ffe27a', big = false) {
  g.floaters.push({ x, y, text, color, life: 0.95, big });
}
export function nearestEnemy(g, from) {
  let best = null, bd = Infinity;
  for (const e of g.enemies) {
    if (e.spawn > 0 || e.hp <= 0) continue;
    const d = dist(e, from);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function hurtPlayer(g, dmg, sx, sy) {
  const p = g.player;
  if (p.immune > 0 || p.dead || g.phase !== 'run') return;
  p.hp -= dmg; p.hurtT = 0.45; p.immune = 0.9; g.shake = Math.max(g.shake, 11);
  const a = Math.atan2(p.y - sy, p.x - sx);
  p.vx += Math.cos(a) * 330; p.vy += Math.sin(a) * 330;
  burst(g, p.x, p.y, '#ff6b81', 18, 240);
  g.events.push({ type: 'hurt' });
  if (p.hp <= 0) {
    p.dead = true; g.phase = 'over';
    burst(g, p.x, p.y, '#ffffff', 60, 320, 0.9, 5);
    g.events.push({ type: 'over' });
  }
}
function killEnemy(g, e) {
  g.kills++; g.score += e.score;
  floater(g, e.x, e.y - e.r - 8, `+${e.score}`, e.type === 'boss' ? '#ffd166' : '#ffe27a', e.type === 'boss');
  const colors = { seeker: '#ff8fab', sentry: '#c39bff', rusher: '#ffb35c', boss: '#ff5470' };
  burst(g, e.x, e.y, colors[e.type], e.type === 'boss' ? 90 : 26, e.type === 'boss' ? 380 : 260, 0.8, 5);
  burst(g, e.x, e.y, '#ffffff', 8, 160, 0.35, 3);
  g.shake = Math.max(g.shake, e.type === 'boss' ? 16 : 4);
  if (e.type !== 'boss' && g.rng() < 0.34)
    g.pickups.push({ x: e.x, y: e.y, vx: (g.rng() - 0.5) * 90, vy: (g.rng() - 0.5) * 90, t: 0, life: 9 });
  g.events.push({ type: 'kill', enemy: e });
}
function rollChoices(g) {
  const pool = UPGRADES.filter(u => (g.taken[u.id] || 0) < u.max);
  const out = [];
  while (out.length < Math.min(3, pool.length)) {
    const u = pool[Math.floor(g.rng() * pool.length)];
    if (!out.includes(u)) out.push(u);
  }
  return out;
}
export function applyUpgrade(g, id) {
  const p = g.player;
  g.taken[id] = (g.taken[id] || 0) + 1;
  if (id === 'spread') p.spread++;
  else if (id === 'rapid') p.fireRate *= 0.78;
  else if (id === 'plasma') p.dmg += 0.6;
  else if (id === 'heart') { p.maxHp++; p.hp = p.maxHp; }
  else if (id === 'dash') p.dashCool *= 0.65;
  else if (id === 'pierce') p.pierce++;
  g.events.push({ type: 'upgrade', id });
  if (g.wave >= 5) { g.phase = 'win'; g.events.push({ type: 'win' }); }
  else startWave(g, g.wave + 1);
}
// input: {mx,my (chuẩn hoá -1..1), aimX,aimY|null (toạ độ thế giới khi ngắm tay), dash:bool}
export function tick(g, dt, input) {
  if (g.phase !== 'run') { updateFx(g, dt); return; }
  g.time += dt;
  const p = g.player;
  // ---- spawn theo nhịp ----
  if (g.spawnQueue.length) {
    g.spawnT -= dt;
    if (g.spawnT <= 0) { spawnEnemy(g, g.spawnQueue.shift()); g.spawnT = g.wave === 5 ? 0.9 : 0.55; }
  }
  // ---- di chuyển + dash ----
  let mx = input.mx || 0, my = input.my || 0;
  const ml = Math.hypot(mx, my);
  if (ml > 1) { mx /= ml; my /= ml; }
  p.moving = Math.min(1, ml);
  if (p.moving > 0.05) p.walkPhase += dt * 11 * p.moving;
  p.dashCd = Math.max(0, p.dashCd - dt);
  p.immune = Math.max(0, p.immune - dt);
  p.hurtT = Math.max(0, p.hurtT - dt);
  if (input.dash && p.dashCd <= 0 && p.dashT <= 0) {
    const a = p.moving > 0.1 ? Math.atan2(my, mx) : p.aim;
    p.dashDx = Math.cos(a); p.dashDy = Math.sin(a);
    p.dashT = 0.17; p.dashCd = p.dashCool; p.immune = Math.max(p.immune, 0.36);
    g.events.push({ type: 'dash' });
  }
  const SPEED = 272;
  if (p.dashT > 0) {
    p.dashT -= dt;
    p.vx = p.dashDx * 1020; p.vy = p.dashDy * 1020;
    g.particles.push({ x: p.x, y: p.y, vx: -p.dashDx * 40, vy: -p.dashDy * 40, life: 0.34, maxLife: 0.34, color: '#8ef6ff', size: 15, ghost: true });
    // dash xuyên gây sát thương, mỗi robot một lần mỗi lượt dash
    for (const e of g.enemies) {
      if (e.spawn <= 0 && e.hp > 0 && e.dashHit !== g.time && dist(e, p) < e.r + p.r + 6) {
        e.dashHit = g.time; damageEnemy(g, e, 2, p.x, p.y);
      }
    }
  } else {
    const accel = 1 - Math.exp(-dt * 11);
    p.vx += (mx * SPEED - p.vx) * accel;
    p.vy += (my * SPEED - p.vy) * accel;
  }
  p.x = clamp(p.x + p.vx * dt, 46, WORLD.w - 46);
  p.y = clamp(p.y + p.vy * dt, 46, WORLD.h - 46);
  // ---- ngắm + bắn ----
  let target = null;
  if (input.aimX != null) p.aim = Math.atan2(input.aimY - p.y, input.aimX - p.x);
  else { target = nearestEnemy(g, p); if (target) p.aim = Math.atan2(target.y - p.y, target.x - p.x); }
  p.fireT -= dt;
  const wantFire = input.aimX != null ? !!input.firing : !!target;
  if (wantFire && p.fireT <= 0 && p.dashT <= 0) {
    p.fireT = p.fireRate;
    const angles = [0];
    for (let i = 1; i <= p.spread; i++) { angles.push(0.16 * i, -0.16 * i); }
    for (const off of angles) {
      const a = p.aim + off;
      g.bullets.push({
        x: p.x + Math.cos(p.aim) * 34, y: p.y + Math.sin(p.aim) * 34,
        vx: Math.cos(a) * 920, vy: Math.sin(a) * 920, life: 0.85, dmg: p.dmg,
        pierce: p.pierce, hitIds: new Set(),
      });
    }
    g.events.push({ type: 'shoot' });
  }
  // ---- đạn người chơi ----
  for (const b of g.bullets) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    for (const e of g.enemies) {
      if (e.hp <= 0 || e.spawn > 0 || b.hitIds.has(e.id)) continue;
      if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + 7) {
        b.hitIds.add(e.id);
        damageEnemy(g, e, b.dmg, b.x - b.vx * 0.02, b.y - b.vy * 0.02);
        if (b.pierce > 0) b.pierce--; else { b.life = 0; break; }
      }
    }
  }
  g.bullets = g.bullets.filter(b => b.life > 0 && b.x > -40 && b.x < WORLD.w + 40 && b.y > -40 && b.y < WORLD.h + 40);
  // ---- kẻ địch ----
  for (const e of g.enemies) updateEnemy(g, e, dt);
  g.enemies = g.enemies.filter(e => e.hp > 0);
  // tách nhau nhẹ để không chồng hình
  for (let i = 0; i < g.enemies.length; i++) for (let j = i + 1; j < g.enemies.length; j++) {
    const a = g.enemies[i], b = g.enemies[j], d = dist(a, b), min = a.r + b.r - 6;
    if (d > 0.01 && d < min) {
      const push = (min - d) / 2, ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
    }
  }
  // ---- đạn địch ----
  for (const b of g.ebullets) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.life > 0 && Math.hypot(p.x - b.x, p.y - b.y) < p.r - 4) { b.life = 0; hurtPlayer(g, 1, b.x - b.vx * 0.05, b.y - b.vy * 0.05); }
  }
  g.ebullets = g.ebullets.filter(b => b.life > 0 && b.x > -60 && b.x < WORLD.w + 60 && b.y > -60 && b.y < WORLD.h + 60);
  // ---- sao nhặt ----
  for (const s of g.pickups) {
    s.t += dt; s.life -= dt;
    const d = dist(s, p);
    if (d < 170) { const a = Math.atan2(p.y - s.y, p.x - s.x), pull = 560 * (1 - d / 200); s.vx += Math.cos(a) * pull * dt * 4; s.vy += Math.sin(a) * pull * dt * 4; }
    s.vx *= 0.92; s.vy *= 0.92; s.x += s.vx * dt; s.y += s.vy * dt;
    if (d < p.r + 14) {
      s.life = 0; g.stars++; g.score += 50;
      floater(g, p.x, p.y - 44, '★ +50', '#ffe27a');
      burst(g, p.x, p.y, '#ffe27a', 10, 150, 0.4, 3);
      g.events.push({ type: 'star' });
    }
  }
  g.pickups = g.pickups.filter(s => s.life > 0);
  updateFx(g, dt);
  // ---- hết wave ----
  if (g.phase === 'run' && !g.spawnQueue.length && g.enemies.length === 0) {
    if (g.wave >= 5) { g.phase = 'win'; g.events.push({ type: 'win' }); }
    else { g.phase = 'upgrade'; g.choices = rollChoices(g); g.events.push({ type: 'waveclear', wave: g.wave }); }
  }
}
function damageEnemy(g, e, dmg, sx, sy) {
  if (e.hp <= 0) return;
  e.hp -= dmg; e.flash = 0.09;
  const a = Math.atan2(e.y - sy, e.x - sx), kb = e.type === 'boss' ? 14 : 130;
  e.vx += Math.cos(a) * kb; e.vy += Math.sin(a) * kb;
  burst(g, e.x, e.y, '#ffd166', 5, 190, 0.3, 3);
  floater(g, e.x + (g.rng() - 0.5) * 22, e.y - e.r - 4, String(Math.round(dmg * 10) / 10), '#ffffff');
  g.events.push({ type: 'hit', enemy: e });
  if (e.hp <= 0) killEnemy(g, e);
}
function enemyShoot(g, e, angle, speed = 330) {
  g.ebullets.push({ x: e.x + Math.cos(angle) * (e.r + 4), y: e.y + Math.sin(angle) * (e.r + 4), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 3.2 });
}
function updateEnemy(g, e, dt) {
  const p = g.player;
  e.t += dt; e.flash = Math.max(0, e.flash - dt);
  if (e.spawn > 0) { e.spawn -= dt; return; }
  const d = dist(e, p), toP = Math.atan2(p.y - e.y, p.x - e.x);
  let mvx = 0, mvy = 0;
  if (e.type === 'seeker') {
    const wob = Math.sin(e.t * 3.1 + e.id) * 0.35;
    mvx = Math.cos(toP + wob) * e.speed; mvy = Math.sin(toP + wob) * e.speed;
  } else if (e.type === 'sentry') {
    const want = d > 360 ? 1 : d < 270 ? -0.8 : 0;
    const strafe = Math.sin(e.t * 0.9 + e.id) * 0.55;
    mvx = (Math.cos(toP) * want + Math.cos(toP + Math.PI / 2) * strafe) * e.speed;
    mvy = (Math.sin(toP) * want + Math.sin(toP + Math.PI / 2) * strafe) * e.speed;
    e.fireT -= dt;
    if (e.fireT <= 0 && d < 620) {
      e.fireT = 2.15;
      for (const off of [-0.14, 0, 0.14]) enemyShoot(g, e, toP + off, 345);
      g.events.push({ type: 'eshoot', enemy: e });
    }
  } else if (e.type === 'rusher') {
    e.stateT -= dt;
    if (e.state === 'chase') {
      mvx = Math.cos(toP) * e.speed; mvy = Math.sin(toP) * e.speed;
      if (d < 390 && e.stateT <= 0) { e.state = 'aim'; e.stateT = 0.62; }
    } else if (e.state === 'aim') {
      e.lockDx = Math.cos(toP); e.lockDy = Math.sin(toP);
      mvx = -e.lockDx * 26; mvy = -e.lockDy * 26;
      if (e.stateT <= 0) { e.state = 'charge'; e.stateT = 0.52; g.events.push({ type: 'charge', enemy: e }); }
    } else if (e.state === 'charge') {
      mvx = e.lockDx * 640; mvy = e.lockDy * 640;
      g.particles.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.26, maxLife: 0.26, color: '#ffb35c', size: e.r * 0.8, ghost: true });
      if (e.stateT <= 0) { e.state = 'chase'; e.stateT = 1.15; }
    }
  } else if (e.type === 'boss') {
    e.phase2 = e.hp < e.maxHp / 2;
    const orbit = toP + Math.PI / 2 * e.orbitDir;
    const radial = d > 430 ? 0.85 : d < 320 ? -0.6 : 0;
    mvx = (Math.cos(orbit) * 0.8 + Math.cos(toP) * radial) * e.speed * (e.phase2 ? 1.3 : 1);
    mvy = (Math.sin(orbit) * 0.8 + Math.sin(toP) * radial) * e.speed * (e.phase2 ? 1.3 : 1);
    e.fireT -= dt;
    if (e.fireT <= 0) {
      e.fireT = e.phase2 ? 1.55 : 2.1;
      const n = e.phase2 ? 18 : 13, base = e.t * 1.7;
      for (let i = 0; i < n; i++) enemyShoot(g, e, base + (i / n) * Math.PI * 2, e.phase2 ? 265 : 232);
      for (const off of [-0.22, -0.11, 0, 0.11, 0.22]) enemyShoot(g, e, toP + off, 380);
      g.events.push({ type: 'bossshoot', enemy: e });
      if (g.enemies.length < 6 && g.rng() < 0.55) { spawnEnemy(g, 'seeker'); }
    }
  }
  const blend = 1 - Math.exp(-dt * (e.state === 'charge' ? 18 : 5));
  e.vx += (mvx - e.vx) * blend; e.vy += (mvy - e.vy) * blend;
  e.x = clamp(e.x + e.vx * dt, 40, WORLD.w - 40);
  e.y = clamp(e.y + e.vy * dt, 40, WORLD.h - 40);
  e.face = toP;
  if (d < e.r + p.r - 6) hurtPlayer(g, 1, e.x, e.y);
}
function updateFx(g, dt) {
  for (const pt of g.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vx *= 0.9; pt.vy *= 0.9; pt.life -= dt; }
  g.particles = g.particles.filter(pt => pt.life > 0);
  for (const f of g.floaters) { f.y -= 46 * dt; f.life -= dt; }
  g.floaters = g.floaters.filter(f => f.life > 0);
  g.shake = Math.max(0, g.shake - dt * 46);
}
