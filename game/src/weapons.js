// Four weapons, each levelled separately: the aimed Pulse Blaster, homing
// Nova Missiles, orbiting Wraith Blades and the chaining Arc Coil. Firing,
// bullet flight, bullet trails, directional hit sparks, crit feedback,
// build ability hooks, and Prism enemy bullet reflection live here.

import { rng } from './random.js?v=20270101d';
import { damageEnemy } from './enemies.js?v=20270101d';
import { sound } from './sound-lazy.js?v=20270101d';
import { playerDamageMult, addCoreHeat, onHitEnemy, prismBudDps } from './builds.js?v=20270101d';
import { getSettings } from './settings.js?v=20270101d';

export { prismBudDps };

export const RING_SEED_BASE_BLADES = 3;
export const RING_SEED_BASE_RADIUS = 84;

/** Pure helper: Ring Seed per-hit blade damage (lvl1=25 .. lvl5=45). */
export function ringSeedDamage(level) {
  const lv = Math.max(1, Math.min(5, Math.floor(Number(level) || 1)));
  return 20 + 5 * lv;
}

export const FORMS = {
  pulse: {
    id: 'pulse',
    name: '脉冲炮',
    enName: 'Pulse Cannon',
    weaponId: 'pulse',
    role: '精准连射 · 均衡全能',
    enRole: 'Precision rapid fire · Balanced',
    color: '#fde68a',
    synergySchools: ['core', 'thunder'],
    speedBonus: 0,
  },
  prism: {
    id: 'prism',
    name: '棱镜芽',
    enName: 'Prism Bud',
    weaponId: 'prismbud',
    role: '穿透光束 · 驻足高伤',
    enRole: 'Piercing beam · High stationary DPS',
    color: '#f0abfc',
    synergySchools: ['prism'],
    speedBonus: 0,
  },
  ring: {
    id: 'ring',
    name: '环刃种',
    enName: 'Ring Seed',
    weaponId: 'ringseed',
    role: '自动环刃 · 移速+6% · 击杀护盾',
    enRole: 'Auto blades · +6% speed · Kill shield',
    color: '#7dd3fc',
    synergySchools: ['ring'],
    speedBonus: 0.06,
  },
};

export const FORM_ORDER = ['pulse', 'prism', 'ring'];

export function resolveFormId(formId) {
  return (formId && Object.prototype.hasOwnProperty.call(FORMS, formId)) ? formId : 'pulse';
}

export const WEAPONS = {
  pulse: { name: 'Pulse Blaster', color: '#fde68a', maxLevel: 5, formOnly: 'pulse' },
  prismbud: { name: '棱镜芽', color: '#f0abfc', maxLevel: 5, formOnly: 'prism' },
  ringseed: { name: '环刃种', color: '#7dd3fc', maxLevel: 5, formOnly: 'ring' },
  nova: { name: 'Nova Missiles', color: '#f0abfc', maxLevel: 5 },
  blades: { name: 'Wraith Blades', color: '#7dd3fc', maxLevel: 5 },
  arc: { name: 'Arc Coil', color: '#a5b4fc', maxLevel: 5 },
};

// Aim-assist A/B telemetry helpers (pure, zero gameplay side effects).
export function createAimStats() {
  return { on: { shots: 0, hits: 0 }, off: { shots: 0, hits: 0 } };
}

export function recordAimShot(aimStats, aimAssistOn, count = 1) {
  if (!aimStats || !Number.isFinite(count) || count <= 0) return aimStats;
  const bucket = aimAssistOn ? aimStats.on : aimStats.off;
  if (bucket) bucket.shots += count;
  return aimStats;
}

export function recordAimHit(aimStats, aimAssistOn, count = 1) {
  if (!aimStats || !Number.isFinite(count) || count <= 0) return aimStats;
  const bucket = aimAssistOn ? aimStats.on : aimStats.off;
  if (bucket) bucket.hits += count;
  return aimStats;
}

export function summarizeAimStats(aimStats) {
  const bucket = (b) => {
    const shots = b?.shots || 0;
    const hits = b?.hits || 0;
    return { shots, hits, hitRate: shots > 0 ? hits / shots : 0 };
  };
  return { on: bucket(aimStats?.on), off: bucket(aimStats?.off) };
}

// Pulse Cannon multishot same-target falloff within a single volley:
// 1st bullet hitting a given enemy deals 100%, 2nd deals 60%, 3rd+ deals 40%.
export const PULSE_VOLLEY_FALLOFF = Object.freeze([1.0, 0.6, 0.4]);
const MAX_TRACKED_PULSE_VOLLEYS = 32;

// Pure helper: damage multiplier for a pulse bullet given how many prior hits
// from the same volley have already landed on this enemy (0 -> 1.0, 1 -> 0.6, >=2 -> 0.4).
export function pulseVolleyFalloffMul(priorHits) {
  if (!Number.isFinite(priorHits) || priorHits <= 0) return PULSE_VOLLEY_FALLOFF[0];
  const idx = Math.floor(priorHits);
  return idx < PULSE_VOLLEY_FALLOFF.length
    ? PULSE_VOLLEY_FALLOFF[idx]
    : PULSE_VOLLEY_FALLOFF[PULSE_VOLLEY_FALLOFF.length - 1];
}

function consumePulseVolleyFalloff(enemy, bullet) {
  if (bullet.volleyId == null || bullet.weapon === 'nova' || bullet.sprite === 'shardBig') {
    return 1;
  }
  let hits = enemy._pulseVolleyHits;
  if (!hits) {
    hits = new Map();
    enemy._pulseVolleyHits = hits;
  }
  const priorHits = hits.get(bullet.volleyId) || 0;
  hits.set(bullet.volleyId, priorHits + 1);
  if (hits.size > MAX_TRACKED_PULSE_VOLLEYS) {
    const oldest = hits.keys().next().value;
    hits.delete(oldest);
  }
  return pulseVolleyFalloffMul(priorHits);
}

// Combat-feel tuning constants (frame-rate independent).
export const COMBAT_FEEL = {
  shakeCap: 14,
  shakePulseShot: 0.5,
  shakePulseShotCap: 1.8,
  shakeNovaLaunch: 1.1,
  shakeNovaLaunchCap: 3.4,
  shakeHit: 1.5,
  shakeHitCap: 4.8,
  shakeCrit: 3.6,
  shakeCritCap: 9.5,
  shakeKill: 3.0,
  shakeKillCap: 8.2,
  shakeBruteKill: 6.5,
  shakeBossKill: 12.0,
  recoilKickPulse: 4.5,
  recoilKickPulsePerLevel: 0.3,
  recoilKickNova: 3.8,
  recoilKickHit: 1.4,
  recoilKickCrit: 3.0,
  recoilKickCap: 6.0,
  recoilKickDecay: 9.5,
  hitStopKill: 0.030,        // 30ms thump on normal kill (cooldown-gated)
  hitStopCritKill: 0.040,    // 40ms on crit kill (cooldown-gated)
  hitStopKillCooldown: 0.22, // min gap between normal/crit kill micro-stops to prevent stutter
  hitStopBrute: 0.038,       // 38ms (within 30-50ms target)
  hitStopBoss: 0.048,        // 48ms (within 30-50ms target)
  hitStopElite: 0.028,       // elite kill micro-stop
  muzzleFlashDuration: 0.12,
  pulseSpeed: 720,
  pulseRadius: 6,
  pulseLife: 0.88,           // keeps max range (~634px) aligned with old 640*0.95 (~608px)
  pulseKnockback: 170,
  pulseTrailMax: 13,
  novaTrailMax: 15,
  trailSampleStep: 0.01,
};

function addShake(world, amount, softCap = COMBAT_FEEL.shakeCap) {
  const cap = Math.min(COMBAT_FEEL.shakeCap, softCap);
  if ((world.shake || 0) < cap) {
    world.shake = Math.min(cap, (world.shake || 0) + amount);
  }
}

export function addScreenKick(world, dx, dy, maxMag = COMBAT_FEEL.recoilKickCap) {
  const nx = (world.recoilCamX || 0) + dx;
  const ny = (world.recoilCamY || 0) + dy;
  const mag = Math.hypot(nx, ny);
  if (mag > maxMag && mag > 0) {
    const s = maxMag / mag;
    world.recoilCamX = nx * s;
    world.recoilCamY = ny * s;
  } else {
    world.recoilCamX = nx;
    world.recoilCamY = ny;
  }
}

function addCombatFloater(world, x, y, amount, color, crit) {
  const text = crit ? `${Math.round(amount)}!` : `${Math.round(amount)}`;
  world.addFloater(x, y, text, color);
  const f = world.floaters?.[world.floaters.length - 1];
  if (f) {
    f.maxLife = 0.8;
    f.crit = Boolean(crit);
    f.scale = crit ? 1.55 : 1.0;
    if (crit) {
      f.vx = rng.range(-18, 18);
    }
  }
}

function emitHitFeedback(world, x, y, angle, enemy, crit, color, accent = '#7dd3fc') {
  const kickMag = crit ? COMBAT_FEEL.recoilKickCrit : COMBAT_FEEL.recoilKickHit;
  addScreenKick(world, Math.cos(angle) * kickMag, Math.sin(angle) * kickMag, COMBAT_FEEL.recoilKickCap);
  if (crit) {
    enemy.flash = Math.max(enemy.flash || 0, 1.35);
    addShake(world, COMBAT_FEEL.shakeCrit, COMBAT_FEEL.shakeCritCap);
  } else {
    addShake(world, COMBAT_FEEL.shakeHit, COMBAT_FEEL.shakeHitCap);
  }
  if (!world.fxOff && world.particles && typeof world.particles.hitSparks === 'function') {
    world.particles.hitSparks(x, y, angle, { crit, color, accent });
  }
}

function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Off-form pulse cap: prism/ring ride pulse as a sidearm only. Locking it
// at Lv2 keeps Lv3+ multishot from converging every form into pulse-main.
export const PULSE_OFF_FORM_MAX_LEVEL = 2;

export function weaponMaxLevelFor(player, id) {
  if (id === 'pulse' && resolveFormId(player?.form) !== 'pulse') {
    return PULSE_OFF_FORM_MAX_LEVEL;
  }
  return WEAPONS[id].maxLevel;
}

export function giveWeapon(player, id) {
  const existing = player.weapons.find((weapon) => weapon.id === id);
  if (existing) {
    existing.level = Math.min(weaponMaxLevelFor(player, id), existing.level + 1);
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
    if (enemy.hp <= 0) continue;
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
  const build = player.build;
  const has = (id) => Boolean(build?.abilities.has(id));
  const fused = (id) => Boolean(build?.fusions.has(id));
  const fireRateMul = ((world.overloadActive || 0) > 0 ? 1.35 : 1)
    * ((build?.overheatTimer || 0) > 0 ? (1 / 1.35) : 1);

  // Set firing state regardless of whether pulse weapon is carried (prismbud/prism_beam rely on world.firing).
  const firing = Boolean((input?.isFiring ? input.isFiring() : input?.mouseDown) || getSettings().autoFire);
  world.firing = firing;

  // Frame-rate independent decay of muzzle flash state.
  if (world.muzzleFlash && world.muzzleFlash.life > 0) {
    world.muzzleFlash.life = Math.max(0, world.muzzleFlash.life - dt);
  }

  for (const weapon of player.weapons) {
    weapon.cooldown -= dt * fireRateMul;
    if (weapon.id === 'pulse') {
      const interval = Math.max(0.06, 0.24 - weapon.level * 0.018);

      // Energy charge glow at petal tip ramps up as the next round cycles.
      const readyFrac = firing ? Math.max(0, Math.min(1, 1 - Math.max(0, weapon.cooldown) / interval)) : 0;
      const targetCharge = firing ? 0.35 + readyFrac * 0.65 : 0;
      const blend = 1 - Math.exp(-dt * (firing ? 18 : 9));
      world.petalCharge = (world.petalCharge || 0) + (targetCharge - (world.petalCharge || 0)) * blend;

      if (firing && weapon.cooldown <= 0) {
        weapon.cooldown = interval;
        const shots = 1 + Math.floor((weapon.level - 1) / 2);
        const tipX = player.x + Math.cos(player.aimAngle) * 34;
        const tipY = player.y + Math.sin(player.aimAngle) * 34;
        const speedMul = (has('bent_trajectory') ? 0.92 : 1) * (has('molten_rounds') ? 0.95 : 1);
        const bulletSpeed = COMBAT_FEEL.pulseSpeed * speedMul;
        const baseHoming = has('bent_trajectory') ? 2.2 : 0;
        const baseDamage = (11 + weapon.level * 3) * playerDamageMult(player, world, null, { ranged: true });
        const volleyId = (world._pulseVolleySeq = (world._pulseVolleySeq || 0) + 1);
        const aimAssistOn = Boolean(getSettings().aimAssist);
        for (let i = 0; i < shots; i++) {
          const spread = (i - (shots - 1) / 2) * 0.09;
          const angle = player.aimAngle + spread;
          world.bullets.push({
            x: tipX,
            y: tipY,
            vx: Math.cos(angle) * bulletSpeed, vy: Math.sin(angle) * bulletSpeed,
            radius: COMBAT_FEEL.pulseRadius, damage: baseDamage,
            pierce: weapon.level >= 4 ? 1 : 0, life: COMBAT_FEEL.pulseLife, homing: baseHoming, sprite: 'bullet',
            weapon: 'pulse',
            volleyId,
            aimAssist: aimAssistOn,
            trail: [{ x: tipX, y: tipY }],
            trailTimer: 0,
            trailMax: COMBAT_FEEL.pulseTrailMax,
          });
        }
        recordAimShot(world.aimStats, aimAssistOn, shots);
        addCoreHeat(world, 6);
        world.justFired = true;
        world.justFiredCount = (world.justFiredCount || 0) + shots;
        if (world.stats) world.stats.shotsFired += shots;
        const mf = world.muzzleFlash;
        if (mf) {
          mf.life = COMBAT_FEEL.muzzleFlashDuration;
          mf.maxLife = COMBAT_FEEL.muzzleFlashDuration;
          mf.angle = player.aimAngle;
          mf.level = weapon.level;
          mf.shots = shots;
        } else {
          world.muzzleFlash = {
            life: COMBAT_FEEL.muzzleFlashDuration,
            maxLife: COMBAT_FEEL.muzzleFlashDuration,
            angle: player.aimAngle,
            level: weapon.level,
            shots,
          };
        }
        world.petalCharge = 1.0;
        // Directional recoil screen kick opposite aim (crisp punch without random jitter nausea).
        const kick = COMBAT_FEEL.recoilKickPulse + (weapon.level - 1) * COMBAT_FEEL.recoilKickPulsePerLevel;
        addScreenKick(world, -Math.cos(player.aimAngle) * kick, -Math.sin(player.aimAngle) * kick, COMBAT_FEEL.recoilKickCap);
        addShake(world, COMBAT_FEEL.shakePulseShot, COMBAT_FEEL.shakePulseShotCap);
        if (!world.fxOff && world.particles && typeof world.particles.muzzleBurst === 'function') {
          world.particles.muzzleBurst(tipX, tipY, player.aimAngle, { level: weapon.level, color: '#fde68a' });
        }
        sound.shoot({ level: weapon.level });
      }
    } else if (weapon.id === 'prismbud') {
      // Laser firing & damage are handled in builds.js via world.firing; ramp petal glow smoothly.
      const targetCharge = firing ? 0.85 : 0;
      const blend = 1 - Math.exp(-dt * (firing ? 16 : 9));
      world.petalCharge = (world.petalCharge || 0) + (targetCharge - (world.petalCharge || 0)) * blend;
    } else if (weapon.id === 'ringseed') {
      weapon.orbitAngle += dt * (2.6 + weapon.level * 0.2) * ((world.overloadActive || 0) > 0 ? 1.25 : 1);
      const blades = RING_SEED_BASE_BLADES + (has('ring_blades') ? 2 : 0);
      const orbitRadius = RING_SEED_BASE_RADIUS + (has('ring_blades') ? 10 : 0);
      const molten = fused('molten_ring');
      for (let i = 0; i < blades; i++) {
        const angle = weapon.orbitAngle + (i / blades) * Math.PI * 2;
        const bx = player.x + Math.cos(angle) * orbitRadius;
        const by = player.y + Math.sin(angle) * orbitRadius;
        for (const enemy of [...world.enemies]) {
          if (enemy.hp <= 0) continue;
          if (enemy.ringSeedHitAt !== undefined && world.time - enemy.ringSeedHitAt < 0.28) continue;
          if (Math.hypot(enemy.x - bx, enemy.y - by) < enemy.radius + 13) {
            enemy.ringSeedHitAt = world.time;
            const crit = rng.chance(player.critChance);
            const amount = ringSeedDamage(weapon.level) * playerDamageMult(player, world, enemy)
              * (molten ? 1.25 : 1) * (crit ? 2 : 1);
            const slashAngle = angle + Math.PI / 2;
            if (molten) enemy._burn = Math.max(enemy._burn || 0, 3.5);
            addCombatFloater(world, enemy.x, enemy.y - enemy.radius - 6, amount,
              crit ? '#fde047' : molten ? '#fb923c' : '#bae6fd', crit);
            emitHitFeedback(world, bx, by, slashAngle, enemy, crit,
              molten ? '#fb923c' : '#7dd3fc', '#e0f2fe');
            const killed = damageEnemy(world, enemy, amount, angle, 210);
            onHitEnemy(world, enemy, slashAngle, { crit });
            if (killed) world.killEnemy(enemy, slashAngle, { crit });
            if (typeof sound.blade === 'function') sound.blade({ level: weapon.level, crit });
            else sound.hit();
          }
        }
      }
    } else if (weapon.id === 'nova') {
      if (weapon.cooldown <= 0) {
        const target = nearestEnemy(world, player.x, player.y, 560);
        if (target) {
          weapon.cooldown = 1.05 - weapon.level * 0.09;
          const count = 1 + Math.floor(weapon.level / 2);
          const speedMul = (has('bent_trajectory') ? 0.92 : 1) * (has('molten_rounds') ? 0.95 : 1);
          const baseDamage = (20 + weapon.level * 6) * playerDamageMult(player, world, null, { ranged: true });
          for (let i = 0; i < count; i++) {
            const angle = player.aimAngle + rng.range(-0.5, 0.5);
            world.bullets.push({
              x: player.x, y: player.y,
              vx: Math.cos(angle) * 260 * speedMul, vy: Math.sin(angle) * 260 * speedMul,
              radius: 6, damage: baseDamage,
              pierce: 0, life: 2.4, homing: 5.2 + (has('bent_trajectory') ? 1.5 : 0), sprite: 'shardBig',
              weapon: 'nova',
              trail: [{ x: player.x, y: player.y }],
              trailTimer: 0,
              trailMax: COMBAT_FEEL.novaTrailMax,
            });
          }
          addCoreHeat(world, 10);
          addScreenKick(
            world,
            -Math.cos(player.aimAngle) * COMBAT_FEEL.recoilKickNova,
            -Math.sin(player.aimAngle) * COMBAT_FEEL.recoilKickNova,
            COMBAT_FEEL.recoilKickCap,
          );
          addShake(world, COMBAT_FEEL.shakeNovaLaunch, COMBAT_FEEL.shakeNovaLaunchCap);
          sound.missile({ level: weapon.level });
        }
      }
    } else if (weapon.id === 'blades') {
      weapon.orbitAngle += dt * (2.4 + weapon.level * 0.25) * ((world.overloadActive || 0) > 0 ? 1.25 : 1);
      const blades = 1 + weapon.level + (has('ring_blades') ? 2 : 0);
      const orbitRadius = 64 + weapon.level * 4 + (has('ring_blades') ? 10 : 0);
      const molten = fused('molten_ring');
      for (let i = 0; i < blades; i++) {
        const angle = weapon.orbitAngle + (i / blades) * Math.PI * 2;
        const bx = player.x + Math.cos(angle) * orbitRadius;
        const by = player.y + Math.sin(angle) * orbitRadius;
        for (const enemy of [...world.enemies]) {
          if (enemy.hp <= 0) continue;
          if (enemy.bladeHitAt && world.time - enemy.bladeHitAt < 0.28) continue;
          if (Math.hypot(enemy.x - bx, enemy.y - by) < enemy.radius + 13) {
            enemy.bladeHitAt = world.time;
            const crit = rng.chance(player.critChance);
            const amount = (13 + weapon.level * 4) * playerDamageMult(player, world, enemy)
              * (molten ? 1.25 : 1) * (crit ? 2 : 1);
            const slashAngle = angle + Math.PI / 2;
            if (molten) enemy._burn = Math.max(enemy._burn || 0, 3.5);
            addCombatFloater(world, enemy.x, enemy.y - enemy.radius - 6, amount,
              crit ? '#fde047' : molten ? '#fb923c' : '#bae6fd', crit);
            emitHitFeedback(world, bx, by, slashAngle, enemy, crit,
              molten ? '#fb923c' : '#7dd3fc', '#e0f2fe');
            const killed = damageEnemy(world, enemy, amount, angle, 90);
            onHitEnemy(world, enemy, slashAngle, { crit });
            if (killed) world.killEnemy(enemy, slashAngle, { crit });
            if (typeof sound.blade === 'function') sound.blade({ level: weapon.level, crit });
            else sound.hit();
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
            const amount = (15 + weapon.level * 5) * playerDamageMult(player, world, current) * (crit ? 2 : 1);
            const zapAngle = Math.atan2(current.y - fromY, current.x - fromX);
            addCombatFloater(world, current.x, current.y - current.radius - 6, amount, crit ? '#fde047' : '#c7d2fe', crit);
            emitHitFeedback(world, current.x, current.y, zapAngle, current, crit, '#a5b4fc', '#e0e7ff');
            hitSet.add(current);
            fromX = current.x;
            fromY = current.y;
            const killed = damageEnemy(world, current, amount, zapAngle, 40);
            onHitEnemy(world, current, zapAngle, { crit });
            if (killed) world.killEnemy(current, zapAngle, { crit });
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
  const player = world.player;
  const hasMeleeBloom = Boolean(player.build?.abilities.has('melee_bloom'));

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

    // Frame-rate independent tapered trail sampling.
    if (!bullet.trail) {
      bullet.trail = [{ x: bullet.x, y: bullet.y }];
      bullet.trailTimer = 0;
      bullet.trailMax = bullet.homing > 0 ? COMBAT_FEEL.novaTrailMax : COMBAT_FEEL.pulseTrailMax;
    } else {
      bullet.trailTimer = (bullet.trailTimer || 0) + dt;
      const last = bullet.trail[bullet.trail.length - 1];
      const moved = !last || Math.hypot(bullet.x - last.x, bullet.y - last.y) >= 4;
      if (bullet.trailTimer >= COMBAT_FEEL.trailSampleStep || moved) {
        bullet.trailTimer = 0;
        const maxPts = bullet.trailMax || COMBAT_FEEL.pulseTrailMax;
        if (bullet.trail.length >= maxPts) {
          // Reuse oldest point object to avoid steady-state GC allocation.
          const reused = bullet.trail.shift();
          reused.x = bullet.x;
          reused.y = bullet.y;
          bullet.trail.push(reused);
        } else {
          bullet.trail.push({ x: bullet.x, y: bullet.y });
        }
      }
    }

    if (bullet.life <= 0 || bullet.x < -30 || bullet.y < -30 || bullet.x > world.arenaW + 30 || bullet.y > world.arenaH + 30) {
      bullets.splice(i, 1);
      continue;
    }
    for (const enemy of [...world.enemies]) {
      if (enemy.hp <= 0) continue;
      if (bullet.hit && bullet.hit.has(enemy)) continue;
      if (Math.hypot(enemy.x - bullet.x, enemy.y - bullet.y) < enemy.radius + bullet.radius) {
        const angle = Math.atan2(bullet.vy, bullet.vx);

        // Prism gimmick (matches Codex): reflects frontal player bullets!
        // Flanking from side/rear or using Prism Laser / Arc / Blades bypasses it.
        if (enemy.kind === 'prism' && !bullet.reflected) {
          const prismFace = enemy._faceAngle ?? Math.atan2(player.y - enemy.y, player.x - enemy.x);
          const impactFrom = Math.atan2(bullet.y - enemy.y, bullet.x - enemy.x);
          if (Math.abs(angleDiff(impactFrom, prismFace)) < 1.05) {
            const reflectAngle = prismFace + angleDiff(prismFace, impactFrom) * 0.7 + rng.range(-0.35, 0.35);
            const spd = Math.max(240, Math.hypot(bullet.vx, bullet.vy) * 0.55);
            world.enemyBullets.push({
              x: enemy.x + Math.cos(reflectAngle) * (enemy.radius + 6),
              y: enemy.y + Math.sin(reflectAngle) * (enemy.radius + 6),
              vx: Math.cos(reflectAngle) * spd,
              vy: Math.sin(reflectAngle) * spd,
              radius: 5, damage: 9, life: 2.2,
              source: '棱镜体 折射回弹',
              owner: enemy,
            });
            enemy._reflectFlash = 0.35;
            enemy.flash = Math.max(enemy.flash || 0, 0.45);
            world.addFloater(enemy.x, enemy.y - enemy.radius - 10, '折射!', '#67e8f9');
            if (!world.fxOff && world.particles) {
              world.particles.hitSparks(bullet.x, bullet.y, reflectAngle, { crit: false, color: '#67e8f9', accent: '#f0abfc', count: 5 });
            }
            sound.hitMaterial?.('prism');
            bullets.splice(i, 1);
            break;
          }
        }

        const crit = rng.chance(player.critChance);
        let distMul = 1;
        if (hasMeleeBloom) {
          const d = Math.hypot(enemy.x - player.x, enemy.y - player.y);
          if (d < 175) distMul = 1.4;
          else if (d > 300) distMul = 0.85;
        }
        const volleyMul = consumePulseVolleyFalloff(enemy, bullet);
        const amount = bullet.damage * distMul * volleyMul * (crit ? 2 : 1);
        const isNova = bullet.weapon ? bullet.weapon === 'nova' : (bullet.sprite === 'shardBig' || bullet.homing > 0);
        addCombatFloater(world, enemy.x, enemy.y - enemy.radius - 6, amount, crit ? '#fde047' : '#fef9c3', crit);
        emitHitFeedback(
          world,
          bullet.x, bullet.y,
          angle,
          enemy,
          crit,
          isNova ? '#e879f9' : '#fde68a',
          isNova ? '#a5f3fc' : '#fffbeb',
        );
        const killed = damageEnemy(world, enemy, amount, angle, COMBAT_FEEL.pulseKnockback);
        onHitEnemy(world, enemy, angle, { crit, isBullet: true });
        if (killed) world.killEnemy(enemy, angle, { crit });
        (bullet.hit ??= new Set()).add(enemy);
        if (typeof bullet.aimAssist === 'boolean') {
          recordAimHit(world.aimStats, bullet.aimAssist, 1);
        }
        sound.hit({ crit, weapon: isNova ? 'nova' : 'pulse' });
        if (bullet.pierce > 0) bullet.pierce -= 1;
        else { bullets.splice(i, 1); }
        break;
      }
    }
  }

  const enemyBullets = world.enemyBullets;
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const bullet = enemyBullets[i];
    if (bullet.phase === undefined) bullet.phase = rng.angle();
    bullet.life -= dt;
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    if (bullet.life <= 0 || bullet.x < -20 || bullet.y < -20 || bullet.x > world.arenaW + 20 || bullet.y > world.arenaH + 20) {
      enemyBullets.splice(i, 1);
    }
  }
}
