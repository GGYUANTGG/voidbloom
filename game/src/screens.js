// Full-screen states drawn over the world: title, how to play, pause, the
// level-up draft, game over and victory. Each returns its clickable buttons
// so main.js can route mouse clicks without knowing the layout.

import { ICON_COLOR, drawIcon, traceCutDiamond } from './icons.js?v=20270101c';
import { getSettings } from './settings.js?v=20270101c';
import { MODES, ACHIEVEMENTS, CODEX_ENEMIES, getStats } from './meta.js?v=20270101c';
import { SCHOOLS, EVOLUTION_NAMES, evolutionStage } from './builds.js?v=20270101c';
import { sprite, spriteWhite } from './painted.js?v=20270101c';
import { formatBuildSummary } from './world.js?v=20270101c';
import { FORMS, FORM_ORDER, resolveFormId } from './weapons.js?v=20270101c';
import { L } from './i18n.js?v=20270101c';
import { getQuality } from './backdrop.js?v=20270101c';
import { measureTextCached } from './hud.js?v=20270101c';

// UI language: settings.language switches main-menu/settings/codex chrome.
// (Ability/enemy names stay bilingual by design.)
export function t(zh, en) { return getSettings().language === 'en' ? en : zh; }

const MODE_ORDER = [
  { id: 'standard', label: '标准 Standard', short: '标准', accent: '#8b7cff' },
  { id: 'endless', label: '无尽 Endless', short: '无尽', accent: '#a855f7' },
  { id: 'challenge', label: '挑战 Challenge', short: '挑战', accent: '#f59e0b' },
  { id: 'practice', label: '练习 Practice', short: '练习', accent: '#38bdf8' },
];

const PRACTICE_WAVES = [
  { wave: 1, label: 'W1 · Lv.1' },
  { wave: 3, label: 'W3 虚空之眼' },
  { wave: 5, label: 'W5 深渊母体' },
  { wave: 8, label: 'W8 熔核巨兽' },
  { wave: 10, label: 'W10 终焉之花' },
];

const BOSS_CODEX = [
  ['void-eye', '虚空之眼'],
  ['abyss-mother', '深渊母体'],
  ['magma-beast', '熔核巨兽'],
  ['final-bloom', '终焉之花'],
];

const silhouetteCache = new Map();
function getDarkSilhouette(id) {
  if (silhouetteCache.has(id)) return silhouetteCache.get(id);
  const w = spriteWhite(id);
  if (!w || typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w.width;
  c.height = w.height;
  const g = c.getContext('2d');
  g.drawImage(w, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#312e54';
  g.fillRect(0, 0, c.width, c.height);
  silhouetteCache.set(id, c);
  return c;
}

function formatRunTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const wrapCacheByCtx = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
const screenGradCacheByCtx = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

function getScreenGradMap(ctx) {
  if (!screenGradCacheByCtx || !ctx) return null;
  let map = screenGradCacheByCtx.get(ctx);
  if (!map) { map = new Map(); screenGradCacheByCtx.set(ctx, map); }
  if (map.size > 128) map.clear();
  return map;
}

function drawWrappedCJK(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const str = String(text || '');
  if (!str) return 0;
  let lines = null;
  let map = null;
  const cacheKey = `${ctx.font || ''}\0${Math.round(maxWidth)}\0${maxLines}\0${str}`;
  if (wrapCacheByCtx && ctx) {
    map = wrapCacheByCtx.get(ctx);
    if (!map) { map = new Map(); wrapCacheByCtx.set(ctx, map); }
    lines = map.get(cacheKey);
  }
  if (!lines) {
    lines = [];
    let line = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      const next = line + ch;
      if (measureTextCached(ctx, next) <= maxWidth || !line) {
        line = next;
      } else {
        lines.push(line);
        line = ch;
        if (lines.length >= maxLines - 1) {
          let rest = line + str.slice(i + 1);
          while (rest.length > 1 && measureTextCached(ctx, `${rest}…`) > maxWidth) rest = rest.slice(0, -1);
          line = rest.length < str.slice(i).length ? `${rest}…` : rest;
          break;
        }
      }
    }
    if (line) lines.push(line);
    if (map) {
      if (map.size >= 256) map.clear();
      map.set(cacheKey, lines);
    }
  }
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, y + i * lineHeight, maxWidth);
  }
  return lines.length;
}

const RARITY_STYLES = {
  common:    { color: '#94a3b8', label: 'COMMON' },
  uncommon:  { color: '#4ade80', label: 'UNCOMMON' },
  rare:      { color: '#38bdf8', label: 'RARE' },
  epic:      { color: '#c084fc', label: 'EPIC' },
  legendary: { color: '#fbbf24', label: 'LEGENDARY' },
  mythic:    { color: '#f472b6', label: 'MYTHIC' },
  fusion:    { color: '#fde047', label: 'FUSION' },
};

// Frame-rate independent animation state for level-up draft (world.time pauses in levelup).
const draftAnim = {
  choicesRef: null,
  startMs: 0,
  lastMs: 0,
  hoverT: [],
};

function isScreenshotMode() {
  try {
    return typeof window !== 'undefined'
      && Boolean(window.location && new URLSearchParams(window.location.search).has('shot'));
  } catch {
    return false;
  }
}

function nowMs() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

function parseHexRgb(hex, fallback = [165, 180, 252]) {
  if (typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || fallback[0],
      parseInt(clean[1] + clean[1], 16) || fallback[1],
      parseInt(clean[2] + clean[2], 16) || fallback[2],
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || fallback[0],
      parseInt(clean.slice(2, 4), 16) || fallback[1],
      parseInt(clean.slice(4, 6), 16) || fallback[2],
    ];
  }
  return fallback;
}

function rgbaStr(rgb, a) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function easeOutCubic(t) {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeOutBack(t) {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.35;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function getFusionHint(choice) {
  if (!choice) return '';
  if (typeof choice.fusionHint === 'string' && choice.fusionHint.trim()) return choice.fusionHint.trim();
  if (typeof choice.fusionText === 'string' && choice.fusionText.trim()) return choice.fusionText.trim();
  if (typeof choice.fusion === 'string' && choice.fusion.trim()) return choice.fusion.trim();
  if (choice.fusion && typeof choice.fusion === 'object') {
    if (choice.fusion.text) return String(choice.fusion.text).trim();
    const partner = choice.fusion.with || choice.fusion.partner || choice.fusion.requires;
    const result = choice.fusion.result || choice.fusion.into || choice.fusion.name;
    if (partner && result) return `Fusion: + ${partner} → ${result}`;
    if (partner) return `Fuses with ${partner}`;
    if (result) return `Fusion → ${result}`;
  }
  if (typeof choice.synergy === 'string' && choice.synergy.trim()) return choice.synergy.trim();
  return '';
}

function resolveCardRarity(choice, fusionHint) {
  const raw = typeof choice?.rarity === 'string' ? choice.rarity.toLowerCase().trim() : '';
  if (raw && RARITY_STYLES[raw]) {
    return {
      color: RARITY_STYLES[raw].color,
      label: RARITY_STYLES[raw].label,
    };
  }
  const color = choice?.color || '#a5b4fc';
  if (fusionHint) return { color, label: 'FUSION' };
  if (choice?.kind === 'weapon') {
    if (/new/i.test(choice.text || '')) return { color, label: 'NEW RELIC' };
    if (/→\s*5/.test(choice.text || '')) return { color, label: 'ASCENDED' };
    return { color, label: 'RELIC' };
  }
  return { color, label: 'BOON' };
}

function panel(ctx, world, alpha = 0.66) {
  ctx.fillStyle = `rgba(5, 4, 14, ${alpha})`;
  ctx.fillRect(0, 0, world.width, world.height);
}

// Fully opaque deep-space backplate (alpha 1.0 base + subtle radial lift) so
// zero battlefield entities, bullets, or lasers bleed behind upgrade/pause UI.
export function drawOpaqueBackplate(ctx, world) {
  const { width, height } = world;
  const cx = width / 2;
  const cy = height * 0.5;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#04030c';
  ctx.fillRect(0, 0, width, height);
  const gMap = getScreenGradMap(ctx);
  const key = `bp|${width}x${height}`;
  let lift = gMap?.get(key);
  if (!lift) {
    lift = ctx.createRadialGradient(
      cx, cy, Math.min(width, height) * 0.08,
      cx, cy, Math.max(width, height) * 0.72,
    );
    lift.addColorStop(0, 'rgba(28, 18, 62, 0.42)');
    lift.addColorStop(0.55, 'rgba(12, 8, 30, 0.18)');
    lift.addColorStop(1, 'rgba(4, 3, 12, 0)');
    gMap?.set(key, lift);
  }
  ctx.fillStyle = lift;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

// Cut-corner octagon button: 45-degree clipped corners, dark glass fill,
// accent edge, small petal notch on the left when hovered. No web-button
// rounded rectangles anywhere in the menus.
function cutRect(ctx, x, y, w, h, cut) {
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
}

// Dark crystal relic card silhouette: chamfered shoulders, subtle top crown
// facet and pointed lower keel.
function crystalCardPath(ctx, x, y, w, h, cut = 18, crown = 7) {
  const cx = x + w * 0.5;
  const cw = Math.min(w * 0.24, 38);
  ctx.beginPath();
  ctx.moveTo(x + cut, y + crown);
  ctx.lineTo(cx - cw, y + crown);
  ctx.lineTo(cx - cw + crown, y);
  ctx.lineTo(cx + cw - crown, y);
  ctx.lineTo(cx + cw, y + crown);
  ctx.lineTo(x + w - cut, y + crown);
  ctx.lineTo(x + w, y + crown + cut);
  ctx.lineTo(x + w, y + h - cut - crown * 0.6);
  ctx.lineTo(x + w - cut, y + h - crown * 0.6);
  ctx.lineTo(cx + cw * 0.55, y + h - crown * 0.6);
  ctx.lineTo(cx, y + h + crown * 0.55);
  ctx.lineTo(cx - cw * 0.55, y + h - crown * 0.6);
  ctx.lineTo(x + cut, y + h - crown * 0.6);
  ctx.lineTo(x, y + h - cut - crown * 0.6);
  ctx.lineTo(x, y + crown + cut);
  ctx.closePath();
}

// Passive boon 2dp geometric crystal icons (matching icons.js grammar).
function drawPassiveIcon(ctx, id, x, y, size, color, accent) {
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 24;
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.fillStyle = accent;
  ctx.lineWidth = 2;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  if (id === 'swift') {
    // Twin wind chevrons + leading diamond
    ctx.beginPath();
    ctx.moveTo(-7.5, -5.5); ctx.lineTo(-1.5, 0); ctx.lineTo(-7.5, 5.5);
    ctx.moveTo(-1, -7); ctx.lineTo(6.5, 0); ctx.lineTo(-1, 7);
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(5.5, -4); ctx.lineTo(9.5, 0); ctx.lineTo(5.5, 4);
    ctx.stroke();
  } else if (id === 'magnet') {
    // Angular crystal horseshoe + pull pips
    ctx.beginPath();
    ctx.moveTo(-6.5, -7); ctx.lineTo(-6.5, 2.5); ctx.lineTo(-2.5, 7);
    ctx.lineTo(2.5, 7); ctx.lineTo(6.5, 2.5); ctx.lineTo(6.5, -7);
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-8.5, -7); ctx.lineTo(-4.5, -7);
    ctx.moveTo(4.5, -7); ctx.lineTo(8.5, -7);
    ctx.moveTo(0, -8.5); ctx.lineTo(0, -3.5);
    ctx.stroke();
  } else if (id === 'thorns') {
    // Faceted crystal armor shield
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(7.5, -5);
    ctx.lineTo(6.5, 3);
    ctx.lineTo(0, 9);
    ctx.lineTo(-6.5, 3);
    ctx.lineTo(-7.5, -5);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -5); ctx.lineTo(0, 5);
    ctx.moveTo(-3.8, -1); ctx.lineTo(3.8, -1);
    ctx.stroke();
  } else if (id === 'regen') {
    // Faceted sap droplet + rising cross glint
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.5, 1.5);
    ctx.lineTo(3.5, 7.5);
    ctx.lineTo(-3.5, 7.5);
    ctx.lineTo(-6.5, 1.5);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -1.5); ctx.lineTo(0, 4.5);
    ctx.moveTo(-3, 1.5); ctx.lineTo(3, 1.5);
    ctx.stroke();
  } else if (id === 'power') {
    // Radiant crystal sun diamond + flare spikes
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(5.5, 0); ctx.lineTo(0, 8.5); ctx.lineTo(-5.5, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-9, 0); ctx.lineTo(-6.5, 0);
    ctx.moveTo(6.5, 0); ctx.lineTo(9, 0);
    ctx.moveTo(-6.5, -6.5); ctx.lineTo(-4.2, -4.2);
    ctx.moveTo(6.5, -6.5); ctx.lineTo(4.2, -4.2);
    ctx.moveTo(-6.5, 6.5); ctx.lineTo(-4.2, 4.2);
    ctx.moveTo(6.5, 6.5); ctx.lineTo(4.2, 4.2);
    ctx.stroke();
  } else if (id === 'crit') {
    // Precision diamond reticle + sharp thorn strike
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(8.5, 0); ctx.lineTo(0, 8.5); ctx.lineTo(-8.5, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -10.5); ctx.lineTo(0, -5);
    ctx.moveTo(0, 5); ctx.lineTo(0, 10.5);
    ctx.moveTo(-10.5, 0); ctx.lineTo(-5, 0);
    ctx.moveTo(5, 0); ctx.lineTo(10.5, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -2.5); ctx.lineTo(2.5, 0); ctx.lineTo(0, 2.5); ctx.lineTo(-2.5, 0);
    ctx.closePath();
    ctx.fill();
  } else if (id === 'vitality') {
    // Faceted crystal heart-root
    ctx.beginPath();
    ctx.moveTo(0, 8.5);
    ctx.lineTo(-8, 0.5);
    ctx.lineTo(-7, -5.5);
    ctx.lineTo(-3, -7.5);
    ctx.lineTo(0, -4.2);
    ctx.lineTo(3, -7.5);
    ctx.lineTo(7, -5.5);
    ctx.lineTo(8, 0.5);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -1.5); ctx.lineTo(0, 4.5);
    ctx.moveTo(-3, 1.5); ctx.lineTo(3, 1.5);
    ctx.stroke();
  } else {
    // Generic arcane crystal sigil fallback
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(6.5, -2.5); ctx.lineTo(4.5, 7.5);
    ctx.lineTo(-4.5, 7.5); ctx.lineTo(-6.5, -2.5);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -3.5); ctx.lineTo(3, 0); ctx.lineTo(0, 3.5); ctx.lineTo(-3, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// Pure UI baseline constants (exported for unit tests).
export const ICON_BACKING_DISC_COLOR = '#070614';
export const SETTLEMENT_LABEL_FONT_PX = 12.5;

function drawTitlePetalSignature(ctx, cx, logoY, titleW, compact) {
  const halfW = titleW * 0.5;
  const s = compact ? 0.72 : 1;
  const midY = logoY - (compact ? 14 : 22);
  const flankGap = compact ? 14 : 22;

  ctx.save();
  // Symmetrical flanking petal glyphs (pure canvas bezier curves, zero fonts).
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(cx + dir * (halfW + flankGap), midY);
    ctx.scale(dir * s, s);

    // Outer cupped void petal
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(10, -14, 28, -16, 38, -2);
    ctx.bezierCurveTo(28, 12, 10, 12, 0, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(192, 132, 252, 0.24)';
    ctx.fill();
    ctx.strokeStyle = '#d8b4fe';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Inner bright spear petal
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.bezierCurveTo(12, -6, 22, -6, 29, -1);
    ctx.bezierCurveTo(22, 5, 12, 5, 3, 0);
    ctx.closePath();
    ctx.fillStyle = '#f5d0fe';
    ctx.fill();

    // Upper/lower delicate accent filaments
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.78)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-4, -9);
    ctx.quadraticCurveTo(8, -18, 22, -16);
    ctx.moveTo(-4, 9);
    ctx.quadraticCurveTo(8, 16, 20, 14);
    ctx.stroke();

    // Diamond seed pip at outer tip
    ctx.fillStyle = '#67e8f9';
    ctx.beginPath();
    ctx.moveTo(43, -2);
    ctx.lineTo(47, 1.5);
    ctx.lineTo(43, 5);
    ctx.lineTo(39, 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Crown 3-petal blossom sigil centered above title
  const crownY = logoY - (compact ? 35 : 54);
  if (crownY >= 8) {
    ctx.save();
    ctx.translate(cx, crownY);
    ctx.scale(s, s);
    // Hairline horizontal wings
    ctx.strokeStyle = 'rgba(196, 181, 253, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-56, 0); ctx.lineTo(-16, 0);
    ctx.moveTo(16, 0); ctx.lineTo(56, 0);
    ctx.stroke();

    for (const ang of [-0.62, 0, 0.62]) {
      ctx.save();
      ctx.rotate(ang);
      const len = ang === 0 ? 12 : 9.5;
      const wid = ang === 0 ? 4.4 : 3.4;
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.bezierCurveTo(wid, -len * 0.35, wid * 0.8, -len * 0.85, 0, -len);
      ctx.bezierCurveTo(-wid * 0.8, -len * 0.85, -wid, -len * 0.35, 0, 2);
      ctx.closePath();
      ctx.fillStyle = ang === 0 ? '#f5d0fe' : 'rgba(192, 132, 252, 0.68)';
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawMedallion(ctx, choice, cx, cy, r, accentColor, accentRgb, hoverT, timeSec, fxOff) {
  ctx.save();
  ctx.translate(cx, cy);

  // Radial crystal aura behind medallion
  const gMap = getScreenGradMap(ctx);
  if (!fxOff) {
    const hoverQ = Math.round(hoverT * 10);
    const auraR = r * (1.75 + (hoverQ * 0.1) * 0.35);
    const auraKey = `aura|${accentColor}|${r}|${hoverQ}`;
    let aura = gMap?.get(auraKey);
    if (!aura) {
      const h = hoverQ * 0.1;
      aura = ctx.createRadialGradient(0, 0, r * 0.25, 0, 0, auraR);
      aura.addColorStop(0, rgbaStr(accentRgb, 0.32 + h * 0.2));
      aura.addColorStop(0.55, rgbaStr(accentRgb, 0.10 + h * 0.08));
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      gMap?.set(auraKey, aura);
    }
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, auraR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle rotating outer arcane ring ticks on hover
  ctx.save();
  ctx.rotate(hoverT > 0.02 && !fxOff ? timeSec * 0.45 : 0);
  const ringR = r * 1.18;
  ctx.strokeStyle = rgbaStr(accentRgb, 0.38 + hoverT * 0.42);
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, a - 0.34, a + 0.34);
    ctx.stroke();
  }
  // Four cardinal diamond pips
  ctx.fillStyle = rgbaStr(accentRgb, 0.65 + hoverT * 0.35);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const px = Math.cos(a) * (ringR + 1.5);
    const py = Math.sin(a) * (ringR + 1.5);
    ctx.beginPath();
    ctx.moveTo(px, py - 2.6);
    ctx.lineTo(px + 2.6, py);
    ctx.lineTo(px, py + 2.6);
    ctx.lineTo(px - 2.6, py);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Outer chamfered crystal diamond bezel
  traceCutDiamond(ctx, 0, 0, r, r * 0.24);
  const bezelKey = `bezel|${r}`;
  let bezelGrad = gMap?.get(bezelKey);
  if (!bezelGrad) {
    bezelGrad = ctx.createLinearGradient(-r, -r, r, r);
    bezelGrad.addColorStop(0, '#1e1b38');
    bezelGrad.addColorStop(0.5, '#0b0a1c');
    bezelGrad.addColorStop(1, '#181432');
    gMap?.set(bezelKey, bezelGrad);
  }
  ctx.fillStyle = bezelGrad;
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.8 + hoverT * 0.7;
  ctx.stroke();

  // Inner recessed dark socket + high-contrast circular dark backing disc for greyscale readability
  traceCutDiamond(ctx, 0, 0, r * 0.82, r * 0.19);
  ctx.fillStyle = 'rgba(5, 4, 14, 0.94)';
  ctx.fill();
  ctx.strokeStyle = rgbaStr(accentRgb, 0.32 + hoverT * 0.3);
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
  ctx.fillStyle = ICON_BACKING_DISC_COLOR;
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Draw crisp icon inside medallion
  const iconName = choice.icon || choice.id;
  const iconSize = Math.round(r * 0.92);
  const drawn = drawIcon(ctx, iconName, 0, 0, iconSize, {
    color: ICON_COLOR,
    accent: accentColor,
    lineWidth: 2,
  });
  if (!drawn) {
    drawPassiveIcon(ctx, iconName, 0, 0, iconSize, ICON_COLOR, accentColor);
  }

  ctx.restore();
}

function drawWrappedText(ctx, text, cx, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const lines = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${line} ${words[i]}`;
    if (measureTextCached(ctx, test) <= maxWidth) {
      line = test;
    } else {
      lines.push(line);
      line = words[i];
      if (lines.length >= maxLines - 1) {
        if (i + 1 < words.length) line = `${line} ${words.slice(i + 1).join(' ')}`;
        break;
      }
    }
  }
  lines.push(line);
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], cx, y + i * lineHeight, maxWidth);
  }
  return lines.length;
}

function button(ctx, world, x, y, w, h, label, action, accent = '#8b7cff', opts = {}) {
  const hover = world.mouseX >= x && world.mouseX <= x + w && world.mouseY >= y && world.mouseY <= y + h;
  const active = Boolean(opts.active);
  const cut = Math.min(12, Math.floor(h * 0.28));
  const rgb = parseHexRgb(accent);
  cutRect(ctx, x, y, w, h, cut);
  ctx.fillStyle = hover ? accent : (active ? rgbaStr(rgb, 0.28) : 'rgba(14,22,38,0.88)');
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = hover ? 2.2 : (active ? 2.1 : 1.4);
  ctx.stroke();
  cutRect(ctx, x + 4, y + 4, w - 8, h - 8, Math.max(4, cut - 3));
  ctx.strokeStyle = hover ? 'rgba(255,255,255,0.55)' : (active ? rgbaStr(rgb, 0.65) : 'rgba(196,181,253,0.25)');
  ctx.lineWidth = 1;
  ctx.stroke();
  if (hover || active) {
    ctx.save();
    ctx.translate(x + Math.min(16, w * 0.12), y + h / 2);
    ctx.rotate(0.7);
    ctx.fillStyle = hover ? '#ffffff' : accent;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.bezierCurveTo(4, -2, 4, 3, 0, 6);
    ctx.bezierCurveTo(-4, 3, -4, -2, 0, -6);
    ctx.fill();
    ctx.restore();
  }
  const fontSize = opts.fontSize || (h <= 36 ? 13 : 16);
  ctx.fillStyle = hover ? '#ffffff' : (active ? '#ffffff' : '#e8e3d5');
  ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(L(label), x + w / 2, y + h / 2 + Math.round(fontSize * 0.35), w - 20);
  world.buttons.push({ x, y, w, h, action });
}

function statsLine(ctx, world, cx, y) {
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'center';
  ctx.fillText(
    `Score ${world.score} · Wave ${world.wave} · ${world.kills} kills · Level ${world.player.level} · Best ${world.best}`,
    cx, y,
  );
}

// Animated miniature canvas preview for each starting form on the title screen.
function drawFormPreview(ctx, formId, cx, cy, halfW, halfH, timeSec, fxOff) {
  const t = fxOff ? 0.45 : timeSec;
  ctx.save();
  ctx.translate(cx, cy);
  if (formId === 'pulse') {
    // Warden emitter crystal on left + firing energy dots streaming right
    const ex = -halfW * 0.56;
    ctx.strokeStyle = '#fde68a';
    ctx.fillStyle = '#fef9c3';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(ex - 6, 0); ctx.lineTo(ex, -5); ctx.lineTo(ex + 6, 0); ctx.lineTo(ex, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const span = Math.max(24, halfW * 1.12);
    for (let k = 0; k < 4; k++) {
      const u = (t * 1.65 + k * 0.25) % 1;
      const dx = ex + 9 + u * span;
      const dy = (k % 2 === 0 ? -1 : 1) * (u * 2.2);
      const alpha = u < 0.82 ? 1 : (1 - u) / 0.18;
      ctx.globalAlpha = Math.max(0.15, alpha);
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(dx, dy, 2.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(dx + 0.8, dy, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (formId === 'prism') {
    // Prism bud crystal on left + sweeping piercing laser beam
    const ex = -halfW * 0.54;
    const sweep = Math.sin(t * 2.1) * 0.36;
    const len = Math.max(30, halfW * 1.16);
    const tx = ex + Math.cos(sweep) * len;
    const ty = Math.sin(sweep) * len;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(240, 171, 252, 0.35)';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(ex + 3, 0); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = '#f0abfc';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(ex + 3, 0); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(ex + 3, 0); ctx.lineTo(tx, ty); ctx.stroke();
    // Emitter crystal
    ctx.fillStyle = '#f5d0fe';
    ctx.strokeStyle = '#f0abfc';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ex - 5, 5); ctx.lineTo(ex, -6); ctx.lineTo(ex + 5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // Ring seed core + dashed orbit track + 3 orbiting cyan blades
    const orbitR = Math.min(halfH * 0.78, 13.5);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.38)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, orbitR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    const baseA = t * 2.5;
    for (let i = 0; i < 3; i++) {
      const a = baseA + (i * Math.PI * 2) / 3;
      const bx = Math.cos(a) * orbitR;
      const by = Math.sin(a) * orbitR;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = '#7dd3fc';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(4.8, 0); ctx.lineTo(-2.8, 2.8); ctx.lineTo(-1.2, 0); ctx.lineTo(-2.8, -2.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}

export function drawTitle(ctx, world) {
  if (world.showHelp) { drawHelp(ctx, world); return; }
  const cx = world.width / 2;
  const h = world.height;
  const small = world.width < 680;
  const stats = getStats();
  const selected = world.selectedMode || 'standard';
  const selectedForm = resolveFormId(world.selectedForm);
  const modeMeta = MODE_ORDER.find((m) => m.id === selected) || MODE_ORDER[0];
  const unlockedAch = Object.keys(stats.achievements || {}).length;

  ctx.save();

  // Soft dark radial scrim behind center menu so text is always crisp.
  const scrimKey = `${world.width}x${h}`;
  if (!drawTitle._scrim || drawTitle._scrimKey !== scrimKey) {
    const g = ctx.createRadialGradient(cx, h * 0.48, 30, cx, h * 0.48, Math.max(world.width * 0.48, 360));
    g.addColorStop(0, 'rgba(6, 4, 18, 0.72)');
    g.addColorStop(0.75, 'rgba(6, 4, 18, 0.36)');
    g.addColorStop(1, 'rgba(6, 4, 18, 0)');
    drawTitle._scrim = g; drawTitle._scrimKey = scrimKey;
  }
  const scrim = drawTitle._scrim;
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, world.width, h);

  ctx.textAlign = 'center';
  const compact = h < 580;
  const logoY = compact ? Math.max(46, h * 0.105) : Math.max(106, h * 0.195);
  const titleFontSize = Math.min(compact ? 40 : 66, Math.max(28, world.width / 10));
  ctx.font = `900 ${titleFontSize}px system-ui, sans-serif`;
  const titleW = Math.min(world.width - 110, titleFontSize * 6.05);
  drawTitlePetalSignature(ctx, cx, logoY, titleW, compact);
  ctx.fillStyle = '#f3e8ff';
  ctx.shadowColor = '#d946ef';
  ctx.shadowBlur = (world.quality === 'low' || getQuality() === 'low') ? 0 : 14;
  ctx.fillText('VOIDBLOOM', cx, logoY);
  ctx.shadowBlur = 0;

  ctx.font = `600 ${small || compact ? 12 : 15}px system-ui, sans-serif`;
  ctx.fillStyle = '#c4b5fd';
  ctx.fillText(t('虚空绽放 · Arena of the Last Garden', 'Arena of the Last Garden'), cx, logoY + (compact ? 17 : 25));

  // Starting Form selector (3 selectable cards with animated canvas preview + role line; keys 1/2/3).
  const formRowY = logoY + (compact ? 25 : 38);
  const fGap = small ? 8 : 14;
  const fW = small ? Math.min(180, (world.width - 28 - fGap * 2) / 3) : Math.min(196, (world.width - 96 - fGap * 2) / 3);
  const fH = compact ? 68 : (small ? 82 : 94);
  const fTotalW = fW * 3 + fGap * 2;
  const fxOff = Boolean(world.fxOff);
  const previewT = world.time || 0;
  FORM_ORDER.forEach((fid, idx) => {
    const formDef = FORMS[fid];
    const fx = cx - fTotalW / 2 + idx * (fW + fGap);
    const fy = formRowY;
    const isActive = selectedForm === fid;
    const hover = world.mouseX >= fx && world.mouseX <= fx + fW && world.mouseY >= fy && world.mouseY <= fy + fH;
    const rgb = parseHexRgb(formDef.color);
    cutRect(ctx, fx, fy, fW, fH, 9);
    ctx.fillStyle = isActive
      ? rgbaStr(rgb, 0.22)
      : hover ? rgbaStr(rgb, 0.12) : 'rgba(12, 16, 34, 0.86)';
    ctx.fill();
    ctx.strokeStyle = isActive || hover ? formDef.color : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = isActive ? 2.2 : (hover ? 1.8 : 1.2);
    ctx.stroke();

    // Inner bevel when selected
    if (isActive) {
      cutRect(ctx, fx + 3.5, fy + 3.5, fW - 7, fH - 7, 6);
      ctx.strokeStyle = rgbaStr(rgb, 0.55);
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Key shortcut badge (1 / 2 / 3) in top-left corner
    const badgeX = fx + 14;
    const badgeY = fy + 13;
    traceCutDiamond(ctx, badgeX, badgeY, 8.5, 2);
    ctx.fillStyle = isActive ? formDef.color : 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.strokeStyle = formDef.color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.fillStyle = isActive ? '#090919' : formDef.color;
    ctx.fillText(`${idx + 1}`, badgeX, badgeY + 3.5);

    // Animated preview canvas region
    const prevY = fy + (compact ? 21 : (small ? 25 : 30));
    const prevHalfH = compact ? 12.5 : 15.5;
    drawFormPreview(ctx, fid, fx + fW / 2, prevY, Math.min(48, fW * 0.36), prevHalfH, previewT, fxOff);

    // Form title & role line
    const nameY = fy + (compact ? 45 : (small ? 56 : 64));
    ctx.textAlign = 'center';
    ctx.font = `800 ${compact || small ? 12.5 : 14.5}px system-ui, sans-serif`;
    ctx.fillStyle = isActive ? '#ffffff' : '#e8e3d5';
    ctx.fillText(t(formDef.name, formDef.enName), fx + fW / 2, nameY, fW - 14);

    const roleY = fy + (compact ? 59 : (small ? 72 : 82));
    ctx.font = `600 ${compact || small ? 10 : 11.5}px system-ui, sans-serif`;
    ctx.fillStyle = isActive ? formDef.color : '#94a3b8';
    ctx.fillText(t(formDef.role, formDef.enRole), fx + fW / 2, roleY, fW - 12);

    world.buttons.push({ x: fx, y: fy, w: fW, h: fH, action: `form-${fid}` });
  });

  // Mode selector: slim tab strip (lighter weight than the dominant Start CTA).
  const modeRowY = formRowY + fH + (compact ? 8 : 14);
  let modeRowEndY;
  const drawModeTab = (m, bx, by, bw, bh, fontSize) => {
    const isActive = selected === m.id;
    const hover = world.mouseX >= bx && world.mouseX <= bx + bw && world.mouseY >= by && world.mouseY <= by + bh;
    const rgb = parseHexRgb(m.accent);
    cutRect(ctx, bx, by, bw, bh, 5);
    ctx.fillStyle = isActive ? rgbaStr(rgb, 0.22) : hover ? 'rgba(22, 20, 44, 0.72)' : 'rgba(10, 10, 26, 0.45)';
    ctx.fill();
    ctx.strokeStyle = isActive ? m.accent : hover ? 'rgba(196, 181, 253, 0.5)' : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = isActive ? 1.6 : 1;
    ctx.stroke();
    if (isActive) {
      ctx.fillStyle = m.accent;
      ctx.fillRect(bx + 10, by + bh - 2.5, bw - 20, 2.5);
    }
    ctx.textAlign = 'center';
    ctx.font = `${isActive ? 800 : 600} ${fontSize}px system-ui, sans-serif`;
    ctx.fillStyle = isActive ? '#ffffff' : hover ? '#e2e8f0' : '#94a3b8';
    ctx.fillText(L(m.label), bx + bw / 2, by + bh / 2 + fontSize * 0.34, bw - 12);
    world.buttons.push({ x: bx, y: by, w: bw, h: bh, action: `mode-${m.id}` });
  };
  if (small) {
    const bw = Math.min(148, (world.width - 42) / 2);
    const bh = compact ? 27 : 31;
    const gx = 10;
    const gy = compact ? 5 : 7;
    MODE_ORDER.forEach((m, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = cx - bw - gx / 2 + col * (bw + gx);
      const by = modeRowY + row * (bh + gy);
      drawModeTab(m, bx, by, bw, bh, 12);
    });
    modeRowEndY = modeRowY + bh * 2 + gy;
  } else {
    const bw = Math.min(130, (world.width - 120) / 4);
    const bh = compact ? 28 : 32;
    const gap = 8;
    const totalW = bw * 4 + gap * 3;
    MODE_ORDER.forEach((m, i) => {
      const bx = cx - totalW / 2 + i * (bw + gap);
      drawModeTab(m, bx, modeRowY, bw, bh, 13);
    });
    modeRowEndY = modeRowY + bh;
  }

  // Mode description line from meta.js MODES.
  const descY = modeRowEndY + (compact ? 14 : 18);
  ctx.font = `600 ${small || compact ? 11.5 : 13}px system-ui, sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  const modeText = MODES[selected]?.text || '';
  ctx.fillText(L(`${MODES[selected]?.name || selected}：${modeText}`), cx, descY, world.width - 36);

  // Practice wave selector: pure text-link style (no boxed button table).
  let nextY = descY + (compact ? 8 : 13);
  if (selected === 'practice') {
    const pGap = small ? 6 : 14;
    const pw = small ? Math.min(84, (world.width - 32 - pGap * (PRACTICE_WAVES.length - 1)) / PRACTICE_WAVES.length) : 118;
    const ph = compact ? 24 : 26;
    const pTotal = pw * PRACTICE_WAVES.length + pGap * (PRACTICE_WAVES.length - 1);
    const linkFont = small || compact ? 11.5 : 13;
    PRACTICE_WAVES.forEach((opt, i) => {
      const bx = cx - pTotal / 2 + i * (pw + pGap);
      const isActive = (world.practiceWave || 1) === opt.wave;
      const hover = world.mouseX >= bx && world.mouseX <= bx + pw && world.mouseY >= nextY && world.mouseY <= nextY + ph;
      const midX = bx + pw / 2;
      const baseY = nextY + ph * 0.68;
      ctx.textAlign = 'center';
      ctx.font = `${isActive ? 800 : 600} ${linkFont}px system-ui, sans-serif`;
      ctx.fillStyle = isActive ? '#38bdf8' : hover ? '#f8fafc' : '#94a3b8';
      ctx.fillText(L(opt.label), midX, baseY, pw - 4);
      if (isActive || hover) {
        const uw = Math.min(pw - 8, isActive ? pw * 0.72 : pw * 0.52);
        ctx.fillStyle = isActive ? '#38bdf8' : 'rgba(248, 250, 252, 0.55)';
        ctx.fillRect(midX - uw / 2, baseY + 4, uw, isActive ? 2 : 1);
      }
      if (i < PRACTICE_WAVES.length - 1) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.font = `600 ${linkFont}px system-ui, sans-serif`;
        ctx.fillText('·', bx + pw + pGap / 2, baseY);
      }
      world.buttons.push({ x: bx, y: nextY, w: pw, h: ph, action: `practice-wave-${opt.wave}` });
    });
    nextY += ph + (compact ? 6 : 12);
  } else {
    nextY += compact ? 4 : 10;
  }

  // Dominant Primary Start CTA: significantly larger & richer than secondary controls.
  const startW = Math.min(352, world.width - 40);
  const startH = compact ? 44 : 56;
  const startX = cx - startW / 2;
  const startY = nextY;
  const activeFormDef = FORMS[selectedForm];
  const startLabel = selected === 'practice'
    ? t(`▶  开始练习 · ${activeFormDef.name} · W${world.practiceWave || 1}`, `▶  Practice · ${activeFormDef.enName} · W${world.practiceWave || 1}`)
    : t(`▶  开始${MODES[selected]?.name || '标准模式'} · ${activeFormDef.name}`, `▶  Start ${selected} · ${activeFormDef.enName}`);
  const startHover = world.mouseX >= startX && world.mouseX <= startX + startW && world.mouseY >= startY && world.mouseY <= startY + startH;
  const startRgb = parseHexRgb(modeMeta.accent);
  cutRect(ctx, startX, startY, startW, startH, compact ? 10 : 12);
  ctx.fillStyle = startHover ? rgbaStr(startRgb, 0.42) : rgbaStr(startRgb, 0.28);
  ctx.fill();
  ctx.strokeStyle = startHover ? '#ffffff' : modeMeta.accent;
  ctx.lineWidth = startHover ? 2.6 : 2.2;
  ctx.stroke();
  cutRect(ctx, startX + 4, startY + 4, startW - 8, startH - 8, compact ? 7 : 8);
  ctx.strokeStyle = rgbaStr(startRgb, 0.65);
  ctx.lineWidth = 1;
  ctx.stroke();
  for (const dir of [-1, 1]) {
    const px = cx + dir * (startW / 2 - 14);
    const py = startY + startH / 2;
    ctx.fillStyle = startHover ? '#ffffff' : modeMeta.accent;
    ctx.beginPath();
    ctx.moveTo(px, py - 4); ctx.lineTo(px + 4, py); ctx.lineTo(px, py + 4); ctx.lineTo(px - 4, py);
    ctx.closePath();
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.font = `900 ${compact ? 15.5 : 18.5}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(startLabel, cx, startY + startH / 2 + (compact ? 5.5 : 6.5), startW - 44);
  world.buttons.push({ x: startX, y: startY, w: startW, h: startH, action: 'start' });

  // Secondary utility row: varied hierarchy (Codex medium accent pill + lighter compact utility links).
  const secY = startY + startH + (compact ? 10 : 16);
  const secItems = [
    { label: t('图鉴 Codex', 'Codex'), action: 'codex', accent: '#c084fc', primary: true, w: 126 },
    { label: t('说明 Help', 'Help'), action: 'help', accent: '#64748b', primary: false, w: 94 },
    { label: t('设置 Settings', 'Settings'), action: 'settings', accent: '#64748b', primary: false, w: 106 },
    { label: world.soundOn ? t('🔊 音效开', '🔊 Sound on') : t('🔇 音效关', '🔇 Sound off'), action: 'sound', accent: '#64748b', primary: false, w: 102 },
  ];
  let secEndY;
  const drawUtilityControl = (item, bx, by, bw, bh, fontSize) => {
    const hover = world.mouseX >= bx && world.mouseX <= bx + bw && world.mouseY >= by && world.mouseY <= by + bh;
    if (item.primary) {
      cutRect(ctx, bx, by, bw, bh, 6);
      ctx.fillStyle = hover ? 'rgba(192, 132, 252, 0.24)' : 'rgba(18, 14, 38, 0.78)';
      ctx.fill();
      ctx.strokeStyle = hover ? '#e9d5ff' : 'rgba(192, 132, 252, 0.65)';
      ctx.lineWidth = hover ? 1.6 : 1.2;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
      ctx.fillStyle = hover ? '#ffffff' : '#f3e8ff';
      ctx.fillText(item.label, bx + bw / 2, by + bh / 2 + fontSize * 0.34, bw - 12);
    } else {
      ctx.textAlign = 'center';
      ctx.font = `600 ${fontSize - 0.5}px system-ui, sans-serif`;
      ctx.fillStyle = hover ? '#f8fafc' : '#94a3b8';
      const baseY = by + bh / 2 + fontSize * 0.32;
      ctx.fillText(item.label, bx + bw / 2, baseY, bw - 8);
      if (hover) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.55)';
        ctx.fillRect(bx + 12, baseY + 4, bw - 24, 1);
      }
    }
    world.buttons.push({ x: bx, y: by, w: bw, h: bh, action: item.action });
  };
  if (small) {
    const bw = Math.min(144, (world.width - 42) / 2);
    const bh = compact ? 27 : 31;
    const gy = compact ? 5 : 7;
    secItems.forEach((item, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = cx - bw - 5 + col * (bw + 10);
      const by = secY + row * (bh + gy);
      drawUtilityControl(item, bx, by, bw, bh, 12);
    });
    secEndY = secY + bh * 2 + gy;
  } else {
    const gap = 12;
    const totalW = secItems.reduce((sum, it) => sum + it.w, 0) + gap * (secItems.length - 1);
    let curX = cx - totalW / 2;
    const baseH = compact ? 30 : 34;
    secItems.forEach((item) => {
      const bh = item.primary ? baseH : baseH - 4;
      const by = secY + (baseH - bh) / 2;
      drawUtilityControl(item, curX, by, item.w, bh, 13.5);
      curX += item.w + gap;
    });
    secEndY = secY + baseH;
  }

  // Footer status line.
  const bestScore = Math.max(world.best || 0, stats.bestScore || 0);
  ctx.font = `600 ${small || compact ? 11 : 13}px system-ui, sans-serif`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(
    t(`最高分 ${bestScore} · 场次 ${stats.runs} · 成就 ${unlockedAch}/${ACHIEVEMENTS.length} · 1/2/3 选形态 · Shift 冲刺 · Q 绽放`, `Best ${bestScore} · Runs ${stats.runs} · Achievements ${unlockedAch}/${ACHIEVEMENTS.length} · 1/2/3 form · Shift dash · Q bloom`),
    cx, Math.min(h - 10, Math.max(secEndY + (compact ? 16 : 24), h * 0.94)), world.width - 28,
  );
  ctx.restore();
}

export function drawCodex(ctx, world) {
  panel(ctx, world, 0.88);
  const cx = world.width / 2;
  const w = world.width;
  const h = world.height;
  const small = w < 720;
  const stats = getStats();
  const tab = world.codexTab || 'enemies';

  const seenCount = CODEX_ENEMIES.filter(([id]) => Boolean(stats.enemiesSeen?.[id])).length;
  const unlockedCount = Object.keys(stats.achievements || {}).length;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `900 ${small ? 24 : 30}px system-ui, sans-serif`;
  ctx.fillStyle = '#f3e8ff';
  ctx.fillText(t('虚空图鉴 · CODEX', 'CODEX'), cx, Math.max(44, h * 0.08));

  // Tab bar
  const tabY = Math.max(58, h * 0.11);
  const tabs = [
    ['enemies', `${t('敌人', 'Enemies')} ${seenCount}/${CODEX_ENEMIES.length}`, '#c084fc'],
    ['achievements', `${t('成就', 'Achievements')} ${unlockedCount}/${ACHIEVEMENTS.length}`, '#fbbf24'],
    ['stats', t('生涯统计 Stats', 'Lifetime Stats'), '#38bdf8'],
  ];
  const tabGap = 10;
  const tabW = Math.min(186, (w - 48 - tabGap * 2) / 3);
  const tabH = 36;
  const tabTotal = tabW * 3 + tabGap * 2;
  tabs.forEach(([id, label, accent], i) => {
    const bx = cx - tabTotal / 2 + i * (tabW + tabGap);
    button(ctx, world, bx, tabY, tabW, tabH, label, `codex-tab-${id}`, accent, { active: tab === id, fontSize: small ? 12 : 14 });
  });

  const bodyTop = tabY + tabH + 14;
  const bodyBottom = h - 72;
  const bodyH = Math.max(220, bodyBottom - bodyTop);
  const padX = Math.max(20, Math.min(64, (w - 1040) / 2));
  const areaW = w - padX * 2;

  if (tab === 'enemies') {
    const cols = w >= 980 ? 4 : w >= 640 ? 3 : 2;
    const rows = Math.ceil(CODEX_ENEMIES.length / cols);
    const gap = small ? 8 : 12;
    const cardW = (areaW - gap * (cols - 1)) / cols;
    const cardH = Math.min(148, (bodyH - gap * (rows - 1)) / rows);

    CODEX_ENEMIES.forEach(([id, name, desc], idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padX + col * (cardW + gap);
      const y = bodyTop + row * (cardH + gap);
      const seen = Boolean(stats.enemiesSeen?.[id]);

      cutRect(ctx, x, y, cardW, cardH, 10);
      ctx.fillStyle = seen ? 'rgba(18, 16, 40, 0.92)' : 'rgba(10, 10, 24, 0.78)';
      ctx.fill();
      ctx.strokeStyle = seen ? 'rgba(192, 132, 252, 0.7)' : 'rgba(71, 85, 105, 0.45)';
      ctx.lineWidth = seen ? 1.5 : 1;
      ctx.stroke();

      const iconSize = Math.min(54, cardH * 0.56);
      const iconCx = x + 12 + iconSize * 0.5;
      const iconCy = y + cardH * 0.5;

      // Dark backing disc behind codex icon so sprites & silhouettes pop in greyscale.
      ctx.beginPath();
      ctx.arc(iconCx, iconCy, iconSize * 0.56, 0, Math.PI * 2);
      ctx.fillStyle = ICON_BACKING_DISC_COLOR;
      ctx.fill();
      ctx.strokeStyle = seen ? 'rgba(192, 132, 252, 0.48)' : 'rgba(71, 85, 105, 0.42)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Sprite or silhouette
      if (seen) {
        const img = sprite(id);
        if (img) {
          ctx.drawImage(img, iconCx - iconSize / 2, iconCy - iconSize / 2, iconSize, iconSize);
        } else {
          traceCutDiamond(ctx, iconCx, iconCy, iconSize * 0.38, 4);
          ctx.fillStyle = '#c084fc';
          ctx.fill();
        }
      } else {
        const sil = getDarkSilhouette(id);
        if (sil) {
          ctx.save();
          ctx.globalAlpha = 0.85;
          ctx.drawImage(sil, iconCx - iconSize / 2, iconCy - iconSize / 2, iconSize, iconSize);
          ctx.restore();
        } else {
          traceCutDiamond(ctx, iconCx, iconCy, iconSize * 0.38, 4);
          ctx.fillStyle = '#1e1b38';
          ctx.fill();
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        ctx.textAlign = 'center';
        ctx.font = '800 18px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
        ctx.fillText('?', iconCx, iconCy + 6);
      }

      const tx = iconCx + iconSize * 0.5 + 10;
      const tw = Math.max(60, x + cardW - tx - 10);
      ctx.textAlign = 'left';
      ctx.font = `800 ${small ? 13 : 15}px system-ui, sans-serif`;
      ctx.fillStyle = seen ? '#f8fafc' : '#64748b';
      ctx.fillText(seen ? L(name) : '???', tx, y + Math.min(28, cardH * 0.28), tw);

      ctx.font = `500 ${small ? 10.5 : 12}px system-ui, sans-serif`;
      ctx.fillStyle = seen ? '#cbd5e1' : '#475569';
      drawWrappedCJK(ctx, seen ? L(desc) : t('尚未在实战中遭遇该敌人', 'Not encountered yet'), tx, y + Math.min(48, cardH * 0.5), tw, small ? 14 : 16, cardH >= 100 ? 3 : 2);
    });
  } else if (tab === 'achievements') {
    const cols = w >= 640 ? 2 : 1;
    const rows = Math.ceil(ACHIEVEMENTS.length / cols);
    const gap = 8;
    const cardW = (areaW - gap * (cols - 1)) / cols;
    const cardH = Math.min(62, (bodyH - gap * (rows - 1)) / rows);

    ACHIEVEMENTS.forEach((ach, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padX + col * (cardW + gap);
      const y = bodyTop + row * (cardH + gap);
      const unlocked = Boolean(stats.achievements?.[ach.id]);

      cutRect(ctx, x, y, cardW, cardH, 8);
      ctx.fillStyle = unlocked ? 'rgba(34, 24, 14, 0.88)' : 'rgba(12, 14, 28, 0.78)';
      ctx.fill();
      ctx.strokeStyle = unlocked ? '#fbbf24' : 'rgba(71, 85, 105, 0.5)';
      ctx.lineWidth = unlocked ? 1.6 : 1;
      ctx.stroke();

      // Status diamond
      const dx = x + 22;
      const dy = y + cardH / 2;
      traceCutDiamond(ctx, dx, dy, 10, 2.5);
      ctx.fillStyle = unlocked ? '#fbbf24' : 'rgba(30, 41, 59, 0.9)';
      ctx.fill();
      ctx.strokeStyle = unlocked ? '#fef3c7' : '#64748b';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.font = `800 ${small ? 13 : 14}px system-ui, sans-serif`;
      ctx.fillStyle = unlocked ? '#fef3c7' : '#94a3b8';
      ctx.fillText(L(ach.name), x + 42, y + cardH * 0.43, cardW - 110);

      ctx.font = `500 ${small ? 11 : 12}px system-ui, sans-serif`;
      ctx.fillStyle = unlocked ? '#cbd5e1' : '#64748b';
      ctx.fillText(L(ach.text), x + 42, y + cardH * 0.76, cardW - 110);

      ctx.textAlign = 'right';
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.fillStyle = unlocked ? '#fbbf24' : '#475569';
      ctx.fillText(unlocked ? t('★ 已解锁', '★ Unlocked') : t('未解锁', 'Locked'), x + cardW - 14, y + cardH * 0.55);
    });
  } else {
    // Lifetime Stats panel
    const panelW = Math.min(760, areaW);
    const px = cx - panelW / 2;
    const panelH = Math.min(430, bodyH);
    cutRect(ctx, px, bodyTop, panelW, panelH, 14);
    ctx.fillStyle = 'rgba(14, 14, 34, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const evoIdx = Math.max(0, Math.min(4, (stats.maxEvolution || 1) - 1));
    const rows = [
      ['总局数', `${stats.runs}`, '通关次数', `${stats.wins}`],
      ['累计击杀', `${stats.totalKills}`, '击败 BOSS', `${stats.bossKills}`],
      ['最高分数', `${Math.max(stats.bestScore || 0, world.best || 0)}`, '最高波次', `Wave ${stats.bestWave || 0}`],
      ['无尽最高波次', `Wave ${stats.bestEndlessWave || 0}`, '单局最高连杀', `${stats.bestCombo || 0}`],
      ['最高进化', `${EVOLUTION_NAMES[evoIdx]} (${stats.maxEvolution || 1}/5)`, '技能融合', `${stats.fusions || 0} 次 (${stats.fusionKinds || 0}/12 种)`],
      ['累计擦弹', `${stats.grazes || 0}`, '完美冲刺', `${stats.perfectDashes || 0}`],
    ];
    const rowH = Math.min(42, (panelH - 132) / rows.length);
    rows.forEach(([l1, v1, l2, v2], i) => {
      const ry = bodyTop + 34 + i * rowH;
      const mid = px + panelW / 2;
      ctx.textAlign = 'left';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(L(l1), px + 24, ry);
      ctx.fillText(L(l2), mid + 14, ry);

      ctx.textAlign = 'right';
      ctx.font = '800 15px system-ui, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(L(v1), mid - 24, ry);
      ctx.fillText(L(v2), px + panelW - 24, ry);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px + 20, ry + 12);
      ctx.lineTo(px + panelW - 20, ry + 12);
      ctx.stroke();
    });

    // Boss defeat checklist
    const bossY = bodyTop + 36 + rows.length * rowH + 14;
    ctx.textAlign = 'left';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = '#c4b5fd';
    ctx.fillText(t('四境 BOSS 讨伐纪录：', 'Bosses defeated:'), px + 24, bossY);
    const chipGap = 10;
    const chipW = (panelW - 48 - chipGap * 3) / 4;
    BOSS_CODEX.forEach(([bk, bn], i) => {
      const bx = px + 24 + i * (chipW + chipGap);
      const by = bossY + 10;
      const beaten = Boolean(stats.bossesSeen?.[bk]);
      cutRect(ctx, bx, by, chipW, 30, 6);
      ctx.fillStyle = beaten ? 'rgba(139, 92, 246, 0.25)' : 'rgba(15, 23, 42, 0.7)';
      ctx.fill();
      ctx.strokeStyle = beaten ? '#c084fc' : 'rgba(71, 85, 105, 0.5)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillStyle = beaten ? '#f3e8ff' : '#64748b';
      ctx.fillText(beaten ? `✓ ${L(bn)}` : `○ ${L(bn)}`, bx + chipW / 2, by + 19, chipW - 8);
    });

    // Last build summary
    const buildY = bossY + 58;
    ctx.textAlign = 'left';
    ctx.font = '600 12.5px system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(t(`最近构筑：${stats.lastBuild || '暂无记录'}`, `Last build: ${stats.lastBuild || 'none yet'}`), px + 24, Math.min(bodyTop + panelH - 14, buildY), panelW - 48);
  }

  button(ctx, world, cx - 95, h - 58, 190, 44, t('返回 Back', 'Back'), 'codex-close', '#7c3aed');
  ctx.restore();
}

export function drawHelp(ctx, world) {
  panel(ctx, world, 0.82);
  const cx = world.width / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('How to Play', cx, world.height * 0.2);
  const small = world.width < 640 || world.height < 460;
  ctx.font = `500 ${small ? 12 : 15}px system-ui, sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  const lines = small ? [
    'WASD/左摇杆移动，鼠标/右摇杆瞄准射击，Shift/Space 冲刺无敌。设置里可开自动开火与瞄准辅助。',
    '擦弹/完美冲刺/击杀积攒【绽放】，满能量按 Q 释放过载清弹并获增益。',
    '连续击杀不同敌人触发【生态共鸣】回血吸取经验；升级构筑8流派与12融合。',
    '4种模式：标准10波四境BOSS · 无尽 · 挑战锁流派 · 练习自选波次。',
  ] : [
    '移动：WASD / 方向键 / 左摇杆 · 瞄准射击：鼠标 / 右摇杆 · 冲刺：Shift / Space（无敌帧）。设置里可开自动开火与瞄准辅助。',
    '过载绽放：擦弹、完美冲刺与击杀积攒能量，满 100% 按 Q / LB 释放清弹并获得 3 秒强化。',
    '生态共鸣：不断连击杀多种不同敌人触发共鸣，减速全场、回复生命并强力吸取经验。',
    '8 大流派与 12 种融合：雷霆/引力/晶体/棱镜/生命汲取/孢子/星环/熔核，进化改变外形与战力。',
    '12 种敌人各有机制：棱镜体正面折射子弹、狙击体红线预警、护盾体连线套盾、吸血体近身吸取。',
    '标准模式 10 波依次迎战四境 BOSS（W3/W5/W8/W10），另有无尽、挑战与练习模式。',
  ];
  lines.forEach((line, i) => ctx.fillText(L(line), cx, world.height * 0.2 + 40 + i * (small ? 24 : 28), world.width - 48));
  button(ctx, world, cx - 90, Math.min(world.height - 64, world.height * 0.72), 180, 46, '返回 Back', 'help-close', '#475569');
  ctx.restore();
}

export function drawPause(ctx, world) {
  drawOpaqueBackplate(ctx, world);
  const cx = world.width / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '900 46px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('Paused', cx, world.height * 0.36);
  statsLine(ctx, world, cx, world.height * 0.36 + 40);
  button(ctx, world, cx - 110, world.height * 0.5, 220, 48, 'Resume', 'resume', '#7c3aed');
  button(ctx, world, cx - 110, world.height * 0.5 + 60, 220, 44, '设置 Settings', 'settings', '#475569');
  button(ctx, world, cx - 110, world.height * 0.5 + 116, 220, 44, 'Quit to Title', 'title', '#475569');
  ctx.restore();
}

export function drawLevelUp(ctx, world) {
  const choices = world.choices || [];
  const count = choices.length;
  const fxOff = Boolean(world.fxOff);
  const now = nowMs();

  // Reset entrance stagger when a fresh draft opens.
  const reopened = draftAnim.choicesRef !== choices || (now - draftAnim.lastMs > 350);
  if (reopened) {
    draftAnim.choicesRef = choices;
    draftAnim.startMs = (isScreenshotMode() || fxOff) ? now - 1500 : now;
    draftAnim.hoverT = choices.map(() => 0);
  }
  const dt = Math.min(0.05, Math.max(0.001, (now - (draftAnim.lastMs || now)) / 1000));
  draftAnim.lastMs = now;
  const elapsed = (now - draftAnim.startMs) / 1000;
  const timeSec = now / 1000;

  // Fully opaque deep-space backplate with subtle radial lift (zero bleed-through).
  const cx = world.width / 2;
  drawOpaqueBackplate(ctx, world);

  ctx.save();
  ctx.textAlign = 'center';

  // Header entrance animation.
  const headerT = fxOff ? 1 : easeOutCubic(elapsed / 0.24);
  const small = world.width < 640;
  const headerY = Math.max(82, world.height * 0.19);
  ctx.save();
  ctx.globalAlpha = headerT;
  ctx.translate(0, (1 - headerT) * -14);

  // Ornamental crystal crest line above header
  ctx.strokeStyle = 'rgba(253, 230, 138, 0.36)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 120, headerY - 38);
  ctx.lineTo(cx - 14, headerY - 38);
  ctx.moveTo(cx + 14, headerY - 38);
  ctx.lineTo(cx + 120, headerY - 38);
  ctx.stroke();
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.moveTo(cx, headerY - 44);
  ctx.lineTo(cx + 6, headerY - 38);
  ctx.lineTo(cx, headerY - 32);
  ctx.lineTo(cx - 6, headerY - 38);
  ctx.closePath();
  ctx.fill();

  ctx.font = `900 ${small ? 24 : 34}px system-ui, sans-serif`;
  ctx.fillStyle = '#fef3c7';
  if (!fxOff) {
    ctx.shadowColor = 'rgba(245, 158, 11, 0.55)';
    ctx.shadowBlur = 18;
  }
  ctx.fillText('THE GARDEN GROWS', cx, headerY);
  ctx.shadowBlur = 0;

  ctx.font = `600 ${small ? 12 : 14}px system-ui, sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(
    t(`等级 ${world.player.level}  ·  1–${Math.max(1, count)} 选择  ·  Q/W/E 锁定保留`,
      `LEVEL ${world.player.level}  ·  KEYS 1–${Math.max(1, count)} PICK  ·  Q/W/E LOCK`),
    cx, headerY + 26, world.width - 32,
  );
  ctx.restore();

  if (count === 0) {
    ctx.restore();
    return;
  }

  // Responsive dark crystal slab dimensions.
  const gap = small ? 10 : 28;
  const maxCardW = small ? 190 : 254;
  const cardW = Math.min(maxCardW, (world.width - (small ? 24 : 64) - gap * (count - 1)) / count);
  const cardH = Math.min(small ? 244 : 286, Math.max(210, world.height - headerY - 76));
  const total = cardW * count + gap * (count - 1);
  const baseY = Math.min(
    Math.max(headerY + 50, world.height * 0.54 - cardH * 0.5),
    world.height - cardH - 64,
  );

  const hoverBlend = 1 - Math.exp(-dt * 15);

  choices.forEach((choice, i) => {
    const x = cx - total / 2 + i * (cardW + gap);
    const y = baseY;

    // Register clickable hitbox on settled card bounds.
    world.buttons.push({ x, y, w: cardW, h: cardH, action: `choice-${i}` });

    const isLocked = world.lockedChoice === i;
    const showLockControl = (world.rerolls || 0) > 0 || isLocked;
    const lockW = isLocked ? (small ? 76 : 94) : (small ? 54 : 62);
    const lockH = 22;
    const lockLocalX = cardW - lockW - 12;
    const lockLocalY = -5;
    if (showLockControl) {
      // Registered after card button; handleClicks checks lock- buttons first.
      world.buttons.push({
        x: x + lockLocalX, y: y + lockLocalY, w: lockW, h: lockH, action: `lock-${i}`,
      });
    }

    // Staggered entrance timeline (90ms stagger, 340ms duration).
    const delay = i * 0.09;
    const rawIn = fxOff ? 1 : Math.max(0, Math.min(1, (elapsed - delay) / 0.34));
    if (rawIn <= 0.001) return;
    const enterAlpha = easeOutCubic(Math.min(1, rawIn * 1.35));
    const enterMove = easeOutBack(rawIn);
    const enterOffsetY = (1 - enterMove) * 34;
    const enterScale = 0.9 + 0.1 * enterMove;
    const settleFlash = !fxOff && rawIn > 0.65 && rawIn < 1
      ? Math.sin(((rawIn - 0.65) / 0.35) * Math.PI) * 0.45
      : 0;

    // Hover / focus smooth lift (mouse hover OR world.focusedChoice / choice.focused).
    const lockHover = showLockControl
      && world.mouseX >= x + lockLocalX && world.mouseX <= x + lockLocalX + lockW
      && world.mouseY >= y + lockLocalY && world.mouseY <= y + lockLocalY + lockH;
    const pointerHover = !lockHover && world.mouseX >= x && world.mouseX <= x + cardW
      && world.mouseY >= y && world.mouseY <= y + cardH;
    const focused = pointerHover || world.focusedChoice === i || Boolean(choice.focused);
    const prevHover = draftAnim.hoverT[i] || 0;
    const targetHover = focused ? 1 : 0;
    const hoverT = fxOff ? targetHover : prevHover + (targetHover - prevHover) * hoverBlend;
    draftAnim.hoverT[i] = hoverT;

    const liftY = -11 * hoverT;
    const scale = enterScale * (1 + 0.032 * hoverT);
    const isGraft = Boolean(choice.graft);
    const fusionHint = getFusionHint(choice);
    const rarity = resolveCardRarity(choice, fusionHint);
    const edgeColor = rarity.color;
    const edgeRgb = parseHexRgb(edgeColor);
    const frameColor = (isLocked || isGraft) ? '#fbbf24' : edgeColor;
    const frameRgb = (isLocked || isGraft) ? [251, 191, 36] : edgeRgb;

    ctx.save();
    ctx.globalAlpha = enterAlpha;
    ctx.translate(x + cardW * 0.5, y + cardH * 0.5 + enterOffsetY + liftY);
    ctx.scale(scale, scale);
    ctx.translate(-cardW * 0.5, -cardH * 0.5);

    const cut = Math.min(18, cardW * 0.09);
    const crown = 7;

    // 1. Rarity-colored (or gold when locked/graft) multi-layer outer edge glow.
    if (!fxOff) {
      const glowBoost = 1 + hoverT * 0.85 + settleFlash + (isLocked ? 0.55 : 0) + (isGraft ? 0.65 : 0);
      ctx.save();
      crystalCardPath(ctx, 0, 0, cardW, cardH, cut, crown);
      ctx.strokeStyle = rgbaStr(frameRgb, 0.11 * glowBoost);
      ctx.lineWidth = 14;
      ctx.stroke();
      ctx.strokeStyle = rgbaStr(frameRgb, 0.24 * glowBoost);
      ctx.lineWidth = 6.5;
      ctx.stroke();
      ctx.restore();
    }

    // 2. Dark obsidian crystal body fill + clipped mineral facet planes.
    ctx.save();
    crystalCardPath(ctx, 0, 0, cardW, cardH, cut, crown);
    if (!fxOff && hoverT > 0.05) {
      ctx.shadowColor = rgbaStr(edgeRgb, 0.55 * hoverT);
      ctx.shadowBlur = 22 * hoverT;
    }
    const cardGMap = getScreenGradMap(ctx);
    const bodyKey = `cbody|${Math.round(cardH)}|${hoverT > 0.1 ? 1 : 0}`;
    let bodyGrad = cardGMap?.get(bodyKey);
    if (!bodyGrad) {
      bodyGrad = ctx.createLinearGradient(0, 0, 0, cardH);
      bodyGrad.addColorStop(0, hoverT > 0.1 ? '#181636' : '#121029');
      bodyGrad.addColorStop(0.45, '#090919');
      bodyGrad.addColorStop(1, '#130e2a');
      cardGMap?.set(bodyKey, bodyGrad);
    }
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Clip interior for crystal facet reflections & edge aura.
    ctx.clip();

    // Subtle rarity-tinted top & bottom inner crystal glow (cached unit-alpha gradients).
    const cwR = Math.round(cardW), chR = Math.round(cardH);
    const topKey = `ctop|${edgeColor}|${cwR}|${crown}`;
    let topGlow = cardGMap?.get(topKey);
    if (!topGlow) {
      topGlow = ctx.createRadialGradient(cardW * 0.5, crown, 4, cardW * 0.5, crown, cardW * 0.78);
      topGlow.addColorStop(0, rgbaStr(edgeRgb, 1));
      topGlow.addColorStop(1, 'rgba(0,0,0,0)');
      cardGMap?.set(topKey, topGlow);
    }
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * Math.min(1, 0.22 + hoverT * 0.16 + settleFlash * 0.2);
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, cardW, cardH * 0.6);

    const botKey = `cbot|${edgeColor}|${chR}`;
    let botGlow = cardGMap?.get(botKey);
    if (!botGlow) {
      botGlow = ctx.createLinearGradient(0, cardH * 0.65, 0, cardH);
      botGlow.addColorStop(0, 'rgba(0,0,0,0)');
      botGlow.addColorStop(1, rgbaStr(edgeRgb, 1));
      cardGMap?.set(botKey, botGlow);
    }
    ctx.globalAlpha = prevAlpha * Math.min(1, 0.14 + hoverT * 0.12);
    ctx.fillStyle = botGlow;
    ctx.fillRect(0, cardH * 0.65, cardW, cardH * 0.4);
    ctx.globalAlpha = prevAlpha;

    // Cut-mineral facet catchlights (makes panel read as dark crystal, not flat box).
    ctx.fillStyle = `rgba(255,255,255,${(0.032 + hoverT * 0.025).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(cardW * 0.74, 0);
    ctx.lineTo(cardW * 0.22, cardH * 0.56);
    ctx.lineTo(0, cardH * 0.36);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = rgbaStr(edgeRgb, 0.055 + hoverT * 0.045);
    ctx.beginPath();
    ctx.moveTo(cardW, cardH * 0.28);
    ctx.lineTo(cardW, cardH);
    ctx.lineTo(cardW * 0.38, cardH);
    ctx.closePath();
    ctx.fill();

    // Subtle diagonal specular sheen sweep on hover/focus.
    if (!fxOff && hoverT > 0.04) {
      const sweep = ((timeSec * 0.65 + i * 0.33) % 1.8) - 0.4;
      const sx = sweep * cardW * 1.4;
      const sheen = ctx.createLinearGradient(sx - 35, 0, sx + 35, cardH * 0.7);
      sheen.addColorStop(0, 'rgba(255,255,255,0)');
      sheen.addColorStop(0.5, rgbaStr(edgeRgb, 0.12 * hoverT));
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, cardW, cardH);
    }
    ctx.restore();

    // 3. Crisp rarity-colored (or gold when locked/graft) crystal bevel stroke + inner etched filigree.
    const goldFrame = isLocked || isGraft;
    crystalCardPath(ctx, 0, 0, cardW, cardH, cut, crown);
    ctx.strokeStyle = frameColor;
    ctx.lineWidth = (goldFrame ? 2.8 : 1.7) + hoverT * 1.1;
    ctx.stroke();

    crystalCardPath(ctx, 5, 5, cardW - 10, cardH - 10, Math.max(8, cut - 4), Math.max(4, crown - 2));
    ctx.strokeStyle = rgbaStr(frameRgb, (goldFrame ? 0.55 : 0.24) + hoverT * 0.28);
    ctx.lineWidth = goldFrame ? 1.25 : 0.95;
    ctx.stroke();

    // Bright top crown highlight bar.
    ctx.strokeStyle = `rgba(255,255,255,${(0.45 + hoverT * 0.45).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    const crownW = Math.min(cardW * 0.22, 34);
    ctx.beginPath();
    ctx.moveTo(cardW * 0.5 - crownW + crown, 1);
    ctx.lineTo(cardW * 0.5 + crownW - crown, 1);
    ctx.stroke();

    // 4. Rarity / category tag near crown (renders school/category tag when present).
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.fillStyle = rgbaStr(edgeRgb, 0.92);
    const crownTag = choice.tag ? `${rarity.label} · ${choice.tag}` : rarity.label;
    ctx.fillText(crownTag, cardW * 0.5, 25, cardW - 24);
    // Rarity pips: diamond count encodes tier by shape, not color alone.
    const pipCount = { COMMON: 1, UNCOMMON: 2, RARE: 3, EPIC: 4, LEGENDARY: 5, MYTHIC: 6, FUSION: 6 }[rarity.label] || 1;
    ctx.fillStyle = rgbaStr(edgeRgb, 0.95);
    for (let i = 0; i < pipCount; i++) {
      const px = cardW * 0.5 + (i - (pipCount - 1) / 2) * 11;
      ctx.beginPath();
      ctx.moveTo(px, 31); ctx.lineTo(px + 3.4, 35); ctx.lineTo(px, 39); ctx.lineTo(px - 3.4, 35);
      ctx.closePath(); ctx.fill();
    }

    // 5. Icon Medallion.
    const medR = small ? 22 : 27;
    const medY = small ? 60 : 70;
    drawMedallion(ctx, choice, cardW * 0.5, medY, medR, edgeColor, edgeRgb, hoverT, timeSec, fxOff);

    // 6. Title + ornamental divider + description text (CJK-aware wrapping).
    const titleY = medY + medR + (small ? 23 : 26);
    ctx.font = `800 ${cardW < 185 ? 14 : 18}px system-ui, sans-serif`;
    ctx.fillStyle = '#f5f0e4';
    ctx.fillText(choice.title, cardW * 0.5, titleY, cardW - 22);

    // Etched crystal hairline divider under title
    const divY = titleY + 10;
    ctx.strokeStyle = rgbaStr(edgeRgb, 0.35 + hoverT * 0.25);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardW * 0.22, divY);
    ctx.lineTo(cardW * 0.78, divY);
    ctx.stroke();

    // Behavior first (what changes in play), numbers/cost underneath.
    const lineH = small ? 13.5 : 15;
    ctx.font = `600 ${cardW < 185 ? 11.5 : 13.5}px system-ui, sans-serif`;
    ctx.fillStyle = '#e2e8f0';
    const behavior = choice.behavior || choice.text || '';
    const descLines = drawWrappedCJK(ctx, behavior, cardW * 0.5, divY + 16, cardW - 24, lineH, 2);
    let cursorY = divY + 16 + Math.max(1, descLines) * lineH + 3;
    if (choice.text && choice.text !== behavior) {
      ctx.font = `600 ${cardW < 185 ? 10 : 11}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(148,163,184,0.95)';
      ctx.fillText(choice.text, cardW * 0.5, cursorY, cardW - 20);
      cursorY += lineH;
    }
    if (choice.detail) {
      ctx.font = `700 ${cardW < 185 ? 10 : 11.5}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(165,243,252,0.85)';
      ctx.fillText(choice.detail, cardW * 0.5, cursorY, cardW - 20);
    }

    // 7. Synergy tag & Fusion hint pills (rendered cleanly without overlap).
    const keyY = cardH - 25;
    const synergyTag = typeof choice.synergyTag === 'string' ? choice.synergyTag.trim() : '';
    const hintPadX = 14;
    if (synergyTag) {
      const synY = fusionHint ? (keyY - 46) : (keyY - 26);
      ctx.fillStyle = 'rgba(103, 232, 249, 0.14)';
      cutRect(ctx, hintPadX, synY - 10, cardW - hintPadX * 2, 18, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.font = `700 ${cardW < 185 ? 10 : 11}px system-ui, sans-serif`;
      ctx.fillStyle = '#a5f3fc';
      ctx.fillText(`◆ ${synergyTag}`, cardW * 0.5, synY + 2, cardW - hintPadX * 2 - 10);
    }
    if (fusionHint) {
      const hintY = keyY - 24;
      ctx.fillStyle = rgbaStr(edgeRgb, 0.12 + hoverT * 0.08);
      cutRect(ctx, hintPadX, hintY - 10, cardW - hintPadX * 2, 18, 5);
      ctx.fill();
      ctx.strokeStyle = rgbaStr(edgeRgb, 0.38);
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.font = `700 ${cardW < 185 ? 10 : 11}px system-ui, sans-serif`;
      ctx.fillStyle = '#fde68a';
      ctx.fillText(`✦ ${fusionHint}`, cardW * 0.5, hintY + 2, cardW - hintPadX * 2 - 10);
    }

    // 8. Inlaid crystal keycap sigil at bottom keel.
    const keyR = 13;
    traceCutDiamond(ctx, cardW * 0.5, keyY, keyR, 3);
    ctx.fillStyle = hoverT > 0.35 ? rgbaStr(edgeRgb, 0.28) : 'rgba(8, 6, 20, 0.95)';
    ctx.fill();
    ctx.strokeStyle = edgeColor;
    ctx.lineWidth = 1.4 + hoverT * 0.6;
    ctx.stroke();

    ctx.font = '800 13px system-ui, sans-serif';
    ctx.fillStyle = hoverT > 0.35 ? '#ffffff' : edgeColor;
    ctx.fillText(`${i + 1}`, cardW * 0.5, keyY + 4.5);

    // 9. Top-left Graft Guarantee gold badge (when card is marked graft: true).
    if (isGraft) {
      const graftLabel = t('✦ 嫁接必出', '✦ GRAFT');
      const graftW = small ? 72 : 90;
      const graftH = 22;
      const graftLocalX = 12;
      const graftLocalY = -5;
      cutRect(ctx, graftLocalX, graftLocalY, graftW, graftH, 5);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.96)';
      ctx.fill();
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.font = `800 ${small ? 9.5 : 10.5}px system-ui, sans-serif`;
      ctx.fillStyle = '#1c1003';
      ctx.fillText(graftLabel, graftLocalX + graftW / 2, graftLocalY + graftH / 2 + 3.5, graftW - 8);
    }

    // 10. Top-corner lock toggle badge (keeps card across one reroll).
    if (showLockControl) {
      const lockKey = ['Q', 'W', 'E'][i] || '';
      const lockLabel = isLocked
        ? t('已锁定 LOCKED', 'LOCKED')
        : t(`锁定 ${lockKey}`, `Lock ${lockKey}`);
      cutRect(ctx, lockLocalX, lockLocalY, lockW, lockH, 5);
      ctx.fillStyle = isLocked
        ? 'rgba(251, 191, 36, 0.95)'
        : lockHover ? 'rgba(30, 41, 78, 0.96)' : 'rgba(10, 8, 28, 0.92)';
      ctx.fill();
      ctx.strokeStyle = isLocked
        ? '#fef3c7'
        : lockHover ? '#fbbf24' : 'rgba(148, 163, 184, 0.6)';
      ctx.lineWidth = isLocked || lockHover ? 1.5 : 1;
      ctx.stroke();
      ctx.font = `800 ${small ? 9.5 : 10.5}px system-ui, sans-serif`;
      ctx.fillStyle = isLocked ? '#1c1003' : lockHover ? '#fde68a' : '#cbd5e1';
      ctx.fillText(lockLabel, lockLocalX + lockW / 2, lockLocalY + lockH / 2 + 3.5, lockW - 8);
    }

    ctx.restore();
  });

  if ((world.rerolls || 0) > 0) {
    const lockedIdx = Number.isInteger(world.lockedChoice) ? world.lockedChoice : null;
    const rerollW = Math.min(world.width - 32, 340);
    const rerollLabel = lockedIdx !== null
      ? t(`重抽其余 (R) · 剩 ${world.rerolls} 次 · 已锁 #${lockedIdx + 1}`,
        `Reroll Others (R) · ${world.rerolls} left · #${lockedIdx + 1} Locked`)
      : t(`重抽 (R) · 剩 ${world.rerolls} 次 · Q/W/E 可锁1张`,
        `Reroll (R) · ${world.rerolls} left · Q/W/E Lock 1`);
    button(ctx, world, cx - rerollW / 2, baseY + cardH + 12, rerollW, 40,
      rerollLabel, 'reroll', '#67e8f9', { fontSize: small ? 12 : 14 });
  }

  ctx.restore();
}

function drawSettlementCard(ctx, world, { won, topY }) {
  const cx = world.width / 2;
  const compact = world.height < 480;
  const small = world.width < 680 || compact;
  const cardW = Math.min(640, world.width - 32);
  const unlocked = world.newlyUnlocked || [];
  const hasUnlock = unlocked.length > 0;
  const cols = compact ? 3 : (small ? 2 : 3);
  const rowsCount = Math.ceil(6 / cols);
  const cellH = compact ? 34 : 48;
  const cardH = (won ? (compact ? 64 : 106) : (compact ? 86 : 134)) + rowsCount * cellH + (hasUnlock ? (compact ? 32 : 44) : 0);
  const x = cx - cardW / 2;
  const y = topY;

  cutRect(ctx, x, y, cardW, cardH, compact ? 10 : 14);
  ctx.fillStyle = '#0c0b1c';
  ctx.fill();
  ctx.strokeStyle = won ? 'rgba(253, 224, 71, 0.65)' : 'rgba(251, 113, 133, 0.6)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  let curY = y + (compact ? 20 : 28);
  // Cause of death banner on Game Over
  if (!won) {
    const cause = world.stats?.deathCause || '虚空侵蚀';
    ctx.textAlign = 'center';
    ctx.font = `800 ${small ? 13 : 16}px system-ui, sans-serif`;
    ctx.fillStyle = '#fda4af';
    ctx.fillText(L(`死因：${cause}`), cx, curY, cardW - 32);
    curY += compact ? 20 : 28;
  }

  // 2x3 settlement telemetry grid
  const dealt = Math.round(world.stats?.damageDealt || 0);
  const taken = Math.round(world.stats?.damageTaken || 0);
  const cells = [
    ['生存时间', formatRunTime(world.runTime)],
    ['到达波次', `Wave ${world.wave}${world.endless ? ' ∞' : ''}`],
    ['击杀数', `${world.kills}`],
    ['得分 / 纪录', `${world.score} / ${world.best}`],
    ['最高连杀', `${world.bestCombo || 0} 连杀`],
    ['造成 / 承受伤害', `${dealt} / ${taken}`],
  ];
  const cellW = (cardW - 36) / cols;
  cells.forEach(([label, val], i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cellX = x + 18 + col * cellW;
    const cellY = curY + row * cellH;
    ctx.textAlign = 'center';
    ctx.font = `600 ${compact ? 11.5 : SETTLEMENT_LABEL_FONT_PX}px system-ui, sans-serif`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(L(label), cellX + cellW / 2, cellY + (compact ? 9 : 12));
    ctx.font = `800 ${compact ? 12.5 : small ? 14 : 16}px system-ui, sans-serif`;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(L(val), cellX + cellW / 2, cellY + (compact ? 24 : 32), cellW - 10);
  });

  let footerY = curY + rowsCount * cellH + (compact ? 8 : 14);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 20, footerY - (compact ? 6 : 12));
  ctx.lineTo(x + cardW - 20, footerY - (compact ? 6 : 12));
  ctx.stroke();

  const summary = world.buildSummary || formatBuildSummary(world.player);
  ctx.textAlign = 'center';
  ctx.font = `700 ${compact ? 11 : small ? 12 : 13.5}px system-ui, sans-serif`;
  ctx.fillStyle = '#c4b5fd';
  ctx.fillText(L(`构筑总结：${summary}`), cx, footerY + 5, cardW - 32);

  if (hasUnlock) {
    const achY = footerY + (compact ? 14 : 24);
    const achH = compact ? 22 : 30;
    cutRect(ctx, x + 20, achY, cardW - 40, achH, 6);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.font = `800 ${compact ? 11 : small ? 12 : 13}px system-ui, sans-serif`;
    ctx.fillStyle = '#fde68a';
    ctx.fillText(t(`★ 新解锁成就：${unlocked.join(' · ')}`, `★ New achievement: ${unlocked.map((u) => L(u)).join(' · ')}`), cx, achY + (compact ? 15 : 20), cardW - 56);
  }
  return y + cardH;
}

function modeSubtitle(world) {
  if (world.mode === 'challenge' && world.challengeSchool && SCHOOLS[world.challengeSchool]) {
    return t(`挑战模式 · 锁定流派：${SCHOOLS[world.challengeSchool].name}`,
      `Challenge · locked school: ${L(SCHOOLS[world.challengeSchool].name)}`);
  }
  if (world.mode === 'endless' || world.endless) return t('无尽模式', 'Endless');
  if (world.mode === 'practice') return t('练习模式 · 不计入生涯纪录', 'Practice · unrecorded');
  return t('标准模式', 'Standard');
}

export function drawGameOver(ctx, world) {
  drawOpaqueBackplate(ctx, world);
  const cx = world.width / 2;
  const compact = world.height < 480;
  const small = world.width < 640 || compact;
  ctx.save();
  ctx.textAlign = 'center';
  const titleY = compact ? 38 : Math.max(76, world.height * 0.16);
  ctx.font = `900 ${compact ? 26 : small ? 36 : 48}px system-ui, sans-serif`;
  ctx.fillStyle = '#fb7185';
  ctx.fillText('The Garden Falls', cx, titleY);
  ctx.font = `600 ${compact ? 12 : 15}px system-ui, sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(modeSubtitle(world), cx, titleY + (compact ? 18 : 28));

  const cardBottom = drawSettlementCard(ctx, world, { won: false, topY: titleY + (compact ? 28 : 46) });
  const btnH = compact ? 36 : 46;
  const btnY = Math.min(world.height - btnH - 12, cardBottom + (compact ? 10 : 22));
  const bw = small ? 148 : 200;
  const retryLabel = world.mode === 'practice' ? t('↻  再来练习', '↻  Practice Again') : '↻  Play Again';
  button(ctx, world, cx - bw - 8, btnY, bw, btnH, retryLabel, 'restart', '#7c3aed');
  button(ctx, world, cx + 8, btnY, bw, btnH, t('主菜单 Title', 'Title'), 'title', '#475569');
  ctx.restore();
}

export function drawVictory(ctx, world) {
  drawOpaqueBackplate(ctx, world);
  const cx = world.width / 2;
  const compact = world.height < 480;
  const small = world.width < 640 || compact;
  ctx.save();
  ctx.textAlign = 'center';
  const titleY = compact ? 38 : Math.max(76, world.height * 0.15);
  ctx.font = `900 ${compact ? 25 : small ? 34 : 46}px system-ui, sans-serif`;
  ctx.fillStyle = '#fde68a';
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 24;
  ctx.fillText('The Garden Blooms Again', cx, titleY);
  ctx.shadowBlur = 0;
  ctx.font = `600 ${compact ? 12 : 15}px system-ui, sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(t(`终焉之花已被斩落 · ${modeSubtitle(world)}`, `The Final Bloom has fallen · ${modeSubtitle(world)}`), cx, titleY + (compact ? 18 : 28));

  const cardBottom = drawSettlementCard(ctx, world, { won: true, topY: titleY + (compact ? 28 : 46) });
  const btnH = compact ? 36 : 46;
  const btnY = Math.min(world.height - btnH - 12, cardBottom + (compact ? 10 : 22));
  const canEndless = world.mode !== 'practice';
  if (canEndless) {
    const bw = small ? 110 : 180;
    const gap = 10;
    const total = bw * 3 + gap * 2;
    button(ctx, world, cx - total / 2, btnY, bw, btnH, '∞  Endless', 'endless', '#7c3aed', { fontSize: small ? 13 : 15 });
    button(ctx, world, cx - total / 2 + bw + gap, btnY, bw, btnH, '↻  Play Again', 'restart', '#b45309', { fontSize: small ? 13 : 15 });
    button(ctx, world, cx - total / 2 + (bw + gap) * 2, btnY, bw, btnH, '主菜单 Title', 'title', '#475569', { fontSize: small ? 13 : 15 });
  } else {
    const bw = small ? 148 : 200;
    button(ctx, world, cx - bw - 8, btnY, bw, btnH, '↻  再来练习', 'restart', '#38bdf8');
    button(ctx, world, cx + 8, btnY, bw, btnH, '主菜单 Title', 'title', '#475569');
  }
  ctx.restore();
}


export function drawSettings(ctx, world) {
  panel(ctx, world, 0.78);
  const cx = world.width / 2;
  const st = getSettings();
  ctx.save();
  ctx.textAlign = 'center';
  const twoCol = world.height < 560 && world.width >= 560;
  ctx.font = `800 ${twoCol ? 22 : 30}px system-ui, sans-serif`;
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(t('设置 Settings', 'Settings'), cx, twoCol ? 38 : world.height * 0.14);
  const rows = [
    [t('摇杆大小', 'Stick size'), `${Math.round(st.stickRadius)}`, 'set-stickRadius'],
    [t('摇杆透明度', 'Stick opacity'), st.stickOpacity.toFixed(2), 'set-stickOpacity'],
    [t('摇杆灵敏度', 'Stick sensitivity'), st.stickSensitivity.toFixed(1), 'set-stickSensitivity'],
    [t('左右手', 'Handedness'), st.leftHanded ? t('左手', 'Left') : t('右手', 'Right'), 'set-leftHanded'],
    [t('摇杆位置', 'Stick position'), st.fixedSticks ? t('固定', 'Fixed') : t('浮动', 'Floating'), 'set-fixedSticks'],
    [t('震屏强度', 'Screen shake'), st.shake.toFixed(1), 'set-shake'],
    [t('闪光强度', 'Flash'), st.flash.toFixed(1), 'set-flash'],
    [t('粒子强度', 'Particles'), st.particles.toFixed(1), 'set-particles'],
    [t('震动', 'Vibration'), st.vibration ? t('开', 'On') : t('关', 'Off'), 'set-vibration'],
    [t('自动开火', 'Auto-fire'), st.autoFire ? t('开', 'On') : t('关', 'Off'), 'set-autoFire'],
    [t('瞄准辅助', 'Aim assist'), st.aimAssist ? t('开', 'On') : t('关', 'Off'), 'set-aimAssist'],
    [t('音乐音量', 'Music volume'), st.musicVolume.toFixed(1), 'set-musicVolume'],
    [t('音效音量', 'SFX volume'), st.sfxVolume.toFixed(1), 'set-sfxVolume'],
    [t('语言', 'Language'), st.language === 'zh' ? '中文' : 'English', 'set-language'],
    [t('灰底背景', 'Grey background'), st.greyBg ? t('开', 'On') : t('关', 'Off'), 'set-greyBg'],
    [t('关闭特效', 'FX off'), st.fxOff ? t('开', 'On') : t('关', 'Off'), 'set-fxOff'],
  ];
  if (twoCol) {
    const gap = 12;
    const bw = Math.min(270, (world.width - 48 - gap) / 2);
    const perCol = Math.ceil(rows.length / 2);
    const startY = 54;
    const availH = world.height - startY - 64;
    const rowH = Math.min(40, Math.max(28, availH / perCol));
    rows.forEach(([label, value, action], i) => {
      const col = i < perCol ? 0 : 1;
      const r = i % perCol;
      const bx = col === 0 ? cx - bw - gap / 2 : cx + gap / 2;
      button(ctx, world, bx, startY + r * rowH, bw, rowH - 5, `${label}：${value}`, action, '#334155', { fontSize: 12.5 });
    });
    button(ctx, world, cx - 85, world.height - 52, 170, 38, t('返回 Back', 'Back'), 'settings-close', '#7c3aed');
  } else {
    const rowH = Math.min(42, Math.max(24, (world.height * 0.72) / rows.length));
    rows.forEach(([label, value, action], i) => {
      const bw = Math.min(380, world.width - 32);
      button(ctx, world, cx - bw / 2, world.height * 0.18 + i * rowH, bw, rowH - 6,
        `${label}：${value}`, action, '#334155');
    });
    button(ctx, world, cx - 90, world.height * 0.9, 180, 44, t('返回 Back', 'Back'), 'settings-close', '#7c3aed');
  }
  ctx.restore();
}
