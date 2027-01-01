// Procedural entity art. Every creature is drawn from vector structure —
// silhouette, shell facets, organs, limbs — so the game still reads as
// designed with glow and particles switched off. Glow is only a rim of
// light on top of a body that already exists.
//
// Palette discipline: the Warden is cyan/white crystal, the brood is
// violet-magenta-organic with one accent hue per kind. Backgrounds stay
// darker and less saturated than anything that can hurt you.

import { sprite, spriteWhite } from './painted.js?v=20270101c';
import {
  drawRiggedPlayer, drawRiggedDrifter, drawRiggedDarter, drawRiggedSpitter,
  drawRiggedWeaver, drawRiggedBrute, drawRiggedBoss,
  drawRiggedRooter, drawRiggedPrism, drawRiggedSiphon, drawRiggedSplitter,
  drawRiggedShieldbearer, drawRiggedHealer, drawRiggedSniper,
} from './rigged.js?v=20270101c';
import { getSettings } from './settings.js?v=20270101c';

let cachedFrameTime = -1;
let cachedFrameDt = 1 / 60;
function frameDt(world) {
  const t = world.time || 0;
  if (world.state === 'paused' || world.state === 'levelup' || world.state === 'settings') return 0;
  if (typeof world.renderDt === 'number') return world.renderDt;
  if (t === cachedFrameTime) return cachedFrameDt;
  if (cachedFrameTime < 0 || t < cachedFrameTime) {
    cachedFrameTime = t;
    cachedFrameDt = 1 / 60;
    return cachedFrameDt;
  }
  const dt = Math.min(0.05, Math.max(0, t - cachedFrameTime));
  cachedFrameTime = t;
  cachedFrameDt = dt;
  return dt;
}

const TAU = Math.PI * 2;

function petal(ctx, len, wid) {
  ctx.beginPath();
  ctx.moveTo(0, -len);
  ctx.bezierCurveTo(wid, -len * 0.35, wid * 0.8, len * 0.45, 0, len);
  ctx.bezierCurveTo(-wid * 0.8, len * 0.45, -wid, -len * 0.35, 0, -len);
  ctx.closePath();
}

function shardPath(ctx, len, wid) {
  ctx.beginPath();
  ctx.moveTo(len, 0);
  ctx.lineTo(-len * 0.55, wid);
  ctx.lineTo(-len * 0.3, 0);
  ctx.lineTo(-len * 0.55, -wid);
  ctx.closePath();
}

function ringSegments(ctx, radius, count, gapRatio, rotation, width, color, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  const step = TAU / count;
  for (let i = 0; i < count; i++) {
    const start = rotation + i * step;
    ctx.beginPath();
    ctx.arc(0, 0, radius, start, start + step * (1 - gapRatio));
    ctx.stroke();
  }
  ctx.restore();
}

function eye(ctx, x, y, r, iris, lookAngle, lookDist = 0.35) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#0b0618';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.arc(Math.cos(lookAngle) * r * lookDist, Math.sin(lookAngle) * r * lookDist, r * 0.52, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(-r * 0.25, -r * 0.3, r * 0.18, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function cracks(ctx, radius, seed, amount, color = 'rgba(10,4,20,0.75)') {
  if (amount <= 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  const lines = Math.floor(amount * 5);
  for (let i = 0; i < lines; i++) {
    const a = seed * 7.3 + i * 2.4;
    const r0 = radius * 0.25;
    const r1 = radius * (0.55 + ((seed * (i + 3)) % 1) * 0.4);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    const midA = a + 0.35;
    ctx.lineTo(Math.cos(midA) * radius * 0.5, Math.sin(midA) * radius * 0.5);
    ctx.lineTo(Math.cos(a + 0.1) * r1, Math.sin(a + 0.1) * r1);
    ctx.stroke();
  }
  ctx.restore();
}

function facingOf(entity, fallback = 0) {
  const speed = Math.hypot(entity.vx || 0, entity.vy || 0);
  return speed > 4 ? Math.atan2(entity.vy, entity.vx) : fallback;
}


// Pure visual contrast & FX constants (exported for unit tests).
export const SPRITE_HIT_FLASH_ALPHA = 0.5;
export const DANGER_TELEGRAPH_OUTLINE = Object.freeze({ color: '#ffffff', width: 2 });
export const ENEMY_BULLET_STYLE = Object.freeze({
  bodyColor: '#ff1f1f',
  coreColor: '#ffffff',
  rimColor: '#2a0404',
  hueDeg: 0,
});
export const PLAYER_BULLET_HUES = Object.freeze({
  pulse: 43,
  nova: 270,
});

// Painted sprite rendering: soft ground shadow, breathing pulse, hit flash
// from the pre-rendered white silhouette. Returns false when the image has
// not loaded yet so callers fall back to procedural art.
function drawSprite(ctx, name, size, rotation, flash = 0, alpha = 1) {
  const img = sprite(name);
  if (!img) return false;
  const w = size * (img.naturalWidth / img.naturalHeight);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.rotate(rotation);
  ctx.drawImage(img, -w / 2, -size / 2, w, size);
  if (flash > 0) {
    const white = spriteWhite(name);
    if (white) {
      ctx.globalAlpha = alpha * Math.min(SPRITE_HIT_FLASH_ALPHA, flash * 1.4) * getSettings().flash;
      ctx.drawImage(white, -w / 2, -size / 2, w, size);
    }
  }
  ctx.restore();
  return true;
}

// Per-kind sprite framing: size multiplier over hit diameter, and the angle
// the painted creature faces in its source image.
const SPRITE_FRAME = {
  drifter: { scale: 2.7, base: Math.PI / 2 },
  darter: { scale: 3.0, base: -Math.PI / 2 },
  spitter: { scale: 2.7, base: Math.PI / 2 },
  weaver: { scale: 2.9, base: -Math.PI / 2 },
  brute: { scale: 2.5, base: -Math.PI / 2 },
  boss: { scale: 2.7, base: 0 },
  rooter: { scale: 2.6, base: -Math.PI / 2 },
  prism: { scale: 2.8, base: -Math.PI / 2 },
  siphon: { scale: 2.8, base: -Math.PI / 2 },
  splitter: { scale: 2.6, base: -Math.PI / 2 },
  shieldbearer: { scale: 2.6, base: -Math.PI / 2 },
  healer: { scale: 2.7, base: Math.PI },
  sniper: { scale: 2.8, base: -Math.PI / 2 },
};

// Pre-rendered radial glow sprites: drawBolt and drawPetalMuzzleFx run per
// frame, so gradients are baked once and blitted scaled instead of allocated
// per shot or per frame.
const glowSprites = new Map();
function glowSprite(key, stops) {
  let c = glowSprites.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  if (key === 'orb' || key === 'enemyOrbRed') {
    // Bake the old per-bullet circular clip into the sprite: blitted at
    // (-0.2r,-0.2r) with radius 1.25r, the clip circle (centre 0, radius r)
    // maps to sprite centre (37.12,37.12) radius 25.6. Same pixels, no clip.
    g.globalCompositeOperation = 'destination-in';
    g.beginPath();
    g.arc(37.12, 37.12, 25.6, 0, Math.PI * 2);
    g.fill();
  }
  glowSprites.set(key, c);
  return c;
}
function blitGlow(ctx, key, stops, x, y, radius, alpha = 1) {
  if (alpha !== 1) ctx.globalAlpha = alpha;
  ctx.drawImage(glowSprite(key, stops), x - radius, y - radius, radius * 2, radius * 2);
  if (alpha !== 1) ctx.globalAlpha = 1;
}

const MUZZLE_CHARGE_STOPS = [
  [0, 'rgba(255,253,235,0.92)'],
  [0.38, 'rgba(253,230,138,0.62)'],
  [0.72, 'rgba(103,232,249,0.36)'],
  [1, 'rgba(103,232,249,0)'],
];
const MUZZLE_BLOOM_STOPS = [
  [0, 'rgba(255,255,255,1)'],
  [0.32, 'rgba(253,224,71,0.86)'],
  [0.68, 'rgba(103,232,249,0.38)'],
  [1, 'rgba(251,191,36,0)'],
];

// Pure muzzle flash geometry helper (exported for unit tests).
export function computeMuzzleFlashMetrics(flash) {
  const frac = Math.max(0, Math.min(1, (flash?.life || 0) / (flash?.maxLife || 0.12)));
  const ease = Math.pow(frac, 0.65);
  const shotsBoost = 1 + Math.max(0, (flash?.shots || 1) - 1) * 0.07;
  const scale = (0.52 + (flash?.level || 1) * 0.045) * shotsBoost * (0.46 + 0.74 * ease);
  return {
    frac,
    ease,
    scale,
    bloomRadius: 38 * scale,
    lanceLen: 48 * scale,
    sideW: 19 * scale,
    waist: 4.2 * scale,
  };
}

// Petal-tip energy charge glow + crisp directional muzzle flash.
function drawPetalMuzzleFx(ctx, world, p, tipDist) {
  const flashSetting = getSettings().flash;
  if (world.fxOff || flashSetting <= 0 || world.state !== 'playing') return;
  const charge = world.petalCharge || 0;
  const flash = world.muzzleFlash;
  const hasFlash = Boolean(flash && flash.life > 0);
  if (charge <= 0.04 && !hasFlash) return;

  const intensity = Math.min(1.5, flashSetting);
  const t = world.time || 0;
  const aim = hasFlash ? flash.angle : p.aimAngle;
  const tipX = p.x + Math.cos(aim) * tipDist;
  const tipY = p.y + Math.sin(aim) * tipDist;

  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(aim);
  ctx.globalCompositeOperation = 'lighter';

  // Energy charge glow gathering at the petal tip while firing/cycling.
  if (charge > 0.04) {
    const pulse = 0.88 + Math.sin(t * 26) * 0.12;
    const r = (8 + charge * 9) * pulse;
    blitGlow(ctx, 'muzzleCharge', MUZZLE_CHARGE_STOPS, 0, 0, r, Math.min(0.85, charge * intensity * 0.85));

    // Subtle converging energy arcs around tip when charge is strong.
    if (charge > 0.3) {
      ctx.strokeStyle = `rgba(165,243,252,${Math.min(1, (charge - 0.25) * 0.65 * intensity).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      const arcR = 5 + (1 - charge) * 5;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(0, 0, arcR, side * 0.35 + t * 5 * side, side * 1.25 + t * 5 * side);
        ctx.stroke();
      }
    }
  }

  // Muzzle flash burst on pulse shot (compact, crisp, directional).
  if (hasFlash) {
    const { frac, ease, scale, bloomRadius, lanceLen: fLen, sideW, waist } = computeMuzzleFlashMetrics(flash);
    const alpha = Math.min(1, ease * intensity);

    // Warm outer bloom (cached sprite, zero per-frame gradient allocation).
    blitGlow(ctx, 'muzzleBloom', MUZZLE_BLOOM_STOPS, 3, 0, bloomRadius, alpha * 0.78);

    // Crisp expanding muzzle shock ring during initial blast.
    if (frac > 0.35) {
      const ringProg = (1 - frac) / 0.65;
      const ringR = (6 + ringProg * 16) * scale;
      ctx.globalAlpha = alpha * (1 - ringProg) * 0.8;
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = Math.max(1.0, 2.2 * (1 - ringProg));
      ctx.beginPath();
      ctx.arc(3, 0, ringR, 0, TAU);
      ctx.stroke();
    }

    // Directional forward energy lance + tight cross flare.
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(fLen, 0);
    ctx.lineTo(waist, waist);
    ctx.lineTo(0, sideW);
    ctx.lineTo(-waist * 0.9, waist * 0.72);
    ctx.lineTo(-9 * scale, 0);
    ctx.lineTo(-waist * 0.9, -waist * 0.72);
    ctx.lineTo(0, -sideW);
    ctx.lineTo(waist, -waist);
    ctx.closePath();
    ctx.fill();

    // Hot white inner diamond core.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(fLen * 0.65, 0);
    ctx.lineTo(0, sideW * 0.42);
    ctx.lineTo(-4 * scale, 0);
    ctx.lineTo(0, -sideW * 0.42);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

// ---------------------------------------------------------------- player

// Cached quantized linear gradients for the player comet trail (keyed per ctx
// so moving never allocates a gradient per frame).
const cometGradCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
function getCometGradient(ctx, len) {
  const qLen = Math.max(2, Math.round(len / 2) * 2);
  if (!cometGradCache) {
    const grad = ctx.createLinearGradient(0, 0, qLen, 0);
    grad.addColorStop(0, 'rgba(103,232,249,0.5)');
    grad.addColorStop(1, 'rgba(103,232,249,0)');
    return grad;
  }
  let map = cometGradCache.get(ctx);
  if (!map) { map = new Map(); cometGradCache.set(ctx, map); }
  let grad = map.get(qLen);
  if (!grad) {
    grad = ctx.createLinearGradient(0, 0, qLen, 0);
    grad.addColorStop(0, 'rgba(103,232,249,0.5)');
    grad.addColorStop(1, 'rgba(103,232,249,0)');
    map.set(qLen, grad);
  }
  return grad;
}

export function drawPlayerBody(ctx, world) {
  const p = world.player;
  if (sprite('player')) {
    const t = world.time;
    const speed = Math.hypot(p.vx, p.vy);
    const blink = p.invulnerable > 0 && p.dashTime <= 0;
    // Comet trail opposite movement (only save/translate when actually drawn).
    if (speed > 40 && !world.fxOff && world.state === 'playing') {
      const a = Math.atan2(p.vy, p.vx) + Math.PI;
      const len = Math.min(90, speed * 0.32);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(a);
      ctx.strokeStyle = getCometGradient(ctx, len);
      ctx.lineWidth = p.radius * 0.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, 0);
      ctx.stroke();
      ctx.restore();
    }
    drawRiggedPlayer(ctx, world, p, frameDt(world), {
      alpha: blink ? (Math.sin(t * Math.PI * 16) > 0 ? 0.45 : 0.85) : 1, // 8Hz i-frame blink
      firing: world.firing,
      fired: world.justFired,
      firedCount: world.justFiredCount || 0,
      hit: Boolean(p.hitPending),
      hitAngle: p.hitAngle,
    });
    p.hitPending = false;
    world.justFired = false; world.justFiredCount = 0;
    drawPetalMuzzleFx(ctx, world, p, 34);
    if (p.dashTime > 0) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ringSegments(ctx, p.radius * 2.3, 6, 0.45, -t * 9, 2.5, '#7dd3fc', 0.7);
      ctx.restore();
    }
    return;
  }
  const t = world.time;
  const r = p.radius * 1.38; // visual shell larger than the hit circle, spike marks aim
  const speed = Math.hypot(p.vx, p.vy);
  const hurt = 1 - Math.max(0, p.hp) / p.maxHp;
  const breathe = 1 + Math.sin(t * 3.2) * 0.045;
  const blink = p.invulnerable > 0 && p.dashTime <= 0;

  ctx.save();
  ctx.translate(p.x, p.y);
  if (blink) ctx.globalAlpha = Math.sin(t * Math.PI * 16) > 0 ? 0.45 : 0.85; // 8Hz

  // Orbiting armor shards: three crystal plates circling on a tilted ring.
  for (let i = 0; i < 3; i++) {
    const a = t * 1.7 + (i / 3) * TAU;
    const ox = Math.cos(a) * r * 1.85;
    const oy = Math.sin(a) * r * 1.15;
    const behind = Math.sin(a) < 0;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(a + Math.PI / 2);
    ctx.globalAlpha *= behind ? 0.55 : 0.95;
    const grad = ctx.createLinearGradient(0, -r * 0.7, 0, r * 0.7);
    grad.addColorStop(0, '#bae6fd');
    grad.addColorStop(0.5, '#38bdf8');
    grad.addColorStop(1, '#075985');
    ctx.fillStyle = grad;
    petal(ctx, r * 0.55, r * 0.26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(224,242,254,0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(0, r * 0.55);
    ctx.stroke();
    ctx.restore();
  }

  // Crystal shell: faceted sphere, lit from upper-left.
  ctx.save();
  ctx.scale(breathe, breathe);
  const shell = ctx.createRadialGradient(-r * 0.45, -r * 0.5, r * 0.15, 0, 0, r * 1.25);
  shell.addColorStop(0, 'rgba(240,249,255,0.95)');
  shell.addColorStop(0.35, 'rgba(125,211,252,0.75)');
  shell.addColorStop(0.75, 'rgba(14,116,233,0.55)');
  shell.addColorStop(1, 'rgba(8,47,110,0.85)');
  ctx.fillStyle = shell;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();

  // Facet lines across the shell.
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.clip();
  ctx.strokeStyle = 'rgba(224,242,254,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
    ctx.lineTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.98, r * 0.42, -0.5, 0, TAU);
  ctx.stroke();

  // Inner fluid core: three slow blobs orbiting inside the shell.
  for (let i = 0; i < 3; i++) {
    const a = t * (0.9 + i * 0.23) + (i / 3) * TAU;
    const bx = Math.cos(a) * r * 0.34;
    const by = Math.sin(a) * r * 0.3;
    const blob = ctx.createRadialGradient(bx, by, 0, bx, by, r * 0.5);
    blob.addColorStop(0, 'rgba(255,255,255,0.95)');
    blob.addColorStop(0.4, 'rgba(103,232,249,0.75)');
    blob.addColorStop(1, 'rgba(34,211,238,0)');
    ctx.fillStyle = blob;
    ctx.beginPath();
    ctx.arc(bx, by, r * 0.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Rim light + specular highlight.
  ctx.strokeStyle = 'rgba(186,230,253,0.9)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.8, Math.PI * 0.75, Math.PI * 1.75);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.42, -r * 0.48, r * 0.22, r * 0.13, -0.7, 0, TAU);
  ctx.fill();
  cracks(ctx, r, 3.7, hurt > 0.45 ? (hurt - 0.45) * 1.8 : 0, 'rgba(12,30,60,0.8)');
  ctx.restore();

  // Aim spike: a crystal needle that leans toward the aim direction,
  // stretching slightly with movement speed so direction reads at a glance.
  ctx.save();
  ctx.rotate(p.aimAngle);
  const stretch = 1 + Math.min(0.35, speed / 900);
  ctx.translate(r * 1.05, 0);
  ctx.scale(stretch, 1);
  const spike = ctx.createLinearGradient(-r * 0.4, 0, r * 1.1, 0);
  spike.addColorStop(0, '#0284c7');
  spike.addColorStop(0.6, '#7dd3fc');
  spike.addColorStop(1, '#f0f9ff');
  ctx.fillStyle = spike;
  shardPath(ctx, r * 1.05, r * 0.34);
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,249,255,0.85)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-r * 0.3, 0);
  ctx.lineTo(r * 1.05, 0);
  ctx.stroke();
  ctx.restore();

  // Dash afterimage ring.
  if (p.dashTime > 0) {
    ringSegments(ctx, r * 1.7, 6, 0.45, -t * 9, 2.5, '#7dd3fc', 0.7);
  }
  ctx.restore();
  world.justFired = false; world.justFiredCount = 0; // fallback branch also consumes
  drawPetalMuzzleFx(ctx, world, p, r * 2.0);
}

// ---------------------------------------------------------------- enemies

const KIND_ART = {
  // Drifter: a violet jelly-bloom. Bell dome, inner organs, trailing tentacles.
  drifter(ctx, e, t, world) {
    const r = e.radius;
    const pulse = 1 + Math.sin(e.wobble * 2.4) * 0.08;
    ctx.scale(pulse, 2 - pulse > 1.1 ? 1 : 1 / pulse);
    // Tentacles trail opposite movement.
    const face = facingOf(e, Math.atan2(world.player.y - e.y, world.player.x - e.x));
    ctx.save();
    ctx.rotate(face + Math.PI / 2);
    ctx.strokeStyle = 'rgba(192,132,252,0.75)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i++) {
      const sway = Math.sin(t * 5 + i * 1.3 + e.wobble) * r * 0.35;
      ctx.beginPath();
      ctx.moveTo(i * r * 0.34, r * 0.45);
      ctx.quadraticCurveTo(i * r * 0.4 + sway, r * 1.05, i * r * 0.3 + sway * 1.6, r * 1.6);
      ctx.stroke();
    }
    ctx.restore();
    // Bell.
    const bell = ctx.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.1, 0, 0, r * 1.15);
    bell.addColorStop(0, '#fae8ff');
    bell.addColorStop(0.4, '#c084fc');
    bell.addColorStop(1, '#6b21a8');
    ctx.fillStyle = bell;
    ctx.beginPath();
    ctx.arc(0, 0, r, Math.PI, 0);
    ctx.bezierCurveTo(r * 0.9, r * 0.55, r * 0.45, r * 0.35, 0, r * 0.55);
    ctx.bezierCurveTo(-r * 0.45, r * 0.35, -r * 0.9, r * 0.55, -r, 0);
    ctx.closePath();
    ctx.fill();
    // Inner organs visible through the bell.
    ctx.fillStyle = 'rgba(88,28,135,0.55)';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.ellipse(i * r * 0.42, -r * 0.18, r * 0.2, r * 0.34, i * 0.4, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(245,208,254,0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, Math.PI * 1.05, Math.PI * 1.7);
    ctx.stroke();
    eye(ctx, 0, -r * 0.05, r * 0.3, '#f0abfc', face);
  },

  // Darter: a rose arrowhead shard with swept fins. All point, no roundness.
  darter(ctx, e, t) {
    const r = e.radius;
    ctx.rotate(facingOf(e));
    const flap = Math.sin(e.wobble * 6) * 0.25;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(side * (0.5 + flap * side));
      ctx.translate(-r * 0.5, side * r * 0.3);
      const fin = ctx.createLinearGradient(0, 0, -r * 1.5, side * r);
      fin.addColorStop(0, '#fb7185');
      fin.addColorStop(1, 'rgba(136,19,55,0.25)');
      ctx.fillStyle = fin;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-r * 1.5, side * r * 0.95);
      ctx.lineTo(-r * 0.9, side * r * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    const body = ctx.createLinearGradient(-r, 0, r * 1.6, 0);
    body.addColorStop(0, '#881337');
    body.addColorStop(0.55, '#f43f5e');
    body.addColorStop(1, '#fff1f2');
    ctx.fillStyle = body;
    shardPath(ctx, r * 1.65, r * 0.62);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,228,230,0.8)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, 0);
    ctx.lineTo(r * 1.65, 0);
    ctx.stroke();
    eye(ctx, r * 0.55, 0, r * 0.3, '#fda4af', 0);
  },

  // Spitter: a green venom sac with a nozzle that swells before firing.
  spitter(ctx, e, t, world) {
    const r = e.radius;
    const face = Math.atan2(world.player.y - e.y, world.player.x - e.x);
    const charge = e.fireTimer < 0.55 ? 1 - e.fireTimer / 0.55 : 0;
    // Root tendrils.
    ctx.strokeStyle = 'rgba(34,197,94,0.55)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + e.wobble * 0.2;
      const sway = Math.sin(t * 3 + i * 2.1) * 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
      ctx.quadraticCurveTo(
        Math.cos(a) * r * 1.25 + sway, Math.sin(a) * r * 1.25,
        Math.cos(a + 0.4) * r * 1.45, Math.sin(a + 0.4) * r * 1.45,
      );
      ctx.stroke();
    }
    // Sac body with lumps.
    const sac = ctx.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.15, 0, 0, r * 1.2);
    sac.addColorStop(0, '#dcfce7');
    sac.addColorStop(0.4, '#4ade80');
    sac.addColorStop(1, '#14532d');
    ctx.fillStyle = sac;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * TAU;
      const lump = 1 + Math.sin(a * 5 + e.wobble) * 0.09 + charge * 0.12;
      const x = Math.cos(a) * r * lump;
      const y = Math.sin(a) * r * lump;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    // Venom glands.
    ctx.fillStyle = 'rgba(21,101,52,0.6)';
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + 0.6;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.24, 0, TAU);
      ctx.fill();
    }
    // Nozzle toward the player, glowing as the shot charges.
    ctx.save();
    ctx.rotate(face);
    ctx.translate(r * 0.85, 0);
    ctx.fillStyle = '#166534';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.34);
    ctx.lineTo(r * (0.75 + charge * 0.3), -r * 0.14);
    ctx.lineTo(r * (0.75 + charge * 0.3), r * 0.14);
    ctx.lineTo(0, r * 0.34);
    ctx.closePath();
    ctx.fill();
    if (charge > 0) {
      ctx.fillStyle = `rgba(190,242,100,${0.35 + charge * 0.65})`;
      ctx.beginPath();
      ctx.arc(r * (0.8 + charge * 0.3), 0, r * (0.16 + charge * 0.22), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    eye(ctx, -r * 0.25, -r * 0.3, r * 0.26, '#bef264', face);
    eye(ctx, r * 0.3, -r * 0.42, r * 0.2, '#bef264', face);
  },

  // Weaver: a sky-blue crescent moth, wings beating as it orbits.
  weaver(ctx, e, t) {
    const r = e.radius;
    ctx.rotate(facingOf(e));
    const beat = Math.sin(e.wobble * 7) * 0.45;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(1, side);
      ctx.rotate(beat * 0.5);
      const wing = ctx.createLinearGradient(0, 0, -r * 0.6, r * 1.9);
      wing.addColorStop(0, 'rgba(186,230,253,0.95)');
      wing.addColorStop(0.55, 'rgba(56,189,248,0.75)');
      wing.addColorStop(1, 'rgba(3,105,161,0.2)');
      ctx.fillStyle = wing;
      ctx.beginPath();
      ctx.moveTo(r * 0.5, r * 0.15);
      ctx.bezierCurveTo(r * 0.1, r * 1.3, -r * 0.9, r * 1.95, -r * 1.55, r * 1.6);
      ctx.bezierCurveTo(-r * 0.85, r * 0.95, -r * 0.7, r * 0.45, -r * 0.55, r * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(224,242,254,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(r * 0.35, r * 0.2);
      ctx.quadraticCurveTo(-r * 0.4, r * 1.1, -r * 1.35, r * 1.55);
      ctx.stroke();
      ctx.fillStyle = 'rgba(12,74,110,0.8)';
      ctx.beginPath();
      ctx.arc(-r * 0.75, r * 1.15, r * 0.22, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // Segmented body.
    for (let i = 3; i >= 0; i--) {
      const x = r * 0.55 - i * r * 0.42;
      const seg = ctx.createRadialGradient(x - 2, -3, 1, x, 0, r * 0.5);
      seg.addColorStop(0, '#e0f2fe');
      seg.addColorStop(1, '#0369a1');
      ctx.fillStyle = seg;
      ctx.beginPath();
      ctx.ellipse(x, 0, r * (0.42 - i * 0.05), r * (0.36 - i * 0.04), 0, 0, TAU);
      ctx.fill();
    }
    // Antennae.
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const sway = Math.sin(t * 6 + side) * 2.5;
      ctx.beginPath();
      ctx.moveTo(r * 0.85, side * r * 0.15);
      ctx.quadraticCurveTo(r * 1.35, side * r * 0.55 + sway, r * 1.7, side * r * 0.8 + sway);
      ctx.stroke();
    }
    eye(ctx, r * 0.62, -r * 0.16, r * 0.2, '#7dd3fc', 0);
    eye(ctx, r * 0.62, r * 0.16, r * 0.2, '#7dd3fc', 0);
  },

  // Brute: an armored hexagonal golem, plated, cracked, molten seams.
  brute(ctx, e, t) {
    const r = e.radius;
    const face = facingOf(e);
    const hurt = 1 - Math.max(0, e.hp) / e.maxHp;
    // Shoulder plates.
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(face + side * 2.25);
      ctx.translate(r * 0.95, 0);
      ctx.rotate(side * 0.5);
      const plate = ctx.createLinearGradient(-r * 0.4, 0, r * 0.5, 0);
      plate.addColorStop(0, '#7c2d12');
      plate.addColorStop(1, '#ea580c');
      ctx.fillStyle = plate;
      ctx.beginPath();
      ctx.moveTo(r * 0.55, 0);
      ctx.lineTo(0, r * 0.62);
      ctx.lineTo(-r * 0.55, r * 0.3);
      ctx.lineTo(-r * 0.55, -r * 0.3);
      ctx.lineTo(0, -r * 0.62);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // Hex shell.
    ctx.save();
    ctx.rotate(e.wobble * 0.12);
    const shell = ctx.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.2, 0, 0, r * 1.2);
    shell.addColorStop(0, '#ffedd5');
    shell.addColorStop(0.35, '#f97316');
    shell.addColorStop(0.8, '#9a3412');
    shell.addColorStop(1, '#431407');
    ctx.fillStyle = shell;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(67,20,7,0.85)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // Plate seams radiating from the core, glowing hotter as it takes damage.
    ctx.strokeStyle = `rgba(255,${Math.floor(180 - hurt * 60)},60,${0.45 + hurt * 0.5})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.32);
      ctx.lineTo(Math.cos(a) * r * 0.97, Math.sin(a) * r * 0.97);
      ctx.stroke();
    }
    cracks(ctx, r, 9.1, hurt);
    ctx.restore();
    // Molten core eye.
    const corePulse = 1 + Math.sin(t * 4.5) * 0.12;
    const core = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.42 * corePulse);
    core.addColorStop(0, '#fff7ed');
    core.addColorStop(0.45, '#fbbf24');
    core.addColorStop(1, 'rgba(234,88,12,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42 * corePulse, 0, TAU);
    ctx.fill();
    eye(ctx, 0, 0, r * 0.24, '#fde68a', face, 0.45);
  },

  // Boss, the Hollow Bloom: layered petals around a great eye, ring of
  // orbiting shards, phase shown by petal openness and ring speed.
  boss(ctx, e, t, world) {
    const r = e.radius;
    const hurt = 1 - Math.max(0, e.hp) / e.maxHp;
    const open = 0.55 + hurt * 0.75 + Math.sin(t * 1.6) * 0.08;
    const telegraphing = e.telegraph > 0;
    // Outer petal crown.
    for (let layer = 0; layer < 2; layer++) {
      const count = layer === 0 ? 9 : 7;
      const len = r * (layer === 0 ? 1.5 : 1.12) * open;
      const rot = t * (layer === 0 ? 0.14 : -0.2) + layer * 0.35;
      for (let i = 0; i < count; i++) {
        ctx.save();
        ctx.rotate(rot + (i / count) * TAU);
        ctx.translate(0, -r * 0.55);
        const grad = ctx.createLinearGradient(0, -len, 0, len * 0.4);
        if (layer === 0) {
          grad.addColorStop(0, telegraphing ? '#fda4af' : '#e879f9');
          grad.addColorStop(0.6, '#a21caf');
          grad.addColorStop(1, '#4a044e');
        } else {
          grad.addColorStop(0, '#fae8ff');
          grad.addColorStop(0.6, '#d946ef');
          grad.addColorStop(1, '#701a75');
        }
        ctx.fillStyle = grad;
        petal(ctx, len, len * 0.34);
        ctx.fill();
        ctx.strokeStyle = 'rgba(250,232,255,0.5)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -len);
        ctx.lineTo(0, len * 0.7);
        ctx.stroke();
        ctx.restore();
      }
    }
    // Orbiting shard ring, faster and tighter as HP falls.
    ringSegments(ctx, r * 1.28, 12, 0.42, t * (0.7 + hurt * 1.1), 3, telegraphing ? '#fb7185' : '#f0abfc', 0.85);
    for (let i = 0; i < 6; i++) {
      const a = -t * (0.9 + hurt) + (i / 6) * TAU;
      ctx.save();
      ctx.translate(Math.cos(a) * r * 1.45, Math.sin(a) * r * 1.45);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = '#c026d3';
      shardPath(ctx, r * 0.3, r * 0.13);
      ctx.fill();
      ctx.restore();
    }
    // Heart body.
    const heart = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 0.95);
    heart.addColorStop(0, '#fdf4ff');
    heart.addColorStop(0.4, '#e879f9');
    heart.addColorStop(1, '#701a75');
    ctx.fillStyle = heart;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, TAU);
    ctx.fill();
    cracks(ctx, r * 0.78, 5.3, hurt > 0.3 ? hurt : 0, 'rgba(74,4,78,0.8)');
    // The great eye tracks the player; it narrows while telegraphing.
    const face = Math.atan2(world.player.y - e.y, world.player.x - e.x);
    ctx.save();
    if (telegraphing) ctx.scale(1, 0.55);
    eye(ctx, 0, 0, r * 0.42, '#f0abfc', face, 0.4);
    ctx.restore();
    if (telegraphing) {
      ringSegments(ctx, r * 1.05, 4, 0.55, -t * 6, 4, '#fb7185', 0.9);
    }
  },
};

export function drawEnemyBody(ctx, world, enemy) {
  const dt = frameDt(world);
  if (enemy.kind === 'drifter' && drawRiggedDrifter(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'darter' && enemy._darterPhase === 'charge' && enemy._darterAim !== undefined) {
    const ex = enemy.x + Math.cos(enemy._darterAim) * 300;
    const ey = enemy.y + Math.sin(enemy._darterAim) * 300;
    ctx.save();
    ctx.setLineDash([9, 7]);
    // 2px crisp white outline so charge telegraph reads cleanly over crimson biome.
    ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
    ctx.lineWidth = 2.5 + DANGER_TELEGRAPH_OUTLINE.width * 2;
    ctx.beginPath();
    ctx.moveTo(enemy.x, enemy.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 58, 72, 0.92)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(enemy.x, enemy.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.restore();
  }
  if (enemy.kind === 'darter' && drawRiggedDarter(ctx, world, enemy, dt, {
    flash: enemy.flash,
    attackCycle: enemy._darterPhase && enemy._darterPhase !== 'idle' ? enemy._darterCycle : undefined,
    heading: ['charge','dash','brake'].includes(enemy._darterPhase) ? enemy._darterAim : undefined,
  })) return;
  if (enemy.kind === 'spitter' && drawRiggedSpitter(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'weaver' && drawRiggedWeaver(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'brute' && drawRiggedBrute(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'rooter' && drawRiggedRooter(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'prism' && drawRiggedPrism(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'siphon' && drawRiggedSiphon(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'splitter' && drawRiggedSplitter(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'shieldbearer' && drawRiggedShieldbearer(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'healer' && drawRiggedHealer(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'sniper' && drawRiggedSniper(ctx, world, enemy, dt, { flash: enemy.flash })) return;
  if (enemy.kind === 'boss') {
    const drewRig = drawRiggedBoss(ctx, world, enemy, dt, { flash: enemy.flash });
    if (drewRig) {
      drawBossVariantOverlay(ctx, world, enemy);
      return;
    }
  }
  const frame = SPRITE_FRAME[enemy.kind];
  if (frame && sprite(enemy.kind)) {
    const t = world.time;
    const face = enemy.kind === 'boss'
      ? t * 0.12
      : facingOf(enemy, Math.atan2(world.player.y - enemy.y, world.player.x - enemy.x));
    const pulse = 1 + Math.sin(enemy.wobble * 2.4) * 0.035;
    const charge = enemy.kind === 'spitter' && enemy.fireTimer < 0.55
      ? 1 + (1 - enemy.fireTimer / 0.55) * 0.14 : 1;
    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    if (enemy.flash > 0) {
      const squash = 1 + enemy.flash * 0.14;
      ctx.scale(squash, 1 / squash);
    }
    drawSprite(ctx, enemy.kind, enemy.radius * 2 * frame.scale * pulse * charge,
      face - frame.base, enemy.flash);
    ctx.restore();
    if (enemy.kind === 'boss') drawBossVariantOverlay(ctx, world, enemy);
    return;
  }
  const draw = KIND_ART[enemy.kind] || KIND_ART.drifter;
  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  // Hit squash: brief scale pop driven by flash.
  if (enemy.flash > 0) {
    const squash = 1 + enemy.flash * 0.16;
    ctx.scale(squash, 2 - squash > 0.7 ? 1 / squash : 1);
  }
  draw(ctx, enemy, world.time, world);
  if (enemy.flash > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = enemy.flash * 0.5;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, enemy.radius * 1.7, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  if (enemy.kind === 'boss') drawBossVariantOverlay(ctx, world, enemy);
}

// Helper: draw a tapered, fading ribbon trail along a polyline of { x, y } points.
function drawTaperedTrail(ctx, pts, headWidth, outerRgb, innerRgb) {
  const n = pts.length;
  if (n < 2) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Trail history is 12-15 points sampled ~10ms apart; merge pairs of
  // segments so longer trails keep stroke count low while reading smooth.
  const step = n > 6 ? 2 : 1;
  let prev = 0;
  for (let i = step; ; i += step) {
    const j = Math.min(i, n - 1); // always land on the head point
    const a = pts[prev];
    const b = pts[j];
    prev = j;
    const frac = j / (n - 1); // 0 at oldest tail -> 1 at bullet head
    const alpha = Math.pow(frac, 1.65);
    const width = Math.max(0.8, headWidth * frac);

    // Outer soft trail sheath
    ctx.strokeStyle = `rgba(${outerRgb},${(alpha * 0.64).toFixed(3)})`;
    ctx.lineWidth = width * 2.3;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    // Inner bright core ribbon
    ctx.strokeStyle = `rgba(${innerRgb},${(alpha * 0.98).toFixed(3)})`;
    ctx.lineWidth = width * 1.02;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (j >= n - 1) break;
  }
}

// Bullets:
// - Friendly bullets: tapered fading energy trail + luminous spear/diamond core
//   (warm amber-white for Pulse Blaster; ice-cyan/violet for homing Nova Missiles).
// - Enemy bullets: distinct magenta ringed orbs with dark separation rim and
//   pulsing crimson-magenta danger outline, unmistakably readable vs player fire.

export function drawBolt(ctx, bullet, friendly, time = 0) {
  const angle = Math.atan2(bullet.vy, bullet.vx);
  const r = bullet.radius;

  if (friendly) {
    const isNova = (bullet.homing || 0) > 0;
    const outerRgb = isNova ? '192,132,252' : '251,191,36';
    const innerRgb = isNova ? '165,243,252' : '255,253,230';

    // Build trail points: use sampled history if present, else synthesize straight tail.
    let pts;
    if (bullet.trail && bullet.trail.length >= 2) {
      pts = bullet.trail;
    } else {
      const tailLen = r * (isNova ? 7.6 : 7.0);
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      pts = [
        { x: bullet.x - dx * tailLen, y: bullet.y - dy * tailLen },
        { x: bullet.x - dx * tailLen * 0.62, y: bullet.y - dy * tailLen * 0.62 },
        { x: bullet.x - dx * tailLen * 0.28, y: bullet.y - dy * tailLen * 0.28 },
        { x: bullet.x, y: bullet.y },
      ];
    }

    ctx.save();
    drawTaperedTrail(ctx, pts, r * (isNova ? 1.24 : 1.12), outerRgb, innerRgb);

    // Core projectile body aligned to travel angle
    ctx.translate(bullet.x, bullet.y);
    ctx.rotate(angle);

    if (isNova) {
      // Homing Nova Missile: crystalline cyan-violet diamond spearhead
      blitGlow(ctx, 'nova', [[0, 'rgba(224,242,254,0.92)'], [0.45, 'rgba(192,132,252,0.54)'], [1, 'rgba(192,132,252,0)']], 0, 0, r * 2.5);

      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.moveTo(r * 2.15, 0);
      ctx.lineTo(-r * 0.35, r * 1.02);
      ctx.lineTo(-r * 1.25, 0);
      ctx.lineTo(-r * 0.35, -r * 1.02);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f0f9ff';
      ctx.beginPath();
      ctx.moveTo(r * 1.6, 0);
      ctx.lineTo(-r * 0.15, r * 0.5);
      ctx.lineTo(-r * 0.65, 0);
      ctx.lineTo(-r * 0.15, -r * 0.5);
      ctx.closePath();
      ctx.fill();
    } else {
      // Pulse Blaster bolt: crisp luminous gold-white lance core
      blitGlow(ctx, 'pulse', [[0, 'rgba(255,253,235,0.98)'], [0.45, 'rgba(251,191,36,0.58)'], [1, 'rgba(251,191,36,0)']], r * 0.25, 0, r * 2.55);

      const len = r * 2.55;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(len, 0);
      ctx.quadraticCurveTo(0, r * 0.96, -len * 0.8, 0);
      ctx.quadraticCurveTo(0, -r * 0.96, len, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(r * 0.42, 0, r * 1.15, r * 0.44, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Enemy bullet: fixed pure red orb (hue 0deg, >=40deg from player gold/cyan/violet)
  // with crisp white core and dark separation rim.
  const phase = bullet.phase !== undefined ? bullet.phase : (bullet.x * 0.07 + bullet.y * 0.05);
  const pulse = 0.5 + 0.5 * Math.sin(time * 14 + phase);
  const dangerR = r * (1.42 + pulse * 0.24);

  ctx.save();
  ctx.translate(bullet.x, bullet.y);

  // Subtle short trajectory wisp (never resembles a player spear) — direct
  // rotated coords avoid an inner save/rotate/restore per enemy bullet.
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const tailLen = r * 2.1;
  const sideW = r * 0.65;
  ctx.fillStyle = 'rgba(220,38,38,0.34)';
  ctx.beginPath();
  ctx.moveTo(-sa * sideW, ca * sideW);
  ctx.lineTo(-ca * tailLen, -sa * tailLen);
  ctx.lineTo(sa * sideW, -ca * sideW);
  ctx.closePath();
  ctx.fill();

  // Outer pure red danger aura
  blitGlow(ctx, 'enemyAuraRed', [[0.35, 'rgba(255,31,31,0.58)'], [1, 'rgba(255,31,31,0)']], 0, 0, dangerR * 1.38, 0.72 + pulse * 0.28);

  // Pulsing red danger outline ring + 4 rotating white-red threat ticks
  ctx.strokeStyle = `rgba(255,48,48,${(0.75 + pulse * 0.25).toFixed(3)})`;
  ctx.lineWidth = 1.7 + pulse * 0.7;
  ctx.beginPath();
  ctx.arc(0, 0, dangerR, 0, TAU);
  ctx.stroke();

  const tickRot = time * 3.8 + phase;
  ctx.strokeStyle = `rgba(255,228,228,${(0.7 + pulse * 0.28).toFixed(3)})`;
  ctx.lineWidth = 1.4;
  // One path, four subpaths, one stroke, zero inner save/rotate/restore.
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = tickRot + (i / 4) * TAU;
    const tc = Math.cos(a), ts = Math.sin(a);
    ctx.moveTo(tc * (dangerR - 1.5), ts * (dangerR - 1.5));
    ctx.lineTo(tc * (dangerR + 2.8), ts * (dangerR + 2.8));
  }
  ctx.stroke();

  // High-contrast dark separation rim so red orb pops over bright combat FX
  ctx.fillStyle = ENEMY_BULLET_STYLE.rimColor;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.16, 0, TAU);
  ctx.fill();

  // Fixed pure red orb body (circular mask baked into sprite, no clip)
  blitGlow(ctx, 'enemyOrbRed', [[0, '#ff8a8a'], [0.36, ENEMY_BULLET_STYLE.bodyColor], [0.76, '#dc2626'], [1, '#7f1d1d']], -r * 0.2, -r * 0.2, r * 1.25);

  // Crisp inner white-pink ring
  ctx.strokeStyle = '#fee2e2';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.78, 0, TAU);
  ctx.stroke();

  // Prominent fixed white core for immediate threat readability
  ctx.fillStyle = ENEMY_BULLET_STYLE.coreColor;
  ctx.beginPath();
  ctx.arc(0, 0, r * (0.44 + pulse * 0.08), 0, TAU);
  ctx.fill();

  ctx.restore();
}

// Boss death material styles: tuned for multi-stage tension -> release -> linger
// with high-contrast dark+rim cleavage edges that read on mid-grey with fx-off.
const BOSS_DEATH_STYLE = {
  'boss-eye': {
    shape: 'crystal',
    drag: 3.1,
    spinMul: 1.55,
    spinDrag: 0.42,
    tumbleFreq: 7.4,
    tumbleAmp: 0.36,
    shudderAmp: 2.7,
    shudderFreq: 54,
    seamDark: 'rgba(10, 6, 28, 0.92)',
    seamRim: 'rgba(165, 243, 252, 0.86)',
    coreDark: 'rgba(8, 4, 24, 0.92)',
    coreRim: 'rgba(103, 232, 249, 0.86)',
    ocular: true,
    charEdge: false,
  },
  'boss-magma': {
    shape: 'plate',
    drag: 1.95,
    spinMul: 0.62,
    spinDrag: 1.15,
    tumbleFreq: 3.2,
    tumbleAmp: 0.14,
    shudderAmp: 2.2,
    shudderFreq: 36,
    seamDark: 'rgba(22, 6, 4, 0.95)',
    seamRim: 'rgba(253, 186, 116, 0.92)',
    coreDark: 'rgba(26, 8, 4, 0.94)',
    coreRim: 'rgba(251, 146, 60, 0.9)',
    ocular: false,
    charEdge: true,
  },
  'boss-mother': {
    shape: 'organic',
    drag: 3.65,
    spinMul: 0.52,
    spinDrag: 1.4,
    tumbleFreq: 4.0,
    tumbleAmp: 0.16,
    shudderAmp: 2.0,
    shudderFreq: 28,
    seamDark: 'rgba(6, 20, 28, 0.9)',
    seamRim: 'rgba(153, 246, 228, 0.84)',
    coreDark: 'rgba(6, 18, 26, 0.9)',
    coreRim: 'rgba(94, 234, 212, 0.84)',
    ocular: false,
    charEdge: false,
  },
  boss: {
    shape: 'petal',
    drag: 2.65,
    spinMul: 1.15,
    spinDrag: 0.5,
    tumbleFreq: 6.2,
    tumbleAmp: 0.34,
    shudderAmp: 2.4,
    shudderFreq: 44,
    seamDark: 'rgba(32, 4, 38, 0.92)',
    seamRim: 'rgba(251, 207, 232, 0.86)',
    coreDark: 'rgba(28, 4, 36, 0.92)',
    coreRim: 'rgba(240, 171, 252, 0.86)',
    ocular: true,
    charEdge: false,
  },
};

function traceBossShellPath(ctx, half, innerR, a0, a1, shape, erode) {
  const span = a1 - a0;
  const midA = a0 + span * 0.5;
  const outerR = half * (1 - erode * 0.18);
  ctx.beginPath();
  if (shape === 'crystal') {
    const oEdge = outerR * 1.03;
    const oTip = outerR * 1.1;
    ctx.moveTo(Math.cos(a0) * oEdge, Math.sin(a0) * oEdge);
    ctx.lineTo(Math.cos(midA) * oTip, Math.sin(midA) * oTip);
    ctx.lineTo(Math.cos(a1) * oEdge, Math.sin(a1) * oEdge);
    if (innerR > 1) {
      ctx.lineTo(Math.cos(a1) * innerR, Math.sin(a1) * innerR);
      ctx.lineTo(Math.cos(midA) * innerR * 0.92, Math.sin(midA) * innerR * 0.92);
      ctx.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    } else {
      ctx.lineTo(0, 0);
    }
  } else if (shape === 'plate') {
    const oEdge = outerR * 1.04;
    const aP1 = a0 + span * 0.34;
    const aP2 = a0 + span * 0.7;
    ctx.moveTo(Math.cos(a0) * oEdge, Math.sin(a0) * oEdge);
    ctx.lineTo(Math.cos(aP1) * outerR * 1.08, Math.sin(aP1) * outerR * 1.08);
    ctx.lineTo(Math.cos(aP2) * outerR * 1.05, Math.sin(aP2) * outerR * 1.05);
    ctx.lineTo(Math.cos(a1) * oEdge, Math.sin(a1) * oEdge);
    if (innerR > 1) {
      ctx.lineTo(Math.cos(a1) * innerR, Math.sin(a1) * innerR);
      ctx.lineTo(Math.cos(a0 + span * 0.55) * innerR * 0.94, Math.sin(a0 + span * 0.55) * innerR * 0.94);
      ctx.lineTo(Math.cos(a0) * innerR, Math.sin(a0) * innerR);
    } else {
      ctx.lineTo(0, 0);
    }
  } else if (shape === 'petal') {
    const oEdge = outerR * 1.02;
    ctx.moveTo(Math.cos(a0) * oEdge, Math.sin(a0) * oEdge);
    ctx.quadraticCurveTo(
      Math.cos(midA) * outerR * 1.14, Math.sin(midA) * outerR * 1.14,
      Math.cos(a1) * oEdge, Math.sin(a1) * oEdge,
    );
    if (innerR > 1) {
      ctx.arc(0, 0, innerR, a1, a0, true);
    } else {
      ctx.lineTo(0, 0);
    }
  } else {
    ctx.arc(0, 0, outerR * 1.02, a0, a1);
    if (innerR > 1) {
      ctx.arc(0, 0, innerR, a1, a0, true);
    } else {
      ctx.lineTo(0, 0);
    }
  }
  ctx.closePath();
}

function strokeBossShellCleavage(ctx, half, innerR, a0Nom, a1Nom, style, seamAlpha, rimScale, erode) {
  if (seamAlpha <= 0.02) return;
  const jagged = style.shape === 'crystal' || style.shape === 'plate';
  const rayOuter = half * Math.max(0.42, 0.62 - erode * 0.14);
  const rayInner = Math.max(4, innerR);
  const rayMid = (rayInner + rayOuter) * 0.5;
  const traceCleavage = () => {
    ctx.beginPath();
    if (innerR > 1) {
      ctx.arc(0, 0, innerR, a0Nom, a1Nom);
    }
    for (let side = 0; side < 2; side++) {
      const a = side === 0 ? a0Nom : a1Nom;
      const kink = jagged ? (side === 0 ? 0.032 : -0.032) : 0;
      ctx.moveTo(Math.cos(a) * rayInner, Math.sin(a) * rayInner);
      if (jagged) {
        ctx.lineTo(Math.cos(a + kink) * rayMid, Math.sin(a + kink) * rayMid);
      }
      ctx.lineTo(Math.cos(a) * rayOuter, Math.sin(a) * rayOuter);
    }
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha *= seamAlpha;
  ctx.strokeStyle = style.seamDark;
  ctx.lineWidth = style.shape === 'plate' ? 2.6 : 2.1;
  traceCleavage();
  ctx.stroke();
  if (rimScale > 0.03) {
    ctx.globalAlpha *= rimScale;
    ctx.strokeStyle = style.seamRim;
    ctx.lineWidth = 1.0;
    traceCleavage();
    ctx.stroke();
  }
  ctx.restore();
}

function stepAndDrawBossShell(ctx, d, dt, t) {
  const style = BOSS_DEATH_STYLE[d.kind] || BOSS_DEATH_STYLE.boss;
  const holding = d.delay > 0;
  const radialAngle = Number.isFinite(d.radialAngle)
    ? d.radialAngle
    : ((d.sector + 0.5) / d.sectors) * TAU;
  const seed = d.seed || (d.sector * 1.7);

  let holdProg = 1;
  let creep = 0;
  let shudderX = 0;
  let shudderY = 0;

  if (holding) {
    const holdTotal = d.holdTotal || Math.max(0.18, d.delay);
    holdProg = Math.max(0, Math.min(1, 1 - d.delay / holdTotal));
    const tension = holdProg * holdProg;
    creep = tension * (style.shape === 'plate' ? 5.2 : 6.4);
    d._creep = creep;
    const sh = tension * style.shudderAmp;
    shudderX = Math.sin(t * style.shudderFreq + seed) * sh;
    shudderY = Math.cos(t * style.shudderFreq * 1.23 + d.sector * 2.1) * sh;
  } else {
    if (!d.released) {
      d.released = true;
      const c = d._creep || 0;
      if (c > 0) {
        d.x += Math.cos(radialAngle) * c;
        d.y += Math.sin(radialAngle) * c;
        d._creep = 0;
      }
    }
    const damp = Math.exp(-style.drag * dt);
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vx *= damp;
    d.vy *= damp;
    const uNow = 1 - Math.max(0, d.life / (d.maxLife || 1.0));
    if (style.shape === 'organic') {
      d.x += Math.sin(t * 5.2 + seed) * 16 * dt;
      d.y += Math.cos(t * 4.4 + d.sector * 1.3) * 14 * dt;
    } else if (style.shape === 'petal') {
      const sway = (0.25 + 0.75 * uNow) * 20;
      d.x += Math.cos(t * 6.2 + seed) * sway * dt;
      d.y += Math.sin(t * 5.0 + d.sector * 1.4) * sway * dt;
    }
    d.angle += d.spin * style.spinMul * dt;
    d.spin *= Math.exp(-style.spinDrag * dt);
  }

  const img = sprite(d.kind) || sprite('boss');
  if (!img) return;

  const frac = Math.max(0, d.life / (d.maxLife || 1.0));
  const u = holding ? 0 : (1 - frac);
  const alpha = holding ? 1 : (u < 0.34 ? 1 : Math.pow(Math.max(0, (1 - u) / 0.66), 1.25));
  if (alpha <= 0.01) return;

  const erode = holding ? 0 : Math.max(0, (u - 0.38) / 0.62);
  const half = d.size;
  const baseInner = d.coreRatio ? half * Math.max(0, d.coreRatio - 0.045) : 0;
  const innerR = baseInner > 0 ? baseInner + erode * half * 0.13 : 0;

  const a0Nom = (d.sector / d.sectors) * TAU;
  const a1Nom = ((d.sector + 1) / d.sectors) * TAU;
  // Slightly narrow angular overlap after release so separated parts read crisply without wide overlap ears.
  const ovFactor = holding ? 0.22 : (0.22 - Math.min(0.11, u * 0.28));
  const overlap = (TAU / d.sectors) * ovFactor;
  const a0 = a0Nom - overlap;
  const a1 = a1Nom + overlap;

  const ar = (img.naturalWidth || 1) / (img.naturalHeight || 1);
  const s = Math.sqrt(ar);
  const dw = half * 2 * s;
  const dh = (half * 2) / s;

  ctx.save();
  ctx.translate(
    d.x + Math.cos(radialAngle) * creep + shudderX,
    d.y + Math.sin(radialAngle) * creep + shudderY,
  );
  ctx.globalAlpha = alpha;
  ctx.rotate(d.angle);

  if (!holding) {
    const tumbleIn = Math.min(1, u / 0.22);
    if (style.shape === 'organic') {
      const flex = 1 + Math.sin(u * Math.PI) * 0.11 * tumbleIn;
      ctx.scale(flex, 1 / flex);
    } else {
      const wave = 1 - Math.abs(Math.cos(u * style.tumbleFreq + seed * 0.35));
      const fold = 1 - tumbleIn * style.tumbleAmp * wave;
      ctx.scale(1, fold);
    }
  }

  ctx.save();
  traceBossShellPath(ctx, half, innerR, a0, a1, style.shape, erode);
  ctx.clip();
  ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
  if (style.charEdge && !holding && u > 0.32) {
    // Cooling basalt darkening across magma armor plates as embers die out.
    const charAlpha = Math.min(0.38, (u - 0.32) * 0.55);
    ctx.fillStyle = `rgba(24, 10, 6, ${charAlpha.toFixed(3)})`;
    ctx.fillRect(-half * 1.15, -half * 1.15, half * 2.3, half * 2.3);
  }
  ctx.restore();

  const seamAlpha = holding
    ? Math.max(0, (holdProg - 0.1) / 0.9) * 0.92
    : (1 - u * 0.35) * 0.9;
  const rimScale = style.charEdge
    ? Math.max(0, 1 - u * 1.7)
    : (holding ? 0.85 : Math.max(0.2, 1 - u * 0.7));
  strokeBossShellCleavage(ctx, half, innerR, a0Nom, a1Nom, style, seamAlpha, rimScale, erode);

  ctx.restore();
}

function stepAndDrawBossCore(ctx, d, dt, t) {
  const style = BOSS_DEATH_STYLE[d.kind] || BOSS_DEATH_STYLE.boss;
  const holdTotal = d.holdTotal || 1.0;
  const dissolveLife = d.dissolveLife || 0.65;
  const elapsed = Math.max(0, (d.maxLife || (holdTotal + dissolveLife)) - d.life);

  // Subtle recoil drift only once the surrounding shell begins peeling off.
  if (elapsed > 0.24) {
    const coreDamp = Math.exp(-3.4 * dt);
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vx *= coreDamp;
    d.vy *= coreDamp;
  }

  const img = sprite(d.kind) || sprite('boss');
  if (!img) return;

  const half = d.size;
  const coreR = half * (d.coreRatio || 0.34);
  const ar = (img.naturalWidth || 1) / (img.naturalHeight || 1);
  const s = Math.sqrt(ar);
  const dw = half * 2 * s;
  const dh = (half * 2) / s;
  const seed = d.seed || 0.4;

  // Phase A & B: Intact core/eye (locked during shell hold, then lingering exposed).
  if (elapsed < holdTotal) {
    const collarProg = Math.max(0, Math.min(1, (elapsed - 0.14) / 0.26));
    const lingerU = Math.max(0, Math.min(1, (elapsed - 0.34) / Math.max(0.1, holdTotal - 0.34)));
    if (lingerU > 0) {
      d.angle += d.spin * lingerU * 0.55 * dt;
    }

    // Sympathetic shell-break vibration -> quiet eerie hang -> pre-cleave tremor.
    let shAmp = 0;
    if (elapsed > 0.12 && elapsed < 0.42) {
      shAmp = Math.sin(((elapsed - 0.12) / 0.3) * Math.PI) * 1.1;
    } else if (lingerU > 0.55) {
      const preBreak = (lingerU - 0.55) / 0.45;
      shAmp = preBreak * preBreak * 2.6;
    }
    const sx = Math.sin(t * style.shudderFreq + seed) * shAmp;
    const sy = Math.cos(t * style.shudderFreq * 1.19 + seed * 1.7) * shAmp;

    ctx.save();
    ctx.translate(d.x + sx, d.y + sy);
    ctx.rotate(d.angle);

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, TAU);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);

    if (lingerU > 0.06) {
      const crackReach = Math.min(1, lingerU * 1.18);
      if (style.ocular) {
        // Closing eyelid/aperture shadows narrow the lingering eye toward a dying slit.
        const lidDrop = coreR * (0.04 + 0.54 * lingerU * lingerU);
        ctx.fillStyle = style.coreDark;
        ctx.globalAlpha = 0.68 * lingerU;
        ctx.beginPath();
        ctx.rect(-coreR, -coreR, coreR * 2, lidDrop);
        ctx.rect(-coreR, coreR - lidDrop, coreR * 2, lidDrop);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (style.charEdge) {
        // Cooling dark crust encroaching inward across magma core.
        ctx.strokeStyle = style.coreDark;
        ctx.lineWidth = coreR * 0.24 * lingerU;
        ctx.globalAlpha = 0.5 * lingerU;
        ctx.beginPath();
        ctx.arc(0, 0, coreR * 0.94, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        // Abyss-mother: contracting dark concentric membrane rings.
        ctx.strokeStyle = style.coreDark;
        ctx.lineWidth = 1.9;
        ctx.globalAlpha = 0.72 * lingerU;
        for (let ring = 0; ring < 2; ring++) {
          const rr = coreR * Math.max(0.12, (ring === 0 ? 0.84 : 0.54) - lingerU * 0.34);
          ctx.beginPath();
          ctx.arc(0, 0, rr, 0, TAU);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // 3 fault lines creeping from core perimeter inward — exact cleave planes for Phase C.
      const traceFaults = () => {
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const fa = seed + (k / 3) * TAU;
          const rStart = coreR;
          const rEnd = coreR * (1 - crackReach * 0.96);
          const rMid = (rStart + rEnd) * 0.5;
          const kink = (k % 2 === 0 ? 1 : -1) * 0.08 * crackReach;
          ctx.moveTo(Math.cos(fa) * rStart, Math.sin(fa) * rStart);
          ctx.lineTo(Math.cos(fa + kink) * rMid, Math.sin(fa + kink) * rMid);
          ctx.lineTo(Math.cos(fa) * rEnd, Math.sin(fa) * rEnd);
        }
      };
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = style.coreDark;
      ctx.lineWidth = style.shape === 'plate' ? 2.8 : 2.2;
      ctx.globalAlpha = Math.min(0.92, lingerU * 1.15);
      traceFaults();
      ctx.stroke();

      const rimFade = style.charEdge ? Math.max(0.18, 1 - lingerU * 0.65) : 0.78;
      ctx.strokeStyle = style.coreRim;
      ctx.lineWidth = 0.95;
      ctx.globalAlpha = Math.min(0.85, lingerU * 1.1) * rimFade;
      traceFaults();
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // Severed core perimeter collar (appears only as outer shell separates, zero at t=0).
    if (collarProg > 0.02) {
      ctx.strokeStyle = style.coreDark;
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = 0.82 * collarProg;
      ctx.beginPath();
      ctx.arc(0, 0, coreR, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = style.coreRim;
      ctx.lineWidth = 0.95;
      ctx.globalAlpha = 0.55 * collarProg * (style.charEdge ? Math.max(0.25, 1 - lingerU * 0.6) : 1);
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, coreR - 1.2), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Phase C: Final 3-way cleave & solemn dissolve along the 3 fault lines.
  const cU = Math.max(0, Math.min(1, (elapsed - holdTotal) / dissolveLife));
  const alpha = Math.pow(1 - cU, 1.35);
  if (alpha <= 0.01) return;

  const ease = 1 - Math.pow(1 - cU, 2.2);
  const sep = ease * coreR * 0.78;
  const shardR = coreR * (1 - cU * 0.16);
  const ov = 0.04 * (1 - Math.min(1, cU * 4));

  for (let k = 0; k < 3; k++) {
    const fa0 = seed + (k / 3) * TAU;
    const fa1 = seed + ((k + 1) / 3) * TAU;
    const mid = (fa0 + fa1) * 0.5;
    const worldMid = mid + d.angle;
    const tilt = (k === 1 ? -1 : 1) * ease * (style.shape === 'plate' ? 0.34 : 0.6);

    ctx.save();
    ctx.translate(
      d.x + Math.cos(worldMid) * sep,
      d.y + Math.sin(worldMid) * sep,
    );
    ctx.globalAlpha = alpha;
    ctx.rotate(d.angle + tilt);

    const traceShard = () => {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, shardR, fa0 - ov, fa1 + ov);
      ctx.closePath();
    };

    ctx.save();
    traceShard();
    ctx.clip();
    ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
    if (style.ocular) {
      ctx.fillStyle = style.coreDark;
      ctx.globalAlpha = alpha * 0.68;
      ctx.fillRect(-coreR, -coreR, coreR * 2, coreR * 0.58);
      ctx.fillRect(-coreR, coreR * 0.42, coreR * 2, coreR * 0.58);
    }
    ctx.restore();

    ctx.lineJoin = 'round';
    ctx.strokeStyle = style.coreDark;
    ctx.lineWidth = 2.0;
    ctx.globalAlpha = alpha * 0.88;
    traceShard();
    ctx.stroke();

    if (!style.charEdge || cU < 0.55) {
      ctx.strokeStyle = style.coreRim;
      ctx.lineWidth = 0.9;
      ctx.globalAlpha = alpha * (style.charEdge ? Math.max(0, 0.7 - cU * 1.2) : 0.65);
      ctx.beginPath();
      ctx.moveTo(Math.cos(fa0) * shardR, Math.sin(fa0) * shardR);
      ctx.lineTo(0, 0);
      ctx.lineTo(Math.cos(fa1) * shardR, Math.sin(fa1) * shardR);
      ctx.stroke();
    }

    ctx.restore();
  }
}

// Death disassembly: sectors of the painted body separate, spin, and dissolve
// with material-specific physics (crystal shatter, dissolving blob, sac burst,
// fluttering wing fragments) — fully frame-rate independent.
export function drawDeathParts(ctx, world) {
  if (!world.deaths) return;
  const dt = frameDt(world);
  const t = world.time || 0;
  for (let i = world.deaths.length - 1; i >= 0; i--) {
    const d = world.deaths[i];
    if (d.delay > 0) d.delay -= dt; else d.life -= dt;
    if (d.life <= 0) { world.deaths.splice(i, 1); continue; }
    if (d.boss) {
      if (d.role === 'core') stepAndDrawBossCore(ctx, d, dt, t);
      else stepAndDrawBossShell(ctx, d, dt, t);
      continue;
    }
    const kind = d.kind;
    const isCore = d.role === 'core';
    const isCrystal = kind === 'darter' || kind === 'brute' || kind === 'prism';
    const isBlob = kind === 'drifter' || kind === 'splitter';
    const isSac = kind === 'spitter' || kind === 'siphon';
    const isWing = kind === 'weaver' || kind === 'healer';

    const drag = isCore ? 4.8 : isSac ? 5.8 : isBlob ? 4.4 : isWing ? 3.2 : 3.8;
    const damp = Math.exp(-drag * dt);
    const holding = d.delay > 0;
    const moveDt = holding ? 0 : dt;
    d.x += d.vx * moveDt;
    d.y += d.vy * moveDt;
    if (!holding) {
      d.vx *= damp;
      d.vy *= damp;
      if (isWing && !isCore) {
        d.x += Math.sin(t * 9 + d.sector * 1.7) * 28 * dt;
        d.y += Math.cos(t * 7 + d.sector * 1.3) * 18 * dt;
      }
      d.angle += d.spin * (isCrystal ? 1.45 : isBlob ? 0.45 : 1.0) * dt;
    }

    const img = sprite(kind);
    if (!img) continue;
    const frac = Math.max(0, d.life / (d.maxLife || 0.95));
    const jitterX = holding ? Math.sin(t * 48 + (d.sector || 0) * 1.9) * (isCore ? 1.8 : 1.1) : 0;
    const jitterY = holding ? Math.cos(t * 54 + (d.sector || 0) * 2.3) * (isCore ? 1.8 : 1.1) : 0;
    ctx.save();
    ctx.translate(d.x + jitterX, d.y + jitterY);
    ctx.globalAlpha = holding ? 1 : Math.min(1, frac * (isBlob ? 1.25 : 1.6));
    ctx.rotate(d.angle);
    if (!holding) {
      if (isCore) {
        const shrink = 0.68 + frac * 0.36;
        ctx.scale(shrink, shrink);
      } else if (isWing) {
        const tumble = 0.35 + 0.65 * Math.abs(Math.cos(t * 11 + d.sector * 2.1));
        ctx.scale(1, tumble);
      } else if (isBlob) {
        const swell = 1 + (1 - frac) * 0.28;
        ctx.scale(swell, 1 / Math.sqrt(swell));
      } else if (isSac) {
        const pop = 0.72 + frac * 0.38;
        ctx.scale(pop, pop);
      }
    }
    const half = d.size;
    ctx.beginPath();
    if (isCore) {
      ctx.arc(0, 0, half * (d.coreRatio || 0.42), 0, TAU);
    } else {
      const overlap = (TAU / d.sectors) * 0.12;
      const a0 = (d.sector / d.sectors) * TAU - overlap;
      const a1 = ((d.sector + 1) / d.sectors) * TAU + overlap;
      if (isCrystal) {
        // Sharp angular shard clip for crystal enemies
        const midA = (a0 + a1) * 0.5;
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a0) * half * 0.92, Math.sin(a0) * half * 0.92);
        ctx.lineTo(Math.cos(midA) * half * 1.08, Math.sin(midA) * half * 1.08);
        ctx.lineTo(Math.cos(a1) * half * 0.92, Math.sin(a1) * half * 0.92);
      } else {
        ctx.arc(0, 0, half, a0, a1);
        ctx.lineTo(0, 0);
      }
    }
    ctx.closePath();
    ctx.clip();
    const ar = (img.naturalWidth || 1) / (img.naturalHeight || 1);
    const s = Math.sqrt(ar);
    const dw = half * 2 * s;
    const dh = (half * 2) / s;
    ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
    if (isCore && frac > 0.25) {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (isCrystal && frac > 0.35) {
      ctx.strokeStyle = kind === 'brute' ? 'rgba(254,215,170,0.65)' : 'rgba(255,228,230,0.75)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- hazards & boss telegraphs

function drawChevron(ctx, x, y, angle, size, width = 2.4) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const px = -sa;
  const py = ca;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - ca * size * 0.65 + px * size * 0.8, y - sa * size * 0.65 + py * size * 0.8);
  ctx.lineTo(x + ca * size * 0.55, y + sa * size * 0.55);
  ctx.lineTo(x - ca * size * 0.65 - px * size * 0.8, y - sa * size * 0.65 - py * size * 0.8);
  ctx.stroke();
}

function drawWeakReticle(ctx, x, y, r, t, color = '#fcd34d') {
  ctx.save();
  ctx.translate(x, y);
  const pulse = 1 + Math.sin(t * 11) * 0.08;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    const d = r * pulse;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(d + 10, -8);
    ctx.lineTo(d, 0);
    ctx.lineTo(d + 10, 8);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawBossVariantOverlay(ctx, world, boss) {
  const kind = boss.bossKind;
  if (!kind) return;
  const t = world.time || 0;
  const r = boss.radius;

  ctx.save();
  ctx.translate(boss.x, boss.y);

  if (kind === 'void-eye') {
    // Tactical shield hex barrier & exposed reticle (eye/pupil/lid are driven by the Void Eye rig).
    if (boss.action === 'shield') {
      ctx.save();
      ctx.rotate(t * 1.4);
      ctx.strokeStyle = '#a5f3fc';
      ctx.lineWidth = 3.2;
      const sides = 6;
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * TAU + 0.08;
        const a1 = ((i + 1) / sides) * TAU - 0.08;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a0) * (r + 14), Math.sin(a0) * (r + 14));
        ctx.lineTo(Math.cos(a1) * (r + 14), Math.sin(a1) * (r + 14));
        ctx.stroke();
      }
      ctx.restore();
    } else if (boss.action === 'exposed') {
      drawWeakReticle(ctx, 0, 0, r + 14, t, '#67e8f9');
    }
  } else if (kind === 'magma-beast') {
    // Tactical heat gauge arc & overheat weak-window reticle (armor plates & molten glow live in rig).
    const heatFrac = Math.max(0, Math.min(1, (boss.heat || 0) / 100));
    if (heatFrac > 0.05) {
      ctx.strokeStyle = boss.action === 'overheat' ? '#fef08a' : '#fcd34d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 12, -Math.PI / 2, -Math.PI / 2 + heatFrac * TAU);
      ctx.stroke();
    }
    if (boss.action === 'overheat') {
      drawWeakReticle(ctx, 0, 0, r + 16, t, '#fde047');
    }
  } else if (kind === 'abyss-mother') {
    // Subtle bioluminescent orbital tide ring & recovery window indicator.
    ringSegments(ctx, r + 10, 4, 0.38, -t * 0.85, 2.0, '#99f6e4', 0.65);
    if (boss.action === 'recover') {
      drawWeakReticle(ctx, 0, 0, r + 15, t, '#5eead4');
    }
  } else if (kind === 'final-bloom') {
    // Phase sigil diamonds (1..3) above the crown.
    const phase = boss.phase || 1;
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i - 1) * 0.45;
      const sx = Math.cos(a) * (r + 16);
      const sy = Math.sin(a) * (r + 16);
      ctx.fillStyle = i < phase ? '#fde047' : 'rgba(255,255,255,0.18)';
      ctx.strokeStyle = '#fda4af';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 6);
      ctx.lineTo(sx + 5, sy);
      ctx.lineTo(sx, sy + 6);
      ctx.lineTo(sx - 5, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawHazards(ctx, world) {
  const hazards = world.hazards;
  if (!hazards || hazards.length === 0) return;
  const t = world.time || 0;

  for (const h of hazards) {
    const frac = Math.max(0, Math.min(1, h.timer / (h.maxTimer || 1)));
    const alpha = h.phase === 'fade' ? frac : h.phase === 'telegraph' ? 0.45 + 0.4 * (1 - frac) : 0.92;
    ctx.save();
    ctx.globalAlpha = alpha;

    if (h.kind === 'bloom-ring') {
      // Violet healing bloom ring: double ring + bold '+' cross + upward heal chevrons.
      ctx.translate(h.x, h.y);
      ctx.fillStyle = h.phase === 'active' ? 'rgba(139, 92, 246, 0.18)' : 'rgba(139, 92, 246, 0.08)';
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = '#c4b5fd';
      ctx.lineWidth = h.phase === 'active' ? 3 : 2;
      ctx.setLineDash([10, 7]);
      ctx.lineDashOffset = -t * 24;
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      if (h.phase === 'telegraph') {
        ctx.strokeStyle = '#e9d5ff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, h.r * 0.88, -Math.PI / 2, -Math.PI / 2 + (1 - frac) * TAU);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#86efac';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, h.r * 0.84, 0, TAU);
        ctx.stroke();
        // Rising heal chevrons
        for (let k = -1; k <= 1; k++) {
          const rise = ((t * 36 + (k + 1) * 18) % 52) - 26;
          drawChevron(ctx, k * 28, -rise, -Math.PI / 2, 8, 2.2);
        }
      }
      // '+' cross symbol at center (readable without color)
      ctx.strokeStyle = h.phase === 'active' ? '#bbf7d0' : '#e9d5ff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-12, 0); ctx.lineTo(12, 0);
      ctx.moveTo(0, -12); ctx.lineTo(0, 12);
      ctx.stroke();
    } else if (h.kind === 'current-stream') {
      // Teal current stream: capsule channel + marching directional chevrons along angle.
      ctx.translate(h.x, h.y);
      ctx.rotate(h.angle || 0);
      const halfL = h.r;
      const halfW = (h.width || 88) * 0.5;
      ctx.fillStyle = h.phase === 'active' ? 'rgba(45, 212, 191, 0.16)' : 'rgba(45, 212, 191, 0.07)';
      ctx.beginPath();
      ctx.roundRect(-halfL, -halfW, halfL * 2, halfW * 2, halfW * 0.6);
      ctx.fill();

      ctx.strokeStyle = h.phase === 'active' ? '#5eead4' : 'rgba(153,246,228,0.75)';
      ctx.lineWidth = h.phase === 'active' ? 2.4 : 1.8;
      ctx.setLineDash([12, 10]);
      ctx.lineDashOffset = -t * (h.phase === 'active' ? 90 : 30);
      ctx.stroke();
      ctx.setLineDash([]);

      // Marching flow arrows showing exact push direction
      ctx.strokeStyle = h.phase === 'active' ? '#ccfbf1' : '#99f6e4';
      const step = 62;
      const speed = h.phase === 'active' ? 120 : 42;
      const shift = (t * speed) % step;
      for (let x = -halfL + 26 + shift; x < halfL - 18; x += step) {
        drawChevron(ctx, x, 0, 0, 13, h.phase === 'active' ? 3 : 2);
      }
    } else if (h.kind === 'eruption-crack' || h.kind === 'lava-pool') {
      // Amber eruption crack / Magma lava pool: jagged fissures + countdown ring + '!' badge.
      ctx.translate(h.x, h.y);
      const isActive = h.phase === 'active';
      ctx.fillStyle = isActive ? 'rgba(245, 158, 11, 0.30)' : 'rgba(245, 158, 11, 0.10)';
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, TAU);
      ctx.fill();

      // Jagged perimeter ring with crisp 2px white outline (reads over crimson biome)
      if (!isActive) ctx.setLineDash([9, 7]);
      ctx.beginPath();
      const segs = 16;
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * TAU;
        const jag = isActive ? (s % 2 === 0 ? 1.05 : 0.92) : 1;
        const px = Math.cos(a) * h.r * jag;
        const py = Math.sin(a) * h.r * jag;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = (isActive ? 3.2 : 2) + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = isActive ? '#fb923c' : '#fcd34d';
      ctx.lineWidth = isActive ? 3.2 : 2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Radiating fissure cracks (shape identity)
      ctx.strokeStyle = isActive ? '#fef08a' : '#f59e0b';
      ctx.lineWidth = isActive ? 2.6 : 1.8;
      const baseA = h.angle || 0.4;
      for (let c = 0; c < 5; c++) {
        const a = baseA + (c / 5) * TAU;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a + 0.16) * h.r * 0.45, Math.sin(a + 0.16) * h.r * 0.45);
        ctx.lineTo(Math.cos(a - 0.12) * h.r * 0.78, Math.sin(a - 0.12) * h.r * 0.78);
        ctx.stroke();
      }

      if (h.phase === 'telegraph') {
        // Shrinking countdown ring + exclamation badge
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(8, h.r * frac), 0, TAU);
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(-2, -12, 4, 13);
        ctx.fillRect(-2, 5, 4, 4);
      }
    } else if (h.kind === 'gravity-pulse') {
      // Crimson gravity well: dashed pull circle + inward marching chevrons + spiked core.
      ctx.translate(h.x, h.y);
      const isActive = h.phase === 'active';
      ctx.fillStyle = isActive ? 'rgba(251, 113, 133, 0.15)' : 'rgba(251, 113, 133, 0.06)';
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, TAU);
      ctx.fill();

      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = t * 32;
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, TAU);
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = (isActive ? 2.4 : 1.8) + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = isActive ? 2.4 : 1.8;
      ctx.stroke();
      ctx.setLineDash([]);

      // Inward-pointing chevrons around 6 radial spokes
      ctx.strokeStyle = isActive ? '#ffe4e6' : '#fda4af';
      const spokes = 6;
      const pullShift = ((t * (isActive ? 95 : 40)) % (h.r * 0.55));
      for (let s = 0; s < spokes; s++) {
        const a = (s / spokes) * TAU + t * 0.25;
        const d = h.r * 0.88 - pullShift;
        if (d > h.r * 0.28) {
          drawChevron(ctx, Math.cos(a) * d, Math.sin(a) * d, a + Math.PI, 9, isActive ? 2.6 : 1.8);
        }
      }

      // Inner spiked singularity core (exact contact danger zone)
      const coreR = h.r * 0.24;
      ctx.fillStyle = isActive ? 'rgba(136, 19, 55, 0.78)' : 'rgba(136, 19, 55, 0.35)';
      ctx.strokeStyle = '#fda4af';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU - t * 2.2;
        const rr = k % 2 === 0 ? coreR * 1.15 : coreR * 0.78;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (h.kind === 'boss-rift') {
      // Final Bloom rift portal: double diamond frame + outward spawn arrows.
      ctx.translate(h.x, h.y);
      const isActive = h.phase === 'active';
      ctx.save();
      ctx.rotate(t * (isActive ? 1.8 : 0.7));
      ctx.fillStyle = isActive ? 'rgba(190, 24, 93, 0.28)' : 'rgba(190, 24, 93, 0.12)';
      ctx.beginPath();
      ctx.moveTo(0, -h.r); ctx.lineTo(h.r * 0.78, 0);
      ctx.lineTo(0, h.r); ctx.lineTo(-h.r * 0.78, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = 2.6 + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = isActive ? '#fda4af' : '#f472b6';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = '#ffe4e6';
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU;
        drawChevron(ctx, Math.cos(a) * (h.r + 10), Math.sin(a) * (h.r + 10), a, 7, 2);
      }
    } else if (h.kind === 'root-snare') {
      // Rooter path-blocking bramble snare: telegraphed circle then tangled root ring.
      const isActive = h.phase === 'active';
      ctx.translate(h.x, h.y);
      ctx.fillStyle = isActive ? 'rgba(77, 124, 15, 0.32)' : 'rgba(132, 204, 22, 0.14)';
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, TAU);
      ctx.fill();
      if (!isActive) ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, TAU);
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = (isActive ? 2.6 : 1.8) + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = isActive ? '#a3e635' : 'rgba(190, 242, 100, 0.85)';
      ctx.lineWidth = isActive ? 2.6 : 1.8;
      ctx.stroke();
      ctx.setLineDash([]);
      if (isActive) {
        ctx.strokeStyle = '#65a30d';
        ctx.lineWidth = 2.2;
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * TAU + Math.sin(t * 2 + k) * 0.12;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * h.r * 0.2, Math.sin(a) * h.r * 0.2);
          ctx.quadraticCurveTo(Math.cos(a + 0.4) * h.r * 0.65, Math.sin(a + 0.4) * h.r * 0.65, Math.cos(a) * h.r, Math.sin(a) * h.r);
          ctx.stroke();
        }
      }
    } else if (h.kind === 'abyss-wave') {
      // Abyss Mother expanding fluid push wave: double ring + outward push chevrons.
      ctx.translate(h.x, h.y);
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(204,251,241,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(10, h.r - 12), 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        drawChevron(ctx, Math.cos(a) * (h.r + 6), Math.sin(a) * (h.r + 6), a, 9, 2.4);
      }
    }

    ctx.restore();
  }
}

export function drawBossTelegraphs(ctx, world) {
  const boss = world.boss;
  if (!boss || boss.hp <= 0) return;
  const t = world.time || 0;

  ctx.save();

  // Entrance telegraph for all bosses: contracting arrival ring + inward landing chevrons.
  if (boss.entranceTimer > 0) {
    const frac = Math.max(0, Math.min(1, boss.entranceTimer / (boss.entranceMax || 1.25)));
    const ringR = boss.radius * (1.2 + frac * 1.8);
    ctx.strokeStyle = 'rgba(240, 171, 252, 0.9)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(boss.x, boss.y, ringR, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      drawChevron(ctx, boss.x + Math.cos(a) * (ringR + 10), boss.y + Math.sin(a) * (ringR + 10), a + Math.PI, 12, 3);
    }
    ctx.restore();
    return;
  }

  const d = boss.actionData;

  // 1. Charge corridor telegraph (Magma Beast: matches actual charge travel distance).
  if ((boss.action === 'charge-telegraph' || boss.telegraph > 0) && boss.action !== 'pupil-lock') {
    const a = boss.chargeAngle;
    const chargeSpeed = (boss.speed || 44) * (boss.phase === 1 ? 5.0 : 5.6);
    const len = boss.bossKind === 'magma-beast' ? Math.round(chargeSpeed * 0.72) : 240;
    const half = boss.radius * 0.95;
    const px = -Math.sin(a), py = Math.cos(a);
    const ex = boss.x + Math.cos(a) * len, ey = boss.y + Math.sin(a) * len;
    ctx.fillStyle = 'rgba(251, 146, 60, 0.18)';
    ctx.beginPath();
    ctx.moveTo(boss.x + px * half, boss.y + py * half);
    ctx.lineTo(ex + px * half, ey + py * half);
    ctx.lineTo(ex - px * half, ey - py * half);
    ctx.lineTo(boss.x - px * half, boss.y - py * half);
    ctx.closePath();
    ctx.fill();
    ctx.setLineDash([14, 10]);
    ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
    ctx.lineWidth = 2.6 + DANGER_TELEGRAPH_OUTLINE.width * 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(254, 215, 170, 0.95)';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      const dist = 54 + i * 64 + ((t * 240) % 64);
      if (dist < len - 12) {
        drawChevron(ctx, boss.x + Math.cos(a) * dist, boss.y + Math.sin(a) * dist, a, 16, 3.5);
      }
    }
    ctx.beginPath();
    ctx.arc(ex, ey, half, 0, TAU);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // 2. Void Eye: pupil-lock beam, tentacle sweep sector, shield / exposed reticle.
  if (boss.action === 'pupil-lock' && d) {
    const a = d.angle;
    const len = 640;
    const ex = boss.x + Math.cos(a) * len;
    const ey = boss.y + Math.sin(a) * len;
    if (!d.locked) ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.moveTo(boss.x, boss.y);
    ctx.lineTo(ex, ey);
    if (!d.locked) {
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = 2.2 + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
    }
    ctx.strokeStyle = d.locked ? '#ffffff' : 'rgba(244, 114, 182, 0.92)';
    ctx.lineWidth = d.locked ? 4 : 2.2;
    ctx.stroke();
    ctx.setLineDash([]);
    // Fan boundary hint lines
    ctx.strokeStyle = 'rgba(196, 181, 253, 0.5)';
    ctx.lineWidth = 1.6;
    for (const side of [-0.48, 0.48]) {
      ctx.beginPath();
      ctx.moveTo(boss.x, boss.y);
      ctx.lineTo(boss.x + Math.cos(a + side) * 260, boss.y + Math.sin(a + side) * 260);
      ctx.stroke();
    }
    ctx.strokeStyle = d.locked ? '#fde047' : '#f5f3ff';
    for (let i = 0; i < 4; i++) {
      const dist = 76 + i * 110 + ((t * 200) % 110);
      drawChevron(ctx, boss.x + Math.cos(a) * dist, boss.y + Math.sin(a) * dist, a, 11, 2.5);
    }
  } else if ((boss.action === 'tentacle-sweep-warn' || boss.action === 'tentacle-sweep') && d) {
    const minA = Math.min(d.startAngle, d.endAngle);
    const maxA = Math.max(d.startAngle, d.endAngle);
    ctx.fillStyle = boss.action === 'tentacle-sweep' ? 'rgba(232, 121, 249, 0.22)' : 'rgba(232, 121, 249, 0.12)';
    ctx.beginPath();
    ctx.moveTo(boss.x, boss.y);
    ctx.arc(boss.x, boss.y, d.radius, minA, maxA);
    ctx.closePath();
    ctx.fill();
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
    ctx.lineWidth = 2.4 + DANGER_TELEGRAPH_OUTLINE.width * 2;
    ctx.stroke();
    ctx.strokeStyle = '#f5d0fe';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.setLineDash([]);

    // Curved direction chevrons showing sweep direction
    ctx.strokeStyle = '#ffffff';
    const midR = d.radius * 0.72;
    for (let k = 0; k < 3; k++) {
      const u = 0.2 + k * 0.3;
      const aa = d.startAngle + (d.endAngle - d.startAngle) * u;
      const tang = aa + (d.dir >= 0 ? Math.PI / 2 : -Math.PI / 2);
      drawChevron(ctx, boss.x + Math.cos(aa) * midR, boss.y + Math.sin(aa) * midR, tang, 11, 2.6);
    }

    if (boss.action === 'tentacle-sweep') {
      // Active sweeping tentacle lance
      const tipX = boss.x + Math.cos(d.curAngle) * d.radius;
      const tipY = boss.y + Math.sin(d.curAngle) * d.radius;
      ctx.strokeStyle = '#f0abfc';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(boss.x, boss.y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
  } else if (boss.action === 'exposed' || boss.action === 'overheat' || boss.action === 'bloom-breath') {
    drawWeakReticle(ctx, boss.x, boss.y, boss.radius + 14, t, boss.action === 'overheat' ? '#fcd34d' : '#67e8f9');
  }

  // 3. Magma Beast: lava lob trajectories (with 2px white outline over crimson).
  if (boss.action === 'lava-lob' && d && d.spots) {
    ctx.setLineDash([8, 6]);
    for (const s of d.spots) {
      ctx.beginPath();
      ctx.moveTo(boss.x, boss.y);
      ctx.lineTo(s.x, s.y);
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = 2 + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.92)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s.x, s.y, 18, 0, TAU);
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = 2 + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.92)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  // 4. Abyss Mother: summon circles, push-wave preview, closing tentacle ring with safe gap arrows.
  if (boss.action === 'summon' && d && d.points) {
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 6]);
    for (const pt of d.points) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 24, 0, TAU);
      ctx.stroke();
      const a = Math.atan2(pt.y - boss.y, pt.x - boss.x);
      drawChevron(ctx, pt.x - Math.cos(a) * 30, pt.y - Math.sin(a) * 30, a, 8, 2.2);
    }
    ctx.setLineDash([]);
  } else if (boss.action === 'push-wave') {
    const waveR = boss.radius + 20 + ((t * 140) % 90);
    ctx.strokeStyle = '#99f6e4';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(boss.x, boss.y, waveR, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffffff';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      drawChevron(ctx, boss.x + Math.cos(a) * (boss.radius + 26), boss.y + Math.sin(a) * (boss.radius + 26), a, 9, 2.4);
    }
  } else if ((boss.action === 'tentacle-ring-warn' || boss.action === 'tentacle-ring') && d) {
    const isActive = boss.action === 'tentacle-ring';
    const startDanger = d.gapAngle + d.gapHalf;
    const endDanger = d.gapAngle + TAU - d.gapHalf;
    // Danger arc (thick solid wall with teeth when active, dashed when warning, 2px white outline)
    if (!isActive) ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(d.cx, d.cy, d.r, startDanger, endDanger);
    ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
    ctx.lineWidth = (isActive ? 10 : 4) + DANGER_TELEGRAPH_OUTLINE.width * 2;
    ctx.stroke();
    ctx.strokeStyle = isActive ? '#fb7185' : 'rgba(251, 113, 133, 0.92)';
    ctx.lineWidth = isActive ? 10 : 4;
    ctx.stroke();
    ctx.setLineDash([]);

    // Inward spikes along danger arc to emphasize closing danger
    ctx.strokeStyle = '#ffe4e6';
    const dangerSpan = endDanger - startDanger;
    const teeth = 10;
    for (let k = 1; k < teeth; k++) {
      const a = startDanger + (k / teeth) * dangerSpan;
      drawChevron(ctx, d.cx + Math.cos(a) * (d.r - 4), d.cy + Math.sin(a) * (d.r - 4), a + Math.PI, 8, 2.2);
    }

    // Safe exit gap: clearly marked open arc + outward escape arrows!
    ctx.strokeStyle = '#6ee7b7';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(d.cx, d.cy, d.r, d.gapAngle - d.gapHalf, d.gapAngle + d.gapHalf);
    ctx.stroke();
    for (const offset of [-0.18, 0.18]) {
      const a = d.gapAngle + offset;
      const rArrow = d.r + 6 + ((t * 50) % 24);
      drawChevron(ctx, d.cx + Math.cos(a) * rArrow, d.cy + Math.sin(a) * rArrow, a, 11, 3);
    }
  }

  // 5. Final Bloom: rotating petal vectors, gravity pull arrows, rift cast targets.
  if ((boss.action === 'petal-warn' || boss.action === 'petal-barrage') && d) {
    const armLen = boss.action === 'petal-warn' ? 140 : 105;
    for (let i = 0; i < d.arms; i++) {
      const a = d.spinAngle + (i / d.arms) * TAU;
      ctx.beginPath();
      ctx.moveTo(boss.x + Math.cos(a) * boss.radius, boss.y + Math.sin(a) * boss.radius);
      ctx.lineTo(boss.x + Math.cos(a) * (boss.radius + armLen), boss.y + Math.sin(a) * (boss.radius + armLen));
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = 2.2 + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = boss.action === 'petal-barrage' ? 'rgba(253, 164, 175, 0.95)' : '#fda4af';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      drawChevron(ctx, boss.x + Math.cos(a) * (boss.radius + armLen * 0.72),
        boss.y + Math.sin(a) * (boss.radius + armLen * 0.72), a, 9, 2.4);
    }
  } else if ((boss.action === 'gravity-warn' || boss.action === 'gravity-pull') && d) {
    const isActive = boss.action === 'gravity-pull';
    ctx.setLineDash([12, 8]);
    ctx.lineDashOffset = t * 48;
    ctx.beginPath();
    ctx.arc(boss.x, boss.y, d.radius, 0, TAU);
    ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
    ctx.lineWidth = (isActive ? 3 : 2.2) + DANGER_TELEGRAPH_OUTLINE.width * 2;
    ctx.stroke();
    ctx.strokeStyle = isActive ? '#fb7185' : 'rgba(253, 164, 175, 0.92)';
    ctx.lineWidth = isActive ? 3 : 2.2;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#ffe4e6';
    const shift = (t * (isActive ? 150 : 75)) % 90;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      for (let ring = 0; ring < 2; ring++) {
        const dist = d.radius - 24 - ring * 90 - shift;
        if (dist > boss.radius + 24) {
          drawChevron(ctx, boss.x + Math.cos(a) * dist, boss.y + Math.sin(a) * dist, a + Math.PI, 11, isActive ? 3 : 2.2);
        }
      }
    }
  } else if (boss.action === 'rift-cast' && d && d.spots) {
    ctx.setLineDash([8, 6]);
    for (const s of d.spots) {
      ctx.beginPath();
      ctx.moveTo(boss.x, boss.y);
      ctx.lineTo(s.x, s.y);
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = 2.2 + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s.x, s.y - 24); ctx.lineTo(s.x + 18, s.y);
      ctx.lineTo(s.x, s.y + 24); ctx.lineTo(s.x - 18, s.y);
      ctx.closePath();
      ctx.strokeStyle = DANGER_TELEGRAPH_OUTLINE.color;
      ctx.lineWidth = 2.2 + DANGER_TELEGRAPH_OUTLINE.width * 2;
      ctx.stroke();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  ctx.restore();
}
