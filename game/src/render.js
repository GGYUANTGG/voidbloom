// Everything the player sees during a run: the garden backdrop, shards and
// hearts, lightning zaps, bullets, the brood, the Warden and the weather of
// falling petals. Capped screen shake and damage number pop are applied here.

import { sprites, PETAL_BY_BIOME } from './sprites.js?v=20270101d';
import { drawPlayerBody, drawEnemyBody, drawBolt, drawDeathParts, drawHazards, drawBossTelegraphs } from './art.js?v=20270101d';
import { drawBackdrop, drawForeground, getQuality } from './backdrop.js?v=20270101d';
import { biomeForWave } from './world.js?v=20270101d';
import { rng } from './random.js?v=20270101d';
import { getSettings } from './settings.js?v=20270101d';
import { pollenFlightPos } from './resonance.js?v=20270101d';

const SHAKE_CAP = 14;
export const RECOIL_CAM_CAP = 6.0;

export function computeRecoilCamOffset(recoilCamX, recoilCamY, shakeSetting, maxMag = RECOIL_CAM_CAP) {
  const s = Math.max(0, shakeSetting || 0);
  if (s <= 0) return { x: 0, y: 0 };
  const rx = (recoilCamX || 0) * s;
  const ry = (recoilCamY || 0) * s;
  const mag = Math.hypot(rx, ry);
  if (mag > maxMag && mag > 0) {
    const k = maxMag / mag;
    return { x: rx * k, y: ry * k };
  }
  return { x: rx, y: ry };
}

let vignette = null;
let vignetteKey = '';

function getVignette(width, height) {
  const key = `${width}x${height}`;
  if (vignette && vignetteKey === key) return vignette;
  // Half-resolution cache: the gradient is smooth, so upscaling is visually
  // identical and the per-frame full-screen blit samples a quarter of the
  // source pixels.
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(width / 2));
  canvas.height = Math.max(2, Math.round(height / 2));
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const gradient = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.74);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
  vignette = canvas;
  vignetteKey = key;
  return vignette;
}

// Cached unit-radius gravity-well gradient (was recreated per well per
// frame). Gradient coords are evaluated in user space at fill time, so
// scaling the ctx to the well radius reproduces the original falloff.
let wellGradient = null;
let wellGradientCtx = null;
function getWellGradient(ctx) {
  if (wellGradient && wellGradientCtx === ctx) return wellGradient;
  const grad = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
  grad.addColorStop(0, 'rgba(10,4,24,0.95)');
  grad.addColorStop(0.25, 'rgba(109,40,217,0.55)');
  grad.addColorStop(1, 'rgba(109,40,217,0)');
  wellGradient = grad;
  wellGradientCtx = ctx;
  return grad;
}

export function ambientPetalCap(quality) {
  if (quality === 'low') return 10;
  if (quality === 'medium') return 20;
  return Infinity;
}

function drawSprite(ctx, sprite, x, y, size, alpha = 1, rotation = 0) {
  if (!rotation) {
    if (alpha !== 1) {
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = prev * alpha;
      ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
      ctx.globalAlpha = prev;
    } else {
      ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
    }
    return;
  }
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
  ctx.restore();
}

function drawPollenCircuit(ctx, world, inView, segInView) {
  const circuit = world.pollenCircuit;
  if (!circuit || !Array.isArray(circuit.nodes) || circuit.nodes.length === 0) return;
  const nodes = circuit.nodes;
  const fxOff = Boolean(world.fxOff);
  const maxTimer = circuit.maxTimer || 7;
  const timer = Math.max(0, circuit.timer || 0);
  const frac = Math.max(0, Math.min(1, timer / maxTimer));
  const urgent = frac < 0.3;
  const t = world.time || 0;
  const pulse = fxOff ? 1 : (0.76 + 0.24 * Math.sin(t * (urgent ? 18 : 6)));

  ctx.save();
  // 1. Connecting triangle lines between the 3 pollen nodes.
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    if (!segInView(a.x, a.y, b.x, b.y, 60)) continue;
    ctx.save();
    if (a.collected && b.collected) {
      ctx.strokeStyle = '#fde047';
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 3;
    } else if (a.collected || b.collected) {
      ctx.strokeStyle = urgent ? '#fb923c' : '#fbbf24';
      ctx.globalAlpha = 0.72 * pulse;
      ctx.lineWidth = 2.2;
    } else {
      ctx.strokeStyle = urgent ? '#fb7185' : '#fbbf24';
      ctx.globalAlpha = (urgent ? 0.8 : 0.56) * pulse;
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      if (!fxOff) ctx.lineDashOffset = -t * 36;
    }
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 2. Pollen nodes: light pillars, ground rings, expiry arc & 3-petal core.
  for (const node of nodes) {
    if (!inView(node.x, node.y, 260)) continue;
    const r = node.radius || 24;
    if (node.collected) {
      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(node.x, node.y, r * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(node.x, node.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    const pillarH = 140 + 85 * frac;
    ctx.save();
    // Vertical light pillar (fades upward in layered shafts; fxOff uses clean flat beam).
    if (!fxOff) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = urgent ? 'rgba(251, 113, 133, 0.08)' : 'rgba(251, 191, 36, 0.08)';
      ctx.fillRect(node.x - 18, node.y - pillarH, 36, pillarH);
      ctx.fillStyle = urgent ? 'rgba(251, 146, 60, 0.14)' : 'rgba(251, 191, 36, 0.14)';
      ctx.fillRect(node.x - 10, node.y - pillarH * 0.88, 20, pillarH * 0.88);
      ctx.fillStyle = 'rgba(254, 243, 199, 0.36)';
      ctx.globalAlpha = pulse;
      ctx.fillRect(node.x - 2.5, node.y - pillarH * 0.75, 5, pillarH * 0.75);
      // Soft ground aura disc
      ctx.fillStyle = urgent ? 'rgba(251, 113, 133, 0.16)' : 'rgba(251, 191, 36, 0.16)';
      ctx.beginPath();
      ctx.arc(node.x, node.y, r * 1.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = urgent ? 'rgba(251, 113, 133, 0.24)' : 'rgba(251, 191, 36, 0.24)';
      ctx.fillRect(node.x - 4, node.y - pillarH * 0.85, 8, pillarH * 0.85);
      ctx.fillStyle = 'rgba(254, 243, 199, 0.6)';
      ctx.fillRect(node.x - 1, node.y - pillarH * 0.75, 2, pillarH * 0.75);
    }

    // Ground contrast disc + track ring
    ctx.fillStyle = 'rgba(12, 8, 28, 0.74)';
    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.24)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
    ctx.stroke();

    // Expiry countdown radial arc
    if (frac > 0) {
      ctx.strokeStyle = urgent ? '#fb7185' : '#fbbf24';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
    }

    // 3-petal golden blossom core
    ctx.save();
    ctx.translate(node.x, node.y);
    if (!fxOff) ctx.rotate(t * 1.4);
    for (let p = 0; p < 3; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(6, -6, 13, 0);
      ctx.quadraticCurveTo(6, 6, 0, 0);
      ctx.closePath();
      ctx.fillStyle = urgent ? '#fda4af' : '#fde047';
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Expiry countdown label below node
    ctx.textAlign = 'center';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = urgent ? '#fda4af' : '#fef3c7';
    ctx.fillText(`${timer.toFixed(1)}s`, node.x, node.y + r + 14);
    ctx.restore();
  }
  ctx.restore();
}

function drawPollenFlights(ctx, world, inView) {
  const flights = world.pollenFlights;
  const player = world.player;
  if (!flights || flights.length === 0 || !player) return;
  const fxOff = Boolean(world.fxOff);
  const t = world.time || 0;
  ctx.save();
  for (const fl of flights) {
    const pos = pollenFlightPos(fl, player);
    if (pos.done) continue;
    if (!inView(pos.x, pos.y, 120) && !inView(player.x, player.y, 120)) continue;
    if (!fxOff) {
      ctx.save();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(player.x, player.y);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (!fxOff) ctx.rotate(t * 7 + pos.u * 4);
    for (let p = 0; p < 3; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(4.5, -4.5, 9.5, 0);
      ctx.quadraticCurveTo(4.5, 4.5, 0, 0);
      ctx.closePath();
      ctx.fillStyle = '#fde047';
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function drawWorld(ctx, world) {
  const { width, height } = world;
  const biome = biomeForWave(Math.max(1, world.wave));
  ctx.save();

  // Scaled screen shake + directional recoil kick with hard caps so edges
  // stay inside backdrop overscan. Both respect the shake setting.
  const shakeSetting = getSettings().shake;
  const shake = Math.min(SHAKE_CAP, Math.max(0, world.shake || 0)) * shakeSetting;
  const recoilOff = computeRecoilCamOffset(world.recoilCamX, world.recoilCamY, shakeSetting);
  let ox = recoilOff.x;
  let oy = recoilOff.y;
  let rot = 0;
  if (shake > 0.15) {
    const angle = rng.angle();
    const mag = shake * rng.range(0.38, 0.76);
    ox += Math.cos(angle) * mag;
    oy += Math.sin(angle) * mag;
    if (shake > 4) {
      rot = rng.range(-1, 1) * Math.min(0.0045, (shake - 4) * 0.00045);
    }
  }
  if (Math.abs(ox) > 0.05 || Math.abs(oy) > 0.05 || rot !== 0) {
    if (rot !== 0) {
      ctx.translate(width / 2 + ox, height / 2 + oy);
      ctx.rotate(rot);
      ctx.translate(-width / 2, -height / 2);
    } else {
      ctx.translate(ox, oy);
    }
  }

  if (world.greyBg) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(-32, -32, width + 64, height + 64);
  } else {
    drawBackdrop(ctx, world, biome);
  }

  const petalSprite = sprites[PETAL_BY_BIOME[Math.floor((Math.max(1, world.wave) - 1) / 3) % 4]];
  // Cap ambient petal count by active quality tier (honoring world.quality
  // override when set) and hoist shared alpha once outside the loop.
  const activeQuality = world.quality || getQuality();
  const petalCap = ambientPetalCap(activeQuality);
  if (!world.greyBg && !world.fxOff && world.ambient.length > 0 && petalCap > 0) {
    const limit = Math.min(world.ambient.length, petalCap);
    ctx.save();
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < limit; i++) {
      const petal = world.ambient[i];
      ctx.save();
      ctx.translate(petal.x, petal.y);
      if (petal.rotation) ctx.rotate(petal.rotation);
      ctx.drawImage(petalSprite, -petal.size / 2, -petal.size / 2, petal.size, petal.size);
      ctx.restore();
    }
    ctx.restore();
  }

  const isPlaying = world.state === 'playing';
  const isSettlement = world.state === 'over' || world.state === 'win';
  const camActive = ['playing', 'levelup', 'paused'].includes(world.state)
    || (world.state === 'settings' && world.settingsReturn === 'paused');
  // Viewport culling (arena 1920x1080, view 1280x720): skip off-camera
  // draw commands; beams/links test segment bbox so telegraphs survive.
  const viewL = camActive ? (world.camX || 0) : 0;
  const viewT = camActive ? (world.camY || 0) : 0;
  const viewR = viewL + width, viewB = viewT + height;
  const inView = (x, y, m = 80) => x >= viewL - m && x <= viewR + m && y >= viewT - m && y <= viewB + m;
  const segInView = (x1, y1, x2, y2, m = 40) =>
    Math.max(x1, x2) >= viewL - m && Math.min(x1, x2) <= viewR + m &&
    Math.max(y1, y2) >= viewT - m && Math.min(y1, y2) <= viewB + m;

  // Settlement screens (over/win) render only backdrop + ambient so old-frame
  // enemies, player, lasers, and bullets never bleed behind settlement cards.
  if (!isSettlement) {
    ctx.save();
    if (camActive) ctx.translate(-(world.camX || 0), -(world.camY || 0));
    // Arena boundary so the fixed playfield edge is readable.
    if (camActive) { ctx.strokeStyle = 'rgba(167,139,250,0.35)'; ctx.lineWidth = 3; ctx.strokeRect(0, 0, world.arenaW, world.arenaH); }
    if (isPlaying) drawHazards(ctx, world);
    if (isPlaying) drawPollenCircuit(ctx, world, inView, segInView);

    // Edge-spawn warning rings (0.6s telegraph before enemies materialize).
    if (isPlaying) {
      for (const w of world.spawnWarnings || []) {
        if (!inView(w.x, w.y, 60)) continue;
        const frac = Math.max(0, Math.min(1, w.timer / (w.maxTimer || 0.6)));
        const r = 12 + frac * 22;
        const baseW = w.elite ? 2.8 : 2.0;
        ctx.save();
        ctx.setLineDash([6, 5]);
        // 2px white outline so spawn danger rings read cleanly over crimson biome.
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = baseW + 4;
        ctx.beginPath();
        ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = w.elite ? 'rgba(255, 209, 102, 0.95)' : 'rgba(244, 114, 182, 0.92)';
        ctx.lineWidth = baseW;
        ctx.beginPath();
        ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    if (world.shards.length > 0 || world.pickups.length > 0) {
      const prevA = ctx.globalAlpha;
      ctx.globalAlpha = prevA * 0.95;
      for (const shard of world.shards) {
        if (!inView(shard.x, shard.y, 40)) continue;
        const pulse = 1 + Math.sin(world.time * 6 + shard.x) * 0.15;
        const sz = (shard.big ? 30 : 21) * pulse;
        ctx.drawImage(shard.big ? sprites.shardBig : sprites.shard, shard.x - sz / 2, shard.y - sz / 2, sz, sz);
      }
      for (const pickup of world.pickups) {
        if (!inView(pickup.x, pickup.y, 50)) continue;
        const bobY = Math.sin(pickup.bob) * 4;
        ctx.drawImage(sprites.heart, pickup.x - 20, pickup.y + bobY - 20, 40, 40);
      }
      ctx.globalAlpha = prevA;
    }

    if (isPlaying) {
      for (const zap of world.zaps) {
        if (!segInView(zap.x1, zap.y1, zap.x2, zap.y2, 20)) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(0, zap.life / 0.14);
        ctx.strokeStyle = zap.color || '#c7d2fe';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(zap.x1, zap.y1);
        const segments = 4;
        for (let i = 1; i < segments; i++) {
          const t = i / segments;
          ctx.lineTo(
            zap.x1 + (zap.x2 - zap.x1) * t + rng.range(-7, 7),
            zap.y1 + (zap.y2 - zap.y1) * t + rng.range(-7, 7),
          );
        }
        ctx.lineTo(zap.x2, zap.y2);
        ctx.stroke();
        ctx.restore();
      }

      for (const bullet of world.enemyBullets) if (inView(bullet.x, bullet.y, 60)) drawBolt(ctx, bullet, false, world.time);
      for (const bullet of world.bullets) if (inView(bullet.x, bullet.y, 60)) drawBolt(ctx, bullet, true, world.time);

      drawBossTelegraphs(ctx, world);

      // Build-system battlefield objects: gravity wells, volt/fire trails, space rifts, funnels, summons, laser.
      for (const well of world.wells || []) {
        if (!inView(well.x, well.y, (well.radius || 60) + 40)) continue;
        ctx.save();
        const pulse = 1 + Math.sin(world.time * 5) * 0.06;
        ctx.save();
        ctx.translate(well.x, well.y);
        ctx.scale(well.radius * pulse, well.radius * pulse);
        ctx.fillStyle = getWellGradient(ctx);
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = 'rgba(196,181,253,0.8)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(well.x, well.y, 26 * pulse, world.time * 3, world.time * 3 + 4.2); ctx.stroke();
        ctx.restore();
      }
      for (const v of world.voltTrails || []) {
        if (!inView(v.x, v.y, (v.radius || 40) + 20)) continue;
        const a = Math.max(0, v.life / (v.maxLife || 1.5));
        ctx.save();
        ctx.globalAlpha = a * 0.75;
        ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(v.x, v.y, v.radius * (0.45 + 0.25 * a), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(250, 204, 21, 0.16)'; ctx.fill();
        ctx.restore();
      }
      for (const f of world.fireTrails || []) {
        if (!inView(f.x, f.y, (f.radius || 40) + 20)) continue;
        const a = Math.max(0, f.life / (f.maxLife || 2.4));
        ctx.save();
        ctx.globalAlpha = a * 0.8;
        ctx.fillStyle = 'rgba(251, 146, 60, 0.28)';
        ctx.beginPath(); ctx.arc(f.x, f.y, f.radius * (0.6 + 0.3 * a), 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
      for (const r of world.spaceRifts || []) {
        if (!segInView(r.x1, r.y1, r.x2, r.y2, 30)) continue;
        const a = Math.max(0, r.life / (r.maxLife || 3));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a;
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)'; ctx.lineWidth = 18;
        ctx.beginPath(); ctx.moveTo(r.x1, r.y1); ctx.lineTo(r.x2, r.y2); ctx.stroke();
        ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(r.x1, r.y1); ctx.lineTo(r.x2, r.y2); ctx.stroke();
        ctx.restore();
      }
      // Gravity: space_compress subtle field ring around player
      if (world.player?.build?.abilities.has('space_compress') && !world.player.dead) {
        ctx.save();
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([8, 10]);
        ctx.beginPath();
        ctx.arc(world.player.x, world.player.y, 210, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
    for (const f of world.funnels || []) {
      if (!inView(f.x, f.y, 40)) continue;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(world.time * 2.4);
      ctx.fillStyle = '#164e63';
      ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(13, 0); ctx.lineTo(-8, -9); ctx.lineTo(-4, 0); ctx.lineTo(-8, 9); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#cffafe';
      ctx.beginPath(); ctx.arc(2, 0, 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    for (const s of world.summons || []) {
      if (!inView(s.x, s.y, 40)) continue;
      ctx.save();
      ctx.translate(s.x, s.y + Math.sin(s.wobble) * 3);
      ctx.fillStyle = 'rgba(101,163,13,0.9)';
      ctx.strokeStyle = world.player?.build?.fusions.has('storm_spores') ? '#fde047' : '#bef264';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, 13, 10 + Math.sin(s.wobble * 1.7) * 2, 0, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ecfccb';
      ctx.beginPath(); ctx.arc(4, -2, 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (isPlaying && world.laser) {
      const L = world.laser;
      const thickMul = L.thick ? 1.7 : 1;
      const outerCol = L.color || '#f0abfc';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [w, style, alpha] of [
        [13 * thickMul, outerCol, 0.3],
        [6 * thickMul, outerCol, 0.8],
        [2.4 * thickMul, '#ffffff', 1],
      ]) {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = style; ctx.lineWidth = w; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(L.x1, L.y1); ctx.lineTo(L.x2, L.y2); ctx.stroke();
        if (L.refract) { ctx.beginPath(); ctx.moveTo(L.refract.x1, L.refract.y1); ctx.lineTo(L.refract.x2, L.refract.y2); ctx.stroke(); }
      }
      ctx.restore();
    }

    if (isPlaying) drawDeathParts(ctx, world);
    const dimTitleEnemies = world.state === 'title' || world.state === 'codex';
    if (dimTitleEnemies) {
      ctx.save();
      ctx.globalAlpha = 0.26;
    }
    for (const enemy of world.enemies) {
      // Enemy gimmick beams & telegraphs (Sniper red laser, Siphon leech, Healer tether, Shieldbearer link)
      if (isPlaying && enemy.kind === 'sniper' && enemy._sniperCharging && enemy._sniperAngle !== undefined
        && segInView(enemy.x, enemy.y, enemy.x + Math.cos(enemy._sniperAngle) * 760, enemy.y + Math.sin(enemy._sniperAngle) * 760, 20)) {
        const a = enemy._sniperAngle;
        const prog = enemy._sniperProgress || 0;
        const locked = prog > 0.7;
        const ex = enemy.x + Math.cos(a) * 760;
        const ey = enemy.y + Math.sin(a) * 760;
        ctx.save();
        if (!locked) {
          ctx.setLineDash([12, 8]);
          // 2px crisp white outline so charging laser reads over crimson biome.
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 5.8;
          ctx.beginPath();
          ctx.moveTo(enemy.x, enemy.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
        ctx.strokeStyle = locked ? '#ffffff' : `rgba(255, 42, 68, ${0.65 + prog * 0.35})`;
        ctx.lineWidth = locked ? 3.6 : 1.8;
        ctx.beginPath();
        ctx.moveTo(enemy.x, enemy.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);
        if (locked) {
          ctx.strokeStyle = 'rgba(255, 31, 31, 0.85)';
          ctx.lineWidth = 7.6;
          ctx.beginPath();
          ctx.moveTo(enemy.x, enemy.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(enemy.x, enemy.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (isPlaying && enemy.kind === 'siphon' && enemy._leeching && !world.player.dead
        && segInView(enemy.x, enemy.y, world.player.x, world.player.y, 20)) {
        ctx.save();
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
        ctx.lineWidth = 3.2 + Math.sin(world.time * 22) * 1.1;
        ctx.beginPath();
        ctx.moveTo(enemy.x, enemy.y);
        ctx.lineTo(world.player.x, world.player.y);
        ctx.stroke();
        ctx.restore();
      }
      if (isPlaying && enemy.kind === 'healer' && enemy._healingTarget && enemy._healingTarget.hp > 0
        && segInView(enemy.x, enemy.y, enemy._healingTarget.x, enemy._healingTarget.y, 20)) {
        ctx.save();
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.78)';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -world.time * 40;
        ctx.beginPath();
        ctx.moveTo(enemy.x, enemy.y);
        ctx.lineTo(enemy._healingTarget.x, enemy._healingTarget.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
      if (isPlaying && enemy.shieldedBy && enemy.shieldedBy.hp > 0
        && (segInView(enemy.shieldedBy.x, enemy.shieldedBy.y, enemy.x, enemy.y, 20) || inView(enemy.x, enemy.y, enemy.radius + 20))) {
        ctx.save();
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(enemy.shieldedBy.x, enemy.shieldedBy.y);
        ctx.lineTo(enemy.x, enemy.y);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(147, 197, 253, 0.7)';
        ctx.beginPath();
        ctx.arc(enemy.x, enemy.y, enemy.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (!inView(enemy.x, enemy.y, enemy.radius * 3 + 40)) continue;
      drawEnemyBody(ctx, world, enemy);
      if (enemy.elite) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 209, 102, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -world.time * 30;
        ctx.beginPath();
        ctx.arc(enemy.x, enemy.y, enemy.radius + 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (enemy.shieldHp > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.75)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(enemy.x, enemy.y, enemy.radius + 7, 0, Math.PI * 2 * Math.min(1, enemy.shieldHp / enemy.maxHp));
        ctx.stroke();
        ctx.restore();
      }
      if (!enemy.isBoss && enemy.hp < enemy.maxHp) {
        const w = enemy.radius * 2;
        const frac = Math.max(0, enemy.hp / enemy.maxHp);
        ctx.fillStyle = 'rgba(5,2,14,0.65)';
        ctx.beginPath();
        ctx.roundRect(enemy.x - w / 2 - 1, enemy.y - enemy.radius - 13, w + 2, 6, 3);
        ctx.fill();
        ctx.fillStyle = frac > 0.35 ? '#f0abfc' : '#fb7185';
        ctx.beginPath();
        ctx.roundRect(enemy.x - w / 2, enemy.y - enemy.radius - 12, w * frac, 4, 2);
        ctx.fill();
      }
    }
    if (dimTitleEnemies) ctx.restore();

    const player = world.player;
    if (!player.dead) {
      drawPlayerBody(ctx, world);
      // Aim-assist lock frame: 4 corner brackets make the bend visible/testable in play.
      const lock = world.aimAssistTarget;
      if (lock && lock.hp > 0 && !world.fxOff && isPlaying) {
        const half = (lock.radius || 18) + 16 + Math.sin((world.time || 0) * 6) * 2;
        const arm = Math.max(9, Math.min(18, half * 0.36));
        ctx.save();
        ctx.lineCap = 'square';
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            const cx = lock.x + sx * half;
            const cy = lock.y + sy * half;
            ctx.moveTo(cx - sx * arm, cy);
            ctx.lineTo(cx, cy);
            ctx.lineTo(cx, cy - sy * arm);
          }
        }
        ctx.strokeStyle = 'rgba(6, 16, 28, 0.78)';
        ctx.lineWidth = 5.5;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.96)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.restore();
      }
      const hasRingBlades = Boolean(player.build?.abilities.has('ring_blades'));
      const hasMoltenRing = Boolean(player.build?.fusions.has('molten_ring'));
      const hasBladesWeapon = player.weapons.some((w) => w.id === 'blades' || w.id === 'ringseed');
      for (const weapon of player.weapons) {
        if (weapon.id !== 'blades' && weapon.id !== 'ringseed') continue;
        const blades = weapon.id === 'ringseed'
          ? 3 + (hasRingBlades ? 2 : 0)
          : 1 + weapon.level + (hasRingBlades ? 2 : 0);
        const orbitRadius = weapon.id === 'ringseed'
          ? 84 + (hasRingBlades ? 10 : 0)
          : 64 + weapon.level * 4 + (hasRingBlades ? 10 : 0);
        for (let i = 0; i < blades; i++) {
          const angle = weapon.orbitAngle + (i / blades) * Math.PI * 2;
          const bx = player.x + Math.cos(angle) * orbitRadius;
          const by = player.y + Math.sin(angle) * orbitRadius;
          drawSprite(ctx, hasMoltenRing ? sprites.brute : sprites.shardBig, bx, by, 34, 0.95, angle + Math.PI / 2);
        }
      }
      if (hasRingBlades && !hasBladesWeapon) {
        const orbitA = player.build.ringOrbitAngle || 0;
        for (let i = 0; i < 2; i++) {
          const angle = orbitA + (i / 2) * Math.PI * 2;
          const bx = player.x + Math.cos(angle) * 76;
          const by = player.y + Math.sin(angle) * 76;
          drawSprite(ctx, hasMoltenRing ? sprites.brute : sprites.shardBig, bx, by, 32, 0.95, angle + Math.PI / 2);
        }
      }
      // Hurt direction arcs: one per recent hit, drawn over the body so petals
      // cannot occlude them into flicker. Full strength for ~0.55s, then fade.
      if (isPlaying) {
        const arcs = (world.hurtArcs && world.hurtArcs.length)
          ? world.hurtArcs
          : (world.hurtTimer > 0 ? [{ angle: world.hurtAngle, life: world.hurtTimer, maxLife: 1.1 }] : []);
        for (const arc of arcs) {
          const maxLife = arc.maxLife > 0 ? arc.maxLife : 1.1;
          const hold = Math.min(0.55, maxLife * 0.5);
          const age = Math.max(0, maxLife - arc.life);
          const fadeDur = Math.max(1e-4, maxLife - hold);
          const alpha = age <= hold ? 1 : Math.max(0, Math.min(1, 1 - (age - hold) / fadeDur));
          if (!(alpha > 0)) continue;
          ctx.save();
          ctx.lineCap = 'round';
          // Bigger/brighter with a dark under-stroke so the arc reads on the
          // anim lab's mid-grey backdrop as well as in-game (review: small/dark).
          const arcR = player.radius + 56;
          ctx.strokeStyle = `rgba(24, 8, 18, ${0.46 * alpha})`;
          ctx.lineWidth = 24;
          ctx.beginPath();
          ctx.arc(player.x, player.y, arcR, arc.angle - 0.9, arc.angle + 0.9);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 92, 108, ${0.44 * alpha})`;
          ctx.lineWidth = 19;
          ctx.beginPath();
          ctx.arc(player.x, player.y, arcR, arc.angle - 0.9, arc.angle + 0.9);
          ctx.stroke();
          ctx.strokeStyle = `rgba(255, 140, 150, ${0.98 * alpha})`;
          ctx.lineWidth = 9.5;
          ctx.beginPath();
          ctx.arc(player.x, player.y, arcR, arc.angle - 0.9, arc.angle + 0.9);
          ctx.stroke();
          ctx.restore();
        }
      }
      if ((player.build?.shield || 0) > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.72)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(player.x, player.y, player.radius + 11, 0, Math.PI * 2 * Math.min(1, player.build.shield / 30));
        ctx.stroke();
        ctx.restore();
      }
    }

    if (isPlaying) drawPollenFlights(ctx, world, inView);

    if (isPlaying && !world.fxOff) world.particles.draw(ctx, { l: viewL, t: viewT, r: viewR, b: viewB });

    // Damage numbers with pop-in scale curve; crits get bigger pop + bright aura.
    if (isPlaying) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const floater of world.floaters) {
        if (!inView(floater.x, floater.y, 60)) continue;
        const maxLife = floater.maxLife || 0.8;
        const lifeFrac = Math.max(0, Math.min(1, floater.life / maxLife));
        const age = 1 - lifeFrac;
        const isCrit = Boolean(floater.crit);

        let popScale = 1;
        if (isCrit) {
          if (age < 0.14) {
            const u = age / 0.14;
            popScale = 0.65 + (1.72 - 0.65) * (1 - Math.pow(1 - u, 3));
          } else if (age < 0.36) {
            const u = (age - 0.14) / 0.22;
            popScale = 1.72 - (1.72 - 1.24) * (u * u * (3 - 2 * u));
          } else {
            popScale = 1.24;
          }
        } else if (age < 0.16) {
          const u = age / 0.16;
          popScale = 0.82 + 0.28 * Math.sin(u * Math.PI * 0.5);
        } else if (age < 0.34) {
          const u = (age - 0.16) / 0.18;
          popScale = 1.1 - 0.1 * u;
        }

        const alpha = lifeFrac > 0.25 ? 1 : lifeFrac / 0.25;
        const driftX = floater.vx ? floater.vx * (maxLife - floater.life) * 0.45 : 0;

        ctx.save();
        ctx.translate(floater.x + driftX, floater.y);
        ctx.scale(popScale, popScale);
        ctx.globalAlpha = alpha;
        const font = isCrit ? '900 15px system-ui, sans-serif' : '700 13px system-ui, sans-serif';
        if (ctx.font !== font) ctx.font = font;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = isCrit ? 'rgba(20,8,34,0.92)' : 'rgba(8,4,18,0.8)';
        ctx.lineWidth = isCrit ? 3.6 : 2.6;
        ctx.strokeText(floater.text, 0, 0);

        // shadowBlur is the priciest op in this loop; skip it when fx are off
        // or the quality monitor has dropped the world to low.
        if (isCrit && !world.fxOff && world.quality !== 'low' && getQuality() !== 'low') {
          ctx.shadowColor = '#f59e0b';
          ctx.shadowBlur = 10;
        }
        ctx.fillStyle = floater.color;
        ctx.fillText(floater.text, 0, 0);
        ctx.restore();
      }
      ctx.textBaseline = 'alphabetic';
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }
  if (!world.greyBg) drawForeground(ctx, world, biome);
  ctx.restore();
  // Off-screen indicators: boss + spawn warnings outside the camera view.
  if (isPlaying && camActive) {
    const marks = [];
    if (world.boss && world.boss.hp > 0) marks.push({ x: world.boss.x, y: world.boss.y, color: '#fb7185', big: true });
    for (const n of world.pollenCircuit?.nodes || []) {
      if (!n.collected) marks.push({ x: n.x, y: n.y, color: '#fbbf24' });
    }
    for (const w of world.spawnWarnings || []) marks.push({ x: w.x, y: w.y, color: '#f472b6' });
    for (const m of marks) {
      const sx = m.x - world.camX, sy = m.y - world.camY;
      if (sx >= 0 && sx <= width && sy >= 0 && sy <= height) continue;
      const cx = Math.max(26, Math.min(width - 26, sx));
      const cy = Math.max(26, Math.min(height - 26, sy));
      const a = Math.atan2(sy - height / 2, sx - width / 2);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      ctx.fillStyle = m.color;
      const r = m.big ? 13 : 9;
      ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * 0.7, -r * 0.6); ctx.lineTo(-r * 0.7, r * 0.6); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  if (!world.greyBg) ctx.drawImage(getVignette(width, height), 0, 0, width, height);
}
