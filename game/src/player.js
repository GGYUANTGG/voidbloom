// The Warden: movement, dashing with i-frames, taking damage through armour
// and build shields, and the passive stats that upgrades grow.

import { PLAYER, xpNextForLevel } from './config.js?v=20270101d';
import { sound } from './sound-lazy.js?v=20270101d';
import { createBuild, evolutionStage, healPlayer, onPlayerDashStart, onPlayerShieldBreak } from './builds.js?v=20270101d';
import { vibrate, getSettings } from './settings.js?v=20270101d';

export function createPlayer(x, y) {
  return {
    x, y,
    vx: 0, vy: 0,
    radius: PLAYER.radius,
    hp: PLAYER.maxHp,
    maxHp: PLAYER.maxHp,
    level: 1,
    xp: 0,
    xpNext: xpNextForLevel(1), // 4
    aimAngle: 0,
    dashTime: 0,
    dashElapsed: 0,
    dashCooldown: 0,
    dashCooldownMul: 1,
    dashPerfectUsed: false,
    invulnerable: 0,
    knockX: 0, knockY: 0, // contact knockback impulse, decays fast
    rootSlowTimer: 0,
    lowHpAudioCd: 0,
    speedBonus: 0,
    magnetBonus: 0,
    regenBonus: 0,
    armor: 0,
    damageBonus: 0,
    critChance: 0.05,
    form: 'pulse',
    weapons: [],
    build: createBuild(),
    dead: false,
  };
}

export function playerSpeed(player, world = null) {
  const evoMul = 1 + evolutionStage(player) * 0.03;
  const overloadMul = (world?.overloadActive || 0) > 0 ? 1.25 : 1;
  const rootMul = (player.rootSlowTimer || 0) > 0 ? 0.5 : 1;
  return PLAYER.speed * Math.max(0.4, 1 + (player.speedBonus || 0)) * evoMul * overloadMul * rootMul;
}

export function playerMagnet(player) {
  return PLAYER.magnetBase + player.magnetBonus;
}

export function updatePlayer(player, input, world, dt) {
  const axis = input.moveAxis();
  const dashing = player.dashTime > 0;
  if (input.tapped('ShiftLeft', 'ShiftRight', 'Space') && player.dashCooldown <= 0 && !dashing) {
    const raw = axis.active ? axis : { x: Math.cos(player.aimAngle), y: Math.sin(player.aimAngle) };
    const length = Math.hypot(raw.x, raw.y) || 1;
    const direction = { x: raw.x / length, y: raw.y / length };
    const hasDashSlash = Boolean(player.build?.abilities.has('dash_slash'));
    player.dashTime = PLAYER.dashTime * (hasDashSlash ? 0.9 : 1);
    player.dashElapsed = 0;
    player.dashPerfectUsed = false;
    player.dashCooldown = PLAYER.dashCooldown * (player.dashCooldownMul || 1);
    player.invulnerable = Math.max(player.invulnerable, player.dashTime + 0.05);
    player.rootSlowTimer = 0; // Dashing breaks root snare cleanly
    player.vx = direction.x * PLAYER.dashSpeed;
    player.vy = direction.y * PLAYER.dashSpeed;
    onPlayerDashStart(world, player.x, player.y, direction.x, direction.y, player.dashTime);
    sound.dash();
  }
  if (!dashing) {
    const speed = playerSpeed(player, world);
    player.vx = axis.x * speed;
    player.vy = axis.y * speed;
  }
  player.x += (player.vx + (player.knockX || 0)) * dt;
  player.y += (player.vy + (player.knockY || 0)) * dt;
  const knockDecay = Math.exp(-dt * 9);
  player.knockX = (player.knockX || 0) * knockDecay;
  player.knockY = (player.knockY || 0) * knockDecay;
  player.x = Math.max(player.radius, Math.min(world.arenaW - player.radius, player.x));
  player.y = Math.max(player.radius, Math.min(world.arenaH - player.radius, player.y));

  const aim = input.aimVector ? input.aimVector() : input.touchAimVector();
  if (aim) {
    player.aimAngle = Math.atan2(aim.y, aim.x);
  } else if (!input.touchUsed || input.mouseAimActive) {
    // Mouse aim. On touch-only devices mouseX/Y is stale, so keep the last
    // aim direction instead (auto-fire then shoots where you last aimed).
    player.aimAngle = Math.atan2(input.mouseY + (world.camY || 0) - player.y, input.mouseX + (world.camX || 0) - player.x);
  }
  // Raw (unassisted) aim is the assist base every frame; without this the
  // bend feeds back into itself on touch/gamepad and hard-locks 360°.
  if (aim || !input.touchUsed || input.mouseAimActive) player.rawAimAngle = player.aimAngle;
  else if (player.rawAimAngle !== undefined) player.aimAngle = player.rawAimAngle;
  if (!(getSettings().aimAssist && world.enemies?.length)) world.aimAssistTarget = null;
  if (getSettings().aimAssist && world.enemies?.length) {
    // Cone assist: bend aim most of the way toward the enemy closest to the
    // aim line within ~20 degrees and 620px. Never picks a target behind you.
    let best = null; let bestDiff = 0.45; let bestEnemy = null;
    for (const e of world.enemies) {
      if (e.hp <= 0) continue;
      const dx = e.x - player.x; const dy = e.y - player.y;
      if (dx * dx + dy * dy > 620 * 620) continue;
      let diff = Math.atan2(dy, dx) - player.aimAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < bestDiff) { bestDiff = Math.abs(diff); best = diff; bestEnemy = e; }
    }
    world.aimAssistTarget = bestEnemy;
    if (best !== null) player.aimAngle += best * 0.85;
  }
  if (player.dashTime > 0) {
    player.dashElapsed = (player.dashElapsed || 0) + dt;
    player.dashTime = Math.max(0, player.dashTime - dt);
  }
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  player.invulnerable = Math.max(0, player.invulnerable - dt);
  if (player.rootSlowTimer > 0) player.rootSlowTimer = Math.max(0, player.rootSlowTimer - dt);
  if (player.lowHpAudioCd > 0) player.lowHpAudioCd = Math.max(0, player.lowHpAudioCd - dt);

  // Continuous low-HP cardiac heartbeat (lub-dub) accelerating as HP approaches 0.
  const hpRatio = player.hp / Math.max(1, player.maxHp);
  if (!player.dead && player.hp > 0 && hpRatio < 0.28 && world.state === 'playing' && player.lowHpAudioCd <= 0) {
    const urgency = Math.max(0, Math.min(1, hpRatio / 0.28));
    player.lowHpAudioCd = 0.64 + urgency * 0.52;
    sound.lowHp?.(hpRatio);
  }

  const regen = PLAYER.regenBase + player.regenBonus;
  if (regen > 0 && player.hp > 0) healPlayer(player, regen * dt);
  if (dashing) world.particles.trail(player.x, player.y, 'player');
  // Mirror firing input before updateBuild runs so prismbud/prism_beam activate on frame 1 even without pulse weapon.
  world.firing = Boolean((input?.isFiring ? input.isFiring() : input?.mouseDown) || getSettings().autoFire);
}

// Record a hit direction for the persistent arc (render.js) and queue the
// directional squash for the rig (art.js consumes hitPending). fromAngle
// points from the player toward the source; squash knockback is opposite.
export function recordPlayerHit(player, world, fromAngle) {
  if (fromAngle === null || fromAngle === undefined) return;
  world.hurtAngle = fromAngle;
  world.hurtTimer = 1.1;
  world.hurtArcs = world.hurtArcs || [];
  world.hurtArcs.push({ angle: fromAngle, at: world.time || 0, life: 1.1, maxLife: 1.1 });
  if (world.hurtArcs.length > 4) world.hurtArcs.shift();
  player.hitPending = true;
  player.hitAngle = fromAngle + Math.PI;
}

export function damagePlayer(player, amount, world, fromAngle = null, source = null) {
  if (player.invulnerable > 0 || player.dead) return false;
  // Early waves get a longer grace window (0.7s W1-2 vs 0.6s after).
  const iframeTime = (world?.wave || 1) <= 2 ? 0.7 : PLAYER.invulnerableTime;
  let incoming = amount;
  // Gravity: event_horizon cost (+10% damage taken).
  if (player.build?.abilities.has('event_horizon')) incoming *= 1.1;
  // Prism bud rooted stance: firing while near-stationary takes -35% damage,
  // the survivability half of its moving -30% DPS tradeoff.
  if (player.form === 'prism' && world?.firing && Math.hypot(player.vx || 0, player.vy || 0) < 60) incoming *= 0.65;
  let dealt = Math.max(1, Math.round(incoming - player.armor));
  if (player.build?.shield > 0) {
    const absorbed = Math.min(player.build.shield, dealt);
    player.build.shield -= absorbed;
    dealt -= absorbed;
    if (player.build.shield <= 0) {
      player.build.shield = 0;
      onPlayerShieldBreak(world);
    }
    if (dealt <= 0) {
      player.invulnerable = iframeTime;
      recordPlayerHit(player, world, fromAngle);
      return true;
    }
  }
  player.hp -= dealt;
  player.invulnerable = iframeTime;
  world.shake = Math.min(14, world.shake + 6);
  recordPlayerHit(player, world, fromAngle);
  if (world.stats) {
    world.stats.damageTaken += dealt;
    if (source) world.stats.lastHitBy = source;
  }
  world.addFloater(player.x, player.y - 22, `-${Math.max(1, Math.round(dealt))}`, '#fda4af');
  sound.hurt();
  vibrate(40);
  const nextHpRatio = player.hp / Math.max(1, player.maxHp);
  if (player.hp > 0 && nextHpRatio < 0.28 && (player.lowHpAudioCd || 0) <= 0) {
    player.lowHpAudioCd = 0.78;
    sound.lowHp?.(nextHpRatio);
  }
  if (player.hp <= 0) {
    player.hp = 0;
    player.dead = true;
    if (world.stats) world.stats.deathCause = source || world.stats.lastHitBy || '虚空侵蚀';
  }
  return true;
}
