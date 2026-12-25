// Everything the player sees during a run: the garden backdrop, shards and
// hearts, lightning zaps, bullets, the brood, the Warden and the weather of
// falling petals. Capped screen shake and damage number pop are applied here.

import { sprites, PETAL_BY_BIOME } from './sprites.js?v=20261225i';
import { drawPlayerBody, drawEnemyBody, drawBolt, drawDeathParts } from './art.js?v=20261225i';
import { drawBackdrop, drawForeground } from './backdrop.js?v=20261225i';
import { biomeForWave } from './world.js?v=20261225i';
import { rng } from './random.js?v=20261225i';
import { getSettings } from './settings.js?v=20261225i';

const SHAKE_CAP = 14;

let vignette = null;
let vignetteKey = '';

function getVignette(width, height) {
  const key = `${width}x${height}`;
  if (vignette && vignetteKey === key) return vignette;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.42, width / 2, height / 2, Math.max(width, height) * 0.74);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  vignette = canvas;
  vignetteKey = key;
  return vignette;
}

function drawSprite(ctx, sprite, x, y, size, alpha = 1, rotation = 0) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (rotation) ctx.rotate(rotation);
  ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
  ctx.restore();
}

export function drawWorld(ctx, world) {
  const { width, height } = world;
  const biome = biomeForWave(Math.max(1, world.wave));
  ctx.save();

  // Scaled screen shake with hard cap so edges stay inside backdrop overscan.
  const shake = Math.min(SHAKE_CAP, Math.max(0, world.shake || 0)) * getSettings().shake;
  if (shake > 0.15) {
    const angle = rng.angle();
    const mag = shake * rng.range(0.35, 0.72);
    const ox = Math.cos(angle) * mag;
    const oy = Math.sin(angle) * mag;
    if (shake > 4) {
      const rot = rng.range(-1, 1) * Math.min(0.0045, (shake - 4) * 0.00045);
      ctx.translate(width / 2 + ox, height / 2 + oy);
      ctx.rotate(rot);
      ctx.translate(-width / 2, -height / 2);
    } else {
      ctx.translate(ox, oy);
    }
  }

  drawBackdrop(ctx, world, biome);

  const petalSprite = sprites[PETAL_BY_BIOME[Math.floor((Math.max(1, world.wave) - 1) / 3) % 4]];
  for (const petal of world.fxOff ? [] : world.ambient) {
    drawSprite(ctx, petalSprite, petal.x, petal.y, petal.size, 0.5, petal.rotation);
  }

  for (const shard of world.shards) {
    const pulse = 1 + Math.sin(world.time * 6 + shard.x) * 0.15;
    drawSprite(ctx, shard.big ? sprites.shardBig : sprites.shard, shard.x, shard.y, (shard.big ? 30 : 21) * pulse, 0.95);
  }
  for (const pickup of world.pickups) {
    const bobY = Math.sin(pickup.bob) * 4;
    drawSprite(ctx, sprites.heart, pickup.x, pickup.y + bobY, 40, 0.95);
  }

  for (const zap of world.zaps) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, zap.life / 0.14);
    ctx.strokeStyle = '#c7d2fe';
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

  for (const bullet of world.enemyBullets) drawBolt(ctx, bullet, false, world.time);
  for (const bullet of world.bullets) drawBolt(ctx, bullet, true, world.time);

  if (world.boss && world.boss.telegraph > 0) {
    const boss = world.boss;
    const a = boss.chargeAngle, len = 190, half = boss.radius * 0.95;
    const px = -Math.sin(a), py = Math.cos(a);
    const ex = boss.x + Math.cos(a) * len, ey = boss.y + Math.sin(a) * len;
    ctx.save();
    ctx.fillStyle = 'rgba(251, 113, 133, 0.16)';
    ctx.beginPath();
    ctx.moveTo(boss.x + px * half, boss.y + py * half);
    ctx.lineTo(ex + px * half, ey + py * half);
    ctx.lineTo(ex - px * half, ey - py * half);
    ctx.lineTo(boss.x - px * half, boss.y - py * half);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 220, 230, 0.9)'; ctx.lineWidth = 2.5;
    ctx.setLineDash([14, 10]); ctx.stroke(); ctx.setLineDash([]);
    // chevrons marching toward impact point
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      const d = 70 + i * 80 + ((world.time * 260) % 80);
      const cx = boss.x + Math.cos(a) * d, cy = boss.y + Math.sin(a) * d;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * 16 + px * 22, cy - Math.sin(a) * 16 + py * 22);
      ctx.lineTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
      ctx.lineTo(cx - Math.cos(a) * 16 - px * 22, cy - Math.sin(a) * 16 - py * 22);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(ex, ey, half, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
  }
  // Hurt direction indicator: arc segment on the side damage came from
  if (world.hurtTimer > 0 && !world.player.dead) {
    const p = world.player;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 92, 108, ${Math.min(1, world.hurtTimer * 2)})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius + 20, world.hurtAngle - 0.7, world.hurtAngle + 0.7);
    ctx.stroke();
    ctx.restore();
  }

  // Build-system battlefield objects: gravity wells, funnels, summons, laser.
  for (const well of world.wells || []) {
    ctx.save();
    const pulse = 1 + Math.sin(world.time * 5) * 0.06;
    const grad = ctx.createRadialGradient(well.x, well.y, 4, well.x, well.y, well.radius * pulse);
    grad.addColorStop(0, 'rgba(10,4,24,0.95)');
    grad.addColorStop(0.25, 'rgba(109,40,217,0.55)');
    grad.addColorStop(1, 'rgba(109,40,217,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(well.x, well.y, well.radius * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(196,181,253,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(well.x, well.y, 26 * pulse, world.time * 3, world.time * 3 + 4.2); ctx.stroke();
    ctx.restore();
  }
  for (const f of world.funnels || []) {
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
    ctx.save();
    ctx.translate(s.x, s.y + Math.sin(s.wobble) * 3);
    ctx.fillStyle = 'rgba(101,163,13,0.9)';
    ctx.strokeStyle = '#bef264'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 13, 10 + Math.sin(s.wobble * 1.7) * 2, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ecfccb';
    ctx.beginPath(); ctx.arc(4, -2, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  if (world.laser) {
    const L = world.laser;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [w, style] of [[13, 'rgba(217,70,239,0.28)'], [6, 'rgba(240,171,252,0.75)'], [2.4, '#ffffff']]) {
      ctx.strokeStyle = style; ctx.lineWidth = w; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(L.x1, L.y1); ctx.lineTo(L.x2, L.y2); ctx.stroke();
      if (L.refract) { ctx.beginPath(); ctx.moveTo(L.refract.x1, L.refract.y1); ctx.lineTo(L.refract.x2, L.refract.y2); ctx.stroke(); }
    }
    ctx.restore();
  }

  drawDeathParts(ctx, world);
  for (const enemy of world.enemies) {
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

  const player = world.player;
  if (!player.dead) {
    drawPlayerBody(ctx, world);
    for (const weapon of player.weapons) {
      if (weapon.id !== 'blades') continue;
      const blades = 1 + weapon.level;
      const orbitRadius = 64 + weapon.level * 4;
      for (let i = 0; i < blades; i++) {
        const angle = weapon.orbitAngle + (i / blades) * Math.PI * 2;
        drawSprite(ctx, sprites.shardBig, player.x + Math.cos(angle) * orbitRadius, player.y + Math.sin(angle) * orbitRadius, 34, 0.95, angle + Math.PI / 2);
      }
    }
  }

  if (!world.fxOff) world.particles.draw(ctx);

  // Damage numbers with pop-in scale curve; crits get bigger pop + bright aura.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const floater of world.floaters) {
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
    ctx.font = isCrit ? '900 15px system-ui, sans-serif' : '700 13px system-ui, sans-serif';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = isCrit ? 'rgba(20,8,34,0.92)' : 'rgba(8,4,18,0.8)';
    ctx.lineWidth = isCrit ? 3.6 : 2.6;
    ctx.strokeText(floater.text, 0, 0);

    if (isCrit && !world.fxOff) {
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 10;
    }
    ctx.fillStyle = floater.color;
    ctx.fillText(floater.text, 0, 0);
    ctx.restore();
  }
  ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = 1;

  drawForeground(ctx, world, biome);
  ctx.restore();
  ctx.drawImage(getVignette(width, height), 0, 0);
}
