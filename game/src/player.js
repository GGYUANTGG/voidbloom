// The Warden: movement, dashing with i-frames, taking damage through armour,
// and the passive stats that upgrades grow (speed, magnet, regen, armour).

import { PLAYER } from './config.js?v=20261225k';
import { sound } from './audio.js?v=20261225k';
import { createBuild } from './builds.js?v=20261225k';
import { vibrate } from './settings.js?v=20261225k';

export function createPlayer(x, y) {
  return {
    x, y,
    vx: 0, vy: 0,
    radius: PLAYER.radius,
    hp: PLAYER.maxHp,
    maxHp: PLAYER.maxHp,
    level: 1,
    xp: 0,
    xpNext: 6,
    aimAngle: 0,
    dashTime: 0,
    dashCooldown: 0,
    invulnerable: 0,
    speedBonus: 0,
    magnetBonus: 0,
    regenBonus: 0,
    armor: 0,
    damageBonus: 0,
    critChance: 0.05,
    weapons: [],
    build: createBuild(),
    dead: false,
  };
}

export function playerSpeed(player) {
  return PLAYER.speed * (1 + player.speedBonus);
}

export function playerMagnet(player) {
  return PLAYER.magnetBase + player.magnetBonus;
}

export function updatePlayer(player, input, world, dt) {
  const axis = input.moveAxis();
  const dashing = player.dashTime > 0;
  if (input.tapped('ShiftLeft', 'ShiftRight', 'Space') && player.dashCooldown <= 0 && !dashing) {
    const raw = axis.active ? axis : { x: Math.cos(player.aimAngle), y: Math.sin(player.aimAngle) };
    const length = Math.hypot(raw.x, raw.y) || 1;
    const direction = { x: raw.x / length, y: raw.y / length };
    player.dashTime = PLAYER.dashTime;
    player.dashCooldown = PLAYER.dashCooldown;
    player.invulnerable = Math.max(player.invulnerable, PLAYER.dashTime + 0.05);
    player.vx = direction.x * PLAYER.dashSpeed;
    player.vy = direction.y * PLAYER.dashSpeed;
    sound.dash();
  }
  if (!dashing) {
    const speed = playerSpeed(player);
    player.vx = axis.x * speed;
    player.vy = axis.y * speed;
  }
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  player.x = Math.max(player.radius, Math.min(world.width - player.radius, player.x));
  player.y = Math.max(player.radius, Math.min(world.height - player.radius, player.y));

  player.aimAngle = Math.atan2(input.mouseY - player.y, input.mouseX - player.x);
  const aim = input.aimVector ? input.aimVector() : input.touchAimVector();
  if (aim) player.aimAngle = Math.atan2(aim.y, aim.x);
  player.dashTime = Math.max(0, player.dashTime - dt);
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  player.invulnerable = Math.max(0, player.invulnerable - dt);

  const regen = PLAYER.regenBase + player.regenBonus;
  if (regen > 0 && player.hp > 0) player.hp = Math.min(player.maxHp, player.hp + regen * dt);
  if (dashing) world.particles.trail(player.x, player.y, 'player');
}

export function damagePlayer(player, amount, world, fromAngle = null, source = null) {
  if (player.invulnerable > 0 || player.dead) return false;
  let dealt = Math.max(1, Math.round(amount - player.armor));
  if (player.build?.shield > 0) {
    const absorbed = Math.min(player.build.shield, dealt);
    player.build.shield -= absorbed;
    dealt -= absorbed;
    if (player.build.shield <= 0 && player.build.fusions.has('crystal_heart')) {
      for (const e of [...world.enemies]) {
        if (Math.hypot(e.x - player.x, e.y - player.y) < 260) {
          e.hp -= 25;
          if (world.stats) world.stats.damageDealt += 25;
          if (e.hp <= 0) world.killEnemy(e);
        }
      }
    }
    if (dealt <= 0) { player.invulnerable = PLAYER.invulnerableTime; return true; }
  }
  player.hp -= dealt;
  player.invulnerable = PLAYER.invulnerableTime;
  world.shake = Math.min(14, world.shake + 6);
  if (fromAngle !== null) { world.hurtAngle = fromAngle; world.hurtTimer = 0.6; }
  if (world.stats) {
    world.stats.damageTaken += dealt;
    if (source) world.stats.lastHitBy = source;
  }
  world.addFloater(player.x, player.y - 22, `-${dealt}`, '#fda4af');
  sound.hurt();
  vibrate(40);
  if (player.hp <= 0) {
    player.hp = 0;
    player.dead = true;
    if (world.stats) world.stats.deathCause = source || world.stats.lastHitBy || '虚空侵蚀';
  }
  return true;
}
