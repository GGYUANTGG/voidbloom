import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Random } from '../game/src/random.js';
import { spawnBoss, spawnEnemy } from '../game/src/enemies.js';
import { updateBullets } from '../game/src/weapons.js';
import { rollChoices } from '../game/src/upgrades.js';
import { isBossWave, enemyHpScale, MAX_ENEMY_HP_SCALE } from '../game/src/config.js';
import { Input, readGamepadState } from '../game/src/input.js';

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

test('boss waves and hp scaling behave correctly in normal and endless mode', () => {
  assert.equal(isBossWave(5, false), true);
  assert.equal(isBossWave(10, false), true);
  assert.equal(isBossWave(15, false), false);
  assert.equal(isBossWave(11, true), false);
  assert.equal(isBossWave(15, true), true);
  assert.equal(isBossWave(20, true), true);
  assert.equal(isBossWave(21, true), false);

  assert.equal(enemyHpScale(1), 1);
  assert.ok(Math.abs(enemyHpScale(20) - 4.99) < 1e-9);
  assert.equal(enemyHpScale(50), MAX_ENEMY_HP_SCALE);
});

test('gamepad polling edge-triggers dash/pause and preserves input priority', () => {
  const input = Object.create(Input.prototype);
  input.keys = new Set(['KeyD']);
  input.pressed = new Set();
  input.mouseDown = false;
  input.touchMove = { id: null, dx: 0, dy: 0 };
  input.touchAim = { id: null, dx: 0, dy: 0 };
  input.gamepadMove = null;
  input.gamepadAim = null;
  input.gamepadFire = false;
  input.prevPadButtons = { dash: false, pause: false };

  const makePad = (lx, ly, rx, ry, a, start, rt = 0) => {
    const buttons = Array.from({ length: 10 }, () => ({ pressed: false, value: 0 }));
    buttons[0] = { pressed: a, value: a ? 1 : 0 };
    buttons[7] = { pressed: rt > 0.5, value: rt };
    buttons[9] = { pressed: start, value: start ? 1 : 0 };
    return { connected: true, axes: [lx, ly, rx, ry], buttons };
  };

  // Frame 1: A and Start pressed -> edge-triggered once, gamepad overrides keyboard move.
  input.pollGamepad([makePad(-0.6, 0, 0, 1, true, true)]);
  assert.equal(input.tapped('Space'), true);
  assert.equal(input.tapped('KeyP'), true);
  assert.ok(input.moveAxis().x < 0);
  assert.deepEqual(input.aimVector(), { x: 0, y: 1 });
  assert.equal(input.isFiring(), true);
  input.endFrame();

  // Frame 2: still held -> must NOT re-trigger dash or pause.
  input.pollGamepad([makePad(-0.6, 0, 0, 0, true, true)]);
  assert.equal(input.tapped('Space'), false);
  assert.equal(input.tapped('KeyP'), false);
  assert.equal(input.isFiring(), false);
  input.endFrame();

  // Frame 3: touch stick active -> touch wins over gamepad and keyboard.
  input.touchMove = { id: 1, dx: 60, dy: 0 };
  assert.equal(input.moveAxis().x, 1);
  input.touchMove = { id: null, dx: 0, dy: 0 };

  // Frame 4: gamepad disconnected -> falls back to keyboard (KeyD) and mouseDown.
  input.mouseDown = true;
  input.pollGamepad([]);
  assert.equal(input.moveAxis().x, 1);
  assert.equal(input.aimVector(), null);
  assert.equal(input.isFiring(), true);
});

test('gamepad state respects deadzone, analog movement, aiming and buttons', () => {
  const idle = readGamepadState(null);
  assert.equal(idle.move, null);
  assert.equal(idle.aim, null);
  assert.equal(idle.fire, false);

  // Inside 0.18 deadzone: no move, no aim, no fire.
  const inside = readGamepadState({
    connected: true,
    axes: [0.1, -0.1, 0.12, 0.05],
    buttons: Array.from({ length: 10 }, () => ({ pressed: false, value: 0 })),
  });
  assert.equal(inside.move, null);
  assert.equal(inside.aim, null);
  assert.equal(inside.fire, false);

  // Outside deadzone: analog left stick, unit right stick + fire, A/Start buttons.
  const buttons = Array.from({ length: 10 }, () => ({ pressed: false, value: 0 }));
  buttons[0] = { pressed: true, value: 1 }; // A -> dash
  buttons[9] = { pressed: true, value: 1 }; // Start -> pause
  const active = readGamepadState({
    connected: true,
    axes: [0.5, 0, 0, -0.8],
    buttons,
  });
  assert.ok(active.move && active.move.active);
  assert.ok(active.move.x > 0 && active.move.x < 0.5);
  assert.deepEqual(active.aim, { x: 0, y: -1 });
  assert.equal(active.fire, true);
  assert.equal(active.dash, true);
  assert.equal(active.pause, true);

  // RT alone fires even when right stick is centered.
  const rtButtons = Array.from({ length: 10 }, () => ({ pressed: false, value: 0 }));
  rtButtons[7] = { pressed: false, value: 0.6 };
  const rtOnly = readGamepadState({
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: rtButtons,
  });
  assert.equal(rtOnly.aim, null);
  assert.equal(rtOnly.fire, true);
});

import { loadSettings, updateSettings, DEFAULT_SETTINGS } from '../game/src/settings.js';

test('settings clamp and persist', () => {
  const store = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; } };
  loadSettings(store);
  const s = updateSettings({ stickRadius: 999, shake: -5, language: 'xx' }, store);
  assert.equal(s.stickRadius, 90);
  assert.equal(s.shake, 0);
  assert.equal(s.language, 'zh');
  const again = loadSettings(store);
  assert.equal(again.stickRadius, 90);
  updateSettings({ ...DEFAULT_SETTINGS }, store);
});
