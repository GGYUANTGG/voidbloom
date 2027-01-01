// Screenshot staging. Opening the game with ?shot=<name>&seed=<n> builds one
// deterministic scene with the game's own systems and renders it, so the
// screenshots in screenshots/ are real renders of the real game — the title,
// a dense mid-run fight, the level-up draft and the boss — never composites.

import { rng } from './random.js?v=20270101d';
import { createPlayer } from './player.js?v=20270101d';
import { giveWeapon, FORMS, resolveFormId } from './weapons.js?v=20270101d';
import { spawnEnemy, spawnBoss } from './enemies.js?v=20270101d';
import { seedAmbient, pushBanner } from './world.js?v=20270101d';
import { rollChoices } from './upgrades.js?v=20270101d';
import { xpNextForLevel } from './config.js?v=20270101d';

function stagePlayer(world, x, y, { hp = 100, level = 1, weapons = [] } = {}) {
  const player = createPlayer(x, y);
  const form = resolveFormId(world.selectedForm);
  const formDef = FORMS[form];
  player.form = form;
  if (formDef.speedBonus) player.speedBonus += formDef.speedBonus;
  player.hp = hp;
  player.level = level;
  player.xpNext = xpNextForLevel(level);
  player.xp = Math.floor(player.xpNext * 0.4);
  for (const [id, weaponLevel] of weapons) {
    const actualId = id === 'pulse' ? formDef.weaponId : id;
    for (let i = 0; i < weaponLevel; i++) giveWeapon(player, actualId);
  }
  player.aimAngle = -0.5;
  world.player = player;
  return player;
}

function scatterEnemies(world, specs, cx, cy, minRadius = 190, maxRadius = 430) {
  for (const kind of specs) {
    const angle = rng.angle();
    const distance = rng.range(minRadius, maxRadius);
    const x = Math.max(50, Math.min(world.width - 50, cx + Math.cos(angle) * distance));
    const y = Math.max(50, Math.min(world.height - 50, cy + Math.sin(angle) * distance));
    spawnEnemy(world, kind, x, y, 1.8);
  }
}

function scatterShards(world, count, cx, cy) {
  for (let i = 0; i < count; i++) {
    const angle = rng.angle();
    const distance = rng.range(60, 380);
    world.shards.push({
      x: cx + Math.cos(angle) * distance,
      y: cy + Math.sin(angle) * distance,
      vx: 0, vy: 0, value: rng.int(1, 3), big: rng.chance(0.25),
    });
  }
}

function stageBullets(world, count) {
  const player = world.player;
  for (let i = 0; i < count; i++) {
    const angle = player.aimAngle + rng.range(-0.4, 0.4);
    const distance = rng.range(60, 330);
    world.bullets.push({
      x: player.x + Math.cos(angle) * distance,
      y: player.y + Math.sin(angle) * distance,
      vx: Math.cos(angle) * 720, vy: Math.sin(angle) * 720,
      radius: 6, damage: 10, pierce: 0, life: 0.8, homing: 0, sprite: 'bullet',
    });
  }
}

export function setupShot(world, name, seed) {
  rng.reseed(seed * 7919 + 13);
  world.enemies = [];
  world.bullets = [];
  world.enemyBullets = [];
  world.shards = [];
  world.pickups = [];
  world.hazards = [];
  world.time = 12;
  seedAmbient(world);

  if (name === 'title') {
    world.state = 'title';
    stagePlayer(world, world.width / 2, Math.max(58, world.height * 0.105), {});
    const kinds = ['drifter', 'weaver', 'darter', 'drifter', 'weaver', 'darter'];
    const rx = world.width * 0.455;
    const ry = world.height * 0.435;
    kinds.forEach((kind, i) => {
      const a = (i / kinds.length) * Math.PI * 2 + 0.35;
      spawnEnemy(world, kind,
        Math.max(36, Math.min(world.width - 36, world.width / 2 + Math.cos(a) * rx)),
        Math.max(36, Math.min(world.height - 36, world.height / 2 + Math.sin(a) * ry)), 1);
    });
    return;
  }

  if (name === 'play') {
    world.state = 'playing';
    world.wave = 6;
    world.score = 8450;
    world.kills = 132;
    world.runTime = 214;
    stagePlayer(world, 430, 400, { hp: 72, level: 7, weapons: [['pulse', 3], ['blades', 2], ['nova', 2]] });
    scatterEnemies(world,
      ['drifter', 'drifter', 'darter', 'darter', 'spitter', 'weaver', 'brute', 'drifter', 'darter', 'spitter', 'weaver', 'drifter', 'darter', 'brute', 'weaver', 'spitter', 'drifter', 'darter'],
      430, 400, 180, 460);
    scatterShards(world, 16, 430, 400);
    stageBullets(world, 7);
    world.particles.burst(700, 300, { count: 16, color: 'drifter', speed: 230 });
    world.particles.burst(300, 520, { count: 10, color: 'bullet', speed: 180 });
    return;
  }

  if (name === 'upgrade') {
    world.state = 'levelup';
    world.wave = 4;
    world.score = 3910;
    world.kills = 74;
    world.runTime = 131;
    stagePlayer(world, 640, 420, { hp: 84, level: 5, weapons: [['pulse', 2], ['blades', 1]] });
    scatterEnemies(world, ['drifter', 'darter', 'spitter', 'weaver', 'drifter', 'darter', 'spitter'],
      640, 420, 260, 470);
    scatterShards(world, 10, 640, 420);
    // Real draft cards (behavior-first copy included), not hand-written stubs.
    world.choices = rollChoices(world.player);
    return;
  }

  if (name === 'boss') {
    world.state = 'playing';
    world.wave = 10;
    world.score = 15230;
    world.kills = 268;
    world.runTime = 402;
    stagePlayer(world, 400, 480, { hp: 58, level: 11, weapons: [['pulse', 4], ['blades', 3], ['nova', 3], ['arc', 2]] });
    const boss = spawnBoss(world);
    boss.x = 790;
    boss.y = 215;
    boss.hp = Math.floor(boss.maxHp * 0.46);
    scatterEnemies(world, ['drifter', 'darter', 'drifter', 'darter', 'weaver', 'spitter'], 790, 215, 150, 320);
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2 + 0.4;
      world.enemyBullets.push({
        x: boss.x + Math.cos(angle) * 120, y: boss.y + Math.sin(angle) * 120,
        vx: Math.cos(angle) * 168, vy: Math.sin(angle) * 168,
        radius: 7, damage: 12, life: 3,
      });
    }
    scatterShards(world, 12, 560, 380);
    stageBullets(world, 6);
    world.particles.burst(700, 330, { count: 18, color: 'boss', speed: 260 });
    return;
  }

  if (name === 'announce') {
    // Announcement stack stress: wave + boss intro + practice + overload at once.
    world.state = 'playing';
    world.mode = 'practice';
    world.wave = 10;
    world.score = 15230;
    world.kills = 268;
    world.runTime = 402;
    stagePlayer(world, 640, 520, { hp: 120, level: 12, weapons: [['pulse', 4], ['blades', 3]] });
    const boss = spawnBoss(world);
    boss.x = 640; boss.y = 300;
    world.banners = [];
    pushBanner(world, 'Wave 10 — Final Bloom', 'Eternal Garden · 练习模式', 2.4);
    pushBanner(world, 'FINAL BLOOM', '练习模式 · 死亡不计纪录', 2.4);
    pushBanner(world, '过载绽放', 'OVERLOAD BLOOM', 1.4);
    for (const b of world.banners) b.life = b.maxLife - 0.3; // past fade-in for the still
    scatterEnemies(world, ['drifter', 'darter', 'weaver'], 640, 420, 260, 420);
    return;
  }

  world.state = 'title';
}
