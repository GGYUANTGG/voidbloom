// The world is one plain state object plus the rules that advance it: wave
// spawning, kills and their rewards, experience shards, hearts, collisions
// and the win/lose edges of a run. Rendering and input live elsewhere.

import { RUN, ARENA, STORAGE_KEY, isBossWave, enemyHpScale, biomeForWave, biomeIndexForWave, xpNextForLevel } from './config.js?v=20270101c';
import {
  resonanceThreshold, addResonanceKind, updateResonance, resetResonance,
  trySpawnPollenCircuit, updatePollenCircuit,
  POLLEN_AOE_DAMAGE, POLLEN_AOE_RADIUS, POLLEN_AOE_KNOCKBACK, POLLEN_HEAL,
} from './resonance.js?v=20270101c';
export { isBossWave, enemyHpScale, biomeForWave, biomeIndexForWave };
import { ParticleField } from './particles.js?v=20270101c';
import { createPlayer, updatePlayer, damagePlayer, playerMagnet } from './player.js?v=20270101c';
import { spawnEnemy, spawnBoss, updateEnemies, damageEnemy } from './enemies.js?v=20270101c';
import { updateWeapons, updateBullets, giveWeapon, COMBAT_FEEL, createAimStats, FORMS, resolveFormId } from './weapons.js?v=20270101c';
import { rng } from './random.js?v=20270101c';
import { sound } from './sound-lazy.js?v=20270101c';
import { updateBuild, SCHOOLS, FUSIONS, evolutionStage, EVOLUTION_NAMES, healPlayer, applyRingKillShield } from './builds.js?v=20270101c';
import { recordRun, CODEX_ENEMIES } from './meta.js?v=20270101c';
import { createTutorialState, updateTutorial } from './tutorial-lazy.js?v=20270101c';
import { L } from './i18n.js?v=20270101c';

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

// Pure FX & kill-feedback timing constants (exported for unit tests).
export const RESONANCE_GOLD_RING = Object.freeze({
  size: 28,
  endSize: 400, // +120px wider than the 280px cyan ring
  life: 0.55,
  width: 4.5,
  color: '#fbbf24',
});

export const KILL_FEEDBACK = Object.freeze({
  partCascadeDelay: 0.060, // 60ms cascade across non-boss death shell parts
  corePartDelay: 0.100,    // core part detaches +100ms late after shell cascade
  xpSpawnDelay: 0.150,     // XP shards pop out 150ms after non-boss death
});

export function createWorld(width, height) {
  return {
    width, height,
    arenaW: ARENA.width, arenaH: ARENA.height, camX: 0, camY: 0,
    state: 'title',
    selectedMode: 'standard',
    selectedForm: 'pulse',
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
    pendingShards: [],
    pickups: [],
    zaps: [],
    floaters: [],
    hazards: [],
    spawnWarnings: [],
    voltTrails: [],
    fireTrails: [],
    spaceRifts: [],
    hazardTimer: 2.4,
    particles: new ParticleField(),
    ambient: [],
    buttons: [],
    choices: [], rerolls: 2, lockedChoice: null,
    wave: 0,
    score: 0,
    kills: 0,
    time: 0,
    runTime: 0,
    shake: 0,
    recoilCamX: 0,
    recoilCamY: 0,
    hitStop: 0,
    killHitStopCd: 0,
    banner: null,
    banners: [],
    hurtArcs: [],
    boss: null,
    spawnQueue: [],
    spawnTimer: 0,
    breather: 0,
    pendingLevels: 0,
    combo: 0, comboTimer: 0, bestCombo: 0, hurtAngle: 0, hurtTimer: 0,
    overload: 0, overloadActive: 0, grazes: 0, perfectDashes: 0,
    resonanceKinds: [], resonanceBlooms: 0, enemySlowTimer: 0,
    resonanceTimer: 0, resonanceCooldown: 0, resonanceClearKinds: [], resonanceClearTimer: 0, resonanceOneAwayShown: false,
    resonanceFlash: 0, resonanceFlashMax: 0.75,
    pollenCircuit: null, pollenCircuitsSpawned: 0, pollenCircuitsCompleted: 0, graftGuarantee: false,
    pollenFlights: [], pollenCounterPop: 0,
    stats: { damageDealt: 0, damageTaken: 0, shotsFired: 0, killsByKind: {}, deathCause: null, levelUps: 0 },
    aimStats: createAimStats(),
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
      text = sanitizeFloaterText(L(String(text ?? '')));
      this.floaters.push({ x, y, text, color, life: 0.8 });
      if (this.floaters.length > 60) this.floaters.shift();
    },

    gainXp(amount) {
      const player = this.player;
      player.xp += amount;
      while (player.xp >= player.xpNext) {
        player.xp -= player.xpNext;
        player.level += 1;
        player.xpNext = xpNextForLevel(player.level);
        this.pendingLevels += 1;
        if (this.stats) this.stats.levelUps += 1;
      }
    },

    killEnemy(enemy, hitAngle = 0, opts = null) {
      if (enemy.hp > 0) return;
      const index = this.enemies.indexOf(enemy);
      if (index === -1) return;
      this.enemies.splice(index, 1);
      this.kills += 1;
      this.combo += 1; this.comboTimer = 3;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      // 生态共鸣 (original mechanic): distinct species inside a decaying
      // streak window (resonance.js). Threshold/window scale by wave;
      // boss 25% HP grants a token kind via damageEnemy.
      if (!enemy.isBoss && enemy.kind) {
        const res = addResonanceKind(this, enemy.kind);
        if (res === 'triggered') this.applyResonanceReward();
        else if (res === 'added' && !this.resonanceOneAwayShown
          && this.resonanceKinds.length === resonanceThreshold(this) - 1) {
          this.resonanceOneAwayShown = true;
          this.addFloater?.(this.player.x, this.player.y - 52, '共鸣还差1种!', '#a5f3fc');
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
        healPlayer(this.player, 1);
      }
      if (this.player.form === 'ring') {
        applyRingKillShield(this.player);
      }
      // Body disassembly: painted parts fly apart, spin and dissolve
      if (enemy.isBoss) {
        // Multi-stage boss disassembly:
        // 1) Uniform partSize + angle 0 + tucked inner overlap keep t=0 pixel-seamless.
        // 2) Core/eye is pushed FIRST so reverse-order drawDeathParts renders it ON TOP,
        //    lingering exposed after the outer shell unzips and peels away.
        // 3) Outer shell sectors hold tension briefly, then cascade outward from hitAngle
        //    with boss-material-specific speed, tangential peel, and flight lifetime.
        const bossDeathKind = ({
          'void-eye': 'boss-eye',
          'magma-beast': 'boss-magma',
          'abyss-mother': 'boss-mother',
        }[enemy.bossKind] || 'boss');
        const partCount = (bossDeathKind === 'boss-magma' || bossDeathKind === 'boss-mother') ? 12 : 14;
        const partSize = enemy.radius * 2.15;
        const coreRatio = bossDeathKind === 'boss-eye' ? 0.36
          : bossDeathKind === 'boss-mother' ? 0.35
          : bossDeathKind === 'boss-magma' ? 0.33
          : 0.34;
        const strikeAngle = Number.isFinite(hitAngle) ? hitAngle : 0;
        const swirlDir = rng.chance(0.5) ? 1 : -1;

        const coreHold = bossDeathKind === 'boss-magma' ? 0.92 : 1.04;
        const coreDissolve = bossDeathKind === 'boss-magma' ? 0.62 : 0.68;
        if (this.deaths.length > 48) this.deaths.splice(0, this.deaths.length - 48);
        this.deaths.push({
          kind: bossDeathKind,
          boss: true,
          role: 'core',
          x: enemy.x, y: enemy.y,
          vx: Math.cos(strikeAngle) * 14,
          vy: Math.sin(strikeAngle) * 14,
          angle: 0,
          spin: swirlDir * rng.range(0.18, 0.34),
          size: partSize,
          coreRatio,
          sector: 0, sectors: 1,
          delay: 0,
          holdTotal: coreHold,
          dissolveLife: coreDissolve,
          life: coreHold + coreDissolve,
          maxLife: coreHold + coreDissolve,
          seed: rng.range(0, Math.PI * 2),
          strikeAngle,
        });

        const baseHold = bossDeathKind === 'boss-magma' ? 0.22 : 0.18;
        const waveSpread = bossDeathKind === 'boss-magma' ? 0.24 : 0.22;
        const peelTangential = bossDeathKind === 'boss' ? 0.34
          : bossDeathKind === 'boss-mother' ? 0.22
          : bossDeathKind === 'boss-eye' ? 0.14
          : 0.08;
        for (let i = 0; i < partCount; i++) {
          const a = ((i + 0.5) / partCount) * Math.PI * 2;
          // Fracture cascade starts on the lethal-hit side and unzips around both flanks.
          const align = 0.5 * (1 - Math.cos(a - strikeAngle));
          const hold = baseHold + align * waveSpread + (i % 2) * 0.025;
          const speed = bossDeathKind === 'boss-magma' ? rng.range(85, 165)
            : bossDeathKind === 'boss-eye' ? rng.range(130, 240)
            : bossDeathKind === 'boss-mother' ? rng.range(80, 175)
            : rng.range(105, 215);
          const tx = -Math.sin(a) * swirlDir;
          const ty = Math.cos(a) * swirlDir;
          const flightLife = bossDeathKind === 'boss-magma' ? rng.range(0.95, 1.18)
            : bossDeathKind === 'boss-mother' ? rng.range(1.0, 1.24)
            : rng.range(0.9, 1.12);
          const spinSign = (i % 2 === 0 ? 1 : -1) * swirlDir;
          this.deaths.push({
            kind: bossDeathKind,
            boss: true,
            role: 'shell',
            x: enemy.x, y: enemy.y,
            vx: (Math.cos(a) + tx * peelTangential) * speed,
            vy: (Math.sin(a) + ty * peelTangential) * speed,
            radialAngle: a,
            angle: 0,
            spin: spinSign * rng.range(0.95, 2.45),
            size: partSize,
            coreRatio,
            sector: i, sectors: partCount,
            delay: hold,
            holdTotal: hold,
            life: flightLife,
            maxLife: flightLife,
            seed: rng.range(0, Math.PI * 2),
          });
        }
      } else {
        if (this.deaths.length > 48) this.deaths.splice(0, this.deaths.length - 48);
        const partCount = enemy.kind === 'brute' ? 9 : 6;
        // Uniform part size + zero initial rotation: sectors tile the intact
        // body at t=0; outer parts cascade over 60ms from hitAngle, while the
        // core lingers +100ms late on top before breaking free.
        const partSize = enemy.radius * 2.0;
        const strikeAngle = Number.isFinite(hitAngle) ? hitAngle : 0;
        this.deaths.push({
          kind: enemy.kind,
          boss: false,
          role: 'core',
          x: enemy.x, y: enemy.y,
          vx: Math.cos(strikeAngle) * rng.range(24, 58),
          vy: Math.sin(strikeAngle) * rng.range(24, 58),
          angle: 0, spin: rng.range(-1.8, 1.8), size: partSize,
          coreRatio: 0.42,
          sector: 0, sectors: 1,
          delay: KILL_FEEDBACK.partCascadeDelay + KILL_FEEDBACK.corePartDelay,
          life: rng.range(0.58, 0.85),
          maxLife: 0.85,
        });
        for (let i = 0; i < partCount; i++) {
          const a = ((i + 0.5) / partCount) * Math.PI * 2;
          const align = 0.5 * (1 - Math.cos(a - strikeAngle));
          const speed = rng.range(40, 190);
          this.deaths.push({
            kind: enemy.kind,
            boss: false,
            role: 'shell',
            x: enemy.x, y: enemy.y,
            vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
            angle: 0, spin: rng.range(-2.6, 2.6), size: partSize,
            sector: i, sectors: partCount,
            delay: align * KILL_FEEDBACK.partCascadeDelay,
            life: rng.range(0.55, 0.95),
            maxLife: 0.95,
          });
        }
      }
      // Unified single material death burst + scaled shake + 30-50ms hitstop on brute/boss only.
      if (!this.fxOff && this.particles && typeof this.particles.deathByMaterial === 'function') {
        this.particles.deathByMaterial(
          enemy.x, enemy.y,
          enemy.isBoss ? 'boss' : enemy.kind,
          enemy.radius,
          hitAngle,
        );
      }
      if (enemy.isBoss) {
        sound.explode();
        this.shake = Math.min(COMBAT_FEEL.shakeCap, (this.shake || 0) + COMBAT_FEEL.shakeBossKill);
        this.hitStop = Math.max(this.hitStop || 0, COMBAT_FEEL.hitStopBoss);
      } else if (enemy.kind === 'brute') {
        sound.explode();
        this.shake = Math.min(COMBAT_FEEL.shakeCap, (this.shake || 0) + COMBAT_FEEL.shakeBruteKill);
        this.hitStop = Math.max(this.hitStop || 0, COMBAT_FEEL.hitStopBrute);
      } else if (enemy.elite) {
        sound.explode();
        this.shake = Math.min(COMBAT_FEEL.shakeCap, (this.shake || 0) + COMBAT_FEEL.shakeBruteKill * 0.7);
        this.hitStop = Math.max(this.hitStop || 0, COMBAT_FEEL.hitStopElite);
      } else {
        if ((this.shake || 0) < COMBAT_FEEL.shakeKillCap) {
          this.shake = Math.min(COMBAT_FEEL.shakeKillCap, (this.shake || 0) + COMBAT_FEEL.shakeKill);
        }
        // Cooldown-gated 1-frame micro-hitstop on normal/crit kills: adds crisp
        // termination weight without ever stuttering during rapid multi-kills.
        if ((this.killHitStopCd || 0) <= 0 && (this.hitStop || 0) <= 0) {
          this.hitStop = opts?.crit ? COMBAT_FEEL.hitStopCritKill : COMBAT_FEEL.hitStopKill;
          this.killHitStopCd = COMBAT_FEEL.hitStopKillCooldown;
        }
      }
      let remaining = enemy.xp;
      while (remaining > 0) {
        const value = Math.min(remaining, rng.int(1, 3));
        remaining -= value;
        const angle = rng.angle();
        const shard = {
          x: enemy.x, y: enemy.y,
          vx: Math.cos(angle) * rng.range(30, 120),
          vy: Math.sin(angle) * rng.range(30, 120),
          value, big: value >= 3, age: 0,
        };
        if (enemy.isBoss) {
          this.shards.push(shard);
        } else {
          this.pendingShards = this.pendingShards || [];
          shard.delay = KILL_FEEDBACK.xpSpawnDelay;
          this.pendingShards.push(shard);
        }
      }
      if (enemy.kind === 'brute') {
        const splitScale = enemyHpScale(this.wave);
        spawnEnemy(this, 'darter', enemy.x - 18, enemy.y, splitScale);
        spawnEnemy(this, 'darter', enemy.x + 18, enemy.y, splitScale);
      }
      if (enemy.kind === 'rooter') {
        for (const h of this.hazards || []) {
          if (h.kind === 'root-snare' && h.owner === enemy && h.phase !== 'fade') {
            h.phase = 'fade'; h.timer = 0.3; h.maxTimer = 0.3;
          }
        }
      }
      if (enemy.kind === 'splitter' && !enemy.splitChild) {
        // Matches Codex: splits into 2 smaller splitters.
        const splitScale = enemyHpScale(this.wave) * 0.6;
        for (let i = 0; i < 2; i++) {
          const offset = i === 0 ? -20 : 20;
          const child = spawnEnemy(this, 'splitter', enemy.x + offset, enemy.y + (i === 0 ? -8 : 8), splitScale);
          child.splitChild = true;
          child.radius = 11;
        }
      }
      if (enemy.elite === 'explosive') {
        const p = this.player;
        const blastR = 115;
        if (!this.fxOff && this.particles) {
          this.particles.spawn({
            x: enemy.x, y: enemy.y, life: 0.34, size: 16, endSize: blastR,
            width: 4, kind: 'ring', color: '#fb923c', additive: true,
          });
        }
        sound.explode();
        if (!p.dead && Math.hypot(p.x - enemy.x, p.y - enemy.y) < blastR + p.radius) {
          damagePlayer(p, 18, this, Math.atan2(enemy.y - p.y, enemy.x - p.x), '自爆精英 爆炸');
          this.addFloater(enemy.x, enemy.y - 30, '自爆 -18!', '#fb923c');
        } else {
          this.addFloater(enemy.x, enemy.y - 30, '爆炸!', '#fb923c');
        }
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          this.enemyBullets.push({
            x: enemy.x, y: enemy.y, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200,
            radius: 6, damage: 10, life: 1.6, source: '自爆精英 破片',
          });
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
        else {
          const sub = this.enemies.length > 0 ? '清除剩余敌人以进入下一波' : 'Wave cleared';
          pushBanner(this, 'The Bloom recoils…', L(sub), 2.2);
        }
      }
    },

    // Resonance bloom reward: heal + field slow + shard vacuum + overload.
    // Every trigger gets a central banner (refreshed in place, no spam queue)
    // plus a soft cyan screen vignette pulse; first trigger keeps brief slowmo.
    applyResonanceReward() {
      this.resonanceBlooms += 1;
      this.enemySlowTimer = 2.5;
      healPlayer(this.player, 8);
      this.overload = Math.min(100, this.overload + 10);
      for (const shard of this.shards || []) shard.homingToPlayer = true;
      this.addFloater?.(this.player.x, this.player.y - 40, '生态共鸣!', '#a5f3fc');
      this.resonanceFlash = 0.75;
      this.resonanceFlashMax = 0.75;
      if (this.resonanceBlooms === 1) {
        this.hitStop = Math.max(this.hitStop || 0, 0.35);
        pushBanner(this, L('生态共鸣!'), L('不同物种连杀触发:回血·减速·吸晶·过载+10'), 1.8);
      } else {
        pushBanner(this, L('生态共鸣!'), L('回血 · 减速 · 吸晶 · 过载+10'), 1.1);
      }
      if (!this.fxOff && this.particles) {
        this.particles.spawn({
          x: this.player.x, y: this.player.y, life: 0.45, size: 24, endSize: 280,
          width: 3.5, kind: 'ring', color: '#a5f3fc', additive: true,
        });
        this.particles.spawn({
          x: this.player.x, y: this.player.y,
          life: RESONANCE_GOLD_RING.life,
          size: RESONANCE_GOLD_RING.size,
          endSize: RESONANCE_GOLD_RING.endSize,
          width: RESONANCE_GOLD_RING.width,
          kind: 'ring',
          color: RESONANCE_GOLD_RING.color,
          additive: true,
        });
      }
      const circuit = trySpawnPollenCircuit(this);
      if (circuit) {
        pushBanner(this, L('花粉回路!'), L('7秒内收集3处花粉：范围爆发 · 回血 · 必出嫁接'), 1.8);
        if (!this.fxOff && this.particles) {
          for (const node of circuit.nodes) {
            this.particles.spawn({
              x: node.x, y: node.y, life: 0.42, size: 12, endSize: 64,
              width: 3, kind: 'ring', color: '#fbbf24', additive: true,
            });
          }
        }
      }
      sound.fusion?.();
      updateTutorial(this, 0, 'resonance');
    },

    // Pollen Circuit completion reward: 60 AoE damage + knockback to nearby
    // enemies, heal 6 HP, and arm graftGuarantee for the next upgrade draft.
    applyPollenCircuitReward(circuit = null) {
      const p = this.player;
      this.graftGuarantee = true;
      healPlayer(p, POLLEN_HEAL);
      for (const enemy of [...this.enemies]) {
        if (enemy.hp <= 0) continue;
        const d = Math.hypot(enemy.x - p.x, enemy.y - p.y);
        if (d < POLLEN_AOE_RADIUS + (enemy.radius || 0)) {
          const a = Math.atan2(enemy.y - p.y, enemy.x - p.x);
          const killed = damageEnemy(this, enemy, POLLEN_AOE_DAMAGE, a, POLLEN_AOE_KNOCKBACK);
          this.addFloater?.(enemy.x, enemy.y - (enemy.radius || 16) - 8, `${POLLEN_AOE_DAMAGE}`, '#fcd34d');
          if (killed) this.killEnemy(enemy, a);
        }
      }
      this.addFloater?.(p.x, p.y - 42, '花粉爆发! 嫁接就绪', '#fcd34d');
      pushBanner(this, L('花粉回路完成!'), L('范围爆发 · 回复6生命 · 下次升级必出嫁接卡'), 1.5);
      if (!this.fxOff && this.particles) {
        this.particles.burst(p.x, p.y, { count: 36, color: 'player', speed: 380, size: 16 });
        this.particles.spawn({
          x: p.x, y: p.y, life: 0.42, size: 24, endSize: POLLEN_AOE_RADIUS,
          width: 4.5, kind: 'ring', color: '#fbbf24', additive: true,
        });
        if (circuit?.nodes) {
          for (const node of circuit.nodes) {
            this.particles.spawn({
              x: node.x, y: node.y, life: 0.3, size: 10, endSize: 54,
              width: 3, kind: 'ring', color: '#fde047', additive: true,
            });
          }
        }
      }
      this.shake = Math.min(COMBAT_FEEL.shakeCap, (this.shake || 0) + 6);
      sound.evolve?.();
      updateTutorial(this, 0, 'pollen');
    },

    releaseOverload() {
      if (this.overload < 100 || this.state !== 'playing') return false;
      this.overload = 0;
      this.overloadActive = 3.0;
      const p = this.player;
      const hasSupernova = Boolean(p.build?.abilities.has('supernova'));
      const radius = hasSupernova ? 340 * 1.6 : 340;
      const dmgMul = hasSupernova ? 1.6 : 1;
      this.enemyBullets.length = 0;
      for (const enemy of [...this.enemies]) {
        if (enemy.hp <= 0) continue;
        const d = Math.hypot(enemy.x - p.x, enemy.y - p.y);
        if (d < radius + enemy.radius) {
          const a = Math.atan2(enemy.y - p.y, enemy.x - p.x);
          const dmg = (enemy.isBoss ? 120 : 90) * dmgMul;
          const killed = damageEnemy(this, enemy, dmg, a, 520);
          this.addFloater(enemy.x, enemy.y - enemy.radius - 8, `${Math.round(dmg)}`, hasSupernova ? '#fb923c' : '#fde047');
          if (killed) this.killEnemy(enemy, a);
        }
      }
      if (!this.fxOff && this.particles) {
        this.particles.burst(p.x, p.y, {
          count: hasSupernova ? 110 : 80,
          color: hasSupernova ? 'brute' : 'player',
          speed: hasSupernova ? 620 : 520,
          size: hasSupernova ? 24 : 20,
        });
        this.particles.spawn({
          x: p.x, y: p.y, life: 0.42, size: 28, endSize: radius,
          width: hasSupernova ? 6 : 4, kind: 'ring',
          color: hasSupernova ? '#fb923c' : '#f0abfc', additive: true,
        });
      }
      this.shake = Math.min(COMBAT_FEEL.shakeCap, (this.shake || 0) + 10);
      pushBanner(this, L(hasSupernova ? '超新星过载' : '过载绽放'), L(hasSupernova ? 'SUPERNOVA BLOOM' : 'OVERLOAD BLOOM'), 1.4);
      updateTutorial(this, 0, 'overload');
      sound.explode();
      return true;
    },

    finishRun(won) {
      if (this.state === 'win' || this.state === 'over') return;
      if (won && this.endless) return;
      this.laser = null;
      this.muzzleFlash = null;
      this.aimAssistTarget = null;
      this.firing = false;
      this.resonanceFlash = 0;
      this.buildSummary = formatBuildSummary(this.player);
      if (this.mode === 'practice') {
        this.newlyUnlocked = [];
        this.state = won ? 'win' : 'over';
        if (won) sound.victory();
        else sound.defeat();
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
          skipRunCount: Boolean(this._endlessContinuation),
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

// Sanitize floater strings so any standalone decimal number is rounded to an
// integer (preserving leading +/- signs and suffixes like crit '!').
export function sanitizeFloaterText(text) {
  const str = String(text ?? '');
  return str.replace(/([+-]?)(\d+\.\d+)/g, (_, sign, num) => {
    const rounded = Math.round(Number(num));
    if (rounded === 0 && sign === '-') return '0';
    return `${sign}${rounded}`;
  });
}

// Clear all transient combat objects and FX state across run transitions
// (startRun, endless continuation, resetTitleScene).
export function clearTransientCombatState(world) {
  world.bullets = [];
  world.enemyBullets = [];
  world.laser = null;
  world.zaps = [];
  world.floaters = [];
  world.hazards = [];
  world.wells = [];
  world.funnels = [];
  world.summons = [];
  world.spaceRifts = [];
  world.voltTrails = [];
  world.fireTrails = [];
  world.spawnWarnings = [];
  world.deaths = [];
  world.pendingShards = [];
  world.hurtArcs = [];
  world.hurtTimer = 0;
  world.banner = null;
  world.banners = [];
  world.resonanceFlash = 0;
  world.pollenCircuit = null;
  world.pollenFlights = [];
  world.pollenCounterPop = 0;
  world.aimAssistTarget = null;
  world.muzzleFlash = null;
  world.petalCharge = 0;
  world.firing = false;
  world.justFired = false;
  world.justFiredCount = 0;
  world.hitStop = 0;
  world.killHitStopCd = 0;
  world.shake = 0;
  world.recoilCamX = 0;
  world.recoilCamY = 0;
  world.particles?.clear?.();
}

// Announcement queue: up to 3 banners stack vertically (hud.js), extras wait
// their turn instead of overwriting/overlapping the current one. Identical
// text refreshes in place rather than stacking a duplicate.
export function pushBanner(world, text, sub = '', life = 2.4) {
  world.banners = world.banners || [];
  const existing = world.banners.find((b) => b.text === text);
  if (existing) { existing.sub = sub; existing.life = Math.max(existing.life, life); existing.maxLife = Math.max(existing.maxLife || life, life); }
  else world.banners.push({ text, sub, life, maxLife: life });
  world.banner = world.banners[0] || null;
  return world.banner;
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
  const startWave = mode === 'practice' && [1, 3, 5, 8, 10].includes(requestedWave) ? requestedWave : 1;

  const form = resolveFormId(options.form || world.selectedForm || 'pulse');
  const formDef = FORMS[form];
  const formWeaponId = formDef.weaponId;
  world.player = createPlayer(world.arenaW / 2, world.arenaH / 2);
  world.player.form = form;
  if (formDef.speedBonus) world.player.speedBonus += formDef.speedBonus;
  if (form === 'ring') world.player.build.shield = 10;
  world.camX = Math.max(0, Math.min(world.arenaW - world.width, world.player.x - world.width / 2));
  world.camY = Math.max(0, Math.min(world.arenaH - world.height, world.player.y - world.height / 2));
  // Form weapon rides alongside the pulse blaster; pulse form starts at
  // pulse Lv2 instead of a second weapon (sim: replacement-only prism/ring
  // cleared 0-10% vs pulse 45-70%, a fake choice).
  giveWeapon(world.player, 'pulse');
  if (form === 'pulse') giveWeapon(world.player, 'pulse');
  else giveWeapon(world.player, formWeaponId);
  world.enemies = [];
  world.shards = [];
  world.pickups = [];
  clearTransientCombatState(world);
  world.hazardTimer = 2.4;
  world.wave = 0;
  world.score = 0;
  world.kills = 0;
  world.runTime = 0;
  world.boss = null;
  world.pendingLevels = 0;
  world.choices = [];
  world.lockedChoice = null;
  world.rerolls = 2;
  world.combo = 0; world.comboTimer = 0; world.bestCombo = 0;
  world.overload = 0; world.overloadActive = 0; world.grazes = 0; world.perfectDashes = 0;
  resetResonance(world); world.resonanceBlooms = 0; world.enemySlowTimer = 0;
  world.hurtAngle = 0;
  world._endlessContinuation = false;
  world.stats = { damageDealt: 0, damageTaken: 0, shotsFired: 0, killsByKind: {}, deathCause: null, levelUps: 0 };
  world.aimStats = createAimStats();
  world.runRecorded = false;
  world._recordedSnapshot = null;
  world.newlyUnlocked = [];
  world.buildSummary = '';
  world.bossKills = 0;
  world.bossesSeen = {};
  world.enemiesSeen = {};
  world.practiceDied = false;

  if (mode === 'practice') {
    if (startWave === 3) {
      world.player.level = 4;
      world.player.xpNext = xpNextForLevel(4);
      world.player.maxHp = 110; world.player.hp = 110;
      giveWeapon(world.player, formWeaponId);
      world.pendingLevels = 1;
    } else if (startWave === 8) {
      world.player.level = 9;
      world.player.xpNext = xpNextForLevel(9);
      world.player.maxHp = 135; world.player.hp = 135;
      world.player.damageBonus = 0.22;
      giveWeapon(world.player, formWeaponId); giveWeapon(world.player, formWeaponId);
      giveWeapon(world.player, 'nova'); giveWeapon(world.player, 'blades');
      world.pendingLevels = 2;
    } else if (startWave === 5) {
      world.player.level = 6;
      world.player.xpNext = xpNextForLevel(6);
      world.player.maxHp = 120;
      world.player.hp = 120;
      world.player.damageBonus = 0.15;
      giveWeapon(world.player, formWeaponId);
      giveWeapon(world.player, formWeaponId);
      giveWeapon(world.player, 'blades');
      world.pendingLevels = 2;
    } else if (startWave === 10) {
      world.player.level = 12;
      world.player.xpNext = xpNextForLevel(12);
      world.player.maxHp = 150;
      world.player.hp = 150;
      world.player.damageBonus = 0.30;
      world.player.critChance = 0.15;
      giveWeapon(world.player, formWeaponId);
      giveWeapon(world.player, formWeaponId);
      giveWeapon(world.player, formWeaponId);
      giveWeapon(world.player, 'nova');
      giveWeapon(world.player, 'nova');
      giveWeapon(world.player, 'blades');
      giveWeapon(world.player, 'blades');
      giveWeapon(world.player, 'arc');
      world.pendingLevels = 3;
    }
  }

  world._wantTutorial = !(options.skipTutorial || mode === 'practice');
  world._tutorialSkipped = false;
  world.tutorial = world._wantTutorial ? createTutorialState(world) : null;
  world.state = 'playing';
  beginWave(world, startWave);
}

export function beginWave(world, wave) {
  world.wave = wave;
  const biomeIdx = biomeIndexForWave(wave);
  const biome = biomeForWave(wave);
  sound.setBiome?.(biomeIdx);
  const bossWave = isBossWave(wave, world.endless);
  world.hazards = [];
  world.spawnWarnings = [];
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
  sub += ` · 共鸣 ${resonanceThreshold(world)} 种`;
  if (bossWave) {
    const boss = spawnBoss(world);
    pushBanner(world, `Wave ${wave} — ${boss.bossName || 'The Hollow Bloom'}`, L(sub), 2.4);
    for (let i = 0; i < 4 + wave / 2; i++) world.spawnQueue.push(rng.pick(['drifter', 'darter']));
  } else {
    pushBanner(world, `Wave ${wave}`, L(sub), 2.4);
    const count = 7 + wave * 3;
    // Wave 1 teaches movement/shooting first: slow drifters up front, the
    // first darter only deep in the queue (and time-gated in updateWorld).
    const kinds = wave === 1 ? ['drifter'] : ['drifter', 'drifter', 'darter'];
    if (wave >= 2) kinds.push('spitter', 'darter');
    if (wave >= 3) kinds.push('weaver');
    if (wave >= 4) kinds.push('brute', 'spitter', 'rooter');
    if (wave >= 5) kinds.push('splitter', 'siphon');
    if (wave >= 6) kinds.push('prism', 'shieldbearer');
    if (wave >= 7) kinds.push('brute', 'weaver', 'healer');
    if (wave >= 8) kinds.push('sniper', 'prism');
    for (let i = 0; i < count; i++) {
      // Wave 1: darters sit at queue positions 4-6 so the player meets
      // drifters first, then the charger while the field is still thin.
      if (wave === 1 && i >= 3 && i <= 5) world.spawnQueue.push('darter');
      else world.spawnQueue.push(rng.pick(kinds));
    }
  }
  // First contact is delayed on wave 1 so a new player can read the tutorial
  // hint and find the sticks before anything reaches them.
  world.spawnTimer = wave === 1 && world.mode !== 'practice' ? 1.6 : 0.5;
  world.breather = 0;
}

function spawnFromEdge(world, kind) {
  // Spawn on a ring around the player (just outside the camera view),
  // clamped into the fixed arena, so pressure is screen-size independent.
  const p = world.player;
  let x = p.x, y = p.y;
  for (let tries = 0; tries < 12; tries++) {
    const a = rng.angle();
    const d = rng.range(620, 780);
    x = Math.max(30, Math.min(world.arenaW - 30, p.x + Math.cos(a) * d));
    y = Math.max(30, Math.min(world.arenaH - 30, p.y + Math.sin(a) * d));
    if (Math.hypot(x - p.x, y - p.y) >= 480) break;
  }
  const hpScale = enemyHpScale(world.wave);
  const elite = world.wave >= 4 && rng.chance(0.07)
    ? rng.pick(['swift', 'armored', 'vampiric', 'explosive', 'shielded', 'giant']) : null;
  world.spawnWarnings = world.spawnWarnings || [];
  world.spawnWarnings.push({ kind, x, y, hpScale, elite, timer: 0.6, maxTimer: 0.6 });
}

export function updateWorld(world, input, dt) {
  const realDt = dt;
  if (world.hitStop > 0) {
    world.hitStop -= dt;
    dt *= 0.12;
  }
  // Decay previous frame's shake and directional screen kick BEFORE this
  // tick's weapons/hits apply new impulses, so shot/hit kicks render at full
  // peak on the event frame instead of decaying away before first draw.
  world.shake = Math.max(0, (world.shake || 0) - dt * 22);
  if (world.recoilCamX || world.recoilCamY) {
    const kickDecay = Math.exp(-realDt * COMBAT_FEEL.recoilKickDecay);
    world.recoilCamX *= kickDecay;
    world.recoilCamY *= kickDecay;
    if (Math.abs(world.recoilCamX) < 0.05) world.recoilCamX = 0;
    if (Math.abs(world.recoilCamY) < 0.05) world.recoilCamY = 0;
  }
  if (world.killHitStopCd > 0) {
    world.killHitStopCd = Math.max(0, world.killHitStopCd - realDt);
  }
  world.time += dt;
  world.runTime += dt;
  const player = world.player;

  if (world.spawnWarnings && world.spawnWarnings.length > 0) {
    for (let i = world.spawnWarnings.length - 1; i >= 0; i--) {
      const w = world.spawnWarnings[i];
      w.timer -= dt;
      if (w.timer <= 0) {
        world.spawnWarnings.splice(i, 1);
        spawnEnemy(world, w.kind, w.x, w.y, w.hpScale, w.elite);
      }
    }
  }

  if (world.spawnQueue.length > 0) {
    world.spawnTimer -= dt;
    if (world.spawnTimer <= 0) {
      // Early ramp: wave 1 trickles (first upgrade lands ~30s for a human),
      // wave 2 still gentle, then the normal cadence.
      // Wave 2 interval splits: gentle first half, tighter second half.
      world.spawnTimer = world.wave === 1 ? 1.9
        : world.wave === 2 ? (world.spawnQueue.length > 6 ? 1.7 : 1.25)
        : Math.max(0.34, 1.05 - world.wave * 0.06);
      // Darter gate: hold the queue (don't convert) until 12s so the
      // queue positions 4-6 actually deliver darters right at the gate.
      if (world.spawnQueue[0] === 'darter' && world.runTime < 12 && world.wave === 1) {
        world.spawnTimer = Math.max(0.05, 12 - world.runTime);
      } else {
        spawnFromEdge(world, world.spawnQueue.shift());
      }
    }
  } else if (world.enemies.length === 0 && (!world.spawnWarnings || world.spawnWarnings.length === 0) && world.state === 'playing') {
    world.breather += dt;
    for (const shard of world.shards) shard.homingToPlayer = true;
    if (world.breather > RUN.waveBreather) {
      if (!world.endless && world.wave >= RUN.finalWave) world.finishRun(true);
      else beginWave(world, world.wave + 1);
    }
  }

  // justFired is NOT cleared per sim step: at <60fps several steps run
  // before one draw, and clearing here dropped the recoil impulse before
  // art.js could consume it. art.js (draw) is the sole consumer.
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
      // Early contact hits are softened (wave 1 half, wave 2 three-quarter)
      // so a surround in the first minute cannot melt a new player.
      const contactMul = world.wave <= 1 ? 0.5 : world.wave === 2 ? 0.75 : 1;
      // Same-enemy contact cooldown: one body cannot re-hit every i-frame
      // expiry; separation knockback (enemy 140 / player 90) opens a gap —
      // the enemy gets shoved off, the player keeps footing.
      if (enemy.damage > 0 && (enemy.contactCd || 0) <= 0 && damagePlayer(player, Math.max(1, Math.round(enemy.damage * contactMul)), world, Math.atan2(enemy.y - player.y, enemy.x - player.x), `${enemyDisplayName(enemy)} 撞击`)) {
        enemy.contactCd = 0.8;
        const cd = Math.max(1, distance);
        const ux = (player.x - enemy.x) / cd, uy = (player.y - enemy.y) / cd;
        player.knockX = (player.knockX || 0) + ux * 90;
        player.knockY = (player.knockY || 0) + uy * 90;
        if (!enemy.isBoss) {
          enemy.knockX -= ux * 140;
          enemy.knockY -= uy * 140;
        }
        if (enemy.elite === 'vampiric' && enemy.hp > 0) {
          const heal = Math.max(6, Math.round(enemy.maxHp * 0.15));
          enemy.hp = Math.min(enemy.maxHp, enemy.hp + heal);
          world.addFloater(enemy.x, enemy.y - enemy.radius - 10, `+${Math.round(heal)} 吸血`, '#f43f5e');
        }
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
      const grazeGain = player.build?.abilities.has('event_horizon') ? 8 : 4;
      world.overload = Math.min(100, world.overload + grazeGain);
      world.addFloater(player.x, player.y - 30, `擦弹 +${Math.round(grazeGain)}`, '#7df9ff');
    }
    if (bd < bullet.radius + player.radius - 2) {
      // Perfect dash: strictly once per dash (player.dashPerfectUsed) and 50% CD refund (min 0.45s) to prevent infinite dash chaining.
      if (player.dashTime > 0 && !player.dashPerfectUsed && !bullet.perfectCounted) {
        bullet.perfectCounted = true;
        player.dashPerfectUsed = true;
        world.perfectDashes += 1;
        world.overload = Math.min(100, world.overload + 12);
        player.dashCooldown = Math.max(0.45, player.dashCooldown * 0.5);
        world.addFloater(player.x, player.y - 42, '完美冲刺!', '#ffd166');
      }
      world.enemyBullets.splice(i, 1);
      const hurtOk = damagePlayer(player, bullet.damage, world, Math.atan2(-bullet.vy, -bullet.vx), bullet.source || '敌方弹幕');
      if (hurtOk && bullet.owner && bullet.owner.elite === 'vampiric' && bullet.owner.hp > 0) {
        const heal = Math.max(6, Math.round(bullet.owner.maxHp * 0.15));
        bullet.owner.hp = Math.min(bullet.owner.maxHp, bullet.owner.hp + heal);
        world.addFloater(bullet.owner.x, bullet.owner.y - bullet.owner.radius - 10, `+${Math.round(heal)} 吸血`, '#f43f5e');
      }
      if (player.dead) {
        world.particles.burst(player.x, player.y, { count: 60, color: 'player', speed: 340, size: 18 });
        world.finishRun(false);
        return;
      }
    }
  }

  if (world.pendingShards && world.pendingShards.length > 0) {
    const waveClear = world.spawnQueue.length === 0 && world.enemies.length === 0
      && (!world.spawnWarnings || world.spawnWarnings.length === 0);
    for (let i = world.pendingShards.length - 1; i >= 0; i--) {
      const shard = world.pendingShards[i];
      shard.delay -= realDt;
      if (shard.delay <= 0) {
        world.pendingShards.splice(i, 1);
        delete shard.delay;
        if (waveClear) shard.homingToPlayer = true;
        world.shards.push(shard);
      }
    }
  }

  const magnet = playerMagnet(player);
  for (let i = world.shards.length - 1; i >= 0; i--) {
    const shard = world.shards[i];
    const dx = player.x - shard.x;
    const dy = player.y - shard.y;
    const distance = Math.hypot(dx, dy) || 1;
    // Crystals left unpicked for 3s fly home on their own — no XP stranded
    // across the arena forcing a risky detour.
    shard.age = (shard.age || 0) + dt;
    if (shard.age >= 3) shard.homingToPlayer = true;
    if (shard.homingToPlayer) {
      shard.vx = (dx / distance) * 580;
      shard.vy = (dy / distance) * 580;
    } else if (distance < magnet) {
      const pull = 620 * (1 - distance / (magnet + 40));
      shard.vx += (dx / distance) * pull * dt * 4;
      shard.vy += (dy / distance) * pull * dt * 4;
      shard.vx *= Math.max(0, 1 - 3.2 * dt);
      shard.vy *= Math.max(0, 1 - 3.2 * dt);
    } else {
      shard.vx *= Math.max(0, 1 - 3.2 * dt);
      shard.vy *= Math.max(0, 1 - 3.2 * dt);
    }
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
      // Siphon ability cost: heart pickups restore 30% less HP (15 vs 22).
      const healAmt = player.build?.abilities.has('siphon') ? 15 : 22;
      healPlayer(player, healAmt);
      world.addFloater(player.x, player.y - 26, `+${Math.round(healAmt)}`, '#86efac');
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
  if (world.banners?.length) {
    for (let i = Math.min(3, world.banners.length) - 1; i >= 0; i--) {
      world.banners[i].life -= realDt;
      if (world.banners[i].life <= 0) world.banners.splice(i, 1);
    }
    world.banner = world.banners[0] || null;
  } else if (world.banner) {
    world.banner.life -= realDt;
    if (world.banner.life <= 0) world.banner = null;
  }
  if (world.resonanceFlash > 0) {
    world.resonanceFlash = Math.max(0, world.resonanceFlash - realDt);
  }
  if (world.hurtArcs?.length) {
    for (let i = world.hurtArcs.length - 1; i >= 0; i--) {
      world.hurtArcs[i].life -= dt;
      if (world.hurtArcs[i].life <= 0) world.hurtArcs.splice(i, 1);
    }
  }
  if (world.comboTimer > 0) {
    world.comboTimer -= dt;
    if (world.comboTimer <= 0) world.combo = 0; // resonance window is decoupled
  }
  updateResonance(world, dt);
  if (world.pollenCounterPop > 0) {
    world.pollenCounterPop = Math.max(0, world.pollenCounterPop - realDt);
  }
  if (world.pollenFlights?.length) {
    for (let i = world.pollenFlights.length - 1; i >= 0; i--) {
      const fl = world.pollenFlights[i];
      fl.t = (fl.t || 0) + dt;
      if (fl.t >= (fl.dur || 0.45)) {
        world.pollenFlights.splice(i, 1);
        world.pollenCounterPop = 0.35;
      }
    }
  }
  const pollenRes = updatePollenCircuit(world, dt);
  if (pollenRes.collected.length > 0) {
    const collectedCount = pollenRes.circuit?.collectedCount || 1;
    world.pollenFlights = world.pollenFlights || [];
    for (const node of pollenRes.collected) {
      world.pollenFlights.push({
        x0: node.x, y0: node.y, t: 0, dur: 0.45, count: collectedCount,
      });
    }
    sound.pollen?.(collectedCount);
  }
  if (pollenRes.completed) {
    world.applyPollenCircuitReward(pollenRes.circuit);
  } else if (pollenRes.collected.length > 0) {
    for (const node of pollenRes.collected) {
      world.addFloater?.(node.x, node.y - 22, `花粉 ${pollenRes.circuit.collectedCount}/3`, '#fde68a');
      if (!world.fxOff && world.particles) {
        world.particles.spawn({
          x: node.x, y: node.y, life: 0.28, size: 12, endSize: 56,
          width: 3, kind: 'ring', color: '#fbbf24', additive: true,
        });
      }
    }
  }
  if (world.overloadActive > 0) world.overloadActive = Math.max(0, world.overloadActive - dt);
  if (world.hurtTimer > 0) world.hurtTimer = Math.max(0, world.hurtTimer - dt);
}

function clampHazardPos(world, x, y, margin) {
  return {
    x: Math.max(margin, Math.min(world.arenaW - margin, x)),
    y: Math.max(margin, Math.min(world.arenaH - margin, y)),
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
  return clampHazardPos(world, rng.range(margin, world.arenaW - margin), rng.range(margin, world.arenaH - margin), margin);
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
    if (h.kind === 'root-snare') {
      if (!player.dead && player.dashTime <= 0) {
        const dist = Math.hypot(player.x - h.x, player.y - h.y);
        if (dist < h.r + player.radius * 0.4) {
          player.rootSlowTimer = Math.max(player.rootSlowTimer || 0, 0.35);
          h.hitCd = (h.hitCd || 0) - dt;
          if (h.hitCd <= 0) {
            h.hitCd = 0.85;
            damagePlayer(player, h.damage || 8, world, Math.atan2(h.y - player.y, h.x - player.x), '扎根者 根须缠绕');
          }
        }
      }
    } else if (h.kind === 'bloom-ring') {
      if (!player.dead && Math.hypot(player.x - h.x, player.y - h.y) <= h.r + player.radius * 0.3) {
        h.healTick = (h.healTick ?? 0.25) - dt;
        if (h.healTick <= 0) {
          h.healTick = 0.5;
          if (player.hp < player.maxHp || player.build?.abilities.has('blood_shield')) {
            const gain = healPlayer(player, 3);
            if (gain > 0) {
              world.addFloater(player.x, player.y - 26, `+${Math.round(gain)}`, '#c4b5fd');
              sound.pickup();
            }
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
          ent.x = Math.max(ent.radius, Math.min(world.arenaW - ent.radius, ent.x + ca * speed * dt));
          ent.y = Math.max(ent.radius, Math.min(world.arenaH - ent.radius, ent.y + sa * speed * dt));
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
            if (damageEnemy(world, e, 8 * dt, 0, 0)) world.killEnemy(e, 0);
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
          ent.x = Math.max(ent.radius, Math.min(world.arenaW - ent.radius, ent.x + (dx / dist) * force * weight * dt));
          ent.y = Math.max(ent.radius, Math.min(world.arenaH - ent.radius, ent.y + (dy / dist) * force * weight * dt));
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
          ent.x = Math.max(ent.radius, Math.min(world.arenaW - ent.radius, ent.x + (dx / dist) * force * dt));
          ent.y = Math.max(ent.radius, Math.min(world.arenaH - ent.radius, ent.y + (dy / dist) * force * dt));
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

export function updateCamera(world, dt) {
  const p = world.player;
  const tx = Math.max(0, Math.min(world.arenaW - world.width, p.x - world.width / 2));
  const ty = Math.max(0, Math.min(world.arenaH - world.height, p.y - world.height / 2));
  const k = 1 - Math.exp(-dt * 6);
  world.camX += (tx - world.camX) * k;
  world.camY += (ty - world.camY) * k;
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
