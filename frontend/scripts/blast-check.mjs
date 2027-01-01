// Kiểm thử logic Mochi Blast bằng Node: node frontend/scripts/blast-check.mjs
import { createGame, startRun, tick, applyUpgrade, UPGRADES, WAVES } from '../public/blast/engine.js';

let seed = 12345;
const rng = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const out = {};
const idle = { mx: 0, my: 0 };
function run(g, seconds, inputFn) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) tick(g, 1 / 60, inputFn ? inputFn(i) : idle);
}

// 1. bắt đầu: wave 1 spawn đủ 8 seeker theo nhịp
let g = createGame(rng); startRun(g);
out.phaseRun = g.phase === 'run' && g.wave === 1;
run(g, 6); out.spawnedWave1 = g.enemies.length + g.kills >= 8 || g.enemies.length === 8;

// 2. auto-aim bắn hạ robot, điểm tăng
g.player.hp = 99; g.player.maxHp = 99;
run(g, 40, i => ({ mx: Math.cos(i / 55), my: Math.sin(i / 55) }));
out.autoAimKills = g.kills > 0;
out.scoreUp = g.score > 0;

// 3. dash: hồi chiêu + bất tử ngắn
g = createGame(rng); startRun(g); run(g, 1);
tick(g, 1 / 60, { mx: 1, my: 0, dash: true });
out.dashWorks = g.player.dashT > 0 && g.player.dashCd > 0 && g.player.immune > 0;

// 4. cả 6 nâng cấp áp được và đổi chỉ số
g = createGame(rng); startRun(g);
const before = { ...g.player };
for (const u of UPGRADES) { g.phase = 'upgrade'; g.wave = 1; applyUpgrade(g, u.id); }
out.upgradesWork = g.player.spread === 1 && g.player.dmg > before.dmg &&
  g.player.fireRate < before.fireRate && g.player.maxHp === before.maxHp + 1 &&
  g.player.dashCool < before.dashCool && g.player.pierce === 1;

// 5. hết wave -> màn nâng cấp; wave 5 có boss
g = createGame(rng); startRun(g);
g.enemies = []; g.spawnQueue = [];
tick(g, 1 / 60, idle);
out.waveClearToUpgrade = g.phase === 'upgrade' && g.choices.length === 3;
out.bossInWave5 = WAVES[4].boss === 1;

// 6. boss bắn vòng đạn + phase 2
g = createGame(rng); startRun(g);
g.wave = 5; g.enemies = []; g.spawnQueue = ['boss']; g.spawnT = 0;
g.player.hp = 99; g.player.maxHp = 99;
run(g, 4);
const boss = g.enemies.find(e => e.type === 'boss');
out.bossSpawned = !!boss;
out.bossRingBullets = g.ebullets.length >= 8;
if (boss) { boss.hp = boss.maxHp * 0.4; run(g, 3); out.bossPhase2 = boss.phase2 === true; }

// 7. thua khi hết máu; thắng khi sạch wave 5
g = createGame(rng); startRun(g); run(g, 2);
g.player.hp = 1; g.player.immune = 0;
const foe = g.enemies[0];
if (foe) { foe.spawn = 0; foe.x = g.player.x; foe.y = g.player.y; }
run(g, 0.5);
out.gameOver = g.phase === 'over';
g = createGame(rng); startRun(g); g.wave = 5; g.enemies = []; g.spawnQueue = [];
tick(g, 1 / 60, idle);
out.win = g.phase === 'win';

// 8. mô phỏng bot chơi trọn ván (chạy vòng tròn + dash khi đông)
let wins = 0, runs = 6;
for (let r = 0; r < runs; r++) {
  seed = 9000 + r * 7717;
  const gg = createGame(rng); startRun(gg);
  let t = 0;
  while (t < 420 && gg.phase !== 'win' && gg.phase !== 'over') {
    if (gg.phase === 'upgrade') { applyUpgrade(gg, gg.choices[0].id); continue; }
    const p = gg.player;
    // né đạn địch gần nhất + giữ khoảng cách với robot gần nhất
    let mx = Math.cos(t * 0.55), my = Math.sin(t * 0.55);
    let nearest = null, nd = 1e9;
    for (const e of gg.enemies) { const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < nd) { nd = d; nearest = e; } }
    if (nearest && nd < 210) { mx = (p.x - nearest.x) / nd; my = (p.y - nearest.y) / nd; }
    tick(gg, 1 / 60, { mx, my, dash: nd < 110 && p.dashCd <= 0 });
    t += 1 / 60;
  }
  if (gg.phase === 'win') wins++;
  console.log(`  bot ván ${r + 1}: ${gg.phase} wave ${gg.wave} điểm ${gg.score} hạ ${gg.kills} hp ${gg.player.hp}/${gg.player.maxHp} t=${Math.round(t)}s`);
}
out.botWins = wins;

console.log(JSON.stringify(out, null, 2));
const pass = out.phaseRun && out.autoAimKills && out.scoreUp && out.dashWorks && out.upgradesWork &&
  out.waveClearToUpgrade && out.bossInWave5 && out.bossSpawned && out.bossRingBullets &&
  out.bossPhase2 && out.gameOver && out.win;
console.log(pass ? 'BLAST LOGIC PASS' : 'BLAST LOGIC FAIL');
process.exit(pass ? 0 : 1);
