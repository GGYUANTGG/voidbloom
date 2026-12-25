// Rigged characters: painted sprites cut into parts (angular sectors, feathered
// crops, smooth tapered ribbons) that move relative to each other — petals open
// and counter-rotate on their own pivots, jellyfish tentacles are smooth tapered
// verlet splines tucked under a feathered bell, armor plates hinge and breathe.
// Whole-image translation/rotation only places the rig; it is not the motion.
import { sprite, spriteWhite } from './painted.js?v=20261225h';

const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function angLerp(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}
function angDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

export class Spring {
  constructor(value = 0, stiffness = 90, damping = 10) {
    this.x = value; this.v = 0; this.k = stiffness; this.c = damping;
  }
  step(target, dt) {
    if (dt <= 0) return this.x;
    const sdt = Math.min(dt, 0.04);
    const f = (target - this.x) * this.k - this.v * this.c;
    this.v += f * sdt;
    this.x += this.v * sdt;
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
  reset(ax, ay, dirX = 0, dirY = 1) {
    for (let i = 0; i < this.nodes.length; i++) {
      const nx = ax + dirX * i * this.segLen;
      const ny = ay + dirY * i * this.segLen;
      this.nodes[i].x = nx; this.nodes[i].y = ny;
      this.nodes[i].px = nx; this.nodes[i].py = ny;
    }
  }
  step(ax, ay, dt, drag = 0.84, sway = 0, t = 0, phase = 0, freq = 4.6, spreadX = 0, spreadY = 0) {
    const n = this.nodes;
    if (dt <= 0) return;
    const sdt = Math.min(dt, 0.04);
    const jump = Math.hypot(ax - n[0].x, ay - n[0].y);
    if (jump > this.segLen * n.length * 1.75) {
      const dx = n[n.length - 1].x - n[0].x;
      const dy = n[n.length - 1].y - n[0].y;
      const d = Math.hypot(dx, dy) || 1;
      this.reset(ax, ay, dx / d, dy / d);
    }
    n[0].x = ax; n[0].y = ay; n[0].px = ax; n[0].py = ay;
    const len = n.length;
    const freq2 = freq * 1.618;
    for (let i = 1; i < len; i++) {
      const p = n[i];
      const frac = i / (len - 1);
      const vx = (p.x - p.px) * drag;
      const vy = (p.y - p.py) * drag;
      p.px = p.x; p.py = p.y;
      const w1 = Math.sin(t * freq - i * 0.78 + phase);
      const w2 = Math.sin(t * freq2 - i * 1.15 + phase * 1.7) * 0.35;
      const c1 = Math.cos(t * (freq * 0.82) - i * 0.65 + phase * 0.9);
      const env = frac * (0.45 + 0.55 * frac);
      const fan = Math.sin(frac * Math.PI) * 0.85;
      p.x += vx + ((w1 + w2) * sway * env + spreadX * fan) * sdt;
      p.y += vy + (c1 * sway * 0.45 * env + spreadY * fan) * sdt;
    }
    for (let iter = 0; iter < 4; iter++) {
      n[0].x = ax; n[0].y = ay;
      for (let i = 1; i < len; i++) {
        const a = n[i - 1], b = n[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.0001;
        const diff = (d - this.segLen) / d;
        if (i === 1) { b.x -= dx * diff; b.y -= dy * diff; }
        else {
          a.x += dx * diff * 0.48; a.y += dy * diff * 0.48;
          b.x -= dx * diff * 0.52; b.y -= dy * diff * 0.52;
        }
      }
    }
  }
}

// ---------- Darter 4-phase attack state machine ----------
export const DARTER_CYCLE = {
  charge: 0.5,
  dash: 0.25,
  brake: 0.3,
  recover: 0.6,
  total: 1.65,
};

export function evalDarterAttack(cycleT) {
  const { charge, dash, brake, recover, total } = DARTER_CYCLE;
  const t = ((cycleT % total) + total) % total;
  if (t < charge) {
    const u = t / charge;
    const e = u * u * (3 - 2 * u);
    const tremor = u > 0.42 ? Math.sin(t * 76) * (u - 0.42) * 0.028 : 0;
    return {
      phase: 'charge', u,
      plateTarget: lerp(0.12, -0.38, e),
      platePush: lerp(0.015, -0.048, e),
      stretchTarget: lerp(1.0, 0.76, e),
      bodyPull: -0.17 * e,
      tipSlide: -0.07 * e,
      tailSlide: 0.045 * e,
      wingShiftX: -0.04 * e,
      tremor,
    };
  }
  if (t < charge + dash) {
    const u = (t - charge) / dash;
    const ramp = Math.sin(Math.min(1, u * 1.35) * Math.PI * 0.5);
    return {
      phase: 'dash', u,
      plateTarget: lerp(-0.38, -0.22, u),
      platePush: -0.032,
      stretchTarget: 1.0 + 0.48 * ramp,
      bodyPull: lerp(-0.14, 0.08, u),
      tipSlide: 0.1 * (0.45 + 0.55 * u),
      tailSlide: -0.08 * (0.35 + 0.65 * u),
      wingShiftX: -0.065 * (0.4 + 0.6 * u),
      tremor: 0,
    };
  }
  if (t < charge + dash + brake) {
    const u = (t - charge - dash) / brake;
    const flare = Math.sin(Math.min(1, u * 1.55) * Math.PI * 0.5);
    const over = Math.sin(u * Math.PI);
    const squash = lerp(1.22, 0.77, Math.min(1, u * 1.7)) + 0.11 * Math.max(0, u - 0.52);
    return {
      phase: 'brake', u,
      plateTarget: lerp(-0.22, 0.58, flare),
      platePush: 0.08 * flare,
      stretchTarget: squash,
      bodyPull: 0.09 * over,
      tipSlide: 0.095 * over,
      tailSlide: 0.07 * over,
      wingShiftX: 0.085 * over,
      tremor: 0,
    };
  }
  const u = (t - charge - dash - brake) / recover;
  const e = 1 - Math.pow(1 - u, 3);
  const settle = Math.sin(u * Math.PI * 2) * 0.035 * (1 - u);
  return {
    phase: 'recover', u,
    plateTarget: lerp(0.58, 0.12, e),
    platePush: lerp(0.08, 0.015, e),
    stretchTarget: lerp(0.84, 1.0, e) + settle,
    bodyPull: 0,
    tipSlide: lerp(0.02, 0, e),
    tailSlide: lerp(0.015, 0, e),
    wingShiftX: lerp(0.02, 0, e),
    tremor: 0,
  };
}

// ---------- Directional hit squash + rebound timeline (no freeze) ----------
export const HIT_DURATION = 0.38;

export function evalHitSquash(hitTimer) {
  if (hitTimer < 0 || hitTimer >= HIT_DURATION) {
    return { active: false, scaleAlong: 1, scalePerp: 1, offset: 0 };
  }
  if (hitTimer < 0.065) {
    const u = hitTimer / 0.065;
    const e = 1 - (1 - u) * (1 - u);
    return {
      active: true,
      scaleAlong: lerp(1.0, 0.62, e),
      scalePerp: lerp(1.0, 1.40, e),
      offset: 0.18 * e,
    };
  }
  if (hitTimer < 0.19) {
    const u = (hitTimer - 0.065) / 0.125;
    const e = u * u * (3 - 2 * u);
    return {
      active: true,
      scaleAlong: lerp(0.62, 1.24, e),
      scalePerp: lerp(1.40, 0.83, e),
      offset: lerp(0.18, -0.04, e),
    };
  }
  const u = (hitTimer - 0.19) / (HIT_DURATION - 0.19);
  const env = Math.pow(1 - u, 1.8);
  const osc = Math.cos(u * Math.PI * 1.5);
  return {
    active: true,
    scaleAlong: 1 + 0.24 * env * osc,
    scalePerp: 1 - 0.17 * env * osc,
    offset: -0.04 * env * osc,
  };
}

function stepHit(rig, e, dt, opts) {
  const flash = opts.flash ?? e.flash ?? 0;
  const triggered = opts.hit || (flash > rig.lastFlash + 0.28 && flash > 0.35);
  rig.lastFlash = flash;
  if (triggered) {
    rig.hitTimer = 0;
    const knock = Math.hypot(e.knockX || 0, e.knockY || 0);
    rig.hitAngle = opts.hitAngle ?? e.hitAngle ?? (knock > 1 ? Math.atan2(e.knockY, e.knockX) : rig.heading + Math.PI);
  } else if (rig.hitTimer >= 0 && dt > 0) {
    rig.hitTimer += dt;
    if (rig.hitTimer >= HIT_DURATION) rig.hitTimer = -1;
  }
  return evalHitSquash(rig.hitTimer);
}

function applyHitTransform(ctx, hit, angle, size) {
  if (!hit.active) return;
  ctx.translate(Math.cos(angle) * hit.offset * size, Math.sin(angle) * hit.offset * size);
  ctx.rotate(angle);
  ctx.scale(hit.scaleAlong, hit.scalePerp);
  ctx.rotate(-angle);
}

// ---------- Offscreen sprite preprocessing (feathered parts + green despill) ----------
const atlasCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

function makeCanvas(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function despillGreen(ctx, w, h) {
  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a === 0) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const maxRB = r > b ? r : b;
      const excess = g - maxRB;
      if (excess > 5) {
        d[i + 1] = Math.round(maxRB * 0.92 + Math.min(excess, 5) * 0.25);
        if (excess > 16 && maxRB < 110) {
          const cut = clamp((excess - 16) / 40, 0, 1);
          d[i + 3] = Math.round(a * (1 - cut));
        } else if (a < 180 && excess > 10) {
          d[i + 3] = Math.round(a * 0.55);
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore if canvas is unavailable or readback blocked.
  }
}

function getDrifterAtlas(img) {
  if (!atlasCache || !img || !img.naturalWidth) return null;
  if (atlasCache.has(img)) return atlasCache.get(img);
  const w = img.naturalWidth, h = img.naturalHeight;
  const clean = makeCanvas(w, h);
  if (!clean) return null;
  const cctx = clean.getContext('2d');
  cctx.drawImage(img, 0, 0);
  despillGreen(cctx, w, h);

  // Feathered bell dome: curved organic lower contour so no straight horizontal edge shows.
  const bellH = Math.round(h * 0.46);
  const bell = makeCanvas(w, bellH);
  const bctx = bell.getContext('2d');
  bctx.drawImage(clean, 0, 0, w, bellH, 0, 0, w, bellH);
  try {
    const id = bctx.getImageData(0, 0, w, bellH);
    const px = id.data;
    for (let y = 0; y < bellH; y++) {
      const yn = y / h;
      for (let x = 0; x < w; x++) {
        const xn = x / w;
        const arch = 1 - Math.pow((xn - 0.5) * 2, 2);
        const scallop = Math.sin(xn * Math.PI * 6) * 0.014;
        const fadeStart = 0.275 + arch * 0.045 + scallop;
        const fadeEnd = fadeStart + 0.115;
        if (yn > fadeStart) {
          const t = clamp((yn - fadeStart) / (fadeEnd - fadeStart), 0, 1);
          const smooth = 1 - t * t * (3 - 2 * t);
          px[(y * w + x) * 4 + 3] = Math.round(px[(y * w + x) * 4 + 3] * smooth);
        }
      }
    }
    bctx.putImageData(id, 0, 0);
  } catch {
    // Fallback linear feather mask if getImageData unavailable.
    bctx.globalCompositeOperation = 'destination-in';
    const g = bctx.createLinearGradient(0, bellH * 0.62, 0, bellH);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    bctx.fillStyle = g;
    bctx.fillRect(0, 0, w, bellH);
  }

  // Feathered inner organ nucleus.
  const ow = Math.round(w * 0.56), oh = Math.round(h * 0.30);
  const organ = makeCanvas(ow, oh);
  const octx = organ.getContext('2d');
  octx.drawImage(clean, w * 0.22, h * 0.11, ow, oh, 0, 0, ow, oh);
  octx.globalCompositeOperation = 'destination-in';
  const og = octx.createRadialGradient(ow * 0.5, oh * 0.48, ow * 0.18, ow * 0.5, oh * 0.5, ow * 0.52);
  og.addColorStop(0, 'rgba(255,255,255,1)');
  og.addColorStop(0.7, 'rgba(255,255,255,0.85)');
  og.addColorStop(1, 'rgba(255,255,255,0)');
  octx.fillStyle = og;
  octx.fillRect(0, 0, ow, oh);

  // Soft rim frill lappet patch (feathered on all sides).
  const lw = Math.round(w * 0.26), lh = Math.round(h * 0.16);
  const lappet = makeCanvas(lw, lh);
  const lctx = lappet.getContext('2d');
  lctx.drawImage(clean, w * 0.37, h * 0.26, lw, lh, 0, 0, lw, lh);
  lctx.globalCompositeOperation = 'destination-in';
  const lg = lctx.createRadialGradient(lw * 0.5, lh * 0.45, lw * 0.08, lw * 0.5, lh * 0.5, lw * 0.5);
  lg.addColorStop(0, 'rgba(255,255,255,0.92)');
  lg.addColorStop(0.65, 'rgba(255,255,255,0.55)');
  lg.addColorStop(1, 'rgba(255,255,255,0)');
  lctx.fillStyle = lg;
  lctx.fillRect(0, 0, lw, lh);

  const atlas = { clean, bell, organ, lappet };
  atlasCache.set(img, atlas);
  return atlas;
}

function maskCopy(base, maskFn) {
  const S = base.width;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.drawImage(base, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  maskFn(ctx, S);
  return c;
}

function getDarterAtlas(img) {
  if (!atlasCache || !img || !img.naturalWidth) return null;
  if (atlasCache.has(img)) return atlasCache.get(img);
  const S = 384;
  const base = makeCanvas(S, S);
  if (!base) return null;
  const ctx = base.getContext('2d');
  // Straighten darter.png (tip at -0.964 rad) onto canonical +X axis.
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(0.964);
  const sc = 0.78;
  ctx.drawImage(img, -img.naturalWidth * sc * 0.5, -img.naturalHeight * sc * 0.5,
    img.naturalWidth * sc, img.naturalHeight * sc);
  ctx.restore();
  despillGreen(ctx, S, S);

  // White flash silhouette aligned to straightened +X darter.
  const white = makeCanvas(S, S);
  const wctx = white.getContext('2d');
  wctx.drawImage(base, 0, 0);
  wctx.globalCompositeOperation = 'source-in';
  wctx.fillStyle = '#ffffff';
  wctx.fillRect(0, 0, S, S);

  // Overlapping feathered anatomical parts (aligned to verified straightened silhouette).
  const wingTop = maskCopy(base, (m, s) => {
    const g = m.createLinearGradient(0, s * 0.37, 0, s * 0.47);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    m.fillStyle = g;
    m.fillRect(0, 0, s, s);
    const gx = m.createLinearGradient(s * 0.58, 0, s * 0.72, 0);
    gx.addColorStop(0, 'rgba(255,255,255,1)');
    gx.addColorStop(1, 'rgba(255,255,255,0)');
    m.fillStyle = gx;
    m.fillRect(0, 0, s, s);
  });

  const wingBot = maskCopy(base, (m, s) => {
    const g = m.createLinearGradient(0, s * 0.63, 0, s * 0.53);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    m.fillStyle = g;
    m.fillRect(0, 0, s, s);
    const gx = m.createLinearGradient(s * 0.58, 0, s * 0.72, 0);
    gx.addColorStop(0, 'rgba(255,255,255,1)');
    gx.addColorStop(1, 'rgba(255,255,255,0)');
    m.fillStyle = gx;
    m.fillRect(0, 0, s, s);
  });

  const tail = maskCopy(base, (m, s) => {
    const g = m.createLinearGradient(s * 0.30, 0, s * 0.45, 0);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    m.fillStyle = g;
    m.fillRect(0, 0, s, s);
  });

  const core = maskCopy(base, (m, s) => {
    m.save();
    m.translate(s * 0.48, s * 0.50);
    m.scale(1.45, 0.56);
    const g = m.createRadialGradient(0, 0, s * 0.14, 0, 0, s * 0.25);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.72, 'rgba(255,255,255,0.92)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    m.fillStyle = g;
    m.beginPath(); m.arc(0, 0, s * 0.28, 0, TAU); m.fill();
    m.restore();
  });

  const tip = maskCopy(base, (m, s) => {
    const g = m.createLinearGradient(s * 0.55, 0, s * 0.67, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,1)');
    m.fillStyle = g;
    m.fillRect(0, 0, s, s);
  });

  const atlas = { base, white, wingTop, wingBot, tail, core, tip };
  atlasCache.set(img, atlas);
  return atlas;
}

// ---------- Drawing primitives ----------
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

function circleCrop(ctx, img, size, clipRadiusFrac, dx, dy, scale, rot = 0) {
  const half = size / 2;
  ctx.save();
  ctx.translate(dx, dy);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.arc(0, 0, half * clipRadiusFrac, 0, TAU);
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

function flashOverlay(ctx, name, size, rot, flash, customWhite = null) {
  if (flash <= 0) return;
  const w = customWhite || spriteWhite(name);
  if (!w) return;
  ctx.save();
  ctx.globalAlpha = clamp(flash, 0, 1) * 0.62;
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

// Smooth Catmull-Rom interpolation for non-angular tentacle splines.
export function sampleCatmullRom(pts, subdiv = 3) {
  const n = pts.length;
  if (n < 2) return pts.slice();
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = i > 0 ? pts[i - 1] : { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y };
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = i + 2 < n ? pts[i + 2] : { x: 2 * pts[n - 1].x - pts[n - 2].x, y: 2 * pts[n - 1].y - pts[n - 2].y };
    for (let s = 0; s < subdiv; s++) {
      const t = s / subdiv;
      const t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t
        + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2
        + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t
        + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2
        + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  out.push({ x: pts[n - 1].x, y: pts[n - 1].y });
  return out;
}

function drawTaperedTentacle(ctx, pts, rootWidth, layers) {
  const smooth = sampleCatmullRom(pts, 3);
  const m = smooth.length;
  if (m < 2) return;
  const normals = new Array(m);
  for (let j = 0; j < m; j++) {
    const a = smooth[Math.max(0, j - 1)];
    const b = smooth[Math.min(m - 1, j + 1)];
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    normals[j] = { nx: -dy / d, ny: dx / d };
  }
  const last = m - 1;
  for (const [widthMul, style] of layers) {
    ctx.beginPath();
    for (let j = 0; j < m; j++) {
      const s = j / last;
      // Strong root-thick to whip-thin-tip taper: reaches exact 0 at tip.
      const taper = Math.pow(1 - s, 1.65);
      const w = rootWidth * widthMul * taper;
      const p = smooth[j], nm = normals[j];
      if (j === 0) ctx.moveTo(p.x + nm.nx * w, p.y + nm.ny * w);
      else ctx.lineTo(p.x + nm.nx * w, p.y + nm.ny * w);
    }
    for (let j = last - 1; j >= 0; j--) {
      const s = j / last;
      const taper = Math.pow(1 - s, 1.65);
      const w = rootWidth * widthMul * taper;
      const p = smooth[j], nm = normals[j];
      ctx.lineTo(p.x - nm.nx * w, p.y - nm.ny * w);
    }
    ctx.closePath();
    ctx.fillStyle = style;
    ctx.fill();
  }
}

// ---------- Per-entity rig state ----------
export function rigState(entity) {
  if (!entity._rig) {
    const seed = entity.seed ?? Math.random();
    const randPhase = (seed * 11.37 + Math.random() * TAU) % TAU;
    const freqMul = 0.90 + (Math.random() * 0.20);
    const shardSpecs = [
      { speed: 0.68, ecc: 0.88, tilt: 0.25, rMul: 0.66, k: 34, c: 5.2, sizeMul: 0.36 },
      { speed: 1.05, ecc: 0.96, tilt: -0.4, rMul: 0.58, k: 52, c: 6.6, sizeMul: 0.30 },
      { speed: -0.58, ecc: 0.82, tilt: 0.6, rMul: 0.72, k: 26, c: 4.5, sizeMul: 0.33 },
      { speed: 0.86, ecc: 0.92, tilt: -0.8, rMul: 0.62, k: 44, c: 6.0, sizeMul: 0.28 },
      { speed: 1.24, ecc: 0.85, tilt: 0.15, rMul: 0.69, k: 30, c: 4.9, sizeMul: 0.32 },
    ];
    entity._rig = {
      t: randPhase * 3.1 + Math.random() * 6,
      phase: randPhase,
      freqMul,
      lastX: entity.x, lastY: entity.y,
      vx: 0, vy: 0, speed: 0, prevSpeed: 0,
      lagX: 0, lagY: 0,
      lagSpringX: new Spring(0, 58, 6.2),
      lagSpringY: new Spring(0, 58, 6.2),
      heading: 0, angVel: 0,
      open: new Spring(0.5, 72, 8.5),
      corePulse: new Spring(1, 125, 11),
      petalRecoil: Array.from({ length: 8 }, () => ({ val: 0, snap: 0 })),
      recoilVal: 0, recoilSnap: 0, recoilDirX: 1, recoilDirY: 0,
      shards: shardSpecs.map((sp, i) => ({
        angle: (i / shardSpecs.length) * TAU + randPhase * (0.7 + i * 0.23),
        radius: new Spring(1, 55 + i * 7, 7 + i * 0.4),
        wx: new Spring(entity.x, sp.k, sp.c),
        wy: new Spring(entity.y, sp.k, sp.c),
        inited: false,
        ...sp,
      })),
      chains: null, chainSpecs: null,
      bell: new Spring(0, 75, 7.5),
      plate: new Spring(0.12, 115, 9.2),
      platePush: new Spring(0, 110, 9.5),
      stretch: new Spring(1, 135, 10.5),
      brakeOver: new Spring(0, 95, 7.2),
      darterPhase: 'idle',
      darterCycleT: randPhase,
      hitTimer: -1, hitAngle: 0, lastFlash: 0,
    };
  }
  return entity._rig;
}

function trackVelocity(rig, e, dt) {
  if (dt <= 0) return rig.speed;
  const sdt = Math.min(dt, 0.05);
  const instVx = (e.x - rig.lastX) / sdt;
  const instVy = (e.y - rig.lastY) / sdt;
  rig.prevSpeed = rig.speed;
  rig.vx = lerp(rig.vx, instVx, 0.42);
  rig.vy = lerp(rig.vy, instVy, 0.42);
  rig.lastX = e.x; rig.lastY = e.y;
  const speed = Math.hypot(rig.vx, rig.vy);
  rig.speed = speed;

  // Underdamped inertia lag spring: trails behind during motion and overshoots forward on hard stop.
  const targetLagX = clamp(-rig.vx * 0.032, -16, 16);
  const targetLagY = clamp(-rig.vy * 0.032, -16, 16);
  const decel = (rig.prevSpeed - speed) / sdt;
  if (decel > 280 && rig.prevSpeed > 55) {
    const dirX = Math.cos(rig.heading), dirY = Math.sin(rig.heading);
    const kick = clamp(decel * 0.025, 0, 26);
    rig.lagSpringX.kick(dirX * kick);
    rig.lagSpringY.kick(dirY * kick);
    rig.brakeOver.kick(clamp(decel * 0.0022, 0, 1.8));
  }
  rig.lagX = rig.lagSpringX.step(targetLagX, sdt);
  rig.lagY = rig.lagSpringY.step(targetLagY, sdt);

  const prevHeading = rig.heading;
  if (speed > 20) {
    rig.heading = angLerp(rig.heading, Math.atan2(rig.vy, rig.vx), 1 - Math.exp(-sdt * 7.5));
  }
  rig.angVel = lerp(rig.angVel, angDiff(prevHeading, rig.heading) / sdt, 0.35);
  return speed;
}

// ---------- Player: mechanical energy flower ----------
export function drawRiggedPlayer(ctx, world, p, dt, opts = {}) {
  const img = sprite('player');
  if (!img) return false;
  const rig = rigState(p);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, p, dt);
  const hit = stepHit(rig, p, dt, opts);
  const size = p.radius * 2 * 2.7;
  const aim = p.aimAngle ?? rig.heading;
  const dashing = (p.dashTimer ?? p.dashTime ?? 0) > 0;

  const openTarget = dashing ? 0.06 : 0.46 + clamp(speed / 420, 0, 0.36)
    + Math.sin(rig.t * 1.9 + rig.phase) * 0.085;
  const open = rig.open.step(openTarget, dt);
  rig.corePulse.step(1 + Math.sin(rig.t * 3.0 + rig.phase) * 0.065, dt);

  // Asymmetric recoil (fast-out ~45ms, slow-return ~280ms) on shot.
  if (opts.fired) {
    rig.recoilSnap = 0.048;
    rig.recoilDirX = Math.cos(aim);
    rig.recoilDirY = Math.sin(aim);
    rig.corePulse.kick(-2.4);
    rig.open.kick(1.4);
    // Kick closest 3 petals around aim angle asymmetrically.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + rig.t * 0.18;
      const d = Math.abs(angDiff(a, aim));
      if (d < 0.95) {
        const w = Math.cos((d / 0.95) * Math.PI * 0.5);
        rig.petalRecoil[i].snap = 0.045 * w;
      }
    }
    // Brief radial shock kick to floating shards.
    for (const s of rig.shards) s.radius.kick(1.9);
  }
  if (dt > 0) {
    if (rig.recoilSnap > 0) {
      rig.recoilSnap = Math.max(0, rig.recoilSnap - dt);
      rig.recoilVal = lerp(rig.recoilVal, 1.0, 1 - Math.exp(-dt * 58));
    } else {
      rig.recoilVal *= Math.exp(-dt * 6.8);
      if (rig.recoilVal < 0.002) rig.recoilVal = 0;
    }
    for (let i = 0; i < 8; i++) {
      const pr = rig.petalRecoil[i];
      if (pr.snap > 0) {
        pr.snap = Math.max(0, pr.snap - dt);
        pr.val = lerp(pr.val, 1.0, 1 - Math.exp(-dt * 55));
      } else {
        pr.val *= Math.exp(-dt * 6.2);
      }
    }
  }

  // World-space spring-lag independent floating shards (drawn behind body).
  ctx.save();
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  const shardPositions = [];
  for (let i = 0; i < rig.shards.length; i++) {
    const s = rig.shards[i];
    if (dt > 0) s.angle += dt * s.speed * (dashing ? 2.5 : 1);
    const r = s.radius.step(dashing ? 0.52 : 1.0, dt) * size * s.rMul;
    const localX = Math.cos(s.angle) * r;
    const localY = Math.sin(s.angle) * r * s.ecc;
    const ct = Math.cos(s.tilt), st = Math.sin(s.tilt);
    const targetX = p.x + localX * ct - localY * st - rig.recoilDirX * rig.recoilVal * size * 0.06;
    const targetY = p.y + localX * st + localY * ct - rig.recoilDirY * rig.recoilVal * size * 0.06;
    if (!s.inited || Math.hypot(targetX - s.wx.x, targetY - s.wy.x) > size * 3.5) {
      s.wx.x = targetX; s.wx.v = 0;
      s.wy.x = targetY; s.wy.v = 0;
      s.inited = true;
    }
    const wx = s.wx.step(targetX, dt);
    const wy = s.wy.step(targetY, dt);
    shardPositions.push({ wx, wy, s });
    ctx.save();
    ctx.translate(wx, wy);
    const spin = s.angle + rig.t * (0.45 + i * 0.16);
    sector(ctx, img, size * s.sizeMul, -0.48, 0.48, 0.28, 1.0, spin, 0);
    ctx.restore();
    if (opts.skeleton) dot(ctx, wx, wy, '#7df9ff');
  }
  ctx.restore();

  // Main flower body with directional hit squash + asymmetric recoil punch.
  ctx.save();
  ctx.translate(p.x, p.y);
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  applyHitTransform(ctx, hit, rig.hitAngle, size);

  // Asymmetric recoil kickback along -aim + brief aim-axis compression.
  if (rig.recoilVal > 0.002) {
    const rv = rig.recoilVal;
    ctx.translate(-rig.recoilDirX * rv * size * 0.15, -rig.recoilDirY * rv * size * 0.15);
    ctx.rotate(aim);
    ctx.scale(1 - rv * 0.14, 1 + rv * 0.10);
    ctx.rotate(-aim);
  }

  // Movement lean.
  const tilt = clamp(speed / 850, 0, 0.22);
  ctx.rotate(Math.sin(rig.heading) * tilt * 0.38);
  ctx.scale(1 + Math.cos(rig.heading) * tilt * 0.22, 1 - Math.cos(rig.heading) * tilt * 0.12);

  // Outer 8 petals: slow clockwise rotation + inertia lag + recoil flare.
  const outerRotBase = rig.t * 0.18 + rig.phase;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const wave = Math.sin(rig.t * 2.2 + i * 0.9 + rig.phase) * 0.055;
    const rv = rig.petalRecoil[i].val;
    const push = (open - 0.46) * size * 0.12 - rv * size * 0.095;
    ctx.save();
    ctx.translate(rig.lagX * 0.65, rig.lagY * 0.65);
    sector(ctx, img, size, a - TAU / 16 - 0.035, a + TAU / 16 + 0.035, 0.48, 1.03,
      outerRotBase + wave + rv * 0.09, push);
    ctx.restore();
    if (opts.skeleton) {
      const pa = a + outerRotBase;
      dot(ctx, Math.cos(pa) * size * 0.48, Math.sin(pa) * size * 0.48, '#ffd166');
    }
  }

  // Subtle dark ring separator so counter-rotating inner petals read sharply even with FX off.
  ctx.save();
  ctx.translate(rig.lagX * 0.35, rig.lagY * 0.35);
  ctx.strokeStyle = 'rgba(6, 22, 42, 0.45)';
  ctx.lineWidth = Math.max(1.2, size * 0.022);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.27, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Inner 8 petals: CLEARLY visible faster counter-rotation (-0.88 rad/s vs +0.18 outer).
  const innerRotBase = -rig.t * 0.88 - rig.phase * 1.3;
  const innerBreathe = Math.sin(rig.t * 2.5 + rig.phase + Math.PI) * size * 0.022;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const wave = Math.sin(rig.t * 3.4 + i * 1.1 + rig.phase) * 0.06;
    const push = (open - 0.46) * size * 0.055 + innerBreathe - rig.recoilVal * size * 0.04;
    ctx.save();
    ctx.translate(rig.lagX * 0.3, rig.lagY * 0.3);
    sector(ctx, img, size * 0.94, a - TAU / 16 - 0.02, a + TAU / 16 + 0.02, 0.24, 0.60,
      innerRotBase + wave, push);
    ctx.restore();
    if (opts.skeleton) {
      const pa = a + innerRotBase;
      dot(ctx, Math.cos(pa) * size * 0.28, Math.sin(pa) * size * 0.28, '#ff77aa');
    }
  }

  // Compact circular-clipped energy core (doesn't cover inner petals; pulses + mechanical aperture).
  const coreScale = rig.corePulse.x * (1 - rig.recoilVal * 0.14);
  circleCrop(ctx, img, size, 0.27, rig.lagX * 0.18, rig.lagY * 0.18, coreScale, rig.t * 0.65);

  // Aim emitter petal: extends forward on fire and snaps back cleanly.
  ctx.save();
  ctx.rotate(aim);
  const emitterPush = (opts.firing ? size * 0.035 : 0) - rig.recoilVal * size * 0.085;
  sector(ctx, img, size * 1.02, -0.28, 0.28, 0.54, 1.02, 0, emitterPush);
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
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt);
  const hit = stepHit(rig, e, dt, opts);
  const size = e.radius * 2 * 2.7;

  // Bell jet-propulsion pulse cycle (per-entity desynced via rig.phase).
  const cycle = ((rig.t * 0.78 + rig.phase * 0.31) % 1 + 1) % 1;
  const contract = cycle < 0.34 ? Math.sin((cycle / 0.34) * Math.PI) : 0;
  const bell = rig.bell.step(contract, dt);

  const heading = rig.heading;
  const hx = Math.cos(heading), hy = Math.sin(heading);
  const px = -hy, py = hx;

  // 8 varied tentacles: distinct frequencies, phases, lengths, thicknesses, drags.
  if (!rig.chains) {
    const specs = [
      { off: -0.92, segs: 8, lenMul: 0.115, rootW: 0.044, freq: 3.1, drag: 0.80, sway: 24, depth: 0.01 },
      { off: -0.66, segs: 9, lenMul: 0.122, rootW: 0.056, freq: 4.4, drag: 0.83, sway: 29, depth: 0.03 },
      { off: -0.38, segs: 10, lenMul: 0.132, rootW: 0.070, freq: 2.7, drag: 0.85, sway: 22, depth: 0.05 },
      { off: -0.12, segs: 11, lenMul: 0.138, rootW: 0.080, freq: 3.8, drag: 0.87, sway: 26, depth: 0.06 },
      { off: 0.14, segs: 11, lenMul: 0.135, rootW: 0.078, freq: 5.0, drag: 0.86, sway: 27, depth: 0.06 },
      { off: 0.40, segs: 10, lenMul: 0.128, rootW: 0.068, freq: 3.3, drag: 0.84, sway: 23, depth: 0.05 },
      { off: 0.68, segs: 9, lenMul: 0.120, rootW: 0.054, freq: 4.7, drag: 0.82, sway: 30, depth: 0.03 },
      { off: 0.94, segs: 8, lenMul: 0.112, rootW: 0.042, freq: 2.9, drag: 0.79, sway: 25, depth: 0.01 },
    ];
    rig.chainSpecs = specs.map((sp, i) => ({
      ...sp,
      phase: rig.phase + i * 2.39996, // golden-angle desync
    }));
    rig.chains = rig.chainSpecs.map((sp) => {
      const ax = e.x - hx * size * sp.depth + px * sp.off * size * 0.30;
      const ay = e.y - hy * size * sp.depth + py * sp.off * size * 0.30;
      const c = new Chain(ax, ay, sp.segs, size * sp.lenMul);
      c.reset(ax, ay, -hx, -hy);
      return c;
    });
  }

  // Step tentacle chains with roots tucked firmly UP UNDER the feathered bell cavity.
  const bellSpread = 1 + bell * 0.16;
  const jetKick = bell * 16;
  rig.chains.forEach((chain, i) => {
    const sp = rig.chainSpecs[i];
    // Tucked well inside the bell dome (local y ≈ -0.02..+0.04 while bell skirt extends to +0.17).
    const ax = e.x + hx * size * (0.04 - sp.depth) + px * sp.off * size * 0.28 * bellSpread;
    const ay = e.y + hy * size * (0.04 - sp.depth) + py * sp.off * size * 0.28 * bellSpread;
    const spreadX = px * sp.off * 18 - hx * (14 + jetKick);
    const spreadY = py * sp.off * 18 - hy * (14 + jetKick);
    chain.step(ax, ay, dt, sp.drag, sp.sway, rig.t, sp.phase, sp.freq, spreadX, spreadY);
  });

  // Draw tapered smooth-curve tentacles BEHIND the bell.
  const layers = [
    [1.0, 'rgba(92, 48, 172, 0.56)'],
    [0.58, 'rgba(156, 108, 238, 0.78)'],
    [0.24, 'rgba(224, 198, 255, 0.88)'],
  ];
  rig.chains.forEach((chain, i) => {
    const sp = rig.chainSpecs[i];
    drawTaperedTentacle(ctx, chain.nodes, size * sp.rootW, layers);
    if (opts.skeleton) {
      const pts = chain.nodes;
      ctx.strokeStyle = '#7df9ff'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      pts.forEach((n, j) => (j ? ctx.lineTo(n.x, n.y) : ctx.moveTo(n.x, n.y)));
      ctx.stroke();
      pts.forEach((n) => dot(ctx, n.x, n.y, '#ffd166'));
    }
  });

  // Bell body drawn OVER tentacle roots with feathered lower edge and gelatinous turn flex.
  const atlas = getDrifterAtlas(img);
  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  ctx.rotate(heading + Math.PI / 2);

  // Soft turn skew so bell feels gelatinous instead of rigidly rotating.
  const turnFlex = clamp(rig.angVel * 0.045, -0.14, 0.14);
  ctx.transform(1, 0, turnFlex, 1, 0, 0);
  const bellScaleX = 1 + bell * 0.17 + Math.sin(rig.t * 2.2 + rig.phase) * 0.025;
  const bellScaleY = 1 - bell * 0.23 + Math.sin(rig.t * 3.1 + rig.phase) * 0.025;
  ctx.scale(bellScaleX, bellScaleY);

  // Local-space lag for gelatinous inner organ drift.
  const localLagX = rig.lagX * px + rig.lagY * py;
  const localLagY = -(rig.lagX * hx + rig.lagY * hy);

  if (atlas) {
    // 1. Soft fluttering translucent lappets tucked just under the feathered rim.
    for (let i = 0; i < 5; i++) {
      const off = (i - 2) / 2;
      const flutter = Math.sin(rig.t * 5.2 + i * 1.6 + rig.phase) * size * 0.024 * (0.45 + bell);
      const rot = off * 0.34 + Math.sin(rig.t * 4.1 + i * 1.9 + rig.phase) * 0.14;
      ctx.save();
      ctx.translate(off * size * 0.30, size * 0.07 + flutter);
      ctx.rotate(rot);
      ctx.globalAlpha = 0.78;
      ctx.drawImage(atlas.lappet, -size * 0.17, -size * 0.11, size * 0.34, size * 0.22);
      ctx.restore();
    }
    // 2. Floating inner organ nucleus with liquid lag.
    ctx.save();
    ctx.translate(
      Math.sin(rig.t * 1.9 + rig.phase) * size * 0.03 + localLagX * 0.45,
      -size * 0.09 + bell * size * 0.045 + localLagY * 0.35
    );
    ctx.rotate(Math.sin(rig.t * 1.4 + rig.phase) * 0.12 - turnFlex * 0.6);
    ctx.drawImage(atlas.organ, -size * 0.28, -size * 0.24, size * 0.56, size * 0.48);
    ctx.restore();
    // 3. Feathered bell dome smoothly overlapping all tentacle roots.
    ctx.drawImage(atlas.bell, -size * 0.54, -size * 0.48, size * 1.08, size * 0.74);
  } else {
    crop(ctx, img, 0.28, 0.12, 0.44, 0.34,
      Math.sin(rig.t * 1.9 + rig.phase) * size * 0.03, -size * 0.08 + bell * size * 0.04,
      size * 0.56, size * 0.46, Math.sin(rig.t * 1.3 + rig.phase) * 0.12);
    crop(ctx, img, 0.04, 0.0, 0.92, 0.44, 0, -size * 0.12, size * 0.98, size * 0.66);
  }
  ctx.restore();

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  flashOverlay(ctx, 'drifter', size, heading + Math.PI / 2, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Darter: red crystal predator ----------
export function drawRiggedDarter(ctx, world, e, dt, opts = {}) {
  const img = sprite('darter');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, e, dt);
  const hit = stepHit(rig, e, dt, opts);
  const size = e.radius * 2 * 3.0;

  // Determine attack state machine values (explicit from anim/AI or autonomous in-game).
  let atk = null;
  if (opts.darterAttack) {
    atk = typeof opts.darterAttack === 'number'
      ? evalDarterAttack(opts.darterAttack)
      : opts.darterAttack;
  } else if (opts.attackCycle !== undefined) {
    atk = evalDarterAttack(opts.attackCycle);
  } else if (opts.firing) {
    if (dt > 0) rig.darterCycleT = (rig.darterCycleT + dt) % DARTER_CYCLE.total;
    atk = evalDarterAttack(rig.darterCycleT);
  }

  // Trigger extra braking overshoot impulse on dash -> brake transition.
  const nextPhase = atk ? atk.phase : (speed > 210 ? 'dash' : 'idle');
  if (rig.darterPhase === 'dash' && nextPhase === 'brake') {
    rig.brakeOver.kick(3.4);
  }
  rig.darterPhase = nextPhase;

  // Visible idle armor breathing (also gently layered onto neutral/recover).
  const breath = Math.sin(rig.t * 2.6 + rig.phase);
  const breathLag = Math.sin(rig.t * 2.6 + rig.phase - 0.75);
  const idlePlate = 0.16 + breath * 0.16;      // 0.00 .. 0.32 rad clearly visible heave
  const idlePush = (0.5 + 0.5 * breath) * 0.048;
  const idleStretch = 1.0 + breathLag * 0.048;
  const idleTip = breathLag * 0.032;

  let plateTarget = idlePlate;
  let platePushTarget = idlePush;
  let stretchTarget = idleStretch;
  let bodyPull = 0;
  let tipSlide = idleTip;
  let tailSlide = -breathLag * 0.02;
  let wingShiftX = 0;
  let tremor = 0;

  if (atk) {
    const idleMix = atk.phase === 'recover' ? atk.u * 0.65 : 0;
    plateTarget = lerp(atk.plateTarget, idlePlate, idleMix);
    platePushTarget = lerp(atk.platePush, idlePush, idleMix);
    stretchTarget = lerp(atk.stretchTarget, idleStretch, idleMix);
    bodyPull = atk.bodyPull;
    tipSlide = atk.tipSlide + idleTip * idleMix;
    tailSlide = atk.tailSlide;
    wingShiftX = atk.wingShiftX;
    tremor = atk.tremor;
  } else if (speed > 210) {
    // Autonomous in-game high-speed lunge pose.
    plateTarget = -0.26;
    platePushTarget = -0.025;
    stretchTarget = 1.32;
    tipSlide = 0.065;
    tailSlide = -0.055;
  } else if (speed > 45) {
    // Cruising with subtle armor breathing + forward poise.
    plateTarget = 0.06 + breath * 0.12;
    platePushTarget = (0.5 + 0.5 * breath) * 0.032;
    stretchTarget = 1.05 + breathLag * 0.035;
  }

  const plate = rig.plate.step(plateTarget, dt);
  const platePush = rig.platePush.step(platePushTarget, dt);
  const stretch = rig.stretch.step(stretchTarget, dt);
  const brakeOver = rig.brakeOver.step(0, dt);

  const heading = opts.heading ?? rig.heading;
  const hx = Math.cos(heading), hy = Math.sin(heading);
  const localLagX = rig.lagX * hx + rig.lagY * hy;
  const localLagY = -rig.lagX * hy + rig.lagY * hx;
  const turnShear = clamp(rig.angVel * 0.08, -0.32, 0.32);

  const atlas = getDarterAtlas(img);
  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  ctx.rotate(heading);

  // Axial pullback / overshoot + charge tremor.
  const pullPx = (bodyPull + brakeOver * 0.045) * size;
  const tremorPx = tremor * size;
  ctx.translate(pullPx, tremorPx);
  ctx.scale(stretch, 1 / Math.sqrt(Math.max(0.45, stretch)));

  if (atlas) {
    const S = size * 1.12;
    const half = S / 2;
    const overShift = (wingShiftX + brakeOver * 0.055) * size + localLagX * 0.45;

    // 1. Rear crystal tail / thruster fins: whips opposite turns, compresses on brake overshoot.
    const tailFlex = clamp(localLagY * 0.035 - turnShear * 0.9, -0.45, 0.45)
      + Math.sin(rig.t * 3.4 + rig.phase) * 0.055;
    ctx.save();
    ctx.translate(tailSlide * size + brakeOver * size * 0.035, 0);
    ctx.rotate(tailFlex);
    ctx.drawImage(atlas.tail, -half, -half, S, S);
    ctx.restore();

    // 2. Left & right hinged armor wing plates (breathe visibly, clamp on charge, flare wide on brake).
    for (const side of [-1, 1]) {
      const shoulderX = size * 0.04;
      const shoulderY = side * size * 0.08;
      // Asymmetric crystal shear during turns (outer plate opens slightly, inner tucks).
      const asymTurn = side * turnShear * 0.42;
      const flutter = Math.sin(rig.t * 4.2 + side * 1.4 + rig.phase) * 0.035;
      const wingAngle = side * (plate + brakeOver * 0.14) + asymTurn + flutter;
      const pushY = side * (platePush + brakeOver * 0.025) * size;
      const shiftX = overShift - side * turnShear * size * 0.04;

      ctx.save();
      ctx.translate(shoulderX + shiftX, shoulderY + pushY);
      ctx.rotate(wingAngle);
      ctx.translate(-shoulderX, -shoulderY);
      ctx.drawImage(side < 0 ? atlas.wingTop : atlas.wingBot, -half, -half, S, S);
      ctx.restore();
      if (opts.skeleton) dot(ctx, shoulderX + shiftX, shoulderY + pushY, '#ffd166');
    }

    // 3. Central crimson crystal core spine.
    ctx.save();
    ctx.translate(localLagX * 0.18, localLagY * 0.14);
    ctx.drawImage(atlas.core, -half, -half, S, S);
    ctx.restore();

    // 4. Front crystal spearhead prow (retracts on charge, extends on dash, slings forward on brake).
    ctx.save();
    const tipX = (tipSlide + brakeOver * 0.05) * size;
    const tipY = Math.sin(rig.t * 5.0 + rig.phase) * size * 0.012 - turnShear * size * 0.03;
    ctx.translate(tipX, tipY);
    ctx.rotate(turnShear * 0.25);
    ctx.drawImage(atlas.tip, -half, -half, S, S);
    ctx.restore();
    if (opts.skeleton) dot(ctx, size * 0.34 + tipX, tipY, '#7df9ff');
  } else {
    // Non-DOM fallback (e.g. headless Node unit tests).
    ctx.save();
    ctx.rotate(0.964);
    ctx.drawImage(img, -size * 0.4, -size * 0.5, size * 0.8, size);
    ctx.restore();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  ctx.rotate(heading);
  ctx.translate(pullPx, tremorPx);
  ctx.scale(stretch, 1 / Math.sqrt(Math.max(0.45, stretch)));
  flashOverlay(ctx, 'darter', size * 1.12, 0, opts.flash ?? 0, atlas ? atlas.white : null);
  ctx.restore();
  return true;
}

// ---------- Spitter: venom sac beast ----------
export function drawRiggedSpitter(ctx, world, e, dt, opts = {}) {
  const img = sprite('spitter');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, e, dt);
  const hit = stepHit(rig, e, dt, opts);
  const size = e.radius * 2 * 2.7;
  const heading = rig.heading;
  const charge = e.fireTimer !== undefined && e.fireTimer < 0.6
    ? clamp(1 - e.fireTimer / 0.6, 0, 1) : 0;
  if (rig.lastFire !== undefined && e.fireTimer > rig.lastFire + 0.5) rig.plate.kick(-9);
  rig.lastFire = e.fireTimer;
  const recoil = rig.plate.step(0, dt);
  const breathe = 1 + Math.sin(rig.t * Math.PI + rig.phase) * 0.055;
  const sac = breathe * (1 + charge * 0.2) + recoil * 0.03;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  ctx.rotate(heading);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const phase = Math.sin(rig.t * 8.5 + i * Math.PI + rig.phase) * (speed > 10 ? 0.35 : 0.12);
    crop(ctx, img, 0.05 + i * 0.13, 0.62, 0.16, 0.38,
      -size * 0.28 + Math.cos(phase) * size * 0.05,
      side * size * (0.22 + (i >> 1) * 0.1) + Math.sin(phase) * size * 0.06,
      size * 0.34, size * 0.4, side * (0.7 + phase * 0.4));
  }
  ctx.save();
  ctx.scale(sac, 2 - sac > 0.8 ? 1 / Math.sqrt(Math.max(0.5, sac)) : 1);
  ctx.rotate(Math.sin(rig.t * 2.2 + rig.phase) * 0.07);
  crop(ctx, img, 0.08, 0.08, 0.72, 0.72, 0, 0, size * 0.92, size * 0.92);
  crop(ctx, img, 0.3, 0.3, 0.4, 0.4,
    rig.lagX * 0.85, rig.lagY * 0.85, size * 0.5, size * 0.5, rig.t * 0.5 + rig.phase);
  ctx.restore();
  crop(ctx, img, 0.62, 0.34, 0.38, 0.32,
    size * (0.4 - charge * 0.04) + recoil * 1.2, 0,
    size * 0.46, size * 0.4, recoil * 0.04);
  ctx.restore();

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  flashOverlay(ctx, 'spitter', size, heading, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Weaver: crescent moth ----------
export function drawRiggedWeaver(ctx, world, e, dt, opts = {}) {
  const img = sprite('weaver');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt);
  const hit = stepHit(rig, e, dt, opts);
  const size = e.radius * 2 * 2.9;
  const heading = rig.heading;
  const flap = Math.sin(rig.t * (TAU / 0.45) + rig.phase);
  const flapBack = Math.sin(rig.t * (TAU / 0.45) - 1.1 + rig.phase);
  const bob = flap * size * 0.06;

  ctx.save();
  ctx.translate(e.x, e.y + bob * 0.4);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  ctx.rotate(heading + Math.PI / 2);
  ctx.rotate(clamp(rig.lagX * Math.sin(heading) - rig.lagY * Math.cos(heading), -8, 8) * 0.032);
  // Wing halves flap toward/away from viewer: horizontal squash per side, hindwing lag.
  for (const side of [-1, 1]) {
    const f = side < 0 ? flap : flapBack;
    const squash = 0.62 + 0.38 * Math.abs(f);
    ctx.save();
    ctx.scale(side * squash, 1);
    crop(ctx, img, 0.5, 0.0, 0.5, 1.0, size * 0.46, 0, size * 0.92, size * 0.98);
    ctx.restore();
  }
  const weave = 1 + Math.sin(rig.t * 7.8 + rig.phase) * 0.06;
  crop(ctx, img, 0.4, 0.32, 0.2, 0.5, 0, size * 0.02, size * 0.3 * weave, size * 0.72);
  ctx.restore();

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  flashOverlay(ctx, 'weaver', size, heading, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Brute: armored golem beetle ----------
export function drawRiggedBrute(ctx, world, e, dt, opts = {}) {
  const img = sprite('brute');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, e, dt);
  const hit = stepHit(rig, e, dt, opts);
  const size = e.radius * 2 * 2.05;
  const heading = rig.heading;
  const stepPhase = rig.t * (speed > 8 ? 5.2 : 1.7) + rig.phase;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  ctx.rotate(heading);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    const lift = Math.max(0, Math.sin(stepPhase + i * Math.PI * 0.66));
    crop(ctx, img, 0.04 + (i % 3) * 0.3, side < 0 ? 0.55 : 0.05, 0.3, 0.4,
      size * (0.26 - (i >> 1) * 0.26), side * size * (0.4 + lift * 0.05),
      size * 0.42, size * 0.42, side * (0.5 + lift * 0.25));
  }
  ctx.rotate(Math.sin(stepPhase) * 0.045);
  ctx.translate(0, Math.abs(Math.sin(stepPhase)) * -size * 0.015);
  // Whole shell first (sprite head up -> rotate to heading), then two
  // plate bands sliding a few px against it inside an elliptical clip.
  ctx.save();
  ctx.rotate(Math.PI / 2);
  const breathe = 1 + Math.sin(rig.t * 2.4 + rig.phase) * 0.018;
  ctx.drawImage(img, -size * 0.52 * breathe, -size * 0.56, size * 1.04 * breathe, size * 1.12);
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.46, size * 0.52, 0, 0, TAU);
  ctx.clip();
  for (let i = 0; i < 2; i++) {
    const shift = Math.sin(stepPhase + i * 1.7) * size * 0.02;
    crop(ctx, img, 0.08, 0.18 + i * 0.34, 0.84, 0.3,
      shift, size * (-0.24 + i * 0.4), size * 0.92, size * 0.36);
  }
  ctx.restore();
  ctx.restore();

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  flashOverlay(ctx, 'brute', size, heading, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Boss: Hollow Bloom ----------
export function drawRiggedBoss(ctx, world, e, dt, opts = {}) {
  const img = sprite('boss');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt);
  const hit = stepHit(rig, e, dt, opts);
  const size = e.radius * 2 * 2.7;
  const hpFrac = e.maxHp ? e.hp / e.maxHp : 1;
  const phase = hpFrac > 0.66 ? 0 : hpFrac > 0.33 ? 1 : 2;
  const open = rig.open.step(0.35 + phase * 0.3 + Math.sin(rig.t * 1.15 + rig.phase) * 0.07, dt);

  // Tendril chains in world space so they trail organically behind the boss.
  if (!rig.chains) {
    rig.chains = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * TAU;
      const c = new Chain(e.x + Math.cos(a) * size * 0.3, e.y + Math.sin(a) * size * 0.3, 7, size * 0.085);
      c.reset(e.x + Math.cos(a) * size * 0.3, e.y + Math.sin(a) * size * 0.3, Math.cos(a), Math.sin(a));
      return c;
    });
  }
  const tendrilLayers = [
    [1.0, 'rgba(130, 42, 165, 0.52)'],
    [0.45, 'rgba(218, 125, 240, 0.78)'],
  ];
  rig.chains.forEach((chain, i) => {
    const a = (i / 8) * TAU + rig.t * 0.16 + rig.phase;
    const ax = e.x + Math.cos(a) * size * 0.30;
    const ay = e.y + Math.sin(a) * size * 0.30;
    chain.step(ax, ay, dt, 0.84, 16, rig.t, i * 2.1 + rig.phase, 2.8 + (i % 4) * 0.7,
      Math.cos(a) * 14, Math.sin(a) * 14);
    drawTaperedTentacle(ctx, chain.nodes, size * 0.028, tendrilLayers);
  });

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    const wave = Math.sin(rig.t * 1.6 + i * 0.8 + rig.phase) * 0.045;
    sector(ctx, img, size, a - TAU / 20 - 0.02, a + TAU / 20 + 0.02, 0.48, 1.02,
      rig.t * (phase === 2 ? 0.3 : 0.14) + rig.phase + wave, (open - 0.35) * size * 0.12);
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    sector(ctx, img, size * 0.92, a - TAU / 14 - 0.02, a + TAU / 14 + 0.02, 0.24, 0.58,
      -rig.t * 0.42 - rig.phase + Math.sin(rig.t * 2.2 + i + rig.phase) * 0.055, (open - 0.35) * size * 0.06);
  }
  const look = world && world.player
    ? Math.atan2(world.player.y - e.y, world.player.x - e.x) : 0;
  const dilate = e.fireTimer !== undefined && e.fireTimer < 0.5 ? 1.18 : 1;
  circleCrop(ctx, img, size, 0.25,
    Math.cos(look) * size * 0.04, Math.sin(look) * size * 0.04,
    dilate, rig.t * 0.1);
  flashOverlay(ctx, 'boss', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}
