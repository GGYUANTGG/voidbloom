// Voidbloom tuning: every balance number the game runs on lives here, so the
// feel of a run can be retuned without touching the systems that use it.

export const VIEW = { width: 1280, height: 720 };
// Fixed logical arena: difficulty is identical on every screen size;
// the camera shows a VIEW-sized window into it, letterboxed to fit.
export const ARENA = { width: 1920, height: 1080 };

export const PLAYER = {
  radius: 14,
  speed: 265,
  maxHp: 100,
  dashSpeed: 880,
  dashTime: 0.16,
  dashCooldown: 1.6,
  invulnerableTime: 0.6,
  magnetBase: 150,
  regenBase: 0,
  armorBase: 0,
};

// Explicit animation mass tiers: 0 small, 1 normal, 2 heavy, 3 boss.
// Single source shared by game spawn (enemies.js) and the anim lab so
// lab == game; radius thresholds are only a fallback for unknown kinds.
export const MASS_TIER = {
  darter: 0, weaver: 0, siphon: 0, healer: 0, sniper: 0,
  player: 1, drifter: 1, spitter: 1, prism: 1, rooter: 1,
  splitter: 1, shieldbearer: 1,
  brute: 2,
  boss: 3, 'void-eye': 3, 'abyss-mother': 3, 'magma-beast': 3, 'final-bloom': 3,
};

export const RUN = {
  finalWave: 10,
  bossWaves: [3, 5, 8, 10],
  waveBreather: 2.4,
  xpCurveBase: 6,
  xpCurvePerLevel: 4,
};

// XP to next level: gentle early ramp (4/8/14/20) so the first upgrades
// land inside wave 1-2, then +6/level (continuous with the old curve at L5).
const XP_EARLY = [4, 8, 14, 20];
export function xpNextForLevel(level) {
  const l = Math.max(1, Math.floor(level) || 1);
  return l <= 4 ? XP_EARLY[l - 1] : 20 + (l - 4) * 6;
}

export const BIOMES = [
  { name: 'Violet Abyss', sky: '#120a24', glow: '#8b5cf6', petal: '#c4b5fd', bg: 'bg-violet' },
  { name: 'Azure Deep', sky: '#03141f', glow: '#38bdf8', petal: '#a5f3fc', bg: 'bg-azure' },
  { name: 'Crimson Rift', sky: '#1d1002', glow: '#f59e0b', petal: '#fcd34d', bg: 'bg-crimson' },
  { name: 'Eternal Garden', sky: '#0a0618', glow: '#e879f9', petal: '#f5d0fe', bg: 'bg-garden' },
];

export const BOSS_BY_BIOME = ['void-eye', 'abyss-mother', 'magma-beast', 'final-bloom'];
// Standard run boss order by wave so all four bosses appear in 10 waves.
export const BOSS_BY_WAVE = { 3: 'void-eye', 5: 'abyss-mother', 8: 'magma-beast', 10: 'final-bloom' };

export const STORAGE_KEY = 'voidbloom-best-v1';

export const MAX_ENEMY_HP_SCALE = 8;

/** Whether a wave spawns a boss (every 5 waves in endless mode). */
export function isBossWave(wave, endless = false) {
  if (endless) return wave > 0 && wave % 5 === 0;
  return RUN.bossWaves.includes(wave);
}

/** Linear +21% HP scaling per wave, capped so deep endless waves stay playable. */
export function enemyHpScale(wave) {
  return Math.min(MAX_ENEMY_HP_SCALE, 1 + Math.max(0, wave - 1) * 0.21);
}

/** 0-indexed biome slot (0..3) for a 1-indexed wave number (rotates every 3 waves). */
export function biomeIndexForWave(wave) {
  return Math.floor((Math.max(1, wave || 1) - 1) / 3) % BIOMES.length;
}

/** Biome palette for a 1-indexed wave number (rotates every 3 waves). */
export function biomeForWave(wave) {
  return BIOMES[biomeIndexForWave(wave)];
}
