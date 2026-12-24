import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Random } from '../game/src/random.js';
import { spawnBoss, spawnEnemy } from '../game/src/enemies.js';
import { updateBullets } from '../game/src/weapons.js';
import { rollChoices } from '../game/src/upgrades.js';

test('seeded random is repeatable and stays in bounds', () => {
  const a = new Random(42);
  const b = new Random(42);
  for (let i = 0; i < 100; i++) {
    const value = a.range(2, 5);
    assert.equal(value, b.range(2, 5));
    assert.ok(value >= 2 && value < 5);
  }
  const c = new Random(7);
  for (let i = 0; i < 100; i++) {
    const value = c.int(0, 3);
    assert.ok(Number.isInteger(value) && value >= 0 && value <= 3);
  }
});

test('the wave 10 boss is tougher than the wave 5 boss', () => {
  const mid = spawnBoss({ wave: 5, width: 1280, enemies: [] });
  const final = spawnBoss({ wave: 10, width: 1280, enemies: [] });
  assert.ok(final.maxHp > mid.maxHp);
});

test('enemy hp scales with the wave multiplier', () => {
  const world = { enemies: [] };
  const early = spawnEnemy(world, 'brute', 0, 0, 1);
  const late = spawnEnemy(world, 'brute', 0, 0, 2.5);
  assert.ok(late.maxHp > early.maxHp * 2);
});

test('a piercing bullet hits each enemy only once', () => {
  const enemy = {
    x: 100, y: 100, hp: 100, maxHp: 100, radius: 26,
    knockX: 0, knockY: 0, flash: 0, isBoss: false,
  };
  const world = {
    width: 1280, height: 720,
    enemies: [enemy], enemyBullets: [],
    player: { critChance: 0 },
    addFloater() {},
    killEnemy() {},
    bullets: [{
      x: 100, y: 100, vx: 600, vy: 0, radius: 5,
      damage: 10, pierce: 1, homing: 0, life: 1,
    }],
  };
  updateBullets(world, 1 / 60);
  assert.equal(enemy.hp, 90);
  // Next frame the bullet is still inside the same enemy. It must not
  // hit again, and it must still be alive so it can reach a second target.
  updateBullets(world, 1 / 60);
  assert.equal(enemy.hp, 90);
  assert.equal(world.bullets.length, 1);
});

test('the level-up draft always offers three different cards', () => {
  const player = { weapons: [{ id: 'pulse', level: 1 }] };
  for (let i = 0; i < 50; i++) {
    const choices = rollChoices(player);
    assert.equal(choices.length, 3);
    assert.equal(new Set(choices.map((c) => c.id)).size, 3);
  }
});
