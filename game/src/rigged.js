// Rigged characters: painted sprites cut into parts (angular sectors, crops,
// ribbons) that move relative to each other — petals open on their own
// pivots, jellyfish tentacles are verlet chains, armor plates hinge.
// Whole-image translation/rotation only places the rig; it is not the motion.
import { sprite, spriteWhite } from './painted.js?v=20261225f';

const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function angLerp(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

export class Spring {
  constructor(value = 0, stiffness = 90, damping = 10) {
    this.x = value; this.v = 0; this.k = stiffness; this.c = damping;
  }
  step(target, dt) {
    const f = (target - this.x) * this.k - this.v * this.c;
    this.v += f * dt;
    this.x += this.v * dt;
    return this.x;
  }
  kick(impulse) { this.v += impulse; }
}

export class Chain {
  constructor(x, y, segments, segLen) {
    this.segLen = segLen;
    this.nodes = [];
    for (let i = 0; i <= segments; i++) {
      this.nodes.push({ x, y: y + i * segLen, px: x, py: y + i * segLen });
    }
  }
  step(ax, ay, dt, drag = 0.84, sway = 0, t = 0, phase = 0) {
    const n = this.nodes;
    n[0].x = ax; n[0].y = ay; n[0].px = ax; n[0].py = ay;
    for (let i = 1; i < n.length; i++) {
      const p = n[i];
      const vx = (p.x - p.px) * drag;
      const vy = (p.y - p.py) * drag;
      p.px = p.x; p.py = p.y;
      const w = Math.sin(t * 5.2 - i * 0.85 + phase) * sway * (i / n.length);
      p.x += vx + w * dt;
      p.y += vy + Math.cos(t * 4.1 - i * 0.7 + phase) * sway * 0.4 * (i / n.length) * dt;
    }
    for (let iter = 0; iter < 3; iter++) {
      n[0].x = ax; n[0].y = ay;
      for (let i = 1; i < n.length; i++) {
        const a = n[i - 1], b = n[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.0001;
        const diff = (d - this.segLen) / d;
        if (i === 1) { b.x -= dx * diff; b.y -= dy * diff; }
        else {
          a.x += dx * diff * 0.5; a.y += dy * diff * 0.5;
          b.x -= dx * diff * 0.5; b.y -= dy * diff * 0.5;
        }
      }
    }
  }
}

function sector(ctx, img, size, a0, a1, r0, r1, rot, push = 0) {
  const half = size / 2;
  ctx.save();
  ctx.rotate(rot);
  ctx.translate(Math.cos((a0 + a1) / 2) * push, Math.sin((a0 + a1) / 2) * push);
  ctx.beginPath();
  ctx.arc(0, 0, half * r1, a0, a1);
  ctx.arc(0, 0, half * r0, a1, a0, true);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, -half, -half, size, size);
  ctx.restore();
}

function crop(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh, rot = 0) {
  ctx.save();
  ctx.translate(dx, dy);
  ctx.rotate(rot);
  ctx.drawImage(img, img.naturalWidth * sx, img.naturalHeight * sy,
    img.naturalWidth * sw, img.naturalHeight * sh, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

function flashOverlay(ctx, name, size, rot, flash) {
  if (flash <= 0) return;
  const w = spriteWhite(name);
  if (!w) return;
  ctx.save();
  ctx.globalAlpha = clamp(flash, 0, 1) * 0.85;
  ctx.rotate(rot);
  ctx.drawImage(w, -size / 2, -size / 2, size, size);
  ctx.restore();
}

function dot(ctx, x, y, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, 3, 0, TAU); ctx.fill();
  ctx.restore();
}

export function rigState(entity) {
  if (!entity._rig) {
    entity._rig = {
      t: Math.random() * 10, lastX: entity.x, lastY: entity.y,
      vx: 0, vy: 0, lagX: 0, lagY: 0, heading: -Math.PI / 2,
      open: new Spring(0.5, 70, 9), corePulse: new Spring(1, 120, 12),
      petalRecoil: Array.from({ length: 8 }, () => new Spring(0, 160, 11)),
      shards: Array.from({ length: 5 }, (_, i) => ({
        angle: (i / 5) * TAU, radius: new Spring(1, 60, 8),
      })),
      chains: null, bell: new Spring(0, 80, 8), plate: new Spring(0, 110, 10),
      stretch: new Spring(1, 130, 12),
    };
  }
  return entity._rig;
}

function trackVelocity(rig, e, dt) {
  if (dt > 0) {
    rig.vx = lerp(rig.vx, (e.x - rig.lastX) / dt, 0.35);
    rig.vy = lerp(rig.vy, (e.y - rig.lastY) / dt, 0.35);
  }
  rig.lastX = e.x; rig.lastY = e.y;
  rig.lagX = lerp(rig.lagX, clamp(-rig.vx * 0.028, -14, 14), 1 - Math.exp(-dt * 7));
  rig.lagY = lerp(rig.lagY, clamp(-rig.vy * 0.028, -14, 14), 1 - Math.exp(-dt * 7));
  const speed = Math.hypot(rig.vx, rig.vy);
  if (speed > 24) rig.heading = angLerp(rig.heading, Math.atan2(rig.vy, rig.vx), 1 - Math.exp(-dt * 6));
  return speed;
}

// ---------- Player: mechanical energy flower ----------
export function drawRiggedPlayer(ctx, world, p, dt, opts = {}) {
  const img = sprite('player');
  if (!img) return false;
  const rig = rigState(p);
  rig.t += dt;
  const speed = trackVelocity(rig, p, dt);
  const size = p.radius * 2 * 2.7;
  const aim = p.aimAngle ?? rig.heading;
  const dashing = (p.dashTimer ?? p.dashTime ?? 0) > 0;
  const openTarget = dashing ? 0.05 : 0.45 + clamp(speed / 420, 0, 0.4)
    + Math.sin(rig.t * 1.7) * 0.07;
  const open = rig.open.step(openTarget, dt);
  rig.corePulse.step(1 + Math.sin(rig.t * 2.6) * 0.045, dt);
  if (opts.fired) {
    let best = 0, bd = 9;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + rig.t * 0.12;
      const d = Math.abs(((a - aim + Math.PI * 3) % TAU) - Math.PI);
      if (d < bd) { bd = d; best = i; }
    }
    rig.petalRecoil[best].kick(-7);
    rig.corePulse.kick(-1.6);
  }

  ctx.save();
  ctx.translate(p.x, p.y);
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  const tilt = clamp(speed / 900, 0, 0.22);
  ctx.rotate(Math.sin(rig.heading) * tilt * 0.4);
  ctx.scale(1 + Math.cos(rig.heading) * tilt * 0.25, 1 - Math.cos(rig.heading) * tilt * 0.12);

  rig.shards.forEach((s, i) => {
    s.angle += dt * (0.55 + i * 0.07) * (dashing ? 2.4 : 1);
    const r = s.radius.step(dashing ? 0.55 : 1, dt) * size * 0.62;
    const sx = Math.cos(s.angle) * r + rig.lagX * 1.5;
    const sy = Math.sin(s.angle) * r * 0.92 + rig.lagY * 1.5;
    ctx.save();
    ctx.translate(sx, sy);
    sector(ctx, img, size * 0.34, -0.5, 0.5, 0.25, 1.0, s.angle + rig.t * 0.4, 0);
    ctx.restore();
    if (opts.skeleton) dot(ctx, sx, sy, '#7df9ff');
  });

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const wave = Math.sin(rig.t * 2.1 + i * 0.9) * 0.05;
    const recoil = rig.petalRecoil[i].step(0, dt);
    const push = (open - 0.45) * size * 0.1 + recoil * 1.6;
    ctx.save();
    ctx.translate(rig.lagX * 0.55, rig.lagY * 0.55);
    sector(ctx, img, size, a - TAU / 16 - 0.03, a + TAU / 16 + 0.03, 0.42, 1.02,
      rig.t * 0.12 + wave + recoil * 0.05, push);
    ctx.restore();
    if (opts.skeleton) {
      const pa = a + rig.t * 0.12;
      dot(ctx, Math.cos(pa) * size * 0.42, Math.sin(pa) * size * 0.42, '#ffd166');
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    const wave = Math.sin(rig.t * 2.8 + i * 1.15) * 0.07;
    sector(ctx, img, size * 0.94, a - TAU / 12 - 0.02, a + TAU / 12 + 0.02, 0.16, 0.52,
      -rig.t * 0.2 + wave, (open - 0.45) * size * 0.05);
  }
  const cs = size * 0.46 * rig.corePulse.x;
  crop(ctx, img, 0.3, 0.3, 0.4, 0.4, rig.lagX * 0.25, rig.lagY * 0.25, cs, cs, rig.t * 0.3);
  ctx.save();
  ctx.rotate(aim);
  sector(ctx, img, size * 1.04, -0.32, 0.32, 0.5, 1.0, 0, (opts.firing ? 1 : 0) * size * 0.06);
  ctx.restore();
  flashOverlay(ctx, 'player', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Drifter: jellyfish bloom ----------
export function drawRiggedDrifter(ctx, world, e, dt, opts = {}) {
  const img = sprite('drifter');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt;
  trackVelocity(rig, e, dt);
  const size = e.radius * 2 * 2.7;
  const cycle = (rig.t * 0.85 + (e.seed ?? 0)) % 1;
  const contract = cycle < 0.32 ? Math.sin((cycle / 0.32) * Math.PI) : 0;
  const bell = rig.bell.step(contract, dt);
  const heading = rig.heading;
  const hx = Math.cos(heading), hy = Math.sin(heading);
  const px = -hy, py = hx;

  if (!rig.chains) {
    rig.chains = Array.from({ length: 7 }, () => new Chain(e.x, e.y, 8, size * 0.13));
  }
  rig.chains.forEach((chain, i) => {
    const off = (i - 3) / 3;
    const ax = e.x - hx * size * 0.16 + px * off * size * 0.3;
    const ay = e.y - hy * size * 0.16 + py * off * size * 0.3;
    chain.step(ax, ay, dt, 0.82, 26, rig.t, i * 1.3);
  });

  // tentacle ribbons behind the bell
  for (const chain of rig.chains) {
    const pts = chain.nodes;
    for (const [widthMul, style] of [[1, 'rgba(124,84,220,0.5)'], [0.45, 'rgba(205,170,255,0.8)']]) {
      ctx.beginPath();
      pts.forEach((n, j) => {
        const w = size * 0.08 * widthMul * (1 - j / (pts.length + 2));
        const a = pts[Math.max(0, j - 1)], b = pts[Math.min(pts.length - 1, j + 1)];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        const nx = -dy / d * w, ny = dx / d * w;
        if (j) ctx.lineTo(n.x + nx, n.y + ny); else ctx.moveTo(n.x + nx, n.y + ny);
      });
      for (let j = pts.length - 1; j >= 0; j--) {
        const n = pts[j];
        const w = size * 0.08 * widthMul * (1 - j / (pts.length + 2));
        const a = pts[Math.max(0, j - 1)], b = pts[Math.min(pts.length - 1, j + 1)];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
        ctx.lineTo(n.x + dy / d * w, n.y - dx / d * w);
      }
      ctx.closePath();
      ctx.fillStyle = style;
      ctx.fill();
    }
    if (opts.skeleton) {
      ctx.strokeStyle = '#7df9ff'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      pts.forEach((n, j) => (j ? ctx.lineTo(n.x, n.y) : ctx.moveTo(n.x, n.y)));
      ctx.stroke();
      pts.forEach((n) => dot(ctx, n.x, n.y, '#ffd166'));
    }
  }

  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(heading + Math.PI / 2);
  ctx.scale(1 + bell * 0.17, 1 - bell * 0.24 + Math.sin(rig.t * 3.1) * 0.02);
  crop(ctx, img, 0.28, 0.12, 0.44, 0.4,
    Math.sin(rig.t * 1.9) * size * 0.03, -size * 0.05 + bell * size * 0.05,
    size * 0.62, size * 0.56, Math.sin(rig.t * 1.3) * 0.12);
  crop(ctx, img, 0.04, 0.0, 0.92, 0.52, 0, -size * 0.1, size * 1.02, size * 0.78);
  for (let i = 0; i < 5; i++) {
    const off = (i - 2) / 2;
    const flutter = Math.sin(rig.t * 6 + i * 1.4) * size * 0.02 * (0.4 + bell);
    crop(ctx, img, 0.12 + i * 0.16, 0.42, 0.18, 0.2,
      off * size * 0.34, size * 0.16 + flutter, size * 0.3, size * 0.24, off * 0.35);
  }
  ctx.restore();
  ctx.save();
  ctx.translate(e.x, e.y);
  flashOverlay(ctx, 'drifter', size, heading + Math.PI / 2, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Darter: red crystal predator ----------
export function drawRiggedDarter(ctx, world, e, dt, opts = {}) {
  const img = sprite('darter');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt;
  const speed = trackVelocity(rig, e, dt);
  const size = e.radius * 2 * 3.0;
  const charging = speed < 60;
  const dashing = speed > 210;
  const plate = rig.plate.step(charging ? 1 : dashing ? -0.4 : 0.25, dt);
  const stretch = rig.stretch.step(dashing ? 1.28 : charging ? 0.86 : 1, dt);
  const heading = rig.heading;

  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(heading);
  ctx.scale(stretch, 1 / Math.sqrt(stretch));
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(size * 0.05, side * size * 0.14);
    ctx.rotate(side * (0.1 + plate * 0.34) + Math.sin(rig.t * 4 + side) * 0.03);
    crop(ctx, img, 0.08, side < 0 ? 0.02 : 0.55, 0.55, 0.42,
      -size * 0.16, side * size * 0.1, size * 0.72, size * 0.5, side * 0.5);
    ctx.restore();
    if (opts.skeleton) dot(ctx, size * 0.05, side * size * 0.14, '#ffd166');
  }
  const tailFlex = clamp(-(rig.lagX * Math.sin(heading) - rig.lagY * Math.cos(heading)) * 0.04, -0.5, 0.5);
  crop(ctx, img, 0.0, 0.3, 0.34, 0.4, -size * 0.34, 0, size * 0.5, size * 0.55, tailFlex);
  crop(ctx, img, 0.3, 0.18, 0.55, 0.64, size * 0.02, 0, size * 0.78, size * 0.8);
  crop(ctx, img, 0.68, 0.3, 0.32, 0.4,
    size * 0.36 + (charging ? -size * 0.03 : size * 0.02),
    Math.sin(rig.t * 5) * size * 0.012, size * 0.44, size * 0.5);
  ctx.restore();
  ctx.save();
  ctx.translate(e.x, e.y);
  flashOverlay(ctx, 'darter', size, heading, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Spitter: venom sac beast ----------
export function drawRiggedSpitter(ctx, world, e, dt, opts = {}) {
  const img = sprite('spitter');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt;
  const speed = trackVelocity(rig, e, dt);
  const size = e.radius * 2 * 2.7;
  const heading = rig.heading;
  // charge from fireTimer: sac inflates, then recoil spring on shot
  const charge = e.fireTimer !== undefined && e.fireTimer < 0.6
    ? 1 - e.fireTimer / 0.6 : 0;
  if (rig.lastFire !== undefined && e.fireTimer > rig.lastFire + 0.5) rig.plate.kick(-9);
  rig.lastFire = e.fireTimer;
  const recoil = rig.plate.step(0, dt);
  const breathe = 1 + Math.sin(rig.t * Math.PI) * 0.05; // 2s cycle
  const sac = breathe * (1 + charge * 0.2) + recoil * 0.03;

  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(heading);
  // root tendrils: alternating crawl
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const phase = Math.sin(rig.t * 9 + i * Math.PI) * (speed > 10 ? 0.35 : 0.1);
    crop(ctx, img, 0.05 + i * 0.13, 0.62, 0.16, 0.38,
      -size * 0.28 + Math.cos(phase) * size * 0.05,
      side * size * (0.22 + (i >> 1) * 0.1) + Math.sin(phase) * size * 0.06,
      size * 0.34, size * 0.4, side * (0.7 + phase * 0.4));
  }
  // sac body with liquid lag: inner layer offsets against movement
  ctx.save();
  ctx.scale(sac, 2 - sac > 0.8 ? 1 / Math.sqrt(sac) : 1);
  ctx.rotate(Math.sin(rig.t * 2.2) * 0.07);
  crop(ctx, img, 0.08, 0.08, 0.72, 0.72, 0, 0, size * 0.92, size * 0.92);
  crop(ctx, img, 0.3, 0.3, 0.4, 0.4,
    rig.lagX * 0.9, rig.lagY * 0.9, size * 0.5, size * 0.5, rig.t * 0.5);
  ctx.restore();
  // bone nozzle aims and recoils
  crop(ctx, img, 0.62, 0.34, 0.38, 0.32,
    size * (0.4 - charge * 0.04) + recoil * 1.2, 0,
    size * 0.46, size * 0.4, recoil * 0.04);
  ctx.restore();
  ctx.save();
  ctx.translate(e.x, e.y);
  flashOverlay(ctx, 'spitter', size, heading, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Weaver: crescent moth ----------
export function drawRiggedWeaver(ctx, world, e, dt, opts = {}) {
  const img = sprite('weaver');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt;
  const speed = trackVelocity(rig, e, dt);
  const size = e.radius * 2 * 2.9;
  const heading = rig.heading;
  const flap = Math.sin(rig.t * (Math.PI * 2 / 0.45) + (e.seed ?? 0));
  const flapBack = Math.sin(rig.t * (Math.PI * 2 / 0.45) - 1.1 + (e.seed ?? 0));
  const bob = flap * size * 0.06;

  ctx.save();
  ctx.translate(e.x, e.y + bob * 0.4);
  ctx.rotate(heading);
  // bank into turns
  ctx.rotate(clamp(rig.lagX * Math.sin(heading) - rig.lagY * Math.cos(heading), -8, 8) * 0.03);
  for (const [side, f, back] of [[-1, flap, 0], [1, flap, 0], [-1, flapBack, 1], [1, flapBack, 1]]) {
    ctx.save();
    ctx.translate(-size * (0.05 + back * 0.14), side * size * 0.08);
    ctx.scale(1, 0.55 + 0.45 * Math.abs(f));
    ctx.rotate(side * (0.25 + f * 0.3));
    crop(ctx, img, back ? 0.05 : 0.3, side < 0 ? 0.02 : 0.52, 0.5, 0.46,
      -size * 0.1, side * size * (back ? 0.3 : 0.38),
      size * (back ? 0.55 : 0.72), size * (back ? 0.5 : 0.66), side * 0.9);
    ctx.restore();
  }
  // abdomen with spinneret, pulses when weaving
  const weave = 1 + Math.sin(rig.t * 7.8) * 0.06;
  crop(ctx, img, 0.34, 0.3, 0.4, 0.4, -size * 0.22, 0, size * 0.5 * weave, size * 0.46);
  crop(ctx, img, 0.55, 0.34, 0.42, 0.32, size * 0.16, Math.sin(rig.t * 5) * size * 0.015,
    size * 0.52, size * 0.44);
  ctx.restore();
  ctx.save();
  ctx.translate(e.x, e.y);
  flashOverlay(ctx, 'weaver', size, heading, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Brute: armored golem beetle ----------
export function drawRiggedBrute(ctx, world, e, dt, opts = {}) {
  const img = sprite('brute');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt;
  const speed = trackVelocity(rig, e, dt);
  const size = e.radius * 2 * 2.05;
  const heading = rig.heading;
  const stepPhase = rig.t * (speed > 8 ? 5.2 : 1.6);

  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(heading);
  // heavy legs alternate, body rocks side to side
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const lift = Math.max(0, Math.sin(stepPhase + i * Math.PI * 0.66));
    crop(ctx, img, 0.04 + (i % 3) * 0.3, side < 0 ? 0.55 : 0.05, 0.3, 0.4,
      size * (0.26 - (i >> 1) * 0.26), side * size * (0.4 + lift * 0.05),
      size * 0.42, size * 0.42, side * (0.5 + lift * 0.25));
  }
  ctx.rotate(Math.sin(stepPhase) * 0.045);
  ctx.translate(0, Math.abs(Math.sin(stepPhase)) * -size * 0.015);
  // layered shell plates shift against each other
  for (let i = 0; i < 3; i++) {
    const shift = Math.sin(stepPhase + i * 1.1) * size * 0.012;
    crop(ctx, img, 0.12 + i * 0.24, 0.14, 0.34, 0.72,
      size * (0.22 - i * 0.22) + shift, 0, size * 0.52, size * 0.94);
  }
  // head / maw
  crop(ctx, img, 0.66, 0.3, 0.34, 0.4, size * 0.42, Math.sin(rig.t * 3) * size * 0.01,
    size * 0.44, size * 0.5);
  ctx.restore();
  ctx.save();
  ctx.translate(e.x, e.y);
  flashOverlay(ctx, 'brute', size, heading, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Boss: Hollow Bloom ----------
export function drawRiggedBoss(ctx, world, e, dt, opts = {}) {
  const img = sprite('boss');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt;
  trackVelocity(rig, e, dt);
  const size = e.radius * 2 * 2.7;
  const hpFrac = e.maxHp ? e.hp / e.maxHp : 1;
  const phase = hpFrac > 0.66 ? 0 : hpFrac > 0.33 ? 1 : 2;
  const open = rig.open.step(0.35 + phase * 0.3 + Math.sin(rig.t * 1.1) * 0.06, dt);

  ctx.save();
  ctx.translate(e.x, e.y);
  // tendril chains around the rim
  if (!rig.chains) {
    rig.chains = Array.from({ length: 8 }, () => new Chain(e.x, e.y, 6, size * 0.1));
  }
  rig.chains.forEach((chain, i) => {
    const a = (i / 8) * TAU + rig.t * 0.15;
    chain.step(e.x + Math.cos(a) * size * 0.34, e.y + Math.sin(a) * size * 0.34,
      dt, 0.85, 18, rig.t, i * 1.7);
    const pts = chain.nodes;
    ctx.beginPath();
    pts.forEach((n, j) => (j ? ctx.lineTo(n.x, n.y) : ctx.moveTo(n.x, n.y)));
    ctx.strokeStyle = 'rgba(190,90,200,0.55)';
    ctx.lineWidth = size * 0.035;
    ctx.lineCap = 'round';
    ctx.stroke();
  });
  // outer petals open wider each phase; phase 2 sheds outer ring faster
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    const wave = Math.sin(rig.t * 1.6 + i * 0.8) * 0.04;
    sector(ctx, img, size, a - TAU / 20 - 0.02, a + TAU / 20 + 0.02, 0.5, 1.02,
      rig.t * (phase === 2 ? 0.3 : 0.12) + wave, (open - 0.35) * size * 0.12);
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    sector(ctx, img, size * 0.92, a - TAU / 14 - 0.02, a + TAU / 14 + 0.02, 0.24, 0.58,
      -rig.t * 0.18 + Math.sin(rig.t * 2.2 + i) * 0.05, (open - 0.35) * size * 0.06);
  }
  // great eye tracks the player, dilates before attacks
  const look = world && world.player
    ? Math.atan2(world.player.y - e.y, world.player.x - e.x) : 0;
  const dilate = e.fireTimer !== undefined && e.fireTimer < 0.5 ? 1.18 : 1;
  crop(ctx, img, 0.32, 0.32, 0.36, 0.36,
    Math.cos(look) * size * 0.04, Math.sin(look) * size * 0.04,
    size * 0.42 * dilate, size * 0.42 * dilate, rig.t * 0.1);
  flashOverlay(ctx, 'boss', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}
