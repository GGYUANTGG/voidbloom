// Four weapons, each levelled separately: the aimed Pulse Blaster, homing
// Nova Missiles, orbiting Wraith Blades and the chaining Arc Coil. Firing,
// bullet flight and bullet-vs-enemy hits all live here.

import { rng } from './random.js?v=20261225e';
import { damageEnemy } from './enemies.js?v=20261225e';
import { sound } from './audio.js?v=20261225e';

export const WEAPONS = {
  pulse: { name: 'Pulse Blaster', color: '#fde68a', maxLevel: 5 },
  nova: { name: 'Nova Missiles', color: '#f0abfc', maxLevel: 5 },
  blades: { name: 'Wraith Blades', color: '#7dd3fc', maxLevel: 5 },
  arc: { name: 'Arc Coil', color: '#a5b4fc', maxLevel: 5 },
};

export function giveWeapon(player, id) {
  const existing = player.weapons.find((weapon) => weapon.id === id);
  if (existing) {
    existing.level = Math.min(WEAPONS[id].maxLevel, existing.level + 1);
    return existing;
  }
  const weapon = { id, level: 1, cooldown: 0, orbitAngle: 0 };
  player.weapons.push(weapon);
  return weapon;
}

function nearestEnemy(world, x, y, maxDistance = Infinity) {
  let best = null;
  let bestDistance = maxDistance;
  for (const enemy of world.enemies) {
    const distance = Math.hypot(enemy.x - x, enemy.y - y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = enemy;
    }
  }
  return best;
}

export function updateWeapons(world, input, dt) {
  const player = world.player;
  for (const weapon of player.weapons) {
    weapon.cooldown -= dt;
    if (weapon.id === 'pulse') {
      const interval = 0.24 - weapon.level * 0.018;
      const firing = input.isFiring ? input.isFiring() : input.mouseDown;
      world.firing = firing;
      if (firing && weapon.cooldown <= 0) {
        weapon.cooldown = interval;
        const shots = 1 + Math.floor((weapon.level - 1) / 2);
        for (let i = 0; i < shots; i++) {
          const spread = (i - (shots - 1) / 2) * 0.09;
          const angle = player.aimAngle + spread;
          world.bullets.push({
            x: player.x + Math.cos(player.aimAngle) * 34,
            y: player.y + Math.sin(player.aimAngle) * 34,
            vx: Math.cos(angle) * 640, vy: Math.sin(angle) * 640,
            radius: 5, damage: (11 + weapon.level * 3) * (1 + player.damageBonus),
            pierce: weapon.level >= 4 ? 1 : 0, life: 0.9, homing: 0, sprite: 'bullet',
          });
        }
        world.justFired = true;
        sound.shoot();
      }
    } else if (weapon.id === 'nova') {
      if (weapon.cooldown <= 0) {
        const target = nearestEnemy(world, player.x, player.y, 560);
        if (target) {
          weapon.cooldown = 1.05 - weapon.level * 0.09;
          const count = 1 + Math.floor(weapon.level / 2);
          for (let i = 0; i < count; i++) {
            const angle = player.aimAngle + rng.range(-0.5, 0.5);
            world.bullets.push({
              x: player.x, y: player.y,
              vx: Math.cos(angle) * 260, vy: Math.sin(angle) * 260,
              radius: 6, damage: (20 + weapon.level * 6) * (1 + player.damageBonus),
              pierce: 0, life: 2.4, homing: 5.2, sprite: 'shardBig',
            });
          }
          sound.missile();
        }
      }
    } else if (weapon.id === 'blades') {
      weapon.orbitAngle += dt * (2.4 + weapon.level * 0.25);
      const blades = 1 + weapon.level;
      const orbitRadius = 64 + weapon.level * 4;
      for (let i = 0; i < blades; i++) {
        const angle = weapon.orbitAngle + (i / blades) * Math.PI * 2;
        const bx = player.x + Math.cos(angle) * orbitRadius;
        const by = player.y + Math.sin(angle) * orbitRadius;
        for (const enemy of [...world.enemies]) {
          if (enemy.bladeHitAt && world.time - enemy.bladeHitAt < 0.28) continue;
          if (Math.hypot(enemy.x - bx, enemy.y - by) < enemy.radius + 13) {
            enemy.bladeHitAt = world.time;
            const crit = rng.chance(player.critChance);
            const amount = (13 + weapon.level * 4) * (1 + player.damageBonus) * (crit ? 2 : 1);
            world.addFloater(enemy.x, enemy.y - enemy.radius - 6, `${Math.round(amount)}`, crit ? '#fde68a' : '#bae6fd');
            if (damageEnemy(world, enemy, amount, angle, 90)) world.killEnemy(enemy);
            sound.hit();
          }
        }
      }
    } else if (weapon.id === 'arc') {
      if (weapon.cooldown <= 0) {
        const first = nearestEnemy(world, player.x, player.y, 300);
        if (first) {
          weapon.cooldown = 1.25 - weapon.level * 0.11;
          const chains = 2 + weapon.level;
          let current = first;
          let fromX = player.x;
          let fromY = player.y;
          const hitSet = new Set();
          for (let hop = 0; hop < chains && current; hop++) {
            world.zaps.push({ x1: fromX, y1: fromY, x2: current.x, y2: current.y, life: 0.14 });
            const crit = rng.chance(player.critChance);
            const amount = (15 + weapon.level * 5) * (1 + player.damageBonus) * (crit ? 2 : 1);
            world.addFloater(current.x, current.y - current.radius - 6, `${Math.round(amount)}`, crit ? '#fde68a' : '#c7d2fe');
            hitSet.add(current);
            fromX = current.x;
            fromY = current.y;
            if (damageEnemy(world, current, amount, 0, 40)) world.killEnemy(current);
            let next = null;
            let bestDistance = 190;
            for (const enemy of world.enemies) {
              if (hitSet.has(enemy) || enemy.hp <= 0) continue;
              const distance = Math.hypot(enemy.x - fromX, enemy.y - fromY);
              if (distance < bestDistance) { bestDistance = distance; next = enemy; }
            }
            current = next;
          }
          sound.arc();
        }
      }
    }
  }
}

export function updateBullets(world, dt) {
  const bullets = world.bullets;
  for (let i = bullets.length - 1; i >= 0; i--) {
    const bullet = bullets[i];
    bullet.life -= dt;
    if (bullet.homing > 0) {
      const target = nearestEnemy(world, bullet.x, bullet.y, 420);
      if (target) {
        const desired = Math.atan2(target.y - bullet.y, target.x - bullet.x);
        const current = Math.atan2(bullet.vy, bullet.vx);
        let turn = desired - current;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        const newAngle = current + Math.max(-bullet.homing * dt, Math.min(bullet.homing * dt, turn));
        const speed = Math.hypot(bullet.vx, bullet.vy);
        bullet.vx = Math.cos(newAngle) * speed;
        bullet.vy = Math.sin(newAngle) * speed;
      }
    }
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    if (bullet.life <= 0 || bullet.x < -30 || bullet.y < -30 || bullet.x > world.width + 30 || bullet.y > world.height + 30) {
      bullets.splice(i, 1);
      continue;
    }
    for (const enemy of world.enemies) {
      if (enemy.hp <= 0) continue;
      if (bullet.hit && bullet.hit.has(enemy)) continue;
      if (Math.hypot(enemy.x - bullet.x, enemy.y - bullet.y) < enemy.radius + bullet.radius) {
        const angle = Math.atan2(bullet.vy, bullet.vx);
        const crit = rng.chance(world.player.critChance);
        const amount = bullet.damage * (crit ? 2 : 1);
        world.addFloater(enemy.x, enemy.y - enemy.radius - 6, `${Math.round(amount)}`, crit ? '#fde68a' : '#fef9c3');
        if (damageEnemy(world, enemy, amount, angle, 150)) world.killEnemy(enemy);
        (bullet.hit ??= new Set()).add(enemy);
        sound.hit();
        if (bullet.pierce > 0) bullet.pierce -= 1;
        else { bullets.splice(i, 1); }
        break;
      }
    }
  }

  const enemyBullets = world.enemyBullets;
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const bullet = enemyBullets[i];
    bullet.life -= dt;
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    if (bullet.life <= 0 || bullet.x < -20 || bullet.y < -20 || bullet.x > world.width + 20 || bullet.y > world.height + 20) {
      enemyBullets.splice(i, 1);
    }
  }
}
