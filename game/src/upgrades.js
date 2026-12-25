// The level-up draft. Every choice is one of: a new weapon, levelling a
// weapon the Warden already carries, or a passive boon. The draft always
// offers three distinct cards, preferring choices that are not maxed out.

import { rng } from './random.js?v=20261225i';
import { WEAPONS, giveWeapon } from './weapons.js?v=20261225i';
import { ABILITIES, FUSIONS, SCHOOLS, applyAbility, applyFusion, availableFusions } from './builds.js?v=20261225i';

export const PASSIVES = {
  swift: { name: 'Swift Petals', describe: () => '+12% move speed', apply: (p) => { p.speedBonus += 0.12; } },
  magnet: { name: 'Moon Magnet', describe: () => '+45 pickup range', apply: (p) => { p.magnetBonus += 45; } },
  thorns: { name: 'Ironbark Armour', describe: () => '+2 armour, +15 max health', apply: (p) => { p.armor += 2; p.maxHp += 15; p.hp += 15; } },
  regen: { name: 'Dawn Sap', describe: () => 'Regenerate +0.8 health/s', apply: (p) => { p.regenBonus += 0.8; } },
  power: { name: 'Sun Concentration', describe: () => '+12% all damage', apply: (p) => { p.damageBonus += 0.12; } },
  crit: { name: 'Thorn Instinct', describe: () => '+8% critical chance', apply: (p) => { p.critChance += 0.08; } },
  vitality: { name: 'Deep Roots', describe: () => '+25 max health and heal 25', apply: (p) => { p.maxHp += 25; p.hp = Math.min(p.maxHp, p.hp + 25); } },
};

export function rollChoices(player) {
  const pool = [];
  for (const [id, weapon] of Object.entries(WEAPONS)) {
    const owned = player.weapons.find((carried) => carried.id === id);
    if (!owned) {
      pool.push({ kind: 'weapon', id, title: weapon.name, text: 'New weapon', color: weapon.color });
    } else if (owned.level < weapon.maxLevel) {
      pool.push({ kind: 'weapon', id, title: weapon.name, text: `Level ${owned.level} → ${owned.level + 1}`, color: weapon.color });
    }
  }
  for (const [id, passive] of Object.entries(PASSIVES)) {
    pool.push({ kind: 'passive', id, title: passive.name, text: passive.describe(), color: '#86efac', rarity: 'common', tag: '通用' });
  }
  if (player.build) {
    for (const [id, ab] of Object.entries(ABILITIES)) {
      if (player.build.abilities.has(id)) continue;
      if (id === 'funnel_twin' && !player.build.abilities.has('funnel_one')) continue;
      if (id === 'refract' && !player.build.abilities.has('prism_beam')) continue;
      if (id === 'infection' && !player.build.abilities.has('spore_pod')) continue;
      const owned = player.build.schoolCount[ab.school] || 0;
      pool.push({
        kind: 'ability', id, title: ab.name,
        text: `${ab.text}（代价：${ab.cost}）`,
        color: SCHOOLS[ab.school].color,
        rarity: owned >= 2 ? 'epic' : owned >= 1 ? 'rare' : 'common',
        tag: SCHOOLS[ab.school].name,
        weight: 1 + owned * 0.7,
      });
    }
    for (const id of availableFusions(player.build)) {
      const f = FUSIONS[id];
      pool.push({
        kind: 'fusion', id, title: `融合·${f.name}`, text: f.text,
        color: '#ffd166', rarity: 'legendary',
        tag: f.schools.map((s) => SCHOOLS[s].name).join(' + '), weight: 2.2,
      });
    }
  }
  const choices = [];
  const copy = [...pool];
  while (choices.length < 3 && copy.length > 0) {
    const total = copy.reduce((sum, c) => sum + (c.weight || 1), 0);
    let roll = rng.next() * total;
    let index = 0;
    while (index < copy.length - 1 && roll > (copy[index].weight || 1)) {
      roll -= copy[index].weight || 1;
      index += 1;
    }
    choices.push(copy.splice(index, 1)[0]);
  }
  return choices;
}

export function applyChoice(player, choice) {
  if (choice.kind === 'weapon') giveWeapon(player, choice.id);
  else if (choice.kind === 'ability') applyAbility(player, choice.id);
  else if (choice.kind === 'fusion') applyFusion(player, choice.id);
  else PASSIVES[choice.id].apply(player);
}
