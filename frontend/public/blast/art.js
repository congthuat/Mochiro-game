// Mochi Blast — vẽ Canvas 2D chi tiết: Moon City neon, Mochi, robot, VFX.
// Mọi hình đều vẽ tay bằng gradient/bóng/chi tiết, không khối hộp phẳng.
import { WORLD } from './engine.js';

const TAU = Math.PI * 2;
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function ellipse(ctx, x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, TAU); }
function seeded(n) { let s = n; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

// ---------- props cố định của arena (sinh một lần, có hạt giống) ----------
export const PROPS = (() => {
  const rnd = seeded(20261231);
  const props = [];
  const kinds = ['lantern', 'crate', 'holo', 'sakura', 'cone', 'barrel'];
  for (let i = 0; i < 46; i++) {
    const edge = rnd();
    let x, y;
    if (edge < 0.62) { // quanh viền arena
      const side = Math.floor(rnd() * 4);
      if (side === 0) { x = 60 + rnd() * (WORLD.w - 120); y = 52 + rnd() * 46; }
      else if (side === 1) { x = 60 + rnd() * (WORLD.w - 120); y = WORLD.h - 52 - rnd() * 46; }
      else if (side === 2) { x = 52 + rnd() * 46; y = 80 + rnd() * (WORLD.h - 160); }
      else { x = WORLD.w - 52 - rnd() * 46; y = 80 + rnd() * (WORLD.h - 160); }
    } else { x = 180 + rnd() * (WORLD.w - 360); y = 170 + rnd() * (WORLD.h - 340); }
    props.push({ kind: kinds[Math.floor(rnd() * kinds.length)], x, y, s: 0.8 + rnd() * 0.55, hue: rnd(), phase: rnd() * TAU });
  }
  return props;
})();

const BUILDINGS = (() => {
  const rnd = seeded(777);
  const out = [];
  for (let x = -80; x < WORLD.w + 160; x += 90 + rnd() * 130)
    out.push({ x, w: 80 + rnd() * 120, h: 130 + rnd() * 230, hue: rnd(), win: rnd() });
  return out;
})();

export function drawBackdrop(ctx, cam, view, t) {
  // bầu trời đêm gradient + trăng khổng lồ + sao
  const sky = ctx.createLinearGradient(0, 0, 0, view.h);
  sky.addColorStop(0, '#12082e'); sky.addColorStop(0.45, '#2b1055');
  sky.addColorStop(0.78, '#57206b'); sky.addColorStop(1, '#8a2f63');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, view.w, view.h);
  const mx = view.w * 0.8 - cam.x * 0.04, my = view.h * 0.2 - cam.y * 0.03, mr = Math.min(view.w, view.h) * 0.17;
  const glow = ctx.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 2.6);
  glow.addColorStop(0, 'rgba(255,214,235,0.5)'); glow.addColorStop(1, 'rgba(255,214,235,0)');
  ctx.fillStyle = glow; ctx.fillRect(mx - mr * 2.6, my - mr * 2.6, mr * 5.2, mr * 5.2);
  const moon = ctx.createRadialGradient(mx - mr * 0.35, my - mr * 0.35, mr * 0.2, mx, my, mr);
  moon.addColorStop(0, '#fff6fb'); moon.addColorStop(0.75, '#ffd9ec'); moon.addColorStop(1, '#f3a8cd');
  ctx.fillStyle = moon; ellipse(ctx, mx, my, mr, mr); ctx.fill();
  ctx.fillStyle = 'rgba(214,130,175,0.35)';
  for (const [dx, dy, r] of [[-0.3, 0.15, 0.16], [0.25, -0.3, 0.11], [0.42, 0.35, 0.13], [-0.05, 0.5, 0.09]]) {
    ellipse(ctx, mx + dx * mr, my + dy * mr, r * mr, r * mr * 0.85); ctx.fill();
  }
  const rnd = seeded(42);
  for (let i = 0; i < 130; i++) {
    const sx = (rnd() * (view.w + 200) - cam.x * 0.06) % (view.w + 200), sy = rnd() * view.h * 0.55;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + i));
    ctx.fillStyle = `rgba(255,255,255,${0.5 * tw})`;
    ellipse(ctx, sx < 0 ? sx + view.w + 200 : sx, sy, 1.4, 1.4); ctx.fill();
  }
  // dãy nhà neon hai lớp parallax
  for (const [par, alpha, base] of [[0.16, 0.5, 0.86], [0.3, 0.85, 1.0]]) {
    for (const b of BUILDINGS) {
      const bx = b.x - cam.x * par, by = view.h * base - cam.y * par * 0.4;
      if (bx + b.w < -40 || bx > view.w + 40) continue;
      const bh = b.h * (par === 0.16 ? 0.8 : 1.05);
      const g = ctx.createLinearGradient(bx, by - bh, bx, by);
      g.addColorStop(0, `rgba(38,20,74,${alpha})`); g.addColorStop(1, `rgba(16,8,38,${alpha})`);
      ctx.fillStyle = g; rr(ctx, bx, by - bh, b.w, bh, 7); ctx.fill();
      ctx.fillStyle = b.hue < 0.5 ? 'rgba(0,240,255,0.75)' : 'rgba(255,84,180,0.75)';
      ctx.fillRect(bx + 4, by - bh + 3, b.w - 8, 2.5);
      const wr = seeded(Math.floor(b.x * 7 + b.win * 999));
      for (let wy = by - bh + 16; wy < by - 14; wy += 21)
        for (let wx = bx + 10; wx < bx + b.w - 12; wx += 19) {
          if (wr() < 0.42) continue;
          ctx.fillStyle = wr() < 0.6 ? 'rgba(255,214,130,0.85)' : 'rgba(140,240,255,0.8)';
          rr(ctx, wx, wy, 9, 12, 2); ctx.fill();
        }
    }
  }
}

export function drawArena(ctx, t) {
  // sàn đấu trường: đá tím, lưới neon, vòng năng lượng trung tâm, vệt phản chiếu
  const floor = ctx.createRadialGradient(WORLD.w / 2, WORLD.h / 2, 120, WORLD.w / 2, WORLD.h / 2, WORLD.w * 0.62);
  floor.addColorStop(0, '#3a2566'); floor.addColorStop(0.55, '#2a1a52'); floor.addColorStop(1, '#1a1038');
  ctx.fillStyle = floor; rr(ctx, 0, 0, WORLD.w, WORLD.h, 46); ctx.fill();
  ctx.save(); rr(ctx, 0, 0, WORLD.w, WORLD.h, 46); ctx.clip();
  // phố chữ thập xuyên arena + vạch kẻ đường phát sáng
  for (const horiz of [true, false]) {
    const g2 = ctx.createLinearGradient(0, horiz ? WORLD.h/2-95 : 0, 0, horiz ? WORLD.h/2+95 : 0);
    g2.addColorStop(0, 'rgba(20,12,48,0)'); g2.addColorStop(0.5, 'rgba(16,10,42,0.55)'); g2.addColorStop(1, 'rgba(20,12,48,0)');
    ctx.fillStyle = g2;
    if (horiz) ctx.fillRect(0, WORLD.h/2-95, WORLD.w, 190); else ctx.fillRect(WORLD.w/2-95, 0, 190, WORLD.h);
  }
  ctx.fillStyle = 'rgba(255,214,130,0.5)';
  for (let x = 40; x < WORLD.w - 40; x += 92) rr(ctx, x, WORLD.h/2 - 3, 46, 6, 3), ctx.fill();
  for (let y = 40; y < WORLD.h - 40; y += 92) rr(ctx, WORLD.w/2 - 3, y, 6, 46, 3), ctx.fill();
  ctx.strokeStyle = 'rgba(0,240,255,0.16)'; ctx.lineWidth = 3;
  for (const off of [-88, 88]) {
    ctx.beginPath(); ctx.moveTo(0, WORLD.h/2 + off); ctx.lineTo(WORLD.w, WORLD.h/2 + off); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(WORLD.w/2 + off, 0); ctx.lineTo(WORLD.w/2 + off, WORLD.h); ctx.stroke();
  }
  // vũng nước phản chiếu trăng/neon
  const pud = seeded(5150);
  for (let i = 0; i < 14; i++) {
    const x = 120 + pud() * (WORLD.w - 240), y = 110 + pud() * (WORLD.h - 220), r = 42 + pud() * 74;
    const g3 = ctx.createRadialGradient(x, y, 0, x, y, r);
    g3.addColorStop(0, 'rgba(150,220,255,0.11)'); g3.addColorStop(0.7, 'rgba(110,140,255,0.05)'); g3.addColorStop(1, 'rgba(110,140,255,0)');
    ctx.fillStyle = g3; ellipse(ctx, x, y, r, r * 0.42); ctx.fill();
    ctx.strokeStyle = 'rgba(190,240,255,0.2)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.72, r * 0.3, 0, Math.PI * 1.08, Math.PI * 1.62); ctx.stroke();
  }
  // ô sàn
  ctx.strokeStyle = 'rgba(150,120,255,0.13)'; ctx.lineWidth = 2;
  for (let x = 0; x <= WORLD.w; x += 105) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD.h); ctx.stroke(); }
  for (let y = 0; y <= WORLD.h; y += 105) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD.w, y); ctx.stroke(); }
  // vệt sáng phản chiếu loang
  const rnd = seeded(99);
  for (let i = 0; i < 26; i++) {
    const x = rnd() * WORLD.w, y = rnd() * WORLD.h, r = 60 + rnd() * 170;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const c = rnd() < 0.5 ? '0,229,255' : '255,84,180';
    g.addColorStop(0, `rgba(${c},0.075)`); g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g; ellipse(ctx, x, y, r, r * 0.55); ctx.fill();
  }
  // vòng tròn năng lượng trung tâm, quay chậm
  ctx.save(); ctx.translate(WORLD.w / 2, WORLD.h / 2);
  for (const [r, w, col, dash] of [[300, 3, 'rgba(0,240,255,0.34)', [26, 18]], [252, 2, 'rgba(255,120,200,0.3)', [8, 14]], [150, 2.5, 'rgba(255,214,130,0.28)', [40, 22]]]) {
    ctx.save(); ctx.rotate(t * 0.05 * (r === 252 ? -1 : 1));
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash);
    ellipse(ctx, 0, 0, r, r * 0.78); ctx.stroke(); ctx.restore();
  }
  ctx.setLineDash([]);
  const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, 150);
  cg.addColorStop(0, 'rgba(140,220,255,0.13)'); cg.addColorStop(1, 'rgba(140,220,255,0)');
  ctx.fillStyle = cg; ellipse(ctx, 0, 0, 150, 117); ctx.fill();
  ctx.restore();
  // cánh hoa sakura bay
  const pr = seeded(1234);
  for (let i = 0; i < 42; i++) {
    const px = (pr() * WORLD.w + t * (14 + pr() * 22)) % WORLD.w;
    const py = (pr() * WORLD.h + Math.sin(t * 0.9 + i * 1.7) * 26 + t * 7) % WORLD.h;
    ctx.save(); ctx.translate(px, py); ctx.rotate(t * 1.3 + i);
    ctx.fillStyle = 'rgba(255,183,213,0.55)';
    ellipse(ctx, 0, 0, 6, 3.4); ctx.fill(); ctx.restore();
  }
  ctx.restore();
  // viền neon arena
  ctx.strokeStyle = 'rgba(0,240,255,0.85)'; ctx.lineWidth = 4;
  ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 22;
  rr(ctx, 3, 3, WORLD.w - 6, WORLD.h - 6, 44); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,84,180,0.55)'; ctx.lineWidth = 2;
  rr(ctx, 14, 14, WORLD.w - 28, WORLD.h - 28, 38); ctx.stroke();
  // cổng torii neon ở mép trên — điểm nhấn Moon City
  ctx.save(); ctx.translate(WORLD.w / 2, 6);
  ctx.shadowColor = '#ff5470'; ctx.shadowBlur = 18;
  const torii = ctx.createLinearGradient(0, -6, 0, 96);
  torii.addColorStop(0, '#ff7a8a'); torii.addColorStop(1, '#c9184a');
  ctx.fillStyle = torii;
  ctx.beginPath();
  ctx.moveTo(-150, 4); ctx.quadraticCurveTo(0, -14, 150, 4); ctx.lineTo(142, 22);
  ctx.quadraticCurveTo(0, 6, -142, 22); ctx.closePath(); ctx.fill();
  rr(ctx, -118, 34, 236, 13, 6); ctx.fill();
  rr(ctx, -104, 10, 17, 92, 7); ctx.fill();
  rr(ctx, 87, 10, 17, 92, 7); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffd166'; ellipse(ctx, 0, 40, 9, 9); ctx.fill();
  ctx.fillStyle = '#7a1030'; ctx.font = '800 11px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('月', 0, 44);
  ctx.restore();
}

export function drawProp(ctx, p, t) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.scale(p.s, p.s);
  ctx.fillStyle = 'rgba(0,0,0,0.34)'; ellipse(ctx, 0, 10, 26, 8); ctx.fill();
  if (p.kind === 'lantern') {
    ctx.strokeStyle = '#241243'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(0, -42); ctx.stroke();
    const flick = 0.85 + 0.15 * Math.sin(t * 5 + p.phase);
    const g = ctx.createRadialGradient(0, -56, 2, 0, -56, 44);
    g.addColorStop(0, `rgba(255,190,90,${0.55 * flick})`); g.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = g; ellipse(ctx, 0, -56, 44, 44); ctx.fill();
    const body = ctx.createLinearGradient(0, -76, 0, -36);
    body.addColorStop(0, '#ff9d5c'); body.addColorStop(0.5, '#ff6b4a'); body.addColorStop(1, '#e63e4e');
    ctx.fillStyle = body; ellipse(ctx, 0, -56, 17, 21); ctx.fill();
    ctx.strokeStyle = 'rgba(120,20,30,0.55)'; ctx.lineWidth = 1.6;
    for (const dx of [-11, -5.5, 0, 5.5, 11]) { ctx.beginPath(); ctx.ellipse(0, -56, Math.abs(dx) + 2, 21, 0, -1.2, 1.2); ctx.stroke(); }
    ctx.fillStyle = '#ffd166'; rr(ctx, -8, -80, 16, 6, 3); ctx.fill(); rr(ctx, -8, -38, 16, 6, 3); ctx.fill();
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(0, -32); ctx.lineTo(0, -18); ctx.stroke();
  } else if (p.kind === 'crate') {
    const g = ctx.createLinearGradient(0, -34, 0, 12);
    g.addColorStop(0, '#4b3a7d'); g.addColorStop(1, '#2c1f52');
    ctx.fillStyle = g; rr(ctx, -26, -26, 52, 38, 8); ctx.fill();
    const top = ctx.createLinearGradient(0, -42, 0, -24);
    top.addColorStop(0, '#7a63c4'); top.addColorStop(1, '#54409c');
    ctx.fillStyle = top;
    ctx.beginPath(); ctx.moveTo(-26, -26); ctx.lineTo(-16, -42); ctx.lineTo(36, -42); ctx.lineTo(26, -26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3a2a6e';
    ctx.beginPath(); ctx.moveTo(26, -26); ctx.lineTo(36, -42); ctx.lineTo(36, -4); ctx.lineTo(26, 12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,240,255,0.5)'; ctx.lineWidth = 2.4; rr(ctx, -26, -26, 52, 38, 8); ctx.stroke();
    ctx.strokeStyle = 'rgba(190,170,255,0.4)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-26, -10); ctx.lineTo(26, -10); ctx.stroke();
    ctx.strokeStyle = 'rgba(160,140,230,0.55)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-23, -23); ctx.lineTo(23, 9); ctx.moveTo(23, -23); ctx.lineTo(-23, 9); ctx.stroke();
    ctx.fillStyle = '#ffd166'; ellipse(ctx, 0, -10, 5.5, 5.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ellipse(ctx, -1.6, -11.6, 1.8, 1.8); ctx.fill();
  } else if (p.kind === 'holo') {
    const bob = Math.sin(t * 2 + p.phase) * 4;
    ctx.fillStyle = '#241243'; rr(ctx, -6, -8, 12, 20, 4); ctx.fill();
    const g = ctx.createLinearGradient(0, -78 + bob, 0, -18 + bob);
    g.addColorStop(0, 'rgba(0,240,255,0.34)'); g.addColorStop(1, 'rgba(255,84,180,0.3)');
    ctx.fillStyle = g; rr(ctx, -34, -80 + bob, 68, 56, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(140,250,255,0.9)'; ctx.lineWidth = 2.2; rr(ctx, -34, -80 + bob, 68, 56, 10); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.font = '800 17px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(p.hue < 0.5 ? '月' : 'MOON', 0, -48 + bob);
    ctx.font = '700 10px system-ui'; ctx.fillStyle = 'rgba(190,245,255,0.9)';
    ctx.fillText('CITY', 0, -32 + bob);
  } else if (p.kind === 'sakura') {
    ctx.strokeStyle = '#3a2140'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 12); ctx.quadraticCurveTo(-4, -26, -14, -46); ctx.stroke();
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-6, -30); ctx.quadraticCurveTo(8, -44, 18, -54); ctx.stroke();
    const rnd = seeded(Math.floor(p.x));
    for (let i = 0; i < 12; i++) {
      const a = rnd() * TAU, d = rnd() * 30;
      ctx.fillStyle = 'rgba(199,62,126,0.55)';
      ellipse(ctx, Math.cos(a) * d, -52 + Math.sin(a) * d * 0.6, 15 + rnd() * 10, 12 + rnd() * 8); ctx.fill();
    }
    for (let i = 0; i < 26; i++) {
      const a = rnd() * TAU, d = rnd() * 34;
      const cx = Math.cos(a) * d, cy = -62 + Math.sin(a) * d * 0.62, r = 11 + rnd() * 13;
      const g = ctx.createRadialGradient(cx - 4, cy - 5, 2, cx, cy, r);
      g.addColorStop(0, '#ffd3e8'); g.addColorStop(1, '#f27bb1');
      ctx.fillStyle = g; ellipse(ctx, cx, cy, r, r * 0.85); ctx.fill();
    }
  } else if (p.kind === 'barrel') {
    const g = ctx.createLinearGradient(-18, 0, 18, 0);
    g.addColorStop(0, '#173a5e'); g.addColorStop(0.45, '#2e7fb8'); g.addColorStop(1, '#12304e');
    ctx.fillStyle = g; rr(ctx, -18, -38, 36, 50, 9); ctx.fill();
    ctx.fillStyle = '#8ef6ff'; ellipse(ctx, 0, -38, 18, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(255,209,102,0.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-18, -16); ctx.lineTo(18, -16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(18, 0); ctx.stroke();
  } else { // cone giao thông neon
    const g = ctx.createLinearGradient(0, -36, 0, 10);
    g.addColorStop(0, '#ffb35c'); g.addColorStop(1, '#f26430');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, -38); ctx.quadraticCurveTo(13, -6, 17, 8); ctx.lineTo(-17, 8); ctx.quadraticCurveTo(-13, -6, 0, -38); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath(); ctx.moveTo(-9.5, -12); ctx.lineTo(9.5, -12); ctx.lineTo(12, -1); ctx.lineTo(-12, -1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8a3b1d'; rr(ctx, -21, 8, 42, 7, 3); ctx.fill();
  }
  ctx.restore();
}

function shadow(ctx, x, y, rx, ry, a = 0.36) {
  ctx.fillStyle = `rgba(5,0,20,${a})`; ellipse(ctx, x, y, rx, ry); ctx.fill();
}

// ---------- MOCHI ----------
export function drawMochi(ctx, p, t, opts = {}) {
  const squash = 1 + Math.sin(p.walkPhase * 2) * 0.045 * p.moving;
  const bob = Math.abs(Math.sin(p.walkPhase)) * 4 * p.moving + Math.sin(t * 2.2) * 1.6;
  const hurt = p.hurtT > 0 && Math.floor(t * 18) % 2 === 0;
  ctx.save(); ctx.translate(p.x, p.y);
  shadow(ctx, 0, 26, 27, 9);
  if (p.immune > 0 && p.dashT <= 0) {
    ctx.strokeStyle = `rgba(142,246,255,${0.35 + 0.3 * Math.sin(t * 10)})`; ctx.lineWidth = 2.5;
    ellipse(ctx, 0, -6, 40, 40); ctx.stroke();
  }
  const flip = Math.cos(p.aim) < 0 ? -1 : 1;
  ctx.scale(flip, 1);
  ctx.translate(0, -bob);
  ctx.scale(2 - squash > 1.06 ? 1.03 : 1 / squash, squash);
  // chân nhỏ bước đi
  const step = Math.sin(p.walkPhase) * 9 * p.moving;
  ctx.fillStyle = '#e8b4c8';
  ellipse(ctx, -11 + step, 24, 9, 6); ctx.fill();
  ellipse(ctx, 11 - step, 24, 9, 6); ctx.fill();
  // khăn choàng đỏ bay sau lưng
  const wave = Math.sin(t * 6) * 5 - p.moving * 12;
  const scarf = ctx.createLinearGradient(-14, -8, -58, 16);
  scarf.addColorStop(0, '#ff5470'); scarf.addColorStop(1, '#c9184a');
  ctx.fillStyle = scarf;
  ctx.beginPath();
  ctx.moveTo(-12, -14);
  ctx.quadraticCurveTo(-42, -10 + wave, -60, 2 + wave);
  ctx.quadraticCurveTo(-44, 8 + wave, -58, 18 + wave * 0.7);
  ctx.quadraticCurveTo(-34, 16, -14, 6);
  ctx.closePath(); ctx.fill();
  // thân mochi: trắng hồng, bóng đổ khối
  const body = ctx.createRadialGradient(-11, -26, 6, 0, -4, 40);
  body.addColorStop(0, hurt ? '#ffd9de' : '#ffffff');
  body.addColorStop(0.62, hurt ? '#ffb3c1' : '#ffeef4');
  body.addColorStop(1, hurt ? '#ff8fab' : '#f6c6d8');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-27, 22);
  ctx.bezierCurveTo(-34, 2, -30, -28, -12, -36);
  ctx.bezierCurveTo(2, -42, 22, -38, 28, -22);
  ctx.bezierCurveTo(34, -4, 31, 14, 24, 22);
  ctx.quadraticCurveTo(0, 30, -27, 22);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(199,120,155,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  // má hồng + mặt
  ctx.fillStyle = 'rgba(255,120,160,0.55)';
  ellipse(ctx, 15, -6, 8, 5); ctx.fill(); ellipse(ctx, -19, -6, 7, 4.6); ctx.fill();
  ctx.fillStyle = '#33222e';
  ellipse(ctx, 9, -14, 3.6, 5); ctx.fill(); ellipse(ctx, -11, -14, 3.6, 5); ctx.fill();
  ctx.fillStyle = '#fff';
  ellipse(ctx, 10.2, -16, 1.3, 1.8); ctx.fill(); ellipse(ctx, -9.8, -16, 1.3, 1.8); ctx.fill();
  ctx.strokeStyle = '#8a4a63'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-1, -8, 5, 0.25, Math.PI - 0.55); ctx.stroke();
  // lá xanh trên đầu
  ctx.save(); ctx.translate(-2, -40); ctx.rotate(Math.sin(t * 3) * 0.08);
  for (const [rot, len] of [[-0.55, 21], [0.35, 24]]) {
    ctx.save(); ctx.rotate(rot);
    const leaf = ctx.createLinearGradient(0, 0, 0, -len);
    leaf.addColorStop(0, '#2f9e5f'); leaf.addColorStop(1, '#7be495');
    ctx.fillStyle = leaf;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(9, -len * 0.55, 1, -len);
    ctx.quadraticCurveTo(-8, -len * 0.5, 0, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(20,90,50,0.6)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0.5, -len + 3); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  // tai nghe công nghệ
  ctx.strokeStyle = '#2b2d5c'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(-1, -16, 29, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  for (const sx of [-29, 27]) {
    const cup = ctx.createLinearGradient(sx - 6, 0, sx + 6, 0);
    cup.addColorStop(0, '#3a3f7d'); cup.addColorStop(1, '#1d1f45');
    ctx.fillStyle = cup; rr(ctx, sx - 6, -24, 12, 19, 6); ctx.fill();
    ctx.fillStyle = '#00e5ff'; ellipse(ctx, sx, -14.5, 3, 5); ctx.fill();
  }
  // vòng khăn cổ
  ctx.fillStyle = '#e63e5e'; ellipse(ctx, -1, 14, 21, 6); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)'; ellipse(ctx, -6, 12, 11, 2.6); ctx.fill();
  ctx.restore();

  // súng plasma theo hướng ngắm (vẽ ngoài flip để đúng góc)
  ctx.save(); ctx.translate(p.x, p.y - bob); ctx.rotate(p.aim);
  const recoil = opts.recoil || 0;
  ctx.translate(-recoil * 5, 6);
  // tay cầm súng
  ctx.fillStyle = '#ffeef4'; ellipse(ctx, 14, 3, 8.5, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(199,120,155,0.5)'; ctx.lineWidth = 1.6; ellipse(ctx, 14, 3, 8.5, 7); ctx.stroke();
  const gun = ctx.createLinearGradient(0, -9, 0, 9);
  gun.addColorStop(0, '#565d9e'); gun.addColorStop(0.5, '#2e3266'); gun.addColorStop(1, '#191c40');
  ctx.fillStyle = gun;
  rr(ctx, 8, -7, 34, 13, 6); ctx.fill();           // thân súng
  rr(ctx, 36, -4.5, 15, 8, 4); ctx.fill();          // nòng
  ctx.fillStyle = '#23264f'; rr(ctx, 13, 5, 9, 13, 4); ctx.fill(); // báng cầm
  ctx.fillStyle = '#ff5470'; rr(ctx, 24, -11, 12, 5, 2.5); ctx.fill(); // ống ngắm
  // lõi năng lượng phát sáng
  const pulse = 0.75 + 0.25 * Math.sin(t * 9);
  ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 13 * pulse;
  ctx.fillStyle = '#8ef6ff'; ellipse(ctx, 25, 0, 7.5, 4.2); ctx.fill();
  ctx.fillStyle = '#ffffff'; ellipse(ctx, 25, 0, 3.4, 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffd166'; rr(ctx, 47, -3, 5, 5.5, 2); ctx.fill();
  if (opts.muzzle > 0) {
    ctx.save(); ctx.translate(56, 0);
    const mg = ctx.createRadialGradient(0, 0, 0, 0, 0, 26);
    mg.addColorStop(0, 'rgba(255,255,255,0.95)'); mg.addColorStop(0.35, 'rgba(142,246,255,0.8)'); mg.addColorStop(1, 'rgba(0,229,255,0)');
    ctx.fillStyle = mg; ellipse(ctx, 6, 0, 26, 13); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU, r = i % 2 ? 6 : 19;
      const px = Math.cos(a) * r + 6, py = Math.sin(a) * r * 0.62;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// ---------- ROBOT ----------
function hpBar(ctx, e, w) {
  if (e.hp >= e.maxHp) return;
  const y = -e.r - 26;
  ctx.fillStyle = 'rgba(10,4,30,0.72)'; rr(ctx, -w / 2, y, w, 7, 3.5); ctx.fill();
  const frac = Math.max(0, e.hp / e.maxHp);
  const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  g.addColorStop(0, '#ff5470'); g.addColorStop(1, '#ffb35c');
  ctx.fillStyle = g; rr(ctx, -w / 2 + 1.5, y + 1.5, (w - 3) * frac, 4, 2); ctx.fill();
}
function spawnPortal(ctx, e, t) {
  const k = 1 - e.spawn / 0.65;
  ctx.save(); ctx.translate(e.x, e.y);
  ctx.strokeStyle = `rgba(0,240,255,${0.9 - k * 0.4})`; ctx.lineWidth = 3;
  ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 16;
  ellipse(ctx, 0, 14, e.r * (0.5 + k * 0.9), e.r * 0.34 * (0.5 + k * 0.9)); ctx.stroke();
  ctx.shadowBlur = 0;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + t * 4;
    ctx.fillStyle = 'rgba(142,246,255,0.9)';
    ellipse(ctx, Math.cos(a) * e.r * 0.9, 12 - k * 34 + Math.sin(a) * 7, 2.6, 2.6); ctx.fill();
  }
  ctx.restore();
}
export function drawEnemy(ctx, e, t) {
  if (e.spawn > 0) { spawnPortal(ctx, e, t); if (e.spawn > 0.42) return; }
  const alpha = e.spawn > 0 ? 1 - e.spawn / 0.42 : 1;
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(e.x, e.y);
  const flash = e.flash > 0;
  const face = e.face ?? 0, flip = Math.cos(face) < 0 ? -1 : 1;
  if (e.type === 'seeker') {
    shadow(ctx, 0, 20, 24, 8);
    // 6 chân nhện máy bước
    ctx.strokeStyle = '#4a1f3d'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
      const lift = Math.sin(t * 13 + i * 2.1 + (s > 0 ? 0 : Math.PI)) * 5;
      ctx.beginPath();
      ctx.moveTo(s * 12, 2 + i * 5);
      ctx.quadraticCurveTo(s * 30, -6 + i * 7 + lift, s * 34, 14 + i * 4 - lift * 0.4);
      ctx.stroke();
    }
    ctx.scale(flip, 1);
    const body = ctx.createRadialGradient(-8, -18, 4, 0, -2, 30);
    body.addColorStop(0, flash ? '#ffffff' : '#ff9db4');
    body.addColorStop(0.55, flash ? '#ffd9e2' : '#e63e6e');
    body.addColorStop(1, flash ? '#ffb3c6' : '#9d1b4b');
    ctx.fillStyle = body; ellipse(ctx, 0, -4, 25, 21); ctx.fill();
    ctx.strokeStyle = 'rgba(90,10,45,0.65)'; ctx.lineWidth = 2.4; ellipse(ctx, 0, -4, 25, 21); ctx.stroke();
    // giáp lưng + gai
    ctx.fillStyle = flash ? '#fff' : '#6d1238';
    for (const dx of [-14, -4, 6]) {
      ctx.beginPath(); ctx.moveTo(dx - 5, -20); ctx.lineTo(dx + 1, -33); ctx.lineTo(dx + 7, -19); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,190,210,0.5)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -4, 17, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
    // mắt đỏ lớn + miệng răng cưa
    ctx.shadowColor = '#ff2040'; ctx.shadowBlur = 14;
    ctx.fillStyle = '#ff3355'; ellipse(ctx, 11, -10, 8, 8); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff'; ellipse(ctx, 13.5, -13, 2.6, 2.6); ctx.fill();
    ctx.fillStyle = '#2b0a1c'; ellipse(ctx, 12, -9.5, 3, 3.6); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (let i = 0; i < 5; i++) { const tx = 2 + i * 5; ctx.moveTo(tx, 6); ctx.lineTo(tx + 2.5, 12); ctx.lineTo(tx + 5, 6); }
    ctx.closePath(); ctx.fill();
    hpBar(ctx, e, 46);
  } else if (e.type === 'sentry') {
    shadow(ctx, 0, 24, 27, 9);
    const hover = Math.sin(t * 2.6 + e.id) * 3.5;
    ctx.translate(0, hover);
    // chân đế lơ lửng + vòng phản lực
    ctx.strokeStyle = 'rgba(160,120,255,0.65)'; ctx.lineWidth = 3;
    ellipse(ctx, 0, 26 - hover, 20 + Math.sin(t * 7 + e.id) * 3, 6.5); ctx.stroke();
    const base = ctx.createLinearGradient(0, 6, 0, 24);
    base.addColorStop(0, flash ? '#fff' : '#5b439e'); base.addColorStop(1, flash ? '#e6dcff' : '#2e1f5c');
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.moveTo(-17, 8); ctx.lineTo(17, 8); ctx.lineTo(11, 23); ctx.lineTo(-11, 23); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#00e5ff'; ellipse(ctx, 0, 17, 6, 3); ctx.fill();
    ctx.scale(flip, 1);
    // thân tháp pháo
    const body = ctx.createRadialGradient(-9, -24, 5, 0, -8, 34);
    body.addColorStop(0, flash ? '#ffffff' : '#d9c8ff');
    body.addColorStop(0.55, flash ? '#efe7ff' : '#8b5cf6');
    body.addColorStop(1, flash ? '#d9c8ff' : '#5b21b6');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-24, 10); ctx.bezierCurveTo(-27, -14, -16, -32, 0, -34);
    ctx.bezierCurveTo(17, -33, 26, -16, 24, 10);
    ctx.quadraticCurveTo(0, 17, -24, 10); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(46,16,101,0.7)'; ctx.lineWidth = 2.4; ctx.stroke();
    // ăng-ten + đèn cảnh báo
    ctx.strokeStyle = '#3b2570'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(-4, -33); ctx.quadraticCurveTo(-8, -46, -14, -50); ctx.stroke();
    const blink = Math.sin(t * 6 + e.id) > 0;
    ctx.shadowColor = '#ff5470'; ctx.shadowBlur = blink ? 14 : 0;
    ctx.fillStyle = blink ? '#ff5470' : '#8a2440'; ellipse(ctx, -15, -51, 4.6, 4.6); ctx.fill();
    ctx.shadowBlur = 0;
    // mắt ống kính
    ctx.fillStyle = '#1c1038'; ellipse(ctx, 8, -16, 11, 11); ctx.fill();
    ctx.strokeStyle = '#c4b5fd'; ctx.lineWidth = 2.6; ellipse(ctx, 8, -16, 11, 11); ctx.stroke();
    ctx.shadowColor = '#b388ff'; ctx.shadowBlur = 12;
    ctx.fillStyle = '#c39bff'; ellipse(ctx, 8, -16, 5.5, 5.5); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff'; ellipse(ctx, 10, -18.5, 1.9, 1.9); ctx.fill();
    // hai nòng pháo hai bên
    for (const dy of [-4, 6]) {
      const bg = ctx.createLinearGradient(0, dy - 5, 0, dy + 5);
      bg.addColorStop(0, '#6d5aa8'); bg.addColorStop(1, '#33245e');
      ctx.fillStyle = bg; rr(ctx, 16, dy - 4.5, 24, 9, 4.5); ctx.fill();
      ctx.fillStyle = '#170d33'; ellipse(ctx, 40, dy, 3.4, 4.2); ctx.fill();
      ctx.fillStyle = '#ff8fab'; ellipse(ctx, 39, dy, 1.7, 2.2); ctx.fill();
    }
    ctx.save(); ctx.scale(flip, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = '800 10px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('S-9', -11 * flip, 4); ctx.restore();
    hpBar(ctx, e, 52);
  } else if (e.type === 'rusher') {
    // cảnh báo hướng lao
    if (e.state === 'aim') {
      ctx.save(); ctx.rotate(Math.atan2(e.lockDy, e.lockDx));
      const pulse = 0.35 + 0.3 * Math.sin(t * 22);
      const g = ctx.createLinearGradient(30, 0, 330, 0);
      g.addColorStop(0, `rgba(255,84,84,${pulse})`); g.addColorStop(1, 'rgba(255,84,84,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(28, -17); ctx.lineTo(330, -30); ctx.lineTo(330, 30); ctx.lineTo(28, 17); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    shadow(ctx, 0, 21, 25, 8);
    const shakeX = e.state === 'aim' ? Math.sin(t * 55) * 2.2 : 0;
    ctx.translate(shakeX, Math.sin(t * 8 + e.id) * 1.6);
    ctx.rotate(face);
    // lửa phản lực sau lưng khi lao
    if (e.state === 'charge') {
      const fg = ctx.createLinearGradient(-20, 0, -86, 0);
      fg.addColorStop(0, 'rgba(255,230,160,0.95)'); fg.addColorStop(0.4, 'rgba(255,140,60,0.8)'); fg.addColorStop(1, 'rgba(255,80,60,0)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.moveTo(-18, -11); ctx.quadraticCurveTo(-60, -6 + Math.sin(t * 40) * 4, -88, 0);
      ctx.quadraticCurveTo(-60, 7, -18, 11); ctx.closePath(); ctx.fill();
    }
    // thân mũi tên cơ khí
    const body = ctx.createLinearGradient(0, -24, 0, 24);
    body.addColorStop(0, flash ? '#ffffff' : '#ffd9a0');
    body.addColorStop(0.5, flash ? '#ffeeda' : '#f59e42');
    body.addColorStop(1, flash ? '#ffd9a0' : '#b45309');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.quadraticCurveTo(16, -20, -8, -21);
    ctx.lineTo(-24, -30); ctx.lineTo(-17, -9);
    ctx.quadraticCurveTo(-24, 0, -17, 9);
    ctx.lineTo(-24, 30); ctx.lineTo(-8, 21);
    ctx.quadraticCurveTo(16, 20, 34, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,53,15,0.75)'; ctx.lineWidth = 2.4; ctx.stroke();
    // khoang lái kính + mắt
    const canopy = ctx.createRadialGradient(12, -7, 2, 10, 0, 17);
    canopy.addColorStop(0, '#bdf3ff'); canopy.addColorStop(1, '#1d6fb8');
    ctx.fillStyle = canopy; ellipse(ctx, 10, 0, 15, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(12,50,90,0.8)'; ctx.lineWidth = 2.2; ellipse(ctx, 10, 0, 15, 11); ctx.stroke();
    ctx.shadowColor = '#ff2040'; ctx.shadowBlur = 10;
    ctx.fillStyle = '#ff3355'; ellipse(ctx, 15, 0, 4.4, 4.4); ctx.fill();
    ctx.shadowBlur = 0;
    // sừng thép + vạch cảnh báo
    ctx.fillStyle = flash ? '#fff' : '#7c2d12';
    ctx.beginPath(); ctx.moveTo(24, -13); ctx.lineTo(42, -19); ctx.lineTo(28, -5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(24, 13); ctx.lineTo(42, 19); ctx.lineTo(28, 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(60,25,5,0.75)';
    for (const dx of [-14, -6]) { ctx.save(); ctx.translate(dx, 0); ctx.rotate(0.5); ctx.fillRect(-2.4, -14, 4.8, 28); ctx.restore(); }
    ctx.rotate(-face);
    hpBar(ctx, e, 50);
  } else if (e.type === 'boss') {
    shadow(ctx, 0, 58, 62, 17, 0.42);
    const hover = Math.sin(t * 1.8) * 5;
    ctx.translate(0, hover);
    ctx.scale(flip, 1);
    // hai tay máy khổng lồ
    for (const s of [-1, 1]) {
      const swing = Math.sin(t * 2.2 + (s > 0 ? 0 : Math.PI)) * 9;
      ctx.save(); ctx.translate(s * 66, -14); ctx.rotate(s * 0.62 + swing * 0.008);
      const arm = ctx.createLinearGradient(0, 0, s * 30, 46);
      arm.addColorStop(0, flash ? '#fff' : '#7a4a8f'); arm.addColorStop(1, flash ? '#e9d5ff' : '#3b1d52');
      ctx.fillStyle = arm; rr(ctx, -13, -8, 27, 52, 13); ctx.fill();
      ctx.strokeStyle = 'rgba(30,8,50,0.7)'; ctx.lineWidth = 3; rr(ctx, -13, -8, 27, 52, 13); ctx.stroke();
      // nắm đấm gai
      ctx.fillStyle = flash ? '#fff' : '#2a1440'; ellipse(ctx, 1, 52, 21, 18); ctx.fill();
      ctx.fillStyle = '#c0c8e8';
      for (const dx of [-13, 0, 13]) {
        ctx.beginPath(); ctx.moveTo(dx - 5, 62); ctx.lineTo(dx, 80); ctx.lineTo(dx + 5, 62); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#ff5470'; ellipse(ctx, 1, 48, 6, 6); ctx.fill();
      ctx.restore();
    }
    // cầu vai giáp vàng
    for (const s of [-1, 1]) {
      const pad = ctx.createRadialGradient(s * 52, -44, 4, s * 54, -36, 30);
      pad.addColorStop(0, flash ? '#fff' : '#ffe9a3'); pad.addColorStop(1, flash ? '#fff3d6' : '#c98a12');
      ctx.fillStyle = pad; ellipse(ctx, s * 54, -36, 27, 21); ctx.fill();
      ctx.strokeStyle = 'rgba(120,70,0,0.7)'; ctx.lineWidth = 2.6; ellipse(ctx, s * 54, -36, 27, 21); ctx.stroke();
      ctx.fillStyle = '#ff5470'; ellipse(ctx, s * 54, -38, 6, 6); ctx.fill();
    }
    // thân vua robot: giáp tím hồng nhiều lớp
    const body = ctx.createRadialGradient(-20, -48, 10, 0, 0, 78);
    body.addColorStop(0, flash ? '#ffffff' : '#f0a6c8');
    body.addColorStop(0.45, flash ? '#ffe3f0' : '#c73e7e');
    body.addColorStop(1, flash ? '#f0a6c8' : '#6d1238');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-52, 44);
    ctx.bezierCurveTo(-64, 4, -56, -44, -26, -60);
    ctx.bezierCurveTo(0, -72, 38, -64, 52, -38);
    ctx.bezierCurveTo(64, -6, 60, 26, 48, 44);
    ctx.quadraticCurveTo(0, 58, -52, 44);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(70,8,40,0.8)'; ctx.lineWidth = 3.4; ctx.stroke();
    // tấm giáp ngực
    ctx.fillStyle = flash ? '#fff' : 'rgba(90,18,60,0.55)';
    ctx.beginPath();
    ctx.moveTo(-40, -28); ctx.quadraticCurveTo(0, -44, 40, -28);
    ctx.quadraticCurveTo(34, 8, 0, 16); ctx.quadraticCurveTo(-34, 8, -40, -28);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,190,220,0.55)'; ctx.lineWidth = 2.4; ctx.stroke();
    // lõi năng lượng ngực
    const pulse = 0.8 + 0.2 * Math.sin(t * (e.phase2 ? 11 : 6));
    ctx.shadowColor = '#ff5470'; ctx.shadowBlur = 30 * pulse;
    const core = ctx.createRadialGradient(0, -12, 2, 0, -12, 19);
    core.addColorStop(0, '#ffffff'); core.addColorStop(0.4, '#ffb3c6'); core.addColorStop(1, '#ff2050');
    ctx.fillStyle = core; ellipse(ctx, 0, -12, 17 * pulse, 17 * pulse); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3.4; ellipse(ctx, 0, -12, 22, 22); ctx.stroke();
    // mặt: mắt giận + hàm thép
    ctx.fillStyle = '#2b0a1c';
    ctx.beginPath(); ctx.moveTo(2, -52); ctx.lineTo(30, -46); ctx.lineTo(28, -36); ctx.lineTo(4, -40); ctx.closePath(); ctx.fill();
    ctx.shadowColor = '#ff2040'; ctx.shadowBlur = 16;
    ctx.fillStyle = '#ff3355'; ellipse(ctx, 17, -44, 6.5, 4.6); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff'; ellipse(ctx, 19.5, -45.5, 2, 1.6); ctx.fill();
    ctx.fillStyle = '#e8ecff';
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const tx = -4 + i * 8; ctx.moveTo(tx, 24); ctx.lineTo(tx + 4, 36); ctx.lineTo(tx + 8, 24); }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,20,60,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-6, 24); ctx.lineTo(46, 24); ctx.stroke();
    // vương miện vàng
    ctx.save(); ctx.translate(2, -58); ctx.scale(1.18, 1.18); ctx.rotate(Math.sin(t * 2) * 0.04);
    const crown = ctx.createLinearGradient(0, -34, 0, 4);
    crown.addColorStop(0, '#ffe9a3'); crown.addColorStop(0.6, '#ffd166'); crown.addColorStop(1, '#d99a16');
    ctx.fillStyle = crown;
    ctx.beginPath();
    ctx.moveTo(-34, 2); ctx.lineTo(-38, -26); ctx.lineTo(-18, -10); ctx.lineTo(-6, -36);
    ctx.lineTo(6, -12); ctx.lineTo(20, -32); ctx.lineTo(30, -8); ctx.lineTo(38, -22); ctx.lineTo(34, 2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(140,90,0,0.75)'; ctx.lineWidth = 2.6; ctx.stroke();
    for (const [dx, c] of [[-20, '#ff5470'], [0, '#00e5ff'], [20, '#b388ff']]) {
      ctx.fillStyle = c; ellipse(ctx, dx, -4, 5, 5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ellipse(ctx, dx - 1.6, -5.6, 1.7, 1.7); ctx.fill();
    }
    ctx.restore();
    // sừng hai bên đầu
    ctx.fillStyle = flash ? '#fff' : '#4a1f3d';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 44, -52); ctx.quadraticCurveTo(s * 72, -66, s * 78, -92);
      ctx.quadraticCurveTo(s * 58, -70, s * 40, -38); ctx.closePath(); ctx.fill();
    }
    hpBar(ctx, e, 118);
  }
  ctx.restore();
}

// ---------- đạn / sao / hạt / chữ nổi ----------
export function drawBullet(ctx, b, t) {
  const a = Math.atan2(b.vy, b.vx);
  ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(a);
  const trail = ctx.createLinearGradient(-34, 0, 8, 0);
  trail.addColorStop(0, 'rgba(0,229,255,0)'); trail.addColorStop(1, 'rgba(0,229,255,0.75)');
  ctx.fillStyle = trail; rr(ctx, -34, -3.2, 40, 6.4, 3.2); ctx.fill();
  ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 15;
  const core = ctx.createRadialGradient(2, 0, 0, 2, 0, 8);
  core.addColorStop(0, '#ffffff'); core.addColorStop(0.5, '#a5f3fc'); core.addColorStop(1, '#0891b2');
  ctx.fillStyle = core; ellipse(ctx, 2, 0, 9, 5); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();
}
export function drawEnemyBullet(ctx, b, t) {
  const pulse = 1 + Math.sin(t * 16 + b.x) * 0.16;
  ctx.save(); ctx.translate(b.x, b.y);
  ctx.shadowColor = '#ff5470'; ctx.shadowBlur = 16;
  const g = ctx.createRadialGradient(-2, -2, 0, 0, 0, 10 * pulse);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.42, '#ffb3c6'); g.addColorStop(1, '#e11d48');
  ctx.fillStyle = g; ellipse(ctx, 0, 0, 9.5 * pulse, 9.5 * pulse); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,120,160,0.8)'; ctx.lineWidth = 2;
  ellipse(ctx, 0, 0, 13 * pulse, 13 * pulse); ctx.stroke();
  ctx.restore();
}
export function drawStar(ctx, s, t) {
  const bob = Math.sin(t * 4 + s.x) * 4, rot = t * 2.4 + s.x;
  ctx.save(); ctx.translate(s.x, s.y + bob); ctx.rotate(rot);
  ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 18;
  const g = ctx.createRadialGradient(-3, -4, 1, 0, 0, 15);
  g.addColorStop(0, '#fff7d6'); g.addColorStop(0.6, '#ffd166'); g.addColorStop(1, '#f59e0b');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU - Math.PI / 2, r = i % 2 ? 7 : 15;
    const px = Math.cos(a) * r, py = Math.sin(a) * r;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(146,90,0,0.7)'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.restore();
}
export function drawParticles(ctx, particles) {
  for (const pt of particles) {
    const k = Math.max(0, pt.life / pt.maxLife);
    ctx.save(); ctx.globalAlpha = pt.ghost ? k * 0.4 : k;
    ctx.fillStyle = pt.color;
    if (pt.ghost) { ellipse(ctx, pt.x, pt.y, pt.size, pt.size * 0.9); ctx.fill(); }
    else {
      ctx.shadowColor = pt.color; ctx.shadowBlur = 8;
      ellipse(ctx, pt.x, pt.y, pt.size * k + 0.6, pt.size * k + 0.6); ctx.fill();
    }
    ctx.restore();
  }
}
export function drawFloaters(ctx, floaters) {
  ctx.save(); ctx.textAlign = 'center';
  for (const f of floaters) {
    const k = Math.min(1, f.life / 0.5);
    ctx.globalAlpha = k;
    ctx.font = `800 ${f.big ? 34 : 19}px "Fredoka", system-ui, sans-serif`;
    ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(24,6,44,0.85)';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
  }
  ctx.restore();
}
export { rr, ellipse };
