// The Hollow Garden's brood. Five regular kinds, each with one clear
// behaviour, plus the Hollow Bloom boss with three phases: radial petal
// bursts, minion blooms and a charging slam.

import { rng } from './random.js?v=20261225i';
import { sound } from './audio.js?v=20261225i';

export const ENEMY_KINDS = {
  drifter: { hp: 18, speed: 74, radius: 15, damage: 10, score: 10, xp: 1, sprite: 'drifter' },
  darter: { hp: 12, speed: 148, radius: 11, damage: 8, score: 15, xp: 1, sprite: 'darter' },
  spitter: { hp: 22, speed: 58, radius: 14, damage: 8, score: 20, xp: 2, sprite: 'spitter' },
  weaver: { hp: 26, speed: 96, radius: 13, damage: 10, score: 25, xp: 2, sprite: 'weaver' },
  brute: { hp: 85, speed: 42, radius: 26, damage: 18, score: 40, xp: 4, sprite: 'brute' },
  rooter: { hp: 40, speed: 30, radius: 17, damage: 10, score: 30, xp: 2, sprite: 'rooter' },
  prism: { hp: 30, speed: 66, radius: 14, damage: 10, score: 35, xp: 3, sprite: 'prism' },
  siphon: { hp: 26, speed: 118, radius: 13, damage: 12, score: 35, xp: 3, sprite: 'siphon' },
  splitter: { hp: 34, speed: 70, radius: 17, damage: 10, score: 30, xp: 2, sprite: 'splitter' },
  shieldbearer: { hp: 70, speed: 48, radius: 19, damage: 14, score: 50, xp: 4, sprite: 'shieldbearer' },
  healer: { hp: 24, speed: 84, radius: 13, damage: 0, score: 45, xp: 3, sprite: 'healer' },
  sniper: { hp: 20, speed: 56, radius: 13, damage: 14, score: 50, xp: 4, sprite: 'sniper' },
};

export const ELITE_MODS = ['swift', 'armored', 'vampiric', 'explosive', 'shielded', 'giant'];

export function spawnEnemy(world, kind, x, y, hpScale = 1, elite = null) {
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
    elite,
  };
  if (elite === 'swift') enemy.speed *= 1.45;
  if (elite === 'armored') { enemy.hp = Math.round(enemy.hp * 1.8); enemy.maxHp = enemy.hp; }
  if (elite === 'giant') { enemy.radius *= 1.5; enemy.hp = Math.round(enemy.hp * 2.2); enemy.maxHp = enemy.hp; enemy.score *= 3; }
  if (elite === 'shielded') enemy.shieldHp = Math.round(enemy.maxHp * 0.6);
  if (elite) { enemy.score *= 2; enemy.xp += 2; }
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
    } else if (enemy.kind === 'rooter') {
      const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
      if (distance > 260) steer(enemy, player.x, player.y, dt);
      else {
        enemy.vx *= 0.8; enemy.vy *= 0.8;
        enemy.fireTimer -= dt;
        if (enemy.fireTimer <= 0) {
          enemy.fireTimer = 2.8;
          for (let i = -1; i <= 1; i++) {
            const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x) + i * 0.22;
            world.enemyBullets.push({ x: enemy.x, y: enemy.y, vx: Math.cos(angle) * 185, vy: Math.sin(angle) * 185, radius: 6, damage: 9, life: 3.6 });
          }
        }
      }
    } else if (enemy.kind === 'prism') {
      const orbit = enemy.wobble * 0.4;
      steer(enemy, player.x + Math.cos(orbit) * 240, player.y + Math.sin(orbit) * 240, dt);
      enemy.fireTimer -= dt;
      if (enemy.fireTimer <= 0) {
        enemy.fireTimer = 3.2;
        const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
        for (let i = 0; i < 5; i++) {
          const a = angle + (i - 2) * 0.16;
          world.enemyBullets.push({ x: enemy.x, y: enemy.y, vx: Math.cos(a) * 240, vy: Math.sin(a) * 240, radius: 5, damage: 8, life: 3 });
        }
      }
    } else if (enemy.kind === 'siphon') {
      steer(enemy, player.x, player.y, dt, 1 + Math.sin(enemy.wobble * 3) * 0.25);
    } else if (enemy.kind === 'splitter') {
      steer(enemy, player.x, player.y, dt);
    } else if (enemy.kind === 'shieldbearer') {
      // Stays between player and the pack centroid, shielding allies behind.
      steer(enemy, player.x, player.y, dt, 0.85);
      for (const ally of world.enemies) {
        if (ally !== enemy && Math.hypot(ally.x - enemy.x, ally.y - enemy.y) < 120) ally.shieldedBy = enemy;
      }
    } else if (enemy.kind === 'healer') {
      let wounded = null, worst = 0.75;
      for (const ally of world.enemies) {
        if (ally !== enemy && !ally.isBoss && ally.hp / ally.maxHp < worst) { worst = ally.hp / ally.maxHp; wounded = ally; }
      }
      if (wounded) {
        const d = Math.hypot(wounded.x - enemy.x, wounded.y - enemy.y);
        if (d > 90) steer(enemy, wounded.x, wounded.y, dt);
        else { enemy.vx *= 0.85; enemy.vy *= 0.85; wounded.hp = Math.min(wounded.maxHp, wounded.hp + 9 * dt); }
      } else steer(enemy, enemy.x * 2 - player.x, enemy.y * 2 - player.y, dt, 0.8);
    } else if (enemy.kind === 'sniper') {
      const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
      if (distance < 380) steer(enemy, enemy.x * 2 - player.x, enemy.y * 2 - player.y, dt);
      else if (distance > 520) steer(enemy, player.x, player.y, dt);
      else { enemy.vx *= 0.85; enemy.vy *= 0.85; }
      enemy.fireTimer -= dt;
      if (enemy.fireTimer <= 0 && distance < 640) {
        enemy.fireTimer = 3.4;
        const lead = 0.45;
        const angle = Math.atan2(player.y + player.vy * lead - enemy.y, player.x + player.vx * lead - enemy.x);
        world.enemyBullets.push({ x: enemy.x, y: enemy.y, vx: Math.cos(angle) * 430, vy: Math.sin(angle) * 430, radius: 5, damage: 14, life: 2.2 });
      }
    }
    // Separation: avoid stacking into one blob.
    for (const other of world.enemies) {
      if (other === enemy) continue;
      const dx = enemy.x - other.x, dy = enemy.y - other.y;
      const d = Math.hypot(dx, dy);
      const min = enemy.radius + other.radius;
      if (d > 0 && d < min) { enemy.x += (dx / d) * (min - d) * 0.3; enemy.y += (dy / d) * (min - d) * 0.3; }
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
  if (enemy.shieldHp > 0) {
    const absorbed = Math.min(enemy.shieldHp, amount);
    enemy.shieldHp -= absorbed;
    amount -= absorbed;
    if (amount <= 0) { enemy.flash = 0.6; return false; }
  }
  if (enemy.shieldedBy && enemy.shieldedBy.hp > 0 && enemy.shieldedBy !== enemy) amount *= 0.45;
  enemy.hp -= amount;
  enemy.flash = 1;
  enemy.hitAngle = angle;
  if (!enemy.isBoss) {
    enemy.knockX += Math.cos(angle) * knockback;
    enemy.knockY += Math.sin(angle) * knockback;
  }
  return enemy.hp <= 0;
}
