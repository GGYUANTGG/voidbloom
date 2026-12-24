// The Hollow Garden's brood. Five regular kinds, each with one clear
// behaviour, plus the Hollow Bloom boss with three phases: radial petal
// bursts, minion blooms and a charging slam.

import { rng } from './random.js?v=20261225f';
import { sound } from './audio.js?v=20261225f';

export const ENEMY_KINDS = {
  drifter: { hp: 18, speed: 74, radius: 15, damage: 10, score: 10, xp: 1, sprite: 'drifter' },
  darter: { hp: 12, speed: 148, radius: 11, damage: 8, score: 15, xp: 1, sprite: 'darter' },
  spitter: { hp: 22, speed: 58, radius: 14, damage: 8, score: 20, xp: 2, sprite: 'spitter' },
  weaver: { hp: 26, speed: 96, radius: 13, damage: 10, score: 25, xp: 2, sprite: 'weaver' },
  brute: { hp: 85, speed: 42, radius: 26, damage: 18, score: 40, xp: 4, sprite: 'brute' },
};

export function spawnEnemy(world, kind, x, y, hpScale = 1) {
  const base = ENEMY_KINDS[kind];
  const enemy = {
    kind,
    x, y,
    vx: 0, vy: 0,
    hp: Math.round(base.hp * hpScale),
    maxHp: Math.round(base.hp * hpScale),
    radius: base.radius,
    speed: base.speed * rng.range(0.9, 1.1),
    damage: base.damage,
    score: base.score,
    xp: base.xp,
    sprite: base.sprite,
    wobble: rng.angle(),
    fireTimer: rng.range(1.2, 2.6),
    flash: 0,
    knockX: 0, knockY: 0,
    isBoss: false,
  };
  world.enemies.push(enemy);
  return enemy;
}

export function spawnBoss(world) {
  const final = world.wave >= 10;
  const boss = {
    kind: 'boss',
    x: world.width / 2,
    y: 150,
    vx: 0, vy: 0,
    hp: final ? 2600 : 1200,
    maxHp: final ? 2600 : 1200,
    radius: 54,
    speed: 46,
    damage: 24,
    score: 1000,
    xp: 30,
    sprite: 'boss',
    wobble: 0,
    fireTimer: 1.4,
    burstTimer: 3.2,
    summonTimer: 6,
    chargeTimer: 8,
    charging: 0,
    telegraph: 0,
    chargeAngle: 0,
    flash: 0,
    knockX: 0, knockY: 0,
    isBoss: true,
  };
  world.enemies.push(boss);
  world.boss = boss;
  sound.bossRoar();
  return boss;
}

function steer(enemy, targetX, targetY, dt, speedScale = 1) {
  const dx = targetX - enemy.x;
  const dy = targetY - enemy.y;
  const distance = Math.hypot(dx, dy) || 1;
  enemy.vx = (dx / distance) * enemy.speed * speedScale;
  enemy.vy = (dy / distance) * enemy.speed * speedScale;
}

export function updateEnemies(world, dt) {
  const player = world.player;
  for (const enemy of world.enemies) {
    enemy.wobble += dt * 3;
    enemy.flash = Math.max(0, enemy.flash - dt * 6);
    if (enemy.isBoss) updateBoss(world, enemy, dt);
    else if (enemy.kind === 'drifter') {
      steer(enemy, player.x, player.y, dt);
    } else if (enemy.kind === 'darter') {
      const perpendicular = Math.sin(enemy.wobble * 2.2) * 0.9;
      const dx = player.x - enemy.x;
      const dy = player.y - enemy.y;
      const distance = Math.hypot(dx, dy) || 1;
      enemy.vx = ((dx / distance) - (dy / distance) * perpendicular) * enemy.speed;
      enemy.vy = ((dy / distance) + (dx / distance) * perpendicular) * enemy.speed;
    } else if (enemy.kind === 'weaver') {
      const orbit = enemy.wobble * 0.55;
      steer(enemy, player.x + Math.cos(orbit) * 130, player.y + Math.sin(orbit) * 130, dt);
    } else if (enemy.kind === 'spitter') {
      const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
      if (distance > 300) steer(enemy, player.x, player.y, dt);
      else if (distance < 210) steer(enemy, enemy.x * 2 - player.x, enemy.y * 2 - player.y, dt, 0.7);
      else { enemy.vx *= 0.9; enemy.vy *= 0.9; }
      enemy.fireTimer -= dt;
      if (enemy.fireTimer <= 0 && distance < 430) {
        enemy.fireTimer = rng.range(1.7, 2.6);
        const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
        world.enemyBullets.push({
          x: enemy.x, y: enemy.y,
          vx: Math.cos(angle) * 215, vy: Math.sin(angle) * 215,
          radius: 6, damage: 9, life: 3.4,
        });
      }
    } else if (enemy.kind === 'brute') {
      steer(enemy, player.x, player.y, dt);
    }
    enemy.x += (enemy.vx + enemy.knockX) * dt;
    enemy.y += (enemy.vy + enemy.knockY) * dt;
    enemy.knockX *= Math.max(0, 1 - 9 * dt);
    enemy.knockY *= Math.max(0, 1 - 9 * dt);
    enemy.x = Math.max(enemy.radius, Math.min(world.width - enemy.radius, enemy.x));
    enemy.y = Math.max(enemy.radius, Math.min(world.height - enemy.radius, enemy.y));
  }
}

function updateBoss(world, boss, dt) {
  const player = world.player;
  const hpFraction = boss.hp / boss.maxHp;
  const phase = hpFraction > 0.66 ? 1 : hpFraction > 0.33 ? 2 : 3;

  if (boss.telegraph > 0) {
    // Wind-up: the boss stops, shakes, and render.js draws the charge line
    // so the slam can actually be dodged instead of arriving from nowhere.
    boss.telegraph -= dt;
    boss.vx = 0;
    boss.vy = 0;
    if (boss.telegraph <= 0) {
      boss.vx = Math.cos(boss.chargeAngle) * boss.speed * 4.2;
      boss.vy = Math.sin(boss.chargeAngle) * boss.speed * 4.2;
      boss.charging = 0.85;
      world.shake = Math.min(16, world.shake + 7);
      sound.bossRoar();
    }
    return;
  }
  if (boss.charging > 0) {
    boss.charging -= dt;
    return;
  }
  steer(boss, player.x, player.y, dt, phase === 3 ? 1.35 : 1);

  boss.burstTimer -= dt;
  if (boss.burstTimer <= 0) {
    boss.burstTimer = phase === 1 ? 3.4 : phase === 2 ? 2.7 : 2.1;
    const count = phase === 1 ? 14 : phase === 2 ? 20 : 26;
    const offset = rng.angle();
    for (let i = 0; i < count; i++) {
      const angle = offset + (i / count) * Math.PI * 2;
      world.enemyBullets.push({
        x: boss.x, y: boss.y,
        vx: Math.cos(angle) * 168, vy: Math.sin(angle) * 168,
        radius: 7, damage: 12, life: 4.2,
      });
    }
    sound.arc();
  }

  boss.summonTimer -= dt;
  if (boss.summonTimer <= 0 && phase >= 2) {
    boss.summonTimer = 7;
    for (let i = 0; i < 3; i++) {
      const angle = rng.angle();
      spawnEnemy(world, rng.pick(['drifter', 'darter']), boss.x + Math.cos(angle) * 84, boss.y + Math.sin(angle) * 84, 1 + world.wave * 0.06);
    }
  }

  boss.chargeTimer -= dt;
  if (boss.chargeTimer <= 0 && phase >= 2) {
    boss.chargeTimer = phase === 3 ? 5.5 : 8;
    boss.chargeAngle = Math.atan2(player.y - boss.y, player.x - boss.x);
    boss.telegraph = 0.55;
  }
}

export function damageEnemy(world, enemy, amount, angle, knockback = 130) {
  enemy.hp -= amount;
  enemy.flash = 1;
  enemy.hitAngle = angle;
  if (!enemy.isBoss) {
    enemy.knockX += Math.cos(angle) * knockback;
    enemy.knockY += Math.sin(angle) * knockback;
  }
  return enemy.hp <= 0;
}
