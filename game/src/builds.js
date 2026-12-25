// Build system: 8 schools, 32 abilities, 12 fusions, 5 evolution stages.
// Data-driven: abilities declare school + effect; periodic school effects run
// in updateBuild, instant stat effects apply on pick. Fusions unlock when the
// player holds abilities from both schools and appear as draft cards.

import { rng } from './random.js?v=20261225k';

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

// effect kinds: stat (applied once), hook flags read by updateBuild/weapons.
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
  return { abilities: new Set(), fusions: new Set(), schoolCount: {}, timers: {}, heat: 0, shield: 0 };
}

export function schoolOf(abilityId) { return ABILITIES[abilityId]?.school; }

export function dominantSchool(build) {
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
    .filter(([id, f]) => !build.fusions.has(id)
      && f.schools.every((s) => (build.schoolCount[s] || 0) >= 1))
    .map(([id]) => id);
}

export function applyAbility(player, id) {
  const build = player.build;
  if (!build || build.abilities.has(id)) return false;
  build.abilities.add(id);
  const school = schoolOf(id);
  build.schoolCount[school] = (build.schoolCount[school] || 0) + 1;
  // Instant stat effects (costs included).
  switch (id) {
    case 'thunder_heart': player.critChance += 0.10; player.maxHp -= 10; player.hp = Math.min(player.hp, player.maxHp); break;
    case 'volt_dash': player.dashCooldownMul = (player.dashCooldownMul || 1) * 1.1; break;
    case 'space_compress': player.speedBonus -= 0.05; break;
    case 'funnel_one': player.damageBonus -= 0.05; break;
    case 'regen_tissue': player.regenBonus += 1.2; player.maxHp -= 15; player.hp = Math.min(player.hp, player.maxHp); break;
    case 'symbiosis': player.speedBonus -= 0.05; break;
    case 'ring_blades': player.damageBonus -= 0.08; break;
    case 'melee_bloom': break;
    default: break;
  }
  return true;
}

export function applyFusion(player, id) {
  if (!player.build || player.build.fusions.has(id)) return false;
  player.build.fusions.add(id);
  return true;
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

function hurt(world, enemy, amount, angle = 0) {
  enemy.hp -= amount;
  if (world?.stats) world.stats.damageDealt += amount;
  enemy.flash = Math.max(enemy.flash || 0, 0.7);
  if (enemy.hp <= 0) world.killEnemy(enemy);
}

/** Periodic school effects. Called from updateWorld. */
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

  world.wells = world.wells || [];
  world.funnels = world.funnels || [];
  world.summons = world.summons || [];

  // Thunder: ring arc
  if (has('storm_coil') && tick('storm', 4)) {
    for (const e of [...world.enemies]) {
      if (Math.hypot(e.x - player.x, e.y - player.y) < 190) {
        world.zaps.push({ x1: player.x, y1: player.y, x2: e.x, y2: e.y, life: 0.14 });
        hurt(world, e, 16 * (1 + player.damageBonus));
      }
    }
  }
  // Gravity: well at densest enemy cluster
  if (has('micro_singularity') && tick('well', 6) && world.enemies.length) {
    const c = world.enemies[Math.floor(rng.next() * world.enemies.length)];
    world.wells.push({ x: c.x, y: c.y, life: 3, radius: 150 });
  }
  for (let i = world.wells.length - 1; i >= 0; i--) {
    const well = world.wells[i];
    well.life -= dt;
    for (const e of [...world.enemies]) {
      const dx = well.x - e.x, dy = well.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < well.radius) {
        e.x += (dx / d) * 130 * dt;
        e.y += (dy / d) * 130 * dt;
        let dmg = 9 * dt * (has('event_horizon') ? 1.5 : 1);
        if (fused('mini_star')) dmg += 8 * dt;
        hurt(world, e, dmg);
        if (fused('em_singularity') && rng.chance(dt * 2)) {
          world.zaps.push({ x1: well.x, y1: well.y, x2: e.x, y2: e.y, life: 0.12 });
          hurt(world, e, 12);
        }
      }
    }
    if (well.life <= 0) world.wells.splice(i, 1);
  }
  // Crystal funnels
  const funnelCount = (has('funnel_one') ? 1 : 0) + (has('funnel_twin') ? 1 : 0) + (has('orbit_array') ? 1 : 0);
  while (world.funnels.length < funnelCount) {
    world.funnels.push({ angle: rng.angle(), cooldown: 0 });
  }
  world.funnels.length = funnelCount;
  const orbitR = has('orbit_array') ? 96 : 68;
  world.funnels.forEach((f, i) => {
    f.angle += dt * 1.6;
    f.x = player.x + Math.cos(f.angle + (i * Math.PI * 2) / Math.max(1, funnelCount)) * orbitR;
    f.y = player.y + Math.sin(f.angle + (i * Math.PI * 2) / Math.max(1, funnelCount)) * orbitR;
    f.cooldown -= dt;
    const target = nearest(world, f.x, f.y, has('orbit_array') ? 380 : 460);
    if (target && f.cooldown <= 0) {
      f.cooldown = has('funnel_twin') ? 0.55 : 0.7;
      const a = Math.atan2(target.y - f.y, target.x - f.x);
      if (fused('multi_prism')) {
        world.zaps.push({ x1: f.x, y1: f.y, x2: target.x, y2: target.y, life: 0.1 });
        hurt(world, target, 14 * (1 + player.damageBonus), a);
      } else {
        world.bullets.push({
          x: f.x, y: f.y, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560,
          radius: 4, damage: 10 * (1 + player.damageBonus), pierce: 0, life: 0.9,
          homing: 2.5, sprite: 'shard', trail: [], trailTimer: 0, trailMax: 5,
        });
      }
      if (has('crystal_reform')) build.shield = Math.min(30, build.shield + 1.5);
    }
  });
  // Orbital grid: damage enemies crossing funnel links
  if (fused('orbital_grid') && world.funnels.length >= 2 && tick('grid', 0.5)) {
    for (const e of [...world.enemies]) {
      if (Math.hypot(e.x - player.x, e.y - player.y) < orbitR + 16
        && Math.hypot(e.x - player.x, e.y - player.y) > orbitR - 16) hurt(world, e, 10);
    }
  }
  // Prism laser
  world.laser = null;
  if (has('prism_beam')) {
    const firing = world.firing;
    if (firing) {
      const moving = Math.hypot(player.vx, player.vy) > 40;
      const dps = 42 * (1 + player.damageBonus) * (moving ? 0.7 : 1)
        * (has('risk_bloom') ? 1 + (1 - player.hp / player.maxHp) * 0.6 : 1);
      const range = 520;
      const ex = player.x + Math.cos(player.aimAngle) * range;
      const ey = player.y + Math.sin(player.aimAngle) * range;
      world.laser = { x1: player.x, y1: player.y, x2: ex, y2: ey, targets: [] };
      let focusMul = 1;
      for (const e of [...world.enemies]) {
        const proj = (e.x - player.x) * Math.cos(player.aimAngle) + (e.y - player.y) * Math.sin(player.aimAngle);
        const perp = Math.abs(-(e.x - player.x) * Math.sin(player.aimAngle) + (e.y - player.y) * Math.cos(player.aimAngle));
        if (proj > 0 && proj < range && perp < e.radius + 10) {
          if (has('focus_charge')) {
            e._laserFocus = (e._laserFocus || 0) + dt;
            focusMul = 1 + Math.min(1, e._laserFocus * 0.5);
          }
          hurt(world, e, dps * focusMul * dt, player.aimAngle);
          world.laser.targets.push(e);
          if (fused('blood_prism')) player.hp = Math.min(player.maxHp, player.hp + dps * dt * 0.04);
          if (fused('prism_storm') && rng.chance(dt * 1.5)) {
            const other = nearest(world, e.x, e.y, 220, e);
            if (other) { world.zaps.push({ x1: e.x, y1: e.y, x2: other.x, y2: other.y, life: 0.12 }); hurt(world, other, 14); }
          }
        } else if (e._laserFocus) e._laserFocus = 0;
      }
      if (has('refract') && world.laser.targets.length) {
        const first = world.laser.targets[0];
        const second = nearest(world, first.x, first.y, 300, first);
        if (second) {
          world.laser.refract = { x1: first.x, y1: first.y, x2: second.x, y2: second.y };
          hurt(world, second, dps * 0.6 * dt);
        }
      }
    }
  }
  // Spore summons
  const summonCap = (has('spore_pod') ? 2 : 0) + (has('symbiosis') ? 1 : 0);
  if (summonCap > 0 && world.summons.length < summonCap && tick('spore', 3.5)) {
    world.summons.push({
      x: player.x + rng.range(-40, 40), y: player.y + rng.range(-40, 40),
      hp: 30, cooldown: 0, wobble: rng.angle(),
    });
  }
  for (let i = world.summons.length - 1; i >= 0; i--) {
    const s = world.summons[i];
    s.wobble += dt * 4;
    s.cooldown -= dt;
    const target = nearest(world, s.x, s.y, 620);
    if (target) {
      const d = Math.hypot(target.x - s.x, target.y - s.y) || 1;
      const speed = 190 * (has('symbiosis') ? 1.15 : 1);
      if (d > target.radius + 16) {
        s.x += ((target.x - s.x) / d) * speed * dt;
        s.y += ((target.y - s.y) / d) * speed * dt;
      } else if (s.cooldown <= 0) {
        s.cooldown = 0.8;
        hurt(world, target, 9 * (1 + player.damageBonus));
        if (has('infection')) target._poison = Math.max(target._poison || 0, 3);
        if (fused('parasite_garden')) player.hp = Math.min(player.maxHp, player.hp + 0.6);
      }
    } else {
      s.x += (player.x - s.x) * dt * 1.5;
      s.y += (player.y - s.y) * dt * 1.5;
    }
    if (s.hp <= 0) {
      world.summons.splice(i, 1);
      if (has('garden_heart')) {
        player.hp = Math.min(player.maxHp, player.hp + 4);
        for (const e of [...world.enemies]) {
          if (Math.hypot(e.x - s.x, e.y - s.y) < 90) hurt(world, e, 22);
        }
      }
      if (fused('storm_spores')) {
        const other = nearest(world, s.x, s.y, 260);
        if (other) { world.zaps.push({ x1: s.x, y1: s.y, x2: other.x, y2: other.y, life: 0.14 }); hurt(world, other, 18); }
      }
    }
  }
  // Poison ticks
  for (const e of [...world.enemies]) {
    if (e._poison > 0) {
      e._poison -= dt;
      hurt(world, e, 6 * dt);
      if (has('infection') && rng.chance(dt * 0.5)) {
        const other = nearest(world, e.x, e.y, 130, e);
        if (other) other._poison = Math.max(other._poison || 0, 2);
      }
    }
    if (e._burn > 0) { e._burn -= dt; hurt(world, e, 8 * dt); }
    if (e._charge > 0 && has('arc_mark')) { /* handled on hit */ }
  }
  // Shield decay
  if (build.shield > 0) build.shield = Math.max(0, build.shield - dt * 1.2);
}
