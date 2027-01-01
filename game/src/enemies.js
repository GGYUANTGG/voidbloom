// The Hollow Garden's brood. Twelve regular kinds, six elite modifiers, and
// four biome-selected bosses (Void Eye, Abyss Mother, Magma Beast, Final Bloom)
// with multi-phase state machines, entrance telegraphs, output windows, and
// global cooldown gating so high-danger attacks never stack unfairly.

import { rng } from './random.js?v=20270101c';
import { sound } from './sound-lazy.js?v=20270101c';
import { biomeIndexForWave, BOSS_BY_BIOME, BOSS_BY_WAVE, MASS_TIER } from './config.js?v=20270101c';
import { damagePlayer } from './player.js?v=20270101c';
import { addResonanceKind } from './resonance.js?v=20270101c';

export const BOSS_SPECS = {
  'void-eye': {
    name: 'Void Eye',
    hp: 1350, radius: 52, speed: 48, damage: 20, score: 1100, xp: 30, maxPhases: 2,
  },
  'abyss-mother': {
    name: 'Abyss Mother',
    hp: 1450, radius: 58, speed: 40, damage: 22, score: 1200, xp: 32, maxPhases: 2,
  },
  'magma-beast': {
    name: 'Magma Beast',
    hp: 1400, radius: 56, speed: 44, damage: 24, score: 1300, xp: 34, maxPhases: 2,
  },
  'final-bloom': {
    name: 'Final Bloom',
    hp: 2600, radius: 60, speed: 46, damage: 24, score: 2000, xp: 45, maxPhases: 3,
  },
};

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

// P0 ranged-enemy telegraph windup: spitter, prism, and rooter enter a 0.45s
// pre-fire state at half movement speed before launching projectiles.
export const ENEMY_WINDUP_DURATION = 0.45;
export const ENEMY_WINDUP_SPEED_MUL = 0.5;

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
    massTier: MASS_TIER[kind] ?? 1,
    elite,
  };
  if (elite === 'swift') enemy.speed *= 1.45;
  if (elite === 'armored') { enemy.hp = Math.round(enemy.hp * 1.8); enemy.maxHp = enemy.hp; }
  if (elite === 'giant') { enemy.radius *= 1.5; enemy.hp = Math.round(enemy.hp * 2.2); enemy.maxHp = enemy.hp; enemy.score *= 3; enemy.massTier = Math.min(2, enemy.massTier + 1); }
  if (elite === 'shielded') enemy.shieldHp = Math.round(enemy.maxHp * 0.6);
  if (elite) { enemy.score *= 2; enemy.xp += 2; }
  world.enemies.push(enemy);
  if (world.state === 'playing' && world.enemiesSeen) world.enemiesSeen[kind] = 1;
  return enemy;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function clampPos(world, x, y, margin) {
  return {
    x: Math.max(margin, Math.min(world.arenaW - margin, x)),
    y: Math.max(margin, Math.min(world.arenaH - margin, y)),
  };
}

function countBossAdds(world) {
  let count = 0;
  for (const e of world.enemies) {
    if (!e.isBoss && e.summonedByBoss) count += 1;
  }
  return count;
}

function fireBossBolt(world, x, y, angle, speed, radius = 7, damage = 12, life = 4.2) {
  const source = world.boss?.bossName ? `${world.boss.bossName} 弹幕` : 'BOSS 弹幕';
  world.enemyBullets.push({
    x, y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius, damage, life, source,
  });
}

// Per-wave standard boss HP multipliers (boss HP balance tuning).
// W3=1.6x, W5=2.3x, W8=2.7x, W10=3.5x (W8 tuned 3.3->2.7, W10 4.0->3.5).
// Endless waves (>10) inherit the W10 anchor so the existing endless scale
// curve continues smoothly beyond W10 with zero cliff.
export const BOSS_WAVE_HP_MUL = { 3: 1.6, 5: 2.3, 8: 2.7, 10: 3.5 };

const BOSS_WAVE_KEYS = Object.keys(BOSS_WAVE_HP_MUL).map(Number).sort((a, b) => a - b);

export function bossWaveHpMul(wave) {
  const w = Math.max(1, wave || 1);
  if (BOSS_WAVE_HP_MUL[w] !== undefined) return BOSS_WAVE_HP_MUL[w];
  const first = BOSS_WAVE_KEYS[0];
  const last = BOSS_WAVE_KEYS[BOSS_WAVE_KEYS.length - 1];
  if (w <= first) return BOSS_WAVE_HP_MUL[first];
  if (w >= last) return BOSS_WAVE_HP_MUL[last];
  for (let i = 0; i < BOSS_WAVE_KEYS.length - 1; i++) {
    const a = BOSS_WAVE_KEYS[i];
    const b = BOSS_WAVE_KEYS[i + 1];
    if (w > a && w < b) {
      const t = (w - a) / (b - a);
      return BOSS_WAVE_HP_MUL[a] + (BOSS_WAVE_HP_MUL[b] - BOSS_WAVE_HP_MUL[a]) * t;
    }
  }
  return BOSS_WAVE_HP_MUL[last];
}

export function bossHpForWave(bossKind, wave) {
  const base = (BOSS_SPECS[bossKind] || BOSS_SPECS['void-eye']).hp;
  const w = Math.max(1, wave || 1);
  const waveMul = bossWaveHpMul(w);
  if (bossKind === 'final-bloom') {
    const scale = w <= 10 ? 1 : Math.min(3.2, 1 + (w - 10) * 0.14);
    return Math.round(base * scale * 0.85 * waveMul);
  }
  const scale = w <= 5 ? 1 : Math.min(3.5, 1 + (w - 5) * 0.12);
  return Math.round(base * scale * 0.85 * waveMul);
}

// Practice presets hand the player a pre-built loadout (e.g. W10 starts at
// Lv12 with Pulse4/Nova2/Blades2/Arc1 +3 picks ≈ 400-500 DPS, where v-review
// saw AFK auto-fire clear 9945 HP in 24s). Multipliers are scaled inversely
// against BOSS_WAVE_HP_MUL so practice fights stay in the ~30-50s window
// instead of ballooning (e.g. W10: 7735 * 2.25 = 17404 HP, staying in the
// ~35-45s window rather than old 9x -> ~50k).
export const PRACTICE_BOSS_HP_MUL = { 3: 1.5, 5: 2.2, 8: 1.5, 10: 2.25 };

export function bossPhaseHpFraction(bossKind, phase) {
  const maxPhases = BOSS_SPECS[bossKind]?.maxPhases ?? (bossKind === 'final-bloom' ? 3 : 2);
  const clamped = Math.max(1, Math.min(maxPhases, Math.floor(Number(phase) || 1)));
  if (clamped <= 1) return 1;
  if (bossKind === 'final-bloom') return clamped >= 3 ? 0.32 : 0.65;
  return 0.49;
}

export function applyBossPhaseJump(world, phase) {
  const boss = world?.boss;
  if (!boss || !(boss.maxHp > 0)) return null;
  const frac = bossPhaseHpFraction(boss.bossKind, phase);
  boss.hp = Math.max(1, Math.round(boss.maxHp * frac));
  if (frac <= 0.75) boss.resonanceToken75 = true;
  return boss;
}

export function spawnBoss(world, forcedKind = null) {
  const biomeIdx = biomeIndexForWave(Math.max(1, world.wave || 1));
  const bossKind = forcedKind && BOSS_SPECS[forcedKind]
    ? forcedKind
    : BOSS_BY_WAVE[world.wave] || BOSS_BY_BIOME[biomeIdx] || 'void-eye';
  const spec = BOSS_SPECS[bossKind];
  const practiceMul = world.mode === 'practice' ? (PRACTICE_BOSS_HP_MUL[world.wave] || 1.5) : 1;
  const hp = Math.round(bossHpForWave(bossKind, world.wave) * practiceMul);
  const boss = {
    kind: 'boss',
    bossKind,
    bossName: spec.name,
    x: 0, y: 0, // placed below, guaranteed clear of the player
    vx: 0, vy: 0,
    hp,
    maxHp: hp,
    radius: spec.radius,
    speed: spec.speed,
    damage: spec.damage,
    score: spec.score,
    xp: spec.xp,
    sprite: 'boss',
    wobble: 0,
    phase: 1,
    maxPhases: spec.maxPhases,
    entranceTimer: 1.25,
    entranceMax: 1.25,
    globalCd: 0.75,
    action: 'idle',
    actionTimer: 0,
    actionMax: 0,
    actionData: null,
    cd1: 1.2,
    cd2: 3.4,
    cd3: 6.2,
    heat: 0,
    sweepDir: 1,
    damageMult: bossKind === 'magma-beast' ? 0.90 : 1, // W8 eff. HP ~4856, below W10 7735
    shieldHp: 0,
    fireTimer: 1.4,
    charging: 0,
    telegraph: 0,
    chargeAngle: 0,
    flash: 0,
    knockX: 0, knockY: 0,
    isBoss: true,
    massTier: MASS_TIER[bossKind] ?? MASS_TIER.boss,
  };
  // Spawn placement: prefer above the player on-screen, but never on/under
  // them (the old clamp could land the boss exactly on a player near the top
  // of the view). Try ring candidates and keep the best-separated in-view one.
  {
    const arenaW = world.arenaW || 1920; const arenaH = world.arenaH || 1080;
    const px = world.player?.x ?? arenaW / 2; const py = world.player?.y ?? arenaH / 2;
    const viewL = (world.camX || 0) + 90; const viewR = (world.camX || 0) + (world.width || 1280) - 90;
    const viewT = (world.camY || 0) + 150; const viewB = (world.camY || 0) + (world.height || 720) - 110;
    const clampX = (v) => Math.max(90, Math.min(arenaW - 90, Math.max(viewL, Math.min(viewR, v))));
    const clampY = (v) => Math.max(90, Math.min(arenaH - 90, Math.max(viewT, Math.min(viewB, v))));
    let best = null;
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI / 2 + (i / 16) * Math.PI * 2;
      for (const d of [340, 460]) {
        const x = clampX(px + Math.cos(a) * d); const y = clampY(py + Math.sin(a) * d);
        const dist = Math.hypot(x - px, y - py);
        // Score: separation first (capped), then closeness to preferred spot above player.
        const score = Math.min(dist, 380) - Math.hypot(x - px, y - (py - 340)) * 0.25;
        if (!best || score > best.score) best = { x, y, dist, score };
      }
    }
    boss.x = best.x; boss.y = best.y;
  }
  world.enemies.push(boss);
  world.boss = boss;
  if (world.debugBossPhase > 1) applyBossPhaseJump(world, world.debugBossPhase);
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
  if (world.enemySlowTimer > 0) { world.enemySlowTimer = Math.max(0, world.enemySlowTimer - dt); dt *= 0.45; }
  const player = world.player;
  const hasSpaceCompress = Boolean(player.build?.abilities.has('space_compress'));

  // Clear transient per-tick links so dead/out-of-range shieldbearers & healers never linger forever.
  for (const enemy of world.enemies) {
    enemy.shieldedBy = null;
    enemy._leeching = false;
    enemy._healingTarget = null;
    if (enemy._reflectFlash > 0) enemy._reflectFlash = Math.max(0, enemy._reflectFlash - dt);
  }

  for (const enemy of world.enemies) {
    enemy.wobble += dt * 3;
    enemy.flash = Math.max(0, enemy.flash - dt * 6);
    if (enemy.contactCd > 0) enemy.contactCd = Math.max(0, enemy.contactCd - dt);
    const distToPlayer = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    const frostMul = (enemy._slowTimer || 0) > 0 ? 0.65 : 1;
    const compressMul = (hasSpaceCompress && distToPlayer < 210) ? 0.75 : 1;
    const slowMul = frostMul * compressMul;

    if (enemy.isBoss) updateBoss(world, enemy, dt);
    else if (enemy.kind === 'drifter') {
      steer(enemy, player.x, player.y, dt, slowMul);
    } else if (enemy.kind === 'darter') {
      // 4-phase lunge cycle in live gameplay so Darter's charge/dash/brake/recover rig fires!
      // Cycle only runs in range and always starts at charge on entry,
      // so the dash never fires without its 0.5s telegraph.
      if (enemy._darterCycle === undefined) enemy._darterCycle = 0;
      const cyc = enemy._darterCycle % 1.65;
      const dx = player.x - enemy.x;
      const dy = player.y - enemy.y;
      const distance = Math.hypot(dx, dy) || 1;
      // Mid-lunge range exit: a dash/brake already committed finishes its
      // arc even if it carries the darter past the 340px ring; snapping to
      // idle mid-dash read as a teleport-stop. Charge/recover still reset.
      const committed = cyc >= 0.5 && cyc < 1.05 && enemy._darterPhase !== 'idle';
      if (distance < 340 || committed) {
        enemy._darterCycle += dt;
        if (cyc < 0.5) {
          // Charge: aim at player and coil back slightly
          enemy._darterAim = Math.atan2(dy, dx);
          enemy._darterPhase = 'charge';
          enemy.vx = -Math.cos(enemy._darterAim) * enemy.speed * 0.22 * slowMul;
          enemy.vy = -Math.sin(enemy._darterAim) * enemy.speed * 0.22 * slowMul;
        } else if (cyc < 0.75) {
          // Dash: high-speed straight spear thrust
          const a = enemy._darterAim ?? Math.atan2(dy, dx);
          enemy._darterPhase = 'dash';
          enemy.vx = Math.cos(a) * enemy.speed * 2.15 * slowMul;
          enemy.vy = Math.sin(a) * enemy.speed * 2.15 * slowMul;
        } else if (cyc < 1.05) {
          // Brake: flare plates and decelerate
          enemy._darterPhase = 'brake';
          enemy.vx *= Math.exp(-dt * 8);
          enemy.vy *= Math.exp(-dt * 8);
        } else {
          // Recover: weave back toward player
          enemy._darterPhase = 'recover';
          const perpendicular = Math.sin(enemy.wobble * 2.2) * 0.85;
          enemy.vx = ((dx / distance) - (dy / distance) * perpendicular) * enemy.speed * 0.9 * slowMul;
          enemy.vy = ((dy / distance) + (dx / distance) * perpendicular) * enemy.speed * 0.9 * slowMul;
        }
      } else {
        enemy._darterCycle = 0;
        enemy._darterPhase = 'idle';
        const perpendicular = Math.sin(enemy.wobble * 2.2) * 0.9;
        enemy.vx = ((dx / distance) - (dy / distance) * perpendicular) * enemy.speed * slowMul;
        enemy.vy = ((dy / distance) + (dx / distance) * perpendicular) * enemy.speed * slowMul;
      }
    } else if (enemy.kind === 'weaver') {
      const orbit = enemy.wobble * 0.55;
      steer(enemy, player.x + Math.cos(orbit) * 130, player.y + Math.sin(orbit) * 130, dt, slowMul);
    } else if (enemy.kind === 'spitter') {
      const distance = distToPlayer;
      const moveMul = slowMul * ((enemy._windup || 0) > 0 ? ENEMY_WINDUP_SPEED_MUL : 1);
      if (distance > 300) steer(enemy, player.x, player.y, dt, moveMul);
      else if (distance < 210) steer(enemy, enemy.x * 2 - player.x, enemy.y * 2 - player.y, dt, 0.7 * moveMul);
      else { enemy.vx *= 0.9; enemy.vy *= 0.9; }
      if ((enemy._windup || 0) > 0) {
        enemy._windup -= dt;
        const maxW = enemy._windupMax || ENEMY_WINDUP_DURATION;
        enemy._windupProgress = Math.max(0, Math.min(1, 1 - enemy._windup / maxW));
        if (enemy._windup <= 0) {
          enemy._windup = 0;
          enemy._windupProgress = 0;
          enemy.fireTimer = rng.range(1.7, 2.6);
          const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
          world.enemyBullets.push({
            x: enemy.x, y: enemy.y,
            vx: Math.cos(angle) * 215, vy: Math.sin(angle) * 215,
            radius: 6, damage: 9, life: 3.4, source: '毒囊兽 毒弹', owner: enemy,
          });
        }
      } else {
        enemy.fireTimer -= dt;
        if (enemy.fireTimer <= 0 && distance < 430) {
          enemy._windup = ENEMY_WINDUP_DURATION;
          enemy._windupMax = ENEMY_WINDUP_DURATION;
          enemy._windupProgress = 0;
        }
      }
    } else if (enemy.kind === 'brute') {
      steer(enemy, player.x, player.y, dt, slowMul);
    } else if (enemy.kind === 'rooter') {
      const distance = distToPlayer;
      const moveMul = slowMul * ((enemy._windup || 0) > 0 ? ENEMY_WINDUP_SPEED_MUL : 1);
      if (distance > 270) {
        enemy._rooted = false;
        steer(enemy, player.x, player.y, dt, moveMul);
      } else {
        // Anchors in place and spawns path-blocking root snares + thorn volleys.
        enemy._rooted = true;
        enemy.vx *= 0.75; enemy.vy *= 0.75;
        enemy._rootTimer = (enemy._rootTimer ?? 1.4) - dt;
        if (enemy._rootTimer <= 0) {
          enemy._rootTimer = 3.6;
          const hazards = (world.hazards ??= []);
          const owned = hazards.filter((h) => h.kind === 'root-snare' && h.owner === enemy && h.phase !== 'fade');
          if (owned.length < 2) {
            const ang = Math.atan2(player.y - enemy.y, player.x - enemy.x) + rng.range(-0.45, 0.45);
            const dist = Math.min(Math.max(70, distance * 0.65), 170);
            const pt = clampPos(world, enemy.x + Math.cos(ang) * dist, enemy.y + Math.sin(ang) * dist, 56);
            hazards.push({
              kind: 'root-snare',
              owner: enemy,
              x: pt.x, y: pt.y,
              r: 48,
              damage: 8,
              timer: 0.55,
              maxTimer: 0.55,
              activeDuration: 4.5,
              hitCd: 0,
              phase: 'telegraph',
            });
          }
        }
      }
      if ((enemy._windup || 0) > 0) {
        enemy._windup -= dt;
        const maxW = enemy._windupMax || ENEMY_WINDUP_DURATION;
        enemy._windupProgress = Math.max(0, Math.min(1, 1 - enemy._windup / maxW));
        if (enemy._windup <= 0) {
          enemy._windup = 0;
          enemy._windupProgress = 0;
          enemy.fireTimer = 2.8;
          for (let i = -1; i <= 1; i++) {
            const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x) + i * 0.22;
            world.enemyBullets.push({
              x: enemy.x, y: enemy.y, vx: Math.cos(angle) * 185, vy: Math.sin(angle) * 185,
              radius: 6, damage: 9, life: 3.6, source: '扎根者 荆棘弹', owner: enemy,
            });
          }
        }
      } else if (distance <= 270) {
        enemy.fireTimer -= dt;
        if (enemy.fireTimer <= 0) {
          enemy._windup = ENEMY_WINDUP_DURATION;
          enemy._windupMax = ENEMY_WINDUP_DURATION;
          enemy._windupProgress = 0;
        }
      }
    } else if (enemy.kind === 'prism') {
      const orbit = enemy.wobble * 0.4;
      const moveMul = slowMul * ((enemy._windup || 0) > 0 ? ENEMY_WINDUP_SPEED_MUL : 1);
      steer(enemy, player.x + Math.cos(orbit) * 240, player.y + Math.sin(orbit) * 240, dt, moveMul);
      // Slowly tracks player with its reflective crystal facet (player can flank or use laser).
      const targetFace = Math.atan2(player.y - enemy.y, player.x - enemy.x);
      if (enemy._faceAngle === undefined) enemy._faceAngle = targetFace;
      else {
        const diff = angleDiff(targetFace, enemy._faceAngle);
        const step = Math.sign(diff) * Math.min(Math.abs(diff), 1.4 * dt);
        enemy._faceAngle += step;
      }
      if ((enemy._windup || 0) > 0) {
        enemy._windup -= dt;
        const maxW = enemy._windupMax || ENEMY_WINDUP_DURATION;
        enemy._windupProgress = Math.max(0, Math.min(1, 1 - enemy._windup / maxW));
        if (enemy._windup <= 0) {
          enemy._windup = 0;
          enemy._windupProgress = 0;
          enemy.fireTimer = 3.2;
          const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
          for (let i = 0; i < 5; i++) {
            const a = angle + (i - 2) * 0.16;
            world.enemyBullets.push({
              x: enemy.x, y: enemy.y, vx: Math.cos(a) * 240, vy: Math.sin(a) * 240,
              radius: 5, damage: 8, life: 3, source: '棱镜体 折射弹', owner: enemy,
            });
          }
        }
      } else {
        enemy.fireTimer -= dt;
        if (enemy.fireTimer <= 0) {
          enemy._windup = ENEMY_WINDUP_DURATION;
          enemy._windupMax = ENEMY_WINDUP_DURATION;
          enemy._windupProgress = 0;
        }
      }
    } else if (enemy.kind === 'siphon') {
      steer(enemy, player.x, player.y, dt, (1 + Math.sin(enemy.wobble * 3) * 0.25) * slowMul);
      // Latch & leech HP when close; player dashing breaks the tether.
      const leechRange = enemy.radius + player.radius + 54;
      if (!player.dead && player.dashTime <= 0 && distToPlayer <= leechRange) {
        enemy._leeching = true;
        enemy._leechTimer = (enemy._leechTimer || 0) + dt;
        if (enemy._leechTimer >= 0.45) {
          enemy._leechTimer = 0;
          const hurtOk = damagePlayer(player, 4, world, Math.atan2(enemy.y - player.y, enemy.x - player.x), '吸血体 吸取');
          if (hurtOk) {
            const heal = 6;
            enemy.hp = Math.min(enemy.maxHp, enemy.hp + heal);
            world.addFloater?.(enemy.x, enemy.y - enemy.radius - 10, `+${Math.round(heal)}`, '#f472b6');
          }
        }
      } else {
        enemy._leechTimer = 0;
      }
    } else if (enemy.kind === 'splitter') {
      steer(enemy, player.x, player.y, dt, slowMul);
    } else if (enemy.kind === 'shieldbearer') {
      // Stays between player and allies, projecting a live shield link to nearby companions.
      steer(enemy, player.x, player.y, dt, 0.85 * slowMul);
      for (const ally of world.enemies) {
        if (ally !== enemy && ally.hp > 0 && Math.hypot(ally.x - enemy.x, ally.y - enemy.y) < 135) {
          ally.shieldedBy = enemy;
        }
      }
    } else if (enemy.kind === 'healer') {
      let wounded = null, worst = 0.85;
      for (const ally of world.enemies) {
        if (ally !== enemy && !ally.isBoss && ally.hp > 0 && ally.hp / ally.maxHp < worst) {
          worst = ally.hp / ally.maxHp;
          wounded = ally;
        }
      }
      if (wounded) {
        const d = Math.hypot(wounded.x - enemy.x, wounded.y - enemy.y);
        if (d > 110) steer(enemy, wounded.x, wounded.y, dt, slowMul);
        else {
          enemy.vx *= 0.85; enemy.vy *= 0.85;
          wounded.hp = Math.min(wounded.maxHp, wounded.hp + 9 * dt);
          enemy._healingTarget = wounded;
        }
      } else steer(enemy, enemy.x * 2 - player.x, enemy.y * 2 - player.y, dt, 0.8 * slowMul);
    } else if (enemy.kind === 'sniper') {
      const distance = distToPlayer;
      if (distance < 380) steer(enemy, enemy.x * 2 - player.x, enemy.y * 2 - player.y, dt, slowMul);
      else if (distance > 520) steer(enemy, player.x, player.y, dt, slowMul);
      else { enemy.vx *= 0.85; enemy.vy *= 0.85; }
      if (distance < 660) enemy.fireTimer -= dt; else enemy.fireTimer = Math.max(enemy.fireTimer, 0.95);
      // 0.95s red laser telegraph before firing (freezes final aim in last 0.28s for fair sideways dodge).
      if (distance < 660 && enemy.fireTimer <= 0.95) {
        enemy._sniperCharging = true;
        enemy._sniperProgress = Math.max(0, Math.min(1, 1 - enemy.fireTimer / 0.95));
        if (enemy.fireTimer > 0.28 || enemy._sniperAngle === undefined) {
          const lead = 0.35;
          enemy._sniperAngle = Math.atan2(player.y + player.vy * lead - enemy.y, player.x + player.vx * lead - enemy.x);
        }
      } else {
        enemy._sniperCharging = false;
        enemy._sniperProgress = 0;
      }
      if (enemy.fireTimer <= 0 && distance < 660) {
        enemy.fireTimer = 3.4;
        const angle = enemy._sniperAngle ?? Math.atan2(player.y - enemy.y, player.x - enemy.x);
        enemy._sniperCharging = false;
        enemy._sniperProgress = 0;
        world.enemyBullets.push({
          x: enemy.x, y: enemy.y, vx: Math.cos(angle) * 430, vy: Math.sin(angle) * 430,
          radius: 5, damage: 14, life: 2.2, source: '狙击体 狙击弹', owner: enemy,
        });
      }
    }
    // Separation: avoid stacking into one blob.
    for (const other of world.enemies) {
      if (other === enemy) continue;
      const dx = enemy.x - other.x, dy = enemy.y - other.y;
      const min = enemy.radius + other.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0 && d2 < min * min) {
        const d = Math.sqrt(d2);
        enemy.x += (dx / d) * (min - d) * 0.3; enemy.y += (dy / d) * (min - d) * 0.3;
      }
    }
    enemy.x += (enemy.vx + enemy.knockX) * dt;
    enemy.y += (enemy.vy + enemy.knockY) * dt;
    enemy.knockX *= Math.max(0, 1 - 9 * dt);
    enemy.knockY *= Math.max(0, 1 - 9 * dt);
    enemy.x = Math.max(enemy.radius, Math.min(world.arenaW - enemy.radius, enemy.x));
    enemy.y = Math.max(enemy.radius, Math.min(world.arenaH - enemy.radius, enemy.y));
  }
}

function enterBossAction(boss, action, duration, data = null) {
  boss.action = action;
  boss.actionTimer = duration;
  boss.actionMax = duration;
  boss.actionData = data;
}

function finishBossAction(boss, globalCd = 1.0) {
  boss.action = 'idle';
  boss.actionTimer = 0;
  boss.actionMax = 0;
  boss.actionData = null;
  boss.telegraph = 0;
  boss.charging = 0;
  boss.globalCd = Math.max(boss.globalCd, globalCd);
}

function spawnLavaPool(world, x, y, r = 56, warn = 0.85, duration = 5.5) {
  const hazards = (world.hazards ??= []);
  const activeLava = hazards.filter((h) => h.kind === 'lava-pool');
  if (activeLava.length >= 6) return;
  const pos = clampPos(world, x, y, r + 18);
  for (const h of activeLava) {
    if (Math.hypot(h.x - pos.x, h.y - pos.y) < r * 1.15) return;
  }
  hazards.push({
    kind: 'lava-pool',
    owner: 'boss',
    x: pos.x,
    y: pos.y,
    r,
    timer: warn,
    maxTimer: warn,
    activeDuration: duration,
    phase: 'telegraph',
    damage: 10,
  });
}

function updateVoidEye(world, boss, dt) {
  const player = world.player;
  const phase = boss.phase;
  const angToPlayer = Math.atan2(player.y - boss.y, player.x - boss.x);

  // Check early shield break -> immediately expose core!
  if (boss.action === 'shield' && boss.shieldHp <= 0) {
    boss.damageMult = 1.65;
    world.addFloater?.(boss.x, boss.y - boss.radius - 16, 'CORE EXPOSED!', '#67e8f9');
    world.particles?.burst(boss.x, boss.y, { count: 28, color: 'boss', speed: 240, size: 15 });
    sound.explode();
    enterBossAction(boss, 'exposed', 3.0, { exposed: true });
    return;
  }

  if (boss.action === 'pupil-lock') {
    const data = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    // Track player during early lock, freeze aim in final 0.25s so dodge is fair.
    if (boss.actionTimer > 0.25) {
      const diff = angleDiff(angToPlayer, data.angle);
      data.angle += Math.max(-2.4 * dt, Math.min(2.4 * dt, diff));
    } else {
      data.locked = true;
    }
    boss.fireTimer = Math.max(0.05, boss.actionTimer);
    if (boss.actionTimer <= 0) {
      const count = phase === 1 ? 7 : 9;
      const spread = phase === 1 ? 0.96 : 1.16;
      const speed = phase === 1 ? 265 : 290;
      for (let i = 0; i < count; i++) {
        const a = data.angle + ((i / (count - 1)) - 0.5) * spread;
        fireBossBolt(world, boss.x, boss.y, a, speed, 7, 11, 3.8);
      }
      // Fast center eye-lance along locked line.
      fireBossBolt(world, boss.x, boss.y, data.angle, phase === 1 ? 355 : 395, 8, 13, 3.2);
      sound.arc();
      if (phase >= 2 && !data.secondVolley) {
        data.secondVolley = true;
        boss.actionTimer = 0.32;
        boss.actionMax = 0.32;
        return;
      }
      boss.cd1 = phase === 1 ? 3.8 : 3.0;
      finishBossAction(boss, phase === 1 ? 1.05 : 0.85);
    }
    return;
  }

  if (boss.action === 'tentacle-sweep-warn') {
    boss.actionTimer -= dt;
    boss.vx *= 0.82;
    boss.vy *= 0.82;
    if (boss.actionTimer <= 0) {
      const d = boss.actionData;
      enterBossAction(boss, 'tentacle-sweep', 0.45, {
        ...d,
        boltsFired: 0,
      });
      sound.bossRoar();
    }
    return;
  }

  if (boss.action === 'tentacle-sweep') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx = 0;
    boss.vy = 0;
    const u = Math.max(0, Math.min(1, 1 - boss.actionTimer / (boss.actionMax || 0.45)));
    d.curAngle = d.startAngle + (d.endAngle - d.startAngle) * u;
    const dist = Math.hypot(player.x - boss.x, player.y - boss.y);
    if (dist < d.radius + player.radius && dist > boss.radius * 0.45) {
      const aPlayer = Math.atan2(player.y - boss.y, player.x - boss.x);
      if (Math.abs(angleDiff(aPlayer, d.curAngle)) < 0.2) {
        damagePlayer(player, 18, world, d.curAngle + Math.PI, `${boss.bossName || 'BOSS'} 触须横扫`);
      }
    }
    const targetBolts = phase === 1 ? 4 : 6;
    const want = Math.floor(u * targetBolts);
    while (d.boltsFired < want) {
      d.boltsFired += 1;
      fireBossBolt(world, boss.x + Math.cos(d.curAngle) * boss.radius, boss.y + Math.sin(d.curAngle) * boss.radius,
        d.curAngle, 210, 6, 10, 3.0);
    }
    if (boss.actionTimer <= 0) {
      boss.sweepDir *= -1;
      boss.cd2 = phase === 1 ? 5.6 : 4.4;
      finishBossAction(boss, phase === 1 ? 1.1 : 0.9);
    }
    return;
  }

  if (boss.action === 'shield') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.damageMult = 0.25;
    boss.vx *= 0.9;
    boss.vy *= 0.9;
    d.pulseTimer -= dt;
    if (d.pulseTimer <= 0) {
      d.pulseTimer = phase === 1 ? 1.15 : 0.95;
      const count = phase === 1 ? 6 : 8;
      d.spin = (d.spin || 0) + 0.35;
      for (let i = 0; i < count; i++) {
        fireBossBolt(world, boss.x, boss.y, d.spin + (i / count) * Math.PI * 2, 165, 6, 10, 4.0);
      }
      sound.arc();
    }
    if (boss.actionTimer <= 0) {
      boss.shieldHp = 0;
      boss.damageMult = 1.65;
      world.addFloater?.(boss.x, boss.y - boss.radius - 16, 'CORE EXPOSED!', '#67e8f9');
      enterBossAction(boss, 'exposed', 3.0, { exposed: true });
    }
    return;
  }

  if (boss.action === 'exposed') {
    boss.actionTimer -= dt;
    boss.damageMult = 1.65;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      boss.damageMult = 1;
      boss.cd3 = phase === 1 ? 12.5 : 10.5;
      finishBossAction(boss, 0.95);
    }
    return;
  }

  // Idle movement: maintain mid-range orbital pressure.
  boss.damageMult = 1;
  const dist = Math.hypot(player.x - boss.x, player.y - boss.y);
  const orbit = boss.wobble * 0.32;
  const targetX = player.x + Math.cos(orbit) * 260;
  const targetY = player.y + Math.sin(orbit) * 200;
  const clamped = clampPos(world, targetX, targetY, boss.radius + 50);
  steer(boss, clamped.x, clamped.y, dt, phase === 2 ? 1.2 : 1.0);

  boss.globalCd = Math.max(0, boss.globalCd - dt);
  boss.cd1 -= dt;
  boss.cd2 -= dt;
  boss.cd3 -= dt;
  if (boss.globalCd > 0) return;

  if (boss.cd3 <= 0) {
    boss.shieldHp = Math.round(boss.maxHp * (phase === 1 ? 0.12 : 0.15));
    boss.damageMult = 0.25;
    enterBossAction(boss, 'shield', 3.2, { pulseTimer: 0.75, spin: rng.angle() });
    world.addFloater?.(boss.x, boss.y - boss.radius - 16, 'SHIELD UP', '#c4b5fd');
    sound.bossRoar();
  } else if (boss.cd2 <= 0 && dist < 340) {
    const halfSpan = 1.1;
    const startAngle = angToPlayer - boss.sweepDir * halfSpan;
    const endAngle = angToPlayer + boss.sweepDir * halfSpan;
    enterBossAction(boss, 'tentacle-sweep-warn', phase === 1 ? 0.8 : 0.68, {
      startAngle, endAngle, dir: boss.sweepDir,
      radius: phase === 1 ? 235 : 270,
      curAngle: startAngle,
    });
  } else if (boss.cd1 <= 0) {
    enterBossAction(boss, 'pupil-lock', phase === 1 ? 0.78 : 0.64, {
      angle: angToPlayer, locked: false, secondVolley: false,
    });
  }
}

function updateMagmaBeast(world, boss, dt) {
  const player = world.player;
  const phase = boss.phase;
  const angToPlayer = Math.atan2(player.y - boss.y, player.x - boss.x);

  if (boss.action === 'overheat') {
    boss.actionTimer -= dt;
    boss.damageMult = 1.7;
    boss.vx *= 0.82;
    boss.vy *= 0.82;
    if (boss.actionTimer <= 0) {
      boss.heat = 0;
      boss.damageMult = 0.90; // idle armor (W8 eff HP ~4856)
      finishBossAction(boss, 1.0);
    }
    return;
  }

  if (boss.action === 'charge-telegraph') {
    boss.actionTimer -= dt;
    boss.telegraph = Math.max(0, boss.actionTimer);
    boss.damageMult = 0.7;
    boss.vx = 0;
    boss.vy = 0;
    if (boss.actionTimer <= 0) {
      const d = boss.actionData;
      boss.chargeAngle = d.angle;
      const chargeSpeed = boss.speed * (phase === 1 ? 5.0 : 5.6);
      boss.vx = Math.cos(d.angle) * chargeSpeed;
      boss.vy = Math.sin(d.angle) * chargeSpeed;
      boss.charging = 0.72;
      world.shake = Math.min(14, world.shake + 6);
      sound.bossRoar();
      enterBossAction(boss, 'charge', 0.72, { ...d, trailTick: 0.24 });
    }
    return;
  }

  if (boss.action === 'charge') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.charging = Math.max(0, boss.actionTimer);
    boss.damageMult = 0.7;
    d.trailTick -= dt;
    if (d.trailTick <= 0) {
      d.trailTick = 0.34;
      spawnLavaPool(world, boss.x, boss.y, 48, 0.85, 5.2);
    }
    d.chargeAge = (d.chargeAge || 0) + dt;
    // Grace period: a follow-up charge starting pinned to the wall must not
    // self-abort on frame 1 (double explosion, no charge).
    const hitWall = d.chargeAge > 0.15 && (boss.x <= boss.radius + 4 || boss.x >= world.arenaW - boss.radius - 4
      || boss.y <= boss.radius + 4 || boss.y >= world.arenaH - boss.radius - 4);
    if (boss.actionTimer <= 0 || hitWall) {
      boss.vx = 0;
      boss.vy = 0;
      boss.charging = 0;
      boss.heat += 45;
      if (hitWall) {
        // Step off the wall so the next charge starts with room to run.
        boss.x = Math.max(boss.radius + 28, Math.min(world.arenaW - boss.radius - 28, boss.x));
        boss.y = Math.max(boss.radius + 28, Math.min(world.arenaH - boss.radius - 28, boss.y));
        world.shake = Math.min(14, world.shake + 7);
        const burst = phase === 1 ? 6 : 8;
        for (let i = 0; i < burst; i++) {
          fireBossBolt(world, boss.x, boss.y, (i / burst) * Math.PI * 2, 185, 7, 11, 3.4);
        }
        sound.explode();
      }
      if (phase >= 2 && d.chargesLeft > 0) {
        enterBossAction(boss, 'charge-telegraph', 0.52, {
          angle: angToPlayer, chargesLeft: d.chargesLeft - 1,
        });
        boss.chargeAngle = angToPlayer;
        boss.telegraph = 0.52;
        return;
      }
      boss.cd1 = phase === 1 ? 5.2 : 4.4;
      if (boss.heat >= 100) {
        boss.damageMult = 1.7;
        world.addFloater?.(boss.x, boss.y - boss.radius - 16, 'OVERHEAT!', '#fcd34d');
        enterBossAction(boss, 'overheat', phase === 1 ? 3.2 : 2.8, { overheat: true });
      } else {
        boss.damageMult = 0.90; // idle armor (W8 eff HP ~4856)
        finishBossAction(boss, phase === 1 ? 1.15 : 0.95);
      }
    }
    return;
  }

  if (boss.action === 'lava-lob') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      for (const spot of d.spots) {
        spawnLavaPool(world, spot.x, spot.y, 56, 0.85, 5.8);
      }
      const shots = phase === 1 ? 8 : 12;
      const offset = rng.angle();
      for (let i = 0; i < shots; i++) {
        fireBossBolt(world, boss.x, boss.y, offset + (i / shots) * Math.PI * 2, 165, 7, 11, 3.8);
      }
      sound.arc();
      boss.heat += 40;
      boss.cd2 = phase === 1 ? 6.0 : 5.0;
      if (boss.heat >= 100) {
        boss.damageMult = 1.7;
        world.addFloater?.(boss.x, boss.y - boss.radius - 16, 'OVERHEAT!', '#fcd34d');
        enterBossAction(boss, 'overheat', phase === 1 ? 3.2 : 2.8, { overheat: true });
      } else {
        finishBossAction(boss, phase === 1 ? 1.1 : 0.9);
      }
    }
    return;
  }

  // Idle armored march toward player.
  boss.damageMult = 0.90; // idle armor (W8 eff HP ~4856)
  steer(boss, player.x, player.y, dt, phase === 2 ? 1.2 : 1.0);
  boss.globalCd = Math.max(0, boss.globalCd - dt);
  boss.cd1 -= dt;
  boss.cd2 -= dt;
  if (boss.globalCd > 0) return;

  if (boss.cd1 <= 0) {
    boss.chargeAngle = angToPlayer;
    boss.telegraph = phase === 1 ? 0.72 : 0.62;
    enterBossAction(boss, 'charge-telegraph', boss.telegraph, {
      angle: angToPlayer,
      chargesLeft: phase >= 2 ? 1 : 0,
    });
  } else if (boss.cd2 <= 0) {
    const count = phase === 1 ? 3 : 4;
    const spots = [];
    const lead = clampPos(world, player.x + player.vx * 0.35, player.y + player.vy * 0.35, 85);
    spots.push(lead);
    for (let i = 1; i < count; i++) {
      const a = angToPlayer + (i / count) * Math.PI * 2 + rng.range(-0.25, 0.25);
      const dist = rng.range(130, 230);
      spots.push(clampPos(world, player.x + Math.cos(a) * dist, player.y + Math.sin(a) * dist, 85));
    }
    enterBossAction(boss, 'lava-lob', 0.65, { spots });
  }
}

function updateAbyssMother(world, boss, dt) {
  const player = world.player;
  const phase = boss.phase;
  const addCap = phase === 1 ? 5 : 6;

  if (boss.action === 'summon') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      let live = countBossAdds(world);
      boss.summonCount = (boss.summonCount || 0) + 1;
      // Phase 2: every 3rd summon leads with a spitter (ranged pressure
      // mixed into the melee brood, and a new resonance species on field).
      const spitterLead = phase >= 2 && boss.summonCount % 3 === 0;
      let slot = 0;
      for (const pt of d.points) {
        if (live >= addCap || world.enemies.length >= 26) break;
        const kind = spitterLead && slot === 0 ? 'spitter'
          : phase >= 2 && live % 3 === 2 ? 'darter' : 'drifter';
        slot += 1;
        const child = spawnEnemy(world, kind, pt.x, pt.y, 1 + (world.wave || 1) * 0.05);
        child.summonedByBoss = true;
        live += 1;
      }
      sound.arc();
      boss.cd1 = phase === 1 ? 7.2 : 6.2;
      finishBossAction(boss, phase === 1 ? 1.15 : 0.95);
    }
    return;
  }

  if (boss.action === 'push-wave') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      const hazards = (world.hazards ??= []);
      hazards.push({
        kind: 'abyss-wave',
        owner: 'boss',
        x: boss.x,
        y: boss.y,
        r: boss.radius + 10,
        startR: boss.radius + 10,
        endR: phase === 1 ? 360 : 420,
        timer: 1.1,
        maxTimer: 1.1,
        phase: 'active',
        force: phase === 1 ? 260 : 300,
      });
      const count = phase === 1 ? 8 : 10;
      const offset = rng.angle();
      for (let i = 0; i < count; i++) {
        fireBossBolt(world, boss.x, boss.y, offset + (i / count) * Math.PI * 2, 160, 7, 11, 4.0);
      }
      sound.bossRoar();
      if (phase >= 2 && d.wavesLeft > 0) {
        d.wavesLeft -= 1;
        boss.actionTimer = 0.55;
        boss.actionMax = 0.55;
        return;
      }
      boss.cd2 = phase === 1 ? 5.8 : 4.8;
      finishBossAction(boss, phase === 1 ? 1.1 : 0.9);
    }
    return;
  }

  if (boss.action === 'tentacle-ring-warn') {
    boss.actionTimer -= dt;
    boss.vx *= 0.88;
    boss.vy *= 0.88;
    if (boss.actionTimer <= 0) {
      const d = boss.actionData;
      enterBossAction(boss, 'tentacle-ring', 1.25, { ...d });
      sound.arc();
    }
    return;
  }

  if (boss.action === 'tentacle-ring') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx *= 0.9;
    boss.vy *= 0.9;
    const u = Math.max(0, Math.min(1, 1 - boss.actionTimer / (boss.actionMax || 1.25)));
    d.r = d.startR + (d.endR - d.startR) * u;
    const dist = Math.hypot(player.x - d.cx, player.y - d.cy);
    if (Math.abs(dist - d.r) < 16) {
      const aPlayer = Math.atan2(player.y - d.cy, player.x - d.cx);
      if (Math.abs(angleDiff(aPlayer, d.gapAngle)) > d.gapHalf) {
        damagePlayer(player, 16, world, aPlayer, `${boss.bossName || 'BOSS'} 触须环`);
      }
    }
    if (boss.actionTimer <= 0) {
      boss.cd3 = phase === 1 ? 6.8 : 5.6;
      boss.damageMult = 1.35;
      enterBossAction(boss, 'recover', 1.1, { recover: true });
    }
    return;
  }

  if (boss.action === 'recover') {
    boss.actionTimer -= dt;
    boss.damageMult = 1.35;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      boss.damageMult = 1;
      finishBossAction(boss, 0.85);
    }
    return;
  }

  boss.damageMult = 1;
  const cx = world.arenaW / 2 + Math.cos(boss.wobble * 0.28) * 180;
  const cy = world.arenaH * 0.34 + Math.sin(boss.wobble * 0.42) * 90;
  steer(boss, cx, cy, dt, phase === 2 ? 1.2 : 1.0);

  boss.globalCd = Math.max(0, boss.globalCd - dt);
  boss.cd1 -= dt;
  boss.cd2 -= dt;
  boss.cd3 -= dt;
  if (boss.globalCd > 0) return;

  if (boss.cd3 <= 0) {
    // Orient safe gap roughly toward arena center so player never gets pushed into a corner.
    const toCenter = Math.atan2(world.arenaH / 2 - player.y, world.arenaW / 2 - player.x);
    const gapAngle = toCenter + rng.range(-0.6, 0.6);
    const center = clampPos(world, player.x, player.y, 90);
    enterBossAction(boss, 'tentacle-ring-warn', phase === 1 ? 0.9 : 0.78, {
      cx: center.x,
      cy: center.y,
      r: 250,
      startR: 250,
      endR: 58,
      gapAngle,
      gapHalf: phase === 1 ? 0.64 : 0.54,
    });
  } else if (boss.cd2 <= 0) {
    enterBossAction(boss, 'push-wave', 0.75, { wavesLeft: phase >= 2 ? 1 : 0 });
  } else if (boss.cd1 <= 0 && countBossAdds(world) < addCap) {
    const need = Math.min(phase === 1 ? 3 : 4, addCap - countBossAdds(world));
    const points = [];
    for (let i = 0; i < need; i++) {
      const a = (i / Math.max(1, need)) * Math.PI * 2 + boss.wobble;
      let pt = clampPos(world, boss.x + Math.cos(a) * 96, boss.y + Math.sin(a) * 96, 40);
      if (Math.hypot(pt.x - player.x, pt.y - player.y) < 95) {
        pt = clampPos(world, boss.x - Math.cos(a) * 96, boss.y - Math.sin(a) * 96, 40);
      }
      points.push(pt);
    }
    enterBossAction(boss, 'summon', 0.7, { points });
  }
}

function updateFinalBloom(world, boss, dt) {
  const player = world.player;
  const phase = boss.phase; // 1, 2, or 3
  const addCap = phase === 1 ? 4 : phase === 2 ? 6 : 7;

  if (boss.action === 'petal-warn') {
    boss.actionTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      const d = boss.actionData;
      enterBossAction(boss, 'petal-barrage', phase === 1 ? 1.8 : phase === 2 ? 2.15 : 2.45, {
        ...d,
        fireTick: 0.02,
      });
    }
    return;
  }

  if (boss.action === 'petal-barrage') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx *= 0.88;
    boss.vy *= 0.88;
    d.spinAngle += d.spinSpeed * dt;
    d.fireTick -= dt;
    if (d.fireTick <= 0) {
      d.fireTick = phase === 1 ? 0.30 : phase === 2 ? 0.27 : 0.24;
      const speed = phase === 1 ? 175 : phase === 2 ? 192 : 208;
      for (let i = 0; i < d.arms; i++) {
        const a = d.spinAngle + (i / d.arms) * Math.PI * 2;
        fireBossBolt(world, boss.x, boss.y, a, speed, 7, 12, 4.4);
      }
      sound.arc();
    }
    if (boss.actionTimer <= 0) {
      boss.cd1 = phase === 1 ? 4.6 : phase === 2 ? 4.0 : 3.4;
      boss.damageMult = 1.3;
      enterBossAction(boss, 'bloom-breath', 0.95, { exposed: true });
    }
    return;
  }

  if (boss.action === 'gravity-warn') {
    boss.actionTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      const d = boss.actionData;
      enterBossAction(boss, 'gravity-pull', 1.25, { ...d });
      sound.bossRoar();
    }
    return;
  }

  if (boss.action === 'gravity-pull') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    const dx = boss.x - player.x;
    const dy = boss.y - player.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist < d.radius && dist > boss.radius + 14) {
      const dashScale = player.dashTime > 0 ? 0.15 : 1;
      const falloff = 0.45 + 0.55 * (1 - dist / d.radius);
      const pull = d.force * falloff * dashScale;
      player.x = Math.max(player.radius, Math.min(world.arenaW - player.radius, player.x + (dx / dist) * pull * dt));
      player.y = Math.max(player.radius, Math.min(world.arenaH - player.radius, player.y + (dy / dist) * pull * dt));
    }
    if (boss.actionTimer <= 0) {
      // Counter-ring of spaced petals after pull pulse.
      const count = phase === 1 ? 10 : phase === 2 ? 12 : 16;
      const offset = rng.angle();
      for (let i = 0; i < count; i++) {
        fireBossBolt(world, boss.x, boss.y, offset + (i / count) * Math.PI * 2, 165, 7, 12, 4.2);
      }
      sound.arc();
      if (phase >= 3 && d.pulsesLeft > 0) {
        d.pulsesLeft -= 1;
        enterBossAction(boss, 'gravity-warn', 0.65, d);
        return;
      }
      boss.cd2 = phase === 1 ? 6.8 : phase === 2 ? 5.8 : 5.0;
      boss.damageMult = 1.35;
      enterBossAction(boss, 'bloom-breath', 1.05, { exposed: true });
    }
    return;
  }

  if (boss.action === 'rift-cast') {
    const d = boss.actionData;
    boss.actionTimer -= dt;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      const hazards = (world.hazards ??= []);
      const existingRifts = hazards.filter((h) => h.kind === 'boss-rift').length;
      const maxRifts = phase >= 3 ? 3 : 2;
      let added = 0;
      for (const pt of d.spots) {
        if (existingRifts + added >= maxRifts) break;
        hazards.push({
          kind: 'boss-rift',
          owner: 'boss',
          x: pt.x,
          y: pt.y,
          r: 44,
          timer: 1.0,
          maxTimer: 1.0,
          activeDuration: 3.6,
          spawnTick: 0.4,
          addCap,
          bossPhase: phase,
          phase: 'telegraph',
        });
        added += 1;
      }
      sound.arc();
      boss.cd3 = phase === 1 ? 9.5 : phase === 2 ? 8.2 : 7.2;
      finishBossAction(boss, phase === 3 ? 0.85 : 1.05);
    }
    return;
  }

  if (boss.action === 'bloom-breath') {
    boss.actionTimer -= dt;
    boss.damageMult = 1.35;
    boss.vx *= 0.85;
    boss.vy *= 0.85;
    if (boss.actionTimer <= 0) {
      boss.damageMult = 1;
      finishBossAction(boss, phase === 3 ? 0.75 : 0.95);
    }
    return;
  }

  // Idle regal drift.
  boss.damageMult = 1;
  const targetX = world.arenaW / 2 + Math.cos(boss.wobble * 0.34) * 210;
  const targetY = world.arenaH * 0.32 + Math.sin(boss.wobble * 0.5) * 110;
  steer(boss, targetX, targetY, dt, phase === 3 ? 1.3 : phase === 2 ? 1.15 : 1.0);

  boss.globalCd = Math.max(0, boss.globalCd - dt);
  boss.cd1 -= dt;
  boss.cd2 -= dt;
  boss.cd3 -= dt;
  if (boss.globalCd > 0) return;

  if (boss.cd3 <= 0 && countBossAdds(world) < addCap) {
    const count = phase >= 3 ? 3 : 2;
    const spots = [];
    for (let i = 0; i < count; i++) {
      const a = boss.wobble + (i / count) * Math.PI * 2;
      let pt = clampPos(world, boss.x + Math.cos(a) * 210, boss.y + Math.sin(a) * 160, 85);
      if (Math.hypot(pt.x - player.x, pt.y - player.y) < 150) {
        pt = clampPos(world, world.arenaW - pt.x, pt.y, 85);
      }
      spots.push(pt);
    }
    enterBossAction(boss, 'rift-cast', 0.65, { spots });
  } else if (boss.cd2 <= 0) {
    enterBossAction(boss, 'gravity-warn', phase === 3 ? 0.75 : 0.88, {
      radius: phase === 1 ? 340 : 400,
      force: phase === 1 ? 205 : phase === 2 ? 228 : 245,
      pulsesLeft: phase >= 3 ? 1 : 0,
    });
  } else if (boss.cd1 <= 0) {
    const dir = boss.sweepDir;
    boss.sweepDir *= -1;
    enterBossAction(boss, 'petal-warn', 0.65, {
      arms: phase === 1 ? 4 : phase === 2 ? 5 : 6,
      spinAngle: rng.angle(),
      spinSpeed: dir * (phase === 1 ? 1.15 : phase === 2 ? 1.35 : 1.55),
    });
  }
}

function updateBoss(world, boss, dt) {
  const hpFraction = Math.max(0, boss.hp / (boss.maxHp || 1));
  const nextPhase = boss.bossKind === 'final-bloom'
    ? (hpFraction > 0.66 ? 1 : hpFraction > 0.33 ? 2 : 3)
    : (hpFraction > 0.5 ? 1 : 2);

  if (nextPhase > (boss.phase || 1)) {
    boss.phase = nextPhase;
    if (typeof sound.bossPhase === 'function') sound.bossPhase(nextPhase, boss.bossKind);
    else sound.bossRoar(boss.bossKind);
    world.shake = Math.min(14, (world.shake || 0) + 6);
    world.addFloater?.(boss.x, boss.y - boss.radius - 24, `PHASE ${nextPhase}!`, '#f0abfc');
    // Reset active high-danger action cleanly on phase shift so transitions feel fair.
    if (boss.action !== 'idle' && boss.action !== 'exposed' && boss.action !== 'overheat') {
      finishBossAction(boss, 0.85);
    }
    if (boss.bossKind === 'void-eye' && nextPhase === 2) boss.cd3 = 0.25;
    grantResonanceToken(world, boss, `boss-token-p${nextPhase}`);
    if (boss.bossKind === 'final-bloom') {
      // Clear tight point-blank enemy bullets on phase transition.
      for (let i = world.enemyBullets.length - 1; i >= 0; i--) {
        const b = world.enemyBullets[i];
        if (Math.hypot(b.x - boss.x, b.y - boss.y) < 160) world.enemyBullets.splice(i, 1);
      }
    }
  }

  // Entrance telegraph: boss announces itself before taking hostile actions.
  if (boss.entranceTimer > 0) {
    boss.entranceTimer = Math.max(0, boss.entranceTimer - dt);
    boss.vx = 0;
    boss.vy = 0;
    return;
  }

  if (boss.bossKind === 'void-eye') updateVoidEye(world, boss, dt);
  else if (boss.bossKind === 'magma-beast') updateMagmaBeast(world, boss, dt);
  else if (boss.bossKind === 'abyss-mother') updateAbyssMother(world, boss, dt);
  else updateFinalBloom(world, boss, dt);
}

function grantResonanceToken(world, boss, kind) {
  if (!world?.resonanceKinds) return;
  world.addFloater?.(boss.x, boss.y - boss.radius - 16, '共鸣令牌!', '#a5f3fc');
  if (addResonanceKind(world, kind) === 'triggered') world.applyResonanceReward?.();
}

export function damageEnemy(world, enemy, amount, angle, knockback = 130) {
  let dealt = 0;
  if (enemy.shieldHp > 0) {
    const prevShield = enemy.shieldHp;
    const absorbed = Math.min(enemy.shieldHp, amount);
    enemy.shieldHp -= absorbed;
    dealt += absorbed;
    amount -= absorbed;
    if (prevShield > 0 && enemy.shieldHp <= 0) sound.shieldBreak?.();
    if (amount <= 0) {
      if (world?.stats) world.stats.damageDealt += dealt;
      enemy.flash = 0.6;
      return false;
    }
  }
  if (enemy.shieldedBy && enemy.shieldedBy.hp > 0 && enemy.shieldedBy !== enemy) amount *= 0.45;
  if (enemy.damageMult !== undefined && enemy.damageMult !== 1) amount *= enemy.damageMult;
  enemy.hp -= amount;
  dealt += amount;
  // Boss at 75% HP grants a resonance token kind (phase changes grant
  // another, see updateBoss), so a boss-wave streak can complete without
  // farming adds to the last second. Distinct kind per grant.
  if (enemy.isBoss && !enemy.resonanceToken75 && enemy.hp > 0
    && enemy.hp <= enemy.maxHp * 0.75) {
    enemy.resonanceToken75 = true;
    grantResonanceToken(world, enemy, 'boss-token-75');
  }
  if (world?.stats) world.stats.damageDealt += dealt;
  enemy.flash = 1;
  enemy.hitAngle = angle;
  sound.hitMaterial?.(enemy.isBoss ? (enemy.bossKind || 'boss') : enemy.kind);
  if (!enemy.isBoss) {
    enemy.knockX += Math.cos(angle) * knockback;
    enemy.knockY += Math.sin(angle) * knockback;
  }
  return enemy.hp <= 0;
}
