// Meta progression: achievements, codex, lifetime stats, game modes.
// Everything here is earned from real run events; nothing is granted for
// opening menus. Stored under its own key with a version field so future
// fields can migrate instead of wiping the player's record.

const KEY = 'voidbloom-meta-v1';

export const MODES = {
  standard: { name: '标准模式', text: '10 波打穿四片生态，终焉之花收尾' },
  endless: { name: '无尽模式', text: '没有终点，敌人组合与精英词缀不断加码' },
  challenge: { name: '挑战模式', text: '开局随机锁定一个流派，升级只出该流派与通用卡' },
  practice: { name: '练习模式', text: '自选波次与 BOSS，死亡不计纪录，随便试构筑' },
};

export const ACHIEVEMENTS = [
  { id: 'first_blood', name: '初次绽放', text: '完成第一次击杀', test: (s) => s.totalKills >= 1 },
  { id: 'kills_500', name: '花海屠夫', text: '累计击杀 500', test: (s) => s.totalKills >= 500 },
  { id: 'kills_5000', name: '虚空园丁', text: '累计击杀 5000', test: (s) => s.totalKills >= 5000 },
  { id: 'first_boss', name: '摘下巨眼', text: '击败任意 BOSS', test: (s) => s.bossKills >= 1 },
  { id: 'all_bosses', name: '四境巡礼', text: '击败四种生态 BOSS', test: (s) => Object.keys(s.bossesSeen).length >= 4 },
  { id: 'first_win', name: '终极绽放', text: '通关标准模式', test: (s) => s.wins >= 1 },
  { id: 'fusion_1', name: '异花嫁接', text: '达成一次技能融合', test: (s) => s.fusions >= 1 },
  { id: 'fusion_6', name: '万花筒', text: '累计达成 6 种融合', test: (s) => s.fusionKinds >= 6 },
  { id: 'evolve_5', name: '完全体', text: '进化到第五阶段', test: (s) => s.maxEvolution >= 5 },
  { id: 'graze_100', name: '贴身而过', text: '累计擦弹 100 次', test: (s) => s.grazes >= 100 },
  { id: 'perfect_20', name: '毫发无伤', text: '完美冲刺 20 次', test: (s) => s.perfectDashes >= 20 },
  { id: 'combo_50', name: '连锁反应', text: '单局最高连杀达到 50', test: (s) => s.bestCombo >= 50 },
  { id: 'wave_15', name: '深渊访客', text: '无尽模式到达 15 波', test: (s) => s.bestEndlessWave >= 15 },
  { id: 'runs_20', name: '老园丁', text: '完成 20 局', test: (s) => s.runs >= 20 },
];

export const CODEX_ENEMIES = [
  ['drifter', '漂移水母', '收缩喷射推进，触须拖在身后。贴近时它会聚能。'],
  ['darter', '红晶突刺者', '蓄力收拢装甲，然后直线突进。看它脚下的方向线躲。'],
  ['spitter', '毒囊兽', '囊体膨胀后喷吐毒弹，喷完有后坐硬直。'],
  ['weaver', '月蛾', '双翼拍打走曲线，别预判直线。'],
  ['brute', '熔岩甲虫', '甲壳厚、走得慢，贴身伤害高。绕着打。'],
  ['rooter', '扎根者', '钉在原地放根须封路，优先清掉。'],
  ['prism', '棱镜体', '折射你的子弹，换角度或用激光打。'],
  ['siphon', '吸血体', '贴上就吸血，冲刺拉开。'],
  ['splitter', '分裂体', '死后裂成两只小的，别在人群里打爆它。'],
  ['shieldbearer', '护盾体', '给周围同伴套盾，先杀它。'],
  ['healer', '治疗体', '躲在后排回血，绕过去点掉。'],
  ['sniper', '狙击体', '远距离蓄力一发，红线亮起就横移。'],
];

function blankStats() {
  return {
    version: 1, runs: 0, wins: 0, totalKills: 0, bossKills: 0,
    bossesSeen: {}, fusions: 0, fusionKinds: 0, fusionSet: {},
    maxEvolution: 1, grazes: 0, perfectDashes: 0, bestCombo: 0,
    bestEndlessWave: 0, bestScore: 0, bestWave: 0, enemiesSeen: {},
    achievements: {}, lastBuild: '',
  };
}

let stats = blankStats();
let loaded = false;

export function loadMeta() {
  if (loaded) return stats;
  loaded = true;
  try {
    const raw = typeof localStorage !== 'undefined' && localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Merge over blank so new fields get defaults, old data survives.
      stats = { ...blankStats(), ...parsed, version: 1 };
    }
  } catch { /* corrupted save: keep blank, never crash the game */ }
  return stats;
}

export function saveMeta() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(stats));
  } catch { /* storage full/blocked: play on without persisting */ }
}

export function getStats() { return loadMeta(); }

/** Record one finished run; returns newly unlocked achievement names. */
export function recordRun(run) {
  const s = loadMeta();
  if (!run.skipRunCount) s.runs += 1;
  if (run.won) s.wins += 1;
  s.totalKills += run.kills || 0;
  s.bossKills += run.bossKills || 0;
  for (const k of run.bossesSeen || []) s.bossesSeen[k] = 1;
  for (const k of run.enemiesSeen || []) s.enemiesSeen[k] = 1;
  s.fusions += run.fusions || 0;
  for (const f of run.fusionKinds || []) s.fusionSet[f] = 1;
  s.fusionKinds = Object.keys(s.fusionSet).length;
  s.maxEvolution = Math.max(s.maxEvolution, run.evolution || 1);
  s.grazes += run.grazes || 0;
  s.perfectDashes += run.perfectDashes || 0;
  s.bestCombo = Math.max(s.bestCombo, run.bestCombo || 0);
  s.bestScore = Math.max(s.bestScore, run.score || 0);
  s.bestWave = Math.max(s.bestWave, run.wave || 0);
  if (run.endless) s.bestEndlessWave = Math.max(s.bestEndlessWave, run.wave || 0);
  if (run.buildSummary) s.lastBuild = run.buildSummary;
  const unlocked = [];
  for (const a of ACHIEVEMENTS) {
    if (!s.achievements[a.id] && a.test(s)) {
      s.achievements[a.id] = Date.now();
      unlocked.push(a.name);
    }
  }
  saveMeta();
  return unlocked;
}

export function exportMeta() { return JSON.stringify(loadMeta()); }

export function importMeta(json) {
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.runs !== 'number') return false;
    stats = { ...blankStats(), ...parsed, version: 1 };
    loaded = true;
    saveMeta();
    return true;
  } catch { return false; }
}
