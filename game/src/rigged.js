// Rigged characters: painted sprites cut into parts (angular sectors, feathered
// crops, smooth tapered ribbons) that move relative to each other — petals open
// and counter-rotate on their own pivots, jellyfish tentacles are smooth tapered
// verlet splines tucked under a feathered bell, armor plates hinge and breathe.
// Whole-image translation/rotation only places the rig; it is not the motion.
import { sprite, spriteWhite } from './painted.js?v=20261231a';
import { getSettings } from './settings.js?v=20261231a';
import { getQuality } from './backdrop.js?v=20261231a';
import { evolutionStage, dominantSchool, SCHOOLS } from './builds.js?v=20261231a';
import { MASS_TIER } from './config.js?v=20261231a';
export { MASS_TIER };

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

// Per-rig angular velocity spring: integrates an angular velocity that springs
// smoothly toward a target speed (plus optional body-turn coupling), giving
// heavy boss layers genuine rotational inertia without velocity jumps.
export class AngularVelSpring {
  constructor(angle = 0, initVel = 0, stiffness = 24, damping = 7.2) {
    this.angle = angle;
    this.vel = new Spring(initVel, stiffness, damping);
  }
  step(targetVel, dt) {
    if (dt <= 0) return this.angle;
    const sdt = Math.min(dt, 0.04);
    const omega = this.vel.step(targetVel, sdt);
    this.angle += omega * sdt;
    return this.angle;
  }
}

export function stepRigRotation(rig, key, targetSpeed, phaseOffset, dt, stiffness = 24, damping = 7.2, turnCoupling = -0.12) {
  const freqMul = rig.freqMul ?? 1;
  const coupledVel = targetSpeed * freqMul + clamp(rig.angVel || 0, -4, 4) * turnCoupling;
  if (!rig.rotSprings) rig.rotSprings = Object.create(null);
  let sp = rig.rotSprings[key];
  if (!sp) {
    const initAngle = (rig.t || 0) * targetSpeed + phaseOffset;
    sp = new AngularVelSpring(initAngle, targetSpeed * freqMul, stiffness, damping);
    rig.rotSprings[key] = sp;
    return sp.angle;
  }
  return sp.step(coupledVel, dt);
}

// Dedicated slow open-aperture springs per rig consumer (retuned directly on
// OPEN_SPRING_SPECS rather than layering a second spring map: keeps one state
// source per consumer, settles in ~0.5-0.7s with heavy organic inertia, and
// leaves player fire-kick snap on the existing fast asymmetric petalRecoil).
const OPEN_SPRING_SPECS = {
  player: [0.5, 20, 6.0],
  'void-eye': [0.35, 14, 5.2],
  'magma-beast': [0.03, 16, 5.6],
  'abyss-mother': [1.0, 18, 6.0],
  'final-bloom': [0.35, 12, 4.8],
};

export function getOpenSpring(rig, key) {
  if (!rig.openSprings) rig.openSprings = Object.create(null);
  let sp = rig.openSprings[key];
  if (!sp) {
    const spec = OPEN_SPRING_SPECS[key] || OPEN_SPRING_SPECS.player;
    sp = new Spring(spec[0], spec[1], spec[2]);
    rig.openSprings[key] = sp;
  }
  return sp;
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
  step(ax, ay, dt, drag = 0.84, sway = 0, t = 0, phase = 0, freq = 4.6, spreadX = 0, spreadY = 0, hitAx = 0, hitAy = 0, hitProg = -1) {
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
    // Sway perpendicular to the root->tip axis so the phase gradient reads
    // as a travelling wave along the tentacle, not world-axis drift.
    const axisX = n[len - 1].x - ax, axisY = n[len - 1].y - ay;
    const axisD = Math.hypot(axisX, axisY) || 1;
    const perpX = -axisY / axisD, perpY = axisX / axisD;
    const dragStep = Math.pow(drag, sdt * 60);
    const hasHitWave = hitProg >= 0 && hitProg <= 1.25 && (hitAx !== 0 || hitAy !== 0);
    const sdt2 = sdt * sdt;
    for (let i = 1; i < len; i++) {
      const p = n[i];
      const frac = i / (len - 1);
      const vx = (p.x - p.px) * dragStep;
      const vy = (p.y - p.py) * dragStep;
      p.px = p.x; p.py = p.y;
      const w1 = Math.sin(t * freq - i * 0.95 + phase);
      const w2 = Math.sin(t * freq2 - i * 1.4 + phase * 1.7) * 0.35;
      const env = frac * frac * (0.35 + 0.65 * frac);
      const fan = Math.sin(frac * Math.PI) * 0.85;
      const wave = (w1 + w2) * sway * 1.35 * env;
      let hdx = 0, hdy = 0;
      if (hasHitWave) {
        const dist = frac - hitProg;
        const pulse = Math.exp(-dist * dist * 12) * (0.35 + 0.65 * frac);
        hdx = hitAx * pulse * sdt2;
        hdy = hitAy * pulse * sdt2;
      }
      p.x += vx + (perpX * wave + spreadX * fan) * sdt + hdx;
      p.y += vy + (perpY * wave + spreadY * fan) * sdt + hdy;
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
      plateTarget: lerp(0.12, -0.34, e),
      platePush: lerp(0.015, -0.036, e),
      stretchTarget: lerp(1.0, 0.76, e),
      bodyPull: -0.17 * e,
      tipSlide: -0.045 * e,
      tailSlide: 0.03 * e,
      wingShiftX: -0.025 * e,
      tremor,
    };
  }
  if (t < charge + dash) {
    const u = (t - charge) / dash;
    const ramp = Math.sin(Math.min(1, u * 1.35) * Math.PI * 0.5);
    return {
      phase: 'dash', u,
      plateTarget: lerp(-0.34, -0.50, u),
      platePush: -0.032,
      stretchTarget: 1.0 + 0.58 * ramp,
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
      plateTarget: lerp(-0.22, 0.30, flare),
      platePush: 0.026 * flare,
      stretchTarget: squash,
      bodyPull: 0.09 * over,
      tipSlide: 0.092 * over,
      tailSlide: 0.035 * over,
      wingShiftX: 0.04 * over,
      tremor: 0,
    };
  }
  const u = (t - charge - dash - brake) / recover;
  const e = 1 - Math.pow(1 - u, 3);
  const settle = Math.sin(u * Math.PI * 2) * 0.035 * (1 - u);
  return {
    phase: 'recover', u,
    plateTarget: lerp(0.30, 0.12, e),
    platePush: lerp(0.026, 0.015, e),
    stretchTarget: lerp(0.84, 1.0, e) + settle,
    bodyPull: 0,
    tipSlide: lerp(0.02, 0, e),
    tailSlide: lerp(0.015, 0, e),
    wingShiftX: lerp(0.02, 0, e),
    tremor: 0,
  };
}

// ---------- Directional hit squash + rebound timeline (no freeze) ----------
export const HIT_DURATION = 0.54;

// Mass tiers: 0 small, 1 normal, 2 heavy (brute), 3 boss. Heavy bodies
// squash less, turn slower, lag less — inertia you can read.
// Explicit kind table lives in config.js (leaf module: enemies->rigged->builds
// would otherwise cycle back into enemies).

export function massTier(e, fallbackKind = null) {
  if (!e) return 1;
  if (typeof e.massTier === 'number' && Number.isFinite(e.massTier)) {
    return clamp(Math.round(e.massTier), 0, 3);
  }
  const kind = e.kind || e.bossKind;
  if (kind && MASS_TIER[kind] !== undefined) return MASS_TIER[kind];
  if (e.isBoss) return 3;
  if (fallbackKind && MASS_TIER[fallbackKind] !== undefined) return MASS_TIER[fallbackKind];
  const r = e.radius || 14;
  return r >= 26 ? 2 : r >= 17 ? 1 : 0;
}
const HIT_AMP = [1.12, 1.0, 0.62, 0.34];
const TURN_RATE = [10.5, 7.5, 4.2, 2.3];
const TURN_RATE_KIND = {
  drifter: 3.6,
};
const LAG_MUL = [1.1, 1.0, 0.65, 0.38];

export function turnRateFor(e, fallbackKind = null) {
  const kind = e?.kind || e?.bossKind || fallbackKind;
  if (kind && TURN_RATE_KIND[kind] !== undefined) return TURN_RATE_KIND[kind];
  return TURN_RATE[massTier(e, fallbackKind)];
}

// Layered hit response delays: outer reacts immediately, inner follows ~0.04s
// later, core ~0.08s later so impacts ripple inward instead of moving rigidly.
export const HIT_LAYER_DELAY = { outer: 0, inner: 0.04, core: 0.08 };
const HIT_MAX_DELAY = HIT_LAYER_DELAY.core;

export function evalHitSquash(hitTimer, amp = 1) {
  const r = evalHitSquashRaw(hitTimer);
  if (!r.active || amp === 1) return r;
  return {
    active: true,
    scaleAlong: 1 + (r.scaleAlong - 1) * amp,
    scalePerp: 1 + (r.scalePerp - 1) * amp,
    offset: r.offset * amp,
  };
}

function evalHitOffsetRaw(hitTimer) {
  if (hitTimer < 0 || hitTimer >= HIT_DURATION) return 0;
  if (hitTimer < 0.07) {
    const u = hitTimer / 0.07;
    return 0.18 * (1 - (1 - u) * (1 - u));
  }
  if (hitTimer < 0.19) {
    const u = (hitTimer - 0.07) / 0.12;
    return lerp(0.18, 0.16, u * u * (3 - 2 * u));
  }
  if (hitTimer < 0.33) {
    const u = (hitTimer - 0.19) / 0.14;
    return lerp(0.16, -0.04, u * u * (3 - 2 * u));
  }
  const u = (hitTimer - 0.33) / (HIT_DURATION - 0.33);
  return -0.04 * Math.pow(1 - u, 1.8) * Math.cos(u * Math.PI * 1.5);
}

// Pure delayed squash evaluation for multi-layer hit ripple: evaluates at
// (hitTimer - delay) and exposes deltaOffset relative to the immediate (delay=0)
// transform along hitAngle.
export function evalDelayedHitSquash(hitTimer, delay = 0, amp = 1) {
  if (hitTimer < 0) {
    return { active: false, scaleAlong: 1, scalePerp: 1, offset: 0, deltaOffset: 0 };
  }
  const d = Math.max(0, delay);
  const delayed = evalHitSquash(hitTimer - d, amp);
  if (d === 0) {
    return { ...delayed, deltaOffset: 0 };
  }
  const base = evalHitSquash(hitTimer, amp);
  return {
    active: delayed.active || base.active,
    scaleAlong: delayed.scaleAlong,
    scalePerp: delayed.scalePerp,
    offset: delayed.offset,
    deltaOffset: delayed.offset - base.offset,
  };
}

const _hitLayerOff = { outerX: 0, outerY: 0, innerX: 0, innerY: 0, coreX: 0, coreY: 0 };
function computeHitLayerOffsets(rig, size, amp, gain = 0.6) {
  const t = rig.hitTimer;
  if (t < 0 || t >= HIT_DURATION + HIT_MAX_DELAY) {
    _hitLayerOff.outerX = 0; _hitLayerOff.outerY = 0;
    _hitLayerOff.innerX = 0; _hitLayerOff.innerY = 0;
    _hitLayerOff.coreX = 0; _hitLayerOff.coreY = 0;
    return _hitLayerOff;
  }
  const baseOff = evalHitOffsetRaw(t) * amp;
  const innerDelta = (evalHitOffsetRaw(t - HIT_LAYER_DELAY.inner) * amp - baseOff) * gain * size;
  const coreDelta = (evalHitOffsetRaw(t - HIT_LAYER_DELAY.core) * amp - baseOff) * gain * size;
  const c = Math.cos(rig.hitAngle), s = Math.sin(rig.hitAngle);
  _hitLayerOff.outerX = 0;
  _hitLayerOff.outerY = 0;
  _hitLayerOff.innerX = c * innerDelta;
  _hitLayerOff.innerY = s * innerDelta;
  _hitLayerOff.coreX = c * coreDelta;
  _hitLayerOff.coreY = s * coreDelta;
  return _hitLayerOff;
}

// Pure scale ratio to layer on top of immediate applyHitTransform so inner and
// core layers exhibit delayed squash/rebound scale along hitAngle.
export function hitLayerScaleRatio(hitTimer, delay = 0, amp = 1) {
  if (!(delay > 0) || hitTimer < 0 || hitTimer >= HIT_DURATION + delay) {
    return { along: 1, perp: 1 };
  }
  const base = evalHitSquash(hitTimer, amp);
  const delayed = evalHitSquash(hitTimer - delay, amp);
  if (!base.active && !delayed.active) return { along: 1, perp: 1 };
  return {
    along: delayed.scaleAlong / (base.scaleAlong || 1),
    perp: delayed.scalePerp / (base.scalePerp || 1),
  };
}

function applyHitLayerScale(ctx, rig, delay, parentDelay = 0) {
  const t = rig.hitTimer;
  const maxD = Math.max(delay || 0, parentDelay || 0);
  if (!(delay > 0) || t < 0 || t >= HIT_DURATION + maxD) return;
  const amp = rig.hitAmp ?? 1;
  const r = hitLayerScaleRatio(t, delay, amp);
  let along = r.along, perp = r.perp;
  if (parentDelay > 0) {
    const p = hitLayerScaleRatio(t, parentDelay, amp);
    along /= (p.along || 1);
    perp /= (p.perp || 1);
  }
  if (Math.abs(along - 1) < 1e-4 && Math.abs(perp - 1) < 1e-4) return;
  const a = rig.hitAngle || 0;
  ctx.rotate(a);
  ctx.scale(along, perp);
  ctx.rotate(-a);
}

function evalHitSquashRaw(hitTimer) {
  if (hitTimer < 0 || hitTimer >= HIT_DURATION) {
    return { active: false, scaleAlong: 1, scalePerp: 1, offset: 0 };
  }
  if (hitTimer < 0.07) {
    const u = hitTimer / 0.07;
    const e = 1 - (1 - u) * (1 - u);
    return {
      active: true,
      scaleAlong: lerp(1.0, 0.62, e),
      scalePerp: lerp(1.0, 1.40, e),
      offset: 0.18 * e,
    };
  }
  if (hitTimer < 0.19) {
    const u = (hitTimer - 0.07) / 0.12;
    const e = u * u * (3 - 2 * u);
    return {
      active: true,
      scaleAlong: lerp(0.62, 0.66, e),
      scalePerp: lerp(1.40, 1.35, e),
      offset: lerp(0.18, 0.16, e),
    };
  }
  if (hitTimer < 0.33) {
    const u = (hitTimer - 0.19) / 0.14;
    const e = u * u * (3 - 2 * u);
    return {
      active: true,
      scaleAlong: lerp(0.66, 1.22, e),
      scalePerp: lerp(1.35, 0.84, e),
      offset: lerp(0.16, -0.04, e),
    };
  }
  const u = (hitTimer - 0.33) / (HIT_DURATION - 0.33);
  const env = Math.pow(1 - u, 1.8);
  const osc = Math.cos(u * Math.PI * 1.5);
  return {
    active: true,
    scaleAlong: 1 + 0.22 * env * osc,
    scalePerp: 1 - 0.16 * env * osc,
    offset: -0.04 * env * osc,
  };
}

function stepHit(rig, e, dt, opts, fallbackKind = null) {
  rig.hitArcBoost = opts.hitArcBoost || 1;
  const flash = opts.flash ?? e.flash ?? 0;
  const triggered = opts.hit || (flash > rig.lastFlash + 0.28 && flash > 0.35);
  rig.lastFlash = flash;
  rig.hitJustTriggered = Boolean(triggered);
  if (triggered) {
    // High-frequency hits must not pin the timeline at peak squash:
    // retrigger during compress/hold only refreshes angle; during rebound
    // it re-enters at hold, never back to zero.
    if (rig.hitTimer < 0 || rig.hitTimer >= HIT_DURATION) rig.hitTimer = 0;
    else if (rig.hitTimer >= 0.19) rig.hitTimer = 0.07;
    const knock = Math.hypot(e.knockX || 0, e.knockY || 0);
    rig.hitAngle = opts.hitAngle ?? e.hitAngle ?? (knock > 1 ? Math.atan2(e.knockY, e.knockX) : rig.heading + Math.PI);
  } else if (rig.hitTimer >= 0 && dt > 0) {
    rig.hitTimer += dt;
    if (rig.hitTimer >= HIT_DURATION + HIT_MAX_DELAY) rig.hitTimer = -1;
  }
  const amp = HIT_AMP[massTier(e, fallbackKind)];
  rig.hitAmp = amp;
  return evalHitSquash(rig.hitTimer, amp);
}

function applyHitTransform(ctx, hit, angle, size, arcBoost = 1) {
  if (!hit.active) return;
  // Direction indicator: bright arc on the side the hit came from
  // (angle points along knockback, so source is angle+PI), fading with squash.
  // Dark under-stroke keeps it readable on the anim lab's mid-grey backdrop;
  // arcBoost (lab hurt mode) enlarges/brightens it further.
  const strength = Math.min(1, Math.abs(hit.scaleAlong - 1) * 2.2 + Math.abs(hit.offset));
  if (strength > 0.08) {
    const boost = Math.max(1, arcBoost || 1);
    const arcR = size * 0.83 * Math.min(boost, 1.22);
    const arcW = Math.max(3.3, size * 0.078) * boost;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(24, 8, 18, ${0.5 * strength})`;
    ctx.lineWidth = arcW * 1.9;
    ctx.beginPath();
    ctx.arc(0, 0, arcR, angle + Math.PI - 0.95, angle + Math.PI + 0.95);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 224, 138, ${Math.min(1, 0.98 * strength * boost)})`;
    ctx.lineWidth = arcW;
    ctx.beginPath();
    ctx.arc(0, 0, arcR, angle + Math.PI - 0.95, angle + Math.PI + 0.95);
    ctx.stroke();
    ctx.restore();
  }
  ctx.translate(Math.cos(angle) * hit.offset * size, Math.sin(angle) * hit.offset * size);
  ctx.rotate(angle);
  ctx.scale(hit.scaleAlong, hit.scalePerp);
  ctx.rotate(-angle);
}

// ---------- Offscreen sprite preprocessing (feathered parts + green despill + prescale) ----------
const atlasCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
const prescaleCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
let riggedCanvasFactory = null;
let lastTitleAtlasBuildTime = -1;

export function setRiggedCanvasFactory(fn) {
  riggedCanvasFactory = typeof fn === 'function' ? fn : null;
}

function makeCanvas(w, h) {
  if (riggedCanvasFactory) return riggedCanvasFactory(w, h);
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Bucketed target sizes for downscaled rigged sprites/atlas parts.
export const PRESCALE_BUCKETS = [32, 48, 64, 96, 128, 192, 256];

// Pure bucket selector: only prescales when dest is strictly smaller than half
// of source in both axes (never upscales, never blurs large boss draws where
// dest >= source/2). Includes 1.25x headroom for cap 1.0-1.25 and rig stretch.
export function selectPrescaleBucket(srcW, srcH, destW, destH) {
  if (!(srcW > 0) || !(srcH > 0) || !(destW > 0) || !(destH > 0)) return null;
  if (destW >= srcW * 0.5 || destH >= srcH * 0.5) return null;
  const srcMax = Math.max(srcW, srcH);
  const destMax = Math.max(destW, destH);
  const desired = destMax * 1.25;
  let bucket = null;
  for (let i = 0; i < PRESCALE_BUCKETS.length; i++) {
    if (PRESCALE_BUCKETS[i] >= desired) {
      bucket = PRESCALE_BUCKETS[i];
      break;
    }
  }
  if (bucket === null || bucket >= srcMax * 0.75) return null;
  return bucket;
}

export function getPrescaledSprite(src, destW, destH) {
  if (!src || !prescaleCache) return src;
  const srcW = src.naturalWidth || src.width || 0;
  const srcH = src.naturalHeight || src.height || 0;
  const bucket = selectPrescaleBucket(srcW, srcH, Math.abs(destW), Math.abs(destH));
  if (bucket === null) return src;
  let byBucket = prescaleCache.get(src);
  if (!byBucket) {
    byBucket = new Map();
    prescaleCache.set(src, byBucket);
  }
  const cached = byBucket.get(bucket);
  if (cached) return cached;
  const scale = bucket / Math.max(srcW, srcH);
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));
  const c = makeCanvas(outW, outH);
  if (!c) return src;
  const g = c.getContext('2d');
  if (!g) return src;
  g.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in g) g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, outW, outH);
  byBucket.set(bucket, c);
  return c;
}

function canBuildAtlasNow(world, img) {
  if (!atlasCache || !img || !img.naturalWidth) return false;
  if (atlasCache.has(img)) return true;
  // On the title menu, allow at most one new getImageData atlas build per frame
  // so drifter + darter arriving after async asset load do not double-spike a
  // single frame. Gameplay and ?shot always build synchronously.
  if (world && world.state === 'title') {
    const t = world.time ?? -1;
    if (lastTitleAtlasBuildTime === t) return false;
    lastTitleAtlasBuildTime = t;
  }
  return true;
}

export function createRiggedPrewarmTasks() {
  return [
    () => { const img = sprite('drifter'); if (img && img.naturalWidth) getDrifterAtlas(img); },
    () => { const img = sprite('darter'); if (img && img.naturalWidth) getDarterAtlas(img); },
  ];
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
  // Straighten vertical darter.png (tip at -PI/2, 234x512) cleanly onto +X axis with zero clipping.
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(Math.PI / 2);
  const sc = (S * 0.88) / Math.max(img.naturalWidth, img.naturalHeight);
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

// ---------- Cached unit gradients ----------
// Per-frame createRadialGradient calls (player core, every drifter skirt,
// boss glows, abyss eggs) allocate + re-rasterize identical stops each frame.
// Cache unit-radius gradients per ctx and scale at fill time instead; the
// gradient is evaluated in user space at fill, so this is pixel-equivalent
// (alpha variation moves to globalAlpha where stops were scaled copies).
const gradientCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
function unitRadial(ctx, key, stops, inner = 0) {
  if (!gradientCache) {
    const g = ctx.createRadialGradient(0, 0, inner, 0, 0, 1);
    for (const [at, color] of stops) g.addColorStop(at, color);
    return g;
  }
  let byKey = gradientCache.get(ctx);
  if (!byKey) { byKey = new Map(); gradientCache.set(ctx, byKey); }
  let g = byKey.get(key);
  if (!g) {
    g = ctx.createRadialGradient(0, 0, inner, 0, 0, 1);
    for (const [at, color] of stops) g.addColorStop(at, color);
    byKey.set(key, g);
  }
  return g;
}
export const PLAYER_HIT_FLASH_ALPHA = 0.5;
export const PLAYER_ART_BASELINE = {
  coreColor: '#e8fcff',
  collarColor: '#07182e',
  targetCoreValue: 185,
  focusContrastMin: 2,
};

// Unified non-boss enemy value bands: darken enemy bodies so player/boss cores win,
// and give every enemy a dark pattern ring + bright core (focus contrast >= 2:1).
export const ENEMY_VALUE_BANDS = {
  drifter:      { bodyTint: '#160928', bodyDarken: 0.24, bodyColor: '#261142', coreColor: '#f3e8ff', coreRim: '#c084fc', ringColor: '#140724', coreRadiusFrac: 0.165, organValueTarget: 118 },
  darter:       { bodyTint: '#240712', bodyDarken: 0.22, bodyColor: '#360c1a', coreColor: '#ffe4e6', coreRim: '#fb7185', ringColor: '#1e050d', coreRadiusFrac: 0.13, tipValueTarget: 88 },
  spitter:      { bodyTint: '#081c0e', bodyDarken: 0.26, bodyColor: '#112a16', coreColor: '#ecfccb', coreRim: '#84cc16', ringColor: '#07180a', coreRadiusFrac: 0.16 },
  weaver:       { bodyTint: '#0b0e24', bodyDarken: 0.48, bodyColor: '#141936', coreColor: '#e0f2fe', coreRim: '#38bdf8', ringColor: '#080c1c', coreRadiusFrac: 0.16 },
  brute:        { bodyTint: '#1e0c06', bodyDarken: 0.26, bodyColor: '#2c1209', coreColor: '#fef08a', coreRim: '#f97316', ringColor: '#180804', coreRadiusFrac: 0.16 },
  rooter:       { bodyTint: '#0d1a07', bodyDarken: 0.28, bodyColor: '#16280c', coreColor: '#ecfccb', coreRim: '#a3e635', ringColor: '#0a1405', coreRadiusFrac: 0.16, aspectX: 1.36, aspectY: 0.72 },
  prism:        { bodyTint: '#071624', bodyDarken: 0.48, bodyColor: '#0e2236', coreColor: '#ecfeff', coreRim: '#67e8f9', ringColor: '#05101c', coreRadiusFrac: 0.18, aspectX: 0.68, aspectY: 1.38 },
  siphon:       { bodyTint: '#200712', bodyDarken: 0.28, bodyColor: '#300b1a', coreColor: '#ffe4e6', coreRim: '#fb7185', ringColor: '#18040c', coreRadiusFrac: 0.15 },
  splitter:     { bodyTint: '#091f14', bodyDarken: 0.34, bodyColor: '#122e20', coreColor: '#cffafe', coreRim: '#34d399', ringColor: '#07180f', coreRadiusFrac: 0.15, lobeCount: 4 },
  shieldbearer: { bodyTint: '#091226', bodyDarken: 0.44, bodyColor: '#12203c', coreColor: '#e0f2fe', coreRim: '#60a5fa', ringColor: '#060c1a', coreRadiusFrac: 0.17 },
  healer:       { bodyTint: '#071a14', bodyDarken: 0.48, bodyColor: '#0e2920', coreColor: '#dcfce7', coreRim: '#4ade80', ringColor: '#05120d', coreRadiusFrac: 0.16 },
  sniper:       { bodyTint: '#1a0714', bodyDarken: 0.34, bodyColor: '#280d1e', coreColor: '#ffe4e6', coreRim: '#ff4d6d', ringColor: '#14040e', coreRadiusFrac: 0.15 },
};

const tonedSpriteCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
function getTonedSprite(img, kind) {
  const band = ENEMY_VALUE_BANDS[kind];
  if (!img || !band || !(band.bodyDarken > 0) || !tonedSpriteCache) return img;
  const nw = img.naturalWidth || img.width || 0;
  const nh = img.naturalHeight || img.height || 0;
  if (!(nw > 0) || !(nh > 0)) return img;
  let byKey = tonedSpriteCache.get(img);
  if (!byKey) { byKey = new Map(); tonedSpriteCache.set(img, byKey); }
  const key = `${band.bodyTint}|${band.bodyDarken}`;
  const cached = byKey.get(key);
  if (cached) return cached;
  const c = makeCanvas(nw, nh);
  if (!c) return img;
  const g = c.getContext('2d');
  if (!g) return img;
  g.drawImage(img, 0, 0, nw, nh);
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = band.bodyDarken;
  g.fillStyle = band.bodyTint;
  g.fillRect(0, 0, nw, nh);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  byKey.set(key, c);
  return c;
}

const GRAD_STOPS = {
  playerCore: [[0, 'rgba(165, 243, 252, 0.98)'], [0.55, 'rgba(45, 150, 190, 0.95)'], [1, 'rgba(18, 70, 110, 0)']],
  playerCoreCollar: [[0, 'rgba(7, 24, 46, 0.94)'], [0.68, 'rgba(7, 24, 46, 0.88)'], [0.88, 'rgba(7, 24, 46, 0.45)'], [1, 'rgba(7, 24, 46, 0)']],
  playerCoreBright: [[0, 'rgba(255, 255, 255, 0.99)'], [0.52, 'rgba(232, 252, 255, 0.96)'], [0.82, 'rgba(125, 236, 252, 0.84)'], [1, 'rgba(56, 189, 248, 0)']],
  drifterSkirt: [[0, 'rgba(88, 44, 160, 0.42)'], [0.7, 'rgba(88, 44, 160, 0.20)'], [1, 'rgba(88, 44, 160, 0)']],
  drifterOrganGlow: [[0, 'rgba(250, 240, 255, 0.96)'], [0.46, 'rgba(224, 192, 255, 0.86)'], [0.78, 'rgba(168, 85, 247, 0.56)'], [1, 'rgba(88, 28, 135, 0)']],
  enemyRingDark: [[0, 'rgba(10, 6, 20, 0.94)'], [0.68, 'rgba(10, 6, 20, 0.86)'], [0.88, 'rgba(10, 6, 20, 0.42)'], [1, 'rgba(10, 6, 20, 0)']],
  enemyCoreDrifter: [[0, 'rgba(255, 250, 255, 0.98)'], [0.52, 'rgba(243, 232, 255, 0.92)'], [0.85, 'rgba(192, 132, 252, 0.78)'], [1, 'rgba(88, 28, 135, 0)']],
  enemyCoreDarter: [[0, 'rgba(255, 245, 248, 0.98)'], [0.52, 'rgba(255, 228, 230, 0.92)'], [0.85, 'rgba(251, 113, 133, 0.78)'], [1, 'rgba(136, 19, 55, 0)']],
  enemyCoreSpitter: [[0, 'rgba(252, 255, 236, 0.98)'], [0.52, 'rgba(236, 252, 203, 0.92)'], [0.85, 'rgba(132, 204, 22, 0.80)'], [1, 'rgba(20, 83, 45, 0)']],
  enemyCoreWeaver: [[0, 'rgba(245, 252, 255, 0.98)'], [0.52, 'rgba(224, 242, 254, 0.92)'], [0.85, 'rgba(56, 189, 248, 0.78)'], [1, 'rgba(12, 74, 110, 0)']],
  enemyCoreBrute: [[0, 'rgba(255, 252, 235, 0.98)'], [0.52, 'rgba(254, 240, 138, 0.92)'], [0.85, 'rgba(249, 115, 22, 0.80)'], [1, 'rgba(124, 45, 18, 0)']],
  enemyCoreRooter: [[0, 'rgba(252, 255, 236, 0.98)'], [0.52, 'rgba(236, 252, 203, 0.92)'], [0.85, 'rgba(163, 230, 53, 0.80)'], [1, 'rgba(54, 83, 20, 0)']],
  enemyCorePrism: [[0, 'rgba(255, 255, 255, 0.99)'], [0.55, 'rgba(236, 254, 255, 0.95)'], [0.85, 'rgba(103, 232, 249, 0.82)'], [1, 'rgba(14, 116, 144, 0)']],
  enemyCoreSiphon: [[0, 'rgba(255, 245, 248, 0.98)'], [0.52, 'rgba(255, 228, 230, 0.92)'], [0.85, 'rgba(251, 113, 133, 0.80)'], [1, 'rgba(136, 19, 55, 0)']],
  enemyCoreSplitter: [[0, 'rgba(240, 255, 254, 0.98)'], [0.52, 'rgba(207, 250, 254, 0.92)'], [0.85, 'rgba(52, 211, 153, 0.80)'], [1, 'rgba(6, 78, 59, 0)']],
  enemyCoreShieldbearer: [[0, 'rgba(245, 252, 255, 0.98)'], [0.52, 'rgba(224, 242, 254, 0.94)'], [0.85, 'rgba(96, 165, 250, 0.82)'], [1, 'rgba(30, 58, 138, 0)']],
  enemyCoreHealer: [[0, 'rgba(245, 255, 248, 0.98)'], [0.52, 'rgba(220, 252, 231, 0.94)'], [0.85, 'rgba(74, 222, 128, 0.82)'], [1, 'rgba(20, 83, 45, 0)']],
  enemyCoreSniper: [[0, 'rgba(255, 248, 250, 0.99)'], [0.55, 'rgba(255, 228, 230, 0.95)'], [0.85, 'rgba(255, 77, 109, 0.84)'], [1, 'rgba(136, 19, 55, 0)']],
  magmaCore: [[0, 'rgba(255, 251, 235, 1)'], [0.32, 'rgba(251, 191, 36, 0.82)'], [0.68, 'rgba(249, 115, 22, 0.48)'], [1, 'rgba(234, 88, 12, 0)']],
  magmaHot: [[0, 'rgba(255, 255, 224, 1)'], [0.55, 'rgba(251, 146, 60, 0.55)'], [1, 'rgba(234, 88, 12, 0)']],
  abyssOrifice: [[0, 'rgba(207, 250, 254, 0.85)'], [0.45, 'rgba(45, 212, 191, 0.55)'], [1, 'rgba(45, 212, 191, 0)']],
  bossCoreVoidEye: [[0, 'rgba(255, 252, 255, 1)'], [0.62, 'rgba(245, 235, 255, 0.96)'], [0.88, 'rgba(192, 132, 252, 0.88)'], [1, 'rgba(88, 28, 135, 0)']],
  bossCoreMagma: [[0, 'rgba(255, 251, 235, 0.96)'], [0.56, 'rgba(254, 240, 138, 0.92)'], [0.88, 'rgba(251, 146, 60, 0.86)'], [1, 'rgba(154, 52, 18, 0)']],
  bossCoreAbyss: [[0, 'rgba(236, 254, 255, 0.96)'], [0.56, 'rgba(207, 250, 254, 0.92)'], [0.88, 'rgba(94, 234, 212, 0.86)'], [1, 'rgba(15, 118, 110, 0)']],
  bossCoreFinal: [[0, 'rgba(255, 252, 248, 1)'], [0.60, 'rgba(255, 232, 245, 0.97)'], [0.86, 'rgba(244, 114, 182, 0.90)'], [1, 'rgba(131, 24, 67, 0)']],
  bossCollarVoidEye: [[0, 'rgba(24, 8, 40, 0.92)'], [0.68, 'rgba(24, 8, 40, 0.86)'], [0.88, 'rgba(24, 8, 40, 0.42)'], [1, 'rgba(24, 8, 40, 0)']],
  bossCollarMagma: [[0, 'rgba(38, 18, 12, 0.92)'], [0.68, 'rgba(38, 18, 12, 0.86)'], [0.88, 'rgba(38, 18, 12, 0.42)'], [1, 'rgba(38, 18, 12, 0)']],
  bossCollarAbyss: [[0, 'rgba(9, 34, 44, 0.92)'], [0.68, 'rgba(9, 34, 44, 0.86)'], [0.88, 'rgba(9, 34, 44, 0.42)'], [1, 'rgba(9, 34, 44, 0)']],
  bossCollarFinal: [[0, 'rgba(24, 6, 36, 0.95)'], [0.68, 'rgba(24, 6, 36, 0.88)'], [0.88, 'rgba(24, 6, 36, 0.48)'], [1, 'rgba(24, 6, 36, 0)']],
  bossEdgeVoidEye: [[0, 'rgba(20, 6, 36, 0)'], [0.50, 'rgba(20, 6, 36, 0)'], [0.70, 'rgba(20, 6, 36, 0.72)'], [0.86, 'rgba(20, 6, 36, 1.00)'], [0.95, 'rgba(20, 6, 36, 0.78)'], [1, 'rgba(20, 6, 36, 0)']],
  bossEdgeMagma: [[0, 'rgba(38, 18, 12, 0)'], [0.52, 'rgba(38, 18, 12, 0)'], [0.72, 'rgba(38, 18, 12, 0.65)'], [0.86, 'rgba(38, 18, 12, 1.00)'], [0.95, 'rgba(38, 18, 12, 0.72)'], [1, 'rgba(38, 18, 12, 0)']],
  bossEdgeAbyss: [[0, 'rgba(9, 34, 44, 0)'], [0.50, 'rgba(9, 34, 44, 0)'], [0.72, 'rgba(9, 34, 44, 0.68)'], [0.86, 'rgba(9, 34, 44, 1.00)'], [0.95, 'rgba(9, 34, 44, 0.74)'], [1, 'rgba(9, 34, 44, 0)']],
  bossEdgeFinal: [[0, 'rgba(20, 6, 32, 0)'], [0.46, 'rgba(20, 6, 32, 0)'], [0.66, 'rgba(20, 6, 32, 0.76)'], [0.84, 'rgba(20, 6, 32, 1.00)'], [0.96, 'rgba(20, 6, 32, 0.86)'], [1, 'rgba(20, 6, 32, 0)']],
};
const ENEMY_CORE_STOP_KEY = {
  drifter: 'enemyCoreDrifter',
  darter: 'enemyCoreDarter',
  spitter: 'enemyCoreSpitter',
  weaver: 'enemyCoreWeaver',
  brute: 'enemyCoreBrute',
  rooter: 'enemyCoreRooter',
  prism: 'enemyCorePrism',
  siphon: 'enemyCoreSiphon',
  splitter: 'enemyCoreSplitter',
  shieldbearer: 'enemyCoreShieldbearer',
  healer: 'enemyCoreHealer',
  sniper: 'enemyCoreSniper',
};
function fillUnitRadial(ctx, grad, r, alpha = 1) {
  if (!(r > 0) || alpha <= 0) return;
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  ctx.scale(r, r);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, TAU);
  ctx.fill();
  ctx.restore();
}
function fillUnitRadialEllipse(ctx, grad, rx, ry, alpha = 1) {
  if (!(rx > 0) || !(ry > 0) || alpha <= 0) return;
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  ctx.scale(rx, ry);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, TAU);
  ctx.fill();
  ctx.restore();
}
function drawEnemyFocusCore(ctx, kind, cx, cy, coreR, alpha = 0.92) {
  if (!(coreR > 0) || alpha <= 0) return;
  const band = ENEMY_VALUE_BANDS[kind] || ENEMY_VALUE_BANDS.drifter;
  const stopKey = ENEMY_CORE_STOP_KEY[kind] || 'enemyCoreDrifter';
  ctx.save();
  ctx.translate(cx, cy);
  fillUnitRadial(ctx, unitRadial(ctx, 'enemy-ring-dark', GRAD_STOPS.enemyRingDark), coreR * 1.48, alpha);
  fillUnitRadial(ctx, unitRadial(ctx, stopKey, GRAD_STOPS[stopKey]), coreR, alpha);
  ctx.strokeStyle = band.ringColor;
  ctx.globalAlpha *= alpha * 0.85;
  ctx.lineWidth = Math.max(1.2, coreR * 0.14);
  ctx.beginPath();
  ctx.arc(0, 0, coreR * 0.92, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = alpha * 0.92;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.4, coreR * 0.30), 0, TAU);
  ctx.fill();
  ctx.restore();
}

// ---------- Drawing primitives ----------
// Wedge bounding box in local coords: sample both arcs so the box fully
// contains the annulus sector (pad 2px). Drawing only this sub-rect of the
// sprite cuts sector fill-rate ~4-8x vs rasterising the full square under
// a clip; the clip path itself is unchanged, so seams cannot open.
function wedgeBox(a0, a1, rIn, rOut) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    const c = Math.cos(a), s = Math.sin(a);
    for (const r of [rIn, rOut]) {
      const x = c * r, y = s * r;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return { x: minX - 2, y: minY - 2, w: maxX - minX + 4, h: maxY - minY + 4 };
}

// Pre-baked sector & circular crop slices keyed per (prescaled) source image.
// Each character's sector angles (a0, a1, r0, r1) are static constants while
// rot/push animate per frame; baking the clipped wedge once onto a tightly
// cropped offscreen canvas eliminates per-frame ctx.clip() + curved arc masks
// (~45 clips/frame on W10 alone) with pixel-equivalent output.
const sectorSliceCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
const circleSliceCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

export function getSectorSlice(src, a0, a1, r0, r1, aspectMode = false) {
  if (!src || !sectorSliceCache) return null;
  const nw = src.naturalWidth || src.width || 0;
  const nh = src.naturalHeight || src.height || 0;
  if (!(nw > 0) || !(nh > 0)) return null;
  let byKey = sectorSliceCache.get(src);
  if (!byKey) { byKey = new Map(); sectorSliceCache.set(src, byKey); }
  const key = `${aspectMode ? 'a' : 's'}|${a0.toFixed(4)}|${a1.toFixed(4)}|${r0.toFixed(3)}|${r1.toFixed(3)}`;
  if (byKey.has(key)) return byKey.get(key);
  const refW = aspectMode ? nw : Math.max(nw, nh);
  const refH = aspectMode ? nh : refW;
  const radScale = aspectMode ? Math.max(nw, nh) * 0.55 : refW * 0.5;
  const b = wedgeBox(a0, a1, radScale * r0, radScale * r1);
  const halfW = refW * 0.5, halfH = refH * 0.5;
  const bx = Math.max(0, Math.floor(b.x + halfW));
  const by = Math.max(0, Math.floor(b.y + halfH));
  const bx2 = Math.min(refW, Math.ceil(b.x + b.w + halfW));
  const by2 = Math.min(refH, Math.ceil(b.y + b.h + halfH));
  const bw = bx2 - bx, bh = by2 - by;
  if (!(bw > 0) || !(bh > 0)) return null;
  const c = makeCanvas(bw, bh);
  if (!c) return null;
  const g = c.getContext('2d');
  if (!g) return null;
  g.translate(halfW - bx, halfH - by);
  g.beginPath();
  g.arc(0, 0, radScale * r1, a0, a1);
  g.arc(0, 0, radScale * r0, a1, a0, true);
  g.closePath();
  g.clip();
  g.drawImage(src, -halfW, -halfH, refW, refH);
  const slice = { canvas: c, bx, by, bw, bh, refW, refH };
  byKey.set(key, slice);
  return slice;
}

export function getCircleSlice(src, clipRadiusFrac) {
  if (!src || !circleSliceCache) return null;
  const nw = src.naturalWidth || src.width || 0;
  const nh = src.naturalHeight || src.height || 0;
  if (!(nw > 0) || !(nh > 0)) return null;
  let byKey = circleSliceCache.get(src);
  if (!byKey) { byKey = new Map(); circleSliceCache.set(src, byKey); }
  const key = clipRadiusFrac.toFixed(3);
  if (byKey.has(key)) return byKey.get(key);
  const S = Math.max(nw, nh);
  const halfS = S * 0.5;
  const R = halfS * clipRadiusFrac;
  const bx = Math.max(0, Math.floor(halfS - R - 1));
  const by = Math.max(0, Math.floor(halfS - R - 1));
  const bx2 = Math.min(S, Math.ceil(halfS + R + 1));
  const by2 = Math.min(S, Math.ceil(halfS + R + 1));
  const bw = bx2 - bx, bh = by2 - by;
  if (!(bw > 0) || !(bh > 0)) return null;
  const c = makeCanvas(bw, bh);
  if (!c) return null;
  const g = c.getContext('2d');
  if (!g) return null;
  g.translate(halfS - bx, halfS - by);
  g.beginPath();
  g.arc(0, 0, R, 0, TAU);
  g.closePath();
  g.clip();
  g.drawImage(src, -halfS, -halfS, S, S);
  const slice = { canvas: c, bx, by, bw, bh, refW: S, refH: S };
  byKey.set(key, slice);
  return slice;
}

function sector(ctx, img, size, a0, a1, r0, r1, rot, push = 0, noSave = false) {
  const half = size / 2;
  const src = getPrescaledSprite(img, size, size);
  const slice = getSectorSlice(src, a0, a1, r0, r1, false);
  if (!noSave) ctx.save();
  if (rot) ctx.rotate(rot);
  if (push) {
    const mid = (a0 + a1) * 0.5;
    ctx.translate(Math.cos(mid) * push, Math.sin(mid) * push);
  }
  if (slice) {
    ctx.drawImage(
      slice.canvas,
      (slice.bx / slice.refW - 0.5) * size,
      (slice.by / slice.refH - 0.5) * size,
      (slice.bw / slice.refW) * size,
      (slice.bh / slice.refH) * size,
    );
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, half * r1, a0, a1);
    ctx.arc(0, 0, half * r0, a1, a0, true);
    ctx.closePath();
    ctx.clip();
    const nw = src.naturalWidth || src.width, nh = src.naturalHeight || src.height;
    if (nw && nh) {
      const b = wedgeBox(a0, a1, half * r0, half * r1);
      const sx = Math.max(0, (b.x + half) / size * nw);
      const sy = Math.max(0, (b.y + half) / size * nh);
      const sw = Math.min(nw - sx, b.w / size * nw);
      const sh = Math.min(nh - sy, b.h / size * nh);
      if (sw > 0 && sh > 0) {
        ctx.drawImage(src, sx, sy, sw, sh,
          -half + sx / nw * size, -half + sy / nh * size, sw / nw * size, sh / nh * size);
      }
    } else {
      ctx.drawImage(src, -half, -half, size, size);
    }
  }
  if (!noSave) ctx.restore();
}

function circleCrop(ctx, img, size, clipRadiusFrac, dx, dy, scale, rot = 0) {
  const half = size / 2;
  const eff = size * Math.abs(scale);
  const src = getPrescaledSprite(img, eff, eff);
  const slice = getCircleSlice(src, clipRadiusFrac);
  ctx.save();
  if (dx || dy) ctx.translate(dx, dy);
  if (rot) ctx.rotate(rot);
  if (scale !== 1) ctx.scale(scale, scale);
  if (slice) {
    ctx.drawImage(
      slice.canvas,
      (slice.bx / slice.refW - 0.5) * size,
      (slice.by / slice.refH - 0.5) * size,
      (slice.bw / slice.refW) * size,
      (slice.bh / slice.refH) * size,
    );
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, half * clipRadiusFrac, 0, TAU);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(src, -half, -half, size, size);
  }
  ctx.restore();
}

function crop(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh, rot = 0) {
  const fullW = Math.abs(dw) / Math.max(sw, 0.01);
  const fullH = Math.abs(dh) / Math.max(sh, 0.01);
  const src = getPrescaledSprite(img, fullW, fullH);
  const nw = src.naturalWidth || src.width;
  const nh = src.naturalHeight || src.height;
  if (!rot) {
    ctx.drawImage(src, nw * sx, nh * sy, nw * sw, nh * sh, dx - dw / 2, dy - dh / 2, dw, dh);
    return;
  }
  ctx.save();
  if (dx || dy) ctx.translate(dx, dy);
  ctx.rotate(rot);
  ctx.drawImage(src, nw * sx, nh * sy, nw * sw, nh * sh, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

function aspectDims(img, size) {
  const nw = img?.naturalWidth || img?.width || 1;
  const nh = img?.naturalHeight || img?.height || 1;
  const ar = nw / nh;
  const s = Math.sqrt(ar);
  return { w: size * s, h: size / s, ar };
}

function sectorAspect(ctx, img, w, h, a0, a1, r0, r1, rot, push = 0, scale = 1) {
  const maxR = Math.max(w, h) * 0.55;
  const src = getPrescaledSprite(img, w * Math.abs(scale), h * Math.abs(scale));
  const nw = src.naturalWidth || src.width, nh = src.naturalHeight || src.height;
  const aspectMatch = nw && nh && Math.abs((w / h) - (nw / nh)) < 0.03;
  const slice = aspectMatch ? getSectorSlice(src, a0, a1, r0, r1, true) : null;
  ctx.save();
  if (scale !== 1) ctx.scale(scale, scale);
  if (rot) ctx.rotate(rot);
  if (push) {
    const mid = (a0 + a1) * 0.5;
    ctx.translate(Math.cos(mid) * push, Math.sin(mid) * push);
  }
  if (slice) {
    ctx.drawImage(
      slice.canvas,
      (slice.bx / slice.refW - 0.5) * w,
      (slice.by / slice.refH - 0.5) * h,
      (slice.bw / slice.refW) * w,
      (slice.bh / slice.refH) * h,
    );
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, maxR * r1, a0, a1);
    ctx.arc(0, 0, maxR * r0, a1, a0, true);
    ctx.closePath();
    ctx.clip();
    if (nw && nh) {
      const b = wedgeBox(a0, a1, maxR * r0, maxR * r1);
      const sx = Math.max(0, (b.x + w * 0.5) / w * nw);
      const sy = Math.max(0, (b.y + h * 0.5) / h * nh);
      const sw = Math.min(nw - sx, b.w / w * nw);
      const sh = Math.min(nh - sy, b.h / h * nh);
      if (sw > 0 && sh > 0) {
        ctx.drawImage(src, sx, sy, sw, sh,
          -w * 0.5 + sx / nw * w, -h * 0.5 + sy / nh * h, sw / nw * w, sh / nh * h);
      }
    } else {
      ctx.drawImage(src, -w * 0.5, -h * 0.5, w, h);
    }
  }
  ctx.restore();
}

function circleCropAspect(ctx, img, w, h, clipRadiusFrac, dx, dy, scale, rot = 0, srcOffX = 0, srcOffY = 0) {
  const baseR = Math.min(w, h) * 0.5;
  const src = getPrescaledSprite(img, w * Math.abs(scale), h * Math.abs(scale));
  ctx.save();
  ctx.translate(dx, dy);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.arc(0, 0, baseR * clipRadiusFrac, 0, TAU);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(src, -w * 0.5 - srcOffX, -h * 0.5 - srcOffY, w, h);
  ctx.restore();
}

// Feathered disc copy of a sprite: alpha is opaque inside innerFrac of the
// disc radius, then eases to 0 at the rim over the remaining (wide) band, so
// an underlay/core drawn from it blends into the parts above instead of
// ending in a hard circular seam. Inner discs (boss cores/maw) pass a small
// innerFrac (~0.35) so most of their radius is feather, not edge. Cached per
// image + radius/center/feather fractions (center offset lets the feather
// disc sit on an off-center feature, e.g. the abyss mother's maw).
const featherCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
function featheredSprite(img, radiusFrac, cxFrac = 0, cyFrac = 0, innerFrac = 0.62) {
  const nw = img?.naturalWidth || img?.width || 0;
  const nh = img?.naturalHeight || img?.height || 0;
  if (!featherCache || !nw || !nh) return null;
  let byKey = featherCache.get(img);
  if (!byKey) { byKey = new Map(); featherCache.set(img, byKey); }
  const key = `${radiusFrac.toFixed(2)}|${cxFrac.toFixed(2)}|${cyFrac.toFixed(2)}|${innerFrac.toFixed(2)}`;
  if (byKey.has(key)) return byKey.get(key);
  const c = makeCanvas(nw, nh);
  if (!c) return null;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, nw, nh);
  const halfMin = Math.min(nw, nh) / 2;
  const R = Math.max(2, radiusFrac * halfMin);
  const cx = nw / 2 + cxFrac * halfMin;
  const cy = nh / 2 + cyFrac * halfMin;
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createRadialGradient(cx, cy, R * innerFrac, cx, cy, R);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.38, 'rgba(255,255,255,0.82)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.34)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, nw, nh);
  byKey.set(key, c);
  return c;
}

// Composite feathered disc + wider overlap halo into a single cached canvas so
// boss underlays/cores do one drawImage instead of two full-size blits/frame.
function featheredOverlapSprite(img, radiusFrac, cxFrac, cyFrac, innerFrac, alpha) {
  const nw = img?.naturalWidth || img?.width || 0;
  const nh = img?.naturalHeight || img?.height || 0;
  if (!featherCache || !nw || !nh) return null;
  let byKey = featherCache.get(img);
  if (!byKey) { byKey = new Map(); featherCache.set(img, byKey); }
  const key = `ov|${radiusFrac.toFixed(2)}|${cxFrac.toFixed(2)}|${cyFrac.toFixed(2)}|${innerFrac.toFixed(2)}|${alpha.toFixed(3)}`;
  if (byKey.has(key)) return byKey.get(key);
  const halo = featheredSprite(img, radiusFrac * 1.09, cxFrac, cyFrac, Math.min(innerFrac, 0.45));
  const main = featheredSprite(img, radiusFrac, cxFrac, cyFrac, innerFrac);
  if (!halo || !main) return null;
  const c = makeCanvas(nw, nh);
  if (!c) return null;
  const g = c.getContext('2d');
  if (!g) return null;
  g.globalAlpha = alpha * 0.22;
  g.drawImage(halo, 0, 0, nw, nh);
  g.globalAlpha = alpha;
  g.drawImage(main, 0, 0, nw, nh);
  byKey.set(key, c);
  return c;
}

// Draw img (w x h, centered at dx,dy minus srcOff) masked to a feathered
// disc of radius radiusFrac * min(w,h)/2 centered on (dx,dy).
function drawFeatheredDisc(ctx, img, w, h, dx, dy, radiusFrac, opts = {}) {
  const { rot = 0, scale = 1, alpha = 1, srcOffX = 0, srcOffY = 0, feather = 0.62, overlap = false } = opts;
  const halfMin = Math.min(w, h) / 2;
  const cxFrac = srcOffX / halfMin;
  const cyFrac = srcOffY / halfMin;
  // Overlap halo: bake halo + main disc into one cached canvas when available
  // (cuts boss backing/core blit pixels in half with pixel-equivalent output).
  const baked = overlap ? featheredOverlapSprite(img, radiusFrac, cxFrac, cyFrac, feather, alpha) : null;
  if (baked) {
    const src = getPrescaledSprite(baked, w * Math.abs(scale), h * Math.abs(scale));
    if (!rot && scale === 1) {
      ctx.drawImage(src, dx - w / 2 - srcOffX, dy - h / 2 - srcOffY, w, h);
    } else {
      ctx.save();
      if (dx || dy) ctx.translate(dx, dy);
      if (rot) ctx.rotate(rot);
      if (scale !== 1) ctx.scale(scale, scale);
      ctx.drawImage(src, -w / 2 - srcOffX, -h / 2 - srcOffY, w, h);
      ctx.restore();
    }
    return;
  }
  if (overlap) {
    drawFeatheredDisc(ctx, img, w, h, dx, dy, radiusFrac * 1.09,
      { rot, scale, alpha: alpha * 0.22, srcOffX, srcOffY, feather: Math.min(feather, 0.45) });
  }
  const feathered = featheredSprite(img, radiusFrac, cxFrac, cyFrac, feather);
  ctx.save();
  if (dx || dy) ctx.translate(dx, dy);
  if (rot) ctx.rotate(rot);
  if (scale !== 1) ctx.scale(scale, scale);
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  if (feathered) {
    const src = getPrescaledSprite(feathered, w * Math.abs(scale), h * Math.abs(scale));
    ctx.drawImage(src, -w / 2 - srcOffX, -h / 2 - srcOffY, w, h);
  } else {
    const src = getPrescaledSprite(img, w * Math.abs(scale), h * Math.abs(scale));
    ctx.beginPath();
    ctx.arc(0, 0, halfMin * radiusFrac, 0, TAU);
    ctx.clip();
    ctx.drawImage(src, -w / 2 - srcOffX, -h / 2 - srcOffY, w, h);
  }
  ctx.restore();
}

function flashOverlayDims(ctx, name, drawW, drawH, rot, flash, opts = {}) {
  const flashGain = getSettings().flash;
  if (flash <= 0 || flashGain <= 0) return;
  const w = spriteWhite(name);
  if (!w) return;
  // Bosses pass softEdge+inset: the full white silhouette at full size used
  // to fill sector gaps and outline the feathered backing/inner disc rim in
  // the hurt state. Feathering the silhouette, insetting it inside the body
  // and lowering alpha keeps the hit read without revealing the disc edge.
  const { softEdge = 0, inset = 1, alphaScale = 1 } = opts;
  const img = softEdge ? (featheredSprite(w, softEdge, 0, 0, 0.28) || w) : w;
  const src = getPrescaledSprite(img, drawW * inset, drawH * inset);
  ctx.save();
  ctx.globalAlpha = clamp(flash * flashGain, 0, 1) * 0.62 * alphaScale;
  ctx.rotate(rot);
  ctx.drawImage(src, -drawW * 0.5 * inset, -drawH * 0.5 * inset, drawW * inset, drawH * inset);
  ctx.restore();
}
const BOSS_FLASH = { softEdge: 1.05, inset: 0.92, alphaScale: 0.58 };

function flashOverlay(ctx, name, size, rot, flash, customWhite = null, maxAlpha = 0.62) {
  const flashGain = getSettings().flash;
  if (flash <= 0 || flashGain <= 0) return;
  const w = customWhite || spriteWhite(name);
  if (!w) return;
  const natW = w.naturalWidth || w.width || 1;
  const natH = w.naturalHeight || w.height || 1;
  const drawW = customWhite ? size : size * (natW / natH);
  const src = getPrescaledSprite(w, drawW, size);
  ctx.save();
  ctx.globalAlpha = clamp(flash * flashGain, 0, 1) * maxAlpha;
  ctx.rotate(rot);
  ctx.drawImage(src, -drawW / 2, -size / 2, drawW, size);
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

// Scratch buffers reused across every tentacle: zero per-frame allocation
// (was ~500 objects + 24 polygon fills per Drifter per frame).
const _tentX = new Float32Array(96), _tentY = new Float32Array(96);
const _tentNX = new Float32Array(96), _tentNY = new Float32Array(96);
const TENTACLE_LAYERS = [
  [1.0, 'rgba(92, 48, 172, 0.56)'],
  [0.58, 'rgba(156, 108, 238, 0.78)'],
  [0.24, 'rgba(224, 198, 255, 0.88)'],
];

function drawTaperedTentacle(ctx, pts, rootWidth, layers, subdiv = 3) {
  const n = pts.length;
  if (n < 2) return;
  let m = 0;
  for (let i = 0; i < n - 1 && m < 94; i++) {
    const p1 = pts[i], p2 = pts[i + 1];
    const p0x = i > 0 ? pts[i - 1].x : 2 * pts[0].x - pts[1].x;
    const p0y = i > 0 ? pts[i - 1].y : 2 * pts[0].y - pts[1].y;
    const p3x = i + 2 < n ? pts[i + 2].x : 2 * pts[n - 1].x - pts[n - 2].x;
    const p3y = i + 2 < n ? pts[i + 2].y : 2 * pts[n - 1].y - pts[n - 2].y;
    for (let k = 0; k < subdiv; k++) {
      const t = k / subdiv, t2 = t * t, t3 = t2 * t;
      _tentX[m] = 0.5 * ((2 * p1.x) + (-p0x + p2.x) * t + (2 * p0x - 5 * p1.x + 4 * p2.x - p3x) * t2 + (-p0x + 3 * p1.x - 3 * p2.x + p3x) * t3);
      _tentY[m] = 0.5 * ((2 * p1.y) + (-p0y + p2.y) * t + (2 * p0y - 5 * p1.y + 4 * p2.y - p3y) * t2 + (-p0y + 3 * p1.y - 3 * p2.y + p3y) * t3);
      m++;
    }
  }
  _tentX[m] = pts[n - 1].x; _tentY[m] = pts[n - 1].y; m++;
  for (let j = 0; j < m; j++) {
    const a = Math.max(0, j - 1), b = Math.min(m - 1, j + 1);
    const dx = _tentX[b] - _tentX[a], dy = _tentY[b] - _tentY[a];
    const d = Math.hypot(dx, dy) || 1;
    _tentNX[j] = -dy / d; _tentNY[j] = dx / d;
  }
  const last = m - 1;
  for (let li = 0; li < layers.length; li++) {
    const widthMul = layers[li][0];
    ctx.beginPath();
    for (let j = 0; j < m; j++) {
      const w = rootWidth * widthMul * Math.pow(1 - j / last, 1.65);
      const x = _tentX[j] + _tentNX[j] * w, y = _tentY[j] + _tentNY[j] * w;
      if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let j = last - 1; j >= 0; j--) {
      const w = rootWidth * widthMul * Math.pow(1 - j / last, 1.65);
      ctx.lineTo(_tentX[j] - _tentNX[j] * w, _tentY[j] - _tentNY[j] * w);
    }
    ctx.closePath();
    ctx.fillStyle = layers[li][1];
    ctx.fill();
  }
}

// ---------- Per-entity rig state ----------
let rigSerial = 1;
// Splitmix-style 32-bit hash: three decorrelated [0,1) streams per entity so
// phase, tempo and micro-motion never move in lockstep across a swarm (the old
// code derived all of them from one 16-bit value, so phase and freqMul were
// perfectly correlated and tempo spread was only +-10%).
function hash01(n) {
  let x = (n >>> 0) || 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

export function rigState(entity) {
  if (!entity._rig) {
    const serial = (rigSerial = (rigSerial * 1664525 + 1013904223) >>> 0);
    // Fold in spawn identity (seed/wobble/position) so the desync is stable
    // per entity even if first-draw order changes between frames/runs.
    const identity = Math.round(((entity.seed ?? 0) * 7919 + (entity.wobble ?? 0) * 104729
      + (entity.x ?? 0) * 31 + (entity.y ?? 0) * 17)) >>> 0;
    const h1 = hash01(serial ^ identity);
    const h2 = hash01(serial ^ Math.imul(identity + 1, 0x85ebca6b));
    const h3 = hash01(serial ^ Math.imul(identity + 2, 0xc2b2ae35));
    const det = h1;
    const randPhase = h1 * TAU;
    const phase2 = h2 * TAU;              // independent secondary idle phase
    const freqMul = 0.82 + hash01(serial ^ Math.imul(identity + 3, 0x27d4eb2f)) * 0.40; // 0.82..1.22
    const microFreq = 1.6 + h3 * 1.7;     // per-entity micro-motion rate (rad/s of rig.t)
    const ampMul = 0.78 + h3 * 0.5;       // subtle per-entity amplitude spread
    const shardSpecs = [
      { speed: 0.68, ecc: 0.88, tilt: 0.25, rMul: 0.66, k: 34, c: 5.2, sizeMul: 0.36 },
      { speed: 1.05, ecc: 0.96, tilt: -0.4, rMul: 0.58, k: 52, c: 6.6, sizeMul: 0.30 },
      { speed: -0.58, ecc: 0.82, tilt: 0.6, rMul: 0.72, k: 26, c: 4.5, sizeMul: 0.33 },
      { speed: 0.86, ecc: 0.92, tilt: -0.8, rMul: 0.62, k: 44, c: 6.0, sizeMul: 0.28 },
      { speed: 1.24, ecc: 0.85, tilt: 0.15, rMul: 0.69, k: 30, c: 4.9, sizeMul: 0.32 },
    ];
    const [openInit, openK, openC] = OPEN_SPRING_SPECS.player;
    const playerOpen = new Spring(openInit, openK, openC);
    entity._rig = {
      t: h3 * 17.3 + det * 6,
      phase: randPhase,
      phase2,
      microFreq,
      ampMul,
      freqMul,
      lastX: entity.x, lastY: entity.y,
      vx: 0, vy: 0, speed: 0, prevSpeed: 0, peakSpeed: 0, wasStopping: false,
      lagX: 0, lagY: 0,
      bossLagX: 0, bossLagY: 0,
      lagSpringX: new Spring(0, 46, 4.9),
      lagSpringY: new Spring(0, 46, 4.9),
      organX: new Spring(0, 26, 2.8),
      organY: new Spring(0, 26, 2.8),
      heading: 0, angVel: 0, accelStretch: 0,
      open: playerOpen,
      openSprings: { player: playerOpen },
      rotSprings: null,
      corePulse: new Spring(1, 125, 11),
      coreDilate: new Spring(1, 72, 10.5),
      coreDilateTarget: 1,
      petalRecoil: Array.from({ length: 8 }, () => ({ val: 0, snap: 0, dir: 1 })),
      fireHold: 0, atkKick: 0, atkStale: 0, lastAtkTimer: undefined,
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
      darterPrevHeading: undefined, darterAngVel: 0,
      phaseMorph: null,
      hitTimer: -1, hitAngle: 0, hitAmp: 1, lastFlash: 0,
    };
  }
  return entity._rig;
}

function trackVelocity(rig, e, dt, fallbackKind = null) {
  if (dt <= 0) return rig.speed;
  const sdt = Math.min(dt, 0.05);
  // Clamp: viewport-culled enemies skip draw (rig update) while off-camera,
  // so re-entry would otherwise read as a teleport velocity spike.
  const instVx = clamp((e.x - rig.lastX) / sdt, -1400, 1400);
  const instVy = clamp((e.y - rig.lastY) / sdt, -1400, 1400);
  rig.prevSpeed = rig.speed;
  const velAlpha = 1 - Math.exp(-sdt * 32);
  rig.vx = lerp(rig.vx, instVx, velAlpha);
  rig.vy = lerp(rig.vy, instVy, velAlpha);
  rig.lastX = e.x; rig.lastY = e.y;
  const speed = Math.hypot(rig.vx, rig.vy);
  rig.speed = speed;

  // Underdamped inertia lag spring: trails behind during motion and overshoots forward on hard stop.
  const tier = massTier(e, fallbackKind);
  const lagMul = LAG_MUL[tier];
  const targetLagX = clamp(-rig.vx * 0.04, -22, 22) * lagMul;
  const targetLagY = clamp(-rig.vy * 0.04, -22, 22) * lagMul;
  const decel = (rig.prevSpeed - speed) / sdt;
  if (speed > (rig.peakSpeed || 0)) rig.peakSpeed = speed;
  else if (decel <= 80 || speed < 15) {
    rig.peakSpeed = (rig.peakSpeed || 0) * Math.exp(-sdt * (speed < 15 ? 10 : 2.5));
  }
  rig.stopKickCd = Math.max(0, (rig.stopKickCd || 0) - sdt);
  // True rising-edge stop trigger with cooldown: fires once as speed drops into
  // a stop (frame-rate independent, proportional to pre-brake speed).
  const peak = rig.peakSpeed || rig.prevSpeed;
  const stopping = decel > 170 && rig.prevSpeed > 45 && speed <= Math.min(peak * 0.45, 220);
  if (stopping && !rig.wasStopping && rig.stopKickCd <= 0) {
    rig.stopKickCd = 0.22;
    const dirX = Math.cos(rig.heading), dirY = Math.sin(rig.heading);
    const kick = clamp(Math.min(decel * 0.075, peak * 0.42), 0, 106) * lagMul;
    rig.lagSpringX.kick(dirX * kick);
    rig.lagSpringY.kick(dirY * kick);
    rig.brakeOver.kick(clamp(decel * 0.0022, 0, 1.8));
  }
  rig.wasStopping = stopping;
  // Lag output rate-limited to 1.7px/frame at 60Hz (scaled by dt): spring
  // pops read as smooth weight shift, not teleporting innards.
  const maxLagStep = 1.7 * (sdt * 60);
  const nextLagX = rig.lagSpringX.step(targetLagX, sdt);
  const nextLagY = rig.lagSpringY.step(targetLagY, sdt);
  rig.lagX = (rig.lagX || 0) + clamp(nextLagX - (rig.lagX || 0), -maxLagStep, maxLagStep);
  rig.lagY = (rig.lagY || 0) + clamp(nextLagY - (rig.lagY || 0), -maxLagStep, maxLagStep);

  const prevHeading = rig.heading;
  if (speed > 20) {
    rig.heading = angLerp(rig.heading, Math.atan2(rig.vy, rig.vx), 1 - Math.exp(-sdt * turnRateFor(e, fallbackKind)));
  }
  if (fallbackKind !== 'darter' && e?.kind !== 'darter') {
    rig.angVel = lerp(rig.angVel, angDiff(prevHeading, rig.heading) / sdt, 0.35);
  }
  // Acceleration + sustained travel stretch: body elongates along heading when
  // speeding up or cruising on WASD, compresses when braking. Pure helper
  // exported for tests; dash already elongates separately so sustained term is
  // skipped while dashing.
  const dashing = (e?.dashTimer ?? e?.dashTime ?? 0) > 0;
  rig.accelStretch = stepAccelStretch(rig.accelStretch, speed, rig.prevSpeed, sdt, { dashing });
  return speed;
}

export function stepAccelStretch(cur, speed, prevSpeed, dt, { dashing = false } = {}) {
  const stretchCur = cur || 0;
  if (!(dt > 0)) return stretchCur;
  const sdt = Math.min(dt, 0.05);
  const accelTerm = ((speed - prevSpeed) / sdt) / 1750;
  const speedFrac = dashing ? 0 : clamp(speed / 265, 0, 1.2);
  const stretchTarget = clamp(accelTerm + 0.18 * speedFrac, -0.16, 0.28);
  const growing = Math.abs(stretchTarget) > Math.abs(stretchCur)
    || (stretchTarget * stretchCur < 0 && Math.abs(stretchTarget) > 0.03);
  const stretchRate = growing ? 10 : 7;
  const next = lerp(stretchCur, stretchTarget, 1 - Math.exp(-sdt * stretchRate));
  return Math.abs(next) < 0.0015 && Math.abs(stretchTarget) < 0.0015 ? 0 : next;
}

// Subtle per-entity idle micro-motion, applied to individual parts (never as
// whole-sprite translation/rotation). Golden-angle salt decorrelates parts.
function micro(rig, salt = 0) {
  return Math.sin(rig.t * rig.microFreq + rig.phase2 + salt * 2.39996) * rig.ampMul;
}

// Attack anticipation from a countdown fire timer: 0 until `window` seconds
// before the shot, easing to 1 at the shot. Pure part exported for tests.
export function attackCharge(timer, window) {
  if (timer === undefined || timer === null || !(window > 0)) return 0;
  if (timer <= 0) return 1;
  if (timer >= window) return 0;
  const u = 1 - timer / window;
  return u * u * (3 - 2 * u);
}

// Rig wrapper: some timers sit at/below 0 while out of range (spitter/rooter
// only fire in range), which would pin the anticipation pose forever. Track
// how long the timer has been stale-negative and relax the pose; a timer
// reset (shot fired) arms atkKick for a one-frame recoil impulse.
function trackAttack(rig, timer, window, dt) {
  if (timer === undefined || timer === null) return 0;
  if (rig.lastAtkTimer !== undefined && timer > rig.lastAtkTimer + 0.5) {
    rig.atkKick = 1;
    rig.atkStale = 0;
  }
  rig.lastAtkTimer = timer;
  if (timer <= 0) rig.atkStale += Math.max(dt, 0);
  else rig.atkStale = 0;
  const staleFade = rig.atkStale > 0.22 ? Math.exp(-(rig.atkStale - 0.22) * 7) : 1;
  return attackCharge(timer, window) * staleFade;
}

function decayAtkKick(rig, dt) {
  const k = rig.atkKick;
  if (dt > 0) rig.atkKick *= Math.exp(-dt * 9);
  return k;
}

// Late-charge tremor: tiny part-level jitter in the last ~30% before firing,
// readable on a grey background with FX off (geometry, not glow).
function chargeTremor(rig, charge) {
  return charge > 0.7 ? Math.sin(rig.t * 61 + rig.phase2) * (charge - 0.7) * 0.05 : 0;
}

// ---------- Player: mechanical energy flower ----------
// Directional petal response to aim: petals near the aim axis flare open
// (push out + splay away from the axis), opposite petals tuck in. Pure and
// exported so the geometry can be unit-checked without a canvas.
export function petalAimResponse(diff) {
  const w = Math.cos(diff); // 1 = on aim, -1 = opposite
  const near = Math.max(0, w);
  const far = Math.max(0, -w);
  return {
    flare: near * near,          // outward push weight
    splay: Math.sign(diff) * near * near, // rotation away from aim axis
    tuck: far * far,             // inward push weight
  };
}

// Pure helper: push shard spring target outward from player clear-zone based
// on current spring offset so spring state stays continuous (zero pop when
// clear ends). Caller can pass a scratch `out` object to avoid allocation.
const _shardTarget = { x: 0, y: 0 };
export function shardAvoidanceTarget(px, py, sx, sy, targetX, targetY, size, clear, fallbackAngle = 0, out = { x: 0, y: 0 }) {
  out.x = targetX;
  out.y = targetY;
  if (!(clear > 0)) return out;
  const ox = sx - px, oy = sy - py;
  const od = Math.hypot(ox, oy);
  const minOff = size * (0.64 + 0.18 * clear);
  const tox = targetX - px, toy = targetY - py;
  const tod = Math.hypot(tox, toy);
  if (od < minOff || tod < minOff) {
    const ang = od > 1e-4 ? Math.atan2(oy, ox) : (tod > 1e-4 ? Math.atan2(toy, tox) : fallbackAngle);
    const deficit = Math.max(0, minOff - od);
    const desiredDist = Math.max(tod, minOff + deficit * 0.55);
    const blend = Math.min(1, clear * 1.6);
    out.x = lerp(targetX, px + Math.cos(ang) * desiredDist, blend);
    out.y = lerp(targetY, py + Math.sin(ang) * desiredDist, blend);
  }
  return out;
}

// Pure helper: softly cap shard spring target offset toward player during dash
// so cohesion acts through spring physics (no draw-layer offset mismatch/pop).
// Caller can pass a scratch `out` object (including in-place) to avoid allocation.
export function dashCohesionTarget(px, py, tx, ty, size, out = { x: 0, y: 0 }) {
  const ox = tx - px;
  const oy = ty - py;
  const d = Math.hypot(ox, oy);
  const maxOff = size * 0.62;
  if (maxOff > 0 && d > maxOff) {
    const soft = maxOff + (d - maxOff) * 0.18;
    const scale = soft / d;
    out.x = px + ox * scale;
    out.y = py + oy * scale;
  } else {
    out.x = tx;
    out.y = ty;
  }
  return out;
}

// Player body recoil tuning: visual-only reverse displacement during sustained
// fire locked cleanly into the 4-8px band at normal gameplay size (75.6px).
export const PLAYER_RECOIL = {
  maxPx: 8.0,
  sizeFrac: 0.105,
  sustainedFloor: 0.62,
  snapDuration: 0.055,
  snapRate: 78,
  firingDecayRate: 8.5,
  releaseDecayRate: 9.0,
};

export function stepPlayerRecoil(rig, dt, { firing = false, fired = false, firedCount = 1, aim = 0 } = {}) {
  if (fired) {
    rig.recoilSnap = PLAYER_RECOIL.snapDuration;
    rig.recoilGain = Math.min(1.05, 0.90 + 0.05 * (firedCount || 1));
    rig.recoilDirX = Math.cos(aim);
    rig.recoilDirY = Math.sin(aim);
  } else if (firing) {
    rig.recoilDirX = Math.cos(aim);
    rig.recoilDirY = Math.sin(aim);
  }
  if (dt > 0) {
    if (rig.recoilSnap > 0) {
      rig.recoilSnap = Math.max(0, rig.recoilSnap - dt);
      rig.recoilVal = lerp(rig.recoilVal || 0, rig.recoilGain || 0.95, 1 - Math.exp(-dt * PLAYER_RECOIL.snapRate));
    } else {
      const hold = rig.fireHold !== undefined ? rig.fireHold : (firing ? 1 : 0);
      const floor = firing ? PLAYER_RECOIL.sustainedFloor * hold : 0;
      const rate = firing ? PLAYER_RECOIL.firingDecayRate : PLAYER_RECOIL.releaseDecayRate;
      rig.recoilVal = lerp(rig.recoilVal || 0, floor, 1 - Math.exp(-dt * rate));
      if (!firing && rig.recoilVal < 0.002) rig.recoilVal = 0;
    }
  }
  return rig.recoilVal || 0;
}

export function playerRecoilOffsetPx(recoilVal, size = 75.6) {
  if (!(recoilVal > 0.002) || !(size > 0)) return 0;
  return Math.min(PLAYER_RECOIL.maxPx, recoilVal * size * PLAYER_RECOIL.sizeFrac);
}

// Pure rotationally symmetric player recoil transform: displacement strictly
// opposite the recoil unit vector and squash/bulge strictly along that axis.
export function computePlayerRecoilTransform(recoilVal, recoilDirX = 1, recoilDirY = 0, size = 75.6) {
  const recoilPx = playerRecoilOffsetPx(recoilVal, size);
  const mag = Math.hypot(recoilDirX || 0, recoilDirY || 0);
  const ux = mag > 1e-6 ? recoilDirX / mag : 1;
  const uy = mag > 1e-6 ? recoilDirY / mag : 0;
  const angle = Math.atan2(uy, ux);
  if (!(recoilPx > 0)) {
    return { active: false, recoilPx: 0, dx: 0, dy: 0, angle, scaleAlong: 1, scalePerp: 1 };
  }
  const rv = recoilVal || 0;
  return {
    active: true,
    recoilPx,
    dx: -ux * recoilPx,
    dy: -uy * recoilPx,
    angle,
    scaleAlong: 1 - rv * 0.14,
    scalePerp: 1 + rv * 0.10,
  };
}

// Pure rotationally symmetric movement lean + cruise/acceleration stretch
// applied strictly in the heading frame (identical across E/W/N/S and diagonals).
export function computePlayerMoveTransform(speed, heading = 0, accelStretch = 0) {
  const spd = Math.max(0, speed || 0);
  const lean = clamp(spd / 850, 0, 0.22);
  const stretch = accelStretch || 0;
  const scaleAlong = (1 + lean * 0.22) * (1 + stretch);
  const scalePerp = (1 - lean * 0.12) * (1 - stretch * 0.55);
  const active = Math.abs(scaleAlong - 1) > 1e-4 || Math.abs(scalePerp - 1) > 1e-4;
  return {
    active,
    angle: heading || 0,
    lean,
    scaleAlong,
    scalePerp,
  };
}

export function drawRiggedPlayer(ctx, world, p, dt, opts = {}) {
  const img = sprite('player');
  if (!img) return false;
  const rig = rigState(p);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, p, dt, 'player');
  const hit = stepHit(rig, p, dt, opts, 'player');
  const size = p.radius * 2 * 2.7;
  const aim = p.aimAngle ?? rig.heading;
  const dashing = (p.dashTimer ?? p.dashTime ?? 0) > 0;

  const openTargetRaw = dashing ? 0.06 : 0.46 + clamp(speed / 420, 0, 0.36)
    + Math.sin(rig.t * 1.9 + rig.phase) * 0.085;
  // Rate-limit the target itself: dash toggled it binary and petals jumped
  // ~14px in one frame before the spring could smooth it.
  if (rig.openTargetSm === undefined) rig.openTargetSm = openTargetRaw;
  if (dt > 0) {
    const maxStep = dt * 2.6;
    rig.openTargetSm += clamp(openTargetRaw - rig.openTargetSm, -maxStep, maxStep);
  }
  const openSpring = getOpenSpring(rig, 'player');
  const open = openSpring.step(rig.openTargetSm, dt);
  rig.corePulse.step(1 + Math.sin(rig.t * 3.0 + rig.phase) * 0.065, dt);

  // Sustained-fire hold: rises within ~2 frames of firing starting (and
  // instantly on a shot) so petals answer the trigger with no input delay,
  // then relaxes over ~0.35s after release. Aim is read live every frame,
  // so sweeping aim drags the flare/tuck pattern around with it.
  if (opts.fired) rig.fireHold = Math.max(rig.fireHold, 0.85);
  if (dt > 0) {
    const target = opts.firing ? 1 : 0;
    const rate = opts.firing ? 26 : 5.5;
    rig.fireHold = lerp(rig.fireHold, target, 1 - Math.exp(-dt * rate));
    if (!opts.firing && rig.fireHold < 0.003) rig.fireHold = 0;
  } else if (opts.firing) {
    rig.fireHold = Math.max(rig.fireHold, 0.6);
  }
  const fireHold = rig.fireHold;

  // Asymmetric recoil (fast-out ~55ms, sustained 4-8px reverse brace while
  // firing, smooth spring-back on release). Drives body kickback, petal
  // snap-flare, emitter punch, core squeeze, and shard shock independently
  // of the slow organic openSpring (k=20). Visual-only: never mutates p.x/p.y.
  stepPlayerRecoil(rig, dt, {
    firing: Boolean(opts.firing),
    fired: Boolean(opts.fired),
    firedCount: opts.firedCount || 1,
    aim,
  });
  if (opts.fired) {
    rig.corePulse.kick(-3.4);
    openSpring.kick(1.6);
    // Kick closest 3-4 petals around aim angle asymmetrically. Petal i's world
    // angle is (i/8)*TAU + outerRotBase, and outerRotBase includes rig.phase
    // -- omitting it (the old bug) kicked petals rotated `phase` away from aim.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + rig.t * 0.18 + rig.phase;
      const diff = angDiff(a, aim);
      const d = Math.abs(diff);
      if (d < 1.15) {
        const w = Math.cos((d / 1.15) * Math.PI * 0.5);
        rig.petalRecoil[i].snap = 0.052 * (0.45 + 0.55 * w);
        rig.petalRecoil[i].dir = diff >= 0 ? 1 : -1; // splay away from aim axis
      }
    }
    // Brief radial + directional shock kick to floating shards.
    for (const s of rig.shards) {
      s.radius.kick(2.9);
      if (s.inited) {
        s.wx.kick(-rig.recoilDirX * size * 2.2);
        s.wy.kick(-rig.recoilDirY * size * 2.2);
      }
    }
  }
  if (dt > 0) {
    for (let i = 0; i < 8; i++) {
      const pr = rig.petalRecoil[i];
      if (pr.snap > 0) {
        pr.snap = Math.max(0, pr.snap - dt);
        pr.val = lerp(pr.val, 1.0, 1 - Math.exp(-dt * 75));
      } else {
        pr.val *= Math.exp(-dt * 7.5);
      }
    }
  }

  // World-space spring-lag independent floating shards (drawn behind body).
  const recoilTf = computePlayerRecoilTransform(rig.recoilVal, rig.recoilDirX, rig.recoilDirY, size);
  ctx.save();
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  const clear = clamp((Math.abs(rig.accelStretch) - 0.03) / 0.17, 0, 1) * (dashing ? 0.3 : 1);
  for (let i = 0; i < rig.shards.length; i++) {
    const s = rig.shards[i];
    if (dt > 0) s.angle += dt * s.speed * (dashing ? 1.15 : 1);
    const r = Math.min(s.radius.step(dashing ? 0.60 : 1.0, dt), dashing ? 0.68 : 1.28) * size * s.rMul;
    const localX = Math.cos(s.angle) * r;
    const localY = Math.sin(s.angle) * r * s.ecc;
    const ct = Math.cos(s.tilt), st = Math.sin(s.tilt);
    const targetX = p.x + localX * ct - localY * st + recoilTf.dx * 0.55;
    const targetY = p.y + localX * st + localY * ct + recoilTf.dy * 0.55;
    if (!s.inited || Math.hypot(targetX - s.wx.x, targetY - s.wy.x) > size * 3.5) {
      s.wx.x = targetX; s.wx.v = 0;
      s.wy.x = targetY; s.wy.v = 0;
      s.inited = true;
    }
    const adj = shardAvoidanceTarget(p.x, p.y, s.wx.x, s.wy.x, targetX, targetY, size, clear, s.angle, _shardTarget);
    if (dashing) dashCohesionTarget(p.x, p.y, adj.x, adj.y, size, adj);
    const wx = s.wx.step(adj.x, dt);
    const wy = s.wy.step(adj.y, dt);
    ctx.save();
    ctx.translate(wx, wy);
    const spin = s.angle + rig.t * (0.45 + i * 0.16);
    sector(ctx, img, size * s.sizeMul, -0.48, 0.48, 0.28, 1.0, spin, 0, true);
    ctx.restore();
    if (opts.skeleton) dot(ctx, wx, wy, '#7df9ff');
  }
  ctx.restore();

  // Main flower body with directional hit squash + symmetric recoil punch.
  ctx.save();
  ctx.translate(p.x, p.y);
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);

  // Rotationally symmetric recoil kickback along -recoilDir (4-8px sustained band) + axis compression.
  if (recoilTf.active) {
    ctx.translate(recoilTf.dx, recoilTf.dy);
    ctx.rotate(recoilTf.angle);
    ctx.scale(recoilTf.scaleAlong, recoilTf.scalePerp);
    ctx.rotate(-recoilTf.angle);
  }

  // Rotationally symmetric movement lean + acceleration/cruise stretch along heading axis.
  const moveTf = computePlayerMoveTransform(speed, rig.heading, rig.accelStretch);
  if (moveTf.active) {
    ctx.rotate(moveTf.angle);
    ctx.scale(moveTf.scaleAlong, moveTf.scalePerp);
    ctx.rotate(-moveTf.angle);
  }

  // Clamped layered lag: wider outer-to-core spread (0.78 / 0.44 / 0.20) for
  // clearly readable relative motion while the widened feathered body underlay
  // rides the midpoint (0.54) so no black crescent can open on hard stops/dashes.
  const lagMag = Math.hypot(rig.lagX, rig.lagY);
  const lagCap = size * 0.15;
  const lagScale = lagMag > lagCap ? lagCap / lagMag : 1;
  const lagX = rig.lagX * lagScale;
  const lagY = rig.lagY * lagScale;
  const hl = computeHitLayerOffsets(rig, size, rig.hitAmp, 0.55);

  // Feathered body underlay: gaps between petal layers show body tone,
  // never a dark seam or background crescent (all states incl. dash/hit).
  drawFeatheredDisc(ctx, img, size, size, lagX * 0.54 + hl.innerX * 0.5, lagY * 0.54 + hl.innerY * 0.5, 0.86, { alpha: 0.94, feather: 0.68 });

  // Outer 8 petals: slow clockwise rotation + inertia lag + recoil flare (immediate hit response).
  const outerRotBase = rig.t * 0.18 + rig.phase;
  ctx.save();
  ctx.translate(lagX * 0.78 + hl.outerX, lagY * 0.78 + hl.outerY);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const wave = Math.sin(rig.t * 2.2 + i * 0.9 + rig.phase) * 0.055
      + micro(rig, i) * 0.012;
    const rv = rig.petalRecoil[i].val;
    // Sustained fire: aim-side petals flare open, opposite petals tuck in.
    // On shot: front petals snap back + splay wide while flank/rear petals
    // briefly flare outward (fast recoil kick independent of slow openSpring).
    const aimResp = petalAimResponse(angDiff(a + outerRotBase, aim));
    const push = (open - 0.46) * size * 0.12 - rv * size * 0.135
      + rig.recoilVal * size * 0.055 * (1 - aimResp.flare)
      + fireHold * size * (aimResp.flare * 0.062 - aimResp.tuck * 0.046);
    sector(ctx, img, size, a - TAU / 16 - 0.035, a + TAU / 16 + 0.035, 0.48, 1.03,
      outerRotBase + wave + rig.petalRecoil[i].dir * rv * 0.16
      + fireHold * aimResp.splay * 0.12, push);
  }
  ctx.restore();
  if (opts.skeleton) {
    for (let i = 0; i < 8; i++) {
      const pa = (i / 8) * TAU + outerRotBase;
      dot(ctx, Math.cos(pa) * size * 0.48, Math.sin(pa) * size * 0.48, '#ffd166');
    }
  }

  // Subtle dark ring separator so counter-rotating inner petals read sharply even with FX off.
  ctx.save();
  ctx.translate(lagX * 0.50 + hl.innerX, lagY * 0.50 + hl.innerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  ctx.strokeStyle = 'rgba(6, 22, 42, 0.45)';
  ctx.lineWidth = Math.max(1.2, size * 0.022);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.27, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Inner 8 petals: CLEARLY visible faster counter-rotation (-0.88 rad/s vs +0.18 outer) + 0.04s delayed hit shift.
  const innerRotBase = -rig.t * 0.88 - rig.phase * 1.3;
  const innerBreathe = Math.sin(rig.t * 2.5 + rig.phase + Math.PI) * size * 0.022;
  ctx.save();
  ctx.translate(lagX * 0.44 + hl.innerX, lagY * 0.44 + hl.innerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const wave = Math.sin(rig.t * 3.4 + i * 1.1 + rig.phase) * 0.06
      + micro(rig, i + 8) * 0.014;
    // Inner ring echoes the aim response at smaller amplitude, on its own
    // counter-rotating angles, so the flare reads through both layers.
    const aimResp = petalAimResponse(angDiff(a + innerRotBase, aim));
    const push = (open - 0.46) * size * 0.055 + innerBreathe - rig.recoilVal * size * 0.065
      + fireHold * size * (aimResp.flare * 0.036 - aimResp.tuck * 0.028);
    sector(ctx, img, size * 0.94, a - TAU / 16 - 0.02, a + TAU / 16 + 0.02, 0.24, 0.60,
      innerRotBase + wave + fireHold * aimResp.splay * 0.07, push);
  }
  ctx.restore();
  if (opts.skeleton) {
    for (let i = 0; i < 8; i++) {
      const pa = (i / 8) * TAU + innerRotBase;
      dot(ctx, Math.cos(pa) * size * 0.28, Math.sin(pa) * size * 0.28, '#ff77aa');
    }
  }

  // Compact circular-clipped energy core (doesn't cover inner petals; pulses + mechanical aperture + 0.08s delayed hit shift).
  // Dark collar + luminous bright cyan-white core (target value ~185, focus contrast >= 2) so player always wins over enemies.
  const coreScale = Math.max(rig.corePulse.x * (1 - rig.recoilVal * 0.18), dashing ? 1.14 : 0.94);
  ctx.save();
  ctx.translate(lagX * 0.20 + hl.coreX, lagY * 0.20 + hl.coreY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.core);
  fillUnitRadial(ctx, unitRadial(ctx, 'player-core-collar', GRAD_STOPS.playerCoreCollar), size * 0.245);
  fillUnitRadial(ctx, unitRadial(ctx, 'player-core', GRAD_STOPS.playerCore), size * 0.18);
  circleCrop(ctx, img, size, 0.31, 0, 0, coreScale, rig.t * 0.65);
  fillUnitRadial(ctx, unitRadial(ctx, 'player-core-bright', GRAD_STOPS.playerCoreBright), size * 0.195 * coreScale, 0.96);
  ctx.strokeStyle = PLAYER_ART_BASELINE.collarColor;
  ctx.lineWidth = Math.max(1.5, size * 0.022);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.185 * coreScale, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  const dm = size * 0.075 * coreScale;
  ctx.beginPath();
  ctx.moveTo(0, -dm);
  ctx.lineTo(dm * 0.78, 0);
  ctx.lineTo(0, dm);
  ctx.lineTo(-dm * 0.78, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Aim emitter petal: extends forward on fire and snaps back cleanly.
  ctx.save();
  ctx.translate(lagX * 0.58 + hl.outerX, lagY * 0.58 + hl.outerY);
  const emitterPush = (opts.firing ? size * 0.045 : 0) - rig.recoilVal * size * 0.14;
  sector(ctx, img, size * 1.02, -0.28, 0.28, 0.54, 1.02, aim, emitterPush, true);
  ctx.restore();

  // Evolution stage 1..4 visual layers driven by evolutionStage() & dominantSchool().
  const stage = evolutionStage(p);
  const dom = dominantSchool(p.build);
  const evoColor = dom && SCHOOLS[dom] ? SCHOOLS[dom].color : '#67e8f9';
  if (stage >= 1) {
    ctx.save();
    // Stage 1 (萌芽): school-tinted luminous inner halo + orbiting crystal buds.
    ctx.strokeStyle = evoColor;
    ctx.globalAlpha = (opts.alpha ?? 1) * (0.35 + stage * 0.12);
    ctx.lineWidth = 1.4 + stage * 0.4;
    ctx.beginPath();
    ctx.arc(0, 0, size * (0.34 + Math.sin(rig.t * 3.2) * 0.015), 0, TAU);
    ctx.stroke();

    const budCount = stage >= 4 ? 6 : stage >= 2 ? 4 : 2;
    const budR = size * (0.50 + stage * 0.045);
    const tipY = -size * (0.055 + stage * 0.01);
    const sideX = size * 0.03;
    const botY = size * 0.04;
    ctx.fillStyle = evoColor;
    ctx.globalAlpha = (opts.alpha ?? 1) * 0.85;
    ctx.beginPath();
    for (let i = 0; i < budCount; i++) {
      const a = rig.t * (1.2 + stage * 0.25) + (i / budCount) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      const bx = ca * budR, by = sa * budR;
      // Local rotation (a + PI/2): cos = -sa, sin = ca.
      const rc = -sa, rs = ca;
      ctx.moveTo(bx - rs * tipY, by + rc * tipY);
      ctx.lineTo(bx + rc * sideX, by + rs * sideX);
      ctx.lineTo(bx - rs * botY, by + rc * botY);
      ctx.lineTo(bx - rc * sideX, by - rs * sideX);
      ctx.closePath();
    }
    ctx.fill();

    // Stage 2 (生长装甲): segmented geometric armor ring.
    if (stage >= 2) {
      ctx.strokeStyle = evoColor;
      ctx.globalAlpha = (opts.alpha ?? 1) * 0.65;
      ctx.lineWidth = 2.2;
      const segs = 6;
      const step = TAU / segs;
      const r2 = size * 0.56;
      ctx.beginPath();
      for (let i = 0; i < segs; i++) {
        const s0 = -rig.t * 0.65 + i * step;
        ctx.moveTo(Math.cos(s0) * r2, Math.sin(s0) * r2);
        ctx.arc(0, 0, r2, s0, s0 + step * 0.55);
      }
      ctx.stroke();
    }

    // Stage 3 (觉醒): dual counter-rotating energy crown arcs.
    if (stage >= 3) {
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = (opts.alpha ?? 1) * 0.55;
      ctx.lineWidth = 1.6;
      const r3 = size * 0.66;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const s0 = rig.t * 1.15 + (i / 3) * TAU;
        ctx.moveTo(Math.cos(s0) * r3, Math.sin(s0) * r3);
        ctx.arc(0, 0, r3, s0, s0 + 0.85);
      }
      ctx.stroke();
    }

    // Stage 4 (终极绽放): radiant star-bloom crest & golden outer crown.
    if (stage >= 4) {
      ctx.strokeStyle = '#fde68a';
      ctx.globalAlpha = (opts.alpha ?? 1) * (0.65 + Math.sin(rig.t * 5) * 0.2);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = rig.t * 0.45 + (i / 12) * TAU;
        const rr = i % 2 === 0 ? size * 0.78 : size * 0.60;
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Overload active overdrive visual aura.
  if ((world?.overloadActive || 0) > 0) {
    const ovFrac = Math.min(1, world.overloadActive / 3);
    ctx.save();
    ctx.strokeStyle = '#fde047';
    ctx.globalAlpha = 0.55 + Math.sin(rig.t * 14) * 0.25;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 6]);
    ctx.lineDashOffset = -rig.t * 60;
    ctx.beginPath();
    ctx.arc(0, 0, size * (0.72 + ovFrac * 0.08), 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  flashOverlay(ctx, 'player', size, 0, opts.flash ?? 0, null, PLAYER_HIT_FLASH_ALPHA);
  ctx.restore();
  return true;
}

// ---------- Drifter: jellyfish bloom ----------
export function drawRiggedDrifter(ctx, world, e, dt, opts = {}) {
  const img = sprite('drifter');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, 'drifter');
  const hit = stepHit(rig, e, dt, opts, 'drifter');
  const size = e.radius * 2 * 2.7;

  // Bell jet-propulsion pulse cycle (per-entity desynced via rig.phase).
  const cycle = ((rig.t * 0.78 + rig.phase * 0.31) % 1 + 1) % 1;
  const contract = cycle < 0.34 ? Math.sin((cycle / 0.34) * Math.PI) : 0;
  const bell = rig.bell.step(contract, dt);

  const heading = rig.heading;
  const hx = Math.cos(heading), hy = Math.sin(heading);
  const px = -hy, py = hx;

  // 8 varied asymmetric tentacles: lengthened outer ribbons + uneven inner lengths for crisp 64px silhouette.
  if (!rig.chains) {
    const specs = [
      { off: -0.92, segs: 12, lenMul: 0.168, rootW: 0.050, freq: 2.9, drag: 0.82, sway: 28, depth: 0.01 },
      { off: -0.66, segs: 9,  lenMul: 0.128, rootW: 0.054, freq: 4.5, drag: 0.83, sway: 29, depth: 0.03 },
      { off: -0.38, segs: 13, lenMul: 0.176, rootW: 0.072, freq: 2.5, drag: 0.86, sway: 24, depth: 0.05 },
      { off: -0.12, segs: 10, lenMul: 0.132, rootW: 0.078, freq: 3.9, drag: 0.86, sway: 26, depth: 0.06 },
      { off:  0.14, segs: 12, lenMul: 0.158, rootW: 0.076, freq: 5.0, drag: 0.87, sway: 27, depth: 0.06 },
      { off:  0.40, segs: 9,  lenMul: 0.124, rootW: 0.064, freq: 3.4, drag: 0.84, sway: 23, depth: 0.05 },
      { off:  0.68, segs: 11, lenMul: 0.154, rootW: 0.056, freq: 4.6, drag: 0.83, sway: 30, depth: 0.03 },
      { off:  0.94, segs: 12, lenMul: 0.162, rootW: 0.048, freq: 3.1, drag: 0.81, sway: 27, depth: 0.01 },
    ];
    rig.chainSpecs = specs.map((sp, i) => ({
      ...sp,
      phase: rig.phase + i * 2.39996, // golden-angle desync
    }));
    rig.chains = rig.chainSpecs.map((sp) => {
      // Roots distributed on the bell underside rim arc: center roots tucked
      // forward under the dome, edge roots back at the rim — not a straight
      // perpendicular bundle line. Initial direction fans outward per root.
      const axial = (0.06 - 0.14 * sp.off * sp.off - sp.depth) * size;
      const ax = e.x + hx * axial + px * sp.off * size * 0.25;
      const ay = e.y + hy * axial + py * sp.off * size * 0.25;
      const c = new Chain(ax, ay, sp.segs, size * sp.lenMul);
      const fdx = -hx + px * sp.off * 0.55;
      const fdy = -hy + py * sp.off * 0.55;
      const fd = Math.hypot(fdx, fdy) || 1;
      c.reset(ax, ay, fdx / fd, fdy / fd);
      return c;
    });
  }

  // Step tentacle chains with roots tucked firmly UP UNDER the feathered bell cavity.
  // On hit, roots follow half the bell's hit shift (staying anchored under the bell)
  // while a travelling directional hit impulse propagates down segments 1..N.
  const bellSpread = 1 + bell * 0.16;
  const jetKick = bell * 16;
  const hitDirX = Math.cos(rig.hitAngle), hitDirY = Math.sin(rig.hitAngle);
  const hitRootX = hit.active ? hitDirX * hit.offset * size * 0.5 : 0;
  const hitRootY = hit.active ? hitDirY * hit.offset * size * 0.5 : 0;
  const hitProg = (rig.hitTimer >= 0 && rig.hitTimer < 0.22) ? rig.hitTimer / 0.18 : -1;
  const hitAccel = hitProg >= 0 ? size * 26 * HIT_AMP[massTier(e, 'drifter')] : 0;
  rig.chains.forEach((chain, i) => {
    const sp = rig.chainSpecs[i];
    // Rim-arc roots (see init): axial position curves with lateral offset so
    // the bundle spreads around the bell underside instead of one line.
    const axial = size * (0.06 - 0.14 * sp.off * sp.off - sp.depth) * (1 - bell * 0.35);
    const ax = e.x + hitRootX + hx * axial + px * sp.off * size * 0.25 * bellSpread;
    const ay = e.y + hitRootY + hy * axial + py * sp.off * size * 0.25 * bellSpread;
    const spreadX = px * sp.off * 18 - hx * (14 + jetKick);
    const spreadY = py * sp.off * 18 - hy * (14 + jetKick);
    const hitAx = hitProg >= 0 ? (hitDirX + px * sp.off * 0.45) * hitAccel : 0;
    const hitAy = hitProg >= 0 ? (hitDirY + py * sp.off * 0.45) * hitAccel : 0;
    chain.step(ax, ay, dt, sp.drag, sp.sway, rig.t, sp.phase, sp.freq, spreadX, spreadY, hitAx, hitAy, hitProg);
  });

  // Draw tapered smooth-curve tentacles BEHIND the bell.
  const layers = TENTACLE_LAYERS;
  const tentSubdiv = (world?.quality || getQuality()) === 'high' ? 3 : 2;
  rig.chains.forEach((chain, i) => {
    const sp = rig.chainSpecs[i];
    drawTaperedTentacle(ctx, chain.nodes, size * sp.rootW, layers, tentSubdiv);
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
  const atlas = canBuildAtlasNow(world, img) ? getDrifterAtlas(img) : null;
  ctx.save();
  // Bell lag: dome trails the body by half the inertia lag, tentacle roots
  // stay anchored — the stretch between them is the jelly weight read.
  ctx.translate(e.x + rig.lagX * 0.5, e.y + rig.lagY * 0.5);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(heading + Math.PI / 2);

  // Soft turn skew so bell feels gelatinous instead of rigidly rotating.
  const turnFlex = clamp(rig.angVel * 0.045, -0.14, 0.14);
  ctx.transform(1, 0, turnFlex, 1, 0, 0);
  // Narrower, taller bell dome silhouette for crisp 64px jellyfish readability.
  const bellScaleX = (1 + bell * 0.17 + Math.sin(rig.t * 2.2 + rig.phase) * 0.025
    + micro(rig, 1) * 0.012) * DRIFTER_ART_BASELINE.bellAspectX;
  const bellScaleY = (1 - bell * 0.23 + Math.sin(rig.t * 3.1 + rig.phase) * 0.025
    - micro(rig, 2) * 0.012) * DRIFTER_ART_BASELINE.bellAspectY;
  ctx.scale(bellScaleX, bellScaleY);

  // Local-space liquid spring lag for gelatinous inner organ drift (stronger,
  // underdamped slosh relative to bell; jolts on hit; stays within bell dome).
  const localLagX = rig.lagX * px + rig.lagY * py;
  const localLagY = -(rig.lagX * hx + rig.lagY * hy);
  rig.organKickCd = Math.max(0, (rig.organKickCd || 0) - dt);
  if (rig.hitJustTriggered && rig.organKickCd <= 0) {
    rig.organKickCd = 0.18;
    const hitLocalX = hitDirX * px + hitDirY * py;
    const hitLocalY = -(hitDirX * hx + hitDirY * hy);
    const organKick = size * 0.85 * HIT_AMP[massTier(e, 'drifter')];
    rig.organX.kick(hitLocalX * organKick);
    rig.organY.kick(hitLocalY * organKick);
  }
  const organMaxX = size * 0.155;
  const organMaxY = size * 0.125;
  const organDriftX = clamp(rig.organX.step(clamp(localLagX * 1.15, -organMaxX, organMaxX), dt), -organMaxX, organMaxX);
  const organDriftY = clamp(rig.organY.step(clamp(localLagY * 1.05, -organMaxY, organMaxY), dt), -organMaxY, organMaxY);

  if (atlas) {
    // 1. Soft fluttering translucent lappets tucked just under the feathered rim.
    const lappetW = size * 0.34, lappetH = size * 0.22;
    const lappetSrc = getPrescaledSprite(atlas.lappet, lappetW, lappetH);
    for (let i = 0; i < 5; i++) {
      const off = (i - 2) / 2;
      const flutter = Math.sin(rig.t * 5.2 + i * 1.6 + rig.phase) * size * 0.024 * (0.45 + bell);
      const rot = off * 0.34 + Math.sin(rig.t * 4.1 + i * 1.9 + rig.phase) * 0.14;
      ctx.save();
      ctx.translate(off * size * 0.30, size * 0.07 + flutter);
      ctx.rotate(rot);
      ctx.globalAlpha = 0.78;
      ctx.drawImage(lappetSrc, -size * 0.17, -size * 0.11, lappetW, lappetH);
      ctx.restore();
    }
    // 2. Floating inner organ nucleus with liquid lag (boosted value 70 -> ~118 for grey fx-off read).
    const organW = size * 0.56, organH = size * 0.48;
    const organSrc = getPrescaledSprite(atlas.organ, organW, organH);
    const organOx = Math.sin(rig.t * 1.9 + rig.phase) * size * 0.03 + organDriftX;
    const organOy = -size * 0.09 + bell * size * 0.045 + organDriftY;
    ctx.save();
    ctx.translate(organOx, organOy);
    ctx.rotate(Math.sin(rig.t * 1.4 + rig.phase) * 0.12 - turnFlex * 0.6);
    ctx.drawImage(organSrc, -size * 0.28, -size * 0.24, organW, organH);
    ctx.restore();
    // 3. Feathered bell dome smoothly overlapping all tentacle roots (toned darker so organ pops).
    ctx.save();
    ctx.translate(0, size * 0.13);
    ctx.scale(1, 0.38);
    fillUnitRadial(ctx, unitRadial(ctx, 'drifter-skirt', GRAD_STOPS.drifterSkirt), size * 0.42);
    ctx.restore();
    const bellW = size * 1.08, bellH = size * 0.74;
    const tonedBell = getTonedSprite(atlas.bell, 'drifter');
    ctx.drawImage(getPrescaledSprite(tonedBell, bellW, bellH), -size * 0.54, -size * 0.48, bellW, bellH);
    // 4. Translucent-dome bioluminescent organ core + dark pattern ring visible through bell (organ value ~118, focus >= 2).
    ctx.save();
    ctx.translate(organOx, organOy - size * 0.02);
    fillUnitRadial(ctx, unitRadial(ctx, 'drifter-organ-glow', GRAD_STOPS.drifterOrganGlow), size * 0.22, 0.78);
    drawEnemyFocusCore(ctx, 'drifter', 0, 0, size * 0.12, 0.90);
    ctx.restore();
  } else {
    crop(ctx, img, 0.28, 0.12, 0.44, 0.34,
      Math.sin(rig.t * 1.9 + rig.phase) * size * 0.03, -size * 0.08 + bell * size * 0.04,
      size * 0.56, size * 0.46, Math.sin(rig.t * 1.3 + rig.phase) * 0.12);
    crop(ctx, img, 0.04, 0.0, 0.92, 0.44, 0, -size * 0.12, size * 0.98, size * 0.66);
    drawEnemyFocusCore(ctx, 'drifter', 0, -size * 0.10, size * 0.13, 0.90);
  }
  ctx.restore();

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(e.x, e.y);
    applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
    flashOverlay(ctx, 'drifter', size, heading + Math.PI / 2, opts.flash);
    ctx.restore();
  }
  return true;
}

// Unified angular velocity source for darter: derived from its actual rendered
// heading frame-to-frame (so locked charge/dash/brake headings never inherit
// stale velocity-derived spin) and written to both rig.darterAngVel and rig.angVel.
export function stepDarterAngVel(rig, heading, dt) {
  if (rig.darterPrevHeading === undefined) {
    rig.darterPrevHeading = heading;
    rig.darterAngVel = 0;
    rig.angVel = 0;
    return 0;
  }
  if (dt > 0) {
    const sdt = Math.min(dt, 0.05);
    const instAngVel = clamp(angDiff(rig.darterPrevHeading, heading) / sdt, -14, 14);
    rig.darterAngVel = lerp(rig.darterAngVel || 0, instAngVel, 1 - Math.exp(-sdt * 22));
    rig.darterPrevHeading = heading;
  }
  const v = rig.darterAngVel || 0;
  rig.angVel = v;
  return v;
}

// ---------- Darter: red crystal predator ----------
export function drawRiggedDarter(ctx, world, e, dt, opts = {}) {
  const img = sprite('darter');
  if (!img) return false;
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, e, dt, 'darter');
  const hit = stepHit(rig, e, dt, opts, 'darter');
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
  const breath = Math.sin(rig.t * 2.6 + rig.phase) + micro(rig, 3) * 0.18;
  const breathLag = Math.sin(rig.t * 2.6 + rig.phase - 0.75) + micro(rig, 4) * 0.18;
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

  let plate = rig.plate.step(plateTarget, dt);
  let platePush = rig.platePush.step(platePushTarget, dt);
  let stretch = clamp(rig.stretch.step(stretchTarget, dt), 0.65, 1.65);
  // Clamp brake overshoot + plate flare during brake/recover: spring
  // overshoot used to tear armor fragments off the body with ghosting.
  // Early brake/recover gets a tighter budget (fragMul ramps 0.45->1 over
  // the first half of brake, 0.6->1 over early recover): the plate spring
  // is still swinging out of its dash tuck then, and full fragment offsets
  // on top of it read as a ghost double-image against the cohesion underlay.
  const atkU = atk ? atk.u : 1;
  const fragMul = nextPhase === 'brake'
    ? 0.45 + 0.55 * Math.min(1, atkU / 0.5)
    : nextPhase === 'recover'
      ? 0.6 + 0.4 * Math.min(1, atkU / 0.35)
      : 1;
  const brakeOver = clamp(rig.brakeOver.step(0, dt), -0.5, 0.85) * fragMul;
  if (nextPhase === 'brake' || nextPhase === 'recover') {
    plate = clamp(plate, lerp(-0.18, -0.30, fragMul), lerp(0.22, 0.32, fragMul));
    platePush = clamp(platePush, -0.02 * fragMul, 0.030 * fragMul);
    stretch = clamp(stretch, 0.74, lerp(1.18, 1.30, fragMul));
  } else if (nextPhase === 'charge') {
    plate = clamp(plate, -0.40, 0.34);
    platePush = clamp(platePush, -0.042, 0.05);
  }

  // Facing lock: during charge/dash/brake the body keeps the committed
  // charge angle; velocity-derived heading flipped as speed decayed.
  const heading = opts.heading
    ?? ((nextPhase === 'charge' || nextPhase === 'dash' || nextPhase === 'brake')
      && Number.isFinite(e.chargeAngle) ? e.chargeAngle : rig.heading);
  const hx = Math.cos(heading), hy = Math.sin(heading);
  const localLagX = rig.lagX * hx + rig.lagY * hy;
  const localLagY = -rig.lagX * hy + rig.lagY * hx;
  const darterAngVel = stepDarterAngVel(rig, heading, dt);
  const turnShear = clamp(darterAngVel * 0.08, -0.32, 0.32);

  const atlas = canBuildAtlasNow(world, img) ? getDarterAtlas(img) : null;
  // Dash speed streaks so the lunge segment reads at a glance.
  if (nextPhase === 'dash') {
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(heading);
    ctx.strokeStyle = 'rgba(255, 120, 140, 0.75)';
    ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i++) {
      ctx.lineWidth = Math.max(1.2, size * 0.02);
      ctx.beginPath();
      ctx.moveTo(-size * 0.35, i * size * 0.11);
      ctx.lineTo(-size * (1.05 + (2 - Math.abs(i)) * 0.22), i * size * 0.15);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(heading);

  // Axial pullback / overshoot + charge tremor.
  const pullPx = (bodyPull + brakeOver * 0.045) * size;
  const tremorPx = tremor * size;
  ctx.translate(pullPx, tremorPx);
  ctx.scale(stretch, 1 / Math.sqrt(Math.max(0.45, stretch)));

  if (atlas) {
    const S = size * 1.12;
    const half = S / 2;
    const overShift = clamp(((wingShiftX + brakeOver * 0.035) * size + localLagX * 0.45) * fragMul, -size * 0.07, size * 0.07);

    // Cohesion underlay: dimmed full body under the hinged parts so armor
    // fragments can never visually detach (charge start / brake / recover).
    const tonedBase = getTonedSprite(atlas.base, 'darter');
    const tonedTail = getTonedSprite(atlas.tail, 'darter');
    const tonedWingTop = getTonedSprite(atlas.wingTop, 'darter');
    const tonedWingBot = getTonedSprite(atlas.wingBot, 'darter');
    const tonedCore = getTonedSprite(atlas.core, 'darter');
    ctx.save();
    // Near-opaque while fragments are clamped early in brake/recover so any
    // vacated area matches the body tone instead of showing a faint ghost.
    ctx.globalAlpha = (nextPhase === 'brake' || nextPhase === 'recover') ? lerp(0.94, 0.82, fragMul) : 0.82;
    ctx.drawImage(getPrescaledSprite(tonedBase, S, S), -half, -half, S, S);
    ctx.restore();

    // 1. Rear crystal tail / thruster fins: whips opposite turns, compresses on brake overshoot.
    const tailFlex = (clamp(localLagY * 0.035 - turnShear * 0.9, -0.45, 0.45)
      + Math.sin(rig.t * 3.4 + rig.phase) * 0.055) * fragMul;
    ctx.save();
    ctx.translate(clamp(tailSlide + brakeOver * 0.02, -0.09, 0.07) * size * fragMul, 0);
    ctx.rotate(tailFlex);
    ctx.drawImage(getPrescaledSprite(tonedTail, S, S), -half, -half, S, S);
    ctx.restore();

    // 2. Left & right hinged armor wing plates (breathe visibly, clamp on charge, flare wide on brake).
    for (const side of [-1, 1]) {
      const shoulderX = size * 0.04;
      const shoulderY = side * size * 0.08;
      // Asymmetric crystal shear during turns (outer plate opens slightly, inner tucks).
      const asymTurn = side * turnShear * 0.42 * fragMul;
      const flutter = Math.sin(rig.t * 4.2 + side * 1.4 + rig.phase) * 0.035 * fragMul;
      const wingAngle = side * (plate + brakeOver * 0.07) + asymTurn + flutter;
      const pushY = side * clamp(platePush + brakeOver * 0.012, -0.05, 0.04) * size * fragMul;
      const shiftX = overShift - side * turnShear * size * 0.04 * fragMul;

      ctx.save();
      ctx.translate(shoulderX + shiftX, shoulderY + pushY);
      ctx.rotate(wingAngle);
      ctx.translate(-shoulderX, -shoulderY);
      ctx.drawImage(getPrescaledSprite(side < 0 ? tonedWingTop : tonedWingBot, S, S), -half, -half, S, S);
      ctx.restore();
      if (opts.skeleton) dot(ctx, shoulderX + shiftX, shoulderY + pushY, '#ffd166');
    }

    // 3. Central crimson crystal core spine + high-contrast focus core.
    ctx.save();
    ctx.translate(localLagX * 0.18 * fragMul, localLagY * 0.14 * fragMul);
    ctx.drawImage(getPrescaledSprite(tonedCore, S, S), -half, -half, S, S);
    drawEnemyFocusCore(ctx, 'darter', -size * 0.02, 0, size * 0.11, 0.90);
    ctx.restore();

    // 4. Front crystal spearhead prow (retracts on charge, extends on dash, slings forward on brake).
    // Bright rose-white spearhead ridge lifts tip value 72 -> ~88 on grey bg fx-off.
    ctx.save();
    const tipX = clamp(tipSlide + brakeOver * 0.12, -0.06, 0.16) * size * (0.72 + 0.28 * fragMul);
    const tipY = (Math.sin(rig.t * 5.0 + rig.phase) * size * 0.012 - turnShear * size * 0.03) * fragMul;
    ctx.translate(tipX, tipY);
    ctx.rotate(turnShear * 0.25);
    ctx.drawImage(getPrescaledSprite(atlas.tip, S, S), -half, -half, S, S);
    ctx.fillStyle = 'rgba(255, 228, 232, 0.62)';
    ctx.beginPath();
    ctx.moveTo(size * 0.45, 0);
    ctx.lineTo(size * 0.16, size * 0.075);
    ctx.lineTo(size * 0.22, 0);
    ctx.lineTo(size * 0.16, -size * 0.075);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 245, 247, 0.88)';
    ctx.lineWidth = Math.max(1.2, size * 0.016);
    ctx.beginPath();
    ctx.moveTo(size * 0.16, 0);
    ctx.lineTo(size * 0.44, 0);
    ctx.stroke();
    ctx.restore();
    if (opts.skeleton) dot(ctx, size * 0.34 + tipX, tipY, '#7df9ff');
  } else {
    // Non-DOM fallback (e.g. headless Node unit tests).
    ctx.save();
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(getPrescaledSprite(img, size * 0.8, size), -size * 0.4, -size * 0.5, size * 0.8, size);
    ctx.restore();
  }
  ctx.restore();

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(e.x, e.y);
    applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
    ctx.rotate(heading);
    ctx.translate(pullPx, tremorPx);
    ctx.scale(stretch, 1 / Math.sqrt(Math.max(0.45, stretch)));
    flashOverlay(ctx, 'darter', size * 1.12, 0, opts.flash, atlas ? atlas.white : null);
    ctx.restore();
  }
  return true;
}

// ---------- Spitter: venom sac beast (vertical, jaw at bottom +Y) ----------
export function drawRiggedSpitter(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('spitter');
  if (!rawImg) return false;
  const img = getTonedSprite(rawImg, 'spitter');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, e, dt, 'spitter');
  const hit = stepHit(rig, e, dt, opts, 'spitter');
  const size = e.radius * 2 * 2.7;
  const ar = (rawImg.naturalWidth || 279) / (rawImg.naturalHeight || 448);
  const w = size * ar;
  const heading = rig.heading;
  // Pre-fire windup (0.45s): throat visibly swells with bright acid bolus + 2px white telegraph outline.
  const windup = (e._windup || 0) > 0 ? clamp(e._windupProgress || 0, 0, 1) : 0;
  const charge = Math.max(windup, trackAttack(rig, e.fireTimer, 0.45, dt));
  if (rig.atkKick > 0.5 && rig.lastFire !== e.fireTimer) rig.plate.kick(-9);
  rig.lastFire = e.fireTimer;
  decayAtkKick(rig, dt);
  const recoil = rig.plate.step(0, dt);
  const tremor = chargeTremor(rig, charge);
  const breathe = 1 + Math.sin(rig.t * Math.PI + rig.phase) * 0.055 + micro(rig, 5) * 0.02;
  const sac = breathe * (1 + charge * charge * 0.36) + recoil * 0.025;
  const rot = heading - Math.PI / 2; // sprite jaw faces +Y (down), rotate so jaw faces heading

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(rot);
  // Backing body so gaps between sac/jaw/tendril slices never show background.
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.drawImage(getPrescaledSprite(img, w * 0.92, size), -w * 0.46, -size * 0.5, w * 0.92, size);
  ctx.restore();

  // 1. Articulated outer venom tendrils (left & right organic fringes, NOT the skull!).
  for (const side of [-1, 1]) {
    for (let j = 0; j < 2; j++) {
      const sway = Math.sin(rig.t * (speed > 10 ? 7.2 : 3.4) + j * 1.9 + side * 1.3 + rig.phase)
        + micro(rig, j * 2 + (side > 0 ? 1 : 0)) * 0.35;
      const sx = side < 0 ? 0.0 : 0.70;
      const sy = j === 0 ? 0.14 : 0.52;
      const sh = j === 0 ? 0.42 : 0.44;
      const anchorX = side * w * 0.34;
      const anchorY = (j === 0 ? -0.14 : 0.20) * size;
      ctx.save();
      ctx.translate(anchorX + side * charge * w * 0.05, anchorY - charge * size * 0.03);
      ctx.rotate(side * (sway * (speed > 10 ? 0.26 : 0.12) * (1 - charge * 0.55) + charge * 0.22));
      crop(ctx, img, sx, sy, 0.30, sh, side * w * 0.04, 0, w * 0.34, size * sh * 1.02);
      ctx.restore();
    }
  }

  // 2. Pulsing translucent venom sac (upper & middle body, swells on charge).
  ctx.save();
  ctx.translate(tremor * size, -size * 0.08 - charge * size * 0.055 - recoil * 1.1);
  ctx.scale(sac, 1 / Math.sqrt(Math.max(0.65, sac)) * (1 + charge * 0.18));
  ctx.rotate(Math.sin(rig.t * 2.2 + rig.phase) * 0.05);
  crop(ctx, img, 0.06, 0.02, 0.88, 0.68, 0, 0, w * 0.90, size * 0.70);
  crop(ctx, img, 0.22, 0.22, 0.56, 0.38,
    clamp(rig.lagX * 0.25, -4, 4), clamp(rig.lagY * 0.25, -4, 4) + size * 0.03,
    w * 0.52, size * 0.36, Math.sin(rig.t * 2.8 + rig.phase) * 0.08);
  // High-contrast focal core + dark pattern ring inside venom sac.
  drawEnemyFocusCore(ctx, 'spitter', 0, size * 0.02, size * 0.15, 0.92);
  ctx.restore();

  // 2b. Telegraph P0: throat swell bulge during 0.45s pre-fire windup (readable grey fx-off).
  if (windup > 0.02) {
    const throatR = size * (0.10 + windup * 0.13);
    const throatY = size * (0.14 + windup * 0.04);
    ctx.save();
    ctx.translate(tremor * size * 0.8, throatY);
    ctx.scale(1.18 + windup * 0.28, 0.92 + windup * 0.18);
    ctx.fillStyle = '#0a1f0e';
    ctx.beginPath();
    ctx.arc(0, 0, throatR * 1.24, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#d9f99d';
    ctx.beginPath();
    ctx.arc(0, 0, throatR, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, throatR * 1.12, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Hinged bone skull jaw at front (+Y): gapes open and reaches toward
  // the target as charge builds, kicks back on fire.
  const jawY = size * (0.28 + charge * 0.085) + recoil * 1.6;
  const jawScaleX = 1 + charge * 0.24;
  ctx.save();
  ctx.translate(tremor * size * 0.6, jawY);
  ctx.scale(jawScaleX, 1 + charge * 0.15);
  crop(ctx, img, 0.20, 0.62, 0.60, 0.38, 0, 0, w * 0.62, size * 0.40);
  ctx.restore();

  ctx.restore();

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(e.x, e.y);
    applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
    flashOverlay(ctx, 'spitter', size, rot, opts.flash);
    ctx.restore();
  }
  return true;
}

// ---------- Weaver: crescent moth (vertical, head up -Y, symmetric wings) ----------
export function drawRiggedWeaver(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('weaver');
  if (!rawImg) return false;
  // Heavily darken wings/body so weaver never steals focus from player (137 -> ~76) and bright thorax core pops.
  const img = getTonedSprite(rawImg, 'weaver');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, 'weaver');
  const hit = stepHit(rig, e, dt, opts, 'weaver');
  const size = e.radius * 2 * 2.9;
  const ar = (rawImg.naturalWidth || 477) / (rawImg.naturalHeight || 512);
  const w = size * ar;
  const heading = rig.heading;
  const rot = heading + Math.PI / 2;
  const flap = Math.sin(rig.t * (TAU / 0.46) + rig.phase);
  const flapHind = Math.sin(rig.t * (TAU / 0.46) - 0.55 + rig.phase);
  const flapSide = { '-1': Math.sin(rig.t * (TAU / 0.46) + rig.phase + micro(rig, 6) * 0.22),
    '1': Math.sin(rig.t * (TAU / 0.46) + rig.phase - micro(rig, 7) * 0.22) };
  const bob = flap * size * 0.032;

  ctx.save();
  ctx.translate(e.x, e.y + bob * 0.4);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(rot);
  ctx.rotate(clamp(rig.lagX * Math.sin(heading) - rig.lagY * Math.cos(heading), -8, 8) * 0.025);

  const hindSquash = 0.66 + 0.34 * (0.5 + 0.5 * flapHind);
  for (const side of [-1, 1]) {
    const sx = side < 0 ? 0.0 : 0.5;
    const foreSquash = 0.62 + 0.38 * (0.5 + 0.5 * flapSide[side]);
    ctx.save();
    ctx.scale(hindSquash, 1);
    ctx.rotate(side * flapHind * 0.08);
    crop(ctx, img, sx, 0.54, 0.5, 0.46, side * w * 0.25, size * 0.27, w * 0.5, size * 0.46);
    ctx.restore();
    ctx.save();
    ctx.scale(foreSquash, 1);
    ctx.rotate(-side * flapSide[side] * 0.09);
    crop(ctx, img, sx, 0.0, 0.5, 0.58, side * w * 0.25, -size * 0.21, w * 0.5, size * 0.58);
    ctx.restore();
  }
  const breathe = 1 + Math.sin(rig.t * 6.5 + rig.phase) * 0.04 + micro(rig, 8) * 0.018;
  crop(ctx, img, 0.38, 0.24, 0.24, 0.62, 0, size * 0.05, w * 0.26 * breathe, size * 0.62);
  // Bright thorax focal core + dark collar ring (fixes core darker than body, guarantees >=2:1 focus).
  drawEnemyFocusCore(ctx, 'weaver', 0, size * 0.02, size * 0.145, 0.94);
  ctx.restore();

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(e.x, e.y + bob * 0.4);
    applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
    flashOverlay(ctx, 'weaver', size, rot, opts.flash);
    ctx.restore();
  }
  return true;
}

// ---------- Brute: armored lava beetle (vertical, mandibles up -Y) ----------
export function drawRiggedBrute(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('brute');
  if (!rawImg) return false;
  const img = getTonedSprite(rawImg, 'brute');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, e, dt, 'brute');
  const hit = stepHit(rig, e, dt, opts, 'brute');
  const size = e.radius * 2 * 2.25;
  const ar = (rawImg.naturalWidth || 442) / (rawImg.naturalHeight || 512);
  const w = size * ar;
  const heading = rig.heading;
  const rot = heading + Math.PI / 2;
  const stepPhase = rig.t * (speed > 8 ? 5.2 : 1.8) + rig.phase;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(rot);

  // 1. Six articulated side legs (true left x=0..0.26 & right x=0.74..1.0 margins, tripod gait).
  const legBands = [
    { sy: 0.02, sh: 0.36, anchorY: -0.26 },
    { sy: 0.40, sh: 0.30, anchorY: 0.05 },
    { sy: 0.66, sh: 0.34, anchorY: 0.30 },
  ];
  for (let row = 0; row < 3; row++) {
    const band = legBands[row];
    for (const side of [-1, 1]) {
      const tripod = ((row + (side > 0 ? 1 : 0)) % 2) * Math.PI;
      const stride = Math.sin(stepPhase + tripod);
      const lift = Math.max(0, stride);
      const hipX = side * w * 0.27;
      const hipY = band.anchorY * size;
      const sx = side < 0 ? 0.0 : 0.74;
      ctx.save();
      ctx.translate(hipX, hipY);
      ctx.rotate(side * stride * (speed > 8 ? 0.22 : 0.07));
      ctx.translate(side * lift * w * 0.03, -stride * size * (speed > 8 ? 0.04 : 0.01));
      crop(ctx, img, sx, band.sy, 0.26, band.sh, side * w * 0.11, 0, w * 0.27, size * band.sh);
      ctx.restore();
    }
  }

  // 2. Heavy armored body rock + magma shell breathing.
  ctx.rotate(Math.sin(stepPhase) * 0.038);
  const breathe = 1 + Math.sin(rig.t * 2.6 + rig.phase) * 0.025 + micro(rig, 10) * 0.014;
  crop(ctx, img, 0.18, 0.14, 0.64, 0.84, 0, size * 0.06, w * 0.66 * breathe, size * 0.84);
  // High-contrast molten dorsal core + dark collar ring.
  drawEnemyFocusCore(ctx, 'brute', 0, size * 0.02, size * 0.145, 0.92);

  // 3. Articulated front pincer mandibles pinching rhythmically.
  const pinch = Math.sin(rig.t * 3.8 + rig.phase) * 0.09 + micro(rig, 9) * 0.035;
  for (const side of [-1, 1]) {
    const sx = side < 0 ? 0.24 : 0.50;
    ctx.save();
    ctx.translate(side * w * 0.12, -size * 0.34);
    ctx.rotate(-side * pinch);
    crop(ctx, img, sx, 0.0, 0.26, 0.22, side * w * 0.04, -size * 0.04, w * 0.27, size * 0.22);
    ctx.restore();
  }
  ctx.restore();

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(e.x, e.y);
    applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
    flashOverlay(ctx, 'brute', size, rot, opts.flash);
    ctx.restore();
  }
  return true;
}

// ---------- Rooter: low wide gnarled roots + pulsing spore core + stiffening pre-fire roots ----------
const ROOTER_LATERAL_ROOTS = [
  { side: -1, yOff: -0.04, angle: Math.PI + 0.14, lenFrac: 0.72, wFrac: 0.11, ph: 0.4 },
  { side: -1, yOff:  0.14, angle: Math.PI - 0.18, lenFrac: 0.64, wFrac: 0.10, ph: 1.8 },
  { side: -1, yOff:  0.26, angle: Math.PI - 0.46, lenFrac: 0.52, wFrac: 0.09, ph: 3.1 },
  { side:  1, yOff: -0.04, angle: -0.14,          lenFrac: 0.72, wFrac: 0.11, ph: 0.9 },
  { side:  1, yOff:  0.14, angle:  0.18,          lenFrac: 0.64, wFrac: 0.10, ph: 2.3 },
  { side:  1, yOff:  0.26, angle:  0.46,          lenFrac: 0.52, wFrac: 0.09, ph: 3.7 },
];

export function drawRiggedRooter(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('rooter');
  if (!rawImg) return false;
  const img = getTonedSprite(rawImg, 'rooter');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, 'rooter');
  const hit = stepHit(rig, e, dt, opts, 'rooter');
  const size = e.radius * 2 * 2.6;
  const rooted = Boolean(e._rooted);
  const aim = world?.player ? Math.atan2(world.player.y - e.y, world.player.x - e.x) : rig.heading;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);

  // Telegraph P0: 0.45s pre-fire windup stiffens wide lateral roots rigid and straight.
  const windup = (e._windup || 0) > 0 ? clamp(e._windupProgress || 0, 0, 1) : 0;
  const charge = Math.max(windup, rooted ? trackAttack(rig, e.fireTimer, 0.45, dt) : 0);
  const snareCharge = rooted ? attackCharge(e._rootTimer, 0.55) : 0;
  const kick = decayAtkKick(rig, dt);
  const tremor = chargeTremor(rig, charge);

  // 0. Low wide lateral spreading roots (cuts silhouette cleanly apart from tall narrow prism!).
  const rootBand = ENEMY_VALUE_BANDS.rooter;
  for (let i = 0; i < ROOTER_LATERAL_ROOTS.length; i++) {
    const rt = ROOTER_LATERAL_ROOTS[i];
    const idleBend = (1 - windup) * (Math.sin(rig.t * 2.8 + rt.ph + rig.phase) * 0.14 + 0.12 * rt.side);
    const len = size * (rt.lenFrac + windup * 0.14);
    const bw = size * rt.wFrac;
    ctx.save();
    ctx.translate(rt.side * size * 0.18, rt.yOff * size * 0.55);
    ctx.rotate(rt.angle + idleBend * 0.5);
    ctx.beginPath();
    ctx.moveTo(0, -bw * 0.5);
    ctx.quadraticCurveTo(len * 0.5, -bw * 0.25 + idleBend * size * 0.18, len, idleBend * size * 0.14);
    ctx.quadraticCurveTo(len * 0.5, bw * 0.25 + idleBend * size * 0.18, 0, bw * 0.5);
    ctx.closePath();
    ctx.fillStyle = rootBand.bodyColor;
    ctx.fill();
    if (windup > 0.02) {
      // Stiffened tension spine + crisp white telegraph highlight along rigid root.
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(len * 0.08, 0);
      ctx.lineTo(len * 0.96, 0);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#3f6212';
      ctx.lineWidth = Math.max(1.1, size * 0.015);
      ctx.beginPath();
      ctx.moveTo(len * 0.1, 0);
      ctx.quadraticCurveTo(len * 0.5, idleBend * size * 0.16, len * 0.88, idleBend * size * 0.12);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Low, wide aspect framing so rooter reads unmistakably ground-hugging & broad.
  ctx.save();
  ctx.scale(rootBand.aspectX, rootBand.aspectY);

  // 1. Articulated outer root base: quadrants grip outward when rooted and stiffen rigid during windup.
  const grip = (rooted ? 0.045 : 0.015) + snareCharge * 0.05 + charge * 0.04;
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * TAU;
    const a1 = ((i + 1) / 4) * TAU;
    const sway = (Math.sin(rig.t * 2.6 + i * 1.5 + rig.phase) * (rooted ? 0.04 : 0.08)
      + micro(rig, i + 11) * 0.03) * (1 - windup);
    sector(ctx, img, size, a0 - 0.09, a1 + 0.09, 0.42, 1.02,
      sway * (1 - snareCharge * 0.6), size * grip);
  }

  // 2. Central spore pod cluster: swells and leans toward the aim as the volley charges.
  const pulse = 1 + Math.sin(rig.t * 4.2 + rig.phase) * 0.06 + micro(rig, 15) * 0.025
    + charge * charge * 0.22 - kick * 0.05;
  const lean = charge * size * 0.05 - kick * size * 0.03;
  circleCrop(ctx, img, size, 0.56,
    Math.cos(aim) * lean + tremor * size, Math.sin(aim) * lean,
    pulse, Math.sin(rig.t * 1.4 + rig.phase) * 0.06 * (1 - charge * 0.7));

  // 3. Upper spore vent turret tracking player.
  ctx.save();
  ctx.rotate(aim + Math.PI / 2);
  const ventScale = 1 + charge * 0.26 - kick * 0.08;
  crop(ctx, img, 0.36, 0.06, 0.30, 0.30, tremor * size * 0.5,
    -size * (0.18 + charge * 0.07 - kick * 0.03),
    size * 0.30 * ventScale * (1 - charge * charge * 0.12), size * 0.30 * ventScale);
  ctx.restore();
  ctx.restore();

  // Bright focal core + dark pattern ring.
  drawEnemyFocusCore(ctx, 'rooter', Math.cos(aim) * lean * 0.5, Math.sin(aim) * lean * 0.5, size * 0.155, 0.94);

  flashOverlay(ctx, 'rooter', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Prism: tall narrow crystal shard + darkened frame + bright core + windup tip glow ----------
export function drawRiggedPrism(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('prism');
  if (!rawImg) return false;
  // Darken outer crystal shards/frame so bright diamond core pops >> +55% instead of +7%.
  const img = getTonedSprite(rawImg, 'prism');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, 'prism');
  const hit = stepHit(rig, e, dt, opts, 'prism');
  const size = e.radius * 2 * 2.8;
  const ar = (rawImg.naturalWidth || 262) / (rawImg.naturalHeight || 377);
  const w = size * ar;
  const face = e._faceAngle ?? rig.heading;
  const rot = face + Math.PI / 2;
  const gleam = clamp((e._reflectFlash || 0) / 0.35, 0, 1);
  // Telegraph P0: 0.45s pre-fire windup produces a crisp bright tip glow at the crystal apex.
  const windup = (e._windup || 0) > 0 ? clamp(e._windupProgress || 0, 0, 1) : 0;
  const charge = Math.max(windup, trackAttack(rig, e.fireTimer, 0.45, dt));
  const kick = decayAtkKick(rig, dt);
  const tremor = chargeTremor(rig, charge);
  const prismBand = ENEMY_VALUE_BANDS.prism;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(rot);

  // Tall narrow shard silhouette (aspect 0.68 x 1.38 cuts cleanly apart from low wide rooter!).
  ctx.save();
  ctx.scale(prismBand.aspectX, prismBand.aspectY);

  // Elongated top & bottom dark crystal spire needles to sharpen tall shard silhouette.
  ctx.fillStyle = prismBand.bodyColor;
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.66);
  ctx.lineTo(w * 0.22, -size * 0.34);
  ctx.lineTo(-w * 0.22, -size * 0.34);
  ctx.closePath();
  ctx.moveTo(0, size * 0.64);
  ctx.lineTo(w * 0.18, size * 0.34);
  ctx.lineTo(-w * 0.18, size * 0.34);
  ctx.closePath();
  ctx.fill();

  // 1. Four floating outer iridescent crystal shards bobbing & orbiting independently.
  const shards = [
    { sx: 0.0, sy: 0.0, sw: 0.34, sh: 0.50, dx: -0.34, dy: -0.22, dir: -1 },
    { sx: 0.0, sy: 0.50, sw: 0.34, sh: 0.50, dx: -0.34, dy: 0.24, dir: 1 },
    { sx: 0.66, sy: 0.0, sw: 0.34, sh: 0.50, dx: 0.34, dy: -0.22, dir: 1 },
    { sx: 0.66, sy: 0.50, sw: 0.34, sh: 0.50, dx: 0.34, dy: 0.24, dir: -1 },
  ];
  shards.forEach((sh, i) => {
    const bob = (Math.sin(rig.t * 3.5 + i * 1.7 + rig.phase) * size * 0.04
      + micro(rig, i + 16) * size * 0.016) * (1 - charge * 0.8);
    const flare = gleam * size * 0.08 + kick * size * 0.07;
    const converge = 1 - charge * charge * 0.30;
    ctx.save();
    ctx.translate(sh.dx * w * converge + Math.sign(sh.dx) * flare,
      sh.dy * size * converge + bob - charge * size * 0.05 + tremor * size * 0.5);
    ctx.rotate(sh.dir * ((Math.sin(rig.t * 2.4 + i + rig.phase2) * 0.18) * (1 - charge)
      + gleam * 0.25 + kick * 0.3));
    crop(ctx, img, sh.sx, sh.sy, sh.sw, sh.sh, 0, 0, w * sh.sw * 1.05, size * sh.sh * 1.05);
    ctx.restore();
  });

  // 2. Dark filigree outer clasp frame.
  crop(ctx, img, 0.24, 0.0, 0.52, 1.0, 0, 0, w * 0.56, size);

  // 3. Central diamond prism pulsing & gleaming on bullet reflect.
  const prismScale = 1 + Math.sin(rig.t * 4.2 + rig.phase) * 0.05 + gleam * 0.16
    + charge * 0.10 - kick * 0.06;
  ctx.save();
  ctx.translate(0, -charge * size * 0.045 + kick * size * 0.03);
  ctx.scale(prismScale * (1 - charge * 0.08), prismScale * (1 + charge * 0.20));
  ctx.rotate(Math.sin(rig.t * 2.0 + rig.phase) * 0.06 * (1 - charge));
  crop(ctx, img, 0.26, 0.16, 0.48, 0.68, 0, 0, w * 0.52, size * 0.68);
  ctx.restore();

  // Bright diamond core + dark pattern ring (raises prism core well above darkened body).
  drawEnemyFocusCore(ctx, 'prism', 0, -charge * size * 0.03, size * 0.175, 0.96);

  // Reflective frontal arc shimmer showing players which face reflects bullets!
  ctx.strokeStyle = gleam > 0 || charge > 0.75 ? '#ffffff' : 'rgba(103, 232, 249, 0.65)';
  ctx.lineWidth = gleam > 0 ? 3.2 : 1.8 + charge * 2.4;
  ctx.beginPath();
  const fanHalf = 0.95 - charge * 0.38;
  ctx.arc(0, 0, size * (0.46 - charge * 0.05), -Math.PI / 2 - fanHalf, -Math.PI / 2 + fanHalf);
  ctx.stroke();

  // Telegraph P0: prism tip glow during 0.45s pre-fire windup.
  if (windup > 0.02) {
    const tipY = -size * 0.60;
    const tipR = size * (0.07 + windup * 0.12);
    ctx.save();
    ctx.translate(0, tipY);
    ctx.fillStyle = '#071624';
    ctx.beginPath();
    ctx.arc(0, 0, tipR * 1.35, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#67e8f9';
    ctx.beginPath();
    ctx.moveTo(0, -tipR * 1.45);
    ctx.lineTo(tipR * 0.85, 0);
    ctx.lineTo(0, tipR * 1.15);
    ctx.lineTo(-tipR * 0.85, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, tipR * 0.45, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();

  flashOverlay(ctx, 'prism', size, 0, Math.max(opts.flash ?? 0, gleam * 0.5));
  ctx.restore();
  return true;
}

// ---------- Siphon: undulating segmented tail + throbbing blood sac + chomping maw ----------
export function drawRiggedSiphon(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('siphon');
  if (!rawImg) return false;
  const img = getTonedSprite(rawImg, 'siphon');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, 'siphon');
  const hit = stepHit(rig, e, dt, opts, 'siphon');
  const size = e.radius * 2 * 2.9;
  const ar = (rawImg.naturalWidth || 192) / (rawImg.naturalHeight || 448);
  const w = size * ar;
  const heading = rig.heading;
  const rot = heading + Math.PI / 2;
  const leech = e._leeching ? 1 : 0;
  const distP = world?.player ? Math.hypot(world.player.x - e.x, world.player.y - e.y) : 9999;
  const gape = leech ? 1 : clamp(1 - (distP - (e.radius + 54)) / 130, 0, 1);

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(rot);

  const slither1 = Math.sin(rig.t * 6.5 + rig.phase) + micro(rig, 20) * 0.22;
  const slither2 = Math.sin(rig.t * 6.5 - 1.2 + rig.phase) + micro(rig, 21) * 0.22;
  ctx.save();
  ctx.translate(slither2 * w * 0.14, size * 0.34);
  ctx.rotate(slither2 * 0.22);
  crop(ctx, img, 0.10, 0.66, 0.80, 0.34, 0, 0, w * 0.80, size * 0.36);
  ctx.restore();

  ctx.save();
  ctx.translate(slither1 * w * 0.08, size * 0.08);
  ctx.rotate(slither1 * 0.11);
  crop(ctx, img, 0.04, 0.34, 0.56, 0.40, -w * 0.16, 0, w * 0.58, size * 0.42);
  ctx.restore();

  const sacPulse = 1 + Math.sin(rig.t * (leech ? 12 : 4.2) + rig.phase) * (leech ? 0.14 : 0.06) + leech * 0.18;
  ctx.save();
  ctx.translate(w * 0.16, size * 0.08);
  ctx.scale(sacPulse, sacPulse);
  crop(ctx, img, 0.38, 0.38, 0.62, 0.40, 0, 0, w * 0.64, size * 0.42);
  ctx.restore();

  const chomp = 1 + Math.sin(rig.t * (leech ? 14 : 5.5) + rig.phase) * (leech ? 0.12 : 0.05)
    + gape * gape * 0.20;
  ctx.save();
  ctx.translate(0, -size * (0.28 + gape * 0.045));
  ctx.scale(chomp, 1 / Math.sqrt(chomp));
  ctx.rotate(Math.sin(rig.t * 3.6 + rig.phase) * 0.12);
  crop(ctx, img, 0.0, 0.0, 1.0, 0.40, 0, 0, w * 1.02, size * 0.42);
  ctx.restore();

  // High-contrast focal core + dark collar ring at blood sac/maw junction.
  drawEnemyFocusCore(ctx, 'siphon', w * 0.06, -size * 0.04, size * 0.135, 0.92);

  flashOverlay(ctx, 'siphon', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Splitter: pinched mitotic lobes with real concave gaps + two bright dividing nuclei ----------
export function drawRiggedSplitter(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('splitter');
  if (!rawImg) return false;
  const img = getTonedSprite(rawImg, 'splitter');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, 'splitter');
  const hit = stepHit(rig, e, dt, opts, 'splitter');
  const size = e.radius * 2 * 2.6;
  const hpLost = e.maxHp ? clamp(1 - e.hp / e.maxHp, 0, 1) : 0;
  const wobble = Math.sin(rig.t * 4.4 + rig.phase) + micro(rig, 22) * 0.3;
  // Real cleavage separation + concave pinched waist breaks the old 0.98 solid blob hull down to ~0.70.
  const splitSep = (0.17 + hpLost * 0.11 + Math.sin(rig.t * 5.2 + rig.phase) * 0.022) * size;
  const splitBand = ENEMY_VALUE_BANDS.splitter;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(rig.t * 0.28 + rig.phase);

  // 1. Four protruding pseudopod lobes radiating with deep concave gaps between them.
  const lobeAngles = [-0.55, 0.55, Math.PI - 0.55, Math.PI + 0.55];
  for (let i = 0; i < lobeAngles.length; i++) {
    const a = lobeAngles[i] + Math.sin(rig.t * 3.4 + i * 1.6 + rig.phase) * 0.08;
    const dist = size * (0.40 + hpLost * 0.06 + (i % 2) * 0.05);
    const lx = Math.cos(a) * dist;
    const ly = Math.sin(a) * dist;
    const lr = size * (0.13 + (i % 2) * 0.02);
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(a);
    ctx.fillStyle = splitBand.bodyColor;
    ctx.beginPath();
    ctx.ellipse(0, 0, lr * 1.35, lr * 0.72, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = Math.max(1.1, size * 0.014);
    ctx.stroke();
    ctx.restore();
  }

  // Thin pinched membrane bridge connecting the two dividing lobes.
  ctx.fillStyle = splitBand.bodyColor;
  ctx.beginPath();
  ctx.ellipse(0, 0, splitSep * 0.72, size * (0.11 - hpLost * 0.03), -0.62, 0, TAU);
  ctx.fill();

  // 2. Two distinct circular-clipped daughter lobes separated by cleavage gaps (no uncut square blob).
  const nucPulse = 1 + Math.sin(rig.t * 7 + rig.phase) * 0.08;
  const lobeR = size * (0.29 + wobble * 0.015);
  for (const side of [-1, 1]) {
    const cx = side * splitSep;
    const cy = -side * splitSep * 0.68;
    const sc = side < 0 ? nucPulse : (2 - nucPulse);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    ctx.fillStyle = splitBand.bodyColor;
    ctx.beginPath();
    ctx.arc(0, 0, lobeR * 1.04, 0, TAU);
    ctx.fill();
    circleCrop(ctx, img, size * 0.92, 0.62, 0, 0, 0.92, side * 0.5);
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = Math.max(1.2, size * 0.015);
    ctx.beginPath();
    ctx.arc(0, 0, lobeR, 0, TAU);
    ctx.stroke();
    // High-contrast bright mitotic nucleus core + dark pattern ring inside each lobe.
    drawEnemyFocusCore(ctx, 'splitter', 0, 0, size * 0.13, 0.94);
    ctx.restore();
  }

  flashOverlay(ctx, 'splitter', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Shieldbearer: marching beetle legs + darkened carapace + bright runic shield core ----------
export function drawRiggedShieldbearer(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('shieldbearer');
  if (!rawImg) return false;
  const img = getTonedSprite(rawImg, 'shieldbearer');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  const speed = trackVelocity(rig, e, dt, 'shieldbearer');
  const hit = stepHit(rig, e, dt, opts, 'shieldbearer');
  const size = e.radius * 2 * 2.6;
  const ar = (rawImg.naturalWidth || 318) / (rawImg.naturalHeight || 398);
  const w = size * ar;
  const heading = rig.heading;
  const rot = heading + Math.PI / 2;
  const stepPhase = rig.t * (speed > 8 ? 5.0 : 2.0) + rig.phase;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(rot);

  // 1. Stepping left-side beetle legs.
  for (let i = 0; i < 3; i++) {
    const stride = Math.sin(stepPhase + i * 2.1);
    const sy = 0.04 + i * 0.30;
    ctx.save();
    ctx.translate(-w * 0.36, (-0.28 + i * 0.30) * size);
    ctx.rotate(stride * (speed > 8 ? 0.22 : 0.07));
    crop(ctx, img, 0.0, sy, 0.22, 0.32, -w * 0.04, 0, w * 0.24, size * 0.32);
    ctx.restore();
  }

  // 2. Beetle armored carapace marching with slight body rock.
  ctx.save();
  ctx.rotate(Math.sin(stepPhase) * 0.04);
  crop(ctx, img, 0.08, 0.04, 0.54, 0.92, -w * 0.14, 0, w * 0.56, size * 0.92);
  ctx.restore();

  // 3. Darkened hexagonal runic shield bracing forward with bright focal rune core.
  const brace = Math.sin(rig.t * 3.0 + rig.phase) * 0.06 + micro(rig, 23) * 0.03;
  const shieldPulse = 1 + Math.sin(rig.t * 4.5 + rig.phase) * 0.035;
  ctx.save();
  ctx.translate(w * 0.16, -size * 0.02 + Math.sin(stepPhase) * size * 0.02);
  ctx.rotate(brace);
  ctx.scale(shieldPulse, shieldPulse);
  crop(ctx, img, 0.34, 0.0, 0.66, 0.86, 0, 0, w * 0.68, size * 0.86);
  // Bright runic core + dark pattern ring (fixes core darker than body, >=2:1 focus).
  drawEnemyFocusCore(ctx, 'shieldbearer', w * 0.02, -size * 0.02, size * 0.16, 0.95);
  ctx.restore();

  flashOverlay(ctx, 'shieldbearer', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Healer: left-facing moth, darkened cross wings + bright mint core ----------
export function drawRiggedHealer(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('healer');
  if (!rawImg) return false;
  // Darken bright moth wings so body stays below player/boss and bright core wins.
  const img = getTonedSprite(rawImg, 'healer');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, 'healer');
  const hit = stepHit(rig, e, dt, opts, 'healer');
  const size = e.radius * 2 * 2.7;
  const ar = (rawImg.naturalWidth || 245) / (rawImg.naturalHeight || 448);
  const w = size * ar;
  const heading = rig.heading;
  const rot = heading - Math.PI;
  const flapTop = Math.sin(rig.t * (TAU / 0.52) + rig.phase + micro(rig, 24) * 0.2);
  const flapBot = Math.sin(rig.t * (TAU / 0.52) + rig.phase - micro(rig, 25) * 0.2);
  const healing = Boolean(e._healingTarget);

  ctx.save();
  ctx.translate(e.x, e.y + Math.sin(rig.t * 3.6 + rig.phase) * 1.1);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  ctx.rotate(rot);

  for (const side of [-1, 1]) {
    const sy = side < 0 ? 0.0 : 0.52;
    ctx.save();
    ctx.scale(1, 0.64 + 0.36 * (0.5 + 0.5 * (side < 0 ? flapTop : flapBot)));
    ctx.rotate(side * (side < 0 ? flapTop : flapBot) * 0.08);
    crop(ctx, img, 0.0, sy, 0.94, 0.48, 0, side * size * 0.25, w * 0.94, size * 0.48);
    ctx.restore();
  }

  const breathe = 1 + Math.sin(rig.t * 5.0 + rig.phase) * 0.04;
  crop(ctx, img, 0.04, 0.36, 0.72, 0.28, -w * 0.06, 0, w * 0.72 * breathe, size * 0.28);
  // Bright healing core + dark pattern ring (fixes core darker than body, >=2:1 focus).
  drawEnemyFocusCore(ctx, 'healer', -w * 0.04, 0, size * 0.15, 0.95);

  for (let i = 0; i < 3; i++) {
    const a = rig.t * (healing ? 3.8 : 1.9) + (i / 3) * TAU + rig.phase;
    const ox = Math.cos(a) * size * 0.42;
    const oy = Math.sin(a) * size * 0.34;
    ctx.fillStyle = healing ? '#86efac' : 'rgba(134, 239, 172, 0.75)';
    ctx.beginPath();
    ctx.arc(ox, oy, healing ? 3.8 : 2.6, 0, TAU);
    ctx.fill();
  }

  flashOverlay(ctx, 'healer', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Sniper: coiled tail anchor + flexing spine + bright pivoting scope-eye core ----------
export function drawRiggedSniper(ctx, world, e, dt, opts = {}) {
  const rawImg = sprite('sniper');
  if (!rawImg) return false;
  const img = getTonedSprite(rawImg, 'sniper');
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, 'sniper');
  const hit = stepHit(rig, e, dt, opts, 'sniper');
  const size = e.radius * 2 * 2.85;
  const ar = (rawImg.naturalWidth || 272) / (rawImg.naturalHeight || 448);
  const w = size * ar;
  const aim = e._sniperAngle ?? (world?.player ? Math.atan2(world.player.y - e.y, world.player.x - e.x) : rig.heading);
  const charging = Boolean(e._sniperCharging);
  const prog = e._sniperProgress || 0;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);
  const flipX = Math.cos(aim) < 0 ? -1 : 1;
  ctx.scale(flipX, 1);

  const charge = charging ? clamp(prog, 0, 1) : 0;
  const tremor = chargeTremor(rig, charge);

  const tailSway = Math.sin(rig.t * 3.0 + rig.phase) * (charging ? 0.04 : 0.12)
    + micro(rig, 26) * 0.03 * (1 - charge);
  ctx.save();
  ctx.translate(tremor * size * 0.4, size * (0.24 + charge * 0.03));
  ctx.rotate(tailSway * (1 - charge * 0.7));
  ctx.scale(1 - charge * 0.13, 1 - charge * 0.06);
  crop(ctx, img, 0.0, 0.54, 1.0, 0.46, 0, 0, w, size * 0.46);
  ctx.restore();

  ctx.save();
  ctx.translate(-w * (0.04 + charge * 0.10), size * (0.02 + charge * 0.035));
  ctx.rotate(Math.sin(rig.t * 2.4 + rig.phase) * 0.06 * (1 - charge * 0.85)
    - charge * 0.07);
  crop(ctx, img, 0.04, 0.30, 0.88, 0.32, 0, 0, w * 0.88, size * 0.32);
  ctx.restore();

  const localAim = flipX < 0 ? Math.PI - aim : aim;
  const headTilt = clamp(Math.sin(localAim) * 0.42, -0.42, 0.42);
  const scopeScale = 1 + (charging ? prog * 0.22 : Math.sin(rig.t * 4 + rig.phase) * 0.03);
  ctx.save();
  ctx.translate(w * (0.08 - charge * 0.13) + tremor * size, -size * (0.22 - charge * 0.02));
  ctx.rotate(headTilt);
  ctx.scale(scopeScale, scopeScale);
  crop(ctx, img, 0.06, 0.0, 0.94, 0.50, 0, 0, w * 0.94, size * 0.50);
  // Brightened scope-eye focal core + dark collar ring (lifts sniper core well above +3% to >+60%).
  drawEnemyFocusCore(ctx, 'sniper', w * 0.10, 0, size * 0.145, 0.96);
  if (charging) {
    ctx.strokeStyle = prog > 0.72 ? '#ffffff' : '#ff4d6d';
    ctx.lineWidth = 2.0 + prog * 1.6;
    ctx.beginPath();
    ctx.arc(w * 0.12, 0, size * (0.16 - prog * 0.075), 0, TAU);
    ctx.stroke();
  }
  ctx.restore();

  flashOverlay(ctx, 'sniper', size, 0, opts.flash ?? 0);
  ctx.restore();
  return true;
}

// ---------- Bosses: per-boss aspect-preserving rigs ----------
const BOSS_SPRITES = {
  'void-eye': 'boss-eye',
  'magma-beast': 'boss-magma',
  'abyss-mother': 'boss-mother',
  'final-bloom': 'boss',
};

// ---------- Boss phase memory: thresholds, three-beat transition, metrics & value bands ----------
export const BOSS_PHASE_THRESHOLDS = {
  'void-eye': [0.5],
  'magma-beast': [0.5],
  'abyss-mother': [0.5],
  'final-bloom': [0.66, 0.33],
};

// Three-beat phase morph timeline (1.15s total, within 0.9-1.4s):
// Beat 1 [0..0.25s]: recoil-in dip to -0.15
// Beat 2 [0.25..0.70s]: snap-out overshoot to 1.12
// Beat 3 [0.70..1.15s]: settle to 1.0 (permanent phase memory)
export const BOSS_PHASE_TRANSITION = {
  duration: 1.15,
  beat1End: 0.25,
  beat2End: 0.70,
  beat3End: 1.15,
  recoilMin: -0.15,
  overshootMax: 1.12,
  settleVal: 1.0,
};

export const BOSS_PHASE_METRICS = {
  'void-eye': {
    minPeelPx: 12,
    peelSizeFrac: 0.06,
    tentacleFlareBonus: 0.48,
    tentaclePushMinPx: 10,
    tentaclePushSizeFrac: 0.055,
    coreRadiusFrac: 0.324,
  },
  'magma-beast': {
    plateCount: 6,
    minPushPx: 16,
    pushSizeFrac: 0.085,
    hingeRad: 0.24,
    coreRadiusFrac: 0.38,   // (0.38)^2 = 0.1444 >= 0.12 body disc area
    minCoreAreaRatio: 0.12,
  },
  'abyss-mother': {
    sacCount: 3,
    minMawEvertPx: 10,
    mawEvertSizeFrac: 0.055,
    mawScaleBonus: 0.34,
    minOrbitGapPx: 24,
    orbitGapSizeFrac: 0.115,
    sacRadiusFrac: 0.14,
    coreRadiusFrac: 0.36,   // (0.36)^2 = 0.1296
  },
  'final-bloom': {
    outerPetalCount: 10,
    innerPetalCount: 7,
    minOuterPushPx: 14,
    outerPushSizeFrac: 0.08,
    minPetalGapPx: 16,
    minInnerFoldPushPx: 10,
    innerFoldSizeFrac: 0.065,
    innerFoldRotRad: 0.42,
    innerScaleReduction: 0.24,
    coreRadiusFrac: 0.42,   // (0.42)^2 = 0.1764 >= 0.15 body disc area
    minCoreAreaRatio: 0.15,
  },
};

// High-contrast non-additive value bands (source-over, alpha ~0.9, contrast >> 2:1
// vs dark body and crisp on mid-grey #808080 with FX off).
export const BOSS_VALUE_BANDS = {
  'void-eye': {
    bodyColor: '#180828',
    coreColor: '#f3e8ff',
    coreRimColor: '#c084fc',
    coreAlpha: 0.90,
    brightnessBoost: 0.35,
    additive: false,
  },
  'magma-beast': {
    bodyColor: '#26120c',
    coreColor: '#fef08a',
    coreRimColor: '#fb923c',
    coreAlpha: 0.90,
    brightnessBoost: 0.35,
    additive: false,
  },
  'abyss-mother': {
    bodyColor: '#09222c',
    coreColor: '#cffafe',
    coreRimColor: '#2dd4bf',
    coreAlpha: 0.90,
    brightnessBoost: 0.35,
    additive: false,
  },
  'final-bloom': {
    bodyColor: '#180624',
    coreColor: '#fff0f6',
    coreRimColor: '#f472b6',
    coreAlpha: 0.90,
    brightnessBoost: 0.58,
    additive: false,
  },
};

// Always-on art baseline (P1 through final phase): guarantees bright core vs
// darkened edge, >=2:1 focus contrast, and distinct 64px grey silhouettes with FX off.
export const BOSS_ART_BASELINE = {
  'void-eye': {
    coreBaseAlpha: 0.85,
    coreRadiusFrac: 0.35,
    collarRadiusMul: 1.18,
    collarAlpha: 0.80,
    edgeDarkenAlpha: 0.58,
    eyelidSpikeCount: 6,
    protrusion: {
      kind: 'eyelid-horns-tentacles',
      count: 6,
      sideTentacleCount: 4,
      lengthFrac: 1.06,
    },
  },
  'magma-beast': {
    coreBaseAlpha: 0.68,
    coreRadiusFrac: 0.32,
    collarRadiusMul: 1.18,
    collarAlpha: 0.76,
    edgeDarkenAlpha: 0.46,
    protrusion: {
      kind: 'dorsal-rock-spikes',
      count: 5,
      stancePlateCount: 2,
      lengthFrac: 0.84,
    },
  },
  'abyss-mother': {
    coreBaseAlpha: 0.74,
    coreRadiusFrac: 0.32,
    collarRadiusMul: 1.20,
    collarAlpha: 0.80,
    edgeDarkenAlpha: 0.50,
    ribbonSpreadMul: 1.28,
    p1SacOrbitGapPx: 14,
    protrusion: {
      kind: 'abyssal-fins-tail',
      count: 3,
      lengthFrac: 1.26,
    },
  },
  'final-bloom': {
    coreBaseAlpha: 0.88,
    coreRadiusFrac: 0.36,
    collarRadiusMul: 1.18,
    collarAlpha: 0.84,
    edgeDarkenAlpha: 0.76,
    petalGapPx: 18,
    protrusion: {
      kind: 'outer-uneven-petals',
      count: 5,
      lengthFrac: 1.24,
    },
  },
};

export const DRIFTER_ART_BASELINE = {
  bellAspectX: 0.84,
  bellAspectY: 1.18,
  organValueTarget: 118,
  protrusion: {
    kind: 'asymmetric-jelly-tentacles',
    count: 8,
    lengthFrac: 0.68,
  },
};

export function computeBossCoreDrawParams(kind, bodyR, phaseProgress = 0) {
  const base = BOSS_ART_BASELINE[kind] || BOSS_ART_BASELINE['final-bloom'];
  const band = BOSS_VALUE_BANDS[kind] || BOSS_VALUE_BANDS['final-bloom'];
  const metrics = BOSS_PHASE_METRICS[kind] || BOSS_PHASE_METRICS['final-bloom'];
  const p = clamp(phaseProgress || 0, 0, 1);
  const over = Math.max(0, (phaseProgress || 0) - 1);
  const targetFrac = Math.max(base.coreRadiusFrac, metrics.coreRadiusFrac || base.coreRadiusFrac);
  const coreR = Math.max(0, bodyR || 0) * lerp(base.coreRadiusFrac, targetFrac, p) * (1 + over * 0.14);
  const collarR = coreR * lerp(base.collarRadiusMul, 1.16, p);
  const coreAlpha = band.coreAlpha * lerp(base.coreBaseAlpha, 1.0, p);
  const collarAlpha = lerp(base.collarAlpha, 0.92, p);
  return {
    coreR,
    collarR,
    coreAlpha,
    collarAlpha,
    additive: false,
  };
}

export function getSilhouetteProtrusionSpec(kind) {
  if (kind === 'drifter') return DRIFTER_ART_BASELINE.protrusion;
  return BOSS_ART_BASELINE[kind]?.protrusion || null;
}

// Static per-boss protrusion geometry tables (zero per-frame allocations).
// Void-eye: 6 sharp eyelid spikes (3 upper + 3 lower) + 4 elongated side tentacles (hull 0.67 -> ~0.52).
const VOID_EYE_HORNS = [
  { rx: -0.24, ry: -0.34, angle: -Math.PI / 2 - 0.58, lenFrac: 1.02, baseW: 0.14, curve: -0.18, freq: 1.7, ph: 0.4 },
  { rx:  0.03, ry: -0.38, angle: -Math.PI / 2 + 0.08, lenFrac: 1.24, baseW: 0.15, curve:  0.20, freq: 1.4, ph: 1.9 },
  { rx:  0.28, ry: -0.30, angle: -Math.PI / 2 + 0.66, lenFrac: 0.92, baseW: 0.13, curve:  0.14, freq: 2.1, ph: 3.3 },
  { rx: -0.24, ry:  0.34, angle:  Math.PI / 2 + 0.56, lenFrac: 0.94, baseW: 0.13, curve:  0.16, freq: 1.9, ph: 1.1 },
  { rx:  0.02, ry:  0.38, angle:  Math.PI / 2 - 0.06, lenFrac: 1.14, baseW: 0.14, curve: -0.18, freq: 1.5, ph: 2.7 },
  { rx:  0.26, ry:  0.32, angle:  Math.PI / 2 - 0.62, lenFrac: 0.88, baseW: 0.12, curve: -0.14, freq: 2.2, ph: 4.2 },
];
const VOID_EYE_SIDE_TENTACLES = [
  { side: -1, ry: -0.08, angle: Math.PI + 0.22, lenFrac: 1.22, baseW: 0.10, curl: -0.24, freq: 2.3, ph: 0.8 },
  { side: -1, ry:  0.18, angle: Math.PI - 0.38, lenFrac: 1.02, baseW: 0.09, curl:  0.22, freq: 2.9, ph: 2.4 },
  { side:  1, ry: -0.10, angle: -0.22,          lenFrac: 1.14, baseW: 0.10, curl:  0.22, freq: 2.5, ph: 1.5 },
  { side:  1, ry:  0.18, angle:  0.36,          lenFrac: 1.28, baseW: 0.10, curl: -0.26, freq: 2.0, ph: 3.7 },
];
const MAGMA_DORSAL_SPIKES = [
  { angle: -Math.PI / 2 - 0.84, lenFrac: 0.68, baseW: 0.17, lean: -0.14, freq: 1.8, ph: 0.3 },
  { angle: -Math.PI / 2 - 0.42, lenFrac: 0.86, baseW: 0.19, lean: -0.06, freq: 2.2, ph: 1.4 },
  { angle: -Math.PI / 2 + 0.02, lenFrac: 0.96, baseW: 0.21, lean:  0.04, freq: 1.6, ph: 2.6 },
  { angle: -Math.PI / 2 + 0.44, lenFrac: 0.80, baseW: 0.18, lean:  0.08, freq: 2.4, ph: 3.9 },
  { angle: -Math.PI / 2 + 0.84, lenFrac: 0.64, baseW: 0.16, lean:  0.15, freq: 2.0, ph: 5.1 },
];
// Final-bloom: 5 sleek long uneven outer petals with >=16px gaps (hull 0.79 -> ~0.68).
const FINAL_BLOOM_OUTER_PETALS = [
  { angleOff: 0.00,        lenFrac: 1.28, widthFrac: 0.20, freq: 1.7, ph: 0.2 },
  { angleOff: TAU * 0.205, lenFrac: 1.04, widthFrac: 0.16, freq: 2.1, ph: 1.5 },
  { angleOff: TAU * 0.392, lenFrac: 1.42, widthFrac: 0.21, freq: 1.5, ph: 2.8 },
  { angleOff: TAU * 0.608, lenFrac: 1.08, widthFrac: 0.17, freq: 2.3, ph: 4.1 },
  { angleOff: TAU * 0.798, lenFrac: 1.22, widthFrac: 0.19, freq: 1.9, ph: 5.3 },
];

function drawVoidEyeProtrusions(ctx, rig, w, h, size, morphPos, sweeping) {
  const bodyR = size * 0.5;
  const bodyFill = BOSS_VALUE_BANDS['void-eye'].bodyColor;
  const ridgeStroke = '#3b1664';
  const velLag = clamp((rig.angVel || 0) * 0.045, -0.16, 0.16);
  const sweepMul = sweeping ? 1.85 : 1;

  // 6 long asymmetric eyelid spikes (3 upper + 3 lower)
  for (let i = 0; i < VOID_EYE_HORNS.length; i++) {
    const sp = VOID_EYE_HORNS[i];
    const sway = Math.sin(rig.t * sp.freq * sweepMul + rig.phase + sp.ph) * 0.075 + velLag;
    const len = bodyR * (sp.lenFrac + morphPos * 0.08);
    const bw = bodyR * sp.baseW;
    const bend = len * (sp.curve + Math.sin(rig.t * (sp.freq + 0.6) + sp.ph) * 0.06);
    ctx.save();
    ctx.translate(sp.rx * w, sp.ry * h);
    ctx.rotate(sp.angle + sway);
    ctx.beginPath();
    ctx.moveTo(0, -bw * 0.55);
    ctx.quadraticCurveTo(len * 0.48, -bw * 0.32 + bend * 0.45, len, bend);
    ctx.quadraticCurveTo(len * 0.52, bw * 0.30 + bend * 0.55, 0, bw * 0.55);
    ctx.closePath();
    ctx.fillStyle = bodyFill;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(len * 0.10, 0);
    ctx.quadraticCurveTo(len * 0.52, bend * 0.48, len * 0.90, bend * 0.92);
    ctx.strokeStyle = ridgeStroke;
    ctx.lineWidth = Math.max(1.2, size * 0.008);
    ctx.stroke();
    ctx.restore();
  }

  // 4 elongated sweeping side tentacles (2 left, 2 right)
  for (let i = 0; i < VOID_EYE_SIDE_TENTACLES.length; i++) {
    const sp = VOID_EYE_SIDE_TENTACLES[i];
    const wave1 = Math.sin(rig.t * sp.freq * sweepMul + rig.phase + sp.ph);
    const wave2 = Math.sin(rig.t * sp.freq * sweepMul - 0.95 + rig.phase + sp.ph);
    const sway = wave1 * (sweeping ? 0.14 : 0.085) + velLag * 1.1;
    const len = bodyR * (sp.lenFrac + morphPos * 0.10);
    const bw = bodyR * sp.baseW;
    const c1y = len * (sp.curl * 0.45 + wave1 * 0.10);
    const tipY = len * (sp.curl * 0.72 + wave2 * 0.16);
    ctx.save();
    ctx.translate(sp.side * w * 0.34, sp.ry * h);
    ctx.rotate(sp.angle + sway);
    ctx.beginPath();
    ctx.moveTo(0, -bw * 0.52);
    ctx.quadraticCurveTo(len * 0.46, c1y - bw * 0.28, len, tipY);
    ctx.quadraticCurveTo(len * 0.48, c1y + bw * 0.30, 0, bw * 0.52);
    ctx.closePath();
    ctx.fillStyle = bodyFill;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(len * 0.08, 0);
    ctx.quadraticCurveTo(len * 0.48, c1y, len * 0.88, tipY * 0.92);
    ctx.strokeStyle = ridgeStroke;
    ctx.lineWidth = Math.max(1.1, size * 0.007);
    ctx.stroke();
    ctx.restore();
  }
}

function drawMagmaBeastProtrusions(ctx, rig, w, h, size, plateOpen, extraPushPx, morphPos) {
  const bodyR = size * 0.5;
  const bodyFill = BOSS_VALUE_BANDS['magma-beast'].bodyColor;
  const bevelFill = '#3b1c12';
  const crackStroke = '#9a3412';
  const pushOut = Math.max(0, plateOpen) * size * 0.55 + Math.max(0, extraPushPx) * 0.55;

  for (const side of [-1, 1]) {
    const heave = Math.sin(rig.t * 1.9 + rig.phase + side * 1.3) * 0.045;
    const outLen = bodyR * (1.20 + morphPos * 0.12);
    ctx.save();
    ctx.translate(side * (w * 0.26 + pushOut * 0.45), h * 0.10);
    ctx.rotate(side * (heave + morphPos * 0.06));
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.16);
    ctx.lineTo(side * outLen * 0.58, -h * 0.14);
    ctx.lineTo(side * outLen, h * 0.02);
    ctx.lineTo(side * outLen * 0.88, h * 0.26);
    ctx.lineTo(side * outLen * 0.28, h * 0.28);
    ctx.lineTo(0, h * 0.20);
    ctx.closePath();
    ctx.fillStyle = bodyFill;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.16);
    ctx.lineTo(side * outLen * 0.58, -h * 0.14);
    ctx.lineTo(side * outLen * 0.54, -h * 0.01);
    ctx.lineTo(0, -h * 0.02);
    ctx.closePath();
    ctx.fillStyle = bevelFill;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(side * outLen * 0.14, h * 0.06);
    ctx.lineTo(side * outLen * 0.72, h * 0.09);
    ctx.strokeStyle = crackStroke;
    ctx.lineWidth = Math.max(1.2, size * 0.008);
    ctx.stroke();
    ctx.restore();
  }

  for (let i = 0; i < MAGMA_DORSAL_SPIKES.length; i++) {
    const sp = MAGMA_DORSAL_SPIKES[i];
    const rockSway = Math.sin(rig.t * sp.freq + rig.phase + sp.ph) * 0.04;
    const len = bodyR * (sp.lenFrac + morphPos * 0.08) + pushOut * 0.25;
    const bw = bodyR * sp.baseW;
    const ax = Math.cos(sp.angle) * w * 0.34;
    const ay = Math.sin(sp.angle) * h * 0.34;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(sp.angle + sp.lean + rockSway);
    ctx.beginPath();
    ctx.moveTo(0, -bw * 0.56);
    ctx.lineTo(len * 0.54, -bw * 0.34);
    ctx.lineTo(len, 0);
    ctx.lineTo(len * 0.58, bw * 0.36);
    ctx.lineTo(0, bw * 0.56);
    ctx.closePath();
    ctx.fillStyle = bodyFill;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -bw * 0.56);
    ctx.lineTo(len * 0.54, -bw * 0.34);
    ctx.lineTo(len, 0);
    ctx.lineTo(len * 0.22, 0);
    ctx.closePath();
    ctx.fillStyle = bevelFill;
    ctx.fill();
    ctx.restore();
  }
}

function drawAbyssMotherProtrusions(ctx, rig, w, h, size, bell, pushing, morphPos) {
  const bodyR = size * 0.5;
  const bodyFill = BOSS_VALUE_BANDS['abyss-mother'].bodyColor;
  const rayStroke = '#144454';
  const freq = pushing ? 4.2 : 2.1;
  const velLag = clamp((rig.angVel || 0) * 0.05, -0.16, 0.16);

  // 2 extended sweeping side fins
  for (const side of [-1, 1]) {
    const ph = rig.phase + (side < 0 ? 0 : 0.45);
    const finWave = Math.sin(rig.t * freq + ph) * 0.12 - side * bell * 0.07 + velLag;
    const tipLag = Math.sin(rig.t * freq - 0.85 + ph) * bodyR * 0.08;
    const finSpan = bodyR * (1.04 + morphPos * 0.10);
    const finDrop = bodyR * 1.16;
    ctx.save();
    ctx.translate(side * w * 0.30, -h * 0.12);
    ctx.rotate(finWave);
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.16);
    ctx.quadraticCurveTo(side * finSpan * 0.62, -h * 0.22 + tipLag * 0.4, side * finSpan, finDrop * 0.40 + tipLag);
    ctx.quadraticCurveTo(side * finSpan * 0.66, finDrop * 0.72 + tipLag * 0.6, side * finSpan * 0.24, finDrop * 0.46);
    ctx.quadraticCurveTo(side * finSpan * 0.10, finDrop * 0.26, 0, h * 0.16);
    ctx.closePath();
    ctx.fillStyle = bodyFill;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(side * finSpan * 0.06, -h * 0.04);
    ctx.quadraticCurveTo(side * finSpan * 0.50, finDrop * 0.08 + tipLag * 0.4, side * finSpan * 0.86, finDrop * 0.38 + tipLag * 0.85);
    ctx.moveTo(side * finSpan * 0.06, h * 0.06);
    ctx.quadraticCurveTo(side * finSpan * 0.40, finDrop * 0.28 + tipLag * 0.3, side * finSpan * 0.62, finDrop * 0.48 + tipLag * 0.55);
    ctx.strokeStyle = rayStroke;
    ctx.lineWidth = Math.max(1.2, size * 0.008);
    ctx.stroke();
    ctx.restore();
  }

  // 1 long trailing bottom tail fin (extended further outward for lower hull solidity ~0.60)
  const tailLen = bodyR * (1.84 + morphPos * 0.12);
  const lagShift = clamp(-(rig.lagX || 0) * 0.55, -bodyR * 0.22, bodyR * 0.22);
  const sway1 = Math.sin(rig.t * freq + rig.phase) * bodyR * 0.12 + lagShift * 0.55;
  const sway2 = Math.sin(rig.t * freq - 1.05 + rig.phase) * bodyR * 0.22 + lagShift;
  const rootW = w * 0.16;
  const waistW = w * 0.07;
  const flukeW = w * 0.36;
  ctx.save();
  ctx.translate(0, h * 0.30);
  ctx.beginPath();
  ctx.moveTo(-rootW, 0);
  ctx.quadraticCurveTo(sway1 - waistW, tailLen * 0.40, sway2 - flukeW, tailLen * 0.86);
  ctx.quadraticCurveTo(sway2 - flukeW * 0.55, tailLen * 1.04, sway2 - flukeW * 0.10, tailLen * 0.74);
  ctx.lineTo(sway2 + flukeW * 0.10, tailLen * 0.78);
  ctx.quadraticCurveTo(sway2 + flukeW * 0.62, tailLen * 1.08, sway2 + flukeW * 0.96, tailLen * 0.84);
  ctx.quadraticCurveTo(sway1 + waistW, tailLen * 0.40, rootW, 0);
  ctx.closePath();
  ctx.fillStyle = bodyFill;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, tailLen * 0.04);
  ctx.quadraticCurveTo(sway1, tailLen * 0.38, sway2, tailLen * 0.76);
  ctx.strokeStyle = rayStroke;
  ctx.lineWidth = Math.max(1.2, size * 0.008);
  ctx.stroke();
  ctx.restore();
}

function drawFinalBloomProtrusions(ctx, rig, size, crownRot, open, outerExtraPush, p2Pos, p3Pos) {
  const bodyR = size * 0.5;
  const bodyFill = BOSS_VALUE_BANDS['final-bloom'].bodyColor;
  const veinStroke = '#4c1d6e';
  const baseR = bodyR * 0.70 + (open - 0.35) * size * 0.07 + Math.max(0, outerExtraPush) * 0.55;

  // 5 sleek long outer petals extending well beyond body disc at uneven lengths with clear >=16px gaps.
  for (let i = 0; i < FINAL_BLOOM_OUTER_PETALS.length; i++) {
    const sp = FINAL_BLOOM_OUTER_PETALS[i];
    const sway = Math.sin(rig.t * sp.freq + rig.phase + sp.ph) * 0.075;
    const ang = crownRot + sp.angleOff + sway;
    const len = bodyR * (sp.lenFrac + p2Pos * 0.08 + p3Pos * 0.06);
    const pw = bodyR * sp.widthFrac;
    const tipBend = Math.sin(rig.t * (sp.freq + 0.5) - 0.7 + sp.ph) * pw * 0.28;
    ctx.save();
    ctx.rotate(ang);
    ctx.translate(baseR, 0);
    ctx.beginPath();
    ctx.moveTo(-bodyR * 0.08, -pw * 0.38);
    ctx.quadraticCurveTo(len * 0.38, -pw * 0.74, len, tipBend);
    ctx.quadraticCurveTo(len * 0.38, pw * 0.74, -bodyR * 0.08, pw * 0.38);
    ctx.closePath();
    ctx.fillStyle = bodyFill;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.46, tipBend * 0.45, len * 0.88, tipBend * 0.92);
    ctx.strokeStyle = veinStroke;
    ctx.lineWidth = Math.max(1.2, size * 0.008);
    ctx.stroke();
    ctx.restore();
  }
}

function smoothstep01(u) {
  const x = clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
}

// Relative sRGB luminance (0..1) and WCAG contrast ratio (>= 1) for pure value-band assertions.
export function relativeLuminance(hex) {
  if (typeof hex !== 'string') return 0;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length !== 6) return 0;
  const toLin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return 0;
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

export function contrastRatio(hexA, hexB) {
  const lA = relativeLuminance(hexA);
  const lB = relativeLuminance(hexB);
  const hi = Math.max(lA, lB);
  const lo = Math.min(lA, lB);
  return (hi + 0.05) / (lo + 0.05);
}

// Pure evaluation of the 3-beat boss phase transition curve at elapsed timer (seconds).
export function evalBossPhaseBeat(timer) {
  const { beat1End, beat2End, beat3End, recoilMin, overshootMax, settleVal } = BOSS_PHASE_TRANSITION;
  if (!(timer > 0)) return { value: 0, beat: 0 };
  if (timer <= beat1End) {
    const u = smoothstep01(timer / beat1End);
    return { value: lerp(0, recoilMin, u), beat: 1 };
  }
  if (timer <= beat2End) {
    const u = smoothstep01((timer - beat1End) / (beat2End - beat1End));
    return { value: lerp(recoilMin, overshootMax, u), beat: 2 };
  }
  if (timer < beat3End) {
    const u = smoothstep01((timer - beat2End) / (beat3End - beat2End));
    return { value: lerp(overshootMax, settleVal, u), beat: 3 };
  }
  return { value: settleVal, beat: 0 };
}

function stepPhaseChannel(triggered, prevActive, prevTimer, dt) {
  const { duration } = BOSS_PHASE_TRANSITION;
  const active = Boolean(prevActive || triggered);
  if (!active) {
    return { active: false, timer: 0, value: 0, beat: 0, settled: false };
  }
  const stepDt = dt > 0 && Number.isFinite(dt) ? dt : 0;
  const timer = Math.min(duration, Math.max(0, prevTimer || 0) + stepDt);
  const { value, beat } = evalBossPhaseBeat(timer);
  return { active: true, timer, value, beat, settled: timer >= duration };
}

// Pure deterministic boss phase morph state machine (dt-driven, immutable).
// Single-threshold bosses return { kind, morph, p2, p3: 0, active, timer, beat, settled }.
// final-bloom (0.66 / 0.33) returns { kind, p2, p3, morph: p2, p2Active, p3Active, p2Timer, p3Timer, ... }.
export function bossPhaseMorph(kind, hpFrac, prevMorph = null, dt = 0) {
  const thresholds = BOSS_PHASE_THRESHOLDS[kind] || [0.5];
  const hp = typeof hpFrac === 'number' && Number.isFinite(hpFrac) ? hpFrac : 1;

  if (thresholds.length >= 2) {
    const prev = prevMorph && typeof prevMorph === 'object' ? prevMorph : null;
    const ch2 = stepPhaseChannel(
      hp <= thresholds[0],
      prev ? Boolean(prev.p2Active) : false,
      prev ? (prev.p2Timer || 0) : 0,
      dt,
    );
    const ch3 = stepPhaseChannel(
      hp <= thresholds[1],
      prev ? Boolean(prev.p3Active) : false,
      prev ? (prev.p3Timer || 0) : 0,
      dt,
    );
    return {
      kind,
      p2: ch2.value,
      p3: ch3.value,
      morph: ch2.value,
      active: ch2.active || ch3.active,
      p2Active: ch2.active,
      p3Active: ch3.active,
      p2Timer: ch2.timer,
      p3Timer: ch3.timer,
      p2Beat: ch2.beat,
      p3Beat: ch3.beat,
      timer: ch3.active ? ch3.timer : ch2.timer,
      beat: ch3.beat || ch2.beat,
      settled: (ch2.active || ch3.active) && (!ch2.active || ch2.settled) && (!ch3.active || ch3.settled),
    };
  }

  const prev = prevMorph && typeof prevMorph === 'object' ? prevMorph : null;
  const prevNum = typeof prevMorph === 'number' && Number.isFinite(prevMorph) ? prevMorph : 0;
  const prevActive = prev ? Boolean(prev.active) : prevNum !== 0;
  const prevTimer = prev
    ? (prev.timer || 0)
    : (prevNum >= 1 ? BOSS_PHASE_TRANSITION.duration : 0);
  const ch = stepPhaseChannel(hp <= thresholds[0], prevActive, prevTimer, dt);
  return {
    kind,
    morph: ch.value,
    p2: ch.value,
    p3: 0,
    active: ch.active,
    timer: ch.timer,
    beat: ch.beat,
    settled: ch.settled,
  };
}

// ---------- Pure per-boss phase geometry helpers (exported for tests) ----------
export function voidEyeLidPeelPx(size, morph = 1) {
  if (!morph) return 0;
  const m = BOSS_PHASE_METRICS['void-eye'];
  return morph * Math.max(m.minPeelPx, size * m.peelSizeFrac);
}

export function magmaPlatePushPx(size, morph = 1) {
  if (!morph) return 0;
  const m = BOSS_PHASE_METRICS['magma-beast'];
  return morph * Math.max(m.minPushPx, size * m.pushSizeFrac);
}

export function abyssMawEvertPx(size, morph = 1) {
  if (!morph) return 0;
  const m = BOSS_PHASE_METRICS['abyss-mother'];
  return morph * Math.max(m.minMawEvertPx, size * m.mawEvertSizeFrac);
}

export function abyssBroodOrbitRadius(size, morph = 1) {
  const m = BOSS_PHASE_METRICS['abyss-mother'];
  const bodyR = size * 0.5;
  const sacR = size * m.sacRadiusFrac;
  const gapPx = Math.max(m.minOrbitGapPx, size * m.orbitGapSizeFrac);
  const startR = bodyR * 0.55;
  const targetOrbitR = bodyR + gapPx + sacR;
  const orbitR = morph > 0 ? lerp(startR, targetOrbitR, morph) : startR;
  return {
    bodyR,
    sacR,
    gapPx,
    orbitR,
    edgeGapPx: orbitR - bodyR - sacR,
  };
}

export function finalBloomOuterPushPx(size, p2 = 1) {
  if (!p2) return 0;
  const m = BOSS_PHASE_METRICS['final-bloom'];
  return p2 * Math.max(m.minOuterPushPx, size * m.outerPushSizeFrac);
}

export function finalBloomInnerFold(size, p3 = 1) {
  const m = BOSS_PHASE_METRICS['final-bloom'];
  return {
    pushPx: p3 ? -p3 * Math.max(m.minInnerFoldPushPx, size * m.innerFoldSizeFrac) : 0,
    foldRotRad: p3 ? p3 * m.innerFoldRotRad : 0,
    scaleMul: clamp(1 - p3 * m.innerScaleReduction, 0.68, 1.06),
  };
}

export function finalBloomOrbitSpeeds(p2 = 0, p3 = 0, barraging = false) {
  const p2Clamped = clamp(p2, 0, 1);
  const preOuter = barraging ? 0.52 : 0.14;
  const postOuter = -(barraging ? 0.62 : (p3 > 0.5 ? 0.48 : 0.38));
  const preInner = -(barraging ? 0.65 : 0.42);
  const postInner = barraging ? 0.72 : (p3 > 0.5 ? 0.56 : 0.48);
  return {
    outerSpeed: lerp(preOuter, postOuter, p2Clamped),
    innerSpeed: lerp(preInner, postInner, p2Clamped),
  };
}

export function computeVoidEyePhaseMetrics(size, morph = 1) {
  const m = BOSS_PHASE_METRICS['void-eye'];
  const peelPx = voidEyeLidPeelPx(size, morph);
  const tentaclePushPx = morph * Math.max(m.tentaclePushMinPx, size * m.tentaclePushSizeFrac);
  const bodyR = size * 0.5;
  const coreR = morph > 0 ? bodyR * m.coreRadiusFrac * Math.min(1.08, 0.4 + 0.6 * morph) : 0;
  return {
    peelPx,
    totalGapPx: peelPx * 2,
    tentaclePushPx,
    bodyR,
    coreR,
    coreAreaRatio: bodyR > 0 ? (coreR / bodyR) ** 2 : 0,
    coreBrightnessBoost: BOSS_VALUE_BANDS['void-eye'].brightnessBoost,
  };
}

export function computeMagmaBeastPhaseMetrics(size, morph = 1) {
  const m = BOSS_PHASE_METRICS['magma-beast'];
  const bodyR = size * 0.5;
  const extraPushPx = magmaPlatePushPx(size, morph);
  const hingeRad = morph * m.hingeRad;
  const coreR = morph > 0 ? bodyR * m.coreRadiusFrac * Math.min(1.06, 0.4 + 0.6 * morph) : 0;
  return {
    plateCount: m.plateCount,
    extraPushPx,
    hingeRad,
    bodyR,
    coreR,
    coreAreaRatio: bodyR > 0 ? (coreR / bodyR) ** 2 : 0,
    coreBrightnessBoost: BOSS_VALUE_BANDS['magma-beast'].brightnessBoost,
  };
}

export function computeAbyssMotherPhaseMetrics(size, morph = 1) {
  const m = BOSS_PHASE_METRICS['abyss-mother'];
  const orbit = abyssBroodOrbitRadius(size, morph);
  const mawEvertPx = abyssMawEvertPx(size, morph);
  const mawScaleMul = 1 + morph * m.mawScaleBonus;
  const coreR = morph > 0 ? orbit.bodyR * m.coreRadiusFrac * Math.min(1.06, 0.55 + 0.45 * morph) : 0;
  return {
    sacCount: m.sacCount,
    bodyR: orbit.bodyR,
    sacR: orbit.sacR,
    minGapPx: orbit.gapPx,
    orbitR: orbit.orbitR,
    edgeGapPx: orbit.edgeGapPx,
    mawEvertPx,
    mawScaleMul,
    coreR,
    coreAreaRatio: orbit.bodyR > 0 ? (coreR / orbit.bodyR) ** 2 : 0,
    coreBrightnessBoost: BOSS_VALUE_BANDS['abyss-mother'].brightnessBoost,
  };
}

export function computeFinalBloomPhaseMetrics(size, p2 = 1, p3 = 1) {
  const m = BOSS_PHASE_METRICS['final-bloom'];
  const bodyR = size * 0.5;
  const outerPushPx = finalBloomOuterPushPx(size, p2);
  const innerFold = finalBloomInnerFold(size, p3);
  const speeds = finalBloomOrbitSpeeds(p2, p3, false);
  const coreR = p3 > 0 ? bodyR * m.coreRadiusFrac * Math.min(1.06, 0.4 + 0.6 * p3) : 0;
  return {
    outerPetalCount: m.outerPetalCount,
    innerPetalCount: m.innerPetalCount,
    outerPushPx,
    outerSpeed: speeds.outerSpeed,
    innerSpeed: speeds.innerSpeed,
    counterOrbiting: speeds.outerSpeed * speeds.innerSpeed < 0,
    innerFoldPushPx: innerFold.pushPx,
    innerFoldRotRad: innerFold.foldRotRad,
    innerScaleMul: innerFold.scaleMul,
    bodyR,
    coreR,
    coreAreaRatio: bodyR > 0 ? (coreR / bodyR) ** 2 : 0,
    coreBrightnessBoost: BOSS_VALUE_BANDS['final-bloom'].brightnessBoost,
  };
}

export function computeBossPhaseMetrics(kind, size, morphOrObj = 1) {
  if (kind === 'void-eye') {
    const m = typeof morphOrObj === 'object' && morphOrObj !== null ? (morphOrObj.morph ?? morphOrObj.p2 ?? 0) : morphOrObj;
    return computeVoidEyePhaseMetrics(size, m);
  }
  if (kind === 'magma-beast') {
    const m = typeof morphOrObj === 'object' && morphOrObj !== null ? (morphOrObj.morph ?? morphOrObj.p2 ?? 0) : morphOrObj;
    return computeMagmaBeastPhaseMetrics(size, m);
  }
  if (kind === 'abyss-mother') {
    const m = typeof morphOrObj === 'object' && morphOrObj !== null ? (morphOrObj.morph ?? morphOrObj.p2 ?? 0) : morphOrObj;
    return computeAbyssMotherPhaseMetrics(size, m);
  }
  const p2 = typeof morphOrObj === 'object' && morphOrObj !== null ? (morphOrObj.p2 ?? 0) : morphOrObj;
  const p3 = typeof morphOrObj === 'object' && morphOrObj !== null ? (morphOrObj.p3 ?? 0) : morphOrObj;
  return computeFinalBloomPhaseMetrics(size, p2, p3);
}

function effectiveBossHpFrac(kind, e) {
  let hpFrac = e.maxHp > 0 ? clamp(e.hp / e.maxHp, 0, 1) : 1;
  if (kind === 'final-bloom') {
    if (e.phase >= 3) hpFrac = Math.min(hpFrac, BOSS_PHASE_THRESHOLDS['final-bloom'][1]);
    else if (e.phase >= 2) hpFrac = Math.min(hpFrac, BOSS_PHASE_THRESHOLDS['final-bloom'][0]);
  } else if (e.phase >= 2) {
    const th = (BOSS_PHASE_THRESHOLDS[kind] || [0.5])[0];
    hpFrac = Math.min(hpFrac, th);
  }
  return hpFrac;
}

// Pure soft-saturating boss lag curve: soft deadzone suppresses idle micro-jitter
// while mid-range boost keeps cruise outer-core shift clear and tanh smoothly
// approaches cap without hard-clipping.
export function bossLagCurve(mag, size) {
  if (!(mag > 0) || !(size > 0)) return 0;
  const cap = size * 0.07;
  const m2 = mag * mag;
  const magEff = (m2 * mag) / (m2 + 0.28 * 0.28);
  const u = (magEff * (size / 40)) / cap;
  const uEff = u * (1 + 2.4 / (1 + u * 1.6));
  return cap * Math.tanh(uEff);
}

// Size-normalized layered boss lag (reused scratch, zero per-frame allocation):
// soft-saturates target via bossLagCurve and applies an absolute dt-scaled
// radial rate limit (<= 1.85px/frame at 60Hz regardless of boss size) stored on rig.
const _bossLag = { x: 0, y: 0 };
export function computeBossLag(rig, size, dt = 0) {
  const lx = rig.lagX || 0;
  const ly = rig.lagY || 0;
  const mag = Math.hypot(lx, ly);
  const targetMag = bossLagCurve(mag, size);
  const targetX = mag > 1e-6 ? (lx / mag) * targetMag : 0;
  const targetY = mag > 1e-6 ? (ly / mag) * targetMag : 0;
  if (rig.bossLagX === undefined) {
    rig.bossLagX = 0;
    rig.bossLagY = 0;
  }
  if (dt > 0) {
    const sdt = Math.min(dt, 0.05);
    const maxStep = 1.85 * (sdt * 60);
    const dx = targetX - rig.bossLagX;
    const dy = targetY - rig.bossLagY;
    const d = Math.hypot(dx, dy);
    if (d > maxStep && d > 1e-6) {
      rig.bossLagX += (dx / d) * maxStep;
      rig.bossLagY += (dy / d) * maxStep;
    } else {
      rig.bossLagX = targetX;
      rig.bossLagY = targetY;
    }
  }
  _bossLag.x = rig.bossLagX;
  _bossLag.y = rig.bossLagY;
  return _bossLag;
}

// Smoothed + rate-limited sight offset for final-bloom core so look flips
// glide cleanly instead of jumping ~11px in one frame.
const _bloomSight = { x: 0, y: 0 };
export function stepBloomSight(rig, targetLook, size, dt) {
  const targetLX = Math.cos(targetLook);
  const targetLY = Math.sin(targetLook);
  if (rig.bloomLookX === undefined) {
    rig.bloomLookX = targetLX;
    rig.bloomLookY = targetLY;
    rig.bloomSightX = targetLX * size * 0.04;
    rig.bloomSightY = targetLY * size * 0.04;
  } else if (dt > 0) {
    const sdt = Math.min(dt, 0.05);
    const blend = 1 - Math.exp(-sdt * 6.5);
    rig.bloomLookX = lerp(rig.bloomLookX, targetLX, blend);
    rig.bloomLookY = lerp(rig.bloomLookY, targetLY, blend);
    const tX = rig.bloomLookX * size * 0.04;
    const tY = rig.bloomLookY * size * 0.04;
    const maxStep = (size / 250) * 1.45 * (sdt * 60);
    const dx = tX - rig.bloomSightX;
    const dy = tY - rig.bloomSightY;
    const d = Math.hypot(dx, dy);
    if (d > maxStep && d > 1e-6) {
      rig.bloomSightX += (dx / d) * maxStep;
      rig.bloomSightY += (dy / d) * maxStep;
    } else {
      rig.bloomSightX = tX;
      rig.bloomSightY = tY;
    }
  }
  _bloomSight.x = rig.bloomSightX;
  _bloomSight.y = rig.bloomSightY;
  return _bloomSight;
}

function drawBossVoidEye(ctx, world, e, rig, img, spriteName, size, dt, hit, opts) {
  const { w, h } = aspectDims(img, size);
  const hpFrac = e.maxHp ? e.hp / e.maxHp : 1;
  const phase = e.phase || (hpFrac > 0.5 ? 1 : 2);
  const sweeping = e.action === 'tentacle-sweep' || e.action === 'tentacle-sweep-warn';
  const locking = e.action === 'pupil-lock';
  const exposed = e.action === 'exposed';
  const shielded = e.action === 'shield';

  // Smooth pupil tracking toward player (or locked aim during pupil-lock).
  const targetLook = (locking && e.actionData?.angle !== undefined)
    ? e.actionData.angle
    : (world?.player ? Math.atan2(world.player.y - e.y, world.player.x - e.x) : 0);
  const lookBlend = dt > 0 ? 1 - Math.exp(-dt * (locking ? 14 : 7)) : 1;
  const targetLX = Math.cos(targetLook);
  const targetLY = Math.sin(targetLook);
  rig.eyeLookX = rig.eyeLookX === undefined ? targetLX : lerp(rig.eyeLookX, targetLX, lookBlend);
  rig.eyeLookY = rig.eyeLookY === undefined ? targetLY : lerp(rig.eyeLookY, targetLY, lookBlend);

  // Periodic natural eyelid blink + tactical squint/flare.
  if (rig.blinkCd === undefined) rig.blinkCd = 2.4 + (rig.phase % 2.2);
  if (rig.blinkProg === undefined) rig.blinkProg = -1;
  if (dt > 0) {
    if (exposed) {
      rig.blinkProg = -1;
    } else if (rig.blinkProg >= 0) {
      rig.blinkProg += dt / 0.22;
      if (rig.blinkProg >= 1) {
        rig.blinkProg = -1;
        rig.blinkCd = 3.1 + ((rig.t * 1.7 + rig.phase) % 2.4);
      }
    } else {
      rig.blinkCd -= dt;
      if (rig.blinkCd <= 0 && !locking) {
        rig.blinkProg = 0;
      }
    }
  }
  const blinkAmt = rig.blinkProg >= 0 ? Math.sin(rig.blinkProg * Math.PI) : 0;
  const lidClose = exposed ? 0 : Math.max(blinkAmt, locking ? 0.26 : shielded ? 0.16 : 0);

  // World-space verlet tentacles tucked beneath the 8 painted tentacle arms.
  // Side chains are elongated so void-eye reads with sweeping lateral tentacles at 64px.
  if (!rig.chains || rig.chainsKind !== 'void-eye') {
    rig.chainsKind = 'void-eye';
    rig.chains = Array.from({ length: 8 }, (_, i) => {
      const a = ((i + 0.5) / 8) * TAU;
      const ax = e.x + Math.cos(a) * w * 0.30;
      const ay = e.y + Math.sin(a) * h * 0.30;
      const isSide = Math.abs(Math.cos(a)) > 0.55;
      const c = new Chain(ax, ay, 8, size * (isSide ? 0.122 : 0.088));
      c.reset(ax, ay, Math.cos(a), Math.sin(a));
      return c;
    });
  }
  const tendrilLayers = [
    [1.0, 'rgba(24, 8, 40, 0.88)'],
    [0.52, 'rgba(139, 70, 226, 0.78)'],
    [0.20, 'rgba(216, 180, 254, 0.75)'],
  ];
  const pm = rig.phaseMorph || bossPhaseMorph('void-eye', 1, null, 0);
  const morph = pm.morph || 0;
  const morphPos = clamp(morph, 0, 1);
  const peelPx = voidEyeLidPeelPx(size, morph);
  const mEye = BOSS_PHASE_METRICS['void-eye'];
  const vEye = BOSS_VALUE_BANDS['void-eye'];
  const sweepBoost = sweeping ? 2.4 : (phase >= 2 ? 1.35 + morphPos * 0.35 : 1.0);
  const tentSubdiv = (world?.quality || getQuality()) === 'high' ? 3 : 2;
  rig.chains.forEach((chain, i) => {
    const baseA = ((i + 0.5) / 8) * TAU + Math.sin(rig.t * 1.4 + i) * 0.14;
    const sweepAng = (sweeping && e.actionData?.curAngle !== undefined)
      ? angLerp(baseA, e.actionData.curAngle, 0.35)
      : baseA;
    const ax = e.x + Math.cos(sweepAng) * w * 0.29;
    const ay = e.y + Math.sin(sweepAng) * h * 0.29;
    const spreadForce = 18 + morphPos * 22;
    chain.step(ax, ay, dt, 0.83, 19 * sweepBoost, rig.t, i * 1.9 + rig.phase,
      (3.0 + (i % 3) * 0.8) * sweepBoost, Math.cos(sweepAng) * spreadForce, Math.sin(sweepAng) * spreadForce);
    drawTaperedTentacle(ctx, chain.nodes, size * (0.030 + morphPos * 0.011), tendrilLayers, tentSubdiv);
  });

  const bl = computeBossLag(rig, size, dt);
  const hl = computeHitLayerOffsets(rig, size, rig.hitAmp, 0.65);
  const blOuterX = bl.x + hl.outerX, blOuterY = bl.y + hl.outerY;
  const blInnerX = bl.x * 0.58 + hl.innerX, blInnerY = bl.y * 0.58 + hl.innerY;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);

  // Silhouette-first protrusions (6 sharp eyelid spikes + 4 elongated side tentacles).
  ctx.save();
  ctx.translate(blOuterX, blOuterY);
  drawVoidEyeProtrusions(ctx, rig, w, h, size, morphPos, sweeping);
  ctx.restore();

  // Feathered body underlay first: rides inner midpoint so outer tentacles and
  // brow/eye always overlap same-tone body with no seam or crescent.
  drawFeatheredDisc(ctx, img, w, h, blInnerX, blInnerY, 1.0, { alpha: 0.8, feather: 0.42, overlap: true });

  // 1. 8 articulated painted outer tentacles (outer layer lag 1.00).
  const tentacleFlare = getOpenSpring(rig, 'void-eye').step(
    sweeping ? 0.85 : exposed ? 0.72 : 0.35 + (phase - 1) * 0.18 + morph * mEye.tentacleFlareBonus,
    dt,
  );
  const extraTentaclePush = morph * Math.max(mEye.tentaclePushMinPx, size * mEye.tentaclePushSizeFrac);
  ctx.save();
  ctx.translate(blOuterX, blOuterY);
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * TAU;
    const a1 = ((i + 1) / 8) * TAU;
    const writhe = Math.sin(rig.t * (sweeping ? 5.2 : 2.1) + i * 1.4 + rig.phase) * (sweeping ? 0.12 : 0.055);
    const push = (tentacleFlare - 0.35) * size * 0.075 + extraTentaclePush + Math.sin(rig.t * 2.8 + i * 2.1) * size * 0.015;
    sectorAspect(ctx, img, w, h, a0 - 0.10, a1 + 0.10, 0.30, 1.06, writhe, push);
  }
  ctx.restore();

  // 2. Eye socket background + tracked cosmic iris & slit pupil inside eye oval (inner lag 0.58, iris core 0.22).
  const eyeRx = w * 0.235;
  const eyeRy = h * 0.225;
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  ctx.beginPath();
  ctx.ellipse(0, 0, eyeRx, eyeRy, 0, 0, TAU);
  ctx.clip();

  ctx.fillStyle = '#090314';
  ctx.fillRect(-eyeRx - 2, -eyeRy - 2, eyeRx * 2 + 4, eyeRy * 2 + 4);

  const trackX = clamp(rig.eyeLookX * w * 0.068 - bl.x * 0.36 + (hl.coreX - hl.innerX), -eyeRx * 0.42, eyeRx * 0.42);
  const trackY = clamp(rig.eyeLookY * h * 0.062 - bl.y * 0.36 + (hl.coreY - hl.innerY), -eyeRy * 0.42, eyeRy * 0.42);
  const irisScale = locking ? 1.12 : exposed ? 1.18 : 1.02 + Math.sin(rig.t * 3.1 + rig.phase) * 0.03;
  ctx.save();
  ctx.translate(trackX, trackY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.core, HIT_LAYER_DELAY.inner);
  ctx.scale(locking ? irisScale * 0.92 : irisScale, irisScale);
  ctx.drawImage(getPrescaledSprite(img, w * irisScale, h * irisScale), -w * 0.5, -h * 0.5, w, h);

  // Always-on high-contrast non-additive iris/core disc + dark collar ring (core 51->56, +47% over dark body/edge).
  const coreEye = computeBossCoreDrawParams('void-eye', size * 0.5, morph);
  fillUnitRadial(ctx, unitRadial(ctx, 'boss-collar-void-eye', GRAD_STOPS.bossCollarVoidEye), coreEye.collarR, coreEye.collarAlpha);
  fillUnitRadial(ctx, unitRadial(ctx, 'boss-core-void-eye', GRAD_STOPS.bossCoreVoidEye), coreEye.coreR, coreEye.coreAlpha);
  ctx.save();
  ctx.globalAlpha *= lerp(0.88, 0.96, morphPos);
  ctx.fillStyle = vEye.bodyColor;
  ctx.beginPath();
  ctx.ellipse(0, 0, Math.max(1.5, w * (locking ? 0.022 : 0.028)), Math.max(3, h * lerp(0.115, 0.135, morphPos)), 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = vEye.coreColor;
  ctx.lineWidth = Math.max(1.2, size * 0.009);
  ctx.stroke();
  ctx.restore();

  // Crisp glowing slit-pupil emphasis so lock-on/tracking reads cleanly in combat.
  if (locking || exposed) {
    ctx.strokeStyle = locking ? 'rgba(251, 113, 133, 0.85)' : 'rgba(103, 232, 249, 0.85)';
    ctx.lineWidth = Math.max(1.8, size * 0.014);
    ctx.beginPath();
    ctx.ellipse(0, 0, w * (locking ? 0.035 : 0.058), h * 0.145, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Upper & lower crystalline eyelids closing smoothly during blink / squint.
  if (lidClose > 0.01) {
    const lidH = eyeRy * clamp(lidClose, 0, 1) * 1.08;
    const qRy = Math.round(eyeRy);
    const qLh = Math.max(1, Math.round(lidH));
    let upperGrad, lowerGrad;
    if (gradientCache) {
      let byKey = gradientCache.get(ctx);
      if (!byKey) { byKey = new Map(); gradientCache.set(ctx, byKey); }
      const uKey = `lid-u|${qRy}|${qLh}`;
      const lKey = `lid-l|${qRy}|${qLh}`;
      upperGrad = byKey.get(uKey);
      if (!upperGrad) {
        if (byKey.size > 96) byKey.clear();
        upperGrad = ctx.createLinearGradient(0, -qRy, 0, -qRy + qLh);
        upperGrad.addColorStop(0, '#120824');
        upperGrad.addColorStop(0.75, '#241042');
        upperGrad.addColorStop(1, '#581c87');
        byKey.set(uKey, upperGrad);
      }
      lowerGrad = byKey.get(lKey);
      if (!lowerGrad) {
        lowerGrad = ctx.createLinearGradient(0, qRy, 0, qRy - qLh);
        lowerGrad.addColorStop(0, '#120824');
        lowerGrad.addColorStop(0.75, '#241042');
        lowerGrad.addColorStop(1, '#581c87');
        byKey.set(lKey, lowerGrad);
      }
    } else {
      upperGrad = ctx.createLinearGradient(0, -eyeRy, 0, -eyeRy + lidH);
      upperGrad.addColorStop(0, '#120824');
      upperGrad.addColorStop(0.75, '#241042');
      upperGrad.addColorStop(1, '#581c87');
      lowerGrad = ctx.createLinearGradient(0, eyeRy, 0, eyeRy - lidH);
      lowerGrad.addColorStop(0, '#120824');
      lowerGrad.addColorStop(0.75, '#241042');
      lowerGrad.addColorStop(1, '#581c87');
    }
    ctx.fillStyle = upperGrad;
    ctx.beginPath();
    ctx.moveTo(-eyeRx - 4, -eyeRy - 4);
    ctx.lineTo(eyeRx + 4, -eyeRy - 4);
    ctx.lineTo(eyeRx + 4, -eyeRy + lidH * 0.82);
    ctx.quadraticCurveTo(0, -eyeRy + lidH * 1.22, -eyeRx - 4, -eyeRy + lidH * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = locking ? '#fb7185' : '#c084fc';
    ctx.lineWidth = Math.max(1.6, size * 0.012);
    ctx.stroke();

    ctx.fillStyle = lowerGrad;
    ctx.beginPath();
    ctx.moveTo(-eyeRx - 4, eyeRy + 4);
    ctx.lineTo(eyeRx + 4, eyeRy + 4);
    ctx.lineTo(eyeRx + 4, eyeRy - lidH * 0.82);
    ctx.quadraticCurveTo(0, eyeRy - lidH * 1.22, -eyeRx - 4, eyeRy - lidH * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = locking ? '#fb7185' : '#c084fc';
    ctx.lineWidth = Math.max(1.6, size * 0.012);
    ctx.stroke();
  }
  ctx.restore();

  // Soft same-tone rim over the eye aperture edge (feathered strokes, no
  // hard ellipse seam against the brow/underlay).
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  for (const [lw, alpha] of [[size * 0.045, 0.16], [size * 0.028, 0.22], [size * 0.015, 0.28]]) {
    ctx.strokeStyle = `rgba(46, 16, 84, ${alpha})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(0, 0, eyeRx * 1.01, eyeRy * 1.01, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();

  // 4. Surrounding crystalline obsidian brow/eyelid rim (annulus outside the eye aperture).
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(w, h) * 0.49, 0, TAU);
  ctx.ellipse(0, 0, eyeRx * 0.96, eyeRy * 0.96, 0, 0, TAU, true);
  ctx.clip('evenodd');
  const browPulse = 1 + Math.sin(rig.t * 2.2 + rig.phase) * 0.007;
  ctx.scale(browPulse, browPulse);
  ctx.drawImage(getPrescaledSprite(img, w, h), -w * 0.5, -h * 0.5, w, h);
  ctx.restore();

  // Edge-darken radial vignette annulus over outer brow & tentacle bases (darker than core/mid).
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  fillUnitRadialEllipse(ctx, unitRadial(ctx, 'boss-edge-void-eye', GRAD_STOPS.bossEdgeVoidEye), w * 0.49, h * 0.49, BOSS_ART_BASELINE['void-eye'].edgeDarkenAlpha);
  ctx.restore();

  // 5. Phase 2 separated crystalline eyelid plates peeled >=12px outward beyond the eye oval (drawn even when not blinking).
  if (pm.active || Math.abs(peelPx) > 0.01) {
    const plateAlpha = pm.active ? clamp(0.68 + morphPos * 0.32, 0.60, 1) : clamp(Math.abs(morph) * 4, 0, 1);
    const plateW = eyeRx * 2.18;
    const plateH = Math.max(8, eyeRy * 0.42);
    ctx.save();
    ctx.translate(blInnerX, blInnerY);
    applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
    ctx.globalAlpha *= plateAlpha;
    for (const side of [-1, 1]) {
      const lidY = side * (eyeRy + peelPx);
      const lidTilt = side * (morph * 0.055 + Math.sin(rig.t * 2.1 + rig.phase + side) * 0.018);
      ctx.save();
      ctx.translate(0, lidY);
      ctx.rotate(lidTilt);
      ctx.beginPath();
      ctx.moveTo(-plateW * 0.56, -side * plateH * 0.22);
      ctx.lineTo(-plateW * 0.30, side * plateH * 0.52);
      ctx.lineTo(0, side * plateH * 0.72);
      ctx.lineTo(plateW * 0.30, side * plateH * 0.52);
      ctx.lineTo(plateW * 0.56, -side * plateH * 0.22);
      ctx.lineTo(plateW * 0.26, -side * plateH * 0.02);
      ctx.lineTo(0, -side * plateH * 0.14);
      ctx.lineTo(-plateW * 0.26, -side * plateH * 0.02);
      ctx.closePath();
      ctx.fillStyle = vEye.bodyColor;
      ctx.fill();
      ctx.save();
      ctx.clip();
      const srcY = side < 0 ? 0.14 : 0.64;
      crop(ctx, img, 0.22, srcY, 0.56, 0.22, 0, side * plateH * 0.2, plateW * 1.16, plateH * 1.05);
      ctx.restore();
      ctx.strokeStyle = vEye.coreRimColor;
      ctx.lineWidth = Math.max(1.8, size * 0.013);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-plateW * 0.32, side * plateH * 0.30);
      ctx.lineTo(0, side * plateH * 0.48);
      ctx.lineTo(plateW * 0.32, side * plateH * 0.30);
      ctx.strokeStyle = vEye.coreColor;
      ctx.lineWidth = Math.max(1.2, size * 0.008);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(blInnerX, blInnerY);
    flashOverlayDims(ctx, spriteName, w, h, 0, opts.flash, BOSS_FLASH);
    ctx.restore();
  }
  ctx.restore();
  return true;
}

function drawBossMagmaBeast(ctx, world, e, rig, img, spriteName, size, dt, hit, opts) {
  const { w, h } = aspectDims(img, size);
  const heatFrac = clamp((e.heat || 0) / 100, 0, 1);
  const overheating = e.action === 'overheat';
  const lobbing = e.action === 'lava-lob';
  const charging = e.action === 'charge';
  const telegraphing = e.action === 'charge-telegraph';

  const pm = rig.phaseMorph || bossPhaseMorph('magma-beast', 1, null, 0);
  const morph = pm.morph || 0;
  const morphPos = clamp(morph, 0, 1);
  const mMagma = BOSS_PHASE_METRICS['magma-beast'];
  const vMagma = BOSS_VALUE_BANDS['magma-beast'];
  const extraPushPx = magmaPlatePushPx(size, morph);
  const hingeMag = morph * mMagma.hingeRad;

  const plateTarget = overheating ? 0.145
    : lobbing ? 0.095
    : telegraphing ? -0.025
    : charging ? -0.015
    : 0.018 + heatFrac * 0.048 + Math.sin(rig.t * 2.4 + rig.phase) * 0.014;
  const plateOpen = getOpenSpring(rig, 'magma-beast').step(plateTarget, dt);

  const bl = computeBossLag(rig, size, dt);
  const hl = computeHitLayerOffsets(rig, size, rig.hitAmp, 0.65);
  const blOuterX = bl.x + hl.outerX, blOuterY = bl.y + hl.outerY;
  const blInnerX = bl.x * 0.58 + hl.innerX, blInnerY = bl.y * 0.58 + hl.innerY;
  const blCoreX = bl.x * 0.22 + hl.coreX, blCoreY = bl.y * 0.22 + hl.coreY;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);

  // Subtle heavy-chassis vibration on charge windup or critical overheat.
  if (telegraphing || overheating) {
    const amp = telegraphing ? size * 0.016 : size * 0.008;
    ctx.translate(Math.sin(rig.t * 58) * amp, Math.cos(rig.t * 47) * amp * 0.7);
  }
  const slowSpin = Math.sin(rig.t * 0.7 + rig.phase) * 0.04;
  ctx.rotate(slowSpin);

  // Silhouette-first protrusions (dorsal rock spikes + wider-than-tall lateral stance plates; magma baseline unchanged).
  ctx.save();
  ctx.translate(blOuterX, blOuterY);
  drawMagmaBeastProtrusions(ctx, rig, w, h, size, plateOpen, extraPushPx, morphPos);
  ctx.restore();

  // 1. Underlying incandescent overheat glow & radial magma fissures (inner lag 0.58).
  const glowIntensity = overheating
    ? 0.92 + Math.sin(rig.t * 14) * 0.08
    : clamp(0.18 + heatFrac * 0.58 + (lobbing ? 0.25 : 0), 0, 0.95);
  const glowR = Math.max(w, h) * (0.44 + Math.max(0, plateOpen) * 0.9);
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  fillUnitRadial(ctx, unitRadial(ctx, 'magma-core-glow', GRAD_STOPS.magmaCore, 0.13), glowR, clamp(glowIntensity, 0, 1));
  ctx.restore();

  // Feathered body underlay over the glow: rides inner midpoint so plates and core
  // stay bridged with no dark seam/crescent.
  drawFeatheredDisc(ctx, img, w, h, blInnerX, blInnerY, 0.99, { alpha: 0.76, feather: 0.4, overlap: true });

  // Radial molten seam rays shining through separating plates (also readable FX-off in phase 2).
  if (plateOpen > 0.015 || overheating || morphPos > 0.01) {
    ctx.save();
    ctx.translate(blInnerX, blInnerY);
    applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
    ctx.strokeStyle = (overheating || morphPos > 0.25)
      ? `rgba(254, 240, 138, ${(0.85 * Math.max(overheating ? 1 : 0, morphPos)).toFixed(3)})`
      : `rgba(251, 146, 60, ${(glowIntensity * 0.72).toFixed(3)})`;
    ctx.lineWidth = Math.max(2.5, size * (0.025 + Math.max(0, plateOpen) * 0.28 + morphPos * 0.022));
    const rayLen = Math.max(w, h) * (0.44 + Math.max(0, plateOpen) * 0.5) + Math.max(0, extraPushPx) * 0.85;
    for (let i = 0; i < 6; i++) {
      const seamA = (i / 6) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(seamA) * size * 0.14, Math.sin(seamA) * size * 0.14);
      ctx.lineTo(Math.cos(seamA) * rayLen, Math.sin(seamA) * rayLen);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Six heavy hexagonal volcanic armor plates sliding & hinging outward along seams (outer lag 1.00).
  ctx.save();
  ctx.translate(blOuterX, blOuterY);
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * TAU;
    const a1 = ((i + 1) / 6) * TAU;
    const plateJitter = overheating ? Math.sin(rig.t * 16 + i * 1.7) * 0.022 : 0;
    const hingeRot = (i % 2 === 0 ? 1 : -1) * hingeMag;
    const plateTilt = Math.sin(rig.t * 1.9 + i * 1.1 + rig.phase) * 0.016 + plateJitter + hingeRot;
    const push = plateOpen * size + extraPushPx + (overheating ? Math.sin(rig.t * 10 + i) * size * 0.012 : 0);
    sectorAspect(ctx, img, w, h, a0 - 0.09, a1 + 0.09, 0.14, 1.08, plateTilt, push);
  }
  ctx.restore();

  // Edge-darken radial vignette annulus over outer volcanic armor rim (darker than core/mid).
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  fillUnitRadialEllipse(ctx, unitRadial(ctx, 'boss-edge-magma', GRAD_STOPS.bossEdgeMagma), w * 0.50, h * 0.50, BOSS_ART_BASELINE['magma-beast'].edgeDarkenAlpha);
  ctx.restore();

  // 3. Central molten reactor core (core lag 0.22; angular velocity spring with turn coupling).
  const coreTargetSpeed = overheating ? 2.2 : 0.35 + heatFrac * 0.9 + morphPos * 0.65;
  const coreSpin = stepRigRotation(rig, 'magmaCore', coreTargetSpeed, 0, dt, 26, 7.6, -0.12);
  const coreScale = overheating
    ? 1.16 + Math.sin(rig.t * 12) * 0.08
    : 1.0 + heatFrac * 0.09 + Math.sin(rig.t * 3.8 + rig.phase) * 0.03;
  ctx.save();
  ctx.translate(blCoreX, blCoreY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.core);
  drawFeatheredDisc(ctx, img, w, h, 0, 0, 0.44, { rot: coreSpin, scale: coreScale, alpha: 0.56, feather: 0.2, overlap: true });

  // Always-on reactor core disc + dark collar ring (magma baseline preserved).
  const coreMagma = computeBossCoreDrawParams('magma-beast', size * 0.5, morph);
  fillUnitRadial(ctx, unitRadial(ctx, 'boss-collar-magma', GRAD_STOPS.bossCollarMagma), coreMagma.collarR, coreMagma.collarAlpha);
  fillUnitRadial(ctx, unitRadial(ctx, 'boss-core-magma', GRAD_STOPS.bossCoreMagma), coreMagma.coreR, coreMagma.coreAlpha);
  ctx.save();
  ctx.globalAlpha *= lerp(0.48, 0.88, morphPos);
  ctx.strokeStyle = '#fffbeb';
  ctx.lineWidth = Math.max(1.5, size * 0.012);
  ctx.beginPath();
  ctx.arc(0, 0, coreMagma.coreR * 0.66, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Additive overheat incandescent bloom over core & vents.
  if ((overheating || heatFrac > 0.45) && !world?.fxOff) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const hot = overheating ? 0.55 + Math.sin(rig.t * 14) * 0.15 : (heatFrac - 0.45) * 0.5;
    fillUnitRadial(ctx, unitRadial(ctx, 'magma-hot', GRAD_STOPS.magmaHot), Math.min(w, h) * 0.34, clamp(hot, 0, 0.85));
    ctx.restore();
  }
  ctx.restore();

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(blInnerX, blInnerY);
    flashOverlayDims(ctx, spriteName, w, h, 0, opts.flash, BOSS_FLASH);
    ctx.restore();
  }
  ctx.restore();
  return true;
}

function drawBossAbyssMother(ctx, world, e, rig, img, spriteName, size, dt, hit, opts) {
  const { w, h } = aspectDims(img, size);
  const summoning = e.action === 'summon';
  const pushing = e.action === 'push-wave';
  const ringing = e.action === 'tentacle-ring' || e.action === 'tentacle-ring-warn';
  const recovering = e.action === 'recover';

  const pm = rig.phaseMorph || bossPhaseMorph('abyss-mother', 1, null, 0);
  const morph = pm.morph || 0;
  const morphPos = clamp(morph, 0, 1);
  const mAbyss = BOSS_PHASE_METRICS['abyss-mother'];
  const vAbyss = BOSS_VALUE_BANDS['abyss-mother'];
  const mawEvertPx = abyssMawEvertPx(size, morph);
  const orbitInfo = abyssBroodOrbitRadius(size, morph);

  // Peristaltic brood-sac contraction cycle.
  const pulseRate = summoning ? 5.0 : pushing ? 4.2 : ringing ? 3.2 : 1.85;
  const bellTarget = Math.sin(rig.t * pulseRate + rig.phase) * (summoning || pushing ? 1.0 : 0.55)
    + (summoning ? 0.35 : 0);
  const bell = rig.bell.step(bellTarget, dt);

  // Spawn orifice dilation spring (widens markedly on summon / push-wave).
  const orificeTarget = summoning ? 1.38
    : pushing ? 1.28
    : ringing ? 1.18
    : recovering ? 0.90
    : 1.0 + Math.sin(rig.t * 2.4 + rig.phase) * 0.05;
  const orificeScale = getOpenSpring(rig, 'abyss-mother').step(orificeTarget, dt);

  // World-space bioluminescent trailing abyssal tendrils (extended outward for hull 0.68 -> ~0.60).
  if (!rig.chains || rig.chainsKind !== 'abyss-mother') {
    rig.chainsKind = 'abyss-mother';
    rig.chains = Array.from({ length: 6 }, (_, i) => {
      const off = (i - 2.5) / 2.5;
      const ax = e.x + off * w * 0.36;
      const ay = e.y + h * 0.18;
      const c = new Chain(ax, ay, 9, size * 0.118);
      c.reset(ax, ay, off * 0.46, 1);
      return c;
    });
  }
  const abyssLayers = [
    [1.0, 'rgba(9, 34, 44, 0.86)'],
    [0.54, 'rgba(45, 212, 191, 0.72)'],
    [0.22, 'rgba(165, 243, 252, 0.85)'],
  ];
  const tentSubdiv = (world?.quality || getQuality()) === 'high' ? 3 : 2;
  rig.chains.forEach((chain, i) => {
    const off = (i - 2.5) / 2.5;
    const ax = e.x + off * w * (0.36 + bell * 0.05);
    const ay = e.y + h * 0.18;
    const flare = (pushing || ringing) ? 42 : 22;
    chain.step(ax, ay, dt, 0.85, 24, rig.t, i * 1.6 + rig.phase, 2.4 + (i % 3) * 0.6,
      off * flare, 24 + (pushing ? 22 : 0));
    drawTaperedTentacle(ctx, chain.nodes, size * 0.026, abyssLayers, tentSubdiv);
  });

  const bl = computeBossLag(rig, size, dt);
  const hl = computeHitLayerOffsets(rig, size, rig.hitAmp, 0.65);
  const blOuterX = bl.x + hl.outerX, blOuterY = bl.y + hl.outerY;
  const blInnerX = bl.x * 0.58 + hl.innerX, blInnerY = bl.y * 0.58 + hl.innerY;
  const blCoreX = bl.x * 0.22 + hl.coreX, blCoreY = bl.y * 0.22 + hl.coreY;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);

  // Silhouette-first protrusions (2 sweeping side fins + long trailing bottom tail fin).
  ctx.save();
  ctx.translate(blOuterX, blOuterY);
  drawAbyssMotherProtrusions(ctx, rig, w, h, size, bell, pushing, morphPos);
  ctx.restore();

  // Feathered body underlay: rides inner midpoint so sac/ribbons/maw bridge seamlessly.
  drawFeatheredDisc(ctx, img, w, h, blInnerX, blInnerY - h * 0.06, 1.0, { alpha: 0.78, feather: 0.42, overlap: true });

  // 1. Lower painted ribbon tentacles fanned outward beneath the sac (outer lag 1.00).
  ctx.save();
  ctx.translate(blOuterX, blOuterY);
  for (let i = 0; i < 3; i++) {
    const sx = i * 0.33;
    const sw = i === 2 ? 0.34 : 0.33;
    const off = i - 1;
    const sway = Math.sin(rig.t * (pushing ? 4.8 : 2.3) + i * 1.7 + rig.phase) * (pushing ? 0.14 : 0.085);
    ctx.save();
    ctx.translate(off * w * 0.36, h * 0.22);
    ctx.rotate(sway + off * (0.14 + bell * 0.05));
    crop(ctx, img, sx, 0.56, sw, 0.44, 0, h * 0.18, w * sw * 1.04, h * 0.46);
    ctx.restore();
  }
  ctx.restore();

  // 2. Translucent pulsing brood sac (inner lag 0.58; volume-conserving jelly breathing + beat-1 clench).
  const clench = morph < 0 ? morph * 0.18 : 0;
  const sacScaleX = 1 + bell * 0.10 + clench;
  const sacScaleY = 1 - bell * 0.085 + clench;
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  ctx.scale(sacScaleX, sacScaleY);
  crop(ctx, img, 0.0, 0.0, 1.0, 0.72, 0, -h * 0.14, w, h * 0.72);

  // Internal bioluminescent brood-egg pulses inside the sac.
  if (!world?.fxOff) {
    const eggNodes = [
      [-0.17, 0.02], [0.16, 0.03], [-0.07, 0.12], [0.09, 0.11], [0.0, -0.02],
    ];
    const eggStops = summoning
      ? [[0, 'rgba(165, 243, 252, 0.55)'], [0.55, 'rgba(192, 132, 252, 0.34)'], [1, 'rgba(45, 212, 191, 0)']]
      : [[0, 'rgba(165, 243, 252, 0.26)'], [0.55, 'rgba(192, 132, 252, 0.14)'], [1, 'rgba(45, 212, 191, 0)']];
    for (let i = 0; i < eggNodes.length; i++) {
      const [ex, ey] = eggNodes[i];
      const ep = 0.5 + 0.5 * Math.sin(rig.t * (summoning ? 8.5 : 3.2) + i * 1.35 + rig.phase);
      const er = size * (0.042 + ep * 0.022);
      ctx.save();
      ctx.translate(ex * w, ey * h);
      fillUnitRadial(ctx, unitRadial(ctx, summoning ? 'abyss-egg-summon' : 'abyss-egg', eggStops), er, ep);
      ctx.restore();
    }
  }
  ctx.restore();

  // Edge-darken radial vignette annulus over outer brood sac rim (darker than core/mid).
  ctx.save();
  ctx.translate(blInnerX, blInnerY - h * 0.04);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  fillUnitRadialEllipse(ctx, unitRadial(ctx, 'boss-edge-abyss', GRAD_STOPS.bossEdgeAbyss), w * 0.49, h * 0.49, BOSS_ART_BASELINE['abyss-mother'].edgeDarkenAlpha);
  ctx.restore();

  // Always-on luminous brood-heart core + dark collar ring (all phases, stronger in P2).
  const coreAbyss = computeBossCoreDrawParams('abyss-mother', size * 0.5, morph);
  ctx.save();
  ctx.translate(blCoreX - 0.02 * w, blCoreY - 0.05 * h);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.core);
  fillUnitRadial(ctx, unitRadial(ctx, 'boss-collar-abyss', GRAD_STOPS.bossCollarAbyss), coreAbyss.collarR, coreAbyss.collarAlpha);
  fillUnitRadial(ctx, unitRadial(ctx, 'boss-core-abyss', GRAD_STOPS.bossCoreAbyss), coreAbyss.coreR, coreAbyss.coreAlpha);
  ctx.save();
  ctx.globalAlpha *= lerp(0.46, 0.86, morphPos);
  ctx.strokeStyle = '#ecfeff';
  ctx.lineWidth = Math.max(1.5, size * 0.011);
  ctx.beginPath();
  ctx.arc(0, 0, coreAbyss.coreR * 0.62, 0, TAU);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // 3. Spawn orifice / brood maw (core lag 0.22): dilates, everts outward >=10px & brightens in phase 2.
  const ox = -0.055 * w;
  const oy = -0.185 * h;
  const oLen = Math.hypot(ox, oy) || 1;
  const evertDx = (ox / oLen) * mawEvertPx;
  const evertDy = (oy / oLen) * mawEvertPx;
  const evertScale = orificeScale * (1 + morph * mAbyss.mawScaleBonus);
  ctx.save();
  ctx.translate(blCoreX + ox + evertDx, blCoreY + oy + evertDy);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.core);
  if (summoning || pushing || ringing) {
    const glowR = Math.min(w, h) * 0.20 * evertScale;
    fillUnitRadial(ctx, unitRadial(ctx, 'abyss-orifice', GRAD_STOPS.abyssOrifice, 0.12), glowR);
  }
  const mawRot = Math.sin(rig.t * (summoning ? 5.2 : 1.9) + rig.phase) * (summoning ? 0.14 : 0.05);
  drawFeatheredDisc(ctx, img, w, h, 0, 0, 0.34, { rot: mawRot, scale: evertScale, srcOffX: ox, srcOffY: oy, alpha: 0.54, feather: 0.2, overlap: true });
  if (morphPos > 0.01) {
    const lipR = Math.min(w, h) * 0.15 * evertScale;
    ctx.save();
    ctx.globalAlpha *= 0.88 * morphPos;
    ctx.strokeStyle = vAbyss.coreColor;
    ctx.lineWidth = Math.max(1.8, size * 0.012);
    ctx.beginPath();
    ctx.arc(0, 0, lipR, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // 4. 3 orbiting brood sacs: already orbiting clearly outside the body in P1 (hull 0.68 -> ~0.60),
  // expanding even wider with >=24px gap in P2 (painted crops, readable grey fx-off).
  {
    const sacOrbitRot = stepRigRotation(rig, 'abyssSacs', lerp(0.38, 0.65, morphPos), rig.phase, dt, 22, 6.8, -0.10);
    const actualBodyR = Math.max(w, h) * 0.5;
    const sacR = orbitInfo.sacR * lerp(0.82, 1.0, morphPos);
    const p1Gap = Math.max(BOSS_ART_BASELINE['abyss-mother'].p1SacOrbitGapPx, size * 0.065);
    const p1OrbitR = actualBodyR + p1Gap + sacR;
    const p2OrbitR = actualBodyR + orbitInfo.gapPx + orbitInfo.sacR;
    const curOrbitR = lerp(p1OrbitR, p2OrbitR, clamp(morph, 0, 1.15));
    const sacAlpha = lerp(0.76, 1.0, morphPos);
    const minDim = Math.min(w, h);
    const cropBaseScale = sacR / Math.max(1, minDim * 0.5 * 0.46);
    ctx.save();
    ctx.translate(blOuterX * 0.85, blOuterY * 0.85);
    for (let i = 0; i < mAbyss.sacCount; i++) {
      const a = sacOrbitRot + (i / mAbyss.sacCount) * TAU;
      const sx = Math.cos(a) * curOrbitR;
      const sy = Math.sin(a) * curOrbitR;
      const sacBreath = 1 + Math.sin(rig.t * 3.8 + i * 2.1 + rig.phase) * 0.065;
      const sacSelfRot = a + Math.PI * 0.5 + Math.sin(rig.t * 2.4 + i * 1.9 + rig.phase) * 0.16;
      const rDraw = sacR * sacBreath;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.save();
      ctx.globalAlpha *= 0.90 * sacAlpha;
      ctx.fillStyle = vAbyss.bodyColor;
      ctx.beginPath();
      ctx.arc(0, 0, rDraw * 1.06, 0, TAU);
      ctx.fill();
      ctx.restore();
      drawFeatheredDisc(ctx, img, w, h, 0, 0, 0.46, {
        rot: sacSelfRot,
        scale: cropBaseScale * sacBreath,
        srcOffX: 0,
        srcOffY: -0.14 * h,
        alpha: 0.95 * sacAlpha,
        feather: 0.52,
      });
      fillUnitRadial(ctx, unitRadial(ctx, 'boss-core-abyss', GRAD_STOPS.bossCoreAbyss), rDraw * 0.42, 0.88 * sacAlpha);
      ctx.save();
      ctx.globalAlpha *= 0.86 * sacAlpha;
      ctx.strokeStyle = vAbyss.coreRimColor;
      ctx.lineWidth = Math.max(1.5, size * 0.009);
      ctx.beginPath();
      ctx.arc(0, 0, rDraw * 1.02, 0, TAU);
      ctx.stroke();
      ctx.restore();
      ctx.restore();
    }
    ctx.restore();
  }

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(blInnerX, blInnerY);
    flashOverlayDims(ctx, spriteName, w, h, 0, opts.flash, BOSS_FLASH);
    ctx.restore();
  }
  ctx.restore();
  return true;
}

function drawBossFinalBloom(ctx, world, e, rig, img, spriteName, size, dt, hit, opts) {
  const { w, h } = aspectDims(img, size);
  const hpFrac = e.maxHp ? e.hp / e.maxHp : 1;
  const phase = e.phase || (hpFrac > 0.66 ? 1 : hpFrac > 0.33 ? 2 : 3);
  const pulling = e.action === 'gravity-pull';
  const barraging = e.action === 'petal-barrage';
  const breathing = e.action === 'bloom-breath';

  const pm = rig.phaseMorph || bossPhaseMorph('final-bloom', 1, null, 0);
  const p2 = pm.p2 || 0;
  const p3 = pm.p3 || 0;
  const p2Pos = clamp(p2, 0, 1);
  const p3Pos = clamp(p3, 0, 1);
  const mBloom = BOSS_PHASE_METRICS['final-bloom'];
  const vBloom = BOSS_VALUE_BANDS['final-bloom'];
  const outerExtraPush = finalBloomOuterPushPx(size, p2);
  const innerFold = finalBloomInnerFold(size, p3);
  const speeds = finalBloomOrbitSpeeds(p2, p3, barraging);

  const openTarget = pulling ? 0.18
    : breathing ? 0.92
    : barraging ? 0.78
    : 0.35 + (phase - 1) * 0.26 + Math.sin(rig.t * 1.15 + rig.phase) * 0.07;
  const open = getOpenSpring(rig, 'final-bloom').step(openTarget, dt);

  // Tendril chains in world space so they trail organically behind the bloom.
  if (!rig.chains || rig.chainsKind !== 'final-bloom') {
    rig.chainsKind = 'final-bloom';
    rig.chains = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * TAU;
      const c = new Chain(e.x + Math.cos(a) * size * 0.3, e.y + Math.sin(a) * size * 0.3, 7, size * 0.085);
      c.reset(e.x + Math.cos(a) * size * 0.3, e.y + Math.sin(a) * size * 0.3, Math.cos(a), Math.sin(a));
      return c;
    });
  }
  const tendrilLayers = [
    [1.0, 'rgba(32, 10, 48, 0.86)'],
    [0.45, 'rgba(176, 84, 206, 0.72)'],
  ];
  const tentSubdiv = (world?.quality || getQuality()) === 'high' ? 3 : 2;
  rig.chains.forEach((chain, i) => {
    const a = (i / 8) * TAU + rig.t * 0.16 + rig.phase;
    const ax = e.x + Math.cos(a) * size * 0.30;
    const ay = e.y + Math.sin(a) * size * 0.30;
    chain.step(ax, ay, dt, 0.84, 16, rig.t, i * 2.1 + rig.phase, 2.8 + (i % 4) * 0.7,
      Math.cos(a) * 14, Math.sin(a) * 14);
    drawTaperedTentacle(ctx, chain.nodes, size * 0.028, tendrilLayers, tentSubdiv);
  });

  const bl = computeBossLag(rig, size, dt);
  const hl = computeHitLayerOffsets(rig, size, rig.hitAmp, 0.65);
  const blOuterX = bl.x + hl.outerX, blOuterY = bl.y + hl.outerY;
  const blInnerX = bl.x * 0.58 + hl.innerX, blInnerY = bl.y * 0.58 + hl.innerY;
  const blCoreX = bl.x * 0.22 + hl.coreX, blCoreY = bl.y * 0.22 + hl.coreY;

  ctx.save();
  ctx.translate(e.x, e.y);
  applyHitTransform(ctx, hit, rig.hitAngle, size, rig.hitArcBoost);

  // Silhouette-first protrusions (5 sleek uneven outer petals with >=16px gaps, hull 0.79 -> ~0.68).
  const outerSpeed = speeds.outerSpeed;
  const crownRot = stepRigRotation(rig, 'bloomCrown', outerSpeed * 0.62, rig.phase * 0.7, dt, 18, 6.4, -0.16);
  ctx.save();
  ctx.translate(blOuterX, blOuterY);
  drawFinalBloomProtrusions(ctx, rig, size, crownRot, open, outerExtraPush, p2Pos, p3Pos);
  ctx.restore();

  // Compact inner backing disc so outer petal gaps stay truly open (>=16px gap, lower convex hull).
  drawFeatheredDisc(ctx, img, w, h, blInnerX, blInnerY, 0.58, { alpha: 0.72 * (1 - p2Pos * 0.45), feather: 0.36, overlap: true });
  const outerBaseRot = stepRigRotation(rig, 'bloomOuter', outerSpeed, rig.phase, dt, 20, 6.8, -0.14);
  const outerPush = Math.max(8, size * 0.04) + (open - 0.35) * size * 0.12 + outerExtraPush;
  // Angular gap (~0.17 rad between sectors -> >=18px at r=120px) keeps petals cleanly separated.
  const outerHalfSpan = TAU / 20 - 0.085;
  ctx.save();
  ctx.translate(blOuterX, blOuterY);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    const wave = Math.sin(rig.t * 1.6 + i * 0.8 + rig.phase) * 0.045;
    sectorAspect(ctx, img, w, h, a - outerHalfSpan, a + outerHalfSpan, 0.34, 1.03,
      outerBaseRot + wave, outerPush);
  }
  ctx.restore();

  // Edge-darken radial vignette annulus over outer petals (lowers outer edge value 49 -> ~37).
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  fillUnitRadialEllipse(ctx, unitRadial(ctx, 'boss-edge-final', GRAD_STOPS.bossEdgeFinal), w * 0.55, h * 0.55, BOSS_ART_BASELINE['final-bloom'].edgeDarkenAlpha);
  ctx.restore();
  const innerSpeed = speeds.innerSpeed;
  const innerBaseRot = stepRigRotation(rig, 'bloomInner', innerSpeed, -rig.phase, dt, 26, 7.6, 0.12);
  const innerPush = (open - 0.35) * size * 0.06 + innerFold.pushPx;
  ctx.save();
  ctx.translate(blInnerX, blInnerY);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.inner);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    sectorAspect(ctx, img, w * 0.92, h * 0.92, a - TAU / 14 - 0.10, a + TAU / 14 + 0.10, 0.15, 0.62,
      innerBaseRot + innerFold.foldRotRad + Math.sin(rig.t * 2.2 + i + rig.phase) * 0.055,
      innerPush, innerFold.scaleMul);
  }
  ctx.restore();

  // Five-piece overlapping core construction (desynced sector petals, cached
  // feathered source for zero circular seam) + smooth rate-limited/spring dilation.
  const look = world && world.player
    ? Math.atan2(world.player.y - e.y, world.player.x - e.x) : 0;
  const sight = stepBloomSight(rig, look, size, dt);
  const bossAttacking = (e.fireTimer !== undefined && e.fireTimer < 0.5)
    || e.telegraph > 0
    || e.action === 'petal-warn' || e.action === 'gravity-warn' || e.action === 'rift-cast';
  const dilateTargetRaw = bossAttacking ? 1.22 : 1.0;
  if (dt > 0) {
    const maxDilateStep = dt * 1.4;
    rig.coreDilateTarget += clamp(dilateTargetRaw - rig.coreDilateTarget, -maxDilateStep, maxDilateStep);
  }
  const dilate = clamp(rig.coreDilate.step(rig.coreDilateTarget, dt), 0.92, 1.28);
  const coreImg = featheredSprite(img, 0.44, 0, 0, 0.26) || img;
  const coreCx = blCoreX + sight.x;
  const coreCy = blCoreY + sight.y;
  ctx.save();
  ctx.translate(coreCx, coreCy);
  applyHitLayerScale(ctx, rig, HIT_LAYER_DELAY.core);
  const coreBaseRot = stepRigRotation(rig, 'bloomCore', 0.16, rig.phase * 0.5, dt, 30, 8.2, -0.08);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    const pPhase = rig.phase + i * 1.256637 + (i % 2) * 0.65;
    const breath = Math.sin(rig.t * (2.1 + (i % 3) * 0.35) + pPhase);
    const pieceScale = dilate * (1 + breath * 0.035);
    const pieceRot = coreBaseRot + Math.sin(rig.t * 1.8 + pPhase) * 0.065 + (dilate - 1) * (i % 2 ? 0.16 : -0.16);
    const piecePush = (dilate - 1) * size * 0.042 + breath * size * 0.012 + p3Pos * size * 0.065;
    sectorAspect(ctx, coreImg, w, h, a - TAU / 10 - 0.18, a + TAU / 10 + 0.18, 0, 0.45, pieceRot, piecePush, pieceScale);
  }
  // Always-on radiant core disc + crisp bright/dark concentric pattern (core 33->52, +58%, focus >= 2, readable grey fx-off).
  const corePhaseProg = Math.max(p2Pos * 0.35, p3);
  const coreBloom = computeBossCoreDrawParams('final-bloom', size * 0.5, corePhaseProg);
  fillUnitRadial(ctx, unitRadial(ctx, 'boss-collar-final', GRAD_STOPS.bossCollarFinal), coreBloom.collarR, coreBloom.collarAlpha);
  fillUnitRadial(ctx, unitRadial(ctx, 'boss-core-final', GRAD_STOPS.bossCoreFinal), coreBloom.coreR, coreBloom.coreAlpha);
  // High-contrast bright/dark core pattern: dark outer aperture ring + bright inner ring + dark 5-petal star pupil + white jewel center.
  ctx.save();
  ctx.strokeStyle = vBloom.bodyColor;
  ctx.lineWidth = Math.max(2.2, size * 0.017);
  ctx.beginPath();
  ctx.arc(0, 0, coreBloom.coreR * 0.72, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = '#fff7ed';
  ctx.lineWidth = Math.max(1.8, size * 0.013);
  ctx.beginPath();
  ctx.arc(0, 0, coreBloom.coreR * 0.48, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = vBloom.bodyColor;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const sa = coreBaseRot + (i / 10) * TAU;
    const sr = i % 2 === 0 ? coreBloom.coreR * 0.34 : coreBloom.coreR * 0.16;
    const sx = Math.cos(sa) * sr, sy = Math.sin(sa) * sr;
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(2.2, coreBloom.coreR * 0.14), 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.restore();

  if ((opts.flash ?? 0) > 0) {
    ctx.save();
    ctx.translate(blInnerX, blInnerY);
    flashOverlayDims(ctx, spriteName, w, h, 0, opts.flash, BOSS_FLASH);
    ctx.restore();
  }
  ctx.restore();
  return true;
}

export function drawRiggedBoss(ctx, world, e, dt, opts = {}) {
  const kind = e.bossKind || 'final-bloom';
  const spriteName = BOSS_SPRITES[kind] || 'boss';
  const img = sprite(spriteName) || sprite('boss');
  if (!img) return false;
  const resolvedName = sprite(spriteName) ? spriteName : 'boss';
  const rig = rigState(e);
  rig.t += dt * rig.freqMul;
  trackVelocity(rig, e, dt, kind);
  const hit = stepHit(rig, e, dt, opts, kind);
  const size = e.radius * 2 * 2.7;
  const phaseHpFrac = effectiveBossHpFrac(kind, e);
  const phaseDt = dt > 0 ? Math.min(dt, 0.1) : 0;
  rig.phaseMorph = bossPhaseMorph(kind, phaseHpFrac, rig.phaseMorph, phaseDt);
  if (opts.phaseSettled && rig.phaseMorph.active && !rig.phaseMorph.settled) {
    rig.phaseMorph = bossPhaseMorph(kind, phaseHpFrac, rig.phaseMorph, BOSS_PHASE_TRANSITION.duration);
  }

  if (kind === 'void-eye') return drawBossVoidEye(ctx, world, e, rig, img, resolvedName, size, dt, hit, opts);
  if (kind === 'magma-beast') return drawBossMagmaBeast(ctx, world, e, rig, img, resolvedName, size, dt, hit, opts);
  if (kind === 'abyss-mother') return drawBossAbyssMother(ctx, world, e, rig, img, resolvedName, size, dt, hit, opts);
  return drawBossFinalBloom(ctx, world, e, rig, img, resolvedName, size, dt, hit, opts);
}
