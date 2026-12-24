// Voidbloom tuning: every balance number the game runs on lives here, so the
// feel of a run can be retuned without touching the systems that use it.

export const VIEW = { width: 1280, height: 720 };

export const PLAYER = {
  radius: 14,
  speed: 265,
  maxHp: 100,
  dashSpeed: 880,
  dashTime: 0.16,
  dashCooldown: 1.6,
  invulnerableTime: 0.45,
  magnetBase: 74,
  regenBase: 0,
  armorBase: 0,
};

export const RUN = {
  finalWave: 10,
  bossWaves: [5, 10],
  waveBreather: 2.4,
  xpCurveBase: 6,
  xpCurvePerLevel: 4,
};

export const BIOMES = [
  { name: 'Violet Hollow', sky: '#120a24', glow: '#8b5cf6', petal: '#c4b5fd' },
  { name: 'Teal Deep', sky: '#041a1c', glow: '#2dd4bf', petal: '#99f6e4' },
  { name: 'Amber Waste', sky: '#1d1002', glow: '#f59e0b', petal: '#fcd34d' },
  { name: 'Crimson Bloom', sky: '#1c0510', glow: '#fb7185', petal: '#fda4af' },
];

export const STORAGE_KEY = 'voidbloom-best-v1';

export const MAX_ENEMY_HP_SCALE = 8;

/** Whether a wave spawns the Hollow Bloom boss (every 5 waves in endless mode). */
export function isBossWave(wave, endless = false) {
  if (endless) return wave > 0 && wave % 5 === 0;
  return RUN.bossWaves.includes(wave);
}

/** Linear +21% HP scaling per wave, capped so deep endless waves stay playable. */
export function enemyHpScale(wave) {
  return Math.min(MAX_ENEMY_HP_SCALE, 1 + Math.max(0, wave - 1) * 0.21);
}

/** Biome palette for a 1-indexed wave number (rotates every 3 waves). */
export function biomeForWave(wave) {
  return BIOMES[Math.floor((wave - 1) / 3) % BIOMES.length];
}
