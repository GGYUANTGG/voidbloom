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

import { ABILITIES, FUSIONS, applyAbility, availableFusions, evolutionStage } from '../game/src/builds.js';
import { createPlayer } from '../game/src/player.js';
import { applyChoice } from '../game/src/upgrades.js';

test('build system: 32 abilities, 12 fusions, fusion unlock, evolution reachable', () => {
  assert.equal(Object.keys(ABILITIES).length, 32);
  assert.equal(Object.keys(FUSIONS).length, 12);
  const p = createPlayer(0, 0);
  applyAbility(p, 'arc_mark');
  applyAbility(p, 'micro_singularity');
  assert.ok(availableFusions(p.build).includes('em_singularity'));
  p.level = 12;
  for (const id of ['storm_coil', 'funnel_one', 'prism_beam', 'spore_pod', 'ring_blades', 'heat_sink']) applyAbility(p, id);
  assert.ok(evolutionStage(p) >= 3);
  const choices = rollChoices(p);
  assert.equal(choices.length, 3);
  applyChoice(p, choices[0]);
});

import { recordRun, getStats, importMeta, exportMeta, ACHIEVEMENTS } from '../game/src/meta.js';

test('meta: achievements unlock from real run records, import guards garbage', () => {
  const unlocked = recordRun({ won: true, kills: 600, bossKills: 2, bossesSeen: ['void-eye', 'magma-beast'], enemiesSeen: ['drifter'], fusions: 1, fusionKinds: ['em_singularity'], evolution: 5, grazes: 120, perfectDashes: 25, bestCombo: 55, score: 9999, wave: 10, buildSummary: '雷霆+引力' });
  assert.ok(unlocked.length >= 5);
  assert.ok(getStats().achievements.first_win);
  assert.equal(importMeta('not json'), false);
  assert.equal(importMeta(exportMeta()), true);
  assert.ok(ACHIEVEMENTS.length >= 12);
});

import { resonanceThreshold, resonanceWindow, addResonanceKind, updateResonance, resetResonance } from '../game/src/resonance.js';
import { xpNextForLevel } from '../game/src/config.js';

test('resonance thresholds/windows/refresh/cooldown', () => {
  const w = { wave: 1, endless: false };
  resetResonance(w);
  assert.equal(resonanceThreshold(w), 2);
  assert.equal(resonanceWindow(w), 10);
  assert.equal(addResonanceKind(w, 'drifter'), 'added');
  w.resonanceTimer = 3;
  assert.equal(addResonanceKind(w, 'drifter'), 'repeat');
  assert.equal(w.resonanceTimer, 3.5); // repeat +0.5s only
  assert.equal(addResonanceKind(w, 'darter'), 'triggered');
  assert.equal(addResonanceKind(w, 'spitter'), 'cooldown');
  updateResonance(w, 8.1); // cooldown 8s
  assert.equal(addResonanceKind(w, 'spitter'), 'added');
  assert.equal(w.resonanceTimer, 10); // new kind full refresh
  updateResonance(w, 10.1);
  assert.equal(w.resonanceKinds.length, 0); // expiry clears
  assert.equal(resonanceThreshold({ wave: 3 }), 3); // boss wave same, tokens cover adds
  assert.equal(resonanceThreshold({ wave: 6 }), 4);
  assert.equal(resonanceThreshold({ wave: 8 }), 4);
  assert.equal(resonanceThreshold({ wave: 10 }), 4);
  assert.equal(resonanceThreshold({ wave: 9 }), 4);
  assert.equal(resonanceThreshold({ wave: 12, endless: true }), 4);
  assert.equal(resonanceThreshold({ wave: 15, endless: true }), 3);
  assert.equal(resonanceWindow({ wave: 4 }), 8);
  assert.equal(resonanceWindow({ wave: 7 }), 5);
});

test('xp early curve 4/8/14/20 then +6', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(xpNextForLevel), [4, 8, 14, 20, 26, 32]);
});

import { bossLagCurve, computeBossLag, stepBloomSight, turnRateFor, shardAvoidanceTarget, dashCohesionTarget, stepDarterAngVel, stepRigRotation, getOpenSpring, evalDelayedHitSquash, hitLayerScaleRatio, rigState } from '../game/src/rigged.js';

test('h-round rig: boss lag soft saturation, cruise boost, rate limit', () => {
  const cap = 250 * 0.07;
  assert.ok(bossLagCurve(0.43, 250) * 0.78 >= 4.2); // cruise inter-layer >= 4.2px (margin over 4px)
  assert.ok(bossLagCurve(0.15, 250) * 0.78 <= 0.85); // idle micro-jitter <= 0.85px
  assert.ok(bossLagCurve(0.05, 250) <= 0.15);
  assert.ok(bossLagCurve(10, 250) < cap); // tanh approaches, never hard-clips at cap
  assert.ok(bossLagCurve(3, 250) > bossLagCurve(1.5, 250));
  assert.ok(bossLagCurve(1, 250) > bossLagCurve(0.43, 250));
  assert.ok(bossLagCurve(0.43, 250) > bossLagCurve(0.15, 250));
  const eps = 1e-4;
  const smallSlope = (bossLagCurve(0.02 + eps, 250) - bossLagCurve(0.02 - eps, 250)) / (2 * eps);
  assert.ok(smallSlope < 4, `small-signal slope ${smallSlope}`);
  for (const size of [250, 324]) {
    const rig = { lagX: -20, lagY: 0, bossLagX: 0, bossLagY: 0 };
    let prev = 0;
    for (let i = 0; i < 30; i++) {
      const bl = computeBossLag(rig, size, 1 / 60);
      assert.ok(Math.abs(bl.x - prev) <= 1.9, `size ${size} step ${bl.x - prev}`);
      prev = bl.x;
    }
    assert.ok(prev < -size * 0.064); // converges near soft cap
  }
});

test('h-round rig: bloom sight glide, jelly turn, shard target, darter angVel', () => {
  const rig = {};
  stepBloomSight(rig, 0, 250, 1 / 60);
  let prev = rig.bloomSightX;
  for (let i = 0; i < 60; i++) {
    stepBloomSight(rig, Math.PI, 250, 1 / 60);
    assert.ok(Math.abs(rig.bloomSightX - prev) <= 1.46);
    prev = rig.bloomSightX;
  }
  assert.ok(prev < -9); // reaches opposite side smoothly, no 11.7px jump
  assert.equal(turnRateFor({ kind: 'drifter' }), 3.6);
  assert.equal(turnRateFor({ kind: 'spitter' }), 7.5);
  const out = shardAvoidanceTarget(0, 0, 10, 0, 12, 0, 75, 1, 0, { x: 0, y: 0 });
  assert.ok(out.x >= 75 * 0.82); // avoidance baked into spring target
  const scratch = { x: 0, y: 0 };
  const near = dashCohesionTarget(10, 20, 40, 20, 75, scratch);
  assert.equal(near, scratch); // zero-alloc reuse
  assert.equal(near.x, 40);
  assert.equal(near.y, 20); // near target (d=30 <= 46.5) unchanged
  const far = dashCohesionTarget(10, 20, 90, 80, 75, scratch); // d=100 > 46.5
  assert.equal(far, scratch);
  const farDist = Math.hypot(far.x - 10, far.y - 20);
  const maxOff = 75 * 0.62;
  assert.ok(Math.abs(farDist - (maxOff + (100 - maxOff) * 0.18)) < 1e-9);
  assert.ok(farDist > maxOff && farDist < 100);
  const d = {};
  stepDarterAngVel(d, 0, 1 / 60);
  assert.equal(d.angVel, 0);
  const av = stepDarterAngVel(d, 0.1, 1 / 60);
  assert.ok(av > 1); // from rendered heading
  assert.equal(av, d.angVel); // unified single source
  assert.equal(d.darterAngVel, d.angVel);
  assert.equal(stepDarterAngVel(d, 0.1, 0), d.darterAngVel); // dt=0 no drift
  assert.equal(d.darterAngVel, d.angVel);
});

test('h-round rig: rotation spring inertia, dedicated open, hit phase delay', () => {
  const rig = { t: 10, phase: 0.5, freqMul: 1, angVel: 0 };
  const a0 = stepRigRotation(rig, 'outer', 0.14, rig.phase, 1 / 60);
  assert.ok(Math.abs(a0 - (10 * 0.14 + 0.5)) < 1e-9); // phase-preserving init
  assert.equal(stepRigRotation(rig, 'outer', 0.52, rig.phase, 0), a0); // dt=0 frozen
  let prevVel = null; let prevA = a0; let maxVelJump = 0;
  for (let i = 0; i < 120; i++) {
    const a = stepRigRotation(rig, 'outer', 0.52, rig.phase, 1 / 60);
    const vel = (a - prevA) * 60;
    if (prevVel !== null) maxVelJump = Math.max(maxVelJump, Math.abs(vel - prevVel));
    prevVel = vel; prevA = a;
  }
  assert.ok(maxVelJump < 0.1); // speed change eases, no angular velocity jump
  assert.ok(Math.abs(prevVel - 0.52) < 0.05);
  const o = {};
  assert.notEqual(getOpenSpring(o, 'player'), getOpenSpring(o, 'final-bloom'));
  assert.notEqual(getOpenSpring(o, 'magma-beast'), getOpenSpring(o, 'player'));
  assert.notEqual(getOpenSpring(o, 'magma-beast'), getOpenSpring(o, 'final-bloom'));
  assert.equal(getOpenSpring(o, 'player'), getOpenSpring(o, 'player'));
  assert.equal(getOpenSpring(o, 'magma-beast'), getOpenSpring(o, 'magma-beast'));
  for (const key of ['player', 'void-eye', 'magma-beast', 'abyss-mother', 'final-bloom']) {
    const sp = getOpenSpring({}, key);
    assert.ok(sp.k <= 22, `${key} open stiffness ${sp.k} should be slow (<=22)`);
    const init = sp.x;
    sp.step(init + 1, 1 / 60);
    assert.ok(sp.x - init < 0.05, `${key} open spring starts slow (no single-frame snap)`);
    for (let i = 1; i < 36; i++) sp.step(init + 1, 1 / 60); // ~0.6s
    assert.ok(sp.x - init > 0.7, `${key} open spring reaches target smoothly`);
  }
  assert.ok(rigState({ x: 0, y: 0 }).open.k <= 22);
  const inner = evalDelayedHitSquash(0.05, 0.04, 1);
  const core = evalDelayedHitSquash(0.05, 0.08, 1);
  assert.ok(inner.deltaOffset < 0 && core.deltaOffset < inner.deltaOffset); // ripple inward
  assert.equal(evalDelayedHitSquash(0.05, 0, 1).deltaOffset, 0);
  const rInner = hitLayerScaleRatio(0.05, 0.04, 1);
  const rCore = hitLayerScaleRatio(0.05, 0.08, 1);
  assert.ok(rCore.along > 1 && rInner.along > 1 && rInner.along < rCore.along);
  assert.ok(rCore.perp < 1 && rInner.perp < 1 && rInner.perp > rCore.perp);
  assert.deepEqual(hitLayerScaleRatio(0.05, 0, 1), { along: 1, perp: 1 });
  assert.deepEqual(hitLayerScaleRatio(-1, 0.08, 1), { along: 1, perp: 1 });
});

import { TUTORIAL_STEPS } from '../game/src/tutorial.js';
import { damagePlayer } from '../game/src/player.js';

test('g tuning: tutorial resonance before upgrade, early iframes 0.7s', () => {
  const ids = TUTORIAL_STEPS.map((s) => s.id);
  assert.ok(ids.indexOf('resonance') < ids.indexOf('levelup'));
  const mk = (wave) => {
    const player = createPlayer(0, 0);
    const world = { wave, shake: 0, stats: {}, addFloater() {} };
    damagePlayer(player, 5, world, 0, 'test');
    return player.invulnerable;
  };
  assert.equal(mk(1), 0.7);
  assert.equal(mk(2), 0.7);
  assert.equal(mk(3), 0.6);
});
