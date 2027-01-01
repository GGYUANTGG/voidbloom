// The heads-up display: health, experience, wave and score, the boss bar,
// the dash cooldown, carried weapons and the wave banner. Drawn on canvas so
// screenshots show the full game, chrome and all.

import { WEAPONS } from './weapons.js?v=20270101d';
import { biomeForWave } from './config.js?v=20270101d';
import { ICON_COLOR, drawIcon, traceCutRect, traceCutDiamond } from './icons.js?v=20270101d';
import { SCHOOLS } from './builds.js?v=20270101d';
import { tutorialStepCount, currentTutorialStep, wrapTutorialText } from './tutorial-lazy.js?v=20270101d';
import { getSettings } from './settings.js?v=20270101d';
import { computeTouchLayout } from './input.js?v=20270101d';
import { L } from './i18n.js?v=20270101d';
import {
  resonanceThreshold, resonanceWindow, RESONANCE_COOLDOWN,
  pollenPetalProgress, POLLEN_INTERVAL,
} from './resonance.js?v=20270101d';

// Minimum HUD label font size (px) so Chinese labels stay legible even at cap 0.7.
export const HUD_MIN_LABEL_FONT_PX = 12;

// HUD scrims (<=19% of 720p combined height, halved alpha so backdrop breathes)
// and dimmed label palette (value < 120 so labels never compete with player/boss cores).
export const HUD_TOP_SCRIM_H = 84;
export const HUD_BOTTOM_SCRIM_H = 48;
export const HUD_LABEL_COLORS = Object.freeze({
  neutral: '#5d6977', // max 119, lum 103.5 (<120)
  cool: '#4a6f75',    // max 117, lum 103.6 (<120)
  accent: '#625877',  // max 119, lum 92.4 (<120)
});
// Low HP bar blinks in bright red (~200 lum peak, brighter than full #4ade80 ~184).
export const HUD_HP_LOW_COLORS = Object.freeze({
  bright: '#ffbab5',
  vivid: '#ff5252',
  border: '#ff6b6b',
});

// Bar fill gradients are vertical and bars sit at fixed y/h per layout, so
// cache per ctx by geometry+color instead of allocating ~4 gradients per frame.
const barGradientsByCtx = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
const measureCacheByCtx = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
const tutorialLayoutByCtx = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
let scrimCache = { ctx: null, height: 0, top: null, bottom: null };
let pulseCache = { ctx: null, width: 0, height: 0, grad: null };

export function measureTextCached(ctx, text) {
  const str = String(text ?? '');
  if (!measureCacheByCtx || !ctx) return ctx.measureText(str).width;
  let map = measureCacheByCtx.get(ctx);
  if (!map) {
    map = new Map();
    measureCacheByCtx.set(ctx, map);
  }
  const key = `${ctx.font || ''}\0${str}`;
  let w = map.get(key);
  if (w === undefined) {
    w = ctx.measureText(str).width;
    if (map.size >= 512) map.clear();
    map.set(key, w);
  }
  return w;
}

function getResonancePulseGrad(ctx, width, height) {
  if (pulseCache.ctx === ctx && pulseCache.width === width && pulseCache.height === height && pulseCache.grad) {
    return pulseCache.grad;
  }
  const grad = ctx.createRadialGradient(
    width / 2, height / 2, Math.min(width, height) * 0.32,
    width / 2, height / 2, Math.max(width, height) * 0.72,
  );
  grad.addColorStop(0, 'rgba(34, 211, 238, 0)');
  grad.addColorStop(0.68, 'rgba(103, 232, 249, 0.35)');
  grad.addColorStop(1, 'rgba(165, 243, 252, 1)');
  pulseCache = { ctx, width, height, grad };
  return grad;
}

function getHudScrims(ctx, height) {
  if (scrimCache.ctx === ctx && scrimCache.height === height && scrimCache.top && scrimCache.bottom) {
    return scrimCache;
  }
  const top = ctx.createLinearGradient(0, 0, 0, HUD_TOP_SCRIM_H);
  top.addColorStop(0, 'rgba(5, 3, 15, 0.31)');
  top.addColorStop(0.55, 'rgba(5, 3, 15, 0.13)');
  top.addColorStop(1, 'rgba(5, 3, 15, 0)');
  const bottom = ctx.createLinearGradient(0, Math.max(0, height - HUD_BOTTOM_SCRIM_H), 0, height);
  bottom.addColorStop(0, 'rgba(5, 3, 15, 0)');
  bottom.addColorStop(0.55, 'rgba(5, 3, 15, 0.11)');
  bottom.addColorStop(1, 'rgba(5, 3, 15, 0.22)');
  scrimCache = { ctx, height, top, bottom };
  return scrimCache;
}
function barGradient(ctx, y, h, fill) {
  if (!barGradientsByCtx) {
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.35, fill);
    grad.addColorStop(1, fill);
    return grad;
  }
  let map = barGradientsByCtx.get(ctx);
  if (!map) { map = new Map(); barGradientsByCtx.set(ctx, map); }
  const key = `${y}|${h}|${fill}`;
  let grad = map.get(key);
  if (!grad) {
    grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.35, fill);
    grad.addColorStop(1, fill);
    if (map.size > 32) map.clear();
    map.set(key, grad);
  }
  return grad;
}

// Angled crystal-frame bar: slanted ends, dark glass track, gradient fill
// with segment ticks, bright leading edge. No plain rectangles.
function bar(ctx, x, y, w, h, fraction, fill, back = 'rgba(10,6,26,0.72)', borderColor = 'rgba(196,181,253,0.45)') {
  const slant = Math.min(8, h * 0.9);
  const frac = Math.max(0, Math.min(1, fraction));
  const frame = (inset) => {
    ctx.beginPath();
    ctx.moveTo(x + slant + inset, y + inset);
    ctx.lineTo(x + w - inset, y + inset);
    ctx.lineTo(x + w - slant - inset, y + h - inset);
    ctx.lineTo(x + inset, y + h - inset);
    ctx.closePath();
  };
  frame(0);
  ctx.fillStyle = back;
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.stroke();
  if (frac > 0) {
    ctx.save();
    frame(1.5);
    ctx.clip();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = barGradient(ctx, y, h, fill);
    ctx.fillRect(x, y, w * frac, h);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(5,2,16,0.35)';
    for (let tx = x + 24; tx < x + w * frac - 4; tx += 24) ctx.fillRect(tx, y, 2, h);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(x + w * frac - 2, y, 2, h);
    ctx.restore();
  }
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

// Species glyphs for the resonance counter: distinct shape + hue per kind
// (readable without color vision), empty slot = hollow diamond.
const RESONANCE_GLYPHS = {
  drifter: ['circle', '#c084fc'], darter: ['triangle', '#fb7185'],
  spitter: ['drop', '#4ade80'], weaver: ['diamond', '#f0abfc'],
  brute: ['hex', '#fb923c'], rooter: ['square', '#a3e635'],
  prism: ['diamond', '#67e8f9'], siphon: ['drop', '#f43f5e'],
  splitter: ['circle', '#facc15'], shieldbearer: ['hex', '#60a5fa'],
  healer: ['cross', '#86efac'], sniper: ['triangle', '#e879f9'],
  'boss-token-75': ['star', '#fde68a'], 'boss-token-p2': ['star', '#f0abfc'],
  'boss-token-p3': ['star', '#fb7185'],
};
function drawResonanceIcon(ctx, kind, cx, cy, r, alpha = 1, dim = false) {
  const glyph = kind ? RESONANCE_GLYPHS[kind] : null;
  ctx.save();
  ctx.globalAlpha = alpha * (dim && glyph ? 0.45 : 1);
  ctx.translate(cx, cy);
  ctx.beginPath();
  const shape = glyph ? glyph[0] : 'diamond';
  if (shape === 'circle') ctx.arc(0, 0, r, 0, Math.PI * 2);
  else if (shape === 'triangle') { ctx.moveTo(0, -r); ctx.lineTo(r, r * 0.8); ctx.lineTo(-r, r * 0.8); ctx.closePath(); }
  else if (shape === 'square') ctx.rect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7);
  else if (shape === 'cross') {
    const w = r * 0.38;
    ctx.moveTo(-w, -r); ctx.lineTo(w, -r); ctx.lineTo(w, -w); ctx.lineTo(r, -w);
    ctx.lineTo(r, w); ctx.lineTo(w, w); ctx.lineTo(w, r); ctx.lineTo(-w, r);
    ctx.lineTo(-w, w); ctx.lineTo(-r, w); ctx.lineTo(-r, -w); ctx.lineTo(-w, -w);
    ctx.closePath();
  } else {
    const points = shape === 'hex' ? 6 : shape === 'star' ? 10 : 4;
    for (let i = 0; i < points; i++) {
      const a = (i / points) * Math.PI * 2 - Math.PI / 2;
      const rr = shape === 'star' && i % 2 ? r * 0.5 : r;
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  if (glyph) { ctx.fillStyle = glyph[1]; ctx.fill(); }
  else { ctx.strokeStyle = 'rgba(148,163,184,0.4)'; ctx.lineWidth = 1.2; ctx.stroke(); }
  ctx.restore();
}

function drawPollenPetal(ctx, cx, cy, angle, len, lit, pulse = false) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.45, -len * 0.42, len, 0);
  ctx.quadraticCurveTo(len * 0.45, len * 0.42, 0, 0);
  ctx.closePath();
  if (lit) {
    ctx.fillStyle = pulse ? '#fde047' : '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(15, 10, 32, 0.72)';
    ctx.fill();
    ctx.strokeStyle = pulse ? 'rgba(253, 224, 71, 0.85)' : 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = pulse ? 1.3 : 1;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawHud(ctx, world) {
  const { width, height } = world;
  const player = world.player;
  const pad = Math.max(16, Math.min(24, Math.round(width * 0.02)));
  const wave = Math.max(1, world.wave);
  const biome = biomeForWave(wave);

  ctx.save();

  // Top & bottom translucent HUD scrims (<=19% height, halved alpha).
  const scrims = getHudScrims(ctx, height);
  ctx.fillStyle = scrims.top;
  ctx.fillRect(0, 0, width, HUD_TOP_SCRIM_H);
  ctx.fillStyle = scrims.bottom;
  ctx.fillRect(0, Math.max(0, height - HUD_BOTTOM_SCRIM_H), width, HUD_BOTTOM_SCRIM_H);

  // Resonance screen pulse: soft cyan edge vignette glow driven by world.resonanceFlash.
  if ((world.resonanceFlash || 0) > 0 && !world.fxOff && world.state === 'playing') {
    const flashMul = Math.max(0, Math.min(1.5, getSettings().flash ?? 1));
    if (flashMul > 0) {
      const dur = world.resonanceFlashMax || 0.75;
      const u = Math.max(0, Math.min(1, world.resonanceFlash / dur));
      const env = Math.pow(u, 1.35);
      const edgeAlpha = Math.min(0.52, 0.34 * env * flashMul);
      ctx.globalAlpha = edgeAlpha;
      ctx.fillStyle = getResonancePulseGrad(ctx, width, height);
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }

  // Top-left: Health bar + Dash cooldown (kept compact within top-left corner).
  const hpW = Math.min(228, Math.max(150, Math.round(width * 0.18)));
  const hpRatio = player.hp / player.maxHp;
  const lowHp = hpRatio <= 0.3;
  const lowBlinkBright = world.fxOff || Math.sin((world.time || 0) * Math.PI * 12) >= 0;
  const hpFill = lowHp
    ? (lowBlinkBright ? HUD_HP_LOW_COLORS.bright : HUD_HP_LOW_COLORS.vivid)
    : '#4ade80';
  bar(ctx, pad, 20, hpW, 15, hpRatio, hpFill, 'rgba(10,6,26,0.72)', lowHp ? HUD_HP_LOW_COLORS.border : 'rgba(196,181,253,0.45)');
  ctx.textAlign = 'left';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = HUD_LABEL_COLORS.neutral;
  ctx.fillText('HP', pad, 51);
  const hpLabelW = Math.ceil(measureTextCached(ctx, 'HP '));
  ctx.fillStyle = lowHp ? HUD_HP_LOW_COLORS.bright : '#cbd5e1';
  ctx.fillText(`${Math.ceil(player.hp)} / ${player.maxHp}`, pad + hpLabelW, 51);

  const dashFraction = 1 - Math.max(0, player.dashCooldown) / (1.6 * (player.dashCooldownMul || 1));
  const barX = pad + 50;
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillStyle = HUD_LABEL_COLORS.neutral;
  ctx.fillText('DASH', pad, 72);
  bar(ctx, barX, 63, 76, 8, dashFraction, '#7dd3fc');
  // Overload charge + ready cue + active buff indicator (Q releases)
  const ovActive = (world.overloadActive || 0) > 0;
  const ovReady = (world.overload || 0) >= 100;
  ctx.fillStyle = ovActive ? '#fde047' : ovReady ? '#ffd166' : HUD_LABEL_COLORS.neutral;
  ctx.fillText(getSettings().language === 'en' ? 'BLOOM' : '绽放', pad, 92);
  bar(ctx, barX, 83, 76, 8, ovActive ? (world.overloadActive / 3) : (world.overload || 0) / 100,
    ovActive ? '#fde047' : ovReady ? '#ffd166' : '#c084fc');
  if (ovActive) {
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText(`${getSettings().language === 'en' ? 'ACTIVE' : '强化'} ${world.overloadActive.toFixed(1)}s`, barX + 82, 92);
  } else if (ovReady) {
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('[Q] READY', barX + 82, 92);
  }
  let leftY = 112;
  // Core heat gauge when player carries heat_sink or critical_heat
  if (player.build?.abilities.has('heat_sink') || player.build?.abilities.has('critical_heat')) {
    const overheated = (player.build.overheatTimer || 0) > 0;
    const heatLabel = L(overheated ? '过热' : '热量');
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = overheated ? '#fb7185' : '#fb923c';
    ctx.fillText(heatLabel, pad, leftY);
    const heatBarX = Math.max(barX, pad + Math.ceil(measureTextCached(ctx, heatLabel)) + 8);
    bar(ctx, heatBarX, leftY - 9, 76, 7, (player.build.heat || 0) / 100, overheated ? '#fb7185' : '#fb923c');
    leftY += 19;
  }
  // Resonance counter: one icon per collected species (shape+color coded),
  // decay bar = streak window left, clear animation fades/sinks the icons,
  // cooldown shows as a refilling grey row. Always visible once the run
  // has started so the threshold is learnable before the first bloom.
  {
    const resNeed = resonanceThreshold(world);
    const kinds = world.resonanceKinds || [];
    const clearing = (world.resonanceClearTimer || 0) > 0;
    const shown = clearing && kinds.length === 0 ? (world.resonanceClearKinds || []) : kinds;
    const cd = world.resonanceCooldown || 0;
    const resLabel = L(`共鸣 ${kinds.length}/${resNeed}`);
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = cd > 0 ? HUD_LABEL_COLORS.neutral : HUD_LABEL_COLORS.cool;
    ctx.fillText(resLabel, pad, leftY);
    const iconX0 = pad + Math.max(66, Math.ceil(measureTextCached(ctx, resLabel)) + 12);
    for (let i = 0; i < resNeed; i++) {
      const kind = shown[i];
      const cx = iconX0 + i * 15;
      let cy = leftY - 4;
      let alpha = 1;
      if (clearing && kind) {
        const u = 1 - world.resonanceClearTimer / 0.6;
        cy += u * 7; alpha = 1 - u;
      }
      drawResonanceIcon(ctx, kind, cx, cy, 5.2, alpha, cd > 0);
    }
    // Decay / cooldown bar under the icons.
    const barW = Math.max(46, resNeed * 15 - 4);
    const frac = cd > 0 ? 1 - cd / RESONANCE_COOLDOWN
      : kinds.length ? Math.max(0, Math.min(1, (world.resonanceTimer || 0) / resonanceWindow(world))) : 0;
    ctx.fillStyle = 'rgba(148,163,184,0.25)';
    ctx.fillRect(iconX0 - 5, leftY + 3, barW, 3);
    if (frac > 0) {
      ctx.fillStyle = cd > 0 ? 'rgba(148,163,184,0.7)' : frac < 0.3 ? '#fb7185' : '#67e8f9';
      ctx.fillRect(iconX0 - 5, leftY + 3, barW * frac, 3);
    }
    // 3-petal Pollen Circuit progress (blooms % 3) + live circuit / graft cue.
    const petalCx = iconX0 + Math.max(resNeed, 3) * 15 + 16;
    const petalCy = leftY - 2;
    const circuit = world.pollenCircuit;
    const progress = pollenPetalProgress(world);
    const activePulse = Boolean(circuit) && !world.fxOff;
    const popFrac = Math.max(0, Math.min(1, (world.pollenCounterPop || 0) / 0.35));
    const popScale = 1 + 0.6 * popFrac;
    for (let i = 0; i < POLLEN_INTERVAL; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / POLLEN_INTERVAL;
      const lit = circuit ? Boolean(circuit.nodes?.[i]?.collected) : (i < progress);
      drawPollenPetal(ctx, petalCx, petalCy, a, 8.2 * popScale, lit, activePulse);
    }
    ctx.beginPath();
    ctx.arc(petalCx, petalCy, 1.9 * popScale, 0, Math.PI * 2);
    ctx.fillStyle = circuit ? '#fef08a' : (progress > 0 ? '#fde68a' : 'rgba(251,191,36,0.5)');
    ctx.fill();
    if (circuit) {
      const urgent = (circuit.timer || 0) / (circuit.maxTimer || 7) < 0.3;
      ctx.save();
      ctx.translate(petalCx + 13, leftY);
      if (popScale > 1) ctx.scale(popScale, popScale);
      ctx.font = '800 12px system-ui, sans-serif';
      ctx.fillStyle = urgent ? '#fb7185' : '#fde047';
      ctx.fillText(`${circuit.collectedCount || 0}/3 · ${Math.max(0, circuit.timer || 0).toFixed(1)}s`, 0, 0);
      ctx.restore();
    } else if (world.graftGuarantee) {
      ctx.save();
      ctx.translate(petalCx + 13, leftY);
      if (popScale > 1) ctx.scale(popScale, popScale);
      ctx.font = '800 12px system-ui, sans-serif';
      ctx.fillStyle = '#fde68a';
      ctx.fillText(L('✦ 嫁接就绪'), 0, 0);
      ctx.restore();
    }
    leftY += 20;
  }
  if (world.combo >= 5) {
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(L(`${world.combo} 连杀`), pad, leftY + 2);
  }

  // Top-center: Wave header + dimmed biome subtitle + centered boss bar.
  ctx.textAlign = 'center';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(world.endless ? `Wave ${world.wave} ∞` : `Wave ${wave}`, width / 2, 34);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = HUD_LABEL_COLORS.accent;
  ctx.fillText(biome.name, width / 2, 52);

  if (world.mode === 'challenge' && world.challengeSchool && SCHOOLS[world.challengeSchool]) {
    const sc = SCHOOLS[world.challengeSchool];
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = sc.color;
    ctx.fillText(L(`挑战锁定 · ${sc.name}`), width / 2, 67);
  } else if (world.mode === 'practice') {
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(L('练习模式 · 死亡不计纪录'), width / 2, 67);
  }

  if (world.boss && world.boss.hp > 0) {
    const boss = world.boss;
    const narrow = width < 600;
    const bossW = narrow ? Math.max(150, width - 40) : Math.min(380, Math.max(180, width - 360));
    const baseName = (boss.bossName || 'THE HOLLOW BLOOM').toUpperCase();
    const phaseTag = boss.maxPhases ? ` · P${boss.phase || 1}/${boss.maxPhases}` : '';
    const stateTag = boss.action === 'shield' ? ' [SHIELD]'
      : boss.action === 'exposed' ? ' [CORE EXPOSED]'
      : boss.action === 'overheat' ? ' [OVERHEAT]'
      : boss.entranceTimer > 0 ? ' [INCOMING]' : '';
    const bossTop = narrow ? 116 : ((world.mode === 'challenge' || world.mode === 'practice') ? 84 : 74);
    ctx.textAlign = 'center';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = boss.action === 'exposed' || boss.action === 'overheat' ? '#fcd34d' : '#f0abfc';
    ctx.fillText(`${baseName}${phaseTag}${stateTag}`, width / 2, bossTop);
    bar(ctx, width / 2 - bossW / 2, bossTop + 7, bossW, 10, boss.hp / boss.maxHp, '#e879f9');
  }

  // Top-right: Score + dimmed kills/time telemetry.
  ctx.textAlign = 'right';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillStyle = '#fde68a';
  ctx.fillText(`${world.score}`, width - pad, 32);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = HUD_LABEL_COLORS.neutral;
  ctx.fillText(`${world.kills} kills · ${formatTime(world.runTime)}`, width - pad, 50);

  // Top-right utility icon buttons: Pause, Sound, Fullscreen.
  if (world.state === 'playing') {
    const bw = 38;
    const bh = 36;
    const gap = 8;
    const by = 60;
    const controls = [
      {
        action: 'pause',
        icon: 'pause',
        color: ICON_COLOR,
        accent: null,
        active: false,
      },
      {
        action: 'sound',
        icon: world.soundOn ? 'sound-on' : 'sound-off',
        color: world.soundOn ? ICON_COLOR : 'rgba(232,227,213,0.55)',
        accent: world.soundOn ? '#c4b5fd' : '#fb7185',
        active: !world.soundOn,
      },
      {
        action: 'fullscreen',
        icon: world.isFullscreen ? 'fullscreen-exit' : 'fullscreen-enter',
        color: ICON_COLOR,
        accent: world.isFullscreen ? '#a5b4fc' : '#c4b5fd',
        active: Boolean(world.isFullscreen),
      },
    ];
    controls.forEach((ctrl, i) => {
      const bx = width - pad - bw - i * (bw + gap);
      const hover = world.mouseX >= bx && world.mouseX <= bx + bw
        && world.mouseY >= by && world.mouseY <= by + bh;
      traceCutRect(ctx, bx, by, bw, bh, 6);
      ctx.fillStyle = hover
        ? 'rgba(30,22,58,0.9)'
        : ctrl.active ? 'rgba(22,14,44,0.82)' : 'rgba(10,6,26,0.72)';
      ctx.fill();
      ctx.strokeStyle = hover
        ? 'rgba(232,227,213,0.75)'
        : ctrl.active ? 'rgba(196,181,253,0.6)' : 'rgba(196,181,253,0.36)';
      ctx.lineWidth = hover ? 1.5 : 1.1;
      ctx.stroke();
      drawIcon(ctx, ctrl.icon, bx + bw / 2, by + bh / 2, 18, {
        color: ctrl.color,
        accent: ctrl.accent,
      });
      world.buttons.push({ x: bx, y: by, w: bw, h: bh, action: ctrl.action });
    });
  }

  // Bottom: Full-width slim XP bar + dimmed Lv label with readable level number.
  bar(ctx, pad, height - 18, width - pad * 2, 8, player.xp / player.xpNext, '#67e8f9', 'rgba(255,255,255,0.10)');
  ctx.textAlign = 'left';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = HUD_LABEL_COLORS.cool;
  ctx.fillText('Lv', pad, height - 27);
  const lvLabelW = Math.ceil(measureTextCached(ctx, 'Lv '));
  ctx.fillStyle = '#bae6fd';
  ctx.fillText(`${player.level}`, pad + lvLabelW, height - 27);

  // Bottom-right: Carried weapon diamond slots (vector icon + level digit).
  const weapons = [...player.weapons].reverse();
  const slotStep = 50;
  const slotY = height - 52;
  // Touch: fixed right stick (r up to 90) sits over the bottom-right corner;
  // slide the weapon row left so slot 0 clears the stick rim at any radius.
  let slotRight = width - pad - 22;
  if (world.touchUsed) {
    const layout = computeTouchLayout(getSettings());
    slotRight = Math.min(slotRight, layout.rightStick.x - layout.rightStick.r - 36);
  }
  const formWeapon = player.weapons.find((w) => WEAPONS[w.id]?.formOnly === player.form) || player.weapons[0];
  if (formWeapon && WEAPONS[formWeapon.id]) {
    const fSpec = WEAPONS[formWeapon.id];
    ctx.textAlign = 'right';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = fSpec.color;
    ctx.fillText(`${L(fSpec.name)} Lv.${formWeapon.level}`, slotRight + 22, slotY - 30);
  }

  weapons.forEach((weapon, i) => {
    const spec = WEAPONS[weapon.id];
    const color = spec ? spec.color : ICON_COLOR;
    const cx = slotRight - i * slotStep;

    traceCutDiamond(ctx, cx, slotY, 22, 4.5);
    ctx.fillStyle = 'rgba(10,6,26,0.78)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    traceCutDiamond(ctx, cx, slotY, 18, 3.5);
    ctx.strokeStyle = 'rgba(232,227,213,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    drawIcon(ctx, weapon.id, cx, slotY, 18, { color: ICON_COLOR, accent: color });

    // Level digit badge anchored on the lower-right facet.
    const badgeX = cx + 13;
    const badgeY = slotY + 13;
    traceCutDiamond(ctx, badgeX, badgeY, 10, 2);
    ctx.fillStyle = 'rgba(10,6,26,0.94)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillStyle = ICON_COLOR;
    ctx.fillText(`${weapon.level}`, badgeX, badgeY + 4);
  });

  if (hpRatio < 0.28 && world.state === 'playing') {
    ctx.fillStyle = `rgba(190, 18, 60, ${0.10 + 0.06 * Math.sin(world.time * 7)})`;
    ctx.fillRect(0, 0, width, height);
  }

  // Announcement stack: queued banners render in fixed vertical slots below
  // the wave/boss header, so Wave / boss intro / practice / overload notices
  // can never overlap each other or the top-center HUD.
  // Level-up header (THE GARDEN GROWS) sits at the same top-center slot;
  // banners wait behind it instead of ghosting through.
  const banners = world.state === 'levelup' ? []
    : (world.banners && world.banners.length)
      ? world.banners.slice(0, 3)
      : (world.banner ? [world.banner] : []);
  banners.forEach((banner, i) => {
    const age = (banner.maxLife || banner.life) - banner.life;
    const alpha = Math.max(0, Math.min(1, age / 0.18, banner.life / 0.45));
    // Below the boss name+bar even in narrow/practice layouts (bossTop up
    // to 116 + bar), with a dark backing so text stays readable over the
    // boss body instead of the HP bar crossing the glyphs.
    const slotY = (world.boss ? 196 : 138) + i * 76;
    ctx.globalAlpha = alpha * 0.55;
    ctx.fillStyle = '#050210';
    const bw = Math.min(width - 80, 560);
    ctx.fillRect(width / 2 - bw / 2, slotY - (i === 0 ? 38 : 27), bw, i === 0 ? 80 : 60);
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.font = `900 ${i === 0 ? 40 : 27}px system-ui, sans-serif`;
    ctx.fillStyle = ICON_COLOR;
    ctx.fillText(banner.text, width / 2, slotY, Math.min(width - 48, 528));
    if (banner.sub) {
      ctx.font = `600 ${i === 0 ? 16 : 13}px system-ui, sans-serif`;
      ctx.fillStyle = biome.petal;
      ctx.fillText(banner.sub, width / 2, slotY + (i === 0 ? 27 : 21), width - 48);
    }
  });
  ctx.globalAlpha = 1;

  // First-run sequential tutorial hint bar (non-blocking, with Skip button).
  if (world.state === 'playing' && world.tutorial && world.tutorial.active) {
    const playerForm = world.player?.form || 'pulse';
    const step = currentTutorialStep(world.tutorial, playerForm);
    if (step) {
      const lang = getSettings().language === 'en' ? 'en' : 'zh';
      const hintText = step[lang] || step.zh;
      const skipLabel = lang === 'en' ? 'Skip' : '跳过';
      // The logical view is fixed (1280x720) and letterboxed, so on a 390px
      // phone 13px logical type renders ~4px tall and long EN copy was
      // squished by fillText maxWidth. Size the pill in logical units from
      // the physical viewport instead: ~12px on-screen type, pill spanning
      // the usable screen width, copy wrapped (never condensed/clipped).
      const vw = typeof window !== 'undefined' ? window.innerWidth : width;
      const vh = typeof window !== 'undefined' ? window.innerHeight : height;
      const viewScale = Math.min(vw / width, vh / height) || 1;
      const fontPx = Math.min(40, Math.max(13, 12 / viewScale));
      const auxFontPx = Math.max(HUD_MIN_LABEL_FONT_PX, Math.round(fontPx * 0.85));
      const boosted = fontPx > 13.5;
      const pillW = boosted
        ? Math.min(width - 32, (vw - 16) / viewScale)
        : (width >= 760 ? Math.min(540, width - 320) : Math.min(460, width - 28));
      const pillX = (width - pillW) / 2;
      const badge = `${world.tutorial.stepIndex + 1}/${tutorialStepCount()}`;
      const gap = Math.max(10, fontPx * 0.7);
      const layoutKey = `${lang}|${playerForm}|${world.tutorial.stepIndex}|${Math.round(fontPx * 10)}|${Math.round(pillW)}`;
      let tutLayout = tutorialLayoutByCtx?.get(ctx);
      if (!tutLayout || tutLayout.key !== layoutKey) {
        ctx.font = `800 ${auxFontPx}px system-ui, sans-serif`;
        const badgeW = measureTextCached(ctx, badge);
        ctx.font = `700 ${auxFontPx}px system-ui, sans-serif`;
        const skipW = Math.max(54, measureTextCached(ctx, skipLabel) + fontPx * 1.4);
        const textLeft = pillX + gap + badgeW + gap;
        const skipX = pillX + pillW - skipW - gap * 0.6;
        const textMaxW = Math.max(80, skipX - textLeft - gap);
        ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
        const lines = wrapTutorialText((s) => measureTextCached(ctx, s), hintText, textMaxW, 3);
        tutLayout = { key: layoutKey, badgeW, skipW, lines };
        tutorialLayoutByCtx?.set(ctx, tutLayout);
      }
      const { badgeW, skipW, lines } = tutLayout;
      const textLeft = pillX + gap + badgeW + gap;
      const skipX = pillX + pillW - skipW - gap * 0.6;
      const lineH = fontPx * 1.25;
      const pillH = Math.max(34, lines.length * lineH + fontPx * 0.9);
      // Bottom-anchored: extra lines grow upward, never off the bottom edge.
      const pillY = height - 38 - pillH;

      traceCutRect(ctx, pillX, pillY, pillW, pillH, 8);
      ctx.fillStyle = 'rgba(10, 8, 28, 0.86)';
      ctx.fill();
      const flash = world.tutorial.completedFlash || 0;
      ctx.strokeStyle = flash > 0 ? '#4ade80' : 'rgba(196, 181, 253, 0.65)';
      ctx.lineWidth = flash > 0 ? 1.8 : 1.2;
      ctx.stroke();

      // Step counter badge, vertically centered in the (possibly tall) pill.
      ctx.textAlign = 'left';
      ctx.font = `800 ${auxFontPx}px system-ui, sans-serif`;
      ctx.fillStyle = '#fde68a';
      ctx.fillText(badge, pillX + gap, pillY + pillH / 2 + fontPx * 0.3);

      // Skip button on right edge of pill
      const skipH = Math.min(pillH - 10, Math.max(24, fontPx * 1.9));
      const skipY = pillY + (pillH - skipH) / 2;
      const hoverSkip = world.mouseX >= skipX && world.mouseX <= skipX + skipW
        && world.mouseY >= skipY && world.mouseY <= skipY + skipH;
      traceCutRect(ctx, skipX, skipY, skipW, skipH, 5);
      ctx.fillStyle = hoverSkip ? 'rgba(148, 163, 184, 0.35)' : 'rgba(30, 27, 56, 0.9)';
      ctx.fill();
      ctx.strokeStyle = hoverSkip ? '#f8fafc' : 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = `700 ${auxFontPx}px system-ui, sans-serif`;
      ctx.fillStyle = hoverSkip ? '#ffffff' : '#cbd5e1';
      ctx.fillText(skipLabel, skipX + skipW / 2, skipY + skipH / 2 + fontPx * 0.3);
      world.buttons.push({ x: skipX, y: skipY, w: skipW, h: skipH, action: 'tutorial-skip' });

      // Wrapped hint copy between counter and Skip button (no maxWidth
      // squish: every line already measures within textMaxW).
      ctx.textAlign = 'left';
      ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
      ctx.fillStyle = '#f1f5f9';
      const firstBaseline = pillY + pillH / 2 - ((lines.length - 1) * lineH) / 2 + fontPx * 0.35;
      lines.forEach((line, i) => ctx.fillText(line, textLeft, firstBaseline + i * lineH));
    }
  }
  ctx.restore();
}
