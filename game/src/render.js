// Everything the player sees during a run: the garden backdrop, shards and
// hearts, lightning zaps, bullets, the brood, the Warden and the weather of
// falling petals. Screen shake is applied here, around the whole scene.

import { sprites, PETAL_BY_BIOME } from './sprites.js';
import { biomeForWave } from './world.js';
import { rng } from './random.js';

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

  ctx.fillStyle = biome.sky;
  ctx.fillRect(-20, -20, width + 40, height + 40);

  const centerGlow = ctx.createRadialGradient(width / 2, height / 2, 60, width / 2, height / 2, Math.max(width, height) * 0.62);
  centerGlow.addColorStop(0, biome.glow + '2e');
  centerGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = centerGlow;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = biome.glow + '55';
  ctx.lineWidth = 2;
  ctx.strokeRect(10.5, 10.5, width - 21, height - 21);
  ctx.strokeStyle = biome.glow + '22';
  ctx.lineWidth = 8;
  ctx.strokeRect(10.5, 10.5, width - 21, height - 21);

  const petalSprite = sprites[PETAL_BY_BIOME[Math.floor((Math.max(1, world.wave) - 1) / 3) % 4]];
  for (const petal of world.ambient) {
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

  for (const bullet of world.enemyBullets) {
    drawSprite(ctx, sprites.enemyBullet, bullet.x, bullet.y, bullet.radius * 4.4);
  }
  for (const bullet of world.bullets) {
    drawSprite(ctx, sprites[bullet.sprite] || sprites.bullet, bullet.x, bullet.y, bullet.radius * 4.6);
  }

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

  for (const enemy of world.enemies) {
    const size = enemy.radius * (enemy.isBoss ? 3.4 : 2.9);
    drawSprite(ctx, sprites[enemy.sprite], enemy.x, enemy.y, size, 1, enemy.isBoss ? Math.sin(enemy.wobble * 0.4) * 0.14 : 0);
    if (enemy.flash > 0) {
      ctx.save();
      ctx.globalAlpha = enemy.flash * 0.55;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, enemy.radius * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (!enemy.isBoss && enemy.hp < enemy.maxHp) {
      const w = enemy.radius * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(enemy.x - w / 2, enemy.y - enemy.radius - 10, w, 4);
      ctx.fillStyle = '#f0abfc';
      ctx.fillRect(enemy.x - w / 2, enemy.y - enemy.radius - 10, w * Math.max(0, enemy.hp / enemy.maxHp), 4);
    }
  }

  const player = world.player;
  if (!player.dead) {
    if (player.dashTime > 0) drawSprite(ctx, sprites.player, player.x, player.y, player.radius * 5.4, 0.5);
    const blink = player.invulnerable > 0 && player.dashTime <= 0 && Math.floor(world.time * 18) % 2 === 0;
    drawSprite(ctx, sprites.player, player.x, player.y, player.radius * 3.6, blink ? 0.45 : 1);
    ctx.save();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(player.x + Math.cos(player.aimAngle) * 12, player.y + Math.sin(player.aimAngle) * 12);
    ctx.lineTo(player.x + Math.cos(player.aimAngle) * 24, player.y + Math.sin(player.aimAngle) * 24);
    ctx.stroke();
    ctx.restore();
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

  world.particles.draw(ctx);

  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const floater of world.floaters) {
    ctx.globalAlpha = Math.max(0, floater.life / 0.8);
    ctx.fillStyle = floater.color;
    ctx.fillText(floater.text, floater.x, floater.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();
  ctx.drawImage(getVignette(width, height), 0, 0);
}
