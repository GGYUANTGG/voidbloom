// The level-up draft. Every choice is one of: a new weapon, levelling a
// weapon the Warden already carries, a school ability, a fusion, or a capped
// passive boon. The draft always offers three distinct cards.

import { rng } from './random.js?v=20270101c';
import { L } from './i18n.js?v=20270101c';
import {
  WEAPONS, FORMS, resolveFormId, giveWeapon, weaponMaxLevelFor, prismBudDps, ringSeedDamage,
  RING_SEED_BASE_BLADES, RING_SEED_BASE_RADIUS,
} from './weapons.js?v=20270101c';
import {
  ABILITIES, FUSIONS, SCHOOLS,
  applyAbility, applyFusion, availableFusions, fusionHintForAbility, healPlayer,
} from './builds.js?v=20270101c';
import { selectGraftCandidate, consumeGraftGuarantee } from './resonance.js?v=20270101c';

export const PASSIVE_CAPS = {
  speedBonus: 0.85,
  armor: 14,
  critChance: 0.75,
};

export const PASSIVES = {
  swift: {
    name: 'Swift Petals',
    describe: () => '跑得更快，拉开包围圈',
    canPick: (p) => (p.speedBonus || 0) < PASSIVE_CAPS.speedBonus - 0.001,
    apply: (p) => { p.speedBonus = Math.min(PASSIVE_CAPS.speedBonus, (p.speedBonus || 0) + 0.12); },
  },
  magnet: {
    name: 'Moon Magnet',
    describe: () => '光晶隔老远就飞过来',
    canPick: (p) => (p.magnetBonus || 0) < 270,
    apply: (p) => { p.magnetBonus = Math.min(270, (p.magnetBonus || 0) + 45); },
  },
  thorns: {
    name: 'Ironbark Armour',
    describe: () => '更抗打，还回一口血',
    canPick: (p) => (p.armor || 0) < PASSIVE_CAPS.armor,
    apply: (p) => {
      p.armor = Math.min(PASSIVE_CAPS.armor, (p.armor || 0) + 2);
      p.maxHp += 15;
      healPlayer(p, 15);
    },
  },
  regen: {
    name: 'Dawn Sap',
    describe: () => '伤口自己慢慢长好',
    canPick: (p) => (p.regenBonus || 0) < 6.4,
    apply: (p) => { p.regenBonus = Math.min(6.4, (p.regenBonus || 0) + 0.8); },
  },
  power: {
    name: 'Sun Concentration',
    describe: () => '所有武器打得更疼',
    canPick: () => true,
    apply: (p) => { p.damageBonus += 0.12; },
  },
  crit: {
    name: 'Thorn Instinct',
    describe: () => '更容易打出暴击',
    canPick: (p) => (p.critChance || 0) < PASSIVE_CAPS.critChance - 0.001,
    apply: (p) => { p.critChance = Math.min(PASSIVE_CAPS.critChance, (p.critChance || 0) + 0.08); },
  },
  vitality: {
    name: 'Deep Roots',
    describe: () => '血条变长并立刻回血',
    canPick: () => true,
    apply: (p) => { p.maxHp += 25; healPlayer(p, 25); },
  },
};

const WEAPON_STATS = {
  pulse: (lv) => `伤害 ${11 + lv * 3} · 射速 ${(1 / Math.max(0.06, 0.24 - lv * 0.018)).toFixed(1)}/s · 弹数 ${1 + Math.floor((lv - 1) / 2)}`,
  prismbud: (lv) => `光束 DPS ${prismBudDps(lv)} · 射程 520`,
  ringseed: (lv) => `伤害 ${ringSeedDamage(lv)} · 刀刃 ${RING_SEED_BASE_BLADES} 把 · 半径 ${RING_SEED_BASE_RADIUS}`,
  nova: (lv) => `伤害 ${20 + lv * 6} · 导弹 ${1 + Math.floor(lv / 2)} 枚`,
  blades: (lv) => `伤害 ${13 + lv * 4} · 刀刃 ${1 + lv} 把`,
  arc: (lv) => `伤害 ${15 + lv * 5} · 连锁 ${2 + lv} 个目标`,
};
const PASSIVE_DETAIL = {
  swift: (p) => `移速加成 ${Math.round((p.speedBonus || 0) * 100)}% → ${Math.round(Math.min(PASSIVE_CAPS.speedBonus, (p.speedBonus || 0) + 0.12) * 100)}%`,
  magnet: (p) => `拾取范围 ${150 + (p.magnetBonus || 0)} → ${150 + Math.min(270, (p.magnetBonus || 0) + 45)}`,
  thorns: (p) => `护甲 ${(p.armor || 0)} → ${Math.min(PASSIVE_CAPS.armor, (p.armor || 0) + 2)} · 生命上限 ${p.maxHp} → ${p.maxHp + 15}`,
  regen: (p) => `回复 ${(p.regenBonus || 0).toFixed(1)}/s → ${Math.min(6.4, (p.regenBonus || 0) + 0.8).toFixed(1)}/s`,
  power: (p) => `伤害加成 ${Math.round((p.damageBonus || 0) * 100)}% → ${Math.round(((p.damageBonus || 0) + 0.12) * 100)}%`,
  crit: (p) => `暴击率 ${Math.round((p.critChance || 0) * 100)}% → ${Math.round(Math.min(PASSIVE_CAPS.critChance, (p.critChance || 0) + 0.08) * 100)}%`,
  vitality: (p) => `生命上限 ${p.maxHp} → ${p.maxHp + 25}`,
};

// Behavior-first card copy: every card in the pool carries a plain-language
// behavior line (what changes in play); numbers ride underneath as detail.
// Pure-stat abilities get a behavior phrasing here instead of bare percentages.
const WEAPON_BEHAVIOR = {
  pulse: '朝瞄准方向连射，升级后多重射击并穿透',
  prismbud: '朝瞄准方向发射穿透激光，移动时伤害降低',
  ringseed: '3把环刃自动绕身切割，移速+6%，击杀叠护盾',
  nova: '自动追踪敌人的导弹，不用瞄准',
  blades: '晶刃绕身旋转，贴身敌人自动挨切',
  arc: '闪电自动跳向附近敌人，连锁一串',
};
const ABILITY_BEHAVIOR = {
  thunder_heart: '暴击时天上劈下一道闪电补刀',
  funnel_twin: '多一门浮游炮帮你自动开火',
  regen_tissue: '伤口自己慢慢长好，不用找治疗',
  symbiosis: '多养一只共生体替你扑咬敌人',
  ring_blades: '身边多两把晶刃，贴身更安全',
  melee_bloom: '贴脸打最疼，鼓励近身走位',
  critical_heat: '越打越热，热起来后伤害暴涨',
  supernova: '过载绽放变成大范围清屏爆发',
};

const ABILITY_PREREQS = {
  funnel_twin: 'funnel_one',
  orbit_array: 'funnel_one',
  crystal_reform: 'funnel_one',
  refract: 'prism_beam',
  focus_charge: 'prism_beam',
  spectrum: 'prism_beam',
  infection: 'spore_pod',
  symbiosis: 'spore_pod',
  garden_heart: 'spore_pod',
};

export const RARITY_RANK = {
  common: 0,
  rare: 1,
  epic: 2,
  legendary: 3,
};

export function rarityRank(rarityOrChoice) {
  const r = typeof rarityOrChoice === 'string'
    ? rarityOrChoice
    : rarityOrChoice?.rarity;
  if (!r) return 0;
  return RARITY_RANK[String(r).toLowerCase()] ?? 0;
}

export function isFormSynergyAbility(player, school) {
  if (!school) return false;
  const formDef = FORMS[resolveFormId(player?.form)];
  return Boolean(formDef?.synergySchools?.includes(school));
}

export function synergyTagFor(player, choice) {
  if (!player || !choice) return '';
  const formDef = FORMS[resolveFormId(player.form)];
  if (!formDef) return '';
  const kind = choice.kind || (choice.school || ABILITIES[choice.id] ? 'ability' : (FUSIONS[choice.id] ? 'fusion' : ''));
  if (kind === 'weapon') {
    // The form's own weapon upgrade carries the synergy tag; the off-form
    // pulse sidearm does not.
    return choice.id === formDef.weaponId ? L(`协同·${formDef.name}`) : '';
  }
  if (kind === 'ability') {
    const school = choice.school || ABILITIES[choice.id]?.school;
    if (!school) return '';
    if (formDef.synergySchools.includes(school)) {
      return L(`协同·${formDef.name}`);
    }
    if ((player.build?.schoolCount?.[school] || 0) >= 1 && SCHOOLS[school]) {
      return L(`协同·${SCHOOLS[school].name}`);
    }
    return '';
  }
  if (kind === 'fusion') {
    const schools = FUSIONS[choice.id]?.schools || [];
    if (schools.some((s) => formDef.synergySchools.includes(s))) {
      return L(`协同·${formDef.name}`);
    }
    return '';
  }
  return '';
}

export function buildChoicePool(player, challengeSchool = null) {
  const lockedSchool = typeof challengeSchool === 'string'
    ? challengeSchool
    : (challengeSchool && typeof challengeSchool === 'object' ? challengeSchool.challengeSchool : null);
  const pool = [];
  if (!lockedSchool) {
    for (const [id, weapon] of Object.entries(WEAPONS)) {
      const owned = player.weapons.find((carried) => carried.id === id);
      if (!owned) {
        if (weapon.formOnly) continue;
        pool.push({
          kind: 'weapon', id, title: L(weapon.name), behavior: L(WEAPON_BEHAVIOR[id]),
          text: L('新武器'), detail: L(WEAPON_STATS[id](1)),
          color: weapon.color, rarity: 'rare', tag: L('武器'), weight: 1,
        });
      } else if (owned.level < weaponMaxLevelFor(player, id)) {
        // Effective cap: off-form pulse stops at Lv2, so it leaves the pool
        // there instead of offering Lv3 multishot to prism/ring.
        const maxLevel = weaponMaxLevelFor(player, id);
        const nextLevel = owned.level + 1;
        const isFormWeapon = id === FORMS[resolveFormId(player.form)].weaponId;
        const card = {
          kind: 'weapon', id, title: L(weapon.name), behavior: L(WEAPON_BEHAVIOR[id]),
          text: L(`等级 ${owned.level} → ${nextLevel}`),
          detail: L(`${WEAPON_STATS[id](owned.level)}  →  ${WEAPON_STATS[id](nextLevel)}`),
          color: weapon.color, rarity: nextLevel >= maxLevel ? 'epic' : 'common',
          // Form weapon upgrade out-weights the pulse sidearm upgrade so
          // the form stays the main carry, not a pulse accessory.
          tag: L('武器'), weight: isFormWeapon ? 3.6 : (id === 'pulse' ? 3.2 : 1.6),
        };
        const synTag = synergyTagFor(player, card);
        if (synTag) card.synergyTag = synTag;
        pool.push(card);
      }
    }
  }
  for (const [id, passive] of Object.entries(PASSIVES)) {
    if (passive.canPick && !passive.canPick(player)) continue;
    pool.push({ kind: 'passive', id, title: L(passive.name), behavior: L(passive.describe()), text: L(passive.describe()), detail: L(PASSIVE_DETAIL[id](player)), color: '#86efac', rarity: 'common', tag: L('通用'), weight: 0.8 });
  }
  if (player.build) {
    for (const [id, ab] of Object.entries(ABILITIES)) {
      if (lockedSchool && ab.school !== lockedSchool) continue;
      if (player.build.abilities.has(id)) continue;
      const req = ABILITY_PREREQS[id];
      if (req && !player.build.abilities.has(req)) continue;
      const owned = player.build.schoolCount[ab.school] || 0;
      const hint = lockedSchool ? '' : fusionHintForAbility(player.build, id);
      const baseWeight = (lockedSchool ? 2.4 : 1) + owned * 1.1 + (hint ? 1.2 : 0);
      const weight = isFormSynergyAbility(player, ab.school) ? baseWeight * 1.5 : baseWeight;
      const card = {
        kind: 'ability', id, school: ab.school, title: L(ab.name),
        behavior: L(ABILITY_BEHAVIOR[id] || ab.text),
        text: L(`代价：${ab.cost}`),
        detail: L(`${SCHOOLS[ab.school].name} ${owned} → ${owned + 1} 件`),
        fusionHint: hint ? L(hint) : '',
        color: SCHOOLS[ab.school].color,
        rarity: owned >= 2 ? 'epic' : owned >= 1 ? 'rare' : 'common',
        tag: L(SCHOOLS[ab.school].name),
        // Targeting: deepen the schools already invested in, surface
        // fusion-completing pieces, and boost form-synergy schools x1.5.
        weight,
      };
      const synTag = synergyTagFor(player, card);
      if (synTag) card.synergyTag = synTag;
      pool.push(card);
    }
    if (!lockedSchool) {
      for (const id of availableFusions(player.build)) {
        const f = FUSIONS[id];
        const card = {
          kind: 'fusion', id, title: L(`融合·${f.name}`), behavior: L(f.text), text: L(f.text),
          color: '#ffd166', rarity: 'legendary',
          tag: f.schools.map((s) => L(SCHOOLS[s].name)).join(' + '), weight: 3,
        };
        const synTag = synergyTagFor(player, card);
        if (synTag) card.synergyTag = synTag;
        pool.push(card);
      }
    }
  }
  return pool;
}

function pickWeightedIndex(list) {
  const total = list.reduce((sum, c) => sum + (c.weight || 1), 0);
  let roll = rng.next() * total;
  let index = 0;
  while (index < list.length - 1 && roll > (list[index].weight || 1)) {
    roll -= list[index].weight || 1;
    index += 1;
  }
  return index;
}

export function rollChoices(player, challengeSchool = null, graftSource = null) {
  const choices = [];
  const copy = buildChoicePool(player, challengeSchool);
  const graftTarget = (graftSource && typeof graftSource === 'object')
    ? graftSource
    : (challengeSchool && typeof challengeSchool === 'object' && 'graftGuarantee' in challengeSchool
      ? challengeSchool
      : null);
  const useGraft = consumeGraftGuarantee(graftTarget);
  if (useGraft && copy.length > 0) {
    const picked = selectGraftCandidate(copy, player?.build, pickWeightedIndex);
    if (picked) {
      const idx = copy.indexOf(picked);
      if (idx !== -1) copy.splice(idx, 1);
      choices.push({ ...picked, graft: true });
    }
  }
  while (choices.length < 3 && copy.length > 0) {
    choices.push(copy.splice(pickWeightedIndex(copy), 1)[0]);
  }
  return choices;
}

// Reroll draft cards while optionally locking one slot in place. Unlocked
// slots roll distinct cards (never duplicating the locked kind+id) with
// rarity tier >= the card being replaced; if the pool is exhausted at that
// tier, the old card is kept rather than downgrading.
export function rerollChoices(player, challengeSchool = null, oldChoices = [], lockedIndex = null) {
  if (!Array.isArray(oldChoices) || oldChoices.length === 0) {
    return rollChoices(player, challengeSchool);
  }
  const pool = buildChoicePool(player, challengeSchool);
  const cardKey = (c) => `${c.kind}:${c.id}`;
  const result = new Array(oldChoices.length);
  const usedKeys = new Set();

  const validLock = Number.isInteger(lockedIndex)
    && lockedIndex >= 0
    && lockedIndex < oldChoices.length
    && Boolean(oldChoices[lockedIndex]);
  if (validLock) {
    result[lockedIndex] = oldChoices[lockedIndex];
    usedKeys.add(cardKey(oldChoices[lockedIndex]));
  }

  // Process unlocked slots from highest rarity down so scarce high-tier cards
  // are preserved for the slots that require them.
  const unlockedIndices = [];
  for (let i = 0; i < oldChoices.length; i++) {
    if (!validLock || i !== lockedIndex) unlockedIndices.push(i);
  }
  unlockedIndices.sort((a, b) => rarityRank(oldChoices[b]) - rarityRank(oldChoices[a]));

  for (const i of unlockedIndices) {
    const oldCard = oldChoices[i];
    const minRank = rarityRank(oldCard);
    const oldKey = oldCard ? cardKey(oldCard) : '';
    const fresh = pool.filter((c) => {
      const k = cardKey(c);
      return !usedKeys.has(k) && k !== oldKey && rarityRank(c) >= minRank;
    });
    if (fresh.length > 0) {
      const chosen = fresh[pickWeightedIndex(fresh)];
      result[i] = chosen;
      usedKeys.add(cardKey(chosen));
    } else if (oldCard && !usedKeys.has(oldKey)) {
      result[i] = oldCard;
      usedKeys.add(oldKey);
    } else {
      const anyTier = pool.filter((c) => !usedKeys.has(cardKey(c)) && rarityRank(c) >= minRank);
      if (anyTier.length > 0) {
        const chosen = anyTier[pickWeightedIndex(anyTier)];
        result[i] = chosen;
        usedKeys.add(cardKey(chosen));
      } else if (oldCard) {
        result[i] = oldCard;
      }
    }
  }
  return result.filter(Boolean);
}

export function applyChoice(player, choice) {
  if (choice.kind === 'weapon') giveWeapon(player, choice.id);
  else if (choice.kind === 'ability') applyAbility(player, choice.id);
  else if (choice.kind === 'fusion') applyFusion(player, choice.id);
  else PASSIVES[choice.id].apply(player);
}
