// The world is one plain state object plus the rules that advance it: wave
// spawning, kills and their rewards, experience shards, hearts, collisions
// and the win/lose edges of a run. Rendering and input live elsewhere.

import { RUN, STORAGE_KEY, isBossWave, enemyHpScale, biomeForWave } from './config.js?v=20261225i';
export { isBossWave, enemyHpScale, biomeForWave };
import { ParticleField } from './particles.js?v=20261225i';
import { createPlayer, updatePlayer, damagePlayer, playerMagnet } from './player.js?v=20261225i';
import { spawnEnemy, spawnBoss, updateEnemies } from './enemies.js?v=20261225i';
import { updateWeapons, updateBullets, giveWeapon } from './weapons.js?v=20261225i';
import { rng } from './random.js?v=20261225i';
import { sound } from './audio.js?v=20261225i';
import { updateBuild } from './builds.js?v=20261225i';

export function createWorld(width, height) {
  return {
    width, height,
    state: 'title',
    endless: false,
    player: createPlayer(width / 2, height / 2),
    enemies: [],
    deaths: [],
    bullets: [],
    enemyBullets: [],
    shards: [],
    pickups: [],
    zaps: [],
    floaters: [],
    particles: new ParticleField(),
    ambient: [],
    buttons: [],
    choices: [],
    wave: 0,
    score: 0,
    kills: 0,
    time: 0,
    runTime: 0,
    shake: 0,
    hitStop: 0,
    banner: null,
    boss: null,
    spawnQueue: [],
    spawnTimer: 0,
    breather: 0,
    pendingLevels: 0,
    combo: 0, comboTimer: 0, bestCombo: 0, hurtAngle: 0, hurtTimer: 0,
    overload: 0, overloadActive: 0, grazes: 0, perfectDashes: 0,
    stats: { damageDealt: 0, damageTaken: 0, shotsFired: 0, killsByKind: {}, deathCause: null, levelUps: 0 },
    best: loadBest(),
    soundOn: true,
    isFullscreen: false,
    showHelp: false,

    addFloater(x, y, text, color) {
      this.floaters.push({ x, y, text, color, life: 0.8 });
      if (this.floaters.length > 60) this.floaters.shift();
    },

    gainXp(amount) {
      const player = this.player;
      player.xp += amount;
      while (player.xp >= player.xpNext) {
        player.xp -= player.xpNext;
        player.level += 1;
        player.xpNext = RUN.xpCurveBase + player.level * RUN.xpCurvePerLevel;
        this.pendingLevels += 1;
      }
    },

    killEnemy(enemy) {
      if (enemy.hp > 0) return;
      const index = this.enemies.indexOf(enemy);
      if (index === -1) return;
      this.enemies.splice(index, 1);
      this.kills += 1;
      this.combo += 1; this.comboTimer = 3;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      const mult = 1 + Math.min(2, this.combo * 0.02);
      this.score += Math.round(enemy.score * mult);
      this.overload = Math.min(100, this.overload + (enemy.isBoss ? 40 : 2));
      this.stats.killsByKind[enemy.kind || 'boss'] = (this.stats.killsByKind[enemy.kind || 'boss'] || 0) + 1;
      if (this.player.build?.abilities.has('siphon')) {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1);
      }
      const sprite = enemy.isBoss ? 'boss' : enemy.sprite;
      // body disassembly: painted parts fly apart, spin and dissolve
      const partCount = enemy.isBoss ? 14 : enemy.kind === 'brute' ? 9 : 6;
      for (let i = 0; i < partCount; i++) {
        const a = (i / partCount) * Math.PI * 2 + rng.range(-0.3, 0.3);
        this.deaths.push({
          kind: enemy.isBoss ? 'boss' : enemy.kind,
          x: enemy.x, y: enemy.y,
          vx: Math.cos(a) * rng.range(40, 190), vy: Math.sin(a) * rng.range(40, 190),
          angle: a, spin: rng.range(-4, 4), size: enemy.radius * rng.range(1.6, 2.6),
          sector: i, sectors: partCount, life: rng.range(0.55, 0.95), maxLife: 0.95,
        });
      }
      this.particles.burst(enemy.x, enemy.y, {
        count: enemy.isBoss ? 70 : enemy.kind === 'brute' ? 30 : 14,
        color: sprite, speed: enemy.isBoss ? 380 : 240, size: enemy.isBoss ? 22 : 14,
      });
      if (enemy.isBoss || enemy.kind === 'brute') {
        sound.explode();
        this.shake = Math.min(18, this.shake + (enemy.isBoss ? 14 : 7));
        this.hitStop = Math.max(this.hitStop, enemy.isBoss ? 0.22 : 0.07);
      }
      let remaining = enemy.xp;
      while (remaining > 0) {
        const value = Math.min(remaining, rng.int(1, 3));
        remaining -= value;
        const angle = rng.angle();
        this.shards.push({
          x: enemy.x, y: enemy.y,
          vx: Math.cos(angle) * rng.range(30, 120),
          vy: Math.sin(angle) * rng.range(30, 120),
          value, big: value >= 3,
        });
      }
      if (enemy.kind === 'brute') {
        const splitScale = enemyHpScale(this.wave);
        spawnEnemy(this, 'darter', enemy.x - 18, enemy.y, splitScale);
        spawnEnemy(this, 'darter', enemy.x + 18, enemy.y, splitScale);
      }
      if (enemy.kind === 'splitter' && !enemy.splitChild) {
        const splitScale = enemyHpScale(this.wave) * 0.6;
        for (let i = 0; i < 3; i++) {
          const child = spawnEnemy(this, 'splitter', enemy.x + (i - 1) * 22, enemy.y + (i % 2) * 18, splitScale);
          child.splitChild = true;
          child.radius = 10;
        }
      }
      if (enemy.elite === 'explosive') {
        const p = this.player;
        if (Math.hypot(p.x - enemy.x, p.y - enemy.y) < 110) {
          this.addFloater(enemy.x, enemy.y - 30, '爆炸!', '#fb923c');
        }
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          this.enemyBullets.push({ x: enemy.x, y: enemy.y, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, radius: 6, damage: 10, life: 1.6 });
        }
      }
      if (!enemy.isBoss && rng.chance(0.035)) {
        this.pickups.push({ x: enemy.x, y: enemy.y, kind: 'heart', bob: rng.angle() });
      }
      if (enemy.isBoss) {
        this.boss = null;
        if (!this.endless && this.wave >= RUN.finalWave) this.finishRun(true);
        else this.banner = { text: 'The Bloom recoils…', sub: 'Wave cleared', life: 2.2 };
      }
    },

    releaseOverload() {
      if (this.overload < 100 || this.state !== 'playing') return false;
      this.overload = 0;
      this.overloadActive = 3;
      const p = this.player;
      this.enemyBullets.length = 0;
      for (const enemy of [...this.enemies]) {
        const d = Math.hypot(enemy.x - p.x, enemy.y - p.y);
        if (d < 340) {
          const a = Math.atan2(enemy.y - p.y, enemy.x - p.x);
          enemy.hp -= enemy.isBoss ? 120 : 90;
          enemy.knockX += Math.cos(a) * 520;
          enemy.knockY += Math.sin(a) * 520;
          if (enemy.hp <= 0) this.killEnemy(enemy);
        }
      }
      this.particles.burst(p.x, p.y, { count: 90, color: 'player', speed: 520, size: 20 });
      this.shake = Math.min(18, this.shake + 10);
      this.banner = { text: '过载绽放', sub: 'OVERLOAD BLOOM', life: 1.4 };
      sound.explode();
      return true;
    },

    finishRun(won) {
      if (won && this.endless) return;
      this.state = won ? 'win' : 'over';
      if (this.score > this.best) {
        this.best = this.score;
        saveBest(this.best);
      }
      if (won) sound.victory();
      else sound.defeat();
    },
  };
}

function loadBest() {
  try {
    return Number(localStorage.getItem(STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(best) {
  try {
    localStorage.setItem(STORAGE_KEY, String(best));
  } catch {
    // Private mode: the best score simply does not persist.
  }
}

export function startRun(world) {
  world.player = createPlayer(world.width / 2, world.height / 2);
  giveWeapon(world.player, 'pulse');
  world.enemies = [];
  world.bullets = [];
  world.enemyBullets = [];
  world.shards = [];
  world.pickups = [];
  world.zaps = [];
  world.floaters = [];
  world.particles.clear();
  world.wave = 0;
  world.score = 0;
  world.kills = 0;
  world.runTime = 0;
  world.boss = null;
  world.pendingLevels = 0;
  world.deaths = []; world.wells = []; world.funnels = []; world.summons = []; world.laser = null;
  world.combo = 0; world.comboTimer = 0; world.bestCombo = 0;
  world.overload = 0; world.overloadActive = 0; world.grazes = 0; world.perfectDashes = 0;
  world.hurtTimer = 0; world.hitStop = 0; world.shake = 0;
  world.muzzleFlash = null; world.petalCharge = 0; world.firing = false;
  world.stats = { damageDealt: 0, damageTaken: 0, shotsFired: 0, killsByKind: {}, deathCause: null, levelUps: 0 };
  world.endless = false;
  world.state = 'playing';
  beginWave(world, 1);
}

export function beginWave(world, wave) {
  world.wave = wave;
  const biome = biomeForWave(wave);
  const bossWave = isBossWave(wave, world.endless);
  world.banner = {
    text: bossWave ? `Wave ${wave} — The Hollow Bloom` : `Wave ${wave}`,
    sub: biome.name,
    life: 2.4,
  };
  world.spawnQueue = [];
  if (bossWave) {
    spawnBoss(world);
    for (let i = 0; i < 4 + wave / 2; i++) world.spawnQueue.push(rng.pick(['drifter', 'darter']));
  } else {
    const count = 7 + wave * 3;
    const kinds = ['drifter', 'drifter', 'darter'];
    if (wave >= 2) kinds.push('spitter', 'darter');
    if (wave >= 3) kinds.push('weaver');
    if (wave >= 4) kinds.push('brute', 'spitter', 'rooter');
    if (wave >= 5) kinds.push('splitter', 'siphon');
    if (wave >= 6) kinds.push('prism', 'shieldbearer');
    if (wave >= 7) kinds.push('brute', 'weaver', 'healer');
    if (wave >= 8) kinds.push('sniper', 'prism');
    for (let i = 0; i < count; i++) world.spawnQueue.push(rng.pick(kinds));
  }
  world.spawnTimer = 0.5;
  world.breather = 0;
}

function spawnFromEdge(world, kind) {
  const side = rng.int(0, 3);
  const margin = 30;
  let x = 0;
  let y = 0;
  if (side === 0) { x = rng.range(margin, world.width - margin); y = margin; }
  if (side === 1) { x = rng.range(margin, world.width - margin); y = world.height - margin; }
  if (side === 2) { x = margin; y = rng.range(margin, world.height - margin); }
  if (side === 3) { x = world.width - margin; y = rng.range(margin, world.height - margin); }
  const hpScale = enemyHpScale(world.wave);
  const elite = world.wave >= 4 && rng.chance(0.07)
    ? rng.pick(['swift', 'armored', 'vampiric', 'explosive', 'shielded', 'giant']) : null;
  spawnEnemy(world, kind, x, y, hpScale, elite);
}

export function updateWorld(world, input, dt) {
  if (world.hitStop > 0) {
    world.hitStop -= dt;
    dt *= 0.12;
  }
  world.time += dt;
  world.runTime += dt;
  const player = world.player;

  if (world.spawnQueue.length > 0) {
    world.spawnTimer -= dt;
    if (world.spawnTimer <= 0) {
      world.spawnTimer = Math.max(0.34, 1.05 - world.wave * 0.06);
      spawnFromEdge(world, world.spawnQueue.shift());
    }
  } else if (world.enemies.length === 0 && world.state === 'playing') {
    world.breather += dt;
    if (world.breather > RUN.waveBreather) {
      if (!world.endless && world.wave >= RUN.finalWave) world.finishRun(true);
      else beginWave(world, world.wave + 1);
    }
  }

  updatePlayer(player, input, world, dt);
  updateBuild(world, dt);
  updateWeapons(world, input, dt);
  updateBullets(world, dt);
  updateEnemies(world, dt);

  for (const enemy of [...world.enemies]) {
    if (enemy.hp <= 0) continue;
    const distance = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    if (distance < enemy.radius + player.radius - 2) {
      if (damagePlayer(player, enemy.damage, world, Math.atan2(enemy.y - player.y, enemy.x - player.x))) {
        enemy.knockX -= (player.x - enemy.x) * 4;
        enemy.knockY -= (player.y - enemy.y) * 4;
      }
      if (player.dead) {
        world.particles.burst(player.x, player.y, { count: 60, color: 'player', speed: 340, size: 18 });
        world.finishRun(false);
        return;
      }
    }
  }

  for (let i = world.enemyBullets.length - 1; i >= 0; i--) {
    const bullet = world.enemyBullets[i];
    const bd = Math.hypot(bullet.x - player.x, bullet.y - player.y);
    if (!bullet.grazed && bd < bullet.radius + player.radius + 26 && bd >= bullet.radius + player.radius - 2) {
      bullet.grazed = true;
      world.grazes += 1;
      world.overload = Math.min(100, world.overload + 4);
      world.addFloater(player.x, player.y - 30, '擦弹 +4', '#7df9ff');
    }
    if (bd < bullet.radius + player.radius - 2) {
      if (player.dashTime > 0 && !bullet.perfectCounted && world._perfectDashAt !== player.dashCooldown) {
        bullet.perfectCounted = true;
        world._perfectDashAt = player.dashCooldown;
        world.perfectDashes += 1;
        world.overload = Math.min(100, world.overload + 12);
        player.dashCooldown = 0;
        world.addFloater(player.x, player.y - 42, '完美冲刺!', '#ffd166');
      }
      world.enemyBullets.splice(i, 1);
      damagePlayer(player, bullet.damage, world, Math.atan2(-bullet.vy, -bullet.vx));
      if (player.dead) {
        world.particles.burst(player.x, player.y, { count: 60, color: 'player', speed: 340, size: 18 });
        world.finishRun(false);
        return;
      }
    }
  }

  const magnet = playerMagnet(player);
  for (let i = world.shards.length - 1; i >= 0; i--) {
    const shard = world.shards[i];
    const dx = player.x - shard.x;
    const dy = player.y - shard.y;
    const distance = Math.hypot(dx, dy) || 1;
    if (distance < magnet) {
      const pull = 620 * (1 - distance / (magnet + 40));
      shard.vx += (dx / distance) * pull * dt * 4;
      shard.vy += (dy / distance) * pull * dt * 4;
    }
    shard.vx *= Math.max(0, 1 - 3.2 * dt);
    shard.vy *= Math.max(0, 1 - 3.2 * dt);
    shard.x += shard.vx * dt;
    shard.y += shard.vy * dt;
    if (distance < player.radius + 12) {
      world.shards.splice(i, 1);
      world.gainXp(shard.value);
      sound.pickup();
    }
  }

  for (let i = world.pickups.length - 1; i >= 0; i--) {
    const pickup = world.pickups[i];
    pickup.bob += dt * 3;
    if (Math.hypot(pickup.x - player.x, pickup.y - player.y) < player.radius + 16) {
      world.pickups.splice(i, 1);
      player.hp = Math.min(player.maxHp, player.hp + 22);
      world.addFloater(player.x, player.y - 26, '+22', '#86efac');
      sound.pickup();
    }
  }

  updateAmbient(world, dt);
  world.particles.update(dt);
  for (let i = world.zaps.length - 1; i >= 0; i--) {
    world.zaps[i].life -= dt;
    if (world.zaps[i].life <= 0) world.zaps.splice(i, 1);
  }
  for (let i = world.floaters.length - 1; i >= 0; i--) {
    const floater = world.floaters[i];
    floater.life -= dt;
    floater.y -= 34 * dt;
    if (floater.life <= 0) world.floaters.splice(i, 1);
  }
  if (world.banner) {
    world.banner.life -= dt;
    if (world.banner.life <= 0) world.banner = null;
  }
  world.shake = Math.max(0, world.shake - dt * 30);
  if (world.comboTimer > 0) { world.comboTimer -= dt; if (world.comboTimer <= 0) world.combo = 0; }
  if (world.overloadActive > 0) world.overloadActive = Math.max(0, world.overloadActive - dt);
  if (world.hurtTimer > 0) world.hurtTimer = Math.max(0, world.hurtTimer - dt);
}

export function seedAmbient(world) {
  world.ambient = [];
  for (let i = 0; i < 42; i++) {
    world.ambient.push({
      x: rng.range(0, world.width),
      y: rng.range(0, world.height),
      speed: rng.range(9, 30),
      drift: rng.range(-7, 7),
      rotation: rng.angle(),
      spin: rng.range(-0.7, 0.7),
      size: rng.range(13, 30),
    });
  }
}

export function updateAmbient(world, dt) {
  for (const petal of world.ambient) {
    petal.y += petal.speed * dt;
    petal.x += petal.drift * dt + Math.sin(world.time * 0.7 + petal.rotation) * 6 * dt;
    petal.rotation += petal.spin * dt;
    if (petal.y > world.height + 24) {
      petal.y = -24;
      petal.x = rng.range(0, world.width);
    }
  }
}
