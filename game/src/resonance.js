// 生态共鸣 (Ecosystem Resonance) — original mechanic state machine.
// Killing distinct species inside a decaying streak window triggers a bloom
// (heal + enemy slow + shard vacuum + overload, applied by world.js).
// Pure state logic here so world/enemies/hud share one definition and the
// numbers can be unit/sim checked without a canvas.

import { isBossWave } from './config.js?v=20270101c';

// Distinct kinds needed: W1=2, W2-5=3, W6-10=4 (boss waves included —
// boss tokens at 75% HP / phase change cover scarce adds); endless 4,
// endless boss wave 3.
export function resonanceThreshold(world) {
  const wave = Math.max(1, world?.wave || 1);
  if (world?.endless || wave > 10) return isBossWave(wave, true) ? 3 : 4;
  return wave === 1 ? 2 : wave <= 5 ? 3 : 4;
}

// Streak window, decoupled from the combo timer: generous early while
// species are scarce, tighter late when the field is dense.
export function resonanceWindow(world) {
  const wave = Math.max(1, world?.wave || 1);
  if (world?.endless || wave > 10) return 5;
  return wave <= 2 ? 10 : wave <= 5 ? 8 : 5;
}

export const RESONANCE_COOLDOWN = 8; // sim median 16/run at 6s, target 12-15 // s after a bloom before kinds count again
export const RESONANCE_REPEAT_REFRESH = 0.5; // repeat kind: partial refresh only

// 花粉回路 (Pollen Circuit) + 嫁接必出 (Graft Guarantee):
// Every 3rd resonance trigger spawns 3 pollen nodes in an equilateral triangle
// (radius 280px around the player, clamped to the arena, 7s expiry).
// Collecting all 3 before expiry deals 60 AoE damage + knockback, heals 6 HP,
// and arms graftGuarantee for the next upgrade draft.
export const POLLEN_INTERVAL = 3;
export const POLLEN_NODE_COUNT = 3;
export const POLLEN_RADIUS = 280;
export const POLLEN_EXPIRY = 7;
export const POLLEN_NODE_RADIUS = 24;
export const POLLEN_ARENA_MARGIN = 48;
export const POLLEN_AOE_DAMAGE = 60;
export const POLLEN_AOE_RADIUS = 380;
export const POLLEN_AOE_KNOCKBACK = 420;
export const POLLEN_HEAL = 6;

export function resetResonance(world) {
  world.resonanceKinds = [];
  world.resonanceTimer = 0;
  world.resonanceCooldown = 0;
  world.resonanceClearKinds = [];
  world.resonanceClearTimer = 0;
  world.resonanceOneAwayShown = false;
  world.pollenCircuit = null;
  world.pollenCircuitsSpawned = 0;
  world.pollenCircuitsCompleted = 0;
  world.graftGuarantee = false;
}

/** True on every 3rd resonance bloom (3, 6, 9, 12, 15, ...). */
export function shouldSpawnPollenCircuit(resonanceBlooms) {
  const n = Math.floor(resonanceBlooms || 0);
  return n > 0 && n % POLLEN_INTERVAL === 0;
}

/** HUD 3-petal progress counter: blooms % 3 (0, 1, or 2). */
export function pollenPetalProgress(worldOrBlooms) {
  const raw = typeof worldOrBlooms === 'number'
    ? worldOrBlooms
    : (worldOrBlooms?.resonanceBlooms || 0);
  return Math.max(0, Math.floor(raw)) % POLLEN_INTERVAL;
}

/**
 * Pure arc trajectory from collected pollen node (x0, y0) to the player.
 * Uses eased progress u^1.6 with an upward sin(pi*u)*70 arc lift.
 */
export function pollenFlightPos(flight, player) {
  const dur = Math.max(1e-6, Number(flight?.dur) || 0.45);
  const t = Number(flight?.t) || 0;
  const u = Math.max(0, Math.min(1, t / dur));
  const ease = Math.pow(u, 1.6);
  const x0 = Number(flight?.x0) || 0;
  const y0 = Number(flight?.y0) || 0;
  const tx = Number.isFinite(player?.x) ? player.x : x0;
  const ty = Number.isFinite(player?.y) ? player.y : y0;
  const lift = (u <= 0 || u >= 1) ? 0 : Math.sin(Math.PI * u) * 70;
  const x = x0 + (tx - x0) * ease;
  const y = y0 + (ty - y0) * ease - lift;
  return { x, y, u, done: u >= 1 };
}

/**
 * Pure triangle geometry: 3 pollen nodes spaced 120° apart at radius 280px
 * around (centerX, centerY), clamped inside the arena bounds.
 */
export function computePollenNodes(centerX, centerY, arenaW, arenaH, opts = {}) {
  const radius = opts.radius ?? POLLEN_RADIUS;
  const margin = opts.margin ?? POLLEN_ARENA_MARGIN;
  const baseAngle = opts.baseAngle ?? -Math.PI / 2;
  const nodeRadius = opts.nodeRadius ?? POLLEN_NODE_RADIUS;
  const w = Math.max(1, arenaW || 1920);
  const h = Math.max(1, arenaH || 1080);
  const minX = Math.min(margin, w / 2);
  const maxX = Math.max(minX, w - minX);
  const minY = Math.min(margin, h / 2);
  const maxY = Math.max(minY, h - minY);

  const nodes = [];
  for (let i = 0; i < POLLEN_NODE_COUNT; i++) {
    const angle = baseAngle + (i * Math.PI * 2) / POLLEN_NODE_COUNT;
    const rawX = centerX + Math.cos(angle) * radius;
    const rawY = centerY + Math.sin(angle) * radius;
    nodes.push({
      id: i,
      x: Math.max(minX, Math.min(maxX, rawX)),
      y: Math.max(minY, Math.min(maxY, rawY)),
      radius: nodeRadius,
      collected: false,
      collectedAt: 0,
    });
  }
  return nodes;
}

/** Spawn a fresh 3-node Pollen Circuit around the player (or opts.x/y). */
export function spawnPollenCircuit(world, opts = {}) {
  const arenaW = world?.arenaW || 1920;
  const arenaH = world?.arenaH || 1080;
  const px = opts.x ?? world?.player?.x ?? arenaW / 2;
  const py = opts.y ?? world?.player?.y ?? arenaH / 2;
  const expiry = opts.expiry ?? POLLEN_EXPIRY;
  const radius = opts.radius ?? POLLEN_RADIUS;
  const circuit = {
    nodes: computePollenNodes(px, py, arenaW, arenaH, opts),
    timer: expiry,
    maxTimer: expiry,
    centerX: px,
    centerY: py,
    radius,
    collectedCount: 0,
  };
  if (world) {
    world.pollenCircuit = circuit;
    world.pollenCircuitsSpawned = (world.pollenCircuitsSpawned || 0) + 1;
  }
  return circuit;
}

/** Spawn a Pollen Circuit only when world.resonanceBlooms is a multiple of 3. */
export function trySpawnPollenCircuit(world, opts = {}) {
  if (!shouldSpawnPollenCircuit(world?.resonanceBlooms)) return null;
  return spawnPollenCircuit(world, opts);
}

/**
 * Advance the active Pollen Circuit timer and check node collection.
 * Returns { status, collected, completed, expired, circuit }.
 * Collecting all 3 before expiry clears the circuit and arms world.graftGuarantee.
 */
export function updatePollenCircuit(world, dt) {
  const circuit = world?.pollenCircuit;
  if (!circuit || !Array.isArray(circuit.nodes)) {
    return { status: 'idle', collected: [], completed: false, expired: false, circuit: null };
  }

  const step = Math.max(0, dt || 0);
  circuit.timer = Math.max(0, (circuit.timer || 0) - step);
  if (circuit.timer <= 0) {
    world.pollenCircuit = null;
    return { status: 'expired', collected: [], completed: false, expired: true, circuit };
  }

  const collected = [];
  const player = world.player;
  if (player && !player.dead) {
    const playerR = player.radius || 14;
    for (const node of circuit.nodes) {
      if (node.collected) continue;
      const pickupDist = playerR + (node.radius || POLLEN_NODE_RADIUS);
      if (Math.hypot(player.x - node.x, player.y - node.y) <= pickupDist) {
        node.collected = true;
        node.collectedAt = world.time || 0;
        circuit.collectedCount = (circuit.collectedCount || 0) + 1;
        collected.push(node);
      }
    }
  }

  if (circuit.nodes.length > 0 && circuit.nodes.every((n) => n.collected)) {
    world.pollenCircuit = null;
    world.pollenCircuitsCompleted = (world.pollenCircuitsCompleted || 0) + 1;
    world.graftGuarantee = true;
    return { status: 'completed', collected, completed: true, expired: false, circuit };
  }

  return {
    status: collected.length > 0 ? 'collected' : 'active',
    collected,
    completed: false,
    expired: false,
    circuit,
  };
}

/**
 * Select one qualifying Graft card from a draft pool:
 * 1) Prefer an available fusion for the player's owned build.
 * 2) Else an ability complementing an owned school (preferring owned-school
 *    abilities that unlock a fusion, then owned-school abilities, then
 *    cross-school fusion partners for an owned school).
 * Returns null gracefully if nothing qualifies.
 */
export function selectGraftCandidate(pool, build, pickIndex = null) {
  if (!Array.isArray(pool) || pool.length === 0 || !build) return null;
  const pick = (list) => {
    if (!list.length) return null;
    if (typeof pickIndex === 'function') {
      const idx = Math.max(0, Math.min(list.length - 1, pickIndex(list)));
      return list[idx];
    }
    return list[0];
  };

  const fusions = pool.filter((c) => c && c.kind === 'fusion');
  if (fusions.length > 0) return pick(fusions);

  const ownedSchools = new Set(
    Object.entries(build.schoolCount || {})
      .filter(([, count]) => count > 0)
      .map(([school]) => school),
  );
  if (ownedSchools.size === 0) return null;

  const abilities = pool.filter((c) => c && c.kind === 'ability');
  if (abilities.length === 0) return null;

  const ownedAndFusion = abilities.filter((c) => ownedSchools.has(c.school) && Boolean(c.fusionHint));
  if (ownedAndFusion.length > 0) return pick(ownedAndFusion);

  const ownedSchoolAbilities = abilities.filter((c) => ownedSchools.has(c.school));
  if (ownedSchoolAbilities.length > 0) return pick(ownedSchoolAbilities);

  const fusionPartners = abilities.filter((c) => Boolean(c.fusionHint));
  if (fusionPartners.length > 0) return pick(fusionPartners);

  return null;
}

/** Consume the graftGuarantee flag once when a draft is generated. */
export function consumeGraftGuarantee(source) {
  if (!source || !source.graftGuarantee) return false;
  source.graftGuarantee = false;
  return true;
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
