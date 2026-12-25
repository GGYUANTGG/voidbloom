// 生态共鸣 (Ecosystem Resonance) — original mechanic state machine.
// Killing distinct species inside a decaying streak window triggers a bloom
// (heal + enemy slow + shard vacuum + overload, applied by world.js).
// Pure state logic here so world/enemies/hud share one definition and the
// numbers can be unit/sim checked without a canvas.

import { isBossWave } from './config.js?v=20261226h';

// Distinct kinds needed: W1=2, W2-5=3, W6-7=4, W8-10=5; boss waves -1
// (adds are scarce while the boss is up); endless 4, endless boss wave 3.
export function resonanceThreshold(world) {
  const wave = Math.max(1, world?.wave || 1);
  if (world?.endless || wave > 10) return isBossWave(wave, true) ? 3 : 4;
  let need = wave === 1 ? 2 : wave <= 5 ? 3 : wave <= 7 ? 4 : 5;
  if (isBossWave(wave, false)) need -= 1;
  return Math.max(2, need);
}

// Streak window, decoupled from the combo timer: generous early while
// species are scarce, tighter late when the field is dense.
export function resonanceWindow(world) {
  const wave = Math.max(1, world?.wave || 1);
  if (world?.endless || wave > 10) return 6;
  return wave <= 2 ? 10 : wave <= 5 ? 8 : 6;
}

export const RESONANCE_COOLDOWN = 4; // s after a bloom before kinds count again
export const RESONANCE_REPEAT_REFRESH = 1.5; // repeat kind: partial refresh only

export function resetResonance(world) {
  world.resonanceKinds = [];
  world.resonanceTimer = 0;
  world.resonanceCooldown = 0;
  world.resonanceClearKinds = [];
  world.resonanceClearTimer = 0;
  world.resonanceOneAwayShown = false;
}

/**
 * Register a distinct-kind kill (or the boss 25% token). Returns
 * 'triggered' | 'added' | 'repeat' | 'cooldown'.
 * Refresh rules: a NEW kind refreshes the window in full; a repeat kind
 * only tops it up by RESONANCE_REPEAT_REFRESH (capped at the window), so
 * farming one species cannot hold the streak forever.
 */
export function addResonanceKind(world, kind) {
  if (!kind) return 'cooldown';
  if ((world.resonanceCooldown || 0) > 0) return 'cooldown';
  const win = resonanceWindow(world);
  if (!world.resonanceKinds.includes(kind)) {
    world.resonanceKinds.push(kind);
    world.resonanceTimer = win;
    if (world.resonanceKinds.length >= resonanceThreshold(world)) {
      world.resonanceClearKinds = world.resonanceKinds;
      world.resonanceKinds = [];
      world.resonanceTimer = 0;
      world.resonanceCooldown = RESONANCE_COOLDOWN;
      world.resonanceClearTimer = 0.6;
      world.resonanceOneAwayShown = false;
      return 'triggered';
    }
    return 'added';
  }
  world.resonanceTimer = Math.min(win, (world.resonanceTimer || 0) + RESONANCE_REPEAT_REFRESH);
  return 'repeat';
}

/** Advance timers; expiry clears the streak with a HUD clear animation. */
export function updateResonance(world, dt) {
  if (world.resonanceCooldown > 0) {
    world.resonanceCooldown = Math.max(0, world.resonanceCooldown - dt);
  }
  if (world.resonanceClearTimer > 0) {
    world.resonanceClearTimer = Math.max(0, world.resonanceClearTimer - dt);
    if (world.resonanceClearTimer <= 0) world.resonanceClearKinds = [];
  }
  if (world.resonanceKinds?.length && world.resonanceTimer > 0) {
    world.resonanceTimer -= dt;
    if (world.resonanceTimer <= 0) {
      world.resonanceClearKinds = world.resonanceKinds;
      world.resonanceKinds = [];
      world.resonanceTimer = 0;
      world.resonanceClearTimer = 0.6;
      world.resonanceOneAwayShown = false;
    }
  }
}
