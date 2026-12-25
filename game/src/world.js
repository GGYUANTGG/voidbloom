// The world is one plain state object plus the rules that advance it: wave
// spawning, kills and their rewards, experience shards, hearts, collisions
// and the win/lose edges of a run. Rendering and input live elsewhere.

import { RUN, STORAGE_KEY, isBossWave, enemyHpScale, biomeForWave, biomeIndexForWave } from './config.js?v=20261225k';
export { isBossWave, enemyHpScale, biomeForWave, biomeIndexForWave };
import { ParticleField } from './particles.js?v=20261225k';
import { createPlayer, updatePlayer, damagePlayer, playerMagnet } from './player.js?v=20261225k';
import { spawnEnemy, spawnBoss, updateEnemies } from './enemies.js?v=20261225k';
import { updateWeapons, updateBullets, giveWeapon } from './weapons.js?v=20261225k';
import { rng } from './random.js?v=20261225k';
import { sound } from './audio.js?v=20261225k';
import { updateBuild, SCHOOLS, FUSIONS, evolutionStage, EVOLUTION_NAMES } from './builds.js?v=20261225k';
import { recordRun, CODEX_ENEMIES } from './meta.js?v=20261225k';
import { createTutorialState, updateTutorial } from './tutorial.js?v=20261225k';

const ENEMY_NAMES = Object.fromEntries(CODEX_ENEMIES.map(([id, name]) => [id, name]));
const BOSS_NAMES = {
  'void-eye': '虚空之眼',
  'abyss-mother': '深渊母体',
  'magma-beast': '熔核巨兽',
  'final-bloom': '终焉之花',
};
const ELITE_LABELS = {
  swift: '迅捷', armored: '重甲', vampiric: '吸血',
  explosive: '自爆', shielded: '护盾', giant: '巨化',
};

function enemyDisplayName(enemy) {
  if (!enemy) return '虚空敌人';
  if (enemy.isBoss) return BOSS_NAMES[enemy.bossKind] || enemy.bossName || '虚空 BOSS';
  const base = ENEMY_NAMES[enemy.kind] || enemy.kind || '虚空敌人';
  return enemy.elite ? `${ELITE_LABELS[enemy.elite] || '精英'}${base}` : base;
}

export function formatBuildSummary(player) {
  if (!player) return '无';
  const parts = [];
  const counts = Object.entries(player.build?.schoolCount || {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  if (counts.length > 0) {
    parts.push(counts.map(([s, n]) => `${SCHOOLS[s]?.name || s}×${n}`).join(' · '));
  }
  const fusions = player.build ? [...player.build.fusions] : [];
  if (fusions.length > 0) {
    parts.push(`融合:${fusions.map((id) => FUSIONS[id]?.name || id).join('/')}`);
  }
  if (parts.length === 0 && player.weapons?.length) {
    parts.push(player.weapons.map((w) => `${w.id} Lv.${w.level}`).join(' · '));
  }
  const evoName = EVOLUTION_NAMES[evolutionStage(player)] || EVOLUTION_NAMES[0];
  parts.push(evoName);
  return parts.join(' | ');
}

export function createWorld(width, height) {
  return {
    width, height,
    state: 'title',
    selectedMode: 'standard',
    mode: 'standard',
    endless: false,
    challengeSchool: null,
    practiceWave: 1,
    practiceDied: false,
    codexTab: 'enemies',
    player: createPlayer(width / 2, height / 2),
    enemies: [],
    deaths: [],
    bullets: [],
    enemyBullets: [],
    shards: [],
    pickups: [],
    zaps: [],
    floaters: [],
    hazards: [],
    hazardTimer: 2.4,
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
    resonanceKinds: [], resonanceBlooms: 0, enemySlowTimer: 0,
    stats: { damageDealt: 0, damageTaken: 0, shotsFired: 0, killsByKind: {}, deathCause: null, levelUps: 0 },
    runRecorded: false,
    _recordedSnapshot: null,
    newlyUnlocked: [],
    buildSummary: '',
    bossKills: 0,
    bossesSeen: {},
    enemiesSeen: {},
    tutorial: null,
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
        if (this.stats) this.stats.levelUps += 1;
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
      // 生态共鸣 (original mechanic): killing 6 different species in one
      // unbroken streak makes the battlefield bloom back at you.
      if (!enemy.isBoss && enemy.kind) {
        if (!this.resonanceKinds.includes(enemy.kind)) this.resonanceKinds.push(enemy.kind);
        if (this.resonanceKinds.length >= 6) {
          this.resonanceKinds = [];
          this.resonanceBlooms += 1;
          this.enemySlowTimer = 2.5;
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + 8);
          for (const shard of this.shards || []) { shard.vx = (this.player.x - shard.x) * 3; shard.vy = (this.player.y - shard.y) * 3; }
          this.addFloater?.(this.player.x, this.player.y - 40, '生态共鸣!', '#a5f3fc');
          sound.fusion?.();
        }
      }
      const mult = 1 + Math.min(2, this.combo * 0.02);
      this.score += Math.round(enemy.score * mult);
      this.overload = Math.min(100, this.overload + (enemy.isBoss ? 40 : 2));
      this.stats.killsByKind[enemy.kind || 'boss'] = (this.stats.killsByKind[enemy.kind || 'boss'] || 0) + 1;
      if (enemy.isBoss) {
        this.bossKills = (this.bossKills || 0) + 1;
        if (enemy.bossKind && this.bossesSeen) this.bossesSeen[enemy.bossKind] = 1;
      } else if (enemy.kind && this.enemiesSeen) {
        this.enemiesSeen[enemy.kind] = 1;
      }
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
          this.enemyBullets.push({ x: enemy.x, y: enemy.y, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, radius: 6, damage: 10, life: 1.6, source: '自爆精英 破片' });
        }
      }
      if (!enemy.isBoss && rng.chance(0.035)) {
        this.pickups.push({ x: enemy.x, y: enemy.y, kind: 'heart', bob: rng.angle() });
      }
      if (enemy.isBoss) {
        this.boss = null;
        for (const h of this.hazards || []) {
          if (h.owner === 'boss' && h.phase !== 'fade') {
            h.phase = 'fade';
            h.timer = 0.35;
            h.maxTimer = 0.35;
          }
        }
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
          const dmg = enemy.isBoss ? 120 : 90;
          enemy.hp -= dmg;
          if (this.stats) this.stats.damageDealt += dmg;
          enemy.knockX += Math.cos(a) * 520;
          enemy.knockY += Math.sin(a) * 520;
          if (enemy.hp <= 0) this.killEnemy(enemy);
        }
      }
      this.particles.burst(p.x, p.y, { count: 90, color: 'player', speed: 520, size: 20 });
      this.shake = Math.min(18, this.shake + 10);
      this.banner = { text: '过载绽放', sub: 'OVERLOAD BLOOM', life: 1.4 };
      updateTutorial(this, 0, 'overload');
      sound.explode();
      return true;
    },

    finishRun(won) {
      if (won && this.endless) return;
      this.buildSummary = formatBuildSummary(this.player);
      if (this.mode === 'practice') {
        this.newlyUnlocked = [];
        if (!won) {
          this.practiceDied = true;
          this.state = 'title';
          sound.defeat();
          return;
        }
        this.state = 'win';
        sound.victory();
        return;
      }
      this.state = won ? 'win' : 'over';
      if (this.score > this.best) {
        this.best = this.score;
        saveBest(this.best);
      }
      if (!this.runRecorded) {
        this.runRecorded = true;
        const snap = this._recordedSnapshot || { kills: 0, bossKills: 0, fusions: 0, grazes: 0, perfectDashes: 0 };
        const fusionKinds = this.player.build ? [...this.player.build.fusions] : [];
        const evoStage = evolutionStage(this.player) + 1;
        this.newlyUnlocked = recordRun({
          won: Boolean(won),
          endless: Boolean(this.endless),
          kills: Math.max(0, this.kills - snap.kills),
          bossKills: Math.max(0, (this.bossKills || 0) - snap.bossKills),
          bossesSeen: Object.keys(this.bossesSeen || {}),
          enemiesSeen: Object.keys(this.enemiesSeen || {}),
          fusions: Math.max(0, fusionKinds.length - snap.fusions),
          fusionKinds,
          evolution: evoStage,
          grazes: Math.max(0, (this.grazes || 0) - snap.grazes),
          perfectDashes: Math.max(0, (this.perfectDashes || 0) - snap.perfectDashes),
          bestCombo: this.bestCombo || 0,
          score: this.score || 0,
          wave: this.wave || 0,
          buildSummary: this.buildSummary,
        });
        this._recordedSnapshot = {
          kills: this.kills,
          bossKills: this.bossKills || 0,
          fusions: fusionKinds.length,
          grazes: this.grazes || 0,
          perfectDashes: this.perfectDashes || 0,
        };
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

export function startRun(world, options = {}) {
  const mode = options.mode || world.selectedMode || 'standard';
  world.mode = mode;
  world.endless = mode === 'endless';
  world.challengeSchool = mode === 'challenge'
    ? (options.challengeSchool && SCHOOLS[options.challengeSchool]
      ? options.challengeSchool
      : rng.pick(Object.keys(SCHOOLS)))
    : null;
  const requestedWave = options.practiceWave ?? world.practiceWave ?? 1;
  const startWave = mode === 'practice' && [1, 5, 10].includes(requestedWave) ? requestedWave : 1;

  world.player = createPlayer(world.width / 2, world.height / 2);
  giveWeapon(world.player, 'pulse');
  world.enemies = [];
  world.bullets = [];
  world.enemyBullets = [];
  world.shards = [];
  world.pickups = [];
  world.zaps = [];
  world.floaters = [];
  world.hazards = [];
  world.hazardTimer = 2.4;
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
  world.resonanceKinds = []; world.resonanceBlooms = 0; world.enemySlowTimer = 0;
  world.hurtTimer = 0; world.hitStop = 0; world.shake = 0;
  world.muzzleFlash = null; world.petalCharge = 0; world.firing = false; world.justFired = false;
  world.stats = { damageDealt: 0, damageTaken: 0, shotsFired: 0, killsByKind: {}, deathCause: null, levelUps: 0 };
  world.runRecorded = false;
  world._recordedSnapshot = null;
  world.newlyUnlocked = [];
  world.buildSummary = '';
  world.bossKills = 0;
  world.bossesSeen = {};
  world.enemiesSeen = {};
  world.practiceDied = false;

  if (mode === 'practice') {
    if (startWave === 5) {
      world.player.level = 6;
      world.player.xpNext = RUN.xpCurveBase + 6 * RUN.xpCurvePerLevel;
      world.player.maxHp = 120;
      world.player.hp = 120;
      world.player.damageBonus = 0.15;
      giveWeapon(world.player, 'pulse');
      giveWeapon(world.player, 'pulse');
      giveWeapon(world.player, 'blades');
      world.pendingLevels = 2;
    } else if (startWave === 10) {
      world.player.level = 12;
      world.player.xpNext = RUN.xpCurveBase + 12 * RUN.xpCurvePerLevel;
      world.player.maxHp = 150;
      world.player.hp = 150;
      world.player.damageBonus = 0.30;
      world.player.critChance = 0.15;
      giveWeapon(world.player, 'pulse');
      giveWeapon(world.player, 'pulse');
      giveWeapon(world.player, 'pulse');
      giveWeapon(world.player, 'nova');
      giveWeapon(world.player, 'nova');
      giveWeapon(world.player, 'blades');
      giveWeapon(world.player, 'blades');
      giveWeapon(world.player, 'arc');
      world.pendingLevels = 3;
    }
  }

  world.tutorial = options.skipTutorial ? null : createTutorialState(world);
  world.state = 'playing';
  beginWave(world, startWave);
}

export function beginWave(world, wave) {
  world.wave = wave;
  const biome = biomeForWave(wave);
  const bossWave = isBossWave(wave, world.endless);
  world.hazards = [];
  world.hazardTimer = 2.4;
  world.spawnQueue = [];
  let sub = biome.name;
  if (world.mode === 'challenge' && world.challengeSchool) {
    sub = `${biome.name} · 挑战锁定：${SCHOOLS[world.challengeSchool].name}`;
  } else if (world.mode === 'practice') {
    sub = `${biome.name} · 练习模式`;
  } else if (world.endless) {
    sub = `${biome.name} · 无尽模式 ∞`;
  }
  if (bossWave) {
    const boss = spawnBoss(world);
    world.banner = {
      text: `Wave ${wave} — ${boss.bossName || 'The Hollow Bloom'}`,
      sub,
      life: 2.4,
    };
    for (let i = 0; i < 4 + wave / 2; i++) world.spawnQueue.push(rng.pick(['drifter', 'darter']));
  } else {
    world.banner = {
      text: `Wave ${wave}`,
      sub,
      life: 2.4,
    };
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

  world.justFired = false;
  updatePlayer(player, input, world, dt);
  updateBuild(world, dt);
  updateWeapons(world, input, dt);
  updateBullets(world, dt);
  updateTutorial(world, dt);
  updateEnemies(world, dt);
  if (player.dead) {
    world.particles.burst(player.x, player.y, { count: 60, color: 'player', speed: 340, size: 18 });
    world.finishRun(false);
    return;
  }
  updateHazards(world, dt);
  if (player.dead) {
    world.particles.burst(player.x, player.y, { count: 60, color: 'player', speed: 340, size: 18 });
    world.finishRun(false);
    return;
  }

  for (const enemy of [...world.enemies]) {
    if (enemy.hp <= 0) continue;
    if (enemy.isBoss && enemy.entranceTimer > 0) continue;
    const distance = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    if (distance < enemy.radius + player.radius - 2) {
      if (damagePlayer(player, enemy.damage, world, Math.atan2(enemy.y - player.y, enemy.x - player.x), `${enemyDisplayName(enemy)} 撞击`)) {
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
      damagePlayer(player, bullet.damage, world, Math.atan2(-bullet.vy, -bullet.vx), bullet.source || '敌方弹幕');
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

function clampHazardPos(world, x, y, margin) {
  return {
    x: Math.max(margin, Math.min(world.width - margin, x)),
    y: Math.max(margin, Math.min(world.height - margin, y)),
  };
}

function pickSafeSpot(world, minFromPlayer, maxFromPlayer, margin, existing, minSpacing) {
  const player = world.player;
  for (let attempt = 0; attempt < 12; attempt++) {
    const a = rng.angle();
    const d = rng.range(minFromPlayer, maxFromPlayer);
    const pt = clampHazardPos(world, player.x + Math.cos(a) * d, player.y + Math.sin(a) * d, margin);
    if (Math.hypot(pt.x - player.x, pt.y - player.y) < minFromPlayer * 0.75) continue;
    let clear = true;
    for (const other of existing) {
      if (Math.hypot(other.x - pt.x, other.y - pt.y) < minSpacing) { clear = false; break; }
    }
    if (clear) return pt;
  }
  return clampHazardPos(world, rng.range(margin, world.width - margin), rng.range(margin, world.height - margin), margin);
}

function spawnBiomeHazard(world) {
  const hazards = (world.hazards ??= []);
  const biomeIdx = biomeIndexForWave(Math.max(1, world.wave || 1));

  if (biomeIdx === 0) {
    // Violet Hollow: periodic energy bloom ring that briefly heals player inside.
    const existing = hazards.filter((h) => h.kind === 'bloom-ring');
    world.hazardTimer = 8.5;
    if (existing.length >= 1) return;
    const pt = pickSafeSpot(world, 120, 310, 120, existing, 200);
    hazards.push({
      kind: 'bloom-ring',
      owner: 'biome',
      x: pt.x, y: pt.y,
      r: 86,
      timer: 1.0,
      maxTimer: 1.0,
      activeDuration: 4.2,
      healTick: 0.15,
      phase: 'telegraph',
    });
  } else if (biomeIdx === 1) {
    // Teal Deep: current stream pushing entities along a clearly shown direction.
    const existing = hazards.filter((h) => h.kind === 'current-stream');
    world.hazardTimer = 7.5;
    if (existing.length >= 2) return;
    const pt = pickSafeSpot(world, 110, 340, 165, existing, 210);
    const angle = rng.pick([0, Math.PI, 0.28, Math.PI - 0.28, -0.28, Math.PI + 0.28]);
    hazards.push({
      kind: 'current-stream',
      owner: 'biome',
      x: pt.x, y: pt.y,
      r: 155,
      width: 88,
      angle,
      force: 155,
      timer: 1.0,
      maxTimer: 1.0,
      activeDuration: 6.0,
      phase: 'telegraph',
    });
  } else if (biomeIdx === 2) {
    // Amber Waste: eruption cracks telegraphed 0.8s then active damage zone.
    const existing = hazards.filter((h) => h.kind === 'eruption-crack');
    world.hazardTimer = 5.8;
    if (existing.length >= 2) return;
    const pt = pickSafeSpot(world, 95, 250, 105, existing, 175);
    hazards.push({
      kind: 'eruption-crack',
      owner: 'biome',
      x: pt.x, y: pt.y,
      r: 68,
      angle: rng.angle(),
      damage: 12,
      timer: 0.8,
      maxTimer: 0.8,
      activeDuration: 2.0,
      phase: 'telegraph',
    });
  } else {
    // Crimson Bloom: gravity well pulse telegraphed then pulling toward center.
    const existing = hazards.filter((h) => h.kind === 'gravity-pulse');
    world.hazardTimer = 6.8;
    if (existing.length >= 2) return;
    const pt = pickSafeSpot(world, 150, 320, 150, existing, 235);
    hazards.push({
      kind: 'gravity-pulse',
      owner: 'biome',
      x: pt.x, y: pt.y,
      r: 165,
      force: 175,
      damage: 10,
      timer: 0.9,
      maxTimer: 0.9,
      activeDuration: 3.2,
      phase: 'telegraph',
    });
  }
}

export function updateHazards(world, dt) {
  const hazards = (world.hazards ??= []);
  const player = world.player;

  for (let i = hazards.length - 1; i >= 0; i--) {
    const h = hazards[i];
    h.timer -= dt;

    if (h.phase === 'telegraph') {
      if (h.timer <= 0) {
        h.phase = 'active';
        h.timer = h.activeDuration || 2.5;
        h.maxTimer = h.timer;
        if (h.kind === 'eruption-crack' || h.kind === 'lava-pool') {
          world.shake = Math.min(14, (world.shake || 0) + 3.5);
        }
      }
      continue;
    }

    if (h.phase === 'fade') {
      if (h.timer <= 0) hazards.splice(i, 1);
      continue;
    }

    // Active phase effects.
    if (h.kind === 'bloom-ring') {
      if (!player.dead && Math.hypot(player.x - h.x, player.y - h.y) <= h.r + player.radius * 0.3) {
        h.healTick = (h.healTick ?? 0.25) - dt;
        if (h.healTick <= 0) {
          h.healTick = 0.5;
          if (player.hp < player.maxHp) {
            const gain = Math.min(3, player.maxHp - player.hp);
            player.hp += gain;
            world.addFloater(player.x, player.y - 26, `+${Math.round(gain)}`, '#c4b5fd');
            sound.pickup();
          }
        }
      }
    } else if (h.kind === 'current-stream') {
      const ca = Math.cos(h.angle);
      const sa = Math.sin(h.angle);
      const halfL = h.r;
      const halfW = (h.width || 88) * 0.5;
      const pushEntity = (ent, scale) => {
        const dx = ent.x - h.x;
        const dy = ent.y - h.y;
        const localX = dx * ca + dy * sa;
        const localY = -dx * sa + dy * ca;
        if (Math.abs(localX) <= halfL && Math.abs(localY) <= halfW) {
          const speed = (h.force || 155) * scale;
          ent.x = Math.max(ent.radius, Math.min(world.width - ent.radius, ent.x + ca * speed * dt));
          ent.y = Math.max(ent.radius, Math.min(world.height - ent.radius, ent.y + sa * speed * dt));
        }
      };
      if (!player.dead) pushEntity(player, player.dashTime > 0 ? 0.15 : 1);
      for (const e of world.enemies) pushEntity(e, e.isBoss ? 0.25 : 1.06);
    } else if (h.kind === 'eruption-crack' || h.kind === 'lava-pool') {
      if (!player.dead) {
        const dist = Math.hypot(player.x - h.x, player.y - h.y);
        if (dist < h.r + player.radius * 0.35) {
          const hazardCause = h.kind === 'lava-pool' ? '熔岩池灼烧' : '赤红裂隙喷发';
          damagePlayer(player, h.damage || 12, world, Math.atan2(h.y - player.y, h.x - player.x), hazardCause);
        }
      }
      if (h.kind === 'eruption-crack') {
        for (const e of [...world.enemies]) {
          if (e.isBoss || e.hp <= 0) continue;
          if (Math.hypot(e.x - h.x, e.y - h.y) < h.r + e.radius * 0.4) {
            e.hp -= 8 * dt;
            if (e.hp <= 0) world.killEnemy(e);
          }
        }
      }
    } else if (h.kind === 'gravity-pulse') {
      const pullEntity = (ent, force) => {
        const dx = h.x - ent.x;
        const dy = h.y - ent.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist < h.r && dist > 10) {
          const weight = 0.4 + 0.6 * (1 - dist / h.r);
          ent.x = Math.max(ent.radius, Math.min(world.width - ent.radius, ent.x + (dx / dist) * force * weight * dt));
          ent.y = Math.max(ent.radius, Math.min(world.height - ent.radius, ent.y + (dy / dist) * force * weight * dt));
        }
        return dist;
      };
      if (!player.dead) {
        const dist = pullEntity(player, (h.force || 175) * (player.dashTime > 0 ? 0.15 : 1));
        if (dist < h.r * 0.24) {
          damagePlayer(player, h.damage || 10, world, Math.atan2(h.y - player.y, h.x - player.x), '引力奇点坍缩');
        }
      }
      for (const e of world.enemies) {
        if (!e.isBoss) pullEntity(e, (h.force || 175) * 1.08);
      }
    } else if (h.kind === 'abyss-wave') {
      const u = Math.max(0, Math.min(1, 1 - h.timer / (h.maxTimer || 1.1)));
      h.r = (h.startR || 64) + ((h.endR || 380) - (h.startR || 64)) * u;
      const pushOut = (ent, force) => {
        const dx = ent.x - h.x;
        const dy = ent.y - h.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (Math.abs(dist - h.r) < 26) {
          ent.x = Math.max(ent.radius, Math.min(world.width - ent.radius, ent.x + (dx / dist) * force * dt));
          ent.y = Math.max(ent.radius, Math.min(world.height - ent.radius, ent.y + (dy / dist) * force * dt));
        }
      };
      if (!player.dead) pushOut(player, (h.force || 260) * (player.dashTime > 0 ? 0.15 : 1));
      for (const e of world.enemies) {
        if (!e.isBoss) pushOut(e, (h.force || 260) * 0.7);
      }
    } else if (h.kind === 'boss-rift') {
      h.spawnTick = (h.spawnTick ?? 0.6) - dt;
      if (h.spawnTick <= 0) {
        h.spawnTick = 1.5;
        let liveAdds = 0;
        for (const e of world.enemies) if (!e.isBoss && e.summonedByBoss) liveAdds += 1;
        const cap = h.addCap || 5;
        const distPlayer = Math.hypot(player.x - h.x, player.y - h.y);
        if (liveAdds < cap && world.enemies.length < 26 && distPlayer > 85) {
          const pool = (h.bossPhase || 1) >= 3 ? ['drifter', 'darter', 'weaver'] : ['drifter', 'darter'];
          const child = spawnEnemy(world, rng.pick(pool), h.x, h.y, 1 + (world.wave || 1) * 0.05);
          child.summonedByBoss = true;
        }
      }
    }

    if (h.timer <= 0) {
      if (h.kind === 'abyss-wave') {
        hazards.splice(i, 1);
      } else {
        h.phase = 'fade';
        h.timer = 0.4;
        h.maxTimer = 0.4;
      }
    }
  }

  if (world.state === 'playing' && world.wave > 0) {
    world.hazardTimer = (world.hazardTimer ?? 2.4) - dt;
    if (world.hazardTimer <= 0) spawnBiomeHazard(world);
  }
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
