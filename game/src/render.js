// Everything the player sees during a run: the garden backdrop, shards and
// hearts, lightning zaps, bullets, the brood, the Warden and the weather of
// falling petals. Screen shake is applied here, around the whole scene.

import { sprites, PETAL_BY_BIOME } from './sprites.js?v=20261225f';
import { drawPlayerBody, drawEnemyBody, drawBolt, drawDeathParts } from './art.js?v=20261225f';
import { drawBackdrop, drawForeground } from './backdrop.js?v=20261225f';
import { biomeForWave } from './world.js?v=20261225f';
import { rng } from './random.js?v=20261225f';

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
  if (world.shake > 0.2) {
    ctx.translate(rng.range(-world.shake, world.shake) * 0.5, rng.range(-world.shake, world.shake) * 0.5);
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

  for (const bullet of world.enemyBullets) drawBolt(ctx, bullet, false);
  for (const bullet of world.bullets) drawBolt(ctx, bullet, true);

  if (world.boss && world.boss.telegraph > 0) {
    const boss = world.boss;
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.75)';
    ctx.lineWidth = boss.radius * 1.6;
    ctx.setLineDash([18, 14]);
    ctx.beginPath();
    ctx.moveTo(boss.x, boss.y);
    ctx.lineTo(boss.x + Math.cos(boss.chargeAngle) * 175, boss.y + Math.sin(boss.chargeAngle) * 175);
    ctx.stroke();
    ctx.restore();
  }

  drawDeathParts(ctx, world);
  for (const enemy of world.enemies) {
    drawEnemyBody(ctx, world, enemy);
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

  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const floater of world.floaters) {
    ctx.globalAlpha = Math.max(0, floater.life / 0.8);
    ctx.fillStyle = floater.color;
    ctx.fillText(floater.text, floater.x, floater.y);
  }
  ctx.globalAlpha = 1;

  drawForeground(ctx, world, biome);
  ctx.restore();
  ctx.drawImage(getVignette(width, height), 0, 0);
}
