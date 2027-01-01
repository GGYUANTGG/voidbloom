// Build system: 8 schools, 32 abilities, 12 fusions, 5 evolution stages.
// Every ability and fusion has real runtime effects routed through damageEnemy
// and unified kill handling — zero dead or penalty-only trap cards.

import { rng } from './random.js?v=20270101d';
import { damageEnemy } from './enemies.js?v=20270101d';
import { sound } from './sound-lazy.js?v=20270101d';

// Prism laser tuning constants (exported for tests & balance verification).
// focus_charge capped at +60% (1.6x, +30%/s over 2s; previously +100% / 2.0x)
// because sustained beam lock on large boss hitboxes pushed W3 2-card Prism
// to ~61 DPS moving / ~87 DPS stationary (>1.6x median school), while leaving
// baseDps=42 intact so W10 full Prism (~74-83 DPS, non-critting) stays viable.
export const PRISM_TUNING = {
  baseDps: 42,
  movingMul: 0.7,
  focusRampPerSec: 0.3,
  focusMaxBonus: 0.6,
  refractMul: 0.6,
};

export const RING_KILL_SHIELD_CAP = 20;

/** Pure helper: Prism Bud form weapon base laser DPS (lvl1=40 .. lvl5=80). */
export function prismBudDps(level) {
  const lv = Math.max(1, Math.min(5, Math.floor(Number(level) || 1)));
  return 30 + 10 * lv;
}

/**
 * Pure helper: Ring Seed form kill shield gain (+1 up to cap 20).
 * Never reduces existing shield above cap from other sources (blood_shield/crystal_reform).
 */
export function applyRingKillShield(player, gain = 1, cap = RING_KILL_SHIELD_CAP) {
  if (!player?.build || player.form !== 'ring' || gain <= 0) return 0;
  const cur = player.build.shield || 0;
  if (cur >= cap) return 0;
  const next = Math.min(cap, cur + gain);
  player.build.shield = next;
  return next - cur;
}

export const SCHOOLS = {
  thunder: { name: '雷霆连锁', color: '#facc15' },
  gravity: { name: '虚空引力', color: '#a78bfa' },
  crystal: { name: '晶体浮游炮', color: '#67e8f9' },
  prism: { name: '棱镜激光', color: '#f0abfc' },
  lifedrain: { name: '生命汲取', color: '#4ade80' },
  spore: { name: '孢子召唤', color: '#a3e635' },
  ring: { name: '星环近战', color: '#7dd3fc' },
  core: { name: '熔核过载', color: '#fb923c' },
};

export const ABILITIES = {
  arc_mark: { school: 'thunder', name: '导电标记', text: '命中给敌人叠电荷，满3层引爆连锁闪电', cost: '单体伤害不变' },
  storm_coil: { school: 'thunder', name: '电磁线圈', text: '每4秒释放一次环形电弧', cost: '冷却期间无增益' },
  volt_dash: { school: 'thunder', name: '电弧冲刺', text: '冲刺路径留下电弧伤害敌人', cost: '冲刺冷却+10%' },
  thunder_heart: { school: 'thunder', name: '雷霆之心', text: '暴击率+10%，暴击触发闪电', cost: '生命上限-10' },
  micro_singularity: { school: 'gravity', name: '微型奇点', text: '每6秒在敌群中心生成引力井', cost: '引力井也拉偏你的子弹' },
  bent_trajectory: { school: 'gravity', name: '弹道弯曲', text: '子弹轻微追踪最近敌人', cost: '弹速-8%' },
  space_compress: { school: 'gravity', name: '空间压缩', text: '敌人靠近你时减速25%', cost: '移速-5%' },
  event_horizon: { school: 'gravity', name: '事件视界', text: '擦弹充能翻倍，引力井伤害+50%', cost: '受伤+10%' },
  funnel_one: { school: 'crystal', name: '浮游炮·一式', text: '1门浮游炮自动索敌射击', cost: '本体伤害-5%' },
  funnel_twin: { school: 'crystal', name: '双联浮游炮', text: '浮游炮+1，射速+20%', cost: '需要先有浮游炮' },
  crystal_reform: { school: 'crystal', name: '晶体重组', text: '浮游炮命中回充护盾', cost: '护盾上限低' },
  orbit_array: { school: 'crystal', name: '轨道炮阵', text: '浮游炮环绕半径增大，齐射', cost: '索敌距离缩短' },
  prism_beam: { school: 'prism', name: '棱镜光束', text: '瞄准方向持续激光，穿透敌人', cost: '移动时激光伤害-30%' },
  refract: { school: 'prism', name: '折射透镜', text: '激光折射到第2个敌人', cost: '需要先有激光' },
  focus_charge: { school: 'prism', name: '聚能核心', text: '激光持续命中伤害递增', cost: '换目标重置' },
  spectrum: { school: 'prism', name: '光谱分裂', text: '激光附带随机元素伤害', cost: '伤害波动大' },
  siphon: { school: 'lifedrain', name: '生命虹吸', text: '击杀回复1点生命', cost: '治疗道具效果-30%' },
  regen_tissue: { school: 'lifedrain', name: '再生组织', text: '生命回复+1.2/秒', cost: '最大生命-15' },
  blood_shield: { school: 'lifedrain', name: '血盾转换', text: '溢出治疗转护盾', cost: '护盾衰减快' },
  risk_bloom: { school: 'lifedrain', name: '险境绽放', text: '生命越低伤害越高（最高+60%）', cost: '满血无增益' },
  spore_pod: { school: 'spore', name: '孢子荚', text: '周期孵化共生体攻击敌人', cost: '共生体生命低' },
  infection: { school: 'spore', name: '感染传播', text: '共生体命中使敌人中毒扩散', cost: '需要先有共生体' },
  symbiosis: { school: 'spore', name: '共生协作', text: '共生体数量+1，移速+15%', cost: '本体移速-5%' },
  garden_heart: { school: 'spore', name: '花园之心', text: '共生体死亡爆炸并治疗你', cost: '爆炸范围小' },
  ring_blades: { school: 'ring', name: '旋转晶刃', text: '星环晶刃+2，半径+10', cost: '远程伤害-8%' },
  dash_slash: { school: 'ring', name: '冲刺斩击', text: '冲刺穿过敌人造成斩击伤害', cost: '冲刺距离-10%' },
  parry: { school: 'ring', name: '精准格挡', text: '冲刺瞬间可反射敌弹', cost: '时机窗口短' },
  melee_bloom: { school: 'ring', name: '近身切割', text: '近距离伤害+40%', cost: '远距离伤害-15%' },
  heat_sink: { school: 'core', name: '散热装甲', text: '射击积热，满热爆发环形火焰', cost: '过热时射速下降' },
  critical_heat: { school: 'core', name: '临界强化', text: '高热时伤害+35%', cost: '低热无增益' },
  molten_rounds: { school: 'core', name: '熔融弹药', text: '子弹点燃敌人持续伤害', cost: '弹速-5%' },
  supernova: { school: 'core', name: '超新星', text: '过载绽放范围与伤害+60%', cost: '充能需求不变' },
};

export const FUSIONS = {
  em_singularity: { name: '电磁奇点', schools: ['thunder', 'gravity'], text: '引力井周期放电，连锁被吸入的敌人' },
  multi_prism: { name: '多重棱镜', schools: ['prism', 'crystal'], text: '浮游炮改为发射折射激光' },
  parasite_garden: { name: '寄生花园', schools: ['lifedrain', 'spore'], text: '共生体吸血并回馈给你' },
  space_cut: { name: '空间切割', schools: ['ring', 'gravity'], text: '冲刺斩击留下空间裂痕持续伤害' },
  mini_star: { name: '微型恒星', schools: ['core', 'gravity'], text: '引力井点燃敌人并周期爆发' },
  orbital_grid: { name: '轨道电网', schools: ['crystal', 'thunder'], text: '浮游炮之间连成电网伤害穿过敌人' },
  storm_spores: { name: '雷暴孢子', schools: ['thunder', 'spore'], text: '共生体带电，死亡释放闪电' },
  blood_prism: { name: '血棱镜', schools: ['prism', 'lifedrain'], text: '激光吸血，低血时激光变粗' },
  molten_ring: { name: '熔环', schools: ['ring', 'core'], text: '星环晶刃带火焰，冲刺留下火径' },
  void_garden: { name: '虚空花园', schools: ['spore', 'gravity'], text: '共生体在引力井内加速繁殖' },
  crystal_heart: { name: '晶体之心', schools: ['crystal', 'lifedrain'], text: '护盾破裂时浮游炮齐射' },
  prism_storm: { name: '棱镜风暴', schools: ['prism', 'thunder'], text: '激光命中周期触发连锁闪电' },
};

export function createBuild() {
  return {
    abilities: new Set(),
    fusions: new Set(),
    schoolCount: {},
    timers: {},
    heat: 0,
    overheatTimer: 0,
    shield: 0,
    ringOrbitAngle: 0,
    spectrumElement: 'fire',
    spectrumTimer: 0,
    lastEvoStage: 0,
  };
}

export function schoolOf(abilityId) { return ABILITIES[abilityId]?.school; }

export function dominantSchool(build) {
  if (!build) return null;
  let best = null, n = 0;
  for (const [school, count] of Object.entries(build.schoolCount)) {
    if (count > n) { n = count; best = school; }
  }
  return n >= 2 ? best : null;
}

/** Evolution stage 0..4 from level + build depth; reachable in a normal run. */
export function evolutionStage(player) {
  const depth = player.build ? player.build.abilities.size + player.build.fusions.size * 2 : 0;
  const score = player.level + depth;
  if (score >= 22) return 4;
  if (score >= 15) return 3;
  if (score >= 9) return 2;
  if (score >= 4) return 1;
  return 0;
}
export const EVOLUTION_NAMES = ['初生种子', '萌芽', '生长装甲', '觉醒', '终极绽放'];

export function availableFusions(build) {
  return Object.entries(FUSIONS)
    .filter(([id, f]) => {
      if (build.fusions.has(id)) return false;
      if (!f.schools.every((s) => (build.schoolCount[s] || 0) >= 1)) return false;
      // Don't offer funnel-laser fusion when the player has 0 funnels.
      if (id === 'multi_prism' && !build.abilities.has('funnel_one')) return false;
      // Well-based fusions need an actual gravity well source.
      if (['em_singularity', 'mini_star', 'void_garden'].includes(id)
        && !build.abilities.has('micro_singularity')) return false;
      if (id === 'orbital_grid' && !(build.abilities.has('funnel_one') && build.abilities.has('funnel_twin'))) return false;
      if (id === 'crystal_heart' && !build.abilities.has('crystal_reform') && !build.abilities.has('blood_shield')) return false;
      return true;
    })
    .map(([id]) => id);
}

/** Check if picking abilityId would immediately unlock a fusion with owned schools. */
export function fusionHintForAbility(build, abilityId) {
  if (!build) return '';
  const sc = schoolOf(abilityId);
  if (!sc) return '';
  for (const [fid, f] of Object.entries(FUSIONS)) {
    if (build.fusions.has(fid)) continue;
    if (!f.schools.includes(sc)) continue;
    const other = f.schools.find((s) => s !== sc);
    // Don't advertise fusions whose hard prerequisite is still missing.
    const abilities = new Set([...build.abilities, abilityId]);
    if (['em_singularity', 'mini_star', 'void_garden'].includes(fid) && !abilities.has('micro_singularity')) continue;
    if (fid === 'multi_prism' && !abilities.has('funnel_one')) continue;
    if (fid === 'orbital_grid' && !(abilities.has('funnel_one') && abilities.has('funnel_twin'))) continue;
    if (fid === 'crystal_heart' && !abilities.has('crystal_reform') && !abilities.has('blood_shield')) continue;
    if (other && (build.schoolCount[other] || 0) >= 1) {
      return `可解锁融合：${f.name}`;
    }
  }
  return '';
}

export function applyAbility(player, id) {
  const build = player.build;
  if (!build || build.abilities.has(id)) return false;
  build.abilities.add(id);
  const school = schoolOf(id);
  build.schoolCount[school] = (build.schoolCount[school] || 0) + 1;
  // Instant stat effects (costs included).
  switch (id) {
    case 'thunder_heart':
      player.critChance = Math.min(0.75, player.critChance + 0.10);
      player.maxHp = Math.max(30, player.maxHp - 10);
      player.hp = Math.min(player.hp, player.maxHp);
      break;
    case 'volt_dash':
      player.dashCooldownMul = (player.dashCooldownMul || 1) * 1.1;
      break;
    case 'space_compress':
      player.speedBonus -= 0.05;
      break;
    case 'funnel_one':
      player.damageBonus -= 0.05;
      break;
    case 'regen_tissue':
      player.regenBonus += 1.2;
      player.maxHp = Math.max(30, player.maxHp - 15);
      player.hp = Math.min(player.hp, player.maxHp);
      break;
    case 'symbiosis':
      player.speedBonus -= 0.05;
      break;
    case 'ring_blades':
      // Ranged damage -8% is applied to ranged shots in weapons.js.
      break;
    default:
      break;
  }
  return true;
}

export function applyFusion(player, id) {
  if (!player.build || player.build.fusions.has(id)) return false;
  player.build.fusions.add(id);
  return true;
}

/** Unified healing helper: handles blood_shield overflow-to-shield conversion. */
export function healPlayer(player, amount) {
  if (!player || player.dead || amount <= 0) return 0;
  const before = player.hp;
  const next = Math.min(player.maxHp, before + amount);
  player.hp = next;
  const gained = next - before;
  const overflow = amount - gained;
  if (overflow > 0 && player.build?.abilities.has('blood_shield')) {
    player.build.shield = Math.min(45, (player.build.shield || 0) + overflow);
  }
  return gained;
}

/** Unified damage multiplier from passives, evolution, overload, risk_bloom, critical_heat, melee_bloom. */
export function playerDamageMult(player, world, enemy = null, { ranged = false } = {}) {
  const build = player.build;
  const has = (id) => Boolean(build?.abilities.has(id));
  let mult = Math.max(0.25, 1 + (player.damageBonus || 0));
  // Subtle evolution stage scaling (+4% per stage above 0).
  mult *= 1 + evolutionStage(player) * 0.04;
  // Overload active buff (+25% damage).
  if ((world?.overloadActive || 0) > 0) mult *= 1.25;
  // Lifedrain: risk_bloom (up to +60% at low HP).
  if (has('risk_bloom')) {
    const missing = Math.max(0, Math.min(1, 1 - player.hp / Math.max(1, player.maxHp)));
    mult *= 1 + missing * 0.6;
  }
  // Core: critical_heat (+0%..+35% when heat >= 50).
  if (has('critical_heat') && (build?.heat || 0) >= 50) {
    const t = Math.min(1, (build.heat - 50) / 50);
    mult *= 1 + 0.35 * t;
  }
  // Ring: ring_blades ranged damage cost (-8%).
  if (ranged && has('ring_blades')) mult *= 0.92;
  // Ring: melee_bloom (+40% close < 175px, -15% far > 300px).
  if (enemy && has('melee_bloom')) {
    const d = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    if (d < 175) mult *= 1.4;
    else if (d > 300) mult *= 0.85;
  }
  return mult;
}

/** Add heat from firing/casting; triggers heat_sink molten ring nova at 100 heat. */
export function addCoreHeat(world, amount) {
  const player = world?.player;
  const build = player?.build;
  if (!build) return false;
  const hasHeatSink = build.abilities.has('heat_sink');
  const hasCritHeat = build.abilities.has('critical_heat');
  if (!hasHeatSink && !hasCritHeat) return false;
  build.heat = Math.min(100, (build.heat || 0) + amount);
  if (hasHeatSink && build.heat >= 100) {
    build.heat = 0;
    build.overheatTimer = 1.6;
    const radius = 210;
    const baseDmg = 32 * playerDamageMult(player, world);
    for (const e of [...world.enemies]) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - player.x, e.y - player.y) < radius + e.radius) {
        const a = Math.atan2(e.y - player.y, e.x - player.x);
        e._burn = Math.max(e._burn || 0, 3.5);
        hurt(world, e, baseDmg, a, { knockback: 220, floaterColor: '#fb923c' });
      }
    }
    world.addFloater?.(player.x, player.y - 36, '散热爆发!', '#fb923c');
    if (!world.fxOff && world.particles) {
      world.particles.spawn({
        x: player.x, y: player.y, life: 0.36, size: 22, endSize: radius,
        width: 4.5, kind: 'ring', color: '#fb923c', additive: true,
      });
      world.particles.burst(player.x, player.y, { count: 24, color: 'brute', speed: 300, size: 15 });
    }
    world.shake = Math.min(14, (world.shake || 0) + 5);
    sound.explode();
    return true;
  }
  return false;
}

/** Called on weapon/ability hits to trigger arc_mark, thunder_heart, molten_rounds. */
export function onHitEnemy(world, enemy, angle = 0, { crit = false, isBullet = false, allowProc = true } = {}) {
  const player = world?.player;
  const build = player?.build;
  if (!build || !enemy || !allowProc) return;
  const has = (id) => build.abilities.has(id);

  // Core: molten_rounds ignites enemies on bullet hit.
  if (isBullet && has('molten_rounds') && enemy.hp > 0) {
    enemy._burn = Math.max(enemy._burn || 0, 3.5);
  }

  // Thunder: arc_mark stacks 3 charges -> detonates chain lightning.
  if (has('arc_mark')) {
    enemy._charge = (enemy._charge || 0) + 1;
    if (enemy._charge >= 3) {
      enemy._charge = 0;
      const dmg = 24 * playerDamageMult(player, world);
      let fromX = enemy.x, fromY = enemy.y;
      const visited = new Set([enemy]);
      if (enemy.hp > 0) {
        hurt(world, enemy, dmg * 0.65, angle, { knockback: 40, floaterColor: '#facc15', allowProc: false });
      }
      world.addFloater?.(enemy.x, enemy.y - enemy.radius - 16, '电荷引爆!', '#fde047');
      for (let hop = 0; hop < 3; hop++) {
        let next = null, bd = 220;
        for (const other of world.enemies) {
          if (visited.has(other) || other.hp <= 0) continue;
          const d = Math.hypot(other.x - fromX, other.y - fromY);
          if (d < bd) { bd = d; next = other; }
        }
        if (!next) break;
        visited.add(next);
        world.zaps.push({ x1: fromX, y1: fromY, x2: next.x, y2: next.y, life: 0.16, color: '#fde047' });
        const za = Math.atan2(next.y - fromY, next.x - fromX);
        hurt(world, next, dmg, za, { knockback: 50, floaterColor: '#facc15', allowProc: false });
        fromX = next.x; fromY = next.y;
      }
      sound.arc();
    }
  }

  // Thunder: thunder_heart triggers chain lightning on critical hits.
  if (crit && has('thunder_heart')) {
    const other = nearest(world, enemy.x, enemy.y, 240, enemy);
    const target = other || (enemy.hp > 0 ? enemy : null);
    if (target) {
      const sx = other ? enemy.x : player.x;
      const sy = other ? enemy.y : player.y;
      world.zaps.push({ x1: sx, y1: sy, x2: target.x, y2: target.y, life: 0.14, color: '#fef08a' });
      const za = Math.atan2(target.y - sy, target.x - sx);
      hurt(world, target, 18 * playerDamageMult(player, world), za, { knockback: 40, floaterColor: '#fef08a', allowProc: false });
      sound.arc();
    }
  }
}

/** Called when player starts a dash: spawns volt_dash / space_cut / molten_ring effects. */
export function onPlayerDashStart(world, startX, startY, dirX, dirY, dashTime) {
  const player = world?.player;
  const build = player?.build;
  if (!build) return;
  player._dashHitSet = new Set();
  player._dashStartX = startX;
  player._dashStartY = startY;
  player._dashTrailTick = 0;

  if (build.fusions.has('space_cut')) {
    world.spaceRifts = world.spaceRifts || [];
    const dist = Math.max(80, Math.hypot(player.vx, player.vy) * dashTime);
    world.spaceRifts.push({
      x1: startX, y1: startY,
      x2: Math.max(16, Math.min(world.arenaW - 16, startX + dirX * dist)),
      y2: Math.max(16, Math.min(world.arenaH - 16, startY + dirY * dist)),
      life: 3.0, maxLife: 3.0, radius: 52,
    });
  }
}

/** Called when player shield breaks (crystal_heart fusion). */
export function onPlayerShieldBreak(world) {
  const player = world?.player;
  const build = player?.build;
  if (!build) return;
  sound.shieldBreak?.();
  if (!build.fusions.has('crystal_heart')) return;
  const dmg = 28 * playerDamageMult(player, world);
  const origins = world.funnels?.length ? world.funnels : [{ x: player.x, y: player.y }];
  let fired = 0;
  for (const e of [...world.enemies]) {
    if (e.hp <= 0) continue;
    if (Math.hypot(e.x - player.x, e.y - player.y) < 320) {
      const orig = origins[fired % origins.length];
      const a = Math.atan2(e.y - orig.y, e.x - orig.x);
      world.zaps.push({ x1: orig.x, y1: orig.y, x2: e.x, y2: e.y, life: 0.16, color: '#67e8f9' });
      hurt(world, e, dmg, a, { knockback: 160, floaterColor: '#67e8f9' });
      fired += 1;
    }
  }
  world.addFloater?.(player.x, player.y - 36, '晶体齐射!', '#67e8f9');
}

function nearest(world, x, y, maxD = Infinity, exclude = null) {
  let best = null, bd = maxD;
  for (const e of world.enemies) {
    if (e === exclude || e.hp <= 0) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Unified build damage routed through damageEnemy (honors shieldHp, shieldedBy, Boss damageMult, audio). */
export function hurt(world, enemy, amount, angle = 0, opts = {}) {
  if (!enemy || enemy.hp <= 0 || amount <= 0) return false;
  const knockback = opts.knockback ?? 0;
  const killed = damageEnemy(world, enemy, amount, angle, knockback);
  if (!opts.silent && opts.floaterColor && amount >= 2) {
    world.addFloater?.(enemy.x, enemy.y - enemy.radius - 6, `${Math.round(amount)}`, opts.floaterColor);
  }
  if (!opts.silent && !world.fxOff && world.particles && amount >= 4) {
    world.particles.hitSparks(enemy.x, enemy.y, angle, { crit: false, color: opts.floaterColor || '#c4b5fd', count: 3 });
  }
  if (opts.allowProc) {
    onHitEnemy(world, enemy, angle, { crit: false, allowProc: true });
  }
  if (killed) world.killEnemy(enemy, angle);
  return killed;
}

function killSummon(world, s, index, has, fused) {
  const player = world.player;
  world.summons.splice(index, 1);
  if (has('garden_heart')) {
    healPlayer(player, 4);
    const dmg = 24 * playerDamageMult(player, world);
    for (const e of [...world.enemies]) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - s.x, e.y - s.y) < 95 + e.radius) {
        const a = Math.atan2(e.y - s.y, e.x - s.x);
        hurt(world, e, dmg, a, { knockback: 140, floaterColor: '#a3e635' });
      }
    }
    if (!world.fxOff && world.particles) {
      world.particles.spawn({
        x: s.x, y: s.y, life: 0.28, size: 10, endSize: 95,
        width: 3, kind: 'ring', color: '#a3e635', additive: true,
      });
    }
    world.addFloater?.(s.x, s.y - 16, '+4 花园爆裂', '#a3e635');
  }
  if (fused('storm_spores')) {
    const dmg = 22 * playerDamageMult(player, world);
    const hit = new Set();
    let fromX = s.x, fromY = s.y;
    for (let hop = 0; hop < 2; hop++) {
      let target = null, bd = 260;
      for (const e of world.enemies) {
        if (hit.has(e) || e.hp <= 0) continue;
        const d = Math.hypot(e.x - fromX, e.y - fromY);
        if (d < bd) { bd = d; target = e; }
      }
      if (!target) break;
      hit.add(target);
      const a = Math.atan2(target.y - fromY, target.x - fromX);
      world.zaps.push({ x1: fromX, y1: fromY, x2: target.x, y2: target.y, life: 0.16, color: '#fde047' });
      hurt(world, target, dmg, a, { knockback: 70, floaterColor: '#fde047' });
      fromX = target.x; fromY = target.y;
    }
    if (hit.size > 0) sound.arc();
  }
}

/** Periodic school & fusion effects. Called from updateWorld. */
export function updateBuild(world, dt) {
  const player = world.player;
  const build = player.build;
  if (!build || world.state !== 'playing') return;
  const has = (id) => build.abilities.has(id);
  const fused = (id) => build.fusions.has(id);
  const t = build.timers;
  const tick = (key, interval) => {
    t[key] = (t[key] ?? interval) - dt;
    if (t[key] <= 0) { t[key] = interval; return true; }
    return false;
  };

  // Evolution stage notification & sound when player advances.
  const curStage = evolutionStage(player);
  if (curStage > (build.lastEvoStage || 0)) {
    build.lastEvoStage = curStage;
    world.addFloater?.(player.x, player.y - 46, `进化 · ${EVOLUTION_NAMES[curStage]}!`, '#fde68a');
    sound.evolve?.();
  }

  world.wells = world.wells || [];
  world.funnels = world.funnels || [];
  world.summons = world.summons || [];
  world.voltTrails = world.voltTrails || [];
  world.fireTrails = world.fireTrails || [];
  world.spaceRifts = world.spaceRifts || [];

  // Core heat decay & overheat timer.
  if (build.overheatTimer > 0) build.overheatTimer = Math.max(0, build.overheatTimer - dt);
  if (build.heat > 0 && !world.firing) {
    build.heat = Math.max(0, build.heat - dt * (build.overheatTimer > 0 ? 24 : 14));
  }

  // Dash-time effects: volt_dash, dash_slash, parry, molten_ring fire trail.
  if (player.dashTime > 0) {
    player._dashTrailTick = (player._dashTrailTick || 0) - dt;
    if (player._dashTrailTick <= 0) {
      player._dashTrailTick = 0.04;
      if (has('volt_dash')) {
        world.voltTrails.push({ x: player.x, y: player.y, life: 1.5, maxLife: 1.5, radius: 46 });
      }
      if (fused('molten_ring')) {
        world.fireTrails.push({ x: player.x, y: player.y, life: 2.4, maxLife: 2.4, radius: 44 });
      }
    }
    // Ring: dash_slash damages enemies dashed through (once per dash).
    if (has('dash_slash')) {
      const hitSet = (player._dashHitSet ??= new Set());
      const dmg = 34 * playerDamageMult(player, world);
      for (const e of [...world.enemies]) {
        if (e.hp <= 0 || hitSet.has(e)) continue;
        if (Math.hypot(e.x - player.x, e.y - player.y) < player.radius + e.radius + 18) {
          hitSet.add(e);
          const a = Math.atan2(player.vy, player.vx);
          hurt(world, e, dmg, a, { knockback: 180, floaterColor: '#7dd3fc', allowProc: true });
          if (fused('molten_ring')) e._burn = Math.max(e._burn || 0, 3);
          sound.hit();
        }
      }
    }
    // Ring: parry reflects enemy bullets during the initial 0.11s dash window.
    if (has('parry') && (player.dashElapsed || 0) <= 0.11) {
      for (let i = world.enemyBullets.length - 1; i >= 0; i--) {
        const b = world.enemyBullets[i];
        if (Math.hypot(b.x - player.x, b.y - player.y) < player.radius + b.radius + 24) {
          world.enemyBullets.splice(i, 1);
          const spd = Math.max(480, Math.hypot(b.vx, b.vy) * 1.6);
          const ra = Math.atan2(-b.vy, -b.vx);
          world.bullets.push({
            x: b.x, y: b.y,
            vx: Math.cos(ra) * spd, vy: Math.sin(ra) * spd,
            radius: 6,
            damage: Math.max(24, (b.damage || 10) * 2.4) * playerDamageMult(player, world),
            pierce: 0, life: 1.4, homing: 2.2, sprite: 'shard',
            trail: [{ x: b.x, y: b.y }], trailTimer: 0, trailMax: 8, reflected: true,
          });
          world.addFloater?.(player.x, player.y - 38, '格挡反射!', '#7dd3fc');
          sound.hitMaterial?.('prism');
        }
      }
    }
  }

  // Update volt_dash trail arcs.
  for (let i = world.voltTrails.length - 1; i >= 0; i--) {
    const v = world.voltTrails[i];
    v.life -= dt;
    if (v.life <= 0) { world.voltTrails.splice(i, 1); continue; }
    for (const e of [...world.enemies]) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - v.x, e.y - v.y) < v.radius + e.radius) {
        hurt(world, e, 28 * playerDamageMult(player, world, e) * dt, 0, { silent: true });
        if (rng.chance(dt * 4)) {
          world.zaps.push({ x1: v.x, y1: v.y, x2: e.x, y2: e.y, life: 0.1, color: '#facc15' });
        }
      }
    }
  }

  // Update molten_ring fire trails.
  for (let i = world.fireTrails.length - 1; i >= 0; i--) {
    const f = world.fireTrails[i];
    f.life -= dt;
    if (f.life <= 0) { world.fireTrails.splice(i, 1); continue; }
    for (const e of [...world.enemies]) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - f.x, e.y - f.y) < f.radius + e.radius) {
        e._burn = Math.max(e._burn || 0, 2.5);
        hurt(world, e, 22 * playerDamageMult(player, world, e) * dt, 0, { silent: true });
      }
    }
  }

  // Update space_cut rifts.
  for (let i = world.spaceRifts.length - 1; i >= 0; i--) {
    const r = world.spaceRifts[i];
    r.life -= dt;
    if (r.life <= 0) { world.spaceRifts.splice(i, 1); continue; }
    const mx = (r.x1 + r.x2) * 0.5, my = (r.y1 + r.y2) * 0.5;
    for (const e of [...world.enemies]) {
      if (e.hp <= 0) continue;
      const d = distToSegment(e.x, e.y, r.x1, r.y1, r.x2, r.y2);
      if (d < r.radius + e.radius) {
        if (!e.isBoss) {
          const px = mx - e.x, py = my - e.y;
          const pd = Math.hypot(px, py) || 1;
          e.x += (px / pd) * 60 * dt;
          e.y += (py / pd) * 60 * dt;
        }
        hurt(world, e, 26 * playerDamageMult(player, world, e) * dt, 0, { silent: true });
      }
    }
  }

  // Ring: standalone ring_blades (when player doesn't own blades or ringseed,
  // ring_blades still gives 2 orbiting crystal blades! When blades or ringseed
  // IS owned, weapons.js adds +2 blades and +10 radius to it instead).
  const hasBladesWeapon = player.weapons?.some((w) => w.id === 'blades' || w.id === 'ringseed');
  if (has('ring_blades') && !hasBladesWeapon) {
    build.ringOrbitAngle = (build.ringOrbitAngle || 0) + dt * 2.8;
    const count = 2;
    const orbitR = 76;
    const molten = fused('molten_ring');
    for (let i = 0; i < count; i++) {
      const angle = build.ringOrbitAngle + (i / count) * Math.PI * 2;
      const bx = player.x + Math.cos(angle) * orbitR;
      const by = player.y + Math.sin(angle) * orbitR;
      for (const e of [...world.enemies]) {
        if (e.hp <= 0) continue;
        if (e._ringHitAt && world.time - e._ringHitAt < 0.28) continue;
        if (Math.hypot(e.x - bx, e.y - by) < e.radius + 14) {
          e._ringHitAt = world.time;
          const dmg = 16 * playerDamageMult(player, world, e) * (molten ? 1.25 : 1);
          if (molten) e._burn = Math.max(e._burn || 0, 3.5);
          hurt(world, e, dmg, angle + Math.PI / 2, {
            knockback: 90, floaterColor: molten ? '#fb923c' : '#7dd3fc', allowProc: true,
          });
          sound.hit();
        }
      }
    }
  }

  // Thunder: ring arc
  if (has('storm_coil') && tick('storm', 4)) {
    for (const e of [...world.enemies]) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - player.x, e.y - player.y) < 190) {
        world.zaps.push({ x1: player.x, y1: player.y, x2: e.x, y2: e.y, life: 0.14, color: '#fde047' });
        hurt(world, e, 16 * playerDamageMult(player, world, e), Math.atan2(e.y - player.y, e.x - player.x), {
          knockback: 60, floaterColor: '#fde047', allowProc: true,
        });
      }
    }
  }

  // Gravity: well at densest enemy cluster
  if (has('micro_singularity') && tick('well', 6) && world.enemies.length) {
    const c = world.enemies[Math.floor(rng.next() * world.enemies.length)];
    world.wells.push({ x: c.x, y: c.y, life: 3, radius: 150, burstTick: 0.9, voidSpawnTick: 1.2 });
  }
  for (let i = world.wells.length - 1; i >= 0; i--) {
    const well = world.wells[i];
    well.life -= dt;
    // Cost of micro_singularity: gently curves player bullets passing inside well.
    for (const b of world.bullets || []) {
      const dx = well.x - b.x, dy = well.y - b.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < well.radius && d > 12) {
        b.vx += (dx / d) * 140 * dt;
        b.vy += (dy / d) * 140 * dt;
      }
    }
    let miniStarBurst = false;
    if (fused('mini_star')) {
      well.burstTick = (well.burstTick ?? 0.9) - dt;
      if (well.burstTick <= 0) { well.burstTick = 0.9; miniStarBurst = true; }
    }
    for (const e of [...world.enemies]) {
      if (e.hp <= 0) continue;
      const dx = well.x - e.x, dy = well.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < well.radius) {
        if (!e.isBoss) {
          e.x += (dx / d) * 130 * dt;
          e.y += (dy / d) * 130 * dt;
        }
        const dmgMul = playerDamageMult(player, world, e);
        let dmg = 9 * dt * dmgMul * (has('event_horizon') ? 1.5 : 1);
        if (fused('mini_star')) {
          dmg += 8 * dt * dmgMul;
          e._burn = Math.max(e._burn || 0, 3);
        }
        hurt(world, e, dmg, 0, { silent: true });
        if (miniStarBurst && e.hp > 0) {
          hurt(world, e, 14 * dmgMul, Math.atan2(e.y - well.y, e.x - well.x), { floaterColor: '#fb923c' });
        }
        if (fused('em_singularity') && e.hp > 0 && rng.chance(dt * 2)) {
          world.zaps.push({ x1: well.x, y1: well.y, x2: e.x, y2: e.y, life: 0.12, color: '#fde047' });
          hurt(world, e, 12 * dmgMul, Math.atan2(e.y - well.y, e.x - well.x), { floaterColor: '#fde047' });
        }
      }
    }
    // Void Garden fusion: accelerate spore breeding inside gravity wells.
    if (fused('void_garden') && well.life > 0) {
      well.voidSpawnTick = (well.voidSpawnTick ?? 1.2) - dt;
      const baseCap = (has('spore_pod') ? 2 : 1) + (has('symbiosis') ? 1 : 0);
      if (well.voidSpawnTick <= 0 && world.summons.length < baseCap + 2) {
        well.voidSpawnTick = 1.3;
        world.summons.push({
          x: well.x + rng.range(-28, 28), y: well.y + rng.range(-28, 28),
          hp: 26, maxHp: 26, life: 10, cooldown: 0, wobble: rng.angle(),
        });
      }
    }
    if (well.life <= 0) world.wells.splice(i, 1);
  }

  // Crystal funnels
  const funnelCount = (has('funnel_one') ? 1 : 0) + (has('funnel_twin') ? 1 : 0) + (has('orbit_array') ? 1 : 0);
  while (world.funnels.length < funnelCount) {
    world.funnels.push({ angle: 0, cooldown: 0 });
  }
  world.funnels.length = funnelCount;
  const orbitR = has('orbit_array') ? 96 : 68;
  // One shared orbit angle: funnels stay evenly spaced (orbital_grid links
  // keep their geometry) instead of independent random phases collapsing.
  world.funnelAngle = (world.funnelAngle || 0) + dt * 1.6;
  world.funnels.forEach((f, i) => {
    f.angle = world.funnelAngle + (i * Math.PI * 2) / Math.max(1, funnelCount);
    f.x = player.x + Math.cos(f.angle) * orbitR;
    f.y = player.y + Math.sin(f.angle) * orbitR;
    f.cooldown -= dt;
    const target = nearest(world, f.x, f.y, has('orbit_array') ? 380 : 460);
    if (target && f.cooldown <= 0) {
      f.cooldown = has('funnel_twin') ? 0.55 : 0.7;
      const a = Math.atan2(target.y - f.y, target.x - f.x);
      if (fused('multi_prism')) {
        const dmg = 14 * playerDamageMult(player, world, target);
        world.zaps.push({ x1: f.x, y1: f.y, x2: target.x, y2: target.y, life: 0.12, color: '#f0abfc' });
        hurt(world, target, dmg, a, { floaterColor: '#f0abfc', allowProc: true });
        const second = nearest(world, target.x, target.y, 240, target);
        if (second) {
          world.zaps.push({ x1: target.x, y1: target.y, x2: second.x, y2: second.y, life: 0.12, color: '#f0abfc' });
          hurt(world, second, dmg * 0.65, Math.atan2(second.y - target.y, second.x - target.x), { floaterColor: '#f0abfc' });
        }
      } else {
        world.bullets.push({
          x: f.x, y: f.y, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560,
          radius: 4, damage: 10 * playerDamageMult(player, world, null, { ranged: true }),
          pierce: 0, life: 0.9, homing: 2.5, sprite: 'shard',
          trail: [{ x: f.x, y: f.y }], trailTimer: 0, trailMax: 5,
        });
      }
      if (has('crystal_reform')) {
        const cap = has('blood_shield') ? 45 : 30;
        build.shield = Math.max(build.shield || 0, Math.min(cap, (build.shield || 0) + 1.5));
      }
    }
  });

  // Orbital grid: damage enemies crossing funnel links
  if (fused('orbital_grid') && world.funnels.length >= 2 && tick('grid', 0.45)) {
    for (let i = 0; i < world.funnels.length; i++) {
      const a = world.funnels[i];
      const b = world.funnels[(i + 1) % world.funnels.length];
      world.zaps.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, life: 0.12, color: '#67e8f9' });
      for (const e of [...world.enemies]) {
        if (e.hp <= 0) continue;
        if (distToSegment(e.x, e.y, a.x, a.y, b.x, b.y) < e.radius + 14) {
          hurt(world, e, 12 * playerDamageMult(player, world, e), 0, { floaterColor: '#67e8f9' });
        }
      }
    }
  }

  // Prism laser (fired by prism_beam ability and/or prismbud form weapon; never double-stacked).
  world.laser = null;
  const prismBudWeapon = player.weapons?.find((w) => w.id === 'prismbud');
  const hasPrismBeam = has('prism_beam');
  if (hasPrismBeam || prismBudWeapon) {
    const firing = world.firing;
    if (firing) {
      addCoreHeat(world, 12 * dt);
      // Spectrum elemental cycling (fire / frost / volt).
      let specMul = 1;
      let specColor = '#f0abfc';
      if (has('spectrum')) {
        build.spectrumTimer = (build.spectrumTimer || 0) - dt;
        if (build.spectrumTimer <= 0) {
          build.spectrumTimer = 0.45;
          build.spectrumElement = rng.pick(['fire', 'frost', 'volt']);
        }
        if (build.spectrumElement === 'fire') { specMul = 1.35; specColor = '#fb923c'; }
        else if (build.spectrumElement === 'frost') { specMul = 0.75; specColor = '#67e8f9'; }
        else { specMul = 1.15; specColor = '#fde047'; }
      }
      const moving = Math.hypot(player.vx, player.vy) > 40;
      const lowHpThick = fused('blood_prism') && (player.hp / Math.max(1, player.maxHp) < 0.5);
      const beamHalfW = lowHpThick ? 22 : (prismBudWeapon ? 17 : 10);
      const rawBaseDps = prismBudWeapon && hasPrismBeam
        ? Math.max(prismBudDps(prismBudWeapon.level), PRISM_TUNING.baseDps)
        : (prismBudWeapon ? prismBudDps(prismBudWeapon.level) : PRISM_TUNING.baseDps);
      const baseDps = rawBaseDps * (moving ? PRISM_TUNING.movingMul : 1) * specMul;
      const range = 520;
      const ex = player.x + Math.cos(player.aimAngle) * range;
      const ey = player.y + Math.sin(player.aimAngle) * range;
      // Local ref: hurt() can kill the final boss -> finishRun() nulls
      // world.laser mid-loop; pushing to world.laser.targets then crashed.
      const laser = {
        x1: player.x, y1: player.y, x2: ex, y2: ey,
        targets: [], thick: lowHpThick, color: specColor,
      };
      world.laser = laser;
      for (const e of [...world.enemies]) {
        if (e.hp <= 0) continue;
        const proj = (e.x - player.x) * Math.cos(player.aimAngle) + (e.y - player.y) * Math.sin(player.aimAngle);
        const perp = Math.abs(-(e.x - player.x) * Math.sin(player.aimAngle) + (e.y - player.y) * Math.cos(player.aimAngle));
        if (proj > 0 && proj < range && perp < e.radius + beamHalfW) {
          let focusMul = 1;
          if (has('focus_charge')) {
            e._laserFocus = (e._laserFocus || 0) + dt;
            focusMul = 1 + Math.min(PRISM_TUNING.focusMaxBonus, e._laserFocus * PRISM_TUNING.focusRampPerSec);
          }
          const dps = baseDps * playerDamageMult(player, world, e) * focusMul;
          if (prismBudWeapon) e._slowTimer = Math.max(e._slowTimer || 0, 0.25);
          hurt(world, e, dps * dt, player.aimAngle, { silent: true });
          laser.targets.push(e);
          if (has('spectrum')) {
            if (build.spectrumElement === 'fire') e._burn = Math.max(e._burn || 0, 2.5);
            else if (build.spectrumElement === 'frost') e._slowTimer = Math.max(e._slowTimer || 0, 1.5);
            else if (rng.chance(dt * 3)) {
              const other = nearest(world, e.x, e.y, 200, e);
              if (other) {
                world.zaps.push({ x1: e.x, y1: e.y, x2: other.x, y2: other.y, life: 0.1, color: '#fde047' });
                hurt(world, other, 10 * playerDamageMult(player, world, other), 0, { silent: true });
              }
            }
          }
          if (fused('blood_prism')) healPlayer(player, dps * dt * 0.04);
          if (fused('prism_storm') && rng.chance(dt * 1.5)) {
            const other = nearest(world, e.x, e.y, 220, e);
            if (other) {
              world.zaps.push({ x1: e.x, y1: e.y, x2: other.x, y2: other.y, life: 0.12, color: '#f0abfc' });
              hurt(world, other, 14 * playerDamageMult(player, world, other), 0, { floaterColor: '#f0abfc' });
            }
          }
        } else if (e._laserFocus) e._laserFocus = 0;
      }
      if (hasPrismBeam && has('refract') && laser.targets.length) {
        const first = laser.targets[0];
        const second = nearest(world, first.x, first.y, 300, first);
        if (second) {
          laser.refract = { x1: first.x, y1: first.y, x2: second.x, y2: second.y };
          const dps = baseDps * playerDamageMult(player, world, second);
          hurt(world, second, dps * PRISM_TUNING.refractMul * dt, Math.atan2(second.y - first.y, second.x - first.x), { silent: true });
        }
      }
    }
  }

  // Spore summons (with real HP, enemy contact/bullet damage, and lifetime so garden_heart & storm_spores fire!)
  const summonCap = (has('spore_pod') ? 2 : 0) + (has('symbiosis') ? 1 : 0);
  const voidBoost = fused('void_garden') && world.wells.length > 0;
  const sporeInterval = voidBoost ? 1.2 : 3.5;
  if (summonCap > 0 && world.summons.length < (voidBoost ? summonCap + 2 : summonCap) && tick('spore', sporeInterval)) {
    const anchor = voidBoost ? world.wells[0] : player;
    world.summons.push({
      x: anchor.x + rng.range(-40, 40), y: anchor.y + rng.range(-40, 40),
      hp: 26, maxHp: 26, life: 10, cooldown: 0, wobble: rng.angle(),
    });
  }
  for (let i = world.summons.length - 1; i >= 0; i--) {
    const s = world.summons[i];
    s.wobble += dt * 4;
    s.cooldown -= dt;
    s.life = (s.life ?? 10) - dt;
    const target = nearest(world, s.x, s.y, 620);
    if (target) {
      const d = Math.hypot(target.x - s.x, target.y - s.y) || 1;
      const speed = 190 * (has('symbiosis') ? 1.15 : 1);
      if (d > target.radius + 16) {
        s.x += ((target.x - s.x) / d) * speed * dt;
        s.y += ((target.y - s.y) / d) * speed * dt;
      } else if (s.cooldown <= 0) {
        s.cooldown = 0.8;
        const dmg = 9 * playerDamageMult(player, world, target);
        hurt(world, target, dmg, Math.atan2(target.y - s.y, target.x - s.x), { floaterColor: '#a3e635', allowProc: true });
        if (has('infection')) target._poison = Math.max(target._poison || 0, 3);
        if (fused('parasite_garden')) healPlayer(player, 0.8);
        if (fused('storm_spores')) {
          world.zaps.push({ x1: s.x, y1: s.y, x2: target.x, y2: target.y, life: 0.1, color: '#fde047' });
          hurt(world, target, 6 * playerDamageMult(player, world, target), 0, { silent: true });
        }
      }
    } else {
      s.x += (player.x - s.x) * dt * 1.5;
      s.y += (player.y - s.y) * dt * 1.5;
    }
    // Enemies & enemy bullets can hurt summons so their low-HP cost & death triggers are real.
    for (const e of world.enemies) {
      if (e.hp <= 0) continue;
      if (Math.hypot(e.x - s.x, e.y - s.y) < e.radius + 14) {
        s.hp -= Math.max(6, e.damage || 8) * dt;
      }
    }
    for (let bi = world.enemyBullets.length - 1; bi >= 0; bi--) {
      const b = world.enemyBullets[bi];
      if (Math.hypot(b.x - s.x, b.y - s.y) < (b.radius || 5) + 12) {
        s.hp -= b.damage || 10;
        world.enemyBullets.splice(bi, 1);
        break;
      }
    }
    if (s.hp <= 0 || s.life <= 0) {
      killSummon(world, s, i, has, fused);
    }
  }

  // Poison, burn, and frost slow ticks
  for (const e of [...world.enemies]) {
    if (e.hp <= 0) continue;
    if (e._slowTimer > 0) e._slowTimer = Math.max(0, e._slowTimer - dt);
    if (e._poison > 0) {
      e._poison -= dt;
      hurt(world, e, 6 * playerDamageMult(player, world, e) * dt, 0, { silent: true });
      if (has('infection') && rng.chance(dt * 0.5)) {
        const other = nearest(world, e.x, e.y, 130, e);
        if (other) other._poison = Math.max(other._poison || 0, 2);
      }
    }
    if (e._burn > 0 && e.hp > 0) {
      e._burn -= dt;
      hurt(world, e, 10 * playerDamageMult(player, world, e) * dt, 0, { silent: true });
    }
  }

  // Shield decay (faster when blood_shield is owned, honoring its stated cost).
  if (build.shield > 0) {
    const ringFloor = player.form === 'ring' ? RING_KILL_SHIELD_CAP : 0;
    if (build.shield > ringFloor) {
      const decay = has('blood_shield') ? 2.4 : 1.2;
      build.shield = Math.max(ringFloor, build.shield - dt * decay);
    }
  }
}
