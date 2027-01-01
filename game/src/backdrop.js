// Layered procedural backdrop and foreground renderer for Voidbloom.
//
// Layers (back to front):
//   1. Far background (cached): deep abyss gradient, domain-warped procedural
//      nebula, deep-space starfield with cross-flare hero stars, colossal
//      celestial body silhouette with planetary rings. Plus a half-res cached
//      drifting nebula wisp overlay.
//   2. Midground (dynamic, restrained): slowly rotating arcane-geometric rings
//      and floating ruin shards, pulsing spatial rifts, ultra-faint gliding
//      void creature silhouettes.
//   3. Combat ground (static texture cached + dynamic energy boundary): subtle
//      telemetry grid & concentric rings, central bloom mandala, biomechanical
//      energy veins, chamfered corner pylons and flowing energy border.
//   4. Foreground (drawForeground): very sparse defocused dust motes and
//      petals with low opacity and center-zone attenuation.
//
// All static layers are pre-rendered into offscreen canvases keyed by
// dimensions + biome + quality tier so per-frame cost stays minimal.

import { Random } from './random.js?v=20270101c';
import { backgroundImage } from './painted.js?v=20270101c';

const QUALITY_LEVELS = ['low', 'medium', 'high'];
let currentQuality = 'high';
let qualityLocked = false;

// Optional canvas factory override for headless unit tests.
let canvasFactory = null;

// Caches keyed by size/biome/quality.
let staticCache = { key: '', canvas: null, meta: null };
let nebulaCache = { key: '', canvas: null };
let fgSpriteCache = { key: '', petal: null, dust: null };
let ambientSpriteCache = { key: '', asteroids: [], wisps: [], rift: null };
let pendingIdleBuild = { key: '', handle: null };

let buildStats = {
  syncBuildsInGame: 0,
  degradedFrames: 0,
  idleBuilds: 0,
  syncBuildsMenu: 0,
};

export function backdropBuildPolicy({ state = 'title', cacheHit = false, shot = false } = {}) {
  if (cacheHit) return 'hit';
  if (shot) return 'build-sync';
  return 'degrade-schedule';
}

export function getBackdropBuildStats() {
  return { ...buildStats };
}

export function resetBackdropBuildStats() {
  buildStats = {
    syncBuildsInGame: 0,
    degradedFrames: 0,
    idleBuilds: 0,
    syncBuildsMenu: 0,
  };
}

export function setQuality(level, { lock = false } = {}) {
  if (!QUALITY_LEVELS.includes(level)) return false;
  currentQuality = level;
  if (lock) qualityLocked = true;
  return true;
}

export function getQuality() {
  return currentQuality;
}

export function isQualityLocked() {
  return qualityLocked;
}

export function setCanvasFactory(fn) {
  canvasFactory = typeof fn === 'function' ? fn : null;
}

export function clearBackdropCache() {
  if (pendingIdleBuild.handle) {
    pendingIdleBuild.handle.cancel();
    pendingIdleBuild = { key: '', handle: null };
  }
  staticCache = { key: '', canvas: null, meta: null };
  paintingCache.clear();
  nebulaCache = { key: '', canvas: null };
  fgSpriteCache = { key: '', petal: null, dust: null };
  ambientSpriteCache = { key: '', asteroids: [], wisps: [], rift: null };
}

export function getBackdropCacheInfo() {
  return {
    staticKey: staticCache.key,
    nebulaKey: nebulaCache.key,
    fgKey: fgSpriteCache.key,
    ambientKey: ambientSpriteCache.key,
    quality: currentQuality,
  };
}

function resolveQuality(world) {
  if (world && QUALITY_LEVELS.includes(world.quality)) return world.quality;
  return currentQuality;
}

function createOffscreenCanvas(width, height) {
  if (canvasFactory) return canvasFactory(width, height);
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Color & Palette Derivation (adapts to any biome with { sky, glow, petal })
// ---------------------------------------------------------------------------

// Per-biome backdrop grading so player/boss cores win value contrast and
// azure never over-saturates the arena. Crimson and garden pass unchanged.
export const BACKDROP_BIOME_GRADE = Object.freeze({
  'bg-violet': Object.freeze({ valueMul: 0.70, satMax: 1 }),
  'bg-azure': Object.freeze({ valueMul: 1, satMax: 0.58 }),
});

/** Pure RGB grading for a biome backdrop pixel or palette color. */
export function gradeBackdropRgb(bgKey, r, g, b) {
  const grade = BACKDROP_BIOME_GRADE[bgKey];
  if (!grade) return [r, g, b];
  let rr = r;
  let gg = g;
  let bb = b;
  if (grade.satMax < 1) {
    const max = Math.max(rr, gg, bb);
    const min = Math.min(rr, gg, bb);
    if (max > 0) {
      const sat = (max - min) / max;
      if (sat > grade.satMax) {
        const lum = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
        const denom = (max - min) - grade.satMax * (max - lum);
        const k = denom > 1e-6 ? Math.max(0, Math.min(1, (grade.satMax * lum) / denom)) : 0;
        rr = lum + (rr - lum) * k;
        gg = lum + (gg - lum) * k;
        bb = lum + (bb - lum) * k;
      }
    }
  }
  if (grade.valueMul !== 1) {
    rr *= grade.valueMul;
    gg *= grade.valueMul;
    bb *= grade.valueMul;
  }
  return [
    Math.max(0, Math.min(255, Math.round(rr))),
    Math.max(0, Math.min(255, Math.round(gg))),
    Math.max(0, Math.min(255, Math.round(bb))),
  ];
}

function gradeCanvasBackdrop(ctx, width, height, bgKey) {
  const grade = BACKDROP_BIOME_GRADE[bgKey];
  if (!grade) return;
  if (grade.satMax < 1 && typeof ctx.getImageData === 'function' && typeof ctx.putImageData === 'function') {
    try {
      const img = ctx.getImageData(0, 0, width, height);
      const data = img.data;
      const satMax = grade.satMax;
      const valMul = grade.valueMul;
      for (let i = 0; i < data.length; i += 4) {
        let rr = data[i];
        let gg = data[i + 1];
        let bb = data[i + 2];
        const max = rr > gg ? (rr > bb ? rr : bb) : (gg > bb ? gg : bb);
        if (max > 0) {
          const min = rr < gg ? (rr < bb ? rr : bb) : (gg < bb ? gg : bb);
          const span = max - min;
          if (span > satMax * max) {
            const lum = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
            const denom = span - satMax * (max - lum);
            const k = denom > 1e-6 ? Math.max(0, Math.min(1, (satMax * lum) / denom)) : 0;
            rr = lum + (rr - lum) * k;
            gg = lum + (gg - lum) * k;
            bb = lum + (bb - lum) * k;
          }
        }
        if (valMul !== 1) {
          rr *= valMul;
          gg *= valMul;
          bb *= valMul;
        }
        data[i] = rr < 0 ? 0 : rr > 255 ? 255 : (rr + 0.5) | 0;
        data[i + 1] = gg < 0 ? 0 : gg > 255 ? 255 : (gg + 0.5) | 0;
        data[i + 2] = bb < 0 ? 0 : bb > 255 ? 255 : (bb + 0.5) | 0;
      }
      ctx.putImageData(img, 0, 0);
      return;
    } catch {
      // Fall through to non-pixel darkening when canvas is tainted or mocked.
    }
  }
  if (grade.valueMul < 1) {
    ctx.fillStyle = `rgba(0,0,0,${(1 - grade.valueMul).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
}

function parseHex(hex, fallback = [18, 10, 36]) {
  if (typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return fallback;
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  const hn = ((h % 1) + 1) % 1;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t) => {
    let tn = ((t % 1) + 1) % 1;
    if (tn < 1 / 6) return p + (q - p) * 6 * tn;
    if (tn < 1 / 2) return q;
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(hn + 1 / 3) * 255),
    Math.round(hue2rgb(hn) * 255),
    Math.round(hue2rgb(hn - 1 / 3) * 255),
  ];
}

function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgba(rgb, alpha) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(4)})`;
}

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function buildPalette(biome) {
  const bgKey = biome?.bg || '';
  const sky = gradeBackdropRgb(bgKey, ...parseHex(biome?.sky, [18, 10, 36]));
  const glow = gradeBackdropRgb(bgKey, ...parseHex(biome?.glow, [139, 92, 246]));
  const petal = biome?.petal ? parseHex(biome.petal, glow) : mixRgb(glow, [255, 255, 255], 0.45);

  const [gh, gs, gl] = rgbToHsl(glow[0], glow[1], glow[2]);
  // Companion hue shifted ~34deg for subtle cosmic depth without clashing.
  const nebulaB = gradeBackdropRgb(bgKey, ...hslToRgb(gh + 0.095, Math.min(0.75, gs * 0.85), Math.min(0.5, gl * 0.85)));
  const nebulaC = gradeBackdropRgb(bgKey, ...hslToRgb(gh - 0.08, Math.min(0.65, gs * 0.72), Math.min(0.45, gl * 0.72)));

  const abyss = [
    Math.max(2, Math.round(sky[0] * 0.42)),
    Math.max(2, Math.round(sky[1] * 0.42)),
    Math.max(4, Math.round(sky[2] * 0.45)),
  ];
  const skyMid = mixRgb(sky, abyss, 0.28);
  const skyLift = mixRgb(sky, glow, 0.13);
  const monolith = mixRgb(abyss, [2, 2, 6], 0.55);

  return {
    sky,
    skyMid,
    skyLift,
    abyss,
    glow,
    petal,
    nebulaA: glow,
    nebulaB,
    nebulaC,
    monolith,
    seed: hashString(`${biome?.name || 'void'}|${biome?.sky || ''}|${biome?.glow || ''}`),
  };
}

function biomeCacheKey(biome) {
  return `${biome?.name || ''}|${biome?.sky || ''}|${biome?.glow || ''}|${biome?.petal || ''}`;
}

// ---------------------------------------------------------------------------
// Deterministic 2D Value Noise & Domain-Warped fBm (for procedural nebula)
// ---------------------------------------------------------------------------

function makeNoise2D(seed) {
  const perm = new Uint8Array(512);
  const r = new Random(seed || 1);
  const base = new Uint8Array(256);
  for (let i = 0; i < 256; i++) base[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1));
    const tmp = base[i];
    base[i] = base[j];
    base[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255];

  function hash(ix, iy) {
    return perm[(perm[ix & 255] + (iy & 255)) & 255] / 255;
  }

  function value(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  function fbm(x, y, octaves = 3) {
    let sum = 0;
    let amp = 0.55;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += value(x * freq, y * freq) * amp;
      norm += amp;
      freq *= 2.04;
      amp *= 0.48;
    }
    return sum / norm;
  }

  return { value, fbm };
}

function renderNebulaField(width, height, palette, seedOffset, edgeFade) {
  const nw = Math.max(48, Math.min(104, Math.round(width / 13)));
  const nh = Math.max(32, Math.min(60, Math.round(height / 13)));
  const canvas = createOffscreenCanvas(nw, nh);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.createImageData !== 'function') return canvas;

  const { value, fbm } = makeNoise2D((palette.seed ^ seedOffset) >>> 0);
  const img = ctx.createImageData(nw, nh);
  const data = img.data;
  const [ar, ag, ab] = palette.nebulaA;
  const [br, bg, bb] = palette.nebulaB;
  const [cr, cg, cb] = palette.nebulaC;

  for (let y = 0; y < nh; y++) {
    const ny = y / nh;
    for (let x = 0; x < nw; x++) {
      const nx = x / nw;
      // Domain warping for fluid, cosmic gas filaments.
      const wx = value(nx * 2.6 + 1.3, ny * 2.6 + 0.7);
      const wy = value(nx * 2.6 + 5.2, ny * 2.6 + 3.1);
      const n1 = fbm(nx * 3.1 + wx * 1.35, ny * 3.1 + wy * 1.35, 3);
      const n2 = fbm(nx * 2.0 - wy * 1.1 + 7.1, ny * 2.0 + wx * 1.1 + 2.4, 2);

      // Shape contrast so dark void lanes remain between wisps.
      const density = Math.max(0, (n1 - 0.36) / 0.64);
      const wisp = density * density;
      const mixT = Math.min(1, Math.max(0, n2 * 1.25 - 0.15));

      let r = ar * (1 - mixT) + br * mixT;
      let g = ag * (1 - mixT) + bg * mixT;
      let b = ab * (1 - mixT) + bb * mixT;

      // Subtle third-tone tint along filament ridges.
      const ridge = Math.max(0, 1 - Math.abs(n1 - 0.58) * 6);
      r = r * (1 - ridge * 0.35) + cr * (ridge * 0.35);
      g = g * (1 - ridge * 0.35) + cg * (ridge * 0.35);
      b = b * (1 - ridge * 0.35) + cb * (ridge * 0.35);

      let alpha = wisp * (edgeFade ? 0.42 : 0.34);

      if (edgeFade) {
        const dx = (nx - 0.5) * 2;
        const dy = (ny - 0.5) * 2;
        const radial = Math.max(0, 1 - (dx * dx + dy * dy) * 0.85);
        alpha *= radial;
      }

      const idx = (y * nw + x) * 4;
      data[idx] = Math.min(255, Math.round(r));
      data[idx + 1] = Math.min(255, Math.round(g));
      data[idx + 2] = Math.min(255, Math.round(b));
      data[idx + 3] = Math.min(255, Math.round(alpha * 255));
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// ---------------------------------------------------------------------------
// Static Backdrop Layer Builder (Far Sky + Nebula + Stars + Planet + Ground)
// ---------------------------------------------------------------------------

function drawCrossStar(ctx, x, y, radius, rgb, alpha) {
  ctx.save();
  ctx.translate(x, y);
  // Soft core halo
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 1.15);
  halo.addColorStop(0, rgba(rgb, alpha * 0.65));
  halo.addColorStop(0.35, rgba(rgb, alpha * 0.18));
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Four-point tapered cross flare
  const spike = radius * 1.55;
  const waist = Math.max(0.7, radius * 0.12);
  ctx.fillStyle = rgba(rgb, alpha * 0.85);
  ctx.beginPath();
  ctx.moveTo(0, -spike);
  ctx.lineTo(waist, -waist);
  ctx.lineTo(spike, 0);
  ctx.lineTo(waist, waist);
  ctx.lineTo(0, spike);
  ctx.lineTo(-waist, waist);
  ctx.lineTo(-spike, 0);
  ctx.lineTo(-waist, -waist);
  ctx.closePath();
  ctx.fill();

  // Crisp bright pinpoint
  ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.85).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.9, radius * 0.14), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStarfield(ctx, width, height, palette, rng) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const minDim = Math.min(width, height);
  const twinkleStars = [];

  // Fine distant dust stars
  for (let i = 0; i < 165; i++) {
    const x = rng.range(10, width - 10);
    const y = rng.range(10, height - 10);
    const r = rng.range(0.55, 1.15);
    const a = rng.range(0.1, 0.3);
    const tint = rng.chance(0.35) ? palette.petal : [226, 232, 240];
    ctx.fillStyle = rgba(tint, a);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Medium stars
  for (let i = 0; i < 32; i++) {
    const x = rng.range(20, width - 20);
    const y = rng.range(20, height - 20);
    const r = rng.range(1.15, 1.85);
    const a = rng.range(0.24, 0.46);
    const tint = rng.chance(0.55) ? palette.petal : [241, 245, 249];
    ctx.fillStyle = rgba(tint, a * 0.28);
    ctx.beginPath();
    ctx.arc(x, y, r * 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgba(tint, a);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (twinkleStars.length < 10 && rng.chance(0.35)) {
      twinkleStars.push({ x, y, r: r * 1.4, phase: rng.angle(), speed: rng.range(1.1, 2.3) });
    }
  }

  // Hero cross-flare stars (biased away from the center combat hotspot)
  let placed = 0;
  let attempts = 0;
  while (placed < 7 && attempts < 40) {
    attempts++;
    const x = rng.range(36, width - 36);
    const y = rng.range(36, height - 36);
    if (Math.hypot(x - cx, y - cy) < minDim * 0.24) continue;
    const radius = rng.range(5.5, 9.5);
    const alpha = rng.range(0.32, 0.5);
    const tint = placed % 2 === 0 ? palette.petal : [224, 242, 254];
    drawCrossStar(ctx, x, y, radius, tint, alpha);
    twinkleStars.push({ x, y, r: radius * 0.75, phase: rng.angle(), speed: rng.range(0.9, 1.8), cross: true });
    placed++;
  }

  return twinkleStars;
}

function drawCelestialSilhouette(ctx, width, height, palette, rng) {
  const minDim = Math.min(width, height);
  // Choose a corner deterministically per biome so each biome feels distinct.
  const corner = palette.seed % 4;
  const radius = minDim * rng.range(0.42, 0.5);
  let px;
  let py;
  if (corner === 0) { px = width * 0.88; py = height * 0.14; }
  else if (corner === 1) { px = width * 0.11; py = height * 0.86; }
  else if (corner === 2) { px = width * 0.12; py = height * 0.15; }
  else { px = width * 0.89; py = height * 0.85; }

  const toCenterAngle = Math.atan2(height * 0.5 - py, width * 0.5 - px);
  const ringTilt = toCenterAngle + (corner % 2 === 0 ? 0.55 : -0.55);

  const drawRings = (frontHalf) => {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ringTilt);
    const startA = frontHalf ? 0 : Math.PI;
    const endA = frontHalf ? Math.PI : Math.PI * 2;
    const bands = [
      { rx: radius * 1.48, ry: radius * 0.27, lw: 3.5, a: 0.09, col: palette.glow },
      { rx: radius * 1.62, ry: radius * 0.30, lw: 1.4, a: 0.12, col: palette.petal },
      { rx: radius * 1.76, ry: radius * 0.33, lw: 5.0, a: 0.055, col: palette.nebulaB },
      { rx: radius * 1.92, ry: radius * 0.36, lw: 1.0, a: 0.08, col: palette.petal },
    ];
    for (const band of bands) {
      ctx.strokeStyle = rgba(band.col, frontHalf ? band.a : band.a * 0.55);
      ctx.lineWidth = band.lw;
      ctx.beginPath();
      ctx.ellipse(0, 0, band.rx, band.ry, 0, startA, endA);
      ctx.stroke();
    }
    ctx.restore();
  };

  // Back half of planetary rings
  drawRings(false);

  // Dark planetary silhouette (occludes stars behind it)
  ctx.save();
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.clip();

  const bodyGrad = ctx.createRadialGradient(
    px + Math.cos(toCenterAngle) * radius * 0.55,
    py + Math.sin(toCenterAngle) * radius * 0.55,
    radius * 0.12,
    px - Math.cos(toCenterAngle) * radius * 0.35,
    py - Math.sin(toCenterAngle) * radius * 0.35,
    radius * 1.25,
  );
  bodyGrad.addColorStop(0, rgba(mixRgb(palette.sky, palette.glow, 0.12), 0.92));
  bodyGrad.addColorStop(0.52, rgba(palette.abyss, 0.98));
  bodyGrad.addColorStop(1, 'rgba(2,1,5,0.99)');
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(px - radius - 2, py - radius - 2, radius * 2 + 4, radius * 2 + 4);

  // Faint tectonic / atmospheric crescent bands on the planet body
  ctx.strokeStyle = rgba(palette.glow, 0.045);
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(
      px - Math.cos(toCenterAngle) * radius * (0.28 + i * 0.14),
      py - Math.sin(toCenterAngle) * radius * (0.28 + i * 0.14),
      radius * (0.95 + i * 0.06),
      toCenterAngle - 0.9,
      toCenterAngle + 0.9,
    );
    ctx.stroke();
  }

  // Atmospheric rim crescent facing the arena center
  const rimGrad = ctx.createRadialGradient(
    px - Math.cos(toCenterAngle) * radius * 0.16,
    py - Math.sin(toCenterAngle) * radius * 0.16,
    radius * 0.82,
    px,
    py,
    radius,
  );
  rimGrad.addColorStop(0, 'rgba(0,0,0,0)');
  rimGrad.addColorStop(0.75, rgba(palette.glow, 0.07));
  rimGrad.addColorStop(0.95, rgba(palette.glow, 0.22));
  rimGrad.addColorStop(1, rgba(palette.petal, 0.34));
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp outer atmospheric limb arc
  ctx.save();
  ctx.strokeStyle = rgba(palette.petal, 0.22);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(px, py, radius, toCenterAngle - 1.1, toCenterAngle + 1.1);
  ctx.stroke();
  ctx.restore();

  // Front half of planetary rings
  drawRings(true);

  return { px, py, radius };
}

function drawGroundTexture(ctx, width, height, palette) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const minDim = Math.min(width, height);

  // 1. Ultra-fine tactical grid, soft-masked inside the arena
  ctx.save();
  const step = 64;
  ctx.strokeStyle = rgba(palette.glow, 0.032);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = cx % step; x < width - 20; x += step) {
    if (x < 20) continue;
    ctx.moveTo(Math.floor(x) + 0.5, 22);
    ctx.lineTo(Math.floor(x) + 0.5, height - 22);
  }
  for (let y = cy % step; y < height - 20; y += step) {
    if (y < 20) continue;
    ctx.moveTo(22, Math.floor(y) + 0.5);
    ctx.lineTo(width - 22, Math.floor(y) + 0.5);
  }
  ctx.stroke();

  // Subtle intersection crosses at every 2nd grid point
  ctx.strokeStyle = rgba(palette.petal, 0.055);
  ctx.beginPath();
  for (let x = cx % (step * 2); x < width - 30; x += step * 2) {
    if (x < 30) continue;
    for (let y = cy % (step * 2); y < height - 30; y += step * 2) {
      if (y < 30) continue;
      ctx.moveTo(x - 3, y);
      ctx.lineTo(x + 3, y);
      ctx.moveTo(x, y - 3);
      ctx.lineTo(x, y + 3);
    }
  }
  ctx.stroke();
  ctx.restore();

  // 2. Concentric telemetry circles & degree ticks
  ctx.save();
  ctx.translate(cx, cy);
  const ringRadii = [minDim * 0.165, minDim * 0.305, minDim * 0.44];
  for (let i = 0; i < ringRadii.length; i++) {
    const r = ringRadii[i];
    ctx.strokeStyle = rgba(palette.glow, i === 1 ? 0.065 : 0.048);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Calibration ticks around middle telemetry ring
  const tickR = ringRadii[1];
  ctx.strokeStyle = rgba(palette.petal, 0.075);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const major = i % 6 === 0;
    const len = major ? 9 : 4;
    ctx.moveTo(Math.cos(a) * (tickR - len * 0.5), Math.sin(a) * (tickR - len * 0.5));
    ctx.lineTo(Math.cos(a) * (tickR + len * 0.5), Math.sin(a) * (tickR + len * 0.5));
  }
  ctx.stroke();

  // 3. Central Voidbloom mandala emblem (8-fold sacred geometry + petals)
  const bloomR = minDim * 0.145;
  ctx.strokeStyle = rgba(palette.glow, 0.095);
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    // Outer pointed petal
    ctx.beginPath();
    ctx.moveTo(0, -bloomR * 0.24);
    ctx.bezierCurveTo(bloomR * 0.26, -bloomR * 0.45, bloomR * 0.24, -bloomR * 0.82, 0, -bloomR);
    ctx.bezierCurveTo(-bloomR * 0.24, -bloomR * 0.82, -bloomR * 0.26, -bloomR * 0.45, 0, -bloomR * 0.24);
    ctx.stroke();

    // Inner mid-vein line
    ctx.strokeStyle = rgba(palette.petal, 0.06);
    ctx.beginPath();
    ctx.moveTo(0, -bloomR * 0.3);
    ctx.lineTo(0, -bloomR * 0.88);
    ctx.stroke();
    ctx.restore();
  }

  // Offset secondary petals (rotated 22.5 deg)
  ctx.strokeStyle = rgba(palette.petal, 0.06);
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, -bloomR * 0.22);
    ctx.quadraticCurveTo(bloomR * 0.14, -bloomR * 0.52, 0, -bloomR * 0.72);
    ctx.quadraticCurveTo(-bloomR * 0.14, -bloomR * 0.52, 0, -bloomR * 0.22);
    ctx.stroke();
    ctx.restore();
  }

  // Inner core rings
  ctx.strokeStyle = rgba(palette.petal, 0.1);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, bloomR * 0.22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, bloomR * 0.08, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 4. Biomechanical energy veins radiating toward the four corners
  ctx.save();
  const corners = [
    [36, 36],
    [width - 36, 36],
    [width - 36, height - 36],
    [36, height - 36],
  ];
  for (let i = 0; i < corners.length; i++) {
    const [tx, ty] = corners[i];
    const angle = Math.atan2(ty - cy, tx - cx);
    const sx = cx + Math.cos(angle) * (bloomR * 1.05);
    const sy = cy + Math.sin(angle) * (bloomR * 1.05);
    const mx = (sx + tx) * 0.5;
    const my = (sy + ty) * 0.5;
    const perpX = -Math.sin(angle);
    const perpY = Math.cos(angle);
    const bend = (i % 2 === 0 ? 1 : -1) * minDim * 0.05;

    ctx.strokeStyle = rgba(palette.glow, 0.068);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx + perpX * bend, my + perpY * bend, tx, ty);
    ctx.stroke();

    // Secondary organic branch off midpoint
    const bx = mx + perpX * bend * 0.5;
    const by = my + perpY * bend * 0.5;
    const fx = bx + Math.cos(angle + 0.45) * minDim * 0.11;
    const fy = by + Math.sin(angle + 0.45) * minDim * 0.11;
    ctx.strokeStyle = rgba(palette.petal, 0.048);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(
      (bx + fx) * 0.5 + perpX * 12,
      (by + fy) * 0.5 + perpY * 12,
      fx,
      fy,
    );
    ctx.stroke();

    // Small junction node
    ctx.fillStyle = rgba(palette.petal, 0.11);
    ctx.beginPath();
    ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function getStaticLayer(width, height, biome, palette, quality) {
  const key = `${width}x${height}|${biomeCacheKey(biome)}|${quality === 'low' ? 'low' : 'std'}`;
  if (staticCache.canvas && staticCache.key === key) return staticCache;

  const canvas = createOffscreenCanvas(width, height);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rng = new Random((palette.seed ^ (width * 31 + height * 17)) >>> 0);

  // 1. Deep cosmic abyss gradient
  const bgGrad = ctx.createRadialGradient(
    width * 0.48, height * 0.46, Math.min(width, height) * 0.08,
    width * 0.5, height * 0.5, Math.max(width, height) * 0.72,
  );
  bgGrad.addColorStop(0, rgba(palette.skyLift, 1));
  bgGrad.addColorStop(0.55, rgba(palette.skyMid, 1));
  bgGrad.addColorStop(1, rgba(palette.abyss, 1));
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Procedural nebula base (upscaled domain-warped fBm + soft organic wisps)
  const nebField = renderNebulaField(width, height, palette, 0x9e3779b9, false);
  if (nebField) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(nebField, 0, 0, width, height);
    ctx.restore();
  }

  // Layered elliptical nebula clouds for compositional depth
  for (let i = 0; i < 6; i++) {
    const nx = rng.range(width * 0.08, width * 0.92);
    const ny = rng.range(height * 0.08, height * 0.92);
    const rx = rng.range(width * 0.18, width * 0.38);
    const ry = rx * rng.range(0.38, 0.7);
    const col = i % 2 === 0 ? palette.nebulaA : palette.nebulaB;
    ctx.save();
    ctx.translate(nx, ny);
    ctx.rotate(rng.angle());
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    grad.addColorStop(0, rgba(col, 0.085));
    grad.addColorStop(0.5, rgba(col, 0.032));
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 3. Starfield (drawn before celestial body so planet occludes stars)
  const twinkleStars = drawStarfield(ctx, width, height, palette, rng);

  // 4. Colossal celestial silhouette
  const planet = drawCelestialSilhouette(ctx, width, height, palette, rng);

  // 5. Subtle arena readability darkening veil so entities always pop
  const veil = ctx.createRadialGradient(
    width * 0.5, height * 0.5, Math.min(width, height) * 0.1,
    width * 0.5, height * 0.5, Math.max(width, height) * 0.68,
  );
  veil.addColorStop(0, rgba(palette.abyss, 0.12));
  veil.addColorStop(1, rgba(palette.abyss, 0.34));
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, width, height);

  // 6. Ground layer texture (grid, concentric ticks, center bloom, veins)
  drawGroundTexture(ctx, width, height, palette);

  // Precompute deterministic layout for midground dynamic elements
  const rifts = buildRiftSpecs(width, height, planet, rng);
  const ruins = buildRuinSpecs(rng);
  const creatures = buildCreatureSpecs(rng);

  staticCache = {
    key,
    canvas,
    meta: { twinkleStars, rifts, ruins, creatures },
  };
  return staticCache;
}

function getDriftingNebula(width, height, biome, palette) {
  const key = `${width}x${height}|${biomeCacheKey(biome)}`;
  if (nebulaCache.canvas && nebulaCache.key === key) return nebulaCache.canvas;
  const canvas = renderNebulaField(width, height, palette, 0x517cc1b7, true);
  if (!canvas) return null;
  nebulaCache = { key, canvas };
  return canvas;
}

// ---------------------------------------------------------------------------
// Midground Dynamic Elements (Rotating Geometry, Rifts, Void Creatures)
// ---------------------------------------------------------------------------

function buildRiftSpecs(width, height, planet, rng) {
  const specs = [];
  const candidates = [
    [width * 0.19, height * 0.28],
    [width * 0.81, height * 0.72],
    [width * 0.80, height * 0.26],
    [width * 0.20, height * 0.74],
  ];
  for (const [cx, cy] of candidates) {
    if (specs.length >= 2) break;
    // Keep rifts clear of the planet core for clean composition
    if (Math.hypot(cx - planet.px, cy - planet.py) < planet.radius * 0.95) continue;
    const len = rng.range(78, 118);
    const angle = rng.range(-0.9, 0.9) + (specs.length === 0 ? -0.45 : 0.65);
    const pts = [];
    const segs = 7;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const along = (t - 0.5) * len;
      const pinch = Math.sin(t * Math.PI);
      const jitter = (i === 0 || i === segs) ? 0 : rng.range(-9, 9) * pinch;
      const halfW = pinch * rng.range(4.5, 9.5);
      pts.push({ along, jitter, halfW });
    }
    specs.push({ x: cx, y: cy, angle, pts, phase: rng.angle() });
  }
  return specs;
}

function buildRuinSpecs(rng) {
  const ruins = [];
  for (let i = 0; i < 6; i++) {
    const baseAngle = (i / 6) * Math.PI * 2 + rng.range(-0.22, 0.22);
    const distNorm = rng.range(0.41, 0.48);
    const size = rng.range(14, 25);
    const verts = [];
    const sides = 5;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + rng.range(-0.25, 0.25);
      const r = size * rng.range(0.55, 1.05);
      verts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    ruins.push({
      baseAngle,
      distNorm,
      orbitSpeed: (i % 2 === 0 ? 1 : -1) * rng.range(0.014, 0.026),
      spin: rng.range(-0.08, 0.08),
      rot0: rng.angle(),
      verts,
    });
  }
  return ruins;
}

function buildCreatureSpecs(rng) {
  return [
    {
      speed: 0.018,
      phase: rng.range(0, 1),
      yNorm: rng.range(0.24, 0.42),
      amp: rng.range(0.05, 0.09),
      scale: rng.range(0.85, 1.15),
      dir: 1,
    },
    {
      speed: 0.013,
      phase: rng.range(0.3, 0.85),
      yNorm: rng.range(0.58, 0.78),
      amp: rng.range(0.04, 0.08),
      scale: rng.range(0.7, 0.95),
      dir: -1,
    },
  ];
}

function drawRuneGlyph(ctx, kind, size) {
  ctx.beginPath();
  if (kind === 0) {
    // Diamond with center bar
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.65, 0);
    ctx.lineTo(0, size);
    ctx.lineTo(-size * 0.65, 0);
    ctx.closePath();
    ctx.moveTo(-size * 0.4, 0);
    ctx.lineTo(size * 0.4, 0);
  } else if (kind === 1) {
    // Split chevron & spine
    ctx.moveTo(-size * 0.6, size * 0.5);
    ctx.lineTo(0, -size * 0.75);
    ctx.lineTo(size * 0.6, size * 0.5);
    ctx.moveTo(0, -size * 0.75);
    ctx.lineTo(0, size * 0.8);
  } else if (kind === 2) {
    // Crescent arc + dot-bar
    ctx.arc(0, 0, size * 0.65, -Math.PI * 0.75, Math.PI * 0.75);
    ctx.moveTo(-size * 0.25, -size * 0.3);
    ctx.lineTo(size * 0.45, 0);
    ctx.lineTo(-size * 0.25, size * 0.3);
  } else {
    // Tri-bar arcane sigil
    ctx.moveTo(-size * 0.6, -size * 0.55);
    ctx.lineTo(size * 0.6, -size * 0.55);
    ctx.moveTo(-size * 0.4, 0);
    ctx.lineTo(size * 0.4, 0);
    ctx.moveTo(-size * 0.6, size * 0.55);
    ctx.lineTo(size * 0.6, size * 0.55);
  }
  ctx.stroke();
}

function drawRotatingStructures(ctx, width, height, time, palette, ruins, quality) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const minDim = Math.min(width, height);
  const pulse = 0.5 + 0.5 * Math.sin(time * 0.9);

  // Outer arcane astrolabe ring
  const rOuter = minDim * 0.385;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(time * 0.032);

  // Broken arc segments
  ctx.strokeStyle = rgba(palette.glow, 0.1 + pulse * 0.03);
  ctx.lineWidth = 1.25;
  for (let i = 0; i < 4; i++) {
    const start = (i * Math.PI) / 2 + 0.16;
    const end = ((i + 1) * Math.PI) / 2 - 0.16;
    ctx.beginPath();
    ctx.arc(0, 0, rOuter, start, end);
    ctx.stroke();

    // Subtle outer companion hairline
    ctx.strokeStyle = rgba(palette.petal, 0.055);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, rOuter + 7, start + 0.08, end - 0.08);
    ctx.stroke();
    ctx.strokeStyle = rgba(palette.glow, 0.1 + pulse * 0.03);
    ctx.lineWidth = 1.25;
  }

  // Cardinal diamond nodes + rune glyphs along ring
  const glyphCount = quality === 'high' ? 8 : 4;
  ctx.strokeStyle = rgba(palette.petal, 0.12);
  ctx.lineWidth = 0.95;
  for (let i = 0; i < glyphCount; i++) {
    const a = (i / glyphCount) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.translate(0, -rOuter);
    drawRuneGlyph(ctx, i % 4, 6.5);
    ctx.restore();
  }
  ctx.restore();

  // Inner counter-rotating harmonic ring
  const rInner = minDim * 0.225;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-time * 0.052);
  ctx.strokeStyle = rgba(palette.petal, 0.085);
  ctx.lineWidth = 1;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, rInner, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inscribed subtle hexagonal geometry
  if (quality === 'high') {
    ctx.strokeStyle = rgba(palette.glow, 0.055);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * rInner;
      const y = Math.sin(a) * rInner;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  // 3 orbital harmonic nodes
  ctx.fillStyle = rgba(palette.petal, 0.16);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * rInner, Math.sin(a) * rInner, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Floating ruin shards
  const ruinCount = quality === 'high' ? ruins.length : Math.min(3, ruins.length);
  for (let i = 0; i < ruinCount; i++) {
    const ruin = ruins[i];
    const angle = ruin.baseAngle + time * ruin.orbitSpeed;
    const rx = cx + Math.cos(angle) * minDim * ruin.distNorm * 1.18;
    const ry = cy + Math.sin(angle) * minDim * ruin.distNorm * 0.92;

    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(ruin.rot0 + time * ruin.spin);

    ctx.fillStyle = rgba(palette.monolith, 0.68);
    ctx.beginPath();
    for (let v = 0; v < ruin.verts.length; v++) {
      const [vx, vy] = ruin.verts[v];
      if (v === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.fill();

    // Subtle rim and etched energy seam
    ctx.strokeStyle = rgba(palette.glow, 0.14);
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.strokeStyle = rgba(palette.petal, 0.14);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(ruin.verts[0][0] * 0.55, ruin.verts[0][1] * 0.55);
    ctx.lineTo(ruin.verts[2][0] * 0.55, ruin.verts[2][1] * 0.55);
    ctx.stroke();
    ctx.restore();
  }
}

function drawSpatialRifts(ctx, time, palette, rifts, quality) {
  const count = quality === 'high' ? rifts.length : Math.min(1, rifts.length);
  for (let i = 0; i < count; i++) {
    const rift = rifts[i];
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.55 + rift.phase);

    ctx.save();
    ctx.translate(rift.x, rift.y);
    ctx.rotate(rift.angle);

    // Build closed fissure silhouette
    const pts = rift.pts;
    const traceFissure = (scaleW) => {
      ctx.beginPath();
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k];
        const x = p.along;
        const y = p.jitter - p.halfW * scaleW;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let k = pts.length - 1; k >= 0; k--) {
        const p = pts[k];
        ctx.lineTo(p.along, p.jitter + p.halfW * scaleW);
      }
      ctx.closePath();
    };

    // Soft outer rift aura
    traceFissure(1.65);
    ctx.fillStyle = rgba(palette.glow, 0.045 + pulse * 0.03);
    ctx.fill();

    // Dark void tear interior
    traceFissure(0.95);
    ctx.fillStyle = 'rgba(2,1,6,0.78)';
    ctx.fill();

    // Luminous fracture rim
    ctx.strokeStyle = rgba(palette.glow, 0.18 + pulse * 0.09);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Fine bright center filament
    ctx.strokeStyle = rgba(palette.petal, 0.16 + pulse * 0.12);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      if (k === 0) ctx.moveTo(p.along, p.jitter);
      else ctx.lineTo(p.along, p.jitter);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function drawVoidCreatures(ctx, width, height, time, palette, creatures, quality) {
  const count = quality === 'high' ? creatures.length : Math.min(1, creatures.length);
  for (let i = 0; i < count; i++) {
    const c = creatures[i];
    const progress = (c.phase + time * c.speed) % 1;
    const span = width + 360;
    const x = c.dir > 0 ? -180 + progress * span : width + 180 - progress * span;
    const y = height * c.yNorm + Math.sin(progress * Math.PI * 2 + i) * height * c.amp;
    const slope = Math.cos(progress * Math.PI * 2 + i) * 0.16 * c.dir;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(c.dir * c.scale, c.scale);
    ctx.rotate(slope);

    const flap = Math.sin(time * 1.15 + i * 2.1) * 14;
    // Ultra-faint abyssal manta/leviathan silhouette
    ctx.fillStyle = rgba(palette.monolith, 0.28);
    ctx.strokeStyle = rgba(palette.glow, 0.055);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(54, 0);
    ctx.bezierCurveTo(28, -14, 4, -46 - flap, -26, -34 - flap * 0.5);
    ctx.bezierCurveTo(-10, -14, -18, -6, -42, 0);
    ctx.bezierCurveTo(-18, 6, -10, 14, -26, 34 + flap * 0.5);
    ctx.bezierCurveTo(4, 46 + flap, 28, 14, 54, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gently undulating trailing tendrils
    ctx.strokeStyle = rgba(palette.petal, 0.048);
    ctx.lineWidth = 1.1;
    for (let t = -1; t <= 1; t++) {
      const baseY = t * 9;
      ctx.beginPath();
      ctx.moveTo(-36, baseY);
      const wave1 = Math.sin(time * 1.4 + t) * 8;
      const wave2 = Math.sin(time * 1.4 + t - 1.3) * 14;
      ctx.bezierCurveTo(-68, baseY + wave1, -104, baseY + wave2, -138, baseY - wave1 * 0.7);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawTwinkleStars(ctx, time, palette, twinkleStars) {
  for (let i = 0; i < twinkleStars.length; i++) {
    const s = twinkleStars[i];
    const pulse = 0.5 + 0.5 * Math.sin(time * s.speed + s.phase);
    if (pulse < 0.25) continue;
    const a = (pulse - 0.25) * 0.32;
    ctx.fillStyle = rgba(palette.petal, a);
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * (0.65 + pulse * 0.45), 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// Dynamic Energy Boundary (Chamfered Frame, Corner Pylons, Flowing Light)
// ---------------------------------------------------------------------------

function buildChamferPoints(x, y, w, h, c) {
  return [
    [x + c, y],
    [x + w - c, y],
    [x + w, y + c],
    [x + w, y + h - c],
    [x + w - c, y + h],
    [x + c, y + h],
    [x, y + h - c],
    [x, y + c],
  ];
}

function tracePoly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

let boundaryGeomCache = { key: '', pts: null, innerPts: null, segLens: null, total: 0, cornerConfigs: null };
const _perimOut = [0, 0];

function getBoundaryGeom(width, height) {
  const key = `${width}x${height}`;
  if (boundaryGeomCache.key === key) return boundaryGeomCache;
  const m = 12;
  const c = 26;
  const w = width - m * 2;
  const h = height - m * 2;
  const pts = buildChamferPoints(m, m, w, h, c);
  const innerPts = buildChamferPoints(m + 4, m + 4, w - 8, h - 8, c - 2);
  const n = pts.length;
  const segLens = new Float64Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segLens[i] = l;
    total += l;
  }
  const cornerConfigs = [
    { x: m, y: m, sx: 1, sy: 1 },
    { x: width - m, y: m, sx: -1, sy: 1 },
    { x: width - m, y: height - m, sx: -1, sy: -1 },
    { x: m, y: height - m, sx: 1, sy: -1 },
  ];
  boundaryGeomCache = { key, pts, innerPts, segLens, total, cornerConfigs, m, c };
  return boundaryGeomCache;
}

function samplePerimeter(geom, dist, out = _perimOut) {
  const { pts, segLens, total } = geom;
  const n = pts.length;
  let d = ((dist % total) + total) % total;
  for (let i = 0; i < n; i++) {
    if (d <= segLens[i]) {
      const t = segLens[i] > 0 ? d / segLens[i] : 0;
      const a = pts[i];
      const b = pts[(i + 1) % n];
      out[0] = a[0] + (b[0] - a[0]) * t;
      out[1] = a[1] + (b[1] - a[1]) * t;
      return out;
    }
    d -= segLens[i];
  }
  out[0] = pts[0][0];
  out[1] = pts[0][1];
  return out;
}

const _p0 = [0, 0];
const _p1 = [0, 0];

function drawEnergyBoundary(ctx, width, height, time, palette, quality) {
  const geom = getBoundaryGeom(width, height);
  const { m, c, pts, innerPts, total: perimeter, cornerConfigs } = geom;
  const pulse = 0.5 + 0.5 * Math.sin(time * 1.45);

  ctx.save();
  // Outer soft energy aura + main energy perimeter line share the exact same path
  tracePoly(ctx, pts);
  ctx.strokeStyle = rgba(palette.glow, 0.065 + pulse * 0.035);
  ctx.lineWidth = 7;
  ctx.stroke();

  ctx.strokeStyle = rgba(palette.glow, 0.28 + pulse * 0.1);
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Subtle inner recessed hairline
  tracePoly(ctx, innerPts);
  ctx.strokeStyle = rgba(palette.petal, 0.08 + pulse * 0.03);
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Traveling energy light pulses along the perimeter (high & medium)
  if (quality !== 'low') {
    const streamCount = quality === 'high' ? 2 : 1;
    const speed = 155;
    const trailLen = 110;
    const steps = 6;
    ctx.lineCap = 'round';
    for (let s = 0; s < streamCount; s++) {
      const head = (time * speed + (s * perimeter) / streamCount) % perimeter;
      for (let k = 0; k < steps; k++) {
        const d0 = head - (k / steps) * trailLen;
        const d1 = head - ((k + 1) / steps) * trailLen;
        const p0 = samplePerimeter(geom, d0, _p0);
        const p1 = samplePerimeter(geom, d1, _p1);
        const fade = 1 - k / steps;
        ctx.strokeStyle = k === 0
          ? rgba(palette.petal, 0.58 * fade)
          : rgba(palette.glow, 0.38 * fade);
        ctx.lineWidth = 1.4 + fade * 1.6;
        ctx.beginPath();
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.stroke();
      }
    }
  }

  // Four corner architectural pylons (chamfered brackets + pulsing core nodes)
  for (let i = 0; i < cornerConfigs.length; i++) {
    const cc = cornerConfigs[i];
    const nodePulse = 0.5 + 0.5 * Math.sin(time * 2.1 + i * 1.57);
    ctx.save();
    ctx.translate(cc.x, cc.y);
    ctx.scale(cc.sx, cc.sy);

    // Dark geometric bracket plate tucked in the chamfered corner
    ctx.fillStyle = rgba(palette.monolith, 0.85);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(c + 18, 0);
    ctx.lineTo(c + 10, 6);
    ctx.lineTo(c, 6);
    ctx.lineTo(6, c);
    ctx.lineTo(6, c + 10);
    ctx.lineTo(0, c + 18);
    ctx.closePath();
    ctx.fill();

    // Crisp illuminated corner flange
    ctx.strokeStyle = rgba(palette.petal, 0.34 + nodePulse * 0.14);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(c + 24, 0);
    ctx.lineTo(c, 0);
    ctx.lineTo(0, c);
    ctx.lineTo(0, c + 24);
    ctx.stroke();

    // Small diamond energy node inside the corner bezel
    const nx = 10;
    const ny = 10;
    ctx.fillStyle = rgba(palette.petal, 0.32 + nodePulse * 0.25);
    ctx.beginPath();
    ctx.moveTo(nx, ny - 3.5);
    ctx.lineTo(nx + 3.5, ny);
    ctx.lineTo(nx, ny + 3.5);
    ctx.lineTo(nx - 3.5, ny);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Subtle cardinal midpoint anchors
  ctx.strokeStyle = rgba(palette.petal, 0.22);
  ctx.lineWidth = 1.2;
  const cx = width * 0.5;
  const cy = height * 0.5;
  ctx.beginPath();
  // Top & bottom
  ctx.moveTo(cx - 18, m); ctx.lineTo(cx + 18, m);
  ctx.moveTo(cx - 18, height - m); ctx.lineTo(cx + 18, height - m);
  // Left & right
  ctx.moveTo(m, cy - 18); ctx.lineTo(m, cy + 18);
  ctx.moveTo(width - m, cy - 18); ctx.lineTo(width - m, cy + 18);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Foreground Defocused Dust & Petals (cached soft sprites)
// ---------------------------------------------------------------------------

function getForegroundSprites(biome, palette) {
  const key = biomeCacheKey(biome);
  if (fgSpriteCache.petal && fgSpriteCache.key === key) return fgSpriteCache;

  // Soft defocused dust bokeh orb (40x40)
  const dust = createOffscreenCanvas(40, 40);
  if (dust) {
    const dctx = dust.getContext('2d');
    if (dctx) {
      const g = dctx.createRadialGradient(20, 20, 2, 20, 20, 19);
      g.addColorStop(0, rgba(palette.petal, 0.75));
      g.addColorStop(0.45, rgba(palette.glow, 0.32));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      dctx.fillStyle = g;
      dctx.fillRect(0, 0, 40, 40);
    }
  }

  // Soft defocused foreground petal (48x48)
  const petal = createOffscreenCanvas(48, 48);
  if (petal) {
    const pctx = petal.getContext('2d');
    if (pctx) {
      pctx.save();
      pctx.translate(24, 24);
      pctx.rotate(0.5);
      // Layered translucent petals emulate optical defocus without filter blur
      const layers = [
        { s: 1.28, a: 0.14, col: palette.glow },
        { s: 1.05, a: 0.24, col: palette.petal },
        { s: 0.82, a: 0.36, col: palette.petal },
      ];
      for (const layer of layers) {
        pctx.save();
        pctx.scale(layer.s, layer.s);
        pctx.fillStyle = rgba(layer.col, layer.a);
        pctx.beginPath();
        pctx.moveTo(0, -14);
        pctx.bezierCurveTo(10, -5, 9, 8, 0, 14);
        pctx.bezierCurveTo(-9, 8, -10, -5, 0, -14);
        pctx.fill();
        pctx.restore();
      }
      pctx.restore();
    }
  }

  fgSpriteCache = { key, petal, dust };
  return fgSpriteCache;
}

const FOREGROUND_MOTES = [
  { x0: 0.08, y0: 0.15, vx: 11, vy: 8, size: 34, spin: 0.16, kind: 'petal', alpha: 0.09 },
  { x0: 0.88, y0: 0.22, vx: -9, vy: 10, size: 30, spin: -0.14, kind: 'dust', alpha: 0.085 },
  { x0: 0.14, y0: 0.82, vx: 8, vy: -7, size: 38, spin: 0.12, kind: 'petal', alpha: 0.085 },
  { x0: 0.91, y0: 0.78, vx: -10, vy: -6, size: 32, spin: -0.18, kind: 'petal', alpha: 0.09 },
  { x0: 0.52, y0: 0.06, vx: 7, vy: 6, size: 28, spin: 0.1, kind: 'dust', alpha: 0.07 },
  { x0: 0.44, y0: 0.92, vx: -8, vy: -5, size: 36, spin: -0.11, kind: 'petal', alpha: 0.075 },
  { x0: 0.26, y0: 0.38, vx: 6, vy: 7, size: 26, spin: 0.15, kind: 'dust', alpha: 0.065 },
  { x0: 0.76, y0: 0.48, vx: -7, vy: 6, size: 28, spin: -0.13, kind: 'dust', alpha: 0.065 },
];

// ---------------------------------------------------------------------------
// Cached Biome-Tinted Parallax Sprites: Asteroids, Nebula Wisps, Rift Shimmer
// ---------------------------------------------------------------------------

function makeAsteroidSprite(palette, variantSeed) {
  const size = 76;
  const c = createOffscreenCanvas(size, size);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const r = new Random(variantSeed >>> 0);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const sides = 7 + (variantSeed % 3);
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + r.range(-0.18, 0.18);
    const rad = r.range(18, 30);
    pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }

  // Deep biome-tinted basalt body (low contrast so foreground entities always pop)
  const body = ctx.createRadialGradient(cx - 10, cy - 10, 4, cx + 4, cy + 4, 34);
  body.addColorStop(0, rgba(mixRgb(palette.skyLift, palette.glow, 0.22), 0.96));
  body.addColorStop(0.55, rgba(mixRgb(palette.abyss, palette.monolith, 0.45), 0.98));
  body.addColorStop(1, rgba(palette.monolith, 1));

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.fillStyle = body;
  ctx.fill();
  ctx.clip();

  // Internal angular mineral facet planes
  const facetMidX = cx + r.range(-5, 5);
  const facetMidY = cy + r.range(-5, 5);
  for (let i = 0; i < pts.length; i += 2) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    ctx.fillStyle = i % 4 === 0 ? rgba(palette.glow, 0.12) : 'rgba(2,1,8,0.28)';
    ctx.beginPath();
    ctx.moveTo(facetMidX, facetMidY);
    ctx.lineTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle shadowed craters
  for (let k = 0; k < 2; k++) {
    const crx = cx + r.range(-10, 10);
    const cry = cy + r.range(-10, 10);
    const crr = r.range(3.5, 6.5);
    ctx.fillStyle = 'rgba(2,1,8,0.38)';
    ctx.beginPath();
    ctx.arc(crx, cry, crr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(palette.petal, 0.14);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(crx, cry, crr, Math.PI * 0.9, Math.PI * 1.75);
    ctx.stroke();
  }
  ctx.restore();

  // Delicate biome-tinted rim catchlight on lit edges
  ctx.strokeStyle = rgba(palette.glow, 0.26);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.closePath();
  ctx.stroke();

  // Brighter highlight along top-left 3 edges
  ctx.strokeStyle = rgba(palette.petal, 0.34);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  const startEdge = Math.floor(pts.length * 0.55);
  for (let j = 0; j < 3; j++) {
    const pt = pts[(startEdge + j) % pts.length];
    if (j === 0) ctx.moveTo(pt[0], pt[1]);
    else ctx.lineTo(pt[0], pt[1]);
  }
  ctx.stroke();

  return c;
}

function makeNebulaWispSprite(palette, variantSeed) {
  const w = 160;
  const h = 96;
  const c = createOffscreenCanvas(w, h);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const r = new Random(variantSeed >>> 0);
  const cols = [palette.nebulaA, palette.nebulaB, palette.nebulaC, palette.petal];

  // Layered soft elliptical gas puffs forming an elongated wisp
  for (let i = 0; i < 6; i++) {
    const px = w * (0.24 + (i / 5) * 0.52) + r.range(-10, 10);
    const py = h * 0.5 + r.range(-12, 12);
    const rx = r.range(28, 48);
    const ry = rx * r.range(0.36, 0.62);
    const col = cols[i % cols.length];
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(r.range(-0.35, 0.35));
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, rgba(col, i === 2 || i === 3 ? 0.32 : 0.22));
    g.addColorStop(0.5, rgba(col, 0.09));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Fine luminous filament spine through center
  ctx.save();
  ctx.strokeStyle = rgba(palette.petal, 0.14);
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.16, h * 0.52);
  ctx.bezierCurveTo(w * 0.38, h * 0.38, w * 0.62, h * 0.64, w * 0.84, h * 0.48);
  ctx.stroke();
  ctx.restore();

  return c;
}

function makeRiftShimmerSprite(palette) {
  const w = 192;
  const h = 64;
  const c = createOffscreenCanvas(w, h);
  if (!c) return null;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const cy = h * 0.5;
  const pts = [
    [16, cy],
    [42, cy - 3],
    [68, cy + 4],
    [96, cy - 2],
    [124, cy + 3],
    [152, cy - 3],
    [176, cy],
  ];

  // Outer biome-tinted shimmer halo
  ctx.save();
  ctx.translate(w * 0.5, cy);
  ctx.scale(1, 0.34);
  const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, w * 0.46);
  halo.addColorStop(0, rgba(palette.petal, 0.42));
  halo.addColorStop(0.42, rgba(palette.glow, 0.22));
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.46, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Dark void tear silhouette
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const pinch = Math.sin((i / (pts.length - 1)) * Math.PI);
    ctx.lineTo(pts[i][0], pts[i][1] - 6.5 * pinch);
  }
  ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  for (let i = pts.length - 2; i >= 1; i--) {
    const pinch = Math.sin((i / (pts.length - 1)) * Math.PI);
    ctx.lineTo(pts[i][0], pts[i][1] + 6.5 * pinch);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(3,1,10,0.65)';
  ctx.fill();
  ctx.strokeStyle = rgba(palette.glow, 0.65);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Luminous fracture core line
  ctx.strokeStyle = rgba(palette.petal, 0.92);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
    else ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.stroke();

  // Delicate center cross-glint
  const gx = w * 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(gx, cy - 12);
  ctx.lineTo(gx, cy + 12);
  ctx.moveTo(gx - 18, cy);
  ctx.lineTo(gx + 18, cy);
  ctx.stroke();

  return c;
}

function getAmbientBackdropSprites(biome, palette) {
  const key = biomeCacheKey(biome);
  if (ambientSpriteCache.key === key && ambientSpriteCache.asteroids.length > 0) {
    return ambientSpriteCache;
  }
  const asteroids = [];
  for (let i = 0; i < 4; i++) {
    const spr = makeAsteroidSprite(palette, (palette.seed ^ (0x27d4eb2d * (i + 1))) >>> 0);
    if (spr) asteroids.push(spr);
  }
  const wisps = [];
  for (let i = 0; i < 3; i++) {
    const spr = makeNebulaWispSprite(palette, (palette.seed ^ (0x165667b1 * (i + 1))) >>> 0);
    if (spr) wisps.push(spr);
  }
  const rift = makeRiftShimmerSprite(palette);
  ambientSpriteCache = { key, asteroids, wisps, rift };
  return ambientSpriteCache;
}

// Deterministic specs for slow parallax drifting asteroids (2 depth planes).
const PARALLAX_ASTEROIDS = [
  { x0: 0.12, y0: 0.18, vx: 4.8, vy: 2.2, size: 30, spin: 0.06, rot0: 0.4, depth: 0.45, alpha: 0.40, idx: 0 },
  { x0: 0.78, y0: 0.14, vx: -5.4, vy: 2.8, size: 34, spin: -0.05, rot0: 1.9, depth: 0.5, alpha: 0.44, idx: 1 },
  { x0: 0.88, y0: 0.76, vx: -6.2, vy: -2.4, size: 42, spin: 0.08, rot0: 3.1, depth: 0.82, alpha: 0.58, idx: 2 },
  { x0: 0.16, y0: 0.82, vx: 5.8, vy: -3.1, size: 38, spin: -0.09, rot0: 4.5, depth: 0.78, alpha: 0.54, idx: 3 },
  { x0: 0.48, y0: 0.09, vx: 3.9, vy: 1.9, size: 24, spin: 0.07, rot0: 2.4, depth: 0.4, alpha: 0.36, idx: 1 },
  { x0: 0.62, y0: 0.89, vx: -4.6, vy: -1.8, size: 28, spin: -0.06, rot0: 5.2, depth: 0.48, alpha: 0.42, idx: 0 },
  { x0: 0.06, y0: 0.52, vx: 7.4, vy: 2.6, size: 46, spin: 0.11, rot0: 0.9, depth: 0.9, alpha: 0.62, idx: 2 },
  { x0: 0.93, y0: 0.44, vx: -7.1, vy: 3.0, size: 36, spin: -0.1, rot0: 3.8, depth: 0.85, alpha: 0.56, idx: 3 },
  { x0: 0.34, y0: 0.70, vx: 4.2, vy: -2.1, size: 26, spin: 0.05, rot0: 1.3, depth: 0.42, alpha: 0.34, idx: 0 },
];

// Deterministic specs for slow drifting biome-tinted nebula wisps.
const PARALLAX_WISPS = [
  { x0: 0.18, y0: 0.24, vx: 6.5, vy: 2.4, w: 320, h: 170, angle: -0.28, depth: 0.55, alpha: 0.20, phase: 0.4, idx: 0 },
  { x0: 0.78, y0: 0.70, vx: -5.8, vy: -2.0, w: 350, h: 185, angle: 0.32, depth: 0.62, alpha: 0.22, phase: 2.1, idx: 1 },
  { x0: 0.52, y0: 0.16, vx: 4.4, vy: 1.8, w: 290, h: 155, angle: -0.15, depth: 0.42, alpha: 0.16, phase: 3.7, idx: 2 },
  { x0: 0.22, y0: 0.80, vx: 5.2, vy: -2.2, w: 310, h: 165, angle: 0.42, depth: 0.58, alpha: 0.18, phase: 5.0, idx: 1 },
  { x0: 0.84, y0: 0.26, vx: -6.8, vy: 2.6, w: 340, h: 175, angle: -0.46, depth: 0.7, alpha: 0.21, phase: 1.3, idx: 0 },
  { x0: 0.46, y0: 0.86, vx: -4.2, vy: -1.6, w: 280, h: 150, angle: 0.2, depth: 0.45, alpha: 0.15, phase: 4.4, idx: 2 },
];

// Occasional spatial rift shimmer sites (peripheral, away from arena center).
const RIFT_SHIMMER_SLOTS = [
  { x0: 0.80, y0: 0.24, angle: -0.52, period: 11.4, window: 2.8, phaseOffset: 0.55, scale: 1.05, depth: 0.65 },
  { x0: 0.19, y0: 0.74, angle: 0.64, period: 14.8, window: 2.6, phaseOffset: 6.2, scale: 0.92, depth: 0.60 },
];

export function getParallaxShift(world, width, height) {
  if (!world) return { nx: 0, ny: 0 };
  if (world.state === 'title' || world.state === 'codex') {
    return { nx: 0, ny: 0 };
  }
  const viewW = Math.max(1, width || world.width || 1280);
  const viewH = Math.max(1, height || world.height || 720);
  const arenaW = Math.max(viewW, Number(world.arenaW) || viewW);
  const arenaH = Math.max(viewH, Number(world.arenaH) || viewH);
  const maxCamX = Math.max(0, arenaW - viewW);
  const maxCamY = Math.max(0, arenaH - viewH);
  const p = world.player;
  const hasPlayer = Boolean(p && Number.isFinite(p.x) && Number.isFinite(p.y));
  const hasCam = Number.isFinite(world.camX) && Number.isFinite(world.camY);

  const clampHalf = (v) => Math.max(-0.5, Math.min(0.5, v));

  let nx = 0;
  let ny = 0;
  if (maxCamX > 0 && hasCam) {
    const camNx = clampHalf(world.camX / maxCamX - 0.5);
    const pViewNx = hasPlayer ? clampHalf((p.x - world.camX) / viewW - 0.5) : 0;
    nx = camNx * 0.75 + pViewNx * 0.25;
  } else if (hasPlayer) {
    nx = clampHalf(p.x / arenaW - 0.5);
  }

  if (maxCamY > 0 && hasCam) {
    const camNy = clampHalf(world.camY / maxCamY - 0.5);
    const pViewNy = hasPlayer ? clampHalf((p.y - world.camY) / viewH - 0.5) : 0;
    ny = camNy * 0.75 + pViewNy * 0.25;
  } else if (hasPlayer) {
    ny = clampHalf(p.y / arenaH - 0.5);
  }

  return { nx: -clampHalf(nx), ny: -clampHalf(ny) };
}

function drawNebulaWisps(ctx, width, height, time, parallax, sprites, quality, pScale = 1) {
  if (!sprites.wisps.length) return;
  const count = quality === 'high' ? PARALLAX_WISPS.length : 3;
  const pad = 190;
  const spanW = width + pad * 2;
  const spanH = height + pad * 2;

  for (let i = 0; i < count; i++) {
    const w = PARALLAX_WISPS[i];
    const img = sprites.wisps[w.idx % sprites.wisps.length];
    if (!img) continue;
    const rawX = w.x0 * width + time * w.vx + parallax.nx * 32 * pScale * w.depth;
    const rawY = w.y0 * height + time * w.vy + parallax.ny * 24 * pScale * w.depth;
    const x = (((rawX + pad) % spanW) + spanW) % spanW - pad;
    const y = (((rawY + pad) % spanH) + spanH) % spanH - pad;
    const breathe = 0.78 + 0.22 * Math.sin(time * 0.45 + w.phase);

    ctx.save();
    ctx.globalAlpha = w.alpha * breathe * (quality === 'high' ? 1 : 0.8);
    ctx.translate(x, y);
    ctx.rotate(w.angle + Math.sin(time * 0.12 + w.phase) * 0.04);
    ctx.drawImage(img, -w.w * 0.5, -w.h * 0.5, w.w, w.h);
    ctx.restore();
  }
}

function drawDriftingAsteroids(ctx, width, height, time, parallax, sprites, quality, pScale = 1) {
  if (!sprites.asteroids.length) return;
  const count = quality === 'high' ? PARALLAX_ASTEROIDS.length : 4;
  const pad = 64;
  const spanW = width + pad * 2;
  const spanH = height + pad * 2;

  for (let i = 0; i < count; i++) {
    const a = PARALLAX_ASTEROIDS[i];
    const img = sprites.asteroids[a.idx % sprites.asteroids.length];
    if (!img) continue;
    const rawX = a.x0 * width + time * a.vx + parallax.nx * 40 * pScale * a.depth;
    const rawY = a.y0 * height + time * a.vy + parallax.ny * 28 * pScale * a.depth;
    const x = (((rawX + pad) % spanW) + spanW) % spanW - pad;
    const y = (((rawY + pad) % spanH) + spanH) % spanH - pad;

    ctx.save();
    ctx.globalAlpha = a.alpha;
    ctx.translate(x, y);
    ctx.rotate(a.rot0 + time * a.spin);
    ctx.drawImage(img, -a.size * 0.5, -a.size * 0.5, a.size, a.size);
    ctx.restore();
  }
}

function drawRiftShimmers(ctx, width, height, time, parallax, palette, sprites, quality, pScale = 1) {
  if (!sprites.rift) return;
  const count = quality === 'high' ? RIFT_SHIMMER_SLOTS.length : 1;
  const flip = (palette.seed & 1) === 1;

  for (let i = 0; i < count; i++) {
    const slot = RIFT_SHIMMER_SLOTS[i];
    const cycle = (((time + slot.phaseOffset) % slot.period) + slot.period) % slot.period;
    if (cycle > slot.window) continue;

    const u = cycle / slot.window;
    const env = Math.pow(Math.sin(u * Math.PI), 1.5);
    if (env < 0.03) continue;

    const shimmer = 0.78 + 0.22 * Math.sin(time * 22 + i * 3.1);
    const xNorm = flip ? 1 - slot.x0 : slot.x0;
    const x = xNorm * width + parallax.nx * 28 * pScale * slot.depth;
    const y = slot.y0 * height + parallax.ny * 20 * pScale * slot.depth;
    const angle = flip ? -slot.angle : slot.angle;
    const w = 192 * slot.scale * (0.85 + 0.22 * env);
    const h = 64 * slot.scale * (0.7 + 0.45 * env);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = env * shimmer * (quality === 'high' ? 0.52 : 0.36);
    ctx.drawImage(sprites.rift, -w * 0.5, -h * 0.5, w, h);

    // Subtle crisp high-tier shimmer glint
    if (quality === 'high' && env > 0.45) {
      ctx.strokeStyle = rgba(palette.petal, (env - 0.4) * 0.65 * shimmer);
      ctx.lineWidth = 1;
      const gLen = 28 * env;
      ctx.beginPath();
      ctx.moveTo(-gLen, 0);
      ctx.lineTo(gLen, 0);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Public Draw API
// ---------------------------------------------------------------------------


// Pre-scaled painted backdrop: the source painting is large; scaling it
// full-screen every frame is pure fill cost. Cache a logical-size copy
// (with overscan) per biome and blit that instead.
const paintingCache = new Map();

function staticLayerKey(width, height, biome, quality) {
  return `${width}x${height}|${biomeCacheKey(biome)}|${quality === 'low' ? 'low' : 'std'}`;
}

function prescaledPaintingKey(biome, width, height, fxOff, quality) {
  return `${biome?.bg || biomeCacheKey(biome)}|${width}x${height}|${fxOff ? 'fxoff' : quality}`;
}

function peekStaticLayer(width, height, biome, quality) {
  const key = staticLayerKey(width, height, biome, quality);
  return (staticCache.canvas && staticCache.key === key) ? staticCache : null;
}

function peekPrescaledPainting(biome, width, height, fxOff, quality) {
  return paintingCache.get(prescaledPaintingKey(biome, width, height, fxOff, quality)) || null;
}

function peekDriftingNebula(width, height, biome) {
  const key = `${width}x${height}|${biomeCacheKey(biome)}`;
  return (nebulaCache.canvas && nebulaCache.key === key) ? nebulaCache.canvas : null;
}

function peekAmbientBackdropSprites(biome) {
  const key = biomeCacheKey(biome);
  return (ambientSpriteCache.key === key && ambientSpriteCache.asteroids.length > 0)
    ? ambientSpriteCache
    : null;
}

function peekForegroundSprites(biome) {
  const key = biomeCacheKey(biome);
  return (fgSpriteCache.petal && fgSpriteCache.key === key) ? fgSpriteCache : null;
}

const degradeGradByCtx = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
function getDegradeGradient(ctx, width, height, biome, palette) {
  const key = `${width}x${height}|${biomeCacheKey(biome)}`;
  if (degradeGradByCtx && ctx) {
    const cached = degradeGradByCtx.get(ctx);
    if (cached && cached.key === key) return cached.grad;
    if (typeof ctx.createRadialGradient === 'function') {
      const grad = ctx.createRadialGradient(
        width * 0.48, height * 0.46, Math.min(width, height) * 0.08,
        width * 0.5, height * 0.5, Math.max(width, height) * 0.72,
      );
      grad.addColorStop(0, rgba(palette.skyLift, 1));
      grad.addColorStop(0.55, rgba(palette.skyMid, 1));
      grad.addColorStop(1, rgba(palette.abyss, 1));
      degradeGradByCtx.set(ctx, { key, grad });
      return grad;
    }
  }
  return rgba(palette.abyss, 1);
}

function recordSyncBuild(state) {
  if (state === 'playing') buildStats.syncBuildsInGame += 1;
  else buildStats.syncBuildsMenu += 1;
}

function scheduleBackdropIdleBuild(biome, width, height, { quality = currentQuality, fxOff = false, hasPainting = false } = {}) {
  const q = QUALITY_LEVELS.includes(quality) ? quality : currentQuality;
  const dedupKey = `${width}x${height}|${biomeCacheKey(biome)}|${fxOff ? 'fxoff' : q}|${hasPainting ? 'paint' : 'proc'}`;
  if (pendingIdleBuild.key === dedupKey && pendingIdleBuild.handle) return;
  if (pendingIdleBuild.handle) {
    pendingIdleBuild.handle.cancel();
    pendingIdleBuild = { key: '', handle: null };
  }
  const palette = buildPalette(biome);
  const tasks = [
    () => {
      const painting = backgroundImage(biome);
      if (painting) {
        if (!peekPrescaledPainting(biome, width, height, fxOff, q)) {
          prescaledPainting(painting, biome, width, height, palette, fxOff, q);
          buildStats.idleBuilds += 1;
        }
      } else if (!peekStaticLayer(width, height, biome, q)) {
        getStaticLayer(width, height, biome, palette, q);
        buildStats.idleBuilds += 1;
      }
    },
  ];
  if (!fxOff && q !== 'low') {
    tasks.push(
      () => {
        if (!peekDriftingNebula(width, height, biome)) {
          getDriftingNebula(width, height, biome, palette);
          buildStats.idleBuilds += 1;
        }
      },
      () => {
        if (!peekAmbientBackdropSprites(biome)) {
          getAmbientBackdropSprites(biome, palette);
          buildStats.idleBuilds += 1;
        }
      },
      () => {
        if (!peekForegroundSprites(biome)) {
          getForegroundSprites(biome, palette);
          buildStats.idleBuilds += 1;
        }
      },
    );
  }
  const handle = scheduleIdlePrewarm(tasks, {
    maxTasksPerSlice: 1,
    budgetMs: 4,
    timeoutMs: 250,
    onComplete: () => {
      if (pendingIdleBuild.key === dedupKey) {
        pendingIdleBuild = { key: '', handle: null };
      }
    },
  });
  pendingIdleBuild = { key: dedupKey, handle };
}

function prescaledPainting(painting, biome, width, height, palette, fxOff = false, quality = 'high') {
  const key = prescaledPaintingKey(biome, width, height, fxOff, quality);
  let c = paintingCache.get(key);
  if (c) return c;
  const overscan = 160;
  c = createOffscreenCanvas(width + overscan, height + overscan);
  if (!c) return null;
  const g = c.getContext('2d');
  if (!g) return null;
  const scale = Math.max(c.width / painting.naturalWidth, c.height / painting.naturalHeight);
  const dw = painting.naturalWidth * scale, dh = painting.naturalHeight * scale;
  g.drawImage(painting, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
  // Bake the combat dim into the cache: it used to be a full-screen
  // rgba fillRect over the painting every frame. Same pixels, one less
  // full-screen blend pass per frame (nebula/wisps still draw over it).
  g.fillStyle = 'rgba(4,2,14,0.30)';
  g.fillRect(0, 0, c.width, c.height);
  // Bake the drifting nebula wash too: it was a full-screen alpha blit
  // every frame. It loses independent drift; the painting still moves.
  if (palette && !fxOff && quality !== 'low') {
    const neb = getDriftingNebula(width, height, biome, palette);
    if (neb) {
      g.save();
      g.globalAlpha = quality === 'high' ? 0.34 : 0.22;
      g.drawImage(neb, 44, 52, width + 72, height + 56);
      g.restore();
    }
  }
  gradeCanvasBackdrop(g, c.width, c.height, biome?.bg);
  if (paintingCache.size > 8) paintingCache.clear();
  paintingCache.set(key, c);
  return c;
}

export function drawBackdrop(ctx, world, biome) {
  const width = Math.max(1, Math.round(world?.width || 1280));
  const height = Math.max(1, Math.round(world?.height || 720));
  const time = Number(world?.time) || 0;
  const fxOff = Boolean(world?.fxOff);
  const quality = resolveQuality(world);
  const palette = buildPalette(biome);
  const parallax = fxOff ? { nx: 0, ny: 0 } : getParallaxShift(world, width, height);
  const pScale = Math.min(width / 1280, height / 720);
  const state = world?.state || 'title';
  const shot = Boolean(world?.shot || world?.backdropSyncBuild);

  let degraded = false;
  let needIdleSchedule = false;

  const painting = backgroundImage(biome);
  let cached = null;
  if (painting) {
    // Painted nebula/planet backdrop from the pre-scaled cache (cover-fit
    // with overscan so shake + drift + parallax never expose a seam).
    let pre = peekPrescaledPainting(biome, width, height, fxOff, quality);
    const paintPolicy = backdropBuildPolicy({ state, cacheHit: Boolean(pre), shot });
    if (paintPolicy === 'build-sync') {
      pre = prescaledPainting(painting, biome, width, height, palette, fxOff, quality);
      recordSyncBuild(state);
    } else if (paintPolicy === 'degrade-schedule') {
      degraded = true;
      needIdleSchedule = true;
    }
    const dx = (fxOff ? 0 : Math.sin(time * 0.03) * 10 * pScale + parallax.nx * 24 * pScale);
    const dy = (fxOff ? 0 : Math.cos(time * 0.024) * 7 * pScale + parallax.ny * 18 * pScale);
    if (pre) {
      // Sub-rect blit only the visible viewport + active shake/recoil margin
      // instead of submitting all 160px overscan pixels every frame.
      const shaking = (world?.shake || 0) > 0.15
        || Math.abs(world?.recoilCamX || 0) > 0.05
        || Math.abs(world?.recoilCamY || 0) > 0.05;
      const margin = shaking ? 24 : 2;
      const sw = Math.min(pre.width, width + margin * 2);
      const sh = Math.min(pre.height, height + margin * 2);
      const sx = Math.max(0, Math.min(pre.width - sw, 80 - margin - dx));
      const sy = Math.max(0, Math.min(pre.height - sh, 80 - margin - dy));
      ctx.drawImage(pre, sx, sy, sw, sh, sx - 80 + dx, sy - 80 + dy, sw, sh);
    } else {
      ctx.drawImage(painting, dx - 64, dy - 64, width + 128, height + 128);
      ctx.fillStyle = 'rgba(4,2,14,0.30)';
      ctx.fillRect(-32, -32, width + 64, height + 64);
      const grade = BACKDROP_BIOME_GRADE[biome?.bg];
      if (grade && grade.valueMul < 1) {
        ctx.fillStyle = `rgba(0,0,0,${(1 - grade.valueMul).toFixed(3)})`;
        ctx.fillRect(-32, -32, width + 64, height + 64);
      }
    }
  } else {
    cached = peekStaticLayer(width, height, biome, quality);
    const staticPolicy = backdropBuildPolicy({ state, cacheHit: Boolean(cached), shot });
    if (staticPolicy === 'build-sync') {
      cached = getStaticLayer(width, height, biome, palette, quality);
      recordSyncBuild(state);
    } else if (staticPolicy === 'degrade-schedule') {
      degraded = true;
      needIdleSchedule = true;
    }
    if (cached && cached.canvas) {
      // Overscan fill so screen shake never reveals unrendered edges
      ctx.fillStyle = rgba(palette.abyss, 1);
      ctx.fillRect(-32, -32, width + 64, height + 64);
      const padX = Math.ceil(28 * Math.max(1, pScale));
      const padY = Math.ceil(22 * Math.max(1, pScale));
      const dx = parallax.nx * 14 * pScale;
      const dy = parallax.ny * 10 * pScale;
      ctx.drawImage(cached.canvas, -padX + dx, -padY + dy, width + padX * 2, height + padY * 2);
    } else {
      // Cheap intentional visual degrade: cached palette-matched cosmic abyss gradient
      ctx.fillStyle = getDegradeGradient(ctx, width, height, biome, palette);
      ctx.fillRect(-32, -32, width + 64, height + 64);
    }
  }

  // Dynamic parallax ambiance: nebula wisps, asteroids, and occasional rift shimmer
  // (cached per biome; disabled on quality='low' or fx=off).
  if (!fxOff && quality !== 'low') {
    let ambientSprites = peekAmbientBackdropSprites(biome);
    const ambPolicy = backdropBuildPolicy({ state, cacheHit: Boolean(ambientSprites), shot });
    if (ambPolicy === 'build-sync') {
      ambientSprites = getAmbientBackdropSprites(biome, palette);
      recordSyncBuild(state);
    } else if (ambPolicy === 'degrade-schedule') {
      degraded = true;
      needIdleSchedule = true;
    }
    if (ambientSprites) {
      drawNebulaWisps(ctx, width, height, time, parallax, ambientSprites, quality, pScale);
      drawRiftShimmers(ctx, width, height, time, parallax, palette, ambientSprites, quality, pScale);
      drawDriftingAsteroids(ctx, width, height, time, parallax, ambientSprites, quality, pScale);
    }
  }

  // Dynamic midground layers
  const meta = cached?.meta;
  if (!fxOff && meta && quality !== 'low') {
    if (quality === 'high') {
      drawTwinkleStars(ctx, time, palette, meta.twinkleStars);
    }
    if (!painting) {
      // Procedural debris/rifts only when no painted backdrop: the painting
      // already carries asteroids, rift and ring structure.
      drawVoidCreatures(ctx, width, height, time, palette, meta.creatures, quality);
      drawSpatialRifts(ctx, time, palette, meta.rifts, quality);
      drawRotatingStructures(ctx, width, height, time, palette, meta.ruins, quality);
    }
  }

  // Dynamic energy boundary (always drawn; flowing light disabled on low or fx=off)
  drawEnergyBoundary(ctx, width, height, fxOff ? 0 : time, palette, fxOff ? 'low' : quality);

  if (degraded) buildStats.degradedFrames += 1;
  if (needIdleSchedule) {
    scheduleBackdropIdleBuild(biome, width, height, { quality, fxOff, hasPainting: Boolean(painting) });
  }
}

export function drawForeground(ctx, world, biome) {
  if (world?.fxOff) return;
  const quality = resolveQuality(world);
  if (quality === 'low') return;

  const width = Math.max(1, Math.round(world?.width || 1280));
  const height = Math.max(1, Math.round(world?.height || 720));
  const time = Number(world?.time) || 0;
  const state = world?.state || 'title';
  const shot = Boolean(world?.shot || world?.backdropSyncBuild);
  const palette = buildPalette(biome);

  let sprites = peekForegroundSprites(biome);
  const fgPolicy = backdropBuildPolicy({ state, cacheHit: Boolean(sprites), shot });
  if (fgPolicy === 'build-sync') {
    sprites = getForegroundSprites(biome, palette);
    recordSyncBuild(state);
  } else if (fgPolicy === 'degrade-schedule') {
    buildStats.degradedFrames += 1;
    scheduleBackdropIdleBuild(biome, width, height, { quality, fxOff: false, hasPainting: Boolean(backgroundImage(biome)) });
    return;
  }
  if (!sprites || (!sprites.petal && !sprites.dust)) return;

  const parallax = getParallaxShift(world, width, height);
  const pScale = Math.min(width / 1280, height / 720);
  const count = quality === 'high' ? FOREGROUND_MOTES.length : 4;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const maxDist = Math.hypot(cx, cy) || 1;
  const pad = 48;

  for (let i = 0; i < count; i++) {
    const m = FOREGROUND_MOTES[i];
    const spanW = width + pad * 2;
    const spanH = height + pad * 2;
    const px = parallax.nx * 46 * pScale;
    const py = parallax.ny * 34 * pScale;
    const x = ((((m.x0 * width + time * m.vx + Math.sin(time * 0.4 + i) * 18 + px) + pad) % spanW) + spanW) % spanW - pad;
    const y = ((((m.y0 * height + time * m.vy + Math.cos(time * 0.35 + i) * 14 + py) + pad) % spanH) + spanH) % spanH - pad;

    // Attenuate opacity near center of arena so foreground never obscures combat
    const distRatio = Math.min(1, Math.hypot(x - cx, y - cy) / (maxDist * 0.72));
    const alpha = m.alpha * (0.35 + 0.65 * distRatio);
    const img = m.kind === 'petal' ? sprites.petal : sprites.dust;
    if (!img) continue;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    if (m.kind === 'petal') ctx.rotate(time * m.spin + i * 1.1);
    ctx.drawImage(img, -m.size * 0.5, -m.size * 0.5, m.size, m.size);
    ctx.restore();
  }
}

export function createBackdropPrewarmTasks(biome, width = 1280, height = 720, { quality = currentQuality, fxOff = false } = {}) {
  const w = Math.max(1, Math.round(width || 1280));
  const h = Math.max(1, Math.round(height || 720));
  const q = QUALITY_LEVELS.includes(quality) ? quality : currentQuality;
  const palette = buildPalette(biome);
  const tasks = [
    () => {
      const painting = backgroundImage(biome);
      if (painting) prescaledPainting(painting, biome, w, h, palette, fxOff, q);
      else getStaticLayer(w, h, biome, palette, q);
    },
  ];
  if (!fxOff && q !== 'low') {
    tasks.push(
      () => { getDriftingNebula(w, h, biome, palette); },
      () => { getAmbientBackdropSprites(biome, palette); },
      () => { getForegroundSprites(biome, palette); },
    );
  }
  return tasks;
}

export function prewarmBackdrop(biome, width = 1280, height = 720, { quality = currentQuality, fxOff = false } = {}) {
  for (const task of createBackdropPrewarmTasks(biome, width, height, { quality, fxOff })) {
    task();
  }
  return getBackdropCacheInfo();
}

// ---------------------------------------------------------------------------
// Idle-Sliced Prewarm Queue (pure chunking helpers used by main.js after paint)
// ---------------------------------------------------------------------------

export function createPrewarmQueue(tasks = []) {
  return {
    tasks: Array.isArray(tasks) ? tasks.filter((fn) => typeof fn === 'function') : [],
    index: 0,
    done: false,
  };
}

export function runPrewarmSlice(queue, {
  maxTasks = 2,
  budgetMs = 6,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  deadline = null,
} = {}) {
  if (!queue || queue.done || queue.index >= queue.tasks.length) {
    if (queue) queue.done = true;
    return { ran: 0, remaining: 0, done: true };
  }
  const limit = Math.max(1, Math.floor(maxTasks || 1));
  const start = now();
  let ran = 0;
  while (queue.index < queue.tasks.length && ran < limit) {
    if (ran > 0) {
      if (deadline && typeof deadline.timeRemaining === 'function' && deadline.timeRemaining() <= 1) break;
      if (budgetMs > 0 && (now() - start) >= budgetMs) break;
    }
    const task = queue.tasks[queue.index++];
    try { task(); } catch { /* lazy caches cover if a prewarm task fails */ }
    ran += 1;
  }
  const remaining = Math.max(0, queue.tasks.length - queue.index);
  queue.done = remaining === 0;
  return { ran, remaining, done: queue.done };
}

export function scheduleIdlePrewarm(tasks, {
  maxTasksPerSlice = 2,
  budgetMs = 6,
  timeoutMs = 250,
  scheduleIdle = null,
  now = null,
  onComplete = null,
} = {}) {
  const queue = createPrewarmQueue(tasks);
  if (queue.tasks.length === 0) {
    queue.done = true;
    onComplete?.();
    return { queue, cancel() { queue.done = true; } };
  }
  let cancelled = false;
  let idleId = null;
  let timerId = null;
  const defaultSchedule = (cb) => {
    if (typeof requestIdleCallback === 'function') {
      idleId = requestIdleCallback((deadline) => { idleId = null; cb(deadline); }, { timeout: timeoutMs });
    } else {
      timerId = setTimeout(() => { timerId = null; cb(null); }, 16);
    }
  };
  const sched = typeof scheduleIdle === 'function' ? scheduleIdle : defaultSchedule;
  const step = (deadline) => {
    if (cancelled || queue.done) return;
    const res = runPrewarmSlice(queue, {
      maxTasks: maxTasksPerSlice,
      budgetMs,
      ...(now ? { now } : {}),
      deadline,
    });
    if (!res.done && !cancelled) sched(step);
    else if (res.done && !cancelled) onComplete?.();
  };
  sched(step);
  return {
    queue,
    cancel() {
      cancelled = true;
      queue.done = true;
      if (idleId !== null && typeof cancelIdleCallback === 'function') { cancelIdleCallback(idleId); idleId = null; }
      if (timerId !== null) { clearTimeout(timerId); timerId = null; }
    },
  };
}

// ---------------------------------------------------------------------------
// Adaptive Frame-Rate Warmup, Direct-Drop & Settled-Cap Policy (pure helpers)
// ---------------------------------------------------------------------------

export const RENDER_CAPS = [1.5, 1.25, 1.0, 0.85, 0.7];
// Floor at 1.15x logical so small Chinese HUD labels stay crisp even at cap 0.7
// (at 1920x1080 dsf=2: 1472x828 = 1.22M px vs 1280x720 = 0.92M px before, still
// 51.7% of cap 1.5's 2048x1152 = 2.36M px).
export const HUD_LOGICAL_CAP_MIN = 1.15;
export const HUD_LOGICAL_CAP_MAX = 1.6;
export const HUD_LOGICAL_CAP_RATIO = 1.25;

export function hudLogicalCap(renderCap) {
  if (!Number.isFinite(renderCap) || renderCap <= 0) return HUD_LOGICAL_CAP_MIN;
  return Math.min(HUD_LOGICAL_CAP_MAX, Math.max(HUD_LOGICAL_CAP_MIN, renderCap * HUD_LOGICAL_CAP_RATIO));
}
export const WARMUP_DURATION_SEC = 30;
export const WARMUP_CAP = 1.0;
export const WARMUP_CAP_IDX = RENDER_CAPS.indexOf(WARMUP_CAP);
export const DEFAULT_CAP_IDX = RENDER_CAPS.indexOf(1.25);
export const DIRECT_DROP_085_IDX = RENDER_CAPS.indexOf(0.85);
export const DIRECT_DROP_070_IDX = RENDER_CAPS.indexOf(0.7);
export const DIRECT_DROP_085_MS = 26;
export const DIRECT_DROP_070_MS = 30;
export const DIRECT_DROP_HOLD_SEC = 0.3;

export const SETTLED_CAP_STORAGE_KEY = 'voidbloom-perf-cap-v1';
export const SETTLED_CAP_VERSION = 1;

export function serializeSettledCap(cap) {
  if (typeof cap !== 'number' || !RENDER_CAPS.includes(cap)) return null;
  return JSON.stringify({ v: SETTLED_CAP_VERSION, cap });
}

export function parseSettledCap(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.v !== SETTLED_CAP_VERSION) return null;
    if (typeof parsed.cap !== 'number' || !RENDER_CAPS.includes(parsed.cap)) return null;
    return parsed.cap;
  } catch {
    return null;
  }
}

export function loadSettledCap(storage = null) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store || typeof store.getItem !== 'function') return null;
    return parseSettledCap(store.getItem(SETTLED_CAP_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveSettledCap(cap, { capLocked = false, shotMode = false, storage = null } = {}) {
  if (capLocked || shotMode) return false;
  const payload = serializeSettledCap(cap);
  if (!payload) return false;
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store || typeof store.setItem !== 'function') return false;
    store.setItem(SETTLED_CAP_STORAGE_KEY, payload);
    return true;
  } catch {
    return false;
  }
}

export function resolveInitialCapIdx({
  capParam = null,
  shotMode = false,
  settledCap = null,
} = {}) {
  const capNum = capParam === null || capParam === '' ? NaN : Number(capParam);
  if (RENDER_CAPS.includes(capNum)) return RENDER_CAPS.indexOf(capNum);
  if (shotMode) return DEFAULT_CAP_IDX;
  // Slow devices that previously settled at 0.85 or 0.7 start there immediately
  // so they do not re-suffer a rough opening on every page load; devices that
  // settled at >=1.0 still begin at the conservative 1.0 warmup cap.
  if (typeof settledCap === 'number' && RENDER_CAPS.includes(settledCap) && settledCap < WARMUP_CAP) {
    return RENDER_CAPS.indexOf(settledCap);
  }
  return WARMUP_CAP_IDX;
}

export function resolveInitialPerfConfig({
  capParam = null,
  qualityParam = null,
  shotMode = false,
  settledCap = null,
  storage = null,
} = {}) {
  const capNum = capParam === null || capParam === '' ? NaN : Number(capParam);
  const capLocked = RENDER_CAPS.includes(capNum);
  const qualityLocked = QUALITY_LEVELS.includes(qualityParam);
  const effectiveSettled = settledCap !== null
    ? settledCap
    : (storage ? loadSettledCap(storage) : null);

  const renderCapIdx = resolveInitialCapIdx({
    capParam,
    shotMode,
    settledCap: effectiveSettled,
  });

  let quality;
  if (qualityLocked) quality = qualityParam;
  else if (shotMode) quality = 'high';
  else quality = 'medium';

  return {
    renderCapIdx,
    cap: RENDER_CAPS[renderCapIdx],
    capLocked,
    quality,
    qualityLocked,
    settledCap: effectiveSettled,
  };
}

export function createAdaptiveCapState(initialCapIdx = WARMUP_CAP_IDX) {
  return {
    capIdx: Math.max(0, Math.min(RENDER_CAPS.length - 1, initialCapIdx)),
    frameEma: 16.7,
    menuEma: 16.7,
    cooldown: 0,
    slowTime: 0,
    fastTime: 0,
    drop26Time: 0,
    drop30Time: 0,
    menuDrop26Time: 0,
    menuDrop30Time: 0,
  };
}

export function stepAdaptiveCap(state, frameMs, {
  playing = false,
  menu = undefined,
  runTime = 0,
  capLocked = false,
  shotMode = false,
} = {}) {
  const inWarmup = (runTime || 0) < WARMUP_DURATION_SEC;
  if (capLocked || shotMode) {
    return { ...state, changed: false, inWarmup: false };
  }
  if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs >= 250) {
    return { ...state, changed: false, inWarmup };
  }

  let capIdx = state.capIdx;
  let frameEma = state.frameEma ?? 16.7;
  let menuEma = state.menuEma ?? 16.7;
  let cooldown = state.cooldown ?? 0;
  let slowTime = state.slowTime ?? 0;
  let fastTime = state.fastTime ?? 0;
  let drop26Time = state.drop26Time ?? 0;
  let drop30Time = state.drop30Time ?? 0;
  let menuDrop26Time = state.menuDrop26Time ?? 0;
  let menuDrop30Time = state.menuDrop30Time ?? 0;
  let changed = false;

  const dt = frameMs / 1000;
  const maxIdx = RENDER_CAPS.length - 1;

  if (!playing) {
    // Menu / non-playing state:
    // Allow direct-drop ONLY via an isolated menuEma so a cold slow device
    // (e.g. >26ms/>30ms on the title screen) drops to 0.85/0.7 before combat
    // begins, while fast menu frames NEVER raise cap and NEVER pull gameplay
    // frameEma down (preventing false upgrades or delayed combat drops).
    const allowMenuDrop = menu === undefined ? true : Boolean(menu);
    slowTime = 0;
    fastTime = 0;
    drop26Time = 0;
    drop30Time = 0;
    cooldown = Math.max(0, cooldown - dt);

    if (allowMenuDrop) {
      menuEma = menuEma * (1 - 0.14) + frameMs * 0.14;
      if (cooldown <= 0) {
        menuDrop30Time = menuEma > DIRECT_DROP_070_MS ? menuDrop30Time + dt : 0;
        menuDrop26Time = menuEma > DIRECT_DROP_085_MS ? menuDrop26Time + dt : 0;
        if (menuEma > DIRECT_DROP_070_MS && menuDrop30Time >= DIRECT_DROP_HOLD_SEC && capIdx < DIRECT_DROP_070_IDX) {
          capIdx = DIRECT_DROP_070_IDX;
          cooldown = 1.5;
          menuDrop26Time = 0;
          menuDrop30Time = 0;
          changed = true;
        } else if (menuEma > DIRECT_DROP_085_MS && menuEma <= DIRECT_DROP_070_MS
          && menuDrop26Time >= DIRECT_DROP_HOLD_SEC && capIdx < DIRECT_DROP_085_IDX) {
          capIdx = DIRECT_DROP_085_IDX;
          cooldown = 1.5;
          menuDrop26Time = 0;
          menuDrop30Time = 0;
          changed = true;
        }
      } else {
        menuDrop26Time = 0;
        menuDrop30Time = 0;
      }
    } else {
      menuDrop26Time = 0;
      menuDrop30Time = 0;
    }

    return {
      capIdx, frameEma, menuEma, cooldown, slowTime, fastTime,
      drop26Time, drop30Time, menuDrop26Time, menuDrop30Time,
      changed, inWarmup,
    };
  }

  // Playing state: clear menu tracking so menu spikes never bleed into gameplay.
  menuEma = 16.7;
  menuDrop26Time = 0;
  menuDrop30Time = 0;

  const minCapIdx = inWarmup ? WARMUP_CAP_IDX : 0;

  if (inWarmup && capIdx < WARMUP_CAP_IDX) {
    capIdx = WARMUP_CAP_IDX;
    cooldown = Math.max(cooldown, 0.5);
    slowTime = 0;
    fastTime = 0;
    drop26Time = 0;
    drop30Time = 0;
    changed = true;
  }

  const emaAlpha = inWarmup ? 0.12 : 0.08;
  frameEma = frameEma * (1 - emaAlpha) + frameMs * emaAlpha;
  cooldown = Math.max(0, cooldown - dt);

  const directDropCooldown = inWarmup ? 1.5 : 2.5;
  const slowCooldown = inWarmup ? 1.2 : 2.5;
  const slowHoldSec = inWarmup ? 0.35 : 0.5;

  if (cooldown > 0) {
    drop26Time = 0;
    drop30Time = 0;
    slowTime = 0;
    fastTime = 0;
  } else {
    drop30Time = frameEma > DIRECT_DROP_070_MS ? drop30Time + dt : 0;
    drop26Time = frameEma > DIRECT_DROP_085_MS ? drop26Time + dt : 0;
    const pendingDirectDrop = (frameEma > DIRECT_DROP_070_MS && capIdx < DIRECT_DROP_070_IDX)
      || (frameEma > DIRECT_DROP_085_MS && capIdx < DIRECT_DROP_085_IDX);

    if (frameEma > DIRECT_DROP_070_MS && drop30Time >= DIRECT_DROP_HOLD_SEC && capIdx < DIRECT_DROP_070_IDX) {
      capIdx = DIRECT_DROP_070_IDX;
      cooldown = directDropCooldown;
      slowTime = 0;
      fastTime = 0;
      drop26Time = 0;
      drop30Time = 0;
      changed = true;
    } else if (frameEma > DIRECT_DROP_085_MS && frameEma <= DIRECT_DROP_070_MS
      && drop26Time >= DIRECT_DROP_HOLD_SEC && capIdx < DIRECT_DROP_085_IDX) {
      capIdx = DIRECT_DROP_085_IDX;
      cooldown = directDropCooldown;
      slowTime = 0;
      fastTime = 0;
      drop26Time = 0;
      drop30Time = 0;
      changed = true;
    } else if (frameEma > 19) {
      slowTime += dt;
      fastTime = 0;
      if (!pendingDirectDrop && slowTime >= slowHoldSec && capIdx < maxIdx) {
        capIdx += 1;
        cooldown = slowCooldown;
        slowTime = 0;
        drop26Time = 0;
        drop30Time = 0;
        changed = true;
      }
    } else if (frameEma < 14 && capIdx > minCapIdx) {
      // Upgrade path: only sustained headroom (<14ms for 10s) raises one tier;
      // warmup expiry alone never raises cap.
      fastTime += dt;
      slowTime = 0;
      if (fastTime >= 10) {
        capIdx -= 1;
        cooldown = 10;
        fastTime = 0;
        changed = true;
      }
    } else {
      slowTime = Math.max(0, slowTime - dt);
      fastTime = 0;
    }
  }

  return {
    capIdx, frameEma, menuEma, cooldown, slowTime, fastTime,
    drop26Time, drop30Time, menuDrop26Time, menuDrop30Time,
    changed, inWarmup,
  };
}

// ---------------------------------------------------------------------------
// Adaptive Frame-Rate Quality Monitor (used by main.js)
// ---------------------------------------------------------------------------

export class QualityMonitor {
  constructor({
    initial = 'high',
    downgradeMs = 20,
    upgradeMs = 17.5,
    downgradeHoldSec = 0.8,
    upgradeHoldSec = 8.0,
    cooldownSec = 2.5,
  } = {}) {
    this.level = QUALITY_LEVELS.includes(initial) ? initial : 'high';
    this.downgradeMs = downgradeMs;
    this.upgradeMs = upgradeMs;
    this.downgradeHoldSec = downgradeHoldSec;
    this.upgradeHoldSec = upgradeHoldSec;
    this.cooldownSec = cooldownSec;
    this.emaMs = 16.67;
    this.slowSec = 0;
    this.fastSec = 0;
    this.cooldown = 0;
  }

  sample(frameMs, { allowUpgrade = true } = {}) {
    // Ignore tab switches, pauses, or invalid deltas
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) return null;
    const dtSec = frameMs / 1000;
    this.emaMs = this.emaMs * 0.9 + frameMs * 0.1;

    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - dtSec);
      return null;
    }

    const idx = QUALITY_LEVELS.indexOf(this.level);
    if (this.emaMs > this.downgradeMs && idx > 0) {
      this.slowSec += dtSec;
      this.fastSec = 0;
      if (this.slowSec >= this.downgradeHoldSec) {
        this.level = QUALITY_LEVELS[idx - 1];
        this.slowSec = 0;
        this.cooldown = this.cooldownSec;
        return this.level;
      }
    } else if (allowUpgrade && this.emaMs < this.upgradeMs && idx < QUALITY_LEVELS.length - 1) {
      this.fastSec += dtSec;
      this.slowSec = 0;
      if (this.fastSec >= this.upgradeHoldSec) {
        this.level = QUALITY_LEVELS[idx + 1];
        this.fastSec = 0;
        this.cooldown = this.cooldownSec;
        return this.level;
      }
    } else {
      this.slowSec = Math.max(0, this.slowSec - dtSec * 0.5);
      this.fastSec = allowUpgrade ? Math.max(0, this.fastSec - dtSec * 0.5) : 0;
    }
    return null;
  }
}
