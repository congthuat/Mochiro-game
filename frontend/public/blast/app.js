// Mochi Blast — vòng lặp, điều khiển, âm thanh, HUD.
import { WORLD, createGame, startRun, tick, applyUpgrade } from './engine.js';
import {
  PROPS, drawBackdrop, drawArena, drawProp, drawMochi, drawEnemy,
  drawBullet, drawEnemyBullet, drawStar, drawParticles, drawFloaters,
} from './art.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
const g = createGame();
const view = { w: 1280, h: 720, dpr: 1 };
const cam = { x: WORLD.w / 2, y: WORLD.h / 2, zoom: 1 };
let paused = false, muted = false, recoil = 0, muzzle = 0, bannerT = 0;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function resize() {
  view.dpr = Math.min(devicePixelRatio || 1, 2);
  view.w = innerWidth; view.h = innerHeight;
  canvas.width = view.w * view.dpr; canvas.height = view.h * view.dpr;
}
addEventListener('resize', resize); resize();
if ('ontouchstart' in window) document.body.classList.add('touch');

// ---------- âm thanh tổng hợp ----------
let AC = null;
function audio() {
  if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, dur, type = 'sine', vol = 0.16, slide = 0) {
  if (muted) return;
  try {
    const ac = audio(), o = ac.createOscillator(), gn = ac.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), ac.currentTime + dur);
    gn.gain.setValueAtTime(vol, ac.currentTime);
    gn.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    o.connect(gn).connect(ac.destination); o.start(); o.stop(ac.currentTime + dur);
  } catch { /* trình duyệt chặn audio trước tương tác */ }
}
function noise(dur, vol = 0.2, freq = 900) {
  if (muted) return;
  try {
    const ac = audio(), buf = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const gn = ac.createGain(); gn.gain.value = vol;
    src.connect(f).connect(gn).connect(ac.destination); src.start();
  } catch { /* bỏ qua */ }
}
const SFX = {
  shoot: () => tone(880 + Math.random() * 160, 0.09, 'square', 0.045, -520),
  eshoot: () => tone(300, 0.14, 'sawtooth', 0.035, -140),
  hit: () => noise(0.07, 0.1, 2400),
  kill: () => { noise(0.28, 0.22, 700); tone(190, 0.3, 'triangle', 0.16, -120); },
  hurt: () => { tone(150, 0.28, 'sawtooth', 0.2, -70); noise(0.18, 0.16, 500); },
  dash: () => noise(0.2, 0.13, 3200),
  star: () => { tone(1320, 0.12, 'sine', 0.12); setTimeout(() => tone(1760, 0.16, 'sine', 0.12), 70); },
  upgrade: () => [660, 880, 1320].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'triangle', 0.15), i * 95)),
  wave: () => [440, 587, 880].forEach((f, i) => setTimeout(() => tone(f, 0.26, 'triangle', 0.14), i * 110)),
  charge: () => tone(220, 0.3, 'sawtooth', 0.07, 480),
  bossshoot: () => tone(140, 0.4, 'sawtooth', 0.12, -60),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.16), i * 140)),
  over: () => [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.42, 'triangle', 0.15), i * 190)),
};

// ---------- điều khiển ----------
const keys = new Set();
const mouse = { x: 0, y: 0, down: false, seen: false };
let dashQueued = false;
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'Space') dashQueued = true;
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'Enter' && g.phase === 'menu') begin();
});
addEventListener('keyup', e => keys.delete(e.code));
canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.seen = true; });
canvas.addEventListener('mousedown', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.down = true; mouse.seen = true; });
addEventListener('mouseup', () => mouse.down = false);

// joystick cảm ứng: kéo ở nửa trái/dưới, nút LƯỚT riêng
let stick = null;
canvas.addEventListener('touchstart', e => {
  document.body.classList.add('touch');
  for (const t of e.changedTouches) {
    if (!stick) {
      stick = { id: t.identifier, ox: t.clientX, oy: t.clientY, dx: 0, dy: 0 };
      const el = $('stick');
      el.style.display = 'block';
      el.style.left = (t.clientX - 59) + 'px'; el.style.top = (t.clientY - 59) + 'px';
      $('stick-knob').style.transform = 'translate(-50%,-50%)';
    }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) if (stick && t.identifier === stick.id) {
    let dx = t.clientX - stick.ox, dy = t.clientY - stick.oy;
    const d = Math.hypot(dx, dy), max = 46;
    if (d > max) { dx *= max / d; dy *= max / d; }
    stick.dx = dx / max; stick.dy = dy / max;
    $('stick-knob').style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }
  e.preventDefault();
}, { passive: false });
const endTouch = e => {
  for (const t of e.changedTouches) if (stick && t.identifier === stick.id) {
    stick = null; $('stick').style.display = 'none';
  }
};
canvas.addEventListener('touchend', endTouch);
canvas.addEventListener('touchcancel', endTouch);
$('btn-dash').addEventListener('touchstart', e => { dashQueued = true; e.preventDefault(); }, { passive: false });
$('btn-dash').addEventListener('mousedown', () => dashQueued = true);

function screenToWorld(sx, sy) {
  return {
    x: cam.x + (sx - view.w / 2) / cam.zoom,
    y: cam.y + (sy - view.h / 2) / cam.zoom,
  };
}
function readInput() {
  let mx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let my = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  if (stick) { mx = stick.dx; my = stick.dy; }
  const input = { mx, my, dash: dashQueued };
  dashQueued = false;
  if (mouse.down && !document.body.classList.contains('touch')) {
    const w = screenToWorld(mouse.x, mouse.y);
    input.aimX = w.x; input.aimY = w.y; input.firing = true;
  }
  return input;
}

// ---------- HUD / màn hình ----------
function show(id) {
  for (const s of ['menu', 'upgrade', 'end', 'pause']) $(s).classList.toggle('hidden', s !== id);
  $('hud').classList.toggle('hidden', !(g.phase === 'run' || g.phase === 'upgrade'));
}
function banner(title, sub) {
  $('banner-title').textContent = title;
  $('banner-sub').textContent = sub;
  $('banner').classList.add('show');
  bannerT = 2.1;
}
const WAVE_SUB = ['', 'Robot truy đuổi đang tới', 'Cẩn thận đạn chùm của tháp pháo', 'Robot lao nhanh — lướt để né!',
  'Đội hình phối hợp, giữ vị trí!', '👑 VUA ROBOT XUẤT HIỆN'];
function refreshHud() {
  const p = g.player;
  let hearts = '';
  for (let i = 0; i < p.maxHp; i++) hearts += i < p.hp ? '❤️' : '<span class="off">❤️</span>';
  $('hearts').innerHTML = hearts;
  $('wave-label').textContent = `ĐỢT ${g.wave} / 5`;
  const left = g.enemies.length + g.spawnQueue.length;
  $('wave-left').textContent = g.wave === 5 && g.enemies.some(e => e.type === 'boss')
    ? '👑 Hạ Vua Robot!' : `Robot còn lại: ${left}`;
  const boss = g.enemies.find(e => e.type === 'boss');
  $('boss-bar-wrap').classList.toggle('hidden', !boss);
  if (boss) $('boss-bar').style.width = `${Math.max(0, boss.hp / boss.maxHp * 100)}%`;
  $('score').textContent = g.score.toLocaleString('vi-VN');
  $('stars').textContent = `★ ${g.stars} · Hạ ${g.kills}`;
  const fill = p.dashCd <= 0 ? 1 : 1 - p.dashCd / p.dashCool;
  $('dash-ring').style.setProperty('--fill', fill);
}
function showUpgrade() {
  $('upgrade-kicker').textContent = `Đã vượt đợt ${g.wave} · Điểm ${g.score.toLocaleString('vi-VN')}`;
  const wrap = $('cards'); wrap.innerHTML = '';
  for (const u of g.choices) {
    const lv = g.taken[u.id] || 0;
    const b = document.createElement('button');
    b.className = 'card';
    b.innerHTML = `<div class="icon">${u.icon}</div><h3>${u.name}</h3><p>${u.desc}</p>
      <div class="lv">${'●'.repeat(lv)}${'○'.repeat(u.max - lv)} CẤP ${lv + 1}</div>`;
    b.onclick = () => { applyUpgrade(g, u.id); show(null); };
    wrap.appendChild(b);
  }
  show('upgrade');
}
function fmtTime(s) { return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; }
function showEnd(win) {
  const best = Number(localStorage.getItem('mochi-blast-best') || 0);
  if (g.score > best) localStorage.setItem('mochi-blast-best', String(g.score));
  $('end-kicker').textContent = win ? 'Moon City được cứu!' : `Dừng ở đợt ${g.wave} / 5`;
  $('end-title').textContent = win ? '🏆 THẮNG RỒI!' : 'MOCHI GỤC NGÃ';
  $('end-sub').textContent = win
    ? 'Vua Robot đã bị hạ. Thành phố neon lại sáng đèn!'
    : 'Robot vẫn còn đông. Nâng cấp khôn hơn và thử lại nhé!';
  $('end-score').textContent = g.score.toLocaleString('vi-VN');
  $('end-kills').textContent = g.kills;
  $('end-stars').textContent = g.stars;
  $('end-time').textContent = fmtTime(g.time);
  show('end');
}
function begin() {
  audio();
  startRun(g);
  paused = false;
  show(null);
}
function togglePause() {
  if (g.phase !== 'run') return;
  paused = !paused;
  show(paused ? 'pause' : null);
}
$('btn-start').onclick = begin;
$('btn-again').onclick = begin;
$('btn-menu').onclick = () => { g.phase = 'menu'; show('menu'); bestLine(); };
$('btn-quit').onclick = () => { paused = false; g.phase = 'menu'; show('menu'); bestLine(); };
$('btn-resume').onclick = togglePause;
$('btn-pause').onclick = togglePause;
$('btn-sound').onclick = () => { muted = !muted; $('btn-sound').textContent = muted ? '🔇' : '🔊'; };
document.addEventListener('visibilitychange', () => {
  if (document.hidden && g.phase === 'run' && !paused) togglePause();
});
function bestLine() {
  const best = Number(localStorage.getItem('mochi-blast-best') || 0);
  $('best-line').textContent = best ? `🏆 Kỷ lục của bạn: ${best.toLocaleString('vi-VN')} điểm` : '';
}
bestLine();

// ---------- sự kiện game -> âm thanh / banner ----------
function drainEvents() {
  for (const ev of g.events) {
    if (ev.type === 'wave') { banner(ev.wave === 5 ? '👑 ĐỢT CUỐI' : `ĐỢT ${ev.wave}`, WAVE_SUB[ev.wave]); SFX.wave(); }
    else if (ev.type === 'shoot') { recoil = 1; muzzle = 0.05; SFX.shoot(); }
    else if (ev.type === 'eshoot') SFX.eshoot();
    else if (ev.type === 'hit') SFX.hit();
    else if (ev.type === 'kill') SFX.kill();
    else if (ev.type === 'hurt') { SFX.hurt(); $('hurt-vignette').style.opacity = 1; }
    else if (ev.type === 'dash') SFX.dash();
    else if (ev.type === 'star') SFX.star();
    else if (ev.type === 'charge') SFX.charge();
    else if (ev.type === 'bossshoot') SFX.bossshoot();
    else if (ev.type === 'upgrade') SFX.upgrade();
    else if (ev.type === 'waveclear') showUpgrade();
    else if (ev.type === 'win') { SFX.win(); setTimeout(() => showEnd(true), 900); }
    else if (ev.type === 'over') { SFX.over(); setTimeout(() => showEnd(false), 1100); }
  }
  g.events.length = 0;
}

// ---------- vẽ ----------
function draw(t) {
  const p = g.player;
  // camera bám người chơi, zoom theo màn hình
  const targetZoom = Math.min(view.w / 1180, view.h / 760) * (view.w < 640 ? 1.28 : 1);
  cam.zoom += (Math.max(0.52, Math.min(1.25, targetZoom)) - cam.zoom) * 0.08;
  const lookX = p.x + Math.cos(p.aim) * 46, lookY = p.y + Math.sin(p.aim) * 34;
  cam.x += (lookX - cam.x) * 0.07;
  cam.y += (lookY - cam.y) * 0.07;
  const halfW = view.w / 2 / cam.zoom, halfH = view.h / 2 / cam.zoom;
  cam.x = WORLD.w <= halfW * 2 ? WORLD.w / 2 : Math.max(halfW - 130, Math.min(WORLD.w - halfW + 130, cam.x));
  cam.y = WORLD.h <= halfH * 2 ? WORLD.h / 2 : Math.max(halfH - 110, Math.min(WORLD.h - halfH + 110, cam.y));

  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  drawBackdrop(ctx, cam, view, t);
  ctx.save();
  ctx.translate(view.w / 2, view.h / 2);
  ctx.scale(cam.zoom, cam.zoom);
  let shX = 0, shY = 0;
  if (g.shake > 0 && !reduced) { shX = (Math.random() - 0.5) * g.shake; shY = (Math.random() - 0.5) * g.shake; }
  ctx.translate(-cam.x + shX, -cam.y + shY);

  drawArena(ctx, t);
  // vẽ theo thứ tự y để có chiều sâu
  const drawables = [];
  for (const prop of PROPS) drawables.push({ y: prop.y, fn: () => drawProp(ctx, prop, t) });
  for (const s of g.pickups) drawables.push({ y: s.y - 6, fn: () => drawStar(ctx, s, t) });
  for (const e of g.enemies) drawables.push({ y: e.y, fn: () => drawEnemy(ctx, e, t) });
  if (!p.dead) drawables.push({ y: p.y, fn: () => drawMochi(ctx, p, t, { recoil, muzzle }) });
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.fn();
  for (const b of g.bullets) drawBullet(ctx, b, t);
  for (const b of g.ebullets) drawEnemyBullet(ctx, b, t);
  drawParticles(ctx, g.particles);
  drawFloaters(ctx, g.floaters);
  ctx.restore();

  // quầng sáng vignette dịu
  const vg = ctx.createRadialGradient(view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.42, view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(8,2,28,0.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, view.w, view.h);
}

// cảnh menu: Mochi đứng giữa arena, vài robot lượn vòng xa
function menuScene(t, dt) {
  const p = g.player;
  p.x = WORLD.w / 2 + (view.w > 760 ? 570 : 0); p.y = WORLD.h / 2 + (view.w > 760 ? 205 : 330);
  p.aim = Math.sin(t * 0.7) * 0.5 - Math.PI / 2 + 0.5;
  p.moving = 0.35; p.walkPhase += dt * 6;
  if (!g.enemies.length) {
    const types = ['seeker', 'sentry', 'rusher', 'seeker', 'sentry'];
    types.forEach((type, i) => g.enemies.push({
      id: 900 + i, type, x: 0, y: 0, vx: 0, vy: 0, r: 22, hp: 99, maxHp: 99,
      spawn: 0, flash: 0, t: i * 2, state: 'chase', face: 0, orbit: i / types.length * Math.PI * 2,
    }));
  }
  for (const e of g.enemies) {
    e.orbit += dt * 0.16;
    e.x = WORLD.w / 2 + Math.cos(e.orbit) * 430;
    e.y = WORLD.h / 2 + Math.sin(e.orbit) * 270;
    e.face = Math.atan2(p.y - e.y, p.x - e.x);
    e.t += dt;
  }
  cam.x += (WORLD.w / 2 - cam.x) * 0.05;
  cam.y += (WORLD.h / 2 + 40 - cam.y) * 0.05;
}

// ---------- vòng lặp fixed timestep ----------
const STEP = 1 / 60;
let last = null, lag = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const t = now / 1000;
  if (last === null) last = now;
  const dt = Math.min(0.15, (now - last) / 1000);
  last = now;
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('show'); }
  const hv = $('hurt-vignette');
  if (hv.style.opacity > 0) hv.style.opacity = Math.max(0, hv.style.opacity - dt * 1.8);
  recoil = Math.max(0, recoil - dt * 9);
  muzzle = Math.max(0, muzzle - dt);

  if (g.phase === 'menu') menuScene(t, dt);
  else if (!paused && !window.__shotFreeze && (g.phase === 'run' || g.phase === 'upgrade' || g.phase === 'over' || g.phase === 'win')) {
    lag += dt;
    let guard = 0;
    while (lag >= STEP && guard++ < 8) {
      tick(g, STEP, g.phase === 'run' ? readInput() : { mx: 0, my: 0 });
      lag -= STEP;
    }
    drainEvents();
    if (g.phase === 'run') refreshHud();
  }
  draw(t);
}
requestAnimationFrame(frame);

// ---------- chế độ chụp ảnh kiểm chứng (?shot=...) ----------
const shot = new URLSearchParams(location.search).get('shot');
if (shot && shot !== 'menu') {
  muted = true;
  begin();
  const p = g.player;
  if (shot === 'combat' || shot === 'mobile') {
    // dựng cảnh chiến đấu đông đúc quanh người chơi
    g.enemies.length = 0; g.spawnQueue.length = 0;
    const kinds = ['seeker', 'seeker', 'sentry', 'rusher', 'seeker', 'sentry', 'rusher'];
    kinds.forEach((type, i) => {
      const a = (i / kinds.length) * Math.PI * 2 + 0.4;
      g.enemies.push({
        id: 500 + i, type, x: p.x + Math.cos(a) * (300 + (i % 3) * 90), y: p.y + Math.sin(a) * (210 + (i % 2) * 80),
        vx: 0, vy: 0, r: type === 'sentry' ? 24 : 21, hp: 5, maxHp: 6, speed: 0, score: 100,
        spawn: 0, flash: i === 0 ? 0.09 : 0, t: i * 1.7, fireT: 99, state: i === 3 ? 'aim' : 'chase',
        stateT: 9, lockDx: -0.8, lockDy: 0.35, face: a + Math.PI,
      });
    });
    g.wave = 3; g.score = 2480; g.kills = 17; g.stars = 6;
    p.hp = 4; p.aim = -0.5;
    for (let i = 0; i < 5; i++) g.bullets.push({ x: p.x + 70 + i * 56, y: p.y - 36 - i * 30, vx: 800, vy: -430, life: 9, dmg: 1, pierce: 0, hitIds: new Set() });
    for (let i = 0; i < 4; i++) g.ebullets.push({ x: p.x - 260 + i * 70, y: p.y - 170 + i * 26, vx: 200, vy: 120, life: 9 });
    g.pickups.push({ x: p.x - 150, y: p.y + 120, vx: 0, vy: 0, t: 1, life: 9 }, { x: p.x + 210, y: p.y + 150, vx: 0, vy: 0, t: 2, life: 9 });
    banner('ĐỢT 3', WAVE_SUB[3]);
    refreshHud();
  } else if (shot === 'upgrade') {
    g.wave = 2; g.score = 3650; g.phase = 'upgrade';
    g.choices = [
      { id: 'spread', icon: '✷', name: 'Đạn chùm', desc: 'Bắn thêm hai tia đạn chéo.', max: 3 },
      { id: 'rapid', icon: '»', name: 'Liên thanh', desc: 'Giảm 22% khoảng cách giữa loạt bắn.', max: 4 },
      { id: 'heart', icon: '♥', name: 'Trái tim thép', desc: 'Thêm một tim tối đa, hồi đầy máu.', max: 3 },
    ];
    g.taken = { rapid: 1 };
    g.enemies.length = 0; g.spawnQueue.length = 0;
    showUpgrade(); refreshHud();
  } else if (shot === 'boss') {
    g.enemies.length = 0; g.spawnQueue.length = 0;
    g.wave = 5; g.score = 8920; g.kills = 41; g.stars = 13;
    p.y = WORLD.h / 2 + 215; p.hp = 3; p.aim = -1.05;
    g.enemies.push({
      id: 777, type: 'boss', x: WORLD.w / 2 + 60, y: WORLD.h / 2 - 55, vx: 0, vy: 0, r: 58,
      hp: 96, maxHp: 170, speed: 0, score: 3000, spawn: 0, flash: 0, t: 2, fireT: 99,
      state: 'chase', stateT: 0, phase2: true, face: Math.PI / 2,
    }, {
      id: 778, type: 'seeker', x: WORLD.w / 2 - 330, y: WORLD.h / 2 + 40, vx: 0, vy: 0, r: 21,
      hp: 3, maxHp: 3, speed: 0, score: 100, spawn: 0, flash: 0, t: 1, fireT: 9, state: 'chase', stateT: 0, face: 0.4,
    });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      g.ebullets.push({ x: WORLD.w / 2 + 60 + Math.cos(a) * 190, y: WORLD.h / 2 - 55 + Math.sin(a) * 190, vx: Math.cos(a) * 10, vy: Math.sin(a) * 10, life: 9 });
    }
    banner('👑 ĐỢT CUỐI', WAVE_SUB[5]);
    refreshHud();
  } else if (shot === 'over') {
    g.score = 5120; g.kills = 28; g.stars = 9; g.time = 214; g.wave = 4;
    g.enemies.length = 0; g.spawnQueue.length = 0; g.phase = 'over';
    showEnd(false);
  }
  // đóng băng mô phỏng để ảnh ổn định, vẫn vẽ mỗi khung
  g.phase = g.phase === 'upgrade' || g.phase === 'over' ? g.phase : 'run';
  window.__shotFreeze = true;
}
window.__blast = { g, begin, tick, applyUpgrade, ready: true };
